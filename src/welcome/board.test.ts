import { describe, expect, it } from "vitest";
import { columnOf, moveCard, searchIssues, transitionsFrom } from "./board";
import { BOARD_TRANSITIONS, INITIAL_COLUMNS, ISSUES, STATUSES, TRANSITIONS, buildWorkflow } from "./demo";

describe("the landing's board", () => {
  it("holds every issue of the example in one column", () => {
    const placed = STATUSES.flatMap((status) => INITIAL_COLUMNS[status.key]);
    expect([...placed].sort()).toEqual(ISSUES.map((issue) => issue.key).sort());
  });

  it.each([
    ["TODO", ["Start Progress", "Send to review", "Finish"]],
    ["IN_PROGRESS", ["Send to review", "Finish", "Stop Progress"]],
    ["IN_REVIEW", ["Approve", "Ask for changes", "Put back"]],
    ["DONE", ["Review again", "Reopen", "Put back"]],
  ] as const)("offers a card in %s a transition to each of the other columns, forward first and nearest first back", (from, names) => {
    expect(transitionsFrom(from).map(({ name }) => name)).toEqual(names);
    const order = STATUSES.map(({ key }) => key);
    const at = order.indexOf(from);
    expect(transitionsFrom(from).map(({ to }) => to)).toEqual([...order.slice(at + 1), ...order.slice(0, at).reverse()]);
  });

  it.each(BOARD_TRANSITIONS.map(({ from, to, name }) => [from, to, name] as const))(
    "moves a card from %s to %s: «%s»",
    (from, to) => {
      const key = INITIAL_COLUMNS[from][1];
      const move = moveCard(INITIAL_COLUMNS, key, to)!;
      expect(move).toMatchObject({ from, to });
      expect(move.columns[to]).toEqual([key, ...INITIAL_COLUMNS[to]]);
      expect(move.columns[from]).toEqual(INITIAL_COLUMNS[from].filter((other) => other !== key));
      expect(columnOf(move.columns, key)).toBe(to);
      // The columns it was given are as they were.
      expect(INITIAL_COLUMNS[from]).toContain(key);
    },
  );

  it("does nothing for a card dropped where it was lifted, or one it does not have", () => {
    expect(moveCard(INITIAL_COLUMNS, "HRB-42", "TODO")).toBeNull();
    expect(moveCard(INITIAL_COLUMNS, "HRB-999", "TODO")).toBeNull();
  });

  it("finds an issue by its key, or a word in its title or description, whatever the case", () => {
    const keys = (query: string) => searchIssues(INITIAL_COLUMNS, query).map(({ issue }) => issue.key);
    expect(keys("hrb-38")).toEqual(["HRB-38"]);
    expect(keys("Kiosk")).toEqual(["HRB-41"]);
    expect(keys("scan")).toEqual(["HRB-42", "HRB-31"]);
    expect(keys("  ")).toEqual([]);
    expect(keys("submarine")).toEqual([]);
  });
});

describe("the landing's workflow", () => {
  it("is a path through the live board's: the same statuses, and some of its transitions under the same names", () => {
    const { definition } = buildWorkflow([]);
    expect(definition.statuses.map((status) => status.name)).toEqual(["To Do", "In Progress", "In Review", "Done"]);
    expect(definition.transitions).toHaveLength(6);
    for (const transition of TRANSITIONS) expect(BOARD_TRANSITIONS).toContainEqual(transition);
    expect(TRANSITIONS.length).toBeLessThan(BOARD_TRANSITIONS.length);
  });

  it("takes Blocked and QA into their places, with transitions in and out, and lets them go", () => {
    const { definition, transitions } = buildWorkflow(["QA", "BLOCKED"]);
    expect(definition.statuses.map((status) => status.name)).toEqual([
      "To Do",
      "In Progress",
      "Blocked",
      "In Review",
      "QA",
      "Done",
    ]);
    expect(transitions).toContainEqual({ key: "IN_REVIEW-QA", name: "Send to QA", from: "In Review", to: "QA" });
    const ids = definition.statuses.map((status) => status.id);
    for (const added of ["BLOCKED", "QA"]) {
      expect(definition.transitions.some((transition) => transition.fromStatusId === added)).toBe(true);
      expect(definition.transitions.some((transition) => transition.toStatusId === added)).toBe(true);
    }
    expect(definition.transitions.every(({ fromStatusId, toStatusId }) => ids.includes(fromStatusId) && ids.includes(toStatusId))).toBe(
      true,
    );
    expect(new Set(definition.transitions.map((transition) => transition.id)).size).toBe(definition.transitions.length);
    expect(buildWorkflow([]).definition.statuses).toHaveLength(4);
  });
});
