import { expect, test, type Locator, type Page } from "@playwright/test";

// The landing (TAS-611, DESIGN.md §5.11), served by the suite's first server:
// the product's own, which serves `welcome/index.html` at `/welcome/` as it
// does Taska Admin's page. There the page is drawn by its script alone; what
// the build prints into it is the unit suite's (WelcomePage.test.tsx) and CI's.

const LANDING = "/welcome/";
const FOUR_LANES = 1080;

async function open(page: Page) {
  await page.goto(LANDING);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Every measurement below is of text the webfont lays out.
  await page.evaluate(() => document.fonts.ready);
}

const hasLanes = (page: Page) => (page.viewportSize()?.width ?? 0) >= FOUR_LANES;

const column = (page: Page, name: string) => page.getByRole("region", { name: `${name} column` });

const boardCard = (page: Page, key: string) => page.locator(`[data-card="${key}"]`);

/** Scrolls at once, to a place in the page and not by a gesture, and waits for the frame that answers it. */
async function scrollTo(page: Page, top: number) {
  await page.evaluate(async (y) => {
    window.scrollTo({ top: y, behavior: "instant" });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, top);
}

/** Puts a strip so that the card has crossed `part` of it. */
async function scrollToCrossing(page: Page, strip: number, part: number) {
  const top = await page.evaluate(
    ([index, share]) => {
      const element = document.querySelector<HTMLElement>(`[data-strip="${index}"]`)!;
      const run = element.querySelector<HTMLElement>("[data-run]")!.offsetHeight;
      const stage = element.querySelector<HTMLElement>("[data-stage]")!.offsetHeight;
      const cardTop = parseFloat(getComputedStyle(element).getPropertyValue("--wl-card-top"));
      return element.getBoundingClientRect().top + window.scrollY - cardTop + (run - stage) * share;
    },
    [strip, part] as const,
  );
  await scrollTo(page, top);
}

async function drag(page: Page, from: Locator, to: Locator) {
  await from.scrollIntoViewIfNeeded();
  const start = (await from.boundingBox())!;
  const end = (await to.boundingBox())!;
  await page.mouse.move(start.x + 40, start.y + 30);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y + 36, { steps: 4 });
  await page.mouse.move(end.x + end.width / 2, Math.max(end.y, start.y) + 60, { steps: 12 });
  await page.mouse.up();
}

test("says what Taska is and leads into it", async ({ page }) => {
  const noise: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") noise.push(message.text());
  });
  page.on("pageerror", (error) => noise.push(error.message));
  await open(page);

  await expect(page).toHaveTitle("Taska: track work with less noise");
  await expect(page.getByRole("heading", { level: 1, name: "Track work with less noise." })).toBeVisible();
  // The product's own sign-in, as this server routes it.
  for (const link of await page.getByRole("link", { name: "Get started", exact: true }).all()) {
    await expect(link).toHaveAttribute("href", "/login");
  }
  await page.getByRole("link", { name: "Sign in", exact: true }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("Email")).toBeVisible();
  expect(noise).toEqual([]);
});

test("asks no server for anything", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) asked.push(request.url());
  });
  await open(page);
  await page.getByRole("link", { name: /^Approve/ }).scrollIntoViewIfNeeded();
  expect(asked).toEqual([]);
});

test("never scrolls sideways, and no heading runs out of the page", async ({ page }) => {
  await open(page);
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return {
      page: document.documentElement.scrollWidth - width,
      headings: [...document.querySelectorAll("h1, h2, h3")]
        .filter((heading) => !heading.closest(".wl-board-scroll"))
        .filter((heading) => heading.getBoundingClientRect().right > width || heading.scrollWidth > heading.clientWidth + 1)
        .map((heading) => heading.textContent),
    };
  });
  expect(overflow).toEqual({ page: 0, headings: [] });
});

