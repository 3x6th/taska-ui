import { MalformedAnswerError, wasAnswered } from "../api/accountCredentials";
import { apiErrorFacts, refusalCode, refusalRetryAfter, refusalViolations } from "../api/errors";
import { formatLockDeadline } from "../lib/accountLock";
import { tooManyAttemptsText } from "./authText";

/** The wait §4.31 falls back on when a 429 names none. */
const DEFAULT_WAIT_S = 60;

/*
 * The words of the account's own credentials (TAS-527): the password reset in
 * the sign-in card and Settings › Account. Copy is the art-director's
 * pre-build ruling (its «Copy» table), with the orchestrator's decision 4 for
 * the recovery lead; which refusal a failure is follows api-contract-guard's
 * table (§7) and its Addendum, and is decided here once, from the status, the
 * blueprint's code and the violations' field names — never from the server's
 * words.
 */

/**
 * Under every new password of a reset or a change (DESIGN.md §4.42, TAS-556):
 * the gateway's policy at develop `51aeb232` — 8 to 128 characters, with these
 * classes by default (ask A102 answered). `/join` keeps its own 12.
 */
export const NEW_PASSWORD_HINT = "At least 8 characters, with an uppercase letter, a digit and a symbol.";

export const FORGOT_LEAD = "Enter the email you sign in with. If it belongs to a Taska account, we’ll send a link to choose a new password.";

/**
 * «Check your email» — the one sentence every 202 gets (B4). The address is the
 * one the reader typed, as it was sent; nothing in it comes from the answer.
 */
export const recoverySentText = (email: string, again: boolean) =>
  `If ${email} belongs to a Taska account, we’ve sent ${again ? "another link" : "a link"} there. Open it to choose a new password.`;

/**
 * Above the new password (orchestrator decision 4, art-director's build
 * review B2): the contract's fact — a completed recovery ends every session
 * and grant of the account (contracts.md, ask Q3) — in Settings' own verbs:
 * tokens are revoked, apps disconnected; and, with a session in this
 * browser, that it is one of them.
 */
export const recoveryLead = (signedInHere: boolean) =>
  signedInHere
    ? "Setting a new password signs you out of Taska on every device, this browser included. It also revokes your access tokens and disconnects your connected apps."
    : "Setting a new password signs you out of Taska on every device. It also revokes your access tokens and disconnects your connected apps.";

/**
 * The ghost under both recovery pages (art-director's build review N3): its
 * address is `/login` either way, which with a session held goes on into the
 * app — so then it says where it goes.
 */
export const backLabel = (signedIn: boolean) => (signedIn ? "Back to Taska" : "Back to sign in");

/** The forgot form's and Resend's press nothing answered (build review N2). */
export const REQUEST_LOST_TEXT = "The server could not be reached, so the link may or may not have been sent. Try again to make sure.";
export const RESEND_LOST_TEXT = "The server could not be reached, so another link may or may not have been sent. Try again to make sure.";

/** The one sentence for every way a link is dead (A101): 401, 422 `CONFIRMATION_EXPIRED`, a `token` violation. */
export const DEAD_LINK_TEXT =
  "This reset link no longer works: it expired or was already used. If you asked for more than one link, open the newest, or request a new one.";

export const NO_LINK_TEXT = "Open the link from your email again to choose a new password.";

/** `/login` after a recovery's 204 (`.auth-notice`, tied to Email). */
export const RECOVERED_NOTICE = "Password reset. Sign in with your email and new password.";

/** The code step's dead code: 422 `CONFIRMATION_EXPIRED` (expired or out of attempts) and 404 (unknown) alike. */
export const DEAD_CODE_TEXT = "This code can’t be used any more. Start over to get a new one.";

export const CODE_HINT = "Didn’t get it? Check your spam folder, or start over to send a new code.";

/* ------------------------------------ the email change at `270ac16d` (TAS-559) */

/*
 * DESIGN.md §4.55 A (R1–R5): Send a new code, an address already taken, a
 * Taska administrator, and an account with no password. The copy is the
 * section's table, verbatim.
 */

