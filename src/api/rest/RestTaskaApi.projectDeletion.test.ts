import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { TenancyUnavailableError, apiErrorFacts } from "../errors";
import { MOCK_TENANT_IDS } from "../mock/MockTenantServer";
import { ForeignCompanyAnswerError } from "../tenants";
import { createLocalLockManager } from "../webSession";
import { RestTaskaApi, toProject } from "./RestTaskaApi";

/*
 * The permanent deletion of a project on the wire (TAS-531, api-contract-guard
 * prebuild §2, §6 B2–B5): the one route with the company session, its
 * `Idempotency-Key`, `If-Match` as the quoted version, the body exactly
 * `{confirmed: true, confirmedProjectKey}`, the 202's operation checked for a
 * foreign company or project — and `version` on every project read validated.
 */

const ANNA = "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6";
const NORTHWIND = MOCK_TENANT_IDS.northwind;
const GLOBEX = MOCK_TENANT_IDS.globex;
const PROJECT = "1b0d6a52-6f0e-4c1f-9f4f-0f3c8f0d2a11";
const OTHER_PROJECT = "2c1e7b63-7a1f-4d2a-8a5a-1a4d9a1e3b22";
const OPERATION = "7a2c9d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DELETION_PATH = `/tenants/${NORTHWIND}/projects/${PROJECT}/deletion`;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const problem = (status: number, code: string) =>
  new Response(JSON.stringify({ type: "about:blank", title: "the server's words", status, code, requestId: `body-${code}` }), {
    status,
    headers: { "Content-Type": "application/problem+json", "X-Request-Id": `rid-${code}` },
  });

const session = (sessionId: string, tag: string, tenantId?: string) => ({
  sessionId,
  userId: ANNA,
  ...(tenantId ? { tenantId } : {}),
  accessToken: `${tag}-access`,
  refreshToken: `${tag}-refresh-0123456789abcdef0123456789`,
  tokenType: "Bearer",
  expiresIn: 900,
  mfaVerified: false,
});

const operation = (overrides: Record<string, unknown> = {}) => ({
  id: OPERATION,
  type: "PROJECT_DELETE",
  state: "RUNNING",
  createdAt: "2026-12-10T10:00:00Z",
  updatedAt: "2026-12-10T10:00:00Z",
  tenantId: NORTHWIND,
  resourceId: PROJECT,
  ...overrides,
});

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

let answers: Record<string, (sent: Sent) => Response> = {};

function gateway() {
  const sent: Sent[] = [];
  let minted = 0;
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const request: Sent = {
      url,
      method,
      headers: { ...(init.headers as Record<string, string> | undefined) },
      body: typeof init.body === "string" ? init.body : undefined,
    };
    sent.push(request);
    const path = url.replace(/^\/api\/v1/, "");
    const override = answers[`${method} ${path}`];
    if (override) return override(request);
    if (path === "/auth/web-sessions") return json(200, session("account-session", "g0"));
    if (path === "/auth/web-sessions/refresh") return json(200, session("ts-1", "t1b", NORTHWIND));
    if (path === "/auth/tenant-sessions") {
      minted += 1;
      return json(201, session(`ts-${minted}`, `t${minted}`, JSON.parse(String(init.body)).tenantId));
    }
    if (path.startsWith("/auth/tenant-sessions/")) return new Response(null, { status: 204 });
    if (path === DELETION_PATH) return json(202, operation());
    if (path.startsWith("/tenants")) return json(200, { items: [{ id: NORTHWIND, name: "Northwind", ownerId: ANNA, lifecycle: "ACTIVE", restrictions: [], version: "3" }] });
    return json(404, { code: "NOT_FOUND", message: `No static resource api/v1${path}` });
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, sent };
}

async function inNorthwind() {
  const api = new RestTaskaApi("/api/v1", {
    tenancy: true,
    local: new MemoryStorage(),
    session: new MemoryStorage(),
    locks: createLocalLockManager(),
    ownershipWaitMs: 25,
    events: null,
  });
  await api.signIn({ email: "anna@example.com", password: "x" });
  await api.enterCompany(NORTHWIND);
  return api;
}

const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: unknown) => error,
  );
const deletionsSent = (sent: Sent[]) => sent.filter((request) => request.url.endsWith("/deletion"));

beforeEach(() => {
  answers = {};
});
afterEach(() => vi.unstubAllGlobals());

