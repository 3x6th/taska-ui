import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Route, Routes, useNavigate } from "react-router-dom";
import type { TaskaApi } from "../api/TaskaApi";
import type { AuthShellEntrance } from "../components/AuthShell";
import type { User } from "../domain/types";
import { isMfaRequired } from "../lib/adminCodeText";
import { useMutation } from "../hooks/useMutation";
import { useTheme, type Theme } from "../hooks/useTheme";
import { ME_QUERY_KEY } from "../lib/ownAvatarLink";
import { forgetSignOutNotice, holdSignOutOutcome } from "../lib/signOutNotice";
import { AdminCheckFailed, AdminRefusal } from "./AdminGateScreens";
import { AdminHostContext, type AdminHost } from "./adminHost";
import { adminSectionRoutes } from "./adminRoutes";
import { AdminNotFound, AdminSections, AdminShell } from "./AdminShell";
import { AdminSignIn } from "./AdminSignIn";

/**
 * How this tab holds a session: none, one found in storage at load, or one
 * opened on the sign-in card here. The last two differ only in how the gate's
 * first screen arrives (DESIGN.md §5.8, R3).
 */
type Session = "none" | "stored" | "opened";

/**
 * Taska Admin (TAS-526): the platform console as an app of its own — its own
 * address, sign-in, session and deploy, the product's sections and visual
 * language, and access for `GLOBAL_ADMIN` only.
 *
 * Three answers before any section is drawn. No session: the sign-in form, in
 * place of the address asked for, which is left as it is so the address comes
 * back after signing in. A session: `GET /users/me` — read by the sign-in
 * itself, which holds «Signing in» until it settles, or, for a session found
 * at load, with nothing on screen but a status for a screen reader while it
 * answers. Then the role — the console for `GLOBAL_ADMIN`, a refusal for
 * anyone else or for a role the server did not state, and «couldn't check»
 * when the read itself failed. The gate hides the console; the server is what
 * protects it.
 *
 * `api` is the app's own (`createAdminApi`); the sections get it through
 * `AdminHostContext`, so a test hands them a fake the same way.
 * `productUrl` is the product's base, where «Taska» in the bar and «Go to
 * Taska» on the refusal lead (`productBase`, src/lib/basePaths.ts).
 */
export function AdminApp({ api, productUrl = "/" }: { api: TaskaApi; productUrl?: string }) {
  const { theme, toggleTheme } = useTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  // Synchronous, so a reload with a session never shows the form for a frame.
  const [session, setSession] = useState<Session>(() => (api.hasSession() ? "stored" : "none"));
  const [expired, setExpired] = useState(false);
  /** Moved when a session is dropped under the sign-in card, so the card is drawn afresh — its step forgotten. */
  const [signInRound, setSignInRound] = useState(0);
  const [accountRound, setAccountRound] = useState(0);
  const [managementReceipt, setManagementReceipt] = useState<string | null>(null);
  const host = useMemo<AdminHost>(() => ({ api, onManagementAccessEnded: (actor, receipt) => {
    if (api.currentAccountId() !== actor) return;
    setManagementReceipt(receipt);
    queryClient.clear();
    setSession("none");
    void api.logout(actor).catch(() => undefined);
  } }), [api, queryClient]);
  const me = useMemo(() => meQueryOptions(api), [api]);
  const displayedSession = useRef(session);
  useLayoutEffect(() => { displayedSession.current = session; }, [session]);
  useEffect(() => {
    let previous = api.currentAccountId();
    let family = api.currentAccountSessionId();
    return api.onWorkspaceChange(() => {
      const next = api.currentAccountId();
      const nextFamily = api.currentAccountSessionId();
      if (next === previous && nextFamily === family) return;
      const was = previous;
      previous = next;
      family = nextFamily;
      if (was === null && displayedSession.current === "none") return;
      if (next !== null) setManagementReceipt(null);
      queryClient.clear();
      setAccountRound(round => round + 1);
      setSession(api.hasSession() ? "stored" : "none");
    });
  }, [api, queryClient]);


  // A session the server rejected and could not refresh: everything read under
  // it goes, and the form says why it is back. The address stays, so signing in
  // again returns to it.
  useEffect(
    () =>
      api.onSessionExpired(() => {
        queryClient.clear();
        setExpired(true);
        setSession("none");
      }),
    [api, queryClient],
  );

  // A web session opened without the emailed code — a role raised under a
  // live session — answers the role read with 403 `MFA_REQUIRED` (R8): the
  // console drops it — a sign-out, which asks the server to end it too
  // (TAS-592) and drops it locally whatever the answer — and the sign-in
  // comes back with the expired session's notice, not the «couldn't check»
  // card.
  const dropUncoded = useCallback(() => {
    void api.logout().catch(() => undefined);
    queryClient.clear();
    setExpired(true);
    setSignInRound((round) => round + 1);
    setSession("none");
  }, [api, queryClient]);

  const signOut = useMutation({
    mutationFn: () => api.logout(api.currentAccountId() ?? undefined),
    onSuccess: (result) => {
      // A web session's end the server did not confirm (TAS-592, §4.59 R2–R3):
      // the sign-in card says so, from memory, until the next sign-in.
      holdSignOutOutcome(result);
      queryClient.clear();
      setExpired(false);
      setSession("none");
      // A deliberate sign-out starts the next session at the first section,
      // not wherever this one stopped.
      void navigate("/", { replace: true });
    },
  });
  const cardProps = {
    theme,
    toggleTheme,
    onSignOut: () => signOut.mutate(),
    signingOut: signOut.isPending,
  };

  if (session === "none") {
    return (
      <>{managementReceipt ? <p className="admin-note" role="status">{managementReceipt}</p> : null}<AdminSignIn
        api={api}
        expired={expired}
        key={signInRound}
        onSignedIn={() => {
          setExpired(false);
          forgetSignOutNotice();
          setManagementReceipt(null);
          setSession("opened");
        }}
        // Into the gate's own key, so the gate opens on the answer — or on the
        // failure, which is the gate's to draw (R3 (c)) and not the sign-in's.
        readRole={() =>
          queryClient.fetchQuery(me).then(
            () => true,
            (error: unknown) => {
              if (!isMfaRequired(error)) return true;
              dropUncoded();
              return false;
            },
          )
        }
        theme={theme}
        toggleTheme={toggleTheme}
      /></>
    );
  }

  return (
    <AdminHostContext.Provider value={host}>
      <AdminGate
        key={accountRound}
        cardProps={cardProps}
        me={me}
        onMfaRequired={dropUncoded}
        opened={session === "opened"}
        productUrl={productUrl}
        management={api.getTenancy().adminConsole && !api.getTenancy().providerSignIn && !api.getTenancy().companies}
      />
    </AdminHostContext.Provider>
  );
}

