import type {
  IssuePriority,
  IssueTypeColor,
  IssueTypeIcon,
  IssueTypeShape,
  Label,
  WorkflowDefinition,
} from "../domain/types";
import { avatarColorChoices, labelColorChoices } from "../lib/format";
import type { Person } from "../lib/people";

/**
 * The example the landing is drawn with (TAS-611, DESIGN.md §5.11): project
 * Harbour, its workflow, its people and its ten issues. Made up for the page,
 * and said to be there. Days are written out rather than formatted, so the
 * markup the build prints and the one the browser hydrates are the same in
 * every time zone.
 */

export type StatusKey = "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE";

export interface DemoStatus {
  key: StatusKey;
  name: string;
  /** The server's category (§2.2), which is what colours the dot: In Review is one of the project's own statuses. */
  category: "TODO" | "IN_PROGRESS" | "DONE";
  /** The chapter of the page this status is. */
  anchor: string;
}

export const STATUSES: readonly DemoStatus[] = [
  { key: "TODO", name: "To Do", category: "TODO", anchor: "to-do" },
  { key: "IN_PROGRESS", name: "In Progress", category: "IN_PROGRESS", anchor: "in-progress" },
  { key: "IN_REVIEW", name: "In Review", category: "IN_PROGRESS", anchor: "in-review" },
  { key: "DONE", name: "Done", category: "DONE", anchor: "done" },
];

export const statusName = (key: StatusKey) => STATUSES.find((status) => status.key === key)!.name;

/** The four people the product's own mock has, under the same names. */
export const PEOPLE = {
  anna: { id: "welcome-anna", displayName: "Anna Ivanova", color: avatarColorChoices[3], avatarUrl: null },
  mark: { id: "welcome-mark", displayName: "Mark Lee", color: avatarColorChoices[1], avatarUrl: null },
  sofia: { id: "welcome-sofia", displayName: "Sofia Reyes", color: avatarColorChoices[4], avatarUrl: null },
  tom: { id: "welcome-tom", displayName: "Tom Becker", color: avatarColorChoices[2], avatarUrl: null },
} satisfies Record<string, Person>;

export type PersonKey = keyof typeof PEOPLE;

export const LABELS = {
  gates: { id: "welcome-gates", name: "gates", color: labelColorChoices[1] },
  app: { id: "welcome-app", name: "app", color: labelColorChoices[6] },
  payments: { id: "welcome-payments", name: "payments", color: labelColorChoices[2] },
  safety: { id: "welcome-safety", name: "safety", color: labelColorChoices[4] },
} satisfies Record<string, Label>;

export type LabelKey = keyof typeof LABELS;

export type TypeKey = "TASK" | "BUG" | "STORY" | "INCIDENT";

export interface DemoTypeLook {
  color: IssueTypeColor;
  shape: IssueTypeShape;
  icon: IssueTypeIcon | null;
}

/** The three every project starts with, in the look it starts with, and the one Harbour added. */
export const TYPES: Record<TypeKey, { name: string; look: DemoTypeLook }> = {
  TASK: { name: "Task", look: { color: "blue", shape: "square", icon: null } },
  BUG: { name: "Bug", look: { color: "red", shape: "circle", icon: null } },
  STORY: { name: "Story", look: { color: "green", shape: "square", icon: null } },
  INCIDENT: { name: "Incident", look: { color: "amber", shape: "diamond", icon: null } },
};

export interface DemoIssue {
  key: string;
  type: TypeKey;
  priority: IssuePriority;
  summary: string;
  description: string;
  labels: LabelKey[];
  day: string;
  assignee: PersonKey | null;
}

/** The issue the page follows from To Do to Done. */
export const HERO_KEY = "HRB-42";

