import { brand } from "../lib/brand";
import { apiErrorFacts, isTenancyUnavailable, isWorkspaceClosed, refusalCode, refusalDetailsCode, refusalRetryAfter } from "../api/errors";
import type { WorkspaceClosedEvent } from "../api/TaskaApi";
import { reasonedRefusal } from "../lib/companyRestrictions";
import { isMismatchedApproval } from "../lib/connectRequest";
import { tooManyAttemptsText } from "./authText";

/*
 * The words of «Choose a company» for an app's connection (TAS-544, DESIGN.md
 * §4.51), and which row of its refusal table a failure is — pure, so every
 * sentence and every consequence is pinned by a unit test rather than by the
 * screen that happens to draw it.
 */

export const CONNECT_TITLE = "Choose a company";
export const CONNECT_NO_COMPANY_TITLE = "You’re not in a company yet";
export const CONNECT_INVALID_TITLE = "This connection request isn’t valid";
export const CONNECT_NO_ORIGIN_TITLE = "Apps can’t be connected here yet";

export const CONNECT_INVALID_TEXT = "Go back to the app and start connecting again.";
export const CONNECT_NO_ORIGIN_TEXT = `This version of ${brand().name} can’t connect apps to a company yet. Go back to the app.`;
export const CONNECT_NO_COMPANY_TEXT =
  `An app can work in ${brand().name} only inside a company. Ask a company admin to invite you, or create a company, then connect the app again.`;
export const CONNECT_NONE_OPEN_TEXT = "None of your companies is open, so the app can’t be connected to one.";
export const CONNECT_LOADING_TEXT = "Loading your companies";
export const CONNECT_READ_FAILED_TEXT = "Your companies could not be loaded.";
export const CONNECT_CHOOSE_TEXT = "Choose the one company it will work in. You’ll confirm on the next page.";

/** The row's state line after a refusal (§4.51 «Выключенная строка»). */
export const ROW_INACTIVE_TEXT = "You no longer have access";
export const ROW_CANT_OPEN_TEXT = "Can’t be opened";

export const CONNECT_SPENT_TEXT =
  "This connection request can’t take a company any more: it expired, or a company was already chosen for it. Start connecting again from the app.";
export const CONNECT_UNKNOWN_TEXT =
  `${brand().name} couldn’t confirm the company was chosen. Press Continue again — it won’t be chosen twice.`;

/** «{Company}» at the start of a sentence. */
const start = (company: string | null) => company ?? "This company";
/** «{Company}» inside one. */
const inside = (company: string | null) => company ?? "this company";

/**
 * The lead's first sentence, in three pieces so the host can sit in its own
 * `bdi` (§4.51 «Анатомия»): «The app at {host} is asking for …» for an
 * `https:` `client_id`, else «An app is asking for …». `offline_access` is
 * never named.
 */
export function connectLead(host: string | null, write: boolean): { before: string; host: string | null; after: string } {
  const after = write ? ` is asking for read and write access to ${brand().name}.` : ` is asking for read access to ${brand().name}.`;
  return host === null ? { before: "An app", host: null, after } : { before: "The app at ", host, after };
}

/** The lead's second sentence once an approval may exist for `company` (§4.51 «Возврат после одобрения»). */
export function connectChosenText(company: string | null): string {
  return `You chose ${inside(company)} for it. Continue to confirm on the next page; to use another company, start connecting again from the app.`;
}

/** What a refusal does to the step besides saying it (§4.51 «Отказы», the table's third column). */
export type ConnectEffect =
  /** The row is disabled with «You no longer have access». */
  | "inactive"
  /** The row is disabled with «Can’t be opened». */
  | "cant-open"
  /** The request is used up: erased, Continue steadily unavailable. */
  | "spent"
  /** The outcome is unknown: the choice locked until a final answer, the same key and body again. */
  | "unknown"
  /** A 201 that failed the answer check: an approval exists — no navigation, locked, Continue steadily unavailable. */
  | "mismatch"
  /**
   * The server spent nothing — 403 `ACCOUNT_MISMATCH` (TAS-556): nothing locks,
   * no row is switched off, the request stays, and the next press mints a new key.
   */
  | "rekey"
  /** Nothing beyond the sentence. */
  | "none";

export interface ConnectRefusal {
  text: string;
  /** The server's words — only in «couldn’t confirm» (§4.51: the blueprint's operation, §5.9). */
  serverWords: string | null;
  requestId: string | null;
  effect: ConnectEffect;
}

const tail = (another: boolean) => (another ? " Choose another company." : "");

/** §4.51's row for 403 `ACCOUNT_MISMATCH` on the approval (TAS-556). */
export const CONNECT_ACCOUNT_MISMATCH_TEXT =
  `You’re signed in to ${brand().name} as a different account than the one connecting this app. Sign in as that account, then start connecting again from the app.`;

/** The one sentence of a row that can no longer be chosen. */
function rowRefusal(effect: "inactive" | "cant-open", company: string | null, another: boolean, requestId: string | null): ConnectRefusal {
  const text =
    effect === "inactive"
      ? `You no longer have access to ${inside(company)}, so the app can’t work in it.${tail(another)}`
      : `${start(company)} can’t be opened, so the app can’t work in it.${tail(another)}`;
  return { text, serverWords: null, requestId, effect };
}

