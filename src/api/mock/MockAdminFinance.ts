import {
  financeCommandPath,
  financeCommandProblem,
  parseFinancePage,
  financeHeaders,
  financeInstant,
  financeReference,
  financeVersion,
  financeUuid,
  parseFinanceResult,
  type FinanceCollection,
  type FinanceCommand,
  type FinanceCompany,
  type FinanceDispute,
  type FinanceInvoice,
  type FinancePage,
  type FinancePayment,
  type FinancePeriod,
  type FinanceQuery,
  type FinanceRefund,
  type FinanceReconciliation,
  type FinanceResult,
  type FinanceRows,
  type RecordReceipt,
  type FinanceUnmatched,
} from "../adminFinance";
import type { Money } from "../tenants";
import { MockProblemError, MOCK_TENANT_IDS, wireSla } from "./MockTenantServer";
/** This mock backend keeps evidence and command receipts in memory, never browser storage. */
export const FINANCE_IDS = {
  company: MOCK_TENANT_IDS.northwind,
  invoice: "51700000-0000-4000-8000-000000000001",
  partial: "51700000-0000-4000-8000-000000000011",
  topup: "51700000-0000-4000-8000-000000000012",
  excess: "51700000-0000-4000-8000-000000000013",
  day: "51700000-0000-4000-8000-000000000014",
  unmatched: "51700000-0000-4000-8000-000000000021",
  refund: "51700000-0000-4000-8000-000000000031",
  pspRefund: "51700000-0000-4000-8000-000000000034",
  dispute: "51700000-0000-4000-8000-000000000041",
  moneyFact: "51700000-0000-4000-8000-000000000042",
} as const;
const id = () => crypto.randomUUID();
const money = (amount: string): Money => ({ amountMinor: amount, currency: "EUR", exponent: 2 });
const denied = (code = "SCOPE_DENIED", status = 403): never => { throw new MockProblemError(status, code, "The financial action was refused."); };
const fail = (): never => denied("VALIDATION_FAILED", 400);
const nowIso = () => new Date().toISOString();
const wireFingerprint = (body: RecordReceipt, unmatched: boolean) => JSON.stringify({
  bankReference: body.bankReference, providerAccountId: body.providerAccountId,
  amount: [body.amount.amountMinor, body.amount.currency, body.amount.exponent],
  payerRef: body.payerRef ?? "", invoiceId: unmatched ? null : body.invoiceId ?? null,
  evidenceReference: body.evidenceReference, evidenceDigest: unmatched ? body.evidenceDigest : null,
  occurredPrecision: body.occurredPrecision, occurredAt: body.occurredAt ?? null,
  occurredNotBefore: body.occurredNotBefore ?? null, occurredBefore: body.occurredBefore ?? null,
});
// The administrative DTO names the policy; the shared mock calendar remains a fixture.
const financeWireSla = (at: number) => ({ ...wireSla(at), businessCalendarId: "WIRE_RETURN_ES_V1" });
export class MockAdminFinance {
  readonly payments: FinancePayment[] = [];
  readonly unmatched: FinanceUnmatched[] = [];
  readonly invoices: FinanceInvoice[] = [];
  readonly refunds: FinanceRefund[] = [];
  readonly disputes: FinanceDispute[] = [];
  readonly periods: FinancePeriod[] = [];
  // Each demo INITIAL invoice represents its own creation attempt, not a VOID invoice.
  readonly creationFacts = new Map<string, { lifecycle: string; deadlineAt: string; invoiceValidityMs: number }>();
  private applied = new Map<string, { periodId: string; lateRenewal: boolean }>();
  private receipts = new Map<string, {
    fingerprint: string;
    result: FinanceResult;
  }>();
  // The immutable registration stays separate from its changing financial projection.
  private wireSources = new Map<string, {
    fingerprint: string; paymentId: string; unmatched?: FinanceUnmatched;
  }>();
  private evidence = new Map<string, string>();
  private refinements = new Map<string, {
    payment: string;
    evidence: string;
    occurredAt: string;
  }>();
  private returnIds = new Map<string, Pick<FinanceReconciliation, "refundId" | "outcome" | "replacementInvoiceId">>();
  private submissions = new Map<string, string>();
  constructor(private companies: () => FinanceCompany[], private actor: () => {
    id: string;
    globalRole?: string;
  }) {
    const now = Date.now();
    const invoice = (suffix: number, purpose = "INITIAL", state = "OPEN"): FinanceInvoice => ({
      id: suffix === 1 ? FINANCE_IDS.invoice : `51700000-0000-4000-8000-${String(suffix).padStart(12, "0")}`,
      tenantId: FINANCE_IDS.company, number: `WIRE-517-${suffix}`, purpose, state,
      planVersionId: "51700000-0000-4000-8000-000000000099", version: "1", paymentMethod: "WIRE",
      buyer: { name: "Northwind" }, seller: { legalName: "Mock seller" }, lines: [],
      total: money("2000"), allocated: money("0"), matchedUnallocated: money("0"), remaining: money("2000"),
      issuedAt: new Date(now - 86400000).toISOString(), dueAt: new Date(now + 86400000).toISOString(),
    });
    this.invoices.push(invoice(1), invoice(2), invoice(3), invoice(4, "RENEWAL"), invoice(5), invoice(6));
    this.invoices[3].dueAt = new Date(now - 3600000).toISOString();
    this.invoices[4].dueAt = new Date(now - 3600000).toISOString();
    for (const invoice of this.invoices.filter(row => row.purpose === "INITIAL")) {
      this.creationFacts.set(invoice.id, {
        lifecycle: invoice === this.invoices[5] ? "OWNER_CANCELLED" : "AWAITING_PAYMENT",
        deadlineAt: new Date(now + 7 * 86400000).toISOString(),
        invoiceValidityMs: 86400000,
      });
    }
    const payment = (paymentId: string, bank: string, amount: string, inv: FinanceInvoice, precision = "EXACT"): FinancePayment => ({
      id: paymentId, source: "WIRE", sourceReference: bank, providerAccountId: "mock-bank", payerRef: "mock-payer",
      amount: money(amount), unallocated: money(amount), matchedUnallocated: money("0"), state: precision === "EXACT" ? "OBSERVED" : "MANUAL_REVIEW",
      observedAt: nowIso(), invoiceId: inv.id, occurredPrecision: precision,
      ...(precision === "EXACT" ? { occurredAt: nowIso(), reconciliationTargetAt: new Date(now + 86400000).toISOString() }
        : { occurredNotBefore: new Date(now - 3600000).toISOString(), occurredBefore: new Date(now + 3600000).toISOString() }),
    });
    this.payments.push(payment(FINANCE_IDS.partial, "Partial 12 of 20", "1200", this.invoices[0]), payment(FINANCE_IDS.topup, "Top-up 8 of 20", "800", this.invoices[0]), payment(FINANCE_IDS.excess, "First payment 25 of 20", "2500", this.invoices[1]), payment(FINANCE_IDS.day, "Day precision", "2000", this.invoices[2], "DAY"), payment(id(), "Late renewal", "2000", this.invoices[3]), payment(id(), "Late initial", "2000", this.invoices[4]), payment(id(), "Closed creation", "2000", this.invoices[5]));
    for (const p of this.payments)
      this.evidence.set(p.id, "mock/evidence");
    this.unmatched.push({
      id: FINANCE_IDS.unmatched, bankReference: "Unassigned bank receipt", amount: money("2000"),
      providerAccountId: "mock-bank", evidenceReference: "mock/evidence", evidenceDigest: "a".repeat(64),
      occurredPrecision: "EXACT", occurredAt: nowIso(), state: "UNMATCHED", observedAt: nowIso()
    });
    const unassigned = this.unmatched[0];
    this.payments.push({ ...unassigned, id: unassigned.id, source: "WIRE", sourceReference: unassigned.bankReference, state: "MANUAL_REVIEW", unallocated: unassigned.amount, matchedUnallocated: money("0") });
    this.evidence.set(unassigned.id, unassigned.evidenceReference);
    this.refunds.push({
      id: FINANCE_IDS.refund, tenantId: FINANCE_IDS.company, invoiceId: this.invoices[0].id,
      paymentId: FINANCE_IDS.partial, paymentIds: [FINANCE_IDS.partial], kind: "SUBSCRIPTION_FULL", state: "REQUESTED",
      amount: money("2000"), version: "1", sourceMethod: "WIRE", requestedAt: nowIso(),
      requestedBy: "51700000-0000-4000-8000-000000000098", reason: "Billing error", reasonCode: "BILLING_ERROR",
      awaitingEvidence: true, overdue: false, feeBearer: "TASKA"
    });
    this.refunds.push({ ...structuredClone(this.refunds[0]), id: "51700000-0000-4000-8000-000000000032", state: "UNKNOWN", version: "4", awaitingEvidence: false, ...financeWireSla(now - 7200000), submittedAt: new Date(now - 3600000).toISOString() }, { ...structuredClone(this.refunds[0]), id: "51700000-0000-4000-8000-000000000033", state: "FAILED", version: "3", sourceMethod: "PSP", feeBearer: undefined });
    this.submissions.set("51700000-0000-4000-8000-000000000032", "mock/original-refund");
    const disputeInvoice = invoice(7, "RENEWAL", "PAID");
    disputeInvoice.paymentMethod = "PSP";
    const refundInvoice = invoice(8, "RENEWAL", "PAID");
    Object.assign(refundInvoice, { paymentMethod: "PSP", allocated: money("2000"), remaining: money("0") });
    this.invoices.push(disputeInvoice, refundInvoice);
    this.refunds.push({
      id: FINANCE_IDS.pspRefund, tenantId: FINANCE_IDS.company, invoiceId: refundInvoice.id,
      paymentId: "51700000-0000-4000-8000-000000000096", paymentIds: ["51700000-0000-4000-8000-000000000096"],
      kind: "SUBSCRIPTION_FULL", state: "APPROVED", amount: money("2000"), version: "2", sourceMethod: "PSP",
      requestedAt: nowIso(), decidedAt: nowIso(), requestedBy: "51700000-0000-4000-8000-000000000098",
      reason: "Service failure", reasonCode: "SERVICE_FAILURE", awaitingEvidence: false, overdue: false,
    });
    this.periods.push({
      id: id(), tenantId: FINANCE_IDS.company, invoiceId: disputeInvoice.id,
      planVersionId: disputeInvoice.planVersionId, startsAt: new Date(now - 86400000).toISOString(),
      endsAt: new Date(now + 28 * 86400000).toISOString(), anchorDay: 1, state: "GRANTED", confirmedAt: nowIso(), paymentSource: "PSP"
    });
    this.disputes.push({
      id: FINANCE_IDS.dispute, tenantId: FINANCE_IDS.company, invoiceId: disputeInvoice.id,
      paymentId: "51700000-0000-4000-8000-000000000097", amount: money("2000"), chargebackAmount: money("500"),
      affectsCurrentCoverage: true, state: "NEEDS_REVIEW", openedAt: nowIso(), version: "1"
    });
  }
  private monthAfter(iso: string): string {
    const date = new Date(iso);
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + 1);
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, last));
    return date.toISOString();
  }
  private authorized() {
    if (this.actor().globalRole !== "GLOBAL_ADMIN")
      denied();
  }
  list<K extends FinanceCollection>(q: FinanceQuery & {
    collection: K;
  }): FinancePage<FinanceRows[K]> {
    this.authorized();
    const all: Record<FinanceCollection, unknown[]> = {
      companies: this.companies().filter(x => x.lifecycle !== "DELETED"), receipts: this.payments, unmatched: this.unmatched,
      invoices: this.invoices, refunds: this.refunds, disputes: this.disputes, periods: this.periods,
    };
    let rows = all[q.collection] as Record<string, unknown>[];
    if (!["companies", "receipts", "unmatched"].includes(q.collection)) {
      if (!financeUuid(q.tenantId))
        fail();
      rows = rows.filter(x => x.tenantId === q.tenantId && (!q.invoiceId || x.invoiceId === q.invoiceId));
    }
    if (q.collection === "refunds" || q.collection === "disputes") {
      const time = q.collection === "refunds" ? "requestedAt" : "openedAt";
      rows = [...rows].sort((a, b) => Date.parse(String(b[time])) - Date.parse(String(a[time])) ||
        String(b.id).localeCompare(String(a.id)));
    }
    const bound = `${this.actor().id}:${q.collection}:${q.tenantId ?? ""}:${q.invoiceId ?? ""}:`;
    const start = q.cursor ? q.cursor.startsWith(bound) ? Number(q.cursor.slice(bound.length)) : fail() : 0;
    const limit = q.limit ?? 50;
    if (!Number.isInteger(start) || start < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100)
      fail();
    return parseFinancePage(q.collection, { items: rows.slice(start, start + limit), nextCursor: start + limit < rows.length ? `${bound}${start + limit}` : null }, q.tenantId);
  }
  invoice(tenantId: string, invoiceId: string): FinanceInvoice {
    this.authorized();
    return structuredClone(this.invoices.find(x => x.id === invoiceId && x.tenantId === tenantId) ?? denied("RESOURCE_NOT_FOUND", 404));
  }
  execute(c: FinanceCommand): FinanceResult {
    this.authorized();
    if (this.actor().id !== c.actorId)
      denied();
    financeCommandPath(c);
    financeHeaders(c);
    if (financeCommandProblem(c))
      fail();
    const fingerprint = JSON.stringify(c);
    const key = `${c.actorId}:${c.key}`;
    const old = this.receipts.get(key);
    if (old) {
      if (old.fingerprint !== fingerprint)
        denied("IDEMPOTENCY_CONFLICT", 409);
      return structuredClone(old.result);
    }
    const result = parseFinanceResult(c, this.change(c));
    this.receipts.set(key, { fingerprint, result: structuredClone(result) });
    return result;
  }
  private change(c: FinanceCommand): FinanceResult {
    const now = nowIso();
    if (c.action === "record" || c.action === "recordUnmatched") {
      const b = structuredClone(c.body);
      if (!financeReference(b.bankReference, 200) || !financeReference(b.providerAccountId, 200) ||
          (b.payerRef !== undefined && !financeReference(b.payerRef, 200))) fail();
      if (!financeReference(b.evidenceReference, 300) || BigInt(b.amount.amountMinor) <= 0n || b.amount.currency !== "EUR" || b.amount.exponent !== 2)
        fail();
      if (b.occurredPrecision === "EXACT" ? !financeInstant(b.occurredAt ?? "") : b.occurredPrecision !== "DAY" || !financeInstant(b.occurredNotBefore ?? "") || !financeInstant(b.occurredBefore ?? "") || Date.parse(b.occurredBefore ?? "") <= Date.parse(b.occurredNotBefore ?? "") || Date.parse(b.occurredBefore ?? "") - Date.parse(b.occurredNotBefore ?? "") > 26 * 3600000)
        fail();
      const occurred = b.occurredPrecision === "EXACT" ? b.occurredAt : b.occurredNotBefore;
      if (Date.parse(occurred!) > Date.parse(now)) fail();
      if (c.action === "record" && !b.payerRef) fail();
      if (c.action === "recordUnmatched" && !/^[a-f0-9]{64}$/.test(b.evidenceDigest ?? "")) fail();
      const sourceKey = JSON.stringify([b.providerAccountId, b.bankReference]);
      const fingerprint = wireFingerprint(b, c.action === "recordUnmatched");
      const source = this.wireSources.get(sourceKey);
      if (source) {
        if (source.fingerprint !== fingerprint) denied("FINANCIAL_FACT_CONFLICT", 409);
        const payment = this.payments.find(row => row.id === source.paymentId) ?? denied("RESOURCE_NOT_FOUND", 404);
        if (c.action === "recordUnmatched" && source.unmatched) {
          const invoice = this.invoices.find(row => row.id === payment.invoiceId);
          return { ...source.unmatched, state: invoice ? "ASSIGNED" : "UNMATCHED",
            ...(payment.payerRef ? { payerRef: payment.payerRef } : {}),
            ...(invoice ? { assignedTenantId: invoice.tenantId, paymentFactId: payment.id } : {}) };
        }
        return payment;
      }
      if (c.action === "recordUnmatched") {
        const row: FinanceUnmatched = { ...b, id: id(), state: "UNMATCHED", observedAt: now, evidenceDigest: b.evidenceDigest!, amount: b.amount };
        this.unmatched.push(row);
        this.payments.push({ ...row, source: "WIRE", sourceReference: row.bankReference, state: "MANUAL_REVIEW", unallocated: row.amount, matchedUnallocated: money("0") });
        this.evidence.set(row.id, row.evidenceReference);
        this.wireSources.set(sourceKey, { fingerprint, paymentId: row.id, unmatched: row });
        return row;
      }
      if (b.invoiceId && !this.invoices.some(x => x.id === b.invoiceId))
        denied("RESOURCE_NOT_FOUND", 404);
      const row: FinancePayment = {
        ...b, id: id(), source: "WIRE", sourceReference: b.bankReference,
        state: b.invoiceId && b.occurredPrecision === "EXACT" ? "OBSERVED" : "MANUAL_REVIEW",
        observedAt: now, amount: b.amount, unallocated: b.amount, matchedUnallocated: money("0")
      };
      this.payments.push(row);
      this.evidence.set(row.id, b.evidenceReference);
      this.wireSources.set(sourceKey, { fingerprint, paymentId: row.id });
      return row;
    }
    if (c.action === "assign") {
      const row = this.unmatched.find(x => x.id === c.id) ?? denied("RESOURCE_NOT_FOUND", 404);
      if (row.state !== "UNMATCHED")
        denied("INVALID_STATE", 409);
      const inv = this.invoices.find(x => x.id === c.body.invoiceId) ?? denied("RESOURCE_NOT_FOUND", 404);
      if ((row.payerRef !== undefined && c.body.payerRef !== row.payerRef) || !c.body.payerRef)
        denied("EVIDENCE_MISMATCH", 422);
      const payment: FinancePayment = {
        ...row, id: row.id, source: "WIRE", sourceReference: row.bankReference,
        invoiceId: inv.id, payerRef: c.body.payerRef,
        state: row.occurredPrecision === "EXACT" ? "OBSERVED" : "MANUAL_REVIEW", unallocated: row.amount, matchedUnallocated: money("0")
      };
      const original = this.payments.find(p => p.id === payment.id);
      if (original)
        Object.assign(original, payment);
      else
        this.payments.push(payment);
      this.evidence.set(payment.id, row.evidenceReference);
      this.unmatched.splice(this.unmatched.indexOf(row), 1);
      return payment;
    }
    if (c.action === "refine") {
      const row = this.payments.find(x => x.id === c.id) ?? denied("RESOURCE_NOT_FOUND", 404);
      const b = c.body;
      if (financeInstant(b.occurredAt) && Date.parse(b.occurredAt) > Date.parse(now))
        denied("SETTLEMENT_CASE_CONFLICT", 400);
      if (row.occurredPrecision !== "DAY" || !financeInstant(b.occurredAt) || Date.parse(b.occurredAt) < Date.parse(row.occurredNotBefore ?? "") || Date.parse(b.occurredAt) >= Date.parse(row.occurredBefore ?? "") || b.payerRef !== row.payerRef || !/^[a-f0-9]{64}$/.test(b.digest))
        denied("EVIDENCE_MISMATCH", 422);
      const evidenceId = id();
      this.refinements.set(evidenceId, { payment: row.id, evidence: b.evidenceRef, occurredAt: b.occurredAt });
      return { ...b, evidenceId, sourceFactId: row.id, verifiedBy: c.actorId, verifiedAt: now };
    }
    if (c.action === "reconcile") return this.reconcile(c, now);
    if (c.action === "excess") {
      const p = this.payments.find(x => x.id === c.body.paymentFactId) ?? denied("RESOURCE_NOT_FOUND", 404);
      const inv = this.invoices.find(x => x.id === p.invoiceId) ?? denied("RESOURCE_NOT_FOUND", 404);
      if (inv.state !== "PAID" || inv.purpose !== "INITIAL" || p.state !== "CONFIRMED" || BigInt(p.unallocated.amountMinor) <= 0n)
        denied("INVALID_STATE", 409);
      if (this.refunds.some(x => x.kind === "UNALLOCATED_RETURN" && x.paymentId === p.id))
        denied("INVALID_STATE", 409);
      if (!financeReference(this.evidence.get(p.id) ?? "", 300) || !financeReference(p.payerRef ?? ""))
        denied("EVIDENCE_MISMATCH", 422);
      const refund: FinanceRefund = {
        id: id(), tenantId: inv.tenantId, invoiceId: inv.id, paymentId: p.id, paymentIds: [p.id],
        kind: "UNALLOCATED_RETURN", state: "REQUESTED", amount: p.unallocated, sourceMethod: "WIRE", version: "1",
        requestedAt: now, requestedBy: c.actorId, reason: "EXCESS", reasonCode: "EXCESS", awaitingEvidence: false, overdue: false, feeBearer: "TASKA",
        ...financeWireSla(Date.parse(now))
      };
      this.refunds.push(refund);
      return refund;
    }
    if (c.action === "outcome") {
      const d = this.disputes.find(x => x.id === c.id && x.tenantId === c.tenantId) ?? denied("RESOURCE_NOT_FOUND", 404);
      if (d.version !== c.version)
        denied("VERSION_CONFLICT", 412);
      if (!["OPEN", "NEEDS_REVIEW"].includes(d.state))
        denied("INVALID_STATE", 409);
      const loss = c.body.outcome.startsWith("LOST");
      if (loss ? c.body.confirmedMoneyFactId !== FINANCE_IDS.moneyFact : c.body.confirmedMoneyFactId !== undefined)
        denied("EVIDENCE_MISMATCH", 422);
      if (c.body.outcome === "LOST_PARTIAL_COVERAGE_REVOKED" && d.state !== "NEEDS_REVIEW")
        denied("INVALID_STATE", 409);
      d.state = loss ? "LOST" : c.body.outcome === "WON" ? "WON" : "WITHDRAWN";
      Object.assign(d, { finalOutcome: c.body.outcome, resolvedAt: now, affectsCurrentCoverage: false,
        version: String(BigInt(d.version) + 1n), ...(loss ? { confirmedMoneyFactId: c.body.confirmedMoneyFactId } : {}) });
      if (loss)
        for (const p of this.periods.filter(x => x.invoiceId === d.invoiceId))
          p.state = "REVOKED";
      return d;
    }
    const r = this.refunds.find(x => x.id === c.id && x.tenantId === c.tenantId) ?? denied("RESOURCE_NOT_FOUND", 404);
    if (!financeVersion(c.version) || r.version !== c.version)
      denied("VERSION_CONFLICT", 412);
    if (r.kind === "SUBSCRIPTION_FULL" && r.requestedBy === c.actorId)
      denied("INITIATOR_CANNOT_DECIDE", 403);
    if (c.action === "decision") {
      if (r.state !== "REQUESTED" || !c.body.reason.trim())
        denied("INVALID_STATE", 409);
      if (r.kind === "UNALLOCATED_RETURN") {
        if (c.body.decision === "EVIDENCE_COMPLETE" || c.body.evidenceReference)
          fail();
        if (c.body.decision === "REJECT" && !["PAYER_NOT_VERIFIED", "DUPLICATE_REQUEST", "INVALID_BANK_DETAILS", "LEGAL_HOLD"].includes(c.body.reason))
          fail();
      }
      else if (c.body.decision === "EVIDENCE_COMPLETE" || c.body.decision === "APPROVE") {
        if (r.sourceMethod === "WIRE" && !r.evidenceCompletedAt) {
          if (!c.body.evidenceReference)
            fail();
          Object.assign(r, financeWireSla(Date.now()));
          r.awaitingEvidence = false;
        }
        else if (c.body.evidenceReference || c.body.decision === "EVIDENCE_COMPLETE")
          fail();
      }
      if (c.body.decision !== "EVIDENCE_COMPLETE") {
        r.state = c.body.decision === "APPROVE" ? "APPROVED" : "REJECTED";
        r.decidedAt = now;
      }
    }
    else if (c.action === "submit") {
      if (r.state !== "APPROVED")
        denied("INVALID_STATE", 409);
      r.state = "SUBMITTING";
      r.submittedAt = now;
      if (r.sourceMethod !== "WIRE") {
        // `SubscriptionRefunds.dispatch`: the receipt is the SUBMITTING state; the
        // provider's answer is a later version. The typed reference is not kept.
        const receipt = { ...r, version: String(BigInt(r.version) + 1n) };
        r.version = String(BigInt(r.version) + 2n);
        return receipt;
      }
      this.submissions.set(r.id, c.body.externalReference);
    }
    else if (c.action === "confirm") {
      if (!(r.state === "SUBMITTING" || (r.kind === "SUBSCRIPTION_FULL" && r.state === "UNKNOWN")))
        denied("INVALID_STATE", 409);
      if (!financeInstant(c.body.confirmedAt) || Date.parse(c.body.confirmedAt) < Date.parse(r.submittedAt ?? "") || Date.parse(c.body.confirmedAt) > Date.now() || (r.sourceMethod === "WIRE" && this.submissions.get(r.id) !== c.body.externalReference))
        fail();
      r.state = "CONFIRMED";
      r.confirmedAt = c.body.confirmedAt;
    }
    r.version = String(BigInt(r.version) + 1n);
    return r;
  }
  private reconciliation(payment: FinancePayment, invoice: FinanceInvoice,
    applied: { periodId: string; lateRenewal: boolean }): FinanceReconciliation {
    return {
      payment, invoiceId: invoice.id, periodId: applied.periodId,
      outcome: applied.lateRenewal ? "LATE_RENEWAL_NEW_PERIOD"
        : BigInt(payment.unallocated.amountMinor) > 0n ? "EXCESS_REFUND_REQUIRED" : "PAID",
    };
  }

  private reserve(payment: FinancePayment, invoice: FinanceInvoice,
    outcome: FinanceReconciliation["outcome"], replacementInvoiceId?: string): FinanceReconciliation {
    const result = { outcome, refundId: id(), ...(replacementInvoiceId ? { replacementInvoiceId } : {}) };
    this.returnIds.set(payment.id, result);
    // Reserving money does not insert a wire confirmation or rewrite its original author/time.
    return { payment, invoiceId: invoice.id, ...result };
  }

  private reconcile(c: Extract<FinanceCommand, { action: "reconcile" }>, now: string): FinanceReconciliation {
    const p = this.payments.find(row => row.id === c.id) ?? denied("RESOURCE_NOT_FOUND", 404);
    const invoice = this.invoices.find(row => row.id === p.invoiceId) ?? denied("INVOICE_REQUIRED", 422);
    if (c.body.expectedInvoiceId && c.body.expectedInvoiceId !== invoice.id) fail();
    const applied = this.applied.get(p.id);
    if (applied) return this.reconciliation(p, invoice, applied);
    const previous = this.returnIds.get(p.id);
    if (previous) return { payment: p, invoiceId: invoice.id, ...previous };
    const proof = c.body.evidenceId ? this.refinements.get(c.body.evidenceId) : undefined;
    if (c.body.evidenceId ? !proof || proof.payment !== p.id || proof.evidence !== c.body.evidenceReference
      : this.evidence.get(p.id) !== c.body.evidenceReference) denied("SETTLEMENT_CASE_CONFLICT", 400);
    const review = (): FinanceReconciliation => ({ payment: p, invoiceId: invoice.id, outcome: "MANUAL_REVIEW" });
    if (p.occurredPrecision === "DAY" && !proof) return review();
    const occurred = proof?.occurredAt ?? p.occurredAt;
    if (!occurred || !financeInstant(occurred) || Date.parse(occurred) > Date.parse(now))
      return denied("SETTLEMENT_CASE_CONFLICT", 400);
    const late = Date.parse(occurred) > Date.parse(invoice.dueAt);
    const total = BigInt(invoice.total.amountMinor);
    const amount = BigInt(p.amount.amountMinor);
    if (p.confirmedAt) {
      if (Date.parse(now) <= Date.parse(invoice.dueAt))
        return { payment: p, invoiceId: invoice.id, outcome: "PARTIAL_WAITING" };
      return this.reserve(p, invoice, "MANUAL_REVIEW");
    }
    if (invoice.paymentMethod !== "WIRE" || !["OPEN", "PARTIALLY_PAID"].includes(invoice.state)) return review();
    if (invoice.replacesInvoiceId && Date.parse(occurred) < Date.parse(invoice.issuedAt)) return review();
    const matched = this.payments.filter(row => row.invoiceId === invoice.id && row.confirmedAt &&
      BigInt(row.matchedUnallocated.amountMinor) > 0n);
    const availableMatches = matched.filter(row => !this.returnIds.has(row.id) &&
      BigInt(row.unallocated.amountMinor) >= BigInt(row.matchedUnallocated.amountMinor));
    const previousAmount = availableMatches.reduce((sum, row) => sum + BigInt(row.matchedUnallocated.amountMinor), 0n);
    // D246 outranks D247: a late incomplete renewal is reserved even when an older partial is waiting.
    if (invoice.purpose === "RENEWAL" && late && amount < total)
      return this.reserve(p, invoice, "MANUAL_REVIEW");
    const company = this.companies().find(row => row.id === invoice.tenantId);
    const creation = this.creationFacts.get(invoice.id);
    const superseded = this.invoices.some(row => row.replacesInvoiceId === invoice.id);
    if (invoice.purpose === "INITIAL") {
      const timely = !late && creation && Date.parse(occurred) <= Date.parse(creation.deadlineAt);
      const eligible = creation && ["AWAITING_PAYMENT", "AUTO_CLOSED"].includes(creation.lifecycle);
      if (!timely || !eligible || superseded) {
        const open = creation?.lifecycle === "AWAITING_PAYMENT" && Date.parse(now) < Date.parse(creation.deadlineAt);
        if (!open) return this.reserve(p, invoice, "CLOSED_CREATION_REFUND_REQUIRED");
        if (amount < total - previousAmount) return this.reserve(p, invoice, "MANUAL_REVIEW");
        let replacement = this.invoices.find(row => row.replacesInvoiceId === invoice.id);
        if (!replacement) {
          replacement = {
            ...structuredClone(invoice), id: id(), number: `${invoice.number}-R`, replacesInvoiceId: invoice.id,
            issuedAt: now, dueAt: new Date(Math.min(Date.parse(now) + creation.invoiceValidityMs, Date.parse(creation.deadlineAt))).toISOString(),
            state: "OPEN", version: "1", allocated: money("0"), matchedUnallocated: money("0"), remaining: { ...invoice.total },
          };
          this.invoices.push(replacement);
          this.creationFacts.set(replacement.id, { ...creation });
        }
        return this.reserve(p, invoice, "LATE_INITIAL_REFUND_AND_REINVOICE", replacement.id);
      }
    } else if (company?.lifecycle !== "ACTIVE" || (late && company.restrictions.some(value =>
      value === "PLATFORM_BLOCK" || value === "UNSPECIFIED" || value === "UNRECOGNIZED"))) return review();
    if (matched.some(row => this.returnIds.has(row.id) ||
      BigInt(row.unallocated.amountMinor) < BigInt(row.matchedUnallocated.amountMinor)))
      denied("SETTLEMENT_CASE_CONFLICT", 400);
    const remaining = total - previousAmount;
    if (remaining <= 0n) denied("SETTLEMENT_CASE_CONFLICT", 400);
    p.state = "CONFIRMED";
    p.confirmedAt = now;
    p.confirmedBy = c.actorId;
    p.matchedUnallocated = money(String(amount < remaining ? amount : remaining));
    const contributors = [...availableMatches, p];
    const sum = contributors.reduce((value, row) => value + BigInt(row.matchedUnallocated.amountMinor), 0n);
    if (sum < total) {
      invoice.state = "PARTIALLY_PAID";
      invoice.matchedUnallocated = money(String(sum));
      invoice.remaining = money(String(total - sum));
      return { payment: p, invoiceId: invoice.id, outcome: "PARTIAL_WAITING" };
    }
    for (const row of contributors) {
      row.unallocated = money(String(BigInt(row.unallocated.amountMinor) - BigInt(row.matchedUnallocated.amountMinor)));
      row.matchedUnallocated = money("0");
    }
    invoice.state = "PAID";
    invoice.allocated = { ...invoice.total };
    invoice.remaining = money("0");
    invoice.matchedUnallocated = money("0");
    const period: FinancePeriod = {
      id: id(), tenantId: invoice.tenantId, invoiceId: invoice.id, planVersionId: invoice.planVersionId,
      startsAt: now, endsAt: this.monthAfter(now), anchorDay: new Date(now).getUTCDate(), state: "GRANTED", confirmedAt: now, paymentSource: "WIRE",
    };
    this.periods.push(period);
    for (const row of contributors) this.applied.set(row.id, { periodId: period.id, lateRenewal: late && invoice.purpose === "RENEWAL" });
    return this.reconciliation(p, invoice, this.applied.get(p.id)!);
  }

}
