import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import type { AdminGrantRequest } from "../adminGrants";
import { MalformedAnswerError } from "../accountCredentials";
import { TenancyUnavailableError, WorkspaceClosedError } from "../errors";
import { createLocalLockManager } from "../webSession";
import { RestTaskaApi } from "./RestTaskaApi";
const USER = "ac66fa89-1b9a-4bd1-a571-88be2995ab27";
const OTHER = "ac66fa89-1b9a-4bd1-a571-88be2995ab28";
const ID = "922e9874-4124-4aeb-b4a9-7ab4d984d101";
const COMPANY = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const profile = { accountKey: "test.admin.webSession", refreshLock: "test.admin.refresh", companies: false };
const body: AdminGrantRequest = { kind: "PAT", name: "Audit report", scope: { kind: "TENANT_SET", tenantIds: [COMPANY] }, level: "READ", manageGlobalAccounts: false, expiresInDays: 30 };
const grant = { id: ID, actorUserId: USER, name: body.name, kind: "PAT", scope: body.scope, level: "READ", manageGlobalAccounts: false, version: "9223372036854775807", expiresAt: "2099-01-01T10:00:00Z", revoked: false };
const key = () => crypto.randomUUID();
const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const session = (userId = USER, tag = "admin") => ({ userId, sessionId: `s-${tag}`, accessToken: `${tag}-access`, refreshToken: `${tag}-refresh-0123456789abcdef0123456789`, tokenType: "Bearer", expiresIn: 900 });
interface Sent { path: string; method: string; body: unknown; headers: Record<string, string> }
function gateway(override?: (request: Sent) => Response | Promise<Response> | undefined) {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const request = { path: url.replace(/^\/api\/v1/, ""), method: init.method ?? "GET", body: typeof init.body === "string" ? JSON.parse(init.body) as unknown : undefined, headers: init.headers as Record<string, string> };
    sent.push(request);
    const answer = override?.(request);
    if (answer !== undefined) return answer;
    if (request.path === "/auth/web-sessions") return json(200, session());
    if (request.path === "/auth/web-sessions/refresh") return json(200, session(USER, "renewed"));
    if (request.path.startsWith("/admin/tenants")) return json(200, { items: [{ id: COMPANY, name: "Company", lifecycle: "ACTIVE", ownerId: OTHER, version: "3", restrictions: [], createdAt: "2026-01-01T00:00:00Z", ownerVersion: "1" }], nextCursor: "opaque-company-cursor" });
    if (request.method === "POST") return json(201, { grant, secret: "not-a-real-credential-just-a-test-marker" });
    if (request.method === "PUT") return json(200, { ...grant, version: "2" });
    if (request.method === "DELETE") return new Response(null, { status: 204 });
    return json(200, { items: [grant], nextCursor: "opaque-grant-cursor" });
  }));
  return sent;
}
async function open(local = new MemoryStorage(), events: EventTarget | null = null) {
  const api = new RestTaskaApi("/api/v1", { tenancy: false, webSession: profile, local, session: new MemoryStorage(), locks: createLocalLockManager(), events });
  await api.signIn({ email: "admin@example.com", password: "x" });
  return { api, local };
}
afterEach(() => vi.unstubAllGlobals());

