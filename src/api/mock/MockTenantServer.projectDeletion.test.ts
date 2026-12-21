import { sharedMockServerStorage } from "../../test/sharedMockServerStorage";
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { TenancyUnavailableError, apiErrorFacts, refusalReasons } from "../errors";
import type { TaskaApi } from "../TaskaApi";
import type { QuotaSnapshot } from "../tenantMembers";
import { createLocalLockManager } from "../webSession";
import { MOCK_ACCOUNT_IDS, MOCK_PROJECT_IDS, MockTaskaApi, MockTaskaStore } from "./MockTaskaApi";
import { MOCK_SERVER_KEY, MOCK_TENANT_HOOKS_KEY, MOCK_TENANT_IDS, MockTenantServer } from "./MockTenantServer";
import { MOCK_COMPANY_ROUTES, createCompaniesMockApi } from "./mockCompanies";

/*
 * The companies mock's permanent deletion of a project (TAS-531,
 * api-contract-guard prebuild §5, §7): the route's order of checks and
 * refusals, its receipts, the project hidden from every read and write while
 * it is deleted, the operation's read access, the hook that ends it — and the
 * project's place released only at `SUCCEEDED`, on a record another tab and a
 * reload agree with.
 */

const NW = MOCK_TENANT_IDS.northwind;
/** Umbrella's plan has room for new projects; Northwind is at its project limit. */
const UM = MOCK_TENANT_IDS.umbrella;
const WEB = MOCK_PROJECT_IDS.web;
const MOB = MOCK_PROJECT_IDS.mob;
const NO_SUCH = "6f1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c";
const { sofia } = MOCK_ACCOUNT_IDS;
const issue = { summary: "One more", description: "", issueType: "TASK", priority: "LOW" } as const;

const key = () => crypto.randomUUID();
const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: unknown) => error,
  );
const facts = (error: unknown) => ({ status: apiErrorFacts(error).status, code: apiErrorFacts(error).code });
const projectsUsed = (snapshot: QuotaSnapshot) => snapshot.quotas.find((quota) => quota.kind === "PROJECT")?.used;

function storage() {
  const local = new MemoryStorage();
  const hooks = (value: Record<string, unknown>) => local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(value));
  return { local, hooks };
}

async function inCompany(email: string, local: MemoryStorage, tenantId: string = NW) {
  const api = createCompaniesMockApi({ local: sharedMockServerStorage(local), session: new MemoryStorage(), locks: createLocalLockManager(), events: null, latencyMs: 0, ownershipWaitMs: 25 });
  await api.signIn({ email, password: "x" });
  await api.enterCompany(tenantId);
  return api;
}

/**
 * Anna makes Sofia an ADMIN of WEB, then the same page signs in as Sofia: a
 * company's projects live in each page's own store, so a project role is
 * changed on the page that reads it (the tas562 tests' pattern).
 */
async function sofiaAsWebAdmin(local: MemoryStorage) {
  const api = await inCompany("anna@example.com", local);
  await api.changeProjectMemberRole(WEB, sofia, "ADMIN");
  const version = await versionOf(api, WEB);
  const mobVersion = await versionOf(api, MOB);
  await api.logout();
  await api.signIn({ email: "sofia@example.com", password: "x" });
  await api.enterCompany(NW);
  return { api, version, mobVersion };
}

/** The server's raw route over the same storage — for the checks the session layer never lets through. */
async function raw(local: MemoryStorage, email: string, tenantId = NW) {
  const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
  const transport = server.transport();
  const account = (await transport.startWebSession({ email, password: "x" }, key())) as { accessToken: string };
  const company = (await transport.createTenantSession(account.accessToken, tenantId, key())) as { accessToken: string };
  return { transport, account: account.accessToken, company: company.accessToken };
}

const stored = (local: MemoryStorage) => JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}") as { projectDeletions?: unknown[]; v?: number };

async function versionOf(api: TaskaApi, projectId: string): Promise<string> {
  const version = (await api.getProject(projectId)).version;
  if (version === null) throw new Error("no version");
  return version;
}

