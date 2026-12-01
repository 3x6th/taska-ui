import { useQueryClient } from "@tanstack/react-query";
import { useMutation } from "../hooks/useMutation";
import { Suspense, lazy, useEffect } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { taskaApi } from "../api/client";
import { AuthShellFrame } from "../components/AuthShell";
import { CompanyGate, ResolveCompanyAddress } from "../components/CompanyGate";
import { LeaveCompanyPrefix } from "../components/CompanyRouter";
import { useAppPath, useCompanyAddress } from "../lib/companyAddress";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { RedirectSignedIn } from "../components/RedirectSignedIn";
import type { LoginRedirectState } from "../components/RequireSession";
import { DEFAULT_SIGNED_IN_ROUTE, RequireSession } from "../components/RequireSession";
import type { Theme } from "../hooks/useTheme";
import { useTheme } from "../hooks/useTheme";
import { ACCOUNT_ROUTE, CREATE_COMPANY_ROUTE, JOIN_COMPANY_ROUTE, OUTSIDE_COMPANY_ROUTES, forgetFreeUsed, isJoinPath } from "../lib/companies";
import { holdCompanyInviteToken } from "../lib/companyInviteLink";
import { CONNECT_ROUTE, forgetConnectRequest } from "../lib/connectRequest";
import { forgetSubscriptionIntents } from "./company/companyPlanChange";
import { holdInviteToken, inviteTokenIn } from "../lib/inviteLink";
import { refreshAccountReads } from "../lib/accountChange";
import {
  ACCOUNT_DELETED_ROUTE,
  DELETE_ACCOUNT_ROUTE,
  deletionTakesExpiry,
  forgetAccountDeletion,
  onDeletionOutcome,
  onExpiryHandedBack,
} from "../lib/accountDeletion";
import {
  FORGOT_PASSWORD_ROUTE,
  RESET_PASSWORD_ROUTE,
  holdRecoveryToken,
  isPasswordResetPath,
  isResetPasswordPath,
  recoveryTokenOf,
} from "../lib/recoveryLink";
import { AccountDeletedScreen } from "./AccountDeletedScreen";
import { AdminAuditSection } from "./admin/AdminAuditSection";
import { AdminDataSection } from "./admin/AdminDataSection";
import { AdminEventsProblems } from "./admin/AdminEventsProblems";
import { AdminEventsSection } from "./admin/AdminEventsSection";
import { AdminOutboxSection } from "./admin/AdminOutboxSection";
import { AdminScreen } from "./admin/AdminScreen";
import { AdminSectionPlaceholder } from "./admin/AdminSectionPlaceholder";
import { AdminUsersSection } from "./admin/AdminUsersSection";
import { adminSections } from "./admin/sections";
import { AccountScreen } from "./AccountScreen";
import { AppFailureScreen } from "./AppFailureScreen";
import { AuthCallbackScreen } from "./AuthCallbackScreen";
import { BillingReturnScreen } from "./BillingReturnScreen";
import { BILLING_CANCEL_ROUTE, BILLING_RETURN_ROUTE } from "./billingReturn";
import { BoardScreen } from "./BoardScreen";
import { CompaniesScreen } from "./CompaniesScreen";
import { ConnectScreen } from "./ConnectScreen";
import { CreateCompanyScreen } from "./CreateCompanyScreen";
import { DeleteAccountScreen } from "./DeleteAccountScreen";
import { ForgotPasswordScreen } from "./ForgotPasswordScreen";
import { IssueKeyScreen } from "./IssueKeyScreen";
import { JoinCompanyScreen } from "./JoinCompanyScreen";
import { LoginScreen } from "./LoginScreen";
import { NotFoundScreen } from "./NotFoundScreen";
import { ProjectsScreen } from "./ProjectsScreen";
import { ResetPasswordScreen } from "./ResetPasswordScreen";
import { SettingsAppearanceSection } from "./settings/SettingsAppearanceSection";
import { SettingsProfileSection } from "./settings/SettingsProfileSection";
import { SettingsAccountSection } from "./settings/SettingsAccountSection";
import { SettingsScreen } from "./settings/SettingsScreen";
import { SettingsConnectedAppsSection } from "./settings/SettingsConnectedAppsSection";
import { CompanyBillingSection } from "./company/CompanyBillingSection";
import { CompanyActivitySection } from "./company/CompanyActivitySection";
import { CompanyExportSection } from "./company/CompanyExportSection";
import { CompanyGeneralSection } from "./company/CompanyGeneralSection";
import { CompanyInvoiceSection } from "./company/CompanyInvoiceSection";
import { CompanyMembersSection } from "./company/CompanyMembersSection";
import { CompanyPlanSection } from "./company/CompanyPlanSection";
import { CompanyScreen } from "./company/CompanyScreen";
import { companySections, movedCompanySections } from "./company/sections";
import { SettingsTokensSection } from "./settings/SettingsTokensSection";

