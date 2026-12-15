import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";

/**
 * Where HRB-42 is on the page (TAS-611, DESIGN.md §5.11), read from the scroll
 * position of the transition strips and from nothing else: no clock, no
 * animation of its own.
 */

/**
 * When the one travelling card is drawn instead of a card per chapter: there
 * are lanes to cross, the reader has not asked for less motion, and there is a
 * script. `welcome.css` gives the strips the height of a crossing under the
 * same words, so the page does not move when the script takes over; a browser
 * that does not know `scripting` gets the chapters' own cards in both.
 */
export const TRAVEL_QUERY =
  "(min-width: 1080px) and (prefers-reduced-motion: no-preference) and (scripting: enabled)";

/**
 * A link to a chapter is followed as the page arrives, before the webfont
 * changes the height of everything above it; once the font is in, the chapter
 * is put back under the column heads — unless the reader has already gone on.
 * From then on a press on a link scrolls smoothly (`[data-settled]`).
 */
export function useChapterLink(): void {
  useEffect(() => {
    const chapter = document.getElementById(window.location.hash.slice(1));
    const gestures = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    let waiting = true;
    const leave = () => {
      waiting = false;
      gestures.forEach((gesture) => window.removeEventListener(gesture, leave));
    };
    gestures.forEach((gesture) => window.addEventListener(gesture, leave, { passive: true }));
    // `ready` is a promise already kept until a layout has asked for the font.
    document.body.getBoundingClientRect();
    void document.fonts?.ready.then(() => {
      if (waiting) chapter?.scrollIntoView({ behavior: "instant" });
      leave();
      document.documentElement.dataset.settled = "";
    });
    return leave;
  }, []);
}

/** `false` in the printed markup and on the first render, so hydration compares equal. */
export function useTravels(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(TRAVEL_QUERY);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(TRAVEL_QUERY).matches,
    () => false,
  );
}

/**
 * How far a strip has taken the card, 0 to 1. `cardTop` is where the card
 * stands in the window, `height` the strip's run and `stage` the card with the
 * arrow under it; the crossing lasts while the run is behind the whole stage,
 * so it is over before the next chapter's text can reach the card.
 */
export function crossed({ top, height, stage }: { top: number; height: number; stage: number }, cardTop: number): number {
  const distance = height - stage;
  if (distance <= 0) return top < cardTop ? 1 : 0;
  return Math.min(1, Math.max(0, (cardTop - top) / distance));
}

/** Slower at both ends, so the card settles into its lane rather than stopping at the edge of it. */
export const eased = (part: number) => part * part * (3 - 2 * part);

export interface Journey {
  /** The lane HRB-42 is in, 0 to 3. */
  lane: number;
  /** The chapter being read: that lane, or `null` above the first chapter and below the last. */
  current: number | null;
}

/**
 * Follows the strips inside `chapters`. `traveller`, when it is drawn, gets its
 * place as `--wl-lanes` — how many lanes it has crossed — straight on the
 * element, once per frame, and the strips its height as `--wl-card-height`, so
 * the arrow runs under the card however many labels it is given.
 */
export function useJourney(
  chapters: RefObject<HTMLElement | null>,
  traveller: RefObject<HTMLElement | null>,
  travels: boolean,
): Journey {
  const [journey, setJourney] = useState<Journey>({ lane: 0, current: null });

  useEffect(() => {
    const root = chapters.current;
    if (!root) return;
    const strips = [...root.querySelectorAll<HTMLElement>("[data-strip]")];
    const first = root.querySelector<HTMLElement>('[data-lane="0"]');
    let frame = 0;

    const read = () => {
      frame = 0;
      const card = traveller.current;
      if (card) root.style.setProperty("--wl-card-height", `${card.offsetHeight}px`);
      const whole = root.getBoundingClientRect();
      const cardTop = parseFloat(getComputedStyle(root).getPropertyValue("--wl-card-top")) || 0;
      const parts = strips.map((strip) => {
        const { top } = strip.getBoundingClientRect();
        // The lane the card leaves is as long as the run; in one column there is no lane, and no crossing.
        const height = strip.querySelector<HTMLElement>("[data-run]")?.offsetHeight ?? 0;
        const stage = strip.querySelector<HTMLElement>("[data-stage]")?.offsetHeight ?? 0;
        return crossed({ top, height, stage }, cardTop);
      });
      // Half way over, the card belongs to the lane it is going to.
      const lane = parts.filter((part) => part >= 0.5).length;
      const current = whole.top > cardTop + 80 || whole.bottom < cardTop + 80 ? null : lane;
      // In one column To Do's card stays under the heads (welcome.css); held there, it draws the edge the text goes under.
      // At rest the two tops are one: the lane's negative margin collapses through its parent.
      if (first) {
        first.toggleAttribute("data-held", first.getBoundingClientRect().top > first.parentElement!.getBoundingClientRect().top + 1);
      }
      setJourney((last) => (last.lane === lane && last.current === current ? last : { lane, current }));
      if (!card) return;
      const lanes = parts.reduce((sum, part) => sum + eased(part), 0);
      card.style.setProperty("--wl-lanes", lanes.toFixed(4));
      card.toggleAttribute("data-crossing", parts.some((part) => part > 0 && part < 1));
    };
    const ask = () => {
      frame ||= requestAnimationFrame(read);
    };

    ask();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    const size = new ResizeObserver(ask);
    size.observe(root);
    if (traveller.current) size.observe(traveller.current);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
      size.disconnect();
    };
  }, [chapters, traveller, travels]);

  return journey;
}
