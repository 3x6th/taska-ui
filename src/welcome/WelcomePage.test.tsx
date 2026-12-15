import { act, fireEvent, render as mount, screen, within } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { brand } from "../lib/brand";
import { render } from "./prerender";
import { WelcomePage } from "./WelcomePage";

/** The name this run's environment gives the page; printedPage.test.ts is about which that is. */
const HERE = `In ${brand().name}`;
const page = <WelcomePage signInUrl="/login" startUrl="/login?tab=signup" />;

/** The page as the build prints it, parsed. */
const printed = () => new DOMParser().parseFromString(`<div id="root">${render()}</div>`, "text/html");

const SECTIONS = [
  "Say what needs doing.",
  "Everything about it stays on it.",
  "Hand it to your AI app.",
  "The project sets the rules.",
  "The people on it are told.",
  "All of it, in one list.",
  "What needs doing?",
];

afterEach(() => vi.restoreAllMocks());

describe("the page the build prints", () => {
  it("has one h1, every section's heading and both ways in, with no window to ask", () => {
    const html = printed();
    expect([...html.querySelectorAll("h1")].map((heading) => heading.textContent)).toEqual(["Track work with less noise."]);
    expect([...html.querySelectorAll("h2")].map((heading) => heading.textContent)).toEqual(SECTIONS);
    const links = [...html.querySelectorAll<HTMLAnchorElement>("a.primary-button, a.secondary-button, .wl-sign-in")];
    for (const [name, href, count] of [
      ["Sign in", "/login", 1],
      ["Get started", "/login?tab=signup", 4],
    ] as const) {
      const named = links.filter((link) => link.textContent === name);
      expect(named.map((link) => link.getAttribute("href"))).toEqual(Array(count).fill(href));
    }
  });

  it("holds HRB-42 once in each of the four chapters, and no travelling card", () => {
    const html = printed();
    for (const id of ["to-do", "in-progress", "in-review", "done"]) {
      const cards = [...html.querySelectorAll(`#${id} .wl-card`)].filter((card) => !card.closest('[aria-hidden="true"]'));
      expect(cards).toHaveLength(1);
      expect(cards[0].textContent).toContain("Ticket scans twice at the gate");
    }
    expect(html.querySelector(".wl-rail")).toBeNull();
  });

  it("names its transitions on links that lead to the next chapter", () => {
    const html = printed();
    const strips = [...html.querySelectorAll<HTMLAnchorElement>(".wl-strip a")];
    expect(strips.map((link) => [link.firstChild?.textContent, link.getAttribute("href")])).toEqual([
      ["Start Progress", "#in-progress"],
      ["Send to review", "#in-review"],
      ["Approve", "#done"],
    ]);
    for (const link of html.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
      expect(html.querySelector(link.getAttribute("href")!)).not.toBeNull();
    }
  });

  it("says why the board goes anywhere and the drawn path does not, first in In Review's notes", () => {
    const notes = [...printed().querySelectorAll("#in-review .wl-rules-notes p")].map((note) => note.textContent);
    expect(notes).toHaveLength(3);
    expect(notes[0]).toBe(
      "The board at the top lets a card go anywhere. A project can keep to a path like this one instead.",
    );
  });

  it("holds every entry of the list, whichever groups a phone has closed", () => {
    const list = printed().querySelector("#everything")!;
    const groups = [...list.querySelectorAll(".wl-all-group")];
    expect(groups.map((group) => group.querySelector(".wl-all-name")!.textContent)).toEqual([
      "Board",
      "Issue",
      "Project",
      "Company",
      "You",
      "AI and API",
    ]);
    for (const group of groups) {
      const entries = group.querySelectorAll("dl > div").length;
      expect(group.querySelector("h3 > button")!.textContent).toBe(`${group.querySelector(".wl-all-name")!.textContent} ${entries} entries`);
    }
    expect(list.querySelectorAll("[hidden]")).toHaveLength(0);
  });

  it("has one theme switch, in the bar, with both icons for the stylesheet to choose from", () => {
    const html = printed();
    const switches = [...html.querySelectorAll('button[aria-label^="Switch to"]')];
    expect(switches.map((button) => button.getAttribute("aria-label"))).toEqual(["Switch to dark theme"]);
    expect(switches[0].closest("header")).not.toBeNull();
    expect(switches[0].nextElementSibling!.textContent).toBe("Sign in");
    expect(switches[0].querySelectorAll(".wl-theme-moon, .wl-theme-sun")).toHaveLength(2);
  });

  it("is hydrated without a word in the console", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    document.documentElement.dataset.theme = "dark";
    const root = document.createElement("div");
    root.innerHTML = render();
    document.body.append(root);
    const app = await act(async () => hydrateRoot(root, page));
    expect(errors).not.toHaveBeenCalled();
    expect(warnings).not.toHaveBeenCalled();
    // The reader's theme arrives after the first render, which is everybody's.
    expect(within(root).getByRole("button", { name: "Switch to light theme" })).toBeInTheDocument();
    act(() => app.unmount());
    root.remove();
    delete document.documentElement.dataset.theme;
  });
});

