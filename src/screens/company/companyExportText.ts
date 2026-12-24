import { brand } from "../../lib/brand";
import { apiErrorFacts, isB2bErrorCode, isWorkspaceClosed, refusalCode, refusalReasons, refusalRetryAfter } from "../../api/errors";
import type { Export } from "../../api/tenantExports";
import { CLOSING_CODES } from "../../api/webSession";
import type { CompanyCapability } from "../../api/billing";
import { firstKnownRestriction, restrictionClause } from "../../lib/companyRestrictions";
import { formatWait } from "../authText";
import { formatDeadline } from "../companySetupText";
import { formatBytes } from "../../lib/plans";
import { companyInside, companyStart } from "./companyGeneralText";

/*
 * The words of Company › Export (TAS-505, DESIGN.md §4.46) and how a refusal
 * is read, as pure values, so every sentence and every branch is pinned by a
 * unit test. The UI says «company», «export», «archive», «attachments»,
 * «queued» — never «tenant», «workspace», «job», «flag», «manifest», «scope»
 * or a percentage. A refusal is read **by its `reasons` first, then by its
 * code** (api-contract-guard B5, ruling 5): develop's evaluator refuses a
 * content-closed export `READ_ONLY` with the reason and a flag-off one
 * `CAPABILITY_DISABLED`, and both together as `CAPABILITY_DISABLED` with the
 * reason. Every refusal line carries its request id; the server's words only
 * where §4.46 says so.
 */

export const EXPORT_LOADING_TEXT = "Loading export";
export const EXPORT_NOTE = "Only the last export you started in this browser is shown here.";
export const REPLACE_TEXT = "A new export takes this one’s place on this page.";
export const ATTACHMENTS_LABEL = "Include attachments";
export const ATTACHMENTS_DESCRIPTION =
  "Files attached to issues are added too. The archive can be much larger and take longer to prepare and download.";
export const AVAILABLE_NOTE = "Downloading doesn’t extend it.";

/** §4.46's lead — one for every role, waiting for no read. */
export const exportLeadText = (company: string | null) =>
  `A copy of ${companyInside(company)}’s work to download: the projects you can open and their issues, as JSON files in a ZIP archive. Admins get every project. Invoices, payment details, passwords and access tokens are never in it.`;

/* ------------------------------------------------------------- the status line */

/** The status line: its fact, and the explanation after it — the date of an expired one a `<time>` between `before` and `after`. */
export interface StatusWords {
  fact: string;
  before: string;
  /** The formatted `expiresAt` of an EXPIRED export, or `null`. */
  deadline: string | null;
  after: string;
}

const LEAVE = " You can leave this page; the export carries on and shows here when it’s ready.";

/** The line for an export's state (§4.46 «Состояния»); a state outside the dictionary is its code as it came (§6). */
export function statusWords(item: Pick<Export, "state" | "expiresAt">, now: Date = new Date()): StatusWords {
  const plain = (fact: string, before = ""): StatusWords => ({ fact, before, deadline: null, after: "" });
  switch (item.state) {
    case "QUEUED":
      return plain("Queued.", ` It starts shortly.${LEAVE}`);
    case "RUNNING":
      return plain("Being prepared.", ` For a large company this can take a while.${LEAVE}`);
    case "READY":
      return plain("Ready to download.");
    case "FAILED":
      return plain("Failed.", ` ${brand().name} couldn’t prepare this export.`);
    case "EXPIRED":
      return item.expiresAt === null
        ? plain("Expired.")
        : { fact: "Expired.", before: " It could be downloaded until ", deadline: formatDeadline(item.expiresAt, now), after: "." };
    default:
      return plain(item.state);
  }
}

/** A 404 on arrival or after a refused download: the record is already forgotten, the line stays until the reader leaves. */
export const GONE_WORDS: StatusWords = {
  fact: "No longer available.",
  before: ` ${brand().name} no longer has the last export you started here.`,
  deadline: null,
  after: "",
};

/** The states a poll follows (ruling 7); every other one — and a state this build does not know — stops it. */
export const isUnderWay = (state: string) => state === "QUEUED" || state === "RUNNING";

/* ------------------------------------------------------------- announcements */

