import { expect, test, type Page } from "@playwright/test";
import { COMPANY, INVOICE, MOCK_SERVER_KEY, companyPath, inCompany, setHooks } from "./companiesFixtures";

// Mock-only financial review. The suite cannot call a live gateway or move real money.
const OP = "requestFullSubscriptionRefund";
const tenant = COMPANY.cyberdyne;
const invoice = INVOICE.cyberdyneInitial;
const path = companyPath(tenant, `/company/billing/${invoice}`);
const PRIVATE = "Private service issue for owner review";
async function paidInvoice(page: Page) {
  await inCompany(page, "Cyberdyne Systems", tenant, "tom@example.com");
  await page.goto(path);
  await expect(page.getByRole("button", { name: "Request full refund", exact: true })).toBeVisible();
}
async function fill(page: Page, reason = "SERVICE_FAILURE") {
  await page.getByRole("button", { name: "Request full refund", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Request full refund" });
  await expect(dialog.getByRole("button", { name: "Submit refund request" })).not.toHaveAttribute("aria-disabled");
  await dialog.getByLabel("Reason", { exact: true }).selectOption(reason);
  await dialog.getByLabel("Details").fill(PRIVATE);
  await dialog.getByRole("checkbox").check();
  return dialog;
}
const records = (page: Page) => page.evaluate(({ key, invoiceId }) => {
  const server = JSON.parse(localStorage.getItem(key) ?? "{}");
  return (server.refunds ?? []).filter((row: { invoiceId?: string; kind: string }) => row.invoiceId === invoiceId && row.kind === "SUBSCRIPTION_FULL");
}, { key: MOCK_SERVER_KEY, invoiceId: invoice });

for (const reason of ["BILLING_ERROR", "SERVICE_FAILURE", "MANDATORY"]) {
  test(`${reason}: an explicit owner request updates server history without claiming money returned`, async ({ page }) => {
    await paidInvoice(page);
    const dialog = await fill(page, reason);
    await dialog.getByRole("button", { name: "Submit refund request" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(/^A refund request exists for this invoice\./)).toBeFocused();
    await expect(page.getByRole("region", { name: /^Refunds/ })).toContainText("requested");
    await expect(page.getByRole("button", { name: "Request full refund", exact: true })).toHaveCount(0);
    const refund = await records(page);
    expect(refund).toHaveLength(1);
    expect(refund[0]).toMatchObject({ invoiceId: invoice, reasonCode: reason, kind: "SUBSCRIPTION_FULL", state: "REQUESTED", amount: { amountMinor: "2000" } });
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(PRIVATE);
    await page.getByRole("link", { name: "See all refunds" }).click();
    await expect(page).toHaveURL(companyPath(tenant, "/company/billing"));
    await expect(page.getByRole("region", { name: /^Refunds/ })).toContainText("requested");
  });
}

test("refusal preserves details, Cancel restores focus and requires a fresh confirmation", async ({ page }) => {
  await paidInvoice(page);
  const dialog = await fill(page);
  await setHooks(page, { refuseNext: { [OP]: { status: 409, code: "INVALID_STATE" } } });
  await dialog.getByRole("button", { name: "Submit refund request" }).click();
  await expect(dialog.getByText(/A full refund is not available/)).toBeVisible();
  await expect(dialog.getByLabel("Details")).toHaveValue(PRIVATE);
  expect(await records(page)).toHaveLength(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Request full refund", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Request full refund", exact: true }).click();
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await expect(dialog.getByLabel("Details")).toHaveValue(PRIVATE);
});

test("lost command and lost history responses retain an immutable command; retry has one key and one request", async ({ page }) => {
  test.setTimeout(60_000);
  await paidInvoice(page);
  const dialog = await fill(page);
  await setHooks(page, { count: [OP], delayMs: { [OP]: 950 } });
  await dialog.getByRole("button", { name: "Submit refund request" }).click();
  await page.waitForFunction(op => JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}").calls?.[op] === 1, OP);
  await setHooks(page, { loseAnswer: [OP, "listRefunds"] });
  const retry = dialog.getByRole("button", { name: "Retry same request" });
  await expect(retry).not.toHaveAttribute("aria-disabled");
  await expect(dialog.getByLabel("Details")).toHaveAttribute("readonly");
  await expect(dialog.getByLabel("Reason", { exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Continue refund request" }).click();
  await expect(dialog.getByLabel("Details")).toHaveValue(PRIVATE);
  await retry.click();
  await expect(dialog).toHaveCount(0);
  expect(await records(page)).toHaveLength(1);
  const receipts = await page.evaluate(key => Object.values(JSON.parse(localStorage.getItem(key) ?? "{}").billingReceipts ?? {}).filter((row) => (row as { hash: string }).hash.includes("requestFullSubscriptionRefund")).length, MOCK_SERVER_KEY);
  expect(receipts).toBe(1);
});

test("an active request is read from the server and a confirmed request never offers another one", async ({ page }) => {
  await paidInvoice(page);
  const refundId = "62000000-0000-4000-8000-000000000001";
  await setHooks(page, { subscriptionRefund: { [refundId]: { tenantId: tenant, invoiceId: invoice, reasonCode: "SERVICE_FAILURE" } } });
  await page.reload();
  await expect(page.getByRole("region", { name: /^Refunds/ })).toContainText("requested");
  await expect(page.getByRole("button", { name: "Request full refund", exact: true })).toHaveCount(0);
  for (const state of ["APPROVED", "SUBMITTING", "CONFIRMED"]) {
    await setHooks(page, { refundEvidence: [refundId], refundState: { [refundId]: state } });
    await page.reload();
  }
  await expect(page.getByRole("region", { name: /^Refunds/ })).toContainText("refunded");
  await expect(page.getByRole("button", { name: "Request full refund", exact: true })).toHaveCount(0);
});

test("financial read-only allows the owner's review request", async ({ page }) => {
  await inCompany(page, "Soylent Corp", COMPANY.soylent, "tom@example.com");
  await page.goto(companyPath(COMPANY.soylent, `/company/billing/${INVOICE.soylentCurrent}`));
  const dialog = await fill(page, "MANDATORY");
  await dialog.getByRole("button", { name: "Submit refund request" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/^A refund request exists for this invoice\./)).toBeVisible();
});

test("admin non-owner has no invoice data or request, even through the direct URL", async ({ page }) => {
  await inCompany(page, "Cyberdyne Systems", tenant, "priya@example.com");
  await setHooks(page, { count: [OP, "getInvoice", "listRefunds"] });
  await page.goto(path);
  await expect(page.getByText("Invoices and payments for Cyberdyne Systems are shown only to its owner.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Request full refund", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}").calls ?? {})).toEqual({});
});

test("OWNER_REQUIRED closes financial data even when rechecking the owner fails", async ({ page }) => {
  await paidInvoice(page);
  const dialog = await fill(page);
  await setHooks(page, { count: [OP], delayMs: { [OP]: 950 } });
  await dialog.getByRole("button", { name: "Submit refund request" }).click();
  await page.waitForFunction(op => JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}").calls?.[op] === 1, OP);
  await setHooks(page, { refuseNext: { [OP]: { status: 403, code: "OWNER_REQUIRED" }, getTenant: { status: 503, code: "DEPENDENCY_UNAVAILABLE" } } });
  await expect(page.getByText("Billing is hidden because access could not be confirmed. Check access to try again.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".company-invoice-facts")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download PDF", exact: false })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Company", exact: true }).getByRole("link", { name: "Billing", exact: true }).click();
  await expect(page.getByText("Billing is hidden because access could not be confirmed. Check access to try again.")).toBeVisible();
  expect(await records(page)).toHaveLength(0);
});

test("switching companies while a command is in flight never shows its result in the new company", async ({ page }) => {
  await paidInvoice(page);
  const dialog = await fill(page);
  await setHooks(page, { count: [OP], delayMs: { [OP]: 950 } });
  await dialog.getByRole("button", { name: "Submit refund request" }).click();
  await page.waitForFunction(op => JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}").calls?.[op] === 1, OP);
  await page.goto(companyPath(COMPANY.umbrella, `/company/billing/${INVOICE.umbrellaInitial}`));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Invoice");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(PRIVATE);
  await expect(page.locator(".company-refund-notice")).toHaveCount(0);
});

for (const theme of ["light", "dark"]) {
  test(`${theme}: keyboard order and 320px form retain the warning and fit the viewport`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await paidInvoice(page);
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    await page.getByRole("button", { name: "Request full refund", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Request full refund" });
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
    await expect(dialog.getByText(/A confirmed full refund withdraws/)).toBeVisible();
    expect(await dialog.getByText(/A confirmed full refund withdraws/).evaluate(element => { const bounds = element.getBoundingClientRect(); return bounds.top >= 0 && bounds.bottom <= innerHeight; })).toBe(true);
    await page.keyboard.press("Tab"); await expect(dialog.getByLabel("Reason", { exact: true })).toBeFocused();
    await page.keyboard.press("Tab"); await expect(dialog.getByLabel("Details")).toBeFocused();
    await page.keyboard.press("Tab"); await expect(dialog.getByRole("checkbox")).toBeFocused();
    await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "Submit refund request" })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Request full refund", exact: true })).toBeFocused();
  });
}


test("r1: a concurrent POST returns the existing different reason, never a new acceptance", async ({ page, context }) => {
  test.setTimeout(60_000);
  await paidInvoice(page); const first = await fill(page, "BILLING_ERROR");
  const other = await context.newPage(); await other.goto(path);
  const second = await fill(other, "MANDATORY");
  await second.getByLabel("Details").fill("Another owner's mandatory review command");
  await setHooks(page, { count: [OP], delayMs: { [OP]: 2200 } });
  await first.getByRole("button", { name: "Submit refund request" }).click();
  await page.waitForFunction(op => JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}").calls?.[op] === 1, OP);
  await setHooks(other, {});
  await second.getByRole("button", { name: "Submit refund request" }).click();
  await expect(second).toHaveCount(0);
  await expect(first).toHaveCount(0);
  const result = page.getByText(/^An existing refund request with a different reason/);
  await expect(result).toBeFocused();
  await expect(page.getByText(/^Refund request received/)).toHaveCount(0);
  await expect(page.getByRole("region", { name: /^Refunds/ })).toContainText("Required refund");
  expect(await records(page)).toHaveLength(1);
  await other.close();
});

for (const code of ["INVALID_STATE", "IDEMPOTENCY_CONFLICT"]) {
  test(`r1: lost result then 409 ${code} permits a newly confirmed request`, async ({ page }) => {
    await paidInvoice(page); const dialog = await fill(page);
    await setHooks(page, { refuseNext: { [OP]: { status: 503, code: "DEPENDENCY_UNAVAILABLE" } } });
    await dialog.getByRole("button", { name: "Submit refund request" }).click();
    const retry = dialog.getByRole("button", { name: "Retry same request" });
    await expect(retry).not.toHaveAttribute("aria-disabled");
    await setHooks(page, { refuseNext: { [OP]: { status: 409, code } } });
    await retry.click();
    await expect(dialog.getByLabel("Details")).toBeEditable();
    await expect(dialog.getByLabel("Details")).toHaveValue(PRIVATE);
    await expect(dialog.getByRole("checkbox")).not.toBeChecked();
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Submit refund request" }).click();
    await expect(dialog).toHaveCount(0);
    expect(await records(page)).toHaveLength(1);
  });
}

test("r1: offline cancellation never sends on reconnect", async ({ page, context }) => {
  await paidInvoice(page); const dialog = await fill(page);
  await setHooks(page, { count: [OP] });
  await context.setOffline(true);
  await dialog.getByRole("button", { name: "Submit refund request" }).click();
  await expect(dialog.getByRole("button", { name: "Cancel" })).not.toHaveAttribute("aria-disabled");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await context.setOffline(false);
  await page.getByRole("button", { name: "Request full refund", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Submit refund request" })).not.toHaveAttribute("aria-disabled");
  expect(await page.evaluate(op => JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}").calls?.[op] ?? 0, OP)).toBe(0);
});

test("r1: cancelling a delayed preflight prevents a late financial POST", async ({ page }) => {
  await paidInvoice(page); const dialog = await fill(page);
  await setHooks(page, { count: [OP, "getTenant"], delayMs: { getTenant: 950 } });
  await dialog.getByRole("button", { name: "Submit refund request" }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}").calls?.getTenant === 1);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  // Deliberately pass the controlled mock delay: this assertion checks absence after a late answer.
  await page.waitForTimeout(1300);
  expect(await page.evaluate(op => JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}").calls?.[op] ?? 0, OP)).toBe(0);
});

test("r1: failed opening history has its explanation and retry inside the modal", async ({ page }) => {
  await paidInvoice(page); const dialog = await fill(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await setHooks(page, { refuseNext: { listRefunds: { status: 503, code: "DEPENDENCY_UNAVAILABLE" } } });
  await page.getByRole("button", { name: "Request full refund", exact: true }).click();
  await expect(dialog.getByText("Refunds for this invoice could not be loaded.")).toBeVisible();
  await dialog.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Try again", exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel("Reason", { exact: true })).toBeFocused();
  await expect(dialog.getByLabel("Details")).toHaveValue(PRIVATE);
});

test("r1: a fresh blocking request closes the open form and focuses its server status", async ({ page }) => {
  await paidInvoice(page); const dialog = await fill(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  const refundId = "62000000-0000-4000-8000-000000000003";
  await setHooks(page, { subscriptionRefund: { [refundId]: { tenantId: tenant, invoiceId: invoice, reasonCode: "SERVICE_FAILURE" } } });
  await page.getByRole("button", { name: "Request full refund", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/^This invoice already has a refund request/)).toBeFocused();
  await expect(page.getByRole("button", { name: "Request full refund", exact: true })).toHaveCount(0);
});

test("details written over several lines are accepted by the server as one line", async ({ page }) => {
  await paidInvoice(page); const dialog = await fill(page);
  await dialog.getByLabel("Details").fill("Charged twice.\n\nSee both invoices");
  await dialog.getByRole("button", { name: "Submit refund request" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await records(page)).toHaveLength(1);
});

test("a history that could not be read offers no request until it is read again", async ({ page }) => {
  await paidInvoice(page);
  await setHooks(page, { refuseNext: { listRefunds: { status: 403, code: "SCOPE_DENIED" } } });
  await page.reload();
  await expect(page.getByText("Refunds for this invoice could not be loaded.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Request full refund", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("button", { name: "Request full refund", exact: true })).toBeVisible();
});

test("a first send in flight is a send: no unresolved wording and no retry", async ({ page }) => {
  await paidInvoice(page); const dialog = await fill(page);
  await setHooks(page, { count: [OP], delayMs: { [OP]: 1500 } });
  await dialog.getByRole("button", { name: "Submit refund request" }).click();
  await expect(dialog.getByText("Sending your refund request…")).toBeVisible();
  const state = await dialog.evaluate(element => ({
    text: element.textContent ?? "",
    submit: [...element.querySelectorAll("button")].find(button => button.type === "submit")?.getAttribute("aria-disabled"),
    page: document.querySelector(".company-invoice-refund > button")?.textContent,
  }));
  expect(state.text).not.toMatch(/unresolved|Retry same request|Check request status/);
  expect(state).toMatchObject({ submit: "true", page: "Request full refund" });
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/^A refund request exists for this invoice\./)).toBeFocused();
});

for (const size of [null, { width: 1280, height: 800 }, { width: 320, height: 700 }]) {
  test(`after a lost answer the note and the whole button row are in the dialog, ${size ? `${size.width}×${size.height}` : "the project's viewport"}`, async ({ page }) => {
    if (size) await page.setViewportSize(size);
    await paidInvoice(page);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const dialog = await fill(page);
    await setHooks(page, { refuseNext: { [OP]: { status: 503, code: "DEPENDENCY_UNAVAILABLE" } } });
    await dialog.getByRole("button", { name: "Submit refund request" }).click();
    const retry = dialog.getByRole("button", { name: "Retry same request" });
    await expect(retry).not.toHaveAttribute("aria-disabled");
    await expect(dialog.getByText(/^No matching result has been confirmed/)).toBeVisible();
    await expect(retry).toBeFocused();
    const box = await dialog.evaluate(async element => {
      await document.fonts.ready;
      const body = element.querySelector(".modal-body")!.getBoundingClientRect();
      const note = element.querySelector(".error-note")!.getBoundingClientRect();
      const row = element.querySelector(".company-refund-buttons")!.getBoundingClientRect();
      return { top: Math.max(body.top, 0), bottom: Math.min(body.bottom, innerHeight), noteTop: note.top, rowTop: row.top, rowBottom: row.bottom };
    });
    expect(box.noteTop).toBeGreaterThanOrEqual(box.top);
    expect(box.rowTop).toBeGreaterThan(box.noteTop);
    expect(box.rowBottom).toBeLessThanOrEqual(box.bottom);
  });
}

test("an empty Details takes the danger edge once focus leaves it, and a failed history stands 12 under the action", async ({ page }) => {
  await paidInvoice(page); const dialog = await fill(page);
  const details = dialog.getByLabel("Details");
  await details.fill("   ");
  await dialog.getByRole("button", { name: "Submit refund request" }).click();
  await expect(details).toHaveAttribute("aria-invalid", "true");
  await dialog.getByRole("button", { name: "Cancel" }).focus();
  await expect.poll(() => details.evaluate(element => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = "var(--danger)";
    const danger = getComputedStyle(probe).color; probe.remove();
    return getComputedStyle(element).borderTopColor === danger;
  })).toBe(true);
  await details.fill(PRIVATE);
  await setHooks(page, { refuseNext: { [OP]: { status: 503, code: "DEPENDENCY_UNAVAILABLE" } } });
  await dialog.getByRole("button", { name: "Submit refund request" }).click();
  await expect(dialog.getByRole("button", { name: "Retry same request" })).not.toHaveAttribute("aria-disabled");
  await setHooks(page, { refuseNext: { listRefunds: { status: 503, code: "DEPENDENCY_UNAVAILABLE" } } });
  await dialog.getByRole("button", { name: "Check request status" }).click();
  await expect(dialog.getByText("Refunds for this invoice could not be loaded.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  const gap = await page.locator(".company-invoice-refund").evaluate(async element => {
    await document.fonts.ready;
    return element.querySelector(".company-plan-failure")!.getBoundingClientRect().top - element.querySelector(":scope > button")!.getBoundingClientRect().bottom;
  });
  expect(gap).toBeCloseTo(12, 0);
});
