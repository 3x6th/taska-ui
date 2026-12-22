import { expect, test, type Page } from "@playwright/test";
import { ADMIN, enterAdminCode, openConsole, signInToAdmin } from "./adminApp";

// Taska Admin as an app of its own (TAS-526): its own address, sign-in,
// session and gate. On its own dev server (e2e/adminApp.ts), which runs with
// the companies flag on — so, since TAS-510, on a web session (DESIGN.md §5.8
// R8): Mark signs in with a password and the code emailed to him. The flag
// reaches the console only as that: the build's pin keeps it off for every
// shared module, and a server with it on is where one that started reading it
// would show.

test("asks for an email and a password, and draws nothing of the console", async ({ page }) => {
  await page.goto(ADMIN);

  await expect(page).toHaveTitle("Ladzu Admin");
  await expect(page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  // Only the two fields: no account creation, invitation or provider here.
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Administration" })).toHaveCount(0);
});

test("lets the platform administrator in, from the keyboard, at the first section", async ({ page, isMobile }) => {
  await page.goto(ADMIN);
  await page.getByLabel("Email").fill("mark@example.com");
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.getByLabel("Password", { exact: true }).press("Enter");
  // The emailed code's step takes focus in Code; Enter there is Verify (§4.58).
  await expect(page.getByLabel("Code")).toBeFocused();
  const code = await page.evaluate(() => {
    const box = JSON.parse(window.localStorage.getItem("taska.mockMailbox.v1") ?? "[]") as Array<{ kind?: string; code?: string }>;
    return box.filter((entry) => entry.kind === "ADMIN_LOGIN_CODE").at(-1)?.code ?? "";
  });
  await page.keyboard.type(code);
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeVisible();
  await expect(page).toHaveURL(/#\/data\/[^/]+\/[^/]+$/);
  // The form that had focus has gone: the area's heading takes it, once, on
  // arrival from the card (DESIGN.md §5.8 R3) — through both redirects into
  // the first table.
  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeFocused();
  // The app's own bar: who is signed in, the way out, the product — and none
  // of the product's controls, and no rail exit to projects there are none of.
  const bar = page.locator(".topbar");
  await expect(bar.getByRole("link", { name: "Ladzu Admin" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Ladzu", exact: true })).toHaveAttribute("href", "/");
  if (!isMobile) await expect(bar.getByText("Mark Lee")).toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Back to projects" })).toHaveCount(0);
});

test("refuses an account that is not a platform administrator, and lets it sign out", async ({ page }) => {
  await signInToAdmin(page, "anna@example.com", "/users");

  const heading = page.getByRole("heading", { name: "This account can’t open Ladzu Admin" });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  await expect(page.getByText("You’re signed in as anna@example.com.")).toBeVisible();
  // No section and no part of one.
  await expect(page.getByRole("navigation", { name: "Administration" })).toHaveCount(0);
  await expect(page.locator(".admin-table")).toHaveCount(0);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();
});

test("comes back to a deep link after signing in", async ({ page }) => {
  await signInToAdmin(page, "mark@example.com", "/events/outbox/auth");

  await expect(page.getByRole("heading", { level: 1, name: "Events" })).toBeVisible();
  await expect(page).toHaveURL(/#\/events\/outbox\/auth$/);
  await expect(
    page.getByRole("navigation", { name: "Events views" }).getByRole("link", { name: "Outbox" }),
  ).toHaveAttribute("aria-current", "page");
});

test("keeps the session across a reload, and signs out to the form", async ({ page }) => {
  await openConsole(page);
  await page.getByRole("navigation", { name: "Administration" }).getByRole("link", { name: "Audit" }).click();
  await expect(page).toHaveURL(/#\/audit$/);

  await page.reload();
  await expect(page.getByRole("table", { name: "Audit entries" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toHaveCount(0);

  await page.locator(".topbar").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();
});

test("keeps its session under its own keys, apart from the product's on the same origin", async ({ page }) => {
  // The product's sessions on this origin, as a product tab would leave them —
  // its account record, its tab's company and its classic mock session. Read
  // by the console, they would open a session (or be dropped as naming
  // nobody); unread, the form stays and the values are left as they were.
  const product = {
    "taska.webSession": "product-account",
    "taska.lastCompany": "product-company",
    "taska.mockSession": "product-session",
  };
  await page.goto(ADMIN);
  await page.evaluate((items) => {
    for (const [key, value] of Object.entries(items)) window.localStorage.setItem(key, value);
  }, product);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();

  await page.getByLabel("Email").fill("mark@example.com");
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.locator("form button[type=submit]").click();
  await enterAdminCode(page);
  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeVisible();

  // The console's own record (§5.8 R8), beside the mock server's own state and
  // inbox — and the product's three, untouched.
  const keys = await page.evaluate(() =>
    Object.keys(window.localStorage)
      .filter((key) => key !== "taska.theme" && !key.startsWith("taska.mockServer.") && !key.startsWith("taska.mockAccounts."))
      .sort(),
  );
  expect(keys).toEqual(["taska.admin.webSession", "taska.lastCompany", "taska.mockMailbox.v1", "taska.mockSession", "taska.webSession"]);
  // Signing out of the console leaves the product's sessions where they were.
  await page.locator(".topbar").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();
  for (const [key, value] of Object.entries(product)) {
    expect(await page.evaluate((name) => window.localStorage.getItem(name), key)).toBe(value);
  }
  expect(await page.evaluate(() => window.localStorage.getItem("taska.admin.webSession"))).toBeNull();
});

test("answers an address that is no section with its own not-found", async ({ page }) => {
  await signInToAdmin(page, "mark@example.com", "/nowhere");

  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByText("Ladzu Admin has no page at this address.")).toBeVisible();
  await page.getByRole("link", { name: "Go to Data" }).click();
  await expect(page).toHaveURL(/#\/data\/[^/]+\/[^/]+$/);
  // The way out of the not-found leads into the app, not to the product.
  await expect(page.getByRole("link", { name: "Go to projects" })).toHaveCount(0);
});

// TAS-592 (DESIGN.md §4.59 R3): in web-session mode Sign out ends the
// administrator's session on the server, and a sign-out the server did not
// confirm still signs out, saying so on the card until the next sign-in.
test("signs out of the web session on the server: its record goes, and the ended session no longer renews (TAS-592)", async ({ page }) => {
  await openConsole(page);
  const record = () => page.evaluate(() => window.localStorage.getItem("taska.admin.webSession"));
  const ended = await record();
  expect(ended).not.toBeNull();
  await page.locator(".topbar").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();
  await expect(page.locator(".auth-notice")).toHaveCount(0);
  expect(await record()).toBeNull();

  // The ended session's refresh token no longer renews: put back, the console is signed out again on its first read.
  await page.evaluate((value) => window.localStorage.setItem("taska.admin.webSession", value ?? ""), ended);
  await page.reload();
  await expect(page.getByText("Your session expired. Sign in to continue.")).toBeVisible();
});

/** The console with a sign-out whose answer is seconds away. */
async function signingOut(page: Page) {
  await openConsole(page);
  await page.evaluate(() =>
    window.localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ delayMs: { revokeWebSession: 6000 } })),
  );
  const button = page.locator(".topbar").getByRole("button", { name: "Sign out" });
  await button.click();
  await expect(button).toHaveAttribute("aria-disabled", "true");
  expect(await page.evaluate(() => window.localStorage.getItem("taska.admin.webSession"))).not.toBeNull();
}

test("the console reloaded while signing out opens signed out (TAS-592, §4.59 R1, R3)", async ({ page }) => {
  await signingOut(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem("taska.admin.webSession"))).toBeNull();
});

test("the console closed while signing out — the next tab opens signed out (TAS-592, §4.59 R1, R3)", async ({ page, context }) => {
  await signingOut(page);
  await page.close();
  const next = await context.newPage();
  await next.goto(ADMIN);
  await expect(next.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();
  expect(await next.evaluate(() => window.localStorage.getItem("taska.admin.webSession"))).toBeNull();
});

test("an end the server did not confirm still signs out, and the card says so (TAS-592, §4.59 R2–R3)", async ({ page }) => {
  await openConsole(page);
  const record = () => page.evaluate(() => window.localStorage.getItem("taska.admin.webSession"));
  await page.evaluate(() =>
    window.localStorage.setItem(
      "taska.mockTenantHooks",
      JSON.stringify({ refuseNext: { revokeWebSession: { status: 503, code: "SERVICE_UNAVAILABLE" } } }),
    ),
  );
  await page.locator(".topbar").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeVisible();
  await expect(
    page.getByText(
      "You’re signed out on this device. Ladzu couldn’t confirm the session ended on the server — it ends on its own when it expires.",
    ),
  ).toBeVisible();
  // The request id on a line of its own: 8 under the sentence, 16 before the form.
  await expect(page.locator(".auth-notice-request").getByRole("button", { name: /^Copy request id / })).toBeVisible();
  const gaps = await page.evaluate(async () => {
    await document.fonts.ready;
    const line = document.querySelector(".auth-notice-request") as HTMLElement;
    const box = line.getBoundingClientRect();
    return {
      under: Math.round(box.top - (line.previousElementSibling as HTMLElement).getBoundingClientRect().bottom),
      before: Math.round((line.nextElementSibling as HTMLElement).getBoundingClientRect().top - box.bottom),
    };
  });
  expect(gaps).toEqual({ under: 8, before: 16 });
  expect(await record()).toBeNull();
});
