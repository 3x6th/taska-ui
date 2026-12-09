import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Route, Routes, useNavigate } from "react-router-dom";
import type { TaskaApi } from "../api/TaskaApi";
import { useMutation } from "../hooks/useMutation";
import { useTheme, type Theme } from "../hooks/useTheme";
import { ME_QUERY_KEY } from "../lib/ownAvatarLink";
import { AdminCheckFailed, AdminRefusal } from "./AdminGateScreens";
import { AdminHostContext, type AdminHost } from "./adminHost";
import { adminSectionRoutes } from "./adminRoutes";
import { AdminNotFound, AdminSections, AdminShell } from "./AdminShell";
import { AdminSignIn } from "./AdminSignIn";

/**
 * Taska Admin (TAS-526): the platform console as an app of its own — its own
 * address, sign-in, session and deploy, the product's sections and visual
 * language, and access for `GLOBAL_ADMIN` only.
 *
 * Three answers before any section is drawn. No session: the sign-in form, in
 * place of the address asked for, which is left as it is so the address comes
 * back after signing in. A session: `GET /users/me`, with nothing on screen but
 * a status for a screen reader while it answers. Then the role — the console
 * for `GLOBAL_ADMIN`, a refusal for anyone else or for a role the server did
 * not state, and «couldn't check» when the read itself failed. The gate hides
 * the console; the server is what protects it.
 *
 * `api` is the app's own (`createAdminApi`); the sections get it through
 * `AdminHostContext`, as the product's legacy `/admin` hands them its own.
 */
export function AdminApp({ api, productUrl = "/" }: { api: TaskaApi; productUrl?: string }) {
  const { theme, toggleTheme } = useTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  // Synchronous, so a reload with a session never shows the form for a frame.
  const [signedIn, setSignedIn] = useState(() => api.hasSession());
  const [expired, setExpired] = useState(false);
  const host = useMemo<AdminHost>(() => ({ api, root: "" }), [api]);

  // A session the server rejected and could not refresh: everything read under
  // it goes, and the form says why it is back. The address stays, so signing in
  // again returns to it.
  useEffect(
    () =>
      api.onSessionExpired(() => {
        queryClient.clear();
        setExpired(true);
        setSignedIn(false);
      }),
    [api, queryClient],
  );

  const signOut = useMutation({
    mutationFn: () => api.logout(),
    onSuccess: () => {
      queryClient.clear();
      setExpired(false);
      setSignedIn(false);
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

  if (!signedIn) {
    return (
      <AdminSignIn
        api={api}
        expired={expired}
        onSignedIn={() => {
          setExpired(false);
          setSignedIn(true);
        }}
        theme={theme}
        toggleTheme={toggleTheme}
      />
    );
  }

  return (
    <AdminHostContext.Provider value={host}>
      <AdminGate api={api} cardProps={cardProps} productUrl={productUrl} />
    </AdminHostContext.Provider>
  );
}

function AdminGate({
  api,
  cardProps,
  productUrl,
}: {
  api: TaskaApi;
  cardProps: { theme: Theme; toggleTheme: () => void; onSignOut: () => void; signingOut: boolean };
  productUrl: string;
}) {
  // The same key the Users section reads the signed-in account under, so its
  // read costs no request.
  const meQuery = useQuery({ queryKey: ME_QUERY_KEY, queryFn: () => api.getCurrentUser() });

  if (meQuery.isPending) {
    // Nothing drawn for the eye — not even the bar, which a refusal would then
    // replace — and a status for a screen reader, which `aria-busy` on an
    // empty landmark would not give it.
    return (
      <main aria-busy="true" className="page-shell">
        <p className="visually-hidden" role="status">
          Loading
        </p>
      </main>
    );
  }

  // Only when there is no answer at all: a background re-read that fails keeps
  // the account already known, and the console on screen.
  const user = meQuery.data;
  if (user === undefined) {
    return (
      <AdminCheckFailed
        {...cardProps}
        error={meQuery.error}
        onRetry={() => void meQuery.refetch()}
        retrying={meQuery.isFetching}
      />
    );
  }

  if (user.globalRole !== "GLOBAL_ADMIN") {
    return <AdminRefusal {...cardProps} email={user.email || null} productUrl={productUrl} />;
  }

  return (
    <Routes>
      <Route element={<AdminShell {...cardProps} productUrl={productUrl} user={user} />}>
        <Route element={<AdminSections />}>{adminSectionRoutes("")}</Route>
        <Route path="*" element={<AdminNotFound />} />
      </Route>
    </Routes>
  );
}
