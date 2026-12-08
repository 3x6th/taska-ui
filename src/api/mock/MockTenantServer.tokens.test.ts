import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { TenancyUnavailableError, WorkspaceClosedError, apiErrorFacts, refusalCode, refusalRetryAfter } from "../errors";
import type { TaskaApi } from "../TaskaApi";
import { createLocalLockManager } from "../webSession";
import { MOCK_ACCOUNT_IDS, MockTaskaApi, MockTaskaStore } from "./MockTaskaApi";
import {
  MOCK_APP_IDS,
  MOCK_SERVER_KEY,
  MOCK_TENANT_HOOKS_KEY,
  MOCK_TENANT_IDS,
  MOCK_TOKEN_IDS,
  MockTenantServer,
} from "./MockTenantServer";
import { MOCK_COMPANY_ROUTES, createCompaniesMockApi } from "./mockCompanies";

/*
 * The companies mock's tokens for one company and the account's two lists
 * (TAS-509, api-contract-guard ruling 6): the create's order of checks, the
 * page-memory replay, the account-wide cap, the platform's two flags, the
 * hooks — and token metadata and connections in the server's shared state,
 * so a second tab sees them, without a secret anywhere in storage.
 */

const NW = MOCK_TENANT_IDS.northwind;
const GX = MOCK_TENANT_IDS.globex;
const IN = MOCK_TENANT_IDS.initech;
const ANNA = MOCK_ACCOUNT_IDS.anna;
const key = (): string => crypto.randomUUID();
const input = (name = "CI runner") => ({ name, scopes: ["read", "write"] as ["read", "write"], expiresInDays: 30 });

const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: unknown) => error,
  );
const facts = (error: unknown) => ({ status: apiErrorFacts(error).status, code: refusalCode(error) });

function browser(now?: () => number) {
  const local = new MemoryStorage();
  const locks = createLocalLockManager();
  const open = (session = new MemoryStorage()) =>
    createCompaniesMockApi({ local, session, locks, events: null, latencyMs: 0, ownershipWaitMs: 25, now });
  const hooks = (value: Record<string, unknown>) => local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(value));
  return { local, open, hooks };
}

async function signedIn(api: TaskaApi, tenantId?: string) {
  await api.signIn({ email: "anna@example.com", password: "x" });
  if (tenantId) await api.enterCompany(tenantId);
}

/** The server's raw route over the same storage — for the checks the session layer never lets through. */
async function raw(local: MemoryStorage, email: string, tenantId?: string) {
  const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
  const transport = server.transport();
  const account = (await transport.startWebSession({ email, password: "x" }, key())) as { accessToken: string };
  const company = tenantId ? ((await transport.createTenantSession(account.accessToken, tenantId, key())) as { accessToken: string }) : null;
  return { transport, account: account.accessToken, company: company?.accessToken ?? null };
}

const body = (tenantId: string, overrides: Record<string, unknown> = {}) =>
  ({ tenantId, name: "CI runner", scopes: ["read"], expiresInDays: 30, ...overrides }) as never;

describe("the routes", () => {
  it("createTenantAccessToken is the session layer's; the legacy create stays withheld; the lists stay the account's", () => {
    expect(MOCK_COMPANY_ROUTES.createTenantAccessToken).toBe("session");
    expect(MOCK_COMPANY_ROUTES.createAccessToken).toBe("withheld");
    for (const name of ["listAccessTokens", "revokeAccessToken", "listConnectedApps", "revokeConnectedApp"] as const) {
      expect(MOCK_COMPANY_ROUTES[name], name).toBe("account");
    }
  });

  it("today's mock refuses it without a request and keeps its own lists as they were", async () => {
    window.localStorage.clear();
    const api = new MockTaskaApi();
    await api.login({ email: "anna@example.com", password: "x" });
    await expect(api.createTenantAccessToken(NW, input(), key())).rejects.toBeInstanceOf(TenancyUnavailableError);
    const listed = await api.listAccessTokens();
    expect(listed.tokens.map((token) => [token.name, token.tenantId])).toEqual([
      ["Weekly report script", null],
      ["Claude Code on laptop", null],
    ]);
    expect((await api.listConnectedApps()).items.map((item) => [item.name, item.tenantId])).toEqual([["Claude", null]]);
  });
});