describe("the route", () => {
  it("is the session layer's, as for the REST leg", () => {
    expect(MOCK_COMPANY_ROUTES.deleteProjectIrreversibly).toBe("session");
  });

  it("today's build's mock refuses it without a request", async () => {
    const api = new MockTaskaApi();
    await expect(api.deleteProjectIrreversibly(NW, WEB, { version: "0", confirmedProjectKey: "WEB" }, key())).rejects.toBeInstanceOf(TenancyUnavailableError);
  });

  it("every project read carries a decimal version, and a change moves it", async () => {
    const { local } = storage();
    const api = await inCompany("anna@example.com", local);
    for (const project of await api.listProjects()) expect(project.version, project.projectKey).toMatch(/^(0|[1-9][0-9]*)$/);
    const before = await versionOf(api, WEB);
    await api.updateProject(WEB, { name: "Website, renamed" });
    const after = await versionOf(api, WEB);
    expect(BigInt(after)).toBe(BigInt(before) + 1n);
    const mob = await versionOf(api, MOB);
    const archived = await api.archiveProject(MOB);
    expect(archived.version).toBe(String(BigInt(mob) + 1n));
  });
});

describe("the order of checks", () => {
  it("the request before the project: a missing If-Match is 428, a malformed one or a key out of 1–64 is 400 — and nothing is stored", async () => {
    const { local } = storage();
    const { transport, company } = await raw(local, "anna@example.com");
    const del = (version: string, keyText: string, projectId: string = WEB) => caught(transport.deleteProjectIrreversibly(company, NW, projectId, version, keyText, key()));
    expect(facts(await del("", "WEB"))).toEqual({ status: 428, code: "VERSION_CONFLICT" });
    for (const version of ["-1", "04", "1.0", "x", "2147483648"]) expect(facts(await del(version, "WEB")), version).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(facts(await del("0", ""))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(facts(await del("0", "W".repeat(65)))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(facts(await del("0", "WEB", "not-a-uuid"))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(facts(await caught(transport.deleteProjectIrreversibly(company, NW, WEB, "0", "WEB", "not-a-key")))).toMatchObject({ status: 400 });
    expect(facts(await caught(transport.deleteProjectIrreversibly(null, NW, WEB, "0", "WEB", key())))).toEqual({ status: 401, code: "AUTHENTICATION_REQUIRED" });
    expect(stored(local).projectDeletions).toEqual([]);
  });

  it("an account session is refused before anything else", async () => {
    const { local } = storage();
    const { transport, account } = await raw(local, "anna@example.com");
    expect(facts(await caught(transport.deleteProjectIrreversibly(account, NW, WEB, "0", "WEB", key())))).toEqual({ status: 400, code: "TENANT_REQUIRED" });
  });

  it("a project nobody can see, or one the reader is not on, is the concealed 404", async () => {
    const { local } = storage();
    const anna = await inCompany("anna@example.com", local);
    expect(facts(await caught(anna.deleteProjectIrreversibly(NW, NO_SUCH, { version: "0", confirmedProjectKey: "WEB" }, key())))).toEqual({
      status: 404,
      code: "RESOURCE_NOT_FOUND",
    });
    // Tom is a plain company member and not on WEB.
    const tomApi = await inCompany("tom@example.com", local);
    expect(facts(await caught(tomApi.deleteProjectIrreversibly(NW, WEB, { version: "0", confirmedProjectKey: "WEB" }, key())))).toEqual({
      status: 404,
      code: "RESOURCE_NOT_FOUND",
    });
  });

  it("a project MEMBER or VIEWER is 403 SCOPE_DENIED; a project ADMIN who is not a company admin is let through", async () => {
    const { local } = storage();
    const anna = await inCompany("anna@example.com", local);
    const version = await versionOf(anna, WEB);
    const sofiaApi = await inCompany("sofia@example.com", local);
    expect(facts(await caught(sofiaApi.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, key())))).toEqual({
      status: 403,
      code: "SCOPE_DENIED",
    });
    const tomApi = await inCompany("tom@example.com", local);
    expect(facts(await caught(tomApi.deleteProjectIrreversibly(NW, MOB, { version: await versionOf(anna, MOB), confirmedProjectKey: "MOB" }, key())))).toEqual({
      status: 403,
      code: "SCOPE_DENIED",
    });
    const promoted = await sofiaAsWebAdmin(storage().local);
    const accepted = await promoted.api.deleteProjectIrreversibly(NW, WEB, { version: promoted.version, confirmedProjectKey: "WEB" }, key());
    expect(accepted).toMatchObject({ type: "PROJECT_DELETE", state: "RUNNING", tenantId: NW, resourceId: WEB });
  });

  it("the RECOVERY profile: four restrictions refuse everyone, two refuse a project admin who is not a company admin", async () => {
    for (const code of ["PLATFORM_BLOCK", "OWNER_PAUSE", "PAYMENT_DISPUTE", "PENDING_FIRST_PAYMENT"]) {
      const { local, hooks } = storage();
      const anna = await inCompany("anna@example.com", local);
      const version = await versionOf(anna, WEB);
      hooks({ restrict: { [NW]: [code] } });
      const refused = await caught(anna.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, key()));
      expect(facts(refused), code).toEqual({ status: 403, code: "READ_ONLY" });
      expect([...refusalReasons(refused)], code).toEqual([code]);
      expect(stored(local).projectDeletions, code).toEqual([]);
    }
    for (const code of ["PAYMENT_EXPIRED", "OVER_QUOTA"]) {
      const { local, hooks } = storage();
      const { api, version, mobVersion } = await sofiaAsWebAdmin(local);
      hooks({ restrict: { [NW]: [code] } });
      const refused = await caught(api.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, key()));
      expect(facts(refused), code).toEqual({ status: 403, code: "READ_ONLY" });
      expect([...refusalReasons(refused)], code).toEqual([code]);
      // The company admin is not stopped by these two.
      const anna = await inCompany("anna@example.com", local);
      const accepted = await anna.deleteProjectIrreversibly(NW, MOB, { version: mobVersion, confirmedProjectKey: "MOB" }, key());
      expect(accepted.state, code).toBe("RUNNING");
    }
  });

  it("a stale version is 412 before a wrong key's 422, and the key is compared exactly", async () => {
    const { local } = storage();
    const anna = await inCompany("anna@example.com", local);
    const version = await versionOf(anna, WEB);
    const stale = String(BigInt(version) + 5n);
    expect(facts(await caught(anna.deleteProjectIrreversibly(NW, WEB, { version: stale, confirmedProjectKey: "nope" }, key())))).toEqual({
      status: 412,
      code: "VERSION_CONFLICT",
    });
    for (const typed of ["web", "WEB ", " WEB", "WE", "WEBB"]) {
      expect(facts(await caught(anna.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: typed }, key()))), typed).toEqual({
        status: 422,
        code: "CONFIRMATION_REQUIRED",
      });
    }
    expect(stored(local).projectDeletions).toEqual([]);
    expect((await anna.listProjects()).some((project) => project.id === WEB)).toBe(true);
  });
});

