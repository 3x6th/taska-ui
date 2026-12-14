import { expect, test, type Locator, type Page } from "@playwright/test";
import { COMPANY, MOCK_SERVER_KEY, companyPath, inCompany, openCompanyZone, setHooks } from "./companiesFixtures";

/*
 * A project's permanent deletion in the companies build (TAS-531, DESIGN.md
 * §4.53) against the third e2e server's mock: from Edit project on
 * `/projects`, from the board, and from an archived board's own door; the
 * deletion line, its end, the company's usage after it; a deletion that
 * outlives the window and «Check again»; manual review; a lost 202 sent again
 * with the same key; a key the server did not take; nothing for a member; and
 * nothing at all in today's build.
 *
 * The mock's store lives in the page (as archive-project.spec.ts says), and
 * the tab's record of its deletions is in memory: every step after a deletion
 * stays in the app. How the mock's deletion moves is its `projectDeletion`
 * hook — `steps` reads of the operation, or `outcome` — set before it starts.
 */

const WEB = "58e93598-ea1a-460d-9d72-f1f201c310e2";
const NW = COMPANY.northwind;
const DELETING_WEB = "WEB is being deleted. It’s already hidden from everyone, and it still counts in Northwind’s usage until the deletion is done.";
const UNCONFIRMED = "Taska couldn’t confirm that the deletion started. Press Delete project again to check — it won’t start a second one.";

const projectCard = (page: Page, name: string) => page.locator(".project-card", { hasText: name });
const deletionLine = (page: Page) => page.locator(".projects-deletion-line");
const storedDeletions = (page: Page) =>
  page.evaluate((key) => (JSON.parse(window.localStorage.getItem(key) ?? "{}").projectDeletions ?? []) as Array<{ projectId: string; phase: string }>, MOCK_SERVER_KEY);
const storedHooks = (page: Page) => page.evaluate(() => JSON.parse(window.localStorage.getItem("taska.mockTenantHooks") ?? "{}") as Record<string, unknown>);

/** Opens Edit project from a card on `/projects` and moves it to the step through the zone's second row. */
async function openStepFromCard(page: Page, name: string, key: string): Promise<Locator> {
  await page.getByRole("button", { name: `Edit ${name}` }).click();
  const edit = page.getByRole("dialog", { name: "Edit project" });
  await expect(edit.getByText(`Deleting removes ${key} and all its issues permanently.`)).toBeVisible();
  await edit.getByRole("button", { name: "Delete project" }).click();
  const step = page.getByRole("dialog", { name: "Delete project" });
  await expect(step.getByRole("heading", { name: "Delete project" })).toBeFocused();
  return step;
}

const answer = (step: Locator) => step.getByRole("button", { name: "Delete project" });

