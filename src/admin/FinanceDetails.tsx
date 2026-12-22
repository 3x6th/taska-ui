import { useEffect, useRef, useState } from "react";
import { Modal } from "../components/Modal";
import { apiErrorFacts, refusalViolations } from "../api/errors";
import type { FinancePayment } from "../api/adminFinance";
import { RequestId } from "../components/RequestId";
import { formatMoney } from "../lib/plans";
import { assigneeRefusal, financeStateText } from "./finance";
const FACTS = ["id", "tenantId", "invoiceId", "paymentId", "paymentFactId", "periodId", "refundId", "replacementInvoiceId", "source", "sourceMethod", "providerAccountId", "payerRef", "state", "kind", "purpose", "version", "number", "issuedAt", "dueAt", "periodStartsAt", "periodEndsAt", "reason", "reasonCode", "occurredPrecision", "occurredAt", "occurredNotBefore", "occurredBefore", "observedAt", "reconciliationTargetAt", "confirmedBy", "confirmedAt", "requestedBy", "requestedAt", "decidedAt", "submittedAt", "resolvedAt", "openedAt", "evidenceCompletedAt", "decisionDueAt", "sendDueAt", "startsAt", "endsAt", "finalOutcome", "confirmedMoneyFactId", "evidenceId", "sourceFactId", "verifiedBy", "verifiedAt"];
const label = (v: string) => v.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase());
export function FinanceFacts({ value, unmatched = false }: {
  value: object;
  unmatched?: boolean;
}) {
  const row = value as Record<string, unknown>;
  return <dl className="finance-facts">
    {[...FACTS, ...(unmatched ? ["evidenceReference", "evidenceDigest", "assignedTenantId"] : [])].filter(k => row[k] !== undefined && row[k] !== null).map(k => <div key={k}>
      <dt>{label(k)}</dt>
      <dd>{["state", "kind", "purpose", "occurredPrecision", "finalOutcome"].includes(k) ? financeStateText(String(row[k])) : String(row[k])}</dd>
    </div>)}
    {["amount", "total", "allocated", "remaining", "unallocated", "matchedUnallocated", "chargebackAmount"].filter(k => row[k]).map(k => <div key={k}>
      <dt>{label(k)}</dt>
      <dd>{formatMoney(row[k] as FinancePayment["amount"])}</dd>
    </div>)}
    {Array.isArray(row.paymentIds) ? <div>
      <dt>Payment IDs</dt>
      <dd>{row.paymentIds.join(", ")}</dd>
    </div> : null}
  </dl>;
}
export function FinanceError({ error, onRetry, omitViolationFields = [] }: {
  error: unknown;
  onRetry?: () => void;
  omitViolationFields?: readonly string[];
}) {
  const facts = apiErrorFacts(error);
  const violations = refusalViolations(error);
  const summary = violations.filter(v => !omitViolationFields.includes(v.field));
  return <div className="admin-note finance-error" role="alert">
    <p>{assigneeRefusal(error) ? "The server refused this command: another administrator has claimed this excess return, and only they can continue it." : facts.status === 401 || facts.status === 403 ? "The server refused financial access. This action requires a fully signed-in platform administrator." : violations.length ? "The server reported validation errors." : "This financial request could not be completed. Check the record before deciding again."}</p>
    {facts.message && !violations.length ? <p>{facts.message}</p> : null}
    {summary.length ? <ul>{summary.map((v, i) =>
      <li key={i}>{label(v.field)}: {v.message}</li>)}
    </ul> : null}
    {facts.code ? <p>{facts.code}</p> : null}
    {facts.requestId ? <RequestId value={facts.requestId} /> : null}
    {onRetry ? <button
      className="secondary-button"
      onClick={onRetry}
      type="button">Try again</button> : null}
  </div>;
}
export function FinanceDiscardDialog({ onClose, onDiscard }: {
  onClose: () => void;
  onDiscard: () => void;
}) {
  const [checked, setChecked] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancel.current?.focus(); }, []);
  return <Modal
    className="finance-command-dialog"
    title="Discard the original replay?"
    onClose={onClose}
    footer={<>
      <button
        className="secondary-button"
        onClick={onClose}
        ref={cancel}
        type="button">Cancel</button>
      <button
        className="primary-button"
        disabled={!checked}
        onClick={onDiscard}
        type="button">Discard replay</button>
    </>}>
    <div className="finance-form">
      <p>The original command may already have taken effect. Discarding only forgets this tab’s retry request. It does not undo a payment, period or refund. Check the current server record before making another decision.</p>
      <label className="finance-confirm">
        <input
          checked={checked}
          onChange={e => setChecked(e.target.checked)}
          type="checkbox" />I checked the server record and understand the original command may already have taken effect.</label>
    </div>
  </Modal>;
}
