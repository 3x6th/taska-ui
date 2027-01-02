import { TEST_BILLING_BUYER } from "./billingBuyer.fixture";
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { MANAGEMENT_MOCK_KEY, type ManagementCommand } from "../adminManagement";
import { readAllPlans } from "../tenants";
import { createLocalLockManager } from "../webSession";
import {
  MOCK_INVITATION_IDS, MOCK_MAILBOX_KEY, MOCK_PLAN_IDS, MOCK_SERVER_KEY, MOCK_TENANT_HOOKS_KEY, MOCK_TENANT_IDS,
  MockTenantServer, type MockMailboxEntry,
} from "./MockTenantServer";
import { MockTaskaStore } from "./MockTaskaApi";
import { createAccountSessionMockApi, createCompaniesMockApi } from "./mockCompanies";

const key = () => crypto.randomUUID();
const NW = MOCK_TENANT_IDS.northwind;
const profile = { accountKey: "taska.admin.webSession", refreshLock: "management-integration", companies: false };
async function setup(email = "anna@example.com") {
  const local = new MemoryStorage();
  local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ initialInvoiceBuyer: TEST_BILLING_BUYER }));
  const admin = createAccountSessionMockApi({ profile, local, session: new MemoryStorage(), events: null, locks: createLocalLockManager(), latencyMs: 0 });
  const start = await admin.signIn({ email: "mark@example.com", password: "mock" });
  if (start.status !== "ADMIN_MFA_REQUIRED") throw new Error("Expected administrator verification");
  const mail = (JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[]).filter(row => row.kind === "ADMIN_LOGIN_CODE").at(-1);
  await admin.verifyAdminMfa(start.challenge.challengeId, mail?.code ?? "");
  const actor = admin.currentAccountId()!;
  const open = () => createCompaniesMockApi({ local, session: new MemoryStorage(), events: null, locks: createLocalLockManager(), latencyMs: 0 });
  const product = open();
  await product.signIn({ email, password: "mock" });
  const plans = () => readAllPlans(params => product.listBillingPlans({ ...params, limit: 1 }));
  const draft = (price = "12345", seats = "7", code = "PILOT", kind: "FREE" | "PAID" = "PAID") => admin.executeAdminManagement({
    resource: "plans", action: "CREATE_PLAN", actor, target: code, key: key(), review: [],
    body: {
      code, name: "Pilot", kind, period: kind === "FREE" ? "NONE" : "CALENDAR_MONTH",
      price: { amountMinor: price, currency: "EUR", exponent: 2 },
      limits: [
        { kind: "SEAT", unlimited: false, limit: seats },
        { kind: "PROJECT", unlimited: false, limit: "3" },
        { kind: "STORAGE_BYTES", unlimited: false, limit: "10000000" },
        kind === "FREE" ? { kind: "TASK_LIFETIME", unlimited: false, limit: "50" } : { kind: "TASK_LIFETIME", unlimited: true },
      ],
      capabilities: ["projects.basic"],
    },
  });
  const publish = (id: string, version: string) => admin.executeAdminManagement({
    resource: "plans", action: "PUBLISH_PLAN", actor, target: id, version, key: key(), review: [], body: { confirmed: true },
  });
  const flag = async (target: string, value: boolean | string) => {
    const row = (await admin.readAdminManagement({ resource: "flags", actor })).items.find(row => row.id === target)!;
    return admin.executeAdminManagement({
      resource: "flags", action: "UPDATE_FLAG", actor, target, version: row.version, key: key(), review: [],
      body: typeof value === "boolean" ? { booleanValue: value } : { integerValue: value },
    });
  };
  const hooks = (value: Record<string, unknown>) => local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(value));
  return { local, admin, actor, product, open, plans, draft, publish, flag, hooks };
}

