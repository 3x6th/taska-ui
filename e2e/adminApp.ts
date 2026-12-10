import { expect, type Page } from "@playwright/test";

// Taska Admin's own dev server (TAS-526), three ports above the first — see
// playwright.config.ts. Mock-backed like the rest of the suite: any seeded
// email signs in with any password, and Mark is the seed's only GLOBAL_ADMIN.
// The server runs with the companies flag on, so the console signs in with a
// web session (TAS-510, DESIGN.md §5.8 R8): Mark's password is answered with
// the emailed code's step, and the code is read from the mock's stand-in
// inbox on this origin, `taska.mockMailbox.v1` — here and only here.
const PORT = Number(process.env.TASKA_E2E_PORT) || 5183;

/** The app's address, at its own base: `taska.ozero.dev/admin/` on Pages. */
export const ADMIN = `http://localhost:${PORT + 3}/admin/`;

/** A console address — `/users`, `/data/auth/users?page=2` — under the hash the app routes by. */
export const adminUrl = (path: string) => `${ADMIN}#${path}`;

/** The mock's stand-in inbox, on the console's origin. */
export const MAILBOX = "taska.mockMailbox.v1";

/** The latest sign-in code mailed to `email` (TAS-510), or `null` while none has come. */
export async function latestAdminCode(page: Page, email = "mark@example.com"): Promise<string | null> {
  return page.evaluate(
    ([key, to]) => {
      const box = JSON.parse(window.localStorage.getItem(key) ?? "[]") as Array<{ to?: string; kind?: string; code?: string }>;
      const mail = box.filter((entry) => entry.to === to && entry.kind === "ADMIN_LOGIN_CODE").at(-1);
      return mail?.code ?? null;
    },
    [MAILBOX, email] as const,
  );
}

/** Mark's password on the app's own form, as typed — the step the code follows. */
export async function enterAdminPassword(page: Page, email = "mark@example.com") {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.locator("form button[type=submit]").click();
}

/** The emailed code's step (§4.58): the latest code from the inbox, then Verify. */
export async function enterAdminCode(page: Page, email = "mark@example.com") {
  await expect(page.getByRole("heading", { name: "Enter your sign-in code" })).toBeVisible();
  const code = await latestAdminCode(page, email);
  expect(code).toMatch(/^[0-9]{8}$/);
  await page.getByLabel("Code").fill(code ?? "");
  await page.getByRole("button", { name: "Verify" }).click();
}

/**
 * Opens `path` signed out and signs in on the app's own form, which renders in
 * place of the address and leaves it as it is — so the page lands on `path`.
 * Mark — a GLOBAL_ADMIN — goes on through the emailed code; anyone else has
 * no code to give (D243) and the form leads straight on.
 */
export async function signInToAdmin(page: Page, email = "mark@example.com", path = "/") {
  await page.goto(adminUrl(path));
  await enterAdminPassword(page, email);
  if (email === "mark@example.com") await enterAdminCode(page, email);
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
