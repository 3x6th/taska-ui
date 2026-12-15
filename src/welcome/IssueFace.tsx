import type { IssuePriority } from "../domain/types";
import { Avatar } from "../components/Avatar";
import { LabelChip, PriorityBarsView, TypeLookChip } from "../components/IssueChips";
import { priorityLabel } from "../lib/format";
import { LABELS, PEOPLE, type DemoTypeLook, type LabelKey, type PersonKey } from "./demo";

/** What a card shows: an issue of the example, its type already looked up. */
export interface FaceIssue {
  key: string;
  typeName: string;
  look: DemoTypeLook;
  priority: IssuePriority;
  summary: string;
  description: string;
  labels: readonly LabelKey[];
  day: string;
  assignee: PersonKey | null;
}

/**
 * The face of a board card (DESIGN.md §4.8): the product's classes in the
 * product's order, as `IssueCardContent` draws them (BoardScreen.tsx), from the
 * example's data instead of a board read.
 */
export function IssueFace({ issue }: { issue: FaceIssue }) {
  return (
    <>
      <span className="issue-card-meta">
        <TypeLookChip {...issue.look} title={issue.typeName} />
        <span className="issue-key">{issue.key}</span>
        <span className="issue-type-label">{issue.typeName}</span>
        <PriorityBarsView priority={issue.priority} title={`${priorityLabel(issue.priority)} priority`} />
        <span className="visually-hidden">{priorityLabel(issue.priority)} priority</span>
      </span>
      <strong>{issue.summary}</strong>
      <p>{issue.description}</p>
      {issue.labels.length ? (
        <span className="issue-card-labels">
          {issue.labels.map((label) => (
            <LabelChip key={label} label={LABELS[label]} />
          ))}
        </span>
      ) : null}
      <span className="issue-card-foot">
        <span>{issue.day}</span>
        {issue.assignee ? <Avatar size="sm" user={PEOPLE[issue.assignee]} /> : <Avatar size="sm" />}
      </span>
    </>
  );
}