export const RESEND_LABEL = "Send a new code";
/** R1, «можно»: no wait left — or none named. */
export const RESEND_READY_HINT = "Didn’t get it? Check your spam folder, or send a new code.";
/** R1, «ожидание» — around the countdown: «You can send a new code in 0:42.» */
export const RESEND_WAIT_LEAD = "You can send a new code in";
/** R1, «ожидание после 429» — around the countdown; the server cannot tell an early resend from the fourth (ask B1), so it offers both ways. */
export const RESEND_TOO_MANY_LEAD = "Too many attempts. You can send a new code in";
export const RESEND_TOO_MANY_TAIL = ", or start over to get a new code.";
export const CODE_MISSING_HINT = "Enter the code.";
/** R1: a 201 that does not narrow, or names another challenge — no words, no id. */
export const RESEND_UNREADABLE_TEXT =
  "Taska’s answer couldn’t be read, so any new code it sent can’t be used here. Start over to get a new one.";
/** R1: no status, a 408 or a 5xx — a new code may have gone even after the gateway answered (release-reviewer N1): the same key on the next press. */
export const CODE_RESEND_LOST_TEXT =
  "The server could not be reached, so a new code may or may not have been sent. Press Send a new code again to make sure.";
/** R1: any other refusal — with the server's words and id. */
export const RESEND_FAILED_TEXT = "A new code was not sent.";

/** R1, a 201: the sentence above Code — the deadline is the challenge's, unchanged, and says so by being the same. */
export function codeResentText(challenge: { maskedDestination: string | null; expiresAt: string | null }, now = new Date()): string {
  const where = challenge.maskedDestination !== null ? `We sent a new code to ${challenge.maskedDestination}.` : "We sent a new code by email.";
  const until = challenge.expiresAt === null ? null : new Date(challenge.expiresAt);
  if (until === null || !Number.isFinite(until.getTime())) return where;
  return `${where} It works until ${formatLockDeadline(until, now).text}.`;
}

/** R1, a 201: the hidden status line. */
export const codeResentStatus = (challenge: { maskedDestination: string | null }) =>
  challenge.maskedDestination !== null ? `We sent a new code to ${challenge.maskedDestination}.` : "We sent a new code by email.";

/**
 * R1: the seconds to count down after a 429 — the refusal's own wait
 * (`Retry-After`), else `details.retryAfterSeconds`, else the minute (§4.31).
 */
export function tooManyWaitSeconds(error: unknown): number {
  const header = refusalRetryAfter(error);
  if (header !== null) return header;
  const { details } = apiErrorFacts(error);
  const raw = details !== null && Object.hasOwn(details, "retryAfterSeconds") ? details.retryAfterSeconds : null;
  return raw !== null && /^[1-9][0-9]{0,3}$/.test(raw) ? Number(raw) : DEFAULT_WAIT_S;
}

/** R2, 409 `EMAIL_IN_USE` on the start: under the row, no words. */
export const EMAIL_IN_USE_TEXT = "That email already belongs to a Taska account.";
/** R2, 409 `EMAIL_IN_USE` on the confirmation or a resend: the dead-code block's place. */
export const EMAIL_TAKEN_TEXT = "Another Taska account took that email before you confirmed. Start over with a different email.";
/** R4, 403 `OPERATOR_REQUIRED` on any of the three: no words, nothing marked. */
export const OPERATOR_REQUIRED_TEXT =
  "Your email was not changed. As a Taska administrator, your email can be changed only by Taska’s operators.";
/** R5: the first paragraph of step 1 for an account with no password. */
export const NO_PASSWORD_EMAIL_LEAD = "Your account has no password, so you can change your email only within 5 minutes of signing in.";
/** R5: a 400 on `currentPassword` for an account with no password — its sign-in is too old. */
export const NO_PASSWORD_REAUTH_TEXT =
  "It’s been more than 5 minutes since you signed in. Sign out and sign in again, then change your email right away.";

export const isEmailInUse = (error: unknown) => apiErrorFacts(error).status === 409 && refusalCode(error) === "EMAIL_IN_USE";
export const isOperatorRequired = (error: unknown) => apiErrorFacts(error).status === 403 && refusalCode(error) === "OPERATOR_REQUIRED";

export const EMAIL_CHANGED_TEXT = "Email changed. Sign in with the new address from now on.";
export const PASSWORD_CHANGED_TEXT = "Password changed.";

