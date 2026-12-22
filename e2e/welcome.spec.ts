import { expect, test, type Locator, type Page } from "@playwright/test";

// The landing (TAS-611, DESIGN.md §5.11), served by the suite's first server:
// the product's own, which serves `welcome/index.html` at `/welcome/` as it
// does Taska Admin's page. There the page is drawn by its script alone; what
// the build prints into it is the unit suite's (WelcomePage.test.tsx) and CI's.

const LANDING = "/welcome/";
// The hash-routed server one port up and the companies build's two up (playwright.config.ts).
const PORT = Number(process.env.TASKA_E2E_PORT) || 5183;
const HASH_ROOT = `http://localhost:${PORT + 1}`;
const COMPANIES_ROOT = `http://localhost:${PORT + 2}`;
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

test("says what the product is and leads into it", async ({ page }) => {
  const noise: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") noise.push(message.text());
  });
  page.on("pageerror", (error) => noise.push(error.message));
  await open(page);

  await expect(page).toHaveTitle("Ladzu: track work with less noise");
  await expect(page.getByRole("heading", { level: 1, name: "Track work with less noise." })).toBeVisible();
  await page.getByRole("link", { name: "Sign in", exact: true }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("Email")).toBeVisible();
  // Somebody who has an account meets Sign in.
  await expect(page.getByRole("tab", { name: "Sign in" })).toHaveAttribute("aria-selected", "true");
  expect(noise).toEqual([]);
});

