import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { capabilityOf } from "../billing";
import { createLocalLockManager } from "../webSession";
import { createCompaniesMockApi } from "./mockCompanies";
import { MOCK_MAILBOX_KEY, MOCK_TENANT_HOOKS_KEY, MOCK_TENANT_IDS, type MockMailboxEntry } from "./MockTenantServer";

const A = MOCK_TENANT_IDS.northwind;
const B = MOCK_TENANT_IDS.globex;
const key = () => crypto.randomUUID();
function browser(hooks: Record<string, unknown> = {}) {
  const local = new MemoryStorage();
  local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(hooks));
  const locks = createLocalLockManager();
  const open = () => createCompaniesMockApi({ local, session: new MemoryStorage(), locks, events: null, latencyMs: 0, ownershipWaitMs: 25 });
  return { local, open };
}
const mail = (local: MemoryStorage) => (JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[]).filter(row => row.kind === "TENANT_DELETION_CODE");
async function owner(hooks: Record<string, unknown> = {}) {
  const scope = browser(hooks), api = scope.open();
  await api.signIn({ email: "anna@example.com", password: "x" });
  await api.enterCompany(A);
  return { ...scope, api };
}

describe("mock company deletion matches the owner and purpose contract", () => {
  it.each(["OWNER_PAUSE", "PAYMENT_EXPIRED", "SEAT_OVERQUOTA"])("does not invent a denial for %s", async restriction => {
    const { api } = await owner({ restrict: { [A]: [restriction] } });
    expect(capabilityOf(await api.getTenantCapabilities(A), "tenant.delete")?.allowed).toBe(true);
    await expect(api.createTenantDeletionChallenge(A, "EMAIL", key())).resolves.toMatchObject({ delivery: "EMAIL" });
  });
  it.each(["PLATFORM_BLOCK", "PAYMENT_DISPUTE", "PENDING_FIRST_PAYMENT"])("refuses %s without sending a code", async restriction => {
    const { api, local } = await owner({ restrict: { [A]: [restriction] } });
    expect(capabilityOf(await api.getTenantCapabilities(A), "tenant.delete")?.allowed).toBe(false);
    await expect(api.createTenantDeletionChallenge(A, "EMAIL", key())).rejects.toBeDefined();
    expect(mail(local)).toHaveLength(0);
  });
  it("a non-owner admin cannot start deletion", async () => {
    const { open } = browser(), api = open();
    await api.signIn({ email: "priya@example.com", password: "x" });
    await api.enterCompany(MOCK_TENANT_IDS.cyberdyne);
    await expect(api.createTenantDeletionChallenge(MOCK_TENANT_IDS.cyberdyne, "EMAIL", key())).rejects.toMatchObject({ status: 403 });
  });
  it("challenge key replays; a new request within 60 seconds is rate limited", async () => {
    const { api, local } = await owner();
    const press = key();
    const first = await api.createTenantDeletionChallenge(A, "EMAIL", press);
    expect(await api.createTenantDeletionChallenge(A, "EMAIL", press)).toEqual(first);
    await expect(api.createTenantDeletionChallenge(A, "EMAIL", key())).rejects.toMatchObject({ status: 429 });
    expect(mail(local)).toHaveLength(1);
  });
  it("wrong code is 422 and does not sign out; corrected code uses a new key, and B survives", async () => {
    const { api, local } = await owner({ tenantDeletion: { stepMs: 0 } });
    const company = await api.getTenant(A);
    const challenge = await api.createTenantDeletionChallenge(A, "EMAIL", key());
    const code = mail(local).at(-1)!.code!;
    const wrong = code === "00000000" ? "11111111" : "00000000";
    const rejectedKey = key();
    const body = { challengeId: challenge.challengeId, code: wrong, confirmed: true as const, confirmedName: company.name! };
    await expect(api.deleteTenant(A, body, company.version!, rejectedKey)).rejects.toMatchObject({ status: 422 });
    expect(api.currentWorkspace()?.tenantId).toBe(A);
    await expect(api.deleteTenant(A, { ...body, code }, company.version!, rejectedKey)).rejects.toMatchObject({ status: 422 });
    const operation = await api.deleteTenant(A, { ...body, code }, company.version!, key());
    expect(operation.type).toBe("DELETE_TENANT");
    expect(api.currentAccountId()).not.toBeNull();
    expect(api.currentWorkspace()).toBeNull();
    await expect(api.getTenantDeletionOperation(A, operation.id)).resolves.toMatchObject({ state: "SUCCEEDED" });
    await api.enterCompany(B);
    expect(api.currentWorkspace()?.tenantId).toBe(B);
  });
  it("a challenge from another purpose cannot delete this company", async () => {
    const { api } = await owner();
    const company = await api.getTenant(A);
    await expect(api.deleteTenant(A, { challengeId: key(), code: "12345678", confirmed: true, confirmedName: company.name! }, company.version!, key())).rejects.toMatchObject({ status: 422 });
    expect((await api.getTenant(A)).lifecycle).toBe("ACTIVE");
  });
});
