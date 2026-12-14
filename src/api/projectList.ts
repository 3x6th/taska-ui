import type { Project } from "../domain/types";

/**
 * `GET /projects`' answer whole (the contract's `ListMyProjectResponseDto`,
 * develop `38459ba2`): the readable projects, and the company's unfinished
 * permanent deletions — DESIGN.md §4.59 R9. `deletions` is required by the
 * contract and always set by the gateway (`ProjectMapper.java:88`, both
 * builds; empty outside companies); the server shows it to the deletion's
 * initiator and to the company's admins only, and a project being deleted is
 * never among `items`.
 */
export interface ProjectList {
  items: Project[];
  deletions: ProjectDeletionSummary[];
}

/** The contract's `ProjectDeletionSummaryDto`: one unfinished deletion. */
export interface ProjectDeletionSummary {
  projectId: string;
  projectKey: string;
  /** Present until the project is purged; `null` when the server left it out. */
  name: string | null;
  operationId: string;
  /** `RUNNING`, or `MANUAL_REVIEW` once Taska's operators have to check it. */
  state: "RUNNING" | "MANUAL_REVIEW";
  /** Why a `RUNNING` one is still retrying (or a `MANUAL_REVIEW`'s cause); `null` when none. */
  failureCode: string | null;
}

/** Thrown when `deletions` is not a list: a required field missing is a broken answer, not an empty one. */
export class MalformedProjectListError extends Error {
  constructor() {
    super("GET /projects answered without its deletions");
    this.name = "MalformedProjectListError";
  }
}

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/**
 * `deletions` read: a row without its id, key, operation or a known state is
 * dropped (a state this build does not know names nothing it could say);
 * anything but a list throws.
 */
export function parseProjectDeletions(raw: unknown): ProjectDeletionSummary[] {
  if (!Array.isArray(raw)) throw new MalformedProjectListError();
  return raw.flatMap((row: unknown): ProjectDeletionSummary[] => {
    if (row === null || typeof row !== "object") return [];
    const value = row as Record<string, unknown>;
    const projectId = text(value.projectId);
    const projectKey = text(value.projectKey);
    const operationId = text(value.operationId);
    const state = value.state === "RUNNING" || value.state === "MANUAL_REVIEW" ? value.state : null;
    if (projectId === null || projectKey === null || operationId === null || state === null) return [];
    return [{ projectId, projectKey, name: text(value.name), operationId, state, failureCode: text(value.failureCode) }];
  });
}
