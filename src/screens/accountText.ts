import { wasAnswered } from "../api/accountCredentials";
import { apiErrorFacts, refusalCode, refusalRetryAfter, refusalViolations } from "../api/errors";
import { formatLockDeadline } from "../lib/accountLock";
import { tooManyAttemptsText } from "./authText";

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
  const where =
    maskedDestination !== null
      ? delivery === "TELEGRAM"
        ? `We sent a code to ${maskedDestination} in Telegram.`
        : `We sent a code to ${maskedDestination}.`
      : delivery === "EMAIL"
        ? "We sent a code by email."
        : delivery === "TELEGRAM"
          ? "We sent a code to your Telegram."
          : "We sent you a code.";
  const until = challenge.expiresAt === null ? null : new Date(challenge.expiresAt);
  if (until === null || !Number.isFinite(until.getTime())) return where;
  return `${where} It works until ${formatLockDeadline(until, now).text}.`;
}

/**
 * What a typed or pasted code is sent as (api-contract-guard Q6, precedent
 * `inviteTokenFromInput`): every whitespace character — the no-break space
 * included — and every dash taken out, and nothing else changed: no
 * truncation, no other digits converted, nothing refused. The server's 400
 * decides what is a code.
 */
export function normalizeCode(value: string): string {
  return value.replace(/[\s\p{Pd}−]/gu, "");
}

/* ----------------------------------------------------------- the refusals */

/**
 * Whether anything answered: an HTTP status — or an answer this build could
 * not read (`MalformedAnswerError`), which the server did send. A request that
 * never reached the server has neither.
 */
export const answered = (error: unknown): boolean => wasAnswered(error);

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

/** One line of a refusal's violations: the field it marks — only an exact contract name — and its words. */
export interface ViolationLine {
  field: string | null;
  text: string;
}

/**
 * A 400's `Problem.violations` as the ErrorNote prints them (art-director B6,
 * with the guard's precision): the server's words verbatim, one line each, in
 * the form's field order — a field the form does not have after them, in the
 * server's order — and, with two lines or more, each of the form's prefixed
 * with its label. A line marks a field only when the violation names it
 * exactly. Empty for anything that is not a 400 with violations.
 */
export function violationLines(error: unknown, fields: readonly FormField[]): ViolationLine[] {
  if (apiErrorFacts(error).status !== 400) return [];
  const rank = (field: string) => {
    const index = fields.findIndex((item) => item.name === field);
    return index < 0 ? fields.length : index;
  };
  const ordered = refusalViolations(error)
    .map((violation, index) => ({ violation, index }))
    .sort((a, b) => rank(a.violation.field) - rank(b.violation.field) || a.index - b.index);
  const several = ordered.length >= 2;
  return ordered.map(({ violation }) => {
    const known = fields.find((item) => item.name === violation.field) ?? null;
    return {
      field: known?.name ?? null,
      text: several && known !== null ? `${known.label}: ${violation.message}` : violation.message,
    };
  });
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
export const DELETION_NOT_READY_TEXT = "Taska can’t delete accounts yet.";
export const DELETION_REFUSED_TEXT = "Your account can’t be deleted right now.";
export const DELETION_ALLOWED_STATUS = "Your account can be deleted.";
export const DELETION_READ_FAILED_TEXT = "Taska couldn’t check whether your account can be deleted.";
export const DELETION_READ_LOST_TEXT = "The server could not be reached, so Taska couldn’t check your companies.";

/* R5 — blocked. */
export const DELETION_BLOCKED_TEXT = "Your account can’t be deleted yet.";
export const OWNED_GROUP_TITLE = "Companies you own";
/** «Settings › General» held together by no-break spaces, so a narrow line never starts with «›» (art-director build note 2). */
export const OWNED_GROUP_TEXT = "Transfer each one to another member in its Settings\u00a0›\u00a0General.";
/** Said of every owned company alike: the client does not know which one is FREE (A30/A32), and the server decides. */
export const OWNED_GROUP_RULE =
  "Only a paid company with a current paid period can be transferred. A free company has to be deleted instead, and this version of Taska can’t delete companies yet.";
export const LAST_ADMIN_GROUP_TITLE = "Companies where you’re the only active admin";
export const LAST_ADMIN_GROUP_TEXT = "Make another active member an admin of each one in its Settings\u00a0›\u00a0Members.";
/** A listed company the server sent without a name. */
export const UNNAMED_COMPANY = "Unnamed company";
/** The rest of a group — the ids not in the companies list and the part beyond the sample: «and {n} more». */
export const moreCompaniesText = (n: string) => `and ${n} more`;
/** A group none of whose companies could be named (R5). */
export const unnamedCompaniesText = (n: string) =>
  n === "1" ? "1 company — its name couldn’t be loaded." : `${n} companies — their names couldn’t be loaded.`;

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

/** R7 — where the code will go: the account's full address from `GET /users/me`, or the channel alone. */
export const deletionCodeTargetText = (email: string | null) =>
  email ? `We’ll send a code to ${email}.` : "We’ll send a code to your email.";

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