for (const [build, root, address] of [
  ["the build routed by the path", "", /\/login$/],
  ["the build routed by the hash, as on Pages", HASH_ROOT, /\/#\/login$/],
  ["the companies build", COMPANIES_ROOT, /\/login$/],
] as const) {
  test(`«Get started» opens Create account, in ${build}`, async ({ page }) => {
    await page.goto(`${root}${LANDING}`);
    await page.getByRole("main").getByRole("link", { name: "Get started", exact: true }).first().click();
    await expect(page.getByRole("tab", { name: "Create account" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByLabel("Name", { exact: true })).toBeVisible();
    await expect(page.locator("body")).toBeFocused();
    // Read once: the tab is not in the address any more, so a reload is plain /login.
    await expect(page).toHaveURL(address);
  });
}

test("«Get started» leads to plain Sign in while sign-up is closed", async ({ page }) => {
  await page.addInitScript(() =>
    window.localStorage.setItem("taska.mockAuthMethods", JSON.stringify({ signupEnabled: false, providers: [] })),
  );
  await open(page);
  await page.getByRole("main").getByRole("link", { name: "Get started", exact: true }).first().click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("tab")).toHaveText(["Sign in", "Accept invite"]);
  await expect(page.getByRole("tab", { name: "Sign in" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("body")).toBeFocused();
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

test("a card goes from Done back to In Review, by its button and by a drag", async ({ page, isMobile }) => {
  await open(page);
  const line = page.locator(".wl-board-line");
  await page.getByRole("button", { name: /^HRB-31/ }).click();
  const moves = page.getByRole("group", { name: "Move HRB-31" }).getByRole("button");
  await expect(moves).toHaveText(["Review again", "Reopen", "Put back"]);
  await expect(moves.last()).toHaveAttribute("title", "Move to To Do");
  await moves.filter({ hasText: "Review again" }).click();
  await expect(column(page, "In Review").locator('[data-card="HRB-31"]')).toBeVisible();
  await expect(line).toHaveText("HRB-31 You moved Done to In Review");
  await expect(moves).toHaveText(["Approve", "Ask for changes", "Put back"]);

  // The mouse's gesture; the finger's is below.
  if (isMobile) return;
  await drag(page, boardCard(page, "HRB-33"), column(page, "In Review"));
  await expect(column(page, "In Review").locator('[data-card="HRB-33"]')).toBeVisible();
  await expect(line).toHaveText("HRB-33 You moved Done to In Review");
});

test("a move is said in the window, however tall the board is", async ({ page, isMobile }) => {
  test.skip(isMobile, "The mouse's gesture; the finger's is below.");
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await drag(page, boardCard(page, "HRB-45"), column(page, "Done"));
  const line = page.locator(".wl-board-line");
  await expect(line).toHaveText("HRB-45 You moved To Do to Done");
  await expect(line).toBeInViewport({ ratio: 1 });
  // And there it is the top thing, not a line under a card.
  expect(
    await line.evaluate((element) => {
      const { x, y, height } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(x + 4, y + height / 2));
    }),
  ).toBe(true);
});

test("holds a card's three moves inside it, in every status", async ({ page }) => {
  await open(page);
  const wide = hasLanes(page) ? [1080, 1280, 1440] : [360, 390];
  for (const width of wide) {
    await page.setViewportSize({ width, height: 900 });
    for (const key of ["HRB-45", "HRB-38", "HRB-36", "HRB-31"]) {
      const card = boardCard(page, key);
      await card.locator(".wl-card-select").evaluate((select: HTMLButtonElement) => {
        if (select.getAttribute("aria-expanded") === "false") select.click();
      });
      await expect(card.locator(".wl-card-moves button")).toHaveCount(3);
      const out = await card.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return [...element.querySelectorAll<HTMLElement>(".wl-card-moves button")].filter((button) => {
          const { left, right, bottom } = button.getBoundingClientRect();
          return left < box.left || right > box.right || bottom > box.bottom || button.scrollWidth > button.clientWidth;
        }).length;
      });
      expect(out, `${key} at ${width}`).toBe(0);
    }
  }
});

for (const width of [360, 390]) {
  test(`at ${width} the board follows a moved card, and the page stays where it was`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "One or two columns in the window.");
    await page.setViewportSize({ width, height: 844 });
    await open(page);
    await scrollTo(page, 250);
    for (const [transition, to] of [
      ["Start Progress", "In Progress"],
      ["Send to review", "In Review"],
      ["Approve", "Done"],
      ["Reopen", "In Progress"],
    ]) {
      const before = await page.evaluate(() => window.scrollY);
      await boardCard(page, "HRB-42").getByRole("button", { name: transition }).tap();
      await expect(column(page, to).locator('[data-card="HRB-42"]')).toBeVisible();
      await expect
        .poll(() =>
          boardCard(page, "HRB-42").evaluate((card) => {
            const { left, right } = card.getBoundingClientRect();
            return left >= 0 && right <= document.documentElement.clientWidth;
          }),
        )
        .toBe(true);
      expect(await page.evaluate(() => window.scrollY)).toBe(before);
    }
  });
}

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

  const titles = [
    "Say what needs doing.",
    "Everything about it stays on it.",
    "The project sets the rules.",
    "The people on it are told.",
  ];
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

  // They leave with Done: the list of everything stands under no status.
  await scrollTo(page, await page.locator("#everything").evaluate((list) => list.getBoundingClientRect().top + window.scrollY));
  for (const link of await heads.getByRole("link").all()) await expect(link).not.toBeInViewport();
  // The bar is the one thing that stays, where there is one that sticks.
  const wide = (page.viewportSize()?.width ?? 0) > 820;
  const signIn = page.getByRole("banner").getByRole("link", { name: "Sign in" });
  await (wide ? expect(signIn) : expect(signIn).not).toBeInViewport();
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

async function boardTouch(page: Page) {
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

  return { touch, glide };
}

test("a held card stays steady as the next lane scrolls under the finger in either direction", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The finger's gesture.");
  await open(page);
  const { touch, glide } = await boardTouch(page);
  await scrollTo(page, 250);
  const top = await page.evaluate(() => window.scrollY);
  const area = page.locator(".wl-board-scroll");
  const preview = page.locator(".drag-overlay-card");

  for (const [direction, to] of [[1, "In Progress"], [-1, "To Do"]] as const) {
    const card = (await boardCard(page, "HRB-42").boundingBox())!;
    // Grasp the leading edge. Most of the card still overlaps the old lane
    // when the finger has already reached its neighbour.
    const from = { x: card.x + (direction > 0 ? card.width - 42 : 42), y: card.y + 48 };
    const edge = { x: direction > 0 ? 364 : 26, y: from.y };
    await touch("touchStart", [from]);
    await expect(preview).toBeVisible();
    const left = await area.evaluate((node) => node.scrollLeft);
    await glide(from, edge);
    const samples = await area.evaluate(async (node) => {
      const ghost = document.querySelector(".drag-overlay-card")!;
      const frames = [];
      for (let i = 0; i < 12; i++) {
        await new Promise(requestAnimationFrame);
        const rect = ghost.getBoundingClientRect();
        frames.push({ left: node.scrollLeft, x: rect.x, right: rect.right });
      }
      return frames;
    });
    for (const [index, frame] of samples.entries()) {
      expect(direction * (frame.left - (samples[index - 1]?.left ?? left))).toBeGreaterThanOrEqual(0);
      expect(frame.x).toBeCloseTo(samples[0].x, 0);
      expect(frame.x).toBeGreaterThanOrEqual(-1);
      expect(frame.right).toBeLessThanOrEqual(391);
    }
    expect(direction * (samples.at(-1)!.left - left)).toBeGreaterThan(0);
    await expect(column(page, to)).toHaveClass(/is-over/);
    await touch("touchEnd", []);
    await expect(column(page, to).locator('[data-card="HRB-42"]')).toBeInViewport({ ratio: 1 });
    await expect(page.locator(".wl-board-line")).toContainText(`to ${to}`);
    await expect(area).toHaveCSS("scroll-snap-type", "x");
    expect(await page.evaluate(() => window.scrollY)).toBe(top);
  }
});

