import { writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { adminUrl, enterAdminCode, enterAdminPassword, signInToAdmin } from "./adminApp";

// Credential presentation is covered by Vitest. One test here issues a mock PAT
// to measure its field and never reads the value; visual recordings are off so
// no check can retain one.
test.use({ screenshot: "off", trace: "off", video: "off" });
const STORE = "taska.mockAdminGrants.v1";
const NORTHWIND = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const grants = (page: Page) => page.getByRole("list", { name: "Your integration grants" });
const dialog = (page: Page) => page.getByRole("dialog");
async function open(page: Page) {
  await signInToAdmin(page, "mark@example.com", "/integration-grants");
  await expect(page.getByRole("heading", { level: 2, name: "Your integration grants" })).toBeVisible();
  await expect(grants(page).getByRole("heading", { name: "Read-only reporting" })).toBeVisible();
}
async function oauth(page: Page, name: string) {
  await page.getByRole("button", { name: "Create grant", exact: true }).click();
  await dialog(page).getByLabel("Name", { exact: true }).fill(name);
  await dialog(page).getByLabel("Type", { exact: true }).selectOption("OAUTH");
  await dialog(page).getByLabel("OAuth client ID", { exact: true }).fill("a-separate-oauth-client");
  await dialog(page).getByRole("checkbox", { name: "Northwind", exact: true }).check();
  await dialog(page).getByRole("button", { name: "Review permissions" }).click();
}
async function stored(page: Page, name: string) {
  return page.evaluate(({ key, name }) => {
    const state = JSON.parse(localStorage.getItem(key)!) as { grants: Array<{ id: string; name: string; kind: string; scope: { kind: string; tenantIds: string[] }; level: string; manageGlobalAccounts: boolean; expiresAt: string; revoked: boolean }> };
    return state.grants.find(grant => grant.name === name);
  }, { key: STORE, name });
}

test("the new section requires completed email MFA; grants show their actual limits, expiry and revoke state", async ({ page }) => {
  await page.goto(adminUrl("/integration-grants"));
  await enterAdminPassword(page);
  await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create grant", exact: true })).toHaveCount(0);
  await enterAdminCode(page);
  await expect(grants(page)).toBeVisible();
  const read = grants(page).getByRole("listitem").filter({ hasText: "Read-only reporting" });
  await expect(read).toContainText("Selected companies (2)");
  await expect(read).toContainText("Cannot manage global accounts");
  await expect(read).toContainText("Grant ID:");
  await expect(page.getByRole("button", { name: "Replace Expired audit" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Revoke Expired audit" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Revoke Revoked automation" })).toHaveCount(0);
});

test("selected companies never become platform; OAuth creation shows names and IDs before sending", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Create grant", exact: true }).click();
  await expect(dialog(page).getByRole("button", { name: "Review permissions" })).toBeDisabled();
  await expect(dialog(page).getByRole("radio", { name: "Read", exact: true })).toBeChecked();
  await dialog(page).getByLabel("Name", { exact: true }).fill("Browser OAuth grant");
  await dialog(page).getByLabel("Type", { exact: true }).selectOption("OAUTH");
  await dialog(page).getByLabel("OAuth client ID", { exact: true }).fill("browser-oauth");
  await dialog(page).getByLabel("Expires in days").fill("7");
  await dialog(page).getByRole("checkbox", { name: "Northwind", exact: true }).check();
  await dialog(page).getByRole("button", { name: "Review permissions" }).click();
  await expect(dialog(page)).toContainText(`Northwind (${NORTHWIND})`);
  await expect(dialog(page)).toContainText("New lifetime: 7 days from acceptance of this change.");
  await dialog(page).getByRole("button", { name: "Create grant", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  const row = await stored(page, "Browser OAuth grant");
  expect(row?.scope).toEqual({ kind: "TENANT_SET", tenantIds: [NORTHWIND] });
  expect(row?.manageGlobalAccounts).toBe(false);
  await expect(page.getByRole("status")).toContainText(`Grant ID: ${row?.id}`);
});

test("PAT replacement keeps kind fixed and requires explicit platform + Change + account-management confirmation", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Replace Read-only reporting" }).click();
  await expect(dialog(page).getByLabel("Type", { exact: true })).toBeDisabled();
  await dialog(page).getByRole("radio", { name: "Entire platform" }).check();
  await dialog(page).getByRole("radio", { name: "Change", exact: true }).check();
  await dialog(page).getByRole("checkbox", { name: "Manage global accounts" }).check();
  await dialog(page).getByRole("radio", { name: "Read", exact: true }).check();
  await dialog(page).getByRole("radio", { name: "Change", exact: true }).check();
  await expect(dialog(page).getByRole("checkbox", { name: "Manage global accounts" })).not.toBeChecked();
  await dialog(page).getByRole("checkbox", { name: "Manage global accounts" }).check();
  await dialog(page).getByLabel("Expires in days").fill("60");
  await dialog(page).getByRole("button", { name: "Review permissions" }).click();
  await expect(dialog(page)).toContainText("Entire platform · Change");
  await expect(dialog(page)).toContainText("Can manage global accounts");
  await dialog(page).getByRole("button", { name: "Replace grant", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await stored(page, "Read-only reporting")).toMatchObject({ kind: "PAT", scope: { kind: "PLATFORM", tenantIds: [] }, level: "MODIFY", manageGlobalAccounts: true });
  await expect(page.getByLabel("Integration token")).toHaveCount(0);
});

test("OAuth replacement requires the original client again and warns about invalidating the connection on confirmation", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Replace Operations OAuth" }).click();
  await expect(dialog(page).getByLabel("OAuth client ID")).toBeEmpty();
  await dialog(page).getByLabel("OAuth client ID").fill("wrong-client");
  await dialog(page).getByRole("button", { name: "Review permissions" }).click();
  await expect(dialog(page)).toContainText("Replacing this grant invalidates its OAuth connection");
  await dialog(page).getByRole("button", { name: "Replace grant", exact: true }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("not accepted");
  await dialog(page).getByLabel("OAuth client ID").fill("ops-console");
  await dialog(page).getByRole("button", { name: "Review permissions" }).click();
  await dialog(page).getByRole("button", { name: "Replace grant", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
});

test("an expired grant can be revoked with one confirmation, without pretending that it was editable", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Revoke Expired audit" }).click();
  await expect(dialog(page)).toContainText("Grant ID:");
  await expect(dialog(page).getByRole("button", { name: "Review permissions" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Revoke grant", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect((await stored(page, "Expired audit"))?.revoked).toBe(true);
});

test("a lost OAuth creation is retained in session memory and resumes without another grant", async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ loseAnswer: ["createAdminIntegrationGrant"] })));
  await oauth(page, "Lost response grant");
  await dialog(page).getByRole("button", { name: "Create grant", exact: true }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("outcome is unknown");
  await dialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Create grant", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Replace Read-only reporting" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Revoke Read-only reporting" })).toBeDisabled();
  await expect(grants(page).getByRole("heading", { name: "Lost response grant" })).toBeVisible();
  const before = (await stored(page, "Lost response grant"))?.id;
  await page.getByRole("button", { name: "Resume original request" }).click();
  await dialog(page).getByRole("button", { name: "Retry same request" }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect((await stored(page, "Lost response grant"))?.id).toBe(before);
  const count = await page.evaluate(key => (JSON.parse(localStorage.getItem(key)!) as { grants: Array<{ name: string }> }).grants.filter(grant => grant.name === "Lost response grant").length, STORE);
  expect(count).toBe(1);
});

test("narrow list actions remain above pagination and form fields keep usable touch targets", async ({ page }) => {
  await open(page);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const list = await grants(page).boundingBox(), pager = await page.locator(".admin-grants > .admin-pager").boundingBox();
    expect(list!.y + list!.height).toBeLessThanOrEqual(pager!.y + 1);
    await page.getByRole("button", { name: "Revoke Expired audit" }).scrollIntoViewIfNeeded();
    await expect(page.getByRole("button", { name: "Revoke Expired audit" })).toBeInViewport();
    const action = await page.getByRole("button", { name: "Revoke Expired audit" }).boundingBox();
    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label"), {
      x: action!.x + action!.width / 2, y: action!.y - 6,
    });
    expect(hit).toBe("Revoke Expired audit");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.getByRole("button", { name: "Create grant", exact: true }).click();
  const field = await dialog(page).getByLabel("Type", { exact: true }).boundingBox();
  expect(field!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("review, Back and a version conflict preserve keyboard focus after each committed step", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Replace Operations OAuth" }).click();
  const heading = dialog(page).getByRole("heading", { level: 2 });
  await expect(heading).not.toBeFocused();
  await dialog(page).getByLabel("OAuth client ID").fill("ops-console");
  await dialog(page).getByRole("button", { name: "Review permissions" }).click();
  await expect(heading).toBeFocused();
  await dialog(page).getByRole("button", { name: "Back", exact: true }).click();
  await expect(dialog(page).getByRole("button", { name: "Review permissions" })).toBeFocused();
  await expect(dialog(page).getByLabel("OAuth client ID")).toHaveValue("ops-console");
  await dialog(page).getByRole("button", { name: "Review permissions" }).click();
  await expect(heading).toBeFocused();
  await page.evaluate(key => {
    const state = JSON.parse(localStorage.getItem(key)!);
    state.grants.find((grant: { name: string }) => grant.name === "Operations OAuth").version = "2";
    localStorage.setItem(key, JSON.stringify(state));
  }, STORE);
  await dialog(page).getByRole("button", { name: "Replace grant", exact: true }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("The grant version changed");
  await expect(heading).toBeFocused();
  await expect(dialog(page).getByRole("button", { name: "Replace grant", exact: true })).toHaveCount(0);
});

test("400 field violations return to the same OAuth form with exact words, request ID and accessible association", async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ refuseNext: {
    replaceAdminIntegrationGrant: { status: 400, code: "VALIDATION_FAILED", title: "Check grant details",
      violations: [{ field: "oauthClientId", code: "INVALID", message: "Use the original OAuth client." }] },
  } })));
  await page.getByRole("button", { name: "Replace Operations OAuth" }).click();
  await dialog(page).getByLabel("OAuth client ID").fill("ops-console");
  await dialog(page).getByRole("button", { name: "Review permissions" }).click();
  await dialog(page).getByRole("button", { name: "Replace grant", exact: true }).click();
  const field = dialog(page).getByLabel("OAuth client ID");
  await expect(field).toHaveValue("ops-console");
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription("OAuth client ID: Use the original OAuth client.");
  await expect(dialog(page).getByLabel("Name", { exact: true })).not.toHaveAttribute("aria-invalid");
  await expect(dialog(page).locator(".error-note-detail")).toContainText(/[0-9a-f]{8}-[0-9a-f-]{27}/i);
  expect((await stored(page, "Operations OAuth"))?.scope.kind).toBe("PLATFORM");
  await dialog(page).getByRole("button", { name: "Review permissions" }).click();
  await dialog(page).getByRole("button", { name: "Replace grant", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
});

test("grant confirmation and unknown-result recovery have disjoint 44px targets at 320 and 390", async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ loseAnswer: ["createAdminIntegrationGrant"] })));
  await oauth(page, "Touch recovery OAuth");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const buttons = dialog(page).locator(".modal-actions > button");
    for (const button of await buttons.all()) {
      await button.scrollIntoViewIfNeeded();
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    const boxes = await buttons.evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect();
      return { x: box.x, right: box.right, y: box.y, bottom: box.bottom };
    }));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      expect(boxes[i].right <= boxes[j].x || boxes[j].right <= boxes[i].x || boxes[i].bottom <= boxes[j].y || boxes[j].bottom <= boxes[i].y).toBe(true);
    }
  }
  await dialog(page).getByRole("button", { name: "Create grant", exact: true }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("outcome is unknown");
  await dialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const label of ["Resume original request", "Discard retry"]) {
      const button = page.getByRole("button", { name: label, exact: true });
      await button.scrollIntoViewIfNeeded();
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  }
});