describe("the receipt", () => {
  it("the same key and body answer the same operation; the same key with another body is 409 IDEMPOTENCY_CONFLICT; another key while it is deleted is 409 PROJECT_DELETING", async () => {
    const { local } = storage();
    const anna = await inCompany("anna@example.com", local);
    const version = await versionOf(anna, WEB);
    const once = key();
    const first = await anna.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, once);
    const again = await anna.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, once);
    expect(again.id).toBe(first.id);
    expect(stored(local).projectDeletions).toHaveLength(1);
    expect(facts(await caught(anna.deleteProjectIrreversibly(NW, WEB, { version: String(BigInt(version) + 1n), confirmedProjectKey: "WEB" }, once)))).toEqual({
      status: 409,
      code: "IDEMPOTENCY_CONFLICT",
    });
    expect(facts(await caught(anna.deleteProjectIrreversibly(NW, MOB, { version, confirmedProjectKey: "MOB" }, once)))).toEqual({
      status: 409,
      code: "IDEMPOTENCY_CONFLICT",
    });
    expect(facts(await caught(anna.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, key())))).toEqual({
      status: 409,
      code: "PROJECT_DELETING",
    });
    expect(stored(local).projectDeletions).toHaveLength(1);
  });

  it("a lost 202 is stored: the same key answers it, and nothing new starts", async () => {
    const { local, hooks } = storage();
    const anna = await inCompany("anna@example.com", local);
    const version = await versionOf(anna, WEB);
    hooks({ loseAnswer: ["deleteProjectIrreversibly"] });
    const once = key();
    const lost = await caught(anna.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, once));
    expect(lost).toBeInstanceOf(TypeError);
    const replay = await anna.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, once);
    expect(replay).toMatchObject({ state: "RUNNING", resourceId: WEB });
    expect(stored(local).projectDeletions).toHaveLength(1);
  });

  it("a replay is checked again while the project is still being deleted: a restriction since refuses it", async () => {
    const { local, hooks } = storage();
    const anna = await inCompany("anna@example.com", local);
    const version = await versionOf(anna, WEB);
    const once = key();
    await anna.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, once);
    hooks({ restrict: { [NW]: ["OWNER_PAUSE"] }, projectDeletion: { steps: 100, stepMs: 3_600_000 } });
    expect(facts(await caught(anna.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, once)))).toEqual({
      status: 403,
      code: "READ_ONLY",
    });
  });
});

