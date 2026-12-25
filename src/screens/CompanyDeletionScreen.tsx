import { useDeletionRevision } from "../hooks/useDeletionRevision";
import { AddressLink } from "../components/CompanyRouter";
import { useAccountQueryClient, useCompanyAddress } from "../lib/companyAddress";
import { TENANTS_QUERY_KEY } from "../lib/companies";
import type { Tenant } from "../api/tenants";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { taskaApi } from "../api/client";
import { apiErrorFacts } from "../api/errors";
import { isDeletionId } from "../api/tenantDeletion";
import { AuthShell } from "../components/AuthShell";
import { ErrorNote } from "../components/ErrorNote";
import { companyDeletionRoute, completeDeletion, forgetDeletion, withDeletionLock, type TenantDeletionRecord, deletionCompanies, deletionIsMemoryOnly, readDeletion } from "../lib/tenantDeletion";
import { POLL_LIMIT_MS, pollDelay } from "./companySetupText";
import type { ScreenProps } from "./App";

const subscribeAccount = (listener: () => void) => {
  const account = taskaApi.onAccountChanged(listener);
  const workspace = taskaApi.onWorkspaceChange(listener);
  return () => { account(); workspace(); };
};
const accountSnapshot = () => taskaApi.currentAccountId();

/** Recovery lives outside CompanyGate, including after A's membership is gone. */
export function CompanyDeletionScreen({ theme, toggleTheme }: Pick<ScreenProps, "theme" | "toggleTheme">) {
  const [params] = useSearchParams();
  const userId = useSyncExternalStore(subscribeAccount, accountSnapshot);
  const tenantId = params.get("company") ?? "";
  return (
    <AuthShell entrance="app" theme={theme} toggleTheme={toggleTheme}>
      <div className="form-stack deletion-page">
        <h1 className="auth-title">Company deletion</h1>
        {userId && isDeletionId(tenantId) ? (
          <DeletionStatus userId={userId} tenantId={tenantId} key={`${userId}:${tenantId}`} />
        ) : <p className="auth-text">No deletion request is available for this account.</p>}
        <Link className="auth-ghost" to="/companies">Back to companies</Link>
      </div>
    </AuthShell>
  );
}

