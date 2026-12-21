import { apiErrorFacts, refusalCode } from "../api/errors";
import { financeVersion, type FinanceAction, type FinanceDispute, type FinancePayment, type FinanceRefund } from "../api/adminFinance";
export const financeOutcomes: Record<string, string> = {
  PARTIAL_WAITING: "Partial payment recorded. Waiting for the remaining amount before the invoice deadline. Matched money is not paid coverage.",
  PAID: "The server reports that the invoice is paid. Coverage is shown in subscription periods.",
  EXCESS_REFUND_REQUIRED: "The invoice is paid. The full unallocated excess needs a separate return request; the paid period remains separate.",
  LATE_INITIAL_REFUND_AND_REINVOICE: "Late first payment reserved for return. A replacement invoice was issued; this does not extend the company creation deadline.",
  LATE_RENEWAL_NEW_PERIOD: "The server granted a new renewal period from manual confirmation. See the server period boundaries.",
  CLOSED_CREATION_REFUND_REQUIRED: "Money received for a closed creation is reserved for return. The company was not activated.",
  MANUAL_REVIEW: "Manual review is required. No paid coverage or completed refund can be inferred from this result.",
};
export function receiptActions(p: FinancePayment): FinanceAction[] {
  if (p.source !== "WIRE" || !["OBSERVED", "CONFIRMED", "MANUAL_REVIEW"].includes(p.state))
    return [];
  return p.occurredPrecision === "DAY" ? ["refine", "reconcile"] : p.occurredPrecision === "EXACT" ? ["reconcile"] : [];
}
export function refundActions(r: FinanceRefund, actor: string | null): FinanceAction[] {
  if (!financeVersion(r.version) || !["SUBSCRIPTION_FULL", "UNALLOCATED_RETURN"].includes(r.kind) || (r.kind === "SUBSCRIPTION_FULL" && r.requestedBy === actor))
    return [];
  if (r.state === "REQUESTED")
    return ["decision"];
  if (r.state === "APPROVED")
    return ["submit"];
  if (r.state === "SUBMITTING" || (r.state === "UNKNOWN" && r.kind === "SUBSCRIPTION_FULL"))
    return ["confirm"];
  return [];
}
export function disputeActions(d: FinanceDispute): FinanceAction[] {
  return financeVersion(d.version) && ["OPEN", "NEEDS_REVIEW"].includes(d.state) ? ["outcome"] : [];
}
export const financeActionLabels: Record<FinanceAction, string> = {
  record: "Record receipt", recordUnmatched: "Record unassigned receipt", assign: "Assign invoice", refine: "Refine statement time",
  reconcile: "Reconcile receipt", excess: "Request excess return", decision: "Decide refund", submit: "Record refund submission",
  confirm: "Confirm refund movement", outcome: "Record dispute outcome",
};
export { financeCommandProblem } from "../api/adminFinance";
export function financeFailure(error: unknown, afterUnknown: boolean): "unknown" | "conflict" | "denied" | "rejected" {
  const { status } = apiErrorFacts(error);
  if (status === 401 || status === 403)
    return "denied";
  if (afterUnknown || status === null || status === 408 || status >= 500)
    return "unknown";
  if (refusalCode(error) === "VERSION_CONFLICT" || status === 412 || status === 428)
    return "conflict";
  return "rejected";
}
/** Only a complete server period history can establish the current independent coverage. */
export function independentCoverage(periods: import("../api/adminFinance").FinancePeriod[], invoiceId: string, now: number): "present" | "absent" | "unknown" {
  if (periods.some(p => !Number.isFinite(Date.parse(p.startsAt)) || !Number.isFinite(Date.parse(p.endsAt)) || Date.parse(p.startsAt) >= Date.parse(p.endsAt)))
    return "unknown";
  if (!periods.some(p => p.invoiceId === invoiceId && p.state === "REVOKED"))
    return "unknown";
  return periods.some(p => p.invoiceId !== invoiceId && p.state === "GRANTED" && Date.parse(p.startsAt) <= now && now < Date.parse(p.endsAt)) ? "present" : "absent";
}
const financialStates = ["OBSERVED", "CONFIRMED", "REJECTED", "MANUAL_REVIEW", "UNMATCHED", "ASSIGNED", "RETURN_PENDING", "RETURNED", "POLICY_HOLD", "REQUESTED", "APPROVED", "SUBMITTING", "UNKNOWN", "FAILED", "OPEN", "NEEDS_REVIEW", "WON", "LOST", "WITHDRAWN", "PAID", "PARTIALLY_PAID", "EXPIRED", "VOID", "GRANTED", "REVOKED", "SUPERSEDED", "INITIAL", "RENEWAL", "PLAN_CHANGE", "SUBSCRIPTION_FULL", "UNALLOCATED_RETURN", "EXACT", "DAY", "APPROVE", "REJECT", "EVIDENCE_COMPLETE"];
export const financeStateText = (value: string): string => financialStates.includes(value) ? value.toLowerCase().replaceAll("_", " ").replace(/^./, c => c.toUpperCase()) : value;