test("on a phone a finger drags a card after a hold, and scrolls the page without one", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The finger's gesture.");
  await open(page);
  const { touch, glide } = await boardTouch(page);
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
  // Dropped, it stands in the window whole, as a card moved by its button does.
  const dropped = (await boardCard(page, "HRB-42").boundingBox())!;
  expect(dropped.x).toBeGreaterThanOrEqual(0);
  expect(dropped.x + dropped.width).toBeLessThanOrEqual(390);

  // Back to the first column, and on past the next one.
  await page.locator(".wl-board-scroll").evaluate((area) => {
    area.scrollLeft = 190;
  });
  const other = (await boardCard(page, "HRB-45").boundingBox())!;
  const start = { x: Math.max(other.x, 0) + 45, y: other.y + 60 };
  await touch("touchStart", [start]);
  await page.waitForTimeout(350);
  // Held at the right edge, the board runs on to the columns after the next.
  await glide(start, { x: 384, y: start.y });
  await expect
    .poll(() => column(page, "Done").evaluate((lane) => lane.getBoundingClientRect().left), { timeout: 10_000 })
    .toBeLessThan(200);
  await glide({ x: 384, y: start.y }, { x: 300, y: start.y });
  await touch("touchEnd", []);
  await expect(page.locator(".wl-board-line")).toHaveText(/^HRB-45 You moved To Do to (In Review|Done)$/);
  await expect(page.locator(".wl-board-line")).toBeInViewport({ ratio: 1 });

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

test("on a phone HRB-42 stays under the heads while the form changes it, and covers nothing that has the focus", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "One column: beside the form there is no room for the card.");
  for (const height of [640, 844]) {
    await page.setViewportSize({ width: 390, height });
    await open(page);
    const card = page.locator("#to-do .wl-card");
    const heads = page.locator(".wl-heads");
    const form = page.locator("#to-do");
    const below = () =>
      page.evaluate(() => {
        const edge = document.querySelector("#to-do .wl-lane")!.getBoundingClientRect().bottom;
        const focused = document.activeElement!.closest("label")!.getBoundingClientRect();
        return { top: focused.top - edge, bottom: window.innerHeight - focused.bottom };
      });

    // Down the form and back up, by the keyboard alone.
    await form.getByRole("group", { name: "Type" }).getByRole("radio", { name: "Bug" }).focus();
    const steps = [...Array(7).fill("Tab"), ...Array(7).fill("Shift+Tab")];
    for (const key of steps) {
      await page.keyboard.press(key);
      await expect.poll(async () => (await below()).top, { message: `${key} at ${height}` }).toBeGreaterThanOrEqual(0);
      await expect.poll(async () => (await below()).bottom).toBeGreaterThanOrEqual(0);
    }

    await scrollTo(
      page,
      await form.getByRole("radio", { name: "Low" }).evaluate((input) => input.getBoundingClientRect().top + window.scrollY - 400),
    );
    await form.locator("label").filter({ has: page.getByRole("radio", { name: "Low" }) }).tap();
    await expect(card).toBeInViewport({ ratio: 1 });
    await expect(card.locator(".priority-bars")).toHaveAttribute("title", "Low priority");
    expect((await card.boundingBox())!.y).toBeGreaterThanOrEqual((await heads.boundingBox())!.y + 40);
    // Held, it draws the edge the form goes under.
    await expect(page.locator("#to-do .wl-lane")).toHaveAttribute("data-held", "");
  }

  // In a window too low for both, the card goes by with the page.
  await page.setViewportSize({ width: 390, height: 600 });
  await expect(page.locator("#to-do .wl-lane")).toHaveCSS("position", "static");
});

