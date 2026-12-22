import { MockAdminManagement } from "./MockAdminManagement";
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { createLocalLockManager, WEB_SESSION_KEY } from "../webSession";
import { MOCK_ACCOUNT_IDS, MOCK_PROJECT_IDS, MockTaskaStore } from "./MockTaskaApi";
import { MOCK_MAILBOX_KEY, MOCK_SERVER_KEY, MOCK_TENANT_HOOKS_KEY, MOCK_TENANT_IDS, MockTenantServer } from "./MockTenantServer";
import { createCompaniesMockApi } from "./mockCompanies";

function browser() {
  const local = new MemoryStorage();
  const locks = createLocalLockManager();
  const open = (session = new MemoryStorage()) => ({
    api: createCompaniesMockApi({ local, session, locks, events: null, latencyMs: 0, ownershipWaitMs: 5 }), session,
  });
  return { local, open };
}
async function admin() {
  const env = browser();
  const tab = env.open();
  const result = await tab.api.signIn({ email: "mark@example.com", password: "x" });
  if (result.status !== "ADMIN_MFA_REQUIRED") throw new Error("Expected emailed challenge");
  const mailbox = JSON.parse(env.local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as { kind: string; code: string }[];
  const code = mailbox.filter((entry) => entry.kind === "ADMIN_LOGIN_CODE").at(-1)?.code ?? "";
  await tab.api.verifyAdminMfa(result.challenge.challengeId, code);
  return { ...env, ...tab };
}

describe("platform company access (TAS-521)", () => {
  it("keeps directory pages separate, binds cursors to page size/family and refuses ordinary accounts", async () => {
    const { api, local, open } = await admin();
    const memberships = await api.listTenants();
    expect(memberships.items.map((row) => row.id)).toEqual([MOCK_TENANT_IDS.piedPiper]);
    const first = await api.listAdministrativeTenants({ limit: 1 });
    expect(first.items.map((row) => row.id)).toEqual([MOCK_TENANT_IDS.northwind]);
    const second = await api.listAdministrativeTenants({ limit: 1, cursor: first.nextCursor! });
    expect(second.items.map((row) => row.id)).toEqual([MOCK_TENANT_IDS.globex]);
    await expect(api.listAdministrativeTenants({ limit: 2, cursor: first.nextCursor! })).rejects.toMatchObject({ status: 400 });
    expect((await api.listTenants()).items).toEqual(memberships.items);
    const other = open().api;
    await other.signIn({ email: "anna@example.com", password: "x" });
    await expect(other.listAdministrativeTenants()).rejects.toMatchObject({ status: 403 });
    expect(JSON.parse(local.getItem(WEB_SESSION_KEY)!).userId).toBe(MOCK_ACCOUNT_IDS.anna);
  });

  it("opens non-member content, preserves genuine members, permits directory/quotas and rejects personal member-only reads without closing", async () => {
    const { api, local } = await admin();
    await api.enterCompany(MOCK_TENANT_IDS.northwind);
    expect(api.currentWorkspace()).toMatchObject({ administrative: true, mfaVerified: true });
    expect((await api.listProjects()).map((project) => project.projectKey)).toEqual(["TAS", "WEB", "MOB"]);
    const context = await api.getProjectContext(MOCK_PROJECT_IDS.taska);
    expect(context.role).toBe("ADMIN");
    expect(context.members.some((member) => member.userId === MOCK_ACCOUNT_IDS.mark)).toBe(false);
    expect((await api.listTenantMembers(MOCK_TENANT_IDS.northwind)).items.some((member) => member.userId === MOCK_ACCOUNT_IDS.mark)).toBe(false);
    expect((await api.getTenantQuotas(MOCK_TENANT_IDS.northwind)).tenantId).toBe(MOCK_TENANT_IDS.northwind);
    await expect(api.getEntitlement(MOCK_TENANT_IDS.northwind)).rejects.toMatchObject({ status: 403 });
    await expect(api.listNotifications()).rejects.toMatchObject({ status: 403 });
    await expect(api.markAllNotificationsRead()).rejects.toMatchObject({ status: 403 });
    expect((await api.getBoard(MOCK_PROJECT_IDS.taska)).columns.length).toBeGreaterThan(0);
    expect(api.currentWorkspace()?.administrative).toBe(true);
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ restrict: { [MOCK_TENANT_IDS.northwind]: ["OWNER_PAUSE"] } }));
    await expect(api.listTenantMembers(MOCK_TENANT_IDS.northwind)).resolves.toMatchObject({ items: expect.any(Array) });
    await expect(api.getTenantQuotas(MOCK_TENANT_IDS.northwind)).resolves.toMatchObject({ tenantId: MOCK_TENANT_IDS.northwind });
    await expect(api.getBoard(MOCK_PROJECT_IDS.taska)).resolves.toBeTruthy();
  });

  it("owner remains administrative; suspended membership blocks personal reads but not project access", async () => {
    const { api, local } = await admin();
    await api.enterCompany(MOCK_TENANT_IDS.piedPiper);
    expect(api.currentWorkspace()?.administrative).toBe(true);
    await expect(api.listNotifications()).resolves.toBeTruthy();
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ suspend: [{ tenantId: MOCK_TENANT_IDS.piedPiper, userId: MOCK_ACCOUNT_IDS.mark }] }));
    expect((await api.listTenants()).items).toHaveLength(0);
    await expect(api.listNotifications()).rejects.toMatchObject({ status: 403 });
    await expect(api.listProjects()).resolves.toBeTruthy();
    expect(api.currentWorkspace()?.administrative).toBe(true);
  });

  it("creating a project does not create either membership and still returns effective ADMIN", async () => {
    const { api } = await admin();
    await api.enterCompany(MOCK_TENANT_IDS.northwind);
    const project = await api.createProject({ projectKey: "PAD", name: "Platform maintenance" });
    expect(project.currentUserRole).toBe("ADMIN");
    expect(project.memberIds).toEqual([]);
    expect(await api.listMembers(project.id)).toEqual([]);
    expect((await api.getProjectContext(project.id)).role).toBe("ADMIN");
    expect((await api.listTenantMembers(MOCK_TENANT_IDS.northwind)).items.some((row) => row.userId === MOCK_ACCOUNT_IDS.mark)).toBe(false);
  });

  it("refresh and duplicate-tab selection retain proof, but lost MFA and closed company do not", async () => {
    const { api, local, session, open } = await admin();
    await api.enterCompany(MOCK_TENANT_IDS.northwind);
    const copy = new MemoryStorage();
    for (let i = 0; i < session.length; i++) { const key = session.key(i)!; copy.setItem(key, session.getItem(key)!); }
    const duplicate = open(copy).api;
    await expect(duplicate.settleWorkspace()).resolves.toMatchObject({ administrative: true });
    expect(duplicate.currentWorkspace()?.tenantSessionId).not.toBe(api.currentWorkspace()?.tenantSessionId);
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ adminSessionsUncoded: true }));
    await expect(duplicate.listProjects()).rejects.toThrow();
    expect(duplicate.currentWorkspace()).toBeNull();
    const state = JSON.parse(local.getItem(MOCK_SERVER_KEY)!);
    expect(state.memberships.some((row: { tenantId: string; userId: string }) => row.tenantId === MOCK_TENANT_IDS.northwind && row.userId === MOCK_ACCOUNT_IDS.mark)).toBe(false);
  });
});


