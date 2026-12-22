import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { readDeletion, rememberDeletion } from "../../lib/tenantDeletion";
import { MalformedAnswerError } from "../accountCredentials";
import { TenancyUnavailableError, WorkspaceClosedError } from "../errors";
import { TenantDeletionContextChangedError } from "../tenantDeletion";
import { createLocalLockManager, WEB_SESSION_KEY } from "../webSession";
import { RestTaskaApi } from "./RestTaskaApi";

const USER = "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6";
const A = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const B = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b02";
const ID = "7a2c9d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const KEY = "8a2c9d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const body = { challengeId: ID, code: "00123456", confirmed: true as const, confirmedName: 'Quill & "Co" <b>' };
const operation = { id: ID, tenantId: A, type: "DELETE_TENANT", state: "RUNNING" };
const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
interface Sent { path: string; method: string; headers: Record<string, string>; body: unknown }
function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function gateway(override?: (request: Sent) => Response | Promise<Response> | undefined) {
  const sent: Sent[] = [];
  let minted = 0;
  const session = (tag: string, tenantId?: string) => ({
    userId: USER, sessionId: `s-${tag}`, accessToken: `${tag}-access`,
    refreshToken: `${tag}-refresh-0123456789abcdef0123456789`, tokenType: "Bearer", expiresIn: 900,
    ...(tenantId ? { tenantId } : {}),
  });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const request = { path: url.replace(/^\/api\/v1/, ""), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? JSON.parse(init.body) as unknown : undefined };
    sent.push(request);
    const answer = override?.(request);
    if (answer !== undefined) return answer;
    if (request.path === "/auth/web-sessions") return json(200, session("global"));
    if (request.path === "/auth/tenant-sessions") return json(201, session(`t${++minted}`, (request.body as { tenantId: string }).tenantId));
    if (request.method === "DELETE") return new Response(null, { status: 204 });
    if (request.path.endsWith("/deletion-challenges")) return json(201, { challengeId: ID, purpose: "DELETE_TENANT", delivery: "EMAIL", maskedDestination: "a***@example.com", expiresAt: "2099-01-01T10:00:00Z" });
    if (request.path.endsWith("/deletion")) return json(202, operation);
    if (request.path.includes("/operations/")) return json(200, operation);
    return json(200, { items: [] });
  }));
  return sent;
}
async function open(local = new MemoryStorage(), events: EventTarget | null = null) {
  const api = new RestTaskaApi("/api/v1", { tenancy: true, local, session: new MemoryStorage(), locks: createLocalLockManager(), ownershipWaitMs: 25, events });
  await api.signIn({ email: "anna@example.com", password: "x" });
  await api.enterCompany(A);
  return { api, local };
}
function remember(local: MemoryStorage) {
  rememberDeletion(local, { v: 1, userId: USER, tenantId: A, version: "2", challengeId: ID, key: KEY, operationId: null });
}
afterEach(() => vi.unstubAllGlobals());