describe("admin grants REST without administrative scope headers", () => {
  it("uses all five exact routes, keys and quoted versions without X-Admin-Scope or company headers", async () => {
    const sent = gateway(), { api } = await open();
    await api.listAdminIntegrationGrants({ limit: 50, cursor: "opaque+cursor" });
    const createKey = key(), replaceKey = key(), revokeKey = key();
    await api.createAdminIntegrationGrant(body, createKey);
    await api.replaceAdminIntegrationGrant(ID, body, "9223372036854775807", replaceKey);
    await api.revokeAdminIntegrationGrant(ID, "2", revokeKey);
    await api.listAdministrativeTenants({ limit: 50, cursor: "company+cursor" });
    const requests = sent.filter(row => row.path.startsWith("/admin/"));
    expect(requests.map(row => `${row.method} ${row.path}`)).toEqual([
      "GET /admin/integration-grants?cursor=opaque%2Bcursor&limit=50", "POST /admin/integration-grants", `PUT /admin/integration-grants/${ID}`, `DELETE /admin/integration-grants/${ID}`, "GET /admin/tenants?cursor=company%2Bcursor&limit=50",
    ]);
    expect(requests.every(row => row.headers.Authorization === "Bearer admin-access" && !("X-Admin-Scope" in row.headers) && !("X-Tenant-Id" in row.headers))).toBe(true);
    expect(requests[1].body).toEqual(body);
    expect(requests[1].headers["Idempotency-Key"]).toBe(createKey);
    expect(requests[2].headers["If-Match"]).toBe('"9223372036854775807"');
    expect(requests[3].body).toBeUndefined();
  });
  it.each(["list", "create", "replace", "revoke", "companies"].flatMap(operation =>
    [USER, OTHER].map(userId => ({ operation, userId })),
  ))("does not send $operation under replacement family $userId before Storage delivery", async ({ operation, userId }) => {
    const sent = gateway(), { api, local } = await open();
    const saved = JSON.parse(local.getItem(profile.accountKey)!);
    local.setItem(profile.accountKey, JSON.stringify({ ...saved, userId, sessionId: "another-session", accessToken: "another-access" }));
    const commands = {
      list: () => api.listAdminIntegrationGrants(), create: () => api.createAdminIntegrationGrant(body, key()),
      replace: () => api.replaceAdminIntegrationGrant(ID, body, "1", key()), revoke: () => api.revokeAdminIntegrationGrant(ID, "1", key()), companies: () => api.listAdministrativeTenants(),
    };
    await expect(commands[operation as keyof typeof commands]()).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(sent.filter(row => row.path.startsWith("/admin/"))).toHaveLength(0);
  });
  it("does not retry the old command with B if the account changes during renewal", async () => {
    const local = new MemoryStorage();
    let posts = 0;
    gateway(request => {
      if (request.path === "/admin/integration-grants" && request.method === "POST") { posts += 1; return json(401, { code: "AUTHENTICATION_REQUIRED" }); }
      if (request.path === "/auth/web-sessions/refresh") {
        const saved = JSON.parse(local.getItem(profile.accountKey)!);
        local.setItem(profile.accountKey, JSON.stringify({ ...saved, userId: OTHER, sessionId: "other", accessToken: "another-access" }));
        return json(200, session(USER, "renewed"));
      }
    });
    const { api } = await open(local);
    await expect(api.createAdminIntegrationGrant(body, key())).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(posts).toBe(1);
  });
  it.each([{ id: OTHER }, { actorUserId: OTHER }, { kind: "OAUTH" }])("rejects a foreign replacement answer %j", async patch => {
    gateway(request => request.method === "PUT" ? json(200, { ...grant, ...patch }) : undefined);
    const { api } = await open();
    await expect(api.replaceAdminIntegrationGrant(ID, body, "1", key())).rejects.toBeInstanceOf(MalformedAnswerError);
  });
  it("classic and company clients send no request to these administrative routes", async () => {
    const sent = gateway();
    for (const tenancy of [false, true]) {
      const api = new RestTaskaApi("/api/v1", { tenancy });
      await expect(api.listAdminIntegrationGrants()).rejects.toBeInstanceOf(TenancyUnavailableError);
      await expect(api.createAdminIntegrationGrant(body, key())).rejects.toBeInstanceOf(TenancyUnavailableError);
    }
    expect(sent).toHaveLength(0);
  });
});

