import { expect, test, type Page } from "@playwright/test";
import { adminUrl, enterAdminCode, enterAdminPassword } from "./adminApp";
import { B2B, COMPANY } from "./companiesFixtures";

// The console's old address in the product (TAS-526, its second PR): the
// console is Taska Admin now, and what an old link, bookmark or habit asks the
// product for — `/admin`, any section, row or filter under it — is replaced by
// the same place there, query and all. Taska Admin has its own sign-in and its
// own session, so the forward asks for neither: every case lands on the
// console's form, at the address the old one named, and signing in opens it.
//
// Four servers (playwright.config.ts): the product browser-routed on PORT, the
// Pages shape — hash-routed — on PORT+1, the companies build on PORT+2, and
// Taska Admin on PORT+3, which the product servers name with
// `VITE_TASKA_ADMIN_ORIGIN`. On Pages that variable is unset and the console is
// on the product's own origin, at `/admin/`.
//
// Mock-backed like every spec here: any seeded email signs in with any
// password, and Mark is the seed's only GLOBAL_ADMIN — on Taska Admin, with the
// code emailed to him as well (TAS-510, its server runs with the companies flag).

const PORT = Number(process.env.TASKA_E2E_PORT) || 5183;
const HASH_ROOT = `http://localhost:${PORT + 1}/`;

/** Signs in on Taska Admin's own form, which is drawn in place of the address and leaves it as it is. */
async function signInToTaskaAdmin(page: Page) {
  await expect(page.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeVisible();
  await enterAdminPassword(page);
  await enterAdminCode(page);
}

test("an old hash address opens the same table in Taska Admin, its filter kept", async ({ page }) => {
  const route = "/data/auth/users?filter=email%3Acontains%3Aanna";
  await page.goto(`${HASH_ROOT}#/admin${route}`);

  await expect(page).toHaveURL(adminUrl(route));
  await signInToTaskaAdmin(page);
  await expect(page.getByRole("heading", { name: "auth.users" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove filter on email" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "anna@example.com" })).toBeVisible();
  await expect(page).toHaveURL(adminUrl(route));
});

test("the old area's own address opens Taska Admin's root, which goes on into Data", async ({ page }) => {
  await page.goto(`${HASH_ROOT}#/admin`);

  await expect(page).toHaveURL(adminUrl("/"));
  await signInToTaskaAdmin(page);
  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/#\/data\/[^/]+\/[^/]+$/);
});

test("an old address typed into a running tab is forwarded too, not only one loaded", async ({ page }) => {
  // On Pages a new hash in the same tab is no page load — the product's router
  // hears it, so the forward is a route, not something done before React starts.
  await page.goto(`${HASH_ROOT}#/login`);
  await expect(page.getByLabel("Email")).toBeVisible();
  await page.evaluate(() => {
    window.location.hash = "#/admin/events/outbox/auth?filter=status%3Aequals%3AFAILED";
  });

  await expect(page).toHaveURL(adminUrl("/events/outbox/auth?filter=status%3Aequals%3AFAILED"));
  await signInToTaskaAdmin(page);
  await expect(page.getByRole("heading", { level: 1, name: "Events" })).toBeVisible();
  await expect(page.locator(".admin-table tbody tr")).toHaveCount(1);
});

test("the product's browser-routed address forwards the same way", async ({ page }) => {
  await page.goto("/admin/users?page=1");

  await expect(page).toHaveURL(adminUrl("/users?page=1"));
  await signInToTaskaAdmin(page);
  await expect(page.getByRole("heading", { level: 1, name: "Users" })).toBeVisible();
});

test("a global admin signed in to the product has no Administration in the menu, and /admin asks Taska Admin's own sign-in", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("mark@example.com");
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.locator("form button[type=submit]").click();
  await expect(page).toHaveURL(/\/projects$/);

  await page.getByRole("button", { name: "Open profile for Mark Lee" }).click();
  const menu = page.getByRole("dialog", { name: "Current user profile" });
  await expect(menu.getByRole("link", { name: "Settings" })).toBeVisible();
  // Absent from the markup, not hidden: the console left the product.
  await expect(page.getByText("Administration")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // The product's session is not Taska Admin's (DESIGN.md §5.8 R7): the
  // console asks for its own sign-in, at the address asked for.
  await page.goto("/admin/audit");
  await expect(page).toHaveURL(adminUrl("/audit"));
  await signInToTaskaAdmin(page);
  await expect(page.getByRole("heading", { level: 1, name: "Audit" })).toBeVisible();
});

test.describe("in the companies build", () => {
  test("an old address outside every company forwards, its query kept", async ({ page }) => {
    await page.goto(`${B2B}/admin/audit?page=2`);

    await expect(page).toHaveURL(adminUrl("/audit?page=2"));
    await signInToTaskaAdmin(page);
    await expect(page.getByRole("heading", { level: 1, name: "Audit" })).toBeVisible();
  });

  test("an old address under a company's prefix leaves the company and forwards", async ({ page }) => {
    // `/admin` is one of the routes outside every company (§5.1): under the
    // prefix it is first moved out, as `/login` is, and then forwarded.
    await page.goto(`${B2B}/c/${COMPANY.northwind}/admin/data/auth/users`);

    await expect(page).toHaveURL(adminUrl("/data/auth/users"));
    await signInToTaskaAdmin(page);
    await expect(page.getByRole("heading", { name: "auth.users" })).toBeVisible();
  });
});
