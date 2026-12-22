import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { MANAGEMENT_MOCK_KEY, type ManagementCommand } from "../adminManagement";
import { apiErrorFacts, refusalCode } from "../errors";
import { createLocalLockManager } from "../webSession";
import { MOCK_ACCOUNT_IDS as ids, MockTaskaStore } from "./MockTaskaApi";
import { MOCK_MAILBOX_KEY, MOCK_TENANT_IDS, MockTenantServer, type MockMailboxEntry } from "./MockTenantServer";
import { createAccountSessionMockApi } from "./mockCompanies";
const profile = { accountKey: "taska.admin.webSession", refreshLock: "admin-test-lock", companies: false };
async function setup(local = new MemoryStorage(), email = "mark@example.com", now: () => number = Date.now) {
  const api = createAccountSessionMockApi({ profile, local, session: new MemoryStorage(), events: null, locks: createLocalLockManager(), latencyMs: 0, now });
  const start = await api.signIn({ email, password: "mock-password" });
  if (start.status === "ADMIN_MFA_REQUIRED") {
    const mail = (JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[]).filter(row => row.kind === "ADMIN_LOGIN_CODE").at(-1);
    await api.verifyAdminMfa(start.challenge.challengeId, mail?.code ?? "");
  }
  const actor = api.currentAccountId()!;
  const command = async (target: string, action: string): Promise<ManagementCommand> => {
    const row = (await api.readAdminManagement({ resource: "accounts", actor, target })).items[0];
    return { resource: "accounts", actor, action, target, version: row.version, key: crypto.randomUUID(), review: [],
      body: action === "DELETE_ACCOUNT" ? { confirmed: true, reason: "Verified", expectedAccountVersion: row.version } : { confirmed: true, reason: "Verified", action } };
  };
  return { api, local, command, actor };
}
const caught = (promise: Promise<unknown>) => promise.then(() => { throw new Error("Expected refusal"); }, error => error);
describe("management and existing session routes", () => {
  it("the first Users action is visible to Accounts and login after reload", async () => {
    const { api, local } = await setup();
    expect(local.getItem(MANAGEMENT_MOCK_KEY)).toBeNull();
    await api.blockUser(ids.sofia, "Verified");
    const reloaded = createAccountSessionMockApi({ profile, local, session: new MemoryStorage(), events: null, latencyMs: 0 });
    expect((await reloaded.readAdminManagement({ resource: "accounts", actor: ids.mark, target: ids.sofia })).items[0].fields.state).toBe("BLOCKED");
    const transport = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 }).transport();
    await expect(transport.startWebSession({ email: "sofia@example.com", password: "mock" }, crypto.randomUUID())).rejects.toMatchObject({ status: 401, code: "AUTHENTICATION_REQUIRED" });
    await reloaded.unblockUser(ids.sofia, "Verified");
    expect((await reloaded.readAdminManagement({ resource: "accounts", actor: ids.mark, target: ids.sofia })).items[0].fields.state).toBe("ACTIVE");
  });
  it("a real invited snapshot stays invited after block, reload and existing Users unblock", async () => {
    const first = await setup();
    const leo = "b0e3d1c4-1f24-4a1a-9a3e-2ad0c9f7b511";
    await first.api.executeAdminManagement(await first.command(leo, "BLOCK"));
    const reloaded = createAccountSessionMockApi({ profile, local: first.local, session: new MemoryStorage(), events: null, latencyMs: 0 });
    await expect(reloaded.unblockUser(leo, "Verified")).resolves.toMatchObject({ currentStatus: "INVITED" });
    expect((await reloaded.readAdminManagement({ resource: "accounts", actor: ids.mark, target: leo })).items[0].fields.state).toBe("INVITED");
  });
  it("does not resurrect a deleted account through the existing Users action", async () => {
    const { api, local, command } = await setup();
    await api.executeAdminManagement(await command(ids.nina, "DELETE_ACCOUNT"));
    const error = await caught(api.unblockUser(ids.nina, "Cannot resurrect"));
    expect(apiErrorFacts(error).status).toBe(409);
    expect(refusalCode(error)).toBe("INVALID_STATE");
    const reloaded = createAccountSessionMockApi({ profile, local, session: new MemoryStorage(), events: null, latencyMs: 0 });
    expect((await reloaded.readAdminManagement({ resource: "accounts", actor: ids.mark, target: ids.nina })).items[0].fields.state).toBe("DELETED");
    expect(JSON.parse(local.getItem(MANAGEMENT_MOCK_KEY)!).accounts[ids.nina].state).toBe("DELETED");
  });
  it("block then unblock never revives a bearer or refresh token issued before the block", async () => {
    const { api, local, command } = await setup();
    const transport = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 }).transport();
    const session = await transport.startWebSession({ email: "sofia@example.com", password: "mock" }, crypto.randomUUID()) as { accessToken: string; refreshToken: string };
    await api.executeAdminManagement(await command(ids.sofia, "BLOCK"));
    await api.executeAdminManagement(await command(ids.sofia, "UNBLOCK"));
    await expect(transport.listTenants(session.accessToken, {}, new AbortController().signal)).rejects.toMatchObject({ status: 401 });
    await expect(transport.refreshWebSession(session.refreshToken, crypto.randomUUID())).rejects.toMatchObject({ status: 401 });
  });
  it("ordinary users cannot read or execute management even through the API client", async () => {
    const { api, actor } = await setup(undefined, "anna@example.com");
    await expect(api.readAdminManagement({ resource: "flags", actor })).rejects.toMatchObject({ status: 403 });
    await expect(api.executeAdminManagement({ resource: "accounts", actor, target: ids.sofia, action: "BLOCK", version: "1", key: crypto.randomUUID(), review: [], body: { action: "BLOCK", reason: "No authority", confirmed: true } })).rejects.toMatchObject({ status: 403 });
  });
  it("role changes revoke existing families and the new ordinary session cannot use old Users writes", async () => {
    const { api, local, command } = await setup();
    await api.executeAdminManagement(await command(ids.nina, "UNBLOCK"));
    await api.executeAdminManagement(await command(ids.nina, "SET_GLOBAL_ADMIN_ROLE"));
    await api.executeAdminManagement(await command(ids.mark, "SET_USER_ROLE"));
    const ordinary = await setup(local);
    await expect(ordinary.api.blockUser(ids.sofia, "No longer admin")).rejects.toMatchObject({ status: 403 });
    await expect(ordinary.api.resetCredentialLockout(ids.sofia, "No longer admin")).rejects.toMatchObject({ status: 403 });
  });
});


