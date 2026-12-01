import { expect, test, type Page } from "@playwright/test";
import { B2B, signIn } from "./companiesFixtures";

/*
 * Choosing one company for an app's connection (TAS-544, DESIGN.md §4.51)
 * against the companies server, which playwright.config.ts builds with
 * `VITE_TASKA_OAUTH_ORIGIN` set to a stub nobody serves: every navigation to
 * it is intercepted here, so the consent page is a fixture and the step's
 * hand-off is read from the address it went to.
 *
 * On the mock Anna's open companies are Globex and Northwind (FREE — an
 * approval there is refused while `FREE_MCP` is off, the default) and Initech
 * (paid, paused — which never refuses one).
 */

const OAUTH = "http://localhost:8099";
const STATE = "Kx7~e2e-state_0123.secret=";
/** The state as Java's URLEncoder writes it into the answer's path. */
const STATE_IN_PATH = "Kx7%7Ee2e-state_0123.secret%3D";
const ENTRY = `${B2B}/connect?${new URLSearchParams({ state: STATE, client_id: "https://claude.ai/oauth/client", scope: "read write offline_access" })}`;

/** The consent page: a stub, answered whatever the path. */
async function stubConsent(page: Page) {
  await page.route(`${OAUTH}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Consent stub</title><p>consent</p>" }),
  );
}

/** Every console message of the page, to search for the state. */
function consoleOf(page: Page): string[] {
  const said: string[] = [];
  page.on("console", (message) => said.push(message.text()));
  page.on("pageerror", (error) => said.push(error.message));
  return said;
}

/** The state is in none of the page's HTML, its title or localStorage (§4.51). */
async function expectNoStateHeld(page: Page, said: string[]) {
  const held = await page.evaluate(() =>
    JSON.stringify({ html: document.documentElement.outerHTML, title: document.title, local: { ...window.localStorage } }),
  );
  expect(held).not.toContain(STATE);
  expect(held).not.toContain(encodeURIComponent(STATE));
  expect(said.join("\n")).not.toContain(STATE);
}

const step = (page: Page) => page.getByRole("group", { name: "Company" });
const row = (page: Page, name: string) => step(page).getByRole("radio", { name: new RegExp(`^${name}`) });

async function signedIn(page: Page) {
  await signIn(page);
  await expect(page).toHaveURL(`${B2B}/companies`);
}

test("choose, refused on a free plan, choose another, Continue to the consent page; Back replays the same grant", async ({ page }) => {
  const said = consoleOf(page);
  await stubConsent(page);
  await signedIn(page);
  await page.goto(ENTRY);

  // The query left the address before anything else read it.
  await expect(page).toHaveURL(`${B2B}/connect`);
  await expect(page).toHaveTitle("Connect an app — Taska");
  await expect(page.getByRole("heading", { level: 1, name: "Choose a company" })).toBeVisible();
  await expect(page.locator(".connect-lead")).toContainText("The app at claude.ai is asking for read and write access to Taska.");
  await expect(step(page).getByRole("radio")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Continue" })).toHaveAttribute("aria-disabled", "true");
  await expectNoStateHeld(page, said);

  await row(page, "Northwind").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toHaveText("Apps can’t be connected to Northwind on its free plan. Choose another company.");
  await expect(row(page, "Northwind")).toBeEnabled();
  await expectNoStateHeld(page, said);

  await row(page, "Initech").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(new RegExp(`^${OAUTH}/consent\\?state=${STATE_IN_PATH.replace(/[.%]/g, "\\$&")}&tenant_grant=[0-9a-f-]{36}$`));
  const handedOff = page.url();

  // Back before Allow: the step offers only the company chosen, and replays the same key — the same grant.
  await page.goBack();
  await expect(page).toHaveURL(`${B2B}/connect`);
  await expect(page.locator(".connect-lead")).toContainText("You chose Initech for it.");
  await expect(row(page, "Initech")).toBeChecked();
  await expect(row(page, "Globex")).toBeDisabled();
  await expectNoStateHeld(page, said);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(handedOff);
});

test("Cancel sends nothing, goes to the consent page with tenant_choice=cancelled and leaves no request behind", async ({ page }) => {
  await stubConsent(page);
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(request.url());
  });
  await signedIn(page);
  await page.goto(ENTRY);
  await expect(row(page, "Globex")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(`${OAUTH}/consent?state=${encodeURIComponent(STATE)}&tenant_choice=cancelled`);
  expect(sent).toEqual([]);

  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "This connection request isn’t valid" })).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(1); // the theme toggle, nothing else
});

test("a reload keeps the step; signing out forgets the request", async ({ page }) => {
  const said = consoleOf(page);
  await signedIn(page);
  await page.goto(ENTRY);
  await expect(row(page, "Initech")).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(`${B2B}/connect`);
  await expect(row(page, "Initech")).toBeVisible();
  // No «Tokens and apps» and no «Log out» on the step: leaving would lose the request.
  await expect(page.getByText("Signed in as anna@example.com")).toBeVisible();
  await expect(page.getByRole("button", { name: "Log out" })).toHaveCount(0);
  await expectNoStateHeld(page, said);

  await page.goto(`${B2B}/companies`);
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(`${B2B}/login`);
  expect(await page.evaluate(() => window.sessionStorage.getItem("taska.connectRequest"))).toBeNull();
});

test("without a session: sign in, then straight back to the step — not the picker — with the heading focused", async ({ page }) => {
  const said = consoleOf(page);
  await page.goto(ENTRY);
  await expect(page).toHaveURL(`${B2B}/login`);
  await expectNoStateHeld(page, said);
  await page.getByLabel("Email").fill("anna@example.com");
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.locator("form button[type=submit]").click();
  await expect(page).toHaveURL(`${B2B}/connect`);
  await expect(page.getByRole("heading", { level: 1, name: "Choose a company" })).toBeFocused();
  await expect(step(page).getByRole("radio")).toHaveCount(3);
  await expectNoStateHeld(page, said);
});

test("an invalid request is a dead end, drawn without sending anybody to sign in", async ({ page }) => {
  await page.goto(`${B2B}/connect?${new URLSearchParams({ state: STATE, client_id: "c", scope: "write" })}`);
  await expect(page).toHaveURL(`${B2B}/connect`);
  await expect(page.getByRole("heading", { level: 1, name: "This connection request isn’t valid" })).toBeVisible();
  await expect(page.getByText("Go back to the app and start connecting again.")).toBeVisible();
  await expect(page.getByText(/Signed in as/)).toHaveCount(0);
});
