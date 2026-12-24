import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { apiErrorFacts, refusalCode } from "../errors";
import type { TaskaApi } from "../TaskaApi";
import { TAB_KEY, WEB_SESSION_KEY, createLocalLockManager, type WebSessionProfile } from "../webSession";
import { MockTaskaStore } from "./MockTaskaApi";
import { MOCK_MAILBOX_KEY, MOCK_TENANT_HOOKS_KEY, MOCK_TENANT_IDS, MockTenantServer, type MockMailboxEntry } from "./MockTenantServer";
import { createAccountSessionMockApi, createCompaniesMockApi } from "./mockCompanies";

/*
 * TAS-592: `DELETE /auth/web-sessions/current` in the companies mock (backend
 * TAS-566 at develop `38459ba2`) — the residual rights after a sign-out: no
 * credential this browser held still works, on any route, from any tab.
 */

const signal = () => new AbortController().signal;
const key = () => crypto.randomUUID();

async function refused(promise: Promise<unknown>) {
  const error = await promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (caught: unknown) => caught,
  );
  return { status: apiErrorFacts(error).status, code: refusalCode(error) ?? apiErrorFacts(error).code };
}

interface WireSession {
  sessionId: string;
  accessToken: string;
  refreshToken: string;
}

function server() {
  const local = new MemoryStorage();
  const tenantServer = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
  return { local, transport: tenantServer.transport() };
}

describe("the account session's end on the mock server (TAS-592)", () => {
  it("204 ends the account session, every company session under it and both families' refresh tokens", async () => {
    const { transport } = server();
    const account = (await transport.startWebSession({ email: "anna@example.com", password: "x" }, key())) as WireSession;
    const northwind = (await transport.createTenantSession(account.accessToken, MOCK_TENANT_IDS.northwind, key())) as WireSession;
    const globex = (await transport.createTenantSession(account.accessToken, MOCK_TENANT_IDS.globex, key())) as WireSession;
    // Another sign-in of the same account is not this one, and stays.
    const elsewhere = (await transport.startWebSession({ email: "anna@example.com", password: "x" }, key())) as WireSession;

    await expect(transport.revokeWebSession(account.accessToken, key(), signal())).resolves.toBeUndefined();

    await expect(refused(transport.listTenants(account.accessToken, {}, signal()))).resolves.toMatchObject({ status: 401 });
    await expect(refused(transport.getTenant(northwind.accessToken, MOCK_TENANT_IDS.northwind, signal()))).resolves.toMatchObject({ status: 401 });
    await expect(refused(transport.getTenant(globex.accessToken, MOCK_TENANT_IDS.globex, signal()))).resolves.toMatchObject({ status: 401 });
    for (const refreshToken of [account.refreshToken, northwind.refreshToken, globex.refreshToken]) {
      await expect(refused(transport.refreshWebSession(refreshToken, key()))).resolves.toMatchObject({ status: 401 });
    }
    // A repeat with the ended bearer fails authentication.
    await expect(refused(transport.revokeWebSession(account.accessToken, key(), signal()))).resolves.toMatchObject({ status: 401 });
    await expect(transport.listTenants(elsewhere.accessToken, {}, signal())).resolves.toMatchObject({ items: expect.any(Array) });
  });

  it("a company session's bearer is 403 SESSION_REQUIRED and ends nothing", async () => {
    const { transport } = server();
    const account = (await transport.startWebSession({ email: "anna@example.com", password: "x" }, key())) as WireSession;
    const northwind = (await transport.createTenantSession(account.accessToken, MOCK_TENANT_IDS.northwind, key())) as WireSession;
    await expect(refused(transport.revokeWebSession(northwind.accessToken, key(), signal()))).resolves.toEqual({
      status: 403,
      code: "SESSION_REQUIRED",
    });
    await expect(transport.getTenant(northwind.accessToken, MOCK_TENANT_IDS.northwind, signal())).resolves.toMatchObject({
      id: MOCK_TENANT_IDS.northwind,
    });
  });

  it("a key spent on another operation is 409 IDEMPOTENCY_CONFLICT; a hook's refusal answers instead and ends nothing", async () => {
    const { transport, local } = server();
    const sameKey = key();
    const account = (await transport.startWebSession({ email: "anna@example.com", password: "x" }, sameKey)) as WireSession;
    await expect(refused(transport.revokeWebSession(account.accessToken, sameKey, signal()))).resolves.toEqual({
      status: 409,
      code: "IDEMPOTENCY_CONFLICT",
    });
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ refuseNext: { revokeWebSession: { status: 503, code: "SERVICE_UNAVAILABLE" } } }));
    await expect(refused(transport.revokeWebSession(account.accessToken, key(), signal()))).resolves.toEqual({
      status: 503,
      code: "SERVICE_UNAVAILABLE",
    });
    await expect(transport.listTenants(account.accessToken, {}, signal())).resolves.toMatchObject({ items: expect.any(Array) });
  });
});

/* ------------------------------------------------------ through the app's api */

function browser() {
  const local = new MemoryStorage();
  const locks = createLocalLockManager();
  const open = () => {
    const session = new MemoryStorage();
    return { api: createCompaniesMockApi({ local, session, locks, events: null, latencyMs: 0, ownershipWaitMs: 25 }), session };
  };
  return { local, open };
}