/** No answer, or a 5xx or a 408: the request may have been applied. */
const isIndefinite = (status: number | null) => status === null || status === 408 || status >= 500;

/**
 * Entering the chosen company refused (`enterCompany`, api-contract-guard
 * ruling 7): nothing was approved, so nothing is locked (§4.51 «Отказ входа не
 * запирает выбор»). `another`: a row besides this one can still be chosen —
 * the «Choose another company.» tail (BL2).
 */
export function enterRefusal(error: unknown, company: string | null, another: boolean): ConnectRefusal {
  const other: ConnectRefusal = { text: `The app was not connected to ${inside(company)}.`, serverWords: null, requestId: null, effect: "none" };
  if (isWorkspaceClosed(error) || isTenancyUnavailable(error)) return other;
  const { status, requestId, message } = apiErrorFacts(error);
  const code = refusalCode(error);
  if (code === "MEMBERSHIP_INACTIVE") return rowRefusal("inactive", company, another, requestId);
  // A company that can't be opened: 404 `TENANT_NOT_FOUND`, and the mock's lifecycle answer.
  if (code === "TENANT_NOT_FOUND" || code === "INVALID_STATE") return rowRefusal("cant-open", company, another, requestId);
  if (code === "READ_ONLY" || code === "CAPABILITY_DISABLED") {
    const text = reasonedRefusal(error, company, "no app can be connected to it right now.") ?? `Apps can’t be connected to ${inside(company)} right now.`;
    return { text, serverWords: null, requestId, effect: "none" };
  }
  if (status === 429 || code === "RATE_LIMITED") {
    return { text: tooManyAttemptsText(refusalRetryAfter(error)), serverWords: null, requestId, effect: "none" };
  }
  // The company was not opened: no approval was asked for, so the choice stays
  // free and nothing is promised about an approval that never happened.
  if (isIndefinite(status)) {
    const text = `${brand().name} couldn’t open ${inside(company)} right now. Press Continue to try again.`;
    return { text, serverWords: status === null ? null : message, requestId, effect: "none" };
  }
  return { ...other, requestId };
}

/**
 * The approval refused (`approveTenantOAuthGrant`, api-contract-guard ruling
 * 7). `closed`: the tab's company was closed by this answer — the session
 * layer then rejects `WorkspaceClosedError` and says why in
 * `onWorkspaceClosed`; `null` for a `WorkspaceClosedError` without one, an
 * answer that belongs to a context the tab left, whose outcome is unknown.
 */
export function approveRefusal(
  error: unknown,
  closed: WorkspaceClosedEvent | null,
  company: string | null,
  another: boolean,
): ConnectRefusal {
  if (isMismatchedApproval(error)) {
    return {
      text: `${brand().name}’s answer didn’t match this connection request, so the app was not connected to ${inside(company)}. Start connecting again from the app.`,
      serverWords: null,
      requestId: error.requestId,
      effect: "mismatch",
    };
  }
  const other = (requestId: string | null): ConnectRefusal => ({
    text: `The app was not connected to ${inside(company)}.`,
    serverWords: null,
    requestId,
    effect: "none",
  });
  // Refused without a request: this build cannot approve one.
  if (isTenancyUnavailable(error)) return other(null);
  if (isWorkspaceClosed(error)) {
    if (closed === null) return { text: CONNECT_UNKNOWN_TEXT, serverWords: null, requestId: null, effect: "unknown" };
    if (closed.reason === "MEMBERSHIP_INACTIVE") return rowRefusal("inactive", company, another, closed.requestId);
    return other(closed.requestId);
  }
  const { status, requestId, message, details } = apiErrorFacts(error);
  // §4.51 (TAS-556): the account signed in here is not the one the app's
  // authorization request was started for — another company would not help.
  // Not a blueprint code the gateway lists (`refusalCode`), so read as sent.
  if (apiErrorFacts(error).code === "ACCOUNT_MISMATCH" || refusalDetailsCode(error) === "ACCOUNT_MISMATCH") {
    return { text: CONNECT_ACCOUNT_MISMATCH_TEXT, serverWords: null, requestId, effect: "rekey" };
  }
  const code = refusalCode(error);
  if (code === "MEMBERSHIP_INACTIVE") return rowRefusal("inactive", company, another, requestId);
  if (code === "INVALID_STATE") return { text: CONNECT_SPENT_TEXT, serverWords: null, requestId, effect: "spent" };
  if (code === "CAPABILITY_DISABLED") {
    const flags = details !== null && Object.hasOwn(details, "disabledFlags") ? details.disabledFlags.split(",").map((flag) => flag.trim()) : [];
    // Only the free plan's switch: another company may help. MCP off, or no flags at all: none would.
    const text =
      flags.includes("FREE_MCP") && !flags.includes("MCP")
        ? `Apps can’t be connected to ${inside(company)} on its free plan.${tail(another)}`
        : `Apps can’t be connected to ${inside(company)} right now.`;
    return { text, serverWords: null, requestId, effect: "none" };
  }
  if (status === 429 || code === "RATE_LIMITED") {
    return { text: tooManyAttemptsText(refusalRetryAfter(error)), serverWords: null, requestId, effect: "none" };
  }
  // 503 included: it may come after the approval was committed (B5).
  if (isIndefinite(status)) {
    return { text: CONNECT_UNKNOWN_TEXT, serverWords: status === null ? null : message, requestId, effect: "unknown" };
  }
  return other(requestId);
}
