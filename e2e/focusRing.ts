import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The focus-ring walk (DESIGN.md §4.1, §7; TAS-299), shared by the product's
 * spec (`focus-ring.spec.ts`) and Taska Admin's (`admin-focus-ring.spec.ts`,
 * TAS-526) — one ruling for both apps, so one copy of the judge.
 *
 * A Tab walk and a Shift+Tab walk over a part of a page. At every stop:
 *
 * - never the browser's own ring — `outline-style: auto` is Chrome drawing in
 *   the reader's system accent, outside §2 altogether;
 * - one of the four indicators §7 allows: a `solid 2px` outline in the
 *   computed `--accent`; an editable text field's border in `--accent` (§4.3);
 *   a `.search-box` ancestor ringed by `:focus-within`; or `.user-profile-logout`,
 *   whose `--danger` ring §7 records;
 * - the ring, inflated by its offset and width, inside every ancestor that
 *   clips (`overflow` other than `visible`), to half a pixel. A ring only
 *   scrolled out of view is not a clipped one, so a stop that fails is
 *   centred in its scroller and measured again before it counts.
 *
 * A walk ends when focus comes back to where it began or leaves the part of the
 * screen under test — a dialog, a popover, the issue panel.
 */

export type Theme = "light" | "dark";

interface Stop {
  /** What the stop is, for a reader of a failure. */
  label: string;
  /** What identifies the stop between presses, so a walk knows it has come round. */
  key: string;
  inside: boolean;
  /** Whether the browser counts this focus as keyboard focus, which is when a ring is owed. */
  focusVisible: boolean;
  problem: string | null;
}

/** Opens a control from the keyboard, so focus that follows is keyboard focus. */
export async function pressOpen(page: Page, trigger: Locator) {
  await trigger.focus();
  await page.keyboard.press("Enter");
}