test("draws the edge under HRB-42 only while the heads hold it", async ({ page }) => {
  await open(page);
  const lane = page.locator("#to-do .wl-lane");
  const heads = () => page.locator(".wl-heads").evaluate((element) => element.getBoundingClientRect().height);
  for (const { width, height, holds } of [
    { width: 390, height: 844, holds: true },
    { width: 820, height: 900, holds: true },
    { width: 1079, height: 900, holds: true },
    { width: 390, height: 600, holds: false },
    { width: 1440, height: 900, holds: false },
  ]) {
    await page.setViewportSize({ width, height });
    await scrollTo(page, 0);
    const top = await lane.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
    const stop = (await heads()) + (width > 820 ? 52 : 0);
    const at = `${width}×${height}`;
    for (const above of [300, 10]) {
      await scrollTo(page, top - stop - above);
      await expect(lane, `${at}, ${above} short of the heads`).not.toHaveAttribute("data-held");
    }
    await scrollTo(page, top - stop + 40);
    await (holds ? expect(lane, at) : expect(lane, at).not).toHaveAttribute("data-held");
  }
});

test("offers a phone the next step at the end of Done, and only a phone", async ({ page, isMobile }) => {
  await open(page);
  const action = page.locator("#done").getByRole("link", { name: "Get started", exact: true });
  await expect(action).toHaveCount(isMobile ? 1 : 0);
});

