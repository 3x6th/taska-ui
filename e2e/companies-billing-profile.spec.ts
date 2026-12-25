import { expect, test, type Page } from "@playwright/test";
import { COMPANY, MOCK_SERVER_KEY, companyPath, inCompany, openCompanyZone, setHooks, switchCompany } from "./companiesFixtures";
const group = (page: Page) => page.getByRole("region", { name: "Billing details", exact: true });
async function open(page: Page) {
  await inCompany(page, "Umbrella", COMPANY.umbrella, "tom@example.com");
  await openCompanyZone(page, COMPANY.umbrella, "Billing");
  await group(page).getByRole("button", { name: "View billing details" }).click();
  await expect(group(page).getByText("No billing details saved yet.")).toBeVisible();
  await group(page).getByRole("button", { name: "Add billing details" }).click();
}
async function fill(page: Page, name = "Example Buyer") {
  const form = group(page).getByRole("form", { name: "Billing details" });
  await form.getByLabel("Buyer type").selectOption("BUSINESS");
  await form.getByLabel("Name", { exact: true }).fill(name);
  await form.getByLabel("Billing email").fill("billing@example.test");
  await form.getByLabel("Country").selectOption({ label: "Spain" });
  await form.getByLabel("Postal code").fill("28001");
  await form.getByLabel("City").fill("Madrid");
  await form.getByLabel("Address line 1").fill("Example Street 1");
}
const profile = (page: Page) => page.evaluate(({ key, tenantId }) => JSON.parse(localStorage.getItem(key) ?? "{}").tenants.find((tenant: { id: string }) => tenant.id === tenantId).billingProfile, { key: MOCK_SERVER_KEY, tenantId: COMPANY.umbrella });
for (const theme of ["light", "dark"]) test(`create, edit, reopen and preserve issued invoices; keyboard and responsive ${theme}`, async ({ page }) => {
  await open(page);
  await page.evaluate((value) => document.documentElement.dataset.theme = value, theme);
  await expect(group(page).getByLabel("Buyer type")).toBeFocused();
  await page.keyboard.press("Tab"); await expect(group(page).getByLabel("Name", { exact: true })).toBeFocused();
  const invoices = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").invoices, MOCK_SERVER_KEY);
  await fill(page);
  await group(page).getByRole("button", { name: "Save billing details" }).click();
  await expect(group(page).getByText("Billing details saved for future invoices.")).toBeVisible();
  await expect(group(page).getByRole("heading", { name: "Billing details" })).toBeFocused();
  await expect.poll(async () => (await profile(page)).version).toBe("1");
  await group(page).getByRole("button", { name: "Edit billing details" }).click();
  await group(page).getByLabel("Name", { exact: true }).fill("Updated Buyer");
  await group(page).getByRole("button", { name: "Save billing details" }).click();
  await expect(group(page).getByText("Updated Buyer", { exact: true })).toBeVisible();
  expect((await profile(page)).version).toBe("2");
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").invoices, MOCK_SERVER_KEY)).toEqual(invoices);
  await page.reload();
  await group(page).getByRole("button", { name: "View billing details" }).click();
  await expect(group(page).getByText("Updated Buyer", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
test("Save on an incomplete form focuses the first invalid field with its label in view", async ({ page }) => {
  await open(page);
  const form = group(page).getByRole("form", { name: "Billing details" });
  await form.getByRole("button", { name: "Save billing details" }).click();
  await expect(form.getByLabel("Buyer type")).toBeFocused();
  await expect(form.getByText("Choose a country.")).toBeVisible();
  await form.getByLabel("Buyer type").selectOption("CONSUMER");
  await form.getByLabel("Name", { exact: true }).fill("Example Buyer");
  // The field starts above the fold: focusing it has to bring its label back out from under the header.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 420 });
  await form.getByLabel("Address line 2").scrollIntoViewIfNeeded();
  await form.getByRole("button", { name: "Save billing details" }).click();
  await expect(form.getByLabel("Billing email")).toBeFocused();
  await expect.poll(() => form.getByText("Billing email", { exact: true }).evaluate((label) => {
    const box = label.getBoundingClientRect();
    const hit = (y: number) => label.contains(document.elementFromPoint(box.left + 4, y));
    return hit(box.top + 1) && hit(box.bottom - 1);
  })).toBe(true);
});
test("a save the platform has no commercial profile for changes nothing and keeps the draft editable", async ({ page }) => {
  await open(page); await fill(page);
  await setHooks(page, { billingProfileNotConfigured: true });
  await group(page).getByRole("button", { name: "Save billing details" }).click();
  await expect(group(page).getByRole("alert")).toContainText("Billing details can't be saved for this company yet. Nothing was changed.");
  await expect(group(page).getByLabel("Name", { exact: true })).toBeEditable();
  await expect(group(page).getByLabel("Name", { exact: true })).toHaveValue("Example Buyer");
  expect(await profile(page)).toBeUndefined();
});
test("lost reply retries one original command, then reads the current profile", async ({ page }) => {
  await open(page); await fill(page);
  await setHooks(page, { loseAnswer: ["putBillingProfile"] });
  await group(page).getByRole("button", { name: "Save billing details" }).click();
  await expect(group(page).getByRole("alert")).toContainText("could not be confirmed");
  await expect(group(page).getByLabel("Name", { exact: true })).toHaveAttribute("readonly", "");
  expect((await profile(page)).version).toBe("1");
  // Another tab's subsequent write must survive the old command's replay.
  await page.evaluate(({ key, tenantId }) => { const state = JSON.parse(localStorage.getItem(key) ?? "{}"); const tenant = state.tenants.find((t: { id: string }) => t.id === tenantId); tenant.billingProfile.version = "2"; tenant.billingProfile.buyer.name = "Other Tab Buyer"; localStorage.setItem(key, JSON.stringify(state)); }, { key: MOCK_SERVER_KEY, tenantId: COMPANY.umbrella });
  await group(page).getByRole("button", { name: "Retry this save" }).click();
  await expect(group(page).getByText("Other Tab Buyer", { exact: true })).toBeVisible();
  await expect(group(page).getByText("These billing details were changed again after your save. The current details are shown.")).toBeVisible();
  expect((await profile(page)).version).toBe("2");
});
test("conflict preserves the draft until explicit reload; policy unavailability is separate from absence", async ({ page }) => {
  await open(page); await fill(page);
  await setHooks(page, { refuseNext: { putBillingProfile: { status: 412, code: "VERSION_CONFLICT" } } });
  await group(page).getByRole("button", { name: "Save billing details" }).click();
  await expect(group(page).getByRole("alert")).toContainText("Reloading discards this draft");
  await expect(group(page).getByLabel("Name", { exact: true })).toHaveValue("Example Buyer");
  await group(page).getByRole("button", { name: "Reload current details" }).click();
  await expect(group(page).getByText("No billing details saved yet.")).toBeVisible();
  await group(page).getByRole("button", { name: "Add billing details" }).click(); await fill(page);
  await group(page).getByRole("button", { name: "Save billing details" }).click();
  await expect(group(page).getByText("Billing details saved for future invoices.")).toBeVisible();
  await setHooks(page, { billingProfilePolicyUnavailable: true });
  await page.reload(); await group(page).getByRole("button", { name: "View billing details" }).click();
  await expect(group(page).getByText(/current market rules could not be loaded/)).toBeVisible();
  await expect(group(page).getByText("Example Buyer", { exact: true })).toBeVisible();
});
test("a revoked owner's access removes details and drafts; non-owners have no group", async ({ page }) => {
  await open(page); await fill(page);
  await page.evaluate(({ key, tenantId }) => {
    const state = JSON.parse(localStorage.getItem(key) ?? "{}");
    const tenant = state.tenants.find((row: { id: string }) => row.id === tenantId);
    tenant.ownerId = state.memberships.find((member: { tenantId: string; userId: string; role: string }) => member.tenantId === tenantId && member.role === "TENANT_ADMIN" && member.userId !== tenant.ownerId).userId;
    tenant.ownerVersion = String(BigInt(tenant.ownerVersion) + 1n);
    localStorage.setItem(key, JSON.stringify(state));
  }, { key: MOCK_SERVER_KEY, tenantId: COMPANY.umbrella });
  await setHooks(page, { refuseNext: { putBillingProfile: { status: 403, code: "OWNER_REQUIRED" } } });
  await group(page).getByRole("button", { name: "Save billing details" }).click();
  // Both fresh reads name the new owner: the usual owner-only line, with nothing left to check.
  await expect(page.getByText("Invoices and payments for Umbrella are shown only to its owner.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Check access" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expect(group(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pay", exact: true })).toHaveCount(0);
  await expect(page.getByText("Example Buyer", { exact: true })).toHaveCount(0);
  await page.goto(companyPath(COMPANY.umbrella, "/company/billing"));
  // Separate browser state for the ordinary admin's direct route.
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await inCompany(page, "Umbrella", COMPANY.umbrella, "priya@example.com");
  await page.goto(companyPath(COMPANY.umbrella, "/company/billing"));
  await expect(page.getByText(/shown only to its owner/)).toBeVisible();
  await expect(group(page)).toHaveCount(0);
});
test("switching companies in the same SPA document discards a pending response and the old draft", async ({ page, isMobile }) => {
  await open(page); await fill(page, "Private old-company draft");
  await setHooks(page, { delayMs: { putBillingProfile: 1800 } });
  await group(page).getByRole("button", { name: "Save billing details" }).click();
  const documentMarker = await page.evaluate(() => { const marker = crypto.randomUUID(); Object.assign(window, { tas619DocumentMarker: marker }); return marker; });
  await switchCompany(page, "Cyberdyne Systems", isMobile);
  await openCompanyZone(page, COMPANY.cyberdyne, "Billing");
  expect(await page.evaluate(() => (window as unknown as { tas619DocumentMarker: string }).tas619DocumentMarker)).toBe(documentMarker);
  await group(page).getByRole("button", { name: "View billing details" }).click();
  await expect(group(page).getByText("No billing details saved yet.")).toBeVisible();
  await group(page).getByRole("button", { name: "Add billing details" }).click();
  await expect(group(page).getByLabel("Name", { exact: true })).toHaveValue("");
  // Keep the new form open beyond the old command's delay to catch late updates.
  await page.waitForTimeout(2000);
  await expect(group(page).getByLabel("Name", { exact: true })).toHaveValue("");
  await expect(group(page).getByText("Billing details saved for future invoices.")).toHaveCount(0);
  expect(await page.evaluate(() => document.body.textContent)).not.toContain("Private old-company draft");
});

test("a previous successful save never confirms a subsequent 503 after reloading current details", async ({ page }) => {
  await open(page); await fill(page, "First confirmed buyer");
  await group(page).getByRole("button", { name: "Save billing details" }).click();
  await expect(group(page).getByText("Billing details saved for future invoices.")).toBeVisible();
  await group(page).getByRole("button", { name: "Edit billing details" }).click();
  await group(page).getByLabel("Name", { exact: true }).fill("Second unconfirmed buyer");
  await setHooks(page, { refuseNext: { putBillingProfile: { status: 503, code: "DEPENDENCY_UNAVAILABLE" } } });
  await group(page).getByRole("button", { name: "Save billing details" }).click();
  await expect(group(page).getByRole("button", { name: "Reload current details" })).toBeVisible();
  await group(page).getByRole("button", { name: "Reload current details" }).click();
  await expect(group(page).getByText("First confirmed buyer", { exact: true })).toBeVisible();
  await expect(group(page).getByRole("button", { name: "Edit billing details" })).toBeVisible();
  await expect(group(page).getByText("Billing details saved for future invoices.")).toHaveCount(0);
  expect((await profile(page)).buyer.name).toBe("First confirmed buyer");
});
