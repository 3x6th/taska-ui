import { brand } from "./brand";
import { useSyncExternalStore } from "react";
import type { SignOutResult } from "../api/TaskaApi";

/*
 * The line a sign-out leaves on the sign-in card when the server did not
 * confirm the session ended (TAS-592, DESIGN.md §4.59 R2). In this page's
 * memory only — never written to storage, so a reload forgets it — and gone
 * with the next sign-in. Shared by both apps, each with its own copy of this
 * module's state.
 */

export const SIGN_OUT_UNCONFIRMED_TEXT =
  `You’re signed out on this device. ${brand().name} couldn’t confirm the session ended on the server — it ends on its own when it expires.`;

export interface SignOutNotice {
  requestId: string | null;
}

let held: SignOutNotice | null = null;
const listeners = new Set<() => void>();

const changed = () => {
  for (const listener of [...listeners]) listener();
};

/** What a sign-out said: its line held when it was unconfirmed, any earlier one dropped when it was not. */
export function holdSignOutOutcome(result: SignOutResult): void {
  const next = result.unconfirmed === null ? null : { requestId: result.unconfirmed.requestId };
  if (next === null && held === null) return;
  held = next;
  changed();
}

/** The next sign-in, and the tests: the line goes. */
export function forgetSignOutNotice(): void {
  if (held === null) return;
  held = null;
  changed();
}

export function signOutNotice(): SignOutNotice | null {
  return held;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The held line, re-read when a sign-out's answer arrives after the sign-in card is already on screen. */
export function useSignOutNotice(): SignOutNotice | null {
  return useSyncExternalStore(subscribe, signOutNotice, signOutNotice);
}
