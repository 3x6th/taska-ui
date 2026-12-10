import { MalformedAnswerError, type ConfirmationChallengeView } from "./accountCredentials";
import { apiErrorFacts, isWorkspaceClosed, refusalCode } from "./errors";
import type { TenantOperation } from "./tenants";

/*
 * Deleting the account (TAS-508; TAS-559 at develop `270ac16d`, TAS-461): the
 * gateway's three routes — `GET /account/deletion-prerequisites`,
 * `POST /account/deletion-challenges` and `POST /account/deletion`. The
 * companies build only; today's build refuses all three without a request.
 *
 * What a wire answer is narrowed to, and the bodies built field by field in
 * the contract's order, so a retry of one press with its key sends the same
 * bytes. Narrowed once, in `src/api/webSession.ts`, for both implementations.
 * The rules are api-contract-guard's (TAS-508 B3, B4, B7; TAS-559 3.1–3.5) —
 * docs/ai/API-DIVERGENCE.md «TAS-508», «TAS-559».
 */

/** A decimal count the contract allows (`^(0|[1-9][0-9]{0,18})$`). */
const DECIMAL = /^(0|[1-9][0-9]{0,18})$/;

/** A channel the code can be asked for on (`AccountDeletionStartRequestDto.channel`). */
export type DeletionChannelName = "EMAIL" | "TELEGRAM";

/**
 * One `channels[]` entry as read (guard 3.1): its channel, kept as sent, and
 * its mask, or `null` for one the answer did not carry. Since develop
 * `55021b13` the server sends no mask for TELEGRAM (`AccountDeletionStore`
 * clears it); one that ever came would be kept here as it came and **never
 * printed** — the screens say «your Telegram» (DESIGN.md §4.56 S8).
 */
export interface DeletionChannel {
  channel: string;
  maskedDestination: string | null;
}

/** One of the channels the screen offers — EMAIL and TELEGRAM only, EMAIL first. */
export interface OfferedChannel {
  channel: DeletionChannelName;
  maskedDestination: string | null;
}

/**
 * One of `ownedTenants`: a company the account owns, by id, with the name the
 * server sent (`''` allowed — drawn as «Unnamed company»), its lifecycle (open:
 * not drawn) and the ways out the server names (`resolutions`: TRANSFER,
 * CANCEL_CREATION, WAIT_FOR_DELETION, DELETE — an unknown one kept, and drawn
 * as none).
 */
export interface OwnedTenant {
  id: string;
  name: string;
  lifecycle: string | null;
  resolutions: readonly string[];
}

/** One of `lastAdminTenants`: a company where the account is the only active admin. */
export interface AdminTenant {
  id: string;
  name: string;
}

/**
 * `AccountDeletionPrerequisitesDto` (200) as this build reads it. The counts
 * are the server's complete, authoritative numbers, kept as the strings it
 * sent; the id arrays and the named arrays are bounded samples (≤ 1000),
 * deduplicated within each array and never read as the whole set. `hasMore` is
 * kept only for what it is — the count less what could be named says the
 * rest. `reason` is `null` for `''`; a value this build does not know is kept
 * and never drawn.
 */
export interface DeletionPrerequisites {
  allowed: boolean;
  policyReady: boolean;
  ownedTenantIds: string[];
  lastAdminTenantIds: string[];
  ownedTenantCount: string;
  lastAdminTenantCount: string;
  hasMore: boolean;
  reason: string | null;
  channels: DeletionChannel[];
  ownedTenants: OwnedTenant[];
  lastAdminTenants: AdminTenant[];
}

const ids = (value: unknown): string[] | null =>
  Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && item !== ""))] : null;

const count = (value: unknown): string | null => (typeof value === "string" && DECIMAL.test(value) ? value : null);

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** A required array of objects, each narrowed by `row` (a `null` drops the entry), the first of each `key` kept; `null` when it is not an array. */
function rows<T>(value: unknown, row: (item: Record<string, unknown>) => T | null, key: (item: T) => string): T[] | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  const kept: T[] = [];
  for (const item of value) {
    const fields = record(item);
    const narrowed = fields === null ? null : row(fields);
    if (narrowed === null || seen.has(key(narrowed))) continue;
    seen.add(key(narrowed));
    kept.push(narrowed);
  }
  return kept;
}

const channelRow = (item: Record<string, unknown>): DeletionChannel | null => {
  const channel = text(item.channel);
  return channel === null ? null : { channel, maskedDestination: text(item.maskedDestination) };
};

