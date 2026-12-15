import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { apiErrorFacts, refusalCode } from "../errors";
import type { TaskaApi } from "../TaskaApi";
import { createLocalLockManager, type WebSessionProfile } from "../webSession";
import { MOCK_ACCOUNT_IDS, MockTaskaStore } from "./MockTaskaApi";
import { MOCK_MAILBOX_KEY, MOCK_TENANT_HOOKS_KEY, MockTenantServer, type MockMailboxEntry } from "./MockTenantServer";
import { createAccountSessionMockApi } from "./mockCompanies";

/*
 * TAS-592 (DESIGN.md §4.59 R12): Taska Admin on a web session. The gateway at
 * develop `38459ba2` refuses a `WEB_GLOBAL` session's platform reads without
 * `X-Admin-Scope: PLATFORM` (403 `ADMIN_SCOPE_DENIED`, `GatewayContextFactory`),
 * and Block and Unblock go through `getGlobalAccount` and `changeGlobalAccount`.
 */

const key = () => crypto.randomUUID();
const ADMIN: WebSessionProfile = { accountKey: "test.admin.webSession", refreshLock: "test.admin.refresh", companies: false };
const NINA = "c47a9b21-6d5e-4f0b-8c72-9e13a4f8d602";
const LEO_EMAIL = "leo@example.com";

async function refused(promise: Promise<unknown>) {
  const error = await promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (caught: unknown) => caught,
  );
  return { status: apiErrorFacts(error).status, code: refusalCode(error) ?? apiErrorFacts(error).code };
}

/** Mark, a GLOBAL_ADMIN, signed into Taska Admin's web-session mock with his emailed code. */
async function console_() {
  const local = new MemoryStorage();
  const api: TaskaApi = createAccountSessionMockApi({
    profile: ADMIN,
    local,
    session: new MemoryStorage(),
    locks: createLocalLockManager(),
    events: null,
    latencyMs: 0,
  });
  const started = await api.signIn({ email: "mark@example.com", password: "x" });
  if (started.status !== "ADMIN_MFA_REQUIRED") throw new Error("expected a challenge");
  const code = (JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[]).filter((mail) => mail.kind === "ADMIN_LOGIN_CODE").at(-1)?.code ?? "";
  await api.verifyAdminMfa(started.challenge.challengeId, code);
  return { api, local };
}

