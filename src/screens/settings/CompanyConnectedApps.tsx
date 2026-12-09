import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { taskaApi } from "../../api/client";
import { apiErrorFacts, isWorkspaceClosed } from "../../api/errors";
import { ApiNotice } from "../../components/ApiNotice";
import { AddressLink } from "../../components/CompanyRouter";
import { ErrorNote } from "../../components/ErrorNote";
import type { ConnectedApp, ConnectedApps } from "../../domain/types";
import { useCompanies } from "../../hooks/useCompanies";
import { useMutation } from "../../hooks/useMutation";
import { companyRoute } from "../../lib/companies";
import { useCompanyAddress } from "../../lib/companyAddress";
import { formatDayWithYearIfOther } from "../../lib/format";
import { focusNonControl } from "../../lib/inputModality";
import {
  companyLineText,
  disconnectElsewhere,
  disconnectEnds,
  disconnectLabel,
  disconnectQuestion,
  disconnectRefusalText,
  disconnectRefusedStatus,
  disconnectScope,
  disconnectedStatus,
  offersDisconnect,
  rowCompany,
  type DisconnectScope,
  type RowCompany,
} from "./integrationText";
import { resendOnceIfVoided } from "./accountRequests";
import { ConnectAiApp } from "./McpConnect";

const keyFor = (userId: string) => ["connected-apps", userId] as const;
const displayDate = (value: string | null) =>
  value === null || Number.isNaN(Date.parse(value)) ? null : formatDayWithYearIfOther(value);

/** A row's identity (addendum ruling 2): the app and its company; a second row with both the same — today's gateway can send two with no company — takes its index. */
function rowKeys(items: readonly ConnectedApp[]): string[] {
  const seen = new Set<string>();
  return items.map((item, index) => {
    const base = `${item.appId}:${item.tenantId ?? ""}`;
    const key = seen.has(base) ? `${base}@${index}` : base;
    seen.add(base);
    return key;
  });
}


export function ConnectedAppsLoading() {
  return (
    <div aria-busy="true" className="token-list-loading">
      <span className="visually-hidden" role="status">
        Loading connected apps
      </span>
      {[0, 1].map((row) => (
        <div aria-hidden="true" className="token-skeleton-row" key={row}>
          <span className="value-skeleton token-skeleton-name" />
          <span className="value-skeleton token-skeleton-meta" />
        </div>
      ))}
    </div>
  );
}

/**
 * Connected apps in the companies build (TAS-509; DESIGN.md §5.9 «Connected
 * apps — сборка B2B», art-director's addendum ruling 2, api-contract-guard
 * ruling 4 and B2; §4.56 S11): one row per app and company, each saying its
 * company. A company's row is disconnected with `?tenantId=` (TAS-556), which
 * the server takes only from that company's own session (develop `55021b13`,
 * a foreign company → 403 `PERMISSION_DENIED`) — so it gets Disconnect only in
 * that company's Settings, and elsewhere a last line that says where to go
 * (`disconnectElsewhere`). A row that names no company goes by
 * `…/without-tenant`, which ends the app's company-less connections and
 * nothing else, everywhere. A refusal brings back what left.
 *
 * Two placements: Settings › Connected apps under a company, with its lead and
 * the Connect an AI app block; and `/account` (§4.45), outside every company,
 * under the section's own `h2` with no block. The rows wait for both the list
 * and the account's company list (`["tenants"]`, cached — no read of its own).
 */
