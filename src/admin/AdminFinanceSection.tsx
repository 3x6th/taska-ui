import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "react-router-dom";
import { apiErrorFacts } from "../api/errors";
import type {
  FinanceCollection,
  FinanceCommand,
  FinanceDispute,
  FinanceInvoice,
  FinancePayment,
  FinanceRefund,
  FinanceResult,
  FinanceRows,
} from "../api/adminFinance";
import { financeUuid } from "../api/adminFinance";
import { brand } from "../lib/brand";
import { formatMoney } from "../lib/plans";
import { ME_QUERY_KEY } from "../lib/ownAvatarLink";
import { useAdminApi } from "./adminHost";
import { FinanceCommandDialog } from "./FinanceCommandDialog";
import { FinanceError, FinanceFacts, FinanceDiscardDialog } from "./FinanceDetails";
import { financeIntent, rememberFinanceIntent } from "./financeIntent";
import {
  disputeActions,
  financeActionLabel,
  financeOutcomes,
  receiptActions,
  refundActions,
  partialLossNotice,
  financeStateText,
} from "./finance";
type View = Exclude<FinanceCollection, "companies">;
const views: {
  id: View;
  label: string;
}[] = [
    { id: "receipts", label: "Wire receipts" }, { id: "unmatched", label: "Unassigned receipts" },
    { id: "invoices", label: "Invoices" }, { id: "refunds", label: "Refunds" },
    { id: "disputes", label: "Disputes" }, { id: "periods", label: "Periods" },
  ];
