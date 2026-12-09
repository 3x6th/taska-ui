import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { apiErrorFacts, refusalDetailsCode } from "../errors";
import { createLocalLockManager } from "../webSession";
import { MOCK_PROJECT_IDS, MockTaskaApi } from "./MockTaskaApi";
import { MOCK_APP_IDS, MOCK_PLAN_IDS, MOCK_TENANT_HOOKS_KEY, MOCK_TENANT_IDS } from "./MockTenantServer";
import { createCompaniesMockApi } from "./mockCompanies";

/*
 * The companies mock's trusted profile at develop `51aeb232` (TAS-556,
 * docs/ai/API-DIVERGENCE.md «TAS-556», DESIGN.md §4.54): comment and work-log
 * writes under their key and the comment's version, the refused work date,
 * the upload link's lifetime, Disconnect of one company's connection, the
 * two notices for Umbrella's owner, the subscription's terms, and the link
 * rules of the native store. Today's mock keeps the classic profile, and one
 * case of each pins that too.
 */

const NW = MOCK_TENANT_IDS.northwind;
const IN = MOCK_TENANT_IDS.initech;
const UM = MOCK_TENANT_IDS.umbrella;
const WEB = MOCK_PROJECT_IDS.web;

const key = () => crypto.randomUUID();
const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: unknown) => error,
  );
const wire = (error: unknown) => {
  const { status, code, message } = apiErrorFacts(error);
  return { status, code, message };
};
/** The store's own refusals carry no HTTP status (`MockApiError`), as every refusal of today's mock: the code and the words. */
const stored = (error: unknown) => {
  const { code, message } = apiErrorFacts(error);
  return { code, message };
};

function browser() {
  const local = new MemoryStorage();
  const open = () =>
    createCompaniesMockApi({ local, session: new MemoryStorage(), locks: createLocalLockManager(), events: null, latencyMs: 0, ownershipWaitMs: 25 });
  const hooks = (value: Record<string, unknown>) => local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(value));
  return { local, open, hooks };
}

async function inCompany(email: string, tenantId: string) {
  const { open, hooks } = browser();
  const api = open();
  await api.signIn({ email, password: "x" });
  await api.enterCompany(tenantId);
  return { api, hooks };
}

async function anIssue(api: Awaited<ReturnType<typeof inCompany>>["api"], projectId = WEB) {
  const page = await api.listIssues(projectId);
  return page.items;
}

const daysFromToday = (days: number) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

describe("comment writes under a key and a version", () => {
  // The key's checks are the server's (`subresourceWriteOnce`) and answer with a status; the store's do not.
  it("the same key replays the comment; another body under it is 409 ALREADY_EXISTS; none is 400 IDEMPOTENCY_KEY_REQUIRED", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const [issue] = await anIssue(api);
    const first = key();
    const made = await api.addComment(WEB, issue.id, "Replayed once", first);
    await expect(api.addComment(WEB, issue.id, "Replayed once", first)).resolves.toMatchObject({ id: made.id });
    const thread = await api.listComments(WEB, issue.id);
    expect(thread.items.filter((item) => item.body === "Replayed once")).toHaveLength(1);
    expect(wire(await caught(api.addComment(WEB, issue.id, "Another body", first)))).toEqual({
      status: 409,
      code: "ALREADY_EXISTS",
      message: "IDEMPOTENCY_KEY_REUSED",
    });
    expect(wire(await caught(api.addComment(WEB, issue.id, "No key", undefined as unknown as string)))).toEqual({
      status: 400,
      code: "BAD_REQUEST",
      message: "IDEMPOTENCY_KEY_REQUIRED",
    });
    expect(wire(await caught(api.addComment(WEB, issue.id, "Blank key", "  ")))).toMatchObject({ status: 400, message: "INVALID_IDEMPOTENCY_KEY" });
  });

  it("an edit or a delete at a version the comment is no longer at is 409 ABORTED VERSION_CONFLICT; without a version it goes through", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const [issue] = await anIssue(api);
    const made = await api.addComment(WEB, issue.id, "Versioned", key());
    const edited = await api.updateComment(WEB, issue.id, made.id, "Edited once", made.version, key());
    expect(edited.version).toBe(made.version + 1);
    expect(stored(await caught(api.updateComment(WEB, issue.id, made.id, "Stale edit", made.version, key())))).toEqual({
      code: "ABORTED",
      message: "VERSION_CONFLICT",
    });
    expect(stored(await caught(api.deleteComment(WEB, issue.id, made.id, made.version, key())))).toEqual({ code: "ABORTED", message: "VERSION_CONFLICT" });
    // A refusal keeps no receipt: the same key with the version it has now goes through.
    const retried = key();
    await caught(api.updateComment(WEB, issue.id, made.id, "Retried", made.version, retried));
    await expect(api.updateComment(WEB, issue.id, made.id, "Retried", edited.version, retried)).resolves.toMatchObject({ body: "Retried" });
    await expect(api.deleteComment(WEB, issue.id, made.id, null, key())).resolves.toBeUndefined();
  });

  it("today's mock ignores the version, as the classic profile does", async () => {
    window.localStorage.clear();
    const api = new MockTaskaApi();
    await api.login({ email: "anna@example.com", password: "x" });
    const project = (await api.listProjects()).find((item) => item.projectKey === "WEB")!;
    const [issue] = (await api.listIssues(project.id)).items;
    const made = await api.addComment(project.id, issue.id, "Classic", "k-1");
    await api.updateComment(project.id, issue.id, made.id, "Classic, edited", made.version, "k-2");
    await expect(api.updateComment(project.id, issue.id, made.id, "Classic, stale", made.version, "k-3")).resolves.toMatchObject({
      body: "Classic, stale",
    });
  });
});

