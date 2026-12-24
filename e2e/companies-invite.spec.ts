import { expect, test, type Page } from "@playwright/test";
import { B2B, COMPANY, companyPath, setHooks, signIn } from "./companiesFixtures";

/*
 * Accepting a company invitation (TAS-503, DESIGN.md §4.44) on the third e2e
 * server's mock, the companies build: the story's acceptance criteria — the
 * right new or existing account accepts once, without a second seat; a wrong
 * account, an expired, revoked or used link, and a paused or blocked company
 * are clear refusals with no success; a financial READ_ONLY still accepts; a
 * lost answer and a reload make no second membership; the granted and skipped
 * projects are the server's. And the flag-off build, on the first server:
 * `/join` is no route, and the platform's `?token=` landing is what it was.
 *
 * The links' tokens are `MOCK_TENANT_INVITATION_TOKENS`
 * (src/api/mock/MockTenantServer.ts), copied rather than imported, as the
 * fixture ids are.
 */

const token = (name: string) => `mock-join-${name}-`.padEnd(43, "0");
const TOKEN = {
  kai: token("kai"),
  zoe: token("zoe"),
  lena: token("lena"),
  nina: token("nina"),
  tom: token("tom"),
  ines: token("ines"),
  hana: token("hana"),
  rita: token("rita"),
  annaGlobex: token("anna-globex"),
};
// auth-service's policy past the gateway's 12 (develop `13e240d2`, TAS-564 B6): an uppercase letter, a digit, a symbol.
const STRONG = "A password long enough 1!";

const joinUrl = (value: string) => `${B2B}/join?token=${value}`;
const heading = (page: Page) => page.getByRole("heading", { level: 1 });

/** The sign-in form the card already shows: fills it and sends. */
async function signInHere(page: Page, email: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.locator("form button[type=submit]").click();
}

/** The new account's three answers, filled. */
async function fillNewAccount(page: Page, name: string) {
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("New password").fill(STRONG);
  await page.getByLabel("I agree to Ladzu’s terms of service.").check();
}

test("a signed-in account joins: the granted projects by name, the skipped ones by reason, then the company", async ({ page }) => {
  await signIn(page, "nina@example.com");
  await expect(page.getByRole("heading", { name: "You’re not in a company yet" })).toBeVisible();
  await page.goto(joinUrl(TOKEN.nina));
  // The token never stays in the address.
  await expect(page).toHaveURL(`${B2B}/join`);
  await expect(heading(page)).toHaveText("You’re invited to join Globex");
  await expect(page).toHaveTitle("Globex — Ladzu");
  await expect(page.getByText(/^This invitation is for n\*\*\*@example\.com and expires [A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2}\.$/)).toBeVisible();
  await expect(page.locator(".join-session")).toHaveText("You’re signed in as nina@example.com.");
  await expect(page.getByText("Not your email address? Ask the person who invited you to invite the right one.")).toBeVisible();
  // The first screen of a tab takes no focus (§4.44).
  await expect(heading(page)).not.toBeFocused();

  await page.getByRole("button", { name: "Join company" }).click();
  await expect(heading(page)).toHaveText("You joined Globex");
  await expect(heading(page)).toBeFocused();
  await expect(page.getByText("You’re a Member: you work in the projects you’re added to.")).toBeVisible();
  // By name, each row with its role when the roles differ (§4.57 R7): Member before Viewer.
  await expect(page.locator(".join-projects")).toHaveText("You were added to 2 projects:");
  await expect(page.getByRole("list", { name: "You were added to 2 projects:" }).locator("li")).toHaveText([
    "Infra and Ops · Member",
    "Globex Web · Viewer",
  ]);
  await expect(page.locator(".join-skipped li")).toHaveText([
    "1 project from the invitation no longer exists.",
    "1 project from the invitation isn’t available right now.",
    "You weren’t added to those projects. A company admin can add you later.",
  ]);
  await expect(page.getByText("Not your email address?")).toHaveCount(0);

  await page.getByRole("button", { name: "Open company" }).click();
  await expect(page).toHaveURL(companyPath(COMPANY.globex));
  await expect(page.locator("button.project-card .key-badge")).toHaveText(["OPS", "WEB"]);
});

