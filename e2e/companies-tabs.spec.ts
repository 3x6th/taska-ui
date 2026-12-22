import { expect, test, type Page, type BrowserContext } from "@playwright/test";
import {
  ANNA,
  B2B,
  COMPANY,
  PROJECT,
  companyPath,
  inCompany,
  setHooks,
  signIn,
  switchCompany,
} from "./companiesFixtures";

/*
 * TAS-500's acceptance criteria against the companies build (DESIGN.md §5.1,
 * §4.34, §4.35): two tabs keep two companies, a late answer never lands in the
 * company switched to, Back and reload keep the company, a suspended
 * membership closes only its tab, and a key opens a different issue in each
 * company. Two pages of one browser context are two tabs: one `localStorage`,
 * a `sessionStorage` each.
 */

const keys = (page: Page) => page.locator("button.project-card .key-badge");
const subtitle = (page: Page) => page.locator(".projects-heading p");

test("AC1: two tabs keep their own companies; switching one leaves the other's company, bar and data as they were", async ({
  context,
  isMobile,
}) => {
  const northwind = await context.newPage();
  await inCompany(northwind, "Northwind", COMPANY.northwind);
  await expect(keys(northwind)).toHaveText(["TAS", "WEB", "MOB"]);

  const globex = await context.newPage();
  await globex.goto(companyPath(COMPANY.globex));
  await expect(keys(globex)).toHaveText(["OPS"]);
  await expect(subtitle(globex)).toHaveText("1 project · Globex");
  await expect(globex).toHaveTitle("Globex — Taska");

  await switchCompany(globex, "Initech", isMobile);
  await expect(globex).toHaveURL(companyPath(COMPANY.initech));
  await expect(keys(globex)).toHaveText(["HLP"]);

  // The first tab: same company, same bar, same data — and it still works.
  await expect(northwind).toHaveTitle("Northwind — Taska");
  await expect(subtitle(northwind)).toHaveText("3 projects · Northwind");
  await expect(keys(northwind)).toHaveText(["TAS", "WEB", "MOB"]);
  await northwind.locator(`button.project-card[data-project-id="${PROJECT.taska}"]`).click();
  await expect(northwind).toHaveURL(companyPath(COMPANY.northwind, `/projects/${PROJECT.taska}/board`));
  await expect(northwind.getByRole("button", { name: /TAS-101/ }).first()).toBeVisible();
});

