import { apiErrorFacts, isWorkspaceClosed, refusalCode, refusalReasons, refusalRetryAfter, refusalViolations } from "../api/errors";
import {
  isUnconfirmedInvitationAnswer,
  isUnusableInvitationAnswer,
  type GrantedProject,
  type SkippedProject,
  type TenantInvitationPreview,
} from "../api/tenantInvitations";
import { isDisplayNameInvalid } from "../api/errors";
import { tooManyAttemptsText } from "./authText";

/*
 * The words of «Приглашение в компанию» (TAS-503, DESIGN.md §4.44) and which
 * of its rows a refusal is, as pure values and functions so they are pinned by
 * unit tests. The noun is «invitation», the reader's verb «join»; «accepted»
 * is only a state, and nothing here says tenant, seat, «Accept invite» or
 * «Activate» (§4.27's words). The server's own words are kept to the
 * unconfirmed answers and the unknown codes.
 *
 * Which refusal is which follows api-contract-guard's error map (Q3, ask A129)
 * — by the blueprint's code where one is named, never by a sentence.
 */

export const CHECKING_TEXT = "Checking your invitation";
export const JOIN_HINT = "Not your email address? Ask the person who invited you to invite the right one.";
export const JOIN_PASSWORD_HINT = "At least 12 characters.";
export const TERMS_LABEL = "I agree to Taska’s terms of service.";
export const TERMS_REQUIRED_TEXT = "Agree to the terms to create your account.";
/** The document title until the preview has named the company. */
export const INVITATION_DOCUMENT_TITLE = "Company invitation — Taska";
/** The heading of a refusal that names no company. */
export const INVITATION_TITLE = "Company invitation";

export const invitedTitle = (company: string) => `You’re invited to join ${company}`;
export const joinedTitle = (company: string) => `You joined ${company}`;

/**
 * Whether a preview can draw a working state (§4.44): the company, the mask
 * and an expiry the screen can show. Short of that it is «could not be
 * opened» — `requiresAccount` itself is already strict (`toTenantInvitationPreview`).
 */
export function usablePreview(preview: TenantInvitationPreview): preview is TenantInvitationPreview & {
  tenantName: string;
  invitedEmailMasked: string;
  expiresAt: string;
} {
  return (
    preview.tenantName !== null &&
    preview.invitedEmailMasked !== null &&
    preview.expiresAt !== null &&
    !Number.isNaN(Date.parse(preview.expiresAt))
  );
}

/** The line under the facts while a session is on this browser — the signed-in account's, or a foreign one beside a new account. */
export function sessionLineText(kind: "existing" | "new", email: string | null): string {
  const who = email ? `You’re signed in as ${email}.` : "You’re signed in on this browser.";
  return kind === "existing" ? who : `${who} The new account will be separate — you’ll sign in to it next.`;
}

/* ------------------------------------------------------- the preview's refusals */

export type PreviewRefusalKind =
  | "dead"
  | "accepted"
  | "expired"
  | "incomplete"
  | "closed"
  | "unconfirmed"
  | "rate-limited"
  | "unusable";

const RETRYABLE: ReadonlySet<PreviewRefusalKind> = new Set(["unconfirmed", "rate-limited"]);
export const isRetryablePreviewRefusal = (kind: PreviewRefusalKind) => RETRYABLE.has(kind);

/**
 * A refused preview's row (§4.44's table; api-contract-guard Q3): any 401 and
 * a 404 `RESOURCE_NOT_FOUND` are a dead link — unknown, replaced by a resend,
 * revoked; 409 `INVALID_STATE` accepted; 422 `INVITATION_EXPIRED`; 400
 * `VALIDATION_FAILED` the token's shape; 403 `READ_ONLY` /
 * `CAPABILITY_DISABLED` a company not taking members (the mock never refuses a
 * preview so, ask A133); a 429; no answer, a 408, a 5xx, a 2xx other than 200,
 * or a tab whose context moved meanwhile — not checked; anything else, an
 * unusable 200 included, could not be opened. A 404 that is not
 * `RESOURCE_NOT_FOUND` — the stand's static-resource answer for a route it
 * does not serve — is not a dead link: it is an unknown code.
 */