test("signed out: Sign in to join, back on /join with focus on the heading, then Join — no projects, still joined", async ({ page }) => {
  await page.goto(joinUrl(TOKEN.tom));
  await expect(heading(page)).toHaveText("You’re invited to join Globex");
  await expect(page.locator(".join-session")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign in to join" }).click();
  await expect(page).toHaveURL(`${B2B}/login`);
  const notice = page.locator(".auth-notice");
  await expect(notice).toHaveText("Sign in as t***@example.com to join Globex.");
  await expect(page.getByLabel("Email")).toBeFocused();
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-describedby", (await notice.getAttribute("id")) ?? "");

  await signInHere(page, "tom@example.com");
  await expect(page).toHaveURL(`${B2B}/join`);
  await expect(heading(page)).toHaveText("You’re invited to join Globex");
  await expect(heading(page)).toBeFocused();
  await expect(page.locator(".join-session")).toHaveText("You’re signed in as tom@example.com.");
  await page.getByRole("button", { name: "Join company" }).click();
  await expect(heading(page)).toHaveText("You joined Globex");
  await expect(page.locator(".join-projects")).toHaveText("You’re not in any projects yet. A company admin can add you to them.");
  await expect(page.locator(".join-skipped")).toHaveCount(0);
});

test("a new identity: the form's checks, Create account and join, then Sign in lands in the company", async ({ page }) => {
  await page.goto(joinUrl(TOKEN.lena));
  await expect(heading(page)).toHaveText("You’re invited to join Umbrella");
  await expect(page.getByLabel("Name")).not.toBeFocused();
  await expect(page.getByText("At least 12 characters, with an uppercase letter, a digit and a symbol.")).toBeVisible();

  const create = page.getByRole("button", { name: "Create account and join" });
  await create.click();
  await expect(page.getByLabel("Name")).toBeFocused();
  await expect(page.getByText("Enter a name.")).toBeVisible();
  await page.getByLabel("Name").fill("Lena Petrova");
  await page.getByLabel("New password").fill("too short");
  await create.click();
  await expect(page.getByLabel("New password")).toBeFocused();
  await expect(page.getByLabel("New password")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("New password").fill(STRONG);
  await create.click();
  const terms = page.getByLabel("I agree to Ladzu’s terms of service.");
  await expect(terms).toBeFocused();
  await expect(page.getByText("Agree to the terms to create your account.")).toBeVisible();
  await terms.check();
  await expect(page.getByText("Agree to the terms to create your account.")).toHaveCount(0);
  await create.click();

  await expect(heading(page)).toHaveText("You joined Umbrella");
  await expect(page.locator(".join-projects")).toHaveText("You were added to 1 project as a Viewer:");
  await expect(page.locator(".join-granted li")).toHaveText(["Research"]);
  await expect(page.locator(".join-session")).toHaveText("Your account is ready. Sign in as lena@example.com to open Umbrella.");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(`${B2B}/login`);
  await expect(page.locator(".auth-notice")).toHaveText("Your account is ready. Sign in to open Umbrella.");
  await expect(page.getByLabel("Email")).toHaveValue("lena@example.com");
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.locator("form button[type=submit]").click();
  await expect(page).toHaveURL(companyPath(COMPANY.umbrella));
  await expect(page.locator("button.project-card .key-badge")).toHaveText(["RND"]);
});

test("a new identity beside a foreign session: said, not signed out by the accept; Sign in logs out first", async ({ page }) => {
  await signIn(page, "anna@example.com");
  await expect(page).not.toHaveURL(`${B2B}/login`);
  await page.goto(joinUrl(TOKEN.lena));
  await expect(page.locator(".join-session")).toHaveText(
    "You’re signed in as anna@example.com. The new account will be separate — you’ll sign in to it next.",
  );
  await fillNewAccount(page, "Lena Petrova");
  await page.getByRole("button", { name: "Create account and join" }).click();
  await expect(heading(page)).toHaveText("You joined Umbrella");
  // Anna's session is still there: nothing sent it, nothing signed it out.
  expect(await page.evaluate(() => window.localStorage.getItem("taska.webSession"))).not.toBeNull();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(`${B2B}/login`);
  await expect(page.getByLabel("Email")).toHaveValue("lena@example.com");
  expect(await page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();
});

test("a platform invitation opened under another account: a refused password is shown on the form, name and password kept", async ({ page }) => {
  await signIn(page);
  await expect(heading(page)).toHaveText("Choose a company");
  // Leo's, `MOCK_INVITE_TOKENS` in src/api/mock/MockTaskaApi.ts.
  await page.goto(`${B2B}/?token=Lk3vQ9xW2mTz8RbN4cYp7HfJ1sDg6EaU5oKiVwXqZrM`);
  await expect(page).toHaveURL(`${B2B}/invite`);
  await expect(page.getByLabel("Email")).toHaveValue("leo@example.com");
  const foreign = page.getByText("You’re signed in on this browser. Activating this invitation signs you out first.");
  await expect(foreign).toBeVisible();
  const name = page.getByLabel("Name", { exact: true });
  const password = page.getByLabel("New password");
  await name.fill("Leo F");
  await password.fill("weakpassword");
  await page.getByRole("button", { name: "Activate account" }).click();

  // The sign-out went first; the form it was asked from still shows what the activation was answered.
  await expect(page.getByRole("alert")).toHaveText("Password must have at least 1 upper character");
  expect(await page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();
  await expect(page).toHaveURL(`${B2B}/invite`);
  await expect(foreign).toHaveCount(0);
  await expect(name).toHaveValue("Leo F");
  await expect(password).toHaveValue("weakpassword");
  await expect(password).toHaveAttribute("aria-invalid", "true");

  // Nothing was spent by it: the same form finishes, and the next account reads its own companies.
  await password.fill(STRONG);
  await page.getByRole("button", { name: "Activate account" }).click();
  await expect(page).toHaveURL(`${B2B}/login`);
  await expect(page.getByText("Password set. Sign in with your email and new password.")).toBeVisible();
  await signInHere(page, "nina@example.com");
  await expect(heading(page)).toHaveText("You’re not in a company yet");
  await expect(page.getByText("Signed in as nina@example.com")).toBeVisible();
});

test("an account already has the address (401): the fields leave, Log out and switch account, then the account's Join", async ({ page }) => {
  await signIn(page, "anna@example.com");
  await expect(page).not.toHaveURL(`${B2B}/login`);
  await page.goto(joinUrl(TOKEN.lena));
  await expect(heading(page)).toHaveText("You’re invited to join Umbrella");
  // An account made for the address after the preview: the accept's own 401 (row R5).
  await setHooks(page, { refuseNext: { acceptTenantInvitation: { status: 401, code: "AUTHENTICATION_REQUIRED" } } });
  await fillNewAccount(page, "Lena Petrova");
  await page.getByRole("button", { name: "Create account and join" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "A Ladzu account for this address already exists, so no new one was created. Sign in with it to join Umbrella.",
  );
  await expect(page.getByLabel("Name")).toHaveCount(0);
  await expect(page.getByLabel("New password")).toHaveCount(0);
  await expect(page.locator(".join-session")).toHaveText("You’re signed in as anna@example.com.");
  const switchAccount = page.getByRole("button", { name: "Log out and switch account" });
  await expect(switchAccount).toBeFocused();
  // The answer signed nobody out; the press does.
  expect(await page.evaluate(() => window.localStorage.getItem("taska.webSession"))).not.toBeNull();
  await switchAccount.click();
  await expect(page).toHaveURL(`${B2B}/login`);
  await expect(page.locator(".auth-notice")).toHaveText("Sign in as l***@example.com to join Umbrella.");
  expect(await page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();
  await signInHere(page, "tom@example.com");
  await expect(page).toHaveURL(`${B2B}/join`);
  await expect(heading(page)).toBeFocused();
  await expect(page.locator(".join-session")).toHaveText("You’re signed in as tom@example.com.");
  await expect(page.getByRole("button", { name: "Join company" })).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveCount(0);
});

test("the wrong account: Anna opens Nina's link — refused in the session line's place, then Log out and switch account", async ({ page }) => {
  await signIn(page, "anna@example.com");
  await expect(page).not.toHaveURL(`${B2B}/login`);
  await page.goto(joinUrl(TOKEN.nina));
  await page.getByRole("button", { name: "Join company" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "You’re signed in as anna@example.com, and this invitation is for another address, so you didn’t join Globex.",
  );
  await expect(page.getByText("You joined")).toHaveCount(0);
  const switchAccount = page.getByRole("button", { name: "Log out and switch account" });
  await expect(switchAccount).toBeFocused();
  await expect(page.getByRole("button", { name: "All companies" })).toBeVisible();
  await switchAccount.click();

  await expect(page).toHaveURL(`${B2B}/login`);
  await expect(page.locator(".auth-notice")).toHaveText("Sign in as n***@example.com to join Globex.");
  await expect(page.getByLabel("Email")).toBeFocused();
  await signInHere(page, "nina@example.com");
  await expect(page).toHaveURL(`${B2B}/join`);
  await page.getByRole("button", { name: "Join company" }).click();
  await expect(heading(page)).toHaveText("You joined Globex");
});

test("dead links: expired, revoked, unknown, already accepted, incomplete, and none at all", async ({ page }) => {
  const cases: Array<[string, string, string]> = [
    [TOKEN.zoe, "This invitation has expired", "Ask the person who invited you to invite you again."],
    [
      TOKEN.rita,
      "This invitation link doesn’t work",
      "It was revoked, replaced by a newer email, or already accepted. If you already joined, sign in to open it; otherwise ask the person who invited you to invite you again.",
    ],
    [
      "x".repeat(43),
      "This invitation link doesn’t work",
      "It was revoked, replaced by a newer email, or already accepted. If you already joined, sign in to open it; otherwise ask the person who invited you to invite you again.",
    ],
    [TOKEN.annaGlobex, "This invitation was already accepted", "If you accepted it, sign in to open the company."],
    [
      "short",
      "This invitation link is incomplete",
      "Open it again from your invitation email. If your email app breaks the link, copy all of it into the address bar.",
    ],
  ];
  for (const [value, title, text] of cases) {
    await page.goto(joinUrl(value));
    await expect(heading(page)).toHaveText(title);
    await expect(page.locator(".auth-text")).toHaveText(text);
    await expect(page.getByRole("button", { name: /Join|Create account/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(page).toHaveTitle("Company invitation — Ladzu");
  }
  await page.goto(`${B2B}/join`);
  await expect(heading(page)).toHaveText("Open your invitation link");
  await expect(page.locator(".auth-text")).toHaveText(
    "A company invitation opens from the link in its email. If you already accepted it, sign in to open the company.",
  );
});

test("a paused and a blocked company: the preview names why before any form (§4.57 R6, §4.59 R7); the invitation is not used up", async ({ page }) => {
  for (const [token, company, masked, clause] of [
    [TOKEN.ines, "Initech", "i", "Initech is paused"],
    [TOKEN.hana, "Hooli", "h", "Ladzu has blocked Hooli"],
  ] as const) {
    await page.goto(joinUrl(token));
    await expect(heading(page)).toHaveText(`You’re invited to join ${company}`);
    await expect(heading(page)).not.toBeFocused();
    await expect(page.locator(".join-company .auth-text")).toHaveText([
      new RegExp(`^This invitation is for ${masked}\\*\\*\\*@example\\.com and expires [A-Z][a-z]{2} \\d{1,2}, \\d{2}:\\d{2}\\.$`),
      `${clause}, so no one can join it right now. Your invitation isn’t used up — open it again from your email later.`,
    ]);
    await expect(page.getByLabel("Name")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Join|Create account/ })).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".join-company .auth-ghost")).toHaveText("Sign in");
  }
});

test("a company paused after the preview: the accept's 403 names the pause (§4.59 R7), the form kept", async ({ page }) => {
  await page.goto(joinUrl(TOKEN.lena));
  await expect(heading(page)).toHaveText("You’re invited to join Umbrella");
  await setHooks(page, { restrict: { [COMPANY.umbrella]: ["OWNER_PAUSE"] } });
  await fillNewAccount(page, "Lena Petrova");
  const create = page.getByRole("button", { name: "Create account and join" });
  await create.click();
  await expect(page.getByRole("alert")).toHaveText(
    /^Umbrella is paused, so no one can join it right now\. Your invitation isn’t used up — it still expires [A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2}\.$/,
  );
  await expect(create).toBeFocused();
  await expect(page.getByLabel("Name")).toHaveValue("Lena Petrova");
  await expect(page.getByText("You joined")).toHaveCount(0);
});

test("the password policy's 400 names its rule: the rule under New password, the field marked and focused (§4.57 R9, §4.59 R7)", async ({ page }) => {
  await page.goto(joinUrl(TOKEN.lena));
  await expect(heading(page)).toHaveText("You’re invited to join Umbrella");
  await page.getByLabel("Name").fill("Lena Petrova");
  // Past the client's 12, short of the policy: the server's refusal, `password` with PASSWORD_UPPER_REQUIRED.
  await page.getByLabel("New password").fill("a long enough password");
  await page.getByLabel("I agree to Ladzu’s terms of service.").check();
  await page.getByRole("button", { name: "Create account and join" }).click();
  await expect(page.getByRole("alert")).toHaveText("That password doesn’t meet the rule under New password.");
  await expect(page.locator(".join-company .error-note .error-note-detail")).toBeVisible();
  const password = page.getByLabel("New password");
  await expect(password).toBeFocused();
  await expect(password).toHaveAttribute("aria-invalid", "true");
  await password.fill(STRONG);
  await expect(password).not.toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "Create account and join" }).click();
  await expect(heading(page)).toHaveText("You joined Umbrella");
});

test("a financial READ_ONLY (the restrict hook's PAYMENT_EXPIRED) does not stop a valid invitation", async ({ page }) => {
  await page.goto(joinUrl(TOKEN.lena));
  await expect(heading(page)).toHaveText("You’re invited to join Umbrella");
  await setHooks(page, { restrict: { [COMPANY.umbrella]: ["PAYMENT_EXPIRED"] } });
  await fillNewAccount(page, "Lena Petrova");
  await page.getByRole("button", { name: "Create account and join" }).click();
  await expect(heading(page)).toHaveText("You joined Umbrella");
});

test("a lost answer: Try again confirms it once; the link reopened is «already accepted»; seats 5 used, Kai once in Members", async ({ page }) => {
  await page.goto(joinUrl(TOKEN.kai));
  await expect(heading(page)).toHaveText("You’re invited to join Northwind");
  await setHooks(page, { loseAnswer: ["acceptTenantInvitation"] });
  await fillNewAccount(page, "Kai Lindqvist");
  const create = page.getByRole("button", { name: "Create account and join" });
  await create.click();
  await expect(page.getByRole("alert")).toHaveText("Ladzu couldn’t confirm your account was created. Try again — it won’t create a second one.");
  // Until a definite answer the fields are read-only and the checkbox disabled (§4.44).
  await expect(page.getByLabel("Name")).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("I agree to Ladzu’s terms of service.")).toBeDisabled();
  await create.click();
  await expect(heading(page)).toHaveText("You joined Northwind");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);

  await page.goto(joinUrl(TOKEN.kai));
  await expect(heading(page)).toHaveText("This invitation was already accepted");

  await signIn(page, "anna@example.com");
  await expect(page).not.toHaveURL(`${B2B}/login`);
  await page.goto(companyPath(COMPANY.northwind, "/settings/members"));
  // Five used, none reserved: Kai's reservation became his seat, once.
  await expect(page.locator(".company-seats")).toContainText("All 5 seats are in use");
  await expect(page.locator(".company-seats")).not.toContainText("held by");
  await expect(page.locator(".company-member-row").filter({ hasText: "kai@example.com" })).toHaveCount(1);
  await expect(page.getByText("Pending invitations")).toHaveCount(0);
});

test("the flag-off build: /join is no route, and a ?token= on it is still the platform invitation's", async ({ page }) => {
  await page.goto("/join");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.goto(`/join?token=${TOKEN.kai}`);
  await expect(page).toHaveURL(/\/invite$/);
  await expect(page.getByRole("tab", { name: "Accept invite" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Create account and join")).toHaveCount(0);
});
