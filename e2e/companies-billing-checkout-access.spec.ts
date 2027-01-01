import { expect, test, type Page } from "@playwright/test";
import { COMPANY, INVOICE, MOCK_SERVER_KEY, inCompany, openCompanyZone, switchCompany } from "./companiesFixtures";

/* TAS-633: controlled mock transport, through the real WebSessionClient and
 * checkout adapter. No checkout is created, no provider or live API is called.
 * Each browser context owns its state and discards these prototype overrides.
 */
interface CheckoutControl {
  mode: "pending" | "denied" | "network" | "held";
  holdInvoice: boolean;
  failProof: boolean;
  invoiceState: "PAID" | "EXPIRED" | "VOID" | null;
  calls: { checkout: number; invoice: number; tenant: number };
  invoices: Array<() => void>;
  checkouts: Array<() => void>;
  answers: Array<(redirect: boolean) => void>;
}
declare global { interface Window { tas633: CheckoutControl } }
const hidden = "Billing is hidden because access could not be confirmed. Check access to try again.";
const row = (page: Page) => page.getByRole("link", { name: "TSK-2026-01008", exact: true });

async function prepare(page: Page) {
  await inCompany(page, "Umbrella", COMPANY.umbrella, "tom@example.com");
  await openCompanyZone(page, COMPANY.umbrella, "Billing");
  await expect(row(page)).toBeVisible();
  await page.evaluate(async ({ company, invoice }) => {
    const clientPath = "/src/api/client.ts";
    const serverPath = "/src/api/mock/MockTenantServer.ts";
    const { taskaApi } = await import(/* @vite-ignore */ clientPath);
    const { MockTenantServer } = await import(/* @vite-ignore */ serverPath);
    const prototype = MockTenantServer.prototype as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const c: CheckoutControl = window.tas633 = { mode: "pending", holdInvoice: false, failProof: false, invoiceState: null, calls: { checkout: 0, invoice: 0, tenant: 0 }, invoices: [], checkouts: [], answers: [] };
    const denied = () => Object.assign(new Error("Owner required"), { status: 403, code: "OWNER_REQUIRED", requestId: "rid-checkout-e2e" });
    const originalInvoice = prototype.getInvoice;
    const originalTenant = prototype.getTenant;
    prototype.getCheckout = async (...args) => {
      c.calls.checkout++;
      if (c.mode === "denied") throw denied();
      if (c.mode === "network") throw new TypeError("Failed to fetch");
      const pending = { id: args[2], invoiceId: invoice, state: "PENDING", redirectUrl: `${location.origin}/mock-checkout/tas633-never-opened` };
      if (c.mode === "held") return new Promise((resolve, reject) => {
        c.checkouts.push(() => reject(denied()));
        c.answers.push((redirect) => resolve({ ...pending, redirectUrl: redirect ? pending.redirectUrl : null }));
      });
      return pending;
    };
    prototype.getInvoice = async function (...args) {
      c.calls.invoice++;
      const answer = await originalInvoice.apply(this, args);
      if (c.holdInvoice) await new Promise<void>((resolve) => c.invoices.push(resolve));
      return c.invoiceState ? { ...(answer as Record<string, unknown>), state: c.invoiceState } : answer;
    };
    prototype.getTenant = async function (...args) {
      c.calls.tenant++;
      if (c.failProof) throw new TypeError("Failed to fetch");
      return originalTenant.apply(this, args);
    };
    const me = await taskaApi.getCurrentUser();
    localStorage.setItem(`taska.checkout.${me.id}.${company}.${invoice}`, JSON.stringify({ v: 1, userId: me.id, tenantId: company, invoiceId: invoice, key: crypto.randomUUID(), returnTarget: "BILLING", startedAt: new Date().toISOString(), checkoutId: "63300000-0000-4000-8000-000000000001", leftAt: new Date().toISOString() }));
  }, { company: COMPANY.umbrella, invoice: INVOICE.umbrellaRenewal });
}
async function configure(page: Page, values: Partial<Pick<CheckoutControl, "mode" | "holdInvoice" | "failProof">>) {
  await page.evaluate((next) => Object.assign(window.tas633, next), values);
}
async function expectHidden(page: Page) {
  await expect(page.getByRole("alert")).toContainText(hidden);
  await expect(page.getByRole("button", { name: "Copy request id rid-checkout-e2e" })).toBeVisible();
  await expect(page.locator(".company-invoice-facts")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Pay|Return to payment|Check again|Download PDF)/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Check access" })).not.toHaveAttribute("aria-disabled");
}
const calls = (page: Page) => page.evaluate(() => window.tas633.calls);

