import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FINANCE_IDS as ids, MockAdminFinance } from "./MockAdminFinance";
import type { FinanceCommand, FinancePayment, FinanceReconciliation, FinanceRefund, FinanceUnmatched, RecordReceipt } from "../adminFinance";
const actor = "51700000-0000-4000-8000-000000000088";
let role = "GLOBAL_ADMIN";
let lifecycle = "ACTIVE";
let restrictions: string[] = [];
let f: MockAdminFinance;
const reconcile = (id: string, extra = {}) => ({ action: "reconcile", actorId: actor, key: crypto.randomUUID(), id, body: { confirmed: true, evidenceReference: "mock/evidence", ...extra } }) as FinanceCommand;
const refund = (action: "decision" | "submit" | "confirm", body: object, version = f.refunds[0].version) => ({ action, actorId: actor, key: crypto.randomUUID(), tenantId: ids.company, id: ids.refund, version, body: { confirmed: true, ...body } }) as FinanceCommand;
beforeEach(() => {
  role = "GLOBAL_ADMIN";
  lifecycle = "ACTIVE";
  restrictions = [];
  f = new MockAdminFinance(() => [{ id: ids.company, name: "Northwind", lifecycle, restrictions }], () => ({ id: actor, globalRole: role }));
});
afterEach(() => vi.useRealTimers());