it("the current role, rather than a stored administrative flag, controls reads, refresh, catalog and re-entry", async () => {
  const local = new MemoryStorage();
  const accountStore = new MockTaskaStore();
  const server = new MockTenantServer({ storage: local, accountStore, latencyMs: 0 });
  const transport = server.transport();
  const challenge = await transport.startWebSession({ email: "mark@example.com", password: "x" }, crypto.randomUUID()) as { challengeId: string };
  const mailbox = JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as { kind: string; code: string }[];
  const code = mailbox.filter((entry) => entry.kind === "ADMIN_LOGIN_CODE").at(-1)?.code ?? "";
  const global = await transport.verifyAdminMfa(challenge.challengeId, code, crypto.randomUUID()) as { accessToken: string };
  const selected = await transport.createTenantSession(global.accessToken, MOCK_TENANT_IDS.northwind, crypto.randomUUID()) as { accessToken: string; refreshToken: string };
  // The trusted account record changes; no membership is created or removed.
  const users = (accountStore as unknown as { users: { id: string; globalRole: string }[] }).users;
  users.find((user) => user.id === MOCK_ACCOUNT_IDS.mark)!.globalRole = "USER";
  await expect(server.serve(selected.accessToken, "tenant-read", "listProjects", async (store) => store.listProjects())).rejects.toMatchObject({ status: 401 });
  await expect(transport.refreshWebSession(selected.refreshToken, crypto.randomUUID())).rejects.toMatchObject({ status: 401 });
  await expect(transport.listAdministrativeTenants(global.accessToken, {}, new AbortController().signal)).rejects.toMatchObject({ status: 403 });
  await expect(transport.createTenantSession(global.accessToken, MOCK_TENANT_IDS.northwind, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
  await expect(transport.createTenantSession(global.accessToken, MOCK_TENANT_IDS.piedPiper, crypto.randomUUID())).resolves.toMatchObject({ administrative: false });
});


it.each(["earlier row", "boundary row"])("keeps all 17 remaining companies when the %s is deleted after the first 50", async removed => {
  const { api, local } = await admin();
  type RawTenant = { id: string; createdAt: string; lifecycle: string; name: string } & Record<string, unknown>;
  const state = JSON.parse(local.getItem(MOCK_SERVER_KEY)!) as { tenants: RawTenant[] };
  state.tenants = state.tenants.filter(tenant => tenant.lifecycle !== "DELETED");
  const sample = state.tenants[0];
  while (state.tenants.length < 67) {
    const index = state.tenants.length;
    state.tenants.push({ ...structuredClone(sample), id: `bf000000-0000-4000-8000-${String(index).padStart(12, "0")}`, name: `Directory ${index}` });
  }
  state.tenants.forEach((tenant, index) => {
    tenant.createdAt = new Date(Date.UTC(2026, 0, 1, 0, Math.floor(index / 3))).toISOString();
  });
  const expected = [...state.tenants].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
  state.tenants.reverse();
  local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
  const first = await api.listAdministrativeTenants({ limit: 50 });
  expect(first.items.map(row => row.id)).toEqual(expected.slice(0, 50).map(row => row.id));
  const next = JSON.parse(local.getItem(MOCK_SERVER_KEY)!) as { tenants: RawTenant[] };
  next.tenants.find(row => row.id === expected[removed === "earlier row" ? 3 : 49].id)!.lifecycle = "DELETED";
  local.setItem(MOCK_SERVER_KEY, JSON.stringify(next));
  const second = await api.listAdministrativeTenants({ limit: 50, cursor: first.nextCursor! });
  expect(second.items.map(row => row.id)).toEqual(expected.slice(50).map(row => row.id));
  expect(second.items).toHaveLength(17);
  expect(second.nextCursor).toBeNull();
  expect(new Set([...first.items, ...second.items].map(row => row.id)).size).toBe(67);
  await expect(api.listTenants({ limit: 50, cursor: first.nextCursor! })).rejects.toMatchObject({ status: 400 });
});

it("uses one admitted profile refusal without consuming it for an unauthenticated account", async () => {
  const { local, open } = browser();
  const { api } = open();
  local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ refuseNext: { getCurrentUser: { status: 503, code: "SERVICE_UNAVAILABLE" } } }));
  await expect(api.getCurrentUser()).rejects.toMatchObject({ status: 401 });
  await api.signIn({ email: "anna@example.com", password: "x" });
  await expect(api.getCurrentUser()).rejects.toMatchObject({ status: 503 });
  await expect(api.getCurrentUser()).resolves.toMatchObject({ id: MOCK_ACCOUNT_IDS.anna });
});


