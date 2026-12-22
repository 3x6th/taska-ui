import { readFileSync } from "node:fs";
import { expect, test, type Download, type Page } from "@playwright/test";
import { ANNA, COMPANY, companyPath, inCompany, openCompanyZone, setHooks } from "./companiesFixtures";

/*
 * Company › Export in the companies build (TAS-505, DESIGN.md §4.46, §5.10)
 * against the third e2e server's mock: a start that goes QUEUED → RUNNING →
 * READY and a real zip saved; the replacement sentence and the secondary
 * start; exports switched off while the ready one still downloads (D101);
 * the expiry read at its boundary; an export Taska no longer has; access lost
 * on the download; a lost create answer retried with the same key; the
 * download that belongs to the tab; and the rail's new item at a phone's width.
 */

const exportPath = companyPath(COMPANY.northwind, "/company/export");
const statusLine = (page: Page) => page.locator(".company-export-status");
const hiddenStatus = (page: Page) => page.locator(".company-export > [role='status']");
const startNote = (page: Page) => page.locator(".company-export-start-failure");
const downloadNote = (page: Page) => page.locator(".company-export-download-failure");
const fact = (page: Page, label: string) =>
  page.locator(".company-export-facts > div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) }).locator("dd");

/** The record the browser keeps of the export it started (§4.46 «Память»). */
const record = (page: Page) =>
  page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "null") as { exportId: string; userId: string } | null, `taska.tenantExport.v1:${COMPANY.northwind}`);
/** The mock server's stored exports. */
const storedExports = (page: Page) =>
  page.evaluate(() => (JSON.parse(window.localStorage.getItem("taska.mockServer.v21") ?? "{}").exports ?? []) as unknown[]);

/** Northwind's Export as a reader reaches it: «Manage company», then the rail — focus on the heading. */
async function openExport(page: Page, hooks: Record<string, unknown> | null = null) {
  await inCompany(page, "Northwind", COMPANY.northwind);
  if (hooks !== null) await setHooks(page, hooks);
  await openCompanyZone(page, COMPANY.northwind, "Export");
  await expect(page.getByRole("heading", { level: 1, name: /Export/ })).toBeFocused();
  await expect(page.getByText(/^A copy of Northwind’s work to download:/)).toBeVisible();
}

/** The archive a download saved: its local header and its one file, read by hand. */
function readZip(download: Download, path: string) {
  const bytes = readFileSync(path);
  expect(bytes.readUInt32LE(0)).toBe(0x04034b50);
  const nameLength = bytes.readUInt16LE(26);
  const size = bytes.readUInt32LE(18);
  const name = bytes.subarray(30, 30 + nameLength).toString("utf8");
  const manifest = JSON.parse(bytes.subarray(30 + nameLength, 30 + nameLength + size).toString("utf8")) as Record<string, unknown>;
  expect(bytes.readUInt32LE(bytes.length - 22)).toBe(0x06054b50);
  return { name, manifest, length: bytes.length, file: download.suggestedFilename() };
}

test("a start goes QUEUED → RUNNING → READY on the same line, and Download saves a real zip under the company's name", async ({ page }) => {
  // 2.5 s a step: the poll's second read (1 + 2 s, ≈3.2 s with the mock's
  // latency) lands in RUNNING (2.5–5 s) with ≥ 0.6 s either side.
  await openExport(page, { exportStepMs: 2500 });
  // Nothing remembered: no block, no claim that there are none.
  await expect(page.locator(".company-export-block")).toHaveCount(0);
  await expect(page.getByText("Only the last export you started in this browser is shown here.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Include attachments" })).not.toBeChecked();
  await page.getByRole("button", { name: "Start export" }).click();

  await expect(statusLine(page)).toContainText("Queued.");
  await expect(statusLine(page)).toBeFocused();
  await expect(page.getByRole("button", { name: /^Start/ })).toHaveCount(0);
  await expect(fact(page, "Attachments")).toHaveText("Not included");
  await expect(statusLine(page)).toContainText("Being prepared.");
  await expect(statusLine(page)).toContainText("Ready to download.", { timeout: 8000 });
  await expect(hiddenStatus(page)).toHaveText(/^The export is ready to download until /);
  // Focus stayed on the one node through every change.
  await expect(statusLine(page)).toBeFocused();
  await expect(fact(page, "Size")).toHaveText(/^\d+ B$/);
  await expect(fact(page, "Available until")).toContainText("Downloading doesn’t extend it.");

  // The replacement is said, and the new start is not the accent.
  await expect(page.getByText("A new export takes this one’s place on this page.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start a new export" })).toHaveClass(/secondary-button/);
  await expect(page.getByRole("button", { name: "Download archive" })).toHaveClass(/primary-button/);

  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download archive" }).click();
  const download = await saving;
  const zip = readZip(download, await download.path());
  expect(zip.file).toMatch(/^Northwind export \d{4}-\d\d-\d\d\.zip$/);
  expect(zip.name).toBe("manifest.json");
  expect(zip.manifest).toMatchObject({ format: "JSON_ZIP", tenantId: COMPANY.northwind, exportId: (await record(page))?.exportId, includeAttachments: false });
  await expect(fact(page, "Size")).toHaveText(`${zip.length} B`);
  await expect(hiddenStatus(page)).toHaveText("The archive was downloaded.");
  await expect(page.getByRole("button", { name: "Download archive" })).toBeFocused();
});