test("moves a card by its transition, with focus on it, and says so", async ({ page }) => {
  await open(page);
  await column(page, "To Do").getByRole("button", { name: "Start Progress" }).click();

  const card = column(page, "In Progress").getByRole("button", { name: "HRB-42 Ticket scans twice at the gate" });
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport();
  await expect(page.locator(".wl-board-line")).toHaveText("HRB-42 You moved To Do to In Progress");
  // The card is where it was put, with the ways out of its new status.
  await expect(boardCard(page, "HRB-42").getByRole("button", { name: "Send to review" })).toBeVisible();
  await expect(boardCard(page, "HRB-42").getByRole("button", { name: "Stop Progress" })).toBeVisible();
});

test("selects a card from the keyboard and moves it from there", async ({ page, isMobile }) => {
  test.skip(isMobile, "No keyboard on a phone.");
  await open(page);
  const card = page.getByRole("button", { name: "HRB-38 Refund a ticket when a sailing is cancelled" });
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(card).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Send to review" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(column(page, "In Review").getByRole("button", { name: /^HRB-38/ })).toBeFocused();
});

test("drags a card where its workflow lets it, and refuses where it does not", async ({ page, isMobile }) => {
  test.skip(isMobile, "The mouse's gesture; the finger's is below.");
  await open(page);
  await drag(page, boardCard(page, "HRB-42"), column(page, "In Progress"));
  await expect(column(page, "In Progress").locator('[data-card="HRB-42"]')).toBeVisible();
  await expect(page.locator(".wl-board-line")).toHaveText("HRB-42 You moved To Do to In Progress");

  await drag(page, boardCard(page, "HRB-45"), column(page, "Done"));
  await expect(page.locator(".wl-board-line")).toHaveText("HRB-45: no transition from To Do to Done in this workflow");
  await expect(column(page, "To Do").locator('[data-card="HRB-45"]')).toBeVisible();
});

test("carries what the form says about HRB-42 down the page, and leaves the board alone", async ({ page }) => {
  await open(page);
  const form = page.locator("#to-do");
  // The label is what is pressed; the input in it is out of sight and what is asserted.
  const choose = async (kind: "radio" | "checkbox", name: string) => {
    const input = page.getByRole(kind, { name, exact: true });
    await form.locator("label").filter({ has: input }).click();
    await expect(form.getByRole(kind, { name, exact: true })).toBeChecked();
  };
  await choose("radio", "Story");
  await choose("radio", "Megaphone");
  await choose("radio", "Low");
  await choose("checkbox", "safety");

  for (const id of ["to-do", "in-progress", "in-review", "done"]) {
    const card = page.locator(`#${id} .wl-card`).first();
    await expect(card.locator(".issue-type-label")).toHaveText("Story");
    await expect(card.locator(".type-chip")).toHaveClass(/is-icon/);
    await expect(card.locator(".priority-bars")).toHaveAttribute("title", "Low priority");
    await expect(card.locator(".issue-card-labels")).toContainText("safety");
  }
  await expect(boardCard(page, "HRB-42").locator(".issue-type-label")).toHaveText("Bug");
});

test("redraws the workflow with a status added", async ({ page }) => {
  await open(page);
  const rules = page.locator("#in-review");
  const diagram = rules.getByRole("group", { name: "Diagram of the Harbour workflow" });
  await expect(diagram.getByRole("button")).toHaveText(["To Do", "In Progress", "In Review", "Done"]);
  await rules.getByRole("button", { name: "QA", exact: true }).first().click();
  await expect(diagram.getByRole("button")).toHaveText(["To Do", "In Progress", "In Review", "QA", "Done"]);
});