test("says where Mark hears as his switches are turned", async ({ page }) => {
  await open(page);
  const done = page.locator("#done");
  const telegram = done.getByRole("switch", { name: "Telegram" });
  await expect(telegram).toHaveAccessibleDescription("Mark Lee");
  await telegram.click();
  await expect(telegram).toBeChecked();
  await expect(done.locator(".is-channels figcaption")).toHaveText("Mark’s settings. He hears in Ladzu, by email and in Telegram.");
  // Both captions stand at one height where the two panels stand side by side.
  for (const width of [640, 820, 1080, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const tops = await done
      .locator("figcaption")
      .evaluateAll((captions) => captions.map((caption) => caption.getBoundingClientRect().top));
    expect(Math.abs(tops[0] - tops[1]), `at ${width}`).toBeLessThan(1);
  }
});

for (const width of [320, 390]) {
  test(`at ${width} with the text doubled the bar wraps, and nothing in it breaks or runs out`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "A phone's bar.");
    await page.setViewportSize({ width, height: 844 });
    await open(page);
    const bar = await page.getByRole("banner").evaluate((header) => {
      const named = [...header.querySelectorAll<HTMLElement>(".logo-text, .wl-sign-in, .secondary-button")];
      const sizes = named.map((element) => parseFloat(getComputedStyle(element).fontSize));
      named.forEach((element, index) => (element.style.fontSize = `${sizes[index] * 2}px`));
      const right = header.getBoundingClientRect().right;
      const whole = header.getBoundingClientRect();
      return named.map((element) => {
        const box = element.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        return {
          lines: new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size,
          inside: box.left >= 0 && box.right <= right && box.top >= whole.top && box.bottom <= whole.bottom,
        };
      });
    });
    expect(bar).toEqual(Array(3).fill({ lines: 1, inside: true }));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
}

/** The list's groups with how many entries each has, in their order. */
const GROUPS: readonly (readonly [string, number])[] = [
  ["Board", 5],
  ["Issue", 13],
  ["Project", 6],
  ["Company", 6],
  ["You", 5],
  ["AI and API", 6],
];
const ROW = 48;

const everything = (page: Page) => page.locator("#everything");

const groupRow = (page: Page, name: string) =>
  everything(page).getByRole("button", { name: new RegExp(`^${name} \\d+ entries$`) });

/** Each group's row, by where its top is in the window, and where its entries begin. */
const rowsAt = (page: Page) =>
  everything(page).evaluate((list) =>
    [...list.querySelectorAll("h3")].map((row) => ({
      top: Math.round(row.getBoundingClientRect().top),
      entries: Math.round(row.nextElementSibling!.getBoundingClientRect().top),
    })),
  );

/** With the end of the list `fromTop` below the top of the window. */
const scrollToListEnd = async (page: Page, fromTop: number) =>
  scrollTo(
    page,
    await everything(page).evaluate((list, offset) => list.getBoundingClientRect().bottom + window.scrollY - offset, fromTop),
  );

const STACKED = GROUPS.map((_, index) => index * ROW);

test.describe("the list in one column", () => {
  test.beforeEach(({ isMobile }) => test.skip(!isMobile, "One column is a phone's."));

  test("is closed by group but for the first, in about a screen, and opens and closes a group at a time", async ({ page }) => {
    await open(page);
    await expect(everything(page).getByRole("button")).toHaveText(GROUPS.map(([name, count]) => `${name} ${count} entries`));
    for (const [name] of GROUPS) {
      await expect(groupRow(page, name)).toHaveAttribute("aria-expanded", String(name === "Board"));
      expect((await groupRow(page, name).boundingBox())!.height).toBeGreaterThanOrEqual(ROW);
    }
    expect((await everything(page).boundingBox())!.height).toBeLessThanOrEqual(844);
    await expect(everything(page).getByText("Drag and drop")).toBeVisible();
    await expect(everything(page).getByText("Work log")).toBeHidden();

    await groupRow(page, "Issue").tap();
    await expect(groupRow(page, "Issue")).toHaveAttribute("aria-expanded", "true");
    await expect(everything(page).getByText("Work log")).toBeVisible();
    // The others are as they were.
    await expect(everything(page).getByText("Drag and drop")).toBeVisible();
    await groupRow(page, "Board").tap();
    await expect(everything(page).getByText("Drag and drop")).toBeHidden();
    await expect(everything(page).getByText("Work log")).toBeVisible();

    // A name is a heading still, and what its row opens is what it says it does.
    const issue = everything(page).getByRole("heading", { level: 3, name: "Issue 13 entries" });
    const opens = await issue.getByRole("button").getAttribute("aria-controls");
    await expect(page.locator(`[id="${opens}"] dt`)).toHaveCount(13);
  });

  test("opens and closes from the keyboard, with focus on the row", async ({ page }) => {
    await open(page);
    await groupRow(page, "Board").focus();
    await page.keyboard.press("Tab");
    await expect(groupRow(page, "Issue")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(groupRow(page, "Issue")).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Space");
    await expect(groupRow(page, "Issue")).toHaveAttribute("aria-expanded", "false");
    await expect(groupRow(page, "Issue")).toBeFocused();
    // The ring is the band's, from edge to edge, and not over the name.
    const ring = everything(page).getByRole("heading", { level: 3, name: /^Issue/ });
    await expect(ring).toHaveCSS("outline-style", "solid");
    await expect(groupRow(page, "Issue")).toHaveCSS("outline-style", "none");
    expect((await ring.boundingBox())!).toMatchObject({ x: 0, width: 390 });
  });

  for (const width of [360, 390]) {
    test(`at ${width} the passed rows stack under one another and leave together`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await open(page);
      await groupRow(page, "Issue").tap();
      await groupRow(page, "AI and API").tap();

      // Between two groups' entries: the passed two are held, the edge is under the second alone.
      await scrollTo(page, await everything(page).getByText("Work log").evaluate((term) => term.getBoundingClientRect().top + window.scrollY - 200));
      const rows = await rowsAt(page);
      expect(rows.slice(0, 2).map(({ top }) => top)).toEqual([0, ROW]);
      expect(rows[2].top).toBeGreaterThan(2 * ROW);
      await expect(everything(page).locator("h3[data-held]")).toHaveText(["Issue"].map((name) => new RegExp(name)));
      // The page's own heads are gone, and what is at a row's place is the row.
      await expect(page.locator(".wl-heads")).not.toBeInViewport();
      for (const index of [0, 1]) {
        expect(
          await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.closest("h3")?.textContent, [width / 2, (index + 0.5) * ROW]),
        ).toContain(GROUPS[index][0]);
      }

      await scrollToListEnd(page, 6 * ROW + 60);
      expect((await rowsAt(page)).map(({ top }) => top)).toEqual(STACKED);
      await scrollToListEnd(page, 6 * ROW - 100);
      expect((await rowsAt(page)).map(({ top }) => top)).toEqual(STACKED.map((top) => top - 100));
    });
  }

  test("a press on a held row begins its group right under the rows above it", async ({ page }) => {
    await open(page);
    for (const [name] of GROUPS.slice(1)) await groupRow(page, name).tap();
    for (const [index, [name]] of GROUPS.entries()) {
      for (const expanded of ["false", "true"]) {
        await scrollToListEnd(page, 400);
        // Held: with everything open, every row is.
        if (expanded === "false") expect((await rowsAt(page)).map(({ top }) => top)).toEqual(STACKED);
        // The press alone is measured. Focus given by a script scrolls smoothly on its own, to clear
        // `scroll-padding-top`, and a tick of that landing after the press moves the page by a pixel or two.
        await groupRow(page, name).evaluate((row) => row.focus({ preventScroll: true }));
        await page.keyboard.press("Enter");
        await expect(groupRow(page, name)).toHaveAttribute("aria-expanded", expanded);
        await expect(groupRow(page, name)).toBeFocused();
        // Where the browser would have moved the page after the press, it has by now.
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        const { top, entries } = (await rowsAt(page))[index];
        // To the pixel a page scrolls by; the last group closed is the end of the list, which takes the stack up with it by less.
        expect(Math.abs(entries - top - ROW), `${name}, aria-expanded ${expanded}`).toBeLessThanOrEqual(1);
        expect(top).toBeGreaterThanOrEqual(index * ROW - 1);
        // The last rows have less page under them than the window is tall: they stop where it ends.
        if (index < 4) expect(top).toBe(index * ROW);
      }
    }
  });

  test("holds no row where the stack would take more than half of the window", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 576 });
    await open(page);
    await groupRow(page, "AI and API").tap();
    await scrollToListEnd(page, 400);
    expect((await rowsAt(page)).map(({ top }) => top)).toEqual(STACKED);
    expect(GROUPS.length * ROW).toBeLessThanOrEqual(576 / 2);

    await page.setViewportSize({ width: 390, height: 575 });
    await scrollToListEnd(page, 400);
    for (const { top, entries } of await rowsAt(page)) expect(entries - top).toBe(ROW);
    await expect(groupRow(page, "Board")).not.toBeInViewport();

    // On its side a phone is wide enough for two columns: nothing folds and nothing is held.
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(everything(page).getByRole("button")).toHaveCount(0);
    await scrollToListEnd(page, 300);
    await expect(everything(page).getByRole("heading", { level: 3, name: "Board" })).not.toBeInViewport();
  });

  test("without the script is open, every group of it", async ({ page, browser }) => {
    await open(page);
    // As drawn and before anybody pressed anything, which is what the build prints.
    const html = await page.content();
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    const still = await context.newPage();
    await still.setContent(html);
    await expect(everything(still).getByRole("button")).toHaveCount(0);
    for (const [name] of GROUPS) await expect(everything(still).getByRole("heading", { level: 3, name, exact: true })).toBeVisible();
    const entries = everything(still).locator("dt");
    await expect(entries).toHaveCount(GROUPS.reduce((sum, [, count]) => sum + count, 0));
    for (const entry of await entries.all()) await expect(entry).toBeVisible();
    await context.close();
  });

  test("a link to it opens at its heading", async ({ page }) => {
    await page.goto(`${LANDING}#everything`);
    await expect(page.locator("html")).toHaveAttribute("data-settled", "");
    await expect(page.getByRole("heading", { level: 2, name: "All of it, in one list." })).toBeInViewport();
    await expect(groupRow(page, "Board")).toBeInViewport();
  });
});