describe("what a reader can do on the page", () => {
  it("moves the selected card by its transition and keeps focus on it", () => {
    mount(page);
    const column = (name: string) => screen.getByRole("region", { name: `${name} column` });
    fireEvent.click(within(column("To Do")).getByRole("button", { name: "Start Progress" }));
    const card = within(column("In Progress")).getByRole("button", { name: "HRB-42 Ticket scans twice at the gate" });
    expect(card).toHaveFocus();
    expect(card).toHaveAttribute("aria-expanded", "true");
    expect(document.querySelector(".wl-board-line")).toHaveTextContent("HRB-42 You moved To Do to In Progress");
  });

  it("changes HRB-42 in this chapter and the later ones, and not on the board", () => {
    mount(page);
    const type = (root: ParentNode) => root.querySelector(".issue-type-label")?.textContent;
    fireEvent.click(screen.getByRole("radio", { name: "Story" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "safety" }));
    for (const id of ["to-do", "in-progress", "in-review", "done"]) {
      const card = document.querySelector(`#${id} .wl-card`)!;
      expect(type(card)).toBe("Story");
      expect(card).toHaveTextContent("safety");
    }
    expect(type(document.querySelector('[data-card="HRB-42"]')!)).toBe("Bug");
  });

  it("paints the chosen type alone, and takes the shape away while an icon is chosen", () => {
    mount(page);
    const chip = () => document.querySelector<HTMLElement>("#done .wl-card .type-chip")!;
    expect(chip()).toHaveClass("is-circle");
    fireEvent.click(screen.getByRole("radio", { name: "Flag" }));
    expect(chip()).toHaveClass("is-icon");
    expect(screen.getByRole("group", { name: "Shape" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Task" }));
    expect(chip()).toHaveClass("is-square");
    expect(screen.getByRole("group", { name: "Shape" })).toBeEnabled();
  });

  it("puts a status into the workflow and takes it out again", () => {
    mount(page);
    const add = screen.getByRole("button", { name: "QA" });
    expect(screen.queryByText("Send to QA")).not.toBeInTheDocument();
    fireEvent.click(add);
    expect(add).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Send to QA")).toBeInTheDocument();
    fireEvent.click(add);
    expect(screen.queryByText("Send to QA")).not.toBeInTheDocument();
  });

  it("says where Mark hears, by the product's own switches", () => {
    mount(page);
    const said = () => document.querySelector(".is-channels figcaption")!.textContent;
    const channel = (name: string) => screen.getByRole("switch", { name });
    expect([HERE, "Email", "Telegram"].map((name) => channel(name).getAttribute("aria-checked"))).toEqual([
      "true",
      "true",
      "false",
    ]);
    expect(said()).toBe(`Mark’s settings. He hears in ${brand().name} and by email.`);
    fireEvent.click(channel("Telegram"));
    expect(channel("Telegram")).toHaveAttribute("aria-checked", "true");
    expect(said()).toBe(`Mark’s settings. He hears in ${brand().name}, by email and in Telegram.`);
    for (const name of [HERE, "Email", "Telegram"]) fireEvent.click(channel(name));
    expect(said()).toBe("Mark’s settings. He hears nothing until he turns one on.");
  });

  // Who is told of what (the backend's rule): a comment goes to watchers alone,
  // an assignment and a move to the assignee too, and nobody hears of his own doing.
  it("shows Mark nothing he would not be told of", () => {
    const told = printed().querySelector(".is-inbox")!;
    expect([...told.querySelectorAll(".notification-item strong")].map((title) => title.textContent)).toEqual([
      "Status changed",
      "Issue assigned to you",
      "New comment",
    ]);
    const record = printed().querySelector("#in-progress")!;
    expect([...record.querySelectorAll(".watcher-name")].map((name) => name.textContent)).toContain("Mark Lee");
    expect(record.querySelector(".is-activity")!.textContent).toContain("Anna Ivanova assigned Mark Lee");
    expect(record.querySelector(".comment-head strong")!.textContent).toBe("Sofia Reyes");
    // A watcher hears of somebody else's file too, so the one here is his.
    expect(record.querySelector(".attachment-meta")!.textContent).toContain("Mark Lee");
    expect([...printed().querySelectorAll(".wl-strip-note strong")].pop()!.textContent).toBe("Anna Ivanova");
  });

  it("searches the example as the top bar would", () => {
    mount(page);
    const field = screen.getByRole("searchbox", { name: "Search the example’s issues" });
    const answer = () => field.closest(".wl-search")!;
    expect(answer()).toHaveTextContent("2 matches.");
    fireEvent.change(field, { target: { value: "kiosk" } });
    expect(answer()).toHaveTextContent("HRB-41");
    expect(answer()).toHaveTextContent("1 match.");
    fireEvent.change(field, { target: { value: "submarine" } });
    expect(answer()).toHaveTextContent("No issues match “submarine”.");
    fireEvent.change(field, { target: { value: "ki" } });
    expect(answer()).toHaveTextContent("Type at least 3 characters to search.");
  });
});
