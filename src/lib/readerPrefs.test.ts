import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialTheme, THEME_STORAGE_KEY } from "../hooks/useTheme";
import {
  BOARD_DONE_WINDOW_KEY,
  boardColumnsPreference,
  currentPreference,
  issueDetailsPreference,
  normalizeBoardDoneWindow,
  rememberBoardDoneWindow,
  setPreference,
  storedBoardDoneWindow,
  storedPreference,
  subscribePreferences,
} from "./readerPrefs";

const root = document.documentElement;

const clearAttributes = () => {
  root.removeAttribute("data-theme");
  root.removeAttribute("data-issue-details");
  root.removeAttribute("data-board-columns");
};

/** Storage that refuses every call, as private mode or a policy can. */
const refuseStorage = () => {
  const refuse = () => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(refuse);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(refuse);
};

beforeEach(() => {
  window.localStorage.clear();
  clearAttributes();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  clearAttributes();
});

describe("the reader's appearance preferences", () => {
  it("default to the side panel and left-aligned columns", () => {
    expect(storedPreference(issueDetailsPreference)).toBe("side");
    expect(storedPreference(boardColumnsPreference)).toBe("left");
    expect(currentPreference(issueDetailsPreference)).toBe("side");
    expect(currentPreference(boardColumnsPreference)).toBe("left");
  });

  it("read a stored choice, and treat a value they do not know as the default", () => {
    window.localStorage.setItem("taska.issueDetails", "centered");
    window.localStorage.setItem("taska.boardColumns", "centered");
    expect(storedPreference(issueDetailsPreference)).toBe("centered");
    expect(storedPreference(boardColumnsPreference)).toBe("centered");

    window.localStorage.setItem("taska.issueDetails", "floating");
    window.localStorage.setItem("taska.boardColumns", "right");
    expect(storedPreference(issueDetailsPreference)).toBe("side");
    expect(storedPreference(boardColumnsPreference)).toBe("left");

    // An attribute somebody else wrote is read on the same terms.
    root.dataset.issueDetails = "modal";
    expect(currentPreference(issueDetailsPreference)).toBe("side");
  });

  it("apply a choice on <html> at once, remember it, and tell their subscribers", () => {
    const heard = vi.fn();
    const unsubscribe = subscribePreferences(heard);

    setPreference(issueDetailsPreference, "centered");
    setPreference(boardColumnsPreference, "centered");

    expect(root.dataset.issueDetails).toBe("centered");
    expect(root.dataset.boardColumns).toBe("centered");
    expect(window.localStorage.getItem("taska.issueDetails")).toBe("centered");
    expect(window.localStorage.getItem("taska.boardColumns")).toBe("centered");
    expect(currentPreference(issueDetailsPreference)).toBe("centered");
    expect(heard).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("survive storage that throws: the default on read, and the choice still applied on write", () => {
    refuseStorage();

    expect(storedPreference(issueDetailsPreference)).toBe("side");
    expect(() => setPreference(issueDetailsPreference, "centered")).not.toThrow();
    // Not remembered — and still in force for this page, because the
    // attribute is where the page reads it.
    expect(root.dataset.issueDetails).toBe("centered");
    expect(currentPreference(issueDetailsPreference)).toBe("centered");
    // The theme's reader is guarded the same way: no stored choice, so the
    // system's (jsdom's stub reports none, which is light).
    expect(initialTheme()).toBe("light");
  });
});

/**
 * The board's Done window (TAS-532, DESIGN.md §4.13): a reader pref on the
 * same storage rules, read by the board when it sets up its state, and not on
 * `<html>` at all.
 */
describe("the board's Done window", () => {
  it("is «2 weeks» by default and for a value it does not know, and reads a stored «All»", () => {
    expect(BOARD_DONE_WINDOW_KEY).toBe("taska.boardDoneWindow");
    expect(storedBoardDoneWindow()).toBe("2w");
    window.localStorage.setItem("taska.boardDoneWindow", "all");
    expect(storedBoardDoneWindow()).toBe("all");
    for (const unknown of ["4w", "ALL", "", "2 weeks"]) {
      window.localStorage.setItem("taska.boardDoneWindow", unknown);
      expect(storedBoardDoneWindow()).toBe("2w");
    }
    expect(normalizeBoardDoneWindow(undefined)).toBe("2w");
    expect(normalizeBoardDoneWindow("all")).toBe("all");
  });

  it("remembers a choice, and is not mirrored on <html>", () => {
    rememberBoardDoneWindow("all");
    expect(window.localStorage.getItem("taska.boardDoneWindow")).toBe("all");
    expect(storedBoardDoneWindow()).toBe("all");
    rememberBoardDoneWindow("2w");
    expect(window.localStorage.getItem("taska.boardDoneWindow")).toBe("2w");
    expect(Object.keys(root.dataset)).toEqual([]);
  });

  it("survives storage that throws: «2 weeks» on read, and a write that costs only the remembering", () => {
    refuseStorage();
    expect(storedBoardDoneWindow()).toBe("2w");
    expect(() => rememberBoardDoneWindow("all")).not.toThrow();
  });
});

/**
 * The inline script in index.html applies all three before the first paint
 * (ruling 2, TAS-380). It cannot import the modules above, so it repeats their
 * keys and defaults; this runs it, as the browser would, against every case
 * they cover — and fails the day one of the two copies moves without the other.
 */
describe("the inline script in index.html", () => {
  const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
  const head = html.slice(0, html.indexOf("</head>"));
  const inline = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, body]) => body);

  const runScript = () => {
    expect(inline).toHaveLength(1);
    new Function(inline[0])();
  };

  it("sits in <head>, before the stylesheets and the app", () => {
    expect(head.indexOf("<script>")).toBeGreaterThan(-1);
    expect(head.indexOf("<script>")).toBeLessThan(head.indexOf("<link"));
  });

  it.each([
    [{}, { theme: "light", issueDetails: "side", boardColumns: "left" }],
    [
      { [THEME_STORAGE_KEY]: "dark", "taska.issueDetails": "centered", "taska.boardColumns": "centered" },
      { theme: "dark", issueDetails: "centered", boardColumns: "centered" },
    ],
    [
      { [THEME_STORAGE_KEY]: "sepia", "taska.issueDetails": "floating", "taska.boardColumns": "right" },
      { theme: "light", issueDetails: "side", boardColumns: "left" },
    ],
  ])("puts what the modules would read on <html> (%o)", (stored, expected) => {
    Object.entries(stored).forEach(([key, value]) => window.localStorage.setItem(key, value));
    runScript();
    expect(root.dataset.theme).toBe(expected.theme);
    expect(root.dataset.issueDetails).toBe(expected.issueDetails);
    expect(root.dataset.boardColumns).toBe(expected.boardColumns);
    // And the modules agree with it.
    expect(initialTheme()).toBe(expected.theme);
    expect(storedPreference(issueDetailsPreference)).toBe(expected.issueDetails);
    expect(storedPreference(boardColumnsPreference)).toBe(expected.boardColumns);
  });

  it("follows the system's dark preference on a first visit", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) => ({ matches: query === "(prefers-color-scheme: dark)", media: query }) as MediaQueryList,
    );
    runScript();
    expect(root.dataset.theme).toBe("dark");
    expect(initialTheme()).toBe("dark");
  });

  // §4.13: the Done window is read by the board itself, so no CSS waits on it.
  it("leaves the board's Done window alone", () => {
    window.localStorage.setItem("taska.boardDoneWindow", "all");
    runScript();
    expect(inline[0]).not.toContain("boardDoneWindow");
    expect(Object.keys(root.dataset).sort()).toEqual(["boardColumns", "issueDetails", "theme"]);
  });

  it("still sets every attribute when storage throws", () => {
    refuseStorage();
    expect(runScript).not.toThrow();
    expect(root.dataset.theme).toBe("light");
    expect(root.dataset.issueDetails).toBe("side");
    expect(root.dataset.boardColumns).toBe("left");
  });
});

