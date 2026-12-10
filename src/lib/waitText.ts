/*
 * The words of a wait (DESIGN.md §4.31): a static `{wait}` and the resend's
 * ticking m:ss. They lived in `src/screens/authText.ts` until TAS-510, whose
 * code step is shared with Taska Admin — which may not import the product's
 * screens — and are re-exported from there unchanged.
 */

/**
 * `{wait}` (§4.31): under 90 seconds in seconds ("1 second", "45 seconds"),
 * otherwise in whole minutes rounded up ("2 minutes"); no number at all — "a
 * few minutes". A static phrase, said once: it does not tick.
 */
export function formatWait(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return "a few minutes";
  if (seconds < 90) {
    const whole = Math.ceil(seconds);
    return `${whole} ${whole === 1 ? "second" : "seconds"}`;
  }
  return `${Math.ceil(seconds / 60)} minutes`;
}

/** `Too many attempts. Try again in {wait}.` — every 429 of sign-up and provider sign-in (§4.31). */
export function tooManyAttemptsText(seconds: number | null): string {
  return `Too many attempts. Try again in ${formatWait(seconds)}.`;
}

/** The resend countdown, m:ss — "0:42", "12:40" (§4.31). Whole seconds, rounded up, never negative. */
export function formatCountdown(milliseconds: number): string {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