test("AC2: the late answer of the company left never appears under the next one; Back and reload keep the company", async ({
  page,
  isMobile,
}) => {
  await inCompany(page, "Northwind", COMPANY.northwind);
  // Anything not Globex's drawn under Globex's address, recorded the moment it appears.
  await page.addInitScript((globex) => {
    const seen: string[] = [];
    (window as unknown as { leaked: string[] }).leaked = seen;
    new MutationObserver(() => {
      if (!window.location.pathname.includes(globex)) return;
      for (const node of document.querySelectorAll("button.project-card .key-badge")) {
        if (node.textContent !== "OPS") seen.push(node.textContent ?? "");
      }
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  }, COMPANY.globex);

  // Northwind's project read is held for two seconds; the switch goes while it is out.
  await setHooks(page, { delayMs: { listProjects: 2000 } });
  await page.reload();
  await expect(page.locator(".project-card.skeleton-card").first()).toBeVisible();
  await setHooks(page, null);
  await switchCompany(page, "Globex", isMobile);
  await expect(page).toHaveURL(companyPath(COMPANY.globex));
  await expect(keys(page)).toHaveText(["OPS"]);
  await page.waitForTimeout(2500);
  await expect(keys(page)).toHaveText(["OPS"]);
  expect(await page.evaluate(() => (window as unknown as { leaked: string[] }).leaked)).toEqual([]);

  // Back: a live page of the company left, not a cache of it (a phone came by the picker).
  if (isMobile) await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(companyPath(COMPANY.northwind));
  await expect(keys(page)).toHaveText(["TAS", "WEB", "MOB"]);
  await expect(subtitle(page)).toHaveText("3 projects · Northwind");
  // Reload: the same company.
  await page.reload();
  await expect(keys(page)).toHaveText(["TAS", "WEB", "MOB"]);
  await expect(page).toHaveTitle("Northwind — Taska");
});

test("AC3: a suspended membership closes the Globex tab with §4.35; the Northwind tab is untouched", async ({ context }) => {
  const northwind = await context.newPage();
  await inCompany(northwind, "Northwind", COMPANY.northwind);
  const globex = await context.newPage();
  await globex.goto(companyPath(COMPANY.globex));
  await expect(keys(globex)).toHaveText(["OPS"]);

  await setHooks(northwind, { suspend: [{ tenantId: COMPANY.globex, userId: ANNA }] });
  await globex.locator(`button.project-card[data-project-id="${PROJECT.ops}"]`).click();
  const closed = globex.getByRole("heading", { level: 1, name: "You no longer have access to Globex" });
  await expect(closed).toBeVisible();
  await expect(closed).toBeFocused();
  await expect(globex.getByText("Your membership was suspended or removed. If that’s a mistake, ask one of the company’s admins.")).toBeVisible();
  // At the address that was open, and none of the company's content under it.
  await expect(globex).toHaveURL(companyPath(COMPANY.globex, `/projects/${PROJECT.ops}/board`));
  await expect(globex.locator(".board-topbar, .project-card")).toHaveCount(0);
  await expect(keys(northwind)).toHaveText(["TAS", "WEB", "MOB"]);
  await northwind.locator(`button.project-card[data-project-id="${PROJECT.taska}"]`).click();
  await expect(northwind.getByRole("button", { name: /TAS-101/ }).first()).toBeVisible();

  // Choose a company: the picker says why Globex is in the second group.
  await globex.getByRole("link", { name: "Choose a company" }).click();
  await expect(globex).toHaveURL(`${B2B}/companies`);
  await expect(globex.getByRole("list", { name: "Companies" }).getByRole("link", { name: /^Globex/ })).toContainText(
    "You no longer have access",
  );

  // A direct link back asks the server again and is refused again. Globex has
  // left the reader's list by now, so it is «This company» (§4.35).
  await globex.goto(companyPath(COMPANY.globex, `/projects/${PROJECT.ops}/board`));
  await expect(globex.getByRole("heading", { level: 1, name: "You no longer have access to this company" })).toBeVisible();
  await expect(globex.locator(".board-topbar, .project-card")).toHaveCount(0);
});

test("AC3: a direct link into a company the reader cannot enter shows §4.35 or §4.18, never its data", async ({ page }) => {
  await signIn(page);
  await expect(page).toHaveURL(`${B2B}/companies`);
  await page.goto(companyPath(COMPANY.umbrella, `/projects/${PROJECT.taska}/board`));
  const closed = page.getByRole("heading", { level: 1, name: "You no longer have access to this company" });
  await expect(closed).toBeVisible();
  await expect(page.locator(".board-topbar, .project-card")).toHaveCount(0);
  // §7 exception 4: the heading focused on arrival shows the ring to a keyboard reader.
  await page.keyboard.press("Shift");
  await closed.evaluate((heading: HTMLElement) => {
    heading.blur();
    heading.focus();
  });
  expect(
    await closed.evaluate((heading) => {
      const style = getComputedStyle(heading);
      return [heading.matches(":focus-visible"), style.outlineStyle, style.outlineWidth, style.outlineOffset];
    }),
  ).toEqual([true, "solid", "2px", "4px"]);
  // A company that is not the reader's at all: §4.18, which does not name it.
  await page.goto(companyPath("9e0e2a4c-1b3d-4e5f-8a7b-9c0d1e2f3a4b", "/projects"));
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.locator(".project-card")).toHaveCount(0);
  // An address whose company id is no id at all: §4.18 too, and the server's
  // words about a «tenantId» never reach the screen (§4.35).
  await page.goto(companyPath("not-a-uuid", "/projects"));
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.getByText(/tenant/i)).toHaveCount(0);
});