describe("today's build", () => {
  it("refuses the deletion without a request", async () => {
    const { fetch } = gateway();
    const api = new RestTaskaApi("/api/v1");
    await expect(
      api.deleteProjectIrreversibly(NORTHWIND, PROJECT, { version: "4", confirmedProjectKey: "WEB" }, crypto.randomUUID()),
    ).rejects.toBeInstanceOf(TenancyUnavailableError);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("POST /tenants/{tenantId}/projects/{projectId}/deletion", () => {
  it("goes with the company session, the key, the quoted version and exactly the two fields", async () => {
    const { sent } = gateway();
    const api = await inNorthwind();
    const key = crypto.randomUUID();
    const answer = await api.deleteProjectIrreversibly(NORTHWIND, PROJECT, { version: "4", confirmedProjectKey: "WEB" }, key);

    const [request, ...more] = deletionsSent(sent);
    expect(more).toEqual([]);
    expect(request.url).toBe(`/api/v1${DELETION_PATH}`);
    expect(request.method).toBe("POST");
    expect(request.headers["Idempotency-Key"]).toBe(key);
    expect(request.headers["Idempotency-Key"]).toMatch(UUID);
    // B3: an entity tag, the decimal version in double quotes — never bare, never weak.
    expect(request.headers["If-Match"]).toBe('"4"');
    // The company's own session, not the account's.
    expect(request.headers.Authorization).toMatch(/^Bearer t\d+-access$/);
    // B2: exactly these two fields, in this order, nothing else.
    expect(request.body).toBe(JSON.stringify({ confirmed: true, confirmedProjectKey: "WEB" }));
    expect(answer).toMatchObject({ id: OPERATION, type: "PROJECT_DELETE", state: "RUNNING", tenantId: NORTHWIND, resourceId: PROJECT });
  });

  it("sends the key as it was handed in — the step trims it, the adapter does not touch it", async () => {
    const { sent } = gateway();
    const api = await inNorthwind();
    await api.deleteProjectIrreversibly(NORTHWIND, PROJECT, { version: "0", confirmedProjectKey: "Web-2" }, crypto.randomUUID());
    expect(JSON.parse(deletionsSent(sent)[0].body ?? "{}")).toEqual({ confirmed: true, confirmedProjectKey: "Web-2" });
    expect(deletionsSent(sent)[0].headers["If-Match"]).toBe('"0"');
  });

  it("rejects an operation of another company, or about another project, as a foreign answer", async () => {
    gateway();
    const api = await inNorthwind();
    answers[`POST ${DELETION_PATH}`] = () => json(202, operation({ tenantId: GLOBEX }));
    expect(await caught(api.deleteProjectIrreversibly(NORTHWIND, PROJECT, { version: "4", confirmedProjectKey: "WEB" }, crypto.randomUUID()))).toBeInstanceOf(
      ForeignCompanyAnswerError,
    );
    answers[`POST ${DELETION_PATH}`] = () => json(202, operation({ resourceId: OTHER_PROJECT }));
    expect(await caught(api.deleteProjectIrreversibly(NORTHWIND, PROJECT, { version: "4", confirmedProjectKey: "WEB" }, crypto.randomUUID()))).toBeInstanceOf(
      ForeignCompanyAnswerError,
    );
  });

  it("takes an operation without `tenantId` or `resourceId` as the requested one's", async () => {
    gateway();
    const api = await inNorthwind();
    answers[`POST ${DELETION_PATH}`] = () => json(202, operation({ tenantId: undefined, resourceId: undefined }));
    const answer = await api.deleteProjectIrreversibly(NORTHWIND, PROJECT, { version: "4", confirmedProjectKey: "WEB" }, crypto.randomUUID());
    expect(answer.id).toBe(OPERATION);
  });

  it("rejects an answer that holds no operation", async () => {
    gateway();
    const api = await inNorthwind();
    answers[`POST ${DELETION_PATH}`] = () => json(202, { state: "RUNNING" });
    expect(await caught(api.deleteProjectIrreversibly(NORTHWIND, PROJECT, { version: "4", confirmedProjectKey: "WEB" }, crypto.randomUUID()))).toBeInstanceOf(Error);
  });

  it("passes a refusal through with its code, once — the step decides what a 412 or a 422 means", async () => {
    const { sent } = gateway();
    const api = await inNorthwind();
    for (const [status, code] of [
      [412, "VERSION_CONFLICT"],
      [422, "CONFIRMATION_REQUIRED"],
      [409, "PROJECT_DELETING"],
      [409, "IDEMPOTENCY_CONFLICT"],
      [404, "RESOURCE_NOT_FOUND"],
    ] as const) {
      answers[`POST ${DELETION_PATH}`] = () => problem(status, code);
      const before = deletionsSent(sent).length;
      const error = await caught(api.deleteProjectIrreversibly(NORTHWIND, PROJECT, { version: "4", confirmedProjectKey: "WEB" }, crypto.randomUUID()));
      // As sent: `PROJECT_DELETING` is outside the blueprint's dictionary (A191), so its code is read raw.
      expect({ status: apiErrorFacts(error).status, code: apiErrorFacts(error).code }, code).toEqual({ status, code });
      expect(deletionsSent(sent).length - before, code).toBe(1);
    }
  });
});

describe("a project's version (api-contract-guard B5)", () => {
  const base = {
    id: PROJECT,
    projectKey: "WEB",
    name: "Website",
    description: "",
    color: "#000000",
    members: [],
    archivedAt: null,
  } as unknown as Parameters<typeof toProject>[0];

  it("keeps a decimal string", () => {
    for (const version of ["0", "1", "42", "2147483647", "9007199254740993"]) {
      expect(toProject({ ...base, version }).version, version).toBe(version);
    }
  });

  it("drops anything else to null — absent, a number, blank, signed, padded, a leading zero, quoted", () => {
    for (const version of [undefined, null, 4, "", " 4", "4 ", "-1", "+1", "04", "4.0", '"4"', "W/\"4\"", "1e3", "abc"]) {
      expect(toProject({ ...base, version }).version, JSON.stringify(version)).toBeNull();
    }
  });

  it("leaves every other field as sent", () => {
    const project = toProject({ ...base, version: "7" });
    expect(project).toEqual({ ...base, version: "7" });
  });
});
