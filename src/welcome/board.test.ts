import { describe, expect, it } from "vitest";
import { columnOf, moveCard, searchIssues, transitionsFrom } from "./board";
import { INITIAL_COLUMNS, ISSUES, STATUSES, buildWorkflow } from "./demo";

describe("the landing's board", () => {
  it("holds every issue of the example in one column", () => {
    const placed = STATUSES.flatMap((status) => INITIAL_COLUMNS[status.key]);
    expect([...placed].sort()).toEqual(ISSUES.map((issue) => issue.key).sort());
  });

  it("offers the transitions of the status a card is in, in column order", () => {
    expect(transitionsFrom("TODO")).toEqual([{ to: "IN_PROGRESS", name: "Start Progress" }]);
    expect(transitionsFrom("IN_PROGRESS").map(({ name }) => name)).toEqual(["Send to review", "Stop Progress"]);
    expect(transitionsFrom("IN_REVIEW").map(({ name }) => name)).toEqual(["Approve", "Ask for changes"]);
    expect(transitionsFrom("DONE").map(({ name }) => name)).toEqual(["Reopen"]);
  });

  it("moves a card to the top of the column its transition leads to", () => {
    const result = moveCard(INITIAL_COLUMNS, "HRB-42", "IN_PROGRESS");
    if (result.kind !== "moved") throw new Error(result.kind);
    expect(result).toMatchObject({ from: "TODO", to: "IN_PROGRESS" });
    expect(result.columns.TODO).toEqual(["HRB-45", "HRB-47"]);
    expect(result.columns.IN_PROGRESS[0]).toBe("HRB-42");
    expect(columnOf(result.columns, "HRB-42")).toBe("IN_PROGRESS");
    // The columns it was given are as they were.
    expect(INITIAL_COLUMNS.TODO).toContain("HRB-42");
  });

  it("refuses a move the workflow does not have, in the product's words", () => {
    expect(moveCard(INITIAL_COLUMNS, "HRB-45", "DONE")).toEqual({
      kind: "refused",
      text: "HRB-45: no transition from To Do to Done in this workflow",
    });
  });

  it("does nothing for a card dropped where it was lifted, or one it does not have", () => {
    expect(moveCard(INITIAL_COLUMNS, "HRB-42", "TODO")).toEqual({ kind: "nothing" });
    expect(moveCard(INITIAL_COLUMNS, "HRB-999", "TODO")).toEqual({ kind: "nothing" });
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
  it("is the one the live board runs on", () => {
    const { definition } = buildWorkflow([]);
    expect(definition.statuses.map((status) => status.name)).toEqual(["To Do", "In Progress", "In Review", "Done"]);
    for (const status of STATUSES) {
      expect(
        definition.transitions.filter(({ fromStatusId }) => fromStatusId === status.key).map(({ toStatusId }) => toStatusId).sort(),
      ).toEqual(transitionsFrom(status.key).map(({ to }) => to).sort());
    }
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