it("supports a one-shot catalog failure after platform admission", async () => {
  const { api, local } = await admin();
  local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ refuseNext: { listAdministrativeTenants: { status: 503, code: "SERVICE_UNAVAILABLE" } } }));
  await expect(api.listAdministrativeTenants()).rejects.toMatchObject({ status: 503 });
  expect((await api.listAdministrativeTenants()).items.length).toBeGreaterThan(0);
});


function exportFlag(local: MemoryStorage, enabled: boolean) {
  const store = new MockTaskaStore(); store.restoreSession(MOCK_ACCOUNT_IDS.mark);
  const server = new MockTenantServer({ storage: local, accountStore: store, latencyMs: 0 });
  const model = new MockAdminManagement(local, store, () => server.managementCompanies(), () => server.managementPlans(), (id, value) => server.managementPlatformBlock(id, value));
  const actor = MOCK_ACCOUNT_IDS.mark;
  const flag = model.read({ resource: "flags", actor }).items.find(row => row.id === "EXPORT")!;
  model.execute({ resource: "flags", actor, action: "UPDATE_FLAG", target: "EXPORT", version: flag.version, key: crypto.randomUUID(), review: [], body: { booleanValue: enabled } });
}

it("a verified non-member platform session exports with generation zero, and EXPORT gates only new commands", async () => {
  const { api, local, session } = await admin();
  const tenantId = MOCK_TENANT_IDS.northwind;
  await api.enterCompany(tenantId);
  const tab = JSON.parse(session.getItem("taska.tab")!);
  const transport = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 }).transport();
  await expect(transport.getTenantCapabilities(tab.accessToken, tenantId, new AbortController().signal)).resolves.toMatchObject({
    tenantId, actorUserId: MOCK_ACCOUNT_IDS.mark, membershipVersion: "0",
  });
  local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ exportStepMs: 0 }));
  const before = JSON.parse(local.getItem(MOCK_SERVER_KEY)!).memberships;
  expect(before.some((row: { tenantId: string; userId: string }) => row.tenantId === tenantId && row.userId === MOCK_ACCOUNT_IDS.mark)).toBe(false);
  expect((await api.getTenantCapabilities(tenantId)).capabilities.find(row => row.action === "export.create")?.allowed).toBe(true);
  const request = crypto.randomUUID();
  const item = await api.createTenantExport(tenantId, { includeAttachments: false }, request);
  expect(item.state).toBe("READY");
  expect(JSON.parse(local.getItem(MOCK_SERVER_KEY)!).exports.find((row: { id: string }) => row.id === item.id)).toMatchObject({ scope: "COMPANY", administrator: true, generation: 0 });
  await expect(api.getTenantExport(tenantId, item.id)).resolves.toMatchObject({ id: item.id, state: "READY" });
  expect((await api.downloadTenantExport(tenantId, item.id)).size).toBeGreaterThan(0);
  exportFlag(local, false);
  expect((await api.getTenantCapabilities(tenantId)).capabilities.find(row => row.action === "export.create")?.allowed).toBe(false);
  await expect(api.createTenantExport(tenantId, { includeAttachments: false }, crypto.randomUUID())).rejects.toMatchObject({ status: 403, code: "CAPABILITY_DISABLED" });
  expect((await api.createTenantExport(tenantId, { includeAttachments: false }, request)).id).toBe(item.id);
  await expect(api.getTenantExport(tenantId, item.id)).resolves.toMatchObject({ id: item.id, state: "READY" });
  expect((await api.downloadTenantExport(tenantId, item.id)).size).toBeGreaterThan(0);
  expect(JSON.parse(local.getItem(MOCK_SERVER_KEY)!).memberships).toEqual(before);
  expect(api.currentWorkspace()).toMatchObject({ tenantId, administrative: true, mfaVerified: true });
});