/** A second tab's genuine mock sign-in, without removing the first family's record first. */
async function newAdminFamily(page: Page) {
  await page.evaluate(async () => {
    const path = "/admin/src/api/mock/mockCompanies.ts";
    const { createAccountSessionMockApi } = await import(path) as typeof import("../src/api/mock/mockCompanies");
    const key = "taska.admin.webSession";
    const before = JSON.parse(localStorage.getItem(key)!) as { userId: string; sessionId: string };
    // The first successful MFA delivery has a 60-second cooldown; move only the mock lifecycle clock.
    const hooks = JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}");
    localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ ...hooks, clockOffsetMs: 61_000 }));
    const api = createAccountSessionMockApi({
      profile: { accountKey: key, refreshLock: "taska.admin.webSessionRefresh", companies: false },
      events: null,
      latencyMs: 0,
    });
    const started = await api.signIn({ email: "mark@example.com", password: "mock-accepts-anything" });
    if (started.status !== "ADMIN_MFA_REQUIRED") throw new Error("Expected the administrator's code step");
    const inbox = JSON.parse(localStorage.getItem("taska.mockMailbox.v1") ?? "[]") as Array<{ to: string; kind: string; code: string }>;
    const code = inbox.filter(mail => mail.to === "mark@example.com" && mail.kind === "ADMIN_LOGIN_CODE").at(-1)?.code;
    if (!code || !/^[0-9]{8}$/.test(code)) throw new Error("Expected the mock sign-in delivery");
    await api.verifyAdminMfa(started.challenge.challengeId, code);
    const after = JSON.parse(localStorage.getItem(key)!) as { userId: string; sessionId: string };
    if (after.userId !== before.userId || after.sessionId === before.sessionId)
      throw new Error("Expected a new family of the same administrator");
  });
}

