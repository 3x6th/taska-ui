import { UnreadableAnswerError, type ListRefundParams, type Refund, type RefundPage } from "../../api/billing";
import { apiErrorFacts } from "../../api/errors";

export const FULL_REFUND_REASONS = [
  ["BILLING_ERROR", "Billing error"],
  ["SERVICE_FAILURE", "Service failure"],
  ["MANDATORY", "Mandatory refund"],
] as const;

/** An unknown state is not permission for another financial command. */
export const blocksFullRefund = (refund: Refund) => refund.kind === "SUBSCRIPTION_FULL" && refund.state !== "FAILED" && refund.state !== "REJECTED";
export const unansweredRefund = (error: unknown) => {
  const status = apiErrorFacts(error).status;
  return status === null || status === 408 || status >= 500;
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
