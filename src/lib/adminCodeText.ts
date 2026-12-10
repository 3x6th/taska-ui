import { AdminMfaUnconfirmedError, adminMfaOutcomeUnknown } from "../api/adminMfa";
import { apiErrorFacts, refusalCode, refusalRetryAfter } from "../api/errors";
import { formatLockDeadline } from "./accountLock";
import { retryAfterSeconds } from "./retryAfter";

/*
 * The words of a platform administrator's emailed sign-in code (TAS-510,
 * DESIGN.md §4.58), shared by the product's companies build and Taska Admin's
 * web session (§5.8 R8) — and which refusal of the three routes is which,
 * decided here once from the status and the code, never from the server's
 * words.
 */

export const ADMIN_CODE_TITLE = "Enter your sign-in code";
/** Empty Code, refused here with no request (§4.42). */
export const ADMIN_CODE_EMPTY_TEXT = "Enter the code.";
/** Not eight digits after spaces and dashes are taken out — and the server's 400 on the code's form, which the client never sends. */
export const ADMIN_CODE_FORMAT_TEXT = "Enter the 8-digit code from the email.";
/** D245: a mailbox the reader cannot open is nothing the server is told of — a standing line, not a state. */
export const ADMIN_CODE_MAILBOX_HINT =
  "No access to this mailbox? Another platform administrator or Taska’s operators can change your email. There’s no way to sign in without the code.";
export const ADMIN_CODE_VERIFY_LABEL = "Verify";
export const ADMIN_CODE_VERIFYING_LABEL = "Verifying";
export const ADMIN_CODE_START_OVER_LABEL = "Start over";

/** 401 `INVALID_MFA_CHALLENGE`: one answer for a wrong, expired, used, exhausted or stale challenge (ask B1) — one sentence naming them all. */
export const ADMIN_CODE_WRONG_TEXT =
  "That code didn’t work. Check it against the latest email and try again. If it still doesn’t, the code may have expired, run out of attempts or already been used — start over.";
/** A 401 to the same code sent again after an answer that never came (`AdminMfaUnconfirmedError`, ask B4). */
export const ADMIN_CODE_UNCONFIRMED_TEXT = "Taska couldn’t confirm this sign-in. Start over to get a new code.";
/** Verify got no answer, a 408 or a 5xx: the next Verify of the same code goes with the same key. */
export const ADMIN_CODE_VERIFY_LOST_TEXT =
  "The server could not be reached, so you may or may not be signed in. Press Verify again to make sure.";
/** Any other refusal of Verify — the server's words and the id beside it. */
export const ADMIN_CODE_VERIFY_FAILED_TEXT = "Sign-in didn’t finish.";

/** Resend's 401: the challenge is over. */
export const ADMIN_CODE_RESEND_DEAD_TEXT = "A new code wasn’t sent: this sign-in has expired or run out of attempts. Start over.";

/** The first step's 429 `MFA_RETRY_LATER` — no wait is named (ask B3), and none is made up. */
export const ADMIN_CODE_RETRY_LATER_TEXT = "Taska can’t send another sign-in code yet. Wait a few minutes, then sign in again.";
/** The first step's 401 `INVALID_MFA_CHALLENGE` and 403 `MFA_REQUIRED`: a role changed between the password and the answer. */
export const ADMIN_SIGN_IN_AGAIN_TEXT = "Sign-in didn’t finish. Sign in again.";

/** 403 `MFA_DESTINATION_UNVERIFIED` on any of the three routes (TAS-481). */
export const ADMIN_CODE_UNVERIFIED_TITLE = "This account can’t get a sign-in code";
export const ADMIN_CODE_UNVERIFIED_TEXT =
  "Taska signs platform administrators in with a code sent by email, and this account’s email address isn’t confirmed. Taska’s operators confirm it for a new administrator. If you can’t use it, another platform administrator or the operators can change it.";
export const ADMIN_CODE_BACK_LABEL = "Back to sign in";

/** The wait §4.31 falls back on after a 429 that names none — which no MFA refusal does (ask B3). */
export const ADMIN_CODE_FALLBACK_WAIT_S = 60;

