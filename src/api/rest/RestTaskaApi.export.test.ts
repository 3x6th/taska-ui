import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { TenancyUnavailableError, WorkspaceClosedError, apiErrorFacts, refusalCode, refusalReasons, refusalRetryAfter } from "../errors";
import { MOCK_TENANT_IDS } from "../mock/MockTenantServer";
import type { WorkspaceClosedEvent, WorkspaceRestrictedEvent } from "../TaskaApi";
import { ForeignExportAnswerError } from "../tenantExports";
import { ForeignCompanyAnswerError } from "../tenants";
import { createLocalLockManager } from "../webSession";
import { RestTaskaApi } from "./RestTaskaApi";

/*
 * The company's work export on the wire (TAS-505, api-contract-guard rulings
 * 4–8): the exact three routes with the company session, the create's key and
 * body, the reads narrowed and checked for foreign answers, and the binary
 * download — `Accept`, the bytes as they arrive, the same Problem as every
 * route's on a refusal, a cut body as no answer, the reader's Cancel, a 401's
 * renewal — and today's build refusing all three without a request.
 */

const ANNA = "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6";
const NORTHWIND = MOCK_TENANT_IDS.northwind;
const GLOBEX = MOCK_TENANT_IDS.globex;
const EXPORT_ID = "6f1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const problem = (status: number, code: string, reasons: string[] = [], headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ type: "about:blank", title: "the server's words", status, code, requestId: `body-${code}`, reasons }), {
    status,
    headers: { "Content-Type": "application/problem+json", "X-Request-Id": `rid-${code}`, ...headers },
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

const EXPORT = {
  id: EXPORT_ID,
  tenantId: NORTHWIND,
  state: "READY",
  createdAt: "2026-11-20T21:04:00Z",
  expiresAt: "2026-11-21T21:04:02Z",
  sizeBytes: "6",
  downloadPath: `/api/v1/tenants/${NORTHWIND}/exports/${EXPORT_ID}/content`,
};
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x01, 0x02]);

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
  signal: AbortSignal | undefined;
}

let answers: Record<string, (sent: Sent) => Response | Promise<Response>> = {};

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
      signal: init.signal ?? undefined,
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
    if (path === `/tenants/${NORTHWIND}/exports`) return json(202, { ...EXPORT, state: "QUEUED", expiresAt: undefined, sizeBytes: undefined, downloadPath: undefined });
    if (path === `/tenants/${NORTHWIND}/exports/${EXPORT_ID}`) return json(200, EXPORT);
    if (path === `/tenants/${NORTHWIND}/exports/${EXPORT_ID}/content`) {
      return new Response(ZIP, { status: 200, headers: { "Content-Type": "application/octet-stream" } });
    }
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
  const closed: WorkspaceClosedEvent[] = [];
  const restricted: WorkspaceRestrictedEvent[] = [];
  api.onWorkspaceClosed((event) => closed.push(event));
  api.onWorkspaceRestricted((event) => restricted.push(event));
  return { api, closed, restricted };
}

const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: unknown) => error,
  );
const exportsSent = (sent: Sent[]) => sent.filter((request) => request.url.includes("/exports"));

beforeEach(() => {
  answers = {};
});
afterEach(() => vi.unstubAllGlobals());