test("the column heads stick and say where the reader is", async ({ page }) => {
  await open(page);
  const heads = page.getByRole("navigation", { name: "Statuses on this page" });
  await expect(heads.getByRole("link")).toHaveText(["To Do", "In Progress", "In Review", "Done"]);
  await expect(heads.locator("[aria-current]")).toHaveCount(0);

  const titles = ["Say what needs doing.", "Everything about it stays on it.", "The project sets the rules.", "Nobody has to ask."];
  for (const [index, name] of ["To Do", "In Progress", "In Review", "Done"].entries()) {
    const link = heads.getByRole("link", { name, exact: true });
    await link.click();
    await expect(heads.locator('[aria-current="true"]')).toHaveText([name]);
    const title = page.getByRole("heading", { level: 2, name: titles[index] });
    await expect(title).toBeInViewport();
    // Under the heads, not behind them — once the scroll has come to rest.
    await expect
      .poll(async () => ((await title.boundingBox())?.y ?? 0) - ((await heads.boundingBox())!.y + (await heads.boundingBox())!.height))
      .toBeGreaterThanOrEqual(0);
  }

  await page.getByRole("heading", { name: "What needs doing?" }).scrollIntoViewIfNeeded();
  await expect(heads.locator("[aria-current]")).toHaveCount(0);
});

test("a link to a chapter opens at it, under the heads, with the fonts in", async ({ page }) => {
  await page.goto(`${LANDING}#in-review`);
  const title = page.getByRole("heading", { level: 2, name: "The project sets the rules." });
  await expect(page.locator("html")).toHaveAttribute("data-settled", "");
  await expect(page.locator('.wl-heads [aria-current="true"]')).toHaveText("In Review");
  await expect(title).toBeInViewport();
  const clear = await page.evaluate(() => {
    const heads = document.querySelector(".wl-heads")!.getBoundingClientRect();
    return document.querySelector("#in-review h2")!.getBoundingClientRect().top - heads.bottom;
  });
  expect(clear).toBeGreaterThanOrEqual(0);
});

test("with four lanes, one card crosses from the first to the last and covers no text on the way", async ({ page }) => {
  test.skip(!hasLanes(page), "No lanes to cross under 1080.");
  await open(page);
  const traveller = page.locator(".wl-traveller .issue-card");
  await expect(traveller).toHaveCount(1);
  // It is the chapters' own card that a screen reader meets.
  await expect(page.locator(".wl-rail")).toHaveAttribute("aria-hidden", "true");
  expect(await page.locator(".wl-rail").locator("a, button, input, [tabindex]").count()).toBe(0);

  const laneOf = (index: number) =>
    page.locator(".wl-head-link").nth(index).evaluate((head) => {
      const { left, width } = head.getBoundingClientRect();
      return left + width / 2;
    });
  const middle = () => traveller.evaluate((card) => {
    const { left, width } = card.getBoundingClientRect();
    return left + width / 2;
  });

  for (const strip of [0, 1, 2]) {
    await scrollToCrossing(page, strip, 0);
    expect(Math.abs((await middle()) - (await laneOf(strip)))).toBeLessThan(2);
    await scrollToCrossing(page, strip, 1);
    expect(Math.abs((await middle()) - (await laneOf(strip + 1)))).toBeLessThan(2);

    for (const part of [-0.4, 0, 0.2, 0.4, 0.6, 0.8, 1, 1.2]) {
      await scrollToCrossing(page, strip, part);
      const covered = await page.evaluate(() => {
        const card = document.querySelector(".wl-traveller .issue-card")!.getBoundingClientRect();
        const hit: string[] = [];
        const texts = document.createTreeWalker(document.querySelector(".wl-chapters")!, NodeFilter.SHOW_TEXT);
        for (let text = texts.nextNode(); text; text = texts.nextNode()) {
          // The chapters' own cards lie under this one by design, unpainted.
          if (!text.textContent?.trim() || text.parentElement!.closest(".wl-card, .visually-hidden")) continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          for (const box of range.getClientRects()) {
            if (box.left < card.right && box.right > card.left && box.top < card.bottom && box.bottom > card.top) {
              hit.push(text.textContent.trim());
              break;
            }
          }
        }
        return hit;
      });
      expect(covered, `strip ${strip} at ${part}`).toEqual([]);
    }
  }
});