/**
 * The code step's first sentence (the «Copy» table): where the code went —
 * the server's mask when it sent one, else the channel — then, when the
 * challenge carries a deadline, until when it works: a clock on the reader's
 * own day, a date and a clock past it. Static: it does not tick.
 */
export function codeSentText(
  challenge: { delivery: string | null; maskedDestination: string | null; expiresAt: string | null },
  now = new Date(),
): string {
  const { delivery, maskedDestination } = challenge;
  // TELEGRAM's mask is the server's Russian literal (TAS-559 guard 3.4, ask
  // B4): never printed — the sentence names the channel alone.
  const where =
    delivery === "TELEGRAM"
      ? "We sent a code to your Telegram."
      : maskedDestination !== null
        ? `We sent a code to ${maskedDestination}.`
        : delivery === "EMAIL"
          ? "We sent a code by email."
          : "We sent you a code.";
  const until = challenge.expiresAt === null ? null : new Date(challenge.expiresAt);
  if (until === null || !Number.isFinite(until.getTime())) return where;
  return `${where} It works until ${formatLockDeadline(until, now).text}.`;
}

/**
 * What a typed or pasted code is sent as (api-contract-guard Q6, precedent
 * `inviteTokenFromInput`): every whitespace character — the no-break space
 * included — and every dash taken out, and nothing else changed: no
 * truncation, no other digits converted. Whether it is a code at all is
 * `isWholeCode`'s.
 */
export function normalizeCode(value: string): string {
  return value.replace(/[\s\p{Pd}−]/gu, "");
}

/**
 * A normalized code the client may send: exactly eight ASCII digits, the
 * server's own pattern. Anything else is refused here, with no request, as
 * `CODE_NOT_RIGHT_TEXT` on Code (DESIGN.md §4.55 R3, release-reviewer H1b):
 * the server's 400 on a code's form comes before it looks the challenge up,
 * and would read as definite after a deletion's lost answer.
 */
export const isWholeCode = (value: string): boolean => /^[0-9]{8}$/.test(value);

/** R3: a code that is not right — the server's violation on `code`, or one the client refuses by its form. */
export const CODE_NOT_RIGHT_TEXT = "That code isn’t right.";

/* ----------------------------------------------------------- the refusals */

/**
 * Whether anything answered: an HTTP status — or an answer this build could
 * not read (`MalformedAnswerError`), which the server did send. A request that
 * never reached the server has neither.
 */
export const answered = (error: unknown): boolean => wasAnswered(error);

/**
 * Whether «Send a new code» may have sent one all the same (DESIGN.md §4.55
 * R1, release-reviewer N1): no status, a 408 or any 5xx — the gateway can
 * answer after the command ran. The note says «may or may not», and the next
 * press goes with the same key. An unreadable 201 was answered.
 */
export function resendOutcomeUnknown(error: unknown): boolean {
  if (error instanceof MalformedAnswerError) return false;
  const { status } = apiErrorFacts(error);
  return status === null || status === 408 || status >= 500;
}

/** A 429 — or the blueprint's code for one. Its wait is `refusalRetryAfter`. */
export const isTooMany = (error: unknown): boolean => apiErrorFacts(error).status === 429 || refusalCode(error) === "RATE_LIMITED";

/** `Too many attempts. Try again in {wait}.` from the refusal's own wait (`Retry-After`). */
export const tooManyText = (error: unknown) => tooManyAttemptsText(refusalRetryAfter(error));

/**
 * A dead recovery link (api-contract-guard Addendum): a 401 of any code, a 422
 * `CONFIRMATION_EXPIRED`, or a violation named exactly `token`. Any other 422
 * is not one.
 */
export function isDeadLink(error: unknown): boolean {
  const { status } = apiErrorFacts(error);
  if (status === 401) return true;
  if (status === 422 && refusalCode(error) === "CONFIRMATION_EXPIRED") return true;
  return status === 400 && refusalViolations(error).some((violation) => violation.field === "token");
}

/** A dead code (orchestrator decision 3): 422 `CONFIRMATION_EXPIRED` and 404 `RESOURCE_NOT_FOUND`, and nothing else. */
export function isDeadCode(error: unknown): boolean {
  const { status } = apiErrorFacts(error);
  const code = refusalCode(error);
  return (status === 422 && code === "CONFIRMATION_EXPIRED") || (status === 404 && code === "RESOURCE_NOT_FOUND");
}