describe("today's build", () => {
  it("refuses all three without a request", async () => {
    const { fetch } = gateway();
    const api = new RestTaskaApi("/api/v1");
    await expect(api.createTenantExport(NORTHWIND, { includeAttachments: false }, crypto.randomUUID())).rejects.toBeInstanceOf(TenancyUnavailableError);
    await expect(api.getTenantExport(NORTHWIND, EXPORT_ID)).rejects.toBeInstanceOf(TenancyUnavailableError);
    await expect(api.downloadTenantExport(NORTHWIND, EXPORT_ID)).rejects.toBeInstanceOf(TenancyUnavailableError);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("the create and the read (rulings 6–8)", () => {
  it("POSTs the two fields in the blueprint's order with the caller's key and the company session", async () => {
    const { sent } = gateway();
    const { api } = await inNorthwind();
    const key = crypto.randomUUID();
    await expect(api.createTenantExport(NORTHWIND, { includeAttachments: true }, key)).resolves.toEqual({
      id: EXPORT_ID,
      tenantId: NORTHWIND,
      state: "QUEUED",
      createdAt: "2026-11-20T21:04:00Z",
      expiresAt: null,
      sizeBytes: null,
    });
    const [request] = exportsSent(sent);
    expect(request).toMatchObject({ url: `/api/v1/tenants/${NORTHWIND}/exports`, method: "POST", body: '{"includeAttachments":true,"format":"JSON_ZIP"}' });
    expect(request.headers).toMatchObject({
      Authorization: "Bearer t1-access",
      "Idempotency-Key": key,
      Accept: "application/json, application/problem+json",
      "Content-Type": "application/json",
    });
    expect(request.headers["If-Match"]).toBeUndefined();
    expect(key).toMatch(UUID);
  });

  it("GETs the export by its ids, keeping no downloadPath", async () => {
    const { sent } = gateway();
    const { api } = await inNorthwind();
    const read = await api.getTenantExport(NORTHWIND, EXPORT_ID);
    expect(read).toEqual({ id: EXPORT_ID, tenantId: NORTHWIND, state: "READY", createdAt: EXPORT.createdAt, expiresAt: EXPORT.expiresAt, sizeBytes: "6" });
    expect(exportsSent(sent)).toEqual([expect.objectContaining({ url: `/api/v1/tenants/${NORTHWIND}/exports/${EXPORT_ID}`, method: "GET" })]);
    expect(exportsSent(sent)[0].headers.Authorization).toBe("Bearer t1-access");
  });

  it("an answer about another company or another export, or with no export, is a failed read", async () => {
    gateway();
    const { api } = await inNorthwind();
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}`] = () => json(200, { ...EXPORT, tenantId: GLOBEX });
    await expect(api.getTenantExport(NORTHWIND, EXPORT_ID)).rejects.toBeInstanceOf(ForeignCompanyAnswerError);
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}`] = () => json(200, { ...EXPORT, id: "7a1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c" });
    await expect(api.getTenantExport(NORTHWIND, EXPORT_ID)).rejects.toBeInstanceOf(ForeignExportAnswerError);
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}`] = () => json(200, { tenantId: NORTHWIND, state: "READY" });
    await expect(api.getTenantExport(NORTHWIND, EXPORT_ID)).rejects.toThrow("The answer held no export.");
    answers[`POST /tenants/${NORTHWIND}/exports`] = () => json(202, { ...EXPORT, tenantId: GLOBEX });
    await expect(api.createTenantExport(NORTHWIND, { includeAttachments: false }, crypto.randomUUID())).rejects.toBeInstanceOf(ForeignCompanyAnswerError);
  });

  it("a company the tab does not hold is refused without a request", async () => {
    const { sent } = gateway();
    const { api } = await inNorthwind();
    await expect(api.getTenantExport(GLOBEX, EXPORT_ID)).rejects.toBeInstanceOf(WorkspaceClosedError);
    await expect(api.downloadTenantExport(GLOBEX, EXPORT_ID)).rejects.toBeInstanceOf(WorkspaceClosedError);
    await expect(api.createTenantExport(GLOBEX, { includeAttachments: false }, crypto.randomUUID())).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(exportsSent(sent)).toEqual([]);
  });

  it("the read is a read: a content refusal marks the company restricted; the create's does not", async () => {
    gateway();
    const { api, closed, restricted } = await inNorthwind();
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}`] = () => problem(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"]);
    expect(refusalReasons(await caught(api.getTenantExport(NORTHWIND, EXPORT_ID)))).toEqual(["OWNER_PAUSE"]);
    expect(restricted).toEqual([expect.objectContaining({ tenantId: NORTHWIND, restricted: true, reasons: ["OWNER_PAUSE"] })]);
    answers[`POST /tenants/${NORTHWIND}/exports`] = () => problem(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"]);
    expect(refusalCode(await caught(api.createTenantExport(NORTHWIND, { includeAttachments: false }, crypto.randomUUID())))).toBe("CAPABILITY_DISABLED");
    expect(restricted).toHaveLength(1);
    expect(closed).toEqual([]);
  });
});

describe("the download (ruling 4)", () => {
  it("GETs the content with `Accept` naming the zip and the Problem, and answers the bytes as a zip Blob", async () => {
    const { sent } = gateway();
    const { api } = await inNorthwind();
    const blob = await api.downloadTenantExport(NORTHWIND, EXPORT_ID);
    expect(blob.type).toBe("application/zip");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(ZIP);
    const [request] = exportsSent(sent);
    expect(request).toMatchObject({ url: `/api/v1/tenants/${NORTHWIND}/exports/${EXPORT_ID}/content`, method: "GET", body: undefined });
    expect(request.headers).toEqual({ Accept: "application/zip, application/problem+json", Authorization: "Bearer t1-access" });
    expect(request.signal).toBeInstanceOf(AbortSignal);
  });

  it("reads the body in parts when asked for the progress, hearing every byte that arrives", async () => {
    gateway();
    const { api } = await inNorthwind();
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}/content`] = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(ZIP.subarray(0, 2));
            controller.enqueue(ZIP.subarray(2));
            controller.close();
          },
        }),
        { status: 200 },
      );
    const heard: number[] = [];
    const blob = await api.downloadTenantExport(NORTHWIND, EXPORT_ID, { onProgress: (received) => heard.push(received) });
    expect(heard).toEqual([2, 6]);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(ZIP);
  });

  it("a refusal is the same Problem → ApiError as every route's: status, code, reasons, request id, Retry-After", async () => {
    gateway();
    const { api } = await inNorthwind();
    const refused = () => problem(429, "RATE_LIMITED", [], { "Retry-After": "12" });
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}/content`] = refused;
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}`] = refused;
    const download = await caught(api.downloadTenantExport(NORTHWIND, EXPORT_ID));
    const read = await caught(api.getTenantExport(NORTHWIND, EXPORT_ID));
    const describe = (error: unknown) => ({ ...apiErrorFacts(error), reasons: refusalReasons(error), wait: refusalRetryAfter(error), name: (error as Error).name });
    expect(describe(download)).toEqual(describe(read));
    expect(describe(download)).toMatchObject({ status: 429, code: "RATE_LIMITED", requestId: "rid-RATE_LIMITED", message: "the server's words", wait: 12 });
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}/content`] = () => problem(403, "SCOPE_DENIED");
    expect(apiErrorFacts(await caught(api.downloadTenantExport(NORTHWIND, EXPORT_ID)))).toMatchObject({ status: 403, code: "SCOPE_DENIED" });
  });

  it("a content refusal of the download marks the company restricted, as a read's does — and closes nothing", async () => {
    gateway();
    const { api, closed, restricted } = await inNorthwind();
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}/content`] = () => problem(403, "CAPABILITY_DISABLED", ["PLATFORM_BLOCK"]);
    expect(refusalReasons(await caught(api.downloadTenantExport(NORTHWIND, EXPORT_ID)))).toEqual(["PLATFORM_BLOCK"]);
    expect(restricted).toEqual([expect.objectContaining({ restricted: true, reasons: ["PLATFORM_BLOCK"] })]);
    expect(closed).toEqual([]);
  });

  it("a body that stops half-way is no answer: no status, no code", async () => {
    gateway();
    const { api } = await inNorthwind();
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}/content`] = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(ZIP.subarray(0, 2));
            controller.error(new Error("socket hang up"));
          },
        }),
        { status: 200 },
      );
    for (const options of [{}, { onProgress: () => undefined }]) {
      const error = await caught(api.downloadTenantExport(NORTHWIND, EXPORT_ID, options));
      expect(error).toBeInstanceOf(TypeError);
      expect(apiErrorFacts(error)).toMatchObject({ status: null, code: null, requestId: null });
    }
  });

  it("the reader's Cancel aborts the request: an AbortError, no status", async () => {
    gateway();
    const { api } = await inNorthwind();
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}/content`] = (request) =>
      new Promise<Response>((_resolve, reject) => {
        request.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
      });
    const cancel = new AbortController();
    const out = api.downloadTenantExport(NORTHWIND, EXPORT_ID, { signal: cancel.signal });
    await new Promise((resolve) => setTimeout(resolve, 0));
    cancel.abort();
    const error = await caught(out);
    expect(error).toMatchObject({ name: "AbortError" });
    expect(apiErrorFacts(error).status).toBeNull();
  });

  it("leaving the company aborts it: WorkspaceClosedError", async () => {
    gateway();
    const { api } = await inNorthwind();
    let aborted = false;
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}/content`] = (request) =>
      new Promise<Response>((_resolve, reject) => {
        request.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    const out = api.downloadTenantExport(NORTHWIND, EXPORT_ID);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await api.leaveCompany();
    await expect(out).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(aborted).toBe(true);
  });

  it("a 401 renews the company session and asks again, from the first byte", async () => {
    const { sent } = gateway();
    const { api } = await inNorthwind();
    answers[`GET /tenants/${NORTHWIND}/exports/${EXPORT_ID}/content`] = (request) =>
      request.headers.Authorization === "Bearer t1-access" ? problem(401, "AUTHENTICATION_REQUIRED") : new Response(ZIP, { status: 200 });
    const blob = await api.downloadTenantExport(NORTHWIND, EXPORT_ID);
    expect(blob.size).toBe(ZIP.length);
    expect(exportsSent(sent).map((request) => request.headers.Authorization)).toEqual(["Bearer t1-access", "Bearer t1b-access"]);
  });
});