for (const unknown of [false, true]) {
  test(`a new family of the same administrator discards ${unknown ? "unknown recovery" : "an old confirmation"}`, async ({ page, context }) => {
    await open(page);
    const name = unknown ? "Old family unknown OAuth" : "Old family unsent OAuth";
    if (unknown) await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ loseAnswer: ["createAdminIntegrationGrant"] })));
    await oauth(page, name);
    if (unknown) {
      await dialog(page).getByRole("button", { name: "Create grant", exact: true }).click();
      await expect(dialog(page).getByRole("alert")).toContainText("outcome is unknown");
      await dialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.getByRole("button", { name: "Resume original request" })).toBeVisible();
    }
    const sibling = await context.newPage();
    await sibling.goto(adminUrl("/integration-grants"));
    await expect(grants(sibling)).toBeVisible();
    await newAdminFamily(sibling);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Resume original request" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create grant", exact: true })).toBeEnabled();
    const count = await page.evaluate(({ key, name }) =>
      (JSON.parse(localStorage.getItem(key)!) as { grants: Array<{ name: string }> }).grants.filter(grant => grant.name === name).length,
    { key: STORE, name });
    expect(count).toBe(unknown ? 1 : 0);
    await sibling.close();
  });
}


for (const theme of ["light", "dark"]) {
  test(`role-recheck retry has a complete 44px target at 320 and 390 in ${theme}`, async ({ page, context }) => {
    await open(page);
    if (theme === "dark") await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await page.getByRole("link", { name: "Audit", exact: true }).click();
    const audit = page.getByRole("table", { name: "Audit entries", exact: true });
    await expect(audit).toBeVisible();
    const previousAudit = await audit.elementHandle();
    expect(previousAudit).not.toBeNull();
    const sibling = await context.newPage();
    await sibling.goto(adminUrl("/integration-grants"));
    await expect(grants(sibling)).toBeVisible();
    await newAdminFamily(sibling);
    // Let the shared gate accept the new family before this section's own role check fails.
    await expect.poll(() => previousAudit!.evaluate(element => element.isConnected)).toBe(false);
    await expect(audit).toBeVisible();
    await previousAudit!.dispose();
    await sibling.close();
    await page.evaluate(() => {
      const hooks = JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}");
      localStorage.setItem("taska.mockTenantHooks", JSON.stringify({
        ...hooks, refuseNext: { ...hooks.refuseNext, getCurrentUser: { status: 503, code: "SERVICE_UNAVAILABLE" } },
      }));
    });
    await page.getByRole("link", { name: "Integration grants", exact: true }).click();
    const failure = page.getByRole("alert");
    await expect(failure).toContainText("Administrator access couldn’t be checked");
    await expect(page.getByRole("button", { name: "Create grant", exact: true })).toHaveCount(0);
    const retry = page.getByRole("button", { name: "Try again", exact: true });
    const metrics = [];
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: width === 320 ? 740 : 844 });
      await retry.scrollIntoViewIfNeeded();
      metrics.push(await retry.evaluate(element => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return { viewport: innerWidth, theme: document.documentElement.dataset.theme, width: box.width, height: box.height,
          hit: hit === element || (hit !== null && element.contains(hit)), overflow: document.documentElement.scrollWidth > innerWidth };
      }));
    }
    const metricsFile = test.info().outputPath("role-retry-targets.json");
    await writeFile(metricsFile, JSON.stringify(metrics));
    await test.info().attach("role-retry-targets", { path: metricsFile, contentType: "application/json" });
    for (const metric of metrics) {
      expect(metric.width).toBeGreaterThanOrEqual(44);
      expect(metric.height).toBeGreaterThanOrEqual(44);
      expect(metric.hit).toBe(true);
      expect(metric.overflow).toBe(false);
    }
    await retry.focus();
    await expect(retry).toBeFocused();
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Create grant", exact: true })).toBeEnabled();
    await expect(failure).toHaveCount(0);
  });
}

