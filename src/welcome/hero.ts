import type { IssuePriority } from "../domain/types";
import { HERO_KEY, TYPES, issueByKey, type DemoTypeLook, type LabelKey, type TypeKey } from "./demo";
import type { FaceIssue } from "./IssueFace";

/**
 * What a reader chose for HRB-42 in the form of `#to-do` (TAS-611). The look
 * belongs to the type, as in the product: painting Bug purple changes Bug, and
 * Story keeps its own.
 */
export interface HeroChoice {
  type: TypeKey;
  looks: Record<TypeKey, DemoTypeLook>;
  priority: IssuePriority;
  labels: readonly LabelKey[];
}

const hero = issueByKey(HERO_KEY);

export const INITIAL_CHOICE: HeroChoice = {
  type: hero.type,
  looks: {
    TASK: TYPES.TASK.look,
    BUG: TYPES.BUG.look,
    STORY: TYPES.STORY.look,
    INCIDENT: TYPES.INCIDENT.look,
  },
  priority: hero.priority,
  labels: hero.labels,
};

/** The card under that choice. Nobody has it in To Do; from In Progress on it is Mark's. */
export const heroFace = (choice: HeroChoice, chapter: number): FaceIssue => ({
  ...hero,
  typeName: TYPES[choice.type].name,
  look: choice.looks[choice.type],
  priority: choice.priority,
  labels: choice.labels,
  assignee: chapter > 0 ? "mark" : null,
});
