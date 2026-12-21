import { expect, test, type Page } from "@playwright/test";
import { adminUrl, enterAdminCode, enterAdminPassword, signInToAdmin } from "./adminApp";

// Credential presentation is covered by Vitest. This browser file never issues
// a new PAT, and disables visual recordings so grant checks cannot retain one.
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