export const ISSUES: readonly DemoIssue[] = [
  {
    key: "HRB-42",
    type: "BUG",
    priority: "HIGH",
    summary: "Ticket scans twice at the gate",
    description: "The second scan of a valid ticket opens the gate again.",
    labels: ["gates"],
    day: "Dec 8",
    assignee: null,
  },
  {
    key: "HRB-45",
    type: "STORY",
    priority: "MEDIUM",
    summary: "Show the next sailing on the ticket",
    description: "Passengers ask the crew for it at every pier.",
    labels: ["app"],
    day: "Dec 9",
    assignee: "sofia",
  },
  {
    key: "HRB-47",
    type: "TASK",
    priority: "LOW",
    summary: "Rename Pier 3 to North Pier",
    description: "Timetable, tickets and the map.",
    labels: [],
    day: "Dec 10",
    assignee: "anna",
  },
  {
    key: "HRB-38",
    type: "STORY",
    priority: "HIGH",
    summary: "Refund a ticket when a sailing is cancelled",
    description: "Back to the card, without calling the office.",
    labels: ["payments"],
    day: "Dec 4",
    assignee: "mark",
  },
  {
    key: "HRB-41",
    type: "INCIDENT",
    priority: "HIGH",
    summary: "Card reader offline at the island kiosk",
    description: "Staff are taking cash until it is back.",
    labels: [],
    day: "Dec 8",
    assignee: "tom",
  },
  {
    key: "HRB-36",
    type: "TASK",
    priority: "MEDIUM",
    summary: "Print the vehicle deck on the boarding pass",
    description: "Drivers look for it in the queue.",
    labels: [],
    day: "Dec 3",
    assignee: "anna",
  },
  {
    key: "HRB-40",
    type: "BUG",
    priority: "MEDIUM",
    summary: "Timetable shows last summer’s prices",
    description: "Only on the page for the island route.",
    labels: ["app"],
    day: "Dec 7",
    assignee: "sofia",
  },
  {
    key: "HRB-31",
    type: "STORY",
    priority: "MEDIUM",
    summary: "Buy a return ticket in one go",
    description: "Both crossings, one payment, one code to scan.",
    labels: ["payments"],
    day: "Nov 28",
    assignee: "mark",
  },
  {
    key: "HRB-33",
    type: "TASK",
    priority: "LOW",
    summary: "Send the receipt again on request",
    description: "The office does it by hand today.",
    labels: [],
    day: "Dec 1",
    assignee: "tom",
  },
  {
    key: "HRB-29",
    type: "BUG",
    priority: "HIGH",
    summary: "Wrong time zone on night sailings",
    description: "Tickets after midnight show the day before.",
    labels: ["app"],
    day: "Nov 27",
    assignee: "anna",
  },
];

export const issueByKey = (key: string) => ISSUES.find((issue) => issue.key === key)!;

export type Columns = Record<StatusKey, readonly string[]>;

export const INITIAL_COLUMNS: Columns = {
  TODO: ["HRB-42", "HRB-45", "HRB-47"],
  IN_PROGRESS: ["HRB-38", "HRB-41"],
  IN_REVIEW: ["HRB-36", "HRB-40"],
  DONE: ["HRB-31", "HRB-33", "HRB-29"],
};

/** A transition of the example's workflow, by the statuses' keys and the name a reader sees. */
export interface DemoTransition {
  from: string;
  to: string;
  name: string;
}

/**
 * The live board's own workflow: from any column to any other, so that nothing
 * a visitor tries on the first screen is refused. Out of each status the moves
 * forward come first, then the ones back from the nearest, as a card's buttons
 * stand.
 */
export const BOARD_TRANSITIONS: readonly (DemoTransition & { from: StatusKey; to: StatusKey })[] = [
  { from: "TODO", to: "IN_PROGRESS", name: "Start Progress" },
  { from: "TODO", to: "IN_REVIEW", name: "Send to review" },
  { from: "TODO", to: "DONE", name: "Finish" },
  { from: "IN_PROGRESS", to: "IN_REVIEW", name: "Send to review" },
  { from: "IN_PROGRESS", to: "DONE", name: "Finish" },
  { from: "IN_PROGRESS", to: "TODO", name: "Stop Progress" },
  { from: "IN_REVIEW", to: "DONE", name: "Approve" },
  { from: "IN_REVIEW", to: "IN_PROGRESS", name: "Ask for changes" },
  { from: "IN_REVIEW", to: "TODO", name: "Put back" },
  { from: "DONE", to: "IN_REVIEW", name: "Review again" },
  { from: "DONE", to: "IN_PROGRESS", name: "Reopen" },
  { from: "DONE", to: "TODO", name: "Put back" },
];