describe("management writes share the product mock backend", () => {
  it("publishes a selectable version with its price, invoice, limits and immutable older terms", async () => {
    const { local, product, open, plans, draft, publish } = await setup();
    const first = (await draft()).row!;
    expect((await plans()).some(plan => plan.id === first.id)).toBe(false);
    await expect(product.createTenant({ name: "Draft denied", planVersionId: first.id }, key())).rejects.toMatchObject({ status: 400 });
    expect((await publish(first.id, first.version)).row?.version).toBe(first.version);
    expect((await plans()).find(plan => plan.id === first.id)).toMatchObject({ code: "PILOT", price: { amountMinor: "12345" } });
    const creationKey = key();
    const made = await product.createTenant({ name: "Pilot one", planVersionId: first.id }, creationKey);
    const id = made.tenant.id;
    const stored = JSON.parse(local.getItem(MOCK_SERVER_KEY)!);
    expect(stored.tenants.find((row: { id: string }) => row.id === id)).toMatchObject({ seatLimit: "7" });
    expect(stored.invoices.find((row: { tenantId: string }) => row.tenantId === id)).toMatchObject({
      total: { amountMinor: "12345", currency: "EUR", exponent: 2 }, lines: [{ description: "Pilot plan", total: { amountMinor: "12345" } }],
    });
    const next = (await draft("23456", "11")).row!;
    await publish(next.id, next.version);
    expect((await plans()).filter(plan => plan.code === "PILOT").map(plan => plan.id)).toEqual([next.id]);
    expect((await product.createTenant({ name: "Pilot one", planVersionId: first.id }, creationKey)).tenant.id).toBe(id);
    await expect(product.createTenant({ name: "Old version denied", planVersionId: first.id }, key())).rejects.toMatchObject({ status: 400 });
    const newer = await product.createTenant({ name: "Pilot two", planVersionId: next.id }, key());
    const reloaded = open();
    await reloaded.enterCompany(id);
    expect(await reloaded.getSubscription(id)).toMatchObject({ planVersionId: first.id, currentTerms: { id: first.id, price: { amountMinor: "12345" } } });
    expect((await reloaded.getTenantQuotas(id)).quotas.find(row => row.kind === "SEAT")).toMatchObject({ limit: "7" });
    await reloaded.enterCompany(newer.tenant.id);
    expect((await reloaded.getTenantQuotas(newer.tenant.id)).quotas.find(row => row.kind === "SEAT")).toMatchObject({ limit: "11" });
    expect((await plans()).find(plan => plan.id === MOCK_PLAN_IDS.teamRetired)?.state).toBe("RETIRED");
  });

  it("selects a newly published FREE snapshot from PAID, including replay, terms and seat limits", async () => {
    const { product, local, draft, publish } = await setup("tom@example.com");
    const free = (await draft("0", "11", "PILOT_FREE", "FREE")).row!;
    await publish(free.id, free.version);
    const tenantId = MOCK_TENANT_IDS.umbrella;
    await product.enterCompany(tenantId);
    const before = await product.getSubscription(tenantId);
    const request = key();
    const input = { planVersionId: free.id, currency: "EUR", paymentMethod: "PSP" } as const;
    const answer = await product.changeSubscriptionPlan(tenantId, input, before.version!, request);
    expect(answer).toMatchObject({
      effect: "IMMEDIATE", invoiceId: null,
      subscription: { planVersionId: free.id, currentTerms: { id: free.id, kind: "FREE" }, paidThrough: null },
    });
    expect((await product.getSubscription(tenantId)).currentTerms?.id).toBe(free.id);
    expect((await product.getTenantQuotas(tenantId)).quotas.find(row => row.kind === "SEAT")).toMatchObject({ limit: "11" });
    expect((await product.getEntitlement(tenantId)).planVersionId).toBe(free.id);
    const stored = JSON.parse(local.getItem(MOCK_SERVER_KEY)!);
    expect(stored.freeLedger[product.currentAccountId()!]).toBe(tenantId);
    expect(await product.changeSubscriptionPlan(tenantId, input, before.version!, request)).toEqual(answer);
    expect(JSON.parse(local.getItem(MOCK_SERVER_KEY)!).freeLedger).toEqual(stored.freeLedger);
  });

  it("changes FREE to another published FREE while the same target stays a no-op", async () => {
    const { product, local, draft, publish } = await setup("tom@example.com");
    const first = (await draft("0", "11", "PILOT_FREE", "FREE")).row!;
    const next = (await draft("0", "13", "OTHER_FREE", "FREE")).row!;
    await publish(first.id, first.version);
    await publish(next.id, next.version);
    const tenantId = MOCK_TENANT_IDS.umbrella;
    await product.enterCompany(tenantId);
    const paid = await product.getSubscription(tenantId);
    await product.changeSubscriptionPlan(tenantId, { planVersionId: first.id, currency: "EUR", paymentMethod: "PSP" }, paid.version!, key());
    const before = await product.getSubscription(tenantId);
    const ledger = JSON.parse(local.getItem(MOCK_SERVER_KEY)!).freeLedger;
    const request = key();
    const input = { planVersionId: next.id, currency: "EUR", paymentMethod: "PSP" } as const;
    const answer = await product.changeSubscriptionPlan(tenantId, input, before.version!, request);
    expect(answer).toMatchObject({
      effect: "IMMEDIATE", invoiceId: null,
      subscription: { planVersionId: next.id, currentTerms: { id: next.id, kind: "FREE" } },
    });
    expect((await product.getTenantQuotas(tenantId)).quotas.find(row => row.kind === "SEAT")).toMatchObject({ limit: "13" });
    expect(await product.changeSubscriptionPlan(tenantId, input, before.version!, request)).toEqual(answer);
    const entitlement = await product.getEntitlement(tenantId);
    const current = await product.getSubscription(tenantId);
    const noOp = await product.changeSubscriptionPlan(tenantId, input, current.version!, key());
    expect(noOp.subscription?.version).toBe(current.version);
    expect(await product.getEntitlement(tenantId)).toMatchObject({ planVersionId: next.id, version: entitlement.version, limits: entitlement.limits });
    expect(JSON.parse(local.getItem(MOCK_SERVER_KEY)!).freeLedger).toEqual(ledger);
  });

  it("selecting the same FREE cancels an unpaid change and moves the version only once", async () => {
    const { product, local, draft, publish } = await setup("tom@example.com");
    const free = (await draft("0", "11", "PILOT_FREE", "FREE")).row!;
    await publish(free.id, free.version);
    const tenantId = MOCK_TENANT_IDS.umbrella;
    await product.enterCompany(tenantId);
    const paid = await product.getSubscription(tenantId);
    const input = { planVersionId: free.id, currency: "EUR", paymentMethod: "PSP" } as const;
    await product.changeSubscriptionPlan(tenantId, input, paid.version!, key());
    const before = await product.getSubscription(tenantId);
    await product.putBillingProfile(tenantId, TEST_BILLING_BUYER, "0", key());
    const pending = await product.changeSubscriptionPlan(tenantId, { ...input, planVersionId: MOCK_PLAN_IDS.business }, before.version!, key());
    expect(pending.effect).toBe("AFTER_PAYMENT");
    const current = await product.getSubscription(tenantId);
    const request = key();
    const answer = await product.changeSubscriptionPlan(tenantId, input, current.version!, request);
    expect(answer.subscription).toMatchObject({ planVersionId: free.id, version: String(BigInt(current.version!) + 1n) });
    const stored = JSON.parse(local.getItem(MOCK_SERVER_KEY)!);
    expect(stored.tenants.find((row: { id: string }) => row.id === tenantId).subscription).not.toHaveProperty("activeChange");
    expect(stored.invoices.find((row: { id: string }) => row.id === pending.invoiceId).state).toBe("VOID");
    expect(await product.changeSubscriptionPlan(tenantId, input, current.version!, request)).toEqual(answer);
  });

  it("applies the exact FREE snapshot through the existing plan hook without spending an allowance", async () => {
    const { product, local, hooks, draft, publish } = await setup("tom@example.com");
    const free = (await draft("0", "11", "PILOT_FREE", "FREE")).row!;
    await publish(free.id, free.version);
    const tenantId = MOCK_TENANT_IDS.umbrella;
    await product.enterCompany(tenantId);
    const ledger = JSON.parse(local.getItem(MOCK_SERVER_KEY)!).freeLedger;
    hooks({ applyPlan: { [tenantId]: free.id } });
    expect(await product.getSubscription(tenantId)).toMatchObject({ planVersionId: free.id, currentTerms: { id: free.id } });
    expect((await product.getTenantQuotas(tenantId)).quotas.find(row => row.kind === "SEAT")).toMatchObject({ limit: "11" });
    expect(JSON.parse(local.getItem(MOCK_SERVER_KEY)!).freeLedger).toEqual(ledger);
  });

  it("uses numeric published versions and never selects a newer draft", async () => {
    const { local, plans, draft, publish } = await setup();
    const first = (await draft()).row!;
    await publish(first.id, first.version);
    const state = JSON.parse(local.getItem(MANAGEMENT_MOCK_KEY)!);
    state.plans.find((row: { id: string }) => row.id === first.id).version = "9";
    local.setItem(MANAGEMENT_MOCK_KEY, JSON.stringify(state));
    const next = (await draft()).row!;
    expect(next.version).toBe("10");
    expect((await plans()).filter(plan => plan.code === "PILOT").map(plan => plan.version)).toEqual(["9"]);
    await publish(next.id, next.version);
    expect((await plans()).filter(plan => plan.code === "PILOT").map(plan => plan.version)).toEqual(["10"]);
  });

  it("turns EXPORT off for decisions and new commands while replay and explicit overrides remain valid", async () => {
    const { product, flag, hooks } = await setup();
    await product.enterCompany(NW);
    const request = key();
    const accepted = await product.createTenantExport(NW, { includeAttachments: false }, request);

    await flag("EXPORT", false);
    const denied = await product.getTenantCapabilities(NW);
    expect(denied.capabilities.find(item => item.action === "export.create")).toMatchObject({ allowed: false, denialCodes: ["CAPABILITY_DISABLED"], disabledFlags: ["EXPORT"] });
    await expect(product.createTenantExport(NW, { includeAttachments: false }, key())).rejects.toMatchObject({ status: 403, code: "CAPABILITY_DISABLED", details: { disabledFlags: "EXPORT" } });
    expect((await product.createTenantExport(NW, { includeAttachments: false }, request)).id).toBe(accepted.id);
    hooks({ exportEnabled: true });
    expect((await product.getTenantCapabilities(NW)).capabilities.find(item => item.action === "export.create")?.allowed).toBe(true);
    await expect(product.createTenantExport(NW, { includeAttachments: false }, key())).resolves.toHaveProperty("id");
    await flag("EXPORT", true);
    hooks({ exportEnabled: false });
    expect((await product.getTenantCapabilities(NW)).capabilities.find(item => item.action === "export.create")?.allowed).toBe(false);
    await flag("EXPORT", false);
    hooks({ restrict: { [NW]: ["PLATFORM_BLOCK"] }, contentReadUnderRestriction: false });
    expect((await product.getTenantCapabilities(NW)).capabilities.find(item => item.action === "export.create")?.denialCodes).toEqual(["SCOPE_DENIED"]);
  });

  it("uses configured durations for new creation, invitations and capability snapshots, preserving a null hook", async () => {
    const { local, product, flag, hooks } = await setup();
    await flag("UNPAID_CREATION_WINDOW_SECONDS", "7200");
    await flag("INVITATION_TTL_SECONDS", "3600");
    await flag("WIRE_RECONCILIATION_TARGET_SECONDS", "1800");
    const created = await product.createTenant({ name: "Short deadline", planVersionId: MOCK_PLAN_IDS.team }, key());
    expect(Date.parse(created.tenant.creationDeadline!) - Date.parse(created.tenant.createdAt!)).toBe(7200_000);
    await product.enterCompany(NW);
    const cap = await product.getTenantCapabilities(NW);
    expect(cap.wireReconciliationTargetSeconds).toBe(1800);
    const transport = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 }).transport();
    const account = await transport.startWebSession({ email: "anna@example.com", password: "mock" }, key()) as { accessToken: string };
    const company = await transport.createTenantSession(account.accessToken, NW, key()) as { accessToken: string };
    const raw = await transport.getTenantCapabilities(company.accessToken, NW, new AbortController().signal) as { durationsSeconds: Record<string, number> };
    expect(raw.durationsSeconds).toEqual({ UNPAID_CREATION_WINDOW_SECONDS: 7200, WIRE_RECONCILIATION_TARGET_SECONDS: 1800 });
    const pending = (await product.listTenantInvitations(NW, {})).items.find(row => row.id === MOCK_INVITATION_IDS.kai)!;
    await product.revokeTenantInvitation(NW, pending.id!, pending.version!, key());
    const invitation = await product.createTenantInvitation(NW, { email: "registry@example.com", role: "MEMBER", projectGrants: [] }, key());
    expect(Date.parse(invitation.expiresAt!) - Date.parse(invitation.issuedAt!)).toBe(3600_000);
    hooks({ reconciliationTargetSeconds: null });
    expect((await product.getTenantCapabilities(NW)).wireReconciliationTargetSeconds).toBeNull();
    expect((await transport.getTenantCapabilities(company.accessToken, NW, new AbortController().signal) as { durationsSeconds: Record<string, number> }).durationsSeconds).toEqual({ UNPAID_CREATION_WINDOW_SECONDS: 7200 });
    hooks({ reconciliationTargetSeconds: 42 });
    expect((await product.getTenantCapabilities(NW)).wireReconciliationTargetSeconds).toBe(42);
  });

  it("disables only a new owner pause, preserving an existing restriction and the ability to resume", async () => {
    const { product, flag, hooks } = await setup();
    await product.enterCompany(NW);
    const before = await product.getTenant(NW);
    await flag("OWNER_PAUSE", false);
    await expect(product.pauseTenant(NW, before.version!, key())).rejects.toMatchObject({ status: 403, code: "CAPABILITY_DISABLED" });
    expect((await product.getTenant(NW)).restrictions).not.toContain("OWNER_PAUSE");
    hooks({ ownerPauseEnabled: true });
    const paused = await product.pauseTenant(NW, before.version!, key());
    hooks({});
    expect((await product.getTenant(NW)).restrictions).toContain("OWNER_PAUSE");
    expect((await product.resumeTenant(NW, paused.version!, key())).restrictions).not.toContain("OWNER_PAUSE");
    hooks({ ownerPauseEnabled: false });
    await flag("OWNER_PAUSE", true);
    const current = await product.getTenant(NW);
    await expect(product.pauseTenant(NW, current.version!, key())).rejects.toMatchObject({ status: 403, code: "CAPABILITY_DISABLED" });
  });

  it("keeps zero-version plans and flags read-only", async () => {
    const { local, admin, actor } = await setup();
    await admin.readAdminManagement({ resource: "flags", actor });
    // Initialize the shared record with a valid write before emulating an older readable server version.
    const command: ManagementCommand = { resource: "flags", action: "UPDATE_FLAG", actor, target: "EXPORT", version: "1", key: key(), review: [], body: { booleanValue: false } };
    await admin.executeAdminManagement(command);
    const state = JSON.parse(local.getItem(MANAGEMENT_MOCK_KEY)!);
    state.flags.find((row: { key: string }) => row.key === "EXPORT").version = "0";
    state.plans[0].version = "0";
    local.setItem(MANAGEMENT_MOCK_KEY, JSON.stringify(state));
    expect((await admin.readAdminManagement({ resource: "flags", actor })).items.find(row => row.id === "EXPORT")?.version).toBe("0");
    expect((await admin.readAdminManagement({ resource: "plans", actor })).items.some(row => row.version === "0")).toBe(true);
    const before = local.getItem(MANAGEMENT_MOCK_KEY);
    await expect(admin.executeAdminManagement({ ...command, version: "0", key: key() })).rejects.toMatchObject({ status: 400 });
    await expect(admin.executeAdminManagement({ ...command, resource: "plans", action: "PUBLISH_PLAN", target: state.plans[0].id, version: "0", key: key(), body: { confirmed: true } })).rejects.toMatchObject({ status: 400 });
    expect(local.getItem(MANAGEMENT_MOCK_KEY)).toBe(before);
  });
});