describe("financial mock state machines", () => {
  it("12 + 8 closes 20 once; replay returns the same receipt without a second period", () => {
    const a = reconcile(ids.partial);
    const b = reconcile(ids.topup);
    expect((f.execute(a) as FinanceReconciliation).outcome).toBe("PARTIAL_WAITING");
    expect(f.payments[0].state).toBe("CONFIRMED");
    expect(f.invoices[0].state).toBe("PARTIALLY_PAID");
    expect(f.periods.filter(x => x.invoiceId === ids.invoice)).toHaveLength(0);
    const result = f.execute(b);
    expect((result as FinanceReconciliation).outcome).toBe("PAID");
    expect(f.execute(b)).toEqual(result);
    expect(f.periods.filter(x => x.invoiceId === ids.invoice)).toHaveLength(1);
    expect(f.invoices[0].allocated.amountMinor).toBe("2000");
  });
  it("a late RENEWAL top-up cannot combine with the previous partial; reserve is not a normal refund", () => {
    f.invoices[0].purpose = "RENEWAL";
    f.execute(reconcile(ids.partial));
    f.invoices[0].dueAt = new Date(Date.now() - 60000).toISOString();
    const r = f.execute(reconcile(ids.topup)) as FinanceReconciliation;
    expect(r.outcome).toBe("MANUAL_REVIEW");
    expect(r.refundId).toBeTruthy();
    expect(f.invoices[0].state).toBe("PARTIALLY_PAID");
    expect(f.periods.filter(x => x.invoiceId === ids.invoice)).toHaveLength(0);
    expect(f.refunds.some(x => x.id === r.refundId)).toBe(false);
  });
  it("a new review of the confirmed partial after its deadline reserves the full remainder", () => {
    const c = reconcile(ids.partial);
    f.execute(c);
    f.invoices[0].dueAt = new Date(Date.now() - 60000).toISOString();
    expect((f.execute(c) as FinanceReconciliation).outcome).toBe("PARTIAL_WAITING");
    const next = f.execute(reconcile(ids.partial)) as FinanceReconciliation;
    expect(next.outcome).toBe("MANUAL_REVIEW");
    expect(next.refundId).toBeTruthy();
    expect(next.payment.unallocated.amountMinor).toBe("1200");
  });
  it("25/20 reserves all 5 separately without revoking paid coverage", () => {
    f.execute(reconcile(ids.excess));
    const c: FinanceCommand = { action: "excess", actorId: actor, key: crypto.randomUUID(), body: { paymentFactId: ids.excess, reasonCode: "EXCESS", confirmed: true } };
    const r = f.execute(c) as FinanceRefund;
    expect(r.amount.amountMinor).toBe("500");
    expect(f.execute(c)).toEqual(r);
    expect(f.periods.find(x => x.invoiceId === r.invoiceId)?.state).toBe("GRANTED");
    expect(() => f.execute({ ...c, key: crypto.randomUUID() })).toThrow();
  });
  it("DAY never invents exact time and refinement excludes the interval end", () => {
    const p = f.payments.find(x => x.id === ids.day)!;
    expect((f.execute(reconcile(ids.day)) as FinanceReconciliation).outcome).toBe("MANUAL_REVIEW");
    expect(p.occurredAt).toBeUndefined();
    const c: FinanceCommand = { action: "refine", actorId: actor, key: crypto.randomUUID(), id: p.id, body: { confirmed: true, occurredPrecision: "EXACT", occurredAt: p.occurredBefore!, payerRef: p.payerRef!, evidenceRef: "mock/exact", digest: "a".repeat(64) } };
    expect(() => f.execute(c)).toThrow();
    c.body.occurredAt = p.occurredNotBefore!;
    const proof = f.execute(c);
    expect(proof).toHaveProperty("evidenceId");
    expect(p.occurredPrecision).toBe("DAY");
    const r = f.execute(reconcile(ids.day, { evidenceReference: "mock/exact", evidenceId: "evidenceId" in proof ? proof.evidenceId : "" })) as FinanceReconciliation;
    expect(r.outcome).toBe("PAID");
  });
  it.each(["Late renewal", "Late initial", "Closed creation"])("keeps distinct outcome for %s", bank => {
    const r = f.execute(reconcile(f.payments.find(x => x.sourceReference === bank)!.id)) as FinanceReconciliation;
    expect(r.outcome).toBe(bank === "Late renewal" ? "LATE_RENEWAL_NEW_PERIOD" : bank === "Late initial" ? "LATE_INITIAL_REFUND_AND_REINVOICE" : "CLOSED_CREATION_REFUND_REQUIRED");
  });
  it("assignment creates a payment fact without settling or granting coverage", () => {
    const c: FinanceCommand = { action: "assign", actorId: actor, key: crypto.randomUUID(), id: ids.unmatched, body: { invoiceId: ids.invoice, payerRef: "mock-payer", evidenceReference: "mock/evidence", evidenceDigest: "a".repeat(64), confirmed: true } };
    const result = f.execute(c);
    expect(result).toMatchObject({ id: ids.unmatched, source: "WIRE", invoiceId: ids.invoice });
    expect(f.unmatched).toHaveLength(0);
    expect(f.invoices[0].state).toBe("OPEN");
    expect(f.periods.filter(x => x.invoiceId === ids.invoice)).toHaveLength(0);
  });
  it("decision, sending and confirmation are separate; versions and original external reference matter", () => {
    f.execute(refund("decision", { decision: "APPROVE", reason: "Verified", evidenceReference: "mock/bank-details" }));
    expect(f.refunds[0].state).toBe("APPROVED");
    expect(f.refunds[0].sendDueAt).toBeTruthy();
    expect(() => f.execute(refund("submit", { externalReference: "mock/send", evidenceReference: "mock/proof" }, "1"))).toThrow();
    f.execute(refund("submit", { externalReference: "mock/send", evidenceReference: "mock/proof" }));
    expect(f.refunds[0].state).toBe("SUBMITTING");
    expect(() => f.execute(refund("confirm", { externalReference: "wrong", evidenceReference: "mock/proof", confirmedAt: new Date().toISOString() }))).toThrow();
    f.execute(refund("confirm", { externalReference: "mock/send", evidenceReference: "mock/proof", confirmedAt: new Date().toISOString() }));
    expect(f.refunds[0].state).toBe("CONFIRMED");
  });
  it("requester cannot decide a full refund, unknown cannot be submitted, loss needs a recorded fact", () => {
    f.refunds[0].requestedBy = actor;
    expect(() => f.execute(refund("decision", { decision: "APPROVE", reason: "Verified" }))).toThrow(expect.objectContaining({ status: 409, code: "INVALID_STATE" }));
    f.refunds[0].requestedBy = ids.company;
    f.refunds[0].state = "UNKNOWN";
    expect(() => f.execute(refund("submit", { externalReference: "mock/send", evidenceReference: "mock/proof" }))).toThrow();
    const d = f.disputes[0];
    const c: FinanceCommand = { action: "outcome", actorId: actor, key: crypto.randomUUID(), tenantId: ids.company, id: d.id, version: "1", body: { outcome: "LOST_PARTIAL_COVERAGE_REVOKED", externalReference: "psp/dispute", evidenceReference: "psp/event", confirmedMoneyFactId: actor, confirmed: true } };
    expect(() => f.execute(c)).toThrow();
    c.body.confirmedMoneyFactId = ids.moneyFact;
    f.execute(c);
    expect(d.state).toBe("LOST");
    expect(f.periods.find(x => x.invoiceId === d.invoiceId)?.state).toBe("REVOKED");
    expect(f.refunds).toHaveLength(4);
  });
  it("a card refund is sent by the server: the typed reference is not kept and the provider's answer is a later version", () => {
    const row = f.refunds.find(r => r.id === ids.pspRefund)!;
    const receipt = f.execute({ action: "submit", actorId: actor, key: crypto.randomUUID(), tenantId: ids.company, id: row.id, version: row.version, body: { confirmed: true, externalReference: "ops/1", evidenceReference: "ops/case" } }) as FinanceRefund;
    expect(receipt).toMatchObject({ state: "SUBMITTING", version: "3" });
    expect(row).toMatchObject({ state: "SUBMITTING", version: "4" });
  });
  it("read access and command replay never bypass the current role", () => {
    const c = reconcile(ids.partial);
    f.execute(c);
    role = "USER";
    expect(() => f.execute(c)).toThrow();
    expect(() => f.list({ collection: "receipts" })).toThrow();
  });
  it("a changed body with the old key is an idempotency conflict, not a second decision", () => {
    const c = reconcile(ids.partial);
    f.execute(c);
    expect(() => f.execute({ ...c, body: { ...c.body, evidenceReference: "other" } } as FinanceCommand)).toThrow();
  });
  it("uses actor and collection bound opaque pagination", () => {
    const first = f.list({ collection: "receipts", limit: 2 });
    const next = f.list({ collection: "receipts", limit: 2, cursor: first.nextCursor! });
    expect(new Set([...first.items, ...next.items].map(x => x.id)).size).toBe(4);
    expect(() => f.list({ collection: "refunds", tenantId: ids.company, cursor: first.nextCursor! })).toThrow();
  });
});
it("assignment preserves original receipt evidence and an already verified payer", () => {
  f.unmatched[0].payerRef = "original-payer";
  const c: FinanceCommand = { action: "assign", actorId: actor, key: crypto.randomUUID(), id: ids.unmatched, body: { invoiceId: ids.invoice, payerRef: "other-payer", evidenceReference: "new/assignment", evidenceDigest: "b".repeat(64), confirmed: true } };
  expect(() => f.execute(c)).toThrow();
  c.body.payerRef = "original-payer";
  expect(f.execute(c)).toMatchObject({ id: ids.unmatched, invoiceId: ids.invoice, payerRef: "original-payer" });
  expect((f.execute(reconcile(ids.unmatched)) as FinanceReconciliation).outcome).toBe("PAID");
});