/**
 * The mock's stand-in payment page (TAS-513, art-director B12) — in a mock
 * build only. `VITE_TASKA_API_MODE` is replaced at build time, so in a REST
 * build this is `null`, the route below is never declared and the chunk is
 * never emitted.
 */
const MockCheckoutScreen = import.meta.env.VITE_TASKA_API_MODE === "mock" ? lazy(() => import("./MockCheckoutScreen")) : null;

export interface ScreenProps {
  theme: Theme;
  toggleTheme: () => void;
  onLogout: () => void;
  logoutPending: boolean;
}

/**
 * Replaces this address with `path`, keeping the query, the hash and the
 * router state (TAS-522, §5.10): a section's old address, and `/company`
 * itself, whose arrival from «Manage company» asks for the heading's focus.
 */
function MovedTo({ path }: { path: string }) {
  const location = useLocation();
  return <Navigate replace state={location.state} to={{ pathname: path, search: location.search, hash: location.hash }} />;
}

export function App() {
  const { theme, setTheme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  // The companies build (TAS-500): the address names the company (§5.1).
  // `null` in today's build, which renders the routes below it as it always has.
  const companies = useCompanyAddress();
  const appPath = useAppPath();
  const logout = useMutation({
    mutationFn: () => taskaApi.logout(),
    onSuccess: () => {
      queryClient.clear();
      // Known only until the account signs out (DESIGN.md §4.36, TAS-501) — and
      // the subscription commands' keys and pending change with it (TAS-515).
      forgetFreeUsed();
      forgetSubscriptionIntents();
      // Nor does a lost deletion of the account outlive it (TAS-508).
      forgetAccountDeletion();
      // An app's request to choose a company goes with a deliberate sign-out
      // (§4.51) — not with a session that died, which comes back to it.
      if (companies !== null) forgetConnectRequest();
      navigate("/login", { replace: true });
    },
  });
  const screenProps = {
    theme,
    toggleTheme,
    onLogout: () => logout.mutate(),
    logoutPending: logout.isPending,
  };

  // With the company prefix in the companies build, so the sign-in after an
  // expiry returns to the same company; identical to the router path in today's.
  const from = appPath;
  // The public auth routes, where no session is there to die: `/auth/callback`
  // (TAS-426) exchanges a code without the session and then replaces it; in
  // the companies build the two pages of a password reset (TAS-527), sent with
  // no credential, whose completion signs this browser out by itself.
  const onAuthRoute =
    location.pathname === "/login" ||
    location.pathname === "/invite" ||
    location.pathname === "/auth/callback" ||
    (companies !== null && isPasswordResetPath(location.pathname));
  // An invitation link that reached a running app (DESIGN.md §4.27): on the
  // hash build, `#/invite?token=…` typed or pasted into this tab is a hash
  // change, not a page load, so `captureInviteLink` in main.tsx never sees it
  // and the router does. Held and taken out of the address the same way, on
  // any path. The first render under it does no harm: every route reads it as
  // an unknown parameter, and the replace lands before anything is asked.
  // In the companies build, never on `/reset-password` — with its trailing
  // slash too, which the router matches to the same page (TAS-527, F2): there
  // the `?token=` is a recovery link's, held for its own form and taken out of
  // the address the same way.
  const onRecoveryRoute = companies !== null && isResetPasswordPath(location.pathname);
  const routedInviteToken = onRecoveryRoute ? null : inviteTokenIn({ search: location.search, hash: "" });
  const routedRecoveryToken = onRecoveryRoute ? recoveryTokenOf(location.search) : null;
  // The companies build only (TAS-503, §4.44): a token on `/join` is a company
  // invitation's, held for that screen instead. Inside a company the entry is
  // first moved out of the prefix, query and all (`LeaveCompanyPrefix`), and
  // the router outside takes it from there. With its trailing slash too, which
  // the router matches to the same page (release-reviewer N2). Today's build:
  // `undefined`, unchanged.
  const joinCompanyId = companies !== null && isJoinPath(location.pathname) ? companies.companyId : undefined;

  useEffect(() => {
    if (routedInviteToken === null) return;
    if (joinCompanyId !== undefined) {
      if (joinCompanyId !== null) return;
      holdCompanyInviteToken(routedInviteToken);
      navigate(JOIN_COMPANY_ROUTE, { replace: true });
      return;
    }
    holdInviteToken(routedInviteToken);
    navigate("/invite", { replace: true });
  }, [routedInviteToken, joinCompanyId, navigate]);

  useEffect(() => {
    if (routedRecoveryToken === null) return;
    holdRecoveryToken(routedRecoveryToken);
    navigate(RESET_PASSWORD_ROUTE, { replace: true });
  }, [routedRecoveryToken, navigate]);

  // The account's password or email changed — here or in another tab of the
  // same account (TAS-527, api-contract-guard §6): the account's own client
  // reads it again. A company's client is the gate's to refresh.
  useEffect(() => taskaApi.onAccountChanged(() => refreshAccountReads(queryClient)), [queryClient]);

  // The account's deletion has an outcome — a 202, or one this tab cannot
  // confirm (TAS-508, art-director R11, R12): `/account-deleted`, replacing
  // the page it was asked from, across the company prefix if need be. The
  // page signs this browser out once it is on screen. Never in today's build.
  useEffect(() => onDeletionOutcome(() => navigate(ACCOUNT_DELETED_ROUTE, { replace: true })), [navigate]);

  useEffect(() => {
    // A session dies in one place — a 401 the refresh could not repair — so it
    // is answered in one place too, instead of every screen reading its own
    // error. Resubscribed on navigation so `from` is the page the user was
    // actually looking at at that moment.
    if (onAuthRoute) return;
    const expire = () => {
      // Cached answers belong to a session that no longer exists.
      queryClient.clear();
      forgetFreeUsed();
      forgetSubscriptionIntents();
      navigate("/login", { replace: true, state: { from, expired: true } satisfies LoginRedirectState });
    };
    const offExpired = taskaApi.onSessionExpired(() => {
      // A deletion of the account is out, or its answer was lost (TAS-508,
      // api-contract-guard B4): this is not «Your session expired» — the
      // deletion's answer decides, or the unconfirmed variant of
      // `/account-deleted` is opened by the listener above.
      if (deletionTakesExpiry()) return;
      expire();
    });
    // An expiry the deletion took and then had no outcome for — a FAILED 202,
    // or nothing sent — comes back here, and is the session's as ever
    // (release-reviewer N1a). Never in today's build.
    const offHandedBack = onExpiryHandedBack(expire);
    return () => {
      offExpired();
      offHandedBack();
    };
  }, [from, onAuthRoute, navigate, queryClient]);

  if (companies !== null) {
    return (
      <ErrorBoundary fallback={(error) => <AppFailureScreen error={error} />} resetKey={location.pathname}>
        {companies.companyId === null ? (
          // Outside every company (§5.1): the sign-in and the picker share
          // one card (§4.33), and an in-company page asked for without a
          // company opens in the tab's — or in the one chosen for it.
          <Routes>
            <Route
              path="/"
              element={
                <RequireSession>
                  <ResolveCompanyAddress />
                </RequireSession>
              }
            />
            <Route element={<AuthShellFrame theme={theme} toggleTheme={toggleTheme} />}>
              <Route
                path="/login"
                element={
                  <RedirectSignedIn>
                    <LoginScreen {...screenProps} initialMode="signin" />
                  </RedirectSignedIn>
                }
              />
              <Route
                path="/companies"
                element={
                  <RequireSession>
                    <CompaniesScreen {...screenProps} />
                  </RequireSession>
                }
              />
              {/* TAS-527: the two pages of a password reset — public, and not
                  behind `RedirectSignedIn`: a link opened while signed in
                  works, and Settings › Account links here. */}
              <Route path={FORGOT_PASSWORD_ROUTE} element={<ForgotPasswordScreen theme={theme} toggleTheme={toggleTheme} />} />
              <Route path={RESET_PASSWORD_ROUTE} element={<ResetPasswordScreen theme={theme} toggleTheme={toggleTheme} />} />
              {/* TAS-508: the account's deletion from outside every company
                  (art-director R17) — behind the account session, and the page
                  after the 202, public and drawn only from what this tab holds
                  in memory (R11). The same card, its contents changed in place. */}
              <Route
                path={DELETE_ACCOUNT_ROUTE}
                element={
                  <RequireSession>
                    <DeleteAccountScreen theme={theme} toggleTheme={toggleTheme} />
                  </RequireSession>
                }
              />
              <Route path={ACCOUNT_DELETED_ROUTE} element={<AccountDeletedScreen theme={theme} toggleTheme={toggleTheme} />} />
              {/* TAS-501, §4.36: the same card, its contents changed in place. */}
              <Route
                path={CREATE_COMPANY_ROUTE}
                element={
                  <RequireSession>
                    <CreateCompanyScreen {...screenProps} />
                  </RequireSession>
                }
              />
              {/* TAS-509, §4.45: the tokens and apps of every company, outside
                  all of them — the same card again. This build only. */}
              <Route
                path={ACCOUNT_ROUTE}
                element={
                  <RequireSession>
                    <AccountScreen {...screenProps} />
                  </RequireSession>
                }
              />
              {/* TAS-503, §4.44: a company invitation — under neither guard, since
                  it is opened signed out, signed in, or under somebody else's
                  session, and the screen says which. Not one of `onAuthRoute`'s:
                  an account session that dies here takes §5.1's way and comes back. */}
              <Route path={JOIN_COMPANY_ROUTE} element={<JoinCompanyScreen {...screenProps} />} />
              {/* TAS-544, §4.51: an app's connection chooses its one company —
                  the same card. No session guard here: the step checks the
                  origin and the request first, which are about the address,
                  and sends a reader without a session to sign in itself. */}
              <Route path={CONNECT_ROUTE} element={<ConnectScreen theme={theme} toggleTheme={toggleTheme} />} />
            </Route>
            <Route path="/invite" element={<LoginScreen {...screenProps} initialMode="invite" />} />
            <Route path="/auth/callback" element={<AuthCallbackScreen theme={theme} toggleTheme={toggleTheme} />} />
            {/* Where a payment page sends the owner back to (TAS-513, A54):
                static, without a company or an id — routed by the attempt
                record, the address itself read for nothing. */}
            <Route
              path={BILLING_RETURN_ROUTE}
              element={
                <RequireSession>
                  <BillingReturnScreen cancel={false} theme={theme} toggleTheme={toggleTheme} />
                </RequireSession>
              }
            />
            <Route
              path={BILLING_CANCEL_ROUTE}
              element={
                <RequireSession>
                  <BillingReturnScreen cancel theme={theme} toggleTheme={toggleTheme} />
                </RequireSession>
              }
            />
            {MockCheckoutScreen !== null ? (
              <Route
                path="/mock-checkout/:token"
                element={
                  <Suspense fallback={null}>
                    <MockCheckoutScreen />
                  </Suspense>
                }
              />
            ) : null}
            {["/projects/*", "/browse/*", "/settings/*", "/company/*"].map((path) => (
              <Route
                key={path}
                path={path}
                element={
                  <RequireSession>
                    <ResolveCompanyAddress />
                  </RequireSession>
                }
              />
            ))}
            {/* No /admin in the companies build (§4.16): the console needs the
                administrator's emailed code (TAS-510). */}
            <Route path="*" element={<NotFoundScreen />} />
          </Routes>
        ) : (
          // Inside `/c/{companyId}` — the router's basename, so every path
          // here is the one today's build has. The gate makes the company the
          // tab's and gives the pages a query client of its session's own.
          <Routes>
            <Route path="/" element={<Navigate to={DEFAULT_SIGNED_IN_ROUTE} replace />} />
            {OUTSIDE_COMPANY_ROUTES.map((path) => (
              <Route key={path} path={`${path}/*`} element={<LeaveCompanyPrefix />} />
            ))}
            {/* Where the company's sections lived in Settings until they got a
                zone of their own (TAS-522, §5.10): the old address is replaced
                by the new one, nothing of Settings drawn on the way. */}
            {movedCompanySections.map(({ from, to }) => (
              <Route key={from} path={from} element={<MovedTo path={to} />} />
            ))}
            <Route
              element={
                <RequireSession>
                  <CompanyGate
                    logoutPending={logout.isPending}
                    onLogout={() => logout.mutate()}
                    theme={theme}
                    toggleTheme={toggleTheme}
                  />
                </RequireSession>
              }
            >
              <Route path="/projects" element={<ProjectsScreen {...screenProps} />} />
              <Route path="/projects/:projectId/board" element={<BoardScreen {...screenProps} />} />
              <Route path="/projects/:projectId/issues/:issueId" element={<BoardScreen {...screenProps} />} />
              <Route path="/browse/:issueKey" element={<IssueKeyScreen />} />
              <Route path="/settings" element={<SettingsScreen {...screenProps} setTheme={setTheme} />}>
                <Route index element={<Navigate to="/settings/profile" replace />} />
                <Route path="/settings/profile" element={<SettingsProfileSection />} />
                {/* The account's email and password (TAS-527) — this build only. */}
                <Route path="/settings/account" element={<SettingsAccountSection />} />
                <Route path="/settings/tokens" element={<SettingsTokensSection />} />
                <Route path="/settings/connected-apps" element={<SettingsConnectedAppsSection />} />
                <Route path="/settings/appearance" element={<SettingsAppearanceSection />} />
              </Route>
              {/* The Company zone (TAS-522, §5.10), this build only: the company
                  itself (TAS-504, §4.39), its members (TAS-502, §4.38), its
                  plan (TAS-512, §4.40), its invoices (TAS-513, §4.52 — the
                  owner's), its work export (TAS-505, §4.46) and its log
                  (TAS-524, §4.41). An area like /settings, for every role
                  of the company; an address inside /company that matches no
                  section falls through to the `*` route below. The index carries
                  the router state into General, so «Manage company» lands with
                  focus on the heading (§4.34). */}
              <Route path="/company" element={<CompanyScreen {...screenProps} />}>
                <Route index element={<MovedTo path={companySections[0].path} />} />
                <Route path="/company/general" element={<CompanyGeneralSection />} />
                <Route path="/company/members" element={<CompanyMembersSection />} />
                <Route path="/company/plan" element={<CompanyPlanSection />} />
                {/* TAS-513: the owner's invoices, and one of them — where a
                    return from the payment page lands. */}
                <Route path="/company/billing" element={<CompanyBillingSection />} />
                <Route path="/company/billing/:invoiceId" element={<CompanyInvoiceSection />} />
                <Route path="/company/export" element={<CompanyExportSection />} />
                {/* TAS-524 (§4.41): the company's log. Not gated or redirected by
                    the client — a member who opens it gets the server's 403. */}
                <Route path="/company/activity" element={<CompanyActivitySection />} />
              </Route>
            </Route>
            <Route path="*" element={<NotFoundScreen />} />
          </Routes>
        )}
      </ErrorBoundary>
    );
  }

  return (
    // Around every route and outside every shell (TAS-173): a page that throws
    // while rendering becomes one screen that says so, rather than a blank tab.
    // A new address tries the routes again — the reader may have moved on with
    // Back — and the screen itself offers a full navigation out.
    <ErrorBoundary fallback={(error) => <AppFailureScreen error={error} />} resetKey={location.pathname}>
      <Routes>
        <Route path="/" element={<Navigate to={DEFAULT_SIGNED_IN_ROUTE} replace />} />
        <Route
          path="/login"
          element={
            <RedirectSignedIn>
              <LoginScreen {...screenProps} initialMode="signin" />
            </RedirectSignedIn>
          }
        />
        {/* Public on purpose: the link may be opened under somebody else's
            session. Activating signs out of it first and opens none of its own
            (DESIGN.md §4.27). */}
        <Route path="/invite" element={<LoginScreen {...screenProps} initialMode="invite" />} />
        {/* Where a provider sign-in comes back to (TAS-426, DESIGN.md §4.31).
            Outside both guards: a reader arrives without a session and leaves
            with one, and one arriving under somebody else's has it replaced by
            the exchange, as signing in does. */}
        <Route path="/auth/callback" element={<AuthCallbackScreen theme={theme} toggleTheme={toggleTheme} />} />
        <Route
          path="/projects"
          element={
            <RequireSession>
              <ProjectsScreen {...screenProps} />
            </RequireSession>
          }
        />
        <Route
          path="/projects/:projectId/board"
          element={
            <RequireSession>
              <BoardScreen {...screenProps} />
            </RequireSession>
          }
        />
        <Route
          path="/projects/:projectId/issues/:issueId"
          element={
            <RequireSession>
              <BoardScreen {...screenProps} />
            </RequireSession>
          }
        />
        {/* The short address of an issue, by its key (TAS-246). Behind the guard
            like the issue route it resolves into: a signed-out visitor is sent
            to sign in and comes back here, and the key is looked up only once
            there is somebody to look it up for. */}
        <Route
          path="/browse/:issueKey"
          element={
            <RequireSession>
              <IssueKeyScreen />
            </RequireSession>
          }
        />
        {/* Behind the session guard like any other private page; who may actually
            see it is decided inside the screen, which answers a non-admin with
            the not-found screen rather than confirming the area exists.

            An area with sections rather than a screen (DESIGN.md §5.8), so the
            shell — gate, top bar, rail, section heading — is the parent route and
            each section is a child of it. An address inside /admin that matches
            no section falls through to the `*` route below and gets the
            full-screen answer, which is why there is no catch-all here. */}
        <Route
          path="/admin"
          element={
            <RequireSession>
              <AdminScreen {...screenProps} />
            </RequireSession>
          }
        >
          <Route index element={<Navigate to="/admin/data" replace />} />
          {/* The service and the table are optional so that `/admin/data` is a
              real address: it resolves to the catalog's first table and redirects
              into it, in the bar rather than silently. */}
          <Route path="/admin/data/:service?/:table?" element={<AdminDataSection />} />
          {/* One row of that table, by its primary key (§5.8). The same section:
              the card replaces the table in the body while the rail and the
              catalog column stay, so this is a deeper address rather than another
              screen. */}
          <Route path="/admin/data/:service/:table/:id" element={<AdminDataSection />} />
          {/* The Events section has two views under one section head (§5.8), so
              the head is a layout route and each view is a child of it: the
              Problems / Outbox switch is then rendered once and `aria-current`
              comes from the router rather than from a component asserting it.
              Problems is the index — the section opens on the summary, and there
              is no redirect because the summary *is* the root. */}
          <Route path="/admin/events" element={<AdminEventsSection />}>
            <Route index element={<AdminEventsProblems />} />
            {/* The service is optional so that `/admin/events/outbox` is a real
                address: it resolves into the first service with an outbox and
                redirects there, in the bar rather than silently. */}
            <Route path="/admin/events/outbox/:service?" element={<AdminOutboxSection />} />
            {/* One event of that journal, by its id — the same section with the
                card in place of the table. */}
            <Route path="/admin/events/outbox/:service/:id" element={<AdminOutboxSection />} />
          </Route>
          {/* The one section of this area that writes (§5.8). No child routes:
              an account is a row of a table the Data section already addresses,
              so there is nothing here a deeper address would open — and the two
              writes are dialogs over the list rather than pages of their own. */}
          <Route path="/admin/users" element={<AdminUsersSection />} />
          {/* The audit log (TAS-251). No child routes: an entry has no id, so
              it opens in place under its row rather than at an address. */}
          <Route path="/admin/audit" element={<AdminAuditSection />} />
          {/* Every section is drawn, including the ones with no endpoints yet
              (§4.19) — the shape of the area is itself information. */}
          {adminSections
            .filter((section) => section.stories.length > 0)
            .map((section) => (
              <Route
                key={section.id}
                path={section.path}
                element={<AdminSectionPlaceholder section={section} />}
              />
            ))}
        </Route>
        {/* The reader's own settings (TAS-380, DESIGN.md §5.9): an area with
            sections like /admin, behind the session guard and open to every
            role. An address inside /settings that matches no section falls
            through to the `*` route below, as /admin's do. */}
        <Route
          path="/settings"
          element={
            <RequireSession>
              <SettingsScreen {...screenProps} setTheme={setTheme} />
            </RequireSession>
          }
        >
          <Route index element={<Navigate to="/settings/profile" replace />} />
          <Route path="/settings/profile" element={<SettingsProfileSection />} />
          <Route path="/settings/tokens" element={<SettingsTokensSection />} />
          <Route path="/settings/connected-apps" element={<SettingsConnectedAppsSection />} />
          <Route path="/settings/appearance" element={<SettingsAppearanceSection />} />
        </Route>
        {/* An unknown URL is an answer, not a redirect: bouncing to /projects
            hid the typo and pretended the address was fine (DESIGN.md §4.18).
            It stays outside the guard for the same reason — a signed-out visitor
            asking for a page that does not exist gets told that, not a login
            form implying the page is behind one. */}
        <Route path="*" element={<NotFoundScreen />} />
      </Routes>
    </ErrorBoundary>
  );
}
