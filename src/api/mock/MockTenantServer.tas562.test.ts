import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { apiErrorFacts, refusalDetailsCode } from "../errors";
import { createLocalLockManager } from "../webSession";
import { MOCK_PROJECT_IDS, MOCK_PROJECT_TRIGGERS, MockTaskaApi } from "./MockTaskaApi";
import { MOCK_APP_IDS, MOCK_TENANT_IDS } from "./MockTenantServer";
import { addDays, localDateOnly } from "../../lib/worklog";
import { createCompaniesMockApi } from "./mockCompanies";

/*
 * The companies mock's trusted profile at develop `55021b13` (TAS-562,
 * DESIGN.md §4.56 S9 and S11, api-contract-guard BLK-1, BLK-6, BLK-7): the
 * work log's version and `If-Match`, the comment and work-log refusals by
 * `details.code`, and Disconnect by the session's own company or
 * `…/without-tenant`. Today's mock keeps the classic profile, and one case of
 * each pins that too.
 */

const NW = MOCK_TENANT_IDS.northwind;
const IN = MOCK_TENANT_IDS.initech;
const WEB = MOCK_PROJECT_IDS.web;

const key = () => crypto.randomUUID();
const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: unknown) => error,
  );
/** The store's own refusals carry no HTTP status (`MockApiError`): the code, the words and `details.code`. */
const stored = (error: unknown) => {
  const { code, message } = apiErrorFacts(error);
  return { code, message, detailsCode: refusalDetailsCode(error) };
};

async function inNorthwind(email = "anna@example.com") {
  const api = createCompaniesMockApi({
    local: new MemoryStorage(),
    session: new MemoryStorage(),
    locks: createLocalLockManager(),
    events: null,
    latencyMs: 0,
    ownershipWaitMs: 25,
  });
  await api.signIn({ email, password: "x" });
  await api.enterCompany(NW);
  return api;
}

const today = () => new Date().toISOString().slice(0, 10);

