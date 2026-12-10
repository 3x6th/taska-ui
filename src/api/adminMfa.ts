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
 * branches on them. No `resendsRemaining`, no `attemptsRemaining` (asks B1,
 * B2).
 */
export interface AdminMfaChallenge {
  challengeId: string;
  purpose: string;
  delivery: string;
  expiresAt: string;
  maskedDestination: string;
  retryAfterSeconds: number;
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
  if (challengeId === null || purpose === null || delivery === null || expiresAt === null || maskedDestination === null) return null;
  if (typeof wait !== "number" || !Number.isSafeInteger(wait) || wait < 0) return null;
  return { challengeId, purpose, delivery, expiresAt, maskedDestination, retryAfterSeconds: wait };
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
 * outcome (B-1, ask B4): the server answers a key it already consumed — or a
 * challenge an earlier, lost press used up — with the same 401 as a wrong
 * code, so the sign-in may or may not have happened and this tab cannot know.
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