describe("excess return server SLA", () => {
  it("freezes complete evidence and equal deadlines at reservation through decision, submission and confirmation", () => {
    f.execute(reconcile(ids.excess));
    const request: FinanceCommand = { action: "excess", actorId: actor, key: crypto.randomUUID(), body: { paymentFactId: ids.excess, reasonCode: "EXCESS", confirmed: true } };
    const reserved = f.execute(request) as FinanceRefund;
    expect(reserved).toMatchObject({ state: "REQUESTED", awaitingEvidence: false, feeBearer: "TASKA", amount: { amountMinor: "500" } });
    expect(reserved.evidenceCompletedAt).toBe(reserved.requestedAt);
    expect(reserved.decisionDueAt).toBe(reserved.sendDueAt);
    expect(Date.parse(reserved.sendDueAt!)).toBeGreaterThan(Date.parse(reserved.requestedAt));
    expect(reserved.businessCalendarId).toBe("WIRE_RETURN_ES_V1");
    expect(reserved.slaSnapshot).toMatchObject({ businessDays: 5, timezone: "Europe/Madrid", excludeEvidenceDate: true });
    const frozen = [reserved.evidenceCompletedAt, reserved.sendDueAt, reserved.decisionDueAt, reserved.slaSnapshot];
    const command = (action: "decision" | "submit" | "confirm", body: object): FinanceCommand => ({ action, actorId: actor, key: crypto.randomUUID(), tenantId: ids.company, id: reserved.id, version: f.refunds.find(r => r.id === reserved.id)!.version, body: { ...body, confirmed: true } } as FinanceCommand);
    expect(() => f.execute(command("decision", { decision: "EVIDENCE_COMPLETE", reason: "Verified" }))).toThrow();
    expect(() => f.execute(command("decision", { decision: "APPROVE", reason: "Verified", evidenceReference: "not/allowed" }))).toThrow();
    const approved = f.execute(command("decision", { decision: "APPROVE", reason: "Verified" })) as FinanceRefund;
    expect(approved.state).toBe("APPROVED");
    expect(approved.confirmedAt).toBeUndefined();
    const submitted = f.execute(command("submit", { externalReference: "bank/return", evidenceReference: "bank/instruction" })) as FinanceRefund;
    expect(submitted.state).toBe("SUBMITTING");
    expect(() => f.execute(command("confirm", { externalReference: "other/return", evidenceReference: "bank/movement", confirmedAt: new Date().toISOString() }))).toThrow();
    const confirmed = f.execute(command("confirm", { externalReference: "bank/return", evidenceReference: "bank/movement", confirmedAt: new Date().toISOString() })) as FinanceRefund;
    expect(confirmed.state).toBe("CONFIRMED");
    for (const result of [approved, submitted, confirmed]) {
      expect([result.evidenceCompletedAt, result.sendDueAt, result.decisionDueAt, result.slaSnapshot]).toEqual(frozen);
      expect(result.awaitingEvidence).toBe(false);
    }
    expect(f.execute(request)).toEqual(reserved);
    expect(f.refunds.filter(r => r.paymentId === ids.excess)).toHaveLength(1);
  });
  it("does not reserve excess without the original verified evidence", () => {
    f.execute(reconcile(ids.excess));
    const payment = f.payments.find(p => p.id === ids.excess)!;
    payment.payerRef = undefined;
    expect(() => f.execute({ action: "excess", actorId: actor, key: crypto.randomUUID(), body: { paymentFactId: ids.excess, reasonCode: "EXCESS", confirmed: true } })).toThrow();
    expect(f.refunds.filter(r => r.paymentId === ids.excess)).toHaveLength(0);
  });
  it("rejects a decorated rejection reason instead of treating it as a valid enum", () => {
    f.execute(reconcile(ids.excess));
    const reserved = f.execute({ action: "excess", actorId: actor, key: crypto.randomUUID(), body: { paymentFactId: ids.excess, reasonCode: "EXCESS", confirmed: true } }) as FinanceRefund;
    const command: FinanceCommand = { action: "decision", actorId: actor, key: crypto.randomUUID(), id: reserved.id, tenantId: ids.company, version: reserved.version, body: { confirmed: true, decision: "REJECT", reason: "Maybe LEGAL_HOLD today" } };
    expect(() => f.execute(command)).toThrow();
    expect((f.execute({ ...command, body: { ...command.body, reason: "LEGAL_HOLD" } }) as FinanceRefund).state).toBe("REJECTED");
  });
});

it("rejects a timely top-up after the matched partial is reserved, without changing financial facts", () => {
  f.execute(reconcile(ids.partial));
  const due = new Date(Date.now() - 60000).toISOString();
  f.invoices[0].dueAt = due;
  f.payments.find(p => p.id === ids.topup)!.occurredAt = new Date(Date.parse(due) - 1000).toISOString();
  const reserved = f.execute(reconcile(ids.partial)) as FinanceReconciliation;
  const before = structuredClone({ payments: f.payments, invoice: f.invoices[0], periods: f.periods, refunds: f.refunds });
  expect(() => f.execute(reconcile(ids.topup))).toThrow(expect.objectContaining({ status: 400, code: "SETTLEMENT_CASE_CONFLICT" }));
  expect({ payments: f.payments, invoice: f.invoices[0], periods: f.periods, refunds: f.refunds }).toEqual(before);
  expect(f.payments.find(p => p.id === ids.topup)!.confirmedAt).toBeUndefined();
  expect((f.execute(reconcile(ids.partial)) as FinanceReconciliation).refundId).toBe(reserved.refundId);
});

