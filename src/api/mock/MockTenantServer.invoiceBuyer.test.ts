import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { createLocalLockManager } from "../webSession";
import { createCompaniesMockApi } from "./mockCompanies";
import { TEST_BILLING_BUYER as buyer } from "./billingBuyer.fixture";
import { bindMockInvoiceBuyer, MOCK_INVOICE_IDS, MOCK_PLAN_IDS, MOCK_SERVER_KEY, MOCK_TENANT_HOOKS_KEY, MOCK_TENANT_IDS as T } from "./MockTenantServer";
const key = () => crypto.randomUUID();
const DAY = 86400_000;
async function setup(email = "tom@example.com", tenantId?: string, now?: () => number) {
  const local = new MemoryStorage();
  const api = createCompaniesMockApi({ local, session: new MemoryStorage(), locks: createLocalLockManager(), events: null, latencyMs: 0, now });
  await api.signIn({ email, password: "x" });
  if (tenantId) await api.enterCompany(tenantId);
  const state = () => JSON.parse(local.getItem(MOCK_SERVER_KEY)!);
  const hooks = (value: object) => local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(value));
  return { api, local, state, hooks };
}
const financialState = (state: ReturnType<Awaited<ReturnType<typeof setup>>["state"]>) => ({
  tenants: state.tenants, memberships: state.memberships, operations: state.operations,
  invoices: state.invoices, invoiceSeq: state.invoiceSeq, creations: state.creations, freeLedger: state.freeLedger,
  checkouts: state.checkouts, checkoutReceipts: state.checkoutReceipts, billingReceipts: state.billingReceipts,
  paymentFacts: state.paymentFacts, periods: state.periods, wireReceipts: state.wireReceipts, refunds: state.refunds,
});

describe("BillingProfiles.bind parity, backend a5afe23b", () => {
  it("requires a buyer, permits an explicit initial buyer only at zero, and copies a saved profile", () => {
    expect(() => bindMockInvoiceBuyer(undefined)).toThrow(expect.objectContaining({ code: "BILLING_PROFILE_REQUIRED" }));
    const explicit = bindMockInvoiceBuyer(undefined, { buyer });
    expect(explicit).toEqual({ buyer });
    expect(explicit.buyer).not.toBe(buyer);
    expect(explicit.buyer.address).not.toBe(buyer.address);
    expect(bindMockInvoiceBuyer({ version: "0" }, { buyer, billingProfileVersion: "0" })).toEqual({ buyer, billingProfileVersion: "0" });
    expect(bindMockInvoiceBuyer({ version: "3", buyer })).toEqual({ buyer, billingProfileVersion: "3" });
    expect(bindMockInvoiceBuyer({ version: "3", buyer }, { buyer: { ...buyer, address: { ...buyer.address } }, billingProfileVersion: "3" })).toEqual({ buyer, billingProfileVersion: "3" });
    expect(() => bindMockInvoiceBuyer({ version: "2" }, { buyer })).toThrow(expect.objectContaining({ code: "BILLING_PROFILE_REQUIRED" }));
  });
  it("rejects stale versions before missing buyer, and conflicting explicit buyer before issuing", () => {
    for (const profile of [undefined, { version: "2" }, { version: "2", buyer }]) {
      expect(() => bindMockInvoiceBuyer(profile, { buyer, billingProfileVersion: "1" })).toThrow(expect.objectContaining({ status: 412, code: "VERSION_CONFLICT" }));
    }
    expect(() => bindMockInvoiceBuyer({ version: "2", buyer }, { buyer: { ...buyer, name: "Different" } })).toThrow(expect.objectContaining({ code: "VERSION_CONFLICT" }));
    expect(() => bindMockInvoiceBuyer(undefined, { buyer: { ...buyer, email: "invalid" } })).toThrow(expect.objectContaining({
      status: 400, code: "VALIDATION_FAILED", requestId: expect.any(String),
    }));
  });
});

