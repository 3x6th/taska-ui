import { writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { B2B, COMPANY, LONG_NAME, MOCK_SERVER_KEY, PROJECT, companyPath, openCompanyZone, setHooks, signIn } from "./companiesFixtures";

async function signInAdmin(page: Page) {
  await signIn(page, "mark@example.com");
  await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toBeVisible();
  const code = await page.evaluate(() => {
    const inbox = JSON.parse(localStorage.getItem("taska.mockMailbox.v1") ?? "[]") as { to: string; kind: string; code: string }[];
    return inbox.filter((entry) => entry.to === "mark@example.com" && entry.kind === "ADMIN_LOGIN_CODE").at(-1)?.code ?? "";
  });
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}
async function openDirectory(page: Page) {
  await page.getByRole("button", { name: /Open profile/ }).click();
  await page.getByRole("link", { name: "Platform companies", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Platform companies" })).toBeVisible();
}

test("platform catalog opens a non-member company without adding membership; personal refusal leaves the board usable", async ({ page }) => {
  await signInAdmin(page);
  await expect(page).toHaveTitle("Pied Piper (platform access) — Ladzu");
  await openDirectory(page);
  await expect(page.locator(".auth-card-wrap.is-app-entrance")).toHaveCount(1);
  await page.getByRole("list", { name: "Platform companies" }).getByRole("link", { name: "Northwind", exact: true }).click();
  await expect(page).toHaveTitle("Northwind (platform access) — Ladzu");
  await expect(page.locator("button.project-card")).toHaveCount(3);
  await page.getByRole("button", { name: /^Notifications/ }).click();
  await expect(page.locator(".notifications-popover")).toBeVisible();
  await expect(page.locator("button.project-card")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await page.locator(`button.project-card[data-project-id="${PROJECT.taska}"]`).click();
  await expect(page.locator(".board-topbar .company-marker").first()).toHaveText("Northwind, platform access");
  await page.getByRole("button", { name: /Open profile/ }).click();
  const profile = page.getByRole("dialog", { name: "Current user profile" });
  await expect(profile.locator(".user-profile-company .company-marker").first()).toContainText("platform access");
  await profile.getByRole("link", { name: "Switch company" }).click();
  await expect(page.getByRole("list", { name: "Companies" }).getByRole("link")).toHaveText(["Pied PiperOwner"]);
});

test("direct link, reload and a duplicated tab preserve verified mode with distinct company families", async ({ page, context }) => {
  await signInAdmin(page);
  await page.goto(companyPath(COMPANY.globex));
  await expect(page).toHaveTitle("Globex (platform access) — Ladzu");
  await expect(page.locator("button.project-card")).toHaveCount(3);
  await page.reload();
  await expect(page).toHaveTitle("Globex (platform access) — Ladzu");
  const original = await page.evaluate(() => JSON.parse(sessionStorage.getItem("taska.tab")!).tenantSessionId as string);
  const opened = context.waitForEvent("page");
  await page.evaluate(() => { window.open(window.location.href, "_blank"); });
  const duplicate = await opened;
  await expect(duplicate).toHaveTitle("Globex (platform access) — Ladzu");
  await expect(duplicate.locator("button.project-card")).toHaveCount(3);
  expect(await duplicate.evaluate(() => JSON.parse(sessionStorage.getItem("taska.tab")!).tenantSessionId as string)).not.toBe(original);
  await duplicate.close();
});

test("zero memberships still offers catalog, while an ordinary account cannot read it", async ({ page }) => {
  await page.goto(`${B2B}/login`);
  await setHooks(page, { suspend: [{ tenantId: COMPANY.piedPiper, userId: "e65186a2-b807-42ae-a66f-711be116a93b" }] });
  await signInAdmin(page);
  await page.goto(`${B2B}/companies`);
  await expect(page.getByRole("heading", { name: "You’re not in a company yet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Platform companies", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Choose a company" })).toBeVisible();
  await page.goto(`${B2B}/companies/platform`);
  await expect(page.getByText(/Platform access is not available/)).toBeVisible();
  await expect(page.getByRole("list", { name: "Platform companies" })).toHaveCount(0);
});

for (const theme of ["light", "dark"]) {
  test(`long non-member company preserves both markers without overflow in ${theme}`, async ({ page }) => {
    await page.goto(`${B2B}/login`);
    await setHooks(page, { platformBlock: { [COMPANY.longName]: true } });
    await signInAdmin(page);
    await page.evaluate((value) => localStorage.setItem("taska.theme", value), theme);
    await page.goto(companyPath(COMPANY.longName));
    await expect(page).toHaveTitle(`${LONG_NAME} (platform access) — Ladzu`);
    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await page.getByRole("button", { name: /Open profile/ }).click();
      const row = page.locator(".user-profile-company");
      await expect(row).toContainText(LONG_NAME);
      await expect(row.locator(".company-marker").first()).toContainText("platform access");
      await expect(row.locator(".company-marker").nth(1)).toContainText("blocked");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.keyboard.press("Escape");
      if (width === 768) {
        const trigger = page.getByRole("button", { name: new RegExp(`^${LONG_NAME}, platform access, blocked, switch company$`) });
        await expect(trigger).toBeVisible();
        expect(await trigger.locator(".company-switcher-name").evaluate((node) => node.getBoundingClientRect().width)).toBeGreaterThan(20);
      }
    }
  });
}

test("catalog loads one page at a time and another account cannot inherit its rows or mode", async ({ page, context }) => {
  await signInAdmin(page);
  const expected = await manyCompanies(page);
  await openDirectory(page);
  const list = page.getByRole("list", { name: "Platform companies" });
  await expect(list.getByRole("link")).toHaveCount(50);
  const removed = expected.slice(0, 50).find(id => id.startsWith("bf"))!;
  await page.evaluate(({ key, id }) => {
    const state = JSON.parse(localStorage.getItem(key)!) as { tenants: Array<{ id: string; lifecycle: string }> };
    state.tenants.find(tenant => tenant.id === id)!.lifecycle = "DELETED";
    localStorage.setItem(key, JSON.stringify(state));
  }, { key: MOCK_SERVER_KEY, id: removed });
  await page.getByRole("button", { name: "Load more companies" }).click();
  await expect(list.getByRole("link")).toHaveCount(67);
  expect(await list.getByRole("link").evaluateAll(nodes => nodes.map(node => new URL((node as HTMLAnchorElement).href).pathname.split("/")[2]))).toEqual(expected);
  expect(new Set(await list.getByRole("link").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")))).size).toBe(67);
  await expect(page.getByRole("button", { name: "Load more companies" })).toHaveCount(0);
  const other = await context.newPage();
  await other.goto(`${B2B}/companies`);
  await other.getByRole("button", { name: "Log out", exact: true }).click();
  await signIn(other, "nina@example.com");
  await expect(other.getByRole("heading", { name: "You’re not in a company yet" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "You’re not in a company yet" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Platform companies" })).toHaveCount(0);
  await expect(page.locator(".company-marker")).toHaveCount(0);
  await page.goto(`${B2B}/companies/platform`);
  await expect(page.getByText(/Platform access is not available/)).toBeVisible();
  await other.close();
});

test("paging moves focus to the first new row, in view: a middle page, then a last one that starts with a company being deleted", async ({ page }) => {
  await signInAdmin(page);
  const expected = await manyCompanies(page, 95);
  await page.evaluate(({ key, id }) => {
    const state = JSON.parse(localStorage.getItem(key)!) as { tenants: Array<{ id: string; lifecycle: string }> };
    state.tenants.find(tenant => tenant.id === id)!.lifecycle = "DELETING";
    localStorage.setItem(key, JSON.stringify(state));
  }, { key: MOCK_SERVER_KEY, id: expected[100] });
  await openDirectory(page);
  const rows = page.getByRole("list", { name: "Platform companies" }).locator(".company-row");
  const more = page.getByRole("button", { name: "Load more companies" });
  await expect(rows).toHaveCount(50);
  // A press while the profile is still being checked sends nothing (§4.1).
  await expect(more).not.toHaveAttribute("aria-disabled", "true");
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(100);
  await expect(rows.nth(50)).toBeFocused();
  await expect(rows.nth(50)).toBeInViewport({ ratio: 1 });
  await expect(more).not.toHaveAttribute("aria-disabled", "true");
  await more.click();
  await expect(rows).toHaveCount(expected.length);
  await expect(more).toHaveCount(0);
  await expect(rows.nth(100)).toBeFocused();
  await expect(rows.nth(100)).toBeInViewport({ ratio: 1 });
  await expect(rows.nth(100)).toContainText("Being deleted");
  await expect(rows.nth(100).getByRole("link")).toHaveCount(0);
  expect(await rows.nth(100).evaluate(node => node.tagName)).toBe("DIV");
});

test("Members under platform access: no Leave for an administrator who is no member; their own company keeps its owner's line", async ({ page }) => {
  await signInAdmin(page);
  await page.goto(companyPath(COMPANY.northwind));
  await expect(page).toHaveTitle("Northwind (platform access) — Ladzu");
  await openCompanyZone(page, COMPANY.northwind, "Members");
  await expect(page.getByText("You’re here with platform access, not as a member.")).toBeVisible();
  await expect(page.locator(".company-member-row").filter({ hasText: "Anna Ivanova" })).toBeVisible();
  await expect(page.getByText(/couldn’t check|Leaving removes you/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Leave company" })).toHaveCount(0);

  await page.goto(companyPath(COMPANY.piedPiper, "/company/members"));
  await expect(page.locator(".company-member-row").first()).toBeVisible();
  await expect(page.locator(".company-leave-owner")).toBeVisible();
  await expect(page.getByText("You’re here with platform access, not as a member.")).toHaveCount(0);
});

test("OTP completion and immediate picker navigation keep the rendered route aligned with browser history", async ({ page }) => {
  await signInAdmin(page);
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.goto(`${B2B}/companies`);
  await expect(page.getByRole("heading", { name: "Choose a company", exact: true })).toBeVisible();
  await expect(page).toHaveURL(`${B2B}/companies`);
  await page.getByRole("list", { name: "Companies" }).getByRole("link", { name: /^Pied Piper/ }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Open profile/ }).click();
  await page.getByRole("link", { name: "Switch company", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose a company", exact: true })).toBeVisible();
  await expect(page).toHaveURL(`${B2B}/companies`);
});


async function manyCompanies(page: Page, extra = 55): Promise<string[]> {
  return page.evaluate(({ key, extra }) => {
    const state = JSON.parse(localStorage.getItem(key)!) as { tenants: Array<{ id: string; name: string; createdAt: string; lifecycle: string }> };
    const original = state.tenants[0];
    for (let i = 0; i < extra; i++) state.tenants.push({ ...original,
      id: `bf000000-0000-4000-8000-${String(i).padStart(12, "0")}`, name: `Directory fixture ${i}`,
      createdAt: new Date(Date.UTC(2026, 11, 1) + i * 1000).toISOString() });
    localStorage.setItem(key, JSON.stringify(state));
    return state.tenants.filter(row => row.lifecycle !== "DELETED")
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id)).map(row => row.id);
  }, { key: MOCK_SERVER_KEY, extra });
}

for (const { width, theme } of [{ width: 320, theme: "light" }, { width: 390, theme: "dark" }]) {
  for (const action of ["profile retry", "access check", "directory retry", "more"]) {
    test(`platform ${action} keeps keyboard focus and the pending recipe at ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 320 ? 740 : 844 });
      const suspend = [{ tenantId: COMPANY.piedPiper, userId: "e65186a2-b807-42ae-a66f-711be116a93b" }];
      await page.goto(`${B2B}/login`);
      await setHooks(page, { suspend });
      await signInAdmin(page);
      await expect(page.getByRole("heading", { name: "You’re not in a company yet" })).toBeVisible();
      if (theme === "dark") await page.getByRole("button", { name: "Switch to dark theme" }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      if (action === "more") await manyCompanies(page);
      const operation = action === "profile retry" ? "getCurrentUser" : "listAdministrativeTenants";
      if (action !== "more") await setHooks(page, { suspend,
        ...(action === "profile retry" ? { delayMs: { getCurrentUser: 200 } } : {}),
        refuseNext: { [operation]: {
          status: action === "access check" ? 403 : 503, code: action === "access check" ? "SCOPE_DENIED" : "SERVICE_UNAVAILABLE",
        } },
      });
      await page.getByRole("link", { name: "Platform companies", exact: true }).click();
      // The shared profile query has one automatic retry; both attempts must fail to reach manual recovery.
      if (action === "profile retry") await repeatProfileRefusal(page);
      const label = action === "more" ? "Load more companies" : action === "access check" ? "Check again" : "Try again";
      const button = page.locator(".platform-companies-card .secondary-button");
      await expect(button).toHaveText(label);
      await expect(button).not.toHaveAttribute("aria-disabled", "true");
      const counted = action === "access check" ? ["getCurrentUser", "listAdministrativeTenants"] : [operation];
      await setHooks(page, { suspend, count: counted,
        delayMs: action === "access check" ? { getCurrentUser: 600, listAdministrativeTenants: 2400 }
          : { [operation]: action === "profile retry" ? 2000 : 3000 },
        refuseNext: { [operation]: { status: action === "access check" ? 403 : 503,
          code: action === "access check" ? "SCOPE_DENIED" : "SERVICE_UNAVAILABLE" } },
      });
      const calls = () => page.evaluate(() => (JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}") as { calls?: Record<string, number> }).calls ?? {});
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(button).toHaveAttribute("aria-disabled", "true");
      await expect(button).toBeFocused();
      await expect(button).toHaveText(label);
      await expect(button).toHaveCSS("cursor", "progress");
      await expect(button).toHaveCSS("opacity", "1");
      expect(await button.evaluate(element => (element as HTMLButtonElement).disabled)).toBe(false);
      await page.keyboard.press("Enter");
      await page.keyboard.press("Shift+Tab");
      await expect(button).not.toBeFocused();
      await page.keyboard.press("Tab");
      await expect(button).toBeFocused();
      await expect.poll(async () => (await calls())[operation] ?? 0).toBe(1);
      const metrics = await button.evaluate(element => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return { width: box.width, height: box.height, hit: hit === element || (hit !== null && element.contains(hit)),
          overflow: document.documentElement.scrollWidth > innerWidth, cursor: getComputedStyle(element).cursor };
      });
      const file = test.info().outputPath("platform-pending-target.json");
      await writeFile(file, JSON.stringify({ viewport: width, theme, action, ...metrics }));
      await test.info().attach("platform-pending-target", { path: file, contentType: "application/json" });
      expect(metrics.height).toBeGreaterThanOrEqual(44);
      expect(metrics.width).toBeGreaterThanOrEqual(44);
      expect(metrics.hit).toBe(true);
      expect(metrics.overflow).toBe(false);
      if (action === "profile retry") await repeatProfileRefusal(page);
      await expect(button).not.toHaveAttribute("aria-disabled", "true");
      await expect(button).toBeFocused();
      await expect(button).toHaveText(action === "more" ? "Try again" : label);
      expect((await calls())[operation]).toBe(action === "profile retry" ? 2 : 1);
      if (action === "access check") expect((await calls()).getCurrentUser).toBe(1);
    });
  }
}


/** Rearm the one-shot fixture between the failed profile read and its normal automatic retry. */
async function repeatProfileRefusal(page: Page) {
  await page.waitForFunction(() => !(JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}") as {
    refuseNext?: Record<string, unknown>;
  }).refuseNext?.getCurrentUser);
  await page.evaluate(() => {
    const hooks = JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}");
    hooks.refuseNext = { ...hooks.refuseNext, getCurrentUser: { status: 503, code: "SERVICE_UNAVAILABLE" } };
    localStorage.setItem("taska.mockTenantHooks", JSON.stringify(hooks));
  });
}