export function CompanyConnectedApps({ userId, placement }: { userId: string; placement: "settings" | "account" }) {
  const client = useQueryClient();
  const key = keyFor(userId);
  const account = placement === "account";
  const query = useQuery({
    queryKey: key,
    queryFn: () => taskaApi.listConnectedApps(),
    // Outside a company the list is the account's whatever credential went:
    // an answer voided because the tab's company closed meanwhile is asked
    // once more, now with the account session (§4.45).
    retry: account ? (count: number, error: Error) => isWorkspaceClosed(error) && count < 1 : false,
  });
  const companies = useCompanies();
  const tenants = companies.data ?? null;
  const tabCompanyId = useCompanyAddress()?.companyId ?? null;
  const [confirming, setConfirming] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<{ key: string; app: string; scope: DisconnectScope; error: unknown } | null>(null);
  const [status, setStatus] = useState("");
  const heading = useRef<HTMLElement | null>(null);
  // Each row's one stop (§4.56 S11): its Disconnect, else its link to the company.
  const buttons = useRef(new Map<string, HTMLElement>());
  const pendingFocus = useRef<string | null>(null);
  const prefix = useId();
  useEffect(() => {
    if (!pendingFocus.current) return;
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (target === "heading") focusNonControl(heading.current);
    else buttons.current.get(target)?.focus();
  });

  const revoke = useMutation({
    // On `/account` a Disconnect voided by the tab's company closing is sent
    // once more, with the account session, rather than dropped
    // (release-reviewer B1); in a company the company's tree is gone with it.
    // A company's row goes with its company (`?tenantId=`); a row that names
    // none by `…/without-tenant`, which leaves the app's company rows alone.
    mutationFn: (vars: { app: ConnectedApp; scope: DisconnectScope; key: string }) => {
      const send = () =>
        vars.app.tenantId === null
          ? taskaApi.revokeConnectedAppWithoutTenant(vars.app.appId)
          : taskaApi.revokeConnectedApp(vars.app.appId, vars.app.tenantId);
      return account ? resendOnceIfVoided(send) : send();
    },
    // Optimistic: what the request ends leaves at once — the company's row, or the app's rows that name no company.
    onMutate: async ({ app, scope }) => {
      await client.cancelQueries({ queryKey: key });
      const items = client.getQueryData<ConnectedApps>(key)?.items ?? [];
      const removed = items.flatMap((item, index) => (disconnectEnds(scope, app, item) ? [{ item, index }] : []));
      client.setQueryData<ConnectedApps>(key, (current) =>
        current ? { ...current, items: current.items.filter((item) => !disconnectEnds(scope, app, item)) } : current,
      );
      return { removed };
    },
    // And every one comes back where it was, the list read again, the note
    // under the pressed row. By the entries removed, each at its index — not
    // by identity: today's gateway can send two rows of one app that are alike
    // (no company on either), and both left (release-reviewer N3). Rows of the
    // app already there came with a read since, which is the server's word.
    onError: (error, { app, scope, key: rowKey }, context) => {
      client.setQueryData<ConnectedApps>(key, (current) => {
        if (!current || current.items.some((item) => disconnectEnds(scope, app, item))) return current;
        const items = [...current.items];
        for (const { item, index } of context?.removed ?? []) {
          items.splice(Math.max(0, Math.min(index, items.length)), 0, item);
        }
        return { ...current, items };
      });
      setRefusal({ key: rowKey, app: app.name, scope, error });
      setStatus(disconnectRefusedStatus(app.name, scope));
      void client.invalidateQueries({ queryKey: key });
    },
    onSuccess: async (_answer, { app, scope }) => {
      // A read that started while the DELETE was out answers from before it:
      // discard it and take the rows out again (TAS-414's reconciliation).
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<ConnectedApps>(key, (current) =>
        current ? { ...current, items: current.items.filter((item) => !disconnectEnds(scope, app, item)) } : current,
      );
      setStatus(disconnectedStatus(app.name, scope));
    },
  });

  const apps = query.data?.items ?? [];
  const keys = rowKeys(apps);
  const waiting = query.isPending || companies.isPending;
  const read = query.data && !waiting ? query.data : null;
  const count = read?.available && apps.length > 0 ? apps.length : null;
  const headingId = `${prefix}-heading`;

  const offered = (item: ConnectedApp) => offersDisconnect(item, placement, tabCompanyId);
  // A row's stop: Disconnect, or the link to its company — a named one.
  const hasStop = (item: ConnectedApp) => offered(item) || rowCompany(item.tenantId, tenants).kind === "named";

  const close = (rowKey: string) => {
    setConfirming(null);
    pendingFocus.current = rowKey;
  };
  const accept = (app: ConnectedApp, index: number, scope: DisconnectScope) => {
    if (revoke.isPending) return;
    // The first row left after the pressed one that has a stop, else the last
    // such before it, else the heading (§4.56 S11(d)).
    const stays = (item: ConnectedApp) => !disconnectEnds(scope, app, item) && hasStop(item);
    const after = apps.findIndex((item, at) => at > index && stays(item));
    let before = -1;
    for (let at = index - 1; at >= 0; at -= 1) {
      if (stays(apps[at])) {
        before = at;
        break;
      }
    }
    const next = after >= 0 ? after : before;
    pendingFocus.current = next >= 0 ? keys[next] : "heading";
    setConfirming(null);
    setRefusal(null);
    revoke.mutate({ app, scope, key: keys[index] });
  };

  return (
    <>
      {account ? (
        <h2
          className="account-section-title"
          id={headingId}
          ref={(node) => {
            heading.current = node;
          }}
          tabIndex={-1}
        >
          Connected apps
          {count !== null ? (
            <>
              {" "}
              <span className="account-section-count">{count}</span>
            </>
          ) : null}
        </h2>
      ) : (
        <p
          className="settings-lead"
          ref={(node) => {
            heading.current = node;
          }}
          tabIndex={-1}
        >
          Each app you connect works only in the company you chose for it, with the access you gave it.
        </p>
      )}
      <div className="visually-hidden" role="status">
        {status}
      </div>
      {waiting ? <ConnectedAppsLoading /> : null}
      {query.isError && !waiting ? (
        <div className="token-read-failure">
          <ApiNotice error={query.error} live="off">
            {query.data ? "Connected apps could not be refreshed. The last loaded list is shown." : "Connected apps could not be loaded."}
          </ApiNotice>
          <button className="secondary-button compact-button" onClick={() => void query.refetch()} type="button">
            Try again
          </button>
        </div>
      ) : null}
      {read && !read.available ? <p className="tokens-unavailable">Connected apps are not available because OAuth is turned off.</p> : null}
      {read?.available && apps.length === 0 ? (
        <p className="tokens-empty">{account ? "No connected apps." : "No apps are connected yet."}</p>
      ) : null}
      {read?.available && apps.length > 0 ? (
        <ul
          aria-label={account ? undefined : "Your connected apps"}
          aria-labelledby={account ? headingId : undefined}
          className="token-list"
        >
          {apps.map((app, index) => {
            const rowKey = keys[index];
            const id = `${prefix}-${index}`;
            const ofApp = apps.filter((item) => item.appId === app.appId);
            const company: RowCompany = rowCompany(app.tenantId, tenants);
            const scope = disconnectScope(app, ofApp, company);
            const connected = displayDate(app.connectedAt);
            const lastUsed = displayDate(app.lastUsedAt);
            const expires = displayDate(app.expiresAt);
            const offer = offered(app);
            const open = offer && confirming === rowKey;
            const elsewhere = offer ? null : disconnectElsewhere(company, placement);
            const remember = (node: HTMLElement | null) => {
              if (node) buttons.current.set(rowKey, node);
              else buttons.current.delete(rowKey);
            };
            return (
              <li
                className="token-row"
                key={rowKey}
                onKeyDown={(event) => {
                  if (open && event.key === "Escape") close(rowKey);
                }}
              >
                <div className="token-row-text">
                  <p className="token-name">{app.name}</p>
                  <p className="token-meta">{app.host}</p>
                  <p className="token-meta" id={`${id}-company`}>
                    {companyLineText(company)}
                  </p>
                  <p className="token-meta">Access: {app.scopes.length ? app.scopes.join(", ") : "Not stated"}</p>
                  <p className="token-dates">
                    {[connected && `Connected ${connected}`, lastUsed && `Token last issued ${lastUsed}`, expires && `Access expires ${expires}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {/* §4.56 S11(b): where a row this page can't end is ended — the
                      company's own Connected apps, which switches the tab's company. */}
                  {elsewhere ? (
                    <p className="token-meta">
                      {elsewhere.before}
                      {elsewhere.link !== null && app.tenantId !== null ? (
                        <AddressLink className="admin-note-link" path={companyRoute(app.tenantId, "/settings/connected-apps")} ref={remember}>
                          {elsewhere.link}
                        </AddressLink>
                      ) : null}
                      {elsewhere.after}
                    </p>
                  ) : null}
                </div>
                {offer ? (
                  <button
                    aria-controls={open ? id : undefined}
                    aria-expanded={open}
                    aria-label={disconnectLabel(app.name, scope)}
                    className="token-revoke"
                    onClick={() => {
                      setRefusal(null);
                      setConfirming(open ? null : rowKey);
                    }}
                    ref={remember}
                    type="button"
                  >
                    Disconnect
                  </button>
                ) : null}
                {open ? (
                  <div className="member-confirm token-confirm" id={id}>
                    <p className="member-confirm-sentence" id={`${id}-sentence`}>
                      {disconnectQuestion(app.name, scope)}
                    </p>
                    <div className="member-confirm-actions">
                      <button autoFocus className="secondary-button compact-button" onClick={() => close(rowKey)} type="button">
                        Cancel
                      </button>
                      <button
                        aria-describedby={`${id}-sentence`}
                        aria-disabled={revoke.isPending || undefined}
                        className="secondary-button compact-button member-confirm-accept"
                        onClick={() => accept(app, index, scope)}
                        type="button"
                      >
                        Disconnect app
                      </button>
                    </div>
                  </div>
                ) : null}
                {refusal?.key === rowKey ? (
                  <ErrorNote requestId={apiErrorFacts(refusal.error).requestId} serverWords={apiErrorFacts(refusal.error).message}>
                    {disconnectRefusalText(refusal.app, refusal.scope)}
                  </ErrorNote>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {/* How an app gets here — in the companies build one line until the
          build has the authorization server's origin, then the steps with
          the company chosen on `/connect` (TAS-544, §5.9); never on `/account`. */}
      {!account && read?.available ? (
        <>
          <hr className="settings-divider" />
          <ConnectAiApp companies />
        </>
      ) : null}
    </>
  );
}
