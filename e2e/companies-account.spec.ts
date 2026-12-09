import { expect, test, type Page } from "@playwright/test";
import { B2B, COMPANY, companyPath, companyRow, inCompany, setHooks, signIn } from "./companiesFixtures";

/*
 * TAS-527 against the companies build (art-director's evidence E1–E12 where a
 * suite can hold them; api-contract-guard §3, §6, §8): the reset from the
 * sign-in card by an emailed link, Settings › Account's email change by code
 * and password change, the new address in every tab of the account, and
 * nothing of a token, a code or a password left in the browser's storage.
 *
 * The mail is the companies mock's stand-in inbox, `taska.mockMailbox.v1`,
 * read here and only here (`page.evaluate`) — nothing in the app reads it.
 */

const MAILBOX = "taska.mockMailbox.v1";
const PASSWORD = "a long new password";

interface Mail {
  to: string;
  kind: "PASSWORD_RECOVERY" | "EMAIL_CHANGE_CODE";
  link?: string;
  code?: string;
}

const mailbox = (page: Page) => page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "[]") as Mail[], MAILBOX);

/** The newest mail of a kind, waited for. */
async function lastMail(page: Page, kind: Mail["kind"]): Promise<Mail> {
  await expect.poll(async () => (await mailbox(page)).filter((mail) => mail.kind === kind).length).toBeGreaterThan(0);
  const box = await mailbox(page);
  return box.filter((mail) => mail.kind === kind).at(-1) as Mail;
}

/** Everything the browser keeps for this origin but the stand-in inbox — where a mail would be. */
const storedOutsideTheInbox = (page: Page) =>
  page.evaluate((inbox) => {
    const dump = (storage: Storage) =>
      Object.keys(storage)
        .filter((key) => key !== inbox)
        .map((key) => `${key}=${storage.getItem(key)}`)
        .join("\n");
    return `${dump(window.localStorage)}\n${dump(window.sessionStorage)}`;
  }, MAILBOX);

