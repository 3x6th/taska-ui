import { Link, Outlet, useLocation } from "react-router-dom";
import { NotFoundMascot } from "../components/NotFoundMascot";
import { SectionArea } from "../components/SectionArea";
import { TaskaLogo } from "../components/TaskaLogo";
import { ThemeToggle } from "../components/ThemeToggle";
import type { User } from "../domain/types";
import type { Theme } from "../hooks/useTheme";
import { adminSections, sectionForPath } from "./sections";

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
 */
export function AdminShell(props: AdminShellProps) {
  return (
    <main className="page-shell">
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
      <Link aria-label="Taska Admin" className="topbar-home admin-topbar-home" to="/">
        <TaskaLogo compact />
        <span className="admin-topbar-name">Admin</span>
      </Link>
      <div className="topbar-spacer" />
      <div className="topbar-actions">
        {/* A plain link, not the router's: the product is another app, and
            going there is a page load. */}
        <a className="admin-topbar-product" href={productUrl}>
          Taska
        </a>
        <ThemeToggle onToggle={toggleTheme} theme={theme} />
        <span className="admin-topbar-account" title={user.email}>
          {account}
        </span>
        <button
          aria-disabled={signingOut || undefined}
          className="secondary-button admin-topbar-signout"
          onClick={() => {
            if (!signingOut) onSignOut();
          }}
          type="button"
        >
          {signingOut ? "Signing out" : "Sign out"}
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
export function AdminSections() {
  const location = useLocation();
  // The app's root renders for the single tick before its index route
  // redirects into Data, and captioning that tick with nothing would make the
  // heading flicker.
  const section = sectionForPath(location.pathname) ?? adminSections[0];
  return (
    <SectionArea
      aside={section.readOnly ? <p className="admin-readonly">read-only</p> : null}
      current={section}
      exit={null}
      name="Administration"
      sections={adminSections}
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
        <h1 className="notfound-title">Page not found</h1>
        <p className="notfound-text">Taska Admin has no page at this address.</p>
        <Link className="primary-button notfound-action" to="/data">
          Go to Data
        </Link>
      </div>
    </div>
  );
}