it("the account-only adapter preserves verified family metadata, notifications and the platform catalog across a real new login", async () => {
  let at = Date.now();
  const now = () => at;
  const { local, actor } = await setup(undefined, "mark@example.com", now);
  const events = new EventTarget();
  const api = createAccountSessionMockApi({ profile, local, session: new MemoryStorage(), events, locks: createLocalLockManager(), latencyMs: 0, now });
  const family = api.currentAccountSessionId();
  expect(family).toEqual(expect.any(String));
  expect(api.currentAccountId()).toBe(actor);
  expect(api.observedAccountId()).toBe(actor);
  expect(api.accountMfaVerified()).toBe(true);
  expect(api.currentWorkspace()).toBeNull();
  const page = await api.listAdministrativeTenants({ limit: 1 });
  expect(page.items.map(row => row.id)).toEqual([MOCK_TENANT_IDS.northwind]);
  const version = api.accountContextVersion();
  const changed = vi.fn();
  api.onWorkspaceChange(changed);
  at += 60_001; // Respect the real per-user MFA delivery cooldown.
  const next = await setup(local, "mark@example.com", now);
  expect(next.api.currentAccountSessionId()).not.toBe(family);
  expect(api.currentAccountSessionId()).toBeNull();
  expect(api.accountMfaVerified()).toBe(false);
  await expect(api.readAdminManagement({ resource: "flags", actor })).rejects.toMatchObject({ name: "WorkspaceClosedError" });
  events.dispatchEvent(new StorageEvent("storage", { key: profile.accountKey }));
  expect(changed).toHaveBeenCalledTimes(1);
  expect(api.currentAccountSessionId()).toBe(next.api.currentAccountSessionId());
  expect(api.accountMfaVerified()).toBe(true);
  expect(api.accountContextVersion()).toBeGreaterThan(version);
  expect((await api.listAdministrativeTenants({ limit: 1 })).items.map(row => row.id)).toEqual([MOCK_TENANT_IDS.northwind]);
  await expect(api.listAdministrativeTenants({ limit: 1, cursor: page.nextCursor! })).rejects.toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
});
