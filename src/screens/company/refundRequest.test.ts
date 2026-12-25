import { describe, expect, it } from "vitest";
import { fullRefundAnswer, toRefund, UnreadableAnswerError } from "../../api/billing";
import { blocksFullRefund, FULL_REFUND_REASONS, readInvoiceRefunds, unansweredRefund } from "./refundRequest";
import { refundReasonText } from "./wireText";

const wire = { id: "refund", tenantId: "company", invoiceId: "invoice", kind: "SUBSCRIPTION_FULL", state: "REQUESTED", amount: { amountMinor: "2000", currency: "EUR", exponent: 2 }, sourceMethod: "WIRE" };
const refund = fullRefundAnswer(wire, "company", "invoice");
describe("full refund safety", () => {
  it.each(["REQUESTED", "APPROVED", "SUBMITTING", "UNKNOWN", "CONFIRMED", "FUTURE_STATE"])("%s blocks a new full refund", state => expect(blocksFullRefund({ ...refund, state })).toBe(true));
  it.each(["FAILED", "REJECTED"])("%s allows a new explicitly confirmed request", state => expect(blocksFullRefund({ ...refund, state })).toBe(false));
  it("overpayment is separate from the subscription's principal", () => expect(blocksFullRefund({ ...refund, kind: "UNALLOCATED_RETURN" })).toBe(false));
  it.each([{ tenantId: "other" }, { invoiceId: "other" }, { invoiceId: undefined }, { kind: "UNALLOCATED_RETURN" }, { state: "FUTURE" }, { amount: null }, { amount: { amountMinor: "0", currency: "EUR", exponent: 2 } }])("rejects a receipt that cannot confirm this command: %j", change => {
    expect(() => fullRefundAnswer({ ...wire, ...change }, "company", "invoice")).toThrow(UnreadableAnswerError);
  });
  it("keeps invoice identity and discards private text and payment credentials", () => {
    const parsed = toRefund({ ...wire, reason: "PRIVATE", requestedBy: "person", paymentId: "payment" });
    expect(parsed?.invoiceId).toBe("invoice");
    expect(JSON.stringify(parsed)).not.toMatch(/PRIVATE|person|payment/);
  });
  it("follows every invoice-bound page and rejects repeated cursors instead of proving a false absence", async () => {
    const params: unknown[] = [];
    await expect(readInvoiceRefunds(async query => { params.push(query); return { items: [refund], nextCursor: params.length === 1 ? "page-2" : null }; }, "invoice", "company")).resolves.toHaveLength(2);
    expect(params).toEqual([{ invoiceId: "invoice", limit: 100 }, { invoiceId: "invoice", limit: 100, cursor: "page-2" }]);
    await expect(readInvoiceRefunds(async () => ({ items: [], nextCursor: "repeated" }), "invoice", "company")).rejects.toThrow(UnreadableAnswerError);
    await expect(readInvoiceRefunds(async () => ({ items: [{ ...refund, invoiceId: "elsewhere" }], nextCursor: null }), "invoice", "company")).rejects.toThrow(UnreadableAnswerError);
  });
  it("does not mix an overpayment return into the subscription request history", async () => {
    await expect(readInvoiceRefunds(async () => ({ items: [refund, { ...refund, id: "excess", kind: "UNALLOCATED_RETURN" }], nextCursor: null }), "invoice", "company")).resolves.toEqual([refund]);
    for (const change of [{ id: "" }, { tenantId: null }, { tenantId: "another" }, { kind: null }])
      await expect(readInvoiceRefunds(async () => ({ items: [{ ...refund, ...change }], nextCursor: null }), "invoice", "company")).rejects.toThrow(UnreadableAnswerError);
  });
  it("a missing response, 408 and 5xx need reconciliation; a refusal is not acceptance", () => {
    for (const error of [new TypeError(), Object.assign(new Error(), { status: 408 }), Object.assign(new Error(), { status: 503 }), new UnreadableAnswerError()]) expect(unansweredRefund(error, false)).toBe(true);
    for (const status of [400, 403, 404, 409, 422, 429]) expect(unansweredRefund(Object.assign(new Error(), { status }), false)).toBe(false);
  });
  it("503 POLICY_NOT_CONFIGURED and 429 refuse a first attempt, and say nothing about an earlier unknown one", () => {
    for (const facts of [{ status: 503, code: "POLICY_NOT_CONFIGURED" }, { status: 429 }, { status: 429, code: "RATE_LIMITED" }]) {
      const error = Object.assign(new Error(), facts);
      expect(unansweredRefund(error, false), JSON.stringify(facts)).toBe(false);
      expect(unansweredRefund(error, true), JSON.stringify(facts)).toBe(true);
    }
    for (const status of [400, 403, 404, 409, 422]) expect(unansweredRefund(Object.assign(new Error(), { status }), true)).toBe(false);
  });
  it("names each reason in the history row's words", () => {
    expect(FULL_REFUND_REASONS.map(([, label]) => label)).toEqual(["Billing error", "Service problem", "Required refund"]);
    for (const [code, label] of FULL_REFUND_REASONS) expect(label).toBe(refundReasonText(code));
  });
});