const ownedRow = (item: Record<string, unknown>): OwnedTenant | null => {
  const id = text(item.id);
  if (id === null) return null;
  const resolutions = Array.isArray(item.resolutions)
    ? [...new Set(item.resolutions.filter((value): value is string => typeof value === "string" && value !== ""))]
    : [];
  return { id, name: typeof item.name === "string" ? item.name : "", lifecycle: text(item.lifecycle), resolutions };
};

const adminRow = (item: Record<string, unknown>): AdminTenant | null => {
  const id = text(item.id);
  return id === null ? null : { id, name: typeof item.name === "string" ? item.name : "" };
};

/**
 * The prerequisites, or `null` for a 200 that does not narrow (TAS-508 B7,
 * TAS-559 guard 3.1): `allowed` or `policyReady` not a boolean, an id list,
 * `channels`, `ownedTenants` or `lastAdminTenants` that is not a list, a count
 * that is not the contract's decimal. Such an answer is the read failing —
 * never a way on. Inside the lists an entry that cannot be read is dropped.
 */
export function toDeletionPrerequisites(wire: unknown): DeletionPrerequisites | null {
  const row = record(wire);
  if (row === null) return null;
  if (typeof row.allowed !== "boolean" || typeof row.policyReady !== "boolean") return null;
  const ownedTenantIds = ids(row.ownedTenantIds);
  const lastAdminTenantIds = ids(row.lastAdminTenantIds);
  const ownedTenantCount = count(row.ownedTenantCount);
  const lastAdminTenantCount = count(row.lastAdminTenantCount);
  const channels = rows(row.channels, channelRow, (item) => item.channel);
  const ownedTenants = rows(row.ownedTenants, ownedRow, (item) => item.id);
  const lastAdminTenants = rows(row.lastAdminTenants, adminRow, (item) => item.id);
  if (
    ownedTenantIds === null ||
    lastAdminTenantIds === null ||
    ownedTenantCount === null ||
    lastAdminTenantCount === null ||
    channels === null ||
    ownedTenants === null ||
    lastAdminTenants === null
  ) {
    return null;
  }
  return {
    allowed: row.allowed,
    policyReady: row.policyReady,
    ownedTenantIds,
    lastAdminTenantIds,
    ownedTenantCount,
    lastAdminTenantCount,
    hasMore: row.hasMore === true,
    reason: text(row.reason),
    channels,
    ownedTenants,
    lastAdminTenants,
  };
}

/** One group of companies that stops the deletion: the server's count, and the companies it named. */
export interface DeletionBlockers<Row> {
  count: string;
  rows: readonly Row[];
}

/**
 * What the screen draws from the read (DESIGN.md §4.55 R6, first match wins,
 * with api-contract-guard's narrowing, TAS-508 B7 and TAS-559 3.2). The client
 * never computes `allowed`:
 *
 * - `deleting` — `reason` is `ACCOUNT_DELETING`, whatever else the answer holds;
 * - `not-ready` — `policyReady` false; and, failing closed, allowed with
 *   neither EMAIL nor TELEGRAM listed. Since develop `13e240d2` (TAS-564 B10,
 *   §4.55 R6 as amended by §4.57 R13) the read lists only the channels that
 *   can carry a code and answers `policyReady: false` when none can, so a
 *   200 never reaches «no channel»; a channel that stops being ready between
 *   the read and Send code is the challenge's 503 `POLICY_NOT_CONFIGURED`
 *   (§4.56 S6), which the screen still handles;
 * - `blocked` — either count above zero, with the companies it named;
 * - `refused` — `allowed` false with nothing to name (`INVALID_STATE`, and an
 *   `OWNER_MEMBERSHIP_PROTECTED` or `LAST_ADMIN` beside zero counts); and,
 *   failing closed, both counts zero while any sample is not empty — a sample
 *   the counts deny is no answer to go on with;
 * - `allowed` — only `allowed: true`, `policyReady: true` and both counts
 *   `"0"`, with the channels offered, EMAIL first.
 */
export type DeletionVerdict =
  | { kind: "deleting" }
  | { kind: "not-ready" }
  | { kind: "blocked"; owned: DeletionBlockers<OwnedTenant>; lastAdmin: DeletionBlockers<AdminTenant> }
  | { kind: "refused" }
  | { kind: "allowed"; channels: readonly OfferedChannel[] };

