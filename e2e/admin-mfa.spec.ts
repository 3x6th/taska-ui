import { expect, test, type Page } from "@playwright/test";
import { ADMIN, MAILBOX, enterAdminCode, enterAdminPassword, latestAdminCode } from "./adminApp";

// A platform administrator's emailed sign-in code in Taska Admin (TAS-510,
// DESIGN.md §4.58, §5.8 R8). The console's server runs with the companies flag
// on, so it signs in with a web session: Mark's password is answered with the
// code's step, and his code is in the mock's stand-in inbox on this origin.

const adminCodes = (page: Page) =>
  page.evaluate((key) => {
    const box = JSON.parse(window.localStorage.getItem(key) ?? "[]") as Array<{ kind?: string }>;
    return box.filter((mail) => mail.kind === "ADMIN_LOGIN_CODE").length;
  }, MAILBOX);

test("the code's step is the same card: the server's mask, focus in Code, and no console until the code", async ({ page }) => {
  await page.goto(ADMIN);
  await enterAdminPassword(page);

  await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toBeVisible();
  await expect(page.getByLabel("Code")).toBeFocused();
  await expect(page.getByText(/^We sent an 8-digit code to m•••@example\.com\. It works until /)).toBeVisible();
  await expect(page.locator(".auth-card")).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Administration" })).toHaveCount(0);
  expect(await page.evaluate(() => window.localStorage.getItem("taska.admin.webSession"))).toBeNull();

  // A wrong code: the attempts left (TAS-592, §4.59 R6), the code kept and selected, no console.
  const right = await latestAdminCode(page);
  await page.getByLabel("Code").fill(right === "00000000" ? "11111111" : "00000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert")).toHaveText("That code isn’t right. 4 attempts left.");
  await expect(page.getByLabel("Code")).toBeFocused();
  await expect(page.getByLabel("Code")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("navigation", { name: "Administration" })).toHaveCount(0);

  // The right one opens the console.
  await page.getByLabel("Code").fill(right ?? "");
  await page.getByLabel("Code").press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem("taska.admin.webSession"))).not.toBeNull();
});

test("Send a new code waits out the minute, then sends one, and the old code no longer works", async ({ page }) => {
  await page.clock.install();
  await page.goto(ADMIN);
  await enterAdminPassword(page);
  await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toBeVisible();
  const first = await latestAdminCode(page);

  const resend = page.getByRole("button", { name: /^Send a new code/ });
  await expect(page.getByText(/^You can send a new code in \d:\d\d\.$/)).toBeVisible();
  await expect(resend).toHaveAttribute("aria-disabled", "true");
  await page.clock.fastForward(61_000);
  await expect(page.getByText("Didn’t get it? Check your spam folder, or send a new code.")).toBeVisible();
  // The resends left, from the latest answer (TAS-592, §4.59 R6).
  await expect(resend).toHaveAccessibleName("Send a new code (3 left)");
  await resend.click();
  await expect(page.getByText(/^We sent a new code to m•••@example\.com\. It works until /)).toBeVisible();
  await expect(resend).toBeFocused();
  await expect(page.getByText(/^You can send a new code in \d:\d\d\.$/)).toBeVisible();
  expect(await adminCodes(page)).toBe(2);

  await page.getByLabel("Code").fill(first ?? "");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert")).toContainText("That code isn’t right.");

  // Two more, then none left: the button gives way to the sentence, and focus is in Code.
  await page.clock.fastForward(61_000);
  await expect(resend).toHaveAccessibleName("Send a new code (2 left)");
  await resend.click();
  await expect(page.getByText(/^You can send a new code in \d:\d\d\.$/)).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(resend).toHaveAccessibleName("Send a new code (1 left)");
  await resend.click();
  await expect(page.getByText("No more codes can be sent for this sign-in. Start over to get a new one.")).toBeVisible();
  await expect(resend).toHaveCount(0);
  await expect(page.getByLabel("Code")).toBeFocused();
  expect(await adminCodes(page)).toBe(4);

  await enterAdminCode(page);
  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeVisible();
});

test("Start over goes back to the password with the address kept; a reload forgets the step and signs nobody in", async ({ page }) => {
  await page.goto(ADMIN);
  await enterAdminPassword(page);
  await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toBeVisible();

  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue("mark@example.com");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();

  await enterAdminPassword(page);
  await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem("taska.admin.webSession"))).toBeNull();

  // The same password again returns the live challenge: the same code, and no second mail.
  await enterAdminPassword(page);
  await enterAdminCode(page);
  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeVisible();
  expect(await adminCodes(page)).toBe(1);
});

test("an unconfirmed administrator's address is a block with no way around the code", async ({ page }) => {
  await page.goto(ADMIN);
  await page.evaluate(() => window.localStorage.setItem("taska.mockTenantHooks", JSON.stringify({ mfaDestinationUnverified: true })));
  await page.reload();
  await enterAdminPassword(page);

  const heading = page.getByRole("heading", { name: "This account can’t get a sign-in code" });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  await expect(page.getByLabel("Code")).toHaveCount(0);
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await expect(page.getByLabel("Email")).toHaveValue("mark@example.com");
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
});

test("an account without GLOBAL_ADMIN gets no code and the refusal card", async ({ page }) => {
  await page.goto(ADMIN);
  await enterAdminPassword(page, "anna@example.com");

  await expect(page.getByRole("heading", { name: "This account can’t open Taska Admin" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toHaveCount(0);
  expect(await adminCodes(page)).toBe(0);
});
