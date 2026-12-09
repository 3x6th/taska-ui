import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { taskaApi } from "../api/client";
import { ApiNotice } from "../components/ApiNotice";
import { AuthShell } from "../components/AuthShell";
import { useDocumentTitle } from "../hooks/useCompanies";
import { ACCOUNT_DOCUMENT_TITLE, COMPANIES_ROUTE } from "../lib/companies";
import { focusNonControl } from "../lib/inputModality";
import { ME_QUERY_KEY } from "../lib/ownAvatarLink";
import type { ScreenProps } from "./App";
import { CompanyConnectedApps, ConnectedAppsLoading } from "./settings/CompanyConnectedApps";
import { AccessTokens, TokensLoading } from "./settings/SettingsTokensSection";

/** What a navigation to `/account` may carry: from the picker, the heading takes focus (§7 exception 4). */
export interface AccountRouteState {
  focusHeading?: boolean;
}

const NOTHING_UNSEEN: ReadonlySet<string> = new Set();
const ignore = () => {};

/**
 * DESIGN.md §4.45 «Токены и подключения вне компании» (TAS-509, the companies
 * build only; art-director's addendum ruling 4, api-contract-guard B3):
 * `/account` in the picker's shell — the reader's access tokens and connected
 * apps in every company, with Revoke, Disconnect for a connection that names
 * no company, and nothing to create. A company's connection is disconnected
 * only from that company's own session (develop `55021b13`, §4.56 S11), so
 * here its row says which company to open instead. A membership lost closes
 * its company (§4.35) and Settings live only under a company, so without this
 * card a reader with no company left could not see the tokens and connections
 * they made, revoke those tokens, or end a connection that names no company. A
 * company's connection is only listed here: it ends from that company's own
 * session, which such a reader can no longer open. Both lists, the token
 * `DELETE` and the company-less Disconnect accept the account session — which
 * is what a tab without a company sends (`WebSessionClient.call`); a tab still
 * holding one sends its own, which the routes accept as well.
 *
 * The rows are Settings' own (`AccessTokens`, `CompanyConnectedApps`) in their
 * `account` placement: the company line, the confirmation strip, the refusal
 * note and each section's hidden status — under each section's `h2`, with no
 * lead, no Connect an AI agent or app, and no «never shown» line.
 */
export function AccountScreen({ theme, toggleTheme }: ScreenProps) {
  const location = useLocation();
  const state = (location.state ?? {}) as AccountRouteState;
  const me = useQuery({ queryKey: ME_QUERY_KEY, queryFn: () => taskaApi.getCurrentUser() });
  const heading = useRef<HTMLHeadingElement>(null);
  /** The tokens section's one persistent status region (§5.6): a revoke's answer. */
  const [said, setSaid] = useState<{ text: string; seq: number } | null>(null);
  const say = useCallback((text: string) => setSaid((current) => ({ text, seq: (current?.seq ?? 0) + 1 })), []);

  useDocumentTitle(ACCOUNT_DOCUMENT_TITLE);
  useEffect(() => {
    // From the picker, the heading — the ring only after the keyboard (§7
    // «Программный фокус после указателя»); the first screen of a tab, none.
    if (state.focusHeading) focusNonControl(heading.current);
    // On arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const user = me.data ?? null;

  return (
    <AuthShell entrance="app" theme={theme} toggleTheme={toggleTheme}>
      <div className="account-card">
        <h1 className="auth-title" ref={heading} tabIndex={-1}>
          Tokens and apps
        </h1>
        <p className="account-lead">
          Your access tokens and connected apps in every company. You can revoke tokens here. To create a token or to
          disconnect an app from a company, open the company.
        </p>

        {user === null && me.isError ? (
          <div className="token-read-failure account-profile-failure">
            <ApiNotice error={me.error} live="off">
              Your profile could not be loaded.
            </ApiNotice>
            <button
              aria-disabled={me.isFetching || undefined}
              className="secondary-button compact-button"
              onClick={() => {
                if (!me.isFetching) void me.refetch();
              }}
              type="button"
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <section className="account-section">
              {user ? (
                // Keyed by account: one account's tokens are never drawn under another's.
                <AccessTokens key={user.id} mode="account" onUnseenGone={ignore} say={say} unseen={NOTHING_UNSEEN} userId={user.id} />
              ) : (
                <>
                  <h2 className="account-section-title">Access tokens</h2>
                  <TokensLoading />
                </>
              )}
              <div className="visually-hidden" role="status">
                {said ? <span key={said.seq}>{said.text}</span> : null}
              </div>
            </section>
            <section className="account-section">
              {user ? (
                <CompanyConnectedApps key={user.id} placement="account" userId={user.id} />
              ) : (
                <>
                  <h2 className="account-section-title">Connected apps</h2>
                  <ConnectedAppsLoading />
                </>
              )}
            </section>
          </>
        )}

        <Link className="auth-ghost account-all" state={{ focusHeading: true }} to={COMPANIES_ROUTE}>
          All companies
        </Link>
      </div>
    </AuthShell>
  );
}