/** Tab, inside a dialog that keeps it, until `target` has focus — keyboard focus, as a reader gets there. */
export async function tabTo(page: Page, target: Locator, max = 40) {
  for (let step = 0; step < max && !(await target.evaluate((element) => element === document.activeElement)); step += 1) {
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

/**
 * The way back from a dialog (§7): focus on the control that opened it, and
 * the ring drawn on it when the dialog was closed from the keyboard — not
 * after a pointer press, the browser's own rule (TAS-193).
 */
export async function expectFocusBack(page: Page, trigger: Locator, { ring }: { ring: boolean }) {
  await expect(trigger).toBeFocused();
  const stop = await inspect(page, null);
  expect(stop?.focusVisible, `${stop?.label}: ${ring ? "focus back without the ring" : "the ring after a pointer close"}`).toBe(ring);
  if (ring) expect(stop?.problem ?? null, stop?.label).toBeNull();
}

/**
 * The stop focus is on, judged against §7 in the page. `scope` is the part of
 * the screen under test, or `null` for the whole page.
 */
export async function inspect(page: Page, scope: string | null): Promise<Stop | null> {
  return page.evaluate((scopeSelector) => {
    const element = document.activeElement as HTMLElement | null;
    if (!element || element === document.body || element === document.documentElement) return null;

    const resolve = (value: string) => {
      const probe = document.createElement("span");
      probe.style.color = value;
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const accent = resolve("var(--accent)");
    const danger = resolve("var(--danger)");
    const name = (element.getAttribute("aria-label") ?? element.textContent ?? element.getAttribute("placeholder") ?? "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 48);
    const label = `${element.tagName.toLowerCase()}${[...element.classList].map((name) => `.${name}`).join("")} "${name}"`;
    const container = scopeSelector ? document.querySelector(scopeSelector) : document.body;
    const inside = Boolean(container?.contains(element));

    const style = getComputedStyle(element);
    const ringed = (target: HTMLElement, color: string) => {
      const own = getComputedStyle(target);
      return own.outlineStyle === "solid" && own.outlineWidth === "2px" && own.outlineColor === color;
    };
    const editable =
      (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) && element.matches(":read-write");
    const box = element.closest<HTMLElement>(".search-box");

    let problem: string | null = null;
    let ringOwner: HTMLElement | null = null;
    if (style.outlineStyle === "auto") {
      problem = `the browser's own ring (outline: auto ${style.outlineColor})`;
    } else if (ringed(element, accent)) {
      ringOwner = element;
    } else if (element.matches(".user-profile-logout") && ringed(element, danger)) {
      ringOwner = element;
    } else if (box && ringed(box, accent)) {
      ringOwner = box;
    } else if (editable && style.borderTopColor === accent) {
      ringOwner = null;
    } else {
      problem = `no ring: outline ${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}, border ${style.borderTopColor}`;
    }

    // Clipping: the ring, inflated by offset and width, inside every clipping
    // ancestor's box (0.5px tolerance).
    const clipOf = (owner: HTMLElement) => {
      const own = getComputedStyle(owner);
      const reach = Math.max(0, parseFloat(own.outlineOffset) + parseFloat(own.outlineWidth));
      const rect = owner.getBoundingClientRect();
      for (let ancestor = owner.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const clip = getComputedStyle(ancestor);
        if (clip.overflowX === "visible" && clip.overflowY === "visible") continue;
        const edge = ancestor.getBoundingClientRect();
        const cut = [
          edge.left - (rect.left - reach),
          edge.top - (rect.top - reach),
          rect.right + reach - edge.right,
          rect.bottom + reach - edge.bottom,
        ];
        if (cut.some((amount) => amount > 0.5)) {
          const where = ancestor.className || ancestor.tagName.toLowerCase();
          return `ring clipped by ${where} (${cut.map((amount) => amount.toFixed(1)).join(" / ")} past left / top / right / bottom)`;
        }
      }
      return null;
    };
    if (!problem && ringOwner) {
      problem = clipOf(ringOwner);
      if (problem) {
        // Scrolled out is not clipped: centred in its scrollers, a ring that
        // still does not fit is one the layout cuts.
        ringOwner.scrollIntoView({ block: "center", inline: "center" });
        problem = clipOf(ringOwner);
      }
    }

    // An identity that survives a scroller moving under it, which a position
    // would not: the walk knows it has come round by this.
    const registry = window as unknown as { tabWalkIds?: WeakMap<Element, string>; tabWalkNext?: number };
    registry.tabWalkIds ??= new WeakMap();
    let key = registry.tabWalkIds.get(element);
    if (key === undefined) {
      registry.tabWalkNext = (registry.tabWalkNext ?? 0) + 1;
      key = String(registry.tabWalkNext);
      registry.tabWalkIds.set(element, key);
    }
    return { label, key, inside, focusVisible: element.matches(":focus-visible"), problem };
  }, scope);
}

/**
 * Walks with Tab or Shift+Tab and returns every stop that broke §7. Starts from
 * `from` when given — focused from script, then counted only once focus has
 * come back to it by key — or from the page itself. `scope` bounds the walk:
 * it ends when focus leaves it, or comes round to the first stop again.
 */
async function walk(
  page: Page,
  {
    scope = null,
    from,
    back = false,
    max = 160,
    trapped = false,
  }: { scope?: string | null; from?: Locator; back?: boolean; max?: number; trapped?: boolean },
) {
  const seen = new Set<string>();
  const failures: string[] = [];
  const count = (stop: Stop) => {
    seen.add(stop.key);
    if (stop.problem) failures.push(`${stop.label}: ${stop.problem}`);
  };
  let startKey: string | undefined;
  let entered = false;
  if (from) {
    await from.focus();
    const start = await inspect(page, scope);
    startKey = start?.key;
    // Counted now only if the browser already treats it as keyboard focus — a
    // text field always is; otherwise when the walk comes back round to it.
    if (start?.inside && start.focusVisible) {
      count(start);
      entered = true;
    }
  } else {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  }
  let previous = startKey;
  // How the walk ended: back round to a stop it had counted, out of the scope,
  // or out of presses. A dialog (`trapped`) may only end the first way — Tab
  // that walks out of a modal into the page under its scrim is a failure of
  // its own (§7), not the end of the walk.
  let ended: "cycle" | "left" | "max" = "max";
  for (let step = 0; step < max; step += 1) {
    await page.keyboard.press(back ? "Shift+Tab" : "Tab");
    const stop = await inspect(page, scope);
    if (!stop) {
      if (entered && scope) {
        ended = "left";
        break;
      }
      continue;
    }
    if (!stop.inside) {
      if (entered || trapped) {
        ended = "left";
        if (trapped) failures.push(`focus left the dialog for ${stop.label}`);
        break;
      }
      continue;
    }
    entered = true;
    // Tab inside one control — a date field's day, month and year — is one
    // stop, judged as focus lands on it.
    if (stop.key === previous) continue;
    previous = stop.key;
    if (seen.has(stop.key)) {
      ended = "cycle";
      break;
    }
    count(stop);
    if (stop.key === startKey) {
      ended = "cycle";
      break;
    }
  }
  if (trapped && ended !== "cycle") failures.push(`the ${back ? "Shift+Tab" : "Tab"} walk did not come back round (${ended})`);
  return { stops: seen.size, failures };
}

/**
 * Both walks over one part of a screen, with the stop count kept as evidence.
 * `reopen` puts a popover back between the two, for one that closes when Tab
 * leaves it (§4.23's Share).
 */
export async function walkBoth(
  page: Page,
  name: string,
  options: {
    scope?: string | null;
    first?: () => Locator;
    last?: () => Locator;
    max?: number;
    reopen?: () => Promise<void>;
    /** A modal: Tab must wrap inside it and never leave (`Modal`'s trap). */
    trapped?: boolean;
  } = {},
) {
  const { scope, max, trapped } = options;
  const forward = await walk(page, { scope, from: options.first?.(), max, trapped });
  await options.reopen?.();
  const backward = await walk(page, { scope, from: options.last?.(), back: true, max, trapped });
  test.info().annotations.push({
    type: "tab-walk",
    description: `${name}: ${forward.stops} stops by Tab, ${backward.stops} by Shift+Tab`,
  });
  expect(forward.stops, `${name}: the Tab walk found nothing to stop on`).toBeGreaterThan(0);
  expect(backward.stops, `${name}: the Shift+Tab walk found nothing to stop on`).toBeGreaterThan(0);
  expect([...new Set([...forward.failures, ...backward.failures])], name).toEqual([]);
}

/** The first and last Tab stop inside `scope`, as the browser orders them. */
export const firstIn = (page: Page, scope: string) => page.locator(scope).locator(TABBABLE).first();
export const lastIn = (page: Page, scope: string) => page.locator(scope).locator(TABBABLE).last();
const TABBABLE = [
  "a[href]",
  "button:not(:disabled):not([tabindex='-1'])",
  "input:not(:disabled):not([type='hidden']):not([tabindex='-1'])",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "summary",
  "[tabindex='0']",
]
  .map((selector) => `${selector}:visible`)
  .join(", ");