export function previewRefusalKind(error: unknown): PreviewRefusalKind {
  if (isWorkspaceClosed(error) || isUnconfirmedInvitationAnswer(error)) return "unconfirmed";
  if (isUnusableInvitationAnswer(error)) return "unusable";
  const { status } = apiErrorFacts(error);
  const code = refusalCode(error);
  if (status === 401) return "dead";
  if (code === "RESOURCE_NOT_FOUND") return "dead";
  if (code === "INVALID_STATE" && status === 409) return "accepted";
  if (code === "INVITATION_EXPIRED") return "expired";
  if (code === "VALIDATION_FAILED" && status === 400) return "incomplete";
  if (code === "READ_ONLY" || code === "CAPABILITY_DISABLED") return "closed";
  if (status === 429 || code === "RATE_LIMITED") return "rate-limited";
  if (status === null || status === 408 || status >= 500 || code === "DEPENDENCY_UNAVAILABLE") return "unconfirmed";
  return "unusable";
}

/** A refusal card's heading and text — or its `ErrorNote`, for the rows that have one. */
export interface RefusalCard {
  title: string;
  text: string | null;
  note: { text: string; serverWords: string | null; requestId: string | null } | null;
  retry: boolean;
}

const serverWordsOf = (error: unknown): string | null => {
  const { status, code, message } = apiErrorFacts(error);
  // Words only from something that answered: a request that never reached a server has the browser's.
  return status !== null || code !== null ? message : null;
};

const DEAD_TEXT_SIGNED_IN =
  "It was revoked, replaced by a newer email, or already accepted. If you already joined, the company is in your list; otherwise ask the person who invited you to invite you again.";
const DEAD_TEXT_SIGNED_OUT =
  "It was revoked, replaced by a newer email, or already accepted. If you already joined, sign in to open it; otherwise ask the person who invited you to invite you again.";
const INVITE_AGAIN = "Ask the person who invited you to invite you again.";

/** §4.44 «Отказ preview»: the card for a preview's refusal — no company name, the error carries none. */
export function previewRefusalCard(error: unknown, signedIn: boolean): RefusalCard {
  const kind = previewRefusalKind(error);
  const { requestId } = apiErrorFacts(error);
  switch (kind) {
    case "dead":
      return { title: "This invitation link doesn’t work", text: signedIn ? DEAD_TEXT_SIGNED_IN : DEAD_TEXT_SIGNED_OUT, note: null, retry: false };
    case "accepted":
      return {
        title: "This invitation was already accepted",
        text: signedIn ? "If you accepted it, the company is in your list." : "If you accepted it, sign in to open the company.",
        note: null,
        retry: false,
      };
    case "expired":
      return { title: "This invitation has expired", text: INVITE_AGAIN, note: null, retry: false };
    case "incomplete":
      return {
        title: "This invitation link is incomplete",
        text: "Open it again from your invitation email. If your email app breaks the link, copy all of it into the address bar.",
        note: null,
        retry: false,
      };
    case "closed":
      return {
        title: "This invitation can’t be used right now",
        text: "The company that sent it isn’t taking new members right now. Your invitation isn’t used up, so try again later.",
        note: null,
        retry: false,
      };
    case "rate-limited":
      return {
        title: INVITATION_TITLE,
        text: null,
        note: { text: tooManyAttemptsText(refusalRetryAfter(error)), serverWords: null, requestId },
        retry: true,
      };
    case "unconfirmed":
      return {
        title: INVITATION_TITLE,
        text: null,
        note: { text: "This invitation could not be checked.", serverWords: serverWordsOf(error), requestId },
        retry: true,
      };
    case "unusable":
      return {
        title: INVITATION_TITLE,
        text: null,
        note: { text: "This invitation could not be opened.", serverWords: serverWordsOf(error), requestId },
        retry: false,
      };
  }
}