test("from Edit project on /projects: the step, the line with focus, then the end — the card gone, the heading focused, Plan's projects one fewer", async ({ page }) => {
  await inCompany(page, "Northwind", NW);
  await setHooks(page, { projectDeletion: { steps: 3 } });

  // The usage before, read in the app.
  await openCompanyZone(page, NW);
  await page.getByRole("navigation", { name: "Company" }).getByRole("link", { name: "Plan" }).click();
  const projectsFact = page.locator(".company-plan dl > div").filter({ has: page.locator("dt", { hasText: /^Projects$/ }) }).locator("dd");
  await expect(projectsFact).toHaveText(/^3 used/);
  await page.getByRole("navigation", { name: "Company" }).getByRole("link", { name: "Back to projects" }).click();
  await expect(page).toHaveURL(companyPath(NW));
  await expect(projectCard(page, "Web App")).toBeVisible();

  await page.getByRole("button", { name: "Edit Web App" }).click();
  const edit = page.getByRole("dialog", { name: "Edit project" });
  // N1, and the second row of the zone.
  await expect(edit.getByText("Archiving hides WEB from Projects and makes its board read-only. It still counts in Northwind’s usage.")).toBeVisible();
  await expect(edit.getByRole("region", { name: "Archive or delete project" })).toBeVisible();
  await edit.getByRole("button", { name: "Delete project" }).click();

  const step = page.getByRole("dialog", { name: "Delete project" });
  await expect(step.getByRole("heading", { name: "Delete project" })).toBeFocused();
  const consequence = step.getByText(/^WEB and everything in it will be deleted for everyone/);
  await expect(consequence).toBeVisible();
  // The count is held to its noun by a no-break space (text matching folds it into a space, so read it raw).
  expect(await consequence.textContent()).toMatch(/: \d+\u00A0issues?, /);
  await expect(step.getByText(/^This can’t be undone\. There’s no trash/)).toBeVisible();
  const field = step.getByLabel("Type WEB to confirm");
  await expect(answer(step)).toHaveAttribute("aria-disabled", "true");
  // Unavailable, not disabled — still a Tab stop: a press says what to type and puts focus in the field.
  await answer(step).focus();
  await page.keyboard.press("Enter");
  await expect(step.getByText("Type WEB exactly as shown, with the same capitals.")).toBeVisible();
  await expect(field).toBeFocused();
  await field.fill(" WEB ");
  await expect(answer(step)).not.toHaveAttribute("aria-disabled");
  await answer(step).click();

  await expect(step).toBeHidden();
  await expect(deletionLine(page)).toHaveText(DELETING_WEB);
  await expect(deletionLine(page)).toBeFocused();
  await expect(projectCard(page, "Web App")).toHaveCount(0);

  // The end: the line goes, the page says so, focus on the heading it was in.
  await expect(deletionLine(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole("status").filter({ hasText: "WEB was deleted." })).toHaveText("WEB was deleted.");
  await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeFocused();
  expect(await storedDeletions(page)).toMatchObject([{ projectId: WEB, phase: "DELETED" }]);

  await openCompanyZone(page, NW);
  await page.getByRole("navigation", { name: "Company" }).getByRole("link", { name: "Plan" }).click();
  await expect(projectsFact).toHaveText(/^2 used/);
});

test("from the board: Edit project's step, and the 202 lands on /projects with focus on the line", async ({ page }) => {
  await inCompany(page, "Northwind", NW);
  await setHooks(page, { projectDeletion: { steps: 100, stepMs: 3_600_000 } });
  await projectCard(page, "Web App").click();
  await expect(page).toHaveURL(companyPath(NW, `/projects/${WEB}/board`));

  await page.getByRole("button", { name: "Edit project" }).click();
  const edit = page.getByRole("dialog", { name: "Edit project" });
  const trigger = edit.getByRole("button", { name: "Delete project" });
  await trigger.click();
  const step = page.getByRole("dialog", { name: "Delete project" });
  await expect(step.getByRole("heading", { name: "Delete project" })).toBeFocused();
  // Esc is the step's: back to Edit project, focus on its trigger.
  await page.keyboard.press("Escape");
  await expect(edit).toBeVisible();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await step.getByLabel("Type WEB to confirm").fill("WEB");
  await step.getByLabel("Type WEB to confirm").press("Enter");

  await expect(page).toHaveURL(companyPath(NW));
  await expect(deletionLine(page)).toHaveText(DELETING_WEB);
  await expect(deletionLine(page)).toBeFocused();
  await expect(projectCard(page, "Web App")).toHaveCount(0);
});

test("an archived board's own door: Delete project opens on the step, Esc closes it, and the 202 leaves for /projects", async ({ page }) => {
  await inCompany(page, "Northwind", NW);
  await setHooks(page, { projectDeletion: { steps: 100, stepMs: 3_600_000 } });
  await projectCard(page, "Mobile").click();
  await page.getByRole("button", { name: "Edit project" }).click();
  const edit = page.getByRole("dialog", { name: "Edit project" });
  await edit.getByRole("button", { name: "Archive project" }).click();
  await edit.getByRole("button", { name: /^Archive MOB$/ }).click();
  await expect(edit).toBeHidden();
  await expect(page.locator(".board-archive-line")).toBeFocused();

  const door = page.locator(".board-archive-row").getByRole("button", { name: "Delete project" });
  await expect(door).toBeVisible();
  await door.click();
  const step = page.getByRole("dialog", { name: "Delete project" });
  const field = step.getByLabel("Type MOB to confirm");
  // The step's title first, as Edit project's door (R2b, R3, R8): the warning is read before the field.
  await expect(step.getByRole("heading", { name: "Delete project" })).toBeFocused();
  // Then Tab: ✕ → field → Cancel → Delete project.
  await page.keyboard.press("Tab");
  await expect(step.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(field).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(step.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(answer(step)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(step).toBeHidden();
  await expect(door).toBeFocused();

  await door.click();
  // The version the archive moved is the one sent (api-contract-guard B5): no 412 here.
  await field.fill("MOB");
  await answer(step).click();
  await expect(page).toHaveURL(companyPath(NW));
  await expect(deletionLine(page)).toHaveText(/^MOB is being deleted\./);
  await expect(deletionLine(page)).toBeFocused();
});

test("a deletion that outlives the window: «Check again» reads once, and one still running is followed again with focus on its line", async ({ page }) => {
  await page.clock.install();
  await inCompany(page, "Northwind", NW);
  await setHooks(page, { projectDeletion: { outcome: "STALL", retrying: true } });
  const step = await openStepFromCard(page, "Web App", "WEB");
  await step.getByLabel("Type WEB to confirm").fill("WEB");
  await answer(step).click();
  await expect(deletionLine(page)).toHaveText(DELETING_WEB);

  const check = page.getByRole("button", { name: "Check again" });
  await expect(check).toHaveCount(0);
  await page.clock.fastForward("05:01");
  await page.clock.runFor(11_000);
  await expect(check).toBeVisible();
  // A retry of a dependency is not said: the line is as it was.
  await expect(deletionLine(page)).toHaveText(DELETING_WEB);

  await check.click();
  await expect(check).toHaveCount(0);
  await expect(deletionLine(page)).toBeFocused();
});

test("MANUAL_REVIEW: the line says Taska checks it, the operation's id to copy, the page's status said once", async ({ page }) => {
  await inCompany(page, "Northwind", NW);
  await setHooks(page, { projectDeletion: { steps: 1, outcome: "MANUAL_REVIEW" } });
  const step = await openStepFromCard(page, "Web App", "WEB");
  await step.getByLabel("Type WEB to confirm").fill("WEB");
  await answer(step).click();

  await expect(deletionLine(page)).toHaveText(
    "WEB is being deleted. Taska needs to check this deletion before it can finish. Until then it stays hidden and still counts in Northwind’s usage.",
  );
  await expect(page.getByRole("status").filter({ hasText: "Taska needs to check" })).toHaveText("Taska needs to check the deletion of WEB before it can finish.");
  await expect(page.locator(".projects-deletion-detail")).toContainText("MANUAL_REVIEW · operation");
  await expect(page.locator(".projects-deletion-detail").getByRole("button", { name: /^Copy operation id / })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check again" })).toHaveCount(0);
});

test("a lost 202: the step says it could not confirm, and the next press sends the same key — one deletion", async ({ page }) => {
  await inCompany(page, "Northwind", NW);
  await setHooks(page, { loseAnswer: ["deleteProjectIrreversibly"], count: ["deleteProjectIrreversibly"], projectDeletion: { steps: 100, stepMs: 3_600_000 } });
  const step = await openStepFromCard(page, "Web App", "WEB");
  await step.getByLabel("Type WEB to confirm").fill("WEB");
  await answer(step).click();
  await expect(step.getByRole("alert")).toContainText(UNCONFIRMED);
  expect(await storedDeletions(page)).toHaveLength(1);

  await answer(step).click();
  await expect(step).toBeHidden();
  await expect(deletionLine(page)).toHaveText(DELETING_WEB);
  expect(await storedDeletions(page)).toHaveLength(1);
  expect(((await storedHooks(page)).calls as Record<string, number>).deleteProjectIrreversibly).toBe(2);
});

test("a key the server did not take (422): the field is invalid and focused with its value selected; nothing starts", async ({ page }) => {
  await inCompany(page, "Northwind", NW);
  await setHooks(page, { refuseNext: { deleteProjectIrreversibly: { status: 422, code: "CONFIRMATION_REQUIRED", title: "The project key does not match" } } });
  const step = await openStepFromCard(page, "Web App", "WEB");
  const field = step.getByLabel("Type WEB to confirm");
  await field.fill("WEB");
  await answer(step).click();
  await expect(step.getByRole("alert")).toContainText("Taska didn’t accept the key you typed, so WEB was not deleted.");
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  expect(await field.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([0, 3]);
  expect(await storedDeletions(page)).toEqual([]);
  await expect(step).toBeVisible();
});

test("a member of the project sees no deletion — neither on /projects nor on the board", async ({ page }) => {
  await inCompany(page, "Northwind", NW, "sofia@example.com");
  await expect(projectCard(page, "Web App")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit Web App" })).toHaveCount(0);
  await projectCard(page, "Web App").click();
  await expect(page.locator(".issue-card").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete project" })).toHaveCount(0);
});

test("today's build: no deletion anywhere, and no call is made", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("anna@example.com");
  await page.getByLabel("Password", { exact: true }).fill("mock-accepts-anything");
  await page.locator("form button[type=submit]").click();
  await expect(page).toHaveURL(/\/projects$/);
  // Any call to the deletion, through the app's own client module, is recorded.
  await page.evaluate(async () => {
    const clientModule = "/src/api/client.ts";
    const { taskaApi } = (await import(/* @vite-ignore */ clientModule)) as { taskaApi: Record<string, unknown> };
    const calls: unknown[] = [];
    (window as unknown as { deletionCalls: unknown[] }).deletionCalls = calls;
    taskaApi.deleteProjectIrreversibly = (...args: unknown[]) => {
      calls.push(args);
      return Promise.reject(new Error("not offered"));
    };
  });
  await page.getByRole("button", { name: "Edit Web App" }).click();
  const edit = page.getByRole("dialog", { name: "Edit project" });
  await expect(edit.getByText("Archiving hides WEB from Projects and makes its board read-only.", { exact: true })).toBeVisible();
  await expect(edit.getByRole("region", { name: "Archive project" })).toBeVisible();
  await expect(edit.getByRole("button", { name: "Delete project" })).toHaveCount(0);
  await edit.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".projects-deletions")).toHaveCount(0);

  // An archived board: its line alone, as before.
  await projectCard(page, "Infra and Ops").click();
  await page.getByRole("button", { name: "Edit project" }).click();
  const board = page.getByRole("dialog", { name: "Edit project" });
  await board.getByRole("button", { name: "Archive project" }).click();
  await board.getByRole("button", { name: /^Archive OPS$/ }).click();
  await expect(board).toBeHidden();
  await expect(page.locator(".board-archive-line")).toBeFocused();
  await expect(page.locator(".board-archive-row")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete project" })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { deletionCalls: unknown[] }).deletionCalls.length)).toBe(0);
});

test.describe("a fresh page", () => {
  // TAS-592 (§4.59 R9): the list's `deletions` — the tab's own line is never drawn twice; after a reload the
  // list's line takes its place, in `--fg-2` with nothing to press, and says a retry and a check by hand.
  test("a reload forgets the tab's line; the list's «Deleting WEB…» stands in its place, and the project stays gone", async ({ page }) => {
    await inCompany(page, "Northwind", NW);
    await setHooks(page, { projectDeletion: { steps: 100, stepMs: 3_600_000 } });
    const step = await openStepFromCard(page, "Web App", "WEB");
    await step.getByLabel("Type WEB to confirm").fill("WEB");
    await answer(step).click();
    await expect(deletionLine(page)).toHaveText(DELETING_WEB);
    await expect(page.locator(".projects-deletion-summary")).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".project-card.skeleton-card")).toHaveCount(0);
    await expect(page.locator("button.project-card").first()).toBeVisible();
    await expect(projectCard(page, "Web App")).toHaveCount(0);
    await expect(deletionLine(page)).toHaveText("Deleting WEB…");
    await expect(page.locator(".projects-deletions").getByRole("button")).toHaveCount(0);
    await setHooks(page, { projectDeletion: { steps: 0, outcome: "STALL", retrying: true } });
    await page.reload();
    await expect(deletionLine(page)).toHaveText("Deleting WEB… still retrying");
    await setHooks(page, { projectDeletion: { steps: 0, outcome: "MANUAL_REVIEW" } });
    await page.reload();
    await expect(deletionLine(page)).toHaveText("WEB · Deletion needs a check by Taska’s operators.");
  });
});