/** One field of a form, by its contract name, with the label the form gives it. */
export interface FormField {
  name: string;
  label: string;
}

/** One line of a refusal's violations: the field it marks — only an exact contract name — and its sentence; `null` for the form's own. */
export interface ViolationLine {
  field: string | null;
  text: string | null;
}

/**
 * The client's own sentence for a violation, by its `field` alone (DESIGN.md
 * §4.55 R3, TAS-559): the gateway's `violations[].message` is always the
 * literal «Invalid value», so the words are never the server's. The forms of
 * the account's credentials and its deletion share this map.
 */
export const VIOLATION_SENTENCES: Readonly<Record<string, string>> = {
  newEmail: "Enter a valid email address.",
  email: "Enter a valid email address.",
  currentPassword: "That password isn’t right.",
  newPassword: "That password doesn’t meet the rule under New password.",
  code: CODE_NOT_RIGHT_TEXT,
};

/**
 * A 400's `Problem.violations` as the ErrorNote prints them (§4.55 R3, §5.6
 * with its exception): one line per field the form has and the map names, in
 * the form's field order, the client's own sentence — no «Label:» prefix, the
 * sentence names its field — and at most one line `{field: null, text: null}`
 * after them for every violation of a field outside the two, which the form
 * prints as its general sentence with no words. A line marks a field only
 * when the violation names it exactly. Empty for anything that is not a 400
 * with violations.
 */
export function violationLines(error: unknown, fields: readonly FormField[]): ViolationLine[] {
  if (apiErrorFacts(error).status !== 400) return [];
  const violations = refusalViolations(error);
  const lines: ViolationLine[] = [];
  for (const field of fields) {
    const sentence = Object.hasOwn(VIOLATION_SENTENCES, field.name) ? VIOLATION_SENTENCES[field.name] : null;
    if (sentence !== null && violations.some((violation) => violation.field === field.name)) lines.push({ field: field.name, text: sentence });
  }
  const known = (name: string) => Object.hasOwn(VIOLATION_SENTENCES, name) && fields.some((field) => field.name === name);
  if (violations.some((violation) => !known(violation.field))) lines.push({ field: null, text: null });
  return lines;
}

/** The fields a refusal named exactly (`violationLines`), for `aria-invalid`. */
export function violatedFields(error: unknown, fields: readonly FormField[]): ReadonlySet<string> {
  return new Set(violationLines(error, fields).flatMap((line) => (line.field === null ? [] : [line.field])));
}

/* ------------------------------------------- deleting the account (TAS-508) */

/*
 * The words of the account's deletion: the Settings › Account panel, the
 * `/delete-account` page and `/account-deleted` (art-director's pre-build
 * ruling R1–R17 and its addendum, which wins where they differ). One copy for
 * both doors: every state, word and refusal is shared. Which refusal a failure
 * is follows api-contract-guard's B5 — the status and the blueprint's code,
 * never the server's words. Product words are «company» and «account».
 */

/** The danger zone's sentence under Settings › Account (R1). */
export const DELETION_ZONE_TEXT = "Deleting your account removes you from every company you belong to and signs you out everywhere.";

/** While the prerequisites are read (R3) — the status region's line. */
export const DELETION_CHECKING_TEXT = "Checking your companies";

/* R4 — what the read answers. */
/** TAS-559 §4.55 R6 (1): `reason` `ACCOUNT_DELETING` — the lead and the status alike. */
export const DELETION_DELETING_TEXT = "Your account is already being deleted.";
export const DELETION_NOT_READY_TEXT = "Taska can’t delete accounts yet.";
export const DELETION_REFUSED_TEXT = "Your account can’t be deleted right now.";
export const DELETION_ALLOWED_STATUS = "Your account can be deleted.";
export const DELETION_READ_FAILED_TEXT = "Taska couldn’t check whether your account can be deleted.";
export const DELETION_READ_LOST_TEXT = "The server could not be reached, so Taska couldn’t check your companies.";