/** A preview that answered 200 without what a working state needs — the table's «непригодный ответ». */
export const UNUSABLE_PREVIEW_CARD: RefusalCard = {
  title: INVITATION_TITLE,
  text: null,
  note: { text: "This invitation could not be opened.", serverWords: null, requestId: null },
  retry: false,
};

/** No token in this tab — a reload, or `/join` typed (§4.44). */
export function noTokenCard(signedIn: boolean): RefusalCard {
  return {
    title: "Open your invitation link",
    text: signedIn
      ? "A company invitation opens from the link in its email. If you already accepted it, the company is in your list."
      : "A company invitation opens from the link in its email. If you already accepted it, sign in to open the company.",
    note: null,
    retry: false,
  };
}

/* -------------------------------------------------------- the accept's outcomes */

export type FinalRefusal = "dead" | "accepted" | "expired";

/**
 * What a refused accept is (§4.44, api-contract-guard Q3):
 *
 * - `final` — the link is spent or dead (404 `RESOURCE_NOT_FOUND`, 409
 *   `INVALID_STATE`, 422 `INVITATION_EXPIRED`): the form goes, the token is
 *   forgotten. A 409 `INVALID_STATE` is read as «already accepted» whatever
 *   caused it; the card's words also cover a current member («or you’re
 *   already in {Company}»). A company that is not ACTIVE cannot meet a
 *   PENDING invitation by the blueprint's lifecycle — invitations exist only
 *   at an ACTIVE company (D208), and ACTIVE leaves only for DELETING, which
 *   revokes them (state-machines.md:16, :130) — so that cause is unreachable
 *   (ask A129);
 * - `mismatch` — 422 `INVITATION_EMAIL_MISMATCH`, signed in as another address;
 * - `not-allowed` — another 403 to a signed-in account;
 * - `closed` — 403 `READ_ONLY` / `CAPABILITY_DISABLED`: a pause, a block, a
 *   dispute; the form stays;
 * - `name`, `password`, `details` — a 400;
 * - `account-exists` — a new identity's 401: an account has the address;
 * - `rate-limited`, `unconfirmed` — the key is kept for the reader's retry.
 *   `unconfirmed` includes an existing identity's 401 that the session layer
 *   could not renew because the refresh got no answer (webSession.ts re-throws
 *   the original 401 then): it says only that this send was refused, nothing
 *   about the key's earlier send, and the layer's one retry never ran — so the
 *   same key asks again, as for `createTenant` (createCompanyText.ts);
 * - `account-changed` — an existing identity's accept whose account moved
 *   while it was out (R11): never «You joined» for an account that is no
 *   longer this tab's;
 * - `refused` — everything else: `IDEMPOTENCY_CONFLICT`, another 422,
 *   `QUOTA_EXCEEDED`, an unknown code.
 */
export type AcceptOutcome =
  | { kind: "final"; refusal: FinalRefusal }
  | { kind: "mismatch" }
  | { kind: "not-allowed" }
  | { kind: "closed"; reasons: readonly string[] }
  | { kind: "name" }
  | { kind: "password"; text: string }
  | { kind: "details" }
  | { kind: "account-exists" }
  | { kind: "rate-limited"; wait: number | null }
  | { kind: "unconfirmed" }
  | { kind: "account-changed" }
  | { kind: "refused"; unknown: boolean };

/** Whether an outcome leaves the attempt's key for the next press (§4.44 «Повтор и ключ»): only an answer that was not one. */
export const keepsAttempt = (outcome: AcceptOutcome) => outcome.kind === "unconfirmed" || outcome.kind === "rate-limited";

