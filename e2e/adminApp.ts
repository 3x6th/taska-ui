import { expect, type Page } from "@playwright/test";

// Taska Admin's own dev server (TAS-526), three ports above the first — see
// playwright.config.ts. Mock-backed like the rest of the suite: any seeded
// email signs in with any password, and Mark is the seed's only GLOBAL_ADMIN.
const PORT = Number(process.env.TASKA_E2E_PORT) || 5183;

/** The app's address, at its own base: `taska.ozero.dev/admin/` on Pages. */
export const ADMIN = `http://localhost:${PORT + 3}/admin/`;

/** A console address — `/users`, `/data/auth/users?page=2` — under the hash the app routes by. */
export const adminUrl = (path: string) => `${ADMIN}#${path}`;

/**
 * Opens `path` signed out and signs in on the app's own form, which renders in
 * place of the address and leaves it as it is — so the page lands on `path`.
 */
export async function signInToAdmin(page: Page, email = "mark@example.com", path = "/") {
  await page.goto(adminUrl(path));
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.locator("form button[type=submit]").click();
}

/**
 * Mark into the console at its root, which redirects into Data and on into the
 * catalog's first table once the catalog has answered. The rail is drawn before
 * that, and a rail click in between can be undone by Data's redirect, so this
 * waits for the table's address.
 */
export async function openConsole(page: Page) {
  await signInToAdmin(page);
  await expect(page.getByRole("heading", { level: 1, name: "Data" })).toBeVisible();
  await expect(page).toHaveURL(/#\/data\/[^/]+\/[^/]+$/);
}