export function deletionVerdict(prerequisites: DeletionPrerequisites): DeletionVerdict {
  if (prerequisites.reason === "ACCOUNT_DELETING") return { kind: "deleting" };
  if (!prerequisites.policyReady) return { kind: "not-ready" };
  if (prerequisites.ownedTenantCount !== "0" || prerequisites.lastAdminTenantCount !== "0") {
    return {
      kind: "blocked",
      owned: { count: prerequisites.ownedTenantCount, rows: prerequisites.ownedTenants },
      lastAdmin: { count: prerequisites.lastAdminTenantCount, rows: prerequisites.lastAdminTenants },
    };
  }
  if (!prerequisites.allowed) return { kind: "refused" };
  const sampled =
    prerequisites.ownedTenantIds.length > 0 ||
    prerequisites.lastAdminTenantIds.length > 0 ||
    prerequisites.ownedTenants.length > 0 ||
    prerequisites.lastAdminTenants.length > 0;
  if (sampled) return { kind: "refused" };
  const channels = (["EMAIL", "TELEGRAM"] as const).flatMap((name): OfferedChannel[] => {
    const found = prerequisites.channels.find((item) => item.channel === name);
    return found === undefined ? [] : [{ channel: name, maskedDestination: found.maskedDestination }];
  });
  return channels.length === 0 ? { kind: "not-ready" } : { kind: "allowed", channels };
}

/**
 * The 202's `Operation`, or `null` for one that does not narrow — which is
 * **still accepted** (B3b): the server took the deletion, and reading an
 * unreadable answer as «not deleted» would be a false claim. Never read
 * `type`; `createdAt` is not drawn (art-director R11).
 */
export type AccountDeletionOperation = TenantOperation;

/**
 * `AccountDeletionChallengeDto` (201) as the code step draws it — its own type,
 * not the email change's (guard 2.2): it has no `retryAfterSeconds`, and there
 * is no resend of it. `maskedDestination` of a TELEGRAM challenge is never
 * printed (DESIGN.md §4.56 S8).
 */
export type AccountDeletionChallenge = ConfirmationChallengeView;

/* ------------------------------------------------------------------ bodies */

/**
 * `AccountDeletionStartRequestDto` — the channel the reader chose among the
 * read's `channels` (TAS-559 guard 3.3, DESIGN.md §4.55 R10).
 */
export interface DeletionChallengeBody {
  channel: DeletionChannelName;
}

export const deletionChallengeBody = (channel: DeletionChannelName): DeletionChallengeBody => ({ channel });

/** `DeleteAccountRequest` — `confirmed` is `enum [true]`: the screen sends it only once the box is ticked, and never `false`. */
export interface DeleteAccountBody {
  challengeId: string;
  code: string;
  confirmed: true;
}

export const deleteAccountBody = (challengeId: string, code: string): DeleteAccountBody => ({ challengeId, code, confirmed: true });

/** What the caller knows of this deletion that the session layer cannot (build note 1). */
export interface DeleteAccountOptions {
  /** An earlier press of this deletion got an unknown answer: a 401 now may be the deletion's own revocation. */
  afterUnknown?: boolean;
}

/* ----------------------------------------------------------- the refusals */

/**
 * A deletion whose outcome this tab cannot know (api-contract-guard B4, build
 * note 1): after the request left, the account's epoch moved (a sign-out, an
 * expiry or another account, here or in another tab), or — once an earlier
 * press of the same deletion got an unknown answer — any 401 or a refused
 * renewal; and no 202 arrived. The account may or may not be deleted;
 * the screen says exactly that and signs this browser out, never «not
 * deleted». The client's own reading, so its message is empty: no status, code
 * or request id is found in it, and it is not `WorkspaceClosedError`.
 */
export class DeletionUnconfirmedError extends Error {
  constructor() {
    super("");
    this.name = "DeletionUnconfirmedError";
  }
}

/**
 * What a 5xx of a deletion command says about its own outcome (develop
 * `55021b13`, `GatewayErrorHandler`; DESIGN.md §4.56 S6, guard N-2): every
 * 503 and 504 of these routes carries `details.outcome` — `NOT_APPLIED`
 * (nothing was done: definite), `UNKNOWN` (it may have been). Absent — a
 * gateway before `55021b13`, or a 5xx it does not stamp — the code decides,
 * as before: 503 `POLICY_NOT_CONFIGURED` is definite, anything else unknown.
 */