export function acceptOutcomeOf(error: unknown, kind: "existing" | "new"): AcceptOutcome {
  if (isWorkspaceClosed(error)) return kind === "existing" ? { kind: "account-changed" } : { kind: "unconfirmed" };
  if (isUnconfirmedInvitationAnswer(error) || isUnusableInvitationAnswer(error)) return { kind: "unconfirmed" };
  const { status, message } = apiErrorFacts(error);
  const code = refusalCode(error);
  if (status === null || status === 408 || status >= 500 || code === "DEPENDENCY_UNAVAILABLE") return { kind: "unconfirmed" };
  if (status === 429 || code === "RATE_LIMITED") return { kind: "rate-limited", wait: refusalRetryAfter(error) };
  if (code === "RESOURCE_NOT_FOUND") return { kind: "final", refusal: "dead" };
  if (code === "INVALID_STATE" && status === 409) return { kind: "final", refusal: "accepted" };
  if (code === "INVITATION_EXPIRED") return { kind: "final", refusal: "expired" };
  // A new identity's 401: an account has the address (R5). An existing identity's: the session layer could
  // not renew it — the refresh got no answer — so nothing is known of the key's earlier send: unconfirmed.
  if (status === 401) return kind === "new" ? { kind: "account-exists" } : { kind: "unconfirmed" };
  if (code === "INVITATION_EMAIL_MISMATCH" && kind === "existing") return { kind: "mismatch" };
  if (code === "READ_ONLY" || code === "CAPABILITY_DISABLED") return { kind: "closed", reasons: refusalReasons(error) };
  if (status === 403 && kind === "existing") return { kind: "not-allowed" };
  if (status === 400) {
    const violations = refusalViolations(error);
    if (isDisplayNameInvalid(error) || violations.some((item) => item.field === "displayName")) return { kind: "name" };
    const password = violations.find((item) => item.field === "password");
    if (password) return { kind: "password", text: password.message || message || "Taska didn’t accept this password." };
    return { kind: "details" };
  }
  return { kind: "refused", unknown: code === null };
}

/** The sentence an outcome that keeps the form says under the primary (§4.44 «Прочие отказы, оставляющие форму»). */
export function acceptRefusalText(outcome: AcceptOutcome, company: string, kind: "existing" | "new"): string {
  switch (outcome.kind) {
    case "name":
      return "Taska didn’t accept this name.";
    case "password":
      return outcome.text;
    case "details":
      return "Taska didn’t accept these details.";
    case "rate-limited":
      return tooManyAttemptsText(outcome.wait);
    case "unconfirmed":
      return kind === "existing"
        ? `Taska couldn’t confirm that you joined ${company}. Try again — it won’t add you twice.`
        : "Taska couldn’t confirm your account was created. Try again — it won’t create a second one.";
    case "account-exists":
      return `A Taska account for this address already exists, so no new one was created. Sign in with it to join ${company}.`;
    case "account-changed":
      return `Your account changed in another tab, so this tab can’t confirm you joined ${company}.`;
    case "mismatch":
    case "not-allowed":
    case "closed":
    case "final":
    case "refused":
      return `You didn’t join ${company}.`;
  }
}

/** Whether the refusal's `ErrorNote` carries the request id (§4.44's table: the name and the password rows, and a 429, do not). */
export const refusalShowsRequestId = (outcome: AcceptOutcome) =>
  !(outcome.kind === "name" || outcome.kind === "password" || outcome.kind === "rate-limited");

/** Whether it carries the server's words: only an answer that was not confirmed, and an unknown code. */
export function refusalServerWords(outcome: AcceptOutcome, error: unknown): string | null {
  if (outcome.kind === "unconfirmed" || (outcome.kind === "refused" && outcome.unknown)) return serverWordsOf(error);
  return null;
}

/** The wrong-account sentence, in the session line's slot (§4.44 «Чужой аккаунт»). */
export function mismatchText(email: string | null, company: string): string {
  return email
    ? `You’re signed in as ${email}, and this invitation is for another address, so you didn’t join ${company}.`
    : `You’re signed in on this browser, and this invitation is for another address, so you didn’t join ${company}.`;
}

