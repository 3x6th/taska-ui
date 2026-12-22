import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "react-router-dom";
import type { TenantPage } from "../api/tenants";
import type { AdminGrant, AdminGrantCreated, AdminGrantRequest, GrantKind, GrantLevel } from "../api/adminGrants";
import { adminGrantBody, canEditGrant, grantConflict, grantUnknown, grantVersion } from "../api/adminGrants";
import { apiErrorFacts, isWorkspaceClosed, refusalCode, refusalViolations, WorkspaceClosedError } from "../api/errors";
import { newIdempotencyKey } from "../api/tenantCreation";
import { ErrorNote } from "../components/ErrorNote";
import { Modal } from "../components/Modal";
import { useCopied } from "../hooks/useCopied";
import { ME_QUERY_KEY } from "../lib/ownAvatarLink";
import { useAdminApi } from "./adminHost";

const GRANTS_KEY = ["admin", "integration-grants"] as const;
const dateText = (value: string) => new Date(value).toLocaleString();
const levelText = (level: string) => level === "READ" ? "Read" : level === "MODIFY" ? "Change" : `Unknown level (${level})`;
const scopeText = (scope: AdminGrant["scope"]) => scope.kind === "PLATFORM"
  ? "Entire platform"
  : scope.kind === "TENANT_SET" ? `Selected companies (${scope.tenantIds.length})` : `Unknown scope (${scope.kind})`;

/** Revoked, or in force until its date, or past it: an expired grant never reads "Expires". */
const grantState = (grant: AdminGrant, now: number) => {
  const expired = Date.parse(grant.expiresAt) <= now;
  return `${grant.revoked ? "Revoked · " : expired ? "" : "Active · "}${expired ? "Expired" : "Expires"} ${dateText(grant.expiresAt)}`;
};

const GRANT_FIELDS = [
  { name: "name", label: "Name" },
  { name: "kind", label: "Type" },
  { name: "scope", label: "Access scope" },
  { name: "scope.kind", label: "Access scope" },
  { name: "scope.tenantIds", label: "Companies" },
  { name: "level", label: "Access level" },
  { name: "manageGlobalAccounts", label: "Manage global accounts" },
  { name: "expiresInDays", label: "Expires in days" },
  { name: "oauthClientId", label: "OAuth client ID" },
] as const;

/** Exact contract names only; unknown fields keep their words without marking a different control. */
const grantViolations = (cause: unknown) => refusalViolations(cause)
  .map((violation, index) => ({ ...violation, index,
    fieldOrder: GRANT_FIELDS.findIndex((field) => field.name === violation.field),
    label: GRANT_FIELDS.find((field) => field.name === violation.field)?.label,
  }))
  .sort((a, b) => (a.fieldOrder < 0 ? GRANT_FIELDS.length : a.fieldOrder) -
    (b.fieldOrder < 0 ? GRANT_FIELDS.length : b.fieldOrder) || a.index - b.index);

/**
 * A failed role check that ends access: the server said no, or the session is no longer this account's.
 * Any other failure answers nothing, so a role confirmed earlier stands.
 */
const endsAccess = (cause: unknown) => isWorkspaceClosed(cause) || [401, 403].includes(apiErrorFacts(cause).status ?? 0);