function serverOutcome(error: unknown): "definite" | "unknown" {
  const { details } = apiErrorFacts(error);
  const outcome = details !== null && Object.hasOwn(details, "outcome") ? details.outcome : null;
  if (outcome === "NOT_APPLIED") return "definite";
  if (outcome === "UNKNOWN") return "unknown";
  return apiErrorFacts(error).status === 503 && refusalCode(error) === "POLICY_NOT_CONFIGURED" ? "definite" : "unknown";
}

/**
 * Whether a refusal of `deleteAccount` is definite enough to be drawn as one
 * after an earlier press of the same deletion got an unknown answer (B4): a
 * 400, 404, 409 or 422, or a 5xx that says nothing was done (`serverOutcome`:
 * `details.outcome` `NOT_APPLIED`, or with none a 503 `POLICY_NOT_CONFIGURED`).
 * Anything else — a 403, 429, 408, another 5xx — says nothing about whether
 * the earlier one landed. A 404 on the challenge of that earlier press never
 * gets here: the session layer answers it `DeletionUnconfirmedError` first
 * (DESIGN.md §4.55 «404 после неизвестного исхода»: the server gives a 404 to
 * a bearer it cannot verify and after 24 hours — by design, B9 answered in part).
 */
export function isDefiniteDeletionRefusal(error: unknown): boolean {
  const { status } = apiErrorFacts(error);
  if (status === 400 || status === 404 || status === 409 || status === 422) return true;
  return status !== null && status >= 500 && serverOutcome(error) === "definite";
}

/**
 * 409 `ACCOUNT_DELETING` (develop `55021b13`, `AccountDeletionStore`;
 * DESIGN.md §4.56 S5): a deletion of this account is already under way. On
 * Delete account that is the deletion accepted — an earlier press of it, the
 * same bearer with another code, or another live session of the account; on
 * Send code, no code was sent because there is nothing left to confirm.
 */
export const isAccountDeleting = (error: unknown): boolean =>
  apiErrorFacts(error).status === 409 && refusalCode(error) === "ACCOUNT_DELETING";

/**
 * 503 `POLICY_NOT_CONFIGURED` that did nothing (DESIGN.md §4.56 S6): the
 * policy is not set up, or — since develop `55021b13` — the channel asked for
 * cannot carry a code yet. `details.outcome` `NOT_APPLIED` or none; one that
 * says `UNKNOWN` is not this.
 */
export const isPolicyNotConfigured = (error: unknown): boolean =>
  apiErrorFacts(error).status === 503 && refusalCode(error) === "POLICY_NOT_CONFIGURED" && serverOutcome(error) === "definite";

/**
 * An answer to either command that leaves its outcome unknown
 * (api-contract-guard build NB1; README §7's transient rule; the leave flow's
 * precedent, guard M4 on TAS-502): no HTTP status at all, a 408, or a 5xx —
 * the gateway answers a command's gRPC deadline 504 (TAS-461; before it, 503
 * `DEPENDENCY_UNAVAILABLE`, A160), and a timed-out dependency 503
 * `DEPENDENCY_UNAVAILABLE`, either of which may come after the command was
 * accepted. **Except a 5xx that says nothing was done** (`serverOutcome`):
 * `details.outcome` `NOT_APPLIED` since develop `55021b13`, or with no
 * outcome a 503 `POLICY_NOT_CONFIGURED`, which the server answers before
 * anything is done — those are definite; and `UNKNOWN` is unknown whatever
 * the code. A client error of its own is never one — `WorkspaceClosedError`
 * (nothing left), `DeletionUnconfirmedError`, an answer this build could not
 * read (`MalformedAnswerError`). The press is retried with the same key and
 * body; the screen says «may or may not».
 */
export function isUnknownAnswer(error: unknown): boolean {
  if (error instanceof MalformedAnswerError || error instanceof DeletionUnconfirmedError || isWorkspaceClosed(error)) return false;
  const { status } = apiErrorFacts(error);
  if (status === null || status === 408) return true;
  if (status < 500) return false;
  return serverOutcome(error) === "unknown";
}

/**
 * Whether the deletion's outcome is still unknown after this refusal: an
 * unknown answer, or — when an earlier press of it already got one — any
 * refusal that is not definite (`isDefiniteDeletionRefusal`). Then the
 * deletion stays `lost`, the next press goes with the same key and body, and
 * the screen never says «not deleted».
 */
export function leavesDeletionUnknown(error: unknown, afterUnknown: boolean): boolean {
  if (isUnknownAnswer(error)) return true;
  return afterUnknown && !isDefiniteDeletionRefusal(error);
}
