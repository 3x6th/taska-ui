import { expect, test, type Locator, type Page } from "@playwright/test";
import { B2B, COMPANY, companyPath, inCompany } from "./companiesFixtures";
import { expectFocusBack, firstIn, inspect, lastIn, pressOpen, tabTo, walkBoth, type Theme } from "./focusRing";

/**
 * One focus ring for the whole product (DESIGN.md §4.1, §7; TAS-299).
 *
 * A Tab walk and a Shift+Tab walk over every screen the product has, in both
 * themes, at 1440, judged by the walk in `e2e/focusRing.ts` — which Taska
 * Admin's console is walked by too, in its own spec (`admin-focus-ring.spec.ts`,
 * TAS-526).
 *
 * Mock-backed like every spec here (playwright.config.ts): any seeded user signs
 * in with any password. Anna is the ADMIN of Taska Platform and Tom its VIEWER.
 * Run on the laptop project only: the viewport is the ruling's 1440, and the
 * rule under test does not depend on it.
 */

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.locator("form button[type=submit]").click();
  await expect(page).toHaveURL(/\/projects$/);
  // The cards, not their skeletons: a walk over a loading page measures less.
  await expect(page.locator(".project-card", { hasText: "Taska Platform" })).toBeVisible();
}

async function openBoard(page: Page) {
  await page.locator(".project-card", { hasText: "Taska Platform" }).click();
  await expect(page).toHaveURL(/\/projects\/[^/]+\/board$/);
  // Real cards, not `.skeleton-card`s, and the project's context answered —
  // the label picker is enabled once it has — so the walk meets the board as
  // it stays, with every control the role is given.
  await expect(page.locator("button.issue-card").first()).toBeVisible();
  await expect(page.locator(".filterbar").getByRole("combobox", { name: "Label" })).toBeEnabled();
}

async function openPanel(page: Page, issueKey: string): Promise<Locator> {
  await page.locator(".issue-card", { hasText: issueKey }).click();
  const panel = page.getByRole("dialog", { name: `${issueKey} issue` });
  await expect(panel).toBeVisible();
  // The issue has answered: the panel carries the key's name while it loads
  // too (TAS-380), and a walk over the skeleton would measure less.
  await expect(panel).not.toHaveAttribute("aria-busy", "true");
  // Every section's read has landed, so the walk meets the panel as it stays.
  await expect(panel.getByText("Loading comments")).toHaveCount(0);
  return panel;
}