function DeletionStatus({ userId, tenantId }: { userId: string; tenantId: string }) {
  useDeletionRevision();
  const [completed, setCompleted] = useState<TenantDeletionRecord | null>(null);
  const record = readDeletion(localStorage, userId, tenantId) ?? completed;
  const address = useCompanyAddress();
  const accountClient = useAccountQueryClient();
  const operationId = record?.operationId;
  useEffect(() => {
    if (!operationId || taskaApi.currentAccountId() !== userId) return;
    accountClient?.setQueryData<Tenant[]>(TENANTS_QUERY_KEY, rows => rows?.filter(row => row.id !== tenantId));
    void accountClient?.invalidateQueries({ queryKey: TENANTS_QUERY_KEY });
  }, [operationId, accountClient, userId, tenantId]);
  const [openedAt] = useState(Date.now);
  const started = useRef(openedAt);
  const reads = useRef(0);
  const operation = useQuery({
    queryKey: ["tenant-deletion", userId, tenantId, record?.operationId],
    queryFn: () => {
      if (taskaApi.currentAccountId() !== userId || !record?.operationId) throw new Error("");
      reads.current += 1;
      return taskaApi.getTenantDeletionOperation(tenantId, record.operationId);
    },
    enabled: !!record?.operationId && taskaApi.currentAccountId() === userId,
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: query => !query.state.error && ["PENDING", "RUNNING"].includes(query.state.data?.state ?? "") && Date.now() - started.current < POLL_LIMIT_MS && !document.hidden ? pollDelay(Math.max(0, reads.current - 1)) : false,
  });
  const op = operation.data;
  useEffect(() => {
    if (op?.state !== "SUCCEEDED" || !record?.operationId || taskaApi.currentAccountId() !== userId) return;
    const timer = window.setTimeout(() => {
      if (taskaApi.currentAccountId() !== userId) return;
      setCompleted(record);
      // Standard cancellation preserves manual cache updates and a successful
      // query state while preventing an older list response from restoring A.
      void accountClient?.cancelQueries({ queryKey: TENANTS_QUERY_KEY, exact: true });
      accountClient?.setQueryData<Tenant[]>(TENANTS_QUERY_KEY, rows => rows?.filter(row => row.id !== tenantId));
      void accountClient?.invalidateQueries({ queryKey: TENANTS_QUERY_KEY });
      try { completeDeletion(localStorage, record); } catch { /* Keep recovery available if storage is unavailable. */ }
    }, 0);
    return () => clearTimeout(timer);
  }, [op?.state, record, userId, accountClient, tenantId]);
  if (!record) {
    return <p className="auth-text">No deletion request is saved for this company and account. Losing access alone does not confirm deletion.</p>;
  }
  if (!record.operationId) {
    return (
      <div className="deletion-body">
        <p className="auth-text" role="status">
          The deletion request’s outcome is unknown. Its operation ID was not received.
          Reloading does not send another deletion request.
        </p>
        <p className="auth-text">
          Check the company before starting again. If it is being deleted or cannot be read, keep this reference and contact an operator.
        </p>
        <p className="account-deleted-reference">{record.key}</p>
        <RestartCompanyDeletion record={record} onRestart={() => address?.go(`/c/${tenantId}/company/delete`)} />
      </div>
    );
  }
  return (
    <div className="deletion-body">
      <p className="auth-text" role="status">{statusText(op?.state ?? null, operation.isPending)}</p>
      <p className="account-deleted-reference">{record.operationId}</p>
      {deletionIsMemoryOnly(userId, tenantId) ? (
        <ErrorNote>
          The operation was accepted, but its ID could not be saved in this browser.
          Copy the reference before reloading. Do not send another deletion request.
        </ErrorNote>
      ) : null}
      {operation.isError ? (
        <ErrorNote requestId={apiErrorFacts(operation.error).requestId}>
          The deletion status couldn’t be read. Losing access or a missing operation is not success.
        </ErrorNote>
      ) : null}
      {op?.failureCode ? <p className="account-deleted-reference">{op.failureCode}</p> : null}
      <button
        className="secondary-button compact-button company-deletion-action"
        disabled={operation.isFetching}
        onClick={() => {
          started.current = Date.now();
          reads.current = 0;
          void operation.refetch();
        }}
      >Check again</button>
    </div>
  );
}

/** Kept small and account-bound; the picker remains usable for company B. */
export function CompanyDeletionLinks() {
  const userId = useSyncExternalStore(subscribeAccount, accountSnapshot);
  useDeletionRevision();
  const ids = userId ? deletionCompanies(localStorage, userId).filter(id => readDeletion(localStorage, userId, id) !== null) : [];
  return ids.length ? (
    <nav className="company-deletion-recovery" aria-label="Saved company deletion requests">
      {ids.map(id => (
        <Link aria-label={`Check company deletion for company ${id}`} className="company-deletion-recovery-link" key={id} to={companyDeletionRoute(id)}>
          Check company deletion · <span className="company-deletion-recovery-id">{id.slice(0, 8)}…{id.slice(-4)}</span>
        </Link>
      ))}
    </nav>
  ) : null;
}

function statusText(state: string | null, pending: boolean): string {
  switch (state) {
    case "SUCCEEDED":
      return "Company deletion completed. Your account and other companies remain available. Retained backups, financial records and scoped legal holds follow their separate retention periods.";
    case "MANUAL_REVIEW":
      return "Company deletion requires manual review. Contact an operator with this operation reference. This is not a successful deletion.";
    case "FAILED":
      return "The deletion operation failed. Access may already be closed; this does not restore the company. Contact an operator with this reference.";
    case "PENDING":
    case "RUNNING":
      return "Company deletion is in progress. Access to the company is closed. Your account and other companies remain available.";
    case null:
      return pending ? "Checking the saved deletion operation…" : "Deletion has not been confirmed.";
    default:
      return "The server returned an unrecognized operation state. Deletion is not confirmed.";
  }
}