/* R5 — blocked. */
export const DELETION_BLOCKED_TEXT = "Your account can’t be deleted yet.";
export const OWNED_GROUP_TITLE = "Companies you own";
/** §4.55 R8: replaces «Transfer each one…»; each row says its own way out. */
export const OWNED_GROUP_TEXT = "You can’t leave a company you own.";
export const LAST_ADMIN_GROUP_TITLE = "Companies where you’re the only active admin";
/** «Company › Members» held together by no-break spaces, so a narrow line never starts with «›» (§4.55 R9). */
export const LAST_ADMIN_GROUP_TEXT = "Make another active member an admin of each one in its Company\u00a0›\u00a0Members.";
/** A listed company the server sent without a name. */
export const UNNAMED_COMPANY = "Unnamed company";
/** The rest of a group beyond the rows shown: «and {n} more». */
export const moreCompaniesText = (n: string) => `and ${n} more`;
/** §4.55 R7: a count above zero with no company named — one row that is not a link. */
export const companiesCountText = (n: string) => (n === "1" ? "1 company" : `${n} companies`);

/**
 * §4.55 R8: an owned company's way out, by the first of its `resolutions` in
 * this order, with the place it is done — or none. An empty or unknown list
 * has no second line, and its name links to Company › General.
 */
export type OwnedResolution = { text: string | null; to: "/company/general" | "/projects" | null };
const OWNED_RESOLUTIONS: ReadonlyArray<readonly [string, OwnedResolution]> = [
  ["TRANSFER", { text: "Transfer ownership in Company\u00a0›\u00a0General.", to: "/company/general" }],
  ["CANCEL_CREATION", { text: "Cancel its creation — it hasn’t opened yet.", to: "/projects" }],
  ["WAIT_FOR_DELETION", { text: "It’s being deleted. Check again once it’s gone.", to: null }],
  ["DELETE", { text: "It has to be deleted, and this version of Taska can’t delete companies yet.", to: null }],
];
export function ownedResolution(resolutions: readonly string[]): OwnedResolution {
  const found = OWNED_RESOLUTIONS.find(([name]) => resolutions.includes(name));
  return found === undefined ? { text: null, to: "/company/general" } : found[1];
}

/*
 * R6 (lines 5 and 6 as the addendum has them) — what deleting does. Lines 4–6
 * are shared with `/account-deleted`, so the panel, the page and the after
 * page never say it differently. No contact is named (ask A158).
 */
export const DELETION_CONSEQUENCES: readonly string[] = [
  "You’re signed out of Taska everywhere at once, and your access tokens and connected apps stop working.",
  "You leave every company you belong to. The companies and their projects stay, and so do the issues and comments you wrote — shown as from a deleted user.",
  "This can’t be undone. Signing up again with the same email starts a new account, with nothing from this one.",
];
export const DELETION_DATA_TITLE = "What happens to your data";
export const DELETION_DATA_LINES: readonly string[] = [
  "Your profile is removed from Taska’s active systems within 30 days. Backups that still contain it are deleted within 35 days of being made.",
  "Invoices and payment records are kept separately for as long as the law requires, and aren’t deleted with your account. Taska releases them only after verifying who is asking.",
  "Anything under a legal hold is also kept separately, until the hold ends.",
];

/**
 * §4.55 R10 — where the code will go, with one channel offered: EMAIL's mask
 * from the read, or the channel alone; TELEGRAM's mask is never printed.
 */
export const deletionCodeTargetText = (channel: { channel: "EMAIL" | "TELEGRAM"; maskedDestination: string | null }) =>
  channel.channel === "TELEGRAM"
    ? "We’ll send a code to your Telegram."
    : channel.maskedDestination
      ? `We’ll send a code to ${channel.maskedDestination}.`
      : "We’ll send a code to your email.";
/** §4.55 R10 — two channels: the radio group's legend and titles. */
export const DELETION_CHANNEL_LEGEND = "Send the code to";
export const DELETION_CHANNEL_TITLES = { EMAIL: "Email", TELEGRAM: "Telegram" } as const;
/** §4.55 R10 — none offered. */
export const DELETION_NO_CHANNEL_TEXT =
  "Your account has no verified email or connected Telegram, so Taska can’t send you a code to delete it.";
/** §4.55 R11 — the code step's hint for a code sent to Telegram (it has no spam folder). */
export const TELEGRAM_CODE_HINT = "Didn’t get it? Start over to send a new code.";

