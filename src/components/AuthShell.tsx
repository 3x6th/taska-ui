import { brand } from "../lib/brand";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { ShellEntranceHoldContext, type ShellEntranceHold } from "./shellEntrance";
import { Outlet, useLocation } from "react-router-dom";
import type { Theme } from "../hooks/useTheme";
import { ACCOUNT_ROUTE, PLATFORM_COMPANIES_ROUTE, COMPANIES_ROUTE, CREATE_COMPANY_ROUTE, JOIN_COMPANY_ROUTE, isContinuedShell } from "../lib/companies";
import { ACCOUNT_DELETED_ROUTE, DELETE_ACCOUNT_ROUTE } from "../lib/accountDeletion";
import { COMPANY_DELETION_ROUTE } from "../lib/tenantDeletion";
import { CONNECT_ROUTE } from "../lib/connectRequest";
import { FORGOT_PASSWORD_ROUTE, RESET_PASSWORD_ROUTE } from "../lib/recoveryLink";
import { TaskaLogo } from "./TaskaLogo";
import { ThemeToggle } from "./ThemeToggle";

/** Set inside `AuthShellFrame`: a screen's own `AuthShell` is then the frame's card, not a second shell. */
const InsideFrame = createContext(false);


/**
 * How the card enters (§3): the sign-in card's 500 ms (`login`), the token's
 * `tk-pop` (`app`) for the picker, «Create a company» and the never-opened
 * card (TAS-500, TAS-501), or not at all (`none`) — a card that continues the
 * one just on screen across the company prefix, which remounts the router but
 * must not enter twice (§3: «второго входа нет»).
 */
export type AuthShellEntrance = "login" | "app" | "none";

/**
 * The login card's frame (DESIGN.md §4.27): the glow, the logo, the card, the
 * footnote and the theme toggle. Shared by `/login`, `/invite` and, since
 * TAS-426, `/auth/callback`, which is drawn in the same shell without tabs
 * (§4.31) — so the return from a provider looks like the page it left.
 *
 * In the companies build `/login` and `/companies` share one frame
 * (`AuthShellFrame`), so after signing in the picker replaces the contents of
 * the same card in place (§4.33) — and the frame that is already there is the
 * one a screen's `AuthShell` renders into.
 */
export function AuthShell({
  theme,
  toggleTheme,
  entrance = "login",
  children,
}: {
  theme: Theme;
  toggleTheme: () => void;
  entrance?: AuthShellEntrance;
  children: ReactNode;
}) {
  if (useContext(InsideFrame)) return children;
  return (
    <AuthShellBox entrance={entrance} theme={theme} toggleTheme={toggleTheme}>
      {children}
    </AuthShellBox>
  );
}

function AuthShellBox({
  entrance,
  theme,
  toggleTheme,
  held = false,
  children,
}: {
  entrance: AuthShellEntrance;
  theme: Theme;
  toggleTheme: () => void;
  /** The card's entrance held back (§4.44): hidden, not animating — its entrance starts when this goes. */
  held?: boolean;
  children: ReactNode;
}) {
  const entranceClass =
    entrance === "app" ? "auth-card-wrap is-app-entrance" : entrance === "none" ? "auth-card-wrap is-continued" : "auth-card-wrap";
  return (
    <main className="auth-screen">
      <div className="auth-glow" />
      {/* The 500 ms entrance is the sign-in card's alone (§3); the picker,
          opened from inside the app several times a day, enters on the token. */}
      <div className={held ? `${entranceClass} is-held` : entranceClass}>
        <TaskaLogo />
        <section className="auth-card">{children}</section>
        <div className="auth-footnote">{brand().name} — issue tracking, minus the clutter.</div>
      </div>
      <div className="auth-theme">
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </div>
    </main>
  );
}

/**
 * The routes whose card enters on the token, `tk-pop var(--dur-enter)` (§3):
 * the picker and «Create a company» (TAS-500, TAS-501), the two pages of a
 * password reset (TAS-527, art-director B3), the account's deletion page
 * and the page after it (TAS-508, R11, R17), a company invitation's
 * `/join` (TAS-503, §4.44), the tokens and apps of every company,
 * `/account` (TAS-509, §4.45), and choosing one company for an app's
 * connection, `/connect` (TAS-544, §4.51) — never the sign-in card's 500 ms.
 */
const APP_ENTRANCE_ROUTES: readonly string[] = [
  COMPANIES_ROUTE,
  COMPANY_DELETION_ROUTE,
  PLATFORM_COMPANIES_ROUTE,
  CREATE_COMPANY_ROUTE,
  FORGOT_PASSWORD_ROUTE,
  RESET_PASSWORD_ROUTE,
  DELETE_ACCOUNT_ROUTE,
  ACCOUNT_DELETED_ROUTE,
  JOIN_COMPANY_ROUTE,
  ACCOUNT_ROUTE,
  CONNECT_ROUTE,
];

/**
 * The one frame `/login`, `/companies`, `/companies/new`, since TAS-527
 * `/forgot-password` and `/reset-password`, since TAS-503 `/join`, since
 * TAS-509 `/account` (§4.45), and since TAS-544 `/connect` (§4.51) share in
 * the companies build — a layout route, so moving between them keeps the card
 * mounted and only its contents change. Its entrance is decided by the route
 * it opened on: the sign-in card's 500 ms on `/login`, the token's on the
 * others (§3, B6) — and none when it continues a card just left across the
 * company prefix (TAS-501). Opened on `/join`, the entrance waits for the
 * invitation's screen to release it (§4.44).
 */
export function AuthShellFrame({ theme, toggleTheme }: { theme: Theme; toggleTheme: () => void }) {
  const location = useLocation();
  const [entrance] = useState<AuthShellEntrance>(() =>
    isContinuedShell(location.state)
      ? "none"
      : APP_ENTRANCE_ROUTES.includes(location.pathname)
        ? "app"
        : "login",
  );
  const [holding, setHolding] = useState(() => entrance === "app" && location.pathname === JOIN_COMPANY_ROUTE);
  const release = useCallback(() => setHolding(false), []);
  // Only on `/join`: a move to `/login` before the release lets the card enter there.
  const held = holding && location.pathname === JOIN_COMPANY_ROUTE;
  const hold = useMemo<ShellEntranceHold>(() => ({ held, release }), [held, release]);
  return (
    <InsideFrame.Provider value={true}>
      <ShellEntranceHoldContext.Provider value={hold}>
        <AuthShellBox entrance={entrance} held={held} theme={theme} toggleTheme={toggleTheme}>
          <Outlet />
        </AuthShellBox>
      </ShellEntranceHoldContext.Provider>
    </InsideFrame.Provider>
  );
}