describe("work-log writes", () => {
  it("a day past tomorrow is 400 INVALID_ARGUMENT with details.code INVALID_WORK_DATE; the key is free again after it", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const [issue] = await anIssue(api);
    const sent = key();
    const refused = await caught(api.addIssueWorklog(WEB, issue.id, { spentMinutes: 30, workDate: daysFromToday(3) }, sent));
    expect(stored(refused)).toEqual({ code: "INVALID_ARGUMENT", message: "INVALID_WORK_DATE" });
    expect(refusalDetailsCode(refused)).toBe("INVALID_WORK_DATE");
    const logged = await api.addIssueWorklog(WEB, issue.id, { spentMinutes: 30, workDate: daysFromToday(0) }, sent);
    await expect(api.addIssueWorklog(WEB, issue.id, { spentMinutes: 30, workDate: daysFromToday(0) }, sent)).resolves.toMatchObject({ id: logged.id });
    expect(wire(await caught(api.updateIssueWorklog(WEB, issue.id, logged.id, { spentMinutes: 45 }, null, undefined as unknown as string)))).toMatchObject({
      status: 400,
      message: "IDEMPOTENCY_KEY_REQUIRED",
    });
    await expect(api.deleteIssueWorklog(WEB, issue.id, logged.id, null, key())).resolves.toBeUndefined();
  });
});

describe("the upload link's lifetime", () => {
  it("is 300 seconds in a company and 900 in today's mock", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const [issue] = await anIssue(api);
    const input = { fileName: "notes.txt", contentType: "text/plain", sizeBytes: 12 };
    await expect(api.createAttachmentUploadUrl(WEB, issue.id, input)).resolves.toMatchObject({ expiresInSeconds: 300 });

    window.localStorage.clear();
    const today = new MockTaskaApi();
    await today.login({ email: "anna@example.com", password: "x" });
    const project = (await today.listProjects()).find((item) => item.projectKey === "WEB")!;
    const [classic] = (await today.listIssues(project.id)).items;
    await expect(today.createAttachmentUploadUrl(project.id, classic.id, input)).resolves.toMatchObject({ expiresInSeconds: 900 });
  });
});

describe("Disconnect of one company's connection", () => {
  it("ends that company's row alone; a tenantId that is not a company id is refused", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    await api.revokeConnectedApp(MOCK_APP_IDS.claude, NW);
    expect((await api.listConnectedApps()).items.map((item) => [item.name, item.tenantId])).toEqual([
      ["ChatGPT", null],
      ["Claude", IN],
    ]);
    expect(stored(await caught(api.revokeConnectedApp(MOCK_APP_IDS.claude, "not-a-company")))).toMatchObject({
      code: "INVALID_ARGUMENT",
      message: "Invalid tenantId",
    });
    await api.revokeConnectedApp(MOCK_APP_IDS.claude, null);
    expect((await api.listConnectedApps()).items.map((item) => item.name)).toEqual(["ChatGPT"]);
  });
});

describe("Umbrella's notices and terms", () => {
  it("its owner's inbox holds the billing and plan-terms notices, each naming the company; another admin's does not", async () => {
    const { api } = await inCompany("tom@example.com", UM);
    const { items } = await api.listNotifications();
    const notices = items.filter((item) => item.notificationType === "BILLING_NOTICE" || item.notificationType === "PLAN_TERMS_NOTICE");
    expect(notices.map((item) => [item.notificationType, item.tenantId, item.issueId, item.projectId])).toEqual([
      ["BILLING_NOTICE", UM, null, null],
      ["PLAN_TERMS_NOTICE", UM, null, null],
    ]);
    // Every row of a company's inbox names it.
    expect(items.every((item) => item.tenantId === UM)).toBe(true);

    const priya = await inCompany("priya@example.com", UM);
    const theirs = await priya.api.listNotifications();
    expect(theirs.items.filter((item) => item.notificationType === "BILLING_NOTICE" || item.notificationType === "PLAN_TERMS_NOTICE")).toEqual([]);
  });

  it("the subscription carries the version in force and the catalogue's announced Team v2, from the paid-through", async () => {
    const { api } = await inCompany("tom@example.com", UM);
    const subscription = await api.getSubscription(UM);
    expect(subscription.currentTerms).toMatchObject({ id: MOCK_PLAN_IDS.teamRetired, code: "mock-team" });
    expect(subscription.announcedTerms).toEqual({
      plan: expect.objectContaining({ id: MOCK_PLAN_IDS.team, code: "mock-team" }),
      effectiveAt: subscription.paidThrough,
    });
    // A free company has none announced.
    const anna = await inCompany("anna@example.com", NW);
    expect((await anna.api.getSubscription(NW)).announcedTerms).toBeNull();
  });
});

describe("the native store's links", () => {
  it("a repeat is the same type in the same direction — RELATES_TO either way round — 409 ALREADY_EXISTS; a missing link's delete is 404", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const [one, two] = await anIssue(api);
    const link = await api.createIssueLink(WEB, one.id, { targetIssueId: two.id, linkType: "RELATES_TO" });
    expect(stored(await caught(api.createIssueLink(WEB, two.id, { targetIssueId: one.id, linkType: "RELATES_TO" })))).toEqual({
      code: "ALREADY_EXISTS",
      message: "ISSUE_LINK_EXISTS",
    });
    // Another type between the same two is another link.
    await expect(api.createIssueLink(WEB, two.id, { targetIssueId: one.id, linkType: "BLOCKS" })).resolves.toMatchObject({ viewLinkType: "BLOCKS" });
    await api.deleteIssueLink(WEB, one.id, link.id);
    expect(stored(await caught(api.deleteIssueLink(WEB, one.id, link.id)))).toEqual({ code: "NOT_FOUND", message: "Issue link not found" });
  });
});