describe("while it is deleted", () => {
  it("the project leaves every read and write, here, in another tab and after a reload — and still holds its place", async () => {
    const { local } = storage();
    const anna = await inCompany("anna@example.com", local);
    const before = projectsUsed(await anna.getTenantQuotas(NW));
    const version = await versionOf(anna, WEB);
    await anna.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, key());

    for (const api of [anna, await inCompany("anna@example.com", local)]) {
      expect((await api.listProjects()).map((project) => project.id)).not.toContain(WEB);
      expect((await api.getProjectStats()).map((stats) => stats.projectId)).not.toContain(WEB);
      expect(facts(await caught(api.getProject(WEB))).code).toBe("NOT_FOUND");
      expect(facts(await caught(api.getIssueByKey("WEB-1"))).code).toBe("NOT_FOUND");
      expect(facts(await caught(api.createIssue(WEB, issue, key()))).code).toBe("NOT_FOUND");
      expect(facts(await caught(api.updateProject(WEB, { name: "x" }))).code).toBe("NOT_FOUND");
      // Its place and its bytes are counted until the deletion ends (api-contract-guard B2).
      expect(projectsUsed(await api.getTenantQuotas(NW))).toBe(before);
    }
  });
});

describe("its key while it is deleted", () => {
  it("is refused to a new project as a key in use until the deletion is done — develop's UNIQUE(tenant_id, project_key) holds it", async () => {
    const { local, hooks } = storage();
    hooks({ projectDeletion: { steps: 1, stepMs: 3_600_000 } });
    const tom = await inCompany("tom@example.com", local, UM);
    // The refusal a key in use gets today.
    const inUse = facts(await caught(tom.createProject({ projectKey: "RND", name: "Research again" })));
    expect(inUse.code).toBe("ALREADY_EXISTS");

    const made = await tom.createProject({ projectKey: "ONE", name: "First" });
    const operation = await tom.deleteProjectIrreversibly(UM, made.id, { version: await versionOf(tom, made.id), confirmedProjectKey: "ONE" }, key());
    expect((await tom.listProjects()).map((project) => project.projectKey)).not.toContain("ONE");
    expect(facts(await caught(tom.createProject({ projectKey: "ONE", name: "First, again" })))).toEqual(inUse);
    expect(facts(await caught(tom.createProject({ projectKey: " one ", name: "First, again" })))).toEqual(inUse);

    // `SUCCEEDED` purges the row, and the key is free.
    expect((await tom.getTenantOperation(UM, operation.id)).state).toBe("SUCCEEDED");
    await expect(tom.createProject({ projectKey: "ONE", name: "First, again" })).resolves.toMatchObject({ projectKey: "ONE" });
  });
});

