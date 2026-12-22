import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { apiErrorFacts, refusalViolations, type FieldViolation } from "../api/errors";
import type { TaskaApi } from "../api/TaskaApi";
import { financeUuid } from "../api/adminFinance";
import type {
  FinanceAction,
  FinanceCommand,
  FinanceDispute,
  FinanceInvoice,
  FinancePayment,
  FinanceRefund,
  FinanceResult,
} from "../api/adminFinance";
import { newIdempotencyKey } from "../api/tenantCreation";
import { ErrorNote } from "../components/ErrorNote";
import { Modal } from "../components/Modal";
import { brand } from "../lib/brand";
import { formatMoney } from "../lib/plans";
import type { FinanceIntent, FinanceSelection } from "./AdminFinanceSection";
import { FinanceError, FinanceFacts } from "./FinanceDetails";
import { financeActionLabel, financeCommandProblem, financeFailure, financeIdentifierProblem, financeStateText, refundSubmission } from "./finance";
interface Props {
  api: TaskaApi;
  actor: string;
  action: FinanceAction;
  selection?: FinanceSelection;
  invoice: FinanceInvoice | null;
  tenantId: string;
  companyName: string;
  initialIntent: FinanceIntent | null;
  onIntent: (intent: FinanceIntent | null) => void;
  onAccepted: (answer: FinanceResult, command: FinanceCommand) => void;
  isCurrent: () => boolean;
  onClose: () => void;
  onDenied: (error?: unknown) => void;
  onRefresh: () => void;
}
const commonLabels: Record<string, string> = {
  bankReference: "Bank reference", amountMinor: "Amount in EUR minor units", providerAccountId: "Provider account ID",
  payerRef: "Verified payer reference", invoiceId: "Invoice UUID", evidenceReference: "Verified evidence reference",
  evidenceDigest: "Evidence digest (SHA-256)", evidenceRef: "Verified evidence reference", digest: "Evidence digest (SHA-256)",
  occurredAt: "Verified exact time (ISO with timezone)", occurredNotBefore: "Interval start (inclusive, ISO with timezone)",
  occurredBefore: "Interval end (exclusive, ISO with timezone)", externalReference: "Verified external reference",
  confirmedAt: "Confirmed money movement time (ISO with timezone)", confirmedMoneyFactId: "Previously verified money fact UUID", reason: "Reason",
  evidenceId: "Verified refinement UUID (optional)", expectedInvoiceId: "Verified invoice UUID",
  decision: "Decision", outcome: "Final outcome",
};
export function FinanceCommandDialog(p: Props) {
  const row = p.selection?.row;
  const refund = p.selection?.kind === "refunds" ? row as FinanceRefund : null;
  const payment = p.selection?.kind === "receipts" ? row as FinancePayment : null;
  const [recordInvoice, setRecordInvoice] = useState<FinanceInvoice | null>(null);
  const [checkingInvoice, setCheckingInvoice] = useState(false);
  const recordRound = useRef(0);
  const [values, setValues] = useState<Record<string, string>>(() => ({
    invoiceId: "", occurredPrecision: "EXACT", decision: "APPROVE", outcome: "WON",
    reason: "", providerAccountId: "", payerRef: payment?.payerRef ?? "",
  }));
  const [review, setReview] = useState<FinanceIntent | null>(p.initialIntent);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // An object, so the same sentence again is a new answer and scrolls into view again.
  const [problem, setProblem] = useState<{ text: string } | null>(null);
  const [identifierProblem, setIdentifierProblem] = useState<FieldViolation | null>(null);
  const [stopped, setStopped] = useState(false);
  const mounted = useRef(true);
  const sending = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const errorId = useId();
  const violations = useMemo(() => identifierProblem ? [identifierProblem] : refusalViolations(error), [identifierProblem, error]);
  const sourceMethod = refund ? refund.sourceMethod : review?.sourceMethod;
  const actionLabel = financeActionLabel(p.action, sourceMethod);
  const recordsSubmission = p.action !== "submit" || sourceMethod === "WIRE";
  const labelOf = (key: string) => p.action === "outcome" && key === "externalReference" ? "Provider’s dispute ID"
    : p.action === "outcome" && key === "evidenceReference" ? "Verified provider event ID"
    : key === "externalReference" && !recordsSubmission ? "Reference for this operation" : commonLabels[key] ?? key;
  const fieldKey = (name: string) => name === "amount" || name === "amount.amountMinor" ? "amountMinor" : name;
  const fieldViolations = (key: string) => violations.filter(v => fieldKey(v.field) === key);
  const minorUnits = /^[1-9][0-9]{0,18}$/.test(values.amountMinor ?? "") ? formatMoney({ amountMinor: values.amountMinor, currency: "EUR", exponent: 2 }) : null;
  const hintOf = (key: string): string | null => {
    if (key === "amountMinor")
      return minorUnits ? `= ${minorUnits}` : null;
    if (p.action === "submit" && sourceMethod === "PSP" && key === "externalReference")
      return "The server requires a reference here but does not use it as the provider’s refund ID. Enter your own reference for this operation.";
    if (p.action === "outcome" && key === "externalReference")
      return `The dispute’s ID at the payment provider, not a ${brand().name} ID.`;
    if (p.action === "outcome" && key === "evidenceReference")
      return "The ID of the provider event that reported this outcome and that the server has already verified.";
    return null;
  };
  const fieldProps = (key: string) => ({
    "aria-invalid": fieldViolations(key).length ? true : undefined,
    "aria-describedby": [fieldViolations(key).length ? `${errorId}-${key}` : "", hintOf(key) ? `${errorId}-${key}-hint` : ""].filter(Boolean).join(" ") || undefined,
  });
  // Only errors actually rendered beside a field are omitted from the summary.
  const inlineErrorFields = new Set<string>();
  const fieldError = (key: string) => {
    const errors = fieldViolations(key);
    errors.forEach(v => inlineErrorFields.add(v.field));
    return errors.length ? <p className="field-error" id={`${errorId}-${key}`}>
      {errors.map((v, i) => <span key={i}>{v.message}{i + 1 < errors.length ? " " : ""}</span>)}
    </p> : null;
  };
  const focusAfterCommit = useRef<"cancel" | "review" | "invalid" | null>(p.initialIntent ? "cancel" : null);
  const current = () => mounted.current && p.isCurrent() && p.api.currentAccountId() === p.actor;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useLayoutEffect(() => {
    const target = focusAfterCommit.current;
    focusAfterCommit.current = null;
    // A new confirmation is read from its summary, wherever the form was scrolled.
    if (target === "cancel" && !error && !problem && form.current?.parentElement) form.current.parentElement.scrollTop = 0;
    if (target === "cancel") cancel.current?.focus();
    if (target === "review") reviewButton.current?.focus();
    if (target === "invalid") {
      const input = violations.map(v => document.getElementById(`finance-${fieldKey(v.field)}`))
        .find((element): element is HTMLInputElement | HTMLSelectElement =>
          (element instanceof HTMLInputElement || element instanceof HTMLSelectElement) &&
          !element.disabled && form.current?.contains(element) === true);
      (input ?? title.current)?.focus();
      if (input) return;
    }
    if (error || problem) notice.current?.scrollIntoView({ block: "nearest" });
  }, [review, error, problem, violations]);
  const set = (key: string, value: string) => {
    if (key === "invoiceId") {
      recordRound.current += 1;
      setRecordInvoice(null);
      setCheckingInvoice(false);
    }
    setValues(old => ({ ...old, [key]: value }));
  };
  async function verifyRecordInvoice() {
    if (!p.tenantId || !financeUuid(values.invoiceId) || checkingInvoice || !current())
      return;
    const round = ++recordRound.current;
    setCheckingInvoice(true);
    setRecordInvoice(null);
    setError(null);
    setProblem(null);
    try {
      const checked = await p.api.getAdminFinanceInvoice(p.tenantId, values.invoiceId);
      if (current() && recordRound.current === round)
        setRecordInvoice(checked);
    }
    catch (e) {
      if (current() && recordRound.current === round) {
        setError(e);
        if (financeFailure(e, false) === "denied")
          p.onDenied(e);
      }
    }
    finally {
      if (current() && recordRound.current === round)
        setCheckingInvoice(false);
    }
  }
  const field = (key: string, optional = false) => <div className="field" key={key}>
    <label htmlFor={`finance-${key}`}>{labelOf(key)}</label>
    <input
      {...fieldProps(key)}
      autoComplete="off"
      id={`finance-${key}`}
      maxLength={key === "reason" ? 1000 : key === "evidenceReference" || key === "evidenceRef" ? 300 : 200}
      onChange={e => set(key, e.target.value)}
      required={!optional}
      value={values[key] ?? ""} />{hintOf(key) ? <p className="finance-hint" id={`${errorId}-${key}-hint`}>{hintOf(key)}</p> : null}{fieldError(key)}
  </div>;
  const select = (key: string, caption: string, options: string[]) => <div className="field">
    <label htmlFor={`finance-${key}`}>{caption}</label>
    <select
      {...fieldProps(key)}
      id={`finance-${key}`}
      onChange={e => {
        set(key, e.target.value);
        if (key === "decision") {
          set("evidenceReference", "");
          set("reason", "");
        }
      }}
      value={values[key] ?? options[0]}>{options.map(x => <option key={x} value={x}>{financeStateText(x)}</option>)}</select>{fieldError(key)}
  </div>;
  function makeCommand(): FinanceCommand {
    const value = (key: string) => values[key] ?? "";
    let body: Record<string, unknown> = { confirmed: true };
    switch (p.action) {
      case "record":
      case "recordUnmatched": {
        body = {
          bankReference: value("bankReference"), amount: { amountMinor: value("amountMinor"), currency: "EUR", exponent: 2 }, providerAccountId: value("providerAccountId"), evidenceReference: value("evidenceReference"), occurredPrecision: value("occurredPrecision"),
          ...(value("occurredPrecision") === "DAY" ? { occurredNotBefore: value("occurredNotBefore"), occurredBefore: value("occurredBefore") } : { occurredAt: value("occurredAt") }),
          ...(value("payerRef") ? { payerRef: value("payerRef") } : {}),
          ...(p.action === "record" && value("invoiceId") ? { invoiceId: value("invoiceId") } : {}),
          ...(p.action === "recordUnmatched" ? { evidenceDigest: value("evidenceDigest") } : {}),
        };
        break;
      }
      case "assign":
        body = { confirmed: true, invoiceId: p.invoice?.id, payerRef: value("payerRef"), evidenceReference: value("evidenceReference"), evidenceDigest: value("evidenceDigest") };
        break;
      case "refine":
        body = { confirmed: true, evidenceRef: value("evidenceRef"), digest: value("digest"), payerRef: value("payerRef"), occurredPrecision: "EXACT", occurredAt: value("occurredAt") };
        break;
      case "reconcile":
        body = { confirmed: true, evidenceReference: value("evidenceReference"), expectedInvoiceId: p.invoice?.id, ...(value("evidenceId") ? { evidenceId: value("evidenceId") } : {}) };
        break;
      case "excess":
        body = { confirmed: true, paymentFactId: row?.id, reasonCode: "EXCESS" };
        break;
      case "decision":
        body = { confirmed: true, decision: value("decision"), reason: value("reason"), ...(value("evidenceReference") ? { evidenceReference: value("evidenceReference") } : {}) };
        break;
      case "submit":
      case "confirm":
        body = { confirmed: true, externalReference: value("externalReference"), evidenceReference: value("evidenceReference"), ...(p.action === "confirm" ? { confirmedAt: value("confirmedAt") } : {}) };
        break;
      case "outcome":
        body = { confirmed: true, outcome: value("outcome"), externalReference: value("externalReference"), evidenceReference: value("evidenceReference"), ...(value("outcome").startsWith("LOST") ? { confirmedMoneyFactId: value("confirmedMoneyFactId") } : {}) };
        break;
    }
    return {
      action: p.action, actorId: p.actor, key: newIdempotencyKey(), ...(row ? { id: row.id } : {}),
      ...(p.tenantId ? { tenantId: p.tenantId } : {}), ...(row && "version" in row ? { version: row.version } : {}), body,
    } as FinanceCommand;
  }
  function prepare() {
    if (!current())
      return;
    setError(null);
    setProblem(null);
    const command = makeCommand();
    const identifier = financeIdentifierProblem(command);
    setIdentifierProblem(identifier ? { ...identifier, code: "INVALID" } : null);
    if (identifier) {
      focusAfterCommit.current = "invalid";
      return;
    }
    if (!recordsSubmission && !values.externalReference) {
      setProblem({ text: "Enter a reference for this operation." });
      return;
    }
    const issue = financeCommandProblem(command);
    if (issue) {
      setProblem({ text: issue });
      return;
    }
    if (p.action === "decision" && refund) {
      if (refund.kind === "UNALLOCATED_RETURN" && values.decision === "REJECT" && !["PAYER_NOT_VERIFIED", "DUPLICATE_REQUEST", "INVALID_BANK_DETAILS", "LEGAL_HOLD"].includes(values.reason)) {
        setProblem({ text: "Use exactly one verified rejection code as the reason: PAYER_NOT_VERIFIED, DUPLICATE_REQUEST, INVALID_BANK_DETAILS or LEGAL_HOLD." });
        return;
      }
      if (refund.kind === "SUBSCRIPTION_FULL" && refund.sourceMethod === "WIRE" && !refund.evidenceCompletedAt && values.decision !== "REJECT" && !values.evidenceReference) {
        setProblem({ text: "Enter the verified reference for complete bank details." });
        return;
      }
    }
    if (p.action === "record" && values.invoiceId && (!recordInvoice || recordInvoice.id !== values.invoiceId || recordInvoice.tenantId !== p.tenantId)) {
      setProblem({ text: "Verify the invoice for the selected company before reviewing this receipt." });
      return;
    }
    const checked = p.action === "record" ? recordInvoice : ["assign", "reconcile", "excess"].includes(p.action) ? p.invoice : null;
    const amount = p.action === "excess" && payment ? formatMoney(payment.unallocated)
      : ["record", "recordUnmatched"].includes(p.action) ? minorUnits ?? ""
        : row && "amount" in row ? formatMoney(row.amount) : "No new money fact";
    focusAfterCommit.current = "cancel";
    setReview({
      command: structuredClone(command), ...(refund ? { sourceMethod: refund.sourceMethod } : {}), summary: `${actionLabel} · ${checked || (row && p.selection?.kind !== "receipts" && p.selection?.kind !== "unmatched") ? p.companyName : "Company linkage unverified"} · ${amount}`, unknown: false,
      ...(checked ? { invoice: { id: checked.id, tenantId: checked.tenantId, number: checked.number, total: checked.total, dueAt: checked.dueAt } } : {}),
    });
    setConfirmed(false);
  }
  async function send() {
    if (!review || !confirmed || sending.current || !current() || stopped)
      return;
    if (review.command.tenantId && review.command.tenantId !== p.tenantId) {
      setError(null);
      setProblem({ text: "Choose the original company before retrying this command." });
      return;
    }
    sending.current = true;
    setBusy(true);
    setError(null);
    setProblem(null);
    p.onIntent({ ...review, unknown: true });
    try {
      const answer = await p.api.executeAdminFinance(review.command);
      if (current())
        p.onAccepted(answer, review.command);
    }
    catch (e) {
      if (!current())
        return;
      const kind = financeFailure(e, review.unknown);
      setError(e);
      if (kind === "denied") {
        if (!review.unknown)
          p.onIntent(null);
        p.onDenied(e);
        return;
      }
      if (kind === "unknown") {
        const unresolved = { ...review, unknown: true };
        focusAfterCommit.current = "cancel";
        setReview(unresolved);
        setProblem({ text: "No confirmed answer arrived. The command may already have taken effect: retry only this same request, or check the server record." });
        p.onIntent(unresolved);
        p.onRefresh();
      }
      else if (kind === "rejected" && apiErrorFacts(e).status === 400 && refusalViolations(e).length > 0) {
        // A definite validation refusal is editable. An earlier unknown result
        // never takes this branch: its original request remains immutable.
        p.onIntent(null);
        focusAfterCommit.current = "invalid";
        setReview(null);
        setConfirmed(false);
        setStopped(false);
      }
      else {
        p.onIntent(null);
        focusAfterCommit.current = "cancel";
        setStopped(true);
        p.onRefresh();
        setProblem({ text: kind === "conflict" ? "The version changed. Close this confirmation, reload the record and review a new decision." : "The server refused this command. No success is claimed. Close and check the record before starting a new action." });
      }
    }
    finally {
      sending.current = false;
      if (current())
        setBusy(false);
    }
  }
  const needsEvidence = refund?.kind === "SUBSCRIPTION_FULL" && refund.sourceMethod === "WIRE" && !refund.evidenceCompletedAt && values.decision !== "REJECT";
  return <Modal
    busy={busy}
    className="finance-command-dialog"
    onClose={() => {
      if (!sending.current)
        p.onClose();
    }}
    title={review ? `Confirm · ${actionLabel}` : actionLabel}
    titleRef={title}
    focusableBody={review !== null}
    footer={<>
      {review ? <label className="finance-confirm finance-footer-confirm">
        <input
          checked={confirmed}
          onChange={e => setConfirmed(e.target.checked)}
          type="checkbox" />I verified the facts and explicitly confirm this action.</label> : null}
      <button
        className="secondary-button"
        disabled={busy}
        onClick={p.onClose}
        ref={cancel}
        type="button">Cancel</button>
      {review ? <>
        <button
          className="secondary-button"
          disabled={busy || review.unknown || stopped}
          onClick={() => {
            focusAfterCommit.current = "review";
            setReview(null);
            setConfirmed(false);
          }}
          type="button">Back</button>
        <button
          aria-disabled={busy || undefined}
          className="primary-button"
          disabled={!confirmed || stopped}
          onClick={() => void send()}
          type="button">{review.unknown ? "Retry same request" : actionLabel}</button>
      </> : <button
        className="primary-button"
        onClick={prepare}
        ref={reviewButton}
        type="button">Review action</button>}
    </>}>
    <div className={`finance-form${review ? " finance-review" : ""}`} ref={form}>
      {review ? <>
        <p>{review.summary}</p>
        <p>{p.action === "assign" ? "This assigns a receipt to an invoice. It does not activate the company or confirm payment." : p.action === "submit" ? refundSubmission(sourceMethod).consequence : p.action === "confirm" ? "Confirm only a verified external money movement, not an administrative approval." : p.action === "decision" ? "This records an administrative decision, separate from sending and confirming money." : p.action === "outcome" ? "The server applies the final outcome. A partial loss revokes the whole linked period without a proportional remainder or an additional refund." : p.action === "excess" ? "Reserve the entire eligible excess. This does not revoke the paid period or confirm a payout." : "Only the server response establishes the result. No money or coverage is confirmed before it answers."}</p>
        {p.action === "reconcile" ? <p>If this receipt is already waiting for a top-up and the invoice deadline has passed, the server reserves the whole unallocated amount for return. First check that no top-up arrived in time.</p> : null}
        {review.unknown ? <p role="status">The response was lost. This command may already have taken effect. Retry uses exactly the same account, target, version, body and key. Do not start another financial action. Keep this tab open: reloading loses the original request, so check the server record before any new action.</p> : null}
        <dl className="finance-facts finance-review-ids">
          <div>
            <dt>Account UUID</dt>
            <dd>{review.command.actorId}</dd>
          </div>
          {review.command.tenantId ? <div>
            <dt>Company UUID</dt>
            <dd>{review.command.tenantId}</dd>
          </div> : null}
          <div>
            <dt>Operation UUID</dt>
            <dd>{review.command.key}</dd>
          </div>{review.command.id ? <div>
            <dt>Record UUID</dt>
            <dd>{review.command.id}</dd>
          </div> : null}</dl>
        {review.command.version ? <p>Expected version: {review.command.version}.</p> : null}
        {review.invoice ? <p>Verified invoice {review.invoice.number} · {review.invoice.id}. Total {formatMoney(review.invoice.total)}. Due {review.invoice.dueAt}.{review.command.action === "reconcile" ? " The server may record a partial payment without granting coverage." : ""}</p> : null}
        <FinanceFacts value={review.command.body} />
        {Object.entries(review.command.body).filter(([k]) => ["evidenceReference", "externalReference", "evidenceRef", "digest", "evidenceDigest", "reason", "decision", "outcome", "bankReference", "providerAccountId", "payerRef",].includes(k)).map(([k, v]) => <p key={k}>
          <strong>{labelOf(k)}:</strong> <span>{["decision", "outcome"].includes(k) ? financeStateText(String(v)) : String(v)}</span>
        </p>)}
      </> : <>
        <p>{p.companyName || "Company linkage unverified"}{row ? ` · ${row.id}` : ""}</p>
        {p.action === "record" || p.action === "recordUnmatched" ? <>
          {field("bankReference")}{field("amountMinor")}{field("providerAccountId")}{field("payerRef", p.action === "recordUnmatched")}
          {p.action === "record" ? <>{field("invoiceId", true)}<button
            className="secondary-button"
            disabled={!p.tenantId || !financeUuid(values.invoiceId) || checkingInvoice}
            onClick={() => void verifyRecordInvoice()}
            type="button">Verify invoice for receipt</button>{recordInvoice ? <p>Verified invoice {recordInvoice.number} · {recordInvoice.id} · {p.companyName}</p> : <p>Leave invoice UUID empty to record an unlinked receipt. A selected row is never reused.</p>}</> : field("evidenceDigest")}
          {field("evidenceReference")}{select("occurredPrecision", "Time precision", ["EXACT", "DAY"])}
          {values.occurredPrecision === "DAY" ? <>{field("occurredNotBefore")}{field("occurredBefore")}<p>Use the verified interval, never an invented midnight timestamp.</p>
          </> : field("occurredAt")}
        </> : null}
        {p.action === "assign" ? <>
          <p>Verified invoice: {p.invoice?.number} · {p.invoice?.id}</p>{field("payerRef")}{field("evidenceReference")}{field("evidenceDigest")}</> : null}
        {p.action === "refine" ? <>{field("evidenceRef")}{field("digest")}{field("payerRef")}{field("occurredAt")}<p>The original DAY interval stays unchanged. Exact time must be inside it, including its start and excluding its end.</p>
        </> : null}
        {p.action === "reconcile" ? <>
          <p>Verified invoice: {p.invoice?.number} · {p.invoice?.id}</p>{field("evidenceReference")}{field("evidenceId", true)}<p>Enter the original checked evidence, or its verified refinement UUID. The banking reference is not a substitute. DAY requires a verified EXACT refinement before classification.</p>
        </> : null}
        {p.action === "decision" ? <>{select("decision", "Decision", ["APPROVE", "REJECT", ...(refund?.kind === "SUBSCRIPTION_FULL" && refund.sourceMethod === "WIRE" && !refund.evidenceCompletedAt ? ["EVIDENCE_COMPLETE"] : [])])}{field("reason")}{needsEvidence ? field("evidenceReference") : null}{refund?.kind === "UNALLOCATED_RETURN" && values.decision === "REJECT" ? <p>Use exactly one rejection code as the reason: PAYER_NOT_VERIFIED, DUPLICATE_REQUEST, INVALID_BANK_DETAILS or LEGAL_HOLD.</p> : null}</> : null}
        {p.action === "submit" || p.action === "confirm" || p.action === "outcome" ? <>{field("externalReference")}{field("evidenceReference")}</> : null}
        {p.action === "confirm" ? <>{field("confirmedAt")}<p>Use the verified timestamp between submittedAt ({refund?.submittedAt ?? "not supplied"}) and now. {refund?.sourceMethod === "PSP" ? "The external reference is the payment provider’s refund ID, not the reference entered when the refund was sent." : "A WIRE external reference must match the original submission."}</p>
        </> : null}
        {p.action === "outcome" ? <>{select("outcome", "Final outcome", ["WON", "WITHDRAWN_CONFIRMED", "LOST_FULL_REFUND", ...((row as FinanceDispute)?.state === "NEEDS_REVIEW" ? ["LOST_PARTIAL_COVERAGE_REVOKED"] : [])])}{values.outcome.startsWith("LOST") ? field("confirmedMoneyFactId") : null}</> : null}
        {p.action === "excess" ? <p>The entire eligible unallocated excess is requested. There is no amount input.</p> : null}
      </>}
      {error || problem ? <div className="finance-notice" ref={notice}>
        {error ? <FinanceError error={error} omitViolationFields={[...inlineErrorFields]} sentence={problem?.text} />
          : <ErrorNote live="alert">{problem?.text}</ErrorNote>}
      </div> : null}
    </div>
  </Modal>;
}