test("from two columns up the list is open and has nothing to press", async ({ page }) => {
  await open(page);
  for (const width of [640, 768, 1080, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(everything(page).getByRole("button")).toHaveCount(0);
    await expect(everything(page).getByRole("heading", { level: 3 })).toHaveText(GROUPS.map(([name]) => new RegExp(`^${name}`)));
    await expect(everything(page).getByRole("heading", { level: 3, name: "AI and API", exact: true })).toBeVisible();
    for (const term of ["Drag and drop", "Work log", "Tools that write"]) await expect(everything(page).getByText(term)).toBeVisible();
  }
});

const themeSwitch = (page: Page) => page.getByRole("button", { name: /^Switch to (light|dark) theme$/ });

/** The landing's own key and the product's. */
const storedThemes = (page: Page) =>
  page.evaluate(() => ["taska.welcomeTheme", "taska.theme"].map((key) => window.localStorage.getItem(key)));

/** Which of the switch's two icons is drawn: the moon offers dark, the sun light. */
const drawnIcon = (page: Page) =>
  themeSwitch(page).evaluate((button) =>
    ["moon", "sun"].filter((icon) => button.querySelector(`.wl-theme-${icon}`)!.getBoundingClientRect().width > 0),
  );

test.describe("on a dark system", () => {
  test.use({ colorScheme: "dark" });

  test("is light until the bar's switch is pressed, and keeps the choice", async ({ page }) => {
    await open(page);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");
    await expect(html).toHaveCSS("color-scheme", "light");
    await expect(themeSwitch(page)).toHaveCount(1);
    await expect(page.getByRole("banner").getByRole("button", { name: "Switch to dark theme" })).toBeVisible();
    expect(await drawnIcon(page)).toEqual(["moon"]);
    expect(await storedThemes(page)).toEqual([null, null]);

    // By keyboard: after the logo, before «Sign in».
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(themeSwitch(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("button", { name: "Switch to light theme" })).toBeFocused();
    expect(await drawnIcon(page)).toEqual(["sun"]);
    expect(await storedThemes(page)).toEqual(["dark", "dark"]);

    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "dark");
    expect(await drawnIcon(page)).toEqual(["sun"]);
    await page.getByRole("button", { name: "Switch to light theme" }).click();
    await expect(html).toHaveAttribute("data-theme", "light");
    expect(await storedThemes(page)).toEqual(["light", "light"]);
  });

  // The product stores the theme it opens in, which is the system's: no choice of the reader's.
  test("is light again after a visit to the product, which is dark", async ({ page }) => {
    await open(page);
    await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => storedThemes(page)).toEqual([null, "dark"]);
    await open(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await drawnIcon(page)).toEqual(["moon"]);
  });
});