/** What the hidden status says when a background read finds an outcome; QUEUED → RUNNING says nothing. */
export function outcomeStatus(item: Pick<Export, "state" | "expiresAt">, now: Date = new Date()): string | null {
  switch (item.state) {
    case "READY":
      return item.expiresAt === null
        ? "The export is ready to download."
        : `The export is ready to download until ${formatDeadline(item.expiresAt, now)}.`;
    case "FAILED":
      return "The export failed. You can start a new one.";
    case "EXPIRED":
      return EXPIRED_STATUS;
    default:
      return null;
  }
}

export const EXPIRED_STATUS = "The export has expired.";
export const GONE_STATUS = `${brand().name} no longer has this export.`;
export const DOWNLOADED_STATUS = "The archive was downloaded.";
export const CANCELLED_STATUS = "The download was cancelled.";

/* ------------------------------------------------------------ the facts */

/** «Included» / «Not included» — the browser's own record of the request (the answer does not say, ask A156). */
export const attachmentsWord = (included: boolean) => (included ? "Included" : "Not included");

/** The progress line while the archive arrives: the bytes the client really has, and the export's size when it came. */
export function downloadingText(received: number, sizeBytes: string | null): string {
  const got = formatBytes(String(Math.max(0, Math.floor(received))));
  return sizeBytes === null ? `Downloading… ${got}` : `Downloading… ${got} of ${formatBytes(sizeBytes)}`;
}

/* ------------------------------------------------------ reading a refusal */

/** A refusal a section never speaks of: the shell says what happened to the company (§4.35). */
export function isShellsRefusal(error: unknown): boolean {
  if (isWorkspaceClosed(error)) return true;
  const code = refusalCode(error);
  return code !== null && CLOSING_CODES.has(code);
}

/**
 * §4.35's turn for a refusal whose `reasons` say the company's content is
 * closed — «Taska has blocked {Company}», «{Company} is paused» — or that it
 * has never opened (`PENDING_FIRST_PAYMENT`, or the code `PAYMENT_PENDING`):
 * «{Company} hasn’t opened yet». `null` for anything else.
 */
export function contentClosedTurn(error: unknown, company: string | null): { turn: string; pending: boolean } | null {
  const reasons = refusalReasons(error);
  if (reasons.includes("PLATFORM_BLOCK")) return { turn: restrictionClause("PLATFORM_BLOCK", company), pending: false };
  if (reasons.includes("OWNER_PAUSE")) return { turn: restrictionClause("OWNER_PAUSE", company), pending: false };
  if (reasons.includes("PENDING_FIRST_PAYMENT") || refusalCode(error) === "PAYMENT_PENDING") {
    return { turn: `${companyStart(company)} hasn’t opened yet`, pending: true };
  }
  return null;
}

/** An answer that never came, or one that says nothing about the request: no status, 408, 5xx. Never a 429. */
export function isUnanswered(error: unknown): boolean {
  const { status } = apiErrorFacts(error);
  return status === null || status === 408 || status >= 500;
}

const isRateLimited = (error: unknown) => apiErrorFacts(error).status === 429 || refusalCode(error) === "RATE_LIMITED";

/** A 404 that is about the export — `RESOURCE_NOT_FOUND`, or a 404 with no closing code (ruling 3). */
export function isExportGone(error: unknown): boolean {
  if (isShellsRefusal(error)) return false;
  return refusalCode(error) === "RESOURCE_NOT_FOUND" || apiErrorFacts(error).status === 404;
}

const isForbidden = (error: unknown) => apiErrorFacts(error).status === 403;

/** «Try again in {wait}.» (§4.31) — or «Try again later.» when the refusal named no wait. */
const tryAgainIn = (seconds: number | null) => (seconds === null ? "Try again later." : `Try again in ${formatWait(seconds)}.`);

/** One refusal as a section draws it: its sentence, the server's words when they are shown, and its request id. */
export interface RefusalNote {
  text: string;
  words: string | null;
  requestId: string | null;
}

const note = (error: unknown, text: string, words: string | null = null): RefusalNote => ({
  text,
  words,
  requestId: apiErrorFacts(error).requestId,
});

/* ------------------------------------------------------------ the start */

/** A start's refusal, and what it leaves: the key still the press's (no answer came), or a wait before the next press. */
export interface StartRefusal extends RefusalNote {
  /** No answer came: the next press re-sends the same key and body while the checkbox is untouched (ruling 6). */
  keepKey: boolean;
  /** A 429's wait, in seconds — Start is `aria-disabled` for as long. */
  waitSeconds: number | null;
}

