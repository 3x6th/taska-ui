import { wasAnswered } from "../api/accountCredentials";
import { DeletionUnconfirmedError, isDefiniteDeletionRefusal, type AccountDeletionOperation } from "../api/accountDeletion";
import { isWorkspaceClosed } from "../api/errors";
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
 */

/** `/delete-account` — the door from `/companies` (art-director R17); a public route outside every company, guarded by the account session. */
export const DELETE_ACCOUNT_ROUTE = "/delete-account";
/** `/account-deleted` — the page after the 202, or after a deletion this tab could not confirm (R11, R12). */
export const ACCOUNT_DELETED_ROUTE = "/account-deleted";

export type DeletionOutcome = { kind: "started"; operation: AccountDeletionOperation | null } | { kind: "unconfirmed" };

type Phase = "idle" | "sending" | "lost";

let phase: Phase = "idle";
let held: DeletionOutcome | null = null;
/** The outcomes whose local sign-out has been made — once each, whatever remounts. */
const signedOut = new WeakSet<DeletionOutcome>();
const listeners = new Set<(outcome: DeletionOutcome) => void>();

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
  held = outcome;
  phase = "idle";
  for (const listener of [...listeners]) listener(outcome);
}

/**
 * The App's session-expiry handler asks first (B4, R12 amended): while a
 * deletion is out, the expiry is the deletion's to answer — taken, and nothing
 * else happens now; while a lost one is open, the expiry is the unconfirmed
 * variant. Answers whether it took the expiry.
 */
export function deletionTakesExpiry(): boolean {
  if (held !== null || phase === "sending") return true;
  if (phase === "lost") {
    settle({ kind: "unconfirmed" });
    return true;
  }
  return false;
}

/**
 * One press of «Delete account». Resolves with the operation when the 202
 * says `FAILED` — not deleted, nobody signed out — and with `null` once any
 * other 202 is held as `started`; rejects with what the screen draws:
 * `DeletionUnconfirmedError` (held as `unconfirmed` too), a refusal with its
 * status, or no answer at all, which leaves the deletion `lost`. A refusal that
 * is not definite (`isDefiniteDeletionRefusal`) leaves a lost one lost.
 * `WorkspaceClosedError` means nothing was sent, and changes nothing.
 */
export async function sendAccountDeletion(
  api: Pick<TaskaApi, "deleteAccount">,
  challengeId: string,
  code: string,
  idempotencyKey: string,
): Promise<AccountDeletionOperation | null> {
  const before = phase;
  phase = "sending";
  let operation: AccountDeletionOperation | null;
  try {
    operation = await api.deleteAccount(challengeId, code, idempotencyKey);
  } catch (error) {
    if (error instanceof DeletionUnconfirmedError) {
      settle({ kind: "unconfirmed" });
    } else if (isWorkspaceClosed(error)) {
      phase = before;
    } else if (!wasAnswered(error)) {
      phase = "lost";
    } else {
      phase = before === "lost" && !isDefiniteDeletionRefusal(error) ? "lost" : "idle";
    }
    throw error;
  }
  if (operation !== null && operation.state === "FAILED") {
    phase = "idle";
    return operation;
  }
  settle({ kind: "started", operation });
  return null;
}

/** `/account-deleted` is on screen with `outcome` — held while it is, whatever remounts. */
export function showDeletionOutcome(outcome: DeletionOutcome): void {
  held = outcome;
}

/** `/account-deleted` left: the outcome goes with it, and Back to it is `/login`. */
export function releaseDeletionOutcome(outcome: DeletionOutcome): void {
  if (held === outcome) held = null;
}

/**
 * `/account-deleted`'s local sign-out — once per outcome. The page is on
 * screen first, outside every company, so no guard meets a signed-out tab on
 * the way and no `/login` frame comes between (R11). Other tabs follow through
 * the session record, as they do any sign-out.
 */
export function signOutAfterDeletion(outcome: DeletionOutcome, api: Pick<TaskaApi, "logout">, cleared: () => void): void {
  if (signedOut.has(outcome)) return;
  signedOut.add(outcome);
  void api
    .logout()
    .catch(() => undefined)
    .finally(cleared);
}

/** A deliberate Log out, and the tests: nothing of a deletion outlives the account that sent it. */
export function forgetAccountDeletion(): void {
  phase = "idle";
  held = null;
}