describe("the account's lists, shared by every tab", () => {
  it("lists every token of the reader, legacy and every company's, in the server's order, each with its company", async () => {
    const { open } = browser();
    const api = open();
    await signedIn(api);
    const { tokens, policy } = await api.listAccessTokens();
    expect(tokens.map((token) => [token.id, token.tenantId])).toEqual([
      [MOCK_TOKEN_IDS.globex, GX],
      [MOCK_TOKEN_IDS.weekly, null],
      [MOCK_TOKEN_IDS.northwind, NW],
      [MOCK_TOKEN_IDS.laptop, null],
    ]);
    expect(policy).toEqual({ maxLifetimeDays: 90, maxActiveTokens: 10 });
  });

  it("a token made in one tab's company is listed, with that company, in another tab — never its value", async () => {
    const { open, local, hooks } = browser();
    hooks({ platformFlags: { FREE_PERSONAL_API_TOKENS: true } });
    const first = open();
    await signedIn(first, NW);
    const issued = await first.createTenantAccessToken(NW, input("Northwind CI"), key());
    expect(issued.token).toMatchObject({ name: "Northwind CI", tenantId: NW, tokenPrefix: "", lastUsedAt: null, scopes: ["read", "write"] });
    expect(issued.secret).toMatch(/^tsk_pat_[A-Za-z0-9_-]{43}$/);

    const second = open();
    await signedIn(second, GX);
    const listed = (await second.listAccessTokens()).tokens.find((token) => token.id === issued.token.id);
    expect(listed).toMatchObject({ name: "Northwind CI", tenantId: NW, tokenPrefix: issued.secret.slice(0, 12) });
    // The shared state holds the metadata and nothing of the value.
    const stored = local.getItem(MOCK_SERVER_KEY) ?? "";
    expect(stored).toContain(issued.token.id);
    expect(stored).not.toContain(issued.secret);
    expect(stored).not.toContain(issued.secret.slice(12));
  });

  it("revokes any id with 204, in every tab", async () => {
    const { open } = browser();
    const first = open();
    const second = open();
    await signedIn(first);
    await signedIn(second, NW);
    await second.revokeAccessToken(MOCK_TOKEN_IDS.northwind);
    await second.revokeAccessToken(MOCK_TOKEN_IDS.northwind);
    await second.revokeAccessToken("not-a-token");
    expect((await first.listAccessTokens()).tokens.map((token) => token.id)).not.toContain(MOCK_TOKEN_IDS.northwind);
  });

  it("lists one row per app and company, and Disconnect ends every company's connection of the app", async () => {
    const { open } = browser();
    const first = open();
    const second = open();
    await signedIn(first, NW);
    await signedIn(second);
    const before = await first.listConnectedApps();
    expect(before.items.map((item) => [item.name, item.tenantId])).toEqual([
      ["ChatGPT", null],
      ["Claude", IN],
      ["Claude", NW],
    ]);
    await first.revokeConnectedApp(MOCK_APP_IDS.claude.toUpperCase(), null);
    expect((await second.listConnectedApps()).items.map((item) => item.name)).toEqual(["ChatGPT"]);
    await expect(first.revokeConnectedApp("not-an-app", null)).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
  });
});

