import { expect, test } from "@playwright/test";
import { ADMIN, openConsole, signInToAdmin } from "./adminApp";

// Taska Admin as an app of its own (TAS-526): its own address, sign-in,
// session and gate. On its own dev server (e2e/adminApp.ts), which runs with
// the companies flag on. The console is classic by construction and reads
// neither that flag nor the router mode; the build's pin is a guard for a
// shared module that may come to, and a server with the flag on is where it
// would show — Mark signing in with a password and landing in the console.

test("asks for an email and a password, and draws nothing of the console", async ({ page }) => {
  await page.goto(ADMIN);

  await expect(page).toHaveTitle("Taska Admin");
  await expect(page.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeVisible();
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

  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeVisible();
  await expect(page).toHaveURL(/#\/data\/[^/]+\/[^/]+$/);
  // The form that had focus has gone: the area's heading takes it, once, on
  // arrival from the card (DESIGN.md §5.8 R3) — through both redirects into
  // the first table.
  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeFocused();
  // The app's own bar: who is signed in, the way out, the product — and none
  // of the product's controls, and no rail exit to projects there are none of.
  const bar = page.locator(".topbar");
  await expect(bar.getByRole("link", { name: "Taska Admin" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Taska", exact: true })).toHaveAttribute("href", "/");
  if (!isMobile) await expect(bar.getByText("Mark Lee")).toBeVisible();
  await expect(page.getByRole("button", { name: "Notifications" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Back to projects" })).toHaveCount(0);
});

test("refuses an account that is not a platform administrator, and lets it sign out", async ({ page }) => {
  await signInToAdmin(page, "anna@example.com", "/users");

  const heading = page.getByRole("heading", { name: "This account can’t open Taska Admin" });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  await expect(page.getByText("You’re signed in as anna@example.com.")).toBeVisible();
  // No section and no part of one.
  await expect(page.getByRole("navigation", { name: "Administration" })).toHaveCount(0);
  await expect(page.locator(".admin-table")).toHaveCount(0);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "Sign in to Taska Admin" })).toHaveCount(0);

  await page.locator(".topbar").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeVisible();
});

test("keeps its session under its own keys, apart from the product's on the same origin", async ({ page }) => {
  // A product session on this origin, as a product tab would leave it. Read by
  // the console, it would open a session (or be dropped as naming nobody);
  // unread, the form stays and the value is left as it was.
  await page.goto(ADMIN);
  await page.evaluate(() => window.localStorage.setItem("taska.mockSession", "product-session"));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeVisible();

  await page.getByLabel("Email").fill("mark@example.com");
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.locator("form button[type=submit]").click();
  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeVisible();

  const keys = await page.evaluate(() => Object.keys(window.localStorage).filter((key) => key !== "taska.theme").sort());
  expect(keys).toEqual(["taska.admin.mockSession", "taska.mockSession"]);
  // Signing out of the console leaves the product's session where it was.
  await page.locator(".topbar").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem("taska.mockSession"))).toBe("product-session");
  expect(await page.evaluate(() => window.localStorage.getItem("taska.admin.mockSession"))).toBeNull();
});

test("answers an address that is no section with its own not-found", async ({ page }) => {
  await signInToAdmin(page, "mark@example.com", "/nowhere");

  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByText("Taska Admin has no page at this address.")).toBeVisible();
  await page.getByRole("link", { name: "Go to Data" }).click();
  await expect(page).toHaveURL(/#\/data\/[^/]+\/[^/]+$/);
  // The way out of the not-found leads into the app, not to the product.
  await expect(page.getByRole("link", { name: "Go to projects" })).toHaveCount(0);
});