it.each(["OWNER_PAUSE", "PLATFORM_BLOCK"])("export capability and all export routes apply the same restriction hook: %s", async restriction => {
  const { api, local } = await admin();
  const tenantId = MOCK_TENANT_IDS.northwind;
  await api.enterCompany(tenantId);
  local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ exportStepMs: 0 }));
  const item = await api.createTenantExport(tenantId, { includeAttachments: false }, crypto.randomUUID());
  await expect(api.getTenantExport(tenantId, item.id)).resolves.toMatchObject({ state: "READY" });
  local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({
    exportStepMs: 0, contentReadUnderRestriction: false, restrict: { [tenantId]: [restriction] },
  }));
  expect((await api.getTenantCapabilities(tenantId)).capabilities.find(row => row.action === "export.create")?.allowed).toBe(false);
  for (const run of [
    () => api.createTenantExport(tenantId, { includeAttachments: false }, crypto.randomUUID()),
    () => api.getTenantExport(tenantId, item.id),
    () => api.downloadTenantExport(tenantId, item.id),
  ]) await expect(run()).rejects.toMatchObject({ status: 403, code: "CAPABILITY_DISABLED", reasons: [restriction] });
  expect(api.currentWorkspace()).toMatchObject({ tenantId, administrative: true });
  const state = JSON.parse(local.getItem(MOCK_SERVER_KEY)!);
  expect(state.exports.map((row: { id: string }) => row.id)).toEqual([item.id]);
  expect(state.memberships.some((row: { tenantId: string; userId: string }) => row.tenantId === tenantId && row.userId === MOCK_ACCOUNT_IDS.mark)).toBe(false);
});