describe("company deletion REST and session boundaries", () => {
  it("sends exact bodies, separate keys, quoted version, and only the company bearer", async () => {
    const sent = gateway();
    const { api, local } = await open();
    await api.createTenantDeletionChallenge(A, "EMAIL", ID);
    remember(local);
    await api.deleteTenant(A, body, "2", KEY);
    const writes = sent.filter(row => row.path.includes("/deletion"));
    expect(writes.map(row => [row.method, row.path, row.body])).toEqual([
      ["POST", `/tenants/${A}/deletion-challenges`, { channel: "EMAIL" }],
      ["POST", `/tenants/${A}/deletion`, body],
    ]);
    expect(writes[0].headers["Idempotency-Key"]).toBe(ID);
    expect(writes[1].headers).toMatchObject({ Authorization: "Bearer t1-access", "Idempotency-Key": KEY, "If-Match": '"2"' });
    expect(writes.every(row => !("X-Admin-Scope" in row.headers) && !("X-Tenant-Id" in row.headers))).toBe(true);
    expect(readDeletion(local, USER, A)?.operationId).toBe(ID);
    expect(api.currentWorkspace()).toBeNull();
    expect(api.currentAccountId()).toBe(USER);
    expect(api.lastCompanyHint()).toBeNull();
  });

  it("reads A's operation with WEB_GLOBAL while B stays open", async () => {
    const sent = gateway();
    const { api } = await open();
    await api.enterCompany(B);
    const before = api.currentWorkspace();
    await expect(api.getTenantDeletionOperation(A, ID)).resolves.toMatchObject(operation);
    expect(sent.at(-1)?.headers.Authorization).toBe("Bearer global-access");
    expect(api.currentWorkspace()).toBe(before);
  });

  it.each([{ tenantId: B }, { id: B }, { type: "DELETE_ACCOUNT" }])("rejects a foreign operation %j", async patch => {
    gateway(request => request.path.includes("/operations/") ? json(200, { ...operation, ...patch }) : undefined);
    const { api } = await open();
    await expect(api.getTenantDeletionOperation(A, ID)).rejects.toBeInstanceOf(MalformedAnswerError);
  });

  it("keeps a late 202 before company epoch cutoff without closing B", async () => {
    const answer = pending<Response>();
    const sent = gateway(request => request.path.endsWith("/deletion") ? answer.promise : undefined);
    const { api, local } = await open();
    remember(local);
    const command = api.deleteTenant(A, body, "2", KEY);
    await vi.waitFor(() => expect(sent.some(row => row.path.endsWith("/deletion"))).toBe(true));
    await api.enterCompany(B);
    const before = api.currentWorkspace();
    answer.resolve(json(202, operation));
    await expect(command).resolves.toMatchObject(operation);
    expect(readDeletion(local, USER, A)?.operationId).toBe(ID);
    expect(api.currentWorkspace()).toBe(before);
  });

  it("saves late proof to the original actor after Storage replaces the account, but rejects it to the new UI", async () => {
    const answer = pending<Response>();
    const sent = gateway(request => request.path.endsWith("/deletion") ? answer.promise : undefined);
    const local = new MemoryStorage(), events = new EventTarget();
    const { api } = await open(local, events);
    remember(local);
    const command = api.deleteTenant(A, body, "2", KEY);
    const refused = expect(command).rejects.toBeInstanceOf(WorkspaceClosedError);
    await vi.waitFor(() => expect(sent.some(row => row.path.endsWith("/deletion"))).toBe(true));
    const old = JSON.parse(local.getItem(WEB_SESSION_KEY)!) as Record<string, unknown>;
    const next = { ...old, userId: B, sessionId: "another-account", accessToken: "another-access" };
    local.setItem(WEB_SESSION_KEY, JSON.stringify(next));
    events.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY, newValue: JSON.stringify(next) }));
    answer.resolve(json(202, operation));
    await refused;
    expect(readDeletion(local, USER, A)?.operationId).toBe(ID);
    expect(readDeletion(local, B, A)).toBeNull();
    expect(api.currentAccountId()).toBe(B);
  });

  it("a code refusal keeps the global account and the current company alive", async () => {
    gateway(request => request.path.endsWith("/deletion") ? json(422, { code: "CONFIRMATION_EXPIRED", title: "Confirmation not accepted" }) : undefined);
    const { api } = await open();
    await expect(api.deleteTenant(A, body, "2", KEY)).rejects.toMatchObject({ status: 422 });
    expect(api.currentAccountId()).toBe(USER);
    expect(api.currentWorkspace()?.tenantId).toBe(A);
  });

  it("keeps late proof when a parallel read has closed A before 202", async () => {
    const answer = pending<Response>();
    const sent = gateway(request => {
      if (request.path.endsWith("/deletion")) return answer.promise;
      if (request.path === `/tenants/${A}`) return json(403, { code: "MEMBERSHIP_INACTIVE", title: "Membership ended" });
    });
    const { api, local } = await open();
    remember(local);
    const command = api.deleteTenant(A, body, "2", KEY);
    await vi.waitFor(() => expect(sent.some(row => row.path.endsWith("/deletion"))).toBe(true));
    await expect(api.getTenant(A)).rejects.toBeInstanceOf(WorkspaceClosedError);
    answer.resolve(json(202, operation));
    await expect(command).resolves.toMatchObject(operation);
    expect(readDeletion(local, USER, A)?.operationId).toBe(ID);
    expect(api.currentWorkspace()).toBeNull();
    await expect(api.getTenantDeletionOperation(A, ID)).resolves.toMatchObject(operation);
    expect(sent.at(-1)?.headers.Authorization).toBe("Bearer global-access");
  });

  it.each(["first refusal", "definite 503", "prior unknown", "network loss", "already accepted", "newer key"])(
    "a delayed refusal after A→B preserves the correct record: %s", async mode => {
      const answer = pending<Response>();
      const sent = gateway(request => request.path.endsWith("/deletion")
        ? answer.promise.then(value => { if (mode === "network loss") throw new TypeError("Failed to fetch"); return value; })
        : undefined);
      const { api, local } = await open();
      remember(local);
      const command = api.deleteTenant(A, body, "2", KEY, { afterUnknown: mode === "prior unknown" });
      const refusal = expect(command).rejects.toBeInstanceOf(WorkspaceClosedError);
      await vi.waitFor(() => expect(sent.some(row => row.path.endsWith("/deletion"))).toBe(true));
      await api.enterCompany(B);
      const active = api.currentWorkspace();
      if (mode === "already accepted") {
        rememberDeletion(local, { ...readDeletion(local, USER, A)!, operationId: ID });
      }
      if (mode === "newer key") {
        rememberDeletion(local, { ...readDeletion(local, USER, A)!, key: ID });
      }
      answer.resolve(mode === "definite 503"
        ? json(503, { code: "POLICY_NOT_CONFIGURED", details: { outcome: "NOT_APPLIED" }, title: "Not applied" })
        : json(422, { code: "CONFIRMATION_EXPIRED", title: "Confirmation not accepted" }));
      await refusal;
      expect(api.currentWorkspace()).toBe(active);
      expect(api.currentAccountId()).toBe(USER);
      if (mode === "first refusal" || mode === "definite 503") {
        expect(readDeletion(local, USER, A)).toBeNull();
        await api.enterCompany(A);
        expect(api.currentWorkspace()?.tenantId).toBe(A);
      } else {
        expect(readDeletion(local, USER, A)).not.toBeNull();
        if (mode === "already accepted") expect(readDeletion(local, USER, A)?.operationId).toBe(ID);
        if (mode === "newer key") expect(readDeletion(local, USER, A)?.key).toBe(ID);
      }
    },
  );

  it("a late first refusal clears only X's matching intent after Storage replaces X with Y", async () => {
    const answer = pending<Response>();
    const sent = gateway(request => request.path.endsWith("/deletion") ? answer.promise : undefined);
    const local = new MemoryStorage(), events = new EventTarget();
    const { api } = await open(local, events);
    remember(local);
    rememberDeletion(local, { ...readDeletion(local, USER, A)!, userId: B });
    const command = api.deleteTenant(A, body, "2", KEY);
    const refused = expect(command).rejects.toBeInstanceOf(WorkspaceClosedError);
    await vi.waitFor(() => expect(sent.some(row => row.path.endsWith("/deletion"))).toBe(true));
    const next = { ...JSON.parse(local.getItem(WEB_SESSION_KEY)!), userId: B, sessionId: "another", accessToken: "another-access" };
    local.setItem(WEB_SESSION_KEY, JSON.stringify(next));
    events.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY, newValue: JSON.stringify(next) }));
    answer.resolve(json(422, { code: "CONFIRMATION_EXPIRED", title: "Confirmation not accepted" }));
    await refused;
    expect(readDeletion(local, USER, A)).toBeNull();
    expect(readDeletion(local, B, A)?.key).toBe(KEY);
    expect(api.currentAccountId()).toBe(B);
  });

  it.each(["challenge", "delete"].flatMap(action => [USER, B].flatMap(userId =>
    [false, true].map(event => ({ action, userId, event })),
  )))("does not send $action after $userId replaces the family, Storage delivered=$event", async ({ action, userId, event }) => {
    const sent = gateway();
    const events = new EventTarget();
    const { api, local } = await open(new MemoryStorage(), events);
    const next = { ...JSON.parse(local.getItem(WEB_SESSION_KEY)!), userId, sessionId: "replacement-family", accessToken: "replacement-access" };
    local.setItem(WEB_SESSION_KEY, JSON.stringify(next));
    if (event) events.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY }));
    const attempt = action === "challenge" ? api.createTenantDeletionChallenge(A, "EMAIL", ID) : api.deleteTenant(A, body, "2", KEY);
    await expect(attempt).rejects.toMatchObject({ name: "TenantDeletionContextChangedError", requestSent: false });
    expect(sent.filter(row => row.path.includes("/deletion"))).toHaveLength(0);
    expect(JSON.parse(local.getItem(WEB_SESSION_KEY)!).sessionId).toBe("replacement-family");
  });

  it.each([USER, B])("keeps late 202 only in the original receipt when stored family belongs to %s before its event", async userId => {
    const answer = pending<Response>();
    const sent = gateway(request => request.path.endsWith("/deletion") ? answer.promise : undefined);
    const { api, local } = await open();
    remember(local);
    const workspace = api.currentWorkspace();
    const command = api.deleteTenant(A, body, "2", KEY);
    const refused = expect(command).rejects.toMatchObject({ name: "TenantDeletionContextChangedError", requestSent: true });
    await vi.waitFor(() => expect(sent.some(row => row.path.endsWith("/deletion"))).toBe(true));
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...JSON.parse(local.getItem(WEB_SESSION_KEY)!), userId, sessionId: "replacement-family" }));
    answer.resolve(json(202, operation));
    await refused;
    expect(readDeletion(local, USER, A)?.operationId).toBe(ID);
    if (userId !== USER) expect(readDeletion(local, userId, A)).toBeNull();
    expect(api.currentWorkspace()).toBe(workspace);
    expect(JSON.parse(local.getItem(WEB_SESSION_KEY)!).sessionId).toBe("replacement-family");
    expect(sent.filter(row => row.method === "DELETE")).toHaveLength(0);
  });

  it("does not return a late code delivery from a replaced family", async () => {
    const answer = pending<Response>();
    const sent = gateway(request => request.path.endsWith("/deletion-challenges") ? answer.promise : undefined);
    const { api, local } = await open();
    const command = api.createTenantDeletionChallenge(A, "EMAIL", ID);
    const refused = expect(command).rejects.toMatchObject({ name: "TenantDeletionContextChangedError", requestSent: true });
    await vi.waitFor(() => expect(sent.some(row => row.path.endsWith("/deletion-challenges"))).toBe(true));
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...JSON.parse(local.getItem(WEB_SESSION_KEY)!), sessionId: "replacement-family" }));
    answer.resolve(json(201, { challengeId: ID, purpose: "DELETE_TENANT", delivery: "EMAIL", maskedDestination: "a***@example.com", expiresAt: "2099-01-01T10:00:00Z" }));
    await refused;
    expect(api.currentWorkspace()?.tenantId).toBe(A);
  });

  it.each(["first refusal", "prior unknown", "network loss"])("keeps the correct original receipt after family replacement: %s", async mode => {
    const answer = pending<Response>();
    const sent = gateway(request => request.path.endsWith("/deletion") ? answer.promise.then(value => {
      if (mode === "network loss") throw new TypeError("Failed to fetch");
      return value;
    }) : undefined);
    const { api, local } = await open();
    remember(local);
    const command = api.deleteTenant(A, body, "2", KEY, { afterUnknown: mode === "prior unknown" });
    const refused = expect(command).rejects.toBeInstanceOf(TenantDeletionContextChangedError);
    await vi.waitFor(() => expect(sent.some(row => row.path.endsWith("/deletion"))).toBe(true));
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...JSON.parse(local.getItem(WEB_SESSION_KEY)!), sessionId: "replacement-family" }));
    answer.resolve(json(422, { code: "CONFIRMATION_EXPIRED" }));
    await refused;
    if (mode === "first refusal") expect(readDeletion(local, USER, A)).toBeNull();
    else expect(readDeletion(local, USER, A)?.operationId).toBeNull();
  });

  it("retains detached acceptance when the original global record disappears without a replacement", async () => {
    const answer = pending<Response>();
    const sent = gateway(request => request.path.endsWith("/deletion") ? answer.promise : undefined);
    const { api, local } = await open();
    remember(local);
    const command = api.deleteTenant(A, body, "2", KEY);
    await vi.waitFor(() => expect(sent.some(row => row.path.endsWith("/deletion"))).toBe(true));
    local.removeItem(WEB_SESSION_KEY);
    answer.resolve(json(202, operation));
    await expect(command).resolves.toMatchObject(operation);
    expect(readDeletion(local, USER, A)?.operationId).toBe(ID);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(api.currentWorkspace()).toBeNull();
  });

  it("accepts sibling token rotation within the original family without replacing the company bearer", async () => {
    const sent = gateway();
    const { api, local } = await open();
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...JSON.parse(local.getItem(WEB_SESSION_KEY)!), accessToken: "rotated-global-access" }));
    await api.createTenantDeletionChallenge(A, "EMAIL", ID);
    remember(local);
    await expect(api.deleteTenant(A, body, "2", KEY)).resolves.toMatchObject(operation);
    expect(sent.filter(row => row.path.includes("/deletion")).every(row => row.headers.Authorization === "Bearer t1-access")).toBe(true);
    expect(JSON.parse(local.getItem(WEB_SESSION_KEY)!).accessToken).toBe("rotated-global-access");
  });

  it.each(["same family", "replacement", "unreachable replacement"])("checks the original family around tenant renewal: %s", async mode => {
    const local = new MemoryStorage();
    let posts = 0;
    const sent = gateway(request => {
      if (request.path.endsWith("/deletion") && ++posts === 1) return json(401, { code: "AUTHENTICATION_REQUIRED" });
      if (request.path === "/auth/web-sessions/refresh") {
        if (mode !== "same family") local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...JSON.parse(local.getItem(WEB_SESSION_KEY)!), sessionId: "replacement-family" }));
        if (mode === "unreachable replacement") throw new TypeError("Failed to fetch");
        return json(200, { userId: USER, sessionId: "s-t1", tenantId: A, accessToken: "renewed-tenant-access",
          refreshToken: "renewed-tenant-refresh-0123456789abcdef0123456789", tokenType: "Bearer", expiresIn: 900 });
      }
    });
    const { api } = await open(local);
    remember(local);
    const command = api.deleteTenant(A, body, "2", KEY);
    if (mode === "same family") {
      await expect(command).resolves.toMatchObject(operation);
      const writes = sent.filter(row => row.path.endsWith("/deletion"));
      expect(writes).toHaveLength(2);
      expect(writes.map(row => row.body)).toEqual([body, body]);
      expect(writes.map(row => row.headers["Idempotency-Key"])).toEqual([KEY, KEY]);
      expect(writes[1].headers.Authorization).toBe("Bearer renewed-tenant-access");
    } else {
      await expect(command).rejects.toMatchObject({ name: "TenantDeletionContextChangedError", requestSent: true });
      expect(posts).toBe(1);
      expect(readDeletion(local, USER, A)?.operationId).toBeNull();
      expect(JSON.parse(local.getItem(WEB_SESSION_KEY)!).sessionId).toBe("replacement-family");
    }
  });

  it.each(["challenge", "delete"].flatMap(action => [USER, B].map(userId => ({ action, userId }))))(
    "does not reselect under $userId after $action → 401 → replaced family → refresh 401", async ({ action, userId }) => {
      const local = new MemoryStorage();
      const route = action === "challenge" ? "/deletion-challenges" : "/deletion";
      const sent = gateway(request => {
        if (request.path.endsWith(route)) return json(401, { code: "AUTHENTICATION_REQUIRED" });
        if (request.path === "/auth/web-sessions/refresh") {
          local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...JSON.parse(local.getItem(WEB_SESSION_KEY)!), userId,
            sessionId: "replacement-family", accessToken: "replacement-access" }));
          return json(401, { code: "TOKEN_REVOKED" });
        }
      });
      const { api } = await open(local);
      const workspace = api.currentWorkspace();
      if (action === "delete") remember(local);
      const command = action === "challenge" ? api.createTenantDeletionChallenge(A, "EMAIL", ID) : api.deleteTenant(A, body, "2", KEY);
      await expect(command).rejects.toMatchObject({ name: "TenantDeletionContextChangedError", requestSent: true });
      expect(sent.filter(row => row.path === "/auth/tenant-sessions")).toHaveLength(1);
      expect(sent.filter(row => row.path.endsWith(route))).toHaveLength(1);
      expect(sent.filter(row => row.method === "DELETE")).toHaveLength(0);
      expect(api.currentWorkspace()).toBe(workspace);
      expect(JSON.parse(local.getItem(WEB_SESSION_KEY)!).sessionId).toBe("replacement-family");
    },
  );

  it("checks the original family again where a replacement company bearer would actually be sent", async () => {
    const local = new MemoryStorage();
    const get = local.getItem.bind(local);
    let replaceAfterCheck = false;
    const sent = gateway(request => {
      if (request.path.endsWith("/deletion")) return json(401, { code: "AUTHENTICATION_REQUIRED" });
      if (request.path === "/auth/web-sessions/refresh") {
        replaceAfterCheck = true;
        return json(401, { code: "TOKEN_REVOKED" });
      }
    });
    const { api } = await open(local);
    remember(local);
    local.getItem = key => {
      const value = get(key);
      if (key === WEB_SESSION_KEY && replaceAfterCheck) {
        replaceAfterCheck = false;
        local.setItem(key, JSON.stringify({ ...JSON.parse(value!), sessionId: "replacement-family", accessToken: "replacement-access" }));
      }
      return value;
    };
    await expect(api.deleteTenant(A, body, "2", KEY)).rejects.toBeInstanceOf(TenantDeletionContextChangedError);
    expect(sent.filter(row => row.path === "/auth/tenant-sessions")).toHaveLength(1);
    expect(JSON.parse(get(WEB_SESSION_KEY)!).sessionId).toBe("replacement-family");
  });

  it("keeps valid same-family reselection after a refusal and a sibling token rotation", async () => {
    const local = new MemoryStorage();
    const sent = gateway(request => {
      if (request.path.endsWith("/deletion-challenges")) return json(401, { code: "AUTHENTICATION_REQUIRED" });
      if (request.path === "/auth/web-sessions/refresh") {
        local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...JSON.parse(local.getItem(WEB_SESSION_KEY)!), accessToken: "rotated-global-access" }));
        return json(401, { code: "TOKEN_REVOKED" });
      }
    });
    const { api } = await open(local);
    await expect(api.createTenantDeletionChallenge(A, "EMAIL", ID)).rejects.toBeInstanceOf(WorkspaceClosedError);
    const selections = sent.filter(row => row.path === "/auth/tenant-sessions");
    expect(selections).toHaveLength(2);
    expect(selections[1].headers.Authorization).toBe("Bearer rotated-global-access");
    expect(api.currentWorkspace()?.tenantId).toBe(A);
    expect(api.currentWorkspace()?.tenantSessionId).toBe("s-t2");
    expect(JSON.parse(local.getItem(WEB_SESSION_KEY)!).sessionId).toBe("s-global");
  });

  it("keeps the dangerous family's veto when a read already owns the shared renewal", async () => {
    const refresh = pending<Response>();
    const sent = gateway(request => {
      if (request.path === `/tenants/${A}` || request.path.endsWith("/deletion"))
        return json(401, { code: "AUTHENTICATION_REQUIRED" });
      if (request.path === "/auth/web-sessions/refresh") return refresh.promise;
    });
    const { api, local } = await open();
    remember(local);
    const read = api.getTenant(A).catch(error => error as unknown);
    await vi.waitFor(() => expect(sent.some(row => row.path === "/auth/web-sessions/refresh")).toBe(true));
    const command = api.deleteTenant(A, body, "2", KEY);
    const refused = expect(command).rejects.toBeInstanceOf(TenantDeletionContextChangedError);
    await vi.waitFor(() => expect(sent.some(row => row.path.endsWith("/deletion"))).toBe(true));
    // Let the received 401 join the pending single-flight before resolving its refresh.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...JSON.parse(local.getItem(WEB_SESSION_KEY)!),
      sessionId: "replacement-family", accessToken: "replacement-access" }));
    refresh.resolve(json(401, { code: "TOKEN_REVOKED" }));
    await refused;
    expect(sent.filter(row => row.path === "/auth/tenant-sessions")).toHaveLength(1);
    expect(await read).toMatchObject({ status: 401 });
    expect(JSON.parse(local.getItem(WEB_SESSION_KEY)!).sessionId).toBe("replacement-family");
  });

  it("quota after 202 retains known proof without sending another request", async () => {
    const sent = gateway();
    const { api, local } = await open();
    remember(local);
    const write = local.setItem.bind(local);
    local.setItem = (key, value) => {
      if (key.startsWith("taska.tenantDeletion") && value.includes(`"operationId":"${ID}"`)) throw new Error("quota");
      write(key, value);
    };
    await expect(api.deleteTenant(A, body, "2", KEY)).resolves.toMatchObject(operation);
    expect(readDeletion(local, USER, A)?.operationId).toBe(ID);
    expect(sent.filter(row => row.path.endsWith("/deletion"))).toHaveLength(1);
    expect(api.currentWorkspace()).toBeNull();
  });

  it("classic builds refuse every new operation without a request", async () => {
    const sent = gateway();
    const api = new RestTaskaApi("/api/v1", { tenancy: false });
    await expect(api.createTenantDeletionChallenge(A, "EMAIL", ID)).rejects.toBeInstanceOf(TenancyUnavailableError);
    await expect(api.deleteTenant(A, body, "2", KEY)).rejects.toBeInstanceOf(TenancyUnavailableError);
    await expect(api.getTenantDeletionOperation(A, ID)).rejects.toBeInstanceOf(TenancyUnavailableError);
    expect(sent).toHaveLength(0);
  });
});