test("exports switched off: a new start is refused with the flag's sentence, and the ready one still downloads (D101)", async ({ page }) => {
  await openExport(page, { exportStepMs: 0 });
  await page.getByRole("button", { name: "Start export" }).click();
  await expect(statusLine(page)).toContainText("Ready to download.");
  await setHooks(page, { exportStepMs: 0, exportEnabled: false });
  const again = page.getByRole("button", { name: "Start a new export" });
  await again.click();
  // §4.59 R11: with or without `EXPORT` among `disabledFlags` — the mock, as tenant-service, names none.
  const sentence = "Exports are turned off for this company. The ready one can still be downloaded until it expires.";
  await expect(startNote(page)).toContainText(sentence);
  await expect(hiddenStatus(page)).toHaveText(sentence);
  await expect(again).toBeFocused();
  // Nothing about the flag is remembered: Start stays pressable.
  await expect(again).not.toHaveAttribute("aria-disabled", "true");
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download archive" }).click();
  expect((await saving).suggestedFilename()).toMatch(/\.zip$/);
  expect(await storedExports(page)).toHaveLength(1);
});

test("export.create refused on arrival: no Start, the reason in its place (TAS-592, §4.59 R11)", async ({ page }) => {
  await openExport(page, { exportEnabled: false });
  await expect(page.locator(".company-export-withheld")).toHaveText("Exports are turned off for this company.");
  await expect(page.getByRole("button", { name: /^Start/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});

test("export.create refused on an open page: the start goes, focus from it to the status line, the reason once (TAS-592, §4.59 R11)", async ({ page }) => {
  await openExport(page, { exportStepMs: 0 });
  await page.getByRole("button", { name: "Start export" }).click();
  await expect(statusLine(page)).toContainText("Ready to download.");
  await setHooks(page, { exportStepMs: 0, exportEnabled: false });
  const again = page.getByRole("button", { name: "Start a new export" });
  await again.click();
  await expect(startNote(page)).toContainText("Exports are turned off for this company.");
  await expect(again).toBeFocused();
  // A return to the window re-reads the capabilities.
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await expect(page.locator(".company-export-withheld")).toHaveText("Exports are turned off for this company.");
  await expect(again).toHaveCount(0);
  await expect(startNote(page)).toHaveCount(0);
  await expect(statusLine(page)).toBeFocused();
  await expect(page.getByText("A new export takes this one’s place on this page.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download archive" })).toBeVisible();
});

test("at expiresAt the page reads once more: Expired, the date it could be downloaded until, and a primary new start", async ({ page }) => {
  await openExport(page, { exportStepMs: 0, exportTtlMs: 2500 });
  await page.getByRole("button", { name: "Start export" }).click();
  await expect(statusLine(page)).toContainText("Ready to download.");
  await expect(statusLine(page)).toContainText(/^Expired\. It could be downloaded until [A-Z][a-z]{2} \d{1,2}, (\d{4}, )?\d\d:\d\d\.$/, { timeout: 8000 });
  await expect(hiddenStatus(page)).toHaveText("The export has expired.");
  await expect(page.getByRole("button", { name: "Download archive" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start a new export" })).toHaveClass(/primary-button/);
  // The record stays: an expired export is still the one this browser started.
  expect(await record(page)).not.toBeNull();
});

test("an export Ladzu no longer has: «No longer available.», the record forgotten, a new start offered", async ({ page }) => {
  await inCompany(page, "Northwind", COMPANY.northwind);
  await page.evaluate(
    ({ key, value }) => window.localStorage.setItem(key, JSON.stringify(value)),
    {
      key: `taska.tenantExport.v1:${COMPANY.northwind}`,
      value: { v: 1, userId: ANNA, exportId: "6f1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c", includeAttachments: false },
    },
  );
  await page.goto(exportPath);
  await expect(statusLine(page)).toHaveText("No longer available. Ladzu no longer has the last export you started here.");
  expect(await record(page)).toBeNull();
  await expect(page.getByRole("button", { name: "Start a new export" })).toHaveClass(/primary-button/);
  // Gone with the section: the next arrival has nothing to remember.
  await page.reload();
  await expect(page.getByRole("button", { name: "Start export" })).toBeVisible();
  await expect(page.locator(".company-export-block")).toHaveCount(0);
});

test("access lost since the export was made: the download is refused with its sentence and id, Download keeps focus", async ({ page }) => {
  await openExport(page, { exportStepMs: 0 });
  await page.getByRole("button", { name: "Start export" }).click();
  await expect(statusLine(page)).toContainText("Ready to download.");
  const exportId = (await record(page))?.exportId;
  await setHooks(page, { exportStepMs: 0, exportAccessLost: [exportId] });
  const download = page.getByRole("button", { name: "Download archive" });
  await download.click();
  const sentence =
    "Your access in Northwind has changed since this export was made, so it can’t be downloaded. A new export holds what you can open now.";
  await expect(downloadNote(page)).toContainText(sentence);
  await expect(downloadNote(page).getByRole("button", { name: /^Copy request id / })).toBeVisible();
  await expect(hiddenStatus(page)).toHaveText(sentence);
  await expect(download).toBeFocused();
  await expect(download).not.toHaveAttribute("aria-disabled", "true");
});

test("a create whose answer was lost: «couldn't confirm», and the next press sends the same key — one export, not two", async ({ page }) => {
  await openExport(page, { exportStepMs: 0, loseAnswer: ["createTenantExport"] });
  const start = page.getByRole("button", { name: "Start export" });
  await start.click();
  await expect(startNote(page)).toContainText("Ladzu couldn’t confirm the export was started. Try again — it won’t start a second one.");
  await expect(start).toBeFocused();
  expect(await storedExports(page)).toHaveLength(1);
  expect(await record(page)).toBeNull();
  await start.click();
  await expect(statusLine(page)).toContainText("Ready to download.");
  expect(await storedExports(page)).toHaveLength(1);
  const [only] = (await storedExports(page)) as Array<{ id: string }>;
  expect((await record(page))?.exportId).toBe(only.id);
});

test("the download belongs to the tab: another section and back, it is still on its way, Cancel beside it — then saved", async ({ page }) => {
  await openExport(page, { exportStepMs: 0, delayMs: { downloadTenantExport: 2500 } });
  await page.getByRole("button", { name: "Start export" }).click();
  await expect(statusLine(page)).toContainText("Ready to download.");
  const saving = page.waitForEvent("download", { timeout: 15_000 });
  await page.getByRole("button", { name: "Download archive" }).click();
  await expect(page.locator(".company-export-progress")).toHaveText(/^Downloading… \d+ B of \d+ B$/);
  const rail = page.getByRole("navigation", { name: "Company" });
  await rail.getByRole("link", { name: "Plan" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Plan/ })).toBeFocused();
  await rail.getByRole("link", { name: "Export" }).click();
  await expect(page.getByRole("button", { name: "Download archive" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "Cancel the download" })).toBeVisible();
  expect((await saving).suggestedFilename()).toMatch(/^Northwind export /);
  await expect(page.getByRole("button", { name: "Cancel the download" })).toHaveCount(0);
});

test("Cancel stops the download: nothing is saved, focus goes to Download", async ({ page }) => {
  await openExport(page, { exportStepMs: 0, delayMs: { downloadTenantExport: 4000 } });
  await page.getByRole("button", { name: "Start export" }).click();
  await expect(statusLine(page)).toContainText("Ready to download.");
  let saved = false;
  page.on("download", () => {
    saved = true;
  });
  await page.getByRole("button", { name: "Download archive" }).click();
  await page.getByRole("button", { name: "Cancel the download" }).click();
  await expect(hiddenStatus(page)).toHaveText("The download was cancelled.");
  await expect(page.getByRole("button", { name: "Download archive" })).toBeFocused();
  await page.waitForTimeout(4500);
  expect(saved).toBe(false);
});

test("§5.10 below 900: Export is in the strip at 390 and 320, current it is scrolled into view, and the page is never wider than the screen", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "the strip is the rail below 900; the phone project measures it");
  await inCompany(page, "Northwind", COMPANY.northwind);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 568 });
    for (const section of ["general", "export"] as const) {
      await page.goto(companyPath(COMPANY.northwind, `/company/${section}`));
      const rail = page.getByRole("navigation", { name: "Company" });
      await expect(rail.locator('[aria-current="page"]')).toBeVisible();
      // One evaluate, after the fonts: a width read before IBM Plex arrives is another font's.
      const measured = await page.evaluate(async () => {
        await document.fonts.ready;
        const strip = document.querySelector<HTMLElement>(".area-rail") as HTMLElement;
        const box = strip.getBoundingClientRect();
        const exportLink = [...strip.querySelectorAll<HTMLElement>(".area-rail-link")].find((link) => link.textContent === "Export") as HTMLElement;
        const link = exportLink.getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          left: link.left - box.left,
          right: link.right - box.left,
          stripWidth: box.width,
        };
      });
      expect(measured.overflow, `${width} ${section}`).toBe(0);
      if (section === "export") {
        expect(measured.left, `${width}`).toBeGreaterThanOrEqual(0);
        expect(measured.right, `${width}`).toBeLessThanOrEqual(measured.stripWidth + 0.5);
      }
    }
    await expect(page.getByRole("button", { name: "Start export" })).toBeVisible();
  }
});