describe("the platform scope on the mock server (TAS-592, §4.59 R12)", () => {
  const server = () => new MockTenantServer({ storage: new MemoryStorage(), accountStore: new MockTaskaStore(), latencyMs: 0 });
  const ran = () => Promise.resolve("ran");

  it("refuses a WEB_GLOBAL session's six platform routes without the header, and with it from an account that is not the platform's", async () => {
    const tenantServer = server();
    const session = (await tenantServer.transport().startWebSession({ email: "anna@example.com", password: "x" }, key())) as { accessToken: string };
    const denied = { status: 403, code: "ADMIN_SCOPE_DENIED" };
    for (const operation of ["getAdminCatalog", "listAdminRows", "getAdminRow", "listAuditEntries", "getProblematicOutboxSummary"]) {
      await expect(refused(tenantServer.serve(session.accessToken, "account", operation, ran))).resolves.toEqual(denied);
      // Anna is no GLOBAL_ADMIN and her session carries no administrator's code.
      await expect(refused(tenantServer.serve(session.accessToken, "account", operation, ran, [], "PLATFORM"))).resolves.toEqual(denied);
    }
    await expect(refused(tenantServer.serve(session.accessToken, "account", "retryOutboxEvent", ran, ["auth"]))).resolves.toEqual(denied);
    // The account's own routes need no scope — and refuse one.
    await expect(tenantServer.serve(session.accessToken, "account", "getCurrentUser", ran)).resolves.toBe("ran");
    await expect(refused(tenantServer.serve(session.accessToken, "account", "getCurrentUser", ran, [], "PLATFORM"))).resolves.toEqual(denied);
  });

  it("answers ADMIN_SCOPE_DENIED in the legacy envelope: PERMISSION_DENIED on top, the reason in details.code", async () => {
    const tenantServer = server();
    const session = (await tenantServer.transport().startWebSession({ email: "anna@example.com", password: "x" }, key())) as { accessToken: string };
    const error = await tenantServer.serve(session.accessToken, "account", "getAdminCatalog", ran).catch((caught: unknown) => caught);
    expect(apiErrorFacts(error)).toMatchObject({ status: 403, code: "PERMISSION_DENIED", details: { code: "ADMIN_SCOPE_DENIED" } });
  });

  it("refuses the header on any route that is not a platform one, and any value but PLATFORM, even for the platform's administrator", async () => {
    const { local } = await console_();
    const record = JSON.parse(local.getItem(ADMIN.accountKey) ?? "null") as { accessToken: string } | null;
    if (!record) throw new Error("expected the console's record");
    const tenantServer = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    const denied = { status: 403, code: "ADMIN_SCOPE_DENIED" };
    await expect(tenantServer.serve(record.accessToken, "account", "getAdminCatalog", ran, [], "PLATFORM")).resolves.toBe("ran");
    await expect(refused(tenantServer.serve(record.accessToken, "account", "getAdminCatalog", ran, [], "TENANT"))).resolves.toEqual(denied);
    for (const operation of ["getCurrentUser", "getGlobalAccount", "changeGlobalAccount", "blockUser", "listProjects"]) {
      await expect(refused(tenantServer.serve(record.accessToken, "account", operation, ran, [], "PLATFORM"))).resolves.toEqual(denied);
    }
    // A retry of a service the gateway's pattern does not name: no header, or refused.
    await expect(refused(tenantServer.serve(record.accessToken, "account", "retryOutboxEvent", ran, ["billing"], "PLATFORM"))).resolves.toEqual(denied);
  });

  it("retries an event of auth alone on a session without a company: a company's, project's or issue's, is out of the platform's scope", async () => {
    const { api, local } = await console_();
    const record = JSON.parse(local.getItem(ADMIN.accountKey) ?? "null") as { accessToken: string } | null;
    if (!record) throw new Error("expected the console's record");
    const tenantServer = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    await expect(tenantServer.serve(record.accessToken, "account", "retryOutboxEvent", ran, ["auth"], "PLATFORM")).resolves.toBe("ran");
    for (const service of ["project", "issue"] as const) {
      await expect(refused(tenantServer.serve(record.accessToken, "account", "retryOutboxEvent", ran, [service], "PLATFORM"))).resolves.toEqual({
        status: 403,
        code: "ADMIN_SCOPE_DENIED",
      });
      await expect(refused(api.retryOutboxEvent(service, key(), "Kafka is back"))).resolves.toEqual({ status: 403, code: "ADMIN_SCOPE_DENIED" });
    }
  });

  it("Taska Admin's mock names the scope as the REST client's header does, so every platform read answers", async () => {
    const { api } = await console_();
    await expect(api.getAdminCatalog()).resolves.toMatchObject({ services: expect.any(Array) });
    await expect(api.listAdminRows({ service: "auth", table: "users" })).resolves.toMatchObject({ rows: expect.any(Array) });
    await expect(api.listAuditEntries({})).resolves.toMatchObject({ entries: expect.any(Array) });
    await expect(api.getProblematicOutboxSummary()).resolves.toMatchObject({ events: expect.any(Array) });
    const row = await api.getAdminRow({ service: "auth", table: "users", id: MOCK_ACCOUNT_IDS.sofia }).catch((error: unknown) => error);
    expect(refusalCode(row)).not.toBe("ADMIN_SCOPE_DENIED");
    const retry = await api.retryOutboxEvent("auth", key(), "Kafka is back").catch((error: unknown) => error);
    expect(refusalCode(retry)).not.toBe("ADMIN_SCOPE_DENIED");
  });
});