const record = (storage: MemoryStorage, name: string) => JSON.parse(storage.getItem(name) ?? "null") as WireSession | null;

describe("signing out in the companies mock leaves no credential that works (TAS-592 residual rights)", () => {
  it("in a company, with a sibling tab in another: the account's, both tabs' and every refresh token are refused", async () => {
    const { local, open } = browser();
    const a = open();
    await a.api.signIn({ email: "anna@example.com", password: "x" });
    const b = open();
    await a.api.enterCompany(MOCK_TENANT_IDS.northwind);
    await b.api.enterCompany(MOCK_TENANT_IDS.globex);
    const account = record(local, WEB_SESSION_KEY);
    const tabA = record(a.session, TAB_KEY);
    const tabB = record(b.session, TAB_KEY);
    if (!account || !tabA || !tabB) throw new Error("expected the three records");

    await expect(a.api.logout()).resolves.toEqual({ unconfirmed: null });
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();

    const { transport } = { transport: new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 }).transport() };
    await expect(refused(transport.listTenants(account.accessToken, {}, signal()))).resolves.toMatchObject({ status: 401 });
    await expect(refused(transport.getTenant(tabA.accessToken, MOCK_TENANT_IDS.northwind, signal()))).resolves.toMatchObject({ status: 401 });
    await expect(refused(transport.getTenant(tabB.accessToken, MOCK_TENANT_IDS.globex, signal()))).resolves.toMatchObject({ status: 401 });
    for (const refreshToken of [account.refreshToken, tabA.refreshToken, tabB.refreshToken]) {
      await expect(refused(transport.refreshWebSession(refreshToken, key()))).resolves.toMatchObject({ status: 401 });
    }
    // The sibling's own next request finds its company gone and no account to renew with.
    await expect(b.api.listProjects()).rejects.toBeDefined();
  });

  it("with no company selected, the account session is ended all the same", async () => {
    const { local, open } = browser();
    const a = open();
    await a.api.signIn({ email: "anna@example.com", password: "x" });
    const account = record(local, WEB_SESSION_KEY);
    if (!account) throw new Error("expected the account record");
    await expect(a.api.logout()).resolves.toEqual({ unconfirmed: null });
    const transport = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 }).transport();
    await expect(refused(transport.refreshWebSession(account.refreshToken, key()))).resolves.toMatchObject({ status: 401 });
  });

  it("an expired access token: the sign-out rotates once and still ends the session", async () => {
    const { local, open } = browser();
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ accessTtlSeconds: 0.001 }));
    const a = open();
    await a.api.signIn({ email: "anna@example.com", password: "x" });
    const before = record(local, WEB_SESSION_KEY);
    if (!before) throw new Error("expected the account record");
    await new Promise((resolve) => setTimeout(resolve, 5));
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({}));
    await expect(a.api.logout()).resolves.toEqual({ unconfirmed: null });
    const transport = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 }).transport();
    // The rotation spent the old refresh token, and the end revoked the family: neither works.
    await expect(refused(transport.refreshWebSession(before.refreshToken, key()))).resolves.toMatchObject({ status: 401 });
  });

  it("a refusal is unconfirmed, with the mock's request id, and the browser is signed out all the same", async () => {
    const { local, open } = browser();
    const a = open();
    await a.api.signIn({ email: "anna@example.com", password: "x" });
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ refuseNext: { revokeWebSession: { status: 503, code: "SERVICE_UNAVAILABLE" } } }));
    await expect(a.api.logout()).resolves.toEqual({ unconfirmed: { requestId: expect.any(String) } });
    expect(a.api.hasSession()).toBe(false);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
  });
});

/** An account-only profile as Taska Admin's is (`src/admin/adminApi.ts`, which the product's tests do not import). */
const ADMIN_WEB_SESSION: WebSessionProfile = { accountKey: "test.admin.webSession", refreshLock: "test.admin.refresh", companies: false };

describe("Ladzu Admin's web session signs out the same way (TAS-592, §4.59 R3)", () => {
  it("ends the administrator's session: neither its access token nor its refresh token works afterwards", async () => {
    const local = new MemoryStorage();
    const api: TaskaApi = createAccountSessionMockApi({
      profile: ADMIN_WEB_SESSION,
      local,
      session: new MemoryStorage(),
      locks: createLocalLockManager(),
      events: null,
      latencyMs: 0,
    });
    const mark = { email: "mark@example.com", password: "x" };
    const lastCode = () =>
      (JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[]).filter((mail) => mail.kind === "ADMIN_LOGIN_CODE").at(-1)?.code ?? "";
    const started = await api.signIn(mark);
    if (started.status !== "ADMIN_MFA_REQUIRED") throw new Error("expected a challenge");
    await api.verifyAdminMfa(started.challenge.challengeId, lastCode());
    const account = record(local, ADMIN_WEB_SESSION.accountKey);
    if (!account) throw new Error("expected the console's record");

    await expect(api.logout()).resolves.toEqual({ unconfirmed: null });
    expect(local.getItem(ADMIN_WEB_SESSION.accountKey)).toBeNull();
    const transport = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 }).transport();
    await expect(refused(transport.refreshWebSession(account.refreshToken, key()))).resolves.toMatchObject({ status: 401 });
    await expect(refused(transport.revokeWebSession(account.accessToken, key(), signal()))).resolves.toMatchObject({ status: 401 });
    expect(api.hasSession()).toBe(false);
  });
});
