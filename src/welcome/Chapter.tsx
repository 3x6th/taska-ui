import type { ReactNode } from "react";
import { STATUSES } from "./demo";
import { IssueFace, type FaceIssue } from "./IssueFace";

/**
 * The lane a chapter holds HRB-42 in, and its card (DESIGN.md §5.11): the one
 * the build prints, sticky under the column heads. While the travelling card is
 * drawn this one keeps its place and its words for a screen reader and is not
 * painted (`welcome.css`, `[data-travels]`).
 */
export function ChapterLane({ chapter, face, children }: { chapter: number; face: FaceIssue; children?: ReactNode }) {
  return (
    <div className="wl-lane" data-lane={chapter}>
      <div className="issue-card wl-card">
        <IssueFace issue={face} />
        <span className="visually-hidden">Status: {STATUSES[chapter].name}</span>
      </div>
      {children}
    </div>
  );
}