it("returns a bounded opaque hash of every public flag, stable on replay and row ordering", async () => {
  const { local, admin, actor, flag } = await setup();
  const transport = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 }).transport();
  const global = await transport.startWebSession({ email: "anna@example.com", password: "mock" }, key()) as { accessToken: string };
  const session = await transport.createTenantSession(global.accessToken, NW, key()) as { accessToken: string };
  const version = async () => {
    const caps = await transport.getTenantCapabilities(session.accessToken, NW, new AbortController().signal) as { flagVersion: string };
    expect(caps.flagVersion).toMatch(/^[a-f0-9]{64}$/);
    expect(caps.flagVersion.length).toBeLessThanOrEqual(100);
    expect(caps.flagVersion).not.toContain("OWNER_PAUSE");
    return caps.flagVersion;
  };
  const before = await version();
  const account = (await admin.readAdminManagement({ resource: "accounts", actor, target: "16ad2404-96e3-4c51-b00d-55c5d1451d3c" })).items[0];
  await admin.executeAdminManagement({ resource: "accounts", action: "BLOCK", actor, target: account.id, version: account.version, key: key(), review: [], body: { action: "BLOCK", confirmed: true, reason: "Verified account review" } });
  expect(await version()).toBe(before);
  await flag("OWNER_PAUSE", false);
  const ownerChanged = await version(); expect(ownerChanged).not.toBe(before);
  const row = (await admin.readAdminManagement({ resource: "flags", actor })).items.find(row => row.id === "EXPORT")!;
  const command: ManagementCommand = { resource: "flags", action: "UPDATE_FLAG", actor, target: row.id, version: row.version, key: key(), review: [], body: { booleanValue: false } };
  await admin.executeAdminManagement(command);
  const exportChanged = await version(); expect(exportChanged).not.toBe(ownerChanged);
  await admin.executeAdminManagement(command); expect(await version()).toBe(exportChanged);
  const stored = JSON.parse(local.getItem(MANAGEMENT_MOCK_KEY)!);
  stored.flags.reverse(); local.setItem(MANAGEMENT_MOCK_KEY, JSON.stringify(stored));
  expect(await version()).toBe(exportChanged);
});