test("does not move the page when the travelling card takes over", async ({ page }) => {
  test.skip(!hasLanes(page), "No travelling card under 1080.");
  await open(page);
  // The same chapter, drawn by its own card and by the one over it.
  await scrollTo(page, await page.locator("#to-do").evaluate((chapter) => chapter.getBoundingClientRect().top + window.scrollY - 60));
  const places = await page.evaluate(() =>
    [".wl-traveller .issue-card", "#to-do .wl-card"].map((selector) => {
      const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );
  expect(places[0]).toEqual(places[1]);
});

test("with less motion asked for, every chapter has a card of its own that stays where it is", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(page.locator(".wl-traveller")).toHaveCount(0);
  for (const id of ["to-do", "in-progress", "in-review", "done"]) {
    const card = page.locator(`#${id} .wl-card`).first();
    await expect(card).toBeVisible();
    await expect(card).toHaveCSS("opacity", "1");
  }
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe("auto");
});

test("on a phone a finger drags a card after a hold, and scrolls the page without one", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The finger's gesture.");
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: { x: number; y: number }[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const glide = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    for (let step = 1; step <= 14; step += 1) {
      await touch("touchMove", [
        { x: from.x + ((to.x - from.x) * step) / 14, y: from.y + ((to.y - from.y) * step) / 14 },
      ]);
      await page.waitForTimeout(16);
    }
  };

  // One column fits a phone, so the board is parked between two of them.
  await scrollTo(page, 250);
  await page.locator(".wl-board-scroll").evaluate((area) => {
    area.scrollLeft = 190;
  });
  const card = (await boardCard(page, "HRB-42").boundingBox())!;
  const target = (await column(page, "In Progress").boundingBox())!;
  const from = { x: Math.max(card.x, 0) + 45, y: card.y + 60 };
  await touch("touchStart", [from]);
  await page.waitForTimeout(350);
  await glide(from, { x: target.x + 120, y: from.y + 20 });
  await touch("touchEnd", []);
  await expect(page.locator(".wl-board-line")).toHaveText("HRB-42 You moved To Do to In Progress");

  const before = await page.evaluate(() => window.scrollY);
  await touch("touchStart", [{ x: 120, y: 600 }]);
  await glide({ x: 120, y: 600 }, { x: 120, y: 300 });
  await touch("touchEnd", []);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 150);
});

test("on a phone the cards stand in the text, 340 wide at most, and the board scrolls inside itself", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The phone's layout.");
  await open(page);
  await expect(page.locator(".wl-traveller")).toHaveCount(0);
  for (const id of ["to-do", "in-progress", "in-review", "done"]) {
    const card = page.locator(`#${id} .wl-card`).first();
    await expect(card).toBeVisible();
    expect((await card.boundingBox())!.width).toBeLessThanOrEqual(340);
  }
  const board = await page.locator(".wl-board-scroll").evaluate((area) => area.scrollWidth - area.clientWidth);
  expect(board).toBeGreaterThan(0);
});

test("keeps the product's theme, and the footer's toggle writes it", async ({ page }) => {
  await page.addInitScript(() => {
    if (!window.localStorage.getItem("taska.theme")) window.localStorage.setItem("taska.theme", "dark");
  });
  await open(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await page.evaluate(() => window.localStorage.getItem("taska.theme"))).toBe("light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("button", { name: "Switch to dark theme" })).toBeVisible();
});

test.describe("with no script", () => {
  test.use({ javaScriptEnabled: false });

  // The dev server prints nothing into the page; this is the half of «no
  // script» the stylesheet and the head own. The printed page itself is
  // checked by the unit suite and by CI's build step.
  test("the page still has its name, its description and a way to be found", async ({ page }) => {
    await page.goto(LANDING);
    await expect(page).toHaveTitle("Taska: track work with less noise");
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /^Taska is an issue tracker/);
  });
});
