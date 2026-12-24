import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { taskaApi } from "../../api/client";
import type { FullRefundInput, Invoice } from "../../api/billing";
import { apiErrorFacts, isWorkspaceClosed, refusalCode } from "../../api/errors";
import { ErrorNote } from "../../components/ErrorNote";
import { Modal } from "../../components/Modal";
import { useAccountQueryClient } from "../../lib/companyAddress";
import { denyBillingAccess } from "./billingAccess";
import { COMPANY_REFUNDS_KEY } from "./companyBilling";
import { companyTenantKey, companyTenantOptions } from "./companyGeneral";
import { formatInvoiceMoney, invoiceTitle } from "./billingText";
import { listedRefunds } from "./wireText";
import { RefundsGroup } from "./WireParts";
import { blocksFullRefund, FULL_REFUND_REASONS, readInvoiceRefunds, unansweredRefund } from "./refundRequest";
import "./invoiceRefund.css";

interface Sent { key: string; input: FullRefundInput; prior: Set<string>; receiptId?: string }
interface Failure { error: unknown; text: string; seq: number }

/** Financial commands are never optimistic: only a fresh server history confirms the current result. */
export function CompanyInvoiceRefund({ companyId, company, invoice, meId }: { companyId: string; company: string | null; invoice: Invoice; meId: string }) {
  const client = useQueryClient();
  const accountClient = useAccountQueryClient();
  const options = {
    queryKey: [...COMPANY_REFUNDS_KEY, "invoice", invoice.id],
    queryFn: () => readInvoiceRefunds(params => taskaApi.listRefunds(companyId, params), invoice.id, companyId),
    retry: false as const,
    staleTime: 0,
    refetchOnMount: "always" as const,
  };
  const history = useQuery(options);
  const [open, setOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState<FullRefundInput["reasonCode"] | "">("");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [inputError, setInputError] = useState(false);
  const details = useRef<HTMLTextAreaElement>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const alive = useRef(true);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (status !== null && !open) notice.current?.focus();
  }, [status, open]);
  const seq = useRef(0);
  const id = useId();
  const formId = `${id}-form`;
  const rows = history.data ?? [];
  const blocker = rows.find(blocksFullRefund);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const denied = (error: unknown) => {
    if (refusalCode(error) !== "OWNER_REQUIRED") return false;
    denyBillingAccess(accountClient ?? client, companyId, apiErrorFacts(error).requestId);
    return true;
  };
  useEffect(() => {
    if (history.isError && refusalCode(history.error) === "OWNER_REQUIRED") denyBillingAccess(accountClient ?? client, companyId, apiErrorFacts(history.error).requestId);
  }, [history.isError, history.error, accountClient, client, companyId]);

  const fail = (error: unknown, text: string) => {
    if (!alive.current || isWorkspaceClosed(error)) return;
    setFailure({ error, text, seq: ++seq.current });
  };
  const missing = (text: string) => {
    if (alive.current) setFailure(previous => previous ?? { error: null, text, seq: ++seq.current });
  };
  const freshHistory = async () => {
    await client.cancelQueries({ queryKey: options.queryKey, exact: true });
    return client.fetchQuery(options);
  };
  const finish = (text: string) => {
    if (!alive.current) return;
    setSent(null);
    setUncertain(false);
    setReason("");
    setReasonCode("");
    setConfirmed(false);
    setFailure(null);
    setOpen(false);
    setStatus(text);
    // The trigger may disappear; the layout effect focuses the committed result.
    void client.invalidateQueries({ queryKey: COMPANY_REFUNDS_KEY, exact: true });
  };
  const reconcile = async (command: Sent) => {
    try {
      const current = await freshHistory();
      if (!alive.current) return false;
      const match = command.receiptId ? current.find(row => row.id === command.receiptId) : current.find(row => row.kind === "SUBSCRIPTION_FULL" && (!command.prior.has(row.id) || blocksFullRefund(row)));
      if (!match) return false;
      finish(command.receiptId ? "Refund request received. This is not approval or confirmation that money has been returned. The current status is shown below." : "A refund request was found for this invoice. This does not confirm approval or that money has been returned. Its current status is shown below.");
      return true;
    } catch (error) {
      if (!denied(error)) fail(error, "The request status could not be checked. Retry the same request or check again.");
      return false;
    }
  };
  const check = async () => {
    if (busyRef.current || sent === null) return;
    busyRef.current = true; setBusy(true); setFailure(null);
    try {
      if (!(await reconcile(sent))) missing("No matching result has been confirmed. You can retry the same request safely.");
    } finally { busyRef.current = false; if (alive.current) setBusy(false); }
  };
  const submit = async () => {
    if (busyRef.current || (!uncertain && (history.isError || history.isFetching)) || !confirmed || reasonCode === "") return;
    if (!reason.trim() || reason.length > 1000) { setInputError(true); details.current?.focus(); return; }
    busyRef.current = true; setBusy(true); setFailure(null);
    let command = sent;
    let issued = false;
    try {
      // A stale owner label never authorises a new financial write.
      await client.cancelQueries({ queryKey: companyTenantKey(companyId), exact: true });
      const tenant = await client.fetchQuery({ ...companyTenantOptions(companyId), staleTime: 0, retry: false });
      if (!alive.current) return;
      if (tenant.id !== companyId || tenant.ownerId !== meId) {
        denyBillingAccess(accountClient ?? client, companyId); return;
      }
      if (!uncertain) {
        const current = await freshHistory();
        if (!alive.current) return;
        if (current.some(blocksFullRefund)) {
          finish("This invoice already has a refund request. Its current status is shown below."); return;
        }
        const input: FullRefundInput = { invoiceId: invoice.id, reasonCode, reason };
        if (!command || JSON.stringify(command.input) !== JSON.stringify(input)) command = { input, key: crypto.randomUUID(), prior: new Set(current.map(row => row.id)) };
        setSent(command);
      }
      if (command === null) return;
      setUncertain(true);
      issued = true;
      const receipt = await taskaApi.requestFullSubscriptionRefund(companyId, command.input, command.key);
      if (!alive.current) return;
      command = { ...command, receiptId: receipt.id };
      setSent(command);
      if (!(await reconcile(command))) missing("Taska answered, but the current request status is not confirmed. Check it or retry the same request.");
    } catch (error) {
      if (!alive.current || isWorkspaceClosed(error) || denied(error)) return;
      const unknown = uncertain || (issued && command !== null && unansweredRefund(error));
      setUncertain(unknown);
      if (unknown && command !== null) {
        fail(error, "Taska could not confirm the result. The request may have been received. Check its status or retry the same request.");
        await reconcile(command);
      } else {
        const code = refusalCode(error);
        fail(error, !issued && !uncertain ? "Access and existing refund requests could not be checked. No new request was submitted. Your details are kept; try again." : code === "INVALID_STATE" ? "A full refund is not available for this invoice. No new request was confirmed. Your details are kept." :
          code === "IDEMPOTENCY_CONFLICT" ? "This request key conflicts with an earlier command. Check the history before starting a new request." :
          "The refund request was refused. Your details are kept; review them and try again.");
        void history.refetch();
      }
    } finally { busyRef.current = false; if (alive.current) setBusy(false); }
  };
  const locked = busy || uncertain;
  const close = () => { if (!busyRef.current) { setOpen(false); if (!uncertain) setConfirmed(false); } };
  return <section className="company-invoice-refund" aria-label="Subscription refund">
    {!blocker || uncertain ? <button className="secondary-button compact-button" type="button" onClick={() => {
      setOpen(true); setStatus(null); if (!uncertain) void history.refetch();
    }}>{uncertain ? "Continue refund request" : "Request full refund"}</button> : null}
    {status !== null ? <p className="company-refund-notice" ref={notice} tabIndex={-1} role="status">{status}</p> : null}
    {history.isError ? <div className="company-plan-failure">
      <ErrorNote requestId={apiErrorFacts(history.error).requestId}>Refunds for this invoice could not be loaded.</ErrorNote>
      <button aria-disabled={history.isFetching || undefined} className="secondary-button compact-button company-plan-retry" type="button" onClick={() => { if (!history.isFetching) void history.refetch(); }}>Try again</button>
    </div> : null}
    <RefundsGroup refunds={listedRefunds(rows)} />
    {rows.length ? <Link className="admin-note-link" to="/company/billing" state={{ focusHeading: true }}>See all refunds</Link> : null}
    {open ? <Modal title="Request full refund" onClose={close} busy={busy} describedBy={`${id}-context`}>
      <form className="company-refund-form" id={formId} onSubmit={event => { event.preventDefault(); void submit(); }}>
        <p className="company-refund-context" id={`${id}-context`}>{company ?? "This company"} · {invoiceTitle(invoice)}{invoice.total ? ` · ${formatInvoiceMoney(invoice.total)}` : ""}. The server determines the full refundable amount. This requests a review; it does not approve or send money.</p>
        <p className="company-refund-context">A confirmed full refund withdraws the whole subscription period paid for by this invoice, including any unused time. Automatic payments then turn off and need new consent to restart. Money goes back to its original source; bank crediting time is not guaranteed.</p>
        <div className="field"><label htmlFor={`${id}-reason`}>Reason</label><select id={`${id}-reason`} required value={reasonCode} disabled={locked} onChange={event => { setReasonCode(event.target.value as FullRefundInput["reasonCode"] | ""); setSent(null); }}>
          <option value="" disabled>Choose a reason</option>{FULL_REFUND_REASONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select></div>
        <div className="field"><label htmlFor={`${id}-details`}>Details</label><textarea ref={details} aria-invalid={inputError || undefined} id={`${id}-details`} value={reason} onChange={event => { setReason(event.target.value); setSent(null); setInputError(false); }} maxLength={1000} required readOnly={locked} data-unsaved-text={reason !== "" || undefined} rows={4} aria-describedby={`${id}-limit`} />
          <p className="admin-field-hint" id={`${id}-limit`} role={inputError ? "alert" : undefined}>{inputError ? "Enter 1–1000 nonblank characters. " : "1–1000 characters. "}Do not include bank details or payment credentials.</p></div>
        <label className="company-refund-consent"><input type="checkbox" checked={confirmed} disabled={locked} required onChange={event => setConfirmed(event.target.checked)} />I understand that a confirmed full refund withdraws the whole subscription period paid for by this invoice.</label>
        {uncertain ? <p className="company-refund-context" role="status">The result is unconfirmed. These details are locked so a retry sends the same request.</p> : history.isFetching ? <p role="status" className="company-refund-context">Checking existing refund requests…</p> : null}
        {failure !== null ? <ErrorNote key={failure.seq} live="alert" requestId={apiErrorFacts(failure.error).requestId} serverWords={apiErrorFacts(failure.error).status !== null ? apiErrorFacts(failure.error).message : null}>{failure.text}</ErrorNote> : null}
        <div className="company-refund-buttons">
          <button type="button" className="secondary-button" aria-disabled={busy || undefined} onClick={close}>Cancel</button>
          {uncertain ? <button className="secondary-button" type="button" aria-disabled={busy || undefined} onClick={() => void check()}>Check request status</button> : null}
          <button type="submit" className="primary-button" aria-disabled={busy || (!uncertain && (history.isError || history.isFetching)) || undefined} onClick={event => { if (busy || (!uncertain && (history.isError || history.isFetching))) event.preventDefault(); }}>{uncertain ? "Retry same request" : "Submit refund request"}</button>
        </div>
      </form>
    </Modal> : null}
  </section>;
}