/* R7 — Send code's refusals. */
export const DELETION_CODE_NOT_SENT_TEXT = "The code was not sent.";
/** No answer, a 408 or a 5xx but the policy's 503 (build NB1): the same sentence, with the server's words and id when it answered. */
export const DELETION_CODE_LOST_TEXT = "The server could not be reached, so the code may or may not have been sent. Send it again to make sure.";
/** R7 amended: a 201 whose purpose is not DELETE_ACCOUNT, or that does not narrow — no words, no id, a new key. */
export const DELETION_CODE_UNREADABLE_TEXT =
  "Taska’s answer couldn’t be read, so no code it may have sent can be used here. Send code again to get a new one.";
/** R10 amended: 409 `LAST_ADMIN` / `OWNER_MEMBERSHIP_PROTECTED` on Send code. */
export const DELETION_CODE_CHANGED_TEXT = "No code was sent: something changed since Taska checked your companies.";

/* R8 — the code step. */
export const DELETION_ACKNOWLEDGEMENT =
  "I understand that my account will be deleted, I’ll leave every company I belong to, and this can’t be undone.";
export const DELETION_ACKNOWLEDGEMENT_MISSING = "Tick this box to delete your account.";

/* R10 — Delete account's refusals. */
export const ACCOUNT_NOT_DELETED_TEXT = "Your account was not deleted.";
/** R10 amended: 409 `LAST_ADMIN` / `OWNER_MEMBERSHIP_PROTECTED` on Delete account. */
export const ACCOUNT_CHANGED_TEXT = "Your account was not deleted: something changed since Taska checked your companies.";
/** R10 amended: 409 `INVALID_STATE` on Delete account (it may mean a deletion already under way, A155) — the top note. */
export const DELETION_NOT_ACCEPTED_TEXT = "Taska didn’t accept this request.";
export const ACCOUNT_NOT_DELETED_NOT_READY_TEXT = "Your account was not deleted. Taska can’t delete accounts yet.";
/** An unknown outcome (build NB1, B4): no answer, a 408 or 5xx but the policy's 503, or after one anything not definite — with the server's words and id when it answered. Never «not deleted». */
export const ACCOUNT_DELETION_LOST_TEXT =
  "The server could not be reached, so your account may or may not have been deleted. Press Delete account again to make sure.";
/** R10: a 202 that says FAILED — the detail line (§4.38). */
export const failedOperationDetail = (operation: { id: string; failureCode: string | null }) =>
  operation.failureCode ? `${operation.failureCode} · operation ${operation.id}` : `operation ${operation.id}`;

/* R11 / R12 amended — `/account-deleted`. */
export const ACCOUNT_DELETED_TITLE = "Your account is being deleted";
export const ACCOUNT_DELETED_TEXT =
  "You’re signed out. Taska is signing you out everywhere else, turning off your access tokens and connected apps, and removing you from every company.";
export const ACCOUNT_DELETION_REVIEW_TEXT = "Taska needs to check this deletion first, which can take a while.";
export const deletionReferenceText = (id: string) => `Reference ${id}`;
export const ACCOUNT_DELETION_UNCONFIRMED_TITLE = "Taska couldn’t confirm whether your account was deleted";
export const ACCOUNT_DELETION_UNCONFIRMED_TEXT = "You’re signed out in this browser. Your account may or may not have been deleted.";

/* R17 — the door from `/companies`. */
export const DELETE_ACCOUNT_PAGE_TITLE = "Delete your account";

/**
 * The 409s that mean the companies changed since the check (B5a–c): on either
 * command, «something changed» and a fresh read. `INVALID_STATE` is not one —
 * neutral words, its title and id, and a fresh read too.
 */
export const isMembershipChange = (error: unknown) => {
  const code = refusalCode(error);
  return apiErrorFacts(error).status === 409 && (code === "LAST_ADMIN" || code === "OWNER_MEMBERSHIP_PROTECTED");
};

export const isInvalidState = (error: unknown) => apiErrorFacts(error).status === 409 && refusalCode(error) === "INVALID_STATE";

/** 503 `POLICY_NOT_CONFIGURED` on either command: the not-ready state. */
export const isPolicyNotConfigured = (error: unknown) =>
  apiErrorFacts(error).status === 503 && refusalCode(error) === "POLICY_NOT_CONFIGURED";
