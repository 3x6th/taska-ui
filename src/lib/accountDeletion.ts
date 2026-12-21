import { DeletionUnconfirmedError, isAccountDeleting, leavesDeletionUnknown, type AccountDeletionOperation } from "../api/accountDeletion";
import { isWorkspaceClosed, WorkspaceClosedError } from "../api/errors";
import type { TaskaApi } from "../api/TaskaApi";

/*
 * Where a deletion of the account stands in this document (TAS-508,
 * api-contract-guard B3, B4 and N2; art-director R11, R12): kept here, at
 * module level and in memory only — never in router state, which lives in
 * `history.state` and would survive a reload. Nothing in it is secret.
 *
 * - `sending` — a `deleteAccount` is out. A session expiry meanwhile (this
 *   tab's, or another tab's sign-out or expiry) is not answered by the usual
 *   «Your session expired»: the deletion's own answer decides.
 * - `lost` — a `deleteAccount` got no answer, and nothing definite has come
 *   since. A session that dies now may have died of the deletion: the expiry
 *   lands on `/account-deleted`'s unconfirmed variant instead.
 * - the outcome — `started` (any 202 but FAILED, an unreadable one included)
 *   or `unconfirmed` — held for `/account-deleted`, which shows it and signs
 *   this browser out, and held for as long as that page is on screen. Leaving
 *   it lets go; a reload finds nothing, and the page sends the reader to
 *   `/login`. While one is held, an expiry is nothing to answer either: the
 *   account is being signed out on purpose.
 *
 * Subscribable (`subscribeAccountDeletion`): every change of the phase and of
 * the held outcome is told, so `RequireSession` — which draws nothing while a
 * deletion is open — draws again the moment it is not (release-reviewer B1:
 * Back from `/account-deleted`). An expiry taken while a deletion was out is
 * remembered, and handed back to the App's usual expiry path when the send
 * ends with no outcome (N1a: a FAILED 202, or nothing sent).
 *
 * `lost` belongs to the account that sent the deletion (api-contract-guard
 * build note 2): when the tab's account becomes another one — a sibling tab
 * signing in as somebody else — it is dropped, so that account's own expiry
 * is never read as this deletion's outcome. An account going (an expiry, a
 * sign-out) keeps it: that is exactly what it is there to answer.
 */

/** `/delete-account` — the door from `/companies` (art-director R17); a public route outside every company, guarded by the account session. */
export const DELETE_ACCOUNT_ROUTE = "/delete-account";
/** `/account-deleted` — the page after the 202, or after a deletion this tab could not confirm (R11, R12). */
export const ACCOUNT_DELETED_ROUTE = "/account-deleted";

export type DeletionOutcome = { kind: "started"; operation: AccountDeletionOperation | null } | { kind: "unconfirmed" };

type Phase = "idle" | "sending" | "lost";

let phase: Phase = "idle";
let activeSend: object | null = null;
let phaseOwner: string | null = null;
let phaseApi: AccountWatch | null = null;
const outcomeOwners = new WeakMap<DeletionOutcome, string | null>();
let held: DeletionOutcome | null = null;
/** A session expiry the deletion took while it was out (`deletionTakesExpiry`), not yet answered. */
let expiryTaken = false;
/** The account a `lost` deletion was sent by, and the watch that drops it when the tab's account becomes another. */
let lostFor: string | null = null;
let unwatchAccount: (() => void) | null = null;
/** The outcomes whose local sign-out has been made — once each, whatever remounts. */
const signedOut = new WeakSet<DeletionOutcome>();
const listeners = new Set<(outcome: DeletionOutcome) => void>();
const stateListeners = new Set<() => void>();
const handBackListeners = new Set<() => void>();

function changed(): void {
  for (const listener of [...stateListeners]) listener();
}

/** The phase moves; leaving `lost` ends the account watch. Told to the subscribers unless `quiet`. */
function setPhase(next: Phase, quiet = false): void {
  if (next !== "lost") stopWatchingAccount();
  if (phase === next) return;
  phase = next;
  if (!quiet) changed();
}

function stopWatchingAccount(): void {
  unwatchAccount?.();
  unwatchAccount = null;
  lostFor = null;
}