for (const held of [false, true]) test(`checkout alone denies access with ${held ? "a held" : "a successful"} invoice; a late invoice cannot reopen Billing`, async ({ page }) => {
  await prepare(page);
  await configure(page, { mode: "denied", holdInvoice: held, failProof: true });
  await row(page).click();
  if (held) await expect.poll(() => page.evaluate(() => window.tas633.invoices.length)).toBe(1);
  await expectHidden(page);
  await expect(page.locator(".company-plan-failure")).toBeFocused();
  await page.evaluate(() => { window.tas633.holdInvoice = false; window.tas633.invoices.splice(0).forEach((release) => release()); });
  await expectHidden(page);
  const before = await calls(page);
  await page.clock.install();
  await page.clock.fastForward(30_000);
  expect((await calls(page)).checkout).toBe(before.checkout);
  const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").checkouts ?? [], MOCK_SERVER_KEY);
  expect(stored).toEqual([]);
});

test("repeated denials share one automatic check, then keyboard Check access restores only after fresh proof", async ({ page }) => {
  await prepare(page);
  await configure(page, { mode: "denied" });
  await row(page).click();
  await expect.poll(async () => (await calls(page)).checkout).toBe(2);
  await expectHidden(page);
  const before = await calls(page);
  await page.clock.install();
  await page.clock.fastForward(30_000);
  expect((await calls(page)).checkout).toBe(2);
  expect((await calls(page)).tenant).toBe(before.tenant);
  await page.getByRole("button", { name: "Check access" }).focus();
  await page.keyboard.press("Enter");
  await page.clock.runFor(1_000);
  await expect.poll(async () => (await calls(page)).checkout).toBe(3);
  await expectHidden(page);
  await configure(page, { mode: "pending" });
  await page.getByRole("button", { name: "Check access" }).focus();
  await page.keyboard.press("Enter");
  await page.clock.runFor(1_000);
  await expect(page.getByRole("button", { name: /^Download PDF/ })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("polling checkout refusal hides the invoice even while its parallel refresh is held", async ({ page }) => {
  await prepare(page);
  await row(page).click();
  await expect(page.getByRole("button", { name: "Return to payment" })).toBeVisible();
  await configure(page, { mode: "denied", failProof: true, holdInvoice: true });
  await expectHidden(page);
  await page.evaluate(() => window.tas633.invoices.splice(0).forEach((release) => release()));
  await expectHidden(page);
});

test("manual Check again routes its checkout refusal into Billing access", async ({ page }) => {
  await prepare(page);
  await page.clock.install();
  await row(page).click();
  await page.clock.runFor(1_000);
  await expect(page.getByRole("button", { name: "Return to payment" })).toBeVisible();
  await page.clock.fastForward(300_001);
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  await configure(page, { mode: "denied", failProof: true });
  await page.getByRole("button", { name: "Check again" }).click();
  await page.clock.runFor(1_000);
  await expectHidden(page);
});

test("Return to payment denial hides Billing; a network failure keeps the invoice", async ({ page }) => {
  await prepare(page);
  await row(page).click();
  await expect(page.getByRole("button", { name: "Return to payment" })).toBeVisible();
  await configure(page, { mode: "network" });
  await page.getByRole("button", { name: "Return to payment" }).click();
  await expect(page.getByRole("alert")).toContainText("couldn’t reopen the payment page");
  await expect(page.getByRole("button", { name: /^Download PDF/ })).toBeVisible();
  await configure(page, { mode: "denied", failProof: true });
  await page.getByRole("button", { name: "Return to payment" }).click();
  await expectHidden(page);
});

for (const scope of ["company", "session"] as const) test(`late manual and watched checkout denials from the old ${scope} cannot close the current Billing`, async ({ page, isMobile }) => {
  await prepare(page);
  await row(page).click();
  await expect(page.getByRole("button", { name: "Return to payment" })).toBeVisible();
  await configure(page, { mode: "held" });
  await page.getByRole("button", { name: "Return to payment" }).click();
  await expect.poll(() => page.evaluate(() => window.tas633.checkouts.length)).toBeGreaterThanOrEqual(2);
  if (scope === "company") {
    await switchCompany(page, "Cyberdyne Systems", isMobile);
    await openCompanyZone(page, COMPANY.cyberdyne, "Billing");
    await expect(page.getByRole("heading", { name: /^Invoices/ })).toBeVisible();
  } else {
    await page.evaluate(async (company) => {
      const clientPath = "/src/api/client.ts";
      const { taskaApi } = await import(/* @vite-ignore */ clientPath);
      await taskaApi.reenterCompany(company);
    }, COMPANY.umbrella);
    await configure(page, { mode: "pending" });
    await expect(page.getByRole("button", { name: /^Download PDF/ })).toBeVisible();
  }
  await page.evaluate(() => { window.tas633.mode = "pending"; window.tas633.checkouts.splice(0).forEach((release) => release()); });
  await expect(page.getByText(hidden)).toHaveCount(0);
  if (scope === "company") await expect(page.getByRole("heading", { name: /^Invoices/ })).toBeVisible();
  else await expect(page.getByRole("button", { name: /^Download PDF/ })).toBeVisible();
});


for (const terminal of ["PAID", "EXPIRED", "VOID"] as const) test(`late checkout denial survives a ${terminal} invoice removing the attempt`, async ({ page }) => {
  await prepare(page);
  await configure(page, { mode: "held", holdInvoice: true });
  await row(page).click();
  await expect.poll(() => page.evaluate(() => window.tas633.checkouts.length)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.tas633.invoices.length)).toBe(1);
  await page.evaluate((state) => { window.tas633.invoiceState = state; window.tas633.holdInvoice = false; window.tas633.invoices.splice(0).forEach((answer) => answer()); }, terminal);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("taska.checkout.")).length)).toBe(0);
  await configure(page, { failProof: true });
  await page.evaluate(() => window.tas633.checkouts.splice(0).forEach((reject) => reject()));
  await expectHidden(page);
});

