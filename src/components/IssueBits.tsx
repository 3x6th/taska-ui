import type { IssueSearchHit } from "../domain/types";
import { useMeta } from "../hooks/useMeta";
import { issueTypeEntry, issueTypeLabel, priorityLabel, priorityVisual, type IssueTypeRegistry } from "../lib/format";
import { PriorityBarsView, TypeLookChip, type TypeLook } from "./IssueChips";

// The marks that need no query live in IssueChips.tsx (TAS-611); the product
// keeps importing all of them from here.
export { CategoryDot, IssueTypeGlyph, LabelChip, TypeLookChip, type TypeLook } from "./IssueChips";

/**
 * §4.6 (TAS-417, TAS-418, TAS-434). Takes any key the server sent and where
 * its look comes from: the project's registry — an entry of the context in the
 * cache — or, for a global-search hit, the hit's own `issueTypeName`,
 * `issueTypeColor`, `issueTypeShape` and `issueTypeIcon`. A key the registry
 * does not hold, a hit that carries no look, or neither source at all is the
 * same 14px slot as a `--fg-3` square, so nothing in the row moves. `title` is
 * the label of §6.
 */
export function TypeChip({
  type,
  registry,
  hit,
}: {
  type: string;
  registry?: IssueTypeRegistry;
  hit?: Pick<IssueSearchHit, "issueTypeName" | "issueTypeColor" | "issueTypeShape" | "issueTypeIcon">;
}) {
  const title = issueTypeLabel(type, registry, hit?.issueTypeName);
  // A hit whose type has left its registry carries none of the four (TAS-418, TAS-432).
  const hitLook: TypeLook | null =
    hit &&
    (hit.issueTypeName != null || hit.issueTypeColor != null || hit.issueTypeShape != null || hit.issueTypeIcon != null)
      ? { color: hit.issueTypeColor ?? null, shape: hit.issueTypeShape ?? null, icon: hit.issueTypeIcon ?? null }
      : null;
  const look = registry ? issueTypeEntry(type, registry) : hitLook;
  if (!look) return <TypeLookChip color={null} icon={null} shape={null} title={title} />;
  return <TypeLookChip color={look.color} icon={look.icon} shape={look.shape} title={title} />;
}

/**
 * §4.7. A priority this build cannot rank fills none of the bars and is named
 * in words before them (art-director, TAS-173): three empty bars alone would
 * read as lower than Low, and nothing in the app may place an unknown value
 * among the known ones. `nameClassName` is the one difference a host may ask
 * for — the global search draws the name as its row note.
 */
export function PriorityBars({ priority, nameClassName = "priority-name" }: { priority: string; nameClassName?: string }) {
  const served = useMeta()?.priorities;
  const visual = priorityVisual(priority);
  const label = priorityLabel(priority, served);
  // "URGENT priority", but "No priority" rather than "No priority priority".
  const title = typeof priority === "string" && priority.trim() ? `${label} priority` : label;
  const bars = <PriorityBarsView priority={priority} title={title} />;
  if (visual.known) return bars;
  return (
    <>
      <span className={nameClassName} title={label}>
        {label}
      </span>
      {bars}
    </>
  );
}
