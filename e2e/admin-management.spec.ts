import { expect, test, type Locator, type Page } from "@playwright/test";
import { adminUrl, signInToAdmin } from "./adminApp";
// Fixture identifiers are copied from the browser mock, as in companiesFixtures.ts.
const MOCK_ACCOUNT_IDS = { sofia: "16ad2404-96e3-4c51-b00d-55c5d1451d3c", nina: "c47a9b21-6d5e-4f0b-8c72-9e13a4f8d602" };
test.use({ screenshot: "off", trace: "off", video: "off" });
async function open(page: Page, section: string) {
  await signInToAdmin(page, "mark@example.com", `/${section.toLowerCase()}`);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(section) })).toBeVisible();
}
async function confirm(page: Page, action: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Review action", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: action, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}
test("account block and unblock preserve the target and current version", async ({ page }) => {
  await open(page, "Accounts");
  await page.getByLabel("Account UUID", { exact: true }).fill(MOCK_ACCOUNT_IDS.sofia);
  await page.getByRole("button", { name: "Look up account" }).click();
  await page.getByRole("button", { name: "Block account", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Verified account review");
  await confirm(page, "Block account");
  await expect(page.getByRole("region", { name: "Administrative action result" })).toContainText("Blocked");
  await page.getByRole("button", { name: "Unblock account", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Review completed");
  await confirm(page, "Unblock account");
  await expect(page.getByRole("region", { name: "Selected record" })).toContainText("Active");
});
test("platform unblock preserves the owner's pause", async ({ page }) => {
  await open(page, "Companies");
  await page.getByRole("button", { name: /Initech/ }).click();
  await page.getByRole("button", { name: "Block company", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Verified platform restriction");
  await confirm(page, "Block company");
  await expect(page.getByRole("region", { name: "Selected record" })).toContainText("Owner pause");
  await page.getByRole("button", { name: "Remove platform block", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Restriction resolved");
  await confirm(page, "Remove platform block");
  await expect(page.getByRole("region", { name: "Selected record" })).toContainText("Owner pause");
  await expect(page.getByRole("region", { name: "Selected record" })).not.toContainText("Platform block");
});
test("boolean false and duration seconds are explicitly confirmed", async ({ page }) => {
  await open(page, "Flags");
  await page.getByRole("button", { name: /OWNER_PAUSE/ }).click();
  await page.getByRole("button", { name: "Change flag", exact: true }).click();
  await page.getByLabel("New boolean value").selectOption("false");
  await confirm(page, "Change flag");
  await expect(page.getByRole("region", { name: "Selected record" })).toContainText("false");
  await page.getByRole("button", { name: /INVITATION_TTL_SECONDS/ }).click();
  await page.getByRole("button", { name: "Change flag", exact: true }).click();
  await page.getByLabel("New duration in seconds").fill("3600");
  await confirm(page, "Change flag");
  await expect(page.getByRole("region", { name: "Selected record" })).toContainText("3600");
});
test("draft creation and publication are separate commands without an invented effective date", async ({ page }) => {
  await open(page, "Plans");
  await page.getByRole("button", { name: "Create draft", exact: true }).click();
  await page.getByRole("combobox", { name: "Plan kind", exact: true }).selectOption("PAID");
  await page.getByLabel("Price in EUR minor units", { exact: true }).fill("12345");
  await page.getByLabel("Seats limit", { exact: true }).fill("7");
  await page.getByLabel("Plan code", { exact: true }).fill("PILOT");
  await page.getByLabel("Plan name", { exact: true }).fill('Pilot & "Co" <b>');
  await page.getByLabel("Capabilities (comma or newline separated)").fill("projects.basic");
  await confirm(page, "Create draft");
  await expect(page.getByRole("region", { name: "Selected record" })).toContainText("Draft");
  await page.getByRole("button", { name: "Publish version", exact: true }).click();
  await confirm(page, "Publish version");
  await expect(page.getByRole("region", { name: "Administrative action result" })).toContainText("Published");
  await expect(page.getByRole("region", { name: "Administrative action result" })).toContainText('Pilot & "Co" <b>');
  await expect(page.getByLabel(/effective date/i)).toHaveCount(0);
  // Both applications share one origin after deployment. Use the actual product adapter
  // on this admin origin, so this check does not copy backend snapshots between dev ports.
  const product = await page.evaluate(async () => {
    const entry = [...document.scripts].find(script => script.src.includes("/src/admin/main.tsx"))!;
    const module = new URL("../api/mock/mockCompanies.ts", entry.src).href;
    const { createCompaniesMockApi } = await import(module) as typeof import("../src/api/mock/mockCompanies");
    const api = createCompaniesMockApi({ events: null, latencyMs: 0 });
    await api.signIn({ email: "anna@example.com", password: "mock" });
    const plan = (await api.listBillingPlans({ limit: 100 })).items.find(row => row.code === "PILOT")!;
    const made = await api.createTenant({ name: "Published pilot company", planVersionId: plan.id! }, crypto.randomUUID());
    await api.enterCompany(made.tenant.id);
    const invoices = await api.listInvoices(made.tenant.id, {});
    const quotas = await api.getTenantQuotas(made.tenant.id);
    return { plan, tenant: made.tenant, invoice: invoices.items[0], seat: quotas.quotas.find(row => row.kind === "SEAT") };
  });
  expect(product.plan).toMatchObject({ state: "PUBLISHED", name: 'Pilot & "Co" <b>', price: { amountMinor: "12345" } });
  expect(product.tenant).toMatchObject({ lifecycle: "AWAITING_PAYMENT" });
  expect(product.invoice).toMatchObject({ total: { amountMinor: "12345", currency: "EUR" } });
  expect(product.seat).toMatchObject({ limit: "7" });
});

async function lookupAccount(page: Page, id: string) {
  await page.getByLabel("Account UUID", { exact: true }).fill(id);
  await page.getByRole("button", { name: "Look up account" }).click();
  await expect(page.getByRole("region", { name: "Selected record" })).toContainText(id);
}
test("deletion closes account access and reports cleanup receipt without polling or false completion", async ({ page }) => {
  await open(page, "Accounts");
  await lookupAccount(page, MOCK_ACCOUNT_IDS.nina);
  await page.getByRole("button", { name: "Delete account", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Verified offboarding");
  await confirm(page, "Delete account");
  const result = page.getByRole("region", { name: "Administrative action result" });
  await expect(result).toContainText("Account access closed");
  await expect(result).toContainText("Cleanup in progress (RUNNING)");
  await expect(result).toContainText("Completion is not confirmed");
  await expect(result.getByRole("heading", { name: "Server response" })).toBeFocused();
  await expect(page.getByRole("region", { name: "Selected record" })).toContainText("Deleted");
  await expect(page.getByRole("button", { name: "Delete account", exact: true })).toHaveCount(0);
});
test("unknown Escape preserves replay, restores focus and repeats the unchanged command once", async ({ page }) => {
  await open(page, "Accounts");
  await lookupAccount(page, MOCK_ACCOUNT_IDS.sofia);
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ loseAnswer: ["executeAdminManagement"] })));
  await page.getByRole("button", { name: "Block account", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason").fill("Verified reason");
  await dialog.getByRole("button", { name: "Review action" }).click();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Block account", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Retry same request" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Back" })).toBeDisabled();
  await page.keyboard.press("Escape");
  const resume = page.getByRole("button", { name: "Resume original request" });
  await expect(resume).toBeFocused();
  await resume.click();
  await expect(dialog.getByLabel("Reason")).toHaveCount(0);
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Retry same request" }).click();
  await expect(page.getByRole("heading", { name: "Server response" })).toBeFocused();
  const receipts = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("taska.mockManagement.v1") ?? "{}").receipts ?? {}).length);
  expect(receipts).toBe(1);
});
for (const theme of ["light", "dark"] as const) {
for (const refusal of [
  { status: 409, code: "VERSION_CONFLICT" },
  { status: 412, code: "PRECONDITION_FAILED" },
]) {
test(`TAS-626 unconfirmed replay conflict ${refusal.status} stays honest and recoverable at 320 by 700 ${theme}`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, "Accounts"); await lookupAccount(page, MOCK_ACCOUNT_IDS.sofia);
  await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ count: ["executeAdminManagement"], loseAnswer: ["executeAdminManagement"] })));
  await page.getByRole("button", { name: "Block account", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason").fill("Verified account review");
  await dialog.getByRole("button", { name: "Review action" }).click();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Block account", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Retry same request" })).toBeEnabled();
  const saved = await page.evaluate(() => localStorage.getItem("taska.mockManagement.v1"));
  expect(Object.keys(JSON.parse(saved!).receipts)).toHaveLength(1);
  await page.evaluate(refusal => {
    const hooks = JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}");
    hooks.refuseNext = { executeAdminManagement: { ...refusal, title: "The expected version is stale." } };
    localStorage.setItem("taska.mockTenantHooks", JSON.stringify(hooks));
  }, refusal);
  await dialog.getByRole("button", { name: "Retry same request" }).click();
  const note = dialog.locator(".error-note");
  await expect(note.getByRole("alert")).toHaveText("This retry has a version conflict. We still can’t confirm the original result. Retry the same request or Cancel and refresh the original record. New actions stay blocked.");
  await expect(dialog.getByRole("alert")).toHaveCount(1);
  await expect(dialog.getByRole("status").filter({ hasText: /We couldn’t confirm whether this went through/ })).toHaveCount(0);
  await expect(dialog).not.toContainText("Close, check the new values, then try again");
  await expect(note.locator(".error-note-detail")).toContainText(refusal.code);
  await expect(note.locator(".error-note-detail")).toContainText("The expected version is stale.");
  await expect(note.getByRole("button", { name: /^Copy request id / })).toBeVisible();
  await expectRefusalInsideBody(dialog);
  await expect(dialog.getByRole("button", { name: "Back" })).toBeDisabled();
  expect(await managementCalls(page)).toBe(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Resume original request" })).toBeFocused();
  await expect(page.getByRole("region", { name: "Selected record" })).toContainText("Active");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unblock account", exact: true })).toBeDisabled();
  await expect(page.getByRole("region", { name: "Selected record" })).toContainText("Blocked");
  await page.getByRole("link", { name: "Flags", exact: true }).click();
  await page.getByRole("button", { name: "Resume original request" }).click();
  await expect(dialog).toContainText("Reason: Verified account review");
  await expect(dialog.getByLabel("Reason")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Retry same request" })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Back" })).toBeDisabled();
  await expect(dialog).not.toContainText("Close, check the new values, then try again");
  expect(await managementCalls(page)).toBe(2);
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Retry same request" }).click();
  await expect(page.getByRole("heading", { name: "Server response" })).toBeFocused();
  await expect(page.getByRole("region", { name: "Administrative action result" })).toContainText("Blocked");
  await expect(page.getByRole("button", { name: "Resume original request" })).toHaveCount(0);
  expect(await managementCalls(page)).toBe(3);
  expect(await page.evaluate(() => localStorage.getItem("taska.mockManagement.v1")) === saved).toBe(true);
});
}
}
test("server field violations preserve values, focus and one accessible message", async ({ page }) => {
  await open(page, "Accounts");
  await lookupAccount(page, MOCK_ACCOUNT_IDS.sofia);
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ refuseNext: { executeAdminManagement: {
    status: 400, code: "VALIDATION_FAILED", violations: [{ field: "reason", code: "INVALID", message: "Use a verified explanation." }],
  } } })));
  await page.getByRole("button", { name: "Block account", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason").fill("Verified reason");
  await dialog.getByRole("button", { name: "Review action" }).click();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Block account", exact: true }).click();
  const reason = dialog.getByLabel("Reason");
  await expect(reason).toBeFocused();
  await expect(reason).toHaveValue("Verified reason");
  await expect(reason).toHaveAttribute("aria-invalid", "true");
  await expect(reason).toHaveAccessibleDescription("Use a verified explanation.");
  await expect(dialog.getByText("Use a verified explanation.", { exact: true })).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: /^Copy request id / })).toBeVisible();
  await expect(dialog.getByText("Use a verified explanation.", { exact: true }).locator("..")).toHaveClass("error-note-sentence");
  await reason.fill("");
  await dialog.getByRole("button", { name: "Review action", exact: true }).click();
  await expect(reason).toHaveAccessibleDescription("Enter a reason of 1–1000 characters.");
  await expect(dialog.getByText("Use a verified explanation.", { exact: true })).toHaveCount(0);
  await reason.fill("Corrected verified reason");
  await confirm(page, "Block account");
  await expect(page.getByRole("heading", { name: "Server response" })).toBeFocused();
});
test("a local refusal pressed twice keeps every typed character", async ({ page }) => {
  await open(page, "Plans");
  await page.getByRole("button", { name: "Create draft", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const review = dialog.getByRole("button", { name: "Review action", exact: true });
  await dialog.getByLabel("Plan name", { exact: true }).fill("Pilot");
  await review.click(); await review.click();
  const code = dialog.getByLabel("Plan code", { exact: true });
  await expect(code).toBeFocused();
  await expect(code).toHaveAttribute("aria-invalid", "true");
  await expect(code).toHaveAccessibleDescription("Plan code: use capital letters, digits and underscores, starting with a letter.");
  await page.keyboard.type("PILOT_1");
  await expect(code).toHaveValue("PILOT_1");
  await dialog.getByLabel("Plan name", { exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" plan");
  await expect(dialog.getByLabel("Plan name", { exact: true })).toHaveValue("Pilot plan");
});
test("a definitive permission refusal removes the dialog and all old platform data", async ({ page }) => {
  await open(page, "Accounts");
  await lookupAccount(page, MOCK_ACCOUNT_IDS.sofia);
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ refuseNext: { executeAdminManagement: { status: 403, code: "SCOPE_DENIED" } } })));
  await page.getByRole("button", { name: "Block account", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason").fill("Verified reason");
  await dialog.getByRole("button", { name: "Review action" }).click();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Block account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Administrative access refused" })).toBeFocused();
  await expect(page.getByRole("region", { name: "Selected record" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Resume original request" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Copy request id / })).toBeVisible();
});
test("ordinary accounts cannot open any management route", async ({ page }) => {
  await signInToAdmin(page, "anna@example.com", "/accounts");
  await expect(page.getByRole("heading", { name: "This account can’t open Ladzu Admin" })).toBeVisible();
  for (const resource of ["companies", "flags", "plans"]) {
    await page.goto(page.url().replace(/#.*$/, `#/${resource}`));
    await expect(page.getByRole("heading", { name: "This account can’t open Ladzu Admin" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Administration" })).toHaveCount(0);
  }
});
for (const width of [320, 390]) {
  test(`confirmation and recovery stay reachable with keyboard and real 44px targets at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, "Accounts");
    await lookupAccount(page, MOCK_ACCOUNT_IDS.nina);
    await page.getByRole("button", { name: "Delete account", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reason").fill("Verified offboarding");
    await dialog.getByRole("button", { name: "Review action" }).click();
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Back" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("button", { name: "Review action" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await dialog.getByRole("button", { name: "Review action" }).click();
    const checkbox = dialog.getByRole("checkbox");
    await checkbox.focus();
    await expect(checkbox).toBeInViewport();
    for (const button of await dialog.locator(".modal-footer button").all()) {
      const target = await button.evaluate(element => {
        const box = element.getBoundingClientRect();
        const panel = element.closest('[role="dialog"]')!.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return { height: box.height, inside: box.left >= panel.left && box.right <= panel.right,
          hit: hit === element || (hit !== null && element.contains(hit)) };
      });
      expect(target.height).toBeGreaterThanOrEqual(44);
      expect(target.inside).toBe(true);
      expect(target.hit).toBe(true);
    }
    await checkbox.check();
    await dialog.getByRole("button", { name: "Delete account", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Server response" })).toBeFocused();
  });
}


test("an administrative EXPORT change controls the product decision and command on the same origin", async ({ page }) => {
  await open(page, "Flags");
  await page.getByRole("button", { name: /^EXPORT / }).click();
  await page.getByRole("button", { name: "Change flag", exact: true }).click();
  await page.getByLabel("New boolean value").selectOption("false");
  await confirm(page, "Change flag");
  const product = await page.evaluate(async () => {
    const entry = [...document.scripts].find(script => script.src.includes("/src/admin/main.tsx"))!;
    const module = new URL("../api/mock/mockCompanies.ts", entry.src).href;
    const { createCompaniesMockApi } = await import(module) as typeof import("../src/api/mock/mockCompanies");
    const api = createCompaniesMockApi({ events: null, latencyMs: 0 });
    await api.signIn({ email: "anna@example.com", password: "mock" });
    const fixtures = new URL("./MockTenantServer.ts", module).href;
    const { MOCK_TENANT_IDS } = await import(fixtures) as typeof import("../src/api/mock/MockTenantServer");
    const tenantId = MOCK_TENANT_IDS.northwind;
    await api.enterCompany(tenantId);
    const capability = (await api.getTenantCapabilities(tenantId)).capabilities.find(row => row.action === "export.create");
    let refusal: { status?: number; code?: string } | null = null;
    try { await api.createTenantExport(tenantId, { includeAttachments: false }, crypto.randomUUID()); }
    catch (error) { const e = error as { status?: number; code?: string }; refusal = { status: e.status, code: e.code }; }
    return { capability, refusal };
  });
  expect(product.capability).toMatchObject({ allowed: false, denialCodes: ["CAPABILITY_DISABLED"], disabledFlags: ["EXPORT"] });
  expect(product.refusal).toEqual({ status: 403, code: "CAPABILITY_DISABLED" });
});


const managementCalls = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}").calls?.executeAdminManagement ?? 0);
const managementAccent = (input: import("@playwright/test").Locator) => input.evaluate(element => {
  const probe = document.createElement("span");
  probe.style.color = "var(--accent)";
  element.parentElement!.append(probe);
  const expected = getComputedStyle(probe).color;
  probe.remove();
  return { actual: getComputedStyle(element).accentColor, expected };
});
for (const [modifier, width, theme] of [["Control", 320, "light"], ["Meta", 390, "dark"]] as const) {
  test(`${modifier}+Enter respects confirmation, IME, repeat and busy at ${width} ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, "Accounts");
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    await lookupAccount(page, MOCK_ACCOUNT_IDS.sofia);
    await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ count: ["executeAdminManagement"], delayMs: { executeAdminManagement: 1000 } })));
    await page.getByRole("button", { name: "Block account", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reason").fill("Verified keyboard review");
    await page.keyboard.press(`${modifier}+Enter`);
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    const checkbox = dialog.getByRole("checkbox");
    await checkbox.focus();
    await page.keyboard.press(`${modifier}+Enter`);
    expect(await managementCalls(page)).toBe(0);
    await checkbox.check();
    const accent = await managementAccent(checkbox);
    expect(accent.actual).toBe(accent.expected);
    const modifiers = modifier === "Control" ? { ctrlKey: true } : { metaKey: true };
    await checkbox.dispatchEvent("keydown", { key: "Enter", ...modifiers, isComposing: true });
    await checkbox.dispatchEvent("keydown", { key: "Enter", ...modifiers, keyCode: 229 });
    await checkbox.dispatchEvent("keydown", { key: "Enter", ...modifiers, repeat: true });
    expect(await managementCalls(page)).toBe(0);
    await page.keyboard.down(modifier);
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.up(modifier);
    await expect(page.getByRole("heading", { name: "Server response" })).toBeFocused();
    expect(await managementCalls(page)).toBe(1);
    const typography = await page.getByRole("heading", { name: "Server response" }).evaluate(element => ({
      size: getComputedStyle(element).fontSize, weight: getComputedStyle(element).fontWeight,
      radius: getComputedStyle(element.closest(".management-card")!).borderRadius,
    }));
    expect(typography).toEqual({ size: "14px", weight: "650", radius: "13px" });
    await lookupAccount(page, MOCK_ACCOUNT_IDS.nina);
    await page.getByRole("button", { name: "Delete account", exact: true }).click();
    await dialog.getByLabel("Reason").fill("Verified offboarding");
    await dialog.getByRole("button", { name: "Review action", exact: true }).click();
    await dialog.getByRole("checkbox").check();
    const deletion = dialog.getByRole("button", { name: "Delete account", exact: true });
    await expect(deletion).not.toHaveClass(/primary-button/);
    await deletion.hover();
    const destructive = await deletion.evaluate(element => {
      const probe = document.createElement("span"); probe.style.color = "var(--danger)"; element.append(probe);
      const expected = getComputedStyle(probe).color; probe.remove();
      return { color: getComputedStyle(element).color, expected, height: element.getBoundingClientRect().height };
    });
    expect(destructive.color).toBe(destructive.expected);
    expect(destructive.height).toBeGreaterThanOrEqual(44);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.goto(adminUrl("/plans"));
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    await page.getByRole("button", { name: "Create draft", exact: true }).click();
    await dialog.getByRole("combobox", { name: "Plan kind", exact: true }).selectOption("PAID");
    for (const label of ["Price in EUR minor units", "Seats limit", "Projects limit", "Storage, bytes limit", "Lifetime tasks limit"]) {
      await expect(dialog.getByLabel(label, { exact: true })).toHaveAttribute("inputmode", "numeric");
    }
    await dialog.getByLabel("Price in EUR minor units", { exact: true }).fill("9007199254740993");
    await expect(dialog.getByLabel("Price in EUR minor units", { exact: true })).toHaveValue("9007199254740993");
    const unlimitedAccent = await managementAccent(dialog.getByRole("checkbox", { name: "Unlimited task lifetime" }));
    expect(unlimitedAccent.actual).toBe(unlimitedAccent.expected);
    await testInfo.attach("management-control-styles.json", { body: JSON.stringify({ width, theme, accent, unlimitedAccent, typography, destructive }), contentType: "application/json" });
  });

  test(`${modifier}+Enter cannot bypass discard acknowledgement at ${width} ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, "Accounts");
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    await lookupAccount(page, MOCK_ACCOUNT_IDS.sofia);
    await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ count: ["executeAdminManagement"], loseAnswer: ["executeAdminManagement"] })));
    await page.getByRole("button", { name: "Block account", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reason").fill("Verified keyboard review");
    await dialog.getByRole("button", { name: "Review action", exact: true }).click();
    await dialog.getByRole("checkbox").check();
    await page.keyboard.press(`${modifier}+Enter`);
    await expect(dialog.getByRole("button", { name: "Retry same request", exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("button", { name: "Discard replay", exact: true }).click();
    await page.keyboard.press(`${modifier}+Enter`);
    await expect(page.getByRole("dialog", { name: "Discard the original replay?" })).toBeVisible();
    const checkbox = dialog.getByRole("checkbox");
    const accent = await managementAccent(checkbox);
    expect(accent.actual).toBe(accent.expected);
    await checkbox.check();
    const modifiers = modifier === "Control" ? { ctrlKey: true } : { metaKey: true };
    await checkbox.dispatchEvent("keydown", { key: "Enter", ...modifiers, isComposing: true });
    await checkbox.dispatchEvent("keydown", { key: "Enter", ...modifiers, repeat: true });
    await expect(page.getByRole("dialog", { name: "Discard the original replay?" })).toBeVisible();
    await page.keyboard.press(`${modifier}+Enter`);
    await expect(page.getByRole("heading", { name: "Original replay discarded" })).toBeFocused();
    expect(await managementCalls(page)).toBe(1);
  });
}

test("selected records stay beside their row at review viewports and toggle closed", async ({ page }) => {
  await open(page, "Companies");
  for (const [width, height, theme] of [[1280, 800, "light"], [390, 844, "dark"], [320, 700, "light"]] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    const row = page.getByRole("button", { name: /^Northwind/ });
    await row.scrollIntoViewIfNeeded();
    await row.click();
    const card = page.getByRole("region", { name: "Selected record" });
    await expect(card).toBeVisible();
    const rowBounds = await row.boundingBox(); const cardBounds = await card.boundingBox();
    expect(cardBounds!.y).toBeGreaterThanOrEqual(rowBounds!.y + rowBounds!.height);
    expect(cardBounds!.y).toBeLessThan(rowBounds!.y + rowBounds!.height + 32);
    expect(cardBounds!.y).toBeLessThan(height);
    expect(await row.locator("code").evaluate(code => getComputedStyle(code).fontFamily)).toContain("IBM Plex Mono");
    await row.click(); await expect(card).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});
async function refusalGeometry(dialog: Locator) {
  await dialog.evaluate(async element => {
    await document.fonts.ready;
    await Promise.all(element.getAnimations({ subtree: true })
      .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
      .map(animation => animation.finished.catch(() => {})));
  });
  const read = () => dialog.evaluate(async element => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const body = element.querySelector<HTMLElement>(".modal-body")!;
    const note = element.querySelector(".error-note")!.getBoundingClientRect();
    const footer = element.querySelector(".modal-footer")!.getBoundingClientRect();
    const viewport = body.getBoundingClientRect();
    const active = document.activeElement;
    const field = active instanceof HTMLInputElement && body.contains(active) ? active.getBoundingClientRect() : null;
    return { top: note.top, bottom: note.bottom, bodyTop: viewport.top + body.clientTop,
      bodyBottom: viewport.top + body.clientTop + body.clientHeight, footerTop: footer.top,
      fieldTop: field?.top, fieldBottom: field?.bottom };
  });
  let geometry = await read();
  await expect.poll(async () => {
    const next = await read();
    const stable = JSON.stringify(next) === JSON.stringify(geometry);
    geometry = next;
    return stable;
  }).toBe(true);
  return geometry;
}
async function expectRefusalInsideBody(dialog: Locator, field = false) {
  const bounds = await refusalGeometry(dialog);
  expect(bounds.top).toBeGreaterThanOrEqual(Math.max(0, bounds.bodyTop));
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.bodyBottom + 1);
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.footerTop + 1);
  if (field) {
    expect(bounds.fieldTop).toBeGreaterThanOrEqual(bounds.bodyTop);
    expect(bounds.fieldBottom).toBeLessThanOrEqual(bounds.bodyBottom + 1);
    // The note is sticky, so being inside the body is not enough: it must not cover the field either.
    expect(Math.min(bounds.fieldBottom!, bounds.bottom) - Math.max(bounds.fieldTop!, bounds.top)).toBeLessThanOrEqual(1);
  }
}
for (const adverse of [false, true]) {
test(`a refusal note is visible above the dialog footer at 320 by 700${adverse ? " with fractional compact geometry" : ""}`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, "Accounts"); await lookupAccount(page, MOCK_ACCOUNT_IDS.nina);
  if (adverse) await page.addStyleTag({ content: ".management-dialog { max-height: 490.5px; } .management-dialog .modal-body { padding-block: 15.5px; }" });
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ refuseNext: { executeAdminManagement: {
    status: 409, code: "LAST_ADMIN", requestId: "management-small-refusal",
  } } })));
  await page.getByRole("button", { name: "Delete account", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason").fill("Verified account review");
  await dialog.getByRole("button", { name: "Review action", exact: true }).click();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Delete account", exact: true }).click();
  const note = dialog.locator(".error-note");
  await expect(note.getByRole("alert")).toContainText("affected company or the platform");
  await expectRefusalInsideBody(dialog);
  // A late extra line reproduces the font-driven reflow without changing the refusal.
  await page.addStyleTag({ content: ".management-dialog .error-note-sentence { line-height: 2; }" });
  await expectRefusalInsideBody(dialog);
  await expect(note.getByRole("button", { name: /^Copy request id / })).toBeVisible();
});
test(`field refusal keeps the focused input and whole note inside the body at 320 by 700${adverse ? " with fractional compact geometry" : ""}`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, "Accounts"); await lookupAccount(page, MOCK_ACCOUNT_IDS.nina);
  if (adverse) await page.addStyleTag({ content: ".management-dialog { max-height: 490.5px; } .management-dialog .modal-body { padding-block: 15.5px; }" });
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ refuseNext: { executeAdminManagement: {
    status: 400, code: "VALIDATION_FAILED", requestId: "management-small-field-refusal",
    violations: [{ field: "reason", code: "INVALID", message: "Use a verified explanation." }],
  } } })));
  await page.getByRole("button", { name: "Delete account", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const reason = dialog.getByLabel("Reason");
  await reason.fill("Verified account review");
  await dialog.getByRole("button", { name: "Review action", exact: true }).click();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Delete account", exact: true }).click();
  await expect(reason).toBeFocused();
  await expect(reason).toHaveValue("Verified account review");
  await expect(reason).toHaveAccessibleDescription("Use a verified explanation.");
  await expectRefusalInsideBody(dialog, true);
  await page.addStyleTag({ content: ".management-dialog .error-note-sentence { line-height: 2; }" });
  await expectRefusalInsideBody(dialog, true);
  await expect(reason).toBeFocused();
  await expect(dialog.locator(".error-note").getByRole("button", { name: /^Copy request id / })).toBeVisible();
});
for (const refusal of ["local", "server"] as const) {
test(`a ${refusal} refusal of the plan code keeps the field and the whole note inside the body at 320 by 700${adverse ? " with fractional compact geometry" : ""}`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, "Plans");
  if (adverse) await page.addStyleTag({ content: ".management-dialog { max-height: 490.5px; } .management-dialog .modal-body { padding-block: 15.5px; }" });
  await page.getByRole("button", { name: "Create draft", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const code = dialog.getByLabel("Plan code", { exact: true });
  await dialog.getByLabel("Plan name", { exact: true }).fill("Pilot");
  if (refusal === "server") {
    await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ refuseNext: { executeAdminManagement: {
      status: 400, code: "VALIDATION_FAILED", requestId: "management-plan-code-refusal",
      violations: [{ field: "code", code: "INVALID", message: "Use another plan code." }],
    } } })));
    await code.fill("PILOT");
    await dialog.getByRole("button", { name: "Review action", exact: true }).click();
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Create draft", exact: true }).click();
  } else await dialog.getByRole("button", { name: "Review action", exact: true }).click();
  await expect(code).toBeFocused();
  await expect(code).toHaveAttribute("aria-invalid", "true");
  await expect(code).toHaveAccessibleDescription(refusal === "server" ? "Use another plan code." : /^Plan code: use capital letters/);
  await expectRefusalInsideBody(dialog, true);
  await page.addStyleTag({ content: ".management-dialog .error-note-sentence { line-height: 2; }" });
  await expectRefusalInsideBody(dialog, true);
  // Tabbing on down the form never puts the focused field under the sticky note.
  for (const label of ["Plan name", "Price in EUR minor units", "Seats limit", "Projects limit"]) {
    await page.keyboard.press("Tab");
    await expect(dialog.getByLabel(label, { exact: true })).toBeFocused();
    await expectRefusalInsideBody(dialog, true);
  }
});
}
}

test("plan actions have a real wrapping gap on desktop and phones", async ({ page }) => {
  await open(page, "Plans");
  const create = page.getByRole("button", { name: "Create draft", exact: true }); await expect(create).toBeEnabled();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const refresh = await page.getByRole("button", { name: "Refresh", exact: true }).boundingBox();
    const draft = await create.boundingBox();
    expect(await create.locator("..").evaluate(parent => getComputedStyle(parent).gap)).toBe("8px");
    if (Math.abs(refresh!.y - draft!.y) < 1) expect(draft!.x - refresh!.x - refresh!.width).toBeGreaterThanOrEqual(8);
    else expect(draft!.y - refresh!.y - refresh!.height).toBeGreaterThanOrEqual(8);
  }
});