it("never allocates an unmatched reserved contribution when another full timely payment settles", () => {
  const due = new Date(Date.now() - 60000).toISOString();
  f.invoices[0].dueAt = due;
  const invoiceCount = f.invoices.length;
  const reserved = f.execute(reconcile(ids.partial)) as FinanceReconciliation;
  expect(reserved.outcome).toBe("MANUAL_REVIEW");
  expect(reserved).not.toHaveProperty("replacementInvoiceId");
  expect(f.invoices).toHaveLength(invoiceCount);
  const full = f.payments.find(p => p.id === ids.topup)!;
  full.amount.amountMinor = "2000";
  full.unallocated.amountMinor = "2000";
  full.occurredAt = new Date(Date.parse(due) - 1000).toISOString();
  const outcome = f.execute(reconcile(full.id)) as FinanceReconciliation;
  expect(outcome.outcome).toBe("PAID");
  const prior = f.payments.find(p => p.id === ids.partial)!;
  expect(prior.unallocated.amountMinor).toBe("1200");
  expect(prior.matchedUnallocated.amountMinor).toBe("0");
  expect(full.unallocated.amountMinor).toBe("0");
  expect(f.invoices[0].allocated.amountMinor).toBe("2000");
  const repeated = f.execute(reconcile(ids.partial)) as FinanceReconciliation;
  expect(repeated).toMatchObject({ outcome: "MANUAL_REVIEW", refundId: reserved.refundId });
  expect(repeated).not.toHaveProperty("replacementInvoiceId");
});

it.each(["Late initial", "Closed creation"])("new-key review preserves %s reservation outcome and replacement", bank => {
  const payment = f.payments.find(p => p.sourceReference === bank)!;
  const first = f.execute(reconcile(payment.id)) as FinanceReconciliation;
  const invoices = f.invoices.length;
  expect(f.execute(reconcile(payment.id))).toEqual(first);
  expect(f.invoices).toHaveLength(invoices);
});

it.each(["WON", "WITHDRAWN_CONFIRMED", "LOST_FULL_REFUND", "LOST_PARTIAL_COVERAGE_REVOKED"])("resolved %s has no current-coverage flag in result or listing", outcome => {
  const dispute = f.disputes[0];
  const loss = outcome.startsWith("LOST");
  const result = f.execute({ action: "outcome", actorId: actor, key: crypto.randomUUID(), id: dispute.id, tenantId: ids.company, version: dispute.version,
    body: { confirmed: true, outcome, externalReference: "psp/dispute", evidenceReference: "psp/event", ...(loss ? { confirmedMoneyFactId: ids.moneyFact } : {}) } } as FinanceCommand);
  expect(result).toHaveProperty("affectsCurrentCoverage", false);
  expect(f.list({ collection: "disputes", tenantId: ids.company }).items[0].affectsCurrentCoverage).toBe(false);
});