/** A deletion of `userId` is `lost`: dropped if the tab's account becomes another (note 2). */
function watchAccount(api: AccountWatch, userId: string | null): void {
  if (userId === null || unwatchAccount !== null) return;
  lostFor = userId;
  unwatchAccount = api.onWorkspaceChange(() => {
    const now = currentOwner(api);
    if (now !== null && now !== lostFor && (phase !== "idle" || held !== null)) forgetAccountDeletion();
  });
}

type AccountWatch = Pick<TaskaApi, "currentAccountId" | "onWorkspaceChange"> & Partial<Pick<TaskaApi, "observedAccountId">>;
const currentOwner = (api: Partial<Pick<TaskaApi, "currentAccountId" | "observedAccountId">>) =>
  api.observedAccountId ? api.observedAccountId() : api.currentAccountId?.() ?? null;

export function deletionOutcomeBelongsTo(
  outcome: DeletionOutcome,
  api: Partial<Pick<TaskaApi, "currentAccountId" | "observedAccountId">>,
): boolean {
  const owner = outcomeOwners.get(outcome);
  const now = currentOwner(api);
  return owner === undefined || now === null || owner === now;
}

function setHeld(next: DeletionOutcome | null): void {
  if (held === next) return;
  held = next;
  changed();
}

/** Told on every change of the phase or the held outcome — `useSyncExternalStore`'s subscribe. Returns an unsubscribe. */
export function subscribeAccountDeletion(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

/**
 * The App's usual expiry path, for an expiry the deletion took and then had
 * no outcome to answer it with (N1a): the tab goes on to `/login` as from any
 * expiry, instead of staying on a page of a session that is gone. Returns an
 * unsubscribe.
 */
export function onExpiryHandedBack(listener: () => void): () => void {
  handBackListeners.add(listener);
  return () => {
    handBackListeners.delete(listener);
  };
}

/** A deletion is out, its answer was lost and nothing definite came since, or its outcome is held for `/account-deleted`. */
export const accountDeletionOpen = (): boolean => phase !== "idle" || held !== null;

/** The outcome waiting for `/account-deleted`, or `null` — after a reload, always. */
export const heldDeletionOutcome = (): DeletionOutcome | null => held;

/** The App's listener: an outcome is held — go to `/account-deleted`. Returns an unsubscribe. */
export function onDeletionOutcome(listener: (outcome: DeletionOutcome) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function settle(outcome: DeletionOutcome): void {
  expiryTaken = false;
  held = outcome;
  outcomeOwners.set(outcome, phaseOwner);
  setPhase("idle", true);
  if (phaseApi !== null) watchAccount(phaseApi, phaseOwner);
  changed();
  for (const listener of [...listeners]) listener(outcome);
}

/**
 * A send ended with no outcome, the phase going on to `next`. An expiry taken
 * while it was out is answered now: as the unconfirmed variant when a lost
 * deletion stays open (R12), else handed back to the App's usual expiry path.
 * That hand-back moves the phase without telling the subscribers: the App's
 * navigation to `/login` (with «Your session expired») is what takes the tab
 * off this page, and a guard told first would race it with a bare `/login`.
 */
function endWithoutOutcome(next: Phase): void {
  if (!expiryTaken) {
    setPhase(next);
    return;
  }
  expiryTaken = false;
  if (next === "lost") {
    settle({ kind: "unconfirmed" });
    return;
  }
  setPhase(next, true);
  for (const listener of [...handBackListeners]) listener();
}

/**
 * The App's session-expiry handler asks first (B4, R12 amended): while a
 * deletion is out, the expiry is the deletion's to answer — taken, and nothing
 * else happens now; while a lost one is open, the expiry is the unconfirmed
 * variant. Answers whether it took the expiry.
 */
export function deletionTakesExpiry(): boolean {
  const owner = phaseApi === null ? null : currentOwner(phaseApi);
  if (owner !== null && owner !== phaseOwner) {
    forgetAccountDeletion();
    return false;
  }
  if (held !== null) return true;
  if (phase === "sending") {
    expiryTaken = true;
    return true;
  }
  if (phase === "lost") {
    settle({ kind: "unconfirmed" });
    return true;
  }
  return false;
}

/**
 * One press of «Delete account». Resolves with the operation when the 202
 * says `FAILED` — not deleted, nobody signed out — and with `null` once any
 * other 202 is held as `started`, or a 409 `ACCOUNT_DELETING` is (DESIGN.md
 * §4.56 S5: a deletion of the account is already under way — this press's
 * lost one, the same challenge with another code, or another session's — so
 * it is held with no operation); rejects with what the screen draws:
 * `DeletionUnconfirmedError` (held as `unconfirmed` too), or a refusal. An
 * answer that leaves the outcome unknown — none, 408, a 5xx that did not say
 * it did nothing (build NB1, `isUnknownAnswer`) — leaves the deletion `lost`,
 * and after one any refusal that is not definite keeps it so
 * (`leavesDeletionUnknown`).
 * The session layer is told whether an unknown answer came before
 * (`afterUnknown`, note 1). `WorkspaceClosedError` means nothing was sent, and
 * changes nothing. Ended with no outcome, an expiry taken meanwhile is
 * answered (`endWithoutOutcome`).
 */
export async function sendAccountDeletion(
  api: Pick<TaskaApi, "deleteAccount"> & AccountWatch,
  challengeId: string,
  code: string,
  idempotencyKey: string,
): Promise<AccountDeletionOperation | null> {
  const before = phase;
  const account = api.currentAccountId();
  if (currentOwner(api) !== account) {
    if (phaseOwner === account) forgetAccountDeletion();
    throw new WorkspaceClosedError();
  }
  const attempt = {};
  activeSend = attempt;
  phaseOwner = account;
  phaseApi = api;
  const discardForeign = () => {
    const now = currentOwner(api);
    if (activeSend === attempt && (now === null || now === account)) return;
    if (activeSend === attempt) forgetAccountDeletion();
    throw new WorkspaceClosedError();
  };
  expiryTaken = false;
  setPhase("sending");
  watchAccount(api, account);
  let operation: AccountDeletionOperation | null;
  try {
    operation = await api.deleteAccount(challengeId, code, idempotencyKey, { afterUnknown: before === "lost" });
  } catch (error) {
    discardForeign();
    if (isAccountDeleting(error)) {
      settle({ kind: "started", operation: null });
      return null;
    }
    if (error instanceof DeletionUnconfirmedError) {
      settle({ kind: "unconfirmed" });
    } else if (isWorkspaceClosed(error)) {
      endWithoutOutcome(before);
      if (phase === "lost") watchAccount(api, account);
    } else if (leavesDeletionUnknown(error, before === "lost")) {
      endWithoutOutcome("lost");
      if (phase === "lost") watchAccount(api, account);
    } else {
      endWithoutOutcome("idle");
    }
    throw error;
  }
  discardForeign();
  if (operation !== null && operation.state === "FAILED") {
    endWithoutOutcome("idle");
    return operation;
  }
  settle({ kind: "started", operation });
  return null;
}

/** `/account-deleted` is on screen with `outcome` — held while it is, whatever remounts. */
export function showDeletionOutcome(outcome: DeletionOutcome): void {
  setHeld(outcome);
}

/** `/account-deleted` left: the outcome goes with it, and Back to it is `/login`. */
export function releaseDeletionOutcome(outcome: DeletionOutcome): void {
  if (held === outcome) {
    setHeld(null);
    if (phase === "idle") stopWatchingAccount();
  }
}

/**
 * `/account-deleted`'s local sign-out — once per outcome. The page is on
 * screen first, outside every company, so no guard meets a signed-out tab on
 * the way and no `/login` frame comes between (R11). Other tabs follow through
 * the session record, as they do any sign-out.
 */
export function signOutAfterDeletion(
  outcome: DeletionOutcome,
  api: Pick<TaskaApi, "logout"> & Partial<Pick<TaskaApi, "currentAccountId" | "observedAccountId">>,
  cleared: () => void,
): void {
  if (!deletionOutcomeBelongsTo(outcome, api) || signedOut.has(outcome)) return;
  signedOut.add(outcome);
  void api
    .logout(outcomeOwners.get(outcome) ?? undefined)
    .catch(() => undefined)
    .finally(() => {
      if (deletionOutcomeBelongsTo(outcome, api)) cleared();
    });
}

/** A deliberate Log out, and the tests: nothing of a deletion outlives the account that sent it. */
export function forgetAccountDeletion(): void {
  activeSend = null;
  phaseOwner = null;
  phaseApi = null;
  expiryTaken = false;
  stopWatchingAccount();
  const before = phase !== "idle" || held !== null;
  phase = "idle";
  held = null;
  if (before) changed();
}

/** The deletion's outcome is unknown and stays open (`lost`) — the panel keeps the press's key for it (NB1). */
export const accountDeletionLost = (): boolean => phase === "lost";