test("a refusal lands inside the visible dialog on a short phone, over the field that takes focus", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page);
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ refuseNext: {
    createAdminIntegrationGrant: { status: 400, code: "VALIDATION_FAILED", title: "Check grant details",
      violations: [{ field: "oauthClientId", code: "INVALID", message: "Use another client." }] },
  } })));
  await oauth(page, "Refused OAuth");
  await dialog(page).getByRole("button", { name: "Create grant", exact: true }).click();
  await expect(dialog(page).getByLabel("OAuth client ID")).toBeFocused();
  await expect(dialog(page).getByRole("alert")).toHaveText("OAuth client ID: Use another client.");
  await expect(dialog(page).locator(".error-note")).toBeInViewport({ ratio: 1 });
});

test("cancelling an unknown result focuses Resume, and the list and pager stay reachable at 320x568", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page);
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ loseAnswer: ["createAdminIntegrationGrant"] })));
  await oauth(page, "Short screen OAuth");
  await dialog(page).getByRole("button", { name: "Create grant", exact: true }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("outcome is unknown");
  await dialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume original request" })).toBeFocused();
  await expect(grants(page).getByRole("heading", { name: "Short screen OAuth" })).toBeAttached();
  const list = await grants(page).evaluate(element => ({ height: element.clientHeight, content: element.scrollHeight }));
  expect(list.height).toBeGreaterThan(200);
  expect(list.height).toBe(list.content);
  const section = await page.locator(".admin-grants").evaluate(element => ({ height: element.clientHeight, content: element.scrollHeight }));
  expect(section.content).toBeGreaterThan(section.height);
  const next = page.locator(".admin-grants > .admin-pager").getByRole("button", { name: "Next" });
  await next.scrollIntoViewIfNeeded();
  await expect(next).toBeInViewport({ ratio: 1 });
});

test("the one-time token field keeps a full control's height", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Create grant", exact: true }).click();
  await dialog(page).getByLabel("Name", { exact: true }).fill("Measured PAT");
  await dialog(page).getByRole("checkbox", { name: "Northwind", exact: true }).check();
  await dialog(page).getByRole("button", { name: "Review permissions" }).click();
  await dialog(page).getByRole("button", { name: "Create grant", exact: true }).click();
  const token = dialog(page).getByLabel("Integration token");
  for (const [width, height] of [[1280, 38], [390, 44]]) {
    await page.setViewportSize({ width, height: 844 });
    expect((await token.boundingBox())!.height).toBe(height);
  }
});

test("a revoke hands focus to the nearest grant that can still be revoked", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Revoke Operations OAuth" }).click();
  await expect(dialog(page).getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await dialog(page).getByRole("button", { name: "Revoke grant", exact: true }).click();
  await expect(page.getByRole("button", { name: "Revoke Operations OAuth" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Revoke Expired audit" })).toBeFocused();
});
