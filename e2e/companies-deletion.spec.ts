import { expect, test, type Page } from "@playwright/test";
import { ANNA, B2B, COMPANY, MOCK_SERVER_KEY, companyPath, inCompany, setHooks } from "./companiesFixtures";

// Only the hermetic companies mock; codes are read solely from its test inbox.
// Keep one-time codes out of visual recordings.
test.use({ screenshot: "off", trace: "off", video: "off" });
const statusPath = `${B2B}/companies/deletion?company=${COMPANY.northwind}`;
const deletionKey = `taska.tenantDeletion.v1:${ANNA}:${COMPANY.northwind}`;
async function openForm(page: Page, hooks: Record<string, unknown> = {}) {
  await inCompany(page, "Northwind", COMPANY.northwind);
  await setHooks(page, hooks);
  await page.goto(companyPath(COMPANY.northwind, "/company/delete"));
  await expect(page.getByRole("heading", { level: 1, name: /Company.*Delete company/ })).toBeVisible();
}
async function sendCode(page: Page) {
  await page.getByLabel("Company name", { exact: true }).fill("Northwind");
  await page.getByRole("checkbox").check();
  if ((page.viewportSize()?.width ?? 1920) <= 820) {
    const target = await page.getByRole("button", { name: "Send code", exact: true }).boundingBox();
    expect(target?.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByRole("button", { name: "Send code", exact: true }).click();
  await expect(page.getByLabel("Code", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  if ((page.viewportSize()?.width ?? 1920) <= 820) {
    for (const name of ["Cancel", "Delete company"]) {
      const target = await page.getByRole("button", { name, exact: true }).boundingBox();
      expect(target?.height).toBeGreaterThanOrEqual(44);
    }
  }
  return page.evaluate(() => {
    const mailbox = JSON.parse(localStorage.getItem("taska.mockMailbox.v1") ?? "[]") as Array<{ kind: string; code?: string }>;
    return mailbox.filter(row => row.kind === "TENANT_DELETION_CODE").at(-1)?.code ?? "";
  });
}
const count = (page: Page) => page.evaluate(() => {
  const hooks = JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}") as { calls?: Record<string, number> };
  return hooks.calls?.deleteTenant ?? 0;
});

test("owner deletes A with typed name and code; reload tracks the saved operation, B and the global account remain", async ({ page }) => {
  await openForm(page, { count: ["deleteTenant"], tenantDeletion: { stepMs: 60_000 } });
  await expect(page.getByRole("navigation", { name: "Company", exact: true }).getByRole("link")).toHaveText([
    "General", "Members", "Plan", "Billing", "Export", "Delete company", "Activity", "Back to projects",
  ]);
  const code = await sendCode(page);
  await page.getByLabel("Code", { exact: true }).fill(`${code.slice(0, 4)}-${code.slice(4)}`);
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  await expect(page).toHaveURL(statusPath);
  await expect(page.getByRole("status")).toContainText("Company deletion is in progress");
  expect(await count(page)).toBe(1);
  const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!) as Record<string, unknown>, deletionKey);
  expect(stored.operationId).toMatch(/^[a-f0-9-]{36}$/);
  expect(Object.keys(stored).sort()).toEqual(["v", "userId", "tenantId", "version", "challengeId", "key", "operationId"].sort());
  expect(JSON.stringify(stored)).not.toContain(code);
  expect(JSON.stringify(stored)).not.toContain("Northwind");
  await page.reload();
  await expect(page.locator(".auth-card-wrap")).toHaveClass(/is-app-entrance/);
  if ((page.viewportSize()?.width ?? 1920) <= 820) {
    expect((await page.getByRole("button", { name: "Check again", exact: true }).boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByRole("status")).toContainText("Company deletion is in progress");
  expect(await count(page)).toBe(1);
  await page.getByRole("link", { name: "Back to companies", exact: true }).click();
  const deletingCompany = page.getByRole("link", { name: /^Northwind/ });
  await expect(deletingCompany).toBeVisible();
  await expect(deletingCompany).toHaveClass(/is-closed/);
  await expect(deletingCompany).toContainText("Being deleted");
  await expect(page.getByText("Signed in as anna@example.com")).toBeVisible();
  await expect(page.getByRole("link", { name: `Check company deletion for company ${COMPANY.northwind}`, exact: true })).toBeVisible();
  const recovery = page.getByRole("link", { name: `Check company deletion for company ${COMPANY.northwind}`, exact: true });
  if ((page.viewportSize()?.width ?? 1920) <= 820) expect((await recovery.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  const color = await recovery.evaluate(link => getComputedStyle(link).color);
  const tokenColor = async (token: string) => recovery.evaluate((link, variable) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${variable})`;
    link.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, token);
  expect(color).toBe(await tokenColor("--fg-2"));
  await recovery.hover();
  await expect(recovery).toHaveCSS("color", await tokenColor("--fg"));
  await page.keyboard.press("Tab");
  await recovery.focus();
  await expect(recovery).toBeFocused();
  await expect(recovery).toHaveCSS("color", await tokenColor("--fg"));
  await deletingCompany.click();
  await expect(page.getByRole("heading", { level: 1, name: "Northwind is being deleted", exact: true })).toBeVisible();
  await expect(page.getByText("Its projects can no longer be opened.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Projects", exact: true })).toHaveCount(0);
  expect(await count(page)).toBe(1);
  await page.getByRole("link", { name: "Choose a company", exact: true }).click();
  await expect(page.getByText("Signed in as anna@example.com")).toBeVisible();
  await page.goto(companyPath(COMPANY.globex));
  await expect(page.getByRole("heading", { level: 1, name: "Projects", exact: true })).toBeVisible();
  await page.goto(`${B2B}/projects`);
  await expect(page).toHaveURL(companyPath(COMPANY.globex));
});

test("incorrect code is not reported as deletion and can be corrected without losing the account", async ({ page }) => {
  await openForm(page, { count: ["deleteTenant"], tenantDeletion: { stepMs: 0 } });
  const code = await sendCode(page);
  await page.getByLabel("Code", { exact: true }).fill(code === "00000000" ? "11111111" : "00000000");
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("It may be incorrect, expired or no longer available");
  await expect(page.getByLabel("Code", { exact: true })).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), deletionKey)).toBeNull();
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  await expect(page).toHaveURL(statusPath);
  await expect(page.getByRole("status")).toContainText("Company deletion completed");
  expect(await count(page)).toBe(2);
  await page.getByRole("link", { name: "Back to companies", exact: true }).click();
  await expect(page.getByRole("link", { name: /^Northwind/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: `Check company deletion for company ${COMPANY.northwind}` })).toHaveCount(0);
});

test("lost create response stays unknown after reload and never automatically sends another POST", async ({ page }) => {
  await openForm(page, { count: ["deleteTenant"], loseAnswer: ["deleteTenant"], tenantDeletion: { stepMs: 0 } });
  const code = await sendCode(page);
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("The request’s outcome is unknown");
  expect(await count(page)).toBe(1);
  await page.goto(statusPath);
  await expect(page.getByRole("status").first()).toContainText("Its operation ID was not received");
  await page.reload();
  await expect(page.getByRole("status").first()).toContainText("Its operation ID was not received");
  expect(await count(page)).toBe(1);
  await expect(page.getByRole("button", { name: /Delete company|Retry same request/ })).toHaveCount(0);
});

test("owner pause permits deletion while platform block refuses it", async ({ page }) => {
  await openForm(page, { restrict: { [COMPANY.northwind]: ["PLATFORM_BLOCK"] } });
  await expect(page.getByRole("status")).toContainText("Deletion is not allowed");
  await expect(page.getByRole("button", { name: "Send code", exact: true })).toBeDisabled();
  await setHooks(page, { restrict: { [COMPANY.northwind]: ["OWNER_PAUSE"] } });
  await page.reload();
  await sendCode(page);
  await expect(page.getByLabel("Code", { exact: true })).toBeVisible();
});

test("non-owner gets no rail entry and cannot initiate deletion through a direct address", async ({ page }) => {
  await inCompany(page, "Northwind", COMPANY.northwind, "sofia@example.com");
  await page.goto(companyPath(COMPANY.northwind, "/company/delete"));
  await expect(page.getByText("Only the company’s owner can delete it.")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Company", exact: true }).getByRole("link", { name: "Delete company", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send code", exact: true })).toHaveCount(0);
});

test("the code form keeps standard phone insets and keyboard targets at 320 and 390", async ({ page }) => {
  await openForm(page);
  await page.evaluate(({ key, companyId }) => {
    const state = JSON.parse(localStorage.getItem(key)!) as { tenants: Array<{ id: string; name: string }> };
    state.tenants.find(tenant => tenant.id === companyId)!.name = "X".repeat(120);
    localStorage.setItem(key, JSON.stringify(state));
  }, { key: MOCK_SERVER_KEY, companyId: COMPANY.northwind });
  await page.reload();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const bounds = await page.locator(".company-deletion").boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(14);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width - 14);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const target = await page.getByRole("radio", { name: "Verified email" }).locator("..").boundingBox();
    expect(target!.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByLabel("Company name", { exact: true }).fill("X".repeat(120));
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Send code", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByLabel("Code", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Code", { exact: true })).toBeInViewport();
});

async function replaceAccountFamily(page: Page) {
  return page.evaluate(async () => {
    const clientModule = "/src/api/mock/mockCompanies.ts";
    const storageModule = "/src/test/memoryStorage.ts";
    const { createCompaniesMockApi } = await import(clientModule) as typeof import("../src/api/mock/mockCompanies");
    const { MemoryStorage } = await import(storageModule) as typeof import("../src/test/memoryStorage");
    const before = JSON.parse(localStorage.getItem("taska.webSession")!) as { userId: string; sessionId: string };
    const api = createCompaniesMockApi({ session: new MemoryStorage(), events: null, latencyMs: 0 });
    await api.signIn({ email: "anna@example.com", password: "mock-accepts-anything" });
    const after = JSON.parse(localStorage.getItem("taska.webSession")!) as { userId: string; sessionId: string };
    if (after.userId !== before.userId || after.sessionId === before.sessionId)
      throw new Error("Expected a new family of the original account");
    return after.sessionId;
  });
}

test.describe("company deletion family boundary", () => {
  for (const stage of ["code request", "final confirmation"]) {
    test(`a same-account sign-in before Storage delivery holds back the old ${stage}`, async ({ page }) => {
      await openForm(page, { count: ["deleteTenant", "createTenantDeletionChallenge"] });
      if (stage === "final confirmation") {
        const code = await sendCode(page);
        await page.getByLabel("Code", { exact: true }).fill(code);
      } else {
        await page.getByLabel("Company name", { exact: true }).fill("Northwind");
        await page.getByRole("checkbox").check();
      }
      // A genuine new family in this window writes no Storage event to the old SDK.
      const family = await replaceAccountFamily(page);
      await page.getByRole("button", { name: stage === "code request" ? "Send code" : "Delete company", exact: true }).click();
      const reload = page.getByRole("button", { name: "Reload company", exact: true });
      await expect(reload).toBeFocused();
      await expect(page.getByRole("alert")).toContainText("Your sign-in or company changed");
      await expect(page.getByLabel("Code", { exact: true })).toHaveCount(0);
      expect(await count(page)).toBe(0);
      const state = await page.evaluate(({ key, savedKey, company }) => {
        const server = JSON.parse(localStorage.getItem(key)!) as { tenants: Array<{ id: string; lifecycle: string }>; operations: Array<{ type?: string }> };
        return { lifecycle: server.tenants.find(row => row.id === company)?.lifecycle,
          deletions: server.operations.filter(row => row.type === "DELETE_TENANT").length,
          saved: localStorage.getItem(savedKey), family: JSON.parse(localStorage.getItem("taska.webSession")!).sessionId as string };
      }, { key: MOCK_SERVER_KEY, savedKey: deletionKey, company: COMPANY.northwind });
      expect(state).toEqual({ lifecycle: "ACTIVE", deletions: 0, saved: null, family });
      await expect(page).not.toHaveURL(statusPath);
      if ((page.viewportSize()?.width ?? 1920) <= 820) expect((await reload.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    });
  }

  test("a refused refresh after same-account replacement never reselects with the replacement global session", async ({ page }) => {
    await openForm(page);
    const code = await sendCode(page);
    await page.getByLabel("Code", { exact: true }).fill(code);
    await setHooks(page, { count: ["deleteTenant", "refreshWebSession", "createTenantSession"],
      delayMs: { refreshWebSession: 1500 }, refuseNext: {
        deleteTenant: { status: 401, code: "AUTHENTICATION_REQUIRED" },
        refreshWebSession: { status: 401, code: "TOKEN_REVOKED" },
      },
    });
    await page.getByRole("button", { name: "Delete company", exact: true }).click();
    const calls = () => page.evaluate(() => (JSON.parse(localStorage.getItem("taska.mockTenantHooks") ?? "{}") as {
      calls?: Record<string, number>;
    }).calls ?? {});
    await expect.poll(async () => (await calls()).refreshWebSession ?? 0).toBe(1);
    const family = await replaceAccountFamily(page);
    await expect(page.getByRole("button", { name: "Reload company", exact: true })).toBeFocused();
    const counted = await calls();
    expect(counted.deleteTenant).toBe(1);
    expect(counted.refreshWebSession).toBe(1);
    expect(counted.createTenantSession ?? 0).toBe(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("taska.webSession")!).sessionId as string)).toBe(family);
    await expect(page).not.toHaveURL(statusPath);
  });

});

test("a command lost before acceptance can explicitly restart with a fresh code after reload", async ({ page }) => {
  await openForm(page, { count: ["deleteTenant"], refuseNext: { deleteTenant: { status: 502, code: "UPSTREAM_UNAVAILABLE" } } });
  const code = await sendCode(page);
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("outcome is unknown");
  await page.goto(statusPath);
  await page.reload();
  await page.getByRole("button", { name: "Check company", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Start again", exact: true })).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "The company is still active." })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Company name", { exact: true })).toHaveValue("");
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await expect(page.getByLabel("Code", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), deletionKey)).toBeNull();
  expect(await count(page)).toBe(1);
  // The mock server's resend gate needs a minute before issuing a new code.
  await setHooks(page, { clockOffsetMs: 61_000, count: ["createTenantDeletionChallenge", "deleteTenant"] });
  const freshCode = await sendCode(page);
  await page.getByLabel("Code", { exact: true }).fill(freshCode);
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  await expect(page).toHaveURL(statusPath);
  await expect(page.getByRole("status")).toContainText("Company deletion is in progress");
});

test("a saved request can restart on the original company form after reload", async ({ page }) => {
  await openForm(page, { count: ["deleteTenant"], refuseNext: { deleteTenant: { status: 502, code: "UPSTREAM_UNAVAILABLE" } } });
  const code = await sendCode(page);
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("outcome is unknown");
  await page.reload();
  await expect(page.getByText("A deletion request is already saved for this company.")).toBeVisible();
  await page.getByRole("button", { name: "Check company", exact: true }).click();
  await page.getByRole("button", { name: "Start again", exact: true }).click();
  await expect(page.getByLabel("Company name", { exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Send code", exact: true })).toBeVisible();
  await expect(page.getByLabel("Company name", { exact: true })).toBeFocused();
  await expect(page.getByRole("link", { name: "Open company to check deletion", exact: true })).toHaveCount(0);
  expect(await count(page)).toBe(1);
});

test("restarting in another tab invalidates the first tab's frozen code and cannot resend it", async ({ page }) => {
  await openForm(page, { count: ["deleteTenant"], refuseNext: { deleteTenant: { status: 502, code: "UPSTREAM_UNAVAILABLE" } } });
  const code = await sendCode(page);
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  await expect(page.getByRole("button", { name: "Retry same request", exact: true })).toBeVisible();
  const recovery = await page.context().newPage();
  try {
    await recovery.goto(companyPath(COMPANY.northwind, "/company/delete"));
    await recovery.getByRole("button", { name: "Check company", exact: true }).click();
    await recovery.getByRole("button", { name: "Start again", exact: true }).click();
    await expect(recovery.getByLabel("Company name", { exact: true })).toBeFocused();
    await expect(page.getByRole("button", { name: "Reload company", exact: true })).toBeFocused();
    await expect(page.getByRole("button", { name: "Retry same request", exact: true })).toHaveCount(0);
    expect(await count(page)).toBe(1);
    const lifecycle = await page.evaluate(({ key, tenant }) => JSON.parse(localStorage.getItem(key)!).tenants.find((row: { id: string }) => row.id === tenant).lifecycle, { key: MOCK_SERVER_KEY, tenant: COMPANY.northwind });
    expect(lifecycle).toBe("ACTIVE");
  } finally { await recovery.close(); }
});
test("recovery and retry share one in-flight action during an ACTIVE check", async ({ page }) => {
  await openForm(page, { count: ["deleteTenant"], refuseNext: { deleteTenant: { status: 502, code: "UPSTREAM_UNAVAILABLE" } } });
  const code = await sendCode(page);
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  const retry = page.getByRole("button", { name: "Retry same request", exact: true });
  await expect(retry).toBeVisible();
  await setHooks(page, { count: ["deleteTenant"], delayMs: { getTenant: 1000 } });
  await page.getByRole("button", { name: "Check company", exact: true }).click();
  await expect(retry).toHaveAttribute("aria-disabled", "true");
  await retry.evaluate(button => (button as HTMLButtonElement).click());
  await expect(page.getByRole("button", { name: "Start again", exact: true })).toBeVisible();
  expect(await count(page)).toBe(0);
  await page.getByRole("button", { name: "Start again", exact: true }).click();
  await expect(page.getByLabel("Company name", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Code", { exact: true })).toHaveCount(0);
});

test("a conflict on a new deletion links to the companies, which show it being deleted", async ({ page }) => {
  await openForm(page, { count: ["deleteTenant"], refuseNext: { deleteTenant: { status: 409, code: "IDEMPOTENCY_CONFLICT" } } });
  const code = await sendCode(page);
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("This company may already be being deleted.");
  // The late first command, accepted on the server.
  await page.evaluate(({ key, companyId }) => {
    const state = JSON.parse(localStorage.getItem(key)!) as { tenants: Array<{ id: string; lifecycle: string }> };
    state.tenants.find(tenant => tenant.id === companyId)!.lifecycle = "DELETING";
    localStorage.setItem(key, JSON.stringify(state));
  }, { key: MOCK_SERVER_KEY, companyId: COMPANY.northwind });
  const companies = page.getByRole("link", { name: "Open your companies", exact: true });
  if ((page.viewportSize()?.width ?? 1920) <= 820) expect((await companies.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await companies.click();
  await expect(page.getByRole("link", { name: /^Northwind/ })).toContainText("Being deleted");
  expect(await count(page)).toBe(1);
});

test("a newly issued server code remains usable when the browser clock is eleven minutes ahead", async ({ page }) => {
  // Move only lifecycle/confirmation time; authentication keeps its real clock.
  await openForm(page, { clockOffsetMs: -660_000, count: ["deleteTenant"] });
  const code = await sendCode(page);
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Delete company", exact: true }).click();
  await expect(page).toHaveURL(statusPath);
  await expect(page.getByRole("status")).toContainText("Company deletion is in progress");
  expect(await count(page)).toBe(1);
});
