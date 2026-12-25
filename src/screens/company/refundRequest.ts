import { UnreadableAnswerError, type ListRefundParams, type Refund, type RefundPage } from "../../api/billing";
import { apiErrorFacts, refusalCode } from "../../api/errors";
import { isUnanswered, isUnreadAnswer } from "./companyPlanChangeText";
import { refundReasonText } from "./wireText";

/** The form names a reason in the words of the history row it becomes. */
export const FULL_REFUND_REASONS = (["BILLING_ERROR", "SERVICE_FAILURE", "MANDATORY"] as const).map(code => [code, refundReasonText(code)] as const);

/** An unknown state is not permission for another financial command. */
export const blocksFullRefund = (refund: Refund) => refund.kind === "SUBSCRIPTION_FULL" && refund.state !== "FAILED" && refund.state !== "REJECTED";
/**
 * Whether `error` leaves the command's outcome unknown, so its key and body stay (`keepsIntent`'s rule).
 * `POLICY_NOT_CONFIGURED` and a 429 refuse this attempt before anything is recorded: a refusal of a first
 * attempt, but no word about an earlier one whose answer was lost (`earlierUnknown`).
 */
export const unansweredRefund = (error: unknown, earlierUnknown: boolean) => {
  if (isUnreadAnswer(error) || isUnanswered(error)) return true;
  const code = refusalCode(error);
  return earlierUnknown && (code === "POLICY_NOT_CONFIGURED" || code === "RATE_LIMITED" || apiErrorFacts(error).status === 429);
};

/** Complete, scoped history is required before deciding whether another request can be sent. */
export async function readInvoiceRefunds(list: (params: ListRefundParams) => Promise<RefundPage>, invoiceId: string, tenantId: string): Promise<Refund[]> {
  const rows: Refund[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 50; page += 1) {
    const answer = await list({ invoiceId, limit: 100, ...(cursor === undefined ? {} : { cursor }) });
    if (answer.items.some(row => !row.id || row.invoiceId !== invoiceId || row.tenantId !== tenantId || (row.kind !== "SUBSCRIPTION_FULL" && row.kind !== "UNALLOCATED_RETURN"))) throw new UnreadableAnswerError();
    rows.push(...answer.items.filter(row => row.kind === "SUBSCRIPTION_FULL"));
    if (answer.nextCursor === null) return rows;
    if (seen.has(answer.nextCursor)) throw new UnreadableAnswerError();
    seen.add(answer.nextCursor);
    cursor = answer.nextCursor;
  }
  throw new UnreadableAnswerError();
}
