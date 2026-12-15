import { act, fireEvent, render as mount, screen, within } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "./prerender";
import { WelcomePage } from "./WelcomePage";

/** The page as the build prints it, parsed. */
const printed = () => new DOMParser().parseFromString(`<div id="root">${render()}</div>`, "text/html");

const SECTIONS = [
  "Say what needs doing.",
  "Everything about it stays on it.",
  "Hand it to your AI app.",
  "The project sets the rules.",
  "Nobody has to ask.",
  "All of it, in one list.",
  "What needs doing?",
];

afterEach(() => vi.restoreAllMocks());

describe("the page the build prints", () => {
  it("has one h1, every section's heading and both ways in, with no window to ask", () => {
    const page = printed();
    expect([...page.querySelectorAll("h1")].map((heading) => heading.textContent)).toEqual(["Track work with less noise."]);
    expect([...page.querySelectorAll("h2")].map((heading) => heading.textContent)).toEqual(SECTIONS);
    const links = [...page.querySelectorAll<HTMLAnchorElement>("a.primary-button, a.secondary-button, .wl-sign-in")];
    for (const name of ["Sign in", "Get started"]) {
      const named = links.filter((link) => link.textContent === name);
      expect(named.length).toBeGreaterThan(0);
      expect(named.every((link) => link.getAttribute("href") === "/login")).toBe(true);
    }
  });

  it("holds HRB-42 once in each of the four chapters, and no travelling card", () => {
    const page = printed();
    for (const id of ["to-do", "in-progress", "in-review", "done"]) {
      const cards = [...page.querySelectorAll(`#${id} .wl-card`)].filter((card) => !card.closest('[aria-hidden="true"]'));
      expect(cards).toHaveLength(1);
      expect(cards[0].textContent).toContain("Ticket scans twice at the gate");
    }
    expect(page.querySelector(".wl-rail")).toBeNull();
  });

  it("names its transitions on links that lead to the next chapter", () => {
    const page = printed();
    const strips = [...page.querySelectorAll<HTMLAnchorElement>(".wl-strip a")];
    expect(strips.map((link) => [link.firstChild?.textContent, link.getAttribute("href")])).toEqual([
      ["Start Progress", "#in-progress"],
      ["Send to review", "#in-review"],
      ["Approve", "#done"],
    ]);
    for (const link of page.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
      expect(page.querySelector(link.getAttribute("href")!)).not.toBeNull();
    }
  });

  it("is hydrated without a word in the console", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    document.documentElement.dataset.theme = "dark";
    const root = document.createElement("div");
    root.innerHTML = render();
    document.body.append(root);
    const app = await act(async () => hydrateRoot(root, <WelcomePage startUrl="/login" />));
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
    mount(<WelcomePage startUrl="/login" />);
    const column = (name: string) => screen.getByRole("region", { name: `${name} column` });
    fireEvent.click(within(column("To Do")).getByRole("button", { name: "Start Progress" }));
    const card = within(column("In Progress")).getByRole("button", { name: "HRB-42 Ticket scans twice at the gate" });
    expect(card).toHaveFocus();
    expect(card).toHaveAttribute("aria-expanded", "true");
    expect(document.querySelector(".wl-board-line")).toHaveTextContent("HRB-42 You moved To Do to In Progress");
  });

  it("changes HRB-42 in this chapter and the later ones, and not on the board", () => {
    mount(<WelcomePage startUrl="/login" />);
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
    mount(<WelcomePage startUrl="/login" />);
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
    mount(<WelcomePage startUrl="/login" />);
    const add = screen.getByRole("button", { name: "QA" });
    expect(screen.queryByText("Send to QA")).not.toBeInTheDocument();
    fireEvent.click(add);
    expect(add).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Send to QA")).toBeInTheDocument();
    fireEvent.click(add);
    expect(screen.queryByText("Send to QA")).not.toBeInTheDocument();
  });

  it("searches the example as the top bar would", () => {
    mount(<WelcomePage startUrl="/login" />);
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