it.each(["refunds", "disputes"] as const)("paginates the whole %s journal by descending timestamp and UUID without mutating storage", collection => {
  const values = f[collection];
  const timestamp = collection === "refunds" ? "requestedAt" : "openedAt";
  const original = structuredClone(values[0]);
  values.splice(0, values.length);
  for (const [index, time] of [[1, "2026-01-02T00:00:00Z"], [3, "2026-01-01T00:00:00Z"], [2, "2026-01-02T00:00:00Z"]] as const) {
    values.push({ ...original, id: `51700000-0000-4000-8000-${String(index).padStart(12, "0")}`, [timestamp]: time } as never);
  }
  const insertion = values.map(row => row.id);
  const read: string[] = [];
  let cursor: string | undefined;
  do {
    const page = f.list({ collection, tenantId: ids.company, limit: 1, cursor });
    read.push(...page.items.map(row => row.id));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  expect(read).toEqual([insertion[2], insertion[0], insertion[1]]);
  expect(new Set(read).size).toBe(values.length);
  expect(values.map(row => row.id)).toEqual(insertion);
});

it("still settles timely contributions reviewed after the deadline if no money was reserved", () => {
  f.execute(reconcile(ids.partial));
  const due = new Date(Date.now() - 60000).toISOString();
  f.invoices[0].dueAt = due;
  f.payments.find(p => p.id === ids.topup)!.occurredAt = new Date(Date.parse(due) - 1000).toISOString();
  expect((f.execute(reconcile(ids.topup)) as FinanceReconciliation).outcome).toBe("PAID");
  expect(f.periods.filter(period => period.invoiceId === ids.invoice)).toHaveLength(1);
});

function recorded(invoiceId: string, amountMinor = "2000", occurredAt = new Date().toISOString()): string {
  const result = f.execute({ action: "record", actorId: actor, key: crypto.randomUUID(), body: {
    invoiceId, amount: { amountMinor, currency: "EUR", exponent: 2 }, bankReference: crypto.randomUUID(),
    providerAccountId: "mock-bank", payerRef: "mock-payer", evidenceReference: "mock/evidence",
    occurredPrecision: "EXACT", occurredAt,
  } }) as FinancePayment;
  return result.id;
}
const ledgerSnapshot = () => structuredClone({ payments: f.payments, invoices: f.invoices, periods: f.periods, refunds: f.refunds });

describe("backend WIRE outcome priorities", () => {
  it.each(["INITIAL", "RENEWAL"])("a first late incomplete %s reserves without confirmation, replacement or coverage", purpose => {
    const invoice = f.invoices.find(row => row.purpose === purpose)!;
    invoice.dueAt = new Date(Date.now() - 60000).toISOString();
    const paymentId = recorded(invoice.id, "1200");
    const count = f.invoices.length;
    const before = f.payments.find(row => row.id === paymentId)!;
    expect(before.confirmedAt).toBeUndefined();
    const result = f.execute(reconcile(paymentId)) as FinanceReconciliation;
    expect(result.outcome).toBe("MANUAL_REVIEW");
    expect(result.refundId).toBeTruthy();
    expect(result).not.toHaveProperty("replacementInvoiceId");
    expect(result.payment).toMatchObject({ state: "OBSERVED", unallocated: { amountMinor: "1200" }, matchedUnallocated: { amountMinor: "0" } });
    expect(result.payment.confirmedAt).toBeUndefined();
    expect(result.payment.confirmedBy).toBeUndefined();
    expect(f.invoices).toHaveLength(count);
    expect(f.periods.filter(row => row.invoiceId === invoice.id)).toHaveLength(0);
    expect(f.execute(reconcile(paymentId))).toEqual(result);
  });
  it("INITIAL uses available previous 12 for a late 8 replacement, without paying the old invoice", () => {
    f.execute(reconcile(ids.partial));
    const invoice = f.invoices[0];
    invoice.dueAt = new Date(Date.now() - 1000).toISOString();
    const result = f.execute(reconcile(ids.topup)) as FinanceReconciliation;
    expect(result.outcome).toBe("LATE_INITIAL_REFUND_AND_REINVOICE");
    expect(result.refundId).toBeTruthy();
    const replacement = f.invoices.find(row => row.id === result.replacementInvoiceId)!;
    expect(replacement.replacesInvoiceId).toBe(invoice.id);
    expect(replacement.allocated.amountMinor).toBe("0");
    expect(replacement.matchedUnallocated.amountMinor).toBe("0");
    expect(replacement.remaining).toEqual(replacement.total);
    expect(Date.parse(replacement.issuedAt)).toBeGreaterThan(Date.parse(invoice.issuedAt));
    expect(Date.parse(replacement.dueAt)).toBeGreaterThan(Date.parse(replacement.issuedAt));
    expect(invoice.state).toBe("PARTIALLY_PAID");
    expect(invoice.allocated.amountMinor).toBe("0");
    expect(f.periods.filter(row => row.invoiceId === invoice.id)).toHaveLength(0);
    expect(f.payments.find(row => row.id === ids.partial)!.unallocated.amountMinor).toBe("1200");
  });
  it("INITIAL excludes reserved previous money from the amount needed for replacement", () => {
    f.execute(reconcile(ids.partial));
    f.invoices[0].dueAt = new Date(Date.now() - 1000).toISOString();
    f.execute(reconcile(ids.partial));
    const count = f.invoices.length;
    const late = f.execute(reconcile(ids.topup)) as FinanceReconciliation;
    expect(late.outcome).toBe("MANUAL_REVIEW");
    expect(late.refundId).toBeTruthy();
    expect(late).not.toHaveProperty("replacementInvoiceId");
    expect(f.invoices).toHaveLength(count);
    expect(f.periods.filter(row => row.invoiceId === ids.invoice)).toHaveLength(0);
  });
  it.each(["2000", "2500"])("a full late RENEWAL of %s outranks excess and preserves its applied period on new-key review", amount => {
    const invoice = f.invoices[3];
    const payment = recorded(invoice.id, amount);
    const first = f.execute(reconcile(payment)) as FinanceReconciliation;
    expect(first.outcome).toBe("LATE_RENEWAL_NEW_PERIOD");
    expect(first.periodId).toBeTruthy();
    expect(first.payment.unallocated.amountMinor).toBe(amount === "2500" ? "500" : "0");
    expect(f.execute(reconcile(payment))).toEqual(first);
    expect(f.periods.filter(row => row.invoiceId === invoice.id)).toHaveLength(1);
  });
  it("a full late RENEWAL may include an available old partial without spending more than 20", () => {
    const invoice = f.invoices[0];
    invoice.purpose = "RENEWAL";
    f.execute(reconcile(ids.partial));
    invoice.dueAt = new Date(Date.now() - 1000).toISOString();
    const payment = recorded(invoice.id, "2500");
    const result = f.execute(reconcile(payment)) as FinanceReconciliation;
    expect(result.outcome).toBe("LATE_RENEWAL_NEW_PERIOD");
    expect(result.payment.unallocated.amountMinor).toBe("1700");
    expect(f.payments.find(row => row.id === ids.partial)!.unallocated.amountMinor).toBe("0");
    expect(invoice.allocated.amountMinor).toBe("2000");
    expect((f.execute(reconcile(ids.partial)) as FinanceReconciliation).periodId).toBe(result.periodId);
    expect(f.periods.filter(row => row.invoiceId === invoice.id)).toHaveLength(1);
  });
  it.each(["PLATFORM_BLOCK", "OWNER_CANCELLED", "DELETING"])("late renewal under %s cannot create coverage", condition => {
    if (condition === "PLATFORM_BLOCK") restrictions = [condition];
    else lifecycle = condition;
    const invoice = f.invoices[3];
    const payment = recorded(invoice.id);
    const before = ledgerSnapshot();
    const result = f.execute(reconcile(payment)) as FinanceReconciliation;
    expect(result.outcome).toBe("MANUAL_REVIEW");
    expect(result.periodId).toBeUndefined();
    expect(ledgerSnapshot()).toEqual(before);
  });
  it("owner pause does not prohibit a full late renewal", () => {
    restrictions = ["OWNER_PAUSE"];
    const payment = recorded(f.invoices[3].id);
    expect((f.execute(reconcile(payment)) as FinanceReconciliation).outcome).toBe("LATE_RENEWAL_NEW_PERIOD");
  });
  it("confirmed partial before the deadline is read without a new confirmation or mutation", () => {
    f.execute(reconcile(ids.partial));
    const before = ledgerSnapshot();
    expect((f.execute(reconcile(ids.partial)) as FinanceReconciliation).outcome).toBe("PARTIAL_WAITING");
    expect(ledgerSnapshot()).toEqual(before);
    f.invoices[0].dueAt = new Date(Date.now() - 1000).toISOString();
    const original = structuredClone(f.payments[0]);
    const reserved = f.execute(reconcile(ids.partial)) as FinanceReconciliation;
    expect(reserved.refundId).toBeTruthy();
    expect(reserved.payment.confirmedAt).toBe(original.confirmedAt);
    expect(reserved.payment.confirmedBy).toBe(original.confirmedBy);
  });
  it("every applied contributor returns the same period ID on a new command", () => {
    f.execute(reconcile(ids.partial));
    const settled = f.execute(reconcile(ids.topup)) as FinanceReconciliation;
    for (const payment of [ids.partial, ids.topup]) {
      const answer = f.execute(reconcile(payment)) as FinanceReconciliation;
      expect(answer.outcome).toBe("PAID");
      expect(answer.periodId).toBe(settled.periodId);
    }
    expect(f.periods.filter(row => row.invoiceId === ids.invoice)).toHaveLength(1);
  });
  it.each(["PAID", "VOID", "PSP"])("a new wire receipt on %s is review, without an invented settlement or return", condition => {
    const invoice = f.invoices[0];
    if (condition === "PSP") invoice.paymentMethod = "PSP";
    else invoice.state = condition;
    const payment = recorded(invoice.id);
    const before = ledgerSnapshot();
    const result = f.execute(reconcile(payment)) as FinanceReconciliation;
    expect(result.outcome).toBe("MANUAL_REVIEW");
    expect(result.refundId).toBeUndefined();
    expect(result.periodId).toBeUndefined();
    expect(ledgerSnapshot()).toEqual(before);
  });
});

describe("creation facts, replacements and verified time", () => {
  it("closed creation is a separate OPEN invoice context, not a VOID synonym", () => {
    const payment = f.payments.find(row => row.sourceReference === "Closed creation")!;
    const invoice = f.invoices.find(row => row.id === payment.invoiceId)!;
    expect(invoice.state).toBe("OPEN");
    const result = f.execute(reconcile(payment.id)) as FinanceReconciliation;
    expect(result.outcome).toBe("CLOSED_CREATION_REFUND_REQUIRED");
    expect(result.refundId).toBeTruthy();
    expect(result.replacementInvoiceId).toBeUndefined();
    expect(result.payment.confirmedAt).toBeUndefined();
    expect(f.periods.filter(row => row.invoiceId === invoice.id)).toHaveLength(0);
  });
  it("timely full money can cover an AUTO_CLOSED creation without changing it into a late receipt", () => {
    const invoice = f.invoices[0];
    const deadline = new Date(Date.now() - 1000).toISOString();
    invoice.dueAt = deadline;
    Object.assign(f.creationFacts.get(invoice.id)!, { lifecycle: "AUTO_CLOSED", deadlineAt: deadline });
    const payment = recorded(invoice.id, "2000", new Date(Date.parse(deadline) - 1000).toISOString());
    const result = f.execute(reconcile(payment)) as FinanceReconciliation;
    expect(result.outcome).toBe("PAID");
    expect(result.refundId).toBeUndefined();
    expect(f.periods.find(row => row.id === result.periodId)?.state).toBe("GRANTED");
  });
  it("an expired creation cannot mint another invoice or extend its deadline", () => {
    const invoice = f.invoices[4];
    f.creationFacts.get(invoice.id)!.deadlineAt = new Date(Date.now() - 1000).toISOString();
    const count = f.invoices.length;
    const payment = recorded(invoice.id);
    const result = f.execute(reconcile(payment)) as FinanceReconciliation;
    expect(result.outcome).toBe("CLOSED_CREATION_REFUND_REQUIRED");
    expect(result.replacementInvoiceId).toBeUndefined();
    expect(f.invoices).toHaveLength(count);
  });
  it("reuses one replacement with fresh dates and never grants coverage on the superseded source", () => {
    const invoice = f.invoices[4];
    const creation = f.creationFacts.get(invoice.id)!;
    creation.deadlineAt = new Date(Date.now() + 3600000).toISOString();
    const first = f.execute(reconcile(f.payments.find(row => row.sourceReference === "Late initial")!.id)) as FinanceReconciliation;
    const replacement = f.invoices.find(row => row.id === first.replacementInvoiceId)!;
    expect(replacement.dueAt).toBe(creation.deadlineAt);
    expect(Date.parse(replacement.dueAt)).toBeGreaterThan(Date.parse(replacement.issuedAt));
    expect(replacement.allocated.amountMinor).toBe("0");
    expect(replacement.matchedUnallocated.amountMinor).toBe("0");
    const count = f.invoices.length;
    const second = recorded(invoice.id, "2000", new Date(Date.parse(invoice.dueAt) - 1000).toISOString());
    const repeated = f.execute(reconcile(second)) as FinanceReconciliation;
    expect(repeated.outcome).toBe("LATE_INITIAL_REFUND_AND_REINVOICE");
    expect(repeated.replacementInvoiceId).toBe(replacement.id);
    expect(repeated.refundId).not.toBe(first.refundId);
    expect(f.invoices).toHaveLength(count);
    expect(f.periods.filter(row => row.invoiceId === invoice.id)).toHaveLength(0);
    const earlier = recorded(replacement.id, "2000", new Date(Date.parse(replacement.issuedAt) - 1).toISOString());
    const before = ledgerSnapshot();
    expect((f.execute(reconcile(earlier)) as FinanceReconciliation).outcome).toBe("MANUAL_REVIEW");
    expect(ledgerSnapshot()).toEqual(before);
    const timely = recorded(replacement.id);
    const covered = f.execute(reconcile(timely)) as FinanceReconciliation;
    expect(covered.outcome).toBe("PAID");
    expect(f.periods.find(row => row.id === covered.periodId)?.invoiceId).toBe(replacement.id);
  });

});

it("DAY and unlinked observations remain manual review until an actual wire confirmation", () => {
  expect(f.payments.find(row => row.id === ids.day)!.state).toBe("MANUAL_REVIEW");
  expect(f.payments.find(row => row.id === ids.unmatched)!.state).toBe("MANUAL_REVIEW");
  const row = f.execute({ action: "record", actorId: actor, key: crypto.randomUUID(), body: {
    bankReference: "unlinked/exact", providerAccountId: "mock-bank", payerRef: "mock-payer", evidenceReference: "mock/evidence",
    amount: { amountMinor: "2000", currency: "EUR", exponent: 2 }, occurredPrecision: "EXACT", occurredAt: new Date().toISOString(),
  } }) as FinancePayment;
  expect(row.state).toBe("MANUAL_REVIEW");
  expect(row.confirmedAt).toBeUndefined();
});


// Refinements have no list endpoint; include admission records to catch writes before a refusal.
const admissionSnapshot = () => structuredClone({
  ledger: ledgerSnapshot(), unmatched: f.unmatched,
  refinements: Reflect.get(f, "refinements"), sources: Reflect.get(f, "wireSources"), commands: Reflect.get(f, "receipts"),
});
type Registration = Extract<FinanceCommand, { action: "record" | "recordUnmatched" }>;
function registration(action: Registration["action"]): Registration {
  return { action, actorId: actor, key: crypto.randomUUID(), body: {
    bankReference: "statement-unique-entry", providerAccountId: "mock-bank", payerRef: "mock-payer",
    evidenceReference: "mock/evidence", amount: { amountMinor: "1200", currency: "EUR", exponent: 2 },
    occurredPrecision: "EXACT", occurredAt: new Date().toISOString(),
    ...(action === "record" ? { invoiceId: ids.invoice } : { evidenceDigest: "a".repeat(64) }),
  } };
}

describe("WIRE fact admission and resource replay", () => {
  it.each(["record", "recordUnmatched"].flatMap(action => ["EXACT", "DAY"].map(precision => ({ action, precision }))))(
    "refuses future $precision at $action before any fact, receipt or source binding", ({ action, precision }) => {
      const command = registration(action as Registration["action"]);
      if (precision === "EXACT") command.body.occurredAt = new Date(Date.now() + 3600000).toISOString();
      else {
        delete command.body.occurredAt;
        command.body.occurredPrecision = "DAY";
        command.body.occurredNotBefore = new Date(Date.now() + 3600000).toISOString();
        command.body.occurredBefore = new Date(Date.now() + 7200000).toISOString();
      }
      const before = admissionSnapshot();
      expect(() => f.execute(command)).toThrow(expect.objectContaining({ status: 400, code: "VALIDATION_FAILED" }));
      expect(admissionSnapshot()).toEqual(before);
      // A refused registration has not consumed this key or source pair.
      if (precision === "EXACT") command.body.occurredAt = new Date().toISOString();
      else command.body.occurredNotBefore = new Date(Date.now() - 3600000).toISOString();
      const accepted = f.execute(command);
      expect(accepted).toHaveProperty("id");
      expect(f.payments).toHaveLength(before.ledger.payments.length + 1);
    },
  );

  it("refuses a future refinement before storing evidence or a command receipt", () => {
    const payment = f.payments.find(row => row.id === ids.day)!;
    const command: FinanceCommand = { action: "refine", actorId: actor, key: crypto.randomUUID(), id: payment.id,
      body: { confirmed: true, occurredPrecision: "EXACT", occurredAt: new Date(Date.now() + 1800000).toISOString(),
        payerRef: payment.payerRef!, evidenceRef: "mock/evidence", digest: "b".repeat(64) } };
    const before = admissionSnapshot();
    expect(() => f.execute(command)).toThrow(expect.objectContaining({ status: 400, code: "SETTLEMENT_CASE_CONFLICT" }));
    expect(admissionSnapshot()).toEqual(before);
    command.body.occurredAt = payment.occurredNotBefore!;
    expect(f.execute(command)).toHaveProperty("evidenceId");
  });

  it.each(["missing", "foreign"])("does not fall back to original evidence for a %s refinement ID", kind => {
    let evidenceId: string = crypto.randomUUID();
    if (kind === "foreign") {
      const day = f.payments.find(row => row.id === ids.day)!;
      const result = f.execute({ action: "refine", actorId: actor, key: crypto.randomUUID(), id: day.id,
        body: { confirmed: true, occurredPrecision: "EXACT", occurredAt: day.occurredNotBefore!,
          payerRef: day.payerRef!, evidenceRef: "mock/evidence", digest: "b".repeat(64) } });
      if (!("evidenceId" in result)) throw new Error("Expected the refinement receipt");
      evidenceId = result.evidenceId;
    }
    const before = admissionSnapshot();
    expect(() => f.execute(reconcile(ids.partial, { evidenceId })))
      .toThrow(expect.objectContaining({ status: 400, code: "SETTLEMENT_CASE_CONFLICT" }));
    expect(admissionSnapshot()).toEqual(before);
  });

  it("returns the current fact for one source pair and cannot use two copies of 12 to close 20", () => {
    const command = registration("record");
    const count = f.payments.length;
    const first = f.execute(command) as FinancePayment;
    expect((f.execute(reconcile(first.id)) as FinanceReconciliation).outcome).toBe("PARTIAL_WAITING");
    const before = ledgerSnapshot();
    const reordered = Object.fromEntries(Object.entries(command.body).reverse()) as RecordReceipt;
    const repeated = f.execute({ ...command, key: crypto.randomUUID(), body: reordered }) as FinancePayment;
    expect(repeated).toMatchObject({ id: first.id, state: "CONFIRMED", matchedUnallocated: { amountMinor: "1200" } });
    expect(ledgerSnapshot()).toEqual(before);
    expect(f.payments).toHaveLength(count + 1);
    expect((f.execute(reconcile(repeated.id)) as FinanceReconciliation).outcome).toBe("PARTIAL_WAITING");
    expect(f.invoices[0].remaining.amountMinor).toBe("800");
    expect(f.periods.filter(row => row.invoiceId === ids.invoice)).toHaveLength(0);
    expect((f.execute(reconcile(ids.topup)) as FinanceReconciliation).outcome).toBe("PAID");
    expect(f.periods.filter(row => row.invoiceId === ids.invoice)).toHaveLength(1);
    expect(f.invoices[0].allocated.amountMinor).toBe("2000");
    expect(f.execute({ ...command, key: crypto.randomUUID() })).toMatchObject({ id: first.id, unallocated: { amountMinor: "0" } });
  });

  it("replays a source registration after assignment without resurrecting its unmatched queue row", () => {
    const command = registration("recordUnmatched");
    const count = f.payments.length;
    const first = f.execute(command) as FinanceUnmatched;
    expect(f.execute({ ...command, key: crypto.randomUUID() })).toMatchObject({ id: first.id, state: "UNMATCHED" });
    const assigned = f.execute({ action: "assign", actorId: actor, key: crypto.randomUUID(), id: first.id,
      body: { confirmed: true, invoiceId: ids.invoice, payerRef: "mock-payer", evidenceReference: "assignment/proof", evidenceDigest: "b".repeat(64) } });
    expect(assigned).toMatchObject({ id: first.id, invoiceId: ids.invoice, state: "OBSERVED" });
    const before = ledgerSnapshot();
    expect(f.execute({ ...command, key: crypto.randomUUID() })).toMatchObject({
      id: first.id, state: "ASSIGNED", assignedTenantId: ids.company, paymentFactId: first.id,
    });
    expect(ledgerSnapshot()).toEqual(before);
    expect(f.unmatched.some(row => row.id === first.id)).toBe(false);
    expect(f.payments).toHaveLength(count + 1);
  });

  it.each(["record", "recordUnmatched"].flatMap(action =>
    ["amount", "payerRef", "evidenceReference", "occurredAt", action === "record" ? "invoiceId" : "evidenceDigest"]
      .map(field => ({ action, field })),
  ))("refuses changed $field on the registered $action source before mutation", ({ action, field }) => {
    const command = registration(action as Registration["action"]);
    f.execute(command);
    const patches: Record<string, Partial<RecordReceipt>> = {
      amount: { amount: { amountMinor: "1201", currency: "EUR", exponent: 2 } },
      payerRef: { payerRef: "different-payer" }, evidenceReference: { evidenceReference: "different/proof" },
      occurredAt: { occurredAt: new Date(Date.now() - 3600000).toISOString() },
      invoiceId: { invoiceId: f.invoices[1].id }, evidenceDigest: { evidenceDigest: "b".repeat(64) },
    };
    const before = admissionSnapshot();
    expect(() => f.execute({ ...command, key: crypto.randomUUID(), body: { ...command.body, ...patches[field] } }))
      .toThrow(expect.objectContaining({ status: 409, code: "FINANCIAL_FACT_CONFLICT" }));
    expect(admissionSnapshot()).toEqual(before);
  });
});

it("anchors D247 to manual confirmation and clamps January 31 to February 28 without moving on replay", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-31T12:34:56.789Z"));
  f = new MockAdminFinance(() => [{ id: ids.company, name: "Northwind", lifecycle, restrictions }], () => ({ id: actor, globalRole: role }));
  const invoice = f.invoices[3];
  const payment = recorded(invoice.id, "2500");
  const first = f.execute(reconcile(payment)) as FinanceReconciliation;
  const period = f.periods.find(row => row.id === first.periodId)!;
  expect(first.outcome).toBe("LATE_RENEWAL_NEW_PERIOD");
  expect(period).toMatchObject({ startsAt: "2027-01-31T12:34:56.789Z", confirmedAt: "2027-01-31T12:34:56.789Z",
    endsAt: "2027-02-28T12:34:56.789Z", anchorDay: 31 });
  expect(first.payment.confirmedAt).toBe(period.startsAt);
  const before = ledgerSnapshot();
  vi.advanceTimersByTime(86400000);
  expect(f.execute(reconcile(payment))).toEqual(first);
  expect(ledgerSnapshot()).toEqual(before);
});
