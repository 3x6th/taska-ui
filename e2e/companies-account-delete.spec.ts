import { expect, test, type Page } from "@playwright/test";
import { B2B, COMPANY, companyPath, inCompany, setHooks, signIn } from "./companiesFixtures";

/*
 * TAS-508 against the companies build (art-director R1–R17, api-contract-guard
 * B1–B7), caught up to develop `270ac16d` by TAS-559 (DESIGN.md §4.55 B): the
 * blocked list for an owner, each row by its way out, a plain member's
 * deletion from Settings › Account by the emailed code to `/account-deleted`
 * and signed out — the other tab following — the door from `/companies` for an
 * account with no company, a wrong and a dead code, a second code within the
 * minute, a lost answer pressed again with the same session, the choice of
 * Telegram, and an account with no channel or already being deleted; caught
 * up to develop `55021b13` by TAS-562 (§4.56 S5, S6): another code after a
 * lost answer is 409 ACCOUNT_DELETING — the deletion under way — and a channel
 * that can't carry a code yet moves the choice to the other. Today's build has
 * none of it.
 *
 * The code is read from the companies mock's stand-in inbox,
 * `taska.mockMailbox.v1`, here and only here. Each test runs in a fresh
 * context, so a deleted fixture account is deleted for that test alone.
 */

const MAILBOX = "taska.mockMailbox.v1";

interface Mail {
  to: string;
  kind: string;
  code?: string;
  /** TAS-559: a code sent to the account's Telegram rather than its address. */
  channel?: "TELEGRAM";
}

const deletionMail = async (page: Page) =>
  (await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "[]") as Mail[], MAILBOX)).filter(
    (mail) => mail.kind === "ACCOUNT_DELETION_CODE",
  );

async function deletionCode(page: Page): Promise<string> {
  await expect.poll(async () => (await deletionMail(page)).length).toBeGreaterThan(0);
  return (await deletionMail(page)).at(-1)?.code ?? "";
}

async function openAccount(page: Page, companyId: string) {
  await page.goto(companyPath(companyId, "/settings/account"));
  await expect(page.getByRole("heading", { level: 1, name: /Account/ })).toBeVisible();
  await expect(page.locator(".settings-account-email")).toBeVisible();
}

const zone = (page: Page) => page.locator(".settings-account-zone");

/** Signed in, Nina lands on the picker's empty card — then the deletion page; `hooks` are the mock's before she signs in. */
async function ninaOnDeletePage(page: Page, hooks: Record<string, unknown> | null = null) {
  if (hooks !== null) {
    await page.goto(`${B2B}/login`);
    await setHooks(page, hooks);
  }
  await signIn(page, "nina@example.com");
  await expect(page.getByRole("heading", { level: 1, name: "You’re not in a company yet" })).toBeVisible();
  await page.goto(`${B2B}/delete-account`);
  await expect(page.getByRole("heading", { level: 1, name: "Delete your account" })).toBeFocused();
}

async function openPanel(page: Page) {
  await zone(page).getByRole("button", { name: "Delete account" }).click();
  await expect(zone(page).getByRole("heading", { level: 2, name: "Delete account" })).toBeFocused();
}

async function sendCode(page: Page) {
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByLabel("Code")).toBeFocused();
}

async function confirmDeletion(page: Page, code: string) {
  await page.getByLabel("Code").fill(code);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete account" }).click();
}

