import { expect, test, type Page } from "@playwright/test";
import { adminUrl, signInToAdmin } from "./adminApp";
import { FINANCE_IDS as ids } from "../src/api/mock/MockAdminFinance";
test.use({ screenshot: "off", trace: "off", video: "off" });
async function finance(page: Page) {
  await signInToAdmin(page, "mark@example.com", "/finance");
  await expect(page.getByRole("heading", { name: /Administration.*Finance/ })).toBeVisible();
  await page.getByLabel("Company", { exact: true }).selectOption(ids.company);
}
const record = (page: Page) => page.getByRole("region", { name: "Financial record", exact: true });
async function receipt(page: Page, name: string) {
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await record(page).getByRole("button", { name: "Verify invoice" }).click();
  await expect(record(page).getByRole("heading", { name: /Verified invoice/ })).toBeVisible();
}
async function nextActionFocus(page: Page, name: string) {
  const action = record(page).getByRole("button", { name, exact: true });
  await expect(action).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("list", { name: "Refunds records" }).getByRole("button").last()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(action).toBeFocused();
}
async function resultFocus(page: Page, queue: string) {
  await expect(page.getByRole("heading", { name: "Server response", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  const last = page.getByRole("list", { name: `${queue} records` }).getByRole("button").last();
  await expect(last).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(last).not.toBeFocused();
  await page.keyboard.press("Tab");
  await expect(last).toBeFocused();
}
async function assertFooterTargets(page: Page) {
  const dialog = page.getByRole("dialog");
  for (const button of await dialog.locator(".modal-footer button").all()) {
    const target = await button.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const panel = element.closest('[role="dialog"]')!.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return { height: rect.height, inside: rect.left >= panel.left && rect.right <= panel.right,
        hit: hit === element || (hit !== null && element.contains(hit)) };
    });
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.inside).toBe(true);
    expect(target.hit).toBe(true);
  }
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
}
async function confirm(page: Page, action: string, fields: Record<string, string>) {
  await record(page).getByRole("button", { name: action, exact: true }).click();
  const dialog = page.getByRole("dialog");
  for (const [label, value] of Object.entries(fields))
    await dialog.getByLabel(label, { exact: true }).fill(value);
  await dialog.getByRole("button", { name: "Review action" }).click();
  if ((page.viewportSize()?.width ?? 1920) <= 390) await assertFooterTargets(page);
  await expect(dialog.getByRole("button", { name: action, exact: true })).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: action, exact: true }).click();
}
test("partial and timely top-up close the invoice once, refreshing the verified snapshot", async ({ page }) => {
  await finance(page);
  await receipt(page, "Partial 12 of 20");
  await confirm(page, "Reconcile receipt", { "Verified evidence reference": "mock/evidence" });
  await expect(page.getByRole("region", { name: "Financial action result" })).toContainText("Partial payment recorded");
  await expect(record(page)).toContainText("Partially paid");
  await receipt(page, "Top-up 8 of 20");
  await confirm(page, "Reconcile receipt", { "Verified evidence reference": "mock/evidence" });
  await expect(page.getByRole("region", { name: "Financial action result" })).toContainText("invoice is paid");
  await page.getByRole("button", { name: "Periods", exact: true }).click();
  await expect(page.getByRole("list", { name: "Periods records" }).getByRole("listitem")).toHaveCount(2);
});
test("excess reserves the whole 5 separately from the paid period", async ({ page }) => {
  await finance(page);
  await receipt(page, "First payment 25 of 20");
  await confirm(page, "Reconcile receipt", { "Verified evidence reference": "mock/evidence" });
  await expect(record(page).getByRole("button", { name: "Request excess return" })).toBeEnabled();
  await record(page).getByRole("button", { name: "Request excess return" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Review action" }).click();
  await expect(dialog).toContainText("€5");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Request excess return", exact: true }).click();
  const result = page.getByRole("region", { name: "Financial action result" });
  await expect(result).toContainText("Unallocated return");
  const refundId = await result.locator("dt").filter({ hasText: /^Id$/ }).locator("..").locator("dd").innerText();
  await page.getByRole("button", { name: "Refunds", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(refundId) }).click();
  const deadline = record(page).locator("dt").filter({ hasText: /^Send Due At$/ }).locator("..").locator("dd");
  const frozenDue = await deadline.innerText();
  const evidence = await record(page).locator("dt").filter({ hasText: /^Evidence Completed At$/ }).locator("..").locator("dd").innerText();
  await expect(record(page)).toContainText("Decision and sending deadlines are supplied by the server.");
  await expect(record(page)).not.toContainText("bank details are not yet complete");
  await expect(record(page).locator("dt").filter({ hasText: /^Decision Due At$/ }).locator("..").locator("dd")).toHaveText(frozenDue);
  await confirm(page, "Decide refund", { Reason: "Verified excess" });
  await expect(deadline).toHaveText(frozenDue);
  await nextActionFocus(page, "Record refund submission");
  await confirm(page, "Record refund submission", { "Verified external reference": "bank/excess", "Verified evidence reference": "bank/instruction" });
  await expect(deadline).toHaveText(frozenDue);
  await nextActionFocus(page, "Confirm refund movement");
  await confirm(page, "Confirm refund movement", { "Verified external reference": "bank/excess", "Verified evidence reference": "bank/movement", "Confirmed money movement time (ISO with timezone)": new Date().toISOString() });
  await expect(record(page)).toContainText("Confirmed");
  await resultFocus(page, "Refunds");
  await expect(deadline).toHaveText(frozenDue);
  await expect(record(page).locator("dt").filter({ hasText: /^Evidence Completed At$/ }).locator("..").locator("dd")).toHaveText(evidence);
  await page.getByRole("button", { name: "Periods", exact: true }).click();
  await expect(page.getByRole("list", { name: "Periods records" }).getByText("Granted", { exact: true })).toHaveCount(2);
});
test("lost reply permits only the unchanged command", async ({ page }) => {
  await finance(page);
  await receipt(page, "Partial 12 of 20");
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ loseAnswer: { executeAdminFinance: 1 } })));
  await confirm(page, "Reconcile receipt", { "Verified evidence reference": "mock/evidence" });
  await expect(page.getByRole("button", { name: "Retry same request" })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Back" })).toBeDisabled();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Record receipt", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Resume original request" }).click();
  await page.getByRole("dialog").getByRole("checkbox").check();
  await page.getByRole("button", { name: "Retry same request" }).click();
  await expect(page.getByRole("region", { name: "Financial action result" })).toContainText("Partial payment recorded");
});
test("unassigned receipt assignment remains separate from settlement", async ({ page }) => {
  await finance(page);
  await page.getByRole("button", { name: "Unassigned receipts", exact: true }).click();
  await page.getByRole("button", { name: /Unassigned bank receipt/ }).click();
  await record(page).getByLabel("Invoice UUID", { exact: true }).fill(ids.invoice);
  await record(page).getByRole("button", { name: "Verify invoice" }).click();
  await expect(record(page).getByRole("button", { name: "Assign invoice" })).toBeEnabled();
  await confirm(page, "Assign invoice", { "Verified payer reference": "mock-payer", "Verified evidence reference": "mock/evidence", "Evidence digest (SHA-256)": "a".repeat(64) });
  await expect(page.getByRole("region", { name: "Financial action result" })).toContainText("Observed");
  await expect(page.getByText("No unassigned receipts on this page.")).toBeVisible();
});
test("refund approval, submission and confirmed movement are separate", async ({ page }) => {
  await finance(page);
  await page.getByRole("button", { name: "Refunds", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(ids.refund) }).click();
  await confirm(page, "Decide refund", { Reason: "Verified bank details", "Verified evidence reference": "mock/bank-details" });
  await nextActionFocus(page, "Record refund submission");
  await confirm(page, "Record refund submission", { "Verified external reference": "mock/send", "Verified evidence reference": "mock/statement" });
  await expect(page.getByRole("region", { name: "Financial action result" })).toContainText("does not confirm");
  await nextActionFocus(page, "Confirm refund movement");
  await confirm(page, "Confirm refund movement", { "Verified external reference": "mock/send", "Verified evidence reference": "mock/statement", "Confirmed money movement time (ISO with timezone)": new Date().toISOString() });
  await expect(record(page)).toContainText("Confirmed");
  await expect(record(page)).toContainText("Taska bears the outgoing bank fee");
});
test("partial dispute loss states server facts without inferring independent coverage or another refund", async ({ page }) => {
  await finance(page);
  await page.getByRole("button", { name: "Disputes", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(ids.dispute) }).click();
  await record(page).getByRole("button", { name: "Record dispute outcome" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Final outcome", { exact: true }).selectOption("LOST_PARTIAL_COVERAGE_REVOKED");
  await dialog.getByLabel("Verified external reference").fill("psp/dispute");
  await dialog.getByLabel("Verified evidence reference").fill("psp/event");
  await dialog.getByLabel("Previously verified money fact UUID").fill(ids.moneyFact);
  await dialog.getByRole("button", { name: "Review action" }).click();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Record dispute outcome", exact: true }).click();
  await expect(record(page)).toContainText("A new full payment is needed only if no independent paid coverage is active.");
  await expect(record(page)).toContainText("The server has not confirmed whether this company has independent coverage.");
  await expect(record(page)).toContainText("no additional refund was created");
  await resultFocus(page, "Disputes");
});
test("owner cannot open Finance; unknown receipt linkage does not authorize actions", async ({ page }) => {
  await signInToAdmin(page, "anna@example.com", "/finance");
  await expect(page.getByRole("heading", { name: "This account can’t open Taska Admin" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reconcile receipt" })).toHaveCount(0);
  await page.goto(adminUrl("/finance"));
  await expect(page.getByRole("heading", { name: "This account can’t open Taska Admin" })).toBeVisible();
});
test("DAY precision needs verified exact refinement without changing the original fact", async ({ page }) => {
  await finance(page);
  await receipt(page, "Day precision");
  const intervalStart = await record(page).locator("dt").filter({ hasText: /^Occurred Not Before$/ }).locator("..").locator("dd").innerText();
  await confirm(page, "Refine statement time", { "Verified evidence reference": "mock/exact", "Evidence digest (SHA-256)": "a".repeat(64), "Verified exact time (ISO with timezone)": intervalStart });
  const evidenceId = await page.getByRole("region", { name: "Financial action result" }).locator("dt").filter({ hasText: /^Evidence Id$/ }).locator("..").locator("dd").innerText();
  await expect(record(page)).toContainText("Day");
  await confirm(page, "Reconcile receipt", { "Verified evidence reference": "mock/exact", "Verified refinement UUID (optional)": evidenceId });
  await expect(page.getByRole("region", { name: "Financial action result" })).toContainText("invoice is paid");
});
for (const [bank, expected] of [
  ["Late renewal", "new renewal period from manual confirmation"],
  ["Late initial", "A replacement invoice was issued"],
  ["Closed creation", "The company was not activated"],
]) {
  test(`${bank} preserves the server's distinct settlement outcome`, async ({ page }) => {
    await finance(page);
    await receipt(page, bank);
    await confirm(page, "Reconcile receipt", { "Verified evidence reference": "mock/evidence" });
    const result = page.getByRole("region", { name: "Financial action result" });
    await expect(result).toContainText(expected);
    if (bank !== "Late renewal")
      await expect(result).toContainText("A reserve is not a payout");
  });
}


test("server field violations preserve refund inputs and support explicit correction", async ({ page }) => {
  await finance(page);
  await page.getByRole("button", { name: "Refunds", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(ids.refund) }).click();
  await confirm(page, "Decide refund", { Reason: "Verified bank details", "Verified evidence reference": "mock/bank-details" });
  await nextActionFocus(page, "Record refund submission");
  await confirm(page, "Record refund submission", { "Verified external reference": "mock/send", "Verified evidence reference": "mock/statement" });
  await nextActionFocus(page, "Confirm refund movement");
  await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ refuseNext: { executeAdminFinance: {
    status: 400, code: "VALIDATION_FAILED", violations: [{ field: "confirmedAt", code: "INVALID", message: "Use the verified bank movement time." }],
  } } })));
  await confirm(page, "Confirm refund movement", { "Verified external reference": "mock/send", "Verified evidence reference": "mock/statement", "Confirmed money movement time (ISO with timezone)": new Date(Date.now() + 60000).toISOString() });
  const dialog = page.getByRole("dialog");
  const time = dialog.getByLabel("Confirmed money movement time (ISO with timezone)", { exact: true });
  await expect(time).toHaveAttribute("aria-invalid", "true");
  await expect(time).toHaveAccessibleDescription("Use the verified bank movement time.");
  await expect(time).toBeFocused();
  await expect(dialog.getByLabel("Verified external reference")).toHaveValue("mock/send");
  await expect(dialog.getByRole("button", { name: /^Copy request id / })).toBeVisible();
  await time.fill(new Date().toISOString());
  await dialog.getByRole("button", { name: "Review action" }).click();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Confirm refund movement", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(record(page)).toContainText("Confirmed");
});

for (const width of [320, 390]) {
  test(`Back keeps keyboard focus and financial actions are 44px at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await finance(page);
    await receipt(page, "Partial 12 of 20");
    await record(page).getByRole("button", { name: "Reconcile receipt" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Verified evidence reference").fill("mock/evidence");
    await dialog.getByRole("button", { name: "Review action" }).click();
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Back" })).toBeFocused();
    await page.keyboard.press("Enter");
    const review = dialog.getByRole("button", { name: "Review action" });
    await expect(review).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(review).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    for (const button of [review, dialog.getByRole("button", { name: "Cancel", exact: true })])
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ loseAnswer: { executeAdminFinance: 1 } })));
    await review.click();
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Reconcile receipt", exact: true }).click();
    const retry = dialog.getByRole("button", { name: "Retry same request" });
    await expect(retry).toBeVisible();
    expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(dialog.getByRole("button", { name: "Back" })).toBeDisabled();
    await retry.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Financial action result" })).toContainText("Partial payment recorded");
  });
}


for (const width of [320, 390]) {
  test(`long refund actions remain reachable and scroll without horizontal overflow at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await finance(page);
    await receipt(page, "First payment 25 of 20");
    await confirm(page, "Reconcile receipt", { "Verified evidence reference": "mock/evidence" });
    await record(page).getByRole("button", { name: "Request excess return" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Review action" }).click();
    await assertFooterTargets(page);
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Request excess return", exact: true }).click();
    const result = page.getByRole("region", { name: "Financial action result" });
    const refundId = await result.locator("dt").filter({ hasText: /^Id$/ }).locator("..").locator("dd").innerText();
    await page.getByRole("button", { name: "Refunds", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(refundId) }).click();
    await confirm(page, "Decide refund", { Reason: "Verified excess" });
    await nextActionFocus(page, "Record refund submission");
    await confirm(page, "Record refund submission", { "Verified external reference": "bank/excess", "Verified evidence reference": "bank/instruction" });
    await nextActionFocus(page, "Confirm refund movement");
    await confirm(page, "Confirm refund movement", { "Verified external reference": "bank/excess", "Verified evidence reference": "bank/movement", "Confirmed money movement time (ISO with timezone)": new Date().toISOString() });
    await expect(record(page)).toContainText("Confirmed");
  });
}