describe("Block and Unblock through the global account on the mock (TAS-592, §4.59 R12)", () => {
  it("blocks and unblocks with the read version, and answers the change without a time", async () => {
    const { api } = await console_();
    await expect(api.blockUser(MOCK_ACCOUNT_IDS.sofia, "Left")).resolves.toEqual({
      userId: MOCK_ACCOUNT_IDS.sofia,
      previousStatus: "ACTIVE",
      currentStatus: "BLOCKED",
      changedAt: null,
    });
    await expect(refused(api.blockUser(MOCK_ACCOUNT_IDS.sofia, "Again"))).resolves.toEqual({ status: 409, code: "INVALID_STATE" });
    await expect(api.unblockUser(MOCK_ACCOUNT_IDS.sofia, "Back")).resolves.toMatchObject({ previousStatus: "BLOCKED", currentStatus: "ACTIVE" });
    await expect(refused(api.unblockUser(MOCK_ACCOUNT_IDS.sofia, "   "))).resolves.toMatchObject({ code: "INVALID_ARGUMENT" });
  });

  it("restores the state an account was blocked from, as blocked_from_status does — an invited one comes back invited", async () => {
    const { api } = await console_();
    const leo = (await api.listAdminRows({ service: "auth", table: "users" })).rows.find((row) => row.email === LEO_EMAIL);
    const leoId = String(leo?.id);
    await expect(api.blockUser(leoId, "Wrong person")).resolves.toMatchObject({ previousStatus: "INVITED", currentStatus: "BLOCKED" });
    await expect(api.unblockUser(leoId, "Right person")).resolves.toMatchObject({ previousStatus: "BLOCKED", currentStatus: "INVITED" });
    // A block older than the column: the account can sign in, so ACTIVE.
    await expect(api.unblockUser(NINA, "Back")).resolves.toMatchObject({ previousStatus: "BLOCKED", currentStatus: "ACTIVE" });
  });

  it("409 LAST_ADMIN for the last active platform administrator, and 412 VERSION_CONFLICT when the account moved on", async () => {
    const { api, local } = await console_();
    await expect(refused(api.blockUser(MOCK_ACCOUNT_IDS.mark, "Me"))).resolves.toEqual({ status: 409, code: "LAST_ADMIN" });
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ refuseNext: { changeGlobalAccount: { status: 412, code: "VERSION_CONFLICT" } } }));
    await expect(refused(api.blockUser(MOCK_ACCOUNT_IDS.sofia, "Left"))).resolves.toEqual({ status: 412, code: "VERSION_CONFLICT" });
    // Taken once: the next attempt reads the version again and goes through.
    await expect(api.blockUser(MOCK_ACCOUNT_IDS.sofia, "Left")).resolves.toMatchObject({ currentStatus: "BLOCKED" });
  });

  it("checks the headers and the version as the gateway does", () => {
    const store = new MockTaskaStore();
    const tenantServer = new MockTenantServer({ storage: new MemoryStorage(), accountStore: new MockTaskaStore(), latencyMs: 0 });
    const body = { action: "BLOCK", reason: "Left", confirmed: true };
    const sofia = MOCK_ACCOUNT_IDS.sofia;
    expect(tenantServer.getGlobalAccount(store, sofia)).toEqual({ userId: sofia, role: "USER", state: "ACTIVE", version: "1" });
    const refusal = (run: () => unknown) => {
      try {
        run();
      } catch (error) {
        return { status: apiErrorFacts(error).status, code: apiErrorFacts(error).code };
      }
      throw new Error("expected a refusal");
    };
    expect(refusal(() => tenantServer.changeGlobalAccount(store, sofia, body, "1", key()))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(refusal(() => tenantServer.changeGlobalAccount(store, sofia, body, '"1"', "not-a-key"))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(refusal(() => tenantServer.changeGlobalAccount(store, sofia, { ...body, confirmed: false }, '"1"', key()))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(refusal(() => tenantServer.changeGlobalAccount(store, sofia, body, '"2"', key()))).toEqual({ status: 412, code: "VERSION_CONFLICT" });
    expect(refusal(() => tenantServer.getGlobalAccount(store, key()))).toEqual({ status: 404, code: "RESOURCE_NOT_FOUND" });
    expect(tenantServer.changeGlobalAccount(store, sofia, body, '"1"', key())).toEqual({ userId: sofia, role: "USER", state: "BLOCKED", version: "2" });
  });
});
