import { MalformedAnswerError } from "./accountCredentials";
import { apiErrorFacts, isWorkspaceClosed, refusalCode } from "./errors";
import type { TenantOperation } from "./tenants";

/*
 * Deleting the account (TAS-508): the B2B blueprint's three routes
 * (`docs/contract/b2b/b2b-openapi.yaml` at develop `758f8fc6`, byte-identical
 * at `a0499412`) — `GET /account/deletion-prerequisites`,
 * `POST /account/deletion-challenges` and `POST /account/deletion` — none of
 * them on the stand (404 «No static resource», 2026-11-20). The companies
 * build only; today's build refuses all three without a request.
 *
 * What a wire answer is narrowed to, and the bodies built field by field in
 * the blueprint's order, so a retry of one press with its key sends the same
 * bytes. Narrowed once, in `src/api/webSession.ts`, for both implementations.
 * The rules are api-contract-guard's pre-build verdict (B3, B4, B7) —
 * docs/ai/API-DIVERGENCE.md «TAS-508».
 */

/** A decimal count the blueprint allows (`^(0|[1-9][0-9]{0,18})$`). */
const DECIMAL = /^(0|[1-9][0-9]{0,18})$/;

/**
 * `DeletionPrerequisites` (200) as this build reads it. The counts are the
 * server's complete, authoritative numbers, kept as the strings it sent; the
 * id arrays are bounded samples (≤ 1000), deduplicated within each array and
 * never read as the whole set. `hasMore` is one flag for both arrays and is
 * kept only for what it is — the count less what could be named says the rest.
 */
export interface DeletionPrerequisites {
  allowed: boolean;
  policyReady: boolean;
  ownedTenantIds: string[];
  lastAdminTenantIds: string[];
  ownedTenantCount: string;
  lastAdminTenantCount: string;
  hasMore: boolean;
}

const ids = (value: unknown): string[] | null =>
  Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && item !== ""))] : null;

const count = (value: unknown): string | null => (typeof value === "string" && DECIMAL.test(value) ? value : null);

/**
 * The prerequisites, or `null` for a 200 that does not narrow (B7): `allowed`
 * or `policyReady` not a boolean, an id list that is not a list, a count that
 * is not the blueprint's decimal. Such an answer is the read failing — never a
 * way on.
 */
export function toDeletionPrerequisites(wire: unknown): DeletionPrerequisites | null {
  if (typeof wire !== "object" || wire === null) return null;
  const row = wire as Record<string, unknown>;
  if (typeof row.allowed !== "boolean" || typeof row.policyReady !== "boolean") return null;
  const ownedTenantIds = ids(row.ownedTenantIds);
  const lastAdminTenantIds = ids(row.lastAdminTenantIds);
  const ownedTenantCount = count(row.ownedTenantCount);
  const lastAdminTenantCount = count(row.lastAdminTenantCount);
  if (ownedTenantIds === null || lastAdminTenantIds === null || ownedTenantCount === null || lastAdminTenantCount === null) return null;
  return {
    allowed: row.allowed,
    policyReady: row.policyReady,
    ownedTenantIds,
    lastAdminTenantIds,
    ownedTenantCount,
    lastAdminTenantCount,
    hasMore: row.hasMore === true,
  };
}

/** One group of companies that stops the deletion: the server's count, and the ids it sampled. */
export interface DeletionBlockers {
  count: string;
  ids: readonly string[];
}

/**
 * What the screen draws from the read (art-director R4, first match wins, with
 * api-contract-guard B7's narrowing). The client never computes `allowed`:
 *
 * - `not-ready` — `policyReady` false, whatever else the answer holds;
 * - `blocked` — either count above zero;
 * - `refused` — `allowed` false with nothing to name (ask A157); and, failing
 *   closed, both counts zero while an id list is not empty — a sample the
 *   counts deny is no answer to go on with;
 * - `allowed` — only `allowed: true`, `policyReady: true` and both counts `"0"`.
 */
export type DeletionVerdict =
  | { kind: "not-ready" }
  | { kind: "blocked"; owned: DeletionBlockers; lastAdmin: DeletionBlockers }
  | { kind: "refused" }
  | { kind: "allowed" };

export function deletionVerdict(prerequisites: DeletionPrerequisites): DeletionVerdict {
  if (!prerequisites.policyReady) return { kind: "not-ready" };
  if (prerequisites.ownedTenantCount !== "0" || prerequisites.lastAdminTenantCount !== "0") {
    return {
      kind: "blocked",
      owned: { count: prerequisites.ownedTenantCount, ids: prerequisites.ownedTenantIds },
      lastAdmin: { count: prerequisites.lastAdminTenantCount, ids: prerequisites.lastAdminTenantIds },
    };
  }
  if (!prerequisites.allowed) return { kind: "refused" };
  if (prerequisites.ownedTenantIds.length > 0 || prerequisites.lastAdminTenantIds.length > 0) return { kind: "refused" };
  return { kind: "allowed" };
}

/**
 * The 202's `Operation`, or `null` for one that does not narrow — which is
 * **still accepted** (B3b): the server took the deletion, and reading an
 * unreadable answer as «not deleted» would be a false claim. Never read
 * `type`; `createdAt` is not drawn (art-director R11).
 */
export type AccountDeletionOperation = TenantOperation;

/* ------------------------------------------------------------------ bodies */

/**
 * `DeletionChallengeRequest`. **Email only** (api-contract-guard B1, ask
 * A152): no read says which channels exist, and the only Telegram link the
 * product has is a company's — so the body is always `{channel: "EMAIL"}`.
 */
export interface DeletionChallengeBody {
  channel: "EMAIL" | "TELEGRAM";
}

export const deletionChallengeBody = (): DeletionChallengeBody => ({ channel: "EMAIL" });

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
 * Whether a refusal of `deleteAccount` is definite enough to be drawn as one
 * after an earlier press of the same deletion got an unknown answer (B4): a
 * 400, 404, 409 or 422, or a 503 `POLICY_NOT_CONFIGURED`. Anything else — a
 * 403, 429, 408, 5xx — says nothing about whether the earlier one landed.
 */
export function isDefiniteDeletionRefusal(error: unknown): boolean {
  const { status } = apiErrorFacts(error);
  if (status === 400 || status === 404 || status === 409 || status === 422) return true;
  return status === 503 && refusalCode(error) === "POLICY_NOT_CONFIGURED";
}

/**
 * An answer to either command that leaves its outcome unknown
 * (api-contract-guard build NB1; README §7's transient rule; the leave flow's
 * precedent, guard M4 on TAS-502): no HTTP status at all, a 408, or a 5xx —
 * the gateway answers a gRPC deadline 503 `DEPENDENCY_UNAVAILABLE`, which may
 * come after the command was accepted. **Except 503 `POLICY_NOT_CONFIGURED`**,
 * which the blueprint answers before anything is done (contracts README §10):
 * that one is definite. A client error of its own is never one —
 * `WorkspaceClosedError` (nothing left), `DeletionUnconfirmedError`, an
 * answer this build could not read (`MalformedAnswerError`). The press is
 * retried with the same key and body; the screen says «may or may not».
 */
export function isUnknownAnswer(error: unknown): boolean {
  if (error instanceof MalformedAnswerError || error instanceof DeletionUnconfirmedError || isWorkspaceClosed(error)) return false;
  const { status } = apiErrorFacts(error);
  if (status === null || status === 408) return true;
  if (status < 500) return false;
  return !(status === 503 && refusalCode(error) === "POLICY_NOT_CONFIGURED");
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