/** §4.59 R11: `CAPABILITY_DISABLED` on the start, or in `export.create` — with `EXPORT` in `disabledFlags` or without it. */
export const EXPORTS_OFF_TEXT = "Exports are turned off for this company.";

/**
 * TAS-592 (§4.59 R11): Start export follows the company's `export.create`.
 * Allowed, or not carried (the read failed or has not answered) — the button,
 * and the server stays the judge. Otherwise no button, and why, **from the
 * element alone**: the flag off (`CAPABILITY_DISABLED`) — exports are off; a
 * restriction it names — its clause (§4.35); neither — the scope's sentence,
 * as a refused start says it. The server answers a paused or blocked company
 * here with `SCOPE_DENIED` and no reason; the pause another read knows of is
 * not put in its place (API-DIVERGENCE «TAS-592»).
 */
export function exportStartWithheld(capability: CompanyCapability | null, company: string | null): string | null {
  if (capability === null || capability.allowed) return null;
  if (capability.denialCodes.includes("CAPABILITY_DISABLED")) return EXPORTS_OFF_TEXT;
  const restriction = firstKnownRestriction(capability.restrictions);
  if (restriction !== null) return `${restrictionClause(restriction, company)}, so its work can’t be exported right now.`;
  return `You can’t start an export in ${companyInside(company)}.`;
}

/**
 * §4.46's start table, read by `reasons`, then by the code; `null` for a
 * refusal the shell speaks of (a moved context, a closing code).
 */
export function startRefusal(error: unknown, company: string | null, readyShown: boolean): StartRefusal | null {
  if (isShellsRefusal(error)) return null;
  const plain = (text: string, words: string | null = null): StartRefusal => ({ ...note(error, text, words), keepKey: false, waitSeconds: null });
  const closed = contentClosedTurn(error, company);
  if (closed !== null) {
    return plain(closed.pending ? `${closed.turn}, so its work can’t be exported.` : `${closed.turn}, so its work can’t be exported right now.`);
  }
  if (isRateLimited(error)) {
    const seconds = refusalRetryAfter(error);
    return { ...plain(`Too many exports were started just now. ${tryAgainIn(seconds)}`), waitSeconds: seconds };
  }
  if (isUnanswered(error)) {
    return {
      ...plain(`${brand().name} couldn’t confirm the export was started. Try again — it won’t start a second one.`, apiErrorFacts(error).message),
      keepKey: true,
    };
  }
  const code = refusalCode(error);
  // TAS-592 (§4.59 R11): with `EXPORT` among `disabledFlags` or without it — the route has that one flag, and
  // tenant-service sends none (API-DIVERGENCE «TAS-592»).
  if (code === "CAPABILITY_DISABLED") {
    return plain(readyShown ? `${EXPORTS_OFF_TEXT} The ready one can still be downloaded until it expires.` : EXPORTS_OFF_TEXT);
  }
  if (code === "SCOPE_DENIED") return plain(`You can’t start an export in ${companyInside(company)}.`);
  if (code === "INVALID_STATE" && apiErrorFacts(error).status === 409) return plain("An export can’t be started right now.");
  // Everything else: the section's own sentence — the server's words only for a code outside the dictionary, never for a 422.
  const { code: raw, message, status } = apiErrorFacts(error);
  const unknown = !isB2bErrorCode(code ?? raw);
  return plain("The export was not started.", unknown && status !== 422 ? message : null);
}

/* ------------------------------------------------------------ the reads */

/** What a read of the export (on arrival, by «Try again», by a poll or at a boundary) was refused with. */
export type ReadRefusal =
  /** The shell's (a moved context, a closing code): nothing changes here. */
  | { kind: "shell" }
  /** The export is no longer there: forget it. */
  | { kind: "gone" }
  /** The company's content is closed or it has never opened — the record stays; one re-read on a return to the tab. */
  | { kind: "closed"; note: RefusalNote }
  /** Another 403: no longer the reader's — the record stays, nothing is polled. */
  | { kind: "denied"; note: RefusalNote }
  /** A 429: wait, then go on — not a failure. */
  | { kind: "wait"; seconds: number | null; note: RefusalNote }
  /** No answer, 5xx, an answer about another company or export, or one with no export: the state could not be read. */
  | { kind: "failed"; note: RefusalNote }
  /** Any other 4xx: a poll stops on it; on arrival it is a read that failed. */
  | { kind: "stopped"; note: RefusalNote };

