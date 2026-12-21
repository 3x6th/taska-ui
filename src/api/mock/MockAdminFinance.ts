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
  dispute: "51700000-0000-4000-8000-000000000041",
  moneyFact: "51700000-0000-4000-8000-000000000042",
} as const;
const id = () => crypto.randomUUID();
const money = (amount: string): Money => ({ amountMinor: amount, currency: "EUR", exponent: 2 });
const denied = (code = "SCOPE_DENIED", status = 403): never => { throw new MockProblemError(status, code, "The financial action was refused."); };
const fail = (): never => denied("VALIDATION_FAILED", 400);
const nowIso = () => new Date().toISOString();
// The administrative DTO names the policy; the shared mock calendar remains a fixture.
const financeWireSla = (at: number) => ({ ...wireSla(at), businessCalendarId: "WIRE_RETURN_ES_V1" });
export class MockAdminFinance {
  readonly payments: FinancePayment[] = [];
  readonly unmatched: FinanceUnmatched[] = [];
  readonly invoices: FinanceInvoice[] = [];
  readonly refunds: FinanceRefund[] = [];
  readonly disputes: FinanceDispute[] = [];
  readonly periods: FinancePeriod[] = [];
  private receipts = new Map<string, {
    fingerprint: string;
    result: FinanceResult;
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
    this.invoices[5].state = "VOID";
    const payment = (paymentId: string, bank: string, amount: string, inv: FinanceInvoice, precision = "EXACT"): FinancePayment => ({
      id: paymentId, source: "WIRE", sourceReference: bank, providerAccountId: "mock-bank", payerRef: "mock-payer",
      amount: money(amount), unallocated: money(amount), matchedUnallocated: money("0"), state: "OBSERVED",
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
    this.payments.push({ ...unassigned, id: unassigned.id, source: "WIRE", sourceReference: unassigned.bankReference, state: "OBSERVED", unallocated: unassigned.amount, matchedUnallocated: money("0") });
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
    this.invoices.push(disputeInvoice);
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
      const b = c.body;
      if (!financeReference(b.evidenceReference, 300) || BigInt(b.amount.amountMinor) <= 0n || b.amount.currency !== "EUR" || b.amount.exponent !== 2)
        fail();
      if (b.occurredPrecision === "EXACT" ? !financeInstant(b.occurredAt ?? "") : b.occurredPrecision !== "DAY" || !financeInstant(b.occurredNotBefore ?? "") || !financeInstant(b.occurredBefore ?? "") || Date.parse(b.occurredBefore ?? "") <= Date.parse(b.occurredNotBefore ?? "") || Date.parse(b.occurredBefore ?? "") - Date.parse(b.occurredNotBefore ?? "") > 26 * 3600000)
        fail();
      if (c.action === "recordUnmatched") {
        if (!/^[a-f0-9]{64}$/.test(b.evidenceDigest ?? ""))
          fail();
        const row: FinanceUnmatched = { ...b, id: id(), state: "UNMATCHED", observedAt: now, evidenceDigest: b.evidenceDigest!, amount: b.amount };
        this.unmatched.push(row);
        this.payments.push({ ...row, source: "WIRE", sourceReference: row.bankReference, state: "OBSERVED", unallocated: row.amount, matchedUnallocated: money("0") });
        this.evidence.set(row.id, row.evidenceReference);
        return row;
      }
      if (!b.payerRef)
        fail();
      if (b.invoiceId && !this.invoices.some(x => x.id === b.invoiceId))
        denied("RESOURCE_NOT_FOUND", 404);
      const row: FinancePayment = {
        ...b, id: id(), source: "WIRE", sourceReference: b.bankReference,
        state: "OBSERVED", observedAt: now, amount: b.amount, unallocated: b.amount, matchedUnallocated: money("0")
      };
      this.payments.push(row);
      this.evidence.set(row.id, b.evidenceReference);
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
        invoiceId: inv.id, payerRef: c.body.payerRef, state: "OBSERVED", unallocated: row.amount, matchedUnallocated: money("0")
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
      if (row.occurredPrecision !== "DAY" || !financeInstant(b.occurredAt) || Date.parse(b.occurredAt) < Date.parse(row.occurredNotBefore ?? "") || Date.parse(b.occurredAt) >= Date.parse(row.occurredBefore ?? "") || b.payerRef !== row.payerRef || !/^[a-f0-9]{64}$/.test(b.digest))
        denied("EVIDENCE_MISMATCH", 422);
      const evidenceId = id();
      this.refinements.set(evidenceId, { payment: row.id, evidence: b.evidenceRef, occurredAt: b.occurredAt });
      return { ...b, evidenceId, sourceFactId: row.id, verifiedBy: c.actorId, verifiedAt: now };
    }
    if (c.action === "reconcile") {
      const p = this.payments.find(x => x.id === c.id) ?? denied("RESOURCE_NOT_FOUND", 404);
      const inv = this.invoices.find(x => x.id === p.invoiceId) ?? denied("INVOICE_REQUIRED", 422);
      const e = c.body.evidenceId ? this.refinements.get(c.body.evidenceId) : undefined;
      if (c.body.expectedInvoiceId && c.body.expectedInvoiceId !== inv.id)
        denied("VERSION_CONFLICT", 412);
      if (e ? e.payment !== p.id || e.evidence !== c.body.evidenceReference : this.evidence.get(p.id) !== c.body.evidenceReference)
        denied("EVIDENCE_MISMATCH", 422);
      const previous = this.returnIds.get(p.id);
      if (previous)
        return { payment: p, invoiceId: inv.id, ...previous };
      if (p.occurredPrecision === "DAY" && !e)
        return { payment: p, outcome: "MANUAL_REVIEW", invoiceId: inv.id };
      const occurredAt = e?.occurredAt ?? p.occurredAt ?? now;
      const late = Date.parse(occurredAt) > Date.parse(inv.dueAt);
      const expiredPartial = p.state === "CONFIRMED" && BigInt(p.matchedUnallocated.amountMinor) > 0n && Date.now() > Date.parse(inv.dueAt);
      const total = BigInt(inv.total.amountMinor);
      const matched = this.payments.filter(x => x.invoiceId === inv.id && x.state === "CONFIRMED" && BigInt(x.matchedUnallocated.amountMinor) > 0n);
      if (inv.state === "VOID" || expiredPartial || (late && (inv.purpose === "INITIAL" || BigInt(p.amount.amountMinor) < total || matched.length > 0))) {
        const refundId = id();
        p.state = "CONFIRMED";
        p.confirmedAt = now;
        p.confirmedBy = c.actorId;
        const outcome = inv.state === "VOID" ? "CLOSED_CREATION_REFUND_REQUIRED" : matched.length ? "MANUAL_REVIEW" : "LATE_INITIAL_REFUND_AND_REINVOICE";
        let replacementInvoiceId: string | undefined;
        if (outcome === "LATE_INITIAL_REFUND_AND_REINVOICE") {
          const replacement = { ...structuredClone(inv), id: id(), number: `${inv.number}-R`, replacesInvoiceId: inv.id, state: "OPEN", version: "1" };
          this.invoices.push(replacement);
          replacementInvoiceId = replacement.id;
        }
        const reserved = { outcome, refundId, ...(replacementInvoiceId ? { replacementInvoiceId } : {}) };
        this.returnIds.set(p.id, reserved);
        return { payment: p, invoiceId: inv.id, ...reserved };
      }
      if (inv.state === "PAID")
        return { payment: p, invoiceId: inv.id, outcome: BigInt(p.unallocated.amountMinor) > 0n ? "EXCESS_REFUND_REQUIRED" : "PAID" };
      // The backend transaction rejects all contributors if any matched money is reserved for return.
      // Check before changing this receipt or invoice so a refusal cannot create a confirmation or coverage.
      if (matched.some(payment => this.returnIds.has(payment.id)))
        denied("SETTLEMENT_CASE_CONFLICT", 400);
      p.state = "CONFIRMED";
      p.confirmedAt = now;
      p.confirmedBy = c.actorId;
      p.matchedUnallocated = { ...p.amount };
      const available = this.payments.filter(x => x.invoiceId === inv.id && x.state === "CONFIRMED" &&
        !this.returnIds.has(x.id) && BigInt(x.matchedUnallocated.amountMinor) > 0n);
      const sum = available.reduce((n, x) => n + BigInt(x.matchedUnallocated.amountMinor), 0n);
      if (sum < total) {
        inv.state = "PARTIALLY_PAID";
        inv.matchedUnallocated = money(String(sum));
        inv.remaining = money(String(total - sum));
        return { payment: p, invoiceId: inv.id, outcome: "PARTIAL_WAITING" };
      }
      let left = total;
      for (const item of available) {
        const allocation = BigInt(item.unallocated.amountMinor) < left ? BigInt(item.unallocated.amountMinor) : left;
        item.unallocated = money(String(BigInt(item.unallocated.amountMinor) - allocation));
        item.matchedUnallocated = money("0");
        left -= allocation;
      }
      inv.state = "PAID";
      inv.allocated = inv.total;
      inv.remaining = money("0");
      inv.matchedUnallocated = money("0");
      const period: FinancePeriod = {
        id: id(), tenantId: inv.tenantId, invoiceId: inv.id, planVersionId: inv.planVersionId,
        startsAt: now, endsAt: this.monthAfter(now), anchorDay: new Date().getUTCDate(), state: "GRANTED", confirmedAt: now, paymentSource: "WIRE"
      };
      this.periods.push(period);
      return { payment: p, invoiceId: inv.id, periodId: period.id, outcome: BigInt(p.unallocated.amountMinor) > 0n ? "EXCESS_REFUND_REQUIRED" : late ? "LATE_RENEWAL_NEW_PERIOD" : "PAID" };
    }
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
}