it.each([201, 403].flatMap(status => [USER, OTHER].map(userId => ({ status, userId }))))(
  "discards a late $status after family replacement by $userId before its storage event", async ({ status, userId }) => {
  const local = new MemoryStorage();
  const sent = gateway(request => {
    if (request.path !== "/admin/integration-grants" || request.method !== "POST") return;
    const saved = JSON.parse(local.getItem(profile.accountKey)!);
    local.setItem(profile.accountKey, JSON.stringify({ ...saved, userId, sessionId: "replacement-family", accessToken: "replacement-access" }));
    return status === 201 ? json(201, { grant, secret: "not-a-real-credential-just-a-test-marker" }) : json(403, { code: "SCOPE_DENIED" });
  });
  const { api } = await open(local);
  await expect(api.createAdminIntegrationGrant(body, key())).rejects.toBeInstanceOf(WorkspaceClosedError);
  expect(JSON.parse(local.getItem(profile.accountKey)!).userId).toBe(userId);
  const requests = sent.filter(request => request.path === "/admin/integration-grants");
  expect(requests).toHaveLength(1);
  expect(requests[0].headers.Authorization).toBe("Bearer admin-access");
});

it("does not return an old grant response under a replacement family of the same administrator", async () => {
  const local = new MemoryStorage();
  gateway(request => {
    if (request.path !== "/admin/integration-grants" || request.method !== "POST") return;
    const saved = JSON.parse(local.getItem(profile.accountKey)!);
    local.setItem(profile.accountKey, JSON.stringify({ ...saved, sessionId: "new-family-same-actor" }));
    return json(201, { grant, secret: "not-a-real-credential-just-a-test-marker" });
  });
  const { api } = await open(local);
  await expect(api.createAdminIntegrationGrant(body, key())).rejects.toBeInstanceOf(WorkspaceClosedError);
  expect(JSON.parse(local.getItem(profile.accountKey)!).sessionId).toBe("new-family-same-actor");
});

it("accepts a sibling's valid token rotation in the same actor and family", async () => {
  const local = new MemoryStorage();
  gateway(request => {
    if (request.path !== "/admin/integration-grants" || request.method !== "POST") return;
    const saved = JSON.parse(local.getItem(profile.accountKey)!);
    local.setItem(profile.accountKey, JSON.stringify({ ...saved, accessToken: "rotated-access" }));
    return json(201, { grant, secret: "not-a-real-credential-just-a-test-marker" });
  });
  const { api } = await open(local);
  await expect(api.createAdminIntegrationGrant(body, key())).resolves.toMatchObject({ grant: { id: ID, actorUserId: USER } });
});

it("retries once after renewal in the original family without changing request body or key", async () => {
  let posts = 0;
  const sent = gateway(request => {
    if (request.path === "/auth/web-sessions/refresh") return json(200, { ...session(USER, "renewed"), sessionId: "s-admin" });
    if (request.path === "/admin/integration-grants" && request.method === "POST") {
      posts += 1;
      if (posts === 1) return json(401, { code: "AUTHENTICATION_REQUIRED" });
    }
  });
  const { api } = await open();
  const press = key();
  await expect(api.createAdminIntegrationGrant(body, press)).resolves.toMatchObject({ grant: { id: ID } });
  const requests = sent.filter(request => request.path === "/admin/integration-grants");
  expect(requests).toHaveLength(2);
  expect(requests.map(request => request.body)).toEqual([body, body]);
  expect(requests.map(request => request.headers["Idempotency-Key"])).toEqual([press, press]);
  expect(requests.map(request => request.headers.Authorization)).toEqual(["Bearer admin-access", "Bearer renewed-access"]);
});