export const READ_FAILED_TEXT = "This export’s state could not be loaded.";
export const REFRESH_FAILED_TEXT = "This export’s state could not be refreshed. The last known state is shown.";
export const DENIED_TEXT = "This export is no longer available to you.";

export function readRefusal(error: unknown, company: string | null): ReadRefusal {
  if (isShellsRefusal(error)) return { kind: "shell" };
  if (isExportGone(error)) return { kind: "gone" };
  const closed = contentClosedTurn(error, company);
  if (closed !== null) return { kind: "closed", note: note(error, `${closed.turn}, so this export can’t be shown right now.`) };
  if (isForbidden(error)) return { kind: "denied", note: note(error, DENIED_TEXT) };
  if (isRateLimited(error)) return { kind: "wait", seconds: refusalRetryAfter(error), note: note(error, READ_FAILED_TEXT) };
  if (isUnanswered(error)) return { kind: "failed", note: note(error, READ_FAILED_TEXT) };
  return { kind: "stopped", note: note(error, READ_FAILED_TEXT) };
}

/* --------------------------------------------------------- the download */

/** A refused download, as the tab's download store hands it over once the follow-up read has said what it could. */
export type DownloadRefusalReading =
  | { kind: "shell" }
  /** One `getTenantExport` decides: a 403 that names no closed content, or a 404 (§4.46 «Отказ скачивания»). */
  | { kind: "decide" }
  | { kind: "note"; note: RefusalNote };

/** §4.46's download table, before the follow-up read. */
export function downloadRefusal(error: unknown, company: string | null): DownloadRefusalReading {
  if (isShellsRefusal(error)) return { kind: "shell" };
  const closed = contentClosedTurn(error, company);
  if (closed !== null) return { kind: "note", note: note(error, `${closed.turn}, so this export can’t be downloaded right now.`) };
  if (isRateLimited(error)) return { kind: "note", note: note(error, `Too many downloads just now. ${tryAgainIn(refusalRetryAfter(error))}`) };
  if (isUnanswered(error)) {
    return { kind: "note", note: note(error, "The archive didn’t finish downloading. Try again.", apiErrorFacts(error).message) };
  }
  const status = apiErrorFacts(error).status;
  if (status === 403 || status === 404 || refusalCode(error) === "RESOURCE_NOT_FOUND") return { kind: "decide" };
  return { kind: "note", note: note(error, "The archive was not downloaded.") };
}

/**
 * The download's own sentence when the follow-up read still found it READY,
 * or could not be read (§4.46): by the download's code, with its request id.
 */
export function undecidedDownloadNote(error: unknown, company: string | null): RefusalNote {
  if (refusalCode(error) === "SCOPE_DENIED") {
    return note(
      error,
      `Your access in ${companyInside(company)} has changed since this export was made, so it can’t be downloaded. A new export holds what you can open now.`,
    );
  }
  if (isForbidden(error)) return note(error, "This export can’t be downloaded right now.");
  return note(error, "The archive was not downloaded.");
}

/* -------------------------------------------------------- the file's name */

const NAME_MAX = 80;
const UNSAFE = /[^\p{L}\p{N} ._-]/gu;

/**
 * The saved archive's name (api-contract-guard ruling 4, §4.46): «{Company}
 * export {YYYY-MM-DD}.zip», the date the UTC date of `createdAt`; without a
 * company name «Taska export {date}.zip»; without a readable `createdAt`, no
 * date. Anything but letters, digits, a space, «.», «-» and «_» becomes «-»,
 * and the whole is at most 80 characters — the company's part is what gives
 * way. `Content-Disposition` is not read: the gateway does not expose it to
 * the browser (ask A158a).
 */
export function exportFileName(company: string | null, createdAt: string | null): string {
  const time = createdAt === null ? Number.NaN : Date.parse(createdAt);
  const date = Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : null;
  const tail = `export${date === null ? "" : ` ${date}`}.zip`;
  const head = ((company ?? "").trim() || brand().name).replace(UNSAFE, "-").trim() || "export";
  const room = NAME_MAX - tail.length - 1;
  const kept = [...head].slice(0, room).join("").trimEnd();
  return `${kept} ${tail}`;
}
