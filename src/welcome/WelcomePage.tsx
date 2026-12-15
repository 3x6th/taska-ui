import { ArrowRight, Moon, Sun } from "lucide-react";
import { Fragment, useRef, useState } from "react";
import { CategoryDot } from "../components/IssueChips";
import { TaskaLogo } from "../components/TaskaLogo";
import { brand } from "../lib/brand";
import { STATUSES } from "./demo";
import { Done } from "./Done";
import { Close, Everything } from "./Everything";
import { INITIAL_CHOICE, heroFace, type HeroChoice } from "./hero";
import { InProgress } from "./InProgress";
import { InReview } from "./InReview";
import { IssueFace } from "./IssueFace";
import { LiveBoard } from "./LiveBoard";
import { Strip } from "./Strip";
import { ToDo } from "./ToDo";
import { useChapterLink, useJourney, useTravels } from "./travel";
import { useWelcomeTheme } from "./useWelcomeTheme";

const BRAND = brand();

/**
 * The landing (TAS-611, DESIGN.md §5.11): a Taska board read downwards. Its
 * column heads stick and are the navigation, each section below the live board
 * is one status, and HRB-42 goes from the first to the last by the transitions
 * between them.
 *
 * The whole tree renders without a window: the build prints it into the page
 * and the browser hydrates it (prerender.tsx, main.tsx). `signInUrl` is the
 * product's sign-in and `startUrl` its Create account tab (§4.31), for
 * somebody who has no account yet.
 */
export function WelcomePage({ signInUrl, startUrl }: { signInUrl: string; startUrl: string }) {
  const [choice, setChoice] = useState<HeroChoice>(INITIAL_CHOICE);
  const chapters = useRef<HTMLDivElement>(null);
  const traveller = useRef<HTMLDivElement>(null);
  const travels = useTravels();
  const { lane, current } = useJourney(chapters, traveller, travels);
  useChapterLink();

  return (
    <>
      <header className="wl-bar">
        <div className="wl-bar-row">
          <a aria-label={`${BRAND.name}, top of the page`} className="topbar-home" href="#top">
            <TaskaLogo compact name={BRAND.name} />
          </a>
          <div className="wl-bar-links">
            <ThemeSwitch />
            <a className="wl-sign-in" href={signInUrl}>
              Sign in
            </a>
            <a className="secondary-button" href={startUrl}>
              Get started
            </a>
          </div>
        </div>
      </header>

      <main id="top">
        <div className="wl-grid wl-hero">
          <h1>
            Track work <span className="wl-keep">with less noise.</span>
          </h1>
          <div className="wl-hero-side">
            <p className="wl-lead">
              {BRAND.name} is an issue tracker for software teams. Each project sets its own issue types and its own
              workflow, and everything about an issue stays on the issue.
            </p>
            <a className="primary-button wl-action" href={startUrl}>
              Get started
            </a>
          </div>
        </div>
        <div className="wl-grid wl-caption">
          <p>
            <strong>Harbour</strong> is an example project.
          </p>
          <p className="wl-needs-script">This board works. Drag a card, or select one and use its buttons.</p>
        </div>

        {/* The heads stick for as long as this box lasts, so they leave with Done: over the list of
            everything the product has, «In Progress» would read as «not ready yet» (§5.11). */}
        <div className="wl-columns">
          <Heads current={current} />
          <LiveBoard />

          <div className="wl-journey" data-travels={travels || undefined}>
            <div className="wl-chapters" ref={chapters}>
              <ToDo choice={choice} onChoose={setChoice} />
              <Strip from={0} />
              <InProgress choice={choice} />
              <Strip from={1} />
              <InReview choice={choice} />
              <Strip from={2} />
              <Done choice={choice} startUrl={startUrl} />
            </div>
            {travels ? (
              <div aria-hidden="true" className="wl-rail">
                <div className="wl-grid wl-traveller">
                  <div className="wl-traveller-card" ref={traveller}>
                    <div className="issue-card wl-card">
                      <IssueFace issue={heroFace(choice, lane)} />
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <Everything />
        <Close startUrl={startUrl} />
      </main>

      <Footer signInUrl={signInUrl} />
    </>
  );
}

/**
 * §4.17's toggle, with both icons in it: the page is printed for everybody and
 * the script arrives after the first paint, so the stylesheet shows the one for
 * the theme `<html>` already has. The product's `ThemeToggle` draws one by its
 * state, which here would turn the moon into the sun under a reader who chose dark.
 */
function ThemeSwitch() {
  const { theme, toggleTheme } = useWelcomeTheme();
  const label = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  return (
    <button aria-label={label} className="icon-button wl-theme wl-needs-script" onClick={toggleTheme} title={label} type="button">
      <Moon className="wl-theme-moon" size={16} strokeWidth={1.8} />
      <Sun className="wl-theme-sun" size={16} strokeWidth={1.8} />
    </button>
  );
}

/** The board's column heads: they stick under the bar as far as the end of Done and are the page's navigation. */
function Heads({ current }: { current: number | null }) {
  return (
    <nav aria-label="Statuses on this page" className="wl-heads">
      <div className="wl-grid wl-heads-row">
        {STATUSES.map((status, index) => (
          <Fragment key={status.key}>
            <a aria-current={current === index ? "true" : undefined} className="wl-head-link" href={`#${status.anchor}`}>
              <CategoryDot category={status.category} />
              {status.name}
            </a>
            {index < STATUSES.length - 1 ? (
              <ArrowRight aria-hidden="true" className="wl-heads-arrow" size={14} strokeWidth={1.8} />
            ) : null}
          </Fragment>
        ))}
      </div>
    </nav>
  );
}

function Footer({ signInUrl }: { signInUrl: string }) {
  return (
    <footer className="wl-footer">
      <div className="wl-grid wl-footer-row">
        <TaskaLogo compact name={BRAND.name} />
        <div className="wl-footer-text">
          <p>{BRAND.name}, issue tracking minus the clutter.</p>
          <p>Harbour, its people and its issues are made up for this page.</p>
        </div>
        <a className="wl-footer-link" href={signInUrl}>
          Sign in
        </a>
      </div>
    </footer>
  );
}
