import { expect, test, type Browser, type BrowserContext, type Page, type Request, type Response, type Route } from "@playwright/test";
import {
  Gateway,
  Mailbox,
  Results,
  Secrets,
  Skip,
  allowlistGate,
  codeOf,
  detailsCodeOf,
  field,
  items,
  mailCode,
  mailLink,
  readEnv,
  said,
  secondsLeft,
  type Account,
  type Answer,
  type MailLink,
  type RehearsalEnv,
  type StepContext,
} from "./rehearsal";

/*
 * TAS-537: the companies switch-over window, rehearsed headless against a real
 * gateway — the backend runbook's steps 3 and 4 (docs/b2b/native-rollout-readiness.md)
 * and the story's acceptance. One test, one row per step; a failing step is
 * recorded and the run goes on, a step whose prerequisite failed is SKIP.
 * Everything comes from `TASKA_REHEARSAL_*` (README.md beside this file).
 */

const SUBJECT = {
  invitation: "Your invitation to Taska",
  adminLogin: "Подтверждение входа Taska",
  recovery: "Восстановление аккаунта Taska",
} as const;

interface Company {
  side: "A" | "B";
  owner: Account;
  name: string;
  /** One searchable word, in the issue's summary only. */
  marker: string;
  projectKey: string;
  projectName: string;
  summary: string;
  id?: string;
  operationId?: string;
  projectId?: string;
  issueId?: string;
  issueKey?: string;
  /** The UI's own `POST /tenants`: its key, its exact body, the bearer it used — memory only. */
  creation?: { key: string; body: string; bearer: string };
  /** The owner's tab, inside the company. */
  page?: Page;
}

interface World {
  env: RehearsalEnv;
  gw: Gateway;
  mail: Mailbox;
  secrets: Secrets;
  browser: Browser;
  contexts: BrowserContext[];
  /** The latest account-session bearer each page used on `GET /tenants`. */
  globalBearer: Map<Page, string>;
  route(path: string): string;
}

const esc = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const str = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);
const hashOf = (page: Page) => new URL(page.url()).hash || "(no hash)";
const pathOf = (page: Page) => new URL(page.url()).pathname;
const companyAt = (id: string, rest = "/projects") => new RegExp(`#/c/${esc(id)}${esc(rest)}$`);
const projectsHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Projects" });
const card = (page: Page, projectId: string) => page.locator(`button.project-card[data-project-id="${projectId}"]`);

async function h1(page: Page): Promise<string> {
  const texts = await page.getByRole("heading", { level: 1 }).allInnerTexts();
  return texts.map((text) => text.replace(/\s+/g, " ").trim()).join(" / ") || "(no h1)";
}

/** A response of the page's at a gateway route, or `null` once `timeout` passes — never an unhandled rejection. */
const answerOf = (w: World, page: Page, method: string, route: string | RegExp, timeout = 60_000): Promise<Response | null> =>
  page.waitForResponse((response) => w.gw.isCall(response.request(), method, route), { timeout }).catch(() => null);

const requestOf = (w: World, page: Page, method: string, route: string | RegExp, timeout = 60_000): Promise<Request | null> =>
  page.waitForRequest((request) => w.gw.isCall(request, method, route), { timeout }).catch(() => null);

