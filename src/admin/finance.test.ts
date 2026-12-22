import { wireSla } from "../api/mock/MockTenantServer";
import { describe, expect, it } from "vitest";
import { MockAdminFinance, FINANCE_IDS } from "../api/mock/MockAdminFinance";
import { financeCommandPath, financeHeaders, financeInstant, financeReadPath, financeVersion, parseFinancePage, parseFinanceRow, parseFinanceResult, UnreadableFinanceError, type FinanceCommand } from "../api/adminFinance";
import { financeActionLabel, financeCommandProblem, financeFailure, financeIdentifierProblem, receiptActions, refundActions, refundSubmission } from "./finance";
const actor = "51700000-0000-4000-8000-000000000088";
const fixture = () => new MockAdminFinance(() => [{ id: FINANCE_IDS.company, name: "Northwind", lifecycle: "ACTIVE", restrictions: [] }], () => ({ id: actor, globalRole: "GLOBAL_ADMIN" }));
const command = (patch: Partial<FinanceCommand> = {}) => ({ action: "reconcile", actorId: actor, key: crypto.randomUUID(), id: FINANCE_IDS.partial, body: { confirmed: true, evidenceReference: "mock/evidence", expectedInvoiceId: FINANCE_IDS.invoice }, ...patch }) as FinanceCommand;
describe("full admin financial facts", () => {
  it("keeps exact money, versions, payment IDs and server SLA metadata", () => {
    const r = fixture().refunds[0];
    const wire = { ...r, amount: { ...r.amount, amountMinor: "9007199254740993" }, version: "9223372036854775807", ...wireSla(Date.now()), awaitingEvidence: false };
    expect(parseFinanceRow("refunds", wire)).toEqual(wire);
    expect(parseFinancePage("refunds", { items: [wire], nextCursor: "opaque/+=" }).nextCursor).toBe("opaque/+=");
  });
  it.each([undefined, null, {}, { items: true }, { items: [false] }])("rejects malformed financial pages without leaking raw data: %j", v => {
    expect(() => parseFinancePage("receipts", v)).toThrow(UnreadableFinanceError);
  });
  it.each(["amount", "unallocated", "matchedUnallocated", "source", "observedAt", "id"])("requires payment %s", key => {
    const p = { ...fixture().payments[0] } as Record<string, unknown>;
    delete p[key];
    expect(() => parseFinanceRow("receipts", p)).toThrow(UnreadableFinanceError);
  });
  it.each([false, 0, "0", "-1", "1.5", "9223372036854775808"])("rejects unsafe financial version %j", version => {
    expect(financeVersion(version)).toBe(false);
    expect(() => parseFinanceRow("refunds", { ...fixture().refunds[0], version })).toThrow();
  });
  it("rejects foreign tenant, wrong result id and boolean money", () => {
    const f = fixture();
    expect(() => parseFinanceRow("invoices", f.invoices[0], actor)).toThrow();
    expect(() => parseFinanceResult(command({ id: actor }), { payment: f.payments[0], outcome: "PAID" })).toThrow();
    expect(() => parseFinanceRow("receipts", { ...f.payments[0], amount: { amountMinor: false, currency: "EUR", exponent: 2 } })).toThrow();
  });
  it("preserves unknown states without enabling an action", () => {
    expect(receiptActions({ ...fixture().payments[0], state: "FUTURE" })).toEqual([]);
    expect(refundActions({ ...fixture().refunds[0], kind: "FUTURE" }, actor)).toEqual([]);
  });
  it("uses exact routes, opaque cursors and quoted versions only for versioned commands", () => {
    expect(financeReadPath({ collection: "receipts", cursor: "opaque/+=" })).toBe("/admin/billing/wire-receipts?limit=50&cursor=opaque%2F%2B%3D");
    expect(financeCommandPath(command())).toBe(`/admin/billing/wire-receipts/${FINANCE_IDS.partial}/confirm`);
    expect(financeHeaders(command())).not.toHaveProperty("If-Match");
    const c = command({ action: "submit", tenantId: FINANCE_IDS.company, id: FINANCE_IDS.refund, version: "7", body: { confirmed: true, externalReference: "bank/refund", evidenceReference: "bank/proof" } });
    expect(financeCommandPath(c)).toBe(`/admin/tenants/${FINANCE_IDS.company}/refunds/${FINANCE_IDS.refund}/submit`);
    expect(financeHeaders(c)["If-Match"]).toBe('"7"');
  });
  it("validates positive minor units and verified timestamp precision", () => {
    expect(financeInstant("2026-12-21T12:23:34.123456Z")).toBe(true);
    expect(financeInstant("2026-12-21T12:23:34.1234567Z")).toBe(false);
    expect(financeInstant("2026-12-21T12:23:34")).toBe(false);
    expect(financeCommandProblem(command())).toBeNull();
    const c = command();
    c.body = { confirmed: true, evidenceReference: "<script>" };
    expect(financeCommandProblem(c)).toContain("References");
  });
  it("distinguishes definitive conflict, lost response and rejection after an unknown result", () => {
    const e = Object.assign(new Error(), { status: 412, details: { code: "VERSION_CONFLICT" } });
    expect(financeFailure(e, false)).toBe("conflict");
    expect(financeFailure(e, true)).toBe("unknown");
    expect(financeFailure(new TypeError(), false)).toBe("unknown");
    expect(financeFailure(Object.assign(new Error(), { status: 408 }), false)).toBe("unknown");
    expect(financeFailure(Object.assign(new Error(), { status: 403 }), false)).toBe("denied");
    expect(financeFailure(Object.assign(new Error(), { status: 401 }), false)).toBe("denied");
  });
  it.each([{ code: "ASSIGNEE_REQUIRED" }, { code: "PERMISSION_DENIED", details: { code: "ASSIGNEE_REQUIRED" } }])("another administrator's claim rejects the command only: %j", facts => {
    const e = Object.assign(new Error(), { status: 403, ...facts });
    expect(financeFailure(e, false)).toBe("rejected");
    expect(financeFailure(e, true)).toBe("unknown");
  });
  it("calls a refund submission a record only for WIRE", () => {
    expect(financeActionLabel("submit", "WIRE")).toBe("Record refund submission");
    expect(refundSubmission("WIRE").consequence).toContain("records sending");
    expect(financeActionLabel("submit", "PSP")).toBe("Send refund through the payment provider");
    expect(refundSubmission("PSP").consequence).toContain("sends the full amount through the payment provider now");
    for (const method of ["FUTURE", "", undefined]) {
      expect(financeActionLabel("submit", method)).toBe("Submit refund");
      expect(refundSubmission(method).consequence).toContain("may send the full amount now");
      expect(refundSubmission(method).consequence).not.toContain("records");
    }
  });
  it.each(["bankReference", "providerAccountId", "payerRef"])("refuses %s outside the server's character set and length", key => {
    const body = { bankReference: "bank/1", providerAccountId: "acct:1", payerRef: "payer_1", evidenceReference: "mock/evidence", amount: { amountMinor: "700", currency: "EUR", exponent: 2 }, occurredPrecision: "EXACT", occurredAt: "2026-12-21T12:23:34Z" };
    const record = (value: string) => command({ action: "record", body: { ...body, [key]: value } } as Partial<FinanceCommand>);
    expect(financeCommandProblem(record("Aa0._:/-"))).toBeNull();
    for (const bad of ["ES12 3456", "naïve", "a".repeat(201)]) {
      expect(financeIdentifierProblem(record(bad))?.field).toBe(key);
      expect(financeCommandProblem(record(bad))).not.toBeNull();
    }
  });
});
it.each(["evidenceCompletedAt", "businessCalendarId", "calendarVersion", "slaPolicyVersion", "decisionDueAt", "sendDueAt", "slaSnapshot", "feeBearer"])("rejects a WIRE approval without mandatory %s rather than reconstructing it", key => {
  const value = { ...fixture().refunds[0], state: "APPROVED", awaitingEvidence: false, ...wireSla(Date.now()) } as Record<string, unknown>;
  delete value[key];
  expect(() => parseFinanceRow("refunds", value)).toThrow(UnreadableFinanceError);
});