/**
 * The sentence above Code: where the code went — the server's mask from the
 * latest answer, never the address typed — and until when it works, a clock on
 * the reader's own day (a date and a clock past it). Static: drawn once from
 * the answer, it does not tick, and nothing is decided by it.
 */
export function adminCodeSentText(challenge: { maskedDestination: string; expiresAt: string }, resent: boolean, now = new Date()): string {
  const where = resent
    ? `We sent a new code to ${challenge.maskedDestination}.`
    : `We sent an 8-digit code to ${challenge.maskedDestination}.`;
  const until = new Date(challenge.expiresAt);
  if (!Number.isFinite(until.getTime())) return where;
  return `${where} It works until ${formatLockDeadline(until, now).text}.`;
}

/** The hidden status line after a new code went out. */
export const adminCodeResentStatus = (maskedDestination: string) => `We sent a new code to ${maskedDestination}.`;

const isRefusal = (error: unknown, status: number, code: string) =>
  apiErrorFacts(error).status === status && refusalCode(error) === code;

/** 403 `MFA_DESTINATION_UNVERIFIED`, on any of the three routes. */
export const isMfaDestinationUnverified = (error: unknown) => isRefusal(error, 403, "MFA_DESTINATION_UNVERIFIED");

/** What a refused Verify is (§4.58 «Отказы подтверждения»), in the order it is read. */
export type AdminVerifyRefusal = "unconfirmed" | "unverified" | "lost" | "wrong" | "format" | "failed";

export function adminVerifyRefusal(error: unknown): AdminVerifyRefusal {
  if (error instanceof AdminMfaUnconfirmedError) return "unconfirmed";
  if (isMfaDestinationUnverified(error)) return "unverified";
  if (adminMfaOutcomeUnknown(error)) return "lost";
  const { status } = apiErrorFacts(error);
  const code = refusalCode(error);
  if (status === 401 && code === "INVALID_MFA_CHALLENGE") return "wrong";
  if (status === 400 && (code === "INVALID_MFA_CODE" || code === "VALIDATION_FAILED")) return "format";
  return "failed";
}

/** What a refused Send a new code is (§4.58 «Отказы повтора»), in the order it is read. */
export type AdminResendRefusal = "unverified" | "tooMany" | "lost" | "dead" | "failed";

export function adminResendRefusal(error: unknown): AdminResendRefusal {
  if (isMfaDestinationUnverified(error)) return "unverified";
  if (apiErrorFacts(error).status === 429) return "tooMany";
  if (adminMfaOutcomeUnknown(error)) return "lost";
  if (apiErrorFacts(error).status === 401) return "dead";
  return "failed";
}

/**
 * The seconds a refused resend's countdown runs for: any 429 (ask B3 — the
 * contract names no cause), its own wait when it ever names one, else the
 * minute (§4.31).
 */
export function adminResendWaitSeconds(error: unknown): number {
  return refusalRetryAfter(error) ?? retryAfterSeconds(error) ?? ADMIN_CODE_FALLBACK_WAIT_S;
}

/**
 * The first step's answers a web sign-in adds (§4.58 «Первый шаг»), or `null`
 * for a refusal the card already words — the lock (`isAccountLocked`, any 403
 * with `details.lockedUntil`), a 429 of another code, a wrong password.
 */
export type AdminFirstStepRefusal = "retryLater" | "unverified" | "again";

export function adminFirstStepRefusal(error: unknown): AdminFirstStepRefusal | null {
  if (isRefusal(error, 429, "MFA_RETRY_LATER")) return "retryLater";
  if (isMfaDestinationUnverified(error)) return "unverified";
  if (isRefusal(error, 401, "INVALID_MFA_CHALLENGE") || isRefusal(error, 403, "MFA_REQUIRED")) return "again";
  return null;
}

/** The sentence of a first-step refusal other than the unverified address, which is a block of its own. */
export const adminFirstStepText = (refusal: Exclude<AdminFirstStepRefusal, "unverified">) =>
  refusal === "retryLater" ? ADMIN_CODE_RETRY_LATER_TEXT : ADMIN_SIGN_IN_AGAIN_TEXT;

/** 403 `MFA_REQUIRED` on a read: a web session opened without the code (a role raised under it) — Taska Admin signs in again. */
export const isMfaRequired = (error: unknown) => isRefusal(error, 403, "MFA_REQUIRED");
