import { createContext, useContext } from "react";

/**
 * The card's first entrance held back (TAS-503, DESIGN.md §4.41 «Preview в
 * полёте»): when `/join` is the first route `AuthShellFrame` opens on, the
 * logo, the card and the footnote wait — the glow and the theme toggle are
 * there — until the screen has its answers or 600 ms have passed, and then
 * enter once, in their final state. `held` is whether the frame is holding
 * them now; `release` lets them enter, once and for good. Outside such a
 * frame — any other first route, or a card already on screen — `held` is
 * `false` and `release` does nothing.
 */
export interface ShellEntranceHold {
  held: boolean;
  release: () => void;
}

const NO_HOLD: ShellEntranceHold = { held: false, release: () => {} };

export const ShellEntranceHoldContext = createContext<ShellEntranceHold>(NO_HOLD);

/** The frame's hold on the card's first entrance (see `ShellEntranceHold`). */
export function useShellEntranceHold(): ShellEntranceHold {
  return useContext(ShellEntranceHoldContext);
}
