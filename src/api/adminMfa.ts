import { MalformedAnswerError } from "./accountCredentials";
import { apiErrorFacts } from "./errors";

/*
 * A GLOBAL_ADMIN's second factor on a web sign-in (TAS-510; backend TAS-328,
 * develop `13e240d2`; api-contract-guard's pre-build review): after the
 * password, `POST /auth/web-sessions` answers a challenge instead of a
 * session, a code goes to the account's confirmed address, and
 * `POST /auth/mfa/challenges/{challengeId}/verify` with that code opens the
 * session. `…/resend` sends a new code inside the same challenge. All three
 * are public routes: no bearer, an `Idempotency-Key` each.
 */

/**
 * `MfaChallenge`, narrowed: every field is required by the contract.
 * `expiresAt` is absolute and never extended (issue + 600 s);
 * `retryAfterSeconds` is relative — counted from the answer's arrival, never
 * against the local clock; `maskedDestination` is the server's mask of the
 * address the code went to, the only address the code step prints. `purpose`
 * (`ADMIN_LOGIN`) and `delivery` (`EMAIL`) are read as plain strings: nothing
 * branches on them. `resendsRemaining` (TAS-592, develop `38459ba2`, required,
 * 0–3) is how many more codes this challenge may send; `attemptsRemaining`
 * comes only with a wrong code's refusal (`adminMfaAttemptsRemaining`).
 */
export interface AdminMfaChallenge {
  challengeId: string;
  purpose: string;
  delivery: string;
  expiresAt: string;
  maskedDestination: string;
  retryAfterSeconds: number;
  resendsRemaining: number;
}

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/** The challenge, or `null` for an answer that is not a whole one. */
export function toAdminMfaChallenge(wire: unknown): AdminMfaChallenge | null {
  if (typeof wire !== "object" || wire === null) return null;
  const row = wire as Record<string, unknown>;
  const challengeId = text(row.challengeId);
  const purpose = text(row.purpose);
  const delivery = text(row.delivery);
  const expiresAt = text(row.expiresAt);
  const maskedDestination = text(row.maskedDestination);
  const wait = row.retryAfterSeconds;
  const resends = row.resendsRemaining;
  if (challengeId === null || purpose === null || delivery === null || expiresAt === null || maskedDestination === null) return null;
  if (typeof wait !== "number" || !Number.isSafeInteger(wait) || wait < 0) return null;
  if (typeof resends !== "number" || !Number.isInteger(resends) || resends < 0 || resends > 3) return null;
  return { challengeId, purpose, delivery, expiresAt, maskedDestination, retryAfterSeconds: wait, resendsRemaining: resends };
}

/**
 * Why a verify was refused 401 `INVALID_MFA_CHALLENGE` (TAS-592, backend
 * TAS-566 `AdminMfaStore` at develop `38459ba2`): `details.reason`, one of
 * the five the contract names, else `null` — an older server, or a reason
 * this build does not know, which keeps §4.58's one sentence.
 */
export type AdminMfaChallengeReason = "CODE_MISMATCH" | "ATTEMPTS_EXHAUSTED" | "EXPIRED" | "CONSUMED" | "STALE";

const CHALLENGE_REASONS: readonly AdminMfaChallengeReason[] = ["CODE_MISMATCH", "ATTEMPTS_EXHAUSTED", "EXPIRED", "CONSUMED", "STALE"];

export function adminMfaChallengeReason(error: unknown): AdminMfaChallengeReason | null {
  const { details } = apiErrorFacts(error);
  const reason = details !== null && Object.hasOwn(details, "reason") ? details.reason : null;
  return CHALLENGE_REASONS.find((known) => known === reason) ?? null;
}

/** `details.attemptsRemaining` of a `CODE_MISMATCH` — a string on the wire, 1–4; `null` for anything else. */
export function adminMfaAttemptsRemaining(error: unknown): number | null {
  if (adminMfaChallengeReason(error) !== "CODE_MISMATCH") return null;
  const { details } = apiErrorFacts(error);
  const raw = details !== null && Object.hasOwn(details, "attemptsRemaining") ? details.attemptsRemaining : null;
  return raw !== null && /^[1-4]$/.test(raw) ? Number(raw) : null;
}

/** A resend's 429 `MFA_RETRY_LATER` with `details.reason` `RESEND_LIMIT`: no more codes for this challenge. */
export function isResendLimit(error: unknown): boolean {
  const { status, details } = apiErrorFacts(error);
  return status === 429 && details !== null && Object.hasOwn(details, "reason") && details.reason === "RESEND_LIMIT";
}

/**
 * The outcome of a verify or a resend is unknown (DESIGN.md §4.58, B-1): no
 * status, a 408 or any 5xx — the gateway can answer its 10-s deadline after
 * the command ran, and a resend's 503 `MFA_RETRY_LATER` asks for the same key
 * again. The next press of the same code — or of Send a new code — goes with
 * the same key. An answer this build could not read was answered.
 */
export function adminMfaOutcomeUnknown(error: unknown): boolean {
  if (error instanceof AdminMfaUnconfirmedError || error instanceof MalformedAnswerError) return false;
  const { status } = apiErrorFacts(error);
  return status === null || status === 408 || status >= 500;
}

/**
 * A 401 to a verify whose earlier press of the same challenge had an unknown
 * outcome (B-1, ask B4), **when the 401 names no reason**: since develop
 * `38459ba2` (TAS-566) the server answers the key of a lost success 409
 * `MFA_ALREADY_VERIFIED` and a lost refusal with its own reason, so only a
 * reasonless 401 — an older server's — leaves the sign-in unknown.
 * Never «that code didn't work»: the step says it couldn't confirm, and to
 * start over. The client's own reading — its message is empty, so no status
 * or code is found in it — with the 401's request id beside it.
 */
export class AdminMfaUnconfirmedError extends Error {
  constructor(readonly requestId: string | null) {
    super("");
    this.name = "AdminMfaUnconfirmedError";
  }
}