/**
 * Taska Admin's page (TAS-526) carries the product's theme rule — its key, its
 * values, the system's when nothing is stored — so the two on one origin agree.
 * The landing (TAS-611, DESIGN.md §5.11) is light unless the reader chose dark
 * on it, under a key of its own. Both set only the theme: the issue panel and
 * the board's columns are the product's.
 */
describe.each([
  ["admin/index.html", THEME_STORAGE_KEY, "dark"],
  ["welcome/index.html", "taska.welcomeTheme", "light"],
])("the inline script in %s", (page, key, onDarkSystem) => {
  const html = readFileSync(resolve(process.cwd(), page), "utf8");
  const head = html.slice(0, html.indexOf("</head>"));
  const inline = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, body]) => body);

  const runScript = () => {
    expect(inline).toHaveLength(1);
    new Function(inline[0])();
  };

  it("sits in <head>, before the stylesheets and the app", () => {
    expect(head.indexOf("<script>")).toBeGreaterThan(-1);
    expect(head.indexOf("<script>")).toBeLessThan(head.indexOf("<link"));
  });

  it.each([
    [null, "light"],
    ["light", "light"],
    ["dark", "dark"],
    ["sepia", "light"],
  ])("puts the reader's theme on <html>, and nothing else (%o)", (stored, expected) => {
    if (stored) window.localStorage.setItem(key, stored);
    runScript();
    expect(root.dataset.theme).toBe(expected);
    if (key === THEME_STORAGE_KEY) expect(initialTheme()).toBe(expected);
    expect(Object.keys(root.dataset)).toEqual(["theme"]);
  });

  it(`is ${onDarkSystem} on a first visit from a dark system, and stores nothing`, () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) => ({ matches: query === "(prefers-color-scheme: dark)", media: query }) as MediaQueryList,
    );
    runScript();
    expect(root.dataset.theme).toBe(onDarkSystem);
    expect(window.localStorage).toHaveLength(0);
  });

  // What the browser paints with no script, or before the stylesheet is in.
  it("offers the browser the schemes it can open in", () => {
    const schemes = onDarkSystem === "dark" ? "light dark" : "light";
    expect(head).toContain(`<meta name="color-scheme" content="${schemes}" />`);
  });

  it("still sets the theme when storage throws", () => {
    refuseStorage();
    expect(runScript).not.toThrow();
    expect(root.dataset.theme).toBe("light");
  });
});

it("the landing does not take the product's stored theme for a choice", () => {
  window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
  const [, script] = readFileSync(resolve(process.cwd(), "welcome/index.html"), "utf8").match(/<script>([\s\S]*?)<\/script>/)!;
  new Function(script)();
  expect(root.dataset.theme).toBe("light");
});

describe("what a search engine is told", () => {
  const headOf = (page: string) => {
    const html = readFileSync(resolve(process.cwd(), page), "utf8");
    return html.slice(0, html.indexOf("</head>"));
  };

  it("asks search engines not to index the console and offers no link preview", () => {
    const head = headOf("admin/index.html");
    expect(head).toContain('<meta name="robots" content="noindex" />');
    expect(head).not.toMatch(/og:|twitter:/);
    // Vite supplies the configured name; brandSurface.test.tsx checks the transformed head.
    expect(head).toContain("<title>%TASKA_PRODUCT_NAME% Admin</title>");
  });

  // For as long as docs/ai/API-DIVERGENCE.md «TAS-611» is open; the rest of
  // the landing's head is src/welcome/printedPage.test.ts's.
  it("keeps the landing out of their results too, until what it says holds on the stand", () => {
    expect(headOf("welcome/index.html")).toContain('<meta name="robots" content="noindex" />');
  });
});
