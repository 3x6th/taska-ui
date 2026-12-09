import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { TenancyUnavailableError, WorkspaceClosedError, apiErrorFacts, refusalCode } from "../errors";
import type { TaskaApi, WorkspaceClosedEvent } from "../TaskaApi";
import { createLocalLockManager, type TenantOAuthConsentBody } from "../webSession";
import { MOCK_ACCOUNT_IDS, MockTaskaApi, MockTaskaStore } from "./MockTaskaApi";
import { MOCK_SERVER_KEY, MOCK_TENANT_HOOKS_KEY, MOCK_TENANT_IDS, MockTenantServer, javaUrlEncode } from "./MockTenantServer";
import { MOCK_COMPANY_ROUTES, createCompaniesMockApi } from "./mockCompanies";

/*
 * The companies mock's approval of an app's connection for one company
 * (TAS-544, api-contract-guard ruling 8; the body at develop `51aeb232`,
 * TAS-556): its order of checks, the replay by key, one approval per account
 * and request, the platform's two MCP flags, another account's request and the
 * hooks — the state kept only as a digest, and no connected-app row made.
 */

const NW = MOCK_TENANT_IDS.northwind;
const IN = MOCK_TENANT_IDS.initech;
const UM = MOCK_TENANT_IDS.umbrella;
const ANNA = MOCK_ACCOUNT_IDS.anna;
const ORIGIN = "https://oauth.example";
const STATE = "Kx7~state_.=-0123";
const key = (): string => crypto.randomUUID();
const input = (state = STATE) => ({ authorizationRequestId: state });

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

