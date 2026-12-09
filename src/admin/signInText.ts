import { apiErrorFacts, isAccountLocked } from "../api/errors";
import { lockedUntilOf } from "../lib/accountLock";
import { retryAfterSeconds } from "../lib/retryAfter";

/**
 * Why Taska Admin's sign-in was refused, in the order the answers are read:
 *
 * - `locked` — `PERMISSION_DENIED` on `POST /auth/login` with a deadline the
 *   lock reader can find (`lib/accountLock`), drawn as the product's sign-in
 *   draws it: the deadline, then «Try again later.»;
 * - `tooMany` — a 429, with the wait `details.retryAfterSeconds` states
 *   (`lib/retryAfter`), or none;
 * - `unreachable` — no answer at all: a thrown `TypeError` from `fetch` carries
 *   neither a status nor a code;
 * - `refused` — anything else, in the server's own words, as the product's
 *   sign-in prints them.
 */
export type SignInRefusal =
  | { kind: "locked"; until: Date }
  | { kind: "tooMany"; seconds: number | null }
  | { kind: "unreachable" }
  | { kind: "refused"; message: string };

export function signInRefusal(error: unknown): SignInRefusal {
  const { status, code, message } = apiErrorFacts(error);
  const until = isAccountLocked(error) ? lockedUntilOf(error) : null;
  if (until !== null) return { kind: "locked", until };
  if (status === 429 || code === "RESOURCE_EXHAUSTED") return { kind: "tooMany", seconds: retryAfterSeconds(error) };
  if (status === null && code === null) return { kind: "unreachable" };
  return { kind: "refused", message: message ?? "Sign-in failed." };
}

/**
 * The sentence for every refusal but the lock, whose two lines are markup.
 * The 429's wait is the server's number at the moment it answered — no
 * countdown — in seconds under a minute and a half, in whole minutes past it.
 */
export function signInRefusalText(refusal: Exclude<SignInRefusal, { kind: "locked" }>): string {
  if (refusal.kind === "unreachable") return "Couldn’t reach Taska. Check your connection and try again.";
  if (refusal.kind === "refused") return refusal.message;
  const { seconds } = refusal;
  const wait =
    seconds === null
      ? "a minute"
      : seconds < 90
        ? `${seconds} ${seconds === 1 ? "second" : "seconds"}`
        : `${Math.ceil(seconds / 60)} minutes`;
  return `Too many sign-in attempts. Try again in ${wait}.`;
}
