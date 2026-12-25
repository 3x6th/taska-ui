import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { ManagementAnswerError, managementRow, type ManagementCommand } from "../adminManagement";
import { WorkspaceClosedError } from "../errors";
import { MOCK_ACCOUNT_IDS as ids } from "../mock/MockTaskaApi";
import { MOCK_TENANT_IDS } from "../mock/MockTenantServer";
import { createLocalLockManager } from "../webSession";
import { RestTaskaApi } from "./RestTaskaApi";
const profile = { accountKey: "taska.admin.webSession", refreshLock: "management-test", companies: false };
const account = { userId: ids.sofia, role: "USER", state: "ACTIVE", version: "9223372036854775807" };
const company = { id: MOCK_TENANT_IDS.initech, name: "Initech", ownerId: ids.anna, lifecycle: "ACTIVE", restrictions: ["OWNER_PAUSE"], createdAt: "2026-01-01T00:00:00Z", version: "7", ownerVersion: "1" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
async function setup() {
  const local = new MemoryStorage();
  const sent: { path: string; init: RequestInit }[] = [];
  const fetch = vi.fn(async (path: string, init: RequestInit = {}) => {
    sent.push({ path, init });
    if (path.endsWith("/auth/web-sessions")) return json({ sessionId: "global", userId: ids.mark, accessToken: "global-access", refreshToken: "global-refresh-0123456789abcdef0123456789", mfaVerified: true });
    if (path.endsWith("/deletion")) return json({ id: crypto.randomUUID(), type: "DELETE_ACCOUNT", state: "RUNNING", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" }, 202);
    if (path.includes("/accounts/")) return json({ ...account, ...(init.method === "POST" ? { state: "BLOCKED" } : {}) });
    if (path.includes("platform-block")) return json({ ...company, restrictions: ["OWNER_PAUSE", "PLATFORM_BLOCK"] });
    if (path.includes("/tenants/")) return json(company);
    return json({ items: path.includes("/admin/tenants") ? [company] : [] });
  });
  vi.stubGlobal("fetch", fetch);
  const api = new RestTaskaApi("/api/v1", { tenancy: false, webSession: profile, local, session: new MemoryStorage(), locks: createLocalLockManager(), events: null });
  await api.signIn({ email: "mark@example.com", password: "test" });
  const command: ManagementCommand = { resource: "accounts", actor: ids.mark, action: "BLOCK", target: ids.sofia, version: account.version, key: crypto.randomUUID(), review: [], body: { action: "BLOCK", reason: "Verified", confirmed: true } };
  return { api, local, sent, fetch, command };
}
afterEach(() => vi.unstubAllGlobals());
describe("published administrative management transport", () => {
  it("preserves int64 versions, exact replay and no scope or tenant headers", async () => {
    const { api, sent, command } = await setup();
    await api.readAdminManagement({ resource: "accounts", actor: ids.mark, target: ids.sofia });
    await api.executeAdminManagement(command);
    await api.executeAdminManagement(command);
    expect(sent[2]).toEqual(sent[3]);
    expect(sent[2].path).toBe(`/api/v1/admin/accounts/${ids.sofia}/actions`);
    expect(sent[2].init.headers).toMatchObject({ Authorization: "Bearer global-access", "If-Match": '"9223372036854775807"', "Idempotency-Key": command.key });
    expect(JSON.parse(String(sent[2].init.body))).toEqual(command.body);
    for (const { init } of sent.slice(1)) {
      expect(init.headers).not.toHaveProperty("X-Admin-Scope");
      expect(init.headers).not.toHaveProperty("X-Tenant-Id");
    }
  });
  it("returns only an accepted deletion receipt with the matching body/header version", async () => {
    const { api, command, sent } = await setup();
    const deletion: ManagementCommand = { ...command, action: "DELETE_ACCOUNT", body: { confirmed: true, reason: "Verified", expectedAccountVersion: command.version } };
    await expect(api.executeAdminManagement(deletion)).resolves.toMatchObject({ operation: { type: "DELETE_ACCOUNT", state: "RUNNING" } });
    expect(sent[1].path).toBe(`/api/v1/admin/accounts/${ids.sofia}/deletion`);
    expect(JSON.parse(String(sent[1].init.body)).expectedAccountVersion).toBe(account.version);
    expect(sent).toHaveLength(2);
  });
  it("reads a selected company and puts a platform block using Tenant.version", async () => {
    const { api, command, sent } = await setup();
    await api.readAdminManagement({ resource: "companies", actor: ids.mark, target: company.id });
    const result = await api.executeAdminManagement({ ...command, resource: "companies", action: "PLATFORM_BLOCK", target: company.id, version: "7", body: { enabled: true, reason: "Verified", confirmed: true } });
    expect(result.row?.fields.restrictions).toEqual(["OWNER_PAUSE", "PLATFORM_BLOCK"]);
    expect(sent[1].path).toBe(`/api/v1/tenants/${company.id}`);
    expect(sent[2].init.method).toBe("PUT");
    expect(sent[2].init.headers).toMatchObject({ "If-Match": '"7"' });
  });
  it("offers no Flags HTTP route and only the published plan catalog in REST", async () => {
    const { api, command, sent } = await setup();
    await expect(api.readAdminManagement({ resource: "flags", actor: ids.mark })).resolves.toHaveProperty("unavailable");
    expect(sent).toHaveLength(1);
    await expect(api.readAdminManagement({ resource: "plans", actor: ids.mark })).resolves.toHaveProperty("unavailable", "Plans are read-only here. Creating and publishing versions isn’t available yet.");
    expect(sent[1].path).toBe("/api/v1/billing/plans?limit=50");
    await expect(api.executeAdminManagement({ ...command, resource: "flags", action: "UPDATE_FLAG", target: "OWNER_PAUSE", body: { booleanValue: false } })).rejects.toThrow(/unavailable on this server/);
    await expect(api.executeAdminManagement({ ...command, resource: "plans", action: "CREATE_PLAN", target: "PILOT", version: undefined, body: {} })).rejects.toThrow(/unavailable on this server/);
    expect(sent).toHaveLength(2);
  });
  it.each([{ actor: "" }, { key: "invalid" }, { version: "0" }, { version: "9223372036854775808" }, { target: "invalid" }])("rejects malformed command identity before sending %j", async patch => {
    const { api, command, sent } = await setup();
    await expect(api.executeAdminManagement({ ...command, ...patch })).rejects.toMatchObject({ status: 400 });
    expect(sent).toHaveLength(1);
  });
  it("rejects mismatched deletion version without a POST", async () => {
    const { api, command, sent } = await setup();
    await expect(api.executeAdminManagement({ ...command, action: "DELETE_ACCOUNT", body: { confirmed: true, reason: "Verified", expectedAccountVersion: "1" } })).rejects.toMatchObject({ status: 400 });
    expect(sent).toHaveLength(1);
  });
  it("refuses an old confirmation before POST when the same account has a new family without a storage event", async () => {
    const { api, command, local, fetch } = await setup();
    const replacement = JSON.stringify({ ...JSON.parse(local.getItem(profile.accountKey)!), sessionId: "new-family", accessToken: "new-access" });
    local.setItem(profile.accountKey, replacement);
    await expect(api.executeAdminManagement(command)).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(local.getItem(profile.accountKey)).toBe(replacement);
  });
  it("permits token rotation within the confirmed family", async () => {
    const { api, command, local, sent } = await setup();
    local.setItem(profile.accountKey, JSON.stringify({ ...JSON.parse(local.getItem(profile.accountKey)!), accessToken: "rotated-access" }));
    await expect(api.executeAdminManagement(command)).resolves.toHaveProperty("row");
    expect(sent[1].init.headers).toMatchObject({ Authorization: "Bearer rotated-access" });
  });
  it.each([200, 403])("drops a late %i after the same account starts a new family without a storage event", async status => {
    const { api, command, local, fetch } = await setup();
    const replacement = JSON.stringify({ ...JSON.parse(local.getItem(profile.accountKey)!), sessionId: "new-family", accessToken: "new-access" });
    fetch.mockImplementationOnce(async () => {
      local.setItem(profile.accountKey, replacement);
      return json(status === 200 ? account : { status, code: "SCOPE_DENIED" }, status);
    });
    await expect(api.executeAdminManagement(command)).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(local.getItem(profile.accountKey)).toBe(replacement);
  });
  it.each([200, 403])("drops a late %i after another account replaces localStorage without a storage event", async status => {
    const { api, command, local, fetch } = await setup();
    const before = JSON.parse(local.getItem(profile.accountKey)!);
    const replacement = JSON.stringify({ ...before, userId: ids.anna, sessionId: "b-family", accessToken: "b-access" });
    fetch.mockImplementationOnce(async () => {
      local.setItem(profile.accountKey, replacement);
      return json(status === 200 ? account : { status, code: "SCOPE_DENIED", requestId: "late-a" }, status);
    });
    await expect(api.executeAdminManagement(command)).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(local.getItem(profile.accountKey)).toBe(replacement);
  });
  it("drops the original 401 if the account changes during an unreachable refresh", async () => {
    const { api, command, local, fetch } = await setup();
    const replacement = JSON.stringify({ ...JSON.parse(local.getItem(profile.accountKey)!), userId: ids.anna, sessionId: "b-family" });
    fetch.mockImplementationOnce(async () => json({ status: 401, code: "AUTHENTICATION_REQUIRED" }, 401));
    fetch.mockImplementationOnce(async () => { local.setItem(profile.accountKey, replacement); throw new TypeError("lost refresh"); });
    await expect(api.executeAdminManagement(command)).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(local.getItem(profile.accountKey)).toBe(replacement);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
  it("malformed or foreign rows fail without exposing raw response content", () => {
    expect(() => managementRow("accounts", { ...account, version: "bad-private-value" })).toThrow(ManagementAnswerError);
    expect(() => managementRow("accounts", account, ids.anna)).toThrow(ManagementAnswerError);
    const flag = { key: "OWNER_PAUSE", type: "BOOLEAN", version: "1", owner: "tenant-service", effectiveAt: "2026-01-01T00:00:00Z", booleanValue: false };
    expect(managementRow("flags", flag).fields.booleanValue).toBe(false);
    expect(() => managementRow("flags", { ...flag, booleanValue: 0 })).toThrow(ManagementAnswerError);
  });
});

it("does not accept an unexpected 200 as a confirmed 202 deletion receipt", async () => {
  const { api, command, fetch } = await setup();
  fetch.mockImplementationOnce(async () => json({ id: crypto.randomUUID(), type: "DELETE_ACCOUNT", state: "RUNNING", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" }, 200));
  await expect(api.executeAdminManagement({ ...command, action: "DELETE_ACCOUNT", body: { expectedAccountVersion: command.version, confirmed: true, reason: "Verified" } })).rejects.toBeInstanceOf(ManagementAnswerError);
});

it("uses the shared administrative directory and retains the owner version and all restriction values", async () => {
  const { api, sent } = await setup();
  const reader = vi.spyOn(api, "listAdministrativeTenants");
  const page = await api.readAdminManagement({ resource: "companies", actor: ids.mark });
  expect(reader).toHaveBeenCalledWith({ limit: 50 });
  expect(page.items[0].fields).toMatchObject({ ownerVersion: "1", restrictions: ["OWNER_PAUSE"] });
  expect(sent.at(-1)?.path).toBe("/api/v1/admin/tenants?limit=50");
});
it.each([undefined, null, ["OWNER_PAUSE", 3]])("never invents valid restrictions for administrative writes from %j", async restrictions => {
  const { api, fetch } = await setup();
  fetch.mockImplementationOnce(async () => json({ items: [{ ...company, restrictions }] }));
  await expect(api.readAdminManagement({ resource: "companies", actor: ids.mark })).rejects.toThrow();
});