/**
 * The path the page's chapters follow and `#in-review` draws: six of the
 * board's twelve, because a drawing of all of them says nothing, and the page
 * says there why the two differ.
 */
export const TRANSITIONS: readonly DemoTransition[] = [
  { from: "TODO", to: "IN_PROGRESS", name: "Start Progress" },
  { from: "IN_PROGRESS", to: "IN_REVIEW", name: "Send to review" },
  { from: "IN_PROGRESS", to: "TODO", name: "Stop Progress" },
  { from: "IN_REVIEW", to: "DONE", name: "Approve" },
  { from: "IN_REVIEW", to: "IN_PROGRESS", name: "Ask for changes" },
  { from: "DONE", to: "IN_PROGRESS", name: "Reopen" },
];

/** The two statuses a reader of `#in-review` can add to that path. */
export type OptionalStatus = "BLOCKED" | "QA";

interface WorkflowPart {
  key: string;
  name: string;
  category: DemoStatus["category"];
  /** Drawn after this status. */
  after: StatusKey;
  transitions: readonly DemoTransition[];
}

export const OPTIONAL_STATUSES: Record<OptionalStatus, WorkflowPart> = {
  BLOCKED: {
    key: "BLOCKED",
    name: "Blocked",
    category: "IN_PROGRESS",
    after: "IN_PROGRESS",
    transitions: [
      { from: "IN_PROGRESS", to: "BLOCKED", name: "Put on hold" },
      { from: "BLOCKED", to: "IN_PROGRESS", name: "Resume" },
    ],
  },
  QA: {
    key: "QA",
    name: "QA",
    category: "IN_PROGRESS",
    after: "IN_REVIEW",
    transitions: [
      { from: "IN_REVIEW", to: "QA", name: "Send to QA" },
      { from: "QA", to: "DONE", name: "Pass" },
      { from: "QA", to: "IN_PROGRESS", name: "Fail" },
    ],
  },
};

export interface DemoWorkflow {
  /** In the shape the product's own diagram draws. */
  definition: WorkflowDefinition;
  /** The same transitions as a reader reads them, in column order. */
  transitions: { key: string; name: string; from: string; to: string }[];
}

const WRITTEN = "2026-12-01T09:00:00Z";

/** The example's workflow with the optional statuses in `added` put in their places. */
export function buildWorkflow(added: readonly OptionalStatus[]): DemoWorkflow {
  const parts = (Object.keys(OPTIONAL_STATUSES) as OptionalStatus[])
    .filter((key) => added.includes(key))
    .map((key) => OPTIONAL_STATUSES[key]);
  const statuses = STATUSES.flatMap((status) => [
    { key: status.key as string, name: status.name, category: status.category },
    ...parts.filter((part) => part.after === status.key).map(({ key, name, category }) => ({ key, name, category })),
  ]);
  const order = (key: string) => statuses.findIndex((status) => status.key === key);
  const nameOf = (key: string) => statuses[order(key)].name;
  const transitions = [...TRANSITIONS, ...parts.flatMap((part) => part.transitions)].sort(
    (a, b) => order(a.from) - order(b.from) || order(a.to) - order(b.to),
  );
  return {
    definition: {
      id: "welcome-workflow",
      name: "Harbour",
      version: 1,
      createdAt: WRITTEN,
      updatedAt: WRITTEN,
      statuses: statuses.map((status, index) => ({
        id: status.key,
        statusKey: status.key,
        name: status.name,
        category: status.category,
        sortOrder: index + 1,
      })),
      transitions: transitions.map((transition, index) => ({
        id: `${transition.from}-${transition.to}`,
        fromStatusId: transition.from,
        toStatusId: transition.to,
        name: transition.name,
        sortOrder: index + 1,
        hidden: false,
      })),
    },
    transitions: transitions.map((transition) => ({
      key: `${transition.from}-${transition.to}`,
      name: transition.name,
      from: nameOf(transition.from),
      to: nameOf(transition.to),
    })),
  };
}
