import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import type { AdminGrantRequest } from "../adminGrants";
import type { FinanceCommand } from "../adminFinance";
import { createLocalLockManager } from "../webSession";
import { FINANCE_IDS } from "./MockAdminFinance";
import { createAccountSessionMockApi } from "./mockCompanies";
import { MOCK_MAILBOX_KEY, MOCK_TENANT_HOOKS_KEY, type MockMailboxEntry } from "./MockTenantServer";

const profile = { accountKey: "integration.admin.webSession", refreshLock: "integration.admin.refresh", companies: false };
async function admin() {
  const local = new MemoryStorage();
  const api = createAccountSessionMockApi({
    profile, local, session: new MemoryStorage(), locks: createLocalLockManager(), events: null, latencyMs: 0,
  });
  const answer = await api.signIn({ email: "mark@example.com", password: "mock-password" });
  if (answer.status !== "ADMIN_MFA_REQUIRED") throw new Error("Expected emailed sign-in challenge");
  const mail = (JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[])
    .filter(row => row.kind === "ADMIN_LOGIN_CODE").at(-1);
  await api.verifyAdminMfa(answer.challenge.challengeId, mail?.code ?? "");
  const command: FinanceCommand = {
    action: "reconcile", actorId: api.currentAccountId()!, id: FINANCE_IDS.partial, key: crypto.randomUUID(),
    body: { confirmed: true, evidenceReference: "mock/evidence" },
  };
  return { api, local, command };
}

describe("Finance shares the account console without changing other command hooks", () => {
  it.each(["list", "counter"])("retains the accepted financial result and exact replay for the %s loss hook", async format => {
    const { api, local, command } = await admin();
    const loss = format === "list" ? ["executeAdminFinance"] : { executeAdminFinance: 1 };
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ loseAnswer: loss }));
    await expect(api.executeAdminFinance(command)).rejects.toBeInstanceOf(TypeError);
    expect(JSON.parse(local.getItem(MOCK_TENANT_HOOKS_KEY)!).loseAnswer)
      .toEqual(format === "list" ? [] : { executeAdminFinance: 0 });
    const before = await api.getAdminFinanceInvoice(FINANCE_IDS.company, FINANCE_IDS.invoice);
    expect(before).toMatchObject({
      state: "PARTIALLY_PAID", allocated: { amountMinor: "0" },
      matchedUnallocated: { amountMinor: "1200" }, remaining: { amountMinor: "800" },
    });
    await expect(api.executeAdminFinance(command)).resolves.toMatchObject({
      outcome: "PARTIAL_WAITING", payment: { id: FINANCE_IDS.partial, state: "CONFIRMED" },
    });
    expect(await api.getAdminFinanceInvoice(FINANCE_IDS.company, FINANCE_IDS.invoice)).toEqual(before);
    const periods = await api.listAdminFinance({ collection: "periods", tenantId: FINANCE_IDS.company, limit: 50 });
    expect(periods.items.filter(row => row.invoiceId === FINANCE_IDS.invoice)).toEqual([]);
  });

  it("leaves a counted Finance loss intact through an OAuth grant command and a profile refusal", async () => {
    const { api, local, command } = await admin();
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({
      loseAnswer: { executeAdminFinance: 1 },
      refuseNext: { getCurrentUser: { status: 503, code: "SERVICE_UNAVAILABLE" } },
    }));
    const body: AdminGrantRequest = {
      kind: "OAUTH", name: "Integration compatibility", oauthClientId: "integration-oauth", expiresInDays: 7,
      scope: { kind: "TENANT_SET", tenantIds: [FINANCE_IDS.company] }, level: "READ", manageGlobalAccounts: false,
    };
    const made = await api.createAdminIntegrationGrant(body, crypto.randomUUID());
    expect(made.grant.kind).toBe("OAUTH");
    expect(made.secret).toBeNull();
    await expect(api.getCurrentUser()).rejects.toMatchObject({ status: 503, code: "SERVICE_UNAVAILABLE" });
    expect((await api.getCurrentUser()).id).toBe(command.actorId);
    expect(JSON.parse(local.getItem(MOCK_TENANT_HOOKS_KEY)!).loseAnswer).toEqual({ executeAdminFinance: 1 });
    await expect(api.executeAdminFinance(command)).rejects.toBeInstanceOf(TypeError);
    await expect(api.executeAdminFinance(command)).resolves.toMatchObject({ outcome: "PARTIAL_WAITING" });
    expect((await api.listAdminIntegrationGrants()).items.filter(row => row.id === made.grant.id)).toHaveLength(1);
    expect(api.currentWorkspace()).toBeNull();
  });
});
