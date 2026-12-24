import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MismatchedApprovalError } from "../../lib/connectRequest";
import { MemoryStorage } from "../../test/memoryStorage";
import {
  TenancyUnavailableError,
  WorkspaceClosedError,
  apiErrorFacts,
  isUndeployedRoute,
  refusalCode,
  refusalReasons,
  refusalViolations,
} from "../errors";
import { TENANCY_WITHHELD_OPERATIONS, UNDEPLOYED_ROUTE_MESSAGE } from "../TaskaApi";
import { TAB_KEY, WEB_SESSION_KEY, createLocalLockManager } from "../webSession";
import { UnconfirmedInvitationAnswerError, UnusableInvitationAnswerError, toTenantInvitationAcceptance } from "../tenantInvitations";
import { refusalRetryAfter } from "../errors";
import { ForeignCompanyAnswerError } from "../tenants";
import { ApiError, RestTaskaApi } from "./RestTaskaApi";

/*
 * `RestTaskaApi` in the companies build (TAS-500): exactly the blueprint's
 * routes, the credential api-contract-guard §2 names for each, the Problem
 * envelope read (B6), and nothing of today's session (B8). And today's build,
 * once more, untouched.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ANNA = "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6";
const NORTHWIND = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const GLOBEX = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b02";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const problem = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  json(status, { type: "about:blank", title: code.toLowerCase(), status, code, requestId: `rid-${code}`, reasons: [], ...extra }, {
    "Content-Type": "application/problem+json",
  });

let minted = 0;
const accessSession = (sessionId: string, tag: string, tenantId?: string) => ({
  sessionId,
  userId: ANNA,
  ...(tenantId ? { tenantId } : {}),
  accessToken: `${tag}-access`,
  refreshToken: `${tag}-refresh-0123456789abcdef0123456789`,
  tokenType: "Bearer",
  expiresIn: 900,
  mfaVerified: false,
});

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal | undefined;
}

/** A gateway that speaks the blueprint; `override` answers first when it returns a response. */
function blueprintGateway(override?: (sent: Sent) => Response | Promise<Response> | undefined) {
  const sent: Sent[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const request: Sent = {
      url,
      method: init.method ?? "GET",
      headers: { ...(init.headers as Record<string, string>) },
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      signal: init.signal ?? undefined,
    };
    sent.push(request);
    const answer = await override?.(request);
    if (answer) return answer;
    const path = url.replace(/^\/api\/v1/, "");
    if (path === "/auth/web-sessions") return json(200, accessSession("account-session", "g0"));
    if (path === "/auth/web-sessions/refresh") return json(200, accessSession("account-session", "g1"));
    if (path.startsWith("/tenants")) return json(200, { items: [{ id: NORTHWIND, name: "Northwind", ownerId: ANNA, lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "3", ownerVersion: "1" }] });
    if (path === "/auth/tenant-sessions") {
      minted += 1;
      return json(201, accessSession(`ts-${minted}`, `t${minted}`, (request.body as { tenantId: string }).tenantId));
    }
    if (path.startsWith("/auth/tenant-sessions/")) return new Response(null, { status: 204 });
    if (path === "/auth/web-sessions/current") return new Response(null, { status: 204 });
    if (path === "/projects") return json(200, { items: [], deletions: [] });
    if (path === "/users/me") return json(200, { userId: ANNA, email: "anna@example.com", displayName: "Anna", status: "ACTIVE" });
    return json(404, { code: "NOT_FOUND", message: `No static resource api/v1${path}` });
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, sent };
}

function companiesApi(local = new MemoryStorage(), session = new MemoryStorage()) {
  const api = new RestTaskaApi("/api/v1", {
    tenancy: true,
    local,
    session,
    locks: createLocalLockManager(),
    ownershipWaitMs: 25,
    events: null,
  });
  return { api, local, session };
}

const paths = (sent: Sent[]) => sent.map((request) => `${request.method} ${request.url}`);

