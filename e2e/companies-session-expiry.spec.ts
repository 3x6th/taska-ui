import { expect, test, type Page } from "@playwright/test";
import { B2B, COMPANY, MOCK_SERVER_KEY, PROJECT, companyPath, inCompany } from "./companiesFixtures";

/*
 * UI-01, the companies build: a company address opened on a session the
 * server has ended. The company read is refused 401, its renewal is refused,
 * the account's rotation is refused — and the reader lands on the sign-in,
 * told the session expired, then back on the same address, company and all.
 *
 * The mock has no hook for "the server ended this account's sessions", so the
 * spec does to the mock server's record (`MOCK_SERVER_KEY`) what a password
 * reset does: marks every session revoked. The same move, over the same mock,
 * is pinned at unit level in src/api/mock/MockTenantServer.sessionExpiry.test.ts.
 * Today's build has no such spec: its mock never ends a session
 * (`MockTaskaApi.onSessionExpired`), so its expiry is pinned against a fake in
 * src/screens/App.test.tsx.
 */

const endEverySessionOnTheServer = (page: Page) =>
  page.evaluate((key) => {
    const state = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { sessions?: Array<{ revokedAt?: number }> };
    for (const session of state.sessions ?? []) session.revokedAt ??= Date.now();
    window.localStorage.setItem(key, JSON.stringify(state));
  }, MOCK_SERVER_KEY);

test("a company address opened on a session the server ended asks for a sign-in, says the session expired, and returns there", async ({ page }) => {
  const board = companyPath(COMPANY.globex, `/projects/${PROJECT.ops}/board`);
  await inCompany(page, "Globex", COMPANY.globex);

  await endEverySessionOnTheServer(page);
  await page.goto(board);

  await expect(page).toHaveURL(`${B2B}/login`);
  await expect(page.getByText("Your session expired. Sign in to continue.")).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem("taska.webSession"))).toBeNull();

  await page.getByLabel("Email").fill("anna@example.com");
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.locator("form button[type=submit]").click();

  await expect(page).toHaveURL(board);
});
