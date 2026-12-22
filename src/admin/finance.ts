import { apiErrorFacts, namesRefusal, refusalCode } from "../api/errors";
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
const WIRE_SUBMISSION = {
  label: financeActionLabels.submit,
  consequence: "This records sending the refund. It does not confirm that money was returned.",
};
/**
 * What `submit` does depends on where the money came from. For WIRE the server
 * only records a transfer made at the bank; for PSP it calls the provider's
 * refund itself. A method this build does not know is never called a record.
 */
export function refundSubmission(sourceMethod: string | undefined): { label: string; consequence: string } {
  if (sourceMethod === "WIRE")
    return WIRE_SUBMISSION;
  if (sourceMethod === "PSP")
    return {
      label: "Send refund through the payment provider",
      consequence: "The server sends the full amount through the payment provider now. Do not refund it separately in the provider’s dashboard. Its response does not confirm that money was returned.",
    };
  return {
    label: "Submit refund",
    consequence: `The payment method of this refund (${sourceMethod ?? "not supplied"}) is not recognized. Submitting may send the full amount now. Do not send the money separately until the refreshed record shows what happened.`,
  };
}
export const financeActionLabel = (action: FinanceAction, sourceMethod: string | undefined): string =>
  action === "submit" ? refundSubmission(sourceMethod).label : financeActionLabels[action];
export { financeCommandProblem, financeIdentifierProblem } from "../api/adminFinance";
/** Another administrator holds the excess return: a refusal of this command, not of the workspace. */
export const assigneeRefusal = (error: unknown): boolean => namesRefusal(error, "ASSIGNEE_REQUIRED");
export function financeFailure(error: unknown, afterUnknown: boolean): "unknown" | "conflict" | "denied" | "rejected" {
  const { status } = apiErrorFacts(error);
  if (status === 401 || (status === 403 && !assigneeRefusal(error)))
    return "denied";
  if (afterUnknown || status === null || status === 408 || status >= 500)
    return "unknown";
  if (refusalCode(error) === "VERSION_CONFLICT" || status === 412 || status === 428)
    return "conflict";
  return "rejected";
}
export const partialLossNotice = "The linked period was revoked in full. No proportional coverage remains and no additional refund was created. A new full payment is needed only if no independent paid coverage is active. The server has not confirmed whether this company has independent coverage.";
const financialStates = ["OBSERVED", "CONFIRMED", "REJECTED", "MANUAL_REVIEW", "UNMATCHED", "ASSIGNED", "RETURN_PENDING", "RETURNED", "POLICY_HOLD", "REQUESTED", "APPROVED", "SUBMITTING", "UNKNOWN", "FAILED", "OPEN", "NEEDS_REVIEW", "WON", "LOST", "WITHDRAWN", "PAID", "PARTIALLY_PAID", "EXPIRED", "VOID", "GRANTED", "REVOKED", "SUPERSEDED", "INITIAL", "RENEWAL", "PLAN_CHANGE", "SUBSCRIPTION_FULL", "UNALLOCATED_RETURN", "EXACT", "DAY", "APPROVE", "REJECT", "EVIDENCE_COMPLETE"];
export const financeStateText = (value: string): string => financialStates.includes(value) ? value.toLowerCase().replaceAll("_", " ").replace(/^./, c => c.toUpperCase()) : value;