test("Anna owns Northwind and is its only admin: both groups name it, linked to where it is fixed, and nothing goes on", async ({ page }) => {
  await inCompany(page, "Northwind", COMPANY.northwind);
  await openAccount(page, COMPANY.northwind);
  await expect(zone(page)).toContainText("Deleting your account removes you from every company you belong to and signs you out everywhere.");
  await openPanel(page);
  await expect(zone(page).locator(".deletion-lead")).toHaveText("Your account can’t be deleted yet.");
  const owned = zone(page).locator(".deletion-group").filter({ hasText: "Companies you own" });
  await expect(owned.getByRole("heading", { level: 3 })).toHaveText("Companies you own 1");
  await expect(owned.locator(".deletion-group-text")).toHaveText("You can’t leave a company you own.");
  // An open company's first way out is TRANSFER (§4.55 R8): the whole row one link, to Company › General.
  const northwind = owned.getByRole("link", { name: /^Northwind/ });
  await expect(northwind).toHaveAttribute("href", `/c/${COMPANY.northwind}/company/general`);
  await expect(northwind.locator(".deletion-owned-guidance")).toHaveText("Transfer ownership in Company\u00a0›\u00a0General.");
  const lastAdmin = zone(page).locator(".deletion-group").filter({ hasText: "the only active admin" });
  await expect(lastAdmin.getByRole("link", { name: "Northwind" })).toHaveAttribute("href", `/c/${COMPANY.northwind}/company/members`);
  await expect(page.getByRole("button", { name: "Send code" })).toHaveCount(0);
  // Still blocked: focus stays on Check again.
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByRole("button", { name: "Check again" })).toBeFocused();
  // Esc is Cancel, back to the trigger.
  await page.keyboard.press("Escape");
  await expect(zone(page).getByRole("button", { name: "Delete account" })).toBeFocused();
});

test("Dana, a plain member, deletes her account from Settings › Account: being deleted, signed out here and in the other tab", async ({
  context,
  page,
  isMobile,
}) => {
  // Her one company opens by itself after signing in (§5.1).
  await signIn(page, "dana@example.com");
  await expect(page).toHaveURL(companyPath(COMPANY.piedPiper));
  await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
  const other = isMobile ? null : await context.newPage();
  if (other) {
    await other.goto(`${B2B}/companies`);
    await expect(other.getByText("Signed in as dana@example.com")).toBeVisible();
  }
  await openAccount(page, COMPANY.piedPiper);
  await openPanel(page);
  // One channel offered: its mask from the read (§4.55 R10).
  await expect(page.getByText("We’ll send a code to d***@example.com.")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(page.getByText("Anything under a legal hold is also kept separately, until the hold ends.")).toBeVisible();
  await sendCode(page);
  await expect(page.getByText(/^We sent a code to d\*\*\*@example\.com\. It works until /)).toBeVisible();
  const code = await deletionCode(page);

  // Nothing is sent without the tick.
  await page.getByLabel("Code").fill(code);
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("checkbox")).toBeFocused();
  await expect(page.getByText("Tick this box to delete your account.")).toBeVisible();

  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL(`${B2B}/account-deleted`);
  await expect(page.getByRole("heading", { level: 1, name: "Your account is being deleted" })).toBeFocused();
  await expect(page.getByText(/^Reference [0-9a-f-]{36}$/)).toBeVisible();
  await expect(page.getByText("Your session expired", { exact: false })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();
  if (other) await expect(other).toHaveURL(`${B2B}/login`);

  // The address names nobody now.
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await expect(page).toHaveURL(`${B2B}/login`);
  await signIn(page, "dana@example.com");
  await expect(page.getByRole("alert")).toContainText("Invalid credentials");
  // A reload of the page after: nothing held, /login.
  await page.goto(`${B2B}/account-deleted`);
  await expect(page).toHaveURL(`${B2B}/login`);
});

test("Nina, in no company: /companies → Delete account → /delete-account → the same card shows /account-deleted", async ({ page }) => {
  await signIn(page, "nina@example.com");
  await expect(page.getByRole("heading", { level: 1, name: "You’re not in a company yet" })).toBeVisible();
  await page.getByRole("link", { name: "Delete account" }).click();
  await expect(page).toHaveURL(`${B2B}/delete-account`);
  await expect(page.getByRole("heading", { level: 1, name: "Delete your account" })).toBeFocused();
  await expect(page.getByRole("link", { name: "Back to companies" })).toBeVisible();
  // Esc does nothing on the page.
  await page.keyboard.press("Escape");
  await sendCode(page);
  const code = await deletionCode(page);
  await confirmDeletion(page, code);
  await expect(page).toHaveURL(`${B2B}/account-deleted`);
  await expect(page.getByRole("heading", { level: 1, name: "Your account is being deleted" })).toBeVisible();
  // The card was not entered again: one card, the same element.
  await expect(page.locator(".auth-card")).toHaveCount(1);
});

test("a wrong code is the client's sentence on Code; a dead code — past its ten minutes — is one sentence, focused; Start over goes back", async ({
  page,
}) => {
  await ninaOnDeletePage(page);
  await sendCode(page);
  const code = await deletionCode(page);
  await confirmDeletion(page, code === "00000000" ? "11111111" : "00000000");
  await expect(page.getByRole("alert")).toHaveText("That code isn’t right.");
  await expect(page.getByText("Invalid value")).toHaveCount(0);
  await expect(page.getByLabel("Code")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("checkbox")).toBeChecked();

  await setHooks(page, { clockOffsetMs: 11 * 60_000 });
  await page.getByLabel("Code").fill(code);
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.locator(".settings-account-dead")).toBeFocused();
  await expect(page.getByText("This code can’t be used any more. Start over to get a new one.")).toBeVisible();
  await expect(page.getByLabel("Code")).toHaveCount(0);
  await setHooks(page, null);
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByRole("button", { name: "Send code" })).toBeFocused();
});