describe("the operation", () => {
  it("is read by its actor and by a company admin; anybody else gets RESOURCE_NOT_FOUND (TAS-592, develop 38459ba2)", async () => {
    const { local, hooks } = storage();
    hooks({ projectDeletion: { steps: 100, stepMs: 3_600_000 } });
    const { api: sofiaApi, version } = await sofiaAsWebAdmin(local);
    const operation = await sofiaApi.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, key());
    expect((await sofiaApi.getTenantOperation(NW, operation.id)).id).toBe(operation.id);
    const anna = await inCompany("anna@example.com", local);
    expect((await anna.getTenantOperation(NW, operation.id)).id).toBe(operation.id);
    const tomApi = await inCompany("tom@example.com", local);
    expect(facts(await caught(tomApi.getTenantOperation(NW, operation.id)))).toEqual({ status: 404, code: "RESOURCE_NOT_FOUND" });
  });

  it("SUCCEEDED after the hook's reads: the project and everything in it go, and its place is released", async () => {
    const { local, hooks } = storage();
    hooks({ projectDeletion: { steps: 2, stepMs: 3_600_000 } });
    const anna = await inCompany("anna@example.com", local);
    const before = BigInt(projectsUsed(await anna.getTenantQuotas(NW)) ?? "0");
    const operation = await anna.deleteProjectIrreversibly(NW, WEB, { version: await versionOf(anna, WEB), confirmedProjectKey: "WEB" }, key());
    expect((await anna.getTenantOperation(NW, operation.id)).state).toBe("RUNNING");
    const done = await anna.getTenantOperation(NW, operation.id);
    expect(done).toMatchObject({ state: "SUCCEEDED", failureCode: null, resourceId: WEB });
    expect(BigInt(projectsUsed(await anna.getTenantQuotas(NW)) ?? "0")).toBe(before - 1n);
    // After a reload too: the record says DELETED.
    const reloaded = await inCompany("anna@example.com", local);
    expect((await reloaded.listProjects()).map((project) => project.id)).not.toContain(WEB);
    expect(BigInt(projectsUsed(await reloaded.getTenantQuotas(NW)) ?? "0")).toBe(before - 1n);
    expect((await reloaded.getTenantOperation(NW, operation.id)).state).toBe("SUCCEEDED");
    expect(facts(await caught(reloaded.getProject(WEB))).code).toBe("NOT_FOUND");
  });

  it("MANUAL_REVIEW keeps the project hidden and counted, its code INVALID_STATE", async () => {
    const { local, hooks } = storage();
    hooks({ projectDeletion: { steps: 1, stepMs: 3_600_000, outcome: "MANUAL_REVIEW" } });
    const anna = await inCompany("anna@example.com", local);
    const before = projectsUsed(await anna.getTenantQuotas(NW));
    const operation = await anna.deleteProjectIrreversibly(NW, WEB, { version: await versionOf(anna, WEB), confirmedProjectKey: "WEB" }, key());
    expect(await anna.getTenantOperation(NW, operation.id)).toMatchObject({ state: "MANUAL_REVIEW", failureCode: "INVALID_STATE" });
    expect(projectsUsed(await anna.getTenantQuotas(NW))).toBe(before);
    expect((await anna.listProjects()).map((project) => project.id)).not.toContain(WEB);
  });

  it("STALL stays RUNNING; `retrying` names the dependency, and lifting it clears the code", async () => {
    const { local, hooks } = storage();
    hooks({ projectDeletion: { steps: 0, outcome: "STALL", retrying: true } });
    const anna = await inCompany("anna@example.com", local);
    const operation = await anna.deleteProjectIrreversibly(NW, WEB, { version: await versionOf(anna, WEB), confirmedProjectKey: "WEB" }, key());
    expect(await anna.getTenantOperation(NW, operation.id)).toMatchObject({ state: "RUNNING", failureCode: "DEPENDENCY_UNAVAILABLE" });
    hooks({ projectDeletion: { steps: 0, outcome: "STALL" } });
    expect(await anna.getTenantOperation(NW, operation.id)).toMatchObject({ state: "RUNNING", failureCode: null });
    hooks({ projectDeletion: { steps: 0 } });
    expect((await anna.getTenantOperation(NW, operation.id)).state).toBe("SUCCEEDED");
  });
});

