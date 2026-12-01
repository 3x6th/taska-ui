/*
 * DESIGN.md §7 «Программный фокус после указателя» (TAS-414): focus that
 * script puts on a non-control — an `h1` or an `h2` with `tabIndex=-1`, a
 * lead — is placed with `focusVisible: false` when the last input was a press
 * of a pointer or a touch, so WebKit draws no ring around what was only
 * tapped; after the keyboard the ring is wanted.
 *
 * One listener pair for the document, installed on first import and never
 * removed: the press that leads to a new screen happens before that screen
 * mounts, so a listener of the screen's own would never hear it. Capture
 * phase, so the press is counted before whatever it activates runs.
 */

let pointer = false;

if (typeof document !== "undefined") {
  document.addEventListener(
    "pointerdown",
    () => {
      pointer = true;
    },
    true,
  );
  document.addEventListener(
    "keydown",
    () => {
      pointer = false;
    },
    true,
  );
}

/** Focus on a non-control, the ring only after the keyboard. Browsers without the option decide for themselves. */
export function focusNonControl(node: HTMLElement | null | undefined): void {
  node?.focus({ focusVisible: !pointer } as FocusOptions);
}
