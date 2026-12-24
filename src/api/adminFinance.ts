import type { Money } from "./tenants";
/** Full administrative financial facts. Owner-facing billing models intentionally omit these fields. */
export interface FinancePage<T> {
  items: T[];
  nextCursor: string | null;
}
export interface FinanceTime {
  occurredPrecision: string;
  occurredAt?: string | null;
  occurredNotBefore?: string;
  occurredBefore?: string;
}
export interface FinancePayment extends FinanceTime {
  id: string;
  source: string;
  sourceReference: string;
  providerAccountId: string;
  amount: Money;
  unallocated: Money;
  matchedUnallocated: Money;
  observedAt: string;
  state: string;
  invoiceId?: string;
  payerRef?: string;
  reconciliationTargetAt?: string;
  confirmedAt?: string;
  confirmedBy?: string;
}
export interface FinanceUnmatched extends FinanceTime {
  id: string;
  bankReference: string;
  amount: Money;
  evidenceReference: string;
  evidenceDigest: string;
  providerAccountId: string;
  payerRef?: string;
  state: string;
  observedAt: string;
  assignedTenantId?: string;
  paymentFactId?: string;
  reconciliationTargetAt?: string;
}
export interface FinanceInvoice {
  id: string;
  tenantId: string;
  number: string;
  purpose: string;
  state: string;
  planVersionId: string;
  version: string;
  paymentMethod: string;
  buyer: Record<string, unknown>;
  seller: Record<string, unknown>;
  lines: Record<string, unknown>[];
  total: Money;
  allocated: Money;
  remaining: Money;
  matchedUnallocated: Money;
  issuedAt: string;
  dueAt: string;
  replacesInvoiceId?: string;
  periodStartsAt?: string;
  periodEndsAt?: string;
  billingProfileVersion?: string;
  fxQuote?: Record<string, unknown>;
  wireInstructions?: Record<string, unknown>;
}
export interface FinanceRefund {
  id: string;
  tenantId: string;
  invoiceId: string;
  paymentId: string;
  paymentIds: string[];
  kind: string;
  state: string;
  amount: Money;
  version: string;
  sourceMethod: string;
  requestedAt: string;
  requestedBy: string;
  reason: string;
  reasonCode: string;
  awaitingEvidence: boolean;
  overdue: boolean;
  decidedAt?: string;
  submittedAt?: string;
  confirmedAt?: string;
  evidenceCompletedAt?: string;
  businessCalendarId?: string;
  calendarVersion?: string;
  slaPolicyVersion?: string;
  slaSnapshot?: Record<string, unknown>;
  decisionDueAt?: string;
  sendDueAt?: string;
  feeBearer?: string;
}
export interface FinanceDispute {
  id: string;
  tenantId: string;
  paymentId: string;
  invoiceId: string;
  amount: Money;
  chargebackAmount: Money;
  affectsCurrentCoverage: boolean;
  state: string;
  openedAt: string;
  version: string;
  resolvedAt?: string;
  finalOutcome?: string;
  confirmedMoneyFactId?: string;
}
export interface FinancePeriod {
  id: string;
  tenantId: string;
  invoiceId: string;
  planVersionId: string;
  startsAt: string;
  endsAt: string;
  anchorDay: number;
  state: string;
  confirmedAt: string;
  paymentSource: string;
}
export interface FinanceCompany {
  id: string;
  name: string | null;
  lifecycle: string;
  restrictions: string[];
}
export interface FinanceRows {
  receipts: FinancePayment;
  unmatched: FinanceUnmatched;
  companies: FinanceCompany;
  invoices: FinanceInvoice;
  refunds: FinanceRefund;
  disputes: FinanceDispute;
  periods: FinancePeriod;
}
export type FinanceCollection = keyof FinanceRows;
export interface FinanceQuery {
  collection: FinanceCollection;
  tenantId?: string;
  invoiceId?: string;
  cursor?: string;
  limit?: number;
}
export interface RecordReceipt extends FinanceTime {
  bankReference: string;
  amount: Money;
  evidenceReference: string;
  providerAccountId: string;
  payerRef?: string;
  invoiceId?: string;
  evidenceDigest?: string;
}
export interface FinanceBodies {
  record: RecordReceipt;
  recordUnmatched: RecordReceipt;
  assign: {
    invoiceId: string;
    payerRef: string;
    evidenceReference: string;
    evidenceDigest: string;
    confirmed: true;
  };
  refine: {
    evidenceRef: string;
    digest: string;
    payerRef: string;
    occurredPrecision: "EXACT";
    occurredAt: string;
    confirmed: true;
  };
  reconcile: {
    confirmed: true;
    expectedInvoiceId?: string;
    evidenceReference: string;
    evidenceId?: string;
  };
  excess: {
    paymentFactId: string;
    reasonCode: "EXCESS";
    confirmed: true;
  };
  decision: {
    decision: "APPROVE" | "REJECT" | "EVIDENCE_COMPLETE";
    reason: string;
    evidenceReference?: string;
    confirmed: true;
  };
  submit: {
    externalReference: string;
    evidenceReference: string;
    confirmed: true;
  };
  confirm: {
    externalReference: string;
    evidenceReference: string;
    confirmedAt: string;
    confirmed: true;
  };
  outcome: {
    outcome: "WON" | "WITHDRAWN_CONFIRMED" | "LOST_FULL_REFUND" | "LOST_PARTIAL_COVERAGE_REVOKED";
    externalReference: string;
    evidenceReference: string;
    confirmedMoneyFactId?: string;
    confirmed: true;
  };
}
export type FinanceAction = keyof FinanceBodies;
export type FinanceCommand = {
  [K in FinanceAction]: {
    action: K;
    actorId: string;
    key: string;
    tenantId?: string;
    id?: string;
    version?: string;
    body: FinanceBodies[K];
  };
}[FinanceAction];
export interface FinanceReconciliation {
  payment: FinancePayment;
  outcome: string;
  invoiceId?: string;
  periodId?: string;
  refundId?: string;
  replacementInvoiceId?: string;
}
export interface FinanceRefinement extends FinanceTime {
  evidenceId: string;
  sourceFactId: string;
  evidenceRef: string;
  digest: string;
  payerRef: string;
  verifiedBy: string;
  verifiedAt: string;
}
export type FinanceResult = FinancePayment | FinanceUnmatched | FinanceRefund | FinanceDispute | FinanceRefinement | FinanceReconciliation;
export class UnreadableFinanceError extends Error {
  constructor() { super("The financial response could not be verified. Reload the affected record before deciding."); }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const financeUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
export const financeVersion = (v: unknown): v is string => typeof v === "string" && /^[1-9][0-9]{0,18}$/.test(v) && BigInt(v) <= 9223372036854775807n;
export const financeReference = (v: string, max = 200) => v.length <= max && /^[A-Za-z0-9._:/-]+$/.test(v);
export const financeDigest = (v: string) => /^[a-f0-9]{64}$/.test(v);
export const financeInstant = (v: string) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v));
function object(v: unknown): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v))
    throw new UnreadableFinanceError();
  return v as Record<string, unknown>;
}
const fail = (): never => { throw new UnreadableFinanceError(); };
const string = (v: unknown): string => typeof v === "string" && v !== "" ? v : fail();
function money(v: unknown) {
  const r = object(v);
  if (typeof r.amountMinor !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(r.amountMinor) || BigInt(r.amountMinor) > 9223372036854775807n || !["EUR", "USD"].includes(String(r.currency)) || r.exponent !== 2)
    fail();
}
const fields: Record<FinanceCollection, string[]> = {
  receipts: ["id", "source", "sourceReference", "providerAccountId", "state", "observedAt", "occurredPrecision"],
  unmatched: ["id", "bankReference", "providerAccountId", "state", "observedAt", "evidenceReference", "evidenceDigest", "occurredPrecision"],
  companies: ["id", "lifecycle"],
  invoices: ["id", "tenantId", "number", "purpose", "state", "planVersionId", "version", "paymentMethod", "issuedAt", "dueAt"],
  refunds: ["id", "tenantId", "invoiceId", "paymentId", "kind", "state", "version", "sourceMethod", "requestedAt", "requestedBy", "reason", "reasonCode"],
  disputes: ["id", "tenantId", "paymentId", "invoiceId", "state", "version", "openedAt"],
  periods: ["id", "tenantId", "invoiceId", "planVersionId", "startsAt", "endsAt", "state", "confirmedAt", "paymentSource"],
};
const optionalFields: Record<FinanceCollection, string[]> = {
  receipts: ["amount", "unallocated", "matchedUnallocated", "invoiceId", "payerRef", "reconciliationTargetAt", "confirmedAt", "confirmedBy", "occurredAt", "occurredNotBefore", "occurredBefore"],
  unmatched: ["amount", "payerRef", "occurredAt", "occurredNotBefore", "occurredBefore", "assignedTenantId", "paymentFactId", "reconciliationTargetAt"],
  companies: ["name", "restrictions"],
  invoices: ["buyer", "seller", "lines", "total", "allocated", "remaining", "matchedUnallocated", "fxQuote", "wireInstructions", "replacesInvoiceId", "periodStartsAt", "periodEndsAt", "billingProfileVersion"],
  refunds: ["amount", "paymentIds", "awaitingEvidence", "overdue", "decidedAt", "submittedAt", "confirmedAt", "evidenceCompletedAt", "businessCalendarId", "calendarVersion", "slaPolicyVersion", "slaSnapshot", "decisionDueAt", "sendDueAt", "feeBearer"],
  disputes: ["amount", "chargebackAmount", "affectsCurrentCoverage", "resolvedAt", "finalOutcome", "confirmedMoneyFactId"],
  periods: ["anchorDay"],
};
export function parseFinanceRow<K extends FinanceCollection>(kind: K, v: unknown, tenantId?: string): FinanceRows[K] {
  const r = object(v);
  for (const key of fields[kind])
    string(r[key]);
  if (!financeUuid(r.id) || (tenantId !== undefined && r.tenantId !== tenantId))
    fail();
  for (const key of ["tenantId", "invoiceId", "paymentId", "confirmedBy", "requestedBy", "assignedTenantId", "paymentFactId", "confirmedMoneyFactId"])
    if (r[key] !== undefined && !financeUuid(r[key]))
      fail();
  for (const key of ["amount", "unallocated", "matchedUnallocated", "total", "allocated", "remaining", "chargebackAmount"])
    if (r[key] !== undefined)
      money(r[key]);
  if (["receipts", "unmatched", "refunds", "disputes"].includes(kind))
    money(r.amount);
  if (kind === "receipts") {
    money(r.unallocated);
    money(r.matchedUnallocated);
  }
  if (kind === "invoices") {
    for (const key of ["total", "allocated", "remaining", "matchedUnallocated"])
      money(r[key]);
    object(r.buyer);
    object(r.seller);
    if (!Array.isArray(r.lines))
      fail();
  }
  if (["refunds", "disputes"].includes(kind) && !financeVersion(r.version))
    fail();
  if (kind === "refunds") {
    const slaFields = ["evidenceCompletedAt", "businessCalendarId", "calendarVersion", "slaPolicyVersion", "decisionDueAt", "sendDueAt"];
    const wire = r.sourceMethod === "WIRE";
    const requiresSla = wire && (r.kind === "UNALLOCATED_RETURN" || !["REQUESTED", "REJECTED"].includes(String(r.state)) || slaFields.some(key => r[key] !== undefined) || r.slaSnapshot !== undefined);
    if (requiresSla) {
      if (slaFields.some(key => typeof r[key] !== "string" || !r[key]) || !r.slaSnapshot || typeof r.feeBearer !== "string" || !r.feeBearer || r.awaitingEvidence !== false)
        fail();
      if (!["evidenceCompletedAt", "decisionDueAt", "sendDueAt"].every(key => financeInstant(String(r[key]))) || r.decisionDueAt !== r.sendDueAt)
        fail();
      const snapshot = object(r.slaSnapshot);
      if (typeof snapshot.businessDays !== "number" || !Number.isInteger(snapshot.businessDays) || typeof snapshot.excludeEvidenceDate !== "boolean" ||
          ["feeBearer", "countingRule", "timezone", "calendarDigest", "dstGapRule", "dstOverlapRule"].some(key => typeof snapshot[key] !== "string" || !snapshot[key]))
        fail();
    }
    if (!Array.isArray(r.paymentIds) || !r.paymentIds.every(financeUuid) || typeof r.overdue !== "boolean" || typeof r.awaitingEvidence !== "boolean")
      fail();
  }
  if (kind === "disputes") {
    money(r.chargebackAmount);
    if (typeof r.affectsCurrentCoverage !== "boolean")
      fail();
  }
  if (kind === "companies" && (!Array.isArray(r.restrictions) || !r.restrictions.every(x => typeof x === "string")))
    fail();
  const containers = new Set(["amount", "unallocated", "matchedUnallocated", "total", "allocated", "remaining", "chargebackAmount", "buyer", "seller", "lines", "fxQuote", "wireInstructions", "paymentIds", "restrictions", "slaSnapshot", "awaitingEvidence", "overdue", "affectsCurrentCoverage", "anchorDay"]);
  for (const key of optionalFields[kind]) {
    if (!containers.has(key) && r[key] !== undefined && !(key === "name" || key === "occurredAt") && typeof r[key] !== "string")
      fail();
  }
  for (const key of ["fxQuote", "wireInstructions", "slaSnapshot"])
    if (r[key] !== undefined)
      object(r[key]);
  if (kind === "periods" && (!Number.isInteger(r.anchorDay) || Number(r.anchorDay) < 1 || Number(r.anchorDay) > 31))
    fail();
  return structuredClone(Object.fromEntries([...fields[kind], ...optionalFields[kind]].filter(key => r[key] !== undefined).map(key => [key, r[key]]))) as unknown as FinanceRows[K];
}
export function parseFinancePage<K extends FinanceCollection>(kind: K, v: unknown, tenantId?: string): FinancePage<FinanceRows[K]> {
  const r = object(v);
  if (!Array.isArray(r.items))
    return fail();
  return { items: r.items.map(x => parseFinanceRow(kind, x, tenantId)), nextCursor: r.nextCursor == null ? null : string(r.nextCursor) };
}
const segment = (v?: string) => financeUuid(v) ? v : fail();
export function financeReadPath(q: FinanceQuery): string {
  const base = q.collection === "companies" ? "/admin/tenants"
    : q.collection === "receipts" ? "/admin/billing/wire-receipts"
      : q.collection === "unmatched" ? "/admin/billing/unmatched-wire-receipts"
        : `/tenants/${segment(q.tenantId)}/billing/${q.collection}`;
  const params = new URLSearchParams();
  const limit = q.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    fail();
  params.set("limit", String(limit));
  if (q.cursor)
    params.set("cursor", q.cursor);
  if (q.invoiceId && ["refunds", "disputes"].includes(q.collection))
    params.set("invoiceId", segment(q.invoiceId));
  return `${base}?${params}`;
}
export function financeCommandPath(c: FinanceCommand): string {
  segment(c.actorId);
  segment(c.key);
  switch (c.action) {
    case "record": return "/admin/billing/wire-receipts";
    case "recordUnmatched": return "/admin/billing/unmatched-wire-receipts";
    case "excess": return "/admin/billing/unallocated-returns";
    case "assign": return `/admin/billing/unmatched-wire-receipts/${segment(c.id)}/assignment`;
    case "refine": return `/admin/billing/wire-receipts/${segment(c.id)}/evidence-refinements`;
    case "reconcile": return `/admin/billing/wire-receipts/${segment(c.id)}/confirm`;
    case "outcome": return `/admin/tenants/${segment(c.tenantId)}/disputes/${segment(c.id)}/outcome`;
    default: return `/admin/tenants/${segment(c.tenantId)}/refunds/${segment(c.id)}/${c.action}`;
  }
}
export function financeHeaders(c: FinanceCommand): Record<string, string> {
  financeCommandPath(c);
  const versioned = ["decision", "submit", "confirm", "outcome"].includes(c.action);
  if (versioned && !financeVersion(c.version))
    fail();
  return { "Idempotency-Key": c.key, ...(versioned ? { "If-Match": `"${c.version}"` } : {}) };
}
export function parseFinanceResult(c: FinanceCommand, v: unknown): FinanceResult {
  const r = object(v);
  if (c.action === "reconcile") {
    string(r.outcome);
    const payment = parseFinanceRow("receipts", r.payment);
    if (payment.id !== c.id)
      fail();
    const result: FinanceReconciliation = { payment, outcome: string(r.outcome) };
    for (const key of ["invoiceId", "periodId", "refundId", "replacementInvoiceId"] as const) {
      if (r[key] !== undefined) {
        if (!financeUuid(r[key]))
          fail();
        result[key] = String(r[key]);
      }
    }
    if (c.body.expectedInvoiceId && result.invoiceId !== c.body.expectedInvoiceId)
      fail();
    return result;
  }
  if (c.action === "refine") {
    for (const key of ["evidenceId", "sourceFactId", "verifiedBy"])
      if (!financeUuid(r[key]))
        fail();
    if (r.sourceFactId !== c.id)
      fail();
    for (const key of ["evidenceRef", "digest", "payerRef", "verifiedAt", "occurredPrecision"])
      string(r[key]);
    if (!financeDigest(String(r.digest)) || r.occurredPrecision !== "EXACT" || !financeInstant(string(r.occurredAt)))
      fail();
    return Object.fromEntries(["evidenceId", "sourceFactId", "evidenceRef", "digest", "payerRef", "verifiedBy", "verifiedAt", "occurredPrecision", "occurredAt"].map(key => [key, r[key]])) as unknown as FinanceRefinement;
  }
  const kind = c.action === "recordUnmatched" ? "unmatched"
    : c.action === "record" || c.action === "assign" ? "receipts" : c.action === "outcome" ? "disputes" : "refunds";
  const answer = parseFinanceRow(kind, r, ["refunds", "disputes"].includes(kind) ? c.tenantId : undefined);
  if (["decision", "submit", "confirm", "outcome", "assign"].includes(c.action) && answer.id !== c.id)
    fail();
  if (c.action === "assign" && (!("invoiceId" in answer) || answer.invoiceId !== c.body.invoiceId))
    fail();
  return answer;
}
const identifierFields = ["bankReference", "providerAccountId", "payerRef"] as const;
/** The first bank identifier the server's `opaque` rule (WireBook) would refuse; an empty one is a missing field, not a bad one. */
export function financeIdentifierProblem(c: FinanceCommand): { field: string; message: string } | null {
  const b = c.body as unknown as Record<string, unknown>;
  const field = identifierFields.find(key => typeof b[key] === "string" && b[key] !== "" && !financeReference(b[key]));
  return field ? { field, message: "Use up to 200 letters, numbers, dots, underscores, colons, slashes or hyphens, without spaces." } : null;
}
export function financeCommandProblem(c: FinanceCommand): string | null {
  const b = c.body as unknown as Record<string, unknown>;
  const text = (key: string) => typeof b[key] === "string" ? b[key] as string : "";
  if (!financeUuid(c.actorId) || !financeUuid(c.key))
    return "The account or operation identifier is unavailable. Sign in again.";
  if (["decision", "submit", "confirm", "outcome"].includes(c.action) && !financeVersion(c.version))
    return "Reload this record to obtain its current version.";
  if (!["record", "recordUnmatched"].includes(c.action) && b.confirmed !== true)
    return "Explicit confirmation is required.";
  for (const field of ["evidenceReference", "externalReference", "evidenceRef"]) {
    if (b[field] !== undefined && !financeReference(text(field), field === "evidenceRef" || c.action === "record" || c.action === "recordUnmatched" || c.action === "reconcile" ? 300 : 200))
      return "References must use letters, numbers, dot, underscore, colon, slash or hyphen within the stated length.";
  }
  const identifier = financeIdentifierProblem(c);
  if (identifier)
    return identifier.message;
  if (["reconcile", "assign", "record", "recordUnmatched", "submit", "confirm", "outcome"].includes(c.action) && !text("evidenceReference"))
    return c.action === "outcome" ? "Enter the verified provider event ID." : "Enter the verified evidence reference. A bank reference is not evidence.";
  if (["submit", "confirm", "outcome"].includes(c.action) && !text("externalReference"))
    return c.action === "outcome" ? "Enter the provider’s dispute ID." : "Enter the verified external reference.";
  if (["record", "recordUnmatched"].includes(c.action)) {
    const amount = b.amount as {
      amountMinor?: unknown;
      currency?: unknown;
      exponent?: unknown;
    };
    if (typeof amount?.amountMinor !== "string" || !/^[1-9][0-9]{0,18}$/.test(amount.amountMinor) || BigInt(amount.amountMinor) > 9223372036854775807n || amount.currency !== "EUR" || amount.exponent !== 2)
      return "Enter a positive EUR amount in minor units, within int64.";
    if (!text("bankReference") || !text("providerAccountId"))
      return "Enter the bank reference and provider account identifier.";
    if (b.occurredPrecision === "DAY") {
      const a = text("occurredNotBefore"), z = text("occurredBefore");
      if (!financeInstant(a) || !financeInstant(z) || Date.parse(z) <= Date.parse(a) || Date.parse(z) - Date.parse(a) > 26 * 3600000)
        return "Enter a verified half-open interval of at most 26 hours with explicit timezone offsets.";
    }
    else if (b.occurredPrecision !== "EXACT" || !financeInstant(text("occurredAt")))
      return "Enter the verified exact ISO timestamp with an explicit timezone offset.";
    if (c.action === "record" && !text("payerRef"))
      return "Enter the verified payer reference.";
    if (b.invoiceId !== undefined && !financeUuid(b.invoiceId))
      return "Enter a valid invoice UUID.";
  }
  if (["assign", "recordUnmatched"].includes(c.action) && !financeDigest(text("evidenceDigest")))
    return "The evidence digest must be 64 lowercase hexadecimal characters.";
  if (c.action === "assign" && !financeUuid(b.invoiceId))
    return "Enter a valid invoice UUID.";
  if (["assign", "refine"].includes(c.action) && !text("payerRef"))
    return "Enter the verified payer reference.";
  if (c.action === "refine" && (!financeDigest(text("digest")) || !financeInstant(text("occurredAt")) || !text("evidenceRef")))
    return "Enter the original evidence reference, digest and verified exact ISO timestamp.";
  if (c.action === "decision" && (!text("reason").trim() || text("reason").length > 1000 || Array.from(text("reason")).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)))
    return "Enter a reason of 1–1000 characters without control characters.";
  if (c.action === "confirm" && !financeInstant(text("confirmedAt")))
    return "Enter the verified money movement timestamp with timezone, at most six fractional digits.";
  if (c.action === "outcome") {
    const loss = text("outcome").startsWith("LOST");
    if (loss ? !financeUuid(b.confirmedMoneyFactId) : b.confirmedMoneyFactId !== undefined)
      return "A loss requires an already verified money fact UUID; a win or withdrawal must not include one.";
  }
  return null;
}