describe("GET /projects' deletions (TAS-592, §4.59 R9; develop 38459ba2)", () => {
  it("the route is a company read, the deletions added by the server", () => {
    expect(MOCK_COMPANY_ROUTES.listProjectsWithDeletions).toBe("tenant-read");
  });

  it("names an unfinished deletion to its initiator and to the company's admins, never to a member; done, it goes", async () => {
    const { local, hooks } = storage();
    hooks({ projectDeletion: { steps: 100, stepMs: 3_600_000 } });
    const { api: sofiaApi, version } = await sofiaAsWebAdmin(local);
    const operation = await sofiaApi.deleteProjectIrreversibly(NW, WEB, { version, confirmedProjectKey: "WEB" }, key());
    const running = { projectId: WEB, projectKey: "WEB", name: null, operationId: operation.id, state: "RUNNING", failureCode: null };
    const sofiaList = await sofiaApi.listProjectsWithDeletions();
    expect(sofiaList.deletions).toEqual([running]);
    // Never among the items, and `listProjects` is the same answer's items.
    expect(sofiaList.items.map((project) => project.id)).not.toContain(WEB);
    expect((await sofiaApi.listProjects()).map((project) => project.id)).toEqual(sofiaList.items.map((project) => project.id));
    const anna = await inCompany("anna@example.com", local);
    expect((await anna.listProjectsWithDeletions()).deletions).toEqual([running]);
    const tom = await inCompany("tom@example.com", local);
    expect((await tom.listProjectsWithDeletions()).deletions).toEqual([]);
    // Retrying a dependency: the code; checked by hand: MANUAL_REVIEW; done: none.
    hooks({ projectDeletion: { steps: 0, outcome: "STALL", retrying: true } });
    expect((await anna.listProjectsWithDeletions()).deletions).toEqual([{ ...running, failureCode: "DEPENDENCY_UNAVAILABLE" }]);
    hooks({ projectDeletion: { steps: 0, outcome: "MANUAL_REVIEW" } });
    expect((await anna.listProjectsWithDeletions()).deletions).toEqual([{ ...running, state: "MANUAL_REVIEW", failureCode: "INVALID_STATE" }]);
  });

  it("a SUCCEEDED deletion is named to nobody", async () => {
    const { local, hooks } = storage();
    hooks({ projectDeletion: { steps: 0 } });
    const anna = await inCompany("anna@example.com", local);
    await anna.deleteProjectIrreversibly(NW, WEB, { version: await versionOf(anna, WEB), confirmedProjectKey: "WEB" }, key());
    expect((await anna.listProjectsWithDeletions()).deletions).toEqual([]);
  });
});

describe("the record", () => {
  it("is v19's own store (v20 since it joined TAS-564's v18), written on acceptance and on the end", async () => {
    const { local, hooks } = storage();
    hooks({ projectDeletion: { steps: 1, stepMs: 3_600_000 } });
    const anna = await inCompany("anna@example.com", local);
    expect(stored(local).v).toBe(20);
    const operation = await anna.deleteProjectIrreversibly(NW, WEB, { version: await versionOf(anna, WEB), confirmedProjectKey: "WEB" }, key());
    expect(stored(local).projectDeletions).toMatchObject([{ tenantId: NW, projectId: WEB, operationId: operation.id, phase: "DELETING" }]);
    await anna.getTenantOperation(NW, operation.id);
    expect(stored(local).projectDeletions).toMatchObject([{ phase: "DELETED" }]);
  });
});