describe("createTenantPersonalToken's order of checks (ruling 6)", () => {
  it("a bearer, the body and key, the credential, the company, the membership, the flags", async () => {
    const local = new MemoryStorage();
    const { transport, account, company } = await raw(local, "anna@example.com", IN);
    const send = (bearer: string | null, value: unknown, k = key()) => caught(transport.createTenantPersonalToken(bearer, value as never, k));
    expect(facts(await send(null, body(IN)))).toEqual({ status: 401, code: "AUTHENTICATION_REQUIRED" });
    // The body's shape comes before the credential.
    expect(facts(await send(account, body(IN, { expiresInDays: 91 })))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(facts(await send(account, body(IN, { scopes: ["write", "write"] })))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(facts(await send(account, body(IN, { extra: true })))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(facts(await send(company, body(IN), "not-a-key"))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(facts(await send(account, body(IN)))).toEqual({ status: 403, code: "SESSION_REQUIRED" });
    expect(facts(await send(company, body(NW)))).toEqual({ status: 403, code: "TENANT_MISMATCH" });
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ suspend: [{ tenantId: IN, userId: ANNA }] }));
    expect(facts(await send(company, body(IN)))).toMatchObject({ code: expect.stringMatching(/MEMBERSHIP_INACTIVE|TOKEN_REVOKED/) });
  });

  it("the platform's flags: FREE refuses by default, a paused paid company does not; the switch off refuses every one", async () => {
    const local = new MemoryStorage();
    const northwind = await raw(local, "anna@example.com", NW);
    const initech = await raw(local, "anna@example.com", IN);
    const refused = await caught(northwind.transport.createTenantPersonalToken(northwind.company, body(NW), key()));
    expect(facts(refused)).toEqual({ status: 403, code: "CAPABILITY_DISABLED" });
    expect((refused as { reasons: unknown }).reasons).toEqual([]);
    // Initech is paused: a pause never refuses a token (GLOBAL_SELF).
    await expect(initech.transport.createTenantPersonalToken(initech.company, body(IN), key())).resolves.toMatchObject({
      metadata: { tenantId: IN, revoked: false },
    });
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ platformFlags: { FREE_PERSONAL_API_TOKENS: true } }));
    await expect(northwind.transport.createTenantPersonalToken(northwind.company, body(NW), key())).resolves.toMatchObject({
      metadata: { tenantId: NW },
    });
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ platformFlags: { PERSONAL_API_TOKENS: false, FREE_PERSONAL_API_TOKENS: true } }));
    expect(facts(await caught(initech.transport.createTenantPersonalToken(initech.company, body(IN), key())))).toEqual({
      status: 403,
      code: "CAPABILITY_DISABLED",
    });
  });

  it("the trimmed name and the canonical scopes after admission; the answer has no prefix and no last use", async () => {
    const local = new MemoryStorage();
    const { transport, company } = await raw(local, "anna@example.com", IN);
    expect(facts(await caught(transport.createTenantPersonalToken(company, body(IN, { name: "   " }), key())))).toEqual({
      status: 400,
      code: "VALIDATION_FAILED",
    });
    expect(facts(await caught(transport.createTenantPersonalToken(company, body(IN, { scopes: ["write"] }), key())))).toEqual({
      status: 400,
      code: "VALIDATION_FAILED",
    });
    const answer = (await transport.createTenantPersonalToken(company, body(IN, { name: "  Spaced  ", scopes: ["write", "read"] }), key())) as {
      metadata: Record<string, unknown>;
    };
    expect(answer.metadata).toMatchObject({ name: "Spaced", scopes: ["read", "write"] });
    expect(answer.metadata).not.toHaveProperty("tokenPrefix");
    expect(answer.metadata).not.toHaveProperty("lastUsedAt");
  });

  it("replays the same key and body within 60 s; another body is 409 IDEMPOTENCY_CONFLICT; later, or revoked, 409 INVALID_STATE", async () => {
    let now = Date.parse("2026-11-20T10:00:00Z");
    const { open } = browser(() => now);
    const api = open();
    await signedIn(api, IN);
    const k = key();
    const first = await api.createTenantAccessToken(IN, input(), k);
    const again = await api.createTenantAccessToken(IN, input(), k);
    expect(again).toEqual(first);
    expect(facts(await caught(api.createTenantAccessToken(IN, input("Another"), k)))).toEqual({ status: 409, code: "IDEMPOTENCY_CONFLICT" });
    now += 61_000;
    expect(facts(await caught(api.createTenantAccessToken(IN, input(), k)))).toEqual({ status: 409, code: "INVALID_STATE" });
    const k2 = key();
    const made = await api.createTenantAccessToken(IN, input("Revoked soon"), k2);
    await api.revokeAccessToken(made.token.id);
    expect(facts(await caught(api.createTenantAccessToken(IN, input("Revoked soon"), k2)))).toEqual({ status: 409, code: "INVALID_STATE" });
    // One token per key: the replays made none.
    const names = (await api.listAccessTokens()).tokens.map((token) => token.name);
    expect(names.filter((name) => name === "CI runner")).toHaveLength(1);
    expect(names).not.toContain("Revoked soon");
  });

  it("the cap counts every unexpired token of the account, whatever its company: 422 QUOTA_EXCEEDED", async () => {
    const { open } = browser();
    const api = open();
    await signedIn(api, IN);
    // Anna holds four — two with no company, one each in Northwind and Globex; six more reach the ten.
    for (let made = 0; made < 6; made += 1) await api.createTenantAccessToken(IN, input(`Runner ${made}`), key());
    expect(facts(await caught(api.createTenantAccessToken(IN, input("Eleventh"), key())))).toEqual({ status: 422, code: "QUOTA_EXCEEDED" });
    // Revoking one of another company's frees a place here.
    await api.revokeAccessToken(MOCK_TOKEN_IDS.globex);
    await expect(api.createTenantAccessToken(IN, input("Tenth"), key())).resolves.toMatchObject({ token: { tenantId: IN } });
  });

  it("refuseNext, delayMs and loseAnswer take it; a lost answer replays the same token and value", async () => {
    const { open, hooks } = browser();
    const api = open();
    await signedIn(api, IN);
    hooks({ refuseNext: { createTenantPersonalToken: { status: 429, code: "RATE_LIMITED", retryAfterSeconds: 120 } } });
    const limited = await caught(api.createTenantAccessToken(IN, input(), key()));
    expect(facts(limited)).toEqual({ status: 429, code: "RATE_LIMITED" });
    expect(refusalRetryAfter(limited)).toBe(120);
    hooks({ refuseNext: { createTenantPersonalToken: { status: 503, code: "DEPENDENCY_UNAVAILABLE" } } });
    expect(facts(await caught(api.createTenantAccessToken(IN, input(), key())))).toEqual({ status: 503, code: "DEPENDENCY_UNAVAILABLE" });
    hooks({ loseAnswer: ["createTenantPersonalToken"], delayMs: { createTenantPersonalToken: 1 } });
    const k = key();
    const lost = await caught(api.createTenantAccessToken(IN, input("Lost"), k));
    expect(apiErrorFacts(lost).status).toBeNull();
    const replayed = await api.createTenantAccessToken(IN, input("Lost"), k);
    expect(replayed.token.name).toBe("Lost");
    expect((await api.listAccessTokens()).tokens.filter((token) => token.name === "Lost")).toHaveLength(1);
  });
});

describe("the session layer's side", () => {
  it("a tab not holding the company is refused without a request; the closing codes close it, the rest only reject", async () => {
    const { open, hooks, local } = browser();
    const api = open();
    await signedIn(api);
    const before = local.getItem(MOCK_SERVER_KEY);
    await expect(api.createTenantAccessToken(IN, input(), key())).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(local.getItem(MOCK_SERVER_KEY)).toBe(before);

    await api.enterCompany(NW);
    const closed: unknown[] = [];
    api.onWorkspaceClosed((event) => closed.push(event));
    // FREE refuses: a write's CAPABILITY_DISABLED keeps the company.
    expect(facts(await caught(api.createTenantAccessToken(NW, input(), key())))).toEqual({ status: 403, code: "CAPABILITY_DISABLED" });
    expect(api.currentWorkspace()?.tenantId).toBe(NW);
    hooks({ refuseNext: { createTenantPersonalToken: { status: 403, code: "MEMBERSHIP_INACTIVE" } } });
    await expect(api.createTenantAccessToken(NW, input(), key())).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(api.currentWorkspace()).toBeNull();
    expect(closed).toMatchObject([{ reason: "MEMBERSHIP_INACTIVE", tenantId: NW }]);
  });
});
