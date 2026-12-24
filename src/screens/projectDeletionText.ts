import { brand } from "../lib/brand";
import { apiErrorFacts, isWorkspaceClosed, refusalCode, refusalRetryAfter } from "../api/errors";
import { reasonedRefusal } from "../lib/companyRestrictions";
import { tooManyAttemptsText } from "./authText";

/*
 * The words of a project's permanent deletion (TAS-531, DESIGN.md §4.53), as
 * pure values and functions so they are pinned by unit tests: the danger
 * zone's row, the confirmation step, the refusals of the POST (R9), the
 * deletion line on `/projects` (R5) and the outcomes it announces (R6). Which
 * refusal a failure is follows the status and the contract dictionary's codes
 * only (api-contract-guard B3): `PROJECT_DELETING`, `OPERATION_NOT_FOUND` and
 * `ISSUE_TYPE_OPERATION_PENDING` are not in it (A191) and are told by their
 * status. The server's `message` is never parsed — it is printed, where R9
 * says so, as the server's words.
 *
 * Words are «project», «company», «delete»; never «tenant», «workspace»,
 * «limit», «reset» or «free up», and «trash» only in «There’s no trash».
 */

export const DELETE_PROJECT = "Delete project";

/** «{Company}’s», or «the company’s» without a name (§4.53 R5, N1). */
const companys = (company: string | null) => (company ? `${company}’s` : "the company’s");

/** The danger zone's second row (R2). */
export const deleteRowSentence = (key: string) => `Deleting removes ${key} and all its issues permanently.`;

/**
 * The archive row's sentence (§4.11; N1 in the companies build): there the
 * archived project still counts, said so the company that needs the room does
 * not archive it instead of deleting it. Today's build: as it always was.
 */
export function archiveRowSentence(key: string, companies: boolean, company: string | null): string {
  const base = `Archiving hides ${key} from Projects and makes its board read-only.`;
  return companies ? `${base} It still counts in ${companys(company)} usage.` : base;
}

/** Between a count and its noun, so a narrow step never breaks «2 / issues» across lines (art-director, TAS-531). */
const NBSP = "\u00A0";

/**
 * The step's first consequence (R3): `issues` is `issueCount` from the
 * projects' stats already read — `null` when there is no entry, never a read
 * of its own and never the counter's `used`. The count is joined to its noun
 * by a no-break space.
 */
export function deletionConsequence(key: string, issues: number | null): string {
  const lead = `${key} and everything in it will be deleted for everyone`;
  if (issues === null) return `${lead}: all its issues, with their comments, attachments and work log.`;
  if (issues === 0) return `${lead}.`;
  if (issues === 1) return `${lead}: 1${NBSP}issue, with its comments, attachments and work log.`;
  return `${lead}: ${issues}${NBSP}issues, with their comments, attachments and work log.`;
}

/** The step's second consequence (R3, D193): the answer to «delete it and make it again», without naming it. */
export const noTrashSentence = (key: string) =>
  `This can’t be undone. There’s no trash: ${brand().name} can’t restore ${key} or anything in it, and nothing from it carries over to a new project.`;

/** «Type {KEY} to confirm» — the key between the two, set in mono (R3). */
export const CONFIRM_LABEL = { before: "Type ", after: " to confirm" } as const;

/** Under the field after a press that did not match (R3); gone once it matches. */
export const mismatchHint = (key: string) => `Type ${key} exactly as shown, with the same capitals.`;

/**
 * Whether what was typed confirms the project (orchestrator's decision): the
 * outer spaces taken off, then exactly the key — case-sensitive, nothing
 * folded or normalised. What is sent is the trimmed value.
 */
export const confirmedKey = (typed: string) => typed.trim();
export const keyMatches = (typed: string, key: string) => confirmedKey(typed) === key;

/** The field's `autoCapitalize`: capitals for a key with no lower-case letters, else nothing (R3). */
export const keyCapitalization = (key: string): "characters" | "off" => (key === key.toUpperCase() ? "characters" : "off");

/**
 * What a refused or unanswered POST leads to (R9's «После»):
 *
 * - `same-key` — no answer, or one that says nothing (no status, 408, 429,
 *   5xx): the next press re-sends the same intent (R4);
 * - `company` — `READ_ONLY` / `CAPABILITY_DISABLED`: the company's state is
 *   read again (the mutation cache's `refreshAfterRefusal`);
 * - `role` — `SCOPE_DENIED`: the project is read again, the zone follows the role;
 * - `gone` — 404: the answer goes, Cancel becomes Close, focus on the note;
 * - `conflict` — 409 `IDEMPOTENCY_CONFLICT`: the list read again;
 * - `busy` — any other 409 (`PROJECT_DELETING`, A191): the list read again;
 * - `stale` — 412: the version read again, the answer in flight until it is;
 * - `mismatch` — 422: the field invalid, focused, its value selected;
 * - `closed` — the company is closing (`WorkspaceClosedError`, the closing
 *   codes): nothing of the step's own, §4.35 says it;
 * - `refused` — everything else: a new key next time.
 */
export type DeletionAfter = "same-key" | "company" | "role" | "gone" | "conflict" | "busy" | "stale" | "mismatch" | "closed" | "refused";

export interface DeletionRefusal {
  /** The sentence, announced (`live="alert"`). Empty for `closed`. */
  text: string;
  /** The server's words, on the detail line — only where R9 prints them. */
  words: string | null;
  requestId: string | null;
  after: DeletionAfter;
}

/**
 * R9's first row once the step has been left for Edit project's «unlisted»
 * view — a list re-read dropped the row under a POST whose answer never came
 * (or said nothing): there is no answer to press any more, and the row's going
 * is itself a sign the deletion may have started (A192 would say). Inside the
 * step, where the answer is, R9's own sentence stays.
 */
