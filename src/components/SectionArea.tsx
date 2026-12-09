import { ArrowLeft, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

/** One section of an area: what the rail links to and the heading names. */
export interface AreaSection {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
}

/**
 * An area with sections rather than a screen (DESIGN.md §5.8): the rail on the
 * left, the section's heading, and the section's own body under it. Written
 * once for the admin console and `/settings` (TAS-380, art-director's ruling
 * 3) — the rail, its exit and the heading are one recipe, and two copies of it
 * are how the second area's rail would come to drift from the first's. The B2B
 * build's `/company` (TAS-522, §5.10) is the third; the console is Taska
 * Admin's since TAS-526, which draws the same recipe in an app of its own.
 *
 * It stays inside the app shell (§5.1): the caller draws the top bar above it.
 */
export function SectionArea({
  name,
  sections,
  current,
  aside,
  className,
  item = null,
  headingDescribedBy,
  exit,
  children,
}: {
  /** The area's own name: the rail's `aria-label` and the crumb in the heading. */
  name: string;
  sections: readonly AreaSection[];
  /** The section the router is showing. */
  current: AreaSection;
  /** Beside the heading, on its baseline — the admin's `read-only` marker. */
  aside?: ReactNode;
  /** For the one thing an area may set apart: its own narrow-width insets. */
  className?: string;
  /**
   * One thing inside the section, named in the heading after it — «Company ›
   * Billing › Invoice TSK-2026-01008» (TAS-513). The section becomes a crumb.
   */
  item?: string | null;
  /** What the heading is described by, when a section asks (a return from the payment page, TAS-513 B11). */
  headingDescribedBy?: string | null;
  /**
   * The rail's way out of the area. Unset, it is the product's «Back to
   * projects»; Taska Admin (TAS-526), an app of its own with no projects to go
   * back to, passes `null` for none.
   */
  exit?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const lastSectionId = useRef<string | null>(null);
  const location = useLocation();
  const focusHeading = (location.state as { focusHeading?: unknown } | null)?.focusHeading === true;
  // Whether the last press anywhere in the page was a pointer's or a key's: it
  // decides only whether the heading's ring is drawn, never whether the
  // heading takes focus (the effects below). Anywhere in the page, not only
  // inside the area, because a section change can start outside it — the top
  // bar's profile menu leads to «Settings» from any section — and a press
  // there that the area never saw would leave the last one it did see, or
  // none, to decide.
  const lastInputWasPointer = useRef(false);

  useEffect(() => {
    // Capture phase, so a press is counted before whatever it activates runs,
    // and even where a handler stops it from bubbling.
    const pointer = () => {
      lastInputWasPointer.current = true;
    };
    const key = () => {
      lastInputWasPointer.current = false;
    };
    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("keydown", key, true);
    };
  }, []);

  useEffect(() => {
    // Below 900 the rail is a strip that scrolls sideways, and the section
    // shown could sit past its edge — at 320 the current Settings section was
    // cut by 19 (§5.8). So the current link is brought into the strip, on
    // arrival and on every move between sections. `nearest` on both axes: on
    // an axis where the link is already in view nothing moves, and the strip
    // sits at the top of an area that does not scroll the page, so only the
    // strip does. No `behavior`, so it jumps rather than glides, with or
    // without reduced motion; and no focus moves here — the effect below moves
    // it.
    //
    // And when the list itself changes (TAS-513, release-reviewer N7): the
    // Company zone's owner-only Billing joins the rail once the owner is known,
    // so a direct load of it would otherwise have scrolled before its link was
    // there. Callers pass a stable list (a constant, or memoised).
    railRef.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [current.id, sections]);

  useEffect(() => {
    // Moving between sections replaces the whole body, so focus goes to the
    // new section's heading on every section change but arrival, whatever the
    // input — from the rail or from a link in a section's body. Otherwise a
    // screen reader is told nothing at all, and Tab after an in-body link
    // («create an access token») would start again from the rail (§7).
    //
    // The ring is for the keyboard. After a pointer or a tap focus is placed
    // with `focusVisible: false`: a focus moved by script matches
    // `:focus-visible` in WebKit even after a press, and would ring a heading
    // the reader only tapped. Browsers without the option — Safari < 18.4,
    // Chrome < 145 — decide for themselves: Chrome draws no ring after a
    // press, old Safari does, as it did before.
    //
    // Deliberately *not* on every route change inside the area: choosing a
    // table in the Data catalog also changes the URL, and yanking focus out of
    // the list on every arrow press would make the catalog unusable from the
    // keyboard.
    const previous = lastSectionId.current;
    lastSectionId.current = current.id;
    // Not on arrival: focus that moves before the user has done anything is a
    // jump they did not ask for.
    if (previous === null || previous === current.id) return;
    headingRef.current?.focus({ focusVisible: !lastInputWasPointer.current });
  }, [current]);

  useEffect(() => {
    // An arrival that asks for the heading (`state.focusHeading`): «Manage
    // company» in the switcher (§4.34) or, below 768, in the profile menu
    // (§4.16, §5.10), as «All companies» puts it on the picker's. The popover
    // it came from has closed and taken focus with it, so without this focus
    // would fall to <body>. Per navigation rather than per mount, so it holds
    // when the area is already on screen — even on the very section the link
    // lands on, where no section changes. Plain `focus()`, not the tracker's
    // `focusVisible`: the tracker attaches only after the area mounts, so a
    // press made before the area existed is never seen, and the ring is left to
    // the browser, which draws none after a click in Chrome and Firefox.
    if (focusHeading) headingRef.current?.focus();
  }, [location.key, focusHeading]);

  return (
    <div className={className ? `area ${className}` : "area"}>
      <nav aria-label={name} className="area-rail" ref={railRef}>
        <ul>
          {sections.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.id}>
                {/* NavLink rather than Link: it states `aria-current="page"`
                    from the match itself, so the rail cannot claim a section
                    the router is not showing. Prefix matching is what keeps
                    Data marked while a table is open. */}
                <NavLink className="area-rail-link" to={item.path}>
                  <Icon aria-hidden="true" size={15} />
                  {item.label}
                </NavLink>
              </li>
            );
          })}
        </ul>
        {/* The way out of the area belongs to the area, not to whichever
            section happens to be open (§5.8). */}
        {exit === undefined ? (
          <div className="area-rail-foot">
            <Link className="area-rail-link area-rail-exit" to="/projects">
              <ArrowLeft aria-hidden="true" size={15} />
              Back to projects
            </Link>
          </div>
        ) : exit !== null ? (
          <div className="area-rail-foot">{exit}</div>
        ) : null}
      </nav>

      <section aria-labelledby={headingId} className="area-section">
        <header className="area-section-head">
          {/* The area names itself, not only the section: «Data» on its own
              reads as one more product screen (§5.8). Both parts live inside
              the h1 — the reason the crumb exists is just as true in the
              accessibility tree, and a sibling <p> would leave the heading
              announced as the bare section name. The crumb is text, not a link,
              because the area's own address only redirects into a section.

              tabIndex -1 so the effects above can put focus here, with or
              without the ring as they decide; it is not in the tab order. */}
          <h1
            aria-describedby={headingDescribedBy ?? undefined}
            className="area-section-title"
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
          >
            <span className="area-crumb">
              {name}
              <span aria-hidden="true"> ›</span>
              {item !== null ? (
                <>
                  {" "}
                  {current.label}
                  <span aria-hidden="true"> ›</span>
                </>
              ) : null}
            </span>
            <span className="area-section-name">{item ?? current.label}</span>
          </h1>
          {aside}
        </header>
        {children}
      </section>
    </div>
  );
}