for (const theme of ["light", "dark"] as Theme[]) {
  test.describe(`the focus ring, ${theme}`, () => {
    test.beforeEach(async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "laptop", "the ruling's 1440; the ring does not depend on the viewport");
      await page.addInitScript((value) => window.localStorage.setItem("taska.theme", value), theme);
    });

    test("sign in, create account and accept invite", async ({ page }) => {
      // The mock's methods are open by default (TAS-426): Sign in carries the
      // three provider buttons, and `/login`'s second tab is Create account.
      await page.goto("/login");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.getByRole("link", { name: "Continue with Apple" })).toBeVisible();
      await walkBoth(page, "/login, Sign in");
      await page.getByRole("tab", { name: "Create account" }).click();
      await walkBoth(page, "/login, Create account");
      await page.goto("/invite");
      await walkBoth(page, "/invite, Accept invite");
    });

    test("projects, the New project dialog, the profile menu, notifications and the global search", async ({ page }) => {
      await signIn(page, "anna@example.com");
      await walkBoth(page, "/projects");

      // The first field takes focus, as in every form dialog; `Modal`'s own
      // fallback to Close is for content with nothing to fill in.
      const newProject = page.getByRole("button", { name: "New project" });
      await pressOpen(page, newProject);
      const created = page.getByRole("dialog", { name: "New project" });
      await expect(created).toBeVisible();
      const key = created.getByRole("textbox", { name: "Key", exact: true });
      const name = created.getByRole("textbox", { name: "Name", exact: true });
      const create = created.getByRole("button", { name: "Create project" });
      await expect(key).toBeFocused();
      // Both open empty, so what is typed is the key. Pre-filled with "API",
      // the caret landed after it and "WEB" became "APIWEB" (art-director's N1
      // on PR #93). Create waits for two characters in each; the dialog is
      // cancelled below, so the seed's own WEB project never collides.
      await expect(key).toHaveValue("");
      await expect(name).toHaveValue("");
      await expect(create).toBeDisabled();
      await page.keyboard.type("WEB");
      await expect(key).toHaveValue("WEB");
      await expect(create).toBeDisabled();
      await page.keyboard.press("Tab");
      await expect(name).toBeFocused();
      await page.keyboard.type("W");
      await expect(create).toBeDisabled();
      await page.keyboard.type("eb client");
      await expect(create).toBeEnabled();
      // Filled, so Create is a stop of the walk as it was before the fields
      // opened empty.
      await walkBoth(page, "New project dialog", {
        scope: ".modal",
        first: () => firstIn(page, ".modal"),
        last: () => lastIn(page, ".modal"),
        trapped: true,
      });

      // Closed from the keyboard, by Cancel and by Close: focus back on "New
      // project", drawn. (Esc does not close this dialog — §7's open item.)
      for (const way of ["Cancel", "Close"]) {
        if (!(await created.isVisible())) {
          await page.keyboard.press("Enter");
          await expect(created.getByRole("textbox", { name: "Key" })).toBeFocused();
        }
        await tabTo(page, created.getByRole("button", { name: way, exact: true }));
        await page.keyboard.press("Enter");
        await expect(created).toBeHidden();
        await expectFocusBack(page, newProject, { ring: true });
      }

      await pressOpen(page, page.locator(".user-profile-trigger"));
      await expect(page.locator(".user-profile-popover")).toBeVisible();
      await walkBoth(page, "profile menu", {
        scope: ".user-profile-popover",
        first: () => firstIn(page, ".user-profile-popover"),
        last: () => lastIn(page, ".user-profile-popover"),
      });
      await page.keyboard.press("Escape");

      await pressOpen(page, page.getByRole("button", { name: /^Notifications/ }));
      await expect(page.locator(".notifications-popover")).toBeVisible();
      await walkBoth(page, "notifications", {
        scope: ".notifications-popover",
        first: () => firstIn(page, ".notifications-popover"),
        last: () => lastIn(page, ".notifications-popover"),
      });
      await page.keyboard.press("Escape");

      const search = page.getByRole("combobox", { name: "Search issues in every project" });
      await search.focus();
      await page.keyboard.type("gateway");
      await expect(page.getByRole("listbox", { name: "Issue search results" })).toBeVisible();
      await walkBoth(page, "global search", {
        scope: ".topbar .search-box",
        first: () => search,
        last: () => search,
        max: 8,
      });
    });

    test("the board as an ADMIN, and its dialogs", async ({ page }) => {
      await signIn(page, "anna@example.com");
      await openBoard(page);
      await walkBoth(page, "board, ADMIN");

      // Each closed the way the keyboard closes it, and focus back on its
      // trigger with the ring (§7): Cancel where there is one, Esc where the
      // dialog takes it (Members), Close for Labels, which has neither.
      for (const [name, trigger, way] of [
        ["New issue", page.locator(".board-new"), "Cancel"],
        ["Manage labels", page.getByRole("button", { name: "Manage labels" }), "Close"],
        ["Members", page.getByRole("button", { name: "Members", exact: true }), "Escape"],
        ["Edit project", page.getByRole("button", { name: "Edit project" }), "Cancel"],
        ["Workflows", page.getByRole("button", { name: "Workflows" }), "Escape"],
      ] as const) {
        await pressOpen(page, trigger);
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        // Its reads answered, so the walk meets every row the dialog will hold.
        await expect(dialog).not.toContainText(/Loading/);
        if (name === "Members") await expect(dialog.getByRole("button", { name: /^Remove / }).first()).toBeVisible();
        await walkBoth(page, `${name} dialog`, {
          scope: ".modal",
          first: () => firstIn(page, ".modal"),
          last: () => lastIn(page, ".modal"),
          trapped: true,
        });
        if (way !== "Escape") await tabTo(page, dialog.getByRole("button", { name: way, exact: true }));
        await page.keyboard.press(way === "Escape" ? "Escape" : "Enter");
        await expect(dialog).toBeHidden();
        await expectFocusBack(page, trigger, { ring: true });
      }

      // A pointer close hands focus back too, without drawing it.
      const labels = page.getByRole("button", { name: "Manage labels" });
      await pressOpen(page, labels);
      await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await expectFocusBack(page, labels, { ring: false });
    });

    test("the board as a VIEWER", async ({ page }) => {
      await signIn(page, "tom@example.com");
      await openBoard(page);
      await walkBoth(page, "board, VIEWER");

      // Workflows with nothing to write in it: the body is the stop that
      // scrolls it, ringed inside the edge the modal clips at (§4.28, §7
      // exception 1), and each card's diagram is one stop more after it.
      const workflows = page.getByRole("button", { name: "Workflows" });
      await pressOpen(page, workflows);
      const dialog = page.getByRole("dialog", { name: "Workflows" });
      await expect(dialog.getByRole("heading", { level: 3, name: "Default workflow" })).toBeVisible();
      await walkBoth(page, "Workflows dialog, VIEWER", {
        scope: ".modal",
        first: () => firstIn(page, ".modal"),
        last: () => lastIn(page, ".modal"),
        trapped: true,
      });

      // The diagram's stop, named rather than only walked over (art-director,
      // §4.28): Close → body → its first node, ringed on the accent tint the
      // node takes under keyboard focus, and not cut by the body scrolling it.
      await dialog.getByRole("button", { name: "Close", exact: true }).focus();
      await page.keyboard.press("Tab");
      await expect(dialog.getByRole("region", { name: "Workflows" })).toBeFocused();
      await page.keyboard.press("Tab");
      const node = dialog.getByRole("group", { name: "Diagram of Default workflow" }).getByRole("button", { name: "To Do" });
      await expect(node).toBeFocused();
      await expect(node).toHaveClass(/is-active/);
      const stop = await inspect(page, ".modal");
      expect(stop?.focusVisible, stop?.label).toBe(true);
      expect(stop?.problem ?? null, stop?.label).toBeNull();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expectFocusBack(page, workflows, { ring: true });
    });

    test("the issue panel as an ADMIN, with Share open and with the delete question open", async ({ page }) => {
      await signIn(page, "anna@example.com");
      await openBoard(page);
      await openPanel(page, "TAS-101");
      await walkBoth(page, "issue panel, ADMIN", {
        scope: ".issue-panel",
        first: () => firstIn(page, ".issue-panel"),
        last: () => lastIn(page, ".issue-panel"),
      });

      const share = page.getByRole("button", { name: "Share issue TAS-101" });
      const openShare = async () => {
        await pressOpen(page, share);
        await expect(page.locator(".issue-share-popover")).toBeVisible();
      };
      await openShare();
      await walkBoth(page, "Share popover", {
        scope: ".issue-share-popover",
        first: () => firstIn(page, ".issue-share-popover"),
        last: () => lastIn(page, ".issue-share-popover"),
        // Tab past its last control closes it (§4.23).
        reopen: async () => {
          if (!(await page.locator(".issue-share-popover").isVisible())) await openShare();
        },
      });
      if (await page.locator(".issue-share-popover").isVisible()) await page.keyboard.press("Escape");

      await pressOpen(page, page.getByRole("button", { name: "Delete issue TAS-101" }));
      await expect(page.locator(".issue-delete-zone")).toBeVisible();
      await walkBoth(page, "delete question", {
        scope: ".issue-delete-zone",
        first: () => firstIn(page, ".issue-delete-zone"),
        last: () => lastIn(page, ".issue-delete-zone"),
      });
    });

    test("the issue panel as a centred window", async ({ page }) => {
      // Settings → Appearance → Issue details (TAS-380): the window clips to
      // its radius, so every ring inside it is measured against that clip.
      await page.addInitScript(() => window.localStorage.setItem("taska.issueDetails", "centered"));
      await signIn(page, "anna@example.com");
      await openBoard(page);
      await openPanel(page, "TAS-101");
      await expect(page.locator(".issue-panel")).toHaveCSS("overflow", "hidden");
      await walkBoth(page, "issue panel, centred window", {
        scope: ".issue-panel",
        first: () => firstIn(page, ".issue-panel"),
        last: () => lastIn(page, ".issue-panel"),
      });
    });

    test("the issue panel as a VIEWER", async ({ page }) => {
      await signIn(page, "tom@example.com");
      await openBoard(page);
      await openPanel(page, "TAS-101");
      await walkBoth(page, "issue panel, VIEWER", {
        scope: ".issue-panel",
        first: () => firstIn(page, ".issue-panel"),
        last: () => lastIn(page, ".issue-panel"),
      });
    });

    test("settings: My profile and Appearance", async ({ page }) => {
      await signIn(page, "anna@example.com");
      await page.goto("/settings/profile");
      // The profile answered, so the walk meets the photo controls.
      await expect(page.getByRole("button", { name: "Upload a photo" })).toBeVisible();
      await walkBoth(page, "/settings, My profile");

      await page.goto("/settings/appearance");
      await expect(page.getByRole("group", { name: "Theme" })).toBeVisible();
      await walkBoth(page, "/settings, Appearance");
    });

    test("settings: Access tokens, its question and its dialog", async ({ page }) => {
      await signIn(page, "anna@example.com");
      await page.goto("/settings/tokens");
      // The list answered, so the walk meets the rows' Revoke and the snippets.
      const revoke = page.getByRole("button", { name: "Revoke Weekly report script" });
      await expect(revoke).toBeVisible();
      await walkBoth(page, "/settings, Access tokens");

      // The inline question, opened from the keyboard: its Cancel and answer.
      await pressOpen(page, revoke);
      await expect(page.getByRole("button", { name: "Revoke token" })).toBeVisible();
      await walkBoth(page, "/settings, Access tokens with a question open");
      await page.getByRole("button", { name: "Cancel" }).click();

      const create = page.getByRole("button", { name: "Create token" });
      await pressOpen(page, create);
      const dialog = page.getByRole("dialog", { name: "New access token" });
      await expect(dialog).toBeVisible();
      await walkBoth(page, "New access token dialog", {
        scope: ".modal",
        first: () => firstIn(page, ".modal"),
        last: () => lastIn(page, ".modal"),
        trapped: true,
      });

      // The token's one showing: its field, Copy, the agent choice and Done.
      await dialog.getByLabel("Name").fill("Focus walk");
      await dialog.getByLabel("Name").press("Enter");
      await expect(page.getByRole("dialog", { name: "Token created" })).toBeVisible();
      await walkBoth(page, "Token created dialog", {
        scope: ".modal",
        first: () => firstIn(page, ".modal"),
        last: () => lastIn(page, ".modal"),
        trapped: true,
      });
      // Nothing copied, so Esc holds the value (§4.11); Done, from the
      // keyboard, is the way out.
      const shown = page.getByRole("dialog", { name: "Token created" });
      await page.keyboard.press("Escape");
      await expect(shown).toBeVisible();
      await tabTo(page, shown.getByRole("button", { name: "Done" }));
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expectFocusBack(page, create, { ring: true });
    });

    test("the companies build: the sign-in card's reset pages and Settings › Account (TAS-527)", async ({ page }) => {
      await page.goto(`${B2B}/login`);
      await expect(page.getByRole("link", { name: "Forgot your password?" })).toBeVisible();
      await walkBoth(page, "B2B /login, Sign in with the reset link");

      await page.getByRole("link", { name: "Forgot your password?" }).click();
      await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
      await walkBoth(page, "/forgot-password");
      await page.getByLabel("Email").fill("anna@example.com");
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
      await walkBoth(page, "/forgot-password, Check your email");

      const link = await page.evaluate(() => {
        const box = JSON.parse(window.localStorage.getItem("taska.mockMailbox.v1") ?? "[]") as Array<{ link?: string }>;
        return box.at(-1)?.link ?? "";
      });
      await page.goto(link);
      await expect(page.getByLabel("New password")).toBeVisible();
      await walkBoth(page, "/reset-password with a link");
      await page.reload();
      await expect(page.getByRole("link", { name: "Request a new link" })).toBeVisible();
      await walkBoth(page, "/reset-password without a link");

      await inCompany(page, "Northwind", COMPANY.northwind);
      await page.goto(companyPath(COMPANY.northwind, "/settings/account"));
      await expect(page.locator(".settings-account-email")).toBeVisible();
      await walkBoth(page, "Settings › Account");
      await pressOpen(page, page.getByRole("button", { name: "Change email" }));
      await expect(page.getByLabel("New email")).toBeFocused();
      await walkBoth(page, "Settings › Account, Change email");
      await page.getByLabel("New email").fill("anna.new@example.com");
      await page.getByLabel("Current password", { exact: true }).fill("anything");
      await page.getByLabel("Current password", { exact: true }).press("Enter");
      await expect(page.getByLabel("Code")).toBeFocused();
      await walkBoth(page, "Settings › Account, the code step");
      await page.keyboard.press("Escape");
      await expectFocusBack(page, page.getByRole("button", { name: "Change email" }), { ring: true });
      await pressOpen(page, page.getByRole("button", { name: "Change password" }));
      await expect(page.getByLabel("Current password", { exact: true })).toBeFocused();
      await walkBoth(page, "Settings › Account, Change password");
    });

    test("a key that resolves to nothing, and a page that is not there", async ({ page }) => {
      await signIn(page, "anna@example.com");
      await page.goto("/browse/NOPE-1");
      await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
      await walkBoth(page, "/browse, a key nobody has");

      await page.goto("/definitely/not/a/page");
      await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
      await walkBoth(page, "Not found");
    });
  });
}