async function requestLink(page: Page, email: string) {
  await page.goto(`${B2B}/forgot-password`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeFocused();
}

/** Signs in with a password the mock checks (once TAS-527 has set one). */
async function signInWith(page: Page, email: string, password: string) {
  await page.goto(`${B2B}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.locator("form button[type=submit]").click();
}

async function openAccount(page: Page) {
  await page.goto(companyPath(COMPANY.northwind, "/settings/account"));
  await expect(page.getByRole("heading", { level: 1, name: /Account/ })).toBeVisible();
  // The account has answered: the rows are as they stay.
  await expect(page.locator(".settings-account-email")).toBeVisible();
}

test.describe("the sign-in card's way to a reset (E1)", () => {
  test("the companies build: a ghost link in the hint's slot, to /forgot-password with the typed address", async ({ page }) => {
    await page.goto(`${B2B}/login`);
    await expect(page.getByText("Taska has no password reset yet.", { exact: false })).toHaveCount(0);
    await page.getByLabel("Email").fill("anna@example.com");
    const link = page.getByRole("link", { name: "Forgot your password?" });
    await expect(link).toHaveAttribute("href", "/forgot-password");
    await link.click();
    await expect(page).toHaveURL(`${B2B}/forgot-password`);
    await expect(page.getByLabel("Email")).toHaveValue("anna@example.com");
    await expect(page.getByLabel("Email")).toBeFocused();
  });

  test("today's build: /login as it was — the old hint, no link, and no reset route", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByText("Forgot your password? Taska has no password reset yet.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Forgot your password?" })).toHaveCount(0);
    await page.goto("/forgot-password");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });
});

test.describe("the reset by an emailed link (AC: recovery never says whether an account exists)", () => {
  test("E3: an unknown and an existing address get the same view, byte for byte but the address; only the existing gets mail", async ({ page }) => {
    const views: string[] = [];
    for (const email of ["nobody@nowhere.test", "anna@example.com"]) {
      await requestLink(page, email);
      views.push(
        (await page.locator(".auth-card").innerHTML())
          .replaceAll(email, "{email}")
          .replace(/\d+:\d\d/g, "m:ss")
          .replace(/(id|aria-describedby)="[^"]*"/g, ""),
      );
    }
    expect(views[1]).toBe(views[0]);
    expect((await mailbox(page)).map((mail) => mail.to)).toEqual(["anna@example.com"]);
  });

  test("E4: the link opens the form with the token out of the address, sets the password, signs this browser out, and lands on /login", async ({ page }) => {
    // A session in this browser, inside a company — the lead says it is one of them.
    await inCompany(page, "Northwind", COMPANY.northwind);
    await requestLink(page, "anna@example.com");
    const { link } = await lastMail(page, "PASSWORD_RECOVERY");
    const token = new URL(link ?? "").searchParams.get("token") ?? "";
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    await page.goto(link ?? "");
    await expect(page).toHaveURL(`${B2B}/reset-password`);
    await expect(page.getByRole("heading", { level: 1, name: "Choose a new password" })).toBeVisible();
    await expect(
      page.getByText(
        "Setting a new password signs you out of Taska on every device, this browser included. It also revokes your access tokens and disconnects your connected apps.",
      ),
    ).toBeVisible();
    // Signed in here, `/login` goes on into the app, and the ghost says so (N3).
    await expect(page.getByRole("link", { name: "Back to Taska" })).toHaveAttribute("href", "/login");
    await expect(page.getByLabel("New password")).toBeFocused();
    // The invitation's capture never saw it: no invite form, no preview.
    await expect(page.getByRole("tab")).toHaveCount(0);
    expect(await storedOutsideTheInbox(page)).not.toContain(token);

    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page.getByLabel("New password")).toHaveAccessibleDescription("Enter a new password.");
    await page.getByLabel("New password").fill("short");
    await page.getByRole("button", { name: "Set new password" }).click();
    // The client's sentence for `newPassword` (§4.55 R3, the credential forms' shared map): the gateway's words are «Invalid value».
    await expect(page.getByRole("alert")).toHaveText("That password doesn’t meet the rule under New password.");
    await expect(page.getByLabel("New password")).toHaveAttribute("aria-invalid", "true");

    // Nothing but the form in flight between the press and `/login`, through the 204 and the sign-out (B1).
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { seenTexts: string[] }).seenTexts = seen;
      new MutationObserver(() => seen.push(document.body.innerText)).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await page.getByLabel("New password").fill(PASSWORD);
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page).toHaveURL(`${B2B}/login`);
    const texts = await page.evaluate(() => (window as unknown as { seenTexts: string[] }).seenTexts);
    expect(texts.some((text) => text.includes("Open the link from your email again"))).toBe(false);
    expect(texts.some((text) => text.includes("Setting password"))).toBe(true);
    const notice = page.getByText("Password reset. Sign in with your email and new password.");
    await expect(notice).toBeVisible();
    await expect(page.getByLabel("Email")).toBeFocused();
    await expect(page.getByLabel("Email")).toHaveAccessibleDescription("Password reset. Sign in with your email and new password.");
    expect(await page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();
    const stored = await storedOutsideTheInbox(page);
    for (const secret of [token, PASSWORD]) expect(stored).not.toContain(secret);

    // The old password (any, until now) no longer signs in; the new one does.
    await page.getByLabel("Email").fill("anna@example.com");
    await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
    await page.locator("form button[type=submit]").click();
    await expect(page.getByRole("alert")).toContainText("Invalid credentials");
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.locator("form button[type=submit]").click();
    await expect(page).toHaveURL(/\/companies$|\/c\//);
  });

  test("E5: a link used once, one expired, one malformed — the one dead-link sentence, focused; a reload asks for the link again", async ({ page }) => {
    await requestLink(page, "anna@example.com");
    const { link } = await lastMail(page, "PASSWORD_RECOVERY");
    await page.goto(link ?? "");
    await page.getByLabel("New password").fill(PASSWORD);
    await page.getByRole("button", { name: "Set new password" }).click();
    await expect(page).toHaveURL(`${B2B}/login`);

    const dead = "This reset link no longer works: it expired or was already used. If you asked for more than one link, open the newest, or request a new one.";
    const expectDead = async () => {
      await expect(page.getByText(dead)).toBeVisible();
      await expect(page.locator(".auth-refusal-block")).toBeFocused();
      await expect(page.getByLabel("New password")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Request a new link" })).toHaveAttribute("href", "/forgot-password");
    };
    // Used.
    await page.goto(link ?? "");
    await page.getByLabel("New password").fill("another long password");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expectDead();

    // Expired: past its 15 minutes on the mock's clock.
    await requestLink(page, "anna@example.com");
    const second = await lastMail(page, "PASSWORD_RECOVERY");
    await setHooks(page, { clockOffsetMs: 16 * 60_000 });
    await page.goto(second.link ?? "");
    await page.getByLabel("New password").fill("another long password");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expectDead();
    await setHooks(page, null);

    // Malformed: the server's `token` violation is the same dead link.
    await page.goto(`${B2B}/reset-password?token=too-short`);
    await expect(page).toHaveURL(`${B2B}/reset-password`);
    await page.getByLabel("New password").fill("another long password");
    await page.getByRole("button", { name: "Set new password" }).click();
    await expectDead();

    // A reload: the token was in memory only.
    await page.reload();
    await expect(page.getByText("Open the link from your email again to choose a new password.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Request a new link" })).toBeVisible();
  });

  test("E2/E3: a 429 says the wait; Resend opens after the wait, says it in the status, and counts again", async ({ page }) => {
    await page.goto(`${B2B}/forgot-password`);
    await setHooks(page, { refuseNext: { requestPasswordRecovery: { status: 429, code: "RATE_LIMITED", retryAfterSeconds: 42 } } });
    await page.getByLabel("Email").fill("anna@example.com");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByRole("alert")).toHaveText("Too many attempts. Try again in 42 seconds.");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeFocused();
    const resend = page.getByRole("button", { name: "Resend link" });
    await expect(resend).toHaveAttribute("aria-disabled", "true");
    await expect(page.locator(".auth-hint")).toContainText("You can resend in");
    // The rest of the minute, skipped on the page's clock.
    await page.clock.install();
    await page.clock.fastForward(61_000);
    await expect(page.locator(".auth-hint")).toHaveText("Didn’t get it? Check your spam folder, then resend.", { timeout: 10_000 });
    await expect(resend).not.toHaveAttribute("aria-disabled");
    await resend.click();
    await expect(page.getByRole("status")).toHaveText(
      "If anna@example.com belongs to a Taska account, we’ve sent another link there. Open it to choose a new password.",
    );
    await expect(resend).toBeFocused();
    await expect(page.locator(".auth-hint")).toContainText("You can resend in");
    expect((await mailbox(page)).filter((mail) => mail.kind === "PASSWORD_RECOVERY")).toHaveLength(2);
  });
});

test.describe("Settings › Account (AC: the profile is updated in every company tab)", () => {
  test("E10: the email change by code shows the new address in every tab of the account without a reload; it signs in, the old one does not", async ({
    context,
    isMobile,
  }) => {
    test.skip(isMobile, "the tabs are the desktop reader's; the flow is the same at every width");
    const a = await context.newPage();
    await inCompany(a, "Northwind", COMPANY.northwind);
    const b = await context.newPage();
    await b.goto(companyPath(COMPANY.globex, "/settings/profile"));
    await expect(b.locator(".settings-profile-email")).toHaveText("anna@example.com");
    await expect(b.locator("#notification-email-description")).toHaveText("anna@example.com");
    const c = await context.newPage();
    await c.goto(`${B2B}/companies`);
    await expect(c.getByText("Signed in as anna@example.com")).toBeVisible();

    await openAccount(a);
    await a.getByRole("button", { name: "Change email" }).click();
    await expect(a.getByLabel("New email")).toBeFocused();
    await a.getByLabel("New email").fill("sofia@example.com");
    await a.getByLabel("Current password", { exact: true }).fill("anything");
    await a.getByRole("button", { name: "Send code" }).click();
    // An address in use (409 EMAIL_IN_USE, §4.55 R2): the client's sentence, on New email, no words.
    await expect(a.getByRole("alert")).toHaveText("That email already belongs to a Taska account.");
    await expect(a.getByLabel("New email")).toHaveAttribute("aria-invalid", "true");
    await a.getByLabel("New email").fill("anna.new@example.com");
    await a.getByRole("button", { name: "Send code" }).click();
    await expect(a.getByLabel("Code")).toBeFocused();
    await expect(a.getByText(/^We sent a code to a\*\*\*@example\.com\. It works until /)).toBeVisible();
    // The 201's wait (retryAfterSeconds 60): Send a new code waits it out (R1).
    await expect(a.locator(".settings-account-form .auth-field-hint")).toHaveText(/^You can send a new code in (1:00|0:[0-5]\d)\.$/);
    await expect(a.getByRole("button", { name: "Send a new code" })).toHaveAttribute("aria-disabled", "true");
    // The password left memory with the 201.
    await expect(a.locator('input[type="password"]')).toHaveCount(0);

    const { code } = await lastMail(a, "EMAIL_CHANGE_CODE");
    // Not eight digits: the client's refusal on Code, with no request (§4.55 R3, H1b).
    await a.getByLabel("Code").fill("1234567");
    await a.getByRole("button", { name: "Change email" }).click();
    await expect(a.getByLabel("Code")).toBeFocused();
    await expect(a.getByLabel("Code")).toHaveAccessibleDescription(/That code isn’t right\./);
    await expect(a.getByRole("alert")).toHaveCount(0);
    const wrong = code === "00000000" ? "11111111" : "00000000";
    await a.getByLabel("Code").fill(wrong);
    await a.getByLabel("Code").press("Enter");
    // The client's sentence for `code` (R3): the gateway's words are only ever «Invalid value».
    await expect(a.getByRole("alert")).toHaveText("That code isn’t right.");
    await expect(a.getByText("Invalid value")).toHaveCount(0);
    await expect(a.getByLabel("Code")).toHaveAttribute("aria-invalid", "true");
    await a.getByLabel("Code").fill(`${code?.slice(0, 4)}-${code?.slice(4)}`);
    await a.getByRole("button", { name: "Change email" }).click();
    await expect(a.getByRole("status").filter({ hasText: "Email changed." })).toHaveText("Email changed. Sign in with the new address from now on.");
    await expect(a.getByRole("button", { name: "Change email" })).toBeFocused();
    await expect(a.locator(".settings-account-email")).toHaveText("anna.new@example.com");

    // Every other tab of the account: no reload, no notice.
    await expect(b.locator(".settings-profile-email")).toHaveText("anna.new@example.com");
    await expect(b.locator("#notification-email-description")).toHaveText("anna.new@example.com");
    await expect(c.getByText("Signed in as anna.new@example.com")).toBeVisible();
    await b.getByRole("button", { name: /Open profile/ }).click();
    await expect(b.getByText("anna.new@example.com").first()).toBeVisible();

    const storage = await storedOutsideTheInbox(a);
    for (const secret of [code ?? "", "anything"]) expect(storage).not.toContain(secret);

    // The new address signs in; the old one signs in to nothing.
    await c.getByRole("button", { name: "Log out" }).click();
    await expect(c).toHaveURL(`${B2B}/login`);
    await signIn(c, "anna@example.com");
    await expect(c.getByRole("alert")).toContainText("Invalid credentials");
    await signIn(c, "anna.new@example.com");
    await expect(c).toHaveURL(/\/companies$|\/c\//);
  });

  test("E8: a dead code — out of attempts — is one sentence, focused; Start over returns to step 1 with the address kept", async ({ page }) => {
    await inCompany(page, "Northwind", COMPANY.northwind);
    await openAccount(page);
    await page.getByRole("button", { name: "Change email" }).click();
    await page.getByLabel("New email").fill("anna.new@example.com");
    await page.getByLabel("Current password", { exact: true }).fill("anything");
    await page.getByRole("button", { name: "Send code" }).click();
    // The challenge exists before the clock moves past its ten minutes.
    await expect(page.getByLabel("Code")).toBeFocused();
    await setHooks(page, { clockOffsetMs: 11 * 60_000 });
    await page.getByLabel("Code").fill("12345678");
    await page.getByRole("button", { name: "Change email" }).click();
    await expect(page.locator(".settings-account-dead")).toBeFocused();
    await expect(page.getByText("This code can’t be used any more. Start over to get a new one.")).toBeVisible();
    await setHooks(page, null);
    await page.getByRole("button", { name: "Start over" }).click();
    await expect(page.getByLabel("New email")).toHaveValue("anna.new@example.com");
    await expect(page.getByLabel("Current password", { exact: true })).toBeFocused();
    await expect(page.getByLabel("Current password", { exact: true })).toHaveValue("");
  });

  test("E9: the password change — a wrong current password in the server's words, then the new one, which signs in", async ({ page }) => {
    await inCompany(page, "Northwind", COMPANY.northwind);
    await openAccount(page);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByLabel("Current password", { exact: true })).toBeFocused();
    await page.getByLabel("Current password", { exact: true }).fill("anything");
    await page.getByLabel("New password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Password changed." })).toBeVisible();
    await expect(page.getByRole("button", { name: "Change password" })).toBeFocused();

    // Now the server checks it: a wrong one is a violation, never a sign-out.
    await page.getByRole("button", { name: "Change password" }).click();
    await page.getByLabel("Current password", { exact: true }).fill("not it");
    await page.getByLabel("New password", { exact: true }).fill("another long password");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("alert")).toHaveText("That password isn’t right.");
    await expect(page.getByText("Invalid value")).toHaveCount(0);
    await expect(page.getByLabel("Current password", { exact: true })).toHaveAttribute("aria-invalid", "true");
    await expect(page).toHaveURL(companyPath(COMPANY.northwind, "/settings/account"));
    expect(await storedOutsideTheInbox(page)).not.toContain(PASSWORD);

    // This browser stays signed in (the family that sent it); a new sign-in takes only the new password.
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.evaluate(() => window.localStorage.removeItem("taska.webSession"));
    await signInWith(page, "anna@example.com", PASSWORD);
    await expect(page).toHaveURL(/\/companies$|\/c\//);
  });

  test("R1: Send a new code waits out the minute, then sends a code that replaces the old; a 429 says its wait; a lost answer is pressed again with the same key", async ({
    page,
  }) => {
    await inCompany(page, "Northwind", COMPANY.northwind);
    await openAccount(page);
    await page.getByRole("button", { name: "Change email" }).click();
    await page.getByLabel("New email").fill("anna.new@example.com");
    await page.getByLabel("Current password", { exact: true }).fill("anything");
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.getByLabel("Code")).toBeFocused();
    const codes = async () => (await mailbox(page)).filter((mail) => mail.kind === "EMAIL_CHANGE_CODE").map((mail) => mail.code ?? "");
    await expect.poll(codes).toHaveLength(1);
    const [first] = await codes();
    const resend = page.getByRole("button", { name: "Send a new code" });
    const hint = page.locator(".settings-account-form .auth-field-hint");
    const status = page.locator(".settings-account-form [role=status]");

    // While the minute runs the button keeps its Tab stop, after Code, and a press sends nothing.
    await expect(resend).toHaveAttribute("aria-disabled", "true");
    await page.getByLabel("Code").focus();
    await page.keyboard.press("Tab");
    await expect(resend).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await codes()).toHaveLength(1);

    // The rest of the minute, skipped twice: on the page's clock for the countdown, on the mock's lifecycle clock for the server.
    await page.clock.install();
    await page.clock.fastForward(61_000);
    await setHooks(page, { clockOffsetMs: 61_000 });
    await expect(hint).toHaveText("Didn’t get it? Check your spam folder, or send a new code.", { timeout: 10_000 });
    await expect(resend).not.toHaveAttribute("aria-disabled");
    await page.getByLabel("Code").fill(first);
    await resend.click();
    await expect(status).toHaveText("We sent a new code to a***@example.com.");
    await expect(page.getByText(/^We sent a new code to a\*\*\*@example\.com\. It works until /)).toBeVisible();
    // The new code replaces the old: Code empty, the wait again.
    await expect(page.getByLabel("Code")).toHaveValue("");
    await expect(hint).toHaveText(/^You can send a new code in (1:00|0:[0-5]\d)\.$/);
    await expect.poll(codes).toHaveLength(2);
    const [, second] = await codes();
    expect(second).not.toBe(first);
    await page.getByLabel("Code").fill(first);
    await page.getByRole("button", { name: "Change email" }).click();
    await expect(page.getByRole("alert")).toHaveText("That code isn’t right.");

    // A 429: the refusal's own wait in the hint (§4.56 S1: no «start over» tail); the status says it, no note.
    await page.clock.fastForward(61_000);
    await expect(resend).not.toHaveAttribute("aria-disabled", { timeout: 10_000 });
    await setHooks(page, {
      clockOffsetMs: 122_000,
      refuseNext: { resendAccountEmailChange: { status: 429, code: "RATE_LIMITED", retryAfterSeconds: 42 } },
    });
    await resend.click();
    await expect(hint).toHaveText(/^Too many attempts\. You can send a new code in 0:[0-4]\d\.$/);
    await expect(status).toHaveText("Too many attempts. Try again in 42 seconds.");
    await expect(resend).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await codes()).toHaveLength(2);

    // A lost answer: the code went all the same; pressed again, the same key answers the same code.
    await page.clock.fastForward(43_000);
    await expect(resend).not.toHaveAttribute("aria-disabled", { timeout: 10_000 });
    await setHooks(page, { clockOffsetMs: 165_000, loseAnswer: ["resendAccountEmailChange"] });
    await resend.click();
    await expect(page.getByRole("alert")).toHaveText(
      "The server could not be reached, so a new code may or may not have been sent. Press Send a new code again to make sure.",
    );
    await expect.poll(codes).toHaveLength(3);
    await resend.click();
    await expect(status).toHaveText("We sent a new code to a***@example.com.");
    expect(await codes()).toHaveLength(3);
    await page.getByLabel("Code").fill((await codes())[2]);
    await page.getByRole("button", { name: "Change email" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Email changed." })).toBeVisible();
    await expect(page.locator(".settings-account-email")).toHaveText("anna.new@example.com");
  });

  test("S1 (§4.56): the third new code is the last — the status says so, the hint says Start over, and the button stays in Tab and refuses", async ({
    page,
  }) => {
    await inCompany(page, "Northwind", COMPANY.northwind);
    await openAccount(page);
    await page.getByRole("button", { name: "Change email" }).click();
    await page.getByLabel("New email").fill("anna.new@example.com");
    await page.getByLabel("Current password", { exact: true }).fill("anything");
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.getByLabel("Code")).toBeFocused();
    const codes = async () => (await mailbox(page)).filter((mail) => mail.kind === "EMAIL_CHANGE_CODE").map((mail) => mail.code ?? "");
    await expect.poll(codes).toHaveLength(1);
    const resend = page.getByRole("button", { name: "Send a new code" });
    const hint = page.locator(".settings-account-form .auth-field-hint");
    const status = page.locator(".settings-account-form [role=status]");

    // Three new codes, each after its minute — on the page's clock for the countdown, on the mock's for the server.
    await page.clock.install();
    for (let sent = 1; sent <= 3; sent += 1) {
      await page.clock.fastForward(61_000);
      await setHooks(page, { clockOffsetMs: sent * 61_000 });
      await expect(resend).not.toHaveAttribute("aria-disabled", { timeout: 10_000 });
      await resend.click();
      await expect.poll(codes).toHaveLength(sent + 1);
    }
    // The third 201 says none is left: exhausted at once, its wait not counted.
    await expect(status).toHaveText("We sent a new code to a***@example.com. It’s the last one for this change.");
    await expect(hint).toHaveText("No more new codes for this change. Start over to get a new one.");
    await expect(resend).toHaveAttribute("aria-disabled", "true");
    await expect(resend).toBeFocused();
    await expect(page.getByRole("alert")).toHaveCount(0);
    // Past that wait it stays so, and a press — Enter on it, still the Tab stop it was — sends nothing.
    await page.clock.fastForward(61_000);
    await setHooks(page, { clockOffsetMs: 4 * 61_000 });
    await expect(resend).toHaveAttribute("aria-disabled", "true");
    await resend.focus();
    await page.keyboard.press("Enter");
    await expect(hint).toHaveText("No more new codes for this change. Start over to get a new one.");
    expect(await codes()).toHaveLength(4);
    // The last code still changes the email.
    await page.getByLabel("Code").fill((await codes())[3]);
    await page.getByRole("button", { name: "Change email" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Email changed." })).toBeVisible();
    await expect(page.locator(".settings-account-email")).toHaveText("anna.new@example.com");
  });

  test("R3/R4: a malformed address is the client's sentence on New email; a Taska administrator is told who can change it, nothing marked", async ({
    page,
  }) => {
    await inCompany(page, "Northwind", COMPANY.northwind);
    await openAccount(page);
    await page.getByRole("button", { name: "Change email" }).click();
    await page.getByLabel("New email").fill("not an address");
    await page.getByLabel("Current password", { exact: true }).fill("anything");
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.getByRole("alert")).toHaveText("Enter a valid email address.");
    await expect(page.getByLabel("New email")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Invalid value")).toHaveCount(0);

    await setHooks(page, { refuseNext: { requestAccountEmailChange: { status: 403, code: "OPERATOR_REQUIRED" } } });
    await page.getByLabel("New email").fill("anna.new@example.com");
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Your email was not changed. As a Taska administrator, your email can be changed only by Taska’s operators.",
    );
    await expect(page.getByLabel("New email")).not.toHaveAttribute("aria-invalid");
    await expect(page.getByLabel("Current password", { exact: true })).not.toHaveAttribute("aria-invalid");
  });

  test("R5: an account with no password changes its email with no password field within 5 minutes of signing in; later it is told to sign in again", async ({
    page,
  }) => {
    // A sign-in of an account with no password stands for a provider's (the mock has none).
    await page.goto(`${B2B}/login`);
    await setHooks(page, { passwordUnset: true });
    await inCompany(page, "Northwind", COMPANY.northwind);
    await openAccount(page);
    await expect(page.getByText("Set a password first", { exact: false })).toHaveCount(0);
    await page.getByRole("button", { name: "Change email" }).click();
    const lead = page.getByText("Your account has no password, so you can change your email only within 5 minutes of signing in.");
    await expect(lead).toBeVisible();
    await expect(page.getByLabel("New email")).toBeFocused();
    await expect(page.getByLabel("New email")).toHaveAccessibleDescription(/within 5 minutes of signing in/);
    await expect(page.getByLabel("Current password", { exact: true })).toHaveCount(0);
    await page.getByLabel("New email").fill("anna.new@example.com");
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.getByLabel("Code")).toBeFocused();
    await expect(page.getByText(/^We sent a code to a\*\*\*@example\.com\. It works until /)).toBeVisible();

    // Start over: back to New email — there is no password to type again.
    await page.getByRole("button", { name: "Start over" }).click();
    await expect(page.getByLabel("New email")).toBeFocused();
    await expect(page.getByLabel("New email")).toHaveValue("anna.new@example.com");

    // The sign-in is older than 5 minutes now: the client's sentence, nothing marked.
    await setHooks(page, { passwordUnset: true, clockOffsetMs: 301_000 });
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "It’s been more than 5 minutes since you signed in. Sign out and sign in again, then change your email right away.",
    );
    await expect(page.getByLabel("New email")).not.toHaveAttribute("aria-invalid");
    await expect(page.getByText("Invalid value")).toHaveCount(0);
  });

  test("«Forgot your current password?» leaves the company for /forgot-password with the account's address", async ({ page }) => {
    await inCompany(page, "Northwind", COMPANY.northwind);
    await openAccount(page);
    await page.getByRole("button", { name: "Change password" }).click();
    await page.getByRole("link", { name: "Forgot your current password?" }).click();
    await expect(page).toHaveURL(`${B2B}/forgot-password`);
    await expect(page.getByLabel("Email")).toHaveValue("anna@example.com");
    // Signed in, the page works all the same: a reset link may be asked for from anywhere.
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  });

  test("E12: at 390 every control of the section answers a 44 target", async ({ page, isMobile }) => {
    test.skip(!isMobile, "the ≤820 rule");
    await inCompany(page, "Northwind", COMPANY.northwind);
    await openAccount(page);
    await page.getByRole("button", { name: "Change password" }).click();
    const targets = await page.evaluate(async () => {
      // Measured once the fonts have landed: a swap between two boxes moves them.
      await document.fonts.ready;
      const hit = (element: Element) => {
        const box = element.getBoundingClientRect();
        const x = box.left + box.width / 2;
        // Half a pixel inside the edge of a 44 target centred on the control.
        const top = box.top + box.height / 2 - 21.5;
        const bottom = box.top + box.height / 2 + 21.5;
        const at = (y: number) => {
          const found = document.elementFromPoint(x, y);
          return found === element || element.contains(found);
        };
        return { name: element.textContent?.trim() || element.getAttribute("aria-label"), ok: at(top) && at(bottom) };
      };
      return [
        ...document.querySelectorAll(".settings-account-actions button, .settings-account-trigger, .settings-account-form .password-toggle, .settings-account-forgot"),
      ].map(hit);
    });
    expect(targets.length).toBeGreaterThan(4);
    expect(targets.filter((target) => !target.ok)).toEqual([]);

    // The code step (§4.55 R1): Send a new code under the hint, and the row under it.
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Change email" }).click();
    await page.getByLabel("New email").fill("anna.new@example.com");
    await page.getByLabel("Current password", { exact: true }).fill("anything");
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.getByLabel("Code")).toBeFocused();
    const codeStep = await page.evaluate(async () => {
      await document.fonts.ready;
      const hit = (element: Element) => {
        element.scrollIntoView({ block: "center" });
        const box = element.getBoundingClientRect();
        const x = box.left + Math.min(box.width / 2, 20);
        const top = box.top + box.height / 2 - 21.5;
        const bottom = box.top + box.height / 2 + 21.5;
        const at = (y: number) => {
          const found = document.elementFromPoint(x, y);
          return found === element || element.contains(found);
        };
        return { name: element.textContent?.trim(), ok: at(top) && at(bottom) };
      };
      return [...document.querySelectorAll(".settings-account-actions button, .settings-account-resend")].map(hit);
    });
    expect(codeStep.map((target) => target.name)).toEqual(["Send a new code", "Change email", "Start over", "Cancel"]);
    expect(codeStep.filter((target) => !target.ok)).toEqual([]);
  });
});

test("the companies picker reaches Settings › Account second in the rail, for a member as for an owner", async ({ page, isMobile }) => {
  test.skip(isMobile, "the rail's order is the same strip below 900");
  await signIn(page, "anna@example.com");
  await companyRow(page, /^Globex/).click();
  await page.goto(companyPath(COMPANY.globex, "/settings/profile"));
  const rail = page.getByRole("navigation", { name: "Settings" });
  await expect(rail.getByRole("link").nth(1)).toHaveText("Account");
  await rail.getByRole("link", { name: "Account" }).click();
  await expect(page).toHaveURL(companyPath(COMPANY.globex, "/settings/account"));
  await expect(page.getByRole("button", { name: "Change email" })).toBeVisible();
});