export type FinanceSelection = {
  kind: View;
  row: FinanceRows[View];
};
export type FinanceIntent = {
  /** Kept with the request: resuming it opens without the selected record. */
  sourceMethod?: string;
  invoice?: Pick<FinanceInvoice, "id" | "tenantId" | "number" | "total" | "dueAt">;
  command: FinanceCommand;
  summary: string;
  unknown: boolean;
};
const globalView = (view: View) => view === "receipts" || view === "unmatched";
export function AdminFinanceSection() {
  const api = useAdminApi();
  const client = useQueryClient();
  const identity = useSyncExternalStore(l => api.onWorkspaceChange(l),
    () => `${api.currentAccountId() ?? ""}:${api.currentAccountSessionId() ?? ""}`);
  const actor = api.currentAccountId();
  const family = api.currentAccountSessionId();
  const previousFamily = useRef(family);
  useEffect(() => {
    if (previousFamily.current !== family) void client.invalidateQueries({ queryKey: ME_QUERY_KEY });
    previousFamily.current = family;
  }, [client, family]);
  // Remount immediately on identity change: cached rows and evidence from A never render under B.
  return <FinanceWorkspace
    actor={actor}
    api={api}
    family={family}
    key={identity}
    onDenied={() => {
      client.removeQueries({ queryKey: ["admin-finance"] });
      void client.invalidateQueries({ queryKey: ME_QUERY_KEY });
    }} />;
}
function FinanceWorkspace({ api, actor, family, onDenied }: {
  api: ReturnType<typeof useAdminApi>;
  actor: string | null;
  family: string | null;
  onDenied: () => void;
}) {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const view = views.find(v => v.id === params.get("view"))?.id ?? "receipts";
  const tenantId = financeUuid(params.get("company")) ? params.get("company")! : "";
  const cursor = params.get("cursor") ?? undefined;
  const companyCursor = params.get("companiesCursor") ?? undefined;
  const limit = [20, 50, 100].includes(Number(params.get("limit"))) ? Number(params.get("limit")) : 20;
  const selectedId = params.get("row");
  const [denied, setDenied] = useState(false);
  const deniedNote = useRef<HTMLDivElement>(null);
  const focusDenied = useRef(false);
  // The refusal takes the controls with it, and focus with them.
  useLayoutEffect(() => {
    if (!denied || !focusDenied.current)
      return;
    focusDenied.current = false;
    if (!document.activeElement || document.activeElement === document.body)
      deniedNote.current?.focus();
  }, [denied]);
  const [deniedError, setDeniedError] = useState<unknown>(null);
  const [intent, updateIntent] = useState<FinanceIntent | null>(() => financeIntent(api, actor, family));
  const setIntent = (next: FinanceIntent | null) => {
    rememberFinanceIntent(api, actor, next, next === null ? intent?.command.key : undefined, family);
    updateIntent(financeIntent(api, actor, family));
  };
  const [discard, setDiscard] = useState(false);
  const [dialog, setDialog] = useState<{
    action: FinanceCommand["action"];
    selection?: FinanceSelection;
  } | null>(null);
  const resume = useRef<HTMLButtonElement>(null);
  const focusResume = useRef(false);
  // The button that opened the dialog is disabled while its command is unresolved.
  useLayoutEffect(() => {
    if (dialog || !focusResume.current)
      return;
    focusResume.current = false;
    resume.current?.focus();
  }, [dialog]);
  const [result, setResult] = useState<FinanceResult | null>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const actionButtons = useRef<Partial<Record<FinanceCommand["action"], HTMLButtonElement | null>>>({});
  const focusTicket = useRef<{ key: string; context: string; recordId?: string } | null>(null);
  const [focusReady, setFocusReady] = useState<string | null>(null);
  const alive = useRef(true);
  const access = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const valid = useCallback(() => alive.current && access.current && actor !== null && api.currentAccountId() === actor, [actor, api]);
  const companies = useQuery({ queryKey: ["admin-finance", actor, family, "companies", companyCursor], queryFn: () => api.listAdminFinance({ collection: "companies", cursor: companyCursor, limit: 50 }), enabled: actor !== null && !denied, retry: false });
  const rows = useQuery({ queryKey: ["admin-finance", actor, family, view, tenantId, cursor, limit], queryFn: () => api.listAdminFinance({ collection: view, ...(globalView(view) ? {} : { tenantId }), cursor, limit }), enabled: actor !== null && !denied && (globalView(view) || tenantId !== ""), retry: false });
  const company = companies.data?.items.find(x => x.id === tenantId);
  const selected = rows.data?.items.find(x => x.id === selectedId);
  const selectedInvoiceId = selected && "invoiceId" in selected ? selected.invoiceId ?? "" : "";
  const context = `${view}:${tenantId}:${selectedId ?? ""}:${cursor ?? ""}:${limit}`;
  const contextRef = useRef(context);
  useLayoutEffect(() => { contextRef.current = context; }, [context]);
  const [invoice, setInvoice] = useState<FinanceInvoice | null>(null);
  const [invoiceError, setInvoiceError] = useState<unknown>(null);
  const [invoiceInput, setInvoiceInput] = useState<string | null>(null);
  const invoiceToCheck = invoiceInput ?? selectedInvoiceId;
  const [checking, setChecking] = useState(false);
  const checkRound = useRef(0);
  const change = (patch: Record<string, string | undefined>) => {
    focusTicket.current = null;
    setParams(previous => {
      const next = new URLSearchParams(previous);
      for (const [k, v] of Object.entries(patch)) {
        if (v)
          next.set(k, v);
        else
          next.delete(k);
      }
      return next;
    });
  };
  const [shownContext, setShownContext] = useState(context);
  if (shownContext !== context) {
    setShownContext(context);
    setInvoice(null);
    setInvoiceError(null);
    setChecking(false);
    setResult(null);
    setDialog(null);
    setInvoiceInput(null);
  }
  useLayoutEffect(() => { checkRound.current += 1; }, [context]);
  const refuse = (error?: unknown) => {
    focusDenied.current = true;
    setDeniedError(error);
    access.current = false;
    setDenied(true);
    setDialog(null);
    setInvoice(null);
    setResult(null);
    onDenied();
  };
  const readDenied = [rows.error, companies.error].some(e => [401, 403].includes(apiErrorFacts(e).status ?? 0));
  if (readDenied && !denied) {
    setDeniedError(rows.error ?? companies.error);
    setDenied(true);
  }
  useLayoutEffect(() => {
    if (readDenied)
      access.current = false;
  }, [readDenied]);
  useEffect(() => {
    if (readDenied)
      onDenied();
  }, [readDenied, onDenied]);
  const refresh = async () => {
    const checked = invoice;
    const round = ++checkRound.current;
    setInvoice(null);
    setInvoiceError(null);
    if (checked)
      setChecking(true);
    const scope = context;
    const reads: Promise<unknown>[] = [client.invalidateQueries({ queryKey: ["admin-finance", actor] })];
    if (checked)
      reads.push(api.getAdminFinanceInvoice(checked.tenantId, checked.id).then(answer => {
        if (valid() && contextRef.current === scope && round === checkRound.current)
          setInvoice(answer);
      }, error => {
        if (valid() && contextRef.current === scope && round === checkRound.current) {
          setInvoiceError(error);
          if ([401, 403].includes(apiErrorFacts(error).status ?? 0))
            refuse(error);
        }
      }));
    await Promise.all(reads);
    if (valid() && contextRef.current === scope && round === checkRound.current)
      setChecking(false);
  };
  async function checkInvoice() {
    if (!valid() || !tenantId || !financeUuid(invoiceToCheck) || checking)
      return;
    const round = ++checkRound.current;
    setChecking(true);
    setInvoice(null);
    setInvoiceError(null);
    try {
      const answer = await api.getAdminFinanceInvoice(tenantId, invoiceToCheck);
      if (valid() && round === checkRound.current)
        setInvoice(answer);
    }
    catch (e) {
      if (valid() && round === checkRound.current) {
        setInvoiceError(e);
        if ([401, 403].includes(apiErrorFacts(e).status ?? 0))
          refuse(e);
      }
    }
    finally {
      if (valid() && round === checkRound.current)
        setChecking(false);
    }
  }
  const openAction = (action: FinanceCommand["action"]) => {
    focusTicket.current = null;
    if (!intent && !denied)
      setDialog({ action, ...(selected && !["record", "recordUnmatched"].includes(action) ? { selection: { kind: view, row: selected } } : {}) });
  };
  const accept = async (value: FinanceResult, command: FinanceCommand) => {
    if (!valid())
      return;
    const scope = context;
    focusTicket.current = { key: command.key, context: scope, recordId: command.id };
    setResult(value);
    setIntent(null);
    setDialog(null);
    await refresh();
    if (valid() && contextRef.current === scope) setFocusReady(command.key);
  };
  const titleOf = (row: FinanceRows[View]) => "sourceReference" in row ? row.sourceReference : "bankReference" in row ? row.bankReference : "number" in row ? row.number : row.id;
  const reconcileDisabled = !invoice || !selected || !("invoiceId" in selected) || selected.invoiceId !== invoice.id;
  const excess = selected && view === "receipts" && "invoiceId" in selected && selected.invoiceId === invoice?.id && invoice?.tenantId === tenantId && invoice?.purpose === "INITIAL" && invoice.state === "PAID" && invoice.paymentMethod === "WIRE" && (selected as FinancePayment).state === "CONFIRMED" && BigInt((selected as FinancePayment).unallocated.amountMinor) > 0n;
  const actions = selected ? view === "receipts" ? receiptActions(selected as FinancePayment)
    : view === "unmatched" && selected.state === "UNMATCHED" ? ["assign" as const]
    : view === "refunds" ? refundActions(selected as FinanceRefund, actor)
    : view === "disputes" ? disputeActions(selected as FinanceDispute) : [] : [];
  useLayoutEffect(() => {
    const ticket = focusTicket.current;
    if (!ticket || ticket.key !== focusReady || ticket.context !== context || !valid() || denied || readDenied ||
        rows.isFetching || dialog || !result) return;
    focusTicket.current = null;
    const next = !rows.error && view === "refunds" && selected?.id === ticket.recordId
      ? refundActions(selected as FinanceRefund, actor).find(action => action === "submit" || action === "confirm") : undefined;
    const button = next ? actionButtons.current[next] : null;
    if (button?.isConnected && !button.disabled) button.focus();
    else resultHeading.current?.focus();
  }, [focusReady, context, denied, readDenied, rows.isFetching, rows.error, rows.dataUpdatedAt, selected, actor, view, dialog, result, valid]);
  return <div className="admin-finance">
    <p className="finance-intro">Verified bank receipts, financial decisions and money movements. Actions require explicit confirmation; no additional sign-in code is needed.</p>
    <nav aria-label="Finance queues" className="finance-tabs">{views.map(v => <button
      aria-current={view === v.id ? "page" : undefined}
      className="secondary-button"
      key={v.id}
      onClick={() => change({ view: v.id, cursor: undefined, row: undefined })}
      type="button">{v.label}</button>)}</nav>
    <div className="finance-context">
      <div className="field">
        <label htmlFor="finance-company">Company</label>
        <select
          id="finance-company"
          onChange={e => change({ company: e.target.value, cursor: undefined, row: undefined })}
          value={tenantId}>
          <option value="">Choose a company</option>
          {tenantId && !company ? <option value={tenantId}>{tenantId} (name not loaded)</option> : null}
          {companies.data?.items.map(c => <option key={c.id} value={c.id}>{c.name ?? "Unnamed company"} · {c.id}</option>)}
        </select>
      </div>
      {companyCursor ? <button
        className="secondary-button"
        onClick={() => change({ companiesCursor: undefined })}
        type="button">First companies</button> : null}
      {companies.data?.nextCursor ? <button
        className="secondary-button"
        onClick={() => change({ companiesCursor: companies.data.nextCursor! })}
        type="button">Next companies</button> : null}
      <div className="field">
        <label htmlFor="finance-page-size">Rows per page</label>
        <select
          id="finance-page-size"
          onChange={e => change({ limit: e.target.value, cursor: undefined, row: undefined })}
          value={limit}>{[20, 50, 100].map(n => <option key={n}>{n}</option>)}</select>
      </div>
    </div>
    {companies.error ? <FinanceError error={companies.error} onRetry={() => void companies.refetch()} /> : null}
    {intent && !denied ? <div className="admin-note" role="status">
      <p>The previous command has not been resolved. Other financial actions are paused. {intent.unknown ? "Its response was lost; only the unchanged request may be retried." : "Review the original request."}</p>
      <div className="finance-note-actions">
        <button
          className="secondary-button"
          onClick={() => setDialog({ action: intent.command.action })}
          ref={resume}
          type="button">Resume original request</button>
        <button
          className="secondary-button"
          onClick={() => setDiscard(true)}
          type="button">Forget this request</button>
      </div>
    </div> : null}
    {denied ? <FinanceError error={deniedError} ref={deniedNote} /> : <>
      {!globalView(view) && !tenantId ? <p className="admin-note">Choose a company to read its {view}. No company is selected automatically.</p> : rows.error ? <FinanceError error={rows.error} onRetry={() => void rows.refetch()} /> : rows.isPending ? <p role="status">Loading financial records…</p> : <>
        <div className="finance-toolbar">
          <button
            className="secondary-button"
            onClick={() => void refresh()}
            type="button">Refresh records</button>{view === "receipts" || view === "unmatched" ? <button
              className="primary-button"
              disabled={intent !== null}
              onClick={() => openAction(view === "receipts" ? "record" : "recordUnmatched")}
              type="button">{view === "receipts" ? "Record receipt" : "Record unassigned receipt"}</button> : null}</div>
        <ul aria-label={`${views.find(x => x.id === view)?.label} records`} className="finance-list">{rows.data?.items.map(row => <li key={row.id}>
          <button
            aria-expanded={selectedId === row.id}
            className="finance-row"
            onClick={() => change({ row: selectedId === row.id ? undefined : row.id })}
            type="button">
            <strong>{titleOf(row)}</strong>
            <span>{"amount" in row ? formatMoney(row.amount) : "total" in row ? formatMoney(row.total) : "—"}</span>
            <span>{financeStateText(row.state)}</span>
            <span className="finance-row-time">{rowTime(row)}</span>
            <code>{row.id}</code>
          </button>
        </li>)}</ul>
        {rows.data?.items.length === 0 ? <p className="admin-note">No {views.find(x => x.id === view)?.label.toLowerCase()} on this page.</p> : null}
        <div className="finance-pager">{cursor ? <button
          className="secondary-button"
          onClick={() => change({ cursor: undefined, row: undefined })}
          type="button">First page</button> : null}{rows.data?.nextCursor ? <button
            className="secondary-button"
            onClick={() => change({ cursor: rows.data.nextCursor!, row: undefined })}
            type="button">Next page</button> : <span>No more records.</span>}</div>
      </>}
      {selected && !rows.error ? <section aria-label="Financial record" className="finance-card">
        <h2>{titleOf(selected)}</h2>
        <FinanceFacts value={selected} unmatched={view === "unmatched"} />
        {view === "receipts" || view === "unmatched" ? <>
          <p>{invoice && "invoiceId" in selected && selected.invoiceId === invoice.id ? `Company linkage verified: ${company?.name ?? tenantId} · ${invoice.number}.` : "Company linkage is unknown until the selected company’s invoice is verified."} Assignment is not payment confirmation. Bank references do not replace evidence.</p>
          <div className="finance-context">
            <label className="field" htmlFor="finance-invoice">Invoice UUID<input
              id="finance-invoice"
              onChange={e => { checkRound.current += 1; setChecking(false); setInvoiceInput(e.target.value); setInvoice(null); }}
              value={invoiceToCheck} />
            </label>
            <button
              aria-busy={checking}
              className="secondary-button"
              disabled={!tenantId || !financeUuid(invoiceToCheck) || checking}
              onClick={() => void checkInvoice()}
              type="button">Verify invoice</button>
          </div>
          {invoiceError ? <FinanceError error={invoiceError} /> : null}
          {invoice ? <div className="admin-note">
            <h3>Verified invoice · {company?.name ?? tenantId}</h3>
            <FinanceFacts value={invoice} />
          </div> : null}
          {view === "receipts" ? <p>Unallocated already includes matched unallocated. A confirmed receipt can still be waiting for a top-up. A new review after the deadline is separate from replaying an earlier command.</p> : null}
        </> : null}
        {view === "refunds" ? <RefundNotice refund={selected as FinanceRefund} actor={actor} /> : null}
        {view === "disputes" ? <>
          <p>A loss requires an already verified PSP money fact for this payment. No new refund is created.</p>
          {(selected as FinanceDispute).finalOutcome === "LOST_PARTIAL_COVERAGE_REVOKED" ? <p role="status">{partialLossNotice}</p> : null}</> : null}
        <div className="finance-toolbar">{actions.map(action => <button
          className="secondary-button"
          disabled={intent !== null || ((action === "reconcile" || action === "assign") && reconcileDisabled && !(action === "assign" && invoice !== null))}
          key={action}
          ref={element => { actionButtons.current[action] = element; }}
          onClick={() => openAction(action)}
          type="button">{financeActionLabel(action, "sourceMethod" in selected ? selected.sourceMethod : undefined)}</button>)}{excess ? <button
            className="secondary-button"
            disabled={intent !== null}
            onClick={() => openAction("excess")}
            type="button">Request excess return</button> : null}</div>
        <p className="finance-muted">Available server facts only. A complete financial ledger and full command audit are not supplied by these endpoints.</p>
      </section> : null}
      {result ? <section aria-label="Financial action result" className="finance-card">
        <h2 tabIndex={-1} ref={resultHeading}>Server response</h2>
        <p>This is the server receipt for this operation. A replay may return its original result; refreshed records show the current state.</p>{"outcome" in result ? <>
          <p role="status">{financeOutcomes[result.outcome] ?? result.outcome}</p>
          <FinanceFacts value={result} />
          <FinanceFacts value={result.payment} />{result.refundId ? <p>Return reserved · {result.refundId}. A reserve is not a payout. Late-return records may not be available in the normal refunds list; do not create another return.</p> : null}</> : <>
          <p role="status">Server response received. {"state" in result ? financeStateText(result.state) : "Verified evidence recorded."}</p>
          <FinanceFacts value={result} />{"sourceMethod" in result && result.sourceMethod === "PSP" && result.state === "SUBMITTING" ? <p>The payment provider was asked to return the full amount. This receipt does not include the provider’s answer, so check the state of the refreshed record. Do not submit a second return or refund it in the provider’s dashboard.</p> : "state" in result && ["SUBMITTING", "UNKNOWN", "FAILED"].includes(result.state) ? <p>This response does not confirm that money was returned. Check the original movement; do not submit a second return.</p> : null}{"state" in result && result.state === "CONFIRMED" ? <p>The server confirms this financial fact. A receipt confirmation alone does not establish paid coverage.</p> : null}</>}{"finalOutcome" in result && result.finalOutcome === "LOST_PARTIAL_COVERAGE_REVOKED" ? <p role="status">{partialLossNotice}</p> : null}</section> : null}
    </>}
    {discard && intent && !denied ? <FinanceDiscardDialog onClose={() => setDiscard(false)} onDiscard={() => { setIntent(null); setDiscard(false); void refresh(); }} /> : null}
    {dialog && actor && !denied ? <FinanceCommandDialog
      actor={actor}
      api={api}
      isCurrent={() => valid() && contextRef.current === context}
      initialIntent={intent}
      invoice={invoice}
      onAccepted={accept}
      onClose={() => { focusResume.current = intent !== null; setDialog(null); }}
      onDenied={refuse}
      onIntent={setIntent}
      onRefresh={() => void refresh()}
      selection={dialog.selection}
      action={dialog.action}
      tenantId={tenantId}
      companyName={company?.name ?? tenantId} /> : null}
  </div>;
}
function rowTime(row: FinanceRows[View]): string {
  if ("occurredPrecision" in row) {
    if (row.occurredPrecision === "DAY")
      return `[${row.occurredNotBefore ?? "unknown"}, ${row.occurredBefore ?? "unknown"})`;
    return row.occurredAt ?? "Exact time not supplied";
  }
  if ("dueAt" in row)
    return `Due ${row.dueAt}`;
  if ("requestedAt" in row)
    return row.requestedAt;
  if ("openedAt" in row)
    return row.openedAt;
  return `${row.startsAt} – ${row.endsAt}`;
}
function RefundNotice({ refund: r, actor }: {
  refund: FinanceRefund;
  actor: string | null;
}) {
  return <div className="admin-note">
    <p>Principal: {formatMoney(r.amount)}. No arbitrary partial refund is available.</p>
    {r.sourceMethod === "WIRE" ? <p>{r.feeBearer === "TASKA" ? `${brand().name} bears the outgoing bank fee; it is not deducted from the principal. The fee amount is not supplied.` : `Fee bearer: ${r.feeBearer ?? "not supplied"}.`} {r.awaitingEvidence ? "The bank details are not yet complete; no deadline is calculated here." : "Decision and sending deadlines are supplied by the server."} {r.overdue ? "The server marks this return as overdue." : "The server does not mark this return as overdue."}</p> : null}
    <p>Submission is separate from confirmed money movement. The time for the receiving bank to credit the account is not specified.</p>
    {r.kind === "SUBSCRIPTION_FULL" && r.requestedBy === actor ? <p>The requester cannot decide, submit or confirm their own full refund.</p> : null}
    {r.state === "UNKNOWN" ? <p>Verify the original external refund. A new submission is not allowed.</p> : null}
  </div>;
}