/**
 * The signed-in account, read by the sign-in and by the gate alike. Under the
 * key the Users section reads it by, so its read costs no request.
 */
function meQueryOptions(api: TaskaApi) {
  return queryOptions<User>({ queryKey: ME_QUERY_KEY, queryFn: () => api.getCurrentUser() });
}

/** What the gate draws, in the order it can come to draw it. */
type GateScreen = "loading" | "failed" | "refused" | "console";

function AdminGate({
  me,
  opened,
  cardProps,
  onMfaRequired,
  productUrl,
  management,
}: {
  management: boolean;
  me: ReturnType<typeof meQueryOptions>;
  /** The role read answered 403 `MFA_REQUIRED` (R8): the app drops the session. */
  onMfaRequired: () => void;
  /** The session was opened on the sign-in card, which this gate replaces. */
  opened: boolean;
  cardProps: { theme: Theme; toggleTheme: () => void; onSignOut: () => void; signingOut: boolean };
  productUrl: string;
}) {
  // Not again on arrival: a read the sign-in made and that failed is the
  // answer to draw, and «Try again» is how the reader asks for another.
  const meQuery = useQuery({ ...me, retryOnMount: false });
  // Only ever goes up: 0 until the first read has failed, through its retry.
  const failures = meQuery.errorUpdateCount;
  // The last failure, kept because react-query clears `error` while a query
  // with no data refetches — the card keeps the server's words and request id
  // on screen through «Checking» rather than losing them for its length.
  const [lastError, setLastError] = useState<Error | null>(null);
  if (meQuery.error && meQuery.error !== lastError) setLastError(meQuery.error);

  // A session found at load — or re-read under one — that has no code (R8).
  const uncoded = meQuery.error !== null && isMfaRequired(meQuery.error);
  useEffect(() => {
    if (uncoded) onMfaRequired();
  }, [uncoded, onMfaRequired]);

  const user = meQuery.data;
  const screen: GateScreen =
    user === undefined ? (failures === 0 ? "loading" : "failed") : user.globalRole === "GLOBAL_ADMIN" ? "console" : "refused";

  // What the screen on display replaced, kept React's way for a previous
  // value — during render, so a card knows on its first frame whether it
  // enters. A card that replaces a card — the sign-in card, or one of the
  // gate's — continues it and does not enter a second time (§3, R3); the
  // console that replaces one puts focus on its heading, where the card's
  // controls had it.
  const [shown, setShown] = useState<{ screen: GateScreen; replaced: GateScreen | "sign-in" | null }>(() => ({
    screen,
    replaced: opened ? "sign-in" : null,
  }));
  if (shown.screen !== screen) setShown({ screen, replaced: shown.screen });
  const replaced = shown.screen === screen ? shown.replaced : shown.screen;
  const afterCard = replaced === "sign-in" || replaced === "failed" || replaced === "refused";
  const entrance: AuthShellEntrance = afterCard ? "none" : "app";

  if (user === undefined || uncoded) {
    if (failures === 0 || uncoded) {
      // The first read of a session found at load, before any failure (R3
      // (a)): nothing drawn for the eye — not even the bar, which a refusal
      // would then replace — and a status for a screen reader, which
      // `aria-busy` on an empty landmark would not give it. Never after a
      // failure: «Try again» keeps the card on screen (R3 (c)).
      return (
        <main aria-busy="true" className="page-shell">
          <p className="visually-hidden" role="status">
            Loading
          </p>
        </main>
      );
    }
    return (
      <AdminCheckFailed
        {...cardProps}
        attempt={failures}
        entrance={entrance}
        error={meQuery.error ?? lastError}
        onRetry={() => void meQuery.refetch()}
        retrying={meQuery.isFetching}
      />
    );
  }

  // A background re-read that fails keeps the account already known, and
  // whatever is on screen for it.
  if (user.globalRole !== "GLOBAL_ADMIN") {
    return <AdminRefusal {...cardProps} email={user.email || null} entrance={entrance} productUrl={productUrl} />;
  }

  return (
    <Routes>
      <Route element={<AdminShell {...cardProps} focusHeadingOnArrival={afterCard} productUrl={productUrl} user={user} />}>
        <Route element={<AdminSections management={management} />}>{adminSectionRoutes(management)}</Route>
        <Route path="*" element={<AdminNotFound />} />
      </Route>
    </Routes>
  );
}