describe("the work log's version (BLK-7)", () => {
  it("an entry starts at 1 and an edit moves it on; a stale If-Match is 409 ABORTED VERSION_CONFLICT; none goes through", async () => {
    const api = await inNorthwind();
    const [issue] = (await api.listIssues(WEB)).items;
    const added = await api.addIssueWorklog(WEB, issue.id, { spentMinutes: 30, workDate: today() }, key());
    expect(added.version).toBe(1);
    const page = await api.listIssueWorklogs(WEB, issue.id);
    expect(page.items.find((item) => item.id === added.id)?.version).toBe(1);
    expect(page.maxFutureDays).toBe(1);
    // TAS-564 B11: the last day the service takes — its (UTC) today plus maxFutureDays — and a write past it is refused.
    const tomorrow = new Date(Date.parse(`${today()}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    expect(page.latestWorkDate).toBe(tomorrow);
    await expect(api.addIssueWorklog(WEB, issue.id, { spentMinutes: 5, workDate: tomorrow }, key())).resolves.toMatchObject({ workDate: tomorrow });
    const dayAfter = new Date(Date.parse(`${tomorrow}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    expect(stored(await caught(api.addIssueWorklog(WEB, issue.id, { spentMinutes: 5, workDate: dayAfter }, key())))).toMatchObject({
      detailsCode: "INVALID_WORK_DATE",
    });
    const edited = await api.updateIssueWorklog(WEB, issue.id, added.id, { spentMinutes: 45 }, 1, key());
    expect(edited.version).toBe(2);
    expect(stored(await caught(api.updateIssueWorklog(WEB, issue.id, added.id, { spentMinutes: 50 }, 1, key())))).toEqual({
      code: "ABORTED",
      message: "VERSION_CONFLICT",
      detailsCode: "VERSION_CONFLICT",
    });
    expect(stored(await caught(api.deleteIssueWorklog(WEB, issue.id, added.id, 1, key())))).toMatchObject({ detailsCode: "VERSION_CONFLICT" });
    await expect(api.updateIssueWorklog(WEB, issue.id, added.id, { spentMinutes: 50 }, null, key())).resolves.toMatchObject({ version: 3 });
    await expect(api.deleteIssueWorklog(WEB, issue.id, added.id, 3, key())).resolves.toBeUndefined();
  });

  it("the key is the update's and the delete's last argument: the same key replays the edit and moves the version once", async () => {
    const api = await inNorthwind();
    const [issue] = (await api.listIssues(WEB)).items;
    const added = await api.addIssueWorklog(WEB, issue.id, { spentMinutes: 30, workDate: today() }, key());
    const sent = key();
    const first = await api.updateIssueWorklog(WEB, issue.id, added.id, { spentMinutes: 45 }, 1, sent);
    await expect(api.updateIssueWorklog(WEB, issue.id, added.id, { spentMinutes: 45 }, 1, sent)).resolves.toEqual(first);
    expect((await api.listIssueWorklogs(WEB, issue.id)).items.find((item) => item.id === added.id)?.version).toBe(2);
    expect(apiErrorFacts(await caught(api.deleteIssueWorklog(WEB, issue.id, added.id, 2, undefined as unknown as string)))).toMatchObject({
      status: 400,
      message: "IDEMPOTENCY_KEY_REQUIRED",
    });
  });

  it("an entry gone is 404 RESOURCE_NOT_FOUND, somebody else's 403 RESOURCE_AUTHOR_REQUIRED — the server's words Russian, read by details.code", async () => {
    const api = await inNorthwind();
    const [issue] = (await api.listIssues(WEB)).items;
    const gone = await api.addIssueWorklog(WEB, issue.id, { spentMinutes: 30, workDate: today() }, key());
    const kept = await api.addIssueWorklog(WEB, issue.id, { spentMinutes: 20, workDate: today() }, key());
    await api.deleteIssueWorklog(WEB, issue.id, gone.id, 1, key());
    expect(stored(await caught(api.updateIssueWorklog(WEB, issue.id, gone.id, { spentMinutes: 5 }, 1, key())))).toEqual({
      code: "NOT_FOUND",
      message: "Запись не найдена или удалена",
      detailsCode: "RESOURCE_NOT_FOUND",
    });
    expect(stored(await caught(api.deleteIssueWorklog(WEB, issue.id, gone.id, 1, key())))).toMatchObject({ detailsCode: "RESOURCE_NOT_FOUND" });
    // Sofia, a MEMBER of WEB, on Anna's entry — the same server, signed in again.
    await api.logout();
    await api.signIn({ email: "sofia@example.com", password: "x" });
    await api.enterCompany(NW);
    expect(stored(await caught(api.updateIssueWorklog(WEB, issue.id, kept.id, { spentMinutes: 5 }, 1, key())))).toEqual({
      code: "PERMISSION_DENIED",
      message: "Для изменения записи нужны права автора",
      detailsCode: "RESOURCE_AUTHOR_REQUIRED",
    });
    expect(stored(await caught(api.deleteIssueWorklog(WEB, issue.id, kept.id, 1, key())))).toMatchObject({ detailsCode: "RESOURCE_AUTHOR_REQUIRED" });
  });

  it("a comment with the «entry changed meanwhile» trigger: another session's edit just before the next write, once", async () => {
    const api = await inNorthwind();
    const [issue] = (await api.listIssues(WEB)).items;
    const comment = `Pairing ${MOCK_PROJECT_TRIGGERS.worklogChangedMeanwhile}`;
    const added = await api.addIssueWorklog(WEB, issue.id, { spentMinutes: 30, workDate: today(), comment }, key());
    expect(added.version).toBe(1);
    expect((await api.listIssueWorklogs(WEB, issue.id)).items.find((item) => item.id === added.id)?.version).toBe(1);
    expect(stored(await caught(api.updateIssueWorklog(WEB, issue.id, added.id, { spentMinutes: 45 }, 1, key())))).toMatchObject({
      detailsCode: "VERSION_CONFLICT",
    });
    // Once: the re-read brings 2, and the edit at it goes through.
    expect((await api.listIssueWorklogs(WEB, issue.id)).items.find((item) => item.id === added.id)?.version).toBe(2);
    await expect(api.updateIssueWorklog(WEB, issue.id, added.id, { spentMinutes: 45 }, 2, key())).resolves.toMatchObject({ version: 3 });
    await expect(api.deleteIssueWorklog(WEB, issue.id, added.id, 3, key())).resolves.toBeUndefined();
  });

  // TAS-564 B11, both builds: today's mock states its latestWorkDate too — the reader's today plus one — and refuses past it.
  it("today's mock states its latestWorkDate and refuses a day after it", async () => {
    window.localStorage.clear();
    const classic = new MockTaskaApi();
    await classic.login({ email: "anna@example.com", password: "x" });
    const project = (await classic.listProjects()).find((item) => item.projectKey === "WEB")!;
    const [issue] = (await classic.listIssues(project.id)).items;
    const latest = addDays(localDateOnly(), 1);
    expect((await classic.listIssueWorklogs(project.id, issue.id)).latestWorkDate).toBe(latest);
    await expect(classic.addIssueWorklog(project.id, issue.id, { spentMinutes: 5, workDate: latest }, "k-a")).resolves.toMatchObject({ workDate: latest });
    await expect(classic.addIssueWorklog(project.id, issue.id, { spentMinutes: 5, workDate: addDays(latest, 1) }, "k-b")).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
    });
  });

  it("today's mock ignores the version, as the classic profile does", async () => {
    window.localStorage.clear();
    const classic = new MockTaskaApi();
    await classic.login({ email: "anna@example.com", password: "x" });
    const project = (await classic.listProjects()).find((item) => item.projectKey === "WEB")!;
    const [issue] = (await classic.listIssues(project.id)).items;
    const added = await classic.addIssueWorklog(project.id, issue.id, { spentMinutes: 30, workDate: today() }, "k-1");
    await classic.updateIssueWorklog(project.id, issue.id, added.id, { spentMinutes: 40 }, added.version, "k-2");
    await expect(classic.updateIssueWorklog(project.id, issue.id, added.id, { spentMinutes: 50 }, added.version, "k-3")).resolves.toMatchObject({
      spentMinutes: 50,
    });
  });
});

