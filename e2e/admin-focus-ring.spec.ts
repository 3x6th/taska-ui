import { expect, test } from "@playwright/test";
import { adminUrl, openConsole, signInToAdmin } from "./adminApp";
import { expectFocusBack, firstIn, lastIn, pressOpen, walkBoth, type Theme } from "./focusRing";

/**
 * Taska Admin's console under the product's one focus ring (DESIGN.md §4.1, §7;
 * TAS-299), on the app's own server (TAS-526, e2e/adminApp.ts). These walks
 * lived in `focus-ring.spec.ts` while the console was the product's `/admin`;
 * the judge is the same (`e2e/focusRing.ts`), and so are the width and the two
 * themes — the theme key is one for both apps (§5.8 R7). Each page is walked
 * whole, so Taska Admin's own bar is walked with every section.
 *
 * Mock-backed: any seeded email signs in with any password, and Mark is the
 * seed's only GLOBAL_ADMIN. Laptop only, the ruling's 1440.
 */

for (const theme of ["light", "dark"] as Theme[]) {
  test.describe(`Taska Admin's focus ring, ${theme}`, () => {
    test.beforeEach(async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "laptop", "the ruling's 1440; the ring does not depend on the viewport");
      await page.addInitScript((value) => window.localStorage.setItem("taska.theme", value), theme);
    });

    test("Data, Events, Outbox and Audit", async ({ page }) => {
      // In at Data, and the walk ends there: every `goto` below is a move.
      await openConsole(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      for (const [name, path] of [
        ["Events", "/events"],
        ["Outbox", "/events/outbox/auth"],
        ["Audit", "/audit"],
        ["Data", "/data/auth/users"],
      ] as const) {
        await page.goto(adminUrl(path));
        await expect(page.getByRole("heading", { level: 1, name: new RegExp(name === "Outbox" ? "Events" : name) })).toBeVisible();
        // Every read of the section answered, so the walk meets what stays.
        await expect(page.locator(".area-section")).not.toContainText(/Loading|Reading/);
        await walkBoth(page, `Taska Admin, ${name}`);
      }
    });

    test("Users and its dialogs", async ({ page }) => {
      await signInToAdmin(page, "mark@example.com", "/users");
      await expect(page.getByRole("button", { name: "Invite user" })).toBeVisible();
      await walkBoth(page, "Taska Admin, Users");

      for (const [name, trigger] of [
        ["Invite", page.getByRole("button", { name: "Invite user" })],
        ["Resend", page.getByRole("button", { name: "Resend invite to Leo Fischer" })],
        ["Block", page.getByRole("button", { name: "Block Anna Ivanova" })],
        ["Unblock", page.getByRole("button", { name: /^Unblock / }).first()],
        ["Reset lockout", page.getByRole("button", { name: /^Reset lockout for / }).first()],
      ] as const) {
        await pressOpen(page, trigger);
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await walkBoth(page, `${name} dialog`, {
          scope: ".modal",
          first: () => firstIn(page, ".modal"),
          last: () => lastIn(page, ".modal"),
          trapped: true,
        });
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await expectFocusBack(page, trigger, { ring: true });
      }
    });
  });
}