export function AdminGrantsSection() {
  const api = useAdminApi();
  const queryClient = useQueryClient();
  const subscribe = useCallback((listener: () => void) => api.onWorkspaceChange(listener), [api]);
  const identity = useSyncExternalStore(subscribe,
    () => `${api.currentAccountId() ?? ""}:${api.currentAccountSessionId() ?? ""}`);
  const actor = api.currentAccountId();
  const family = api.currentAccountSessionId();
  const roleKey = [...ME_QUERY_KEY, "integration-grants", actor, family];
  const me = useQuery({
    queryKey: roleKey,
    enabled: actor !== null && family !== null,
    queryFn: async () => {
      const person = await api.getCurrentUser().catch((cause: unknown) => {
        // A refusal stands until a check succeeds: a later network failure must not reopen the section.
        const refusal = queryClient.getQueryState(roleKey)?.error;
        throw refusal && endsAccess(refusal) && !endsAccess(cause) ? refusal : cause;
      });
      if (api.currentAccountId() !== actor || api.currentAccountSessionId() !== family || person.id !== actor)
        throw new WorkspaceClosedError();
      return person;
    },
    retry: false,
  });
  if (!actor || !family || me.isPending) return <p className="admin-note" role="status">Checking administrator access…</p>;
  // A background re-check that merely failed keeps the catalogue mounted: it holds
  // the token shown once and the key of a create whose outcome is unknown.
  if (me.isError && (me.data === undefined || endsAccess(me.error))) return <div className="admin-grants"><ErrorNote live="alert" requestId={apiErrorFacts(me.error).requestId}>
    Administrator access couldn’t be checked.
    <button className="secondary-button compact-button admin-grant-role-retry" onClick={() => void me.refetch()} type="button">Try again</button>
  </ErrorNote></div>;
  if (me.data.globalRole !== "GLOBAL_ADMIN") return <ErrorNote>Only a global administrator with completed email sign-in can manage integration grants.</ErrorNote>;
  return <GrantsCatalog actor={actor} family={family} key={identity} />;
}

