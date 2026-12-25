import { brand } from "../lib/brand";
import { useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { NotFoundMascot } from "../components/NotFoundMascot";
import { SectionArea } from "../components/SectionArea";
import { TaskaLogo } from "../components/TaskaLogo";
import { ThemeToggle } from "../components/ThemeToggle";
import type { User } from "../domain/types";
import type { Theme } from "../hooks/useTheme";
import { availableAdminSections, sectionForPath } from "./sections";

export interface AdminShellProps {
  user: User;
  theme: Theme;
  toggleTheme: () => void;
  onSignOut: () => void;
  signingOut: boolean;
  /** Where «Taska» in the bar leads: the product, as a full page load. */
  productUrl: string;
}

/**
 * Taska Admin's frame (TAS-526): its own top bar over whatever the address
 * renders — the sections' area, or this app's own not-found. The bar is
 * §4.13's recipe and not the product's `TopBar`: the product's carries the
 * issue search, the notifications bell and the profile menu, all of them about
 * projects this app has none of.
 *
 * Arriving from a card — the sign-in card, or a gate card whose «Try again»
 * let the reader in — the page's heading takes focus, once (DESIGN.md §5.8
 * R3): the control that had it went with the card. Not on a load with a stored
 * session, where focus has not been anywhere yet, and not on any later move —
 * the frame stays mounted across every section and the not-found, so the
 * arrival is read at mount and never again; moves between sections focus the
 * heading by `SectionArea`'s own rule. Here rather than in `location.state`:
 * `#/` reaches a table through two `<Navigate replace>`, which drop it. Plain
 * `focus()`, so the ring follows the input that signed in (§5.9).
 */
export function AdminShell({ focusHeadingOnArrival = false, ...props }: AdminShellProps & { focusHeadingOnArrival?: boolean }) {
  const frame = useRef<HTMLElement>(null);
  const [arrival] = useState(focusHeadingOnArrival);
  useEffect(() => {
    // The area's `h1` or the not-found's — whichever the address drew. Both
    // are focusable from script and outside the tab order (`tabIndex` -1).
    if (arrival) frame.current?.querySelector<HTMLElement>("h1")?.focus();
  }, [arrival]);
  return (
    <main className="page-shell" ref={frame}>
      <AdminTopBar {...props} />
      <Outlet />
    </main>
  );
}

function AdminTopBar({ user, theme, toggleTheme, onSignOut, signingOut, productUrl }: AdminShellProps) {
  const account = user.displayName || user.email;
  return (
    <header className="topbar">
      {/* The logo and the app's name are one link home — the first section.
          Named in full, because below 400 the wordmark goes (§4.20). */}
      <Link aria-label={`${brand().name} Admin`} className="topbar-home admin-topbar-home" to="/">
        <TaskaLogo compact />
        <span className="admin-topbar-name">Admin</span>
      </Link>
      <div className="topbar-spacer" />
      <div className="topbar-actions">
        {/* A plain link, not the router's: the product is another app, and
            going there is a page load. */}
        <a className="admin-topbar-product" href={productUrl}>
          {brand().name}
        </a>
        <ThemeToggle onToggle={toggleTheme} theme={theme} />
        <span className="admin-topbar-account" title={user.email}>
          {account}
        </span>
        {/* The label does not change in flight (R4): «Signing out» is 16
            wider and would slide the whole bar. The cursor says the request
            is out, and the handler refuses a second press. */}
        <button
          aria-disabled={signingOut || undefined}
          className="secondary-button admin-topbar-signout"
          onClick={() => {
            if (!signingOut) onSignOut();
          }}
          type="button"
        >
          Sign out
        </button>
      </div>
    </header>
  );
}

/**
 * The sections' area: the shared recipe (`SectionArea`, §5.8) with the
 * console's crumb and `read-only` marker, and no rail exit — there are no
 * projects in this app to go back to, and the product is in the top bar.
 */
export function AdminSections({ management = false }: { management?: boolean }) {
  const location = useLocation();
  // The app's root renders for the single tick before its index route
  // redirects into Data, and captioning that tick with nothing would make the
  // heading flicker.
  const sections = availableAdminSections(undefined, management);
  const section = sectionForPath(location.pathname, sections) ?? sections[0];
  return (
    <SectionArea
      aside={section.readOnly ? <p className="admin-readonly">read-only</p> : null}
      current={section}
      exit={null}
      name="Administration"
      sections={sections}
    >
      <Outlet />
    </SectionArea>
  );
}

/**
 * An address inside Taska Admin that is no section: this app's answer, under
 * its own bar, with the way to the first section. Not the product's
 * not-found screen, whose way out is the product's projects.
 */
export function AdminNotFound() {
  return (
    <div className="admin-notfound">
      <div className="notfound-content">
        <NotFoundMascot />
        {/* Focusable from script only: an arrival from the sign-in card
            puts focus here (`AdminShell`). */}
        <h1 className="notfound-title" tabIndex={-1}>
          Page not found
        </h1>
        <p className="notfound-text">{brand().name} Admin has no page at this address.</p>
        <Link className="primary-button notfound-action" to="/data">
          Go to Data
        </Link>
      </div>
    </div>
  );
}