it("rejects the old refusal when renewal becomes unreachable after same-actor family replacement", async () => {
  const local = new MemoryStorage();
  const sent = gateway(request => {
    if (request.path === "/admin/integration-grants" && request.method === "POST")
      return json(401, { code: "AUTHENTICATION_REQUIRED" });
    if (request.path === "/auth/web-sessions/refresh") {
      const saved = JSON.parse(local.getItem(profile.accountKey)!);
      local.setItem(profile.accountKey, JSON.stringify({ ...saved, sessionId: "replacement-family" }));
      throw new TypeError("Failed to fetch");
    }
  });
  const { api } = await open(local);
  await expect(api.createAdminIntegrationGrant(body, key())).rejects.toBeInstanceOf(WorkspaceClosedError);
  expect(sent.filter(request => request.path === "/admin/integration-grants")).toHaveLength(1);
  expect(JSON.parse(local.getItem(profile.accountKey)!).sessionId).toBe("replacement-family");
});

it("adopts a same-actor sign-in only after its Storage event, while token rotation keeps the family", async () => {
  const events = new EventTarget();
  const sent = gateway();
  const { api, local } = await open(new MemoryStorage(), events);
  const changed = vi.fn();
  api.onWorkspaceChange(changed);
  const saved = JSON.parse(local.getItem(profile.accountKey)!);
  local.setItem(profile.accountKey, JSON.stringify({ ...saved, accessToken: "rotated-access" }));
  events.dispatchEvent(new StorageEvent("storage", { key: profile.accountKey }));
  expect(api.currentAccountSessionId()).toBe("s-admin");
  expect(changed).not.toHaveBeenCalled();
  await api.createAdminIntegrationGrant(body, key());
  expect(sent.at(-1)?.headers.Authorization).toBe("Bearer rotated-access");
  local.setItem(profile.accountKey, JSON.stringify({ ...saved, sessionId: "replacement-family", accessToken: "replacement-access" }));
  expect(api.currentAccountSessionId()).toBeNull();
  await expect(api.createAdminIntegrationGrant(body, key())).rejects.toBeInstanceOf(WorkspaceClosedError);
  expect(sent.filter(request => request.path === "/admin/integration-grants")).toHaveLength(1);
  events.dispatchEvent(new StorageEvent("storage", { key: profile.accountKey }));
  expect(changed).toHaveBeenCalledTimes(1);
  expect(api.currentAccountSessionId()).toBe("replacement-family");
  await api.createAdminIntegrationGrant(body, key());
  expect(sent.at(-1)?.headers.Authorization).toBe("Bearer replacement-access");
});

describe("the company directory of the grants form, by the one verified read (TAS-511, TAS-521)", () => {
  const row = { id: COMPANY, name: "Company", lifecycle: "ACTIVE", ownerId: OTHER, version: "3", restrictions: [], createdAt: "2026-01-01T00:00:00Z", ownerVersion: "1" };
  it.each([
    ["no items", {}],
    ["a row without an id", { items: [row, Object.fromEntries(Object.entries(row).filter(([field]) => field !== "id"))] }],
    ["a company twice", { items: [row, row] }],
    ["the cursor it was asked with", { items: [row], nextCursor: "page-2" }],
  ])("rejects a page with %s instead of offering a shorter list", async (_name, page) => {
    gateway(request => request.path.startsWith("/admin/tenants") ? json(200, page) : undefined);
    const { api } = await open();
    await expect(api.listAdministrativeTenants({ limit: 50, cursor: "page-2" })).rejects.toThrow("could not be verified");
    expect(api.hasSession()).toBe(true);
  });

  it("does not take a late page under a replacement family, nor adopt that family before its Storage event", async () => {
    const local = new MemoryStorage();
    gateway(request => {
      if (!request.path.startsWith("/admin/tenants")) return;
      const saved = JSON.parse(local.getItem(profile.accountKey)!);
      local.setItem(profile.accountKey, JSON.stringify({ ...saved, sessionId: "replacement-family" }));
      return json(200, { items: [row] });
    });
    const { api } = await open(local);
    await expect(api.listAdministrativeTenants()).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(api.currentAccountSessionId()).toBeNull();
    expect(JSON.parse(local.getItem(profile.accountKey)!).sessionId).toBe("replacement-family");
  });
});
