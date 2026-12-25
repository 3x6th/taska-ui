import { onlineManager, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { taskaApi } from "../../api/client";
import { fullRefundReasonText, hasControlCharacter, type FullRefundInput, type Invoice, type Refund } from "../../api/billing";
import { apiErrorFacts, isWorkspaceClosed, refusalCode } from "../../api/errors";
import { ErrorNote } from "../../components/ErrorNote";
import { Modal } from "../../components/Modal";
import { useAccountQueryClient } from "../../lib/companyAddress";
import { focusLost } from "../../lib/focusTrap";
import { denyBillingAccess, denyBillingRead } from "./billingAccess";
import { COMPANY_REFUNDS_KEY, invoiceRefundsRead, useBillingAccessRead } from "./companyBilling";
import { companyTenantKey, companyTenantOptions } from "./companyGeneral";
import { formatInvoiceMoney, invoiceTitle } from "./billingText";
import { listedRefunds } from "./wireText";
import { RefundsGroup } from "./WireParts";
import { blocksFullRefund, FULL_REFUND_REASONS, readInvoiceRefunds, unansweredRefund } from "./refundRequest";

interface Failure { error: unknown; text: string; seq: number }
interface Sent { key: string; input: FullRefundInput; prior: Set<string>; receiptId?: string; receiptReason?: string | null; postError?: unknown; refusal?: Failure }
interface Operation { phase: "preflight" | "post" | "history"; unresolved: boolean }
const requireOnline = () => { if (!onlineManager.isOnline()) throw new Error(""); };
const EXISTING_REQUEST = "This invoice already has a refund request. Your details are kept. Its current status is shown below.";

/** Financial commands are never optimistic: only a fresh server history confirms the current result. */
export function CompanyInvoiceRefund({ companyId, company, invoice, meId }: { companyId: string; company: string | null; invoice: Invoice; meId: string }) {
  const client = useQueryClient();
  const accountClient = useAccountQueryClient();
  const options = {
    queryKey: [...COMPANY_REFUNDS_KEY, "invoice", invoice.id],
    queryFn: () => { requireOnline(); return readInvoiceRefunds(params => taskaApi.listRefunds(companyId, params), invoice.id, companyId); },
    // These local checks must reject offline, never pause and resume a financial submission later.
    networkMode: "always" as const,
    retry: false as const,
    staleTime: 0,
    refetchOnMount: "always" as const,
  };
  const history = useQuery(options);
  const accessRead = invoiceRefundsRead(invoice.id);
  useBillingAccessRead(companyId, accessRead, history);
  const [open, setOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState<FullRefundInput["reasonCode"] | "">("");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [inputError, setInputError] = useState<"length" | "control" | null>(null);
  const details = useRef<HTMLTextAreaElement>(null);
  const reasonSelect = useRef<HTMLSelectElement>(null);
  const [focusReason, setFocusReason] = useState(0);
  const [sent, setSent] = useState<Sent | null>(null);
  /** The logic's lock: a command was issued and its outcome is not settled. Set before the POST. */
  const [uncertain, setUncertain] = useState(false);
  /** What the reader is told: an answer was actually lost, or the history could not confirm one. */
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [posting, setPosting] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const operation = useRef<Operation | null>(null);
  const alive = useRef(true);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const result = useRef<HTMLElement>(null);
  const recovery = useRef<HTMLButtonElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  /** The history's «Try again» as pressed: it leaves with the failure it stood under. */
  const historyRetry = useRef<HTMLElement | null>(null);
  const lastFocused = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const track = (event: FocusEvent) => {
      const target = event.target;
      if (target === document.body) return;
      lastFocused.current = target instanceof HTMLElement && result.current?.contains(target) ? target : null;
    };
    document.addEventListener("focusin", track);
    return () => document.removeEventListener("focusin", track);
  }, []);
  useLayoutEffect(() => {
    if (status !== null && !open && focusLost()) notice.current?.focus();
  }, [status, open]);
  useLayoutEffect(() => {
    if (focusReason > 0 && focusLost()) reasonSelect.current?.focus();
  }, [focusReason]);
  const seq = useRef(0);
  const id = useId();
  const formId = `${id}-form`;
  const rows = history.data ?? [];
  const blocker = rows.find(blocksFullRefund);
  const unresolved = uncertain && lost;
  const sending = uncertain && !lost;
  useLayoutEffect(() => {
    const previous = lastFocused.current;
    if (!focusLost() || previous === null || previous.isConnected) return;
    // Restore only focus lost with our removed control. A reader who moved elsewhere keeps it.
    if (open) recovery.current?.focus();
    else if (blocker || previous === historyRetry.current) (notice.current ?? result.current)?.focus();
  });
  useLayoutEffect(() => {
    // A note that arrives above the buttons pushes them out of the dialog: the whole row comes back with its focus.
    const row = actions.current;
    if (open && row !== null && row.contains(document.activeElement)) row.scrollIntoView({ block: "nearest" });
  }, [open, failure?.seq, history.errorUpdatedAt, unresolved, sending, busy]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; operation.current = null; }; }, []);
  useEffect(() => onlineManager.subscribe(online => {
    const pending = operation.current;
    if (online || pending === null || pending.phase === "post") return;
    // Invalidate the continuation as well as releasing controls: a late read must never send a POST.
    operation.current = null;
    setBusy(false);
    setPosting(false);
    setPreparing(false);
    if (pending.unresolved) setLost(true);
    setFailure({ error: null, seq: ++seq.current, text: pending.unresolved
      ? "You are offline. The earlier request is still unconfirmed. Reconnect and check its status or retry the same request."
      : "You are offline. No new request was submitted. Reconnect and submit again when you are ready." });
  }), []);
  const denied = (error: unknown) => {
    if (refusalCode(error) !== "OWNER_REQUIRED") return false;
    denyBillingRead(accountClient ?? client, companyId, accessRead, error);
    return true;
  };

  const active = (pending: Operation) => alive.current && operation.current === pending;
  const begin = (phase: Operation["phase"], unresolved: boolean) => {
    if (operation.current !== null) return null;
    const pending: Operation = { phase, unresolved };
    operation.current = pending;
    setBusy(true);
    setPreparing(phase === "preflight");
    setFailure(null);
    return pending;
  };
  const release = (pending: Operation) => {
    if (!active(pending)) return;
    operation.current = null;
    setBusy(false);
    setPosting(false);
    setPreparing(false);
  };
  const fail = (error: unknown, text: string) => {
    if (!alive.current || isWorkspaceClosed(error)) return;
    setFailure({ error, text, seq: ++seq.current });
  };
  const freshHistory = async () => {
    requireOnline();
    await client.cancelQueries({ queryKey: options.queryKey, exact: true });
    return client.fetchQuery(options);
  };
  const finish = useCallback((text: string, keepDraft = false) => {
    if (!alive.current) return;
    setSent(null);
    setUncertain(false);
    setLost(false);
    if (!keepDraft) { setReason(""); setReasonCode(""); }
    setConfirmed(false);
    setFailure(null);
    setOpen(false);
    setStatus(text);
    void client.invalidateQueries({ queryKey: COMPANY_REFUNDS_KEY, exact: true });
  }, [client]);
  useEffect(() => {
    if (open && !busy && !uncertain && history.isSuccess && !history.isFetching && blocker) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a fresh server blocker ends the open confirmation, including background refetches.
      finish(EXISTING_REQUEST, true);
    }
  }, [open, busy, uncertain, history.isSuccess, history.isFetching, blocker, finish]);
  const found = (command: Sent, current: Refund) => {
    const different = current.reasonCode !== command.input.reasonCode || (command.receiptReason !== undefined && command.receiptReason !== command.input.reasonCode);
    finish(different
      ? "An existing refund request with a different reason was returned. Your new request was not confirmed; your details are kept. Its current status is shown below."
      : command.receiptId
        ? "A refund request exists for this invoice. This is not approval or confirmation that money has been returned. Its current status is shown below."
        : "A refund request was found for this invoice. This does not confirm approval or that money has been returned. Its current status is shown below.", true);
  };
  const reconcile = async (command: Sent, pending: Operation) => {
    pending.phase = "history";
    setPosting(false);
    try {
      const current = await freshHistory();
      if (!active(pending)) return;
      if (command.refusal) {
        const existing = current.find(blocksFullRefund);
        if (existing) { finish(EXISTING_REQUEST, true); return; }
        // The rejected command is over. Even unchanged input now needs a new consent and a new key.
        setSent(null); setUncertain(false); setLost(false); setConfirmed(false); setFailure(command.refusal); setFocusReason(value => value + 1);
        return;
      }
      const match = command.receiptId ? current.find(row => row.id === command.receiptId) : current.find(row => !command.prior.has(row.id) || blocksFullRefund(row));
      if (match) found(command, match);
      else {
        setLost(true);
        fail(command.postError ?? null, "No matching result has been confirmed. You can check again or retry the same request safely.");
      }
    } catch (error) {
      if (!active(pending) || denied(error)) return;
      setLost(true);
      fail(error, command.refusal
        ? "Your request was refused, but its history could not be checked. Check its status before starting a new request."
        : "The request status could not be checked. Retry the same request or check again.");
    }
  };
  const readForForm = async (restoreFocus = false) => {
    const pending = begin("history", uncertain);
    if (pending === null) return;
    try {
      const current = await freshHistory();
      if (active(pending) && !uncertain && current.some(blocksFullRefund)) finish(EXISTING_REQUEST, true);
      else if (active(pending) && restoreFocus) setFocusReason(value => value + 1);
    } catch (error) {
      if (active(pending) && !denied(error)) fail(error, "Refunds for this invoice could not be loaded. Try again before submitting.");
    } finally { release(pending); }
  };
  const check = async () => {
    if (sent === null) return;
    const pending = begin("history", true);
    if (pending === null) return;
    try { await reconcile(sent, pending); } finally { release(pending); }
  };
  const submit = async () => {
    if (operation.current !== null || sent?.refusal || (!uncertain && (history.isError || history.isFetching)) || !confirmed || reasonCode === "") return;
    const text = fullRefundReasonText(reason);
    const invalid = !text.trim() || text.length > 1000 ? "length" : hasControlCharacter(text) ? "control" : null;
    if (invalid !== null) { setInputError(invalid); details.current?.focus(); return; }
    const pending = begin("preflight", uncertain);
    if (pending === null) return;
    let command = sent;
    let issued = false;
    try {
      requireOnline();
      await client.cancelQueries({ queryKey: companyTenantKey(companyId), exact: true });
      if (!active(pending)) return;
      const tenant = await client.fetchQuery({ ...companyTenantOptions(companyId), networkMode: "always", staleTime: 0, retry: false });
      if (!active(pending)) return;
      requireOnline();
      if (tenant.id !== companyId || tenant.ownerId !== meId) { denyBillingAccess(accountClient ?? client, companyId, accessRead, null); return; }
      if (!uncertain) {
        const current = await freshHistory();
        if (!active(pending)) return;
        if (current.some(blocksFullRefund)) { finish(EXISTING_REQUEST, true); return; }
        const input: FullRefundInput = { invoiceId: invoice.id, reasonCode, reason: text };
        command = { input, key: crypto.randomUUID(), prior: new Set(current.map(row => row.id)) };
        setSent(command);
      }
      if (!active(pending) || command === null) return;
      requireOnline();
      setUncertain(true);
      pending.phase = "post"; pending.unresolved = true;
      setPosting(true);
      setPreparing(false);
      issued = true;
      const receipt = await taskaApi.requestFullSubscriptionRefund(companyId, command.input, command.key);
      if (!active(pending)) return;
      command = { ...command, postError: undefined, receiptId: receipt.id, receiptReason: receipt.reasonCode };
      setSent(command);
      await reconcile(command, pending);
    } catch (error) {
      if (!active(pending)) return;
      if (isWorkspaceClosed(error)) { if (issued) setLost(true); return; }
      if (denied(error)) return;
      setPosting(false);
      if (issued && command !== null && !unansweredRefund(error, uncertain)) {
        const code = refusalCode(error);
        const refusal = { error, seq: ++seq.current, text: code === "INVALID_STATE"
          ? "A full refund is not available for this invoice. Your request was refused. Your details are kept; confirm again to start a new request."
          : code === "IDEMPOTENCY_CONFLICT"
            ? "Your request was refused, and this invoice has no active refund request. Your details are kept; confirm again and submit to send a new one."
            : "Your request was refused. Your details are kept; review them and confirm again to start a new request." };
        command = { ...command, refusal };
        setSent(command);
        setUncertain(true);
        await reconcile(command, pending);
      } else if (command !== null && (issued || uncertain)) {
        if (issued) command = { ...command, postError: error };
        setSent(command);
        setUncertain(true);
        setLost(true);
        fail(error, "The result could not be confirmed. The request may have been received. Check its status or retry the same request.");
        await reconcile(command, pending);
      } else fail(error, "Access and existing refund requests could not be checked. No new request was submitted. Your details are kept; try again.");
    } finally { release(pending); }
  };
  const locked = uncertain || preparing || posting;
  const close = () => {
    if (operation.current?.phase === "post") return;
    operation.current = null;
    setBusy(false); setPosting(false); setPreparing(false); setOpen(false);
    // Closed after the POST, before its check ended: the same command waits behind «Continue refund request».
    if (uncertain) setLost(true);
    else setConfirmed(false);
  };
  return <section className="company-invoice-refund" aria-label="Subscription refund" ref={result} tabIndex={-1}>
    {/* Offered once the history is known: a button that a late answer takes away is a false promise. */}
    {uncertain || (history.data !== undefined && !blocker) ? <button className="secondary-button compact-button" type="button" onClick={() => {
      setOpen(true); setStatus(null); if (!uncertain) void readForForm();
    }}>{unresolved ? "Continue refund request" : "Request full refund"}</button> : null}
    {status !== null ? <p className="company-refund-notice" ref={notice} tabIndex={-1} role="status">{status}</p> : null}
    {history.isError && !open ? <div className="company-plan-failure">
      <ErrorNote requestId={apiErrorFacts(history.error).requestId}>Refunds for this invoice could not be loaded.</ErrorNote>
      <button aria-disabled={history.isFetching || undefined} className="secondary-button compact-button company-plan-retry" type="button" onClick={event => { if (!history.isFetching) { historyRetry.current = event.currentTarget; void history.refetch(); } }}>Try again</button>
    </div> : null}
    <RefundsGroup refunds={listedRefunds(rows)} />
    {rows.length ? <Link className="admin-note-link" to="/company/billing" state={{ focusHeading: true }}>See all refunds</Link> : null}
    {open ? <Modal title="Request full refund" onClose={close} busy={posting} describedBy={`${id}-context`}>
      <form className="company-refund-form" id={formId} onSubmit={event => { event.preventDefault(); void submit(); }}>
        <p className="company-refund-context" id={`${id}-context`}>{company ?? "This company"} · {invoiceTitle(invoice)}{invoice.total ? ` · ${formatInvoiceMoney(invoice.total)}` : ""}. The server determines the full refundable amount. This requests a review; it does not approve or send money.</p>
        <p className="company-refund-context">A confirmed full refund withdraws the whole subscription period paid for by this invoice, including any unused time. If this period is the current one, automatic payments turn off and need new consent to restart. Money goes back to its original source; bank crediting time is not guaranteed.</p>
        <div className="field"><label htmlFor={`${id}-reason`}>Reason</label><select ref={reasonSelect} id={`${id}-reason`} required value={reasonCode} disabled={locked} onChange={event => { setReasonCode(event.target.value as FullRefundInput["reasonCode"] | ""); setSent(null); }}>
          <option value="" disabled>Choose a reason</option>{FULL_REFUND_REASONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select></div>
        <div className="field"><label htmlFor={`${id}-details`}>Details</label><textarea ref={details} aria-invalid={inputError !== null || undefined} id={`${id}-details`} value={reason} onChange={event => { setReason(event.target.value); setSent(null); setInputError(null); }} maxLength={1000} required readOnly={locked} data-unsaved-text={reason !== "" || undefined} rows={4} aria-describedby={`${id}-limit`} />
          <p className="admin-field-hint" id={`${id}-limit`} role={inputError !== null ? "alert" : undefined}>{inputError === "control" ? "This text has a hidden character that can’t be sent, usually from pasted text. Delete it or type the text again. " : inputError === "length" ? "Enter 1–1000 nonblank characters. " : "1–1000 characters. "}Do not include bank details or payment credentials.</p></div>
        <label className="company-refund-consent"><input type="checkbox" checked={confirmed} disabled={locked} required onChange={event => setConfirmed(event.target.checked)} />I understand that a confirmed full refund withdraws the whole subscription period paid for by this invoice.</label>
        {unresolved ? <p className="company-refund-context" role="status">{sent?.refusal
          ? "These details stay locked until the status of your request is checked."
          : "The earlier result is unresolved. These details stay locked until its status is checked; any permitted retry sends the same request."}</p>
          : sending ? <p className="company-refund-context" role="status">Sending your refund request…</p>
          : history.isFetching ? <p role="status" className="company-refund-context">Checking existing refund requests…</p> : null}
        {history.isError ? <div className="company-plan-failure">
          <ErrorNote live="alert" requestId={apiErrorFacts(history.error).requestId}>Refunds for this invoice could not be loaded.</ErrorNote>
          <button type="button" className="secondary-button compact-button company-plan-retry" aria-disabled={busy || undefined} onClick={() => { if (uncertain) void check(); else void readForForm(true); }}>Try again</button>
        </div> : null}
        {failure !== null && (!history.isError || failure.error !== history.error) ? <ErrorNote key={failure.seq} live="alert" requestId={apiErrorFacts(failure.error).requestId} serverWords={apiErrorFacts(failure.error).status !== null ? apiErrorFacts(failure.error).message : null}>{failure.text}</ErrorNote> : null}
        <div className="company-refund-buttons" ref={actions}>
          <button type="button" className="secondary-button" aria-disabled={posting || undefined} onClick={close}>Cancel</button>
          {unresolved ? <button ref={recovery} className="secondary-button" type="button" aria-disabled={busy || undefined} onClick={() => void check()}>Check request status</button> : null}
          {!(unresolved && sent?.refusal) ? <button type="submit" className="primary-button" aria-disabled={busy || (!uncertain && (history.isError || history.isFetching)) || undefined} onClick={event => { if (busy || (!uncertain && (history.isError || history.isFetching))) event.preventDefault(); }}>{unresolved ? "Retry same request" : "Submit refund request"}</button> : null}
        </div>
      </form>
    </Modal> : null}
  </section>;
}