/** No stored code is reused: a fresh ACTIVE read permits a new confirmation. */
export function RestartCompanyDeletion({ record, onRestart, acquireAction, releaseAction, busy = false, showCompanyLink = true }: {
  record: TenantDeletionRecord; onRestart: () => void; acquireAction?: () => boolean; releaseAction?: () => void;
  busy?: boolean; showCompanyLink?: boolean;
}) {
  const [active, setActive] = useState(false);
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState<{ text: string; error?: unknown } | null>(null);
  const mounted = useRef(true);
  const sending = useRef(false);
  const restartRef = useRef<HTMLButtonElement>(null);
  const focusRestart = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // "Start again" replaces the pressed "Check company", and focus falls to
  // <body>. It moves once the button can take it, and only if it did fall.
  useLayoutEffect(() => {
    if (!focusRestart.current || !active || pending || busy) return;
    focusRestart.current = false;
    const focused = document.activeElement;
    if (focused === null || focused === document.body) restartRef.current?.focus();
  }, [active, pending, busy]);
  async function check(restart: boolean) {
    if (sending.current || busy || (acquireAction && !acquireAction())) return;
    sending.current = true; setPending(true); setNote(null); setActive(false);
    focusRestart.current = false;
    try {
      await withDeletionLock(record.userId, record.tenantId, async () => {
        const workspace = taskaApi.currentWorkspace();
        const context = taskaApi.accountContextVersion();
        const isCurrent = () => mounted.current && taskaApi.currentAccountId() === record.userId &&
          taskaApi.accountContextVersion() === context && taskaApi.currentWorkspace()?.tenantSessionId === workspace?.tenantSessionId;
        if (!isCurrent()) return;
        if (workspace?.tenantId !== record.tenantId || workspace.administrative === true) {
          setNote({ text: "Open the company in its ordinary owner session to check it before starting again." }); return;
        }
        const company = await taskaApi.getTenant(record.tenantId);
        if (!isCurrent()) return;
        const saved = readDeletion(localStorage, record.userId, record.tenantId);
        if (saved?.key !== record.key || saved.operationId !== null) {
          setNote({ text: "The saved request changed. Check its deletion status." }); return;
        }
        if (company.ownerId !== record.userId) {
          setNote({ text: "Only the current company owner can start again. Keep the saved request." }); return;
        }
        if (company.id !== record.tenantId || company.lifecycle !== "ACTIVE") {
          setNote({ text: "The company is not active. Keep the saved request and check its deletion status." }); return;
        }
        if (restart) {
          forgetDeletion(localStorage, record);
          onRestart();
        } else { focusRestart.current = true; setActive(true); }
      });
    } catch (error) {
      if (mounted.current) setNote({ text: "The company couldn’t be checked. Keep the saved request and try again later.", error });
    } finally { sending.current = false; releaseAction?.(); if (mounted.current) setPending(false); }
  }
  return <div className="company-deletion-recovery">
    {/* Mounted empty, so the answer to the press is a change and is announced. */}
    <p className="deletion-lead company-deletion-check-status" role="status">{active ? "The company is still active. Starting again requires its name, a new code and a new confirmation." : null}</p>
    {active ? <button key="restart" ref={restartRef} type="button" className="secondary-button compact-button company-deletion-action" disabled={pending || busy} onClick={() => void check(true)}>Start again</button>
      : <button key="check" type="button" className="secondary-button compact-button company-deletion-action" disabled={pending || busy} onClick={() => void check(false)}>{pending ? "Checking company…" : "Check company"}</button>}
    {showCompanyLink ? <AddressLink className="company-deletion-recovery-link" path={`/c/${record.tenantId}/company/delete`}>Open company to check deletion</AddressLink> : null}
    {note ? <ErrorNote live="alert" requestId={apiErrorFacts(note.error).requestId}>{note.text}</ErrorNote> : null}
  </div>;
}
