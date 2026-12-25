import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { apiErrorFacts, refusalCode } from "../errors";
import { createLocalLockManager } from "../webSession";
import { MOCK_TENANT_IDS as T, MOCK_TENANT_HOOKS_KEY, MOCK_SERVER_KEY, MOCK_INVOICE_IDS, MOCK_PLAN_IDS, MOCK_MAILBOX_KEY, MockTenantServer } from "./MockTenantServer";
import { MockTaskaStore } from "./MockTaskaApi";
import { createCompaniesMockApi } from "./mockCompanies";
const buyer = { kind: "BUSINESS" as const, name: "Example Buyer", email: "billing@example.test", address: { country: "ES", postalCode: "28001", city: "Madrid", line1: "Example 1" } };
async function setup(email = "tom@example.com") {
  const local = new MemoryStorage();
  const api = createCompaniesMockApi({ local, session: new MemoryStorage(), locks: createLocalLockManager(), events: null, latencyMs: 0, ownershipWaitMs: 25 });
  await api.signIn({ email, password: "x" }); await api.enterCompany(T.umbrella);
  return { api, local, hooks: (v: unknown) => local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(v)) };
}
describe("billing profile mock and shared session", () => {
  it("creates at zero, replaces, replays the original result, and keeps invoices and company responses private", async () => {
    const { api } = await setup();
    const before = await api.listInvoices(T.umbrella);
    expect((await api.getBillingProfile(T.umbrella)).version).toBe("0");
    const key = crypto.randomUUID();
    const first = await api.putBillingProfile(T.umbrella, buyer, "0", key);
    const second = await api.putBillingProfile(T.umbrella, { ...buyer, name: "Updated" }, "1", crypto.randomUUID());
    expect(first.version).toBe("1"); expect(second.version).toBe("2");
    expect(await api.putBillingProfile(T.umbrella, buyer, "0", key)).toEqual(first);
    expect((await api.getBillingProfile(T.umbrella)).buyer?.name).toBe("Updated");
    expect(await api.listInvoices(T.umbrella)).toEqual(before);
    expect(JSON.stringify(await api.getTenant(T.umbrella))).not.toContain("billing@example.test");
    expect(JSON.stringify(await api.listTenants())).not.toContain("billing@example.test");
  });
  it("rejects changed-key contents, stale versions and company mismatch without changing data", async () => {
    const { api } = await setup(); const key = crypto.randomUUID();
    await api.putBillingProfile(T.umbrella, buyer, "0", key);
    await expect(api.putBillingProfile(T.umbrella, { ...buyer, name: "wrong" }, "0", key)).rejects.toSatisfy((e: unknown) => refusalCode(e) === "IDEMPOTENCY_CONFLICT");
    await expect(api.putBillingProfile(T.umbrella, buyer, "0", crypto.randomUUID())).rejects.toSatisfy((e: unknown) => apiErrorFacts(e).status === 412);
    await expect(api.getBillingProfile(T.cyberdyne)).rejects.toThrow();
    expect((await api.getBillingProfile(T.umbrella)).buyer).toEqual(buyer);
  });
  it("retries a lost answer before evaluating market rules", async () => {
    const { api, hooks } = await setup(); const key = crypto.randomUUID();
    hooks({ loseAnswer: ["putBillingProfile"] });
    await expect(api.putBillingProfile(T.umbrella, buyer, "0", key)).rejects.toThrow();
    hooks({ billingProfilePolicyUnavailable: true });
    expect((await api.putBillingProfile(T.umbrella, buyer, "0", key)).version).toBe("1");
    const read = await api.getBillingProfile(T.umbrella);
    expect(read.buyer).toEqual(buyer); expect(read.policyUnavailable).toBe(true);
    await expect(api.putBillingProfile(T.umbrella, buyer, "1", crypto.randomUUID())).rejects.toSatisfy((e: unknown) => apiErrorFacts(e).status === 503);
  });
  it("no commercial profile: a new save is 503 POLICY_NOT_CONFIGURED and writes nothing, while a replay still answers", async () => {
    const { api, hooks } = await setup(); const key = crypto.randomUUID();
    await api.putBillingProfile(T.umbrella, buyer, "0", key);
    hooks({ billingProfileNotConfigured: true });
    await expect(api.putBillingProfile(T.umbrella, { ...buyer, name: "Must not be saved" }, "1", crypto.randomUUID())).rejects.toSatisfy((e: unknown) => apiErrorFacts(e).status === 503 && refusalCode(e) === "POLICY_NOT_CONFIGURED");
    expect((await api.putBillingProfile(T.umbrella, buyer, "0", key)).version).toBe("1");
    expect(await api.getBillingProfile(T.umbrella)).toMatchObject({ version: "1", buyer });
  });
  it("refuses a market with no options as 400 CAPABILITY_DISABLED without changing the saved buyer or version", async () => {
    const { api, hooks } = await setup();
    await api.putBillingProfile(T.umbrella, buyer, "0", crypto.randomUUID());
    hooks({ billingProfileOptions: [] });
    await expect(api.putBillingProfile(T.umbrella, { ...buyer, name: "Must not be saved" }, "1", crypto.randomUUID())).rejects.toSatisfy((e: unknown) => apiErrorFacts(e).status === 400 && refusalCode(e) === "CAPABILITY_DISABLED");
    expect(await api.getBillingProfile(T.umbrella)).toMatchObject({ version: "1", buyer, configuredOptions: [], policyUnavailable: false });
  });
  it("refuses ordinary company admins and clears the profile on ownership transfer", async () => {
    const admin = await setup("priya@example.com");
    await expect(admin.api.getBillingProfile(T.umbrella)).rejects.toSatisfy((e: unknown) => refusalCode(e) === "OWNER_REQUIRED");
    await expect(admin.api.putBillingProfile(T.umbrella, buyer, "0", crypto.randomUUID())).rejects.toSatisfy((e: unknown) => refusalCode(e) === "OWNER_REQUIRED");
    const { api, local } = await setup();
    await api.putBillingProfile(T.umbrella, buyer, "0", crypto.randomUUID());
    const stored = JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}");
    const recipient = stored.memberships.find((m: { tenantId: string; userId: string; role: string }) => m.tenantId === T.umbrella && m.role === "TENANT_ADMIN" && m.userId !== stored.tenants.find((t: { id: string }) => t.id === T.umbrella).ownerId);
    const tenant = await api.getTenant(T.umbrella);
    await api.transferTenantOwnership(T.umbrella, recipient.userId, tenant.version!, crypto.randomUUID());
    const after = JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}");
    expect(after.tenants.find((t: { id: string }) => t.id === T.umbrella).billingProfile).toMatchObject({ version: "2" });
    expect(JSON.stringify(after.tenants.find((t: { id: string }) => t.id === T.umbrella).billingProfile)).not.toContain("Example Buyer");
    await expect(api.getBillingProfile(T.umbrella)).rejects.toSatisfy((e: unknown) => refusalCode(e) === "OWNER_REQUIRED");
  });
  it("takes a BuyerDetails snapshot for a new plan-change invoice and PDF; later profile edits never rewrite either invoice", async () => {
    const { api, local } = await setup();
    const previous = await api.getInvoice(T.umbrella, MOCK_INVOICE_IDS.umbrellaInitial);
    const previousDocument = new Uint8Array(await (await api.getInvoiceDocument(T.umbrella, previous.id)).blob.arrayBuffer());
    await api.putBillingProfile(T.umbrella, { ...buyer, taxId: "EXAMPLE-TAX", address: { ...buyer.address, line2: "Suite 2" } }, "0", crypto.randomUUID());
    const profileBuyer = { ...buyer, taxId: "UPDATED-TAX", name: "Future Invoice Buyer", address: { ...buyer.address, line2: "Suite 3" } };
    await api.putBillingProfile(T.umbrella, profileBuyer, "1", crypto.randomUUID());
    const subscription = await api.getSubscription(T.umbrella);
    const change = await api.changeSubscriptionPlan(T.umbrella, { planVersionId: MOCK_PLAN_IDS.starter, currency: "EUR", paymentMethod: "PSP" }, subscription.version!, crypto.randomUUID());
    const invoice = await api.getInvoice(T.umbrella, change.invoiceId!);
    expect(invoice.buyer).toEqual({ ...profileBuyer });
    const state = JSON.parse(local.getItem(MOCK_SERVER_KEY)!);
    expect(state.invoices.find((item: { id: string }) => item.id === invoice.id).billingProfileVersion).toBe("2");
    const document = new Uint8Array(await (await api.getInvoiceDocument(T.umbrella, invoice.id)).blob.arrayBuffer());
    expect(new TextDecoder().decode(document)).toContain("Billed to Future Invoice Buyer");
    await api.putBillingProfile(T.umbrella, { ...buyer, name: "Only For Later Invoices", address: { ...buyer.address, line1: "Different address" } }, "2", crypto.randomUUID());
    expect(await api.getInvoice(T.umbrella, previous.id)).toEqual(previous);
    expect(new Uint8Array(await (await api.getInvoiceDocument(T.umbrella, previous.id)).blob.arrayBuffer())).toEqual(previousDocument);
    expect(await api.getInvoice(T.umbrella, invoice.id)).toEqual(invoice);
    expect(new Uint8Array(await (await api.getInvoiceDocument(T.umbrella, invoice.id)).blob.arrayBuffer())).toEqual(document);
  });
  it("allows only verified company-scoped administrative profile requests without widening the other financial routes", async () => {
    const local = new MemoryStorage(); const accountStore = new MockTaskaStore();
    const transport = new MockTenantServer({ storage: local, accountStore, latencyMs: 0 }).transport();
    const challenge = await transport.startWebSession({ email: "mark@example.com", password: "x" }, crypto.randomUUID()) as { challengeId: string };
    const mail = JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as Array<{ kind: string; code: string }>;
    const global = await transport.verifyAdminMfa(challenge.challengeId, mail.filter((m) => m.kind === "ADMIN_LOGIN_CODE").at(-1)!.code, crypto.randomUUID()) as { accessToken: string; sessionId: string };
    const selected = await transport.createTenantSession(global.accessToken, T.umbrella, crypto.randomUUID()) as { accessToken: string; sessionId: string; administrative: boolean; mfaVerified: boolean };
    expect(selected).toMatchObject({ administrative: true, mfaVerified: true });
    expect(await transport.getBillingProfile(selected.accessToken, T.umbrella, new AbortController().signal)).toMatchObject({ version: "0" });
    expect(await transport.putBillingProfile(selected.accessToken, T.umbrella, buyer, "0", crypto.randomUUID(), new AbortController().signal)).toMatchObject({ version: "1", buyer });
    await expect(transport.getBillingProfile(global.accessToken, T.umbrella, new AbortController().signal)).rejects.toMatchObject({ status: 403, code: "TENANT_MISMATCH" });
    await expect(transport.getBillingProfile(selected.accessToken, T.cyberdyne, new AbortController().signal)).rejects.toMatchObject({ status: 403, code: "TENANT_MISMATCH" });
    await expect(transport.listInvoices(selected.accessToken, T.umbrella, {}, new AbortController().signal)).rejects.toMatchObject({ status: 403, code: "OWNER_REQUIRED" });
    const state = JSON.parse(local.getItem(MOCK_SERVER_KEY)!);
    delete state.sessions.find((session: { id: string }) => session.id === selected.sessionId).mfaVerified;
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
    await expect(transport.putBillingProfile(selected.accessToken, T.umbrella, buyer, "1", crypto.randomUUID(), new AbortController().signal)).rejects.toMatchObject({ status: 403, code: "OWNER_REQUIRED" });
    state.sessions.find((session: { id: string }) => session.id === selected.sessionId).mfaVerified = true;
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
    const users = (accountStore as unknown as { users: Array<{ id: string; globalRole: string }> }).users;
    const adminId = state.sessions.find((session: { id: string }) => session.id === selected.sessionId).userId;
    users.find((user) => user.id === adminId)!.globalRole = "USER";
    await expect(transport.getBillingProfile(selected.accessToken, T.umbrella, new AbortController().signal)).rejects.toMatchObject({ status: 401 });
  });

});