export const unconfirmedUnlistedSentence = (key: string) =>
  `${brand().name} couldn’t confirm that the deletion of ${key} started. A project leaves Projects as soon as its deletion starts, so it may already be under way.`;

const CLOSING_CODES: ReadonlySet<string> = new Set(["MEMBERSHIP_INACTIVE", "TENANT_MISMATCH", "TENANT_NOT_FOUND", "TENANT_REQUIRED"]);

/** R9's table, for a refusal of the POST of `key`. Branches on the status, then on dictionary codes only. */
export function deletionRefusal(error: unknown, key: string, company: string | null): DeletionRefusal {
  const { status, code, message, requestId } = apiErrorFacts(error);
  const named = refusalCode(error);
  const refusal = (text: string, after: DeletionAfter, words: string | null = message): DeletionRefusal => ({ text, words, requestId, after });
  if (isWorkspaceClosed(error) || (named !== null && CLOSING_CODES.has(named))) return refusal("", "closed", null);
  // An answer that never came, or said nothing: the same intent pressed again (R4). A mock store's refusal
  // carries a code and no status — an answer all the same.
  if ((status === null && code === null) || status === 408 || (status !== null && status >= 500)) {
    return refusal(
      `${brand().name} couldn’t confirm that the deletion started. Press Delete project again to check — it won’t start a second one.`,
      "same-key",
      status === null ? null : message,
    );
  }
  if (status === 429) return refusal(tooManyAttemptsText(refusalRetryAfter(error)), "same-key", null);
  const notDeleted = `${key} was not deleted.`;
  if (status === 403) {
    if (named === "READ_ONLY" || named === "CAPABILITY_DISABLED") {
      return refusal(reasonedRefusal(error, company, notDeleted) ?? `${key} can’t be deleted right now.`, "company", null);
    }
    if (named === "SCOPE_DENIED") {
      return refusal(`${key} was not deleted: only admins of this project or of ${company ?? "this company"} can delete it.`, "role", null);
    }
    return refusal(notDeleted, "refused");
  }
  if (status === 404) return refusal(`${key} no longer exists, or you no longer have access to it.`, "gone", null);
  if (status === 409) {
    if (named === "IDEMPOTENCY_CONFLICT") return refusal(`${brand().name} didn’t accept this request, so nothing new was started.`, "conflict");
    return refusal(`${key} can’t be deleted right now: another change to it is still in progress.`, "busy");
  }
  if (status === 412) {
    return refusal(
      `${key} was changed elsewhere after this window opened, so it was not deleted. Press Delete project again to delete it as it is now.`,
      "stale",
      null,
    );
  }
  if (status === 422) return refusal(`${brand().name} didn’t accept the key you typed, so ${key} was not deleted.`, "mismatch");
  return refusal(notDeleted, "refused");
}

/* --------------------------------------------- the deletion line on /projects */

/** The line's fact, 600 `--fg` (R5). */
export const deletingFact = (key: string) => `${key} is being deleted.`;

/** Its consequence while it runs — a leading space, as it follows the fact in one paragraph. No promise of time (A190). */
export const deletingConsequence = (company: string | null) =>
  ` It’s already hidden from everyone, and it still counts in ${companys(company)} usage until the deletion is done.`;

/** …and once Taska has to check it by hand (`MANUAL_REVIEW`). */
export const manualReviewConsequence = (company: string | null) =>
  ` ${brand().name} needs to check this deletion before it can finish. Until then it stays hidden and still counts in ${companys(company)} usage.`;

/** The detail of a deletion Taska checks by hand: the state and the operation, copied by its id (N2). */
export const MANUAL_REVIEW_DETAIL = "MANUAL_REVIEW · operation";

/**
 * TAS-592 (§4.59 R9): a deletion `GET /projects` names that this tab is not
 * following — another admin's, or this tab's own after a reload — in
 * `--fg-2`, with nothing to press. `RUNNING`, and `RUNNING` with a
 * `failureCode` (a dependency it keeps retrying); `MANUAL_REVIEW` after the
 * key, so the reader knows which project it is.
 */
export function deletionSummaryLine(summary: { projectKey: string; state: "RUNNING" | "MANUAL_REVIEW"; failureCode: string | null }): string {
  if (summary.state === "MANUAL_REVIEW") return `${summary.projectKey} · ${DELETION_NEEDS_CHECK_TEXT}`;
  return summary.failureCode === null ? `Deleting ${summary.projectKey}…` : `Deleting ${summary.projectKey}… still retrying`;
}

export const DELETION_NEEDS_CHECK_TEXT = `Deletion needs a check by ${brand().name}’s operators.`;

/** TAS-592 (§4.59 R9): the operation's read answered 404 `RESOURCE_NOT_FOUND`. */
export const DELETION_NOT_FOUND_TEXT = "This deletion can’t be found any more.";

/** Its operation could not be read (400, 403, 404): nothing is concluded (R5). */
export const unreadableSentence = (key: string) => `${brand().name} can’t read how the deletion of ${key} is going, so it can’t say whether it’s done.`;

/** `FAILED` (R6): never «was not deleted». */
export const failedSentence = (key: string) => `${brand().name} couldn’t finish deleting ${key}. Some of its content may already be gone.`;

/** `FAILED`'s detail: «{failureCode} · operation» before the copyable id. */
export const failedDetail = (failureCode: string | null) => `${failureCode ?? "FAILED"} · operation`;

export const CHECK_AGAIN = "Check again";

/** The page's status, said on `/projects` only (R6). */
export const deletedStatus = (key: string) => `${key} was deleted.`;
export const manualReviewStatus = (key: string) => `${brand().name} needs to check the deletion of ${key} before it can finish.`;