function GrantsCatalog({ actor, family }: { actor: string; family: string }) {
  const api = useAdminApi();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const cursor = params.get("cursor") || undefined;
  const [history, setHistory] = useState<Array<string | undefined>>([]);
  const [dialog, setDialog] = useState<{ action: Action; grant: AdminGrant | null; original?: Intent } | null>(null);
  const [unresolved, setUnresolved] = useState<{ intent: Intent; grant: AdminGrant | null } | null>(null);
  const [discardChecked, setDiscardChecked] = useState(false);
  const [notice, setNotice] = useState<{ text: string; cause: unknown } | null>(null);
  const [status, setStatus] = useState("");
  const [now, setNow] = useState(Date.now);
  const grants = useQuery({
    queryKey: [...GRANTS_KEY, actor, family, cursor],
    queryFn: async () => {
      const page = await api.listAdminIntegrationGrants({ limit: 50, ...(cursor ? { cursor } : {}) });
      if (page.items.some(grant => grant.actorUserId !== actor)) throw new Error("");
      return page;
    },
    retry: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    const next = grants.data?.items.map(g => Date.parse(g.expiresAt)).filter(at => at > now).sort((a, b) => a - b)[0];
    if (next === undefined) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(next - now + 1, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [grants.data, now]);
  const accessDenied = grants.isError && [401, 403].includes(apiErrorFacts(grants.error).status ?? 0);
  const createRef = useRef<HTMLButtonElement>(null);
  const resumeRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** The open dialog's command was accepted; read once, when the dialog closes. */
  const accepted = useRef(false);
  /** What just closed, for the closes that take the control they were opened from. */
  const closed = useRef<{ grantId: string | null; revoked: boolean; resumed: boolean } | null>(null);
  // Ahead of Modal's own return to the opener, which keeps any focus already placed (§5.9).
  useLayoutEffect(() => {
    const was = closed.current;
    if (dialog || !was) return;
    closed.current = null;
    if (unresolved) { resumeRef.current?.focus(); return; }
    const revokeOf = (id: string) => [...(listRef.current?.querySelectorAll<HTMLElement>("[data-revoke-grant]") ?? [])]
      .find(button => button.dataset.revokeGrant === id);
    const rowGone = was.revoked || (was.grantId !== null && !revokeOf(was.grantId));
    if (!rowGone && !was.resumed) return;
    const items = grants.data?.items ?? [];
    const at = rowGone ? items.findIndex(grant => grant.id === was.grantId) : -1;
    const nearest = at < 0 ? undefined : [...items.slice(at + 1), ...items.slice(0, at).reverse()]
      .map(grant => revokeOf(grant.id)).find(button => button !== undefined);
    (nearest ?? createRef.current)?.focus();
  }, [dialog, unresolved, grants.data]);
  const refreshed = () => { void queryClient.invalidateQueries({ queryKey: GRANTS_KEY }); };
  const changed = (text: string) => { accepted.current = true; setStatus(text); refreshed(); };
  const denied = (cause: unknown) => {
    setDialog(null);
    // The server also refuses to replace a grant issued before the administrator's email changed or a block.
    setNotice({ text: dialog?.action === "replace" && apiErrorFacts(cause).status === 403
      ? "The server refused this replacement, and nothing was changed. This grant may no longer be valid, for example if it was issued before your email changed or your account was blocked. If so, revoke it and create a new one."
      : "The server refused administrator access. No new permissions are shown as applied.", cause });
    void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
  };
  return (
    <div className="admin-grants">
      <div className="admin-grants-heading">
        <h2 className="settings-row-title">Your integration grants</h2>
        <button className="secondary-button compact-button" ref={createRef} disabled={unresolved !== null || accessDenied} onClick={() => { setNotice(null); setDialog({ action: "create", grant: null }); }}>Create grant</button>
      </div>
      <p className="admin-grants-note">These are your administrative permissions for integrations. A grant is separate from browser consent and code exchange; refreshing a token does not expand its permissions.</p>
      <p className="admin-grants-note" role="status">{status}</p>
      {notice ? <ErrorNote live="alert" requestId={apiErrorFacts(notice.cause).requestId}>{notice.text}</ErrorNote> : null}
      {unresolved ? (
        <div className="admin-grant-recovery">
          <ErrorNote>
            The previous request’s outcome is unknown. Its original request is kept while this section stays open.
            Leaving it or reloading discards this retry, not any grant already created.
            A PAT can be recovered only within the server’s 60-second replay window.
            Review the current grants before starting anything new.
          </ErrorNote>
          <button className="secondary-button compact-button" ref={resumeRef} disabled={accessDenied} onClick={() => setDialog({ action: unresolved.intent.action, grant: unresolved.grant, original: unresolved.intent })}>Resume original request</button>
          <label className="admin-grant-checkbox"><input type="checkbox" checked={discardChecked} onChange={event => setDiscardChecked(event.target.checked)} />I checked the existing grants and understand that discarding the retry does not revoke a grant.</label>
          <button className="secondary-button compact-button" disabled={!discardChecked} onClick={() => {
            closed.current = { grantId: null, revoked: false, resumed: true };
            setUnresolved(null); setDiscardChecked(false);
          }}>Discard retry</button>
        </div>
      ) : null}
      {grants.isPending ? <p className="admin-note" role="status">Loading integration grants…</p>
        : grants.isError ? <ErrorNote requestId={apiErrorFacts(grants.error).requestId}>{accessDenied ? "Administrator access was refused. Grant commands are unavailable until access is checked again." : "Integration grants couldn’t be read."} <button className="admin-note-link" onClick={() => void grants.refetch()}>Try again</button></ErrorNote>
        : grants.data.items.length === 0 ? <p className="admin-note">No integration grants on this page.</p>
        : <ul className="admin-grant-list" ref={listRef} aria-label="Your integration grants">
          {grants.data.items.map(grant => (
            <li className="admin-grant-row" key={grant.id}>
              <div className="admin-grant-description">
                <h3>{grant.name}</h3>
                <p>{grantState(grant, now)}</p>
                <p>{grant.kind === "OAUTH" ? "OAuth" : grant.kind} · {scopeText(grant.scope)} · {levelText(grant.level)}</p>
                <p>{grant.manageGlobalAccounts ? "Can manage global accounts" : "Cannot manage global accounts"}</p>
                {grant.scope.kind === "TENANT_SET" ? <p className="admin-grant-ids">{grant.scope.tenantIds.join(", ")}</p> : null}
                <p className="admin-grant-ids">Grant ID: {grant.id}</p>
              </div>
              <div className="admin-grant-actions">
                {canEditGrant(grant, now) ? (
                  <button
                    className="secondary-button compact-button"
                    aria-label={`Replace ${grant.name}`}
                    disabled={unresolved !== null}
                    onClick={() => setDialog({ action: "replace", grant })}
                  >Replace</button>
                ) : null}
                {!grant.revoked && grantVersion(grant.version) ? (
                  <button
                    className="secondary-button compact-button"
                    aria-label={`Revoke ${grant.name}`}
                    data-revoke-grant={grant.id}
                    disabled={unresolved !== null}
                    onClick={() => setDialog({ action: "revoke", grant })}
                  >Revoke</button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>}
      <div className="admin-pager">
        <button className="secondary-button" disabled={!cursor} onClick={() => {
          const previous = history.at(-1);
          setHistory(value => value.slice(0, -1));
          setParams(previous ? { cursor: previous } : {}, { replace: true });
        }}>{history.length ? "Previous" : "First page"}</button>
        <button className="secondary-button" disabled={!grants.data?.nextCursor || grants.isFetching} onClick={() => {
          if (!grants.data?.nextCursor) return;
          setHistory(value => [...value, cursor]);
          setParams({ cursor: grants.data.nextCursor }, { replace: true });
        }}>Next</button>
      </div>
      {dialog && !accessDenied ? (
        <GrantDialog
          action={dialog.action}
          grant={dialog.grant}
          actor={actor}
          family={family}
          initialIntent={dialog.original}
          onClose={() => {
            closed.current = {
              grantId: dialog.grant?.id ?? null,
              revoked: accepted.current && dialog.action === "revoke",
              resumed: dialog.original !== undefined,
            };
            accepted.current = false;
            setDialog(null);
          }}
          onChanged={changed}
          onDenied={denied}
          onRefresh={refreshed}
          onUnknown={intent => {
            setDiscardChecked(false);
            setUnresolved(current => current && current.intent.key !== intent.key
              ? current : { intent, grant: dialog.grant });
            refreshed();
          }}
          onResolved={key => {
            setUnresolved(current => current?.intent.key === key ? null : current);
            setDiscardChecked(false);
          }}
        />
      ) : null}
    </div>
  );
}

type Action = "create" | "replace" | "revoke";
interface Intent {
  action: Action;
  actor: string;
  family: string;
  id: string | null;
  version: string | null;
  body: AdminGrantRequest | null;
  key: string;
}
interface DialogProps {
  action: Action;
  grant: AdminGrant | null;
  actor: string;
  family: string;
  initialIntent?: Intent;
  onClose: () => void;
  onChanged: (text: string) => void;
  onDenied: (cause: unknown) => void;
  onRefresh: () => void;
  onUnknown: (intent: Intent) => void;
  onResolved: (key: string) => void;
}

function GrantDialog({ action, grant, actor, family, initialIntent, onClose, onChanged, onDenied, onRefresh, onUnknown, onResolved }: DialogProps) {
  const api = useAdminApi();
  const fieldId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const reviewRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const focusAfterCommit = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const [name, setName] = useState(grant?.name ?? "");
  const [kind, setKind] = useState<GrantKind>(grant?.kind === "OAUTH" ? "OAUTH" : "PAT");
  const [scope, setScope] = useState<"TENANT_SET" | "PLATFORM">(grant?.scope.kind === "PLATFORM" ? "PLATFORM" : "TENANT_SET");
  const [selected, setSelected] = useState<string[]>(grant?.scope.tenantIds ?? []);
  const [level, setLevel] = useState<GrantLevel>(grant?.level === "MODIFY" ? "MODIFY" : "READ");
  const [accounts, setAccounts] = useState(grant?.manageGlobalAccounts ?? false);
  const [days, setDays] = useState("30");
  const [client, setClient] = useState("");
  const [intent, setIntent] = useState<Intent | null>(initialIntent ?? null);
  const [companyNames, setCompanyNames] = useState<Record<string, string>>(() => Object.fromEntries(
    queryClient.getQueriesData<TenantPage>({ queryKey: ["admin", "grant-companies", actor, family] })
      .flatMap(([, page]) => page?.items.map(company => [company.id, company.name ?? company.id]) ?? []),
  ));
  const rememberCompanies = useCallback((rows: Array<{ id: string; name: string | null }>) => {
    setCompanyNames(previous => ({ ...previous, ...Object.fromEntries(rows.map(row => [row.id, row.name ?? row.id])) }));
  }, []);
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState(!!initialIntent);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<{ text: string; cause?: unknown } | null>(null);
  const [issued, setIssued] = useState<AdminGrantCreated | null>(null);
  const lines = grantViolations(error?.cause);
  const fieldProps = (field: string, ...relatedFields: string[]) => {
    const first = lines.findIndex((line) => line.field === field || relatedFields.includes(line.field));
    return {
      "aria-invalid": first < 0 ? undefined : true,
      "aria-describedby": first < 0 ? undefined : `${fieldId}-violation-${first}`,
      "data-grant-field": field,
    };
  };
  useLayoutEffect(() => {
    const target = focusAfterCommit.current;
    if (target === null) return;
    focusAfterCommit.current = null;
    if (target === "review") reviewRef.current?.focus();
    else if (target === "title") titleRef.current?.focus();
    else {
      const field = [...(formRef.current?.querySelectorAll<HTMLElement>("[data-grant-field]") ?? [])]
        .find((element) => element.dataset.grantField === target);
      if (field && field.matches("input:enabled,select:enabled")) field.focus({ preventScroll: true });
      else titleRef.current?.focus();
    }
  }, [intent, issued, blocked, error]);
  // After the focus above: the refusal heads the form, and a scrolled dialog would hide it.
  useLayoutEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const mounted = useRef(true), sending = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const close = () => { if (!pending) { if (unknown) onRefresh(); onClose(); } };
  const confirm = () => {
    if (pending) return;
    const count = Number(days);
    if (action !== "revoke" && (!name.trim() || name.length > 100 || !Number.isInteger(count) || count < 1 || count > 90 ||
      (scope === "TENANT_SET" && selected.length === 0) || (kind === "OAUTH" && (!client.trim() || client.length > 300)))) {
      setError({ text: "Enter a name, a lifetime of 1–90 days, and all required permissions and client details." });
      return;
    }
    const body = action === "revoke" ? null : adminGrantBody({
      kind, name: name.trim(), scope: scope === "PLATFORM" ? { kind: "PLATFORM" } : { kind: "TENANT_SET", tenantIds: [...selected] },
      level, manageGlobalAccounts: accounts, expiresInDays: count, ...(kind === "OAUTH" ? { oauthClientId: client } : {}),
    });
    focusAfterCommit.current = "title";
    setIntent({ action, actor, family, id: grant?.id ?? null, version: grant?.version ?? null, body, key: newIdempotencyKey() });
    setError(null);
  };
  const send = async (command: Intent | null = intent) => {
    if (!command || command.actor !== actor || command.family !== family || sending.current || blocked || (api.currentAccountId() !== actor || api.currentAccountSessionId() !== family)) return;
    const intent = command;
    sending.current = true; setPending(true); setError(null);
    try {
      if (intent.action === "create" && intent.body) {
        const result = await api.createAdminIntegrationGrant(intent.body, intent.key);
        if (!mounted.current || (api.currentAccountId() !== actor || api.currentAccountSessionId() !== family)) return;
        if (result.grant.actorUserId !== actor) throw new Error("");
        setUnknown(false); onResolved(intent.key);
        onChanged(`Integration grant created. Grant ID: ${result.grant.id}`);
        if (result.grant.kind === "PAT") {
          focusAfterCommit.current = "title";
          setIssued(result);
        }
        else onClose();
      } else if (intent.action === "replace" && intent.id && intent.body && intent.version) {
        const result = await api.replaceAdminIntegrationGrant(intent.id, intent.body, intent.version, intent.key);
        if (!mounted.current || (api.currentAccountId() !== actor || api.currentAccountSessionId() !== family)) return;
        if (result.actorUserId !== actor || result.id !== intent.id) throw new Error("");
        setUnknown(false); onResolved(intent.key);
        onChanged(`Integration grant replaced. Grant ID: ${result.id}. Review the current permissions in the list.`);
        onClose();
      } else if (intent.id && intent.version) {
        await api.revokeAdminIntegrationGrant(intent.id, intent.version, intent.key);
        if (!mounted.current || (api.currentAccountId() !== actor || api.currentAccountSessionId() !== family)) return;
        setUnknown(false); onResolved(intent.key);
        onChanged(`Integration grant revoked. Grant ID: ${intent.id}`); onClose();
      }
    } catch (cause) {
      if (!mounted.current || (api.currentAccountId() !== actor || api.currentAccountSessionId() !== family)) return;
      if (isWorkspaceClosed(cause)) { onClose(); return; }
      if (apiErrorFacts(cause).status === 403 || apiErrorFacts(cause).status === 401) { onDenied(cause); return; }
      if (grantConflict(cause)) {
        focusAfterCommit.current = "title";
        setBlocked(true); onRefresh();
        setError({ text: "The grant version changed. Close this dialog, review the refreshed grant and confirm a new request.", cause });
      } else if (refusalCode(cause) === "IDEMPOTENCY_CONFLICT") {
        focusAfterCommit.current = "title";
        setBlocked(true); onRefresh();
        setError({ text: intent.action === "create" && intent.body?.kind === "PAT"
          ? "The original request may have created a grant; its token can no longer be shown. Revoke it if you find it in the list."
          : "The original request can no longer be replayed. Check your grants; no new grant was automatically created.", cause });
      } else if (refusalCode(cause) === "TOKEN_REVOKED") {
        focusAfterCommit.current = "title";
        setBlocked(true); onRefresh(); setError({ text: "This grant has already been revoked. Review the refreshed list.", cause });
      } else if (grantUnknown(cause) || unknown) {
        setUnknown(true); onUnknown(intent); setError({ text: "The request’s outcome is unknown. Retry repeats exactly the original request and key. Do not create another grant to guess the result.", cause });
      } else {
        focusAfterCommit.current = grantViolations(cause).find((line) => line.fieldOrder >= 0)?.field ?? "title";
        setError({ text: "The grant request was not accepted. Review the details before confirming again.", cause });
        setIntent(null);
      }
    } finally { sending.current = false; if (mounted.current) setPending(false); }
  };
  const title = issued ? "Copy your integration token" : action === "create" ? "Create integration grant" : action === "replace" ? "Replace integration grant" : "Revoke integration grant";
  return (
    <Modal title={title} titleRef={titleRef} onClose={close} busy={pending}>
      {issued ? <GrantSecret issued={issued} onClose={onClose} /> : <div className="form-stack admin-grant-form" ref={formRef}>
        {error ? (
          <ErrorNote ref={errorRef} live="alert" requestId={apiErrorFacts(error.cause).requestId}
            serverWords={lines.length ? null : apiErrorFacts(error.cause).message}>
            {lines.length && (unknown || blocked) ? <span className="error-note-line">{error.text}</span> : null}
            {lines.length ? lines.map((line, index) => (
              <span className="error-note-line" id={`${fieldId}-violation-${index}`} key={index}>
                {line.label ? `${line.label}: ` : ""}{line.message}
              </span>
            )) : error.text}
          </ErrorNote>
        ) : null}
        {!intent && action !== "revoke" ? <>
          <label className="field">Name<input {...fieldProps("name")} autoFocus value={name} onChange={event => setName(event.target.value)} maxLength={100} autoComplete="off" /></label>
          <div className="field">
            <label htmlFor={`${fieldId}-kind`}>Type</label>
            <select {...fieldProps("kind")} id={`${fieldId}-kind`} value={kind} disabled={action === "replace"} onChange={event => setKind(event.target.value as GrantKind)}>
              <option value="PAT">PAT</option>
              <option value="OAUTH">OAuth</option>
            </select>
          </div>
          <fieldset className="admin-grant-choice" {...fieldProps("scope.kind", "scope")}><legend>Access scope</legend>
            <label><input type="radio" name="grant-scope" checked={scope === "TENANT_SET"} onChange={() => { setScope("TENANT_SET"); setAccounts(false); }} />Selected companies</label>
            <label><input type="radio" name="grant-scope" checked={scope === "PLATFORM"} onChange={() => setScope("PLATFORM")} />Entire platform</label>
          </fieldset>
          {scope === "TENANT_SET" ? <CompanyPicker actor={actor} family={family} selected={selected} onSelected={setSelected} onCompanies={rememberCompanies}
            invalid={fieldProps("scope.tenantIds")["aria-invalid"]} describedBy={fieldProps("scope.tenantIds")["aria-describedby"]} /> : null}
          <fieldset className="admin-grant-choice" {...fieldProps("level")}><legend>Access level</legend>
            <label><input type="radio" name="grant-level" checked={level === "READ"} onChange={() => { setLevel("READ"); setAccounts(false); }} />Read</label>
            <label><input type="radio" name="grant-level" checked={level === "MODIFY"} onChange={() => setLevel("MODIFY")} />Change</label>
          </fieldset>
          <label className="admin-grant-checkbox"><input {...fieldProps("manageGlobalAccounts")} type="checkbox" checked={accounts} disabled={scope !== "PLATFORM" || level !== "MODIFY"} onChange={event => setAccounts(event.target.checked)} />Manage global accounts</label>
          <label className="field">Expires in days<input {...fieldProps("expiresInDays")} type="number" min="1" max="90" value={days} onChange={event => setDays(event.target.value)} /></label>
          <p className="admin-grants-note">The lifetime starts again when this change is accepted.{kind === "PAT" && action === "replace" ? " Replacing a PAT keeps its existing token." : ""}</p>
          {kind === "OAUTH" ? <>
            <label className="field">OAuth client ID<input {...fieldProps("oauthClientId")} value={client} onChange={event => setClient(event.target.value)} maxLength={300} autoComplete="off" /></label>
            <p className="admin-grants-note">{action === "replace" ? "Enter the original exact client ID. Replacing this grant invalidates its OAuth connection; consent must be completed again." : "This issues administrative permission for this client. Browser consent and code exchange are separate steps."}</p>
          </> : null}
        </> : null}
        {intent ? <GrantSummary intent={intent} existing={grant} companyNames={companyNames} /> : action === "revoke" && grant ? <GrantSummary intent={{ action, actor, family, body: null, id: grant.id, version: grant.version, key: "" }} existing={grant} companyNames={companyNames} /> : null}
        <div className="modal-actions">
          <button className="secondary-button" autoFocus={action === "revoke"} onClick={close} aria-disabled={pending || undefined}>Cancel</button>
          {intent ? <>
            {!unknown && !blocked ? <button className="secondary-button" onClick={() => {
              if (!pending) { focusAfterCommit.current = "review"; setIntent(null); }
            }} aria-disabled={pending || undefined}>Back</button> : null}
            {!blocked ? <button className="primary-button" onClick={() => void send()} aria-disabled={pending || undefined}>{pending ? "Sending…" : unknown ? "Retry same request" : action === "create" ? "Create grant" : action === "replace" ? "Replace grant" : "Revoke grant"}</button> : null}
          </> : <button className="primary-button" ref={reviewRef} onClick={() => {
            if (action === "revoke" && grant) {
              const command: Intent = { action, actor, family, id: grant.id, version: grant.version, body: null, key: newIdempotencyKey() };
              focusAfterCommit.current = "title";
              setIntent(command); void send(command);
            } else confirm();
          }} disabled={action !== "revoke" && (scope === "TENANT_SET" && selected.length === 0)}>{action === "revoke" ? "Revoke grant" : "Review permissions"}</button>}
        </div>
      </div>}
    </Modal>
  );
}

function GrantSummary({ intent, existing, companyNames }: { intent: Intent; existing: AdminGrant | null; companyNames: Record<string, string> }) {
  const body = intent.body;
  const scope = body ? { kind: body.scope.kind, tenantIds: body.scope.kind === "TENANT_SET" ? body.scope.tenantIds : [] } : existing!.scope;
  return <div className="admin-grant-summary">
    <h3>{intent.action === "revoke" ? "Revoke these permissions" : "Confirm these permissions"}</h3>
    {existing ? <p className="admin-grant-ids">Grant ID: {existing.id}</p> : null}
    <p>{body?.name ?? existing?.name} · {(body?.kind ?? existing?.kind) === "OAUTH" ? "OAuth" : body?.kind ?? existing?.kind}</p>
    <p>{scopeText(scope)} · {levelText(body?.level ?? existing!.level)}</p>
    {scope.tenantIds.length ? <p className="admin-grant-ids">{scope.tenantIds.map(id => companyNames[id] ? `${companyNames[id]} (${id})` : id).join(", ")}</p> : null}
    <p>{(body?.manageGlobalAccounts ?? existing?.manageGlobalAccounts) ? "Can manage global accounts" : "Cannot manage global accounts"}</p>
    <p>{body ? `New lifetime: ${body.expiresInDays} days from acceptance of this change.` : `Expires ${dateText(existing!.expiresAt)}. Revocation stops this grant and its credentials.`}</p>
    {body?.kind === "OAUTH" ? <><p>Client ID: {body.oauthClientId}</p>{intent.action === "replace" ? <p>Replacing this grant invalidates its OAuth connection. Consent must be completed again.</p> : null}</> : null}
  </div>;
}

function CompanyPicker({ actor, family, selected, onSelected, onCompanies, invalid, describedBy }: {
  actor: string; family: string; selected: string[]; onSelected: (ids: string[]) => void;
  onCompanies: (rows: Array<{ id: string; name: string | null }>) => void;
  invalid?: boolean; describedBy?: string;
}) {
  const api = useAdminApi();
  const [cursor, setCursor] = useState<string | undefined>();
  const [history, setHistory] = useState<Array<string | undefined>>([]);
  const companies = useQuery({
    queryKey: ["admin", "grant-companies", actor, family, cursor],
    queryFn: () => api.listAdministrativeTenants({ limit: 50, ...(cursor ? { cursor } : {}) }),
    retry: false, refetchOnWindowFocus: false,
  });
  useEffect(() => { if (companies.data) onCompanies(companies.data.items); }, [companies.data, onCompanies]);
  return <div className="admin-grant-companies">
    <p className="admin-grants-note">{selected.length} selected. An empty selection never means the entire platform.</p>
    {companies.isPending ? <p role="status">Loading companies…</p> : companies.isError ? <ErrorNote requestId={apiErrorFacts(companies.error).requestId}>Companies couldn’t be read. <button className="admin-note-link" onClick={() => void companies.refetch()}>Try again</button></ErrorNote> : <>
      <div className="admin-grant-company-list" role="group" aria-label="Companies"
        aria-invalid={invalid} aria-describedby={describedBy} data-grant-field="scope.tenantIds">
        {companies.data.items.map(company => <label className="admin-grant-checkbox" key={company.id}><input type="checkbox" checked={selected.includes(company.id)} onChange={event => onSelected(event.target.checked ? [...selected, company.id] : selected.filter(id => id !== company.id))} />{company.name || company.id}</label>)}
      </div>
      {!companies.data.items.length ? <p className="admin-grants-note">No companies on this page.</p> : null}
      <div className="admin-grant-pagination">
        <button
          className="secondary-button compact-button"
          disabled={!cursor}
          onClick={() => { setCursor(history.at(-1)); setHistory(value => value.slice(0, -1)); }}
        >Previous companies</button>
        <button
          className="secondary-button compact-button"
          disabled={!companies.data.nextCursor}
          onClick={() => { setHistory(value => [...value, cursor]); setCursor(companies.data.nextCursor ?? undefined); }}
        >Next companies</button>
      </div>
    </>}
    {selected.length ? <p className="admin-grant-ids">Selected company IDs: {selected.join(", ")}</p> : null}
  </div>;
}

function GrantSecret({ issued, onClose }: { issued: AdminGrantCreated; onClose: () => void }) {
  const [taken, setTaken] = useState(false);
  const [copyState, copy] = useCopied(() => setTaken(true));
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (copyState === "failed") { field.current?.focus(); field.current?.select(); } }, [copyState]);
  return <div className="form-stack token-secret admin-grant-secret">
    <p className="admin-grant-ids">Grant ID: {issued.grant.id}</p>
    <p className="token-secret-warning">{issued.secret ? "Copy this token now. It is shown only once." : "The grant was created, but its token value could not be read. Revoke the grant before creating a replacement."}</p>
    {issued.secret ? <>
      <label className="field">Integration token<input className="token-secret-input" type="text" readOnly value={issued.secret} ref={field} onCopy={() => setTaken(true)} autoComplete="off" spellCheck={false} data-unsaved-text={taken ? undefined : "true"} /></label>
      <button className="secondary-button" onClick={() => copy(issued.secret!)}>Copy token</button>
      <p className="admin-grants-note" role="status">{copyState === "copied" ? "Token copied." : copyState === "failed" ? "Couldn’t copy automatically. Copy the selected token manually." : ""}</p>
    </> : null}
    <button className="primary-button" onClick={onClose}>Done</button>
  </div>;
}