describe("comment refusals by details.code (BLK-6)", () => {
  it("a comment gone is 404 RESOURCE_NOT_FOUND, somebody else's 403 RESOURCE_AUTHOR_REQUIRED", async () => {
    const api = await inNorthwind();
    const [issue] = (await api.listIssues(WEB)).items;
    const gone = await api.addComment(WEB, issue.id, "Soon gone", key());
    const kept = await api.addComment(WEB, issue.id, "Anna's", key());
    await api.deleteComment(WEB, issue.id, gone.id, gone.version, key());
    expect(stored(await caught(api.updateComment(WEB, issue.id, gone.id, "Edited", gone.version, key())))).toEqual({
      code: "NOT_FOUND",
      message: "Запись не найдена или удалена",
      detailsCode: "RESOURCE_NOT_FOUND",
    });
    await api.logout();
    await api.signIn({ email: "sofia@example.com", password: "x" });
    await api.enterCompany(NW);
    expect(stored(await caught(api.updateComment(WEB, issue.id, kept.id, "Not hers", kept.version, key())))).toEqual({
      code: "PERMISSION_DENIED",
      message: "Для изменения записи нужны права автора",
      detailsCode: "RESOURCE_AUTHOR_REQUIRED",
    });
    expect(stored(await caught(api.deleteComment(WEB, issue.id, kept.id, kept.version, key())))).toMatchObject({ detailsCode: "RESOURCE_AUTHOR_REQUIRED" });
  });
});

describe("Disconnect a company's connection from any web session, or without one (TAS-564 B9)", () => {
  it("another company's connection goes from this company's session too — that one alone", async () => {
    const api = await inNorthwind();
    await api.revokeConnectedApp(MOCK_APP_IDS.claude, IN);
    expect((await api.listConnectedApps()).items.map((item) => [item.name, item.tenantId])).toEqual([
      ["ChatGPT", null],
      ["Claude", NW],
    ]);
    // Its own company's goes too; by id without case.
    await api.revokeConnectedApp(MOCK_APP_IDS.claude, NW.toUpperCase());
    expect((await api.listConnectedApps()).items.map((item) => [item.name, item.tenantId])).toEqual([["ChatGPT", null]]);
  });

  it("…/without-tenant ends the app's company-less connections alone — its company rows stay — from any session", async () => {
    const api = await inNorthwind();
    await api.revokeConnectedAppWithoutTenant(MOCK_APP_IDS.claude);
    expect((await api.listConnectedApps()).items.map((item) => [item.name, item.tenantId])).toEqual([
      ["ChatGPT", null],
      ["Claude", IN],
      ["Claude", NW],
    ]);
    await api.revokeConnectedAppWithoutTenant(MOCK_APP_IDS.chatgpt);
    expect((await api.listConnectedApps()).items.map((item) => item.name)).toEqual(["Claude", "Claude"]);
  });

  it("outside every company a company's connection is ended with the account session (develop 13e240d2)", async () => {
    const outside = createCompaniesMockApi({
      local: new MemoryStorage(),
      session: new MemoryStorage(),
      locks: createLocalLockManager(),
      events: null,
      latencyMs: 0,
      ownershipWaitMs: 25,
    });
    await outside.signIn({ email: "anna@example.com", password: "x" });
    await expect(outside.revokeConnectedApp(MOCK_APP_IDS.claude, NW)).resolves.toBeUndefined();
    expect((await outside.listConnectedApps()).items.map((item) => [item.name, item.tenantId])).toEqual([
      ["ChatGPT", null],
      ["Claude", IN],
    ]);
    await expect(outside.revokeConnectedAppWithoutTenant(MOCK_APP_IDS.chatgpt)).resolves.toBeUndefined();
  });

  it("today's mock: …/without-tenant drops the app's rows that name no company", async () => {
    window.localStorage.clear();
    const classic = new MockTaskaApi();
    await classic.login({ email: "anna@example.com", password: "x" });
    const before = (await classic.listConnectedApps()).items;
    const app = before.find((item) => item.tenantId === null);
    if (!app) throw new Error("seed changed");
    await classic.revokeConnectedAppWithoutTenant(app.appId);
    expect((await classic.listConnectedApps()).items.some((item) => item.appId === app.appId && item.tenantId === null)).toBe(false);
  });
});
