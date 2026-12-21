import { expect, test, type Page } from "@playwright/test";
import { ANNA, B2B, COMPANY, companyPath, companyRow, inCompany, setHooks, signIn } from "./companiesFixtures";

/*
 * The companies build's tokens and connected apps (TAS-509; DESIGN.md §5.9
 * «сборка B2B», §4.45) against the third e2e server: a token issued for the
 * tab's company and named in another tab (AC1), a FREE company's refusal with
 * Revoke still there (AC2), the lost answer's replay, the value gone with the
 * dialog (AC4), Disconnect of one company's connection (TAS-556, K6 closed at
 * develop `51aeb232`) — from any web session of the owner since develop
 * `13e240d2` (TAS-564 B9, DESIGN.md §4.57 R12), another company's row
 * included — and `/account` from the picker.
 *
 * On the mock by default Northwind and Globex are FREE, so they refuse a new
 * token (`FREE_PERSONAL_API_TOKENS` off); Initech is paid — and paused, which
 * never refuses one. Anna holds two tokens with no company and one each in
 * Northwind and Globex; Claude is connected in Northwind and Initech, ChatGPT
 * in none.
 */

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

/** Everything the page and the browser hold for this origin, as one string to search. */
const everythingHeld = (page: Page) =>
  page.evaluate(() =>
    JSON.stringify({
      html: document.documentElement.outerHTML,
      local: { ...window.localStorage },
      session: { ...window.sessionStorage },
      url: window.location.href,
    }),
  );

/** Signs Anna in and waits for the picker: an address asked for before the session is stored would meet the sign-in again. */
async function signedIn(page: Page) {
  await signIn(page);
  await expect(page).toHaveURL(`${B2B}/companies`);
}

async function tokensIn(page: Page, companyId: string) {
  await page.goto(companyPath(companyId, "/settings/tokens"));
  const list = page.getByRole("list", { name: "Your access tokens" });
  await expect(list.getByRole("listitem").first()).toBeVisible();
  return list;
}