test("late checkout denial survives leaving the invoice for the Billing list", async ({ page }) => {
  await prepare(page);
  await configure(page, { mode: "held" });
  await row(page).click();
  await expect.poll(() => page.evaluate(() => window.tas633.checkouts.length)).toBe(1);
  await page.getByRole("navigation", { name: "Company", exact: true }).getByRole("link", { name: "Billing", exact: true }).click();
  await expect(page.getByRole("heading", { name: /^Invoices/ })).toBeVisible();
  await configure(page, { failProof: true });
  await page.evaluate(() => window.tas633.checkouts.splice(0).forEach((reject) => reject()));
  await expectHidden(page);
  await expect(page.getByRole("heading", { name: /^Invoices/ })).toHaveCount(0);
});

for (const redirect of [true, false]) test(`late manual ${redirect ? "redirect" : "unavailable"} answer does nothing after a polling denial`, async ({ page }) => {
  await prepare(page);
  await row(page).click();
  await expect(page.getByRole("button", { name: "Return to payment" })).toBeVisible();
  await configure(page, { mode: "held" });
  await page.getByRole("button", { name: "Return to payment" }).click();
  await expect.poll(() => page.evaluate(() => window.tas633.answers.length)).toBe(1);
  await configure(page, { mode: "denied", failProof: true });
  await expectHidden(page);
  const before = await calls(page);
  const address = page.url();
  await page.evaluate((go) => window.tas633.answers.splice(0).forEach((answer) => answer(go)), redirect);
  await expectHidden(page);
  await expect(page).toHaveURL(address);
  expect((await calls(page)).checkout).toBe(before.checkout);
});

test("an old poll answered after reopening cannot restore the automatic ownership budget", async ({ page }) => {
  await prepare(page);
  await row(page).click();
  await expect(page.getByRole("button", { name: "Return to payment" })).toBeVisible();
  await configure(page, { mode: "held" });
  await expect.poll(() => page.evaluate(() => window.tas633.answers.length)).toBe(1);
  const before = await calls(page);
  await configure(page, { mode: "denied" });
  await page.getByRole("button", { name: "Return to payment" }).click();
  await expect.poll(async () => (await calls(page)).tenant).toBe(before.tenant + 1);
  await expect(page.getByRole("button", { name: "Return to payment" })).toBeVisible();
  await page.evaluate(() => window.tas633.answers.splice(0).forEach((answer) => answer(true)));
  await expectHidden(page);
  expect((await calls(page)).tenant).toBe(before.tenant + 1);
});
