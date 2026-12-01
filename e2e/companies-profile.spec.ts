import { expect, test, type Page } from "@playwright/test";
import { COMPANY, companyPath, inCompany, openCompanyZone, switchCompany } from "./companiesFixtures";

/*
 * One profile per account (TAS-507, DESIGN.md §5.9 «Один профиль на аккаунт»)
 * against the third e2e server's mock: a rename and a photo made in Settings →
 * My profile inside Northwind are what Northwind's board and Globex's board
 * and issue panel name and draw, and Northwind's storage usage does not move.
 *
 * Every step after sign-in is a click inside the page, never a `goto`: the
 * mock's companies and its account live in the page's memory and a reload
 * starts them again from the seed.
 */

/** 219 bytes of two-tone PNG, the image the mock seeds Sofia with: a picture the browser decodes. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAoklEQVR42u3XwQ2FMAwDUG/EnSUYmhn+CswBd2h/G1TXQZY8wJMaNQ6WdZMKDDLIoEKO3z4fdCFKmQCqaN6YMEgTNmGcJmbCUE3AlBwU0PSaDPoyKKzpMvnJDOKCvDoybnvFPqTYGBU7teLV4bssxVALfYxafeilpt0EmqbRBKamxQSy5q8JfE3dhCmaiikJiKApmTKAaJpHk0G9ILLmbpIDnTSYWlsbCRnnAAAAAElFTkSuQmCC",
  "base64",
);

const RENAMED = "Anna Renamed";
const trigger = (page: Page) => page.getByRole("button", { name: /Open profile/ });
const zoneRail = (page: Page) => page.getByRole("navigation", { name: "Company" });
const storageFact = (page: Page) =>
  page.locator(".company-plan dl > div").filter({ has: page.locator("dt", { hasText: /^Storage$/ }) }).locator("dd");

/** Every circle on the page that names the person `name`, and how many of them draw a decoded picture. */
async function faces(page: Page, scope: string, name: string) {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(
    ({ scope, name }) => {
      const circles = [...document.querySelectorAll(`${scope} .avatar`)].filter((circle) => circle.getAttribute("aria-label") === name);
      return {
        count: circles.length,
        withPicture: circles.filter((circle) => {
          const image = circle.querySelector("img");
          return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
        }).length,
      };
    },
    { scope, name },
  );
}

test("a rename and a photo made in Northwind are what both companies' boards and Globex's issue panel draw; Northwind's storage does not move", async ({
  page,
  isMobile,
}) => {
  await inCompany(page, "Northwind", COMPANY.northwind);

  // Settings → My profile from the profile menu, inside the page.
  await trigger(page).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(companyPath(COMPANY.northwind, "/settings/profile"));

  await page.getByRole("button", { name: "Edit name" }).click();
  const field = page.getByLabel("Name", { exact: true });
  await field.fill(RENAMED);
  await field.press("Enter");
  await expect(page.locator(".settings-profile-name")).toHaveText(RENAMED);
  await page.locator(".avatar-input").setInputFiles({ name: "face.png", mimeType: "image/png", buffer: PNG });
  await expect(page.locator(".settings-profile-head .avatar-xl img")).toHaveCount(1);
  await expect(page.getByRole("button", { name: `Open profile for ${RENAMED}` }).locator("img")).toHaveCount(1);

  // The plan's usage, read for the first time in this page and after the
  // upload, in the Company zone (TAS-522) by «Manage company»: the seed's three
  // attachments (TAS-101's two and MOB-5's one, 201,608 bytes) and nothing
  // else — the avatar is the account's, outside every company's storage; its
  // 219 bytes would read 201.8 KB.
  await openCompanyZone(page, COMPANY.northwind, "Plan");
  await expect(storageFact(page)).toHaveText("201.6 KB used · 100 MB allowed");

  // Northwind's board: every card of Anna's, and the filter row, by the new name and face.
  await zoneRail(page).getByRole("link", { name: "Back to projects" }).click();
  await expect(page).toHaveURL(companyPath(COMPANY.northwind));
  await page.locator("button.project-card", { hasText: "Taska Platform" }).click();
  await expect(page).toHaveURL(/\/projects\/[^/]+\/board$/);
  await expect(page.locator(".issue-card").first()).toBeVisible();
  await expect.poll(async () => (await faces(page, ".issue-card", RENAMED)).count).toBeGreaterThan(0);
  const northwindCards = await faces(page, ".issue-card", RENAMED);
  expect(northwindCards.withPicture).toBe(northwindCards.count);
  expect((await faces(page, ".avatar-filter", RENAMED)).withPicture).toBe(1);
  await expect(page.locator(".avatar[aria-label='Anna Ivanova']")).toHaveCount(0);

  // Globex, never written to: the board's filter row and OPS-3's panel, which
  // Anna reported, under the same name and face. Back to Projects by the
  // history — no reload — where the switcher is.
  await page.goBack();
  await expect(page).toHaveURL(companyPath(COMPANY.northwind));
  await switchCompany(page, "Globex", isMobile);
  await expect(page).toHaveURL(companyPath(COMPANY.globex));
  await page.locator("button.project-card", { hasText: "Infra and Ops" }).click();
  await expect(page).toHaveURL(/\/projects\/[^/]+\/board$/);
  await expect(page.locator(".avatar-filter .avatar[aria-label='Anna Renamed']")).toHaveCount(1);
  await expect.poll(async () => (await faces(page, ".avatar-filter", RENAMED)).withPicture).toBe(1);
  await page.locator(".issue-card", { hasText: "OPS-3" }).click();
  const reporter = page.locator(".person-line", { has: page.locator("strong", { hasText: RENAMED }) });
  await expect(reporter).toHaveCount(1);
  await expect.poll(async () => (await faces(page, ".person-line", RENAMED)).withPicture).toBeGreaterThan(0);
  await expect(page.getByText("Anna Ivanova")).toHaveCount(0);
  await expect(page.locator(".avatar[aria-label='Anna Ivanova']")).toHaveCount(0);
  // The top bar is the same account in either company.
  await expect(page.getByRole("button", { name: `Open profile for ${RENAMED}` }).locator("img")).toHaveCount(1);
});
