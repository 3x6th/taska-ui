import { BOARD_TRANSITIONS, STATUSES, issueByKey, type Columns, type DemoIssue, type StatusKey } from "./demo";

/**
 * What the live board and the search of the landing do (TAS-611), apart from
 * how they are drawn: the board's twelve moves applied to the example's columns.
 */

export const columnOf = (columns: Columns, key: string): StatusKey | null =>
  STATUSES.find((status) => columns[status.key].includes(key))?.key ?? null;

/** The transitions out of `from`, one to each of the other columns: the moves forward, then the ones back, nearest first. */
export const transitionsFrom = (from: StatusKey) => BOARD_TRANSITIONS.filter((transition) => transition.from === from);

export interface Move {
  columns: Columns;
  from: StatusKey;
  to: StatusKey;
}

/** Moves the card `key` to the top of `to`; `null` for one dropped where it was lifted. */
export function moveCard(columns: Columns, key: string, to: StatusKey): Move | null {
  const from = columnOf(columns, key);
  if (from === null || from === to) return null;
  return {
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
