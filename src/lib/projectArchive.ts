import type { QueryClient } from "@tanstack/react-query";
import { apiErrorFacts, isProjectArchived } from "../api/errors";
import { writeRefusalText } from "./companyRestrictions";
import { formatDayWithYearIfOther } from "./format";
import { projectContextKey } from "./projectContext";

/**
 * What a write refused with `PROJECT_ARCHIVED` says in place of the server's
 * words, wherever that refusal lands (DESIGN.md §5.7, «Архив пришёл отказом
 * записи»): the archive happened while the reader had the board open, and the
 * gateway's "Project is archived" says less than this does.
 */
export const PROJECT_ARCHIVED_SENTENCE = "This project has been archived, so nothing in it can be changed.";

/**
 * The server's words for a refusal, or ours in their place: an archived
 * project's (§5.7), and a write a company's restriction refused whose reason
 * this build knows — §4.35's phrase, naming `company` (TAS-556, DESIGN.md
 * §4.54 «Отказ по ограничениям компании на любой записи»: develop's gateway
 * answers the old routes with the legacy envelope, `details.code` `READ_ONLY`,
 * which `writeRefusalText` reads). `company` is the tab's company's name where
 * the caller has it; without it the phrase says «This company». Everything else
 * about the place the refusal is shown stays its own: the sentence in front,
 * the request id after.
 */
export function refusalWords(error: unknown, company: string | null = null): string | null {
  if (isProjectArchived(error)) return PROJECT_ARCHIVED_SENTENCE;
  return writeRefusalText(error, company) ?? apiErrorFacts(error).message;
}

/**
 * A refusal that says the board's picture of the project is stale makes the
 * board read its context again, and the board takes what it offers next — a
 * read-only archive, a lower role — from the answer to that read, never from
 * the refusal itself (§5.7). Two refusals say so: `PROJECT_ARCHIVED`, and
 * `PERMISSION_DENIED` (TAS-209, api-contract-guard's N2: the gateway always
 * writes the code, and demotion and removal both arrive as that one, so the
 * role the board gated on is the one the server has just disagreed with).
 *
 * One rule for every write the board makes. A mutation's refusal reaches it
 * through the board's mutation-cache listener; the writes that are not
 * mutations — the attachment upload's gateway legs — call this themselves, so
 * the same refusal means the same thing wherever it lands.
 */
export function rereadContextAfterRefusal(queryClient: QueryClient, projectId: string, error: unknown): void {
  if (apiErrorFacts(error).code === "PERMISSION_DENIED" || isProjectArchived(error)) {
    void queryClient.invalidateQueries({ queryKey: projectContextKey(projectId) });
  }
}

/** "Oct 23", or "Oct 23, 2025" for another year — the day an archived project is said to have been archived on. */
export const archivedOnDay = (archivedAt: string, now?: Date) => formatDayWithYearIfOther(archivedAt, now);
