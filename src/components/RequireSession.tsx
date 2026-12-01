import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { taskaApi } from "../api/client";
import { metaQueryOptions } from "../hooks/useMeta";
import type { ProviderRefusal } from "../screens/authText";
import { accountDeletionOpen, subscribeAccountDeletion } from "../lib/accountDeletion";
import { useAppPath } from "../lib/companyAddress";

/** What the login screen is told about the navigation that sent the user there. */
export interface LoginRedirectState {
  /** The in-app path to return to after signing in. */
  from?: string;
  /** True when the user did not leave on their own — the session was rejected. */
  expired?: boolean;
  /**
   * True when an invitation was just activated (DESIGN.md §4.27): the account
   * has a password now and nobody is signed in, so the form says so and waits
   * for the email.
   */
  activated?: boolean;
  /**
   * True when a password reset was just completed (TAS-527): the server ended
   * every session of the account and this browser's with it, so the form says
   * the password is reset and waits for the email — read once, like `activated`.
   */
  recovered?: boolean;
  /**
   * A provider sign-in that did not finish (DESIGN.md §4.31): the refusal the
   * callback met, with its request id, carried to the form that draws it —
   * read once, then taken out of the history entry like `activated`.
   */
  providerRefusal?: ProviderRefusal;
  /**
   * True when the reader followed «enter your invitation token» under Create
   * account (TAS-467): `/invite` opens with focus in the Invitation token field,
   * where they act. Only that arrival — a direct visit and the emailed link keep
   * their own focus — read once, then taken out of the history entry like
   * `activated`.
   */
  enterToken?: boolean;
  /**
   * The companies build only (TAS-503, DESIGN.md §4.44): a company invitation
   * just created this account, which holds no session yet — `/login` says so,
   * fills Email from the answer's `membership.email` when there is one, and
   * puts focus in Password. Read once, then taken out of the history entry
   * like `activated`.
   */
  accountReady?: { company: string | null; email: string | null };
}

/** Where a signed-in user goes when nothing more specific was requested. */
export const DEFAULT_SIGNED_IN_ROUTE = "/projects";

/**
 * The private-route guard (DESIGN.md §5.1). Wraps every screen that needs a
 * session; `*` (Page not found) and `/invite` stay outside it on purpose.
 *
 * `hasSession()` is read during render rather than mirrored into state: it is a
 * synchronous read of the credentials this client holds, every navigation
 * re-renders, and a stale mirror is exactly how a signed-out user ends up
 * looking at an empty board. The server stays authoritative — this only decides
 * whether it is worth asking.
 */
export function RequireSession({ children }: { children: ReactNode }) {
  // The path with its company prefix in the companies build (TAS-500), so the
  // sign-in returns to the same company; today's build has none to add.
  const appPath = useAppPath();
  const signedIn = taskaApi.hasSession();
  // `GET /meta`, started here so it leaves in the same round as the page's own
  // first reads and nothing waits on it (TAS-173). Never without a session: a
  // 401 from it would end one. Above the early return, because hooks may not
  // be conditional.
  useQuery({ ...metaQueryOptions, enabled: signedIn });
  // Subscribed, not read once (TAS-508, release-reviewer B1): Back from
  // `/account-deleted` draws this guard while the page's outcome is still
  // held, and the page lets go of it only as it unmounts — then this draws
  // again, into `/login`, instead of staying blank.
  const deletionOpen = useSyncExternalStore(subscribeAccountDeletion, accountDeletionOpen, accountDeletionOpen);

  if (!signedIn) {
    // A deletion of the account is out, or its answer was lost (TAS-508,
    // api-contract-guard B4): the session that just went may have gone with the
    // account, and where the tab lands is the deletion's to say —
    // `/account-deleted`, which `App` opens. No `/login` frame on the way.
    if (deletionOpen) return null;
    // A bare visit to "/" lands here too, as the /projects it redirects into,
    // and needs no special case: /projects is where a visitor with nothing
    // specific in mind goes anyway, so returning them there is the same
    // destination under a different name.
    const from = appPath;
    return <Navigate to="/login" replace state={{ from } satisfies LoginRedirectState} />;
  }

  return children;
}
