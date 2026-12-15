import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { taskaApi } from "../api/client";
import { ApiNotice } from "../components/ApiNotice";
import { AuthShell } from "../components/AuthShell";
import { useDocumentTitle } from "../hooks/useCompanies";
import { ACCOUNT_DOCUMENT_TITLE, COMPANIES_ROUTE, CREATE_COMPANY_ROUTE } from "../lib/companies";
import { focusNonControl } from "../lib/inputModality";
import { ME_QUERY_KEY } from "../lib/ownAvatarLink";
import type { ScreenProps } from "./App";
import { ACCOUNT_LEAD, CONFIRM_ADDRESS_HINT, CREATE_COMPANY_LINK } from "./accountText";
import { CompanyConnectedApps, ConnectedAppsLoading } from "./settings/CompanyConnectedApps";
import { AccountEmail } from "./settings/SettingsAccountSection";
import { AccessTokens, TokensLoading } from "./settings/SettingsTokensSection";

/** What a navigation to `/account` may carry: from the picker, the heading takes focus (§7 exception 4). */
export interface AccountRouteState {
  focusHeading?: boolean;
  /** From «Confirm email» (TAS-592, §4.59 R8): the Email section's heading takes focus instead. */
  focusEmail?: boolean;
}

const NOTHING_UNSEEN: ReadonlySet<string> = new Set();
const ignore = () => {};

/**
 * DESIGN.md §4.45 «Токены и подключения вне компании» (TAS-509, the companies
 * build only; art-director's addendum ruling 4, api-contract-guard B3):
 * `/account` in the picker's shell — the reader's access tokens and connected
 * apps in every company, with Revoke and Disconnect, and nothing to create.
 * Since develop `13e240d2` a company's connection is disconnected from any web
 * session of the account (TAS-564 B9, §4.57 R12), so every row here has
 * Disconnect. A membership lost closes its company (§4.35) and Settings live
 * only under a company, so without this card a reader with no company left
 * could not see the tokens and connections they made, or revoke and
 * disconnect them. Both lists, the token `DELETE` and both Disconnects accept
 * the account session — which is what a tab without a company sends
 * (`WebSessionClient.call`); a tab still holding one sends its own, which the
 * routes accept as well.
 *
 * The rows are Settings' own (`AccessTokens`, `CompanyConnectedApps`) in their
 * `account` placement: the company line, the confirmation strip, the refusal
 * note and each section's hidden status — under each section's `h2`, with no
 * lead, no Connect an AI agent or app, and no «never shown» line.
 *
 * Since TAS-592 (§4.59 R8) the page is the account's page, «Account»: its
 * first section is Email — Settings › Account's own row (`AccountEmail`), so
 * a reader with no company can confirm their address for a free company.
 * «Confirm email» on the creation form lands on its heading, and only that
 * arrival is told how to confirm the address and, once it is done, offered
 * the way back to the form.
 */
export function AccountScreen({ theme, toggleTheme }: ScreenProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const state = (location.state ?? {}) as AccountRouteState;
  const me = useQuery({ queryKey: ME_QUERY_KEY, queryFn: () => taskaApi.getCurrentUser() });
  const heading = useRef<HTMLHeadingElement>(null);
  /** The tokens section's one persistent status region (§5.6): a revoke's answer. */
  const [said, setSaid] = useState<{ text: string; seq: number } | null>(null);
  const say = useCallback((text: string) => setSaid((current) => ({ text, seq: (current?.seq ?? 0) + 1 })), []);
  // The Email section (§4.59 R8): as in Settings › Account, the form in the
  // trigger's place, the trigger refused while a write is out, focus back on
  // it when the form gives way — the ring after a success, not after Cancel.
  const emailHeading = useRef<HTMLHeadingElement>(null);
  const emailTrigger = useRef<HTMLButtonElement>(null);
  const [emailOpen, setEmailOpen] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailSaid, setEmailSaid] = useState<{ key: number; text: string } | null>(null);
  const [emailRefocus, setEmailRefocus] = useState<{ visible: boolean } | null>(null);
  /**
   * Brought here by «Confirm email» (§4.59 R8): `"asked"` until the address is
   * confirmed — the line under it says how — then `"done"`, and the way back
   * to the refused form stands beside the success line. `null` for any other
   * arrival.
   */
  const [confirming, setConfirming] = useState<"asked" | "done" | null>(() => (state.focusEmail ? "asked" : null));

  useDocumentTitle(ACCOUNT_DOCUMENT_TITLE);
  useEffect(() => {
    // From «Confirm email», the Email heading; from the picker, the page's —
    // the ring only after the keyboard (§7 «Программный фокус после
    // указателя»); the first screen of a tab, none.
    if (state.focusEmail) focusNonControl(emailHeading.current ?? heading.current);
    else if (state.focusHeading) focusNonControl(heading.current);
    // The request is this arrival's, not the entry's: history keeps an entry's
    // state through a reload and Back, when the address may be confirmed
    // already — here or elsewhere, which no answer says — and the line would
    // send the reader to a 409. So the entry forgets it once it is read.
    if (state.focusEmail) {
      const { focusEmail: _read, ...rest } = state;
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state: rest });
    }
    // On arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const trigger = emailTrigger.current;
    if (emailRefocus === null || !trigger) return;
    if (!emailRefocus.visible) {
      trigger.focus();
      return;
    }
    try {
      trigger.focus({ focusVisible: true });
    } catch {
      trigger.focus();
    }
  }, [emailRefocus]);

  const user = me.data ?? null;

  return (
    <AuthShell entrance="app" theme={theme} toggleTheme={toggleTheme}>
      <div className="account-card">
        <h1 className="auth-title" ref={heading} tabIndex={-1}>
          Account
        </h1>
        <p className="account-lead">{ACCOUNT_LEAD}</p>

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
            <section className="account-section account-email">
              <div className="settings-row account-email-row">
                <AccountEmail
                  busy={emailBusy}
                  headingRef={emailHeading}
                  hint={confirming === "asked" ? CONFIRM_ADDRESS_HINT : undefined}
                  loadFailed={me.isError}
                  onCancel={() => {
                    setEmailOpen(false);
                    setEmailRefocus({ visible: false });
                  }}
                  onDone={(text) => {
                    setEmailSaid((last) => ({ key: (last?.key ?? 0) + 1, text }));
                    // A changed address is confirmed by its code as the own one is (develop's `EmailChangeStore.confirm`).
                    setConfirming((current) => (current === null ? null : "done"));
                    setEmailOpen(false);
                    setEmailRefocus({ visible: true });
                  }}
                  onOpen={() => {
                    setEmailSaid(null);
                    setEmailRefocus(null);
                    setEmailOpen(true);
                  }}
                  onPending={setEmailBusy}
                  open={emailOpen}
                  placement="account"
                  triggerRef={emailTrigger}
                  user={user ?? undefined}
                />
              </div>
              {/* Mounted with the section: «Email changed.» / «Email confirmed.» is a change to announce (B11). */}
              <p className="settings-account-success" role="status">
                {emailSaid ? <span key={emailSaid.key}>{emailSaid.text}</span> : null}
                {emailSaid && confirming === "done" ? (
                  <>
                    {" "}
                    <Link className="admin-note-link" to={CREATE_COMPANY_ROUTE}>
                      {CREATE_COMPANY_LINK}
                    </Link>
                  </>
                ) : null}
              </p>
            </section>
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