async function jsonOf(response: Response | null): Promise<unknown> {
  if (response === null) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function open(w: World): Promise<{ context: BrowserContext; page: Page }> {
  const context = await w.browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  w.contexts.push(context);
  const page = await context.newPage();
  watchGlobalBearer(w, page);
  return { context, page };
}

/** Remembers the account session's bearer from the page's own `GET /tenants`. */
function watchGlobalBearer(w: World, page: Page) {
  page.on("request", (request) => {
    if (!w.gw.isCall(request, "GET", "/tenants")) return;
    void w.gw.bearerOf(request).then((bearer) => {
      if (bearer !== null) w.globalBearer.set(page, bearer);
    });
  });
}

/* ------------------------------------------------------------ UI pieces */

async function signIn(w: World, s: StepContext, page: Page, account: Account) {
  await page.goto(w.route("/login"));
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  const answered = answerOf(w, page, "POST", "/auth/web-sessions", 30_000);
  await page.locator("form button[type=submit]").click();
  s.note(`${account.role}: POST /auth/web-sessions → ${await w.gw.saidOf(await answered)}`);
}

/** Where a sign-in landed: «not in a company yet», the picker, or a company's Projects. */
async function landed(page: Page): Promise<string> {
  const none = page.getByRole("heading", { level: 1, name: /not in a company yet/ });
  const picker = page.getByRole("heading", { level: 1, name: "Choose a company" });
  await expect(none.or(picker).or(projectsHeading(page)).first()).toBeVisible({ timeout: 30_000 });
  return `«${await h1(page)}» at ${hashOf(page)}`;
}

/** The FREE company's creation from the picker's «Create a company», as the reader does it. */
async function createCompany(w: World, s: StepContext, page: Page, company: Company) {
  await page.getByRole("link", { name: "Create a company" }).first().click();
  const name = page.getByLabel("Company name");
  await expect(name).toBeVisible();
  await name.fill(company.name);
  s.check(await page.getByRole("radio", { name: "Free" }).isChecked(), `${company.side}: the form opens with Free chosen`);
  const sent = requestOf(w, page, "POST", "/tenants");
  await page.getByRole("button", { name: "Create company" }).click();
  const request = await sent;
  if (request === null) throw new Error("the UI sent no POST /tenants");
  const bearer = await w.gw.bearerOf(request);
  const key = request.headers()["idempotency-key"] ?? "";
  const body = request.postData() ?? "";
  const response = await request.response();
  const json = await jsonOf(response);
  company.id = str(field(json, "tenant", "id"));
  company.operationId = str(field(json, "operation", "id"));
  s.check(
    response?.status() === 202 && company.id !== undefined && company.operationId !== undefined,
    `${company.side}: POST /tenants ${body} → ${await w.gw.saidOf(response)}, tenant ${company.id ?? "—"}, operation ${company.operationId ?? "—"}`,
  );
  s.check(key !== "" && bearer !== null, `${company.side}: the request carried an Idempotency-Key and a bearer (kept in memory)`);
  if (bearer !== null && key !== "") company.creation = { key, body, bearer };
  if (company.id === undefined) return;
  await expect(page).toHaveURL(companyAt(company.id), { timeout: 120_000 });
  await expect(projectsHeading(page)).toBeVisible({ timeout: 120_000 });
  s.check(true, `${company.side}: entered — «${await h1(page)}», title «${await page.title()}», ${hashOf(page)}`);
  company.page = page;
}

async function createProjectAndIssue(w: World, s: StepContext, company: Company) {
  const page = s.need(company.page, `${company.side}'s owner inside the company (S2/S4)`);
  const id = s.need(company.id, `company ${company.side} (S2/S4)`);
  await page.goto(w.route(`/c/${id}/projects`));
  await expect(projectsHeading(page)).toBeVisible();
  await page.getByRole("button", { name: "New project" }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByRole("textbox", { name: "Key", exact: true }).fill(company.projectKey);
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(company.projectName);
  const created = answerOf(w, page, "POST", "/projects");
  await dialog.getByRole("button", { name: "Create project" }).click();
  const project = await created;
  const projectJson = await jsonOf(project);
  company.projectId = str(field(projectJson, "id"));
  s.check(
    (project?.ok() ?? false) && company.projectId !== undefined,
    `${company.side}: POST /projects ${company.projectKey} → ${await w.gw.saidOf(project)}, project ${company.projectId ?? "—"}`,
  );
  if (company.projectId === undefined) return;
  await card(page, company.projectId).click();
  await expect(page).toHaveURL(companyAt(id, `/projects/${company.projectId}/board`));
  await page.getByRole("button", { name: "New", exact: true }).click();
  const issueDialog = page.getByRole("dialog", { name: "New issue" });
  await issueDialog.getByLabel("Summary").fill(company.summary);
  const issueCreated = answerOf(w, page, "POST", `/projects/${company.projectId}/issues`);
  await issueDialog.getByRole("button", { name: "Create issue" }).click();
  const issue = await issueCreated;
  const issueJson = await jsonOf(issue);
  company.issueId = str(field(issueJson, "id"));
  company.issueKey = str(field(issueJson, "issueKey"));
  s.check(
    (issue?.ok() ?? false) && company.issueId !== undefined && company.issueKey !== undefined,
    `${company.side}: POST /projects/{${company.side} project}/issues → ${await w.gw.saidOf(issue)}, issue ${company.issueId ?? "—"}, key ${company.issueKey ?? "—"}`,
  );
  await expect(page.getByText(company.marker).first()).toBeVisible();
  s.check(true, `${company.side}: the board shows the issue with marker ${company.marker}`);
  await s.shot(page, `${company.side}-board`);
}

/** Company › Members → «Invite a member», as the owner does it. */
async function invite(w: World, s: StepContext, company: Company, account: Account, withProject: boolean): Promise<boolean> {
  const page = s.need(company.page, `${company.side}'s owner inside the company`);
  const id = s.need(company.id, `company ${company.side}`);
  await page.goto(w.route(`/c/${id}/company/members`));
  await expect(page.getByRole("heading", { level: 2, name: /^Members/ })).toBeVisible();
  await page.getByRole("button", { name: "Invite a member" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite a member" });
  await dialog.getByLabel("Email").fill(account.email);
  if (withProject) {
    const projectName = s.need(company.projectId ? company.projectName : null, `${company.side}'s project (S5)`);
    await dialog.locator(".company-invite-project-label").filter({ hasText: projectName }).click();
  }
  const answered = answerOf(w, page, "POST", `/tenants/${id}/invitations`);
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  const response = await answered;
  const ok = s.check(
    response?.ok() ?? false,
    `${company.side} invites ${account.role}${withProject ? " with its project" : ""}: POST /tenants/{${company.side}}/invitations → ${await w.gw.saidOf(response)}`,
  );
  if (ok) await expect(dialog).toHaveCount(0);
  return ok;
}

/** The invitation mail for `account` naming `company`, as a link on the app's origin. */
async function invitationLink(w: World, account: Account, company: Company, label: string, after: Set<string>): Promise<MailLink> {
  const body = await w.mail.waitFor({
    label,
    what: "the whole invitation link",
    to: account,
    subject: SUBJECT.invitation,
    contains: [company.name],
    after,
    timeoutMs: w.mail.harness ? 180_000 : 600_000,
  });
  return mailLink(body, w.env.appUrl, w.secrets);
}

/** The mailed link's own origin against the app's: FAIL on the stand, LOCAL-LIMIT on a loopback backend. */
function checkMailedOrigin(w: World, s: StepContext, link: MailLink, who: string): void {
  s.checkOrLocalLimit(link.origin === new URL(w.env.appUrl).origin, `${who}: the mailed link's origin is ${link.origin}`);
}

/** Opens a mailed `/join` link exactly as mailed, on the app's origin; answers the preview's summary. */
async function openJoinLink(w: World, s: StepContext, page: Page, link: MailLink, who: string): Promise<void> {
  checkMailedOrigin(w, s, link, who);
  const previewed = answerOf(w, page, "POST", "/tenant-invitations/preview", 30_000);
  const navigation = await page.goto(link.url);
  s.note(`${who}: ${new URL(link.url).pathname}?token=… → ${navigation?.status() ?? "?"} at ${pathOf(page)}; preview → ${await w.gw.saidOf(await previewed)}`);
  s.check(!page.url().includes(link.token), `${who}: the token left the address (${pathOf(page)}${hashOf(page)})`);
}

/** A signed-in account accepts: «Join company», then «Open company» into it. */
async function joinSignedIn(w: World, s: StepContext, page: Page, link: MailLink, company: Company, who: string) {
  const id = s.need(company.id, `company ${company.side}`);
  await openJoinLink(w, s, page, link, who);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(new RegExp(`invited to join ${esc(company.name)}`));
  const accepted = answerOf(w, page, "POST", "/tenant-invitations/accept");
  await page.getByRole("button", { name: "Join company" }).click();
  s.check((await accepted)?.ok() ?? false, `${who}: POST /tenant-invitations/accept → ${await w.gw.saidOf(await accepted)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(new RegExp(`You joined ${esc(company.name)}`));
  await page.getByRole("button", { name: "Open company" }).click();
  await expect(page).toHaveURL(companyAt(id));
  if (company.projectId) await expect(card(page, company.projectId)).toBeVisible();
  s.check(true, `${who}: in company ${company.side} — «${await h1(page)}», ${hashOf(page)}`);
}

/**
 * The bearer a tab's company session uses, from its own `GET /projects` on a
 * reload of Projects — one the gateway answered with success, so it is neither
 * a request the reload itself cancelled nor a stale bearer an idle tab sent
 * before renewing it.
 */
async function tabBearer(w: World, page: Page, companyId: string): Promise<string | null> {
  const target = w.route(`/c/${companyId}/projects`);
  if (page.url() !== target) {
    await page.goto(target);
    await expect(projectsHeading(page)).toBeVisible();
  }
  const answered = page
    .waitForResponse((response) => response.ok() && w.gw.isCall(response.request(), "GET", "/projects"), { timeout: 30_000 })
    .catch(() => null);
  await page.reload();
  const response = await answered;
  await expect(projectsHeading(page)).toBeVisible();
  return response === null ? null : w.gw.bearerOf(response.request());
}

async function switchTo(page: Page, company: Company) {
  await page.locator(".company-switcher-trigger").click();
  await page.getByRole("dialog", { name: "Companies" }).getByRole("link", { name: new RegExp(`^${esc(company.name)}`) }).click();
}

async function switcherNames(page: Page): Promise<string[]> {
  await page.locator(".company-switcher-trigger").click();
  const dialog = page.getByRole("dialog", { name: "Companies" });
  await expect(dialog.getByRole("link").first()).toBeVisible();
  const names = await dialog.getByRole("link").allInnerTexts();
  await page.keyboard.press("Escape");
  return names
    .map((name) => name.replace(/\s+/g, " ").trim())
    .filter((name) => !["Manage company", "All companies", "Create a company"].includes(name));
}

/* ------------------------------------------------------------- isolation */

/** Everything identifying a company's data, but what a request itself named. */
function foreignValues(company: Company, except: string[] = []): Array<[string, string]> {
  const named: Array<[string, string | undefined]> = [
    [`${company.side} company id`, company.id],
    [`${company.side} company name`, company.name],
    [`${company.side} project id`, company.projectId],
    [`${company.side} project name`, company.projectName],
    [`${company.side} issue id`, company.issueId],
    [`${company.side} issue key`, company.issueKey],
    [`${company.side} marker`, company.marker],
  ];
  return named.filter((entry): entry is [string, string] => entry[1] !== undefined && !except.includes(entry[1]));
}

const leaks = (body: string, company: Company, except: string[] = []) =>
  foreignValues(company, except)
    .filter(([, value]) => body.includes(value))
    .map(([label]) => label);

/** A route with the run's ids named, for the table. */
function routeLabel(route: string, companies: Company[]): string {
  let label = route;
  for (const company of companies) {
    for (const [name, value] of [
      ["project", company.projectId],
      ["issue", company.issueId],
      ["key", company.issueKey],
      ["marker", company.marker],
    ] as const) {
      if (value) label = label.split(value).join(`{${company.side} ${name}}`);
    }
    if (company.id) label = label.split(company.id).join(`{${company.side}}`);
  }
  return label;
}

/**
 * The reads the UI makes for list, counter, search and by-id, with a company
 * session's bearer, against the other company's data — each 404 beside the
 * same read of the caller's own project, issue or key answered 200, so the
 * 404 is a difference the company makes and not a route that fails for all.
 */
async function foreignReadsByApi(w: World, s: StepContext, who: string, bearer: string, own: Company, foreign: Company) {
  const ownId = s.need(own.id, `company ${own.side}`);
  const ownProject = s.need(own.projectId, `${own.side}'s project`);
  const ownIssue = s.need(own.issueId, `${own.side}'s issue`);
  const ownKey = s.need(own.issueKey, `${own.side}'s issue key`);
  const fp = s.need(foreign.projectId, `${foreign.side}'s project`);
  const fi = s.need(foreign.issueId, `${foreign.side}'s issue`);
  const fk = s.need(foreign.issueKey, `${foreign.side}'s issue key`);
  const fid = s.need(foreign.id, `company ${foreign.side}`);
  const both = [own, foreign];
  const cases: Array<{ route: string; status: number; code?: string; except?: string[]; extra?: (answer: Answer) => [boolean, string] }> = [
    {
      route: "/projects",
      status: 200,
      extra: (answer) => {
        const ids = items(answer).map((item) => field(item, "id"));
        return [ids.includes(ownProject) && !ids.includes(fp), `${ids.length} project(s), ${own.side}'s listed, ${foreign.side}'s not`];
      },
    },
    { route: `/projects/${ownProject}`, status: 200 },
    { route: `/projects/${fp}`, status: 404, except: [fp] },
    { route: `/projects/${ownProject}/context`, status: 200 },
    { route: `/projects/${fp}/context`, status: 404, except: [fp] },
    { route: `/projects/${ownProject}/issues`, status: 200 },
    { route: `/projects/${fp}/issues`, status: 404, except: [fp] },
    { route: `/projects/${ownProject}/board`, status: 200 },
    { route: `/projects/${fp}/board`, status: 404, except: [fp] },
    { route: `/tenants/${ownId}/projects/${ownProject}/task-quota`, status: 200 },
    { route: `/tenants/${ownId}/projects/${fp}/task-quota`, status: 404, except: [fp] },
    {
      route: `/issues/search?query=${own.marker}`,
      status: 200,
      extra: (answer) => {
        const keys = items(answer).map((item) => field(item, "issueKey"));
        return [keys.includes(own.issueKey), `own marker finds ${keys.length} hit(s)`];
      },
    },
    {
      route: `/issues/search?query=${foreign.marker}`,
      status: 200,
      except: [foreign.marker],
      extra: (answer) => [items(answer).length === 0, `${items(answer).length} hit(s), totalCount ${String(field(answer.json, "totalCount"))}`],
    },
    { route: `/issues/${ownIssue}`, status: 200 },
    { route: `/issues/${fi}`, status: 404, except: [fi] },
    { route: `/issues/by-key/${ownKey}`, status: 200 },
    { route: `/issues/by-key/${fk}`, status: 404, except: [fk] },
    { route: `/tenants/${fid}`, status: 403, code: "TENANT_MISMATCH", except: [fid] },
  ];
  for (const item of cases) {
    const answer = await w.gw.call("GET", item.route, { bearer });
    const leaked = leaks(answer.text, foreign, item.except);
    const [extraOk, extraText] = item.extra ? item.extra(answer) : [true, ""];
    const ok = answer.status === item.status && (item.code === undefined || codeOf(answer) === item.code) && leaked.length === 0 && extraOk;
    s.check(
      ok,
      `${who} GET ${routeLabel(item.route, both)} → ${said(answer)} (want ${item.status}${item.code ? ` ${item.code}` : ""})` +
        `${extraText ? `; ${extraText}` : ""}${leaked.length ? `; LEAK: ${leaked.join(", ")}` : ""}`,
    );
  }
}

/** The same questions through the tab's own UI: list, counter, search, and the other company's ids in the address. */
async function foreignReadsInUi(w: World, s: StepContext, page: Page, own: Company, foreign: Company, tab: string) {
  const ownId = s.need(own.id, `company ${own.side}`);
  const ownProject = s.need(own.projectId, `${own.side}'s project`);
  const fp = s.need(foreign.projectId, `${foreign.side}'s project`);
  const fi = s.need(foreign.issueId, `${foreign.side}'s issue`);
  const fk = s.need(foreign.issueKey, `${foreign.side}'s issue key`);
  const both = [own, foreign];

  await page.goto(w.route(`/c/${ownId}/projects`));
  await expect(card(page, ownProject)).toBeVisible();
  await expect(page.locator(".project-card.skeleton-card")).toHaveCount(0);
  const keys = await page.locator("button.project-card .key-badge").allInnerTexts();
  s.check(keys.includes(own.projectKey) && !keys.includes(foreign.projectKey), `${tab} list: project keys [${keys.join(", ")}]`);
  const counter = (await page.locator(".projects-heading p").innerText()).replace(/\s+/g, " ").trim();
  s.check(/^1 project\b/.test(counter) && counter.includes(own.name) && !counter.includes(foreign.name), `${tab} counter: «${counter}»`);

  const search = page.getByRole("combobox", { name: /Search issues/ });
  const results = page.getByRole("listbox", { name: "Issue search results" });
  const foreignSearch = page
    .waitForResponse((r) => w.gw.isCall(r.request(), "GET", "/issues/search") && r.url().includes(foreign.marker), { timeout: 30_000 })
    .catch(() => null);
  await search.fill(foreign.marker);
  const foreignAnswer = await foreignSearch;
  await page.waitForTimeout(800);
  const foreignOptions = await results.getByRole("option").allInnerTexts().catch(() => [] as string[]);
  s.check(
    foreignAnswer?.status() === 200 && !foreignOptions.some((option) => option.includes(fk) || option.includes(foreign.marker)),
    `${tab} search for ${foreign.side}'s marker: ${await w.gw.saidOf(foreignAnswer)}, ${foreignOptions.length} option(s) shown`,
  );
  const ownSearch = page
    .waitForResponse((r) => w.gw.isCall(r.request(), "GET", "/issues/search") && r.url().includes(own.marker), { timeout: 30_000 })
    .catch(() => null);
  await search.fill(own.marker);
  const ownAnswer = await ownSearch;
  const ownOption = results.getByRole("option").filter({ hasText: own.issueKey ?? own.marker });
  const found = await expect(ownOption.first())
    .toBeVisible({ timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  s.check(found, `${tab} search for its own marker: ${await w.gw.saidOf(ownAnswer)}, its issue ${found ? "offered" : "NOT offered"}`);
  await s.shot(page, `${tab}-search`);
  await search.fill("");
  await page.keyboard.press("Escape");

  for (const [path, label] of [
    [`/c/${ownId}/projects/${fp}/board`, "foreign project board"],
    [`/c/${ownId}/projects/${fp}/issues/${fi}`, "foreign issue"],
    [`/c/${ownId}/browse/${fk}`, "foreign issue key"],
  ] as const) {
    const seen: string[] = [];
    let wrong = 0;
    const listener = (response: Response) => {
      const route = w.gw.routeOf(response.url());
      if (route === null || ![fp, fi, fk].some((value) => route.includes(value))) return;
      if (response.status() !== 404) wrong += 1;
      seen.push(`${response.request().method()} ${routeLabel(route, both)} → ${response.status()} (req ${response.headers()["x-request-id"] ?? "—"})`);
    };
    // The address loaded afresh, as a pasted link is: an in-app move could be
    // answered from a 404 the tab already holds for the same project.
    await page.goto(w.route(path));
    page.on("response", listener);
    const first = page
      .waitForResponse((r) => {
        const route = w.gw.routeOf(r.url());
        return route !== null && [fp, fi, fk].some((value) => route.includes(value));
      }, { timeout: 30_000 })
      .catch(() => null);
    await page.reload();
    await first;
    await page.waitForTimeout(2500);
    page.off("response", listener);
    const body = await page.locator("body").innerText();
    const leaked = leaks(body, foreign, [fp, fi, fk]);
    s.check(seen.length > 0 && wrong === 0, `${tab} ${label} (${routeLabel(path, both)}): ${seen.join("; ") || "no request named it"}`);
    s.check(leaked.length === 0, `${tab} ${label}: the page shows ${leaked.length ? `LEAK ${leaked.join(", ")}` : "none of its data"} — «${await h1(page)}» at ${routeLabel(hashOf(page), both)}`);
    await s.shot(page, `${tab}-${label}`);
  }
}

/* ------------------------------------------------------------------ test */

test("companies switch-over window (TAS-537)", async ({ browser }) => {
  test.setTimeout(2 * 60 * 60 * 1000);
  const env = readEnv();
  const secrets = new Secrets();
  for (const account of [env.ownerA, env.ownerB, env.member, env.invitee, env.admin]) secrets.add(account?.password);
  if (env.mailbox.mode === "harness") secrets.add(env.mailbox.key);
  const w: World = {
    env,
    gw: new Gateway(env, secrets),
    mail: new Mailbox(env, secrets),
    secrets,
    browser,
    contexts: [],
    globalBearer: new Map(),
    route: (path) => `${env.appUrl}/#${path}`,
  };
  const results = new Results(env, secrets);
  console.log(`Rehearsal ${env.tag}: app ${env.appUrl}, api ${env.apiUrl}, mailbox ${env.mailbox.mode}, output ${env.out}`);

  const word = env.tag.toLowerCase().replace(/[^a-z0-9]/g, "");
  const letters = env.tag.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/[0-9]/g, (digit) => "ABCDEFGHIJ"[Number(digit)]).slice(0, 6);
  const company = (side: "A" | "B", owner: Account): Company => ({
    side,
    owner,
    name: `Rehearsal ${side} ${env.tag}`,
    marker: `rhm${word}${side.toLowerCase()}`,
    projectKey: `R${side}${letters}`,
    projectName: `Rehearsal project ${side} ${env.tag}`,
    summary: `Rehearsal issue rhm${word}${side.toLowerCase()}`,
  });
  const A = company("A", env.ownerA);
  const B = company("B", env.ownerB);
  const invitations: Array<{ account: Account; company: Company }> = [];
  const baseline = await w.mail.mark().catch(() => new Set<string>());

  let memberTabA: Page | undefined;
  let memberTabB: Page | undefined;
  let inviteePage: Page | undefined;
  let memberJoinedA = false;
  let memberJoinedB = false;

  let stillClassic = false;
  await results.step("S0", "Classic login and refresh refused (API)", async (s) => {
    const login = await w.gw.call("POST", "/auth/login", { body: { email: env.ownerA.email, password: env.ownerA.password } });
    if (login.status === 200) {
      // The stand has not been switched: nothing after this is meaningful, and
      // the run would spend fresh accounts on it. The pair it just issued is
      // registered as secrets first, so no row can carry it.
      stillClassic = true;
      const refreshToken = str(field(login.json, "refreshToken"));
      secrets.add(str(field(login.json, "accessToken")));
      secrets.add(refreshToken);
      s.check(false, `POST /auth/login with OWNER_A's real credentials → ${said(login)}: the gateway still signs in the classic way — the stand is not switched`);
      // docs/contract/openapi.yml has no classic logout (the UI's own sign-out
      // only forgets the pair), so there is nothing to call to end it.
      s.note(
        `${refreshToken ? "it issued a refresh token" : "it issued no refresh token"}; the contract offers no classic logout route, ` +
          `so what it issued stays alive until it expires (access token expiresIn ${String(field(login.json, "expiresIn") ?? "—")} s)`,
      );
      return;
    }
    s.check(
      login.status === 403 && codeOf(login) === "SESSION_REQUIRED" && !login.text.includes("accessToken"),
      `POST /auth/login with OWNER_A's real credentials → ${said(login)}, ${login.text.includes("accessToken") ? "carries an accessToken" : "no accessToken"}`,
    );
    const refresh = await w.gw.call("POST", "/auth/refresh", { body: { refreshToken: `rehearsal-${env.tag}-not-a-token` } });
    s.check(
      refresh.status === 403 && codeOf(refresh) === "SESSION_REQUIRED" && !refresh.text.includes("accessToken"),
      `POST /auth/refresh → ${said(refresh)}`,
    );
  });
  if (stillClassic) {
    results.write();
    throw new Error(
      `S0: classic POST /auth/login answered 200 — the stand is still classic. The rehearsal runs only after the switch-over ` +
        `(runbook step 3). No other step was run, so the accounts can serve the real run. See ${env.out}/results.md`,
    );
  }

  await results.step("S1", "Owner A signs in on the web (companies build)", async (s) => {
    const { page } = await open(w);
    A.page = page;
    await signIn(w, s, page, env.ownerA);
    s.check(true, `OWNER_A landed on ${await landed(page)}`);
    await s.shot(page, "owner-a-signed-in");
  });

  await results.step("S2", "Owner A creates a FREE company in the UI and enters it", async (s) => {
    const page = s.need(A.page, "owner A signed in (S1)");
    A.page = undefined;
    await createCompany(w, s, page, A);
    await s.shot(page, "company-a-entered");
  });

  await results.step("S3", "Idempotent replay: same key → same company; new key → 409; the UI's refusal", async (s) => {
    const creation = s.need(A.creation, "the UI's POST /tenants (S2)");
    const tenantId = s.need(A.id, "company A (S2)");
    const replay = await w.gw.call("POST", "/tenants", { bearer: creation.bearer, raw: creation.body, headers: { "Idempotency-Key": creation.key } });
    const replayTenant = str(field(replay.json, "tenant", "id"));
    const replayOperation = str(field(replay.json, "operation", "id"));
    s.check(
      replay.status === 202 && replayTenant === tenantId && replayOperation === A.operationId,
      `replay with the same key and body → ${said(replay)}, tenant ${replayTenant === tenantId ? "same" : (replayTenant ?? "—")}, operation ${replayOperation === A.operationId ? "same" : (replayOperation ?? "—")}`,
    );
    const listed = async (when: string) => {
      const list = await w.gw.call("GET", "/tenants", { bearer: creation.bearer });
      const ids = items(list).map((item) => field(item, "id"));
      s.check(list.status === 200 && ids.length === 1 && ids[0] === tenantId, `GET /tenants ${when} → ${said(list)}, ${ids.length} company(ies)`);
    };
    await listed("after the replay");
    const fresh = await w.gw.call("POST", "/tenants", { bearer: creation.bearer, raw: creation.body, headers: { "Idempotency-Key": crypto.randomUUID() } });
    s.check(
      fresh.status === 409 && codeOf(fresh) === "FREE_ELIGIBILITY_USED",
      `the same body with a new key → ${said(fresh)} (want 409 FREE_ELIGIBILITY_USED); details ${JSON.stringify(field(fresh.json, "details") ?? null)}`,
    );
    await listed("after the new key");

    const page = s.need(A.page, "owner A's tab");
    await page.goto(w.route("/companies/new"));
    await expect(page.getByLabel("Company name")).toBeVisible();
    await page.getByLabel("Company name").fill(`${A.name} second`);
    const free = page.getByRole("radio", { name: "Free" });
    s.note(`the UI offers Free again: enabled ${await free.isEnabled()}, chosen ${await free.isChecked()}`);
    const answered = answerOf(w, page, "POST", "/tenants", 30_000);
    await page.getByRole("button", { name: "Create company" }).click();
    const ui = await w.gw.answerOf(await answered);
    const alert = page.getByRole("alert");
    await expect(alert).toBeVisible();
    const alertText = (await alert.innerText()).replace(/\s+/g, " ").trim();
    const usedNote = await page.getByText(/used your one free company/).count();
    s.check(
      ui.status === 409 && ui.code === "FREE_ELIGIBILITY_USED" && alertText.includes("not created") && !/#\/c\//.test(page.url()),
      `the UI's own attempt → ${ui.said} (want 409 FREE_ELIGIBILITY_USED); it says «${alertText}»${usedNote ? " and «You’ve used your one free company…»" : ""}; it stays on ${hashOf(page)}`,
    );
    await s.shot(page, "ui-free-refused");
    await page.getByRole("button", { name: "Cancel" }).click();
    await listed("after the UI's attempt");
  });

  await results.step("S4", "Owner B signs in (separate browser) and creates a FREE company", async (s) => {
    const { page } = await open(w);
    await signIn(w, s, page, env.ownerB);
    s.check(true, `OWNER_B landed on ${await landed(page)}`);
    await createCompany(w, s, page, B);
    await s.shot(page, "company-b-entered");
  });

  await results.step("S5", "Each owner creates one project and one issue carrying a unique marker", async (s) => {
    let ran = 0;
    for (const side of [A, B]) {
      if (side.page === undefined || side.id === undefined) {
        s.note(`${side.side}: not run — needs company ${side.side} (S2/S4)`);
        continue;
      }
      ran += 1;
      await createProjectAndIssue(w, s, side);
    }
    if (ran === 0) s.need(null, "either company (S2/S4)");
  });

  await results.step("S6", "Delivery allowlist gate (operator)", async (s) => {
    const ids = [A.id, B.id].filter((id): id is string => id !== undefined);
    s.need(ids.length > 0 ? ids : null, "a company (S2/S4)");
    s.note(`companies: A ${A.id ?? "—"}, B ${B.id ?? "—"}`);
    s.check(true, await allowlistGate(env, ids));
  });

  await results.step("S7", "A invites MEMBER (existing account); MEMBER accepts by the mailed link", async (s) => {
    const before = await w.mail.mark();
    if (!(await invite(w, s, A, env.member, true))) return;
    invitations.push({ account: env.member, company: A });
    const link = await invitationLink(w, env.member, A, "invite-member-a", before);
    s.check(true, `the invitation mail reached MEMBER, naming ${A.name}`);
    const { page } = await open(w);
    await signIn(w, s, page, env.member);
    s.note(`MEMBER landed on ${await landed(page)}`);
    await joinSignedIn(w, s, page, link, A, "MEMBER");
    memberTabA = page;
    memberJoinedA = true;
    await s.shot(page, "member-in-a");
  });

  await results.step("S8", "B invites MEMBER (second company) and INVITEE (new account through the link)", async (s) => {
    s.need(B.page && B.id ? true : null, "company B (S4)");
    const before = await w.mail.mark();
    if (await invite(w, s, B, env.member, B.projectId !== undefined)) {
      invitations.push({ account: env.member, company: B });
      const link = await invitationLink(w, env.member, B, "invite-member-b", before);
      s.check(true, `the invitation mail reached MEMBER, naming ${B.name}`);
      const tab = memberTabA ? await memberTabA.context().newPage() : (await open(w)).page;
      if (memberTabA) watchGlobalBearer(w, tab);
      else await signIn(w, s, tab, env.member);
      await joinSignedIn(w, s, tab, link, B, "MEMBER");
      memberTabB = tab;
      memberJoinedB = true;
      const names = await switcherNames(tab);
      s.check(
        names.some((name) => name.startsWith(A.name)) === memberJoinedA && names.some((name) => name.startsWith(B.name)),
        `MEMBER's switcher lists ${names.length} companies: ${names.join(" · ")}`,
      );
    }

    const beforeInvitee = await w.mail.mark();
    if (!(await invite(w, s, B, env.invitee, B.projectId !== undefined))) return;
    invitations.push({ account: env.invitee, company: B });
    const link = await invitationLink(w, env.invitee, B, "invite-invitee-b", beforeInvitee);
    s.check(true, `the invitation mail reached INVITEE, naming ${B.name}`);
    const { page } = await open(w);
    await openJoinLink(w, s, page, link, "INVITEE");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(new RegExp(`invited to join ${esc(B.name)}`));
    await page.getByLabel("Name").fill(`Invitee ${env.tag}`);
    await page.getByLabel("New password").fill(env.invitee.password);
    await page.getByLabel(/I agree to Ladzu.s terms of service/).check();
    const accepted = answerOf(w, page, "POST", "/tenant-invitations/accept");
    await page.getByRole("button", { name: "Create account and join" }).click();
    s.check((await accepted)?.ok() ?? false, `INVITEE: POST /tenant-invitations/accept (new identity) → ${await w.gw.saidOf(await accepted)}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(new RegExp(`You joined ${esc(B.name)}`));
    await s.shot(page, "invitee-joined");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/#\/login$/);
    await page.getByLabel("Email").fill(env.invitee.email);
    await page.getByLabel("Password", { exact: true }).fill(env.invitee.password);
    const signedIn = answerOf(w, page, "POST", "/auth/web-sessions", 30_000);
    await page.locator("form button[type=submit]").click();
    s.note(`INVITEE: POST /auth/web-sessions → ${await w.gw.saidOf(await signedIn)}`);
    const where = await landed(page);
    if (!/#\/c\//.test(page.url())) await page.getByRole("list", { name: "Companies" }).getByRole("link", { name: new RegExp(`^${esc(B.name)}`) }).click();
    await expect(page).toHaveURL(companyAt(B.id ?? ""));
    if (B.projectId) await expect(card(page, B.projectId)).toBeVisible();
    s.check(true, `INVITEE signed in with the password chosen on the join form; landed on ${where}, in company B`);
    inviteePage = page;
  });

  await results.step("S9", "Session switching: MEMBER's two tabs keep two companies; the switcher works", async (s) => {
    const tabA = s.need(memberJoinedA ? memberTabA : null, "MEMBER in company A (S7)");
    const tabB = s.need(memberJoinedB ? memberTabB : null, "MEMBER in company B (S8)");
    const a = s.need(A.id, "company A");
    const b = s.need(B.id, "company B");
    for (const [tab, own, other, label] of [
      [tabA, A, B, "tab 1"],
      [tabB, B, A, "tab 2"],
    ] as const) {
      await tab.goto(w.route(`/c/${own.id}/projects`));
      const ownProject = s.need(own.projectId, `${own.side}'s project`);
      await expect(card(tab, ownProject)).toBeVisible();
      s.check((other.projectId ? await card(tab, other.projectId).count() : 0) === 0, `${label} (${own.side}): only ${own.side}'s project — «${await h1(tab)}», title «${await tab.title()}»`);
      await card(tab, ownProject).click();
      await expect(tab.getByText(own.marker).first()).toBeVisible();
      s.check((await tab.getByText(other.marker).count()) === 0, `${label} (${own.side}): its board shows ${own.side}'s issue and not ${other.side}'s`);
      await s.shot(tab, `${label}-${own.side}`);
    }
    await tabB.goto(w.route(`/c/${b}/projects`));
    await expect(projectsHeading(tabB)).toBeVisible();
    await switchTo(tabB, A);
    await expect(tabB).toHaveURL(companyAt(a));
    await expect(card(tabB, A.projectId ?? "")).toBeVisible();
    s.check((await card(tabB, B.projectId ?? "-").count()) === 0, "tab 2 switched to A by the switcher: A's project, not B's");
    await switchTo(tabB, B);
    await expect(tabB).toHaveURL(companyAt(b));
    await expect(card(tabB, B.projectId ?? "")).toBeVisible();
    s.check((await card(tabB, A.projectId ?? "-").count()) === 0, "tab 2 switched back to B: B's project, not A's");
    await tabA.reload();
    await expect(tabA).toHaveURL(new RegExp(`#/c/${esc(a)}/`));
    await tabA.goto(w.route(`/c/${a}/projects`));
    await expect(card(tabA, A.projectId ?? "")).toBeVisible();
    s.check((await card(tabA, B.projectId ?? "-").count()) === 0, "tab 1 still holds A after tab 2's switches and a reload");
  });

  await results.step("S10", "Foreign reads refused: list, counter, search and direct ids — UI and API", async (s) => {
    const tabA = s.need(memberJoinedA ? memberTabA : null, "MEMBER in company A (S7)");
    const tabB = s.need(memberJoinedB ? memberTabB : null, "MEMBER in company B (S8)");
    await foreignReadsInUi(w, s, tabA, A, B, "MEMBER tab A");
    await foreignReadsInUi(w, s, tabB, B, A, "MEMBER tab B");
    // A bearer not captured is a FAIL, not a SKIP: the API half is a security check.
    for (const [who, tab, own, other] of [
      ["MEMBER@A", tabA, A, B],
      ["MEMBER@B", tabB, B, A],
    ] as const) {
      const bearer = await tabBearer(w, tab, s.need(own.id, `company ${own.side}`));
      s.check(bearer !== null, `${who}: the tab's company bearer captured from a GET /projects that succeeded`);
      if (bearer !== null) await foreignReadsByApi(w, s, who, bearer, own, other);
    }
    for (const [owner, own, other] of [
      ["OWNER_A@A", A, B],
      ["OWNER_B@B", B, A],
    ] as const) {
      const page = own.page;
      if (page === undefined || own.id === undefined) {
        s.note(`${owner}: not run — no owner tab`);
        continue;
      }
      const bearer = await tabBearer(w, page, own.id);
      if (bearer === null) s.check(false, `${owner}: no company bearer seen on a GET /projects that succeeded`);
      else await foreignReadsByApi(w, s, owner, bearer, own, other);
    }
  });

  await results.step("S11", "Revocation: a revoked invitation's link is refused; a removed member loses the company", async (s) => {
    const a = s.need(A.id, "company A (S2)");
    const ownerPage = s.need(A.page, "owner A's tab");
    // (a) An invitation revoked before it is used.
    const invitee = inviteePage;
    if (invitee === undefined) s.note("(a) not run — needs INVITEE's account (S8)");
    else {
      const before = await w.mail.mark();
      if (await invite(w, s, A, env.invitee, false)) {
        invitations.push({ account: env.invitee, company: A });
        const link = await invitationLink(w, env.invitee, A, "invite-invitee-a", before);
        s.check(true, `(a) the invitation mail reached INVITEE, naming ${A.name}`);
        const revoke = ownerPage.getByRole("button", { name: `Revoke the invitation to ${env.invitee.email}` });
        await revoke.click();
        const revoked = answerOf(w, ownerPage, "DELETE", new RegExp(`^/tenants/${esc(a)}/invitations/`));
        await ownerPage.locator(".company-member-confirm").getByRole("button", { name: "Revoke" }).click();
        s.check((await revoked)?.ok() ?? false, `(a) A revokes it: DELETE /tenants/{A}/invitations/{id} → ${await w.gw.saidOf(await revoked)}`);
        await expect(ownerPage.locator(".company-member-row").filter({ hasText: env.invitee.email })).toHaveCount(0);
        await openJoinLink(w, s, invitee, link, "INVITEE (revoked link)");
        await expect(invitee.getByRole("heading", { level: 1 }).first())
          .toBeVisible({ timeout: 15_000 })
          .catch(() => undefined);
        const title = await h1(invitee);
        const offered = await invitee.getByRole("button", { name: /Join company|Create account and join/ }).count();
        s.check(
          /doesn.t work|expired|already accepted|can.t be used/.test(title) && offered === 0,
          `(a) the revoked link in INVITEE's browser: «${title}», ${offered} join button(s)`,
        );
        await s.shot(invitee, "revoked-link");
      }
    }

    // (b) A member removed while their tab is open in the company.
    const tabA = memberJoinedA ? memberTabA : undefined;
    if (tabA === undefined) {
      s.note("(b) not run — needs MEMBER in company A (S7)");
      return;
    }
    // A bearer not captured is a FAIL, not a SKIP: this half is a security check.
    const oldBearer = await tabBearer(w, tabA, a);
    s.check(oldBearer !== null, "(b) MEMBER tab A's company bearer captured from a GET /projects that succeeded");
    if (oldBearer === null) return;
    const lifetime = secondsLeft(oldBearer);
    s.note(`(b) that bearer ${lifetime === null ? "carries no readable exp" : `expires in ${lifetime} s`}`);

    // What is proved is the gateway reading membership live on every request
    // (403 PERMISSION_DENIED, details.code MEMBERSHIP_INACTIVE) — removal does
    // not revoke the member's company sessions. A 401 would only say the
    // session is dead, which the UI itself can cause by revoking its own
    // company session once it learns the company is gone. So MEMBER's browser
    // (both tabs share the context and its storage) is cut off from the
    // gateway from the capture until the API checks are done.
    const memberContext = tabA.context();
    const toGateway = (url: URL) => url.origin === w.gw.base.origin;
    let heldBack = 0;
    const cut = (route: Route) => {
      heldBack += 1;
      return route.abort("internetdisconnected");
    };
    await memberContext.route(toGateway, cut);
    try {
      const beforeRead = await w.gw.call("GET", "/projects", { bearer: oldBearer });
      s.check(beforeRead.status === 200, `(b) before the removal MEMBER's company-A bearer reads GET /projects → ${said(beforeRead)}`);
      await ownerPage.goto(w.route(`/c/${a}/company/members`));
      const row = ownerPage.locator(".company-member-row").filter({ hasText: env.member.email });
      await row.getByRole("button", { name: /^Remove / }).click();
      const removed = answerOf(w, ownerPage, "DELETE", new RegExp(`^/tenants/${esc(a)}/members/`));
      await ownerPage.locator(".company-member-confirm").getByRole("button", { name: "Remove" }).click();
      s.check((await removed)?.ok() ?? false, `(b) A removes MEMBER: DELETE /tenants/{A}/members/{id} → ${await w.gw.saidOf(await removed)}`);
      await expect(row).toHaveCount(0, { timeout: 90_000 });
      await s.shot(ownerPage, "member-removed");

      const sentAt = Date.now();
      const afterRead = await w.gw.call("GET", "/projects", { bearer: oldBearer });
      const leftAtSend = secondsLeft(oldBearer, sentAt);
      const leaked = leaks(afterRead.text, A);
      if (leftAtSend !== null && leftAtSend <= 0) {
        // Never a PASS: an expired bearer is refused whatever the membership says.
        s.check(
          false,
          `(b) inconclusive — MEMBER's company-A bearer had expired ${-leftAtSend} s before it was replayed (GET /projects → ${said(afterRead)}); bearer expired, rerun`,
        );
      } else {
        s.check(
          afterRead.status === 403 && detailsCodeOf(afterRead) === "MEMBERSHIP_INACTIVE" && leaked.length === 0,
          `(b) MEMBER's old company-A bearer after the removal, still unexpired: GET /projects → ${said(afterRead)} ` +
            `(want 403 PERMISSION_DENIED with details.code MEMBERSHIP_INACTIVE)${leaked.length ? `; LEAK ${leaked.join(", ")}` : ""}`,
        );
      }

      const account = w.globalBearer.get(tabA) ?? (memberTabB ? w.globalBearer.get(memberTabB) : undefined);
      s.check(account !== undefined, "(b) MEMBER's account bearer seen on the UI's own GET /tenants");
      if (account !== undefined) {
        const accountLeft = secondsLeft(account);
        const stale = accountLeft !== null && accountLeft <= 0 ? ` — the account bearer had expired ${-accountLeft} s before; rerun` : "";
        const list = await w.gw.call("GET", "/tenants", { bearer: account });
        const ids = items(list).map((item) => field(item, "id"));
        s.check(
          list.status === 200 && !ids.includes(a),
          `(b) MEMBER's GET /tenants → ${said(list)}, ${ids.length} company(ies), A ${ids.includes(a) ? "still listed" : "gone"}${stale}`,
        );
        const session = await w.gw.call("POST", "/auth/tenant-sessions", {
          bearer: account,
          body: { tenantId: a },
          headers: { "Idempotency-Key": crypto.randomUUID() },
        });
        s.check(
          session.status === 403 && codeOf(session) === "MEMBERSHIP_INACTIVE",
          `(b) a new company-A session for MEMBER: POST /auth/tenant-sessions → ${said(session)} (want 403 MEMBERSHIP_INACTIVE)${stale}`,
        );
      }
    } finally {
      await memberContext.unroute(toGateway, cut).catch(() => undefined);
      s.note(`(b) MEMBER's browser was cut off from the gateway from the capture to here; ${heldBack} of its request(s) held back`);
    }

    const answers: string[] = [];
    const listener = (response: Response) => {
      const route = w.gw.routeOf(response.url());
      if (route !== null && response.status() >= 400) answers.push(`${response.request().method()} ${routeLabel(route, [A, B])} → ${response.status()}`);
    };
    tabA.on("response", listener);
    await tabA.reload();
    const refused = tabA.getByRole("heading", { level: 1, name: /no longer have access|Choose a company|not in a company yet/ });
    await expect(refused).toBeVisible({ timeout: 30_000 }).catch(() => undefined);
    tabA.off("response", listener);
    const title = await h1(tabA);
    const shown = A.projectId ? await card(tabA, A.projectId).count() : 0;
    s.check(
      /no longer have access|Choose a company|not in a company yet/.test(title) && shown === 0,
      `(b) MEMBER's tab A on its next read: «${title}» at ${routeLabel(hashOf(tabA), [A, B])}; refusals ${answers.join("; ") || "none seen"}`,
    );
    await s.shot(tabA, "member-tab-a-after-removal");
    if (memberJoinedB && memberTabB && B.id) {
      await memberTabB.goto(w.route(`/c/${B.id}/projects`));
      await memberTabB.reload();
      await expect(projectsHeading(memberTabB)).toBeVisible();
      if (B.projectId) await expect(card(memberTabB, B.projectId)).toBeVisible();
      const names = await switcherNames(memberTabB);
      s.check(!names.some((name) => name.startsWith(A.name)), `(b) MEMBER's tab B still works; its switcher lists: ${names.join(" · ")}`);
    }
  });

  await results.step("S13", "Ladzu Admin: GLOBAL_ADMIN with password and emailed code; a non-admin is refused", async (s) => {
    const adminUrl = s.need(env.adminUrl, "TASKA_REHEARSAL_ADMIN_URL");
    const admin = s.need(env.admin, "TASKA_REHEARSAL_ADMIN_EMAIL/PASSWORD");
    const { page } = await open(w);
    const failures: Array<Promise<{ status: number; detail: string | null; text: string }>> = [];
    page.on("response", (response) => {
      const route = w.gw.routeOf(response.url());
      if (route === null || response.status() < 400) return;
      failures.push(
        w.gw.answerOf(response).then((answer) => ({ ...answer, text: `${response.request().method()} ${route} → ${answer.said}` })),
      );
    });
    await page.goto(adminUrl);
    await expect(page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();
    await page.getByLabel("Email").fill(admin.email);
    await page.getByLabel("Password", { exact: true }).fill(admin.password);
    const before = await w.mail.mark();
    const started = answerOf(w, page, "POST", "/auth/web-sessions", 30_000);
    await page.locator("form button[type=submit]").click();
    s.note(`ADMIN: POST /auth/web-sessions → ${await w.gw.saidOf(await started)}`);
    await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toBeVisible();
    await s.shot(page, "admin-code-step");
    const body = await w.mail.waitFor({
      label: "admin-code",
      what: "the 8-digit sign-in code",
      to: admin,
      subject: SUBJECT.adminLogin,
      after: before,
      timeoutMs: w.mail.harness ? 180_000 : 600_000,
    });
    const code = mailCode(body);
    w.secrets.add(code);
    s.check(true, "the code mail reached ADMIN");
    await page.getByLabel("Code").fill(code);
    const verified = answerOf(w, page, "POST", /^\/auth\/mfa\/challenges\/[^/]+\/verify$/, 30_000);
    await page.getByRole("button", { name: "Verify" }).click();
    const verify = await verified;
    const verifyJson = await jsonOf(verify);
    s.check(
      verify?.ok() ?? false,
      `ADMIN: POST /auth/mfa/challenges/{id}/verify → ${await w.gw.saidOf(verify)}, mfaVerified ${String(field(verifyJson, "mfaVerified"))}, administrative ${String(field(verifyJson, "administrative"))}`,
    );
    await expect(page.getByRole("navigation", { name: "Administration" })).toBeVisible();
    s.check(true, `the console shell is drawn — «${await h1(page)}» at ${hashOf(page)}`);
    const dataLoaded = await expect(page)
      .toHaveURL(/#\/data\/[^/]+\/[^/]+$/, { timeout: 20_000 })
      .then(() => true)
      .catch(() => false);
    const failed = await Promise.all(failures);
    const dataText = `the Data section ${dataLoaded ? "opened a table" : "did not open a table"}; failed calls: ${failed.map((item) => item.text).join("; ") || "none"}`;
    // A local stack runs no admin-service and declares no trust edges to it, so
    // its routes are answered 404, 503 or a bare 403 PERMISSION_DENIED past the
    // gateway; only those are LOCAL-LIMIT. A refusal the gateway explains in
    // `details.code` — ADMIN_SCOPE_DENIED, the request's own shape — is not
    // about the stack, and fails here as it would on the stand.
    const missingService = (item: { status: number; detail: string | null }) =>
      item.status === 404 || item.status === 503 || (item.status === 403 && item.detail === null);
    if (failed.length > 0 && failed.every(missingService)) {
      s.checkOrLocalLimit(dataLoaded, `${dataText}${env.local ? " — admin-service is not in a local stack" : ""}`);
    } else s.check(dataLoaded && failed.length === 0, dataText);
    await s.shot(page, "admin-console");

    const other = await open(w);
    await other.page.goto(adminUrl);
    await expect(other.page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();
    await other.page.getByLabel("Email").fill(env.member.email);
    await other.page.getByLabel("Password", { exact: true }).fill(env.member.password);
    const beforeMember = await w.mail.mark();
    await other.page.locator("form button[type=submit]").click();
    const refusal = other.page.getByRole("heading", { name: /can.t open Ladzu Admin/ });
    const refusedShown = await expect(refusal)
      .toBeVisible({ timeout: 30_000 })
      .then(() => true)
      .catch(() => false);
    const shell = await other.page.getByRole("navigation", { name: "Administration" }).count();
    s.check(refusedShown && shell === 0, `MEMBER at Ladzu Admin: «${await h1(other.page)}», console shell ${shell ? "DRAWN" : "absent"}`);
    if (w.mail.harness) {
      await other.page.waitForTimeout(5000);
      const codes = (await w.mail.poll()).filter(
        (mail) => !beforeMember.has(mail.messageId) && mail.subject === SUBJECT.adminLogin && mail.to.toLowerCase().includes(env.member.email.toLowerCase()),
      );
      s.check(codes.length === 0, `no sign-in code was mailed to MEMBER (${codes.length})`);
    }
    await s.shot(other.page, "admin-refuses-member");
  });

  await results.step("S14", "Password recovery for MEMBER: the mailed link resets the password, which then signs in", async (s) => {
    const { page } = await open(w);
    await page.goto(w.route("/login"));
    await page.getByLabel("Email").fill(env.member.email);
    await page.getByRole("link", { name: "Forgot your password?" }).click();
    await expect(page).toHaveURL(/#\/forgot-password$/);
    s.check((await page.getByLabel("Email").inputValue()) === env.member.email, "«Forgot your password?» carries the typed address");
    const before = await w.mail.mark();
    const requested = answerOf(w, page, "POST", "/auth/password-recovery", 30_000);
    await page.getByRole("button", { name: "Send reset link" }).click();
    s.note(`POST /auth/password-recovery → ${await w.gw.saidOf(await requested)}`);
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    const body = await w.mail.waitFor({
      label: "recovery-member",
      what: "the whole password reset link",
      to: env.member,
      subject: SUBJECT.recovery,
      after: before,
      timeoutMs: w.mail.harness ? 180_000 : 600_000,
    });
    const link = mailLink(body, env.appUrl, w.secrets);
    s.check(true, `the recovery mail reached MEMBER; its link's path is ${new URL(link.url).pathname}`);
    checkMailedOrigin(w, s, link, "the recovery mail");

    const navigation = await page.goto(link.url);
    const status = navigation?.status() ?? 0;
    if (!s.check(status > 0 && status < 400, `the mailed link opened on the app's origin: ${new URL(link.url).pathname}?token=… → HTTP ${status}`)) {
      s.check(false, `the reset page is not served at ${new URL(link.url).pathname} — nothing to set a password in; the rest of the step was not run`);
      await s.shot(page, "reset-link-page");
      return;
    }
    const form = await expect(page.getByRole("heading", { level: 1, name: "Choose a new password" }))
      .toBeVisible({ timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    if (!s.check(form, `the reset form at ${pathOf(page)}${hashOf(page)}: «${await h1(page)}»`)) {
      await s.shot(page, "reset-link-page");
      return;
    }
    s.check(!page.url().includes(link.token), "the token left the address");
    await s.shot(page, "reset-form");
    const newPassword = `Rh1!${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
    w.secrets.add(newPassword);
    await page.getByLabel("New password").fill(newPassword);
    const completed = answerOf(w, page, "POST", "/auth/password-recovery/complete", 30_000);
    await page.getByRole("button", { name: "Set new password" }).click();
    s.check((await completed)?.ok() ?? false, `POST /auth/password-recovery/complete → ${await w.gw.saidOf(await completed)}`);
    await expect(page).toHaveURL(/#\/login$/);
    await expect(page.getByText("Password reset. Sign in with your email and new password.")).toBeVisible();
    await page.getByLabel("Email").fill(env.member.email);
    await page.getByLabel("Password", { exact: true }).fill(env.member.password);
    const old = answerOf(w, page, "POST", "/auth/web-sessions", 30_000);
    await page.locator("form button[type=submit]").click();
    const oldAnswer = await old;
    await expect(page.getByRole("alert")).toBeVisible();
    s.check(!(oldAnswer?.ok() ?? true), `the old password is refused: ${await w.gw.saidOf(oldAnswer)}, «${(await page.getByRole("alert").innerText()).trim()}»`);
    await page.getByLabel("Password", { exact: true }).fill(newPassword);
    const fresh = answerOf(w, page, "POST", "/auth/web-sessions", 30_000);
    await page.locator("form button[type=submit]").click();
    s.check((await fresh)?.ok() ?? false, `the new password signs in: ${await w.gw.saidOf(await fresh)}, landed on ${await landed(page)}`);
    await s.shot(page, "member-after-reset");
  });

  await results.step("S12", "Private delivery: each mail only to its addressee, no company named in another's mail", async (s) => {
    if (!w.mail.harness) throw new Skip("file mode: the run cannot read every mail");
    await w.mail.poll();
    const accounts = [env.ownerA, env.ownerB, env.member, env.invitee, ...(env.admin ? [env.admin] : [])];
    const roleOf = (to: string) => accounts.find((account) => to.toLowerCase().includes(account.email.toLowerCase()))?.role ?? null;
    const markers = [A, B].flatMap((side) => [side.name, side.id].filter((value): value is string => value !== undefined));
    const run = [...w.mail.seen.values()].filter(
      (mail) => !baseline.has(mail.messageId) && (roleOf(mail.to) !== null || markers.some((value) => mail.body.includes(value))),
    );
    const tally = new Map<string, number>();
    for (const mail of run) {
      const key = `${mail.subject} → ${roleOf(mail.to) ?? "UNKNOWN ADDRESS"}`;
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
    s.note(`${run.length} mail(s) of this run: ${[...tally].map(([key, count]) => `${key} ×${count}`).join("; ") || "none"}`);
    const strangers = run.filter((mail) => roleOf(mail.to) === null);
    s.check(strangers.length === 0, `no mail of this run went to an address outside its accounts (${strangers.length})`);
    for (const mail of run.filter((item) => item.subject === SUBJECT.invitation)) {
      const role = roleOf(mail.to);
      const named = [A, B].filter((side) => mail.body.includes(side.name));
      const expected = invitations.some((invitation) => invitation.account.role === role && named.includes(invitation.company));
      s.check(expected && named.length === 1, `invitation to ${role ?? "UNKNOWN"} names ${named.map((side) => side.side).join("+") || "no company"} — ${expected ? "as invited" : "NOT INVITED"}`);
    }
    for (const invitation of invitations) {
      const got = run.some(
        (mail) => mail.subject === SUBJECT.invitation && roleOf(mail.to) === invitation.account.role && mail.body.includes(invitation.company.name),
      );
      s.check(got, `${invitation.account.role}'s invitation to ${invitation.company.side} was delivered to ${invitation.account.role}`);
    }
    for (const [own, other] of [
      [A, B],
      [B, A],
    ] as const) {
      const about = run.filter((mail) => mail.body.includes(own.name) || (own.id !== undefined && mail.body.includes(own.id)));
      const leaked = about.filter((mail) => leaks(mail.body, other).length > 0);
      s.check(leaked.length === 0, `${about.length} mail(s) about ${own.side} name nothing of ${other.side} (${leaked.length})`);
    }
  });

  await results.step("S99a", "PAT re-issue (operator, outside this script)", async () => {
    throw new Skip("operator step: issue new restricted PATs after the switch-over — not driven by this script");
  });
  await results.step("S99b", "OAuth client reconnect (operator, outside this script)", async () => {
    throw new Skip("operator step: reconnect the agreed OAuth client (claude.ai) — not driven by this script");
  });

  for (const context of w.contexts) await context.close().catch(() => undefined);
  results.write();
  console.log(`Results: ${env.out}/results.md`);
  expect(results.failed(), `failed steps — see ${env.out}/results.md`).toEqual([]);
});