describe("new mock invoice commands never invent a buyer", () => {
  it("paid creation refuses twice without any company, operation, invoice or payment; explicit internal input then succeeds once", async () => {
    const { api, state, hooks } = await setup("nina@example.com");
    const before = financialState(state());
    const request = key();
    const input = { name: "Honest Creation", planVersionId: MOCK_PLAN_IDS.team };
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(api.createTenant(input, request)).rejects.toMatchObject({ status: 400, code: "BILLING_PROFILE_REQUIRED" });
      expect(financialState(state())).toEqual(before);
    }
    hooks({ initialInvoiceBuyer: buyer });
    const answer = await api.createTenant(input, request);
    hooks({});
    expect(await api.createTenant(input, request)).toEqual(answer);
    const issued = state().invoices.filter((row: { tenantId: string }) => row.tenantId === answer.tenant.id);
    expect(issued).toHaveLength(1);
    expect(issued[0]).toMatchObject({ buyer, state: "OPEN", purpose: "INITIAL" });
    expect(issued[0]).not.toHaveProperty("billingProfileVersion");
    await api.enterCompany(answer.tenant.id);
    expect(await api.getBillingProfile(answer.tenant.id)).toMatchObject({ version: "0" });
    expect(await api.getBillingProfile(answer.tenant.id)).not.toHaveProperty("buyer");
    const free = await api.createTenant({ name: "Free still works", planVersionId: MOCK_PLAN_IDS.free }, key());
    expect(state().invoices.some((row: { tenantId: string }) => row.tenantId === free.tenant.id)).toBe(false);
  });
  it("invalid internal buyer refuses as a definite problem with requestId, no writes and a successful same-key retry", async () => {
    const { api, state, hooks } = await setup("nina@example.com");
    const before = financialState(state());
    const request = key();
    const input = { name: "Invalid Buyer", planVersionId: MOCK_PLAN_IDS.team };
    hooks({ initialInvoiceBuyer: { ...buyer, email: "invalid" } });
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(api.createTenant(input, request)).rejects.toMatchObject({
        status: 400, code: "VALIDATION_FAILED", requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      });
      expect(financialState(state())).toEqual(before);
    }
    hooks({ initialInvoiceBuyer: buyer });
    const created = await api.createTenant(input, request);
    expect(state().invoices.filter((row: { tenantId: string }) => row.tenantId === created.tenant.id)).toEqual([
      expect.objectContaining({ buyer, purpose: "INITIAL" }),
    ]);
    expect(await api.createTenant(input, request)).toEqual(created);
  });
  it("plan change refuses with old paid snapshots and an initial-creation hook; refusal preserves the current subscription and OPEN invoices", async () => {
    const { api, local, state, hooks } = await setup("tom@example.com", T.umbrella);
    const sub = await api.getSubscription(T.umbrella);
    const request = key();
    const input = { planVersionId: MOCK_PLAN_IDS.starter, currency: "EUR", paymentMethod: "PSP" } as const;
    hooks({ initialInvoiceBuyer: buyer });
    const before = financialState(state());
    await expect(api.changeSubscriptionPlan(T.umbrella, input, sub.version!, request)).rejects.toMatchObject({ code: "BILLING_PROFILE_REQUIRED" });
    expect(financialState(state())).toEqual(before);
    await api.putBillingProfile(T.umbrella, buyer, "0", key());
    const change = await api.changeSubscriptionPlan(T.umbrella, input, sub.version!, request);
    expect(state().invoices.find((row: { id: string }) => row.id === change.invoiceId)).toMatchObject({ buyer, billingProfileVersion: "1" });
    // Simulate transfer clearing the buyer: even with a pending change, a new decision must not supersede it.
    const saved = state();
    saved.tenants.find((row: { id: string }) => row.id === T.umbrella).billingProfile = { tenantId: T.umbrella, version: "2", configuredOptions: [], policyUnavailable: false };
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(saved));
    const pending = financialState(state());
    await expect(api.changeSubscriptionPlan(T.umbrella, { ...input, planVersionId: MOCK_PLAN_IDS.business }, change.subscription!.version!, key())).rejects.toMatchObject({ code: "BILLING_PROFILE_REQUIRED" });
    expect(financialState(state())).toEqual(pending);
    expect(await api.changeSubscriptionPlan(T.umbrella, input, sub.version!, request)).toEqual(change);
  });
  it("an ordinary company admin cannot issue even with a saved buyer", async () => {
    const { api, state, local } = await setup("priya@example.com", T.umbrella);
    const saved = state();
    saved.tenants.find((row: { id: string }) => row.id === T.umbrella).billingProfile = { tenantId: T.umbrella, version: "1", buyer };
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(saved));
    const before = financialState(state());
    await expect(api.changeSubscriptionPlan(T.umbrella, { planVersionId: MOCK_PLAN_IDS.starter, currency: "EUR", paymentMethod: "PSP" }, "2", key())).rejects.toMatchObject({ code: "OWNER_REQUIRED" });
    expect(financialState(state())).toEqual(before);
  });
  it("legacy wire renewal uses its own granted period, never another PAID snapshot of the same plan", async () => {
    const { api, local, state } = await setup("tom@example.com", T.cyberdyne);
    const saved = state();
    saved.invoices = saved.invoices.filter((row: { id: string }) => row.id !== MOCK_INVOICE_IDS.cyberdyneRenewal);
    delete saved.tenants.find((row: { id: string }) => row.id === T.cyberdyne).subscription.renewalIssuedFor;
    const current = saved.invoices.find((row: { id: string }) => row.id === MOCK_INVOICE_IDS.cyberdyneInitial);
    saved.invoices.unshift({ ...current, id: key(), buyer: { ...buyer, name: "Wrong period buyer" } });
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(saved));
    await api.getSubscription(T.cyberdyne);
    const renewal = state().invoices.find((row: { tenantId: string; purpose: string }) => row.tenantId === T.cyberdyne && row.purpose === "RENEWAL");
    expect(renewal.buyer).toEqual(current.buyer);
    expect(renewal).not.toHaveProperty("billingProfileVersion");
  });
  it("a late wire replacement refuses after profile clearing, leaves money pending and retries with the current saved buyer", async () => {
    const { api, local, state, hooks } = await setup("nina@example.com");
    hooks({ initialInvoiceBuyer: buyer, issueMethod: { "*": "WIRE" } });
    const creation = await api.createTenant({ name: "Late First Payment", planVersionId: MOCK_PLAN_IDS.team }, key());
    await api.enterCompany(creation.tenant.id);
    const original = state().invoices.find((row: { tenantId: string }) => row.tenantId === creation.tenant.id);
    const saved = state();
    saved.tenants.find((row: { id: string }) => row.id === creation.tenant.id).billingProfile = { tenantId: creation.tenant.id, version: "2" };
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(saved));
    hooks({ clockOffsetMs: 8 * DAY });
    await api.getInvoice(creation.tenant.id, original.id); // Normal due-date expiry is independent of buyer binding.
    const before = state();
    const receiptId = key();
    hooks({ clockOffsetMs: 8 * DAY, wireReceipts: [{ id: receiptId, tenantId: creation.tenant.id, amountMinor: "2000" }], confirmWire: { [receiptId]: original.id } });
    await api.getInvoice(creation.tenant.id, original.id);
    const refused = state();
    expect(refused.invoices).toEqual(before.invoices);
    expect(refused.invoiceSeq).toBe(before.invoiceSeq);
    expect(refused.tenants).toEqual(before.tenants);
    expect(refused.paymentFacts).toEqual(before.paymentFacts);
    expect(refused.periods).toEqual(before.periods);
    expect(refused.wireReceipts.find((row: { id: string }) => row.id === receiptId)).not.toHaveProperty("confirmedAt");
    await api.putBillingProfile(creation.tenant.id, { ...buyer, name: "Current replacement buyer" }, "2", key());
    await api.getInvoice(creation.tenant.id, original.id);
    const after = state();
    expect(after.invoices.filter((row: { replacesInvoiceId?: string }) => row.replacesInvoiceId === original.id)).toEqual([
      expect.objectContaining({ buyer: { ...buyer, name: "Current replacement buyer" }, billingProfileVersion: "3" }),
    ]);
    expect(after.wireReceipts.find((row: { id: string }) => row.id === receiptId)).toMatchObject({ outcome: "LATE_FIRST_PAYMENT" });
    expect(after.invoices.find((row: { id: string }) => row.id === original.id).buyer).toEqual(original.buyer);
    await api.getInvoice(creation.tenant.id, original.id);
    expect(state().invoices).toEqual(after.invoices);
  });
  it("a cleared profile blocks calendar issuance without blocking reads or marking a renewal issued", async () => {
    const now = Date.parse("2026-12-01T10:00:00.000Z");
    const { api, local, state, hooks } = await setup("tom@example.com", T.cyberdyne, () => now);
    const saved = state();
    saved.invoices = saved.invoices.filter((row: { id: string }) => row.id !== MOCK_INVOICE_IDS.cyberdyneRenewal);
    delete saved.tenants.find((row: { id: string }) => row.id === T.cyberdyne).subscription.renewalIssuedFor;
    saved.tenants.find((row: { id: string }) => row.id === T.cyberdyne).billingProfile = { tenantId: T.cyberdyne, version: "2" };
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(saved));
    hooks({ clockOffsetMs: DAY });
    const before = financialState(state());
    await api.getSubscription(T.cyberdyne);
    expect(financialState(state())).toEqual(before);
    const dueAt = saved.tenants.find((row: { id: string }) => row.id === T.cyberdyne).subscription.paidThrough;
    const issuedAt = new Date(now + DAY).toISOString();
    await api.putBillingProfile(T.cyberdyne, buyer, "2", key());
    await api.getSubscription(T.cyberdyne);
    const issued = state().invoices.find((row: { tenantId: string; purpose: string }) => row.tenantId === T.cyberdyne && row.purpose === "RENEWAL");
    expect(issued).toMatchObject({ buyer, billingProfileVersion: "3", issuedAt, dueAt });
    expect(Date.parse(issued.issuedAt)).toBeGreaterThan(Date.parse(dueAt) - 7 * DAY);
    expect(Date.parse(issued.issuedAt)).toBeLessThan(Date.parse(dueAt));
    // The existing descending ISO-time ordering must place the actual new issue first on every paged read.
    const invoices = [];
    let cursor: string | undefined;
    do {
      const page = await api.listInvoices(T.cyberdyne, { limit: 1, ...(cursor === undefined ? {} : { cursor }) });
      invoices.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    expect(invoices[0]).toMatchObject({ id: issued.id, issuedAt, dueAt });
    expect(invoices).toHaveLength(state().invoices.filter((row: { tenantId: string }) => row.tenantId === T.cyberdyne).length);
    expect(new Set(invoices.map(invoice => invoice.id)).size).toBe(invoices.length);
    expect(invoices.map(invoice => invoice.issuedAt)).toEqual(invoices.map(invoice => invoice.issuedAt).sort().reverse());
    hooks({ clockOffsetMs: 2 * DAY });
    await api.getSubscription(T.cyberdyne);
    expect(state().invoices.find((row: { id: string }) => row.id === issued.id)).toEqual(issued);
  });
  it.each([
    { name: "before the lead boundary", offset: DAY - 1, cancel: false, changing: false, issue: false },
    { name: "at the lead boundary", offset: DAY, cancel: false, changing: false, issue: true },
    { name: "inside the renewal window", offset: 2 * DAY, cancel: false, changing: false, issue: true },
    { name: "at the paid-through boundary", offset: 8 * DAY, cancel: false, changing: false, issue: false },
    { name: "with renewal cancelled", offset: DAY, cancel: true, changing: false, issue: false },
    { name: "with a plan change pending", offset: DAY, cancel: false, changing: true, issue: false },
  ])("ordinary renewal keeps its eligibility and due date $name", async ({ offset, cancel, changing, issue }) => {
    const now = Date.parse("2026-12-01T10:00:00.000Z");
    const { api, local, state, hooks } = await setup("sofia@example.com", T.initech, () => now);
    const saved = state();
    const tenant = saved.tenants.find((row: { id: string }) => row.id === T.initech);
    const dueAt = new Date(now + 8 * DAY).toISOString();
    tenant.subscription.paidThrough = dueAt;
    tenant.subscription.renewalCancelled = cancel;
    if (changing) tenant.subscription.activeChange = { operationId: key(), planVersionId: MOCK_PLAN_IDS.business, effect: "AFTER_PAYMENT", invoiceId: key() };
    tenant.billingProfile = { tenantId: T.initech, version: "1", buyer, configuredOptions: [], policyUnavailable: false };
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(saved));
    hooks({ clockOffsetMs: offset });
    await api.getSubscription(T.initech);
    const renewals = () => state().invoices.filter((row: { tenantId: string; purpose: string }) => row.tenantId === T.initech && row.purpose === "RENEWAL");
    expect(renewals()).toHaveLength(issue ? 1 : 0);
    if (issue) {
      expect(renewals()[0]).toMatchObject({ issuedAt: new Date(now + offset).toISOString(), dueAt, buyer, billingProfileVersion: "1" });
      await api.getSubscription(T.initech);
      expect(renewals()).toHaveLength(1);
    }
  });
});