async function createToken(page: Page, name: string) {
  await page.getByRole("button", { name: "Create token" }).click();
  const dialog = page.getByRole("dialog", { name: "New access token" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("button", { name: "Create token" }).click();
  return dialog;
}

test("a token made in one tab's company is named in another tab's list, with the company it works in (AC1, AC4)", async ({ page, context }) => {
  await signedIn(page);
  const list = await tokensIn(page, COMPANY.initech);
  await expect(page.getByText("Tokens you create here work only in Initech.", { exact: false })).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(4);

  await page.getByRole("button", { name: "Create token" }).click();
  const form = page.getByRole("dialog", { name: "New access token" });
  await expect(form.getByText("The token works only in Initech. For another company, switch to it first.")).toBeVisible();
  await form.getByRole("textbox", { name: "Name" }).fill("Initech helpdesk bot");
  await form.getByRole("button", { name: "Create token" }).click();
  const created = page.getByRole("dialog", { name: "Token created" });
  await expect(created.getByText(/^Company: Initech · Read · Expires /)).toBeVisible();
  const secret = await created.locator(".token-secret-input").inputValue();
  expect(secret).toMatch(/^tsk_pat_/);
  await created.getByRole("button", { name: "Copy token" }).click();
  await created.getByRole("button", { name: "Done" }).click();
  await expect(created).toHaveCount(0);
  await expect(list.getByRole("listitem").first()).toContainText("Initech helpdesk bot");
  await expect(list.getByRole("listitem").first()).toContainText("Company: Initech");
  // The value left with the dialog: nowhere in the page, storage or address.
  expect(await everythingHeld(page)).not.toContain(secret);

  // Another tab, in another company, reads the same server.
  const other = await context.newPage();
  const otherList = await tokensIn(other, COMPANY.northwind);
  const row = otherList.getByRole("listitem").filter({ hasText: "Initech helpdesk bot" });
  await expect(row).toContainText("Company: Initech");
  await expect(otherList.getByRole("listitem").filter({ hasText: "Weekly report script" })).toContainText("Company: Not stated");
  expect(await everythingHeld(other)).not.toContain(secret);
});

test("a FREE company refuses a new token in words that name no cause, and Revoke still works (AC2)", async ({ page }) => {
  await signedIn(page);
  const list = await tokensIn(page, COMPANY.northwind);
  const dialog = await createToken(page, "Northwind CI");
  await expect(
    dialog.getByText("Creating access tokens isn’t available right now. You can still revoke the tokens you have."),
  ).toBeVisible();
  await expect(page).toHaveURL(companyPath(COMPANY.northwind, "/settings/tokens"));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  const before = await list.getByRole("listitem").count();
  const row = list.getByRole("listitem").filter({ hasText: "Northwind deploy bot" });
  await row.getByRole("button", { name: "Revoke Northwind deploy bot" }).click();
  await row.getByRole("button", { name: "Revoke token" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(before - 1);
});

test("an answer that never came: the fields lock, Create token again replays the same token — one, not two", async ({ page }) => {
  await signedIn(page);
  const list = await tokensIn(page, COMPANY.initech);
  await setHooks(page, { loseAnswer: ["createTenantPersonalToken"] });
  const dialog = await createToken(page, "Replayed runner");
  await expect(
    dialog.getByText("Ladzu couldn’t confirm the token was created. Press Create token again — it won’t create a second one."),
  ).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveAttribute("readonly", "");
  await dialog.getByRole("button", { name: "Create token" }).click();
  const created = page.getByRole("dialog", { name: "Token created" });
  await expect(created.locator(".token-secret-input")).toHaveValue(/^tsk_pat_/);
  await created.getByRole("button", { name: "Done" }).click();
  await expect(list.getByRole("listitem").filter({ hasText: "Replayed runner" })).toHaveCount(1);
  await page.reload();
  await expect(list.getByRole("listitem").filter({ hasText: "Replayed runner" })).toHaveCount(1);
});

test("Disconnect on an app connected in two companies ends the pressed company's connection alone (TAS-556)", async ({ page }) => {
  await signedIn(page);
  await page.goto(companyPath(COMPANY.northwind, "/settings/connected-apps"));
  const list = page.getByRole("list", { name: "Your connected apps" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list.getByRole("listitem").filter({ hasText: "Claude" })).toHaveCount(2);
  // The B2B server has the authorization server's origin (TAS-544): the steps, the company chosen on the way.
  const guide = page.getByRole("region", { name: "Connect an AI app" });
  await expect(guide.getByText("Choose Connect, sign in to Ladzu, choose a company and allow access.")).toBeVisible();
  await list.getByRole("button", { name: "Disconnect Claude from Northwind" }).click();
  await expect(
    page.getByText("Disconnect Claude from Northwind? Its access there stops at once, and it will need your permission to connect again."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Disconnect app" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("listitem").filter({ hasText: "Company: Initech" })).toContainText("Claude");
  await expect(list.getByRole("listitem").filter({ hasText: "Company: Northwind" })).toHaveCount(0);
  // No row after the pressed one: the last one before it — Initech's Disconnect (§5.9, §4.57 R12).
  await expect(list.getByRole("button", { name: "Disconnect Claude from Initech" })).toBeFocused();
  // The answer, not only the optimistic removal, before the reload.
  await expect(page.locator(".visually-hidden[role=status]").filter({ hasText: "Claude was disconnected" })).toHaveText(
    "Claude was disconnected from Northwind.",
  );
  // The server's word, in another load: Initech's connection is still there.
  await page.reload();
  const again = page.getByRole("list", { name: "Your connected apps" });
  await expect(again.getByRole("listitem")).toHaveCount(2);
  await expect(again.getByRole("listitem").filter({ hasText: "Company: Initech" })).toContainText("Claude");
});

test("another company's connection is disconnected from this company's Settings (TAS-564 B9, §4.57 R12)", async ({ page }) => {
  await signedIn(page);
  await page.goto(companyPath(COMPANY.northwind, "/settings/connected-apps"));
  const list = page.getByRole("list", { name: "Your connected apps" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  const initech = list.getByRole("listitem").filter({ hasText: "Company: Initech" });
  await expect(initech.getByRole("link")).toHaveCount(0);
  await expect(initech).not.toContainText("To disconnect it");
  await expect(list.getByRole("button", { name: "Disconnect ChatGPT" })).toBeVisible();
  await expect(list.getByRole("button", { name: "Disconnect Claude from Northwind" })).toBeVisible();
  await initech.getByRole("button", { name: "Disconnect Claude from Initech" }).click();
  await page.getByRole("button", { name: "Disconnect app" }).click();
  await expect(page.locator(".visually-hidden[role=status]").filter({ hasText: "Claude was disconnected" })).toHaveText(
    "Claude was disconnected from Initech.",
  );
  await page.reload();
  const after = page.getByRole("list", { name: "Your connected apps" });
  await expect(after.getByRole("listitem")).toHaveCount(2);
  await expect(after.getByRole("listitem").filter({ hasText: "Company: Initech" })).toHaveCount(0);
});

test("/account from the picker: every token and app outside every company, revoke there, and back to the picker", async ({ page }) => {
  await signedIn(page);
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await expect(page).toHaveURL(`${B2B}/account`);
  await expect(page).toHaveTitle("Account — Ladzu");
  // The same card, its contents changed in place.
  await expect(page.locator(".auth-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeFocused();
  // §4.59 R8: Email first, the account's address in it, then the tokens and the apps.
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Email", /^Access tokens/, /^Connected apps/]);
  await expect(page.locator(".account-email .settings-account-email")).toHaveText("anna@example.com");
  const tokens = page.getByRole("list", { name: /^Access tokens/ });
  await expect(tokens.getByRole("listitem")).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Create token" })).toHaveCount(0);
  const apps = page.getByRole("list", { name: /^Connected apps/ });
  await expect(apps.getByRole("listitem")).toHaveCount(3);
  // Every row is disconnected here, a company's too (TAS-564 B9, §4.57 R12).
  await expect(page.getByText("You can revoke and disconnect them here; to create a token, open a company.", { exact: false })).toBeVisible();
  await expect(apps.getByRole("button", { name: /^Disconnect Claude from / })).toHaveCount(2);
  await expect(apps.getByRole("link")).toHaveCount(0);
  await expect(apps.getByRole("button", { name: "Disconnect ChatGPT" })).toBeVisible();

  const row = tokens.getByRole("listitem").filter({ hasText: "Globex weekly export" });
  await expect(row).toContainText("Company: Globex");
  await row.getByRole("button", { name: "Revoke Globex weekly export" }).click();
  await row.getByRole("button", { name: "Revoke token" }).click();
  await expect(tokens.getByRole("listitem")).toHaveCount(3);
  // The answer, not only the optimistic removal, before the reload.
  await expect(page.locator(".account-section .visually-hidden[role=status]").first()).toHaveText("The token “Globex weekly export” was revoked.");
  await page.reload();
  await expect(page.getByRole("list", { name: /^Access tokens/ }).getByRole("listitem")).toHaveCount(3);

  await page.getByRole("link", { name: "All companies" }).click();
  await expect(page).toHaveURL(`${B2B}/companies`);
  await expect(companyRow(page, /^Northwind/)).toBeVisible();
});

test("an address under a company leaves its prefix for /account, on a fresh load too", async ({ page }) => {
  await signedIn(page);
  await page.goto(companyPath(COMPANY.northwind, "/account"));
  await expect(page).toHaveURL(`${B2B}/account`);
  await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
  await expect(page.locator(".auth-card-wrap.is-app-entrance")).toHaveCount(1);
  // The first screen of the tab takes no focus.
  await expect(page.getByRole("heading", { level: 1, name: "Account" })).not.toBeFocused();
});

/**
 * release-reviewer B1: a tab that came to `/account` from inside a company
 * still holds it, so its writes go with that company's session; if the company
 * closes while one is out, the write is sent once more — with the account
 * session — rather than dropped behind a row that left.
 */
async function accountHoldingInitech(page: Page) {
  await inCompany(page, "Initech", COMPANY.initech);
  await page.goto(`${B2B}/companies`);
  await expect(companyRow(page, /^Initech/)).toHaveAttribute("aria-current", "true");
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await expect(page).toHaveURL(`${B2B}/account`);
  await expect(page.getByRole("list", { name: /^Access tokens/ }).getByRole("listitem")).toHaveCount(4);
  await expect(page.getByRole("list", { name: /^Connected apps/ }).getByRole("listitem")).toHaveCount(3);
  // Anna loses Initech while the card is open.
  await setHooks(page, { suspend: [{ tenantId: COMPANY.initech, userId: ANNA }] });
}

/** The tokens' (0) or the apps' (1) hidden status — after the Email section (§4.59 R8). */
const sectionStatus = (page: Page, section: number) =>
  page.locator(".account-section:not(.account-email)").nth(section).locator(".visually-hidden[role=status]");

test("/account: a revoke still lands when the held company closes while it is out (B1)", async ({ page }) => {
  await accountHoldingInitech(page);
  const tokens = page.getByRole("list", { name: /^Access tokens/ });
  const row = tokens.getByRole("listitem").filter({ hasText: "Globex weekly export" });
  await row.getByRole("button", { name: "Revoke Globex weekly export" }).click();
  await row.getByRole("button", { name: "Revoke token" }).click();
  await expect(sectionStatus(page, 0)).toHaveText("The token “Globex weekly export” was revoked.");
  await expect(tokens.getByRole("listitem")).toHaveCount(3);
  await page.reload();
  await expect(page.getByRole("list", { name: /^Access tokens/ }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText("Globex weekly export")).toHaveCount(0);
});

test("/account: a Disconnect still lands when the held company closes while it is out (B1)", async ({ page }) => {
  await accountHoldingInitech(page);
  const apps = page.getByRole("list", { name: /^Connected apps/ });
  await apps.getByRole("button", { name: "Disconnect ChatGPT" }).click();
  await page.getByRole("button", { name: "Disconnect app" }).click();
  await expect(sectionStatus(page, 1)).toHaveText("ChatGPT was disconnected.");
  await expect(apps.getByRole("listitem")).toHaveCount(2);
  await page.reload();
  await expect(page.getByRole("list", { name: /^Connected apps/ }).getByRole("listitem")).toHaveCount(2);
  await expect(page.getByText("ChatGPT", { exact: true })).toHaveCount(0);
});