it.each(["platform-to-member", "member-to-platform", "member-version"])("rechecks export scope/generation on read, download and replay: %s", async transition => {
  const { api, local, session } = await admin();
  const tenantId = MOCK_TENANT_IDS.piedPiper;
  await api.enterCompany(tenantId);
  local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ exportStepMs: 0 }));
  const tab = JSON.parse(session.getItem("taska.tab")!);
  const edit = (change: (state: { sessions: Array<{ id: string; administrative?: boolean }>; memberships: Array<{ tenantId: string; userId: string; version: number }> }) => void) => {
    const state = JSON.parse(local.getItem(MOCK_SERVER_KEY)!); change(state); local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
  };
  // Only the fixture's selected mode changes; role alone never grants platform access.
  if (transition !== "platform-to-member") edit(state => { state.sessions.find(row => row.id === tab.tenantSessionId)!.administrative = false; });
  const request = crypto.randomUUID();
  const item = await api.createTenantExport(tenantId, { includeAttachments: false }, request);
  if (transition === "member-version") edit(state => { state.memberships.find(row => row.tenantId === tenantId && row.userId === MOCK_ACCOUNT_IDS.mark)!.version += 1; });
  else edit(state => { state.sessions.find(row => row.id === tab.tenantSessionId)!.administrative = transition === "member-to-platform"; });
  await expect(api.getTenantExport(tenantId, item.id)).rejects.toMatchObject({ status: 403, code: "SCOPE_DENIED" });
  await expect(api.downloadTenantExport(tenantId, item.id)).rejects.toMatchObject({ status: 403, code: "SCOPE_DENIED" });
  await expect(api.createTenantExport(tenantId, { includeAttachments: false }, request)).rejects.toMatchObject({ status: 403, code: "SCOPE_DENIED" });
  expect(JSON.parse(local.getItem(MOCK_SERVER_KEY)!).exports).toHaveLength(1);
  expect(api.currentWorkspace()?.tenantId).toBe(tenantId);
});

it("legacy archives without generation stay readable only under the prior ordinary-member policy", async () => {
  const { api, local, session } = await admin();
  const tenantId = MOCK_TENANT_IDS.piedPiper;
  await api.enterCompany(tenantId);
  local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ exportStepMs: 0 }));
  const tab = JSON.parse(session.getItem("taska.tab")!);
  const state = JSON.parse(local.getItem(MOCK_SERVER_KEY)!);
  state.sessions.find((row: { id: string }) => row.id === tab.tenantSessionId).administrative = false;
  local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
  const request = crypto.randomUUID();
  const item = await api.createTenantExport(tenantId, { includeAttachments: false }, request);
  const saved = JSON.parse(local.getItem(MOCK_SERVER_KEY)!);
  delete saved.exports[0].generation; delete saved.exports[0].administrator;
  local.setItem(MOCK_SERVER_KEY, JSON.stringify(saved));
  await expect(api.getTenantExport(tenantId, item.id)).resolves.toMatchObject({ id: item.id });
  const promoted = JSON.parse(local.getItem(MOCK_SERVER_KEY)!);
  promoted.sessions.find((row: { id: string }) => row.id === tab.tenantSessionId).administrative = true;
  local.setItem(MOCK_SERVER_KEY, JSON.stringify(promoted));
  await expect(api.getTenantExport(tenantId, item.id)).rejects.toMatchObject({ status: 403, code: "SCOPE_DENIED" });
  await expect(api.downloadTenantExport(tenantId, item.id)).rejects.toMatchObject({ status: 403, code: "SCOPE_DENIED" });
  await expect(api.createTenantExport(tenantId, { includeAttachments: false }, request)).rejects.toMatchObject({ status: 403, code: "SCOPE_DENIED" });
});