export const notAllowedText = (company: string) =>
  `Taska didn’t let this account accept the invitation, so you didn’t join ${company}. It may be for another email address.`;

/**
 * The first half of a company-not-accepting sentence, by its reasons when the
 * refusal carried them (the server may give none to someone not yet a member):
 * the block before the pause (§4.35), then a dispute; anything else, no
 * reasons included, the general one. The screen adds «Your invitation isn’t
 * used up — it still expires {date}.».
 */
export function closedLead(reasons: readonly string[], company: string): string {
  if (reasons.includes("PLATFORM_BLOCK")) return `Taska has blocked ${company}, so no one can join it right now.`;
  if (reasons.includes("OWNER_PAUSE")) return `${company} is paused, so no one can join it right now.`;
  if (reasons.includes("PAYMENT_DISPUTE")) return `A payment for ${company} is disputed, so no one can join it right now.`;
  return `${company} can’t take new members right now, so you didn’t join.`;
}

export const CLOSED_TAIL_BEFORE_DATE = "Your invitation isn’t used up — it still expires";

/**
 * §4.44 «Окончательный отказ на accept»: the preview's card for that answer,
 * now with the company. Expired and dead open with «You didn’t join
 * {Company}.»; «already accepted» does not — a 409 also comes back to someone
 * who did join (the answer was lost and a sign-in sent a new key; accepted in
 * another tab), and must not tell them they didn't (art-director B1).
 */
export function finalRefusalCard(refusal: FinalRefusal, company: string, signedIn: boolean): RefusalCard {
  const lead = `You didn’t join ${company}.`;
  switch (refusal) {
    case "dead":
      return {
        title: "This invitation link doesn’t work",
        text: `${lead} ${signedIn ? DEAD_TEXT_SIGNED_IN : DEAD_TEXT_SIGNED_OUT}`,
        note: null,
        retry: false,
      };
    case "accepted":
      return {
        title: "This invitation was already accepted",
        text: signedIn
          ? `If you accepted it, or you’re already in ${company}, the company is in your list.`
          : `If you accepted it, or you’re already in ${company}, sign in to open the company.`,
        note: null,
        retry: false,
      };
    case "expired":
      return { title: "This invitation has expired", text: `${lead} ${INVITE_AGAIN}`, note: null, retry: false };
  }
}

/* ------------------------------------------------------------------ success */

/** The company role, in §4.38's words. `null` — no line. */
export function joinedRoleText(role: string | null): string | null {
  if (role === null) return null;
  if (role === "MEMBER") return "You’re a Member: you work in the projects you’re added to.";
  if (role === "TENANT_ADMIN") return "You’re an Admin: you manage members and invitations, and you’re an admin in every project.";
  return `You joined as ${role}.`;
}

const PROJECT_ROLE_ORDER = ["ADMIN", "MEMBER", "VIEWER"] as const;
const PROJECT_ROLE_WORD: Readonly<Record<string, string>> = { ADMIN: "Admin", MEMBER: "Member", VIEWER: "Viewer" };
const projects = (count: number) => (count === 1 ? "1 project" : `${count} projects`);