test("takes a theme chosen on it into the product", async ({ page }) => {
  await open(page);
  await themeSwitch(page).click();
  await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

for (const width of [320, 360, 390]) {
  test(`at ${width} the bar is one line, with 44 under a finger for each of its three`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "A phone's bar.");
    await page.setViewportSize({ width, height: 844 });
    await open(page);
    const bar = page.getByRole("banner");
    const controls = [bar.getByRole("link", { name: /top of the page$/ }), themeSwitch(page)];
    for (const name of ["Sign in", "Get started"]) controls.push(bar.getByRole("link", { name, exact: true }));
    const boxes = await Promise.all(controls.map(async (control) => (await control.boundingBox())!));
    for (const [index, box] of boxes.entries()) {
      expect(Math.abs(box.y + box.height / 2 - 26)).toBeLessThan(1);
      if (index > 0) expect(box.x).toBeGreaterThanOrEqual(boxes[index - 1].x + boxes[index - 1].width + 8);
    }
    expect(boxes[3].x + boxes[3].width).toBeLessThanOrEqual(width - 16);
    // The switch's area is wider than it is drawn, and ends before its neighbours begin.
    const reach = await controls[1].evaluate((button) => -parseFloat(getComputedStyle(button, "::after").right));
    expect(boxes[1].width + 2 * reach).toBeGreaterThanOrEqual(44);
    expect(boxes[1].x + boxes[1].width + reach).toBeLessThanOrEqual(boxes[2].x);
    expect(boxes[1].x - reach).toBeGreaterThanOrEqual(boxes[0].x + boxes[0].width);

    // What a finger hits: each of the three for 44 about its middle and to its own edges.
    for (const [index, control] of controls.entries()) {
      if (index === 0) continue;
      const missed = await control.evaluate((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        const [x, y] = [(left + right) / 2, (top + bottom) / 2];
        const points = [
          [x - 21.5, y],
          [x + 21.5, y],
          [x, y - 21.5],
          [x, y + 21.5],
          [left + 0.5, y],
          [right - 0.5, y],
        ];
        return points.filter(([px, py]) => !element.contains(document.elementFromPoint(px, py)));
      });
      expect(missed).toEqual([]);
    }
  });
}

test.describe("with no script", () => {
  test.use({ javaScriptEnabled: false });

  // The dev server prints nothing into the page; this is the half of «no
  // script» the stylesheet and the head own. The printed page itself is
  // checked by the unit suite and by CI's build step.
  test("the page still has its name and its description", async ({ page }) => {
    await page.goto(LANDING);
    await expect(page).toHaveTitle("Ladzu: track work with less noise");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /^Ladzu is an issue tracker/);
  });
});