beforeEach(() => {
  minted = 0;
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe("today's build is untouched", () => {
  it("sends today's Accept, keeps today's two keys, offers no companies and asks nothing about them", async () => {
    const { fetch, sent } = blueprintGateway((request) =>
      request.url.endsWith("/auth/login") ? json(200, { accessToken: "a", refreshToken: "r", expiresIn: 3600 }) : undefined,
    );
    const api = new RestTaskaApi("/api/v1");
    expect(api.getTenancy()).toEqual({ companies: false, providerSignIn: true, accessTokenCreate: true, adminConsole: true });
    await expect(api.signIn({ email: "anna@example.com", password: "x" })).resolves.toEqual({ status: "SIGNED_IN", userId: null });
    await api.listProjects();
    expect(paths(sent)).toEqual(["POST /api/v1/auth/login", "GET /api/v1/projects"]);
    expect(sent.map((request) => request.headers.Accept)).toEqual(["application/json", "application/json"]);
    expect(sent.every((request) => request.signal === undefined)).toBe(true);
    expect(Object.keys(window.localStorage).sort()).toEqual(["taska.accessToken", "taska.refreshToken"]);
    expect(window.sessionStorage.length).toBe(0);

    for (const call of [() => api.listTenants(), () => api.enterCompany(NORTHWIND), () => api.leaveCompany()]) {
      await expect(call()).rejects.toBeInstanceOf(TenancyUnavailableError);
    }
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(api.currentWorkspace()).toBeNull();
    expect(api.lastCompanyHint()).toBeNull();
    expect(api.onWorkspaceClosed(() => {})).toEqual(expect.any(Function));
  });

  it("reads a Problem's reasons and title in today's build too — additive, since the stand answers none", async () => {
    blueprintGateway(() => problem(403, "READ_ONLY", { reasons: ["OWNER_PAUSE"], title: "The company is read-only" }));
    window.localStorage.setItem("taska.accessToken", "a");
    const api = new RestTaskaApi("/api/v1");
    const error = await api.listProjects().catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(ApiError);
    expect(apiErrorFacts(error)).toMatchObject({ message: "The company is read-only", code: "READ_ONLY", status: 403, requestId: "rid-READ_ONLY" });
    expect(refusalReasons(error)).toEqual(["OWNER_PAUSE"]);
  });
});

describe("Ladzu Admin's own token pair (TAS-526)", () => {
  it("reads, writes and clears only the keys it is given, and leaves the product's pair alone", async () => {
    const { sent } = blueprintGateway((request) =>
      request.url.endsWith("/auth/login") ? json(200, { accessToken: "a2", refreshToken: "r2", expiresIn: 3600 }) : undefined,
    );
    window.localStorage.setItem("taska.accessToken", "product-access");
    window.localStorage.setItem("taska.refreshToken", "product-refresh");
    window.localStorage.setItem("taska.admin.accessToken", "admin-access");
    window.localStorage.setItem("taska.admin.refreshToken", "admin-refresh");
    const keys = { access: "taska.admin.accessToken", refresh: "taska.admin.refreshToken" };

    const restored = new RestTaskaApi("/api/v1", { tenancy: false, tokenKeys: keys });
    expect(restored.hasSession()).toBe(true);
    await restored.listProjects();
    expect(sent[0]?.headers.Authorization).toBe("Bearer admin-access");

    await restored.login({ email: "mark@example.com", password: "x" });
    expect(window.localStorage.getItem("taska.admin.accessToken")).toBe("a2");
    expect(window.localStorage.getItem("taska.admin.refreshToken")).toBe("r2");

    await restored.logout();
    expect(window.localStorage.getItem("taska.admin.accessToken")).toBeNull();
    expect(window.localStorage.getItem("taska.admin.refreshToken")).toBeNull();
    expect(window.localStorage.getItem("taska.accessToken")).toBe("product-access");
    expect(window.localStorage.getItem("taska.refreshToken")).toBe("product-refresh");
  });

  it("keeps the product's pair by default", () => {
    window.localStorage.setItem("taska.accessToken", "product-access");
    expect(new RestTaskaApi("/api/v1").hasSession()).toBe(true);
    expect(new RestTaskaApi("/api/v1", { tokenKeys: { access: "taska.admin.accessToken", refresh: "taska.admin.refreshToken" } }).hasSession()).toBe(false);
  });
});

describe("the Problem envelope (B6)", () => {
  it("message ?? title, the request id from the header then the body then the nested error, reasons and violations", async () => {
    const answers = [
      json(400, {
        type: "about:blank",
        title: "Invalid request",
        status: 400,
        code: "VALIDATION_FAILED",
        requestId: "rid-body",
        reasons: ["OVER_QUOTA", 7, ""],
        violations: [{ field: "limit", code: "MAX", message: "at most 100" }, { field: "x" }],
      }),
      json(403, { code: "VALIDATION_FAILED", title: "t", requestId: "rid-body" }, { "X-Request-Id": "rid-header" }),
      json(403, { code: "PERMISSION_DENIED", message: "Membership is not active", details: { reason: "MEMBERSHIP_INACTIVE" }, error: { code: "x", message: "y", requestId: "rid-nested" } }),
    ];
    blueprintGateway(() => answers.shift());
    window.localStorage.setItem("taska.accessToken", "a");
    const api = new RestTaskaApi("/api/v1");
    const first = (await api.listProjects().catch((failure: unknown) => failure)) as ApiError;
    expect(first.message).toBe("Invalid request");
    expect(first.requestId).toBe("rid-body");
    expect(first.reasons).toEqual(["OVER_QUOTA"]);
    expect(first.violations).toEqual([{ field: "limit", code: "MAX", message: "at most 100" }]);
    expect(refusalCode(first)).toBe("VALIDATION_FAILED");

    const second = (await api.listProjects().catch((failure: unknown) => failure)) as ApiError;
    expect(second.requestId).toBe("rid-header");

    const third = (await api.listProjects().catch((failure: unknown) => failure)) as ApiError;
    expect(third.message).toBe("Membership is not active");
    expect(third.requestId).toBe("rid-nested");
    expect(refusalCode(third)).toBe("MEMBERSHIP_INACTIVE");
    expect(third.reasons).toEqual([]);
  });
});

describe("the companies build calls exactly the blueprint's routes (§1, §2, B8)", () => {
  it("signs in with POST /auth/web-sessions and a key, never reads the legacy pair, and deletes it", async () => {
    const local = new MemoryStorage();
    local.setItem("taska.accessToken", "legacy-access");
    local.setItem("taska.refreshToken", "legacy-refresh");
    const { sent } = blueprintGateway();
    const { api } = companiesApi(local);
    expect(api.hasSession()).toBe(false);
    // Signed out, an account route goes with nothing — not with the legacy token.
    await api.getCurrentUser().catch(() => undefined);
    await expect(api.signIn({ email: "anna@example.com", password: "secret" })).resolves.toEqual({ status: "SIGNED_IN", userId: ANNA });

    const [signedOut, signIn] = sent;
    expect(signedOut.headers.Authorization).toBeUndefined();
    expect(`${signIn.method} ${signIn.url}`).toBe("POST /api/v1/auth/web-sessions");
    expect(signIn.body).toEqual({ email: "anna@example.com", password: "secret" });
    expect(signIn.headers["Idempotency-Key"]).toMatch(UUID);
    expect(signIn.headers.Authorization).toBeUndefined();
    expect(signIn.headers.Accept).toBe("application/json, application/problem+json");
    expect(local.getItem("taska.accessToken")).toBeNull();
    expect(local.getItem("taska.refreshToken")).toBeNull();
    expect(JSON.parse(local.getItem(WEB_SESSION_KEY) as string)).toMatchObject({ v: 1, userId: ANNA, sessionId: "account-session" });
    expect(sent.some((request) => JSON.stringify(request).includes("legacy-"))).toBe(false);
  });

  it("enters a company with the account's credential; then its data goes with the company's, the list with the account's", async () => {
    const { sent } = blueprintGateway();
    const { api, session, local } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await expect(api.enterCompany(NORTHWIND)).resolves.toEqual({ tenantId: NORTHWIND, tenantName: null, tenantSessionId: "ts-1", administrative: false, mfaVerified: false });
    await api.listProjects();
    await api.getCurrentUser();
    await api.listTenants({ limit: 100 });
    await api.enterCompany(GLOBEX);
    await api.leaveCompany();
    await vi.waitFor(() => expect(sent.filter((request) => request.method === "DELETE")).toHaveLength(2));

    const summary = sent.map((request) => [`${request.method} ${request.url}`, request.headers.Authorization ?? null]);
    expect(summary).toEqual([
      ["POST /api/v1/auth/web-sessions", null],
      ["POST /api/v1/auth/tenant-sessions", "Bearer g0-access"],
      ["GET /api/v1/projects", "Bearer t1-access"],
      ["GET /api/v1/users/me", "Bearer t1-access"],
      ["GET /api/v1/tenants?limit=100", "Bearer g0-access"],
      ["DELETE /api/v1/auth/tenant-sessions/ts-1", "Bearer g0-access"],
      ["POST /api/v1/auth/tenant-sessions", "Bearer g0-access"],
      ["DELETE /api/v1/auth/tenant-sessions/ts-2", "Bearer g0-access"],
    ]);
    expect(sent[1].body).toEqual({ tenantId: NORTHWIND });
    for (const command of sent.filter((request) => request.url.includes("/auth/"))) {
      expect(command.headers["Idempotency-Key"]).toMatch(UUID);
    }
    expect(session.getItem(TAB_KEY)).toBeNull();
    expect(JSON.parse(local.getItem("taska.lastCompany") as string)).toEqual({ userId: ANNA, companyId: GLOBEX });
  });

  it("refuses today's session routes and the withheld operations without a request", async () => {
    const { fetch } = blueprintGateway();
    const { api } = companiesApi();
    expect(api.getTenancy()).toEqual({ companies: true, providerSignIn: false, accessTokenCreate: false, adminConsole: false });
    for (const name of TENANCY_WITHHELD_OPERATIONS) {
      const error = await (api[name] as (...args: unknown[]) => Promise<unknown>)
        .call(api, "a", "b", "c")
        .catch((failure: unknown) => failure);
      expect(error, name).toBeInstanceOf(TenancyUnavailableError);
      expect(apiErrorFacts(error), name).toEqual({ message: null, requestId: null, status: null, code: null, details: null });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("on the stand today, sign-in fails closed on the static-resource 404 and nothing is stored", async () => {
    blueprintGateway((request) =>
      request.url.endsWith("/auth/web-sessions")
        ? json(404, { code: "NOT_FOUND", message: "No static resource api/v1/auth/web-sessions for request '/api/v1/auth/web-sessions'" })
        : undefined,
    );
    const { api, local, session } = companiesApi();
    const error = await api.signIn({ email: "anna@example.com", password: "x" }).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(ApiError);
    expect(isUndeployedRoute(error, UNDEPLOYED_ROUTE_MESSAGE)).toBe(true);
    expect(local.length).toBe(0);
    expect(session.length).toBe(0);
    expect(api.hasSession()).toBe(false);
  });

  it("a 403 MFA_REQUIRED on the password — a role raised under it — rejects as it came, never the code step (TAS-510)", async () => {
    blueprintGateway((request) => (request.url.endsWith("/auth/web-sessions") ? problem(403, "MFA_REQUIRED") : undefined));
    const { api, local } = companiesApi();
    const error = await api.signIn({ email: "mark@example.com", password: "x" }).catch((failure: unknown) => failure);
    expect(apiErrorFacts(error)).toMatchObject({ status: 403, requestId: "rid-MFA_REQUIRED" });
    expect(refusalCode(error)).toBe("MFA_REQUIRED");
    expect(local.length).toBe(0);
  });

  it("renews the company family with its own refresh token and a key, then retries", async () => {
    let refused = false;
    const { sent } = blueprintGateway((request) => {
      if (request.url.endsWith("/projects") && request.headers.Authorization === "Bearer t1-access") {
        refused = true;
        return problem(401, "AUTHENTICATION_REQUIRED");
      }
      if (request.url.endsWith("/auth/web-sessions/refresh") && (request.body as { refreshToken: string }).refreshToken.startsWith("t1")) {
        return json(200, accessSession("ts-1", "t1b", NORTHWIND));
      }
      return undefined;
    });
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await expect(api.listProjects()).resolves.toEqual([]);
    expect(refused).toBe(true);
    const refresh = sent.find((request) => request.url.endsWith("/auth/web-sessions/refresh"));
    expect(refresh?.body).toEqual({ refreshToken: "t1-refresh-0123456789abcdef0123456789" });
    expect(refresh?.headers.Authorization).toBeUndefined();
    expect(refresh?.headers["Idempotency-Key"]).toMatch(UUID);
    expect(sent.at(-1)?.headers.Authorization).toBe("Bearer t1b-access");
  });

  it("aborts a request of the company the tab has left, and answers it WorkspaceClosedError (B3)", async () => {
    let release!: () => void;
    const held = new Promise<Response>((resolve) => {
      release = () => resolve(json(200, { items: [{ id: "a project of Northwind" }] }));
    });
    const { sent } = blueprintGateway((request) => (request.url.endsWith("/projects") ? held : undefined));
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    const asked = api.listProjects();
    await vi.waitFor(() => expect(sent.some((request) => request.url.endsWith("/projects"))).toBe(true));
    await api.enterCompany(GLOBEX);
    expect(sent.find((request) => request.url.endsWith("/projects"))?.signal?.aborted).toBe(true);
    release();
    await expect(asked).rejects.toBeInstanceOf(WorkspaceClosedError);
  });
});

/* --------------------------------------------- creating a company (TAS-501) */

const NEW = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const OPERATION = "4a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const KEY = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const pendingTenant = {
  id: NEW,
  name: "Acme",
  ownerId: ANNA,
  lifecycle: "AWAITING_PAYMENT",
  restrictions: ["PENDING_FIRST_PAYMENT"],
  createdAt: "2026-11-04T10:00:00Z",
  creationDeadline: "2026-12-04T10:00:00Z",
  version: "1",
  ownerVersion: "1",
};

/** The blueprint gateway with the creation routes answered. */
function creationGateway(extra?: (sent: Sent) => Response | undefined) {
  return blueprintGateway((request) => {
    const answer = extra?.(request);
    if (answer) return answer;
    const path = request.url.replace(/^\/api\/v1/, "");
    if (path.startsWith("/billing/plans")) return json(200, { items: [{ id: "plan-free", kind: "FREE", name: "Free", price: { amountMinor: "0", currency: "EUR", exponent: 2 }, period: "NONE", limits: [], capabilities: [], state: "PUBLISHED", code: "free", version: "1" }] });
    if (path === "/tenants" && request.method === "POST") {
      return json(202, {
        tenant: pendingTenant,
        operation: { id: OPERATION, type: "TENANT_PROVISION", state: "PENDING", createdAt: "2026-11-04T10:00:00Z", updatedAt: "2026-11-04T10:00:00Z", tenantId: NEW },
      });
    }
    if (path === `/tenants/${NEW}` && request.method === "GET") return json(200, pendingTenant);
    if (path === `/tenants/${NEW}/operations/${OPERATION}`) {
      return json(200, { id: OPERATION, type: "TENANT_PROVISION", state: "SUCCEEDED", createdAt: "2026-11-04T10:00:00Z", updatedAt: "2026-11-04T10:00:03Z", tenantId: NEW });
    }
    if (path === `/tenants/${NEW}/cancel-creation`) return json(200, { ...pendingTenant, lifecycle: "OWNER_CANCELLED", version: "2" });
    return undefined;
  });
}

describe("creating a company on the wire (TAS-501, api-contract-guard §1, §9 parity)", () => {
  it("today's build refuses all five without a request", async () => {
    const { fetch } = creationGateway();
    const api = new RestTaskaApi("/api/v1");
    for (const call of [
      () => api.listBillingPlans(),
      () => api.createTenant({ name: "Acme", planVersionId: "p" }, KEY),
      () => api.getTenant(NEW),
      () => api.getTenantOperation(NEW, OPERATION),
      () => api.cancelTenantCreation(NEW, "1", KEY),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(TenancyUnavailableError);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("each route with its credential: plans none, creating the account's from inside a company, the rest the company's", async () => {
    const { sent } = creationGateway();
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await expect(api.listBillingPlans({ limit: 100 })).resolves.toMatchObject({ items: [{ id: "plan-free" }], nextCursor: null });
    const created = await api.createTenant({ name: "Acme", planVersionId: "plan-team" }, KEY);
    expect(created.tenant).toMatchObject({ id: NEW, lifecycle: "AWAITING_PAYMENT", creationDeadline: "2026-12-04T10:00:00Z" });
    // A replayed 202's operation state is read as sent — the screens never trust it (ask A12).
    expect(created.operation.state).toBe("PENDING");
    await api.enterCompany(NEW);
    await expect(api.getTenant(NEW)).resolves.toMatchObject({ lifecycle: "AWAITING_PAYMENT" });
    await expect(api.getTenantOperation(NEW, OPERATION)).resolves.toMatchObject({ state: "SUCCEEDED" });
    await expect(api.cancelTenantCreation(NEW, "1", KEY)).resolves.toMatchObject({ lifecycle: "OWNER_CANCELLED", version: "2" });

    const at = (method: string, path: string) => sent.find((request) => request.method === method && request.url === `/api/v1${path}`);
    expect(at("GET", "/billing/plans?limit=100")?.headers.Authorization).toBeUndefined();
    const create = at("POST", "/tenants");
    expect(create?.headers.Authorization).toBe("Bearer g0-access");
    expect(create?.headers["Idempotency-Key"]).toBe(KEY);
    expect(create?.body).toEqual({ name: "Acme", planVersionId: "plan-team" });
    expect(create?.headers["If-Match"]).toBeUndefined();
    expect(at("GET", `/tenants/${NEW}`)?.headers.Authorization).toBe("Bearer t2-access");
    expect(at("GET", `/tenants/${NEW}/operations/${OPERATION}`)?.headers.Authorization).toBe("Bearer t2-access");
    const cancel = at("POST", `/tenants/${NEW}/cancel-creation`);
    expect(cancel?.headers).toMatchObject({ Authorization: "Bearer t2-access", "Idempotency-Key": KEY, "If-Match": '"1"' });
    expect(cancel?.body).toEqual({ confirmed: true });
  });

  it("a 429's Retry-After is the refusal's wait, in whole seconds; anything else is none", async () => {
    const answers = [
      problem(429, "RATE_LIMITED", {}),
      problem(429, "RATE_LIMITED", {}),
      problem(503, "DEPENDENCY_UNAVAILABLE", {}),
    ];
    const headers = ["30", "Wed, 21 Oct 2026 07:28:00 GMT", null];
    creationGateway((request) => {
      if (request.url !== "/api/v1/tenants" || request.method !== "POST") return undefined;
      const answer = answers.shift() as Response;
      const header = headers.shift();
      if (header) answer.headers.set("Retry-After", header);
      return answer;
    });
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    const refusals = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      refusals.push(await api.createTenant({ name: "Acme", planVersionId: "p" }, KEY).catch((failure: unknown) => failure));
    }
    expect(refusals.map((error) => [apiErrorFacts(error).status, refusalRetryAfter(error)])).toEqual([
      [429, 30],
      [429, null],
      [503, null],
    ]);
    expect((refusals[0] as ApiError).retryAfterSeconds).toBe(30);
  });
});


/* ------------------------------ members, invitations and seats (TAS-502) */

const MEMBER = "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const PROJECT_ID = "2e74e49f-0f29-4e03-b4ec-adc4dbf2382e";
const INVITATION = "8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a";
const membershipWire = { id: "m-1", tenantId: NORTHWIND, userId: MEMBER, role: "MEMBER", state: "ACTIVE", isOwner: false, displayName: "Sofia", email: "sofia@example.com", version: "3" };
const invitationWire = { id: INVITATION, tenantId: NORTHWIND, email: "kai@example.com", role: "MEMBER", state: "PENDING", expiresAt: "2026-11-12T10:00:00Z", createdBy: ANNA, projectGrants: [], version: "1" };

function membersGateway(extra?: (sent: Sent) => Response | undefined) {
  return blueprintGateway((request) => {
    const answer = extra?.(request);
    if (answer) return answer;
    const path = request.url.replace(/^\/api\/v1/, "");
    const base = `/tenants/${NORTHWIND}`;
    if (path.startsWith(`${base}/members?`) || path === `${base}/members`) return json(200, { items: [membershipWire] });
    if (path === `${base}/members/${MEMBER}/role` || path === `${base}/members/${MEMBER}/state`) return json(200, { ...membershipWire, version: "4" });
    if (path === `${base}/members/${MEMBER}`) {
      return json(202, { id: "op-1", type: "removeTenantMember", state: "PENDING", createdAt: "2026-11-05T10:00:00Z", updatedAt: "2026-11-05T10:00:00Z", tenantId: NORTHWIND });
    }
    if (path === `${base}/leave`) {
      return json(202, { id: "op-2", type: "leaveTenant", state: "SUCCEEDED", createdAt: "2026-11-05T10:00:00Z", updatedAt: "2026-11-05T10:00:00Z", tenantId: NORTHWIND });
    }
    if (path.startsWith(`${base}/invitations?`) || (path === `${base}/invitations` && request.method === "GET")) return json(200, { items: [invitationWire] });
    if (path === `${base}/invitations` && request.method === "POST") return json(201, invitationWire);
    if (path === `${base}/invitations/${INVITATION}/resend`) return json(200, { ...invitationWire, version: "2" });
    if (path === `${base}/invitations/${INVITATION}`) return new Response(null, { status: 204 });
    if (path === `${base}/quotas`) {
      return json(200, { tenantId: NORTHWIND, version: "9", quotas: [{ kind: "SEAT", used: "4", reserved: "1", limit: "5", unlimited: false }], asOf: "2026-11-05T10:00:00Z" });
    }
    return undefined;
  });
}

describe("members, invitations and seats on the wire (TAS-502, api-contract-guard §1, §7 parity)", () => {
  it("today's build refuses all eleven without a request", async () => {
    const { fetch } = membersGateway();
    const api = new RestTaskaApi("/api/v1");
    for (const call of [
      () => api.listTenantMembers(NORTHWIND),
      () => api.setTenantMemberRole(NORTHWIND, MEMBER, "MEMBER", "1", KEY),
      () => api.setTenantMemberState(NORTHWIND, MEMBER, "SUSPENDED", "1", KEY),
      () => api.removeTenantMember(NORTHWIND, MEMBER, "1", KEY),
      () => api.leaveTenant(NORTHWIND, KEY),
      () => api.listTenantInvitations(NORTHWIND),
      () => api.createTenantInvitation(NORTHWIND, { email: "k@example.com", role: "MEMBER", projectGrants: [] }, KEY),
      () => api.resendTenantInvitation(NORTHWIND, INVITATION, KEY),
      () => api.revokeTenantInvitation(NORTHWIND, INVITATION, "1", KEY),
      () => api.getTenantQuotas(NORTHWIND),
      () => api.reenterCompany(NORTHWIND),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(TenancyUnavailableError);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("each route: the company session, the key, If-Match quoted, the bodies byte for byte, DELETE without one", async () => {
    const { sent } = membersGateway();
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await expect(api.listTenantMembers(NORTHWIND, { limit: 100 })).resolves.toMatchObject({ items: [{ userId: MEMBER, version: "3" }], nextCursor: null });
    await expect(api.setTenantMemberRole(NORTHWIND, MEMBER, "TENANT_ADMIN", "3", KEY)).resolves.toMatchObject({ version: "4" });
    await api.setTenantMemberState(NORTHWIND, MEMBER, "SUSPENDED", "4", KEY);
    await expect(api.removeTenantMember(NORTHWIND, MEMBER, "4", KEY)).resolves.toMatchObject({ id: "op-1", state: "PENDING" });
    await api.listTenantInvitations(NORTHWIND, { cursor: "c1", limit: 100 });
    // §4.59 R7: the filter first, as develop `38459ba2` names it.
    await api.listTenantInvitations(NORTHWIND, { state: "EXPIRED", limit: 100 });
    await api.createTenantInvitation(
      NORTHWIND,
      { email: "kai@example.com", role: "MEMBER", projectGrants: [{ projectId: PROJECT_ID, role: "VIEWER" }] },
      KEY,
    );
    await api.resendTenantInvitation(NORTHWIND, INVITATION, KEY);
    await expect(api.revokeTenantInvitation(NORTHWIND, INVITATION, "1", KEY)).resolves.toBeUndefined();
    await expect(api.getTenantQuotas(NORTHWIND)).resolves.toMatchObject({ version: "9", quotas: [{ kind: "SEAT", used: "4", reserved: "1", limit: "5" }] });

    const at = (method: string, path: string) => sent.find((request) => request.method === method && request.url === `/api/v1/tenants/${NORTHWIND}${path}`);
    const company = { Authorization: "Bearer t1-access" };
    expect(at("GET", "/members?limit=100")?.headers).toMatchObject(company);
    expect(at("GET", "/members?limit=100")?.headers["Idempotency-Key"]).toBeUndefined();
    const role = at("PATCH", `/members/${MEMBER}/role`);
    expect(role?.headers).toMatchObject({ ...company, "Idempotency-Key": KEY, "If-Match": '"3"', "Content-Type": "application/json" });
    expect(role?.body).toEqual({ role: "TENANT_ADMIN" });
    const state = at("PATCH", `/members/${MEMBER}/state`);
    expect(state?.headers).toMatchObject({ ...company, "Idempotency-Key": KEY, "If-Match": '"4"' });
    expect(state?.body).toEqual({ state: "SUSPENDED" });
    const remove = at("DELETE", `/members/${MEMBER}`);
    expect(remove?.headers).toMatchObject({ ...company, "Idempotency-Key": KEY, "If-Match": '"4"' });
    expect(remove?.body).toBeUndefined();
    expect(remove?.headers["Content-Type"]).toBeUndefined();
    expect(at("GET", "/invitations?cursor=c1&limit=100")?.headers).toMatchObject(company);
    expect(at("GET", "/invitations?state=EXPIRED&limit=100")?.headers).toMatchObject(company);
    const invite = sent.find((request) => request.method === "POST" && request.url === `/api/v1/tenants/${NORTHWIND}/invitations`);
    expect(invite?.headers).toMatchObject({ ...company, "Idempotency-Key": KEY });
    expect(invite?.headers["If-Match"]).toBeUndefined();
    expect(JSON.stringify(invite?.body)).toBe(`{"email":"kai@example.com","role":"MEMBER","projectGrants":[{"projectId":"${PROJECT_ID}","role":"VIEWER"}]}`);
    const resend = at("POST", `/invitations/${INVITATION}/resend`);
    expect(resend?.headers).toMatchObject({ ...company, "Idempotency-Key": KEY });
    expect(resend?.headers["If-Match"]).toBeUndefined();
    expect(resend?.body).toBeUndefined();
    const revoke = at("DELETE", `/invitations/${INVITATION}`);
    expect(revoke?.headers).toMatchObject({ ...company, "Idempotency-Key": KEY, "If-Match": '"1"' });
    expect(revoke?.body).toBeUndefined();
    expect(at("GET", "/quotas")?.headers).toMatchObject(company);

    // Leave: the key, `{confirmed: true}`, no If-Match (the blueprint's; ask A20) — and the company session goes.
    await expect(api.leaveTenant(NORTHWIND, KEY)).resolves.toMatchObject({ state: "SUCCEEDED" });
    const leave = at("POST", "/leave");
    expect(leave?.headers).toMatchObject({ ...company, "Idempotency-Key": KEY });
    expect(leave?.headers["If-Match"]).toBeUndefined();
    expect(leave?.body).toEqual({ confirmed: true });
    expect(api.currentWorkspace()).toBeNull();
    expect(sent.some((request) => request.method === "DELETE" && request.url === "/api/v1/auth/tenant-sessions/ts-1")).toBe(true);
  });

  it("a Problem's violations, reasons and Retry-After are read as the mock's are", async () => {
    const answers = [
      problem(400, "VALIDATION_FAILED", { violations: [{ field: "projectGrants[0].projectId", code: "NOT_FOUND", message: "no such project" }] }),
      problem(403, "READ_ONLY", { reasons: ["PLATFORM_BLOCK"] }),
      problem(429, "RATE_LIMITED", {}),
    ];
    membersGateway((request) => {
      if (request.method !== "POST" || !request.url.endsWith("/invitations")) return undefined;
      const answer = answers.shift() as Response;
      if (answers.length === 0) answer.headers.set("Retry-After", "12");
      return answer;
    });
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    const send = () => api.createTenantInvitation(NORTHWIND, { email: "k@example.com", role: "MEMBER", projectGrants: [] }, KEY).catch((error: unknown) => error);
    const invalid = await send();
    expect(refusalViolations(invalid).map((item) => item.field)).toEqual(["projectGrants[0].projectId"]);
    const readOnly = await send();
    expect([refusalCode(readOnly), refusalReasons(readOnly)]).toEqual(["READ_ONLY", ["PLATFORM_BLOCK"]]);
    expect(refusalRetryAfter(await send())).toBe(12);
    // None of them closed the company.
    expect(api.currentWorkspace()?.tenantId).toBe(NORTHWIND);
  });
});

/* ---------------------------------- the company's name, owner and pause (TAS-504) */

const OWNER_B = "3a4b5c6d-7e8f-4a0b-8c1d-2e3f4a5b6c7d";
const tenantWire = (extra: Record<string, unknown> = {}) => ({
  id: NORTHWIND,
  name: "Northwind",
  ownerId: ANNA,
  lifecycle: "ACTIVE",
  restrictions: [],
  createdAt: "2026-05-01T09:00:00Z",
  version: "4",
  ownerVersion: "1",
  ...extra,
});

function companyGateway(extra?: (sent: Sent) => Response | undefined) {
  return blueprintGateway((request) => {
    const answer = extra?.(request);
    if (answer) return answer;
    const path = request.url.replace(/^\/api\/v1/, "");
    const base = `/tenants/${NORTHWIND}`;
    if (path === base && request.method === "PATCH") return json(200, tenantWire({ name: (request.body as { name: string }).name, version: "5" }));
    if (path === base && request.method === "GET") return json(200, tenantWire());
    if (path === `${base}/pause` && request.method === "PUT") return json(200, tenantWire({ restrictions: ["OWNER_PAUSE"], version: "5" }));
    if (path === `${base}/pause` && request.method === "DELETE") return json(200, tenantWire({ version: "6" }));
    if (path === `${base}/ownership-transfer`) return json(200, tenantWire({ ownerId: OWNER_B, ownerVersion: "2", version: "5" }));
    if (path === `${base}/billing/subscription`) {
      return json(200, { tenantId: NORTHWIND, planVersionId: "plan-team", version: "2", currentPeriodId: "period-1", paidThrough: "2026-12-07T09:00:00Z", anchorDay: 7, renewalCancelled: false, autopayState: "CONSENTED" });
    }
    return undefined;
  });
}

describe("the company's name, owner and pause on the wire (TAS-504, api-contract-guard §1, §6 parity)", () => {
  it("today's build refuses all five without a request", async () => {
    const { fetch } = companyGateway();
    const api = new RestTaskaApi("/api/v1");
    for (const call of [
      () => api.renameTenant(NORTHWIND, "Northwind Traders", "4", KEY),
      () => api.pauseTenant(NORTHWIND, "4", KEY),
      () => api.resumeTenant(NORTHWIND, "4", KEY),
      () => api.transferTenantOwnership(NORTHWIND, OWNER_B, "4", KEY),
      () => api.getSubscription(NORTHWIND),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(TenancyUnavailableError);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("each command: the company session, the key, If-Match quoted, the bodies byte for byte, DELETE without one", async () => {
    const { sent } = companyGateway();
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await expect(api.renameTenant(NORTHWIND, "Northwind Traders", "4", KEY)).resolves.toMatchObject({ name: "Northwind Traders", version: "5" });
    await expect(api.pauseTenant(NORTHWIND, "5", KEY)).resolves.toMatchObject({ restrictions: ["OWNER_PAUSE"] });
    await expect(api.resumeTenant(NORTHWIND, "5", KEY)).resolves.toMatchObject({ restrictions: [], version: "6" });
    await expect(api.transferTenantOwnership(NORTHWIND, OWNER_B, "6", KEY)).resolves.toMatchObject({ ownerId: OWNER_B });

    const at = (method: string, path: string) => sent.find((request) => request.method === method && request.url === `/api/v1/tenants/${NORTHWIND}${path}`);
    const company = { Authorization: "Bearer t1-access" };
    const rename = at("PATCH", "");
    expect(rename?.headers).toMatchObject({ ...company, "Idempotency-Key": KEY, "If-Match": '"4"', "Content-Type": "application/json" });
    expect(JSON.stringify(rename?.body)).toBe('{"name":"Northwind Traders"}');
    const pause = at("PUT", "/pause");
    expect(pause?.headers).toMatchObject({ ...company, "Idempotency-Key": KEY, "If-Match": '"5"' });
    expect(JSON.stringify(pause?.body)).toBe('{"confirmed":true}');
    const resume = at("DELETE", "/pause");
    expect(resume?.headers).toMatchObject({ ...company, "Idempotency-Key": KEY, "If-Match": '"5"' });
    expect(resume?.body).toBeUndefined();
    expect(resume?.headers["Content-Type"]).toBeUndefined();
    const transfer = at("POST", "/ownership-transfer");
    expect(transfer?.headers).toMatchObject({ ...company, "Idempotency-Key": KEY, "If-Match": '"6"' });
    expect(JSON.stringify(transfer?.body)).toBe(`{"newOwnerUserId":"${OWNER_B}","confirmed":true}`);
    // None of them is an account-session request.
    expect(sent.filter((request) => request.url.includes(`/tenants/${NORTHWIND}`)).every((request) => request.headers.Authorization === "Bearer t1-access")).toBe(true);
  });

  it("the subscription: GET with the company session, read field by field — absent fields null, an unknown autopay state kept", async () => {
    let answer: Record<string, unknown> | null = null;
    const { sent } = companyGateway((request) =>
      answer !== null && request.url.endsWith("/billing/subscription") ? json(200, answer) : undefined,
    );
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await expect(api.getSubscription(NORTHWIND)).resolves.toEqual({
      tenantId: NORTHWIND,
      planVersionId: "plan-team",
      version: "2",
      paidThrough: "2026-12-07T09:00:00Z",
      autopayState: "CONSENTED",
      renewalCancelled: false,
      // TAS-512: the announced terms, absent here.
      scheduledPlanVersionId: null,
      scheduledEffectiveAt: null,
      // TAS-556: the terms in force and the announced ones, absent here.
      currentTerms: null,
      announcedTerms: null,
    });
    const read = sent.find((request) => request.url === `/api/v1/tenants/${NORTHWIND}/billing/subscription`);
    expect(read?.method).toBe("GET");
    expect(read?.headers).toMatchObject({ Authorization: "Bearer t1-access" });
    answer = { tenantId: NORTHWIND, planVersionId: "plan-free", version: "1", renewalCancelled: false, autopayState: "PAUSED_BY_BANK" };
    await expect(api.getSubscription(NORTHWIND)).resolves.toMatchObject({ paidThrough: null, autopayState: "PAUSED_BY_BANK" });
  });

  it("a refusal's facts are the mock's: code, reasons, violations and the request id; none closes the company", async () => {
    const answers = [
      problem(403, "READ_ONLY", { reasons: ["OWNER_PAUSE"] }),
      problem(400, "VALIDATION_FAILED", { violations: [{ field: "name", code: "INVALID", message: "name is invalid" }] }),
      problem(412, "VERSION_CONFLICT", {}),
      problem(403, "OWNER_REQUIRED", {}),
    ];
    companyGateway((request) => (request.method === "PATCH" ? (answers.shift() as Response) : undefined));
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    const send = () => api.renameTenant(NORTHWIND, "X", "4", KEY).catch((error: unknown) => error);
    const readOnly = await send();
    expect([refusalCode(readOnly), refusalReasons(readOnly), apiErrorFacts(readOnly).requestId]).toEqual(["READ_ONLY", ["OWNER_PAUSE"], "rid-READ_ONLY"]);
    expect(refusalViolations(await send()).map((item) => item.field)).toEqual(["name"]);
    expect(apiErrorFacts(await send())).toMatchObject({ status: 412, code: "VERSION_CONFLICT" });
    expect(refusalCode(await send())).toBe("OWNER_REQUIRED");
    expect(api.currentWorkspace()?.tenantId).toBe(NORTHWIND);
  });

  it("B2 on the wire: a project read refused for a pause marks the tab and keeps the session; /projects answering lifts it, /users/me does not", async () => {
    let paused = true;
    const { sent } = companyGateway((request) =>
      paused && request.url === "/api/v1/projects" ? problem(403, "CAPABILITY_DISABLED", { reasons: ["OWNER_PAUSE"] }) : undefined,
    );
    const { api } = companiesApi();
    const closed: unknown[] = [];
    const restricted: Array<{ restricted: boolean; reasons: readonly string[] }> = [];
    api.onWorkspaceClosed((event) => closed.push(event));
    api.onWorkspaceRestricted((event) => restricted.push(event));
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await expect(api.listProjects()).rejects.toMatchObject({ status: 403, code: "CAPABILITY_DISABLED" });
    expect(closed).toEqual([]);
    expect(restricted).toEqual([{ tenantId: NORTHWIND, restricted: true, reasons: ["OWNER_PAUSE"], requestId: "rid-CAPABILITY_DISABLED" }]);
    expect(sent.some((request) => request.method === "DELETE" && request.url.startsWith("/api/v1/auth/tenant-sessions/"))).toBe(false);
    await api.getCurrentUser();
    expect(restricted).toHaveLength(1);
    paused = false;
    await api.listProjects();
    expect(restricted.at(-1)).toMatchObject({ restricted: false });
  });
});

describe("a token for one company on the wire (TAS-509, api-contract-guard ruling 1 parity)", () => {
  const SECRET = "tsk_pat_" + "Q".repeat(43);
  const input = { name: "CI runner", scopes: ["read", "write"] as ["read", "write"], expiresInDays: 30 };
  const created = (tenantId: string | undefined) =>
    json(201, {
      metadata: { id: "8f0e1d2c-3b4a-4596-8a7b-6c5d4e3f2a1b", ...(tenantId ? { tenantId } : {}), name: "CI runner", scopes: ["read", "write"], createdAt: "2026-11-20T10:00:00Z", expiresAt: "2026-12-20T10:00:00Z", revoked: false },
      secret: SECRET,
    });
  const tokenRoute = (request: Sent) => request.url === "/api/v1/account/tenant-tokens";

  it("today's build refuses it without a request", async () => {
    const { fetch } = blueprintGateway();
    await expect(new RestTaskaApi("/api/v1").createTenantAccessToken(NORTHWIND, input, KEY)).rejects.toBeInstanceOf(TenancyUnavailableError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("POST /account/tenant-tokens with the company session, the key, and the body byte for byte; the answer narrowed", async () => {
    const { sent } = blueprintGateway((request) => (tokenRoute(request) ? created(NORTHWIND) : undefined));
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await expect(api.createTenantAccessToken(NORTHWIND, input, KEY)).resolves.toEqual({
      token: {
        id: "8f0e1d2c-3b4a-4596-8a7b-6c5d4e3f2a1b",
        name: "CI runner",
        tokenPrefix: "",
        scopes: ["read", "write"],
        createdAt: "2026-11-20T10:00:00Z",
        expiresAt: "2026-12-20T10:00:00Z",
        lastUsedAt: null,
        tenantId: NORTHWIND,
      },
      secret: SECRET,
    });
    const post = sent.find(tokenRoute);
    expect(post?.method).toBe("POST");
    expect(post?.headers).toMatchObject({ Authorization: "Bearer t1-access", "Idempotency-Key": KEY, "Content-Type": "application/json" });
    expect(JSON.stringify(post?.body)).toBe(`{"tenantId":"${NORTHWIND}","name":"CI runner","scopes":["read","write"],"expiresInDays":30}`);
  });

  it("a tab not holding that company sends nothing; a 401 renews and sends the same key and bytes again", async () => {
    let refused = 0;
    const { sent } = blueprintGateway((request) => {
      if (tokenRoute(request) && request.headers.Authorization === "Bearer t1-access") {
        refused += 1;
        return problem(401, "AUTHENTICATION_REQUIRED");
      }
      if (request.url.endsWith("/auth/web-sessions/refresh") && (request.body as { refreshToken: string }).refreshToken.startsWith("t1")) {
        return json(200, accessSession("ts-1", "t1b", NORTHWIND));
      }
      return tokenRoute(request) ? created(NORTHWIND) : undefined;
    });
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await expect(api.createTenantAccessToken(NORTHWIND, input, KEY)).rejects.toBeInstanceOf(WorkspaceClosedError);
    await api.enterCompany(NORTHWIND);
    await expect(api.createTenantAccessToken(GLOBEX, input, KEY)).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(sent.filter(tokenRoute)).toHaveLength(0);
    await expect(api.createTenantAccessToken(NORTHWIND, input, KEY)).resolves.toMatchObject({ secret: SECRET });
    const posts = sent.filter(tokenRoute);
    expect(refused).toBe(1);
    expect(posts.map((request) => request.headers.Authorization)).toEqual(["Bearer t1-access", "Bearer t1b-access"]);
    expect(posts.map((request) => request.headers["Idempotency-Key"])).toEqual([KEY, KEY]);
    expect(JSON.stringify(posts[1].body)).toBe(JSON.stringify(posts[0].body));
  });

  it("an answer naming another company, or none, is ForeignCompanyAnswerError with nothing of it", async () => {
    let named: string | undefined = GLOBEX;
    blueprintGateway((request) => (tokenRoute(request) ? created(named) : undefined));
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    for (const tenantId of [GLOBEX, undefined]) {
      named = tenantId;
      const error = await api.createTenantAccessToken(NORTHWIND, input, KEY).catch((failure: unknown) => failure);
      expect(error).toBeInstanceOf(ForeignCompanyAnswerError);
      expect(JSON.stringify(error)).not.toContain(SECRET);
    }
    expect(api.currentWorkspace()?.tenantId).toBe(NORTHWIND);
  });

  it("CAPABILITY_DISABLED, QUOTA_EXCEEDED and a 429 reject only; MEMBERSHIP_INACTIVE closes the company", async () => {
    const answers = [
      problem(403, "CAPABILITY_DISABLED"),
      problem(422, "QUOTA_EXCEEDED"),
      json(429, { type: "about:blank", title: "rate", status: 429, code: "RATE_LIMITED", requestId: "rid-429", reasons: [] }, {
        "Content-Type": "application/problem+json",
        "Retry-After": "120",
      }),
      problem(403, "MEMBERSHIP_INACTIVE"),
    ];
    blueprintGateway((request) => (tokenRoute(request) ? (answers.shift() as Response) : undefined));
    const { api } = companiesApi();
    const closed: unknown[] = [];
    api.onWorkspaceClosed((event) => closed.push(event));
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    const send = () => api.createTenantAccessToken(NORTHWIND, input, KEY).catch((error: unknown) => error);
    expect(refusalCode(await send())).toBe("CAPABILITY_DISABLED");
    expect(refusalCode(await send())).toBe("QUOTA_EXCEEDED");
    const limited = await send();
    expect([refusalCode(limited), refusalRetryAfter(limited), apiErrorFacts(limited).requestId]).toEqual(["RATE_LIMITED", 120, "rid-429"]);
    expect(api.currentWorkspace()?.tenantId).toBe(NORTHWIND);
    expect(await send()).toBeInstanceOf(WorkspaceClosedError);
    expect(api.currentWorkspace()).toBeNull();
    expect(closed).toMatchObject([{ reason: "MEMBERSHIP_INACTIVE", tenantId: NORTHWIND }]);
  });

  it("the lists read the company each row names, and DELETE names it as ?tenantId= only when the row has one (TAS-556)", async () => {
    const { sent } = blueprintGateway((request) => {
      if (request.url === "/api/v1/users/me/connected-apps") {
        return json(200, { available: true, items: [{ appId: "4c7dd987-4192-4b58-a16c-55bb07c01a28", name: "Claude", host: "claude.ai", scopes: ["read"], connectedAt: "2026-11-01T10:00:00Z", lastUsedAt: "2026-11-02T10:00:00Z", expiresAt: "2026-12-01T10:00:00Z", tenantId: GLOBEX }] });
      }
      if (request.method === "DELETE" && request.url.startsWith("/api/v1/users/me/connected-apps/")) return new Response(null, { status: 204 });
      return undefined;
    });
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    expect((await api.listConnectedApps()).items.map((item) => item.tenantId)).toEqual([GLOBEX]);
    await api.revokeConnectedApp("4c7dd987-4192-4b58-a16c-55bb07c01a28", GLOBEX);
    await api.revokeConnectedApp("4c7dd987-4192-4b58-a16c-55bb07c01a28", null);
    const revokes = sent.filter((request) => request.method === "DELETE" && request.url.includes("/connected-apps/"));
    expect(revokes.map((request) => request.url)).toEqual([
      `/api/v1/users/me/connected-apps/4c7dd987-4192-4b58-a16c-55bb07c01a28?tenantId=${GLOBEX}`,
      "/api/v1/users/me/connected-apps/4c7dd987-4192-4b58-a16c-55bb07c01a28",
    ]);
  });
});

describe("the notification choices in the companies build (TAS-556, TAS-325)", () => {
  it("PATCH carries inAppEnabled — the one field only this build sends — and the read's availability comes back", async () => {
    const prefs = { emailEnabled: true, telegramEnabled: false, email: "anna@example.com", telegramAvailable: true, telegramStatus: "NOT_CONNECTED" };
    const { sent } = blueprintGateway((request) =>
      request.url === "/api/v1/users/me/notification-preferences" ? json(200, { ...prefs, inAppEnabled: false, inAppAvailable: true, emailAvailable: false }) : undefined,
    );
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await expect(api.updateNotificationPreferences({ inAppEnabled: false, emailEnabled: true })).resolves.toMatchObject({
      inAppEnabled: false,
      inAppAvailable: true,
      emailAvailable: false,
      telegramNotificationsAvailable: null,
    });
    const patch = sent.find((request) => request.method === "PATCH" && request.url === "/api/v1/users/me/notification-preferences");
    expect(patch?.body).toEqual({ inAppEnabled: false, emailEnabled: true });
  });
});

describe("an app's connection approved for one company on the wire (TAS-544, api-contract-guard ruling 1 parity)", () => {
  const ORIGIN = "https://oauth.example";
  const STATE = "Kx7~state";
  const GRANT = "3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d";
  const input = { authorizationRequestId: STATE };
  const consentRoute = (request: Sent) => request.url === "/api/v1/auth/tenant-oauth-consents";
  const approved = (overrides: Record<string, unknown> = {}) =>
    json(201, { grantId: GRANT, redirectPath: `/consent?state=Kx7%7Estate&tenant_grant=${GRANT}`, tenantId: NORTHWIND, ...overrides }, { "X-Request-Id": "rid-201" });

  beforeEach(() => vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", ORIGIN));
  afterEach(() => vi.unstubAllEnvs());

  it("today's build refuses it without a request", async () => {
    const { fetch } = blueprintGateway();
    await expect(new RestTaskaApi("/api/v1").approveTenantOAuthGrant(NORTHWIND, input, KEY)).rejects.toBeInstanceOf(TenancyUnavailableError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("POST /auth/tenant-oauth-consents with the company session, the key and the body byte for byte; the checked answer", async () => {
    const { sent } = blueprintGateway((request) => (consentRoute(request) ? approved() : undefined));
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await expect(api.approveTenantOAuthGrant(NORTHWIND, input, KEY)).resolves.toEqual({
      grantId: GRANT,
      tenantId: NORTHWIND,
      redirectPath: `/consent?state=Kx7%7Estate&tenant_grant=${GRANT}`,
    });
    const post = sent.find(consentRoute);
    expect(post?.method).toBe("POST");
    expect(post?.headers).toMatchObject({ Authorization: "Bearer t1-access", "Idempotency-Key": KEY, "Content-Type": "application/json" });
    expect(JSON.stringify(post?.body)).toBe(
      `{"tenantId":"${NORTHWIND}","authorizationRequestId":"${STATE}"}`,
    );
  });

  it("a 201 that fails the check rejects MismatchedApprovalError carrying its X-Request-Id", async () => {
    blueprintGateway((request) => (consentRoute(request) ? approved({ tenantId: GLOBEX }) : undefined));
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    const error = await api.approveTenantOAuthGrant(NORTHWIND, input, KEY).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(MismatchedApprovalError);
    expect(apiErrorFacts(error).requestId).toBe("rid-201");
  });

  it("reads the Problem's code and details.disabledFlags; today's undeployed route is a plain 404", async () => {
    const answers = [
      problem(403, "CAPABILITY_DISABLED", { details: { disabledFlags: "MCP,FREE_MCP" } }),
      problem(409, "INVALID_STATE"),
      json(404, { code: "NOT_FOUND", message: "No static resource api/v1/auth/tenant-oauth-consents" }, { "X-Request-Id": "rid-404" }),
    ];
    blueprintGateway((request) => (consentRoute(request) ? (answers.shift() as Response) : undefined));
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    const send = () => api.approveTenantOAuthGrant(NORTHWIND, input, KEY).catch((error: unknown) => error);
    const disabled = await send();
    expect([refusalCode(disabled), apiErrorFacts(disabled).details]).toEqual(["CAPABILITY_DISABLED", { disabledFlags: "MCP,FREE_MCP" }]);
    expect(refusalCode(await send())).toBe("INVALID_STATE");
    expect(apiErrorFacts(await send())).toMatchObject({ status: 404, requestId: "rid-404" });
    expect(api.currentWorkspace()?.tenantId).toBe(NORTHWIND);
  });
});

/* ------------------------------------ accepting a company invitation (TAS-503) */

const JOIN_TOKEN = "mock-join-kai-00000000000000000000000000000";
// develop `13e240d2` (TAS-564 B3, B4, B8): the server's mask, `acceptanceOpen`, and the granted projects' names.
const previewWire = {
  tenantName: "Northwind",
  invitedEmailMasked: "k***@example.com",
  expiresAt: "2026-11-27T14:32:00Z",
  requiresAccount: false,
  acceptanceOpen: true,
  // develop `38459ba2` (TAS-567): why acceptance is closed; empty while it is open.
  acceptanceBlockedReasons: [],
};
const acceptanceWire = {
  membership: { id: "m-9", tenantId: NORTHWIND, userId: MEMBER, role: "MEMBER", state: "ACTIVE", isOwner: false, email: "kai@example.com", version: "1" },
  grantedProjects: [{ projectId: PROJECT_ID, projectName: "Website", role: "MEMBER" }, { projectId: "p-2", role: "OWNERISH" }, { projectId: "p-3" }],
  skippedProjects: [{ projectId: "p-4", reason: "PROJECT_REMOVED" }, { projectId: "p-5", reason: "SOMETHING_NEW" }],
};

function invitationGateway(extra?: (sent: Sent) => Response | undefined) {
  return blueprintGateway((request) => {
    const answer = extra?.(request);
    if (answer) return answer;
    if (request.url === "/api/v1/tenant-invitations/preview") return json(200, previewWire);
    if (request.url === "/api/v1/tenant-invitations/accept") return json(200, acceptanceWire);
    return undefined;
  });
}

describe("accepting a company invitation on the wire (TAS-503, api-contract-guard Q4, Q5, Q7 parity)", () => {
  it("today's build refuses both without a request and keeps no new storage key", async () => {
    const { fetch } = invitationGateway();
    const api = new RestTaskaApi("/api/v1");
    const local = Object.keys(window.localStorage).sort();
    const session = Object.keys(window.sessionStorage).sort();
    await expect(api.previewTenantInvitation(JOIN_TOKEN)).rejects.toBeInstanceOf(TenancyUnavailableError);
    await expect(api.acceptTenantInvitation({ kind: "existing", token: JOIN_TOKEN }, KEY)).rejects.toBeInstanceOf(TenancyUnavailableError);
    expect(fetch).not.toHaveBeenCalled();
    expect(Object.keys(window.localStorage).sort()).toEqual(local);
    expect(Object.keys(window.sessionStorage).sort()).toEqual(session);
  });

  it("the preview: POST {token}, a fresh UUID key each send, and no Authorization — signed in and inside a company", async () => {
    const { sent } = invitationGateway();
    const { api } = companiesApi();
    await expect(api.previewTenantInvitation(JOIN_TOKEN)).resolves.toEqual(previewWire);
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await api.previewTenantInvitation(JOIN_TOKEN);
    const previews = sent.filter((request) => request.url === "/api/v1/tenant-invitations/preview");
    expect(previews).toHaveLength(2);
    for (const request of previews) {
      expect(request.method).toBe("POST");
      expect(request.headers.Authorization).toBeUndefined();
      expect(request.headers["Idempotency-Key"]).toMatch(UUID);
      expect(request.body).toEqual({ token: JOIN_TOKEN });
    }
    expect(previews[0].headers["Idempotency-Key"]).not.toBe(previews[1].headers["Idempotency-Key"]);
  });

  it("an existing identity's accept goes with WEB_GLOBAL from a tab holding a company session, the caller's key, the body exactly {token}", async () => {
    const { sent } = invitationGateway();
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await api.acceptTenantInvitation({ kind: "existing", token: JOIN_TOKEN }, KEY);
    const accept = sent.find((request) => request.url === "/api/v1/tenant-invitations/accept");
    expect(accept?.headers).toMatchObject({ Authorization: "Bearer g0-access", "Idempotency-Key": KEY, "Content-Type": "application/json" });
    expect(JSON.stringify(accept?.body)).toBe(`{"token":"${JOIN_TOKEN}"}`);
  });

  it("a new identity's accept goes with no credential — a foreign session is neither sent nor touched — and the four fields exactly", async () => {
    const { sent } = invitationGateway();
    const { api, local } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    const record = local.getItem(WEB_SESSION_KEY);
    await api.acceptTenantInvitation({ kind: "new", token: JOIN_TOKEN, displayName: "  Kai Lindqvist ", password: " spaces kept  " }, KEY);
    const accept = sent.find((request) => request.url === "/api/v1/tenant-invitations/accept");
    expect(accept?.headers.Authorization).toBeUndefined();
    expect(accept?.headers["Idempotency-Key"]).toBe(KEY);
    expect(JSON.stringify(accept?.body)).toBe(
      `{"token":"${JOIN_TOKEN}","displayName":"Kai Lindqvist","password":" spaces kept  ","termsAccepted":true}`,
    );
    expect(local.getItem(WEB_SESSION_KEY)).toBe(record);
    expect(api.hasSession()).toBe(true);
  });

  it("a 401 on the preview or on a new identity's accept is that request's refusal: no refresh, no onSessionExpired", async () => {
    const { sent } = invitationGateway((request) =>
      request.url.startsWith("/api/v1/tenant-invitations/") ? problem(401, "AUTHENTICATION_REQUIRED") : undefined,
    );
    const { api } = companiesApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);
    await api.signIn({ email: "anna@example.com", password: "x" });
    expect(apiErrorFacts(await api.previewTenantInvitation(JOIN_TOKEN).catch((error: unknown) => error)).status).toBe(401);
    const refused = await api
      .acceptTenantInvitation({ kind: "new", token: JOIN_TOKEN, displayName: "Kai", password: "a long enough password" }, KEY)
      .catch((error: unknown) => error);
    expect(apiErrorFacts(refused)).toMatchObject({ status: 401, code: "AUTHENTICATION_REQUIRED", requestId: "rid-AUTHENTICATION_REQUIRED" });
    expect(sent.some((request) => request.url === "/api/v1/auth/web-sessions/refresh")).toBe(false);
    expect(expired).not.toHaveBeenCalled();
    expect(api.hasSession()).toBe(true);
  });

  it("a 401 on an existing identity's accept rotates the account once and sends the same key and body again", async () => {
    let refusals = 1;
    const { sent } = invitationGateway((request) => {
      if (request.url !== "/api/v1/tenant-invitations/accept" || refusals === 0) return undefined;
      refusals -= 1;
      return problem(401, "AUTHENTICATION_REQUIRED");
    });
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await expect(api.acceptTenantInvitation({ kind: "existing", token: JOIN_TOKEN }, KEY)).resolves.toMatchObject({ membership: { tenantId: NORTHWIND } });
    const accepts = sent.filter((request) => request.url === "/api/v1/tenant-invitations/accept");
    expect(accepts.map((request) => [request.headers.Authorization, request.headers["Idempotency-Key"], JSON.stringify(request.body)])).toEqual([
      ["Bearer g0-access", KEY, `{"token":"${JOIN_TOKEN}"}`],
      ["Bearer g1-access", KEY, `{"token":"${JOIN_TOKEN}"}`],
    ]);
    expect(sent.filter((request) => request.url === "/api/v1/auth/web-sessions/refresh")).toHaveLength(1);
  });

  it("only a 200 is an answer: a non-boolean requiresAccount is unusable, a 202 is not confirmed — no client words, the answer's request id", async () => {
    invitationGateway((request) => {
      if (request.url === "/api/v1/tenant-invitations/preview") {
        return json(200, { ...previewWire, requiresAccount: "false" }, { "X-Request-Id": "rid-unusable" });
      }
      if (request.url === "/api/v1/tenant-invitations/accept") return json(202, acceptanceWire, { "X-Request-Id": "rid-202" });
      return undefined;
    });
    const { api } = companiesApi();
    const unusable = await api.previewTenantInvitation(JOIN_TOKEN).catch((error: unknown) => error);
    expect(unusable).toBeInstanceOf(UnusableInvitationAnswerError);
    const unconfirmed = await api
      .acceptTenantInvitation({ kind: "new", token: JOIN_TOKEN, displayName: "Kai", password: "a long enough password" }, KEY)
      .catch((error: unknown) => error);
    expect(unconfirmed).toBeInstanceOf(UnconfirmedInvitationAnswerError);
    // api-contract-guard N1: the id of the answer that was not one, and nothing else.
    expect(apiErrorFacts(unusable)).toEqual({ message: null, requestId: "rid-unusable", status: null, code: null, details: null });
    expect(apiErrorFacts(unconfirmed)).toEqual({ message: null, requestId: "rid-202", status: null, code: null, details: null });
  });

  it("narrows the acceptance as the mock's does: unknown roles and reasons kept, a row without a role left out, a missing list null", async () => {
    let wire: unknown = acceptanceWire;
    invitationGateway((request) => (request.url === "/api/v1/tenant-invitations/accept" ? json(200, wire) : undefined));
    const { api } = companiesApi();
    const accept = () => api.acceptTenantInvitation({ kind: "new", token: JOIN_TOKEN, displayName: "Kai", password: "a long enough password" }, KEY);
    const answer = await accept();
    expect(answer).toEqual(toTenantInvitationAcceptance(acceptanceWire));
    expect(answer.grantedProjects).toEqual([
      { projectId: PROJECT_ID, projectName: "Website", role: "MEMBER" },
      { projectId: "p-2", projectName: null, role: "OWNERISH" },
    ]);
    expect(answer.skippedProjects?.map((skip) => skip.reason)).toEqual(["PROJECT_REMOVED", "SOMETHING_NEW"]);
    wire = { membership: acceptanceWire.membership };
    await expect(accept()).resolves.toMatchObject({ grantedProjects: null, skippedProjects: null });
  });

  it("a refusal's facts are the mock's: status, code, reasons and the request id", async () => {
    const answers = [problem(422, "INVITATION_EXPIRED"), problem(403, "READ_ONLY", { reasons: ["OWNER_PAUSE"] }), problem(429, "RATE_LIMITED")];
    invitationGateway((request) => {
      if (request.url !== "/api/v1/tenant-invitations/accept") return undefined;
      const answer = answers.shift() as Response;
      if (answers.length === 0) answer.headers.set("Retry-After", "7");
      return answer;
    });
    const { api } = companiesApi();
    const send = () =>
      api.acceptTenantInvitation({ kind: "new", token: JOIN_TOKEN, displayName: "Kai", password: "a long enough password" }, KEY).catch((error: unknown) => error);
    expect(apiErrorFacts(await send())).toMatchObject({ status: 422, code: "INVITATION_EXPIRED", requestId: "rid-INVITATION_EXPIRED" });
    const readOnly = await send();
    expect([refusalCode(readOnly), refusalReasons(readOnly)]).toEqual(["READ_ONLY", ["OWNER_PAUSE"]]);
    expect(refusalRetryAfter(await send())).toBe(7);
  });
});

/* -------------------------------------------------- TAS-510: a GLOBAL_ADMIN's code */

const CHALLENGE = {
  challengeId: "8f0e2a4c-1b3d-4e5f-8a7b-9c0d1e2f3a4b",
  purpose: "ADMIN_LOGIN",
  expiresAt: "2026-12-10T10:10:00Z",
  delivery: "EMAIL",
  maskedDestination: "m•••@example.com",
  retryAfterSeconds: 60,
  resendsRemaining: 3,
};
const VERIFY = `/api/v1/auth/mfa/challenges/${CHALLENGE.challengeId}/verify`;
const RESEND = `/api/v1/auth/mfa/challenges/${CHALLENGE.challengeId}/resend`;

/** The blueprint's gateway, with Mark's password answered by a challenge, and `verify` and `resend` by the test. */
function mfaGateway(answers: { verify?: () => Response | Promise<Response>; resend?: () => Response | Promise<Response> } = {}) {
  return blueprintGateway((request) => {
    if (request.url === "/api/v1/auth/web-sessions" && (request.body as { email: string }).email === "mark@example.com") {
      return json(200, CHALLENGE);
    }
    if (request.url === VERIFY) return answers.verify ? answers.verify() : json(200, { ...accessSession("account-session", "g0"), mfaVerified: true });
    if (request.url === RESEND) return answers.resend ? answers.resend() : json(200, { ...CHALLENGE, retryAfterSeconds: 60 });
    return undefined;
  });
}

describe("a GLOBAL_ADMIN's emailed code over the blueprint's routes (TAS-510)", () => {
  it("answers the password with the narrowed challenge and stores nothing", async () => {
    mfaGateway();
    const { api, local, session } = companiesApi();
    await expect(api.signIn({ email: "mark@example.com", password: "x" })).resolves.toEqual({ status: "ADMIN_MFA_REQUIRED", challenge: CHALLENGE });
    expect(local.length).toBe(0);
    expect(session.length).toBe(0);
    expect(api.hasSession()).toBe(false);
  });

  it("verifies with the code in the body, a canonical key and no credential, and opens the account session", async () => {
    const { sent } = mfaGateway();
    const { api, local } = companiesApi();
    await api.signIn({ email: "mark@example.com", password: "x" });
    await expect(api.verifyAdminMfa(CHALLENGE.challengeId, "12345678")).resolves.toEqual({ status: "SIGNED_IN", userId: ANNA });
    const verify = sent.find((request) => request.url === VERIFY);
    expect(verify).toMatchObject({ method: "POST", body: { code: "12345678" } });
    expect(verify?.headers["Idempotency-Key"]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(verify?.headers.Authorization).toBeUndefined();
    expect(local.getItem(WEB_SESSION_KEY)).not.toBeNull();
    expect(api.hasSession()).toBe(true);
  });

  it("resends with no body, a canonical key and no credential, and answers the narrowed challenge", async () => {
    const { sent } = mfaGateway();
    const { api } = companiesApi();
    await expect(api.resendAdminMfa(CHALLENGE.challengeId)).resolves.toEqual(CHALLENGE);
    const resend = sent.find((request) => request.url === RESEND);
    expect(resend).toMatchObject({ method: "POST", body: undefined });
    expect(resend?.headers["Idempotency-Key"]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(resend?.headers.Authorization).toBeUndefined();
  });

  it("never renews or expires anything on a 401 of the three routes", async () => {
    const { sent } = mfaGateway({ verify: () => problem(401, "INVALID_MFA_CHALLENGE"), resend: () => problem(401, "INVALID_MFA_CHALLENGE") });
    const { api } = companiesApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);
    await expect(api.verifyAdminMfa(CHALLENGE.challengeId, "12345678")).rejects.toMatchObject({ status: 401 });
    await expect(api.resendAdminMfa(CHALLENGE.challengeId)).rejects.toMatchObject({ status: 401 });
    expect(sent.some((request) => request.url.endsWith("/refresh"))).toBe(false);
    expect(expired).not.toHaveBeenCalled();
  });

  it("sends the same code after a lost answer with the same key, a changed code with a new one (B-1)", async () => {
    let lose = true;
    const { sent } = mfaGateway({
      verify: () => (lose ? Promise.reject(new TypeError("Failed to fetch")) : problem(401, "INVALID_MFA_CHALLENGE")),
    });
    const { api } = companiesApi();
    await expect(api.verifyAdminMfa(CHALLENGE.challengeId, "12345678")).rejects.toBeInstanceOf(TypeError);
    lose = false;
    await api.verifyAdminMfa(CHALLENGE.challengeId, "12345678").catch(() => undefined);
    await api.verifyAdminMfa(CHALLENGE.challengeId, "87654321").catch(() => undefined);
    const keys = sent.filter((request) => request.url === VERIFY).map((request) => request.headers["Idempotency-Key"]);
    expect(keys).toHaveLength(3);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });
});

describe("signing out ends the account session on the gateway (TAS-592, DESIGN.md §4.59 R1–R2)", () => {
  it("sends one DELETE /auth/web-sessions/current with the account's bearer, a canonical key and the bound's signal — from inside a company too", async () => {
    const { sent } = blueprintGateway();
    const { api, local, session } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await expect(api.logout()).resolves.toEqual({ unconfirmed: null });
    const ends = sent.filter((request) => request.method === "DELETE");
    expect(paths(ends)).toEqual(["DELETE /api/v1/auth/web-sessions/current"]);
    expect(ends[0].headers.Authorization).toBe("Bearer g0-access");
    expect(ends[0].headers["Idempotency-Key"]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(ends[0].body).toBeUndefined();
    expect(ends[0].signal).toBeInstanceOf(AbortSignal);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(session.getItem(TAB_KEY)).toBeNull();
  });

  it("a 503 is unconfirmed with the gateway's request id, and the browser is signed out all the same", async () => {
    blueprintGateway((request) =>
      request.url === "/api/v1/auth/web-sessions/current"
        ? new Response(JSON.stringify({ code: "SERVICE_UNAVAILABLE", message: "down" }), {
            status: 503,
            headers: { "Content-Type": "application/json", "X-Request-Id": "rid-503" },
          })
        : undefined,
    );
    const { api, local } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await expect(api.logout()).resolves.toEqual({ unconfirmed: { requestId: "rid-503" } });
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(api.hasSession()).toBe(false);
  });

  it("a 401 rotates the account once and sends the same key again", async () => {
    let ends = 0;
    const { sent } = blueprintGateway((request) => {
      if (request.url !== "/api/v1/auth/web-sessions/current") return undefined;
      ends += 1;
      return ends === 1 ? json(401, { code: "AUTHENTICATION_REQUIRED", message: "expired" }) : new Response(null, { status: 204 });
    });
    const { api } = companiesApi();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await expect(api.logout()).resolves.toEqual({ unconfirmed: null });
    const tail = sent.slice(-3);
    expect(paths(tail)).toEqual([
      "DELETE /api/v1/auth/web-sessions/current",
      "POST /api/v1/auth/web-sessions/refresh",
      "DELETE /api/v1/auth/web-sessions/current",
    ]);
    expect([tail[0].headers.Authorization, tail[2].headers.Authorization]).toEqual(["Bearer g0-access", "Bearer g1-access"]);
    expect(tail[2].headers["Idempotency-Key"]).toBe(tail[0].headers["Idempotency-Key"]);
  });
});

describe("Ladzu Admin's account-only web session (TAS-510, DESIGN.md §5.8 R8)", () => {
  const ADMIN = { accountKey: "taska.admin.webSession", refreshLock: "taska.admin.webSessionRefresh", companies: false } as const;
  function adminApi(local = new MemoryStorage(), session = new MemoryStorage()) {
    const api = new RestTaskaApi("/api/v1", { tenancy: false, webSession: ADMIN, local, session, locks: createLocalLockManager(), events: null });
    return { api, local, session };
  }

  it("signs in on the web-session routes, under its own record only, and offers no companies", async () => {
    const { sent } = mfaGateway();
    const { api, local, session } = adminApi();
    local.setItem(WEB_SESSION_KEY, "product-account");
    local.setItem("taska.lastCompany", "product-company");
    local.setItem("taska.accessToken", "product-access");
    expect(api.getTenancy()).toEqual({ companies: false, providerSignIn: false, accessTokenCreate: false, adminConsole: true });
    await expect(api.signIn({ email: "mark@example.com", password: "x" })).resolves.toMatchObject({ status: "ADMIN_MFA_REQUIRED" });
    await api.verifyAdminMfa(CHALLENGE.challengeId, "12345678");
    await api.getCurrentUser();
    expect(paths(sent)).toEqual(["POST /api/v1/auth/web-sessions", `POST ${VERIFY}`, "GET /api/v1/users/me"]);
    expect(sent.at(-1)?.headers.Authorization).toBe("Bearer g0-access");
    expect(local.getItem("taska.admin.webSession")).not.toBeNull();
    expect(local.getItem(WEB_SESSION_KEY)).toBe("product-account");
    expect(local.getItem("taska.lastCompany")).toBe("product-company");
    expect(local.getItem("taska.accessToken")).toBe("product-access");
    expect(session.getItem(TAB_KEY)).toBeNull();

    await expect(api.logout()).resolves.toEqual({ unconfirmed: null });
    expect(local.getItem("taska.admin.webSession")).toBeNull();
    expect(local.getItem(WEB_SESSION_KEY)).toBe("product-account");
    expect(local.getItem("taska.lastCompany")).toBe("product-company");
    // TAS-592 (§4.59 R3): the administrator's session is ended on the server, with its own bearer.
    expect(paths(sent).at(-1)).toBe("DELETE /api/v1/auth/web-sessions/current");
    expect(sent.at(-1)?.headers.Authorization).toBe("Bearer g0-access");
  });

  it("refuses today's session routes and the companies without a request", async () => {
    const { fetch } = mfaGateway();
    const { api } = adminApi();
    for (const call of [
      () => api.login({ email: "mark@example.com", password: "x" }),
      () => api.refresh(),
      () => api.listTenants(),
      () => api.enterCompany(NORTHWIND),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(TenancyUnavailableError);
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});

/* -------------------------------------------- TAS-592: the platform scope and the global account */

describe("Ladzu Admin names the platform scope on the six AdminReadScope routes (TAS-592, DESIGN.md §4.59 R12)", () => {
  const ADMIN = { accountKey: "taska.admin.webSession", refreshLock: "taska.admin.webSessionRefresh", companies: false } as const;
  const EVENT = "5f0e2a4c-1b3d-4e5f-8a7b-9c0d1e2f3a4b";
  const webSessionAdmin = async () => {
    const api = new RestTaskaApi("/api/v1", { tenancy: false, webSession: ADMIN, local: new MemoryStorage(), session: new MemoryStorage(), locks: createLocalLockManager(), events: null });
    await api.signIn({ email: "mark@example.com", password: "x" });
    await api.verifyAdminMfa(CHALLENGE.challengeId, "12345678");
    return api;
  };
  const classicAdmin = () => {
    window.localStorage.setItem("taska.admin.accessToken", "admin-access");
    return new RestTaskaApi("/api/v1", { tenancy: false, tokenKeys: { access: "taska.admin.accessToken", refresh: "taska.admin.refreshToken" } });
  };
  /** An empty but well-formed answer for each route, so every call resolves. */
  const answers = (request: Sent) => {
    if (request.url.startsWith("/api/v1/readonly/audit-entries")) return json(200, { entries: [], pagination: { page: 0, size: 20, totalElements: 0, totalPages: 0 } });
    if (request.url === "/api/v1/readonly/catalog") return json(200, { services: [] });
    if (request.url === "/api/v1/readonly/outbox/problematic-summary") return json(200, { events: [], counts: [] });
    if (request.url.startsWith("/api/v1/readonly/auth/users/")) return json(200, { data: { id: "u-1" } });
    if (request.url.startsWith("/api/v1/readonly/auth/users")) return json(200, { data: [], pagination: { page: 0, size: 20, totalElements: 0, totalPages: 0 } });
    if (request.url.endsWith("/retry")) return json(200, { eventId: EVENT, status: "NEW", attempts: 0 });
    return undefined;
  };
  const routes: [string, (api: RestTaskaApi) => Promise<unknown>, RegExp][] = [
    ["getAdminCatalog", (api) => api.getAdminCatalog(), /^GET \/api\/v1\/readonly\/catalog$/],
    ["listAdminRows", (api) => api.listAdminRows({ service: "auth", table: "users" }), /^GET \/api\/v1\/readonly\/auth\/users(\?|$)/],
    ["getAdminRow", (api) => api.getAdminRow({ service: "auth", table: "users", id: "u-1" }), /^GET \/api\/v1\/readonly\/auth\/users\/u-1$/],
    ["listAuditEntries", (api) => api.listAuditEntries({}), /^GET \/api\/v1\/readonly\/audit-entries(\?|$)/],
    ["getProblematicOutboxSummary", (api) => api.getProblematicOutboxSummary(), /^GET \/api\/v1\/readonly\/outbox\/problematic-summary$/],
    ["retryOutboxEvent", (api) => api.retryOutboxEvent("auth", EVENT, "Kafka is back"), new RegExp(`^POST /api/v1/admin/outbox/auth/${EVENT}/retry$`)],
  ];

  it.each(routes)("%s: X-Admin-Scope PLATFORM on the web session, with its bearer", async (_name, call, route) => {
    const { sent } = blueprintGateway((request) => {
      if (request.url === "/api/v1/auth/web-sessions") return json(200, CHALLENGE);
      if (request.url === VERIFY) return json(200, { ...accessSession("account-session", "g0"), mfaVerified: true });
      return answers(request);
    });
    const api = await webSessionAdmin();
    await call(api);
    const request = sent.at(-1);
    expect(`${request?.method} ${request?.url}`).toMatch(route);
    expect(request?.headers["X-Admin-Scope"]).toBe("PLATFORM");
    expect(request?.headers.Authorization).toBe("Bearer g0-access");
  });

  it("sends no X-Admin-Scope anywhere else on the web session: the profile, a product read, the global account", async () => {
    const SOFIA = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
    const { sent } = blueprintGateway((request) => {
      if (request.url === "/api/v1/auth/web-sessions") return json(200, CHALLENGE);
      if (request.url === VERIFY) return json(200, { ...accessSession("account-session", "g0"), mfaVerified: true });
      if (request.url === `/api/v1/admin/accounts/${SOFIA}`) return json(200, { userId: SOFIA, role: "USER", state: "ACTIVE", version: "1" });
      if (request.url === `/api/v1/admin/accounts/${SOFIA}/actions`) return json(200, { userId: SOFIA, role: "USER", state: "BLOCKED", version: "2" });
      return answers(request);
    });
    const api = await webSessionAdmin();
    await api.getCurrentUser();
    await api.listProjects().catch(() => undefined);
    await api.blockUser(SOFIA, "Left");
    const others = sent.filter((request) => !/\/readonly\/|\/admin\/outbox\//.test(request.url));
    expect(others.map((request) => `${request.method} ${request.url}`)).toEqual(
      expect.arrayContaining([
        "GET /api/v1/users/me",
        "GET /api/v1/projects",
        `GET /api/v1/admin/accounts/${SOFIA}`,
        `POST /api/v1/admin/accounts/${SOFIA}/actions`,
      ]),
    );
    for (const request of others) expect(request.headers).not.toHaveProperty("X-Admin-Scope");
  });

  it.each(routes)("%s: no X-Admin-Scope in the classic build", async (_name, call, route) => {
    const { sent } = blueprintGateway(answers);
    await call(classicAdmin());
    const request = sent.at(-1);
    expect(`${request?.method} ${request?.url}`).toMatch(route);
    expect(request?.headers).not.toHaveProperty("X-Admin-Scope");
    expect(request?.headers.Authorization).toBe("Bearer admin-access");
  });
});

describe("Block and Unblock on Ladzu Admin's web session go through the global account (TAS-592, DESIGN.md §4.59 R12)", () => {
  const ADMIN = { accountKey: "taska.admin.webSession", refreshLock: "taska.admin.webSessionRefresh", companies: false } as const;
  const SOFIA = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
  const account = (state: string, version: string) => ({ userId: SOFIA, role: "USER", state, version });
  const webSessionAdmin = async () => {
    const api = new RestTaskaApi("/api/v1", { tenancy: false, webSession: ADMIN, local: new MemoryStorage(), session: new MemoryStorage(), locks: createLocalLockManager(), events: null });
    await api.signIn({ email: "mark@example.com", password: "x" });
    await api.verifyAdminMfa(CHALLENGE.challengeId, "12345678");
    return api;
  };
  const gateway = (action: (request: Sent) => Response) =>
    blueprintGateway((request) => {
      if (request.url === "/api/v1/auth/web-sessions") return json(200, CHALLENGE);
      if (request.url === VERIFY) return json(200, { ...accessSession("account-session", "g0"), mfaVerified: true });
      if (request.url === `/api/v1/admin/accounts/${SOFIA}`) return json(200, account("ACTIVE", "7"));
      if (request.url === `/api/v1/admin/accounts/${SOFIA}/actions`) return action(request);
      return undefined;
    });

  it("reads the version, then sends the action with it quoted in If-Match and a fresh key", async () => {
    const { sent } = gateway(() => json(200, account("BLOCKED", "8")));
    const api = await webSessionAdmin();
    await expect(api.blockUser(SOFIA, "  Left the company  ")).resolves.toEqual({
      userId: SOFIA,
      previousStatus: "ACTIVE",
      currentStatus: "BLOCKED",
      changedAt: null,
    });
    const [read, write] = sent.slice(-2);
    expect(`${read?.method} ${read?.url}`).toBe(`GET /api/v1/admin/accounts/${SOFIA}`);
    expect(read?.headers).not.toHaveProperty("X-Admin-Scope");
    expect(`${write?.method} ${write?.url}`).toBe(`POST /api/v1/admin/accounts/${SOFIA}/actions`);
    expect(write?.body).toEqual({ action: "BLOCK", reason: "Left the company", confirmed: true });
    expect(write?.headers["If-Match"]).toBe('"7"');
    expect(write?.headers["Idempotency-Key"]).toMatch(UUID);
    expect(write?.headers).not.toHaveProperty("X-Admin-Scope");
    expect(paths(sent).some((line) => line.includes("/admin/users/"))).toBe(false);
  });

  it("unblocks the same way, and refuses a blank reason before either request", async () => {
    const { sent } = gateway((request) => json(200, account((request.body as { action: string }).action === "UNBLOCK" ? "ACTIVE" : "BLOCKED", "9")));
    const api = await webSessionAdmin();
    const before = sent.length;
    await expect(api.unblockUser(SOFIA, "   ")).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    expect(sent.length).toBe(before);
    await api.unblockUser(SOFIA, "Back");
    expect((sent.at(-1)?.body as { action: string }).action).toBe("UNBLOCK");
  });

  it("carries 412 VERSION_CONFLICT and 409 LAST_ADMIN as the server's Problems", async () => {
    let answer = problem(412, "VERSION_CONFLICT");
    gateway(() => answer);
    const api = await webSessionAdmin();
    const stale = await api.blockUser(SOFIA, "Why").catch((error: unknown) => error);
    expect(apiErrorFacts(stale)).toMatchObject({ status: 412 });
    expect(refusalCode(stale)).toBe("VERSION_CONFLICT");
    answer = problem(409, "LAST_ADMIN");
    const last = await api.blockUser(SOFIA, "Why").catch((error: unknown) => error);
    expect(apiErrorFacts(last)).toMatchObject({ status: 409 });
    expect(refusalCode(last)).toBe("LAST_ADMIN");
  });

  it("keeps the classic build on /admin/users/{userId}/block", async () => {
    const { sent } = blueprintGateway((request) =>
      request.url.endsWith("/block") ? json(200, { userId: SOFIA, previousStatus: "ACTIVE", currentStatus: "BLOCKED", changedAt: "2026-12-14T09:00:00Z" }) : undefined,
    );
    window.localStorage.setItem("taska.admin.accessToken", "admin-access");
    const api = new RestTaskaApi("/api/v1", { tenancy: false, tokenKeys: { access: "taska.admin.accessToken", refresh: "taska.admin.refreshToken" } });
    await api.blockUser(SOFIA, "Why");
    expect(paths(sent)).toEqual([`POST /api/v1/admin/users/${SOFIA}/block`]);
  });
});

describe("platform directory with the product's global family (TAS-521)", () => {
  it("uses WEB_GLOBAL inside a selected company and sends only cursor/limit, preserving server flags", async () => {
    const { sent } = blueprintGateway((request) => {
      if (request.url === "/api/v1/auth/web-sessions") return json(200, { ...accessSession("account-session", "global"), mfaVerified: true });
      if (request.url === "/api/v1/auth/tenant-sessions") return json(201, { ...accessSession("admin-company", "selected", NORTHWIND), administrative: true, mfaVerified: true });
      if (request.url.startsWith("/api/v1/admin/tenants")) return json(200, { items: [{ id: GLOBEX, name: "Globex", restrictions: [] }], nextCursor: "opaque" });
    });
    const { api } = companiesApi();
    await api.signIn({ email: "mark@example.com", password: "x" });
    await api.enterCompany(NORTHWIND);
    await expect(api.listAdministrativeTenants({ limit: 50, cursor: "a+b &c" })).resolves.toMatchObject({ nextCursor: "opaque" });
    const request = sent.at(-1)!;
    expect(request.url).toBe("/api/v1/admin/tenants?cursor=a%2Bb+%26c&limit=50");
    expect(request.headers.Authorization).toBe("Bearer global-access");
    expect(request.headers["X-Admin-Scope"]).toBeUndefined();
    expect(request.headers["X-Tenant-Id"]).toBeUndefined();
    expect(request.body).toBeUndefined();
    expect(api.currentWorkspace()).toMatchObject({ administrative: true, mfaVerified: true });
  });
});
