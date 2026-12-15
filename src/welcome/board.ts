import { STATUSES, TRANSITIONS, issueByKey, statusName, type Columns, type DemoIssue, type StatusKey } from "./demo";

/**
 * What the live board and the search of the landing do (TAS-611), apart from
 * how they are drawn: the example's workflow applied to the example's columns.
 */

export const columnOf = (columns: Columns, key: string): StatusKey | null =>
  STATUSES.find((status) => columns[status.key].includes(key))?.key ?? null;

/** Where a card in `from` may go, in column order, each with the transition that takes it there. */
export const transitionsFrom = (from: StatusKey) =>
  TRANSITIONS.filter((transition) => transition.from === from).map((transition) => ({
    to: transition.to as StatusKey,
    name: transition.name,
  }));

export type MoveResult =
  | { kind: "moved"; columns: Columns; from: StatusKey; to: StatusKey }
  /** The workflow has no such transition: the columns stay, and `text` is the product's own sentence. */
  | { kind: "refused"; text: string }
  /** Dropped where it was lifted, or nowhere. */
  | { kind: "nothing" };

/** Moves the card `key` to the top of `to`, if the workflow has a transition there. */
export function moveCard(columns: Columns, key: string, to: StatusKey): MoveResult {
  const from = columnOf(columns, key);
  if (from === null || from === to) return { kind: "nothing" };
  if (!transitionsFrom(from).some((transition) => transition.to === to)) {
    return {
      kind: "refused",
      text: `${key}: no transition from ${statusName(from)} to ${statusName(to)} in this workflow`,
    };
  }
  return {
    kind: "moved",
    from,
    to,
    columns: {
      ...columns,
      [from]: columns[from].filter((item) => item !== key),
      [to]: [key, ...columns[to]],
    },
  };
}

/** The example's issues whose key, title or description has `query` in it, in the order of the board. */
export function searchIssues(columns: Columns, query: string): { issue: DemoIssue; status: StatusKey }[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return [];
  return STATUSES.flatMap((status) =>
    columns[status.key].map((key) => ({ issue: issueByKey(key), status: status.key })),
  ).filter(({ issue }) =>
    [issue.key, issue.summary, issue.description].some((text) => text.toLowerCase().includes(wanted)),
  );
}
