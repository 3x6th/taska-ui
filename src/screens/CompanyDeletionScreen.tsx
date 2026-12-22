import { useAccountQueryClient } from "../lib/companyAddress";
import { TENANTS_QUERY_KEY } from "../lib/companies";
import type { Tenant } from "../api/tenants";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { taskaApi } from "../api/client";
import { apiErrorFacts } from "../api/errors";
import { isDeletionId } from "../api/tenantDeletion";
import { AuthShell } from "../components/AuthShell";
import { ErrorNote } from "../components/ErrorNote";
import { companyDeletionRoute, deletionCompanies, deletionIsMemoryOnly, readDeletion, TENANT_DELETION_CHANGED, TENANT_DELETION_PREFIX } from "../lib/tenantDeletion";
import { POLL_LIMIT_MS, pollDelay } from "./companySetupText";
import type { ScreenProps } from "./App";

const subscribeAccount = (listener: () => void) => {
  const account = taskaApi.onAccountChanged(listener);
  const workspace = taskaApi.onWorkspaceChange(listener);
  return () => { account(); workspace(); };
};
const accountSnapshot = () => taskaApi.currentAccountId();

function useDeletionRevision() {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === null || event.key.startsWith(TENANT_DELETION_PREFIX)) setRevision(value => value + 1); };
    const sameTab = () => setRevision(value => value + 1);
    window.addEventListener("storage", changed);
    window.addEventListener(TENANT_DELETION_CHANGED, sameTab);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener(TENANT_DELETION_CHANGED, sameTab);
    };
  }, []);
  return revision;
}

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
  const record = readDeletion(localStorage, userId, tenantId);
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
          Check with an operator using the request reference. Do not start another deletion to guess its outcome.
        </p>
        <p className="account-deleted-reference">{record.key}</p>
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