/** Counts in first-seen order, the known keys first in `order`. */
function counted(keys: readonly string[], order: readonly string[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  const known = order.filter((key) => counts.has(key)).map((key): [string, number] => [key, counts.get(key) ?? 0]);
  const unknown = [...counts].filter(([key]) => !order.includes(key));
  return [...known, ...unknown];
}

/**
 * The granted projects as a count by role (§4.44; no names and no read, ask
 * A132), for a Member: one role — «You were added to 1 project as a Viewer.»;
 * several — «You were added to 5 projects: 1 as Admin, 3 as Member, 1 as
 * Viewer.», Admin, Member, Viewer, then roles this build does not know by
 * their code. Both lists empty — «You’re not in any projects yet…»; nothing
 * granted but something skipped — no line. Either list not a list — no line at
 * all (never «no projects»), and none for an Admin, who is in every project.
 */
export function grantedLineText(
  role: string | null,
  granted: readonly GrantedProject[] | null,
  skipped: readonly SkippedProject[] | null,
): string | null {
  if (granted === null || skipped === null || role === "TENANT_ADMIN") return null;
  if (granted.length === 0) return skipped.length === 0 ? "You’re not in any projects yet. A company admin can add you to them." : null;
  const groups = counted(
    granted.map((grant) => grant.role),
    PROJECT_ROLE_ORDER,
  );
  if (groups.length === 1) {
    const [key] = groups[0];
    const word = PROJECT_ROLE_WORD[key];
    const as = word ? `as ${word === "Admin" ? "an" : "a"} ${word}` : `as ${key}`;
    return `You were added to ${projects(granted.length)} ${as}.`;
  }
  const parts = groups.map(([key, count]) => `${count} as ${PROJECT_ROLE_WORD[key] ?? key}`);
  return `You were added to ${projects(granted.length)}: ${parts.join(", ")}.`;
}

const REASON_ORDER = ["PROJECT_REMOVED", "PROJECT_UNAVAILABLE", "SENDER_PERMISSION_LOST"] as const;

function skippedReasonText(reason: string, count: number): string {
  switch (reason) {
    case "PROJECT_REMOVED":
      return count === 1 ? "1 project from the invitation no longer exists." : `${count} projects from the invitation no longer exist.`;
    case "PROJECT_UNAVAILABLE":
      return count === 1
        ? "1 project from the invitation isn’t available right now."
        : `${count} projects from the invitation aren’t available right now.`;
    case "SENDER_PERMISSION_LOST":
      return `The person who invited you can no longer add people to ${projects(count)}.`;
    default:
      return count === 1
        ? `1 project from the invitation wasn’t added (${reason}).`
        : `${count} projects from the invitation weren’t added (${reason}).`;
  }
}

/**
 * The skipped projects, one item per reason in §4.44's order, then the last
 * line — or none. Never `--danger`: facts of a success. A Member's only, as
 * the granted line is: an Admin (`TENANT_ADMIN`) is an admin in every project
 * (§4.38), so «You weren’t added…» would be false for them (art-director B3).
 * A role this build does not know keeps both, as a Member does.
 */
export function skippedLinesText(
  role: string | null,
  granted: readonly GrantedProject[] | null,
  skipped: readonly SkippedProject[] | null,
): string[] {
  if (role === "TENANT_ADMIN" || granted === null || skipped === null || skipped.length === 0) return [];
  const lines = counted(
    skipped.map((skip) => skip.reason),
    REASON_ORDER,
  ).map(([reason, count]) => skippedReasonText(reason, count));
  return [...lines, `You weren’t added to ${skipped.length === 1 ? "that project" : "those projects"}. A company admin can add you later.`];
}

/** A new account's line on the success (§4.44): it holds no session, so the next step is signing in. */
export function accountReadyText(email: string | null, company: string): string {
  return email
    ? `Your account is ready. Sign in as ${email} to open ${company}.`
    : `Your account is ready. Sign in with the invited address to open ${company}.`;
}

/** The notices `/login` draws for `/join` (§4.44): before signing in to join, and after a new account. */
export const signInToJoinNotice = (masked: string, company: string) => `Sign in as ${masked} to join ${company}.`;
export const accountReadyNotice = (company: string) => `Your account is ready. Sign in to open ${company}.`;

/* ------------------------------------------------------------- the new form */

/** The password's length in code points, as the blueprint counts it. */
export const codePoints = (value: string) => [...value].length;

/** `LoginRedirectState.accountReady` read back from router state — anything that is not its shape is none. */
export function accountReadyFromState(value: unknown): { company: string | null; email: string | null } | null {
  if (typeof value !== "object" || value === null) return null;
  const { company, email } = value as Record<string, unknown>;
  return {
    company: typeof company === "string" && company !== "" ? company : null,
    email: typeof email === "string" && email !== "" ? email : null,
  };
}
