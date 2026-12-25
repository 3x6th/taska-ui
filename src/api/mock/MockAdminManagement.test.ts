import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { MANAGEMENT_MOCK_KEY, type ManagementCommand } from "../adminManagement";
import { MOCK_ACCOUNT_IDS as ids, MockTaskaStore } from "./MockTaskaApi";
import { MOCK_SERVER_KEY, MockTenantServer, MOCK_TENANT_IDS } from "./MockTenantServer";
import { MockAdminManagement } from "./MockAdminManagement";
const leo = "b0e3d1c4-1f24-4a1a-9a3e-2ad0c9f7b511";
function setup(local = new MemoryStorage()) {
  const store = new MockTaskaStore();
  store.restoreSession(ids.mark);
  const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
  const api = new MockAdminManagement(local, store, () => server.managementCompanies(), () => server.managementPlans(), (id, enabled) => server.managementPlatformBlock(id, enabled), id => server.managementLastCompanyAdmin(id));
  const account = (target: string) => api.read({ resource: "accounts", actor: ids.mark, target }).items[0];
  const command = (target: string, action: string, body: Record<string, unknown> = {}): ManagementCommand => ({
    resource: "accounts", actor: ids.mark, target, action, version: account(target).version, key: crypto.randomUUID(), review: ["Private review not to be stored"],
    body: { action, confirmed: true, reason: "Private audit reason", ...body },
  });
  return { api, local, store, account, command };
}
describe("platform management mock contracts", () => {
  it("replays only wire identity and never stores reason or review text", () => {
    const { api, local, command } = setup();
    const c = command(ids.sofia, "BLOCK");
    const first = api.execute(c);
    expect(first.row?.fields.state).toBe("BLOCKED");
    expect(api.execute({ ...c, review: ["A changed presentation"] })).toEqual(first);
    expect(() => api.execute({ ...c, body: { ...c.body, reason: "Changed reason" } })).toThrowError(expect.objectContaining({ code: "IDEMPOTENCY_CONFLICT" }));
    const stored = local.getItem(MANAGEMENT_MOCK_KEY)!;
    expect(stored).not.toContain("Private audit reason");
    expect(stored).not.toContain("Private review");
    expect(Object.values(JSON.parse(stored).receipts)[0]).toHaveProperty("fingerprint", expect.stringMatching(/^[a-f0-9]{64}$/));
  });
  it("restores INVITED after block across reload and another mock store", () => {
    const first = setup();
    expect(first.account(leo).fields.state).toBe("INVITED");
    first.api.execute(first.command(leo, "BLOCK"));
    const reloaded = setup(first.local);
    expect(reloaded.account(leo).fields.state).toBe("BLOCKED");
    const result = reloaded.api.execute(reloaded.command(leo, "UNBLOCK"));
    expect(result.row?.fields.state).toBe("INVITED");
    expect(result.row?.version).toBe("3");
    expect(setup(first.local).account(leo).fields.state).toBe("INVITED");
  });
  it("deleted administrators stop counting for the last-admin guard and return a RUNNING receipt", () => {
    const { api, account, command } = setup();
    api.execute(command(ids.nina, "UNBLOCK"));
    api.execute(command(ids.nina, "SET_GLOBAL_ADMIN_ROLE"));
    const c = command(ids.nina, "DELETE_ACCOUNT", { expectedAccountVersion: account(ids.nina).version });
    delete c.body.action;
    const result = api.execute(c);
    expect(result.operation).toMatchObject({ type: "DELETE_ACCOUNT", state: "RUNNING" });
    expect(account(ids.nina).fields.state).toBe("DELETED");
    expect(account(ids.nina).version).toBe("4");
    expect(api.execute(c)).toEqual(result);
    expect(() => api.execute(command(ids.mark, "SET_USER_ROLE"))).toThrowError(expect.objectContaining({ code: "LAST_ADMIN" }));
  });
  it("does not delete an owner or accept a stale version", () => {
    const { api, account, command } = setup();
    const c = command(ids.anna, "DELETE_ACCOUNT", { expectedAccountVersion: account(ids.anna).version });
    delete c.body.action;
    expect(() => api.execute(c)).toThrowError(expect.objectContaining({ code: "OWNER_MEMBERSHIP_PROTECTED" }));
    expect(() => api.execute({ ...command(ids.sofia, "BLOCK"), version: "2" })).toThrowError(expect.objectContaining({ code: "VERSION_CONFLICT" }));
    expect(account(ids.sofia).fields.state).toBe("ACTIVE");
  });
  it("does not delete a company's only active administrator, as the self-service deletion does not", () => {
    const { api, local, account, command } = setup();
    const remove = () => {
      const c = command(ids.nina, "DELETE_ACCOUNT", { expectedAccountVersion: account(ids.nina).version });
      delete c.body.action;
      return api.execute(c);
    };
    // Not a seeded state (an owner is always an admin): the roles are set directly, as MockTenantServer.deletion.test.ts does.
    // The mock stores its companies on the first write, so one is made.
    const company = api.read({ resource: "companies", actor: ids.mark, target: MOCK_TENANT_IDS.initech }).items[0];
    api.execute({ resource: "companies", actor: ids.mark, target: company.id, action: "PLATFORM_BLOCK", version: company.version, key: crypto.randomUUID(), review: [], body: { enabled: true, reason: "Verified", confirmed: true } });
    const state = JSON.parse(local.getItem(MOCK_SERVER_KEY)!) as { memberships: Array<Record<string, unknown>> };
    const tenantId = MOCK_TENANT_IDS.initech;
    const others = state.memberships.filter(row => row.tenantId === tenantId && row.userId !== ids.nina);
    const roles = others.map(row => row.role);
    others.forEach(row => { row.role = "MEMBER"; });
    state.memberships = [...state.memberships.filter(row => row.tenantId !== tenantId), ...others,
      { ...others[0], userId: ids.nina, role: "TENANT_ADMIN", state: "ACTIVE" }];
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
    expect(remove).toThrowError(expect.objectContaining({ status: 409, code: "LAST_ADMIN" }));
    expect(account(ids.nina).fields.state).not.toBe("DELETED");
    others.forEach((row, index) => { row.role = roles[index]; });
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
    expect(remove().operation?.type).toBe("DELETE_ACCOUNT");
  });
  it("names the platform's last administrator before company ownership, as auth-service does", () => {
    const { api, local, account, command } = setup();
    const remove = () => {
      const c = command(ids.mark, "DELETE_ACCOUNT", { expectedAccountVersion: account(ids.mark).version });
      delete c.body.action;
      return api.execute(c);
    };
    const company = api.read({ resource: "companies", actor: ids.mark, target: MOCK_TENANT_IDS.initech }).items[0];
    api.execute({ resource: "companies", actor: ids.mark, target: company.id, action: "PLATFORM_BLOCK", version: company.version, key: crypto.randomUUID(), review: [], body: { enabled: true, reason: "Verified", confirmed: true } });
    const state = JSON.parse(local.getItem(MOCK_SERVER_KEY)!) as { tenants: Array<Record<string, unknown>> };
    state.tenants.find(row => row.id === company.id)!.ownerId = ids.mark;
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
    expect(remove).toThrowError(expect.objectContaining({ status: 409, code: "LAST_ADMIN" }));
    api.execute(command(ids.nina, "UNBLOCK"));
    api.execute(command(ids.nina, "SET_GLOBAL_ADMIN_ROLE"));
    expect(remove).toThrowError(expect.objectContaining({ status: 409, code: "OWNER_MEMBERSHIP_PROTECTED" }));
  });
  it("answers ACCOUNT_DELETING for an account that was already deleted elsewhere", () => {
    const { api, store, account, command } = setup();
    store.applyManagementAccount(ids.anna, { role: "USER", state: "DELETED", version: "2" });
    expect(account(ids.anna).fields.state).toBe("DELETED");
    const c = command(ids.anna, "DELETE_ACCOUNT", { expectedAccountVersion: account(ids.anna).version });
    delete c.body.action;
    // Anna owns a company too: the account's own state answers first.
    expect(() => api.execute(c)).toThrowError(expect.objectContaining({ status: 409, code: "ACCOUNT_DELETING" }));
  });
  it("platform block moves one version and removing it preserves the owner's pause", () => {
    const { api } = setup();
    const read = () => api.read({ resource: "companies", actor: ids.mark, target: MOCK_TENANT_IDS.initech }).items[0];
    const before = read();
    const change = (enabled: boolean): ManagementCommand => ({ resource: "companies", actor: ids.mark, target: before.id, action: enabled ? "PLATFORM_BLOCK" : "PLATFORM_UNBLOCK", version: read().version, key: crypto.randomUUID(), review: [], body: { enabled, reason: "Verified", confirmed: true } });
    const blocked = api.execute(change(true)).row!;
    expect(BigInt(blocked.version)).toBe(BigInt(before.version) + 1n);
    expect(blocked.fields.restrictions).toEqual(expect.arrayContaining(["OWNER_PAUSE", "PLATFORM_BLOCK"]));
    expect(api.execute(change(false)).row?.fields.restrictions).toEqual(before.fields.restrictions);
  });
  it("BOOLEAN false is a real value, duration bounds and owners come from the registry", () => {
    const { api } = setup();
    const flags = api.read({ resource: "flags", actor: ids.mark }).items;
    const bool = flags.find(row => row.id === "OWNER_PAUSE")!;
    expect(bool.fields.owner).toBe("tenant-service");
    const c: ManagementCommand = { resource: "flags", actor: ids.mark, target: bool.id, action: "UPDATE_FLAG", version: bool.version, key: crypto.randomUUID(), review: [], body: { booleanValue: false } };
    expect(api.execute(c).row?.fields.booleanValue).toBe(false);
    const ttl = flags.find(row => row.id === "INVITATION_TTL_SECONDS")!;
    expect(ttl.fields).toMatchObject({ minimumValue: "60", maximumValue: "2592000" });
    expect(() => api.execute({ ...c, target: ttl.id, key: crypto.randomUUID(), body: { integerValue: "59" } })).toThrowError(expect.objectContaining({ status: 400 }));
  });
  it("draft creation and publication keep exact money and separate mutation keys", () => {
    const { api } = setup();
    const create: ManagementCommand = { resource: "plans", actor: ids.mark, target: "PILOT", action: "CREATE_PLAN", key: crypto.randomUUID(), review: [], body: {
      kind: "PAID", code: "PILOT", name: 'Pilot & "Co" <b>', price: { amountMinor: "9007199254740993", currency: "EUR", exponent: 2 }, period: "CALENDAR_MONTH",
      limits: [{ kind: "SEAT", unlimited: false, limit: "5" }, { kind: "PROJECT", unlimited: false, limit: "1" }, { kind: "STORAGE_BYTES", unlimited: false, limit: "0" }, { kind: "TASK_LIFETIME", unlimited: true }], capabilities: ["projects.basic"],
    } };
    const draft = api.execute(create).row!;
    expect(draft.fields).toMatchObject({ state: "DRAFT", price: { amountMinor: "9007199254740993" } });
    expect(draft.fields).not.toHaveProperty("createdAt");
    expect(draft.fields).not.toHaveProperty("publishedAt");
    expect(api.execute(create).row?.id).toBe(draft.id);
    expect(api.read({ resource: "plans", actor: ids.mark }).items.some(row => row.id === draft.id)).toBe(false);
    const publish: ManagementCommand = { ...create, target: draft.id, version: draft.version, action: "PUBLISH_PLAN", key: crypto.randomUUID(), body: { confirmed: true } };
    const published = api.execute(publish).row!;
    expect(published.fields.state).toBe("PUBLISHED");
    expect(published.version).toBe(draft.version);
    expect(published.fields.publishedAt).toEqual(expect.any(String));
    expect(published.fields).not.toHaveProperty("effectiveAt");
    expect(api.execute(publish)).toEqual({ row: published });
  });
});


it("stores large account versions without converting them through Number", () => {
  const { store, account } = setup();
  store.applyManagementAccount(ids.sofia, { role: "USER", state: "ACTIVE", version: "9223372036854775807" });
  expect(account(ids.sofia).version).toBe("9223372036854775807");
});

it("returns the live deletion operation state on an identical replay", () => {
  const { api, local, account, command } = setup();
  const c = command(ids.nina, "DELETE_ACCOUNT", { expectedAccountVersion: account(ids.nina).version });
  delete c.body.action;
  const result = api.execute(c);
  const state = JSON.parse(local.getItem(MANAGEMENT_MOCK_KEY)!);
  state.deletions[ids.nina].state = "SUCCEEDED";
  local.setItem(MANAGEMENT_MOCK_KEY, JSON.stringify(state));
  expect(api.execute(c).operation).toEqual({ ...result.operation, state: "SUCCEEDED" });
});