test("§4.35: with content reads refused for a pause, the paused company's address shows why — not «Page not found»", async ({
  page,
}) => {
  await signIn(page);
  await expect(page).toHaveURL(`${B2B}/companies`);
  await setHooks(page, { contentReadUnderRestriction: false });
  await page.goto(companyPath(COMPANY.initech));
  await expect(page.getByRole("heading", { level: 1, name: "Initech is paused" })).toBeVisible();
  await expect(page.getByText("Its owner has paused it, so its projects can’t be opened right now.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
  await expect(page.locator(".project-card")).toHaveCount(0);
});

// The admin half shows what the server lists for a company admin. In the
// mock's fixtures Anna and Priya are ADMIN members of every project of their
// company; whether a TENANT_ADMIN without a project-member row is listed is the
// backend's to say (ask A7 on TAS-340) — this does not prove the derivation.
test("AC4: the admin sees what the server lists, a member only their projects; one key, a different issue in each company", async ({
  page,
  browser,
}) => {
  await inCompany(page, "Northwind", COMPANY.northwind);
  await expect(keys(page)).toHaveText(["TAS", "WEB", "MOB"]);
  await page.goto(companyPath(COMPANY.globex));
  await expect(keys(page)).toHaveText(["OPS"]);

  await page.goto(companyPath(COMPANY.northwind, "/browse/WEB-12"));
  await expect(page).toHaveURL(new RegExp(`/c/${COMPANY.northwind}/projects/58e93598-ea1a-460d-9d72-f1f201c310e2/issues/`));
  await expect(page.getByText("Responsive board layout").first()).toBeVisible();
  // Globex's WEB-12 is a project Anna is not on: not found, and nothing of Northwind's.
  await page.goto(companyPath(COMPANY.globex, "/browse/WEB-12"));
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.getByText("Responsive board layout")).toHaveCount(0);

  // Priya, Globex's admin, opens Globex's own WEB-12.
  const priyaContext = await browser.newContext();
  const priya = await priyaContext.newPage();
  await signIn(priya, "priya@example.com", `/c/${COMPANY.globex}/browse/WEB-12`);
  await expect(priya).toHaveURL(new RegExp(`/c/${COMPANY.globex}/projects/5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c01/issues/`));
  await expect(priya.getByText("Checkout button overlaps the basket total on narrow screens").first()).toBeVisible();
  await priyaContext.close();
});

test("a duplicated tab gets its own company session, and both stay in the company through a forced renewal", async ({
  context,
}) => {
  const first = await context.newPage();
  await first.goto(`${B2B}/login`);
  // Two-second access tokens from here on, so the next reads renew both families.
  await setHooks(first, { accessTtlSeconds: 2 });
  await inCompany(first, "Northwind", COMPANY.northwind);
  const copied = await first.evaluate(() => ({ ...window.sessionStorage }));
  const original = JSON.parse(copied["taska.tab"]) as { tenantSessionId: string };

  const duplicate = await context.newPage();
  await duplicate.addInitScript((entries) => {
    if (window.sessionStorage.getItem("taska.tab")) return;
    for (const [key, value] of Object.entries(entries)) window.sessionStorage.setItem(key, value);
  }, copied);
  await duplicate.goto(companyPath(COMPANY.northwind));
  await expect(keys(duplicate)).toHaveText(["TAS", "WEB", "MOB"]);
  const own = await duplicate.evaluate(() => JSON.parse(window.sessionStorage.getItem("taska.tab") ?? "{}") as { tenantSessionId: string });
  expect(own.tenantSessionId).not.toBe(original.tenantSessionId);
  const tabSession = (page: Page) =>
    page.evaluate(() => (JSON.parse(window.sessionStorage.getItem("taska.tab") ?? "{}") as { tenantSessionId: string }).tenantSessionId);
  expect(await tabSession(first)).toBe(original.tenantSessionId);

  await first.waitForTimeout(2500);
  for (const page of [first, duplicate]) {
    await page.locator(`button.project-card[data-project-id="${PROJECT.taska}"]`).click();
    await expect(page.getByRole("button", { name: /TAS-101/ }).first()).toBeVisible();
    await expect(page).toHaveURL(companyPath(COMPANY.northwind, `/projects/${PROJECT.taska}/board`));
  }
  // Renewed, not re-selected: each tab still holds the session it had — the
  // family was refreshed by its owner, not replaced by a new entry.
  expect(await tabSession(first)).toBe(original.tenantSessionId);
  expect(await tabSession(duplicate)).toBe(own.tenantSessionId);
  await expect(first.getByRole("heading", { name: /no longer have access|could not be opened/ })).toHaveCount(0);
  await expect(duplicate.getByRole("heading", { name: /no longer have access|could not be opened/ })).toHaveCount(0);
});

test("H1: the issue panel's comments survive a switch and Back — answered, with no error note", async ({ page }) => {
  await inCompany(page, "Northwind", COMPANY.northwind);
  await page.locator(`button.project-card[data-project-id="${PROJECT.taska}"]`).click();
  await page.locator(".issue-card", { hasText: "TAS-107" }).click();
  const dialog = page.getByRole("dialog", { name: "TAS-107 issue" });
  await expect(dialog).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator(".comments .comment-item")).toHaveCount(2);

  // To the picker as «Switch company» goes there (`CompanyRouter.go`: a pushed
  // entry, announced as the browser announces Back). The open panel covers the
  // board bar's menu, so the test makes the move the menu's link would.
  await page.evaluate(() => {
    const index = ((window.history.state as { idx?: number } | null)?.idx ?? 0) + 1;
    window.history.pushState({ usr: { focusHeading: true }, key: "e2e", idx: index }, "", "/companies");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.getByRole("list", { name: "Companies" }).getByRole("link", { name: /^Globex/ }).click();
  await expect(page).toHaveURL(companyPath(COMPANY.globex));
  await expect(keys(page)).toHaveText(["OPS"]);

  // Back past the picker, into the issue route of the company left.
  await page.goBack();
  await expect(page).toHaveURL(`${B2B}/companies`);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/c/${COMPANY.northwind}/projects/${PROJECT.taska}/issues/`));
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator(".comments .comment-item")).toHaveCount(2);
  await expect(page.locator(".comments")).not.toContainText("No comments yet");
  await expect(page.locator(".error-note")).toHaveCount(0);
  await expect(page.getByText("This answer belongs to a company session the tab has left")).toHaveCount(0);
});

test("§5.1: a company link opened with the platform modifier opens a new page in the same company, without the picker", async ({
  page,
  context,
  isMobile,
}) => {
  test.skip(isMobile, "a modifier click needs a keyboard; a phone opens links by long-press");
  await inCompany(page, "Northwind", COMPANY.northwind);
  await page.locator(".company-switcher-trigger").click();
  const row = page.getByRole("dialog", { name: "Companies" }).getByRole("link", { name: /^Globex/ });
  const opened = context.waitForEvent("page");
  await row.click({ modifiers: ["ControlOrMeta"] });
  const tab = await opened;
  await tab.waitForLoadState();
  await expect(tab).toHaveURL(companyPath(COMPANY.globex));
  await expect(tab.locator("button.project-card .key-badge")).toHaveText(["OPS"]);
  await expect(tab.getByRole("list", { name: "Companies" })).toHaveCount(0);
  // The tab it was opened from is where it was, popover still open (§4.34).
  await expect(page).toHaveURL(companyPath(COMPANY.northwind));
  await expect(page.getByRole("dialog", { name: "Companies" })).toBeVisible();
  await expect(keys(page)).toHaveText(["TAS", "WEB", "MOB"]);
});

/*
 * TAS-592 (DESIGN.md §4.59 R1–R2): Log out ends the account session on the
 * server — one `DELETE /auth/web-sessions/current`, whose cascade ends every
 * tab's company session — and drops this browser's records whatever the answer.
 */

async function logOut(page: Page) {
  await page.getByRole("button", { name: /Open profile/ }).click();
  await page.getByRole("button", { name: "Log out" }).click();
}

/** The gaps around the id line of a sign-out notice (§4.59 R2): under the sentence, and before what follows. */
const idLineGaps = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    const line = document.querySelector(".auth-notice-request") as HTMLElement;
    const box = line.getBoundingClientRect();
    return {
      under: Math.round(box.top - (line.previousElementSibling as HTMLElement).getBoundingClientRect().bottom),
      before: Math.round((line.nextElementSibling as HTMLElement).getBoundingClientRect().top - box.bottom),
    };
  });

test("TAS-592: Log out says it is in flight, lands on a plain sign-in, and the sibling tab ends as an expired session", async ({
  context,
}) => {
  const northwind = await context.newPage();
  await inCompany(northwind, "Northwind", COMPANY.northwind);
  const globex = await context.newPage();
  await globex.goto(companyPath(COMPANY.globex));
  await expect(keys(globex)).toHaveText(["OPS"]);

  await setHooks(northwind, { delayMs: { revokeWebSession: 600 } });
  await northwind.getByRole("button", { name: /Open profile/ }).click();
  const leaving = northwind.locator(".user-profile-logout");
  await leaving.focus();
  await northwind.keyboard.press("Enter");
  // In flight (§4.1): the label says so, focus stays on it, and nothing fades.
  await expect(leaving).toHaveText("Logging out…");
  await expect(leaving).toHaveAttribute("aria-disabled", "true");
  await expect(leaving).toBeFocused();
  await expect(leaving).toHaveCSS("cursor", "progress");
  await expect(leaving).toHaveCSS("opacity", "1");
  await expect(northwind).toHaveURL(`${B2B}/login`);
  await expect(northwind.locator(".auth-notice")).toHaveCount(0);
  expect(await northwind.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();

  // The other tab's company session ended with the account's: it is signed out, told why, and renews nothing.
  await expect(globex).toHaveURL(`${B2B}/login`);
  await expect(globex.getByText("Your session expired. Sign in to continue.")).toBeVisible();
});

test("TAS-592: a sign-out the server did not confirm still signs out, and says so until the next sign-in (R2)", async ({ page }) => {
  await inCompany(page, "Northwind", COMPANY.northwind);
  await setHooks(page, { refuseNext: { revokeWebSession: { status: 503, code: "SERVICE_UNAVAILABLE" } } });
  await logOut(page);
  await expect(page).toHaveURL(`${B2B}/login`);
  const line = page.getByText(
    "You’re signed out on this device. Taska couldn’t confirm the session ended on the server — it ends on its own when it expires.",
  );
  await expect(line).toBeVisible();
  // The request id on a line of its own: 8 under the sentence, 16 before the tabs.
  await expect(page.locator(".auth-notice-request").getByRole("button", { name: /^Copy request id / })).toBeVisible();
  expect(await idLineGaps(page)).toEqual({ under: 8, before: 16 });
  expect(await page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();

  // Only in memory: a reload forgets it.
  await page.reload();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(line).toHaveCount(0);
});

const accountRecord = (page: Page) => page.evaluate(() => window.localStorage.getItem("taska.webSession"));

/** Northwind with «Logging out…» on screen and an answer that is seconds away. */
async function loggingOut(page: Page) {
  await inCompany(page, "Northwind", COMPANY.northwind);
  await setHooks(page, { delayMs: { revokeWebSession: 6000 } });
  await logOut(page);
  await expect(page.getByRole("button", { name: "Logging out…" })).toBeVisible();
  expect(await accountRecord(page)).not.toBeNull();
}

test("TAS-592: the page reloaded while logging out opens signed out", async ({ page }) => {
  await loggingOut(page);
  await page.reload();
  await expect(page).toHaveURL(`${B2B}/login`);
  await expect(page.getByLabel("Email")).toBeVisible();
  expect(await accountRecord(page)).toBeNull();
  expect(await page.evaluate(() => window.sessionStorage.getItem("taska.tab"))).toBeNull();
});

test("TAS-592: the tab closed while logging out — the next one opens signed out", async ({ page, context }) => {
  await loggingOut(page);
  await page.close();
  const next = await context.newPage();
  await next.goto(companyPath(COMPANY.northwind));
  await expect(next).toHaveURL(`${B2B}/login`);
  await expect(next.getByLabel("Email")).toBeVisible();
  expect(await accountRecord(next)).toBeNull();
});

async function replacementWhileLoggingOut(context: BrowserContext, email: string) {
  const leaving = await context.newPage();
  await inCompany(leaving, "Northwind", COMPANY.northwind);
  const other = await context.newPage();
  await other.goto(companyPath(COMPANY.globex));
  await expect(keys(other)).toHaveText(["OPS"]);

  // Within the 8-second bound, and long enough for the other tab to sign out and in.
  await setHooks(leaving, { delayMs: { revokeWebSession: 7500 } });
  await logOut(leaving);
  await expect(leaving.getByRole("button", { name: "Logging out…" })).toBeVisible();
  await setHooks(other, {});
  await logOut(other);
  await expect(other).toHaveURL(`${B2B}/login`);
  await signIn(other, email);
  await expect(other.getByText(`Signed in as ${email}`)).toBeVisible();
  const theirs = await accountRecord(other);
  const pending = leaving.getByRole("button", { name: "Logging out…" });
  await expect(pending).toBeVisible();
  await expect(pending).toHaveAttribute("aria-disabled", "true");
  await expect(pending).toHaveCSS("cursor", "progress");
  await expect(leaving.getByRole("heading", { name: "Projects", exact: true })).toHaveCount(0);
  await expect(leaving.getByRole("list", { name: "Companies", exact: true })).toHaveCount(0);

  // One account session per browser: the tab that signed out meets the newer one, as any tab of it would.
  await expect(leaving.getByText(`Signed in as ${email}`)).toBeVisible({ timeout: 12_000 });
  expect(await accountRecord(other)).toBe(theirs);
  await other.reload();
  await expect(other.getByText(`Signed in as ${email}`)).toBeVisible();
}

test("TAS-592: a sign-in made in another tab while this one is logging out stays, and this tab goes on into it", async ({ context }) => {
  await replacementWhileLoggingOut(context, "tom@example.com");
});

test("TAS-521: a new family of the same account survives the original family's pending logout", async ({ context }) => {
  await replacementWhileLoggingOut(context, "anna@example.com");
});

test("TAS-592: with no company selected, Log out is the same sign-out", async ({ page }) => {
  await signIn(page, "nina@example.com");
  await expect(page.getByRole("heading", { level: 1, name: "You’re not in a company yet" })).toBeVisible();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(`${B2B}/login`);
  await expect(page.locator(".auth-notice")).toHaveCount(0);
  expect(await page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();
});

test("TAS-521: local logout starts while offline instead of remaining paused", async ({ page, context }) => {
  await inCompany(page, "Northwind", COMPANY.northwind);
  await context.setOffline(true);
  try {
    await logOut(page);
    await expect(page).toHaveURL(`${B2B}/login`);
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("taska.webSession") === null)).toBe(true);
  } finally {
    await context.setOffline(false);
  }
});