test("a second code within the minute: the 429's wait, then a code once the minute is out", async ({ page }) => {
  await ninaOnDeletePage(page);
  await sendCode(page);
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByRole("button", { name: "Send code" })).toBeFocused();
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("alert")).toHaveText("Too many attempts. Try again in 60 seconds.");
  await expect(page.getByLabel("Code")).toHaveCount(0);
  expect(await deletionMail(page)).toHaveLength(1);
  await setHooks(page, { clockOffsetMs: 61_000 });
  await sendCode(page);
  expect(await deletionMail(page)).toHaveLength(2);
});

test("a lost answer: «may or may not», and the retry — the same session, held for it — finds the deletion it started", async ({ page }) => {
  await ninaOnDeletePage(page);
  await sendCode(page);
  const code = await deletionCode(page);
  await setHooks(page, { loseAnswer: ["deleteAccount"] });
  await confirmDeletion(page, code);
  await expect(page.getByRole("alert")).toHaveText(
    "The server could not be reached, so your account may or may not have been deleted. Press Delete account again to make sure.",
  );
  // The deletion revoked every session; the press again carries the one that sent it, and the server answers it as before (guard 3.8d).
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL(`${B2B}/account-deleted`);
  await expect(page.getByRole("heading", { level: 1, name: "Your account is being deleted" })).toBeFocused();
  await expect(page.getByText(/^Reference [0-9a-f-]{36}$/)).toBeVisible();
  await expect(page.getByText("Your session expired", { exact: false })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();
});

test("a lost answer, then other codes: one not eight digits is refused here and keeps the outcome open; another is 409 ACCOUNT_DELETING — being deleted (§4.55 H1b, §4.56 S5)", async ({
  page,
}) => {
  await ninaOnDeletePage(page);
  await sendCode(page);
  const code = await deletionCode(page);
  await setHooks(page, { loseAnswer: ["deleteAccount"] });
  await confirmDeletion(page, code);
  const lost = "The server could not be reached, so your account may or may not have been deleted. Press Delete account again to make sure.";
  await expect(page.getByRole("alert")).toHaveText(lost);

  // Seven digits: refused here, with no request — the outcome stays unknown, and the note says so.
  await page.getByLabel("Code").fill(code.slice(0, 7));
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByLabel("Code")).toBeFocused();
  await expect(page.getByLabel("Code")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Code")).toHaveAccessibleDescription(/That code isn’t right\./);
  await expect(page.getByRole("alert")).toHaveText(lost);
  await expect(page).toHaveURL(`${B2B}/delete-account`);

  // Another eight, with the session that sent the first: develop 55021b13 answers 409 ACCOUNT_DELETING — the deletion accepted,
  // with no operation to name (§4.56 S5), never a dead code.
  await page.getByLabel("Code").fill(code === "00000000" ? "11111111" : "00000000");
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL(`${B2B}/account-deleted`);
  await expect(page.getByRole("heading", { level: 1, name: "Your account is being deleted" })).toBeFocused();
  await expect(page.getByText(/^Reference /)).toHaveCount(0);
  await expect(page.getByText("This code can’t be used any more", { exact: false })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();
});

test("two channels: Email with its mask, Telegram with none; a code sent to Telegram is said so, and deletes the account", async ({ page }) => {
  await ninaOnDeletePage(page, { accountDeletionChannels: ["EMAIL", "TELEGRAM"] });
  const channels = page.getByRole("group", { name: "Send the code to" });
  const email = channels.getByRole("radio", { name: "Email" });
  const telegram = channels.getByRole("radio", { name: "Telegram" });
  await expect(email).toBeChecked();
  await expect(email).toHaveAccessibleDescription("n***@example.com");
  await expect(telegram).not.toBeChecked();
  await expect(telegram).toHaveAccessibleDescription("");
  await telegram.check();
  await expect(telegram).toBeFocused();
  await sendCode(page);
  await expect(page.getByText(/^We sent a code to your Telegram\. It works until /)).toBeVisible();
  await expect(page.getByText("Didn’t get it? Start over to send a new code.")).toBeVisible();
  // The server sends no mask for Telegram (develop 55021b13); its old Russian literal is never printed either way.
  await expect(page.locator("body")).not.toContainText("привязан");
  const code = await deletionCode(page);
  expect((await deletionMail(page)).at(-1)?.channel).toBe("TELEGRAM");
  await confirmDeletion(page, code);
  await expect(page).toHaveURL(`${B2B}/account-deleted`);
  await expect(page.getByRole("heading", { level: 1, name: "Your account is being deleted" })).toBeVisible();
});

test("only ready channels are offered (TAS-564 B10, §4.57 R13): email not ready leaves Telegram alone, with no choice", async ({ page }) => {
  await ninaOnDeletePage(page, { accountDeletionChannels: ["EMAIL", "TELEGRAM"], accountDeletionChannelsNotReady: ["EMAIL"] });
  await expect(page.getByText("We’ll send a code to your Telegram.")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await setHooks(page, null);
});

test("a channel that stops being ready after the read (§4.56 S6, §4.57 R13): the note names it «right now», the re-read leaves the other, and the code goes there", async ({ page }) => {
  await ninaOnDeletePage(page, { accountDeletionChannels: ["EMAIL", "TELEGRAM"] });
  const channels = page.getByRole("group", { name: "Send the code to" });
  await expect(channels.getByRole("radio", { name: "Email" })).toBeChecked();
  // Email stops being ready between the read and the press.
  await setHooks(page, { accountDeletionChannels: ["EMAIL", "TELEGRAM"], accountDeletionChannelsNotReady: ["EMAIL"] });
  await page.getByRole("button", { name: "Send code" }).click();
  const note = page.locator(".deletion-note");
  await expect(note).toContainText("The code was not sent: Taska can’t send codes by email right now.");
  await expect(note).toBeFocused();
  // The read again lists only the ready channel: no choice left, the code goes to Telegram.
  await expect(page.getByText("We’ll send a code to your Telegram.")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await sendCode(page);
  await expect(page.getByText(/^We sent a code to your Telegram\. It works until /)).toBeVisible();
  expect((await deletionMail(page)).at(-1)?.channel).toBe("TELEGRAM");
  await setHooks(page, null);
});

test.describe("an account the server will not send a code for (§4.55 R9, R10): the reason, and only the way back", () => {
  for (const [title, hooks, lead] of [
    // No channel ready is the server's «not ready» since develop 13e240d2 (TAS-564 B10): «no channel» is gone (§4.57 R13).
    ["no verified email and no Telegram", { accountDeletionChannels: [] }, "Taska can’t delete accounts yet."],
    ["already being deleted", { accountDeletionAllowed: false }, "Your account is already being deleted."],
  ] as const) {
    test(title, async ({ page }) => {
      await ninaOnDeletePage(page, hooks);
      await expect(page.locator(".deletion-lead")).toHaveText(lead);
      await expect(page.getByRole("button", { name: "Send code" })).toHaveCount(0);
      await expect(page.getByRole("radio")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Back to companies" })).toBeVisible();
      await setHooks(page, null);
    });
  }
});

test.describe("Back from /account-deleted (release-reviewer B1): /login, never a blank page", () => {
  /** On `/login` and drawn: the form is there, the root is not empty. */
  async function onLogin(page: Page) {
    await expect(page).toHaveURL(`${B2B}/login`);
    await expect(page.getByLabel("Email")).toBeVisible();
    expect(await page.evaluate(() => document.getElementById("root")?.childElementCount ?? 0)).toBeGreaterThan(0);
  }

  test("the Settings › Account door, reached in the app — Back stays in the document", async ({ page }) => {
    await signIn(page, "dana@example.com");
    await expect(page).toHaveURL(companyPath(COMPANY.piedPiper));
    await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
    await page.getByRole("button", { name: /Open profile/ }).click();
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Account" }).click();
    await expect(page.locator(".settings-account-email")).toBeVisible();
    await openPanel(page);
    await sendCode(page);
    await confirmDeletion(page, await deletionCode(page));
    await expect(page.getByRole("heading", { level: 1, name: "Your account is being deleted" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();
    await page.goBack();
    await onLogin(page);
  });

  test("the /delete-account door, from /companies", async ({ page }) => {
    await signIn(page, "nina@example.com");
    await expect(page.getByRole("heading", { level: 1, name: "You’re not in a company yet" })).toBeVisible();
    await page.getByRole("link", { name: "Delete account" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Delete your account" })).toBeFocused();
    await sendCode(page);
    await confirmDeletion(page, await deletionCode(page));
    await expect(page.getByRole("heading", { level: 1, name: "Your account is being deleted" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();
    await page.goBack();
    await onLogin(page);
  });
});

/** Which of `selector`'s elements answer a 44 target centred on them (§7, R14; the TAS-527 E12 probe). */
const missingTargets = (page: Page, selector: string) =>
  page.evaluate(async (query) => {
    // Measured once the fonts have landed: a swap between two boxes moves them.
    await document.fonts.ready;
    const hit = (element: Element) => {
      const box = element.getBoundingClientRect();
      const x = box.left + Math.min(box.width / 2, 20);
      const at = (y: number) => {
        const found = document.elementFromPoint(x, y);
        return found === element || element.contains(found);
      };
      const middle = box.top + box.height / 2;
      return { name: element.textContent?.trim().slice(0, 40), ok: at(middle - 21.5) && at(middle + 21.5) };
    };
    const items = [...document.querySelectorAll(query)];
    for (const item of items) item.scrollIntoView({ block: "center" });
    return { count: items.length, missing: items.map((item) => { item.scrollIntoView({ block: "center" }); return hit(item); }).filter((item) => !item.ok) };
  }, selector);

test("R14: at 390 the panel's controls, the company links and the acknowledgement each answer a 44 target", async ({ page, isMobile }) => {
  test.skip(!isMobile, "the ≤820 rule");
  await inCompany(page, "Northwind", COMPANY.northwind);
  await openAccount(page, COMPANY.northwind);
  const trigger = await missingTargets(page, ".settings-account-zone .settings-account-trigger");
  expect(trigger).toEqual({ count: 1, missing: [] });
  await openPanel(page);
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  const blocked = await missingTargets(page, ".deletion-owned-link, .deletion-company-link, .deletion-body .settings-account-actions button");
  expect(blocked.count).toBe(4);
  expect(blocked.missing).toEqual([]);
});

test("R14 (§4.55 R10): at 390 each channel answers a 44 target", async ({ page, isMobile }) => {
  test.skip(!isMobile, "the ≤820 rule");
  await ninaOnDeletePage(page, { accountDeletionChannels: ["EMAIL", "TELEGRAM"] });
  await expect(page.getByRole("radio", { name: "Telegram" })).toBeVisible();
  const channels = await missingTargets(page, ".deletion-channels .token-access-option");
  expect(channels).toEqual({ count: 2, missing: [] });
});

test("today's build has no entry: neither route exists", async ({ page }) => {
  for (const path of ["/delete-account", "/account-deleted"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
});