async function signedIn(api: TaskaApi, tenantId?: string, email = "anna@example.com") {
  await api.signIn({ email, password: "x" });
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
  ({ tenantId, authorizationRequestId: STATE, ...overrides }) as unknown as TenantOAuthConsentBody;

beforeEach(() => vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", ORIGIN));
afterEach(() => vi.unstubAllEnvs());

describe("the route", () => {
  it("is the session layer's; today's mock refuses it without a request", async () => {
    expect(MOCK_COMPANY_ROUTES.approveTenantOAuthGrant).toBe("session");
    window.localStorage.clear();
    const api = new MockTaskaApi();
    await api.login({ email: "anna@example.com", password: "x" });
    await expect(api.approveTenantOAuthGrant(IN, input(), key())).rejects.toBeInstanceOf(TenancyUnavailableError);
  });

  it("a build without the authorization server's origin refuses it without a request", async () => {
    vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", "");
    const { local, open } = browser();
    const api = open();
    await signedIn(api, IN);
    await expect(api.approveTenantOAuthGrant(IN, input(), key())).rejects.toBeInstanceOf(TenancyUnavailableError);
    expect(JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}").oauthGrants).toEqual([]);
  });
});

describe("an approval (ruling 8)", () => {
  it("answers the grant, its company and the consent page's path — the state as Java encodes it — and keeps only a digest", async () => {
    const { local, open } = browser();
    const api = open();
    await signedIn(api, IN);
    const appsBefore = await api.listConnectedApps();
    const grant = await api.approveTenantOAuthGrant(IN, input(), key());
    expect(grant.tenantId).toBe(IN);
    expect(grant.grantId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(grant.redirectPath).toBe(`/consent?state=Kx7%7Estate_.%3D-0123&tenant_grant=${grant.grantId}`);
    expect(javaUrlEncode("a b~*!")).toBe("a+b%7E*%21");

    const stored = local.getItem(MOCK_SERVER_KEY) ?? "";
    expect(stored).not.toContain(STATE);
    expect(stored).not.toContain(encodeURIComponent(STATE));
    const [record] = JSON.parse(stored).oauthGrants as Array<Record<string, unknown>>;
    expect(record).toMatchObject({ userId: ANNA, tenantId: IN, grantId: grant.grantId });
    // The client and the scopes are the server's, read from the request it holds (TAS-556).
    expect(record).not.toHaveProperty("level");
    expect(record.stateDigest).toMatch(/^[0-9a-f]{64}$/);
    // Only the consent page's claim makes a connected app.
    expect(await api.listConnectedApps()).toEqual(appsBefore);
  });

  it("the same key replays the same grant; another key for the same request — even in another company — is 409 INVALID_STATE", async () => {
    const { open, hooks } = browser();
    hooks({ platformFlags: { FREE_MCP: true } });
    const api = open();
    await signedIn(api, IN);
    const first = key();
    const grant = await api.approveTenantOAuthGrant(IN, input(), first);
    await expect(api.approveTenantOAuthGrant(IN, input(), first)).resolves.toEqual(grant);
    expect(facts(await caught(api.approveTenantOAuthGrant(IN, input(), key())))).toEqual({ status: 409, code: "INVALID_STATE" });
    await api.enterCompany(NW);
    expect(facts(await caught(api.approveTenantOAuthGrant(NW, input(), key())))).toEqual({ status: 409, code: "INVALID_STATE" });
    // Another request is another approval.
    await expect(api.approveTenantOAuthGrant(NW, input("another-state"), key())).resolves.toMatchObject({ tenantId: NW });
  });

  it("the same key with another body is 409 IDEMPOTENCY_CONFLICT; past the claim window, 409 INVALID_STATE", async () => {
    let now = Date.parse("2026-11-30T12:00:00Z");
    const { open, hooks } = browser(() => now);
    const api = open();
    await signedIn(api, IN);
    const first = key();
    await api.approveTenantOAuthGrant(IN, input(STATE), first);
    // The body is two fields now (TAS-556): another request under the same key is the other body.
    expect(facts(await caught(api.approveTenantOAuthGrant(IN, input("another-request"), first)))).toEqual({
      status: 409,
      code: "IDEMPOTENCY_CONFLICT",
    });
    hooks({ consentClaimWindowMs: 60_000 });
    const second = key();
    await api.approveTenantOAuthGrant(IN, input("short-window"), second);
    now += 61_000;
    expect(facts(await caught(api.approveTenantOAuthGrant(IN, input("short-window"), second)))).toEqual({
      status: 409,
      code: "INVALID_STATE",
    });
  });

  it("checks in ruling 8's order: session, hook, body and key, credential, flags, membership", async () => {
    const { local, hooks } = browser();
    const anna = await raw(local, "anna@example.com", NW);
    const { transport } = anna;
    // 401 first, before anything else is looked at.
    expect(facts(await caught(transport.approveTenantOAuthGrant(null, body(NW, { extra: 1 }), "k")))).toEqual({
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
    // The hook, before the body.
    hooks({ refuseNext: { approveTenantOAuthGrant: { status: 503, code: "DEPENDENCY_UNAVAILABLE" } } });
    expect(facts(await caught(transport.approveTenantOAuthGrant(anna.company, body(NW, { extra: 1 }), "k")))).toEqual({
      status: 503,
      code: "DEPENDENCY_UNAVAILABLE",
    });
    // The body and the key: exactly the two fields — the old three among the refused extras (TAS-556).
    for (const [bad, sentKey] of [
      [body(NW, { approved: true }), key()],
      [body(NW, { scopes: ["read"] }), key()],
      [body(NW, { clientId: "https://claude.ai/oauth/client" }), key()],
      [body(NW, { authorizationRequestId: "" }), key()],
      [body(NW, { authorizationRequestId: 7 }), key()],
      [body(NW, { authorizationRequestId: "s".repeat(257) }), key()],
      [body(NW, { tenantId: NW.toUpperCase() }), key()],
      [body(NW, { extra: 1 }), key()],
      [body(NW), "not-a-uuid"],
      [body(NW), key().toUpperCase()],
    ] as const) {
      expect(facts(await caught(transport.approveTenantOAuthGrant(anna.company, bad, sentKey)))).toEqual({
        status: 400,
        code: "VALIDATION_FAILED",
      });
    }
    // The credential: the account's session, another company's.
    expect(facts(await caught(transport.approveTenantOAuthGrant(anna.account, body(NW), key())))).toEqual({
      status: 403,
      code: "SESSION_REQUIRED",
    });
    expect(facts(await caught(transport.approveTenantOAuthGrant(anna.company, body(IN), key())))).toEqual({
      status: 403,
      code: "TENANT_MISMATCH",
    });
    // The flags, before the membership: Northwind is FREE, FREE_MCP off by default.
    hooks({ suspend: [{ tenantId: NW, userId: ANNA }] });
    const free = await caught(transport.approveTenantOAuthGrant(anna.company, body(NW), key()));
    expect(facts(free)).toEqual({ status: 403, code: "CAPABILITY_DISABLED" });
    expect(apiErrorFacts(free).details).toEqual({ disabledFlags: "FREE_MCP" });
    hooks({ suspend: [{ tenantId: NW, userId: ANNA }], platformFlags: { MCP: false } });
    expect(apiErrorFacts(await caught(transport.approveTenantOAuthGrant(anna.company, body(NW), key()))).details).toEqual({
      disabledFlags: "MCP,FREE_MCP",
    });
    hooks({ suspend: [{ tenantId: NW, userId: ANNA }], platformFlags: { FREE_MCP: true } });
    expect(facts(await caught(transport.approveTenantOAuthGrant(anna.company, body(NW), key())))).toEqual({
      status: 403,
      code: "MEMBERSHIP_INACTIVE",
    });
  });

  it("MCP off refuses a paid company too, naming MCP alone", async () => {
    const { local, hooks } = browser();
    const tom = await raw(local, "tom@example.com", UM);
    hooks({ platformFlags: { MCP: false } });
    const error = await caught(tom.transport.approveTenantOAuthGrant(tom.company, body(UM), key()));
    expect(facts(error)).toEqual({ status: 403, code: "CAPABILITY_DISABLED" });
    expect(apiErrorFacts(error).details).toEqual({ disabledFlags: "MCP" });
  });

  it("a body of exactly the two fields, the state at its 256-character bound, is approved", async () => {
    const { local } = browser();
    const tom = await raw(local, "tom@example.com", UM);
    const answer = await tom.transport.approveTenantOAuthGrant(tom.company, body(UM, { authorizationRequestId: "s".repeat(256) }), key());
    expect(answer.body).toMatchObject({ tenantId: UM });
  });

  it("another account's request is 403 ACCOUNT_MISMATCH after the membership, and nothing is spent: the same state approves once it clears (TAS-556)", async () => {
    const { open, hooks, local } = browser();
    hooks({ platformFlags: { FREE_MCP: true } });
    const api = open();
    await signedIn(api, IN);
    hooks({ platformFlags: { FREE_MCP: true }, consentAccountMismatch: true });
    const first = key();
    const refused = await caught(api.approveTenantOAuthGrant(IN, input(), first));
    expect(apiErrorFacts(refused)).toMatchObject({ status: 403, code: "ACCOUNT_MISMATCH", details: { code: "ACCOUNT_MISMATCH" } });
    // One of the companies' codes since TAS-562 (B2B_ERROR_CODES), read from details.code as well.
    expect(refusalCode(refused)).toBe("ACCOUNT_MISMATCH");
    // The company stays: a refusal of this request, not of the membership.
    expect(api.currentWorkspace()?.tenantId).toBe(IN);
    expect(JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}").oauthGrants).toEqual([]);
    // A suspended membership is answered first.
    const { transport, company } = await raw(local, "anna@example.com", NW);
    hooks({ platformFlags: { FREE_MCP: true }, consentAccountMismatch: true, suspend: [{ tenantId: NW, userId: ANNA }] });
    expect(facts(await caught(transport.approveTenantOAuthGrant(company, body(NW), key())))).toEqual({ status: 403, code: "MEMBERSHIP_INACTIVE" });
    hooks({ platformFlags: { FREE_MCP: true } });
    await expect(api.approveTenantOAuthGrant(IN, input(), key())).resolves.toMatchObject({ tenantId: IN });
  });

  it("a lost answer is approved all the same, once; the same key replays it", async () => {
    const { open, hooks, local } = browser();
    const api = open();
    await signedIn(api, IN);
    hooks({ loseAnswer: ["approveTenantOAuthGrant"] });
    const sent = key();
    await expect(api.approveTenantOAuthGrant(IN, input(), sent)).rejects.toBeInstanceOf(TypeError);
    expect(JSON.parse(local.getItem(MOCK_TENANT_HOOKS_KEY) ?? "{}").loseAnswer).toEqual([]);
    const grant = await api.approveTenantOAuthGrant(IN, input(), sent);
    expect(JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}").oauthGrants).toHaveLength(1);
    expect(grant.tenantId).toBe(IN);
  });

  it("delayMs holds the answer back", async () => {
    vi.useFakeTimers();
    try {
      const { open, hooks } = browser();
      const api = open();
      const signing = signedIn(api, IN);
      await vi.runAllTimersAsync();
      await signing;
      hooks({ delayMs: { approveTenantOAuthGrant: 5000 } });
      let settled = false;
      const approval = api.approveTenantOAuthGrant(IN, input(), key()).then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(4000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1500);
      await approval;
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("through the session layer", () => {
  it("a tab not holding the company sends nothing", async () => {
    const { open, local } = browser();
    const api = open();
    await signedIn(api, NW);
    await expect(api.approveTenantOAuthGrant(IN, input(), key())).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}").oauthGrants).toEqual([]);
  });

  it("MEMBERSHIP_INACTIVE closes the tab's company and says so in onWorkspaceClosed", async () => {
    const { open, hooks } = browser();
    const api = open();
    const closed: WorkspaceClosedEvent[] = [];
    api.onWorkspaceClosed((event) => closed.push(event));
    await signedIn(api, IN);
    hooks({ suspend: [{ tenantId: IN, userId: ANNA }] });
    await expect(api.approveTenantOAuthGrant(IN, input(), key())).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(closed).toMatchObject([{ reason: "MEMBERSHIP_INACTIVE", tenantId: IN }]);
    expect(api.currentWorkspace()).toBeNull();
  });

  it("CAPABILITY_DISABLED rejects this call only, with its flags; the company stays", async () => {
    const { open } = browser();
    const api = open();
    await signedIn(api, NW);
    const error = await caught(api.approveTenantOAuthGrant(NW, input(), key()));
    expect(refusalCode(error)).toBe("CAPABILITY_DISABLED");
    expect(apiErrorFacts(error).details).toEqual({ disabledFlags: "FREE_MCP" });
    expect(api.currentWorkspace()?.tenantId).toBe(NW);
  });
});
