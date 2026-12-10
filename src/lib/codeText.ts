/*
 * An emailed code's field and its «Send a new code» row (DESIGN.md §4.55 R1,
 * §4.56 S1): how a typed code is read, and the row's words. They lived in
 * `src/screens/accountText.ts` until TAS-510, whose code step (§4.58) is
 * shared with Taska Admin — which may not import the product's screens — and
 * are re-exported from there unchanged.
 */

/**
 * What a typed or pasted code is sent as (api-contract-guard Q6, precedent
 * `inviteTokenFromInput`): every whitespace character — the no-break space
 * included — and every dash taken out, and nothing else changed: no
 * truncation, no other digits converted. Whether it is a code at all is
 * `isWholeCode`'s.
 */
export function normalizeCode(value: string): string {
  return value.replace(/[\s\p{Pd}−]/gu, "");
}

/**
 * A normalized code the client may send: exactly eight ASCII digits, the
 * server's own pattern. Anything else is refused here, with no request, as
 * `CODE_NOT_RIGHT_TEXT` on Code (DESIGN.md §4.55 R3, release-reviewer H1b):
 * the server's 400 on a code's form comes before it looks the challenge up,
 * and would read as definite after a deletion's lost answer.
 */
export const isWholeCode = (value: string): boolean => /^[0-9]{8}$/.test(value);

export const RESEND_LABEL = "Send a new code";
/** S1, «можно»: no wait left — or none named; resends left, or their count unknown. */
export const RESEND_READY_HINT = "Didn’t get it? Check your spam folder, or send a new code.";
/** S1, «ожидание» — around the countdown: «You can send a new code in 0:42.» */
export const RESEND_WAIT_LEAD = "You can send a new code in";
/**
 * S1, «ожидание после раннего 429» — around the countdown. Since develop
 * `55021b13` the server tells an early resend (a wait) from the fourth
 * (`RESEND_LIMIT`, `isResendLimit`), so this one only waits.
 */
export const RESEND_TOO_MANY_LEAD = "Too many attempts. You can send a new code in";
export const CODE_MISSING_HINT = "Enter the code.";
/** R1: no status, a 408 or a 5xx — a new code may have gone even after the gateway answered (release-reviewer N1): the same key on the next press. */
export const CODE_RESEND_LOST_TEXT =
  "The server could not be reached, so a new code may or may not have been sent. Press Send a new code again to make sure.";
/** R1: any other refusal — with the server's words and id. */
export const RESEND_FAILED_TEXT = "A new code was not sent.";
