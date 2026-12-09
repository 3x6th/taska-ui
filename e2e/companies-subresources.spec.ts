import { expect, test, type Locator, type Page } from "@playwright/test";
import { COMPANY, PROJECT, companyPath, inCompany, setHooks } from "./companiesFixtures";

/*
 * Comments and the work log in a company (TAS-556, DESIGN.md §4.54) against
 * the third e2e server's mock, which plays develop `51aeb232`'s trusted
 * profile: every comment and work-log write needs an `Idempotency-Key` (400
 * IDEMPOTENCY_KEY_REQUIRED without one), and a comment's edit or delete at a
 * version it is no longer at is refused 409 ABORTED. So a full add, edit,
 * edit again and delete going through — each sent once, by the mock's `count`
 * hook — is the evidence that the keys go out and the version is the one the
 * list read. There is no network to watch: the mock is in the page.
 *
 * Northwind's Taska Platform carries the same seed as today's mock: TAS-102 no
 * comment, TAS-101 three work-log entries, Anna's 45m among them.
 *
 * Since develop `55021b13` (TAS-562, DESIGN.md §4.56 S9) a work-log entry's
 * edit and delete carry its version too; the mock's «[entry changed
 * meanwhile]» trigger has another session edit the entry first, so the
 * reader's write meets 409 `VERSION_CONFLICT` and the client's own sentence.
 */

const WRITES = ["addComment", "updateComment", "deleteComment", "addIssueWorklog", "updateIssueWorklog", "deleteIssueWorklog"];

const calls = (page: Page) =>
  page.evaluate(() => (JSON.parse(window.localStorage.getItem("taska.mockTenantHooks") ?? "{}").calls ?? {}) as Record<string, number>);

async function openIssue(page: Page, issueKey: string): Promise<Locator> {
  await inCompany(page, "Northwind", COMPANY.northwind);
  await setHooks(page, { count: WRITES });
  await page.goto(companyPath(COMPANY.northwind, `/projects/${PROJECT.taska}/board`));
  await page.locator(".issue-card", { hasText: issueKey }).click();
  const panel = page.getByRole("dialog", { name: `${issueKey} issue` });
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveAttribute("aria-busy", "true");
  return panel;
}

test("a comment added, edited twice and deleted in a company: each write sent once, under its key and the version the list read", async ({ page }) => {
  const panel = await openIssue(page, "TAS-102");
  const comments = panel.locator(".comments");
  await expect(comments.getByText("No comments yet")).toBeVisible();

  await comments.getByPlaceholder("Leave a comment").fill("Retry guard is in review.");
  await comments.getByRole("button", { name: "Comment", exact: true }).click();
  const row = comments.locator(".comment-item");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Retry guard is in review.");

  // Version 1, then 2: a stale one would be refused, and the editor would say «changed elsewhere».
  for (const body of ["Retry guard is merged.", "Retry guard is released."]) {
    await row.getByRole("button", { name: "Edit", exact: true }).click();
    await row.locator("textarea").fill(body);
    await row.getByRole("button", { name: "Save", exact: true }).click();
    await expect(row).toContainText(body);
    await expect(row.locator(".comment-head em")).toHaveText("edited");
  }
  await expect(panel.getByText(/changed elsewhere/)).toHaveCount(0);

  await row.getByRole("button", { name: "Delete", exact: true }).click();
  await row.locator(".comment-confirm").getByRole("button", { name: "Delete comment" }).click();
  await expect(comments.getByText("No comments yet")).toBeVisible();
  await expect(panel.locator(".comments .error-note")).toHaveCount(0);
  expect(await calls(page)).toMatchObject({ addComment: 1, updateComment: 2, deleteComment: 1 });
});

test("a work-log entry logged, edited and deleted in a company: each write sent once, under its key", async ({ page }) => {
  const panel = await openIssue(page, "TAS-101");
  const section = panel.locator(".issue-worklogs");
  const rows = section.locator(".worklog-row");
  await expect(rows).toHaveCount(3);
  await expect(section.locator(".worklog-total")).toHaveText("4h 15m logged");

  const form = section.getByRole("form", { name: "Log work" });
  await form.getByLabel("Time spent").fill("1.5h");
  await form.getByLabel("Comment").fill("Wrote the regression test.");
  await form.getByRole("button", { name: "Log work" }).click();
  await expect(rows).toHaveCount(4);
  await expect(section.locator(".worklog-total")).toHaveText("5h 45m logged");

  await section.getByRole("button", { name: /^Edit 45m logged/ }).click();
  const editor = section.getByRole("form", { name: /^Edit 45m logged/ });
  await editor.getByLabel("Time spent").fill("1h");
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(section.locator(".worklog-total")).toHaveText("6h logged");

  const mine = rows.filter({ hasText: "Wrote the regression test." });
  await mine.getByRole("button", { name: /^Delete 1h 30m logged/ }).click();
  await mine.getByRole("button", { name: "Delete entry" }).click();
  await expect(rows).toHaveCount(3);
  await expect(section.locator(".worklog-total")).toHaveText("4h 30m logged");
  await expect(section.locator(".error-note")).toHaveCount(0);
  expect(await calls(page)).toMatchObject({ addIssueWorklog: 1, updateIssueWorklog: 1, deleteIssueWorklog: 1 });
});

test("a work-log entry changed elsewhere (§4.56 S9): the edit is kept in the boxes with the client's sentence, and Save again replaces the latest version", async ({
  page,
}) => {
  const panel = await openIssue(page, "TAS-101");
  const section = panel.locator(".issue-worklogs");
  const rows = section.locator(".worklog-row");
  await expect(rows).toHaveCount(3);

  const form = section.getByRole("form", { name: "Log work" });
  await form.getByLabel("Time spent").fill("1.5h");
  await form.getByLabel("Comment").fill("Pairing [entry changed meanwhile]");
  await form.getByRole("button", { name: "Log work" }).click();
  await expect(rows).toHaveCount(4);
  await expect(section.locator(".worklog-total")).toHaveText("5h 45m logged");

  const mine = rows.filter({ hasText: "Pairing" });
  await mine.getByRole("button", { name: /^Edit 1h 30m logged/ }).click();
  const editor = section.getByRole("form", { name: /^Edit 1h 30m logged/ });
  await editor.getByLabel("Time spent").fill("2h");
  await editor.getByRole("button", { name: "Save" }).click();

  await expect(section.getByText(
    "Your change to this work log entry was not saved: the entry was changed elsewhere after you opened it. Your change is still in the boxes — save again to replace the latest version.",
  )).toBeVisible();
  const duration = section.getByRole("form", { name: /^Edit / }).getByLabel("Time spent");
  await expect(duration).toHaveValue("2h");
  await expect(duration).toBeFocused();
  await expect(panel.getByText("VERSION_CONFLICT")).toHaveCount(0);

  // The list's re-read brought the latest version: the same Save goes through, once.
  await section.getByRole("form", { name: /^Edit / }).getByRole("button", { name: "Save" }).click();
  await expect(section.locator(".worklog-total")).toHaveText("6h 15m logged");
  await expect(section.getByRole("form", { name: /^Edit / })).toHaveCount(0);
  expect(await calls(page)).toMatchObject({ addIssueWorklog: 1, updateIssueWorklog: 2 });
});
