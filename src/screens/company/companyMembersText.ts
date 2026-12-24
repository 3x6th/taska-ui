import { brand } from "../../lib/brand";
import { apiErrorFacts, refusalCode, refusalReasons, refusalRetryAfter, refusalViolations } from "../../api/errors";
import { freeSeats, type Invitation, type Membership, type Seats } from "../../api/tenantMembers";
import { reasonedRefusal } from "../../lib/companyRestrictions";
import { formatWait } from "../authText";
import { formatDeadline } from "../companySetupText";

/*
 * The words of Company › Members (TAS-502, DESIGN.md §4.38) as pure values,
 * so every sentence is pinned by a unit test. The UI says «company», «Admin»,
 * «Member», «Owner» — never «tenant», «team» or «workspace» (§4.33). A
 * sentence names the company by the reader's list, else «this company».
 */

/** «{Company}» inside a sentence. */
export const companyInside = (name: string | null) => name ?? "this company";
/** «{Company}’s». */
const companys = (name: string | null) => `${companyInside(name)}’s`;

/** A role as a word — «Owner» for the owner's row; a role outside the dictionary as it came. */
export function roleWord(role: string | null, isOwner = false): string {
  if (isOwner) return "Owner";
  if (role === "TENANT_ADMIN") return "Admin";
  if (role === "MEMBER") return "Member";
  return role ?? "Unknown role";
}

export function leadText(company: string | null, admin: boolean): string {
  return admin
    ? `Everyone in ${companyInside(company)}, and the people invited to join.`
    : `Everyone in ${companyInside(company)}. Only its admins can invite people or change members.`;
}

export const UNCHECKED_TEXT = `${brand().name} couldn’t check what you can change here, so changes aren’t offered.`;
/** In `UNCHECKED_TEXT`'s place for a platform administrator who is no member of the company (TAS-521). */
export const PLATFORM_READER_TEXT = "You’re here with platform access, not as a member.";
export const LOADING_TEXT = "Loading members";
export const MEMBERS_READ_FAILED = "Members could not be loaded.";
export const MEMBERS_REFRESH_FAILED = "Members could not be refreshed. The last loaded list is shown.";
export const INVITATIONS_READ_FAILED = "Invitations could not be loaded.";
export const SEATS_READ_FAILED = "Seat usage could not be loaded.";
export const SEATS_FULL_HINT = "To invite someone, remove a member or revoke an invitation.";

/* ---------------------------------------------------------------- seats */

const heldTail = (reserved: bigint) =>
  reserved === 0n ? "" : reserved === 1n ? " · 1 held by an invitation" : ` · ${reserved} held by invitations`;

/** The seat line (§4.38 «Места»): the server's numbers as they are, never derived from the list. */
export function seatLineText(seats: Seats): { text: string; full: boolean } {
  const total = seats.used + seats.reserved;
  const tail = heldTail(seats.reserved);
  if (seats.limit === null) return { text: `${total} ${total === 1n ? "seat" : "seats"} in use · no limit${tail}`, full: false };
  if (total < seats.limit) return { text: `${total} of ${seats.limit} seats in use${tail}`, full: false };
  if (total > seats.limit) return { text: `${total} of ${seats.limit} seats in use${tail}`, full: true };
  const all = seats.limit === 1n ? "The 1 seat is in use" : `All ${seats.limit} seats are in use`;
  return { text: `${all}${tail}`, full: true };
}

/** The invite modal's first line, with the free seats when they were read. */
export function inviteHeadText(company: string | null, seats: Seats | null): string {
  const base = `The invitation holds one of ${companys(company)} seats until it’s accepted, revoked or expires.`;
  if (seats === null || seats.limit === null) return base;
  return `${base} ${freeSeats(seats)} of ${seats.limit} are free.`;
}

/* ---------------------------------------------------------------- dates */

/** «Nov 12, 14:32»; another year — «Nov 12, 2027, 14:32». Local time, as sent, no countdown (§4.37). */
export const formatWhen = (iso: string, now: Date = new Date()) => formatDeadline(iso, now);

/** «Nov 3»; another year — «Nov 3, 2025». */
export function formatDay(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  }).format(date);
}

/* ----------------------------------------------------------- the rows */

/** One segment of a row's second line: words, and a date-time drawn as `<time dateTime>` after them. */
export interface LineSegment {
  text: string;
  time: { dateTime: string; text: string } | null;
}

const parses = (iso: string | null): iso is string => iso !== null && !Number.isNaN(Date.parse(iso));

/**
 * A pending invitation's second line (§4.38, §4.57 R1): «Invited by {name} ·
 * Last sent {when} · Expires {when}» and « · {n} projects» — «Invited by you»
 * for the reader's own, no «Invited by» when `createdBy` is not in the list,
 * no «Last sent» unless `lastSentAt` parses (absent is no confirmed dispatch
 * yet, never «Not sent»). `issuedAt` is not printed: the list's order says
 * it. Once the local clock has passed `expiresAt` and the server still says
 * PENDING: «Expired · releasing its seat» (EXPIRED is never set by the client).
 * Segments, so each date-time is a `<time>` that never wraps inside.
 */
export function pendingLineSegments(invitation: Invitation, invitedBy: string | null, passed: boolean, now: Date = new Date()): LineSegment[] {
  if (passed) return [{ text: "Expired · releasing its seat", time: null }];
  const parts: LineSegment[] = [];
  if (invitedBy !== null) parts.push({ text: `Invited by ${invitedBy}`, time: null });
  if (parses(invitation.lastSentAt)) {
    parts.push({ text: "Last sent ", time: { dateTime: invitation.lastSentAt, text: formatWhen(invitation.lastSentAt, now) } });
  }
  if (parses(invitation.expiresAt)) {
    parts.push({ text: "Expires ", time: { dateTime: invitation.expiresAt, text: formatWhen(invitation.expiresAt, now) } });
  }
  const count = invitation.projectGrants.length;
  if (count > 0) parts.push({ text: count === 1 ? "1 project" : `${count} projects`, time: null });
  return parts;
}

/** The line as one string — what a reader hears. */
export const lineText = (segments: readonly LineSegment[]) =>
  segments.map((segment) => `${segment.text}${segment.time?.text ?? ""}`).join(" · ");

export const pendingLine = (invitation: Invitation, invitedBy: string | null, passed: boolean, now: Date = new Date()) =>
  lineText(pendingLineSegments(invitation, invitedBy, passed, now));

/** An expired invitation's second line: «Expired {Mon D}» and « · invited by …». */
export function expiredLine(invitation: Invitation, invitedBy: string | null, now: Date = new Date()): string {
  const when =
    invitation.expiresAt !== null && !Number.isNaN(Date.parse(invitation.expiresAt))
      ? `Expired ${formatDay(invitation.expiresAt, now)}`
      : "Expired";
  return invitedBy === null ? when : `${when} · invited by ${invitedBy}`;
}

/* ---------------------------------------------------------- the strips */

/** «The {n} invitations they sent are revoked.» — only when n > 0 (contracts §8, L03). */
export function invitationsPhrase(count: number, self: boolean): string {
  if (count <= 0) return "";
  const who = self ? "you" : "they";
  return count === 1 ? ` The invitation ${who} sent is revoked.` : ` The ${count} invitations ${who} sent are revoked.`;
}

export function demoteQuestion(name: string, self: boolean, sent: number): { sentence: string; answer: string } {
  if (self) {
    return {
      sentence: `You’ll be a Member and keep only the projects you were added to. You won’t be able to manage members or make yourself an admin again.${invitationsPhrase(sent, true)}`,
      answer: "Make me a Member",
    };
  }
  return {
    sentence: `${name} will be a Member and keep only the projects they were added to.${invitationsPhrase(sent, false)}`,
    answer: "Make Member",
  };
}

export function suspendQuestion(name: string, company: string | null, sent: number): string {
  return `${name} loses access to ${companyInside(company)} at once but keeps their seat. If you reactivate them later, they come back as a Member, without their projects.${invitationsPhrase(sent, false)}`;
}

export function removeQuestion(name: string, company: string | null, suspended: boolean, sent: number): string {
  return suspended
    ? `${name} is removed from ${companyInside(company)}. Their seat is freed.`
    : `${name} is removed from ${companyInside(company)} and loses access at once. Their seat is freed.${invitationsPhrase(sent, false)}`;
}

export const revokeQuestion = (email: string) => `The invitation to ${email} stops working, and its seat is freed.`;

export function leaveQuestion(company: string | null, sent: number): string {
  return `You’ll lose access to ${companyInside(company)} and its projects at once. Only an admin can invite you back.${invitationsPhrase(sent, true)}`;
}

export const leaveZoneText = (company: string | null) => `Leaving removes you from ${companyInside(company)} and its projects at once.`;
export const ownerCannotLeaveText = (company: string | null) => `You own ${companyInside(company)}, so you can’t leave it.`;

/* ---------------------------------------------------------- the status */

export const roleChangedStatus = (name: string, role: string) =>
  role === "TENANT_ADMIN" ? `${name} is now an Admin.` : `${name} is now a Member.`;
export const suspendedStatus = (name: string) => `${name} is suspended. Their seat stays taken.`;
export const reactivatedStatus = (name: string) => `${name} is active again, as a Member.`;
export const removedStatus = (name: string, company: string | null) =>
  `${name} was removed from ${companyInside(company)}. Their seat is free.`;
export const revokedStatus = (email: string) => `The invitation to ${email} was revoked. Its seat is free.`;
/** §4.57 R4: a 204 is also the no-op on one that had expired — said when the re-read brings it back EXPIRED. */
export const revokedExpiredStatus = (email: string) => `The invitation to ${email} had already expired. Its seat is free.`;
export const resentStatus = (email: string, expiresAt: string | null, now: Date = new Date()) =>
  expiresAt !== null && !Number.isNaN(Date.parse(expiresAt))
    ? `Another invitation email to ${email} is queued. The earlier link stops working; it still expires ${formatWhen(expiresAt, now)}.`
    : `Another invitation email to ${email} is queued. The earlier link stops working.`;
export const expiredStatus = (email: string) => `The invitation to ${email} expired, so its seat is free.`;
export const invitedStatus = (email: string, expiresAt: string | null, now: Date = new Date()) =>
  expiresAt !== null && !Number.isNaN(Date.parse(expiresAt))
    ? `${email} is invited. The email is queued, and the invitation holds a seat until ${formatWhen(expiresAt, now)}.`
    : `${email} is invited. The email is queued, and the invitation holds a seat.`;
export const leftStatus = (company: string | null) => `You left ${companyInside(company)}.`;

/* -------------------------------------------------------- the refusals */

export type MemberAction = "role" | "suspend" | "reactivate" | "remove" | "revoke" | "resend";

/** A refusal as the page says it: the sentence, and the server's words for the detail line when §4.38 prints them. */
export interface RefusalWords {
  text: string;
  words: string | null;
}

const isUnanswered = (status: number | null) => status === null || status === 408 || status >= 500;

function otherwise(action: MemberAction, name: string, email: string): string {
  switch (action) {
    case "role":
      return `The role did not change for ${name}.`;
    case "suspend":
      return `${name} was not suspended.`;
    case "reactivate":
      return `${name} was not reactivated.`;
    case "remove":
      return `${name} was not removed.`;
    case "revoke":
      return `The invitation to ${email} was not revoked.`;
    case "resend":
      return `The invitation email to ${email} was not sent again.`;
  }
}

const notDone = (action: MemberAction) =>
  action === "role" ? "their role did not change" : action === "remove" ? "they were not removed" : "they were not suspended";

/**
 * §4.38's refusal table — by `Problem.code`, never by status alone and never
 * by the server's prose. The server's words go on the detail line only for a
 * code outside the table, `INVALID_STATE`, and an answer that never came.
 */
export function memberRefusalWords(
  action: MemberAction,
  error: unknown,
  subject: { name: string; self: boolean; email: string; company: string | null },
): RefusalWords {
  const code = refusalCode(error);
  const { status, message } = apiErrorFacts(error);
  const invitation = action === "revoke" || action === "resend";
  const { name, self, email, company } = subject;
  const reasons = refusalReasons(error);
  // 503 `POLICY_NOT_CONFIGURED` is a definite answer (§4.57 R3): the cell for no known reason, no server words.
  if (invitation && code === "POLICY_NOT_CONFIGURED") return { text: "Invitations can’t be changed right now.", words: null };
  if (isUnanswered(status) && code !== "RATE_LIMITED") {
    return { text: `${brand().name} couldn’t confirm the change. The list shows what ${brand().name} has now.`, words: message };
  }
  switch (code) {
    case "LAST_ADMIN":
      if (action === "role") {
        return {
          text: self ? "You are the only active admin, so your role did not change." : `${name} is the only active admin, so their role did not change.`,
          words: null,
        };
      }
      if (action === "suspend" || action === "remove") return { text: `${name} is the only active admin, so ${notDone(action)}.`, words: null };
      break;
    case "OWNER_MEMBERSHIP_PROTECTED":
      if (action === "role" || action === "suspend" || action === "remove") {
        return { text: `${name} owns ${companyInside(company)}, so ${notDone(action)}.`, words: null };
      }
      break;
    case "VERSION_CONFLICT":
      return {
        text: invitation
          ? "This invitation changed elsewhere, so nothing changed. The list now shows the latest."
          : `${name} was changed elsewhere, so nothing changed. The list now shows the latest.`,
        words: null,
      };
    case "RESOURCE_NOT_FOUND":
      // §4.57 R3: a Resend's 404 says which, by its reason (develop `13e240d2`).
      if (action === "resend" && reasons.includes(INVITATION_REVOKED_REASON)) {
        return { text: `The invitation to ${email} was revoked, so nothing was sent.`, words: null };
      }
      return { text: invitation ? "This invitation no longer exists." : `${name} is no longer in ${companyInside(company)}.`, words: null };
    case "INVITATION_EXPIRED":
      // §4.59 R7: a Resend's 422 (develop `38459ba2`).
      if (action === "resend") return { text: INVITATION_EXPIRED_TEXT, words: null };
      break;
    case "READ_ONLY":
    case "CAPABILITY_DISABLED":
      // §4.59 R7: the platform's INVITATIONS flag off refuses a Resend `CAPABILITY_DISABLED` [`INVITATIONS`].
      if (invitation && code === "CAPABILITY_DISABLED" && reasons.includes(INVITATIONS_OFF_REASON)) return { text: INVITATIONS_OFF_TEXT, words: null };
      // TAS-512: a known reason in the refusal's own `reasons` names it (§4.35's clause).
      return {
        text:
          reasonedRefusal(error, company, invitation ? "invitations can’t be changed." : "members can’t be changed.") ??
          (invitation ? "Invitations can’t be changed right now." : "Members can’t be changed right now."),
        words: null,
      };
    case "SCOPE_DENIED":
      // §4.59 R7: tenant-service's own reason for an invitation command's caller who is not an active admin.
      if (invitation && reasons.includes(INVITATION_ADMIN_REQUIRED_REASON)) return { text: INVITATION_ADMIN_REQUIRED_TEXT, words: null };
      return { text: invitation ? "Only company admins can change invitations." : "Only company admins can change members.", words: null };
    // The action's own sentence only: the server's words for it may say
    // «tenant» (§4.33; art-director N-c). The request id still goes under it.
    case "INVALID_STATE":
      // §4.57 R3, R4: an invitation already accepted, by its reason.
      if (invitation && reasons.includes(INVITATION_ACCEPTED_REASON)) {
        return {
          text: action === "resend" ? `${email} has already accepted this invitation, so nothing was sent.` : `${email} has already accepted this invitation, so it was not revoked.`,
          words: null,
        };
      }
      // A company that is not ACTIVE refuses a Resend as it refuses the create (§4.57 R2's `inviteTenantInactiveText`).
      if (action === "resend" && reasons.includes(INVITE_TENANT_INACTIVE_REASON)) {
        return { text: resendTenantInactiveText(email, company), words: null };
      }
      return { text: otherwise(action, name, email), words: null };
    case "RATE_LIMITED":
      if (invitation) {
        return { text: `An email to ${email} was queued moments ago. Try again in ${formatWait(resendWaitSeconds(error))}.`, words: null };
      }
      break;
    default:
      break;
  }
  return { text: otherwise(action, name, email), words: message };
}

/** Resend's and revoke's reasons (develop `13e240d2`); the set stays open. */
export const INVITATION_REVOKED_REASON = "INVITATION_REVOKED";
export const INVITATION_ACCEPTED_REASON = "INVITATION_ACCEPTED";

/**
 * The invitation commands' other reasons at develop `38459ba2` (TAS-567,
 * TAS-599; the contract's `x-error-reasons`, DESIGN.md §4.59 R7):
 * `INVITATION_ADMIN_REQUIRED` on a 403 `SCOPE_DENIED` — the caller is not an
 * active company admin; `INVITATIONS` on a 403 `CAPABILITY_DISABLED` — the
 * platform's invitations flag is off (create and resend only). The
 * restrictions on a 403 `READ_ONLY` are said by §4.35's clauses.
 */
export const INVITATION_ADMIN_REQUIRED_REASON = "INVITATION_ADMIN_REQUIRED";
export const INVITATIONS_OFF_REASON = "INVITATIONS";
export const INVITATION_ADMIN_REQUIRED_TEXT = "Only company admins can manage invitations.";
export const INVITATIONS_OFF_TEXT = "Invitations are turned off for this company.";
/** §4.59 R7: a Resend's 422 `INVITATION_EXPIRED`. The row is read again into «Expired invitations», whose action is «Invite again». */
export const INVITATION_EXPIRED_TEXT = "This invitation has expired, so nothing was sent. Invite them again.";

/**
 * How long a 429 asks to wait (§4.57 R3): `Retry-After`, else the Problem's
 * `details.retryAfterSeconds`, in whole seconds ≥ 1; `null` when it names none.
 */
export function resendWaitSeconds(error: unknown): number | null {
  const header = refusalRetryAfter(error);
  if (header !== null) return header;
  const raw = apiErrorFacts(error).details?.retryAfterSeconds;
  return raw !== undefined && /^[1-9][0-9]{0,8}$/.test(raw.trim()) ? Number(raw.trim()) : null;
}

/** The create's `INVALID_STATE` reasons a sentence is chosen by (develop `13e240d2`, `TenantInvitations`); the set stays open. */
export const INVITE_MEMBER_EXISTS_REASON = "MEMBER_ALREADY_EXISTS";
export const INVITE_PENDING_REASON = "INVITATION_ALREADY_PENDING";
export const INVITE_TENANT_INACTIVE_REASON = "TENANT_INACTIVE";
/**
 * The create's 400 reasons (develop `38459ba2`, DESIGN.md §4.59 R7). An
 * address the server refuses comes as a violation of `email` (`FORMAT`, with
 * `INVITATION_INPUT` among the reasons) — said under Email by its field, never
 * inferred from the reason any more; `INVITATION_INPUT` without it, and
 * `INVITATION_PROJECT_DUPLICATE`, are the general sentence.
 * `INVITATION_PROJECT_UNAVAILABLE`: granted projects the company cannot give,
 * each named in `details.projectIds` (comma-separated, only ids from the
 * request) — those rows are marked.
 */
export const INVITE_INPUT_REASON = "INVITATION_INPUT";
export const INVITE_PROJECT_UNAVAILABLE_REASON = "INVITATION_PROJECT_UNAVAILABLE";
export const INVITE_PROJECT_DUPLICATE_REASON = "INVITATION_PROJECT_DUPLICATE";

export const INVITE_NOT_CREATED_TEXT = "This invitation was not created.";
/** 503 `POLICY_NOT_CONFIGURED` (develop `13e240d2`: the platform's INVITATIONS flag unset) — a definite refusal, not a lost answer. */
export const INVITE_UNAVAILABLE_TEXT = "Invitations can’t be sent right now.";
export const inviteMemberExistsText = (email: string, company: string | null) =>
  `${email} is already a member of ${companyInside(company)}, so no invitation was created.`;
export const invitePendingText = (email: string, company: string | null) =>
  `${email} already has a pending invitation to ${companyInside(company)}, so no new one was created.`;
/** §4.57 R2: `TENANT_INACTIVE` — the company is not ACTIVE. */
export const inviteTenantInactiveText = (company: string | null) =>
  `${company ?? "This company"} can’t take new members right now, so no invitation was created.`;
/** Resend's 409 `INVALID_STATE` [`TENANT_INACTIVE`] — the create's sentence, said of the email not sent again. */
export const resendTenantInactiveText = (email: string, company: string | null) =>
  `${company ?? "This company"} can’t take new members right now, so the invitation email to ${email} was not sent again.`;
export const INVITE_EMAIL_REFUSED_TEXT = `${brand().name} didn’t accept this email address.`;
export const INVITE_PROJECT_UNAVAILABLE_TEXT = "One of the chosen projects isn’t available, so no invitation was created.";
/** §4.59 R7: over the projects, while a row `details.projectIds` named is still chosen. */
export const INVITE_PROJECTS_MARKED_TEXT = "Some projects can’t be added. Remove the marked ones.";
export const INVITE_DETAILS_REFUSED_TEXT = `${brand().name} didn’t accept this email or one of the chosen projects.`;
export const INVITE_SCOPE_DENIED_TEXT = "Only company admins can invite people.";

/**
 * The invite modal's refusals (§4.38 «Приглашение»). An `INVALID_STATE` is
 * said from the refusal's own `reasons` (develop `13e240d2`, TAS-564 B2) — the
 * address is a member's (matched by the server by account), it already has a
 * pending invitation, or the company is not active — read as an open set, and
 * otherwise as «not created»; never in the server's words, which may say
 * «tenant» (§4.33, art-director N-c) and are Russian. A 503
 * `POLICY_NOT_CONFIGURED` is the platform's invitations not configured: a
 * definite refusal, said with the request id, never «couldn’t confirm».
 */
export function inviteRefusalWords(
  error: unknown,
  known: { email: string; company: string | null; seats?: Seats | null } | null = null,
): RefusalWords {
  const code = refusalCode(error);
  const { status, message } = apiErrorFacts(error);
  if (code === "INVALID_STATE") {
    const reasons = refusalReasons(error);
    const email = known?.email ?? null;
    const company = known?.company ?? null;
    if (email !== null && reasons.includes(INVITE_MEMBER_EXISTS_REASON)) return { text: inviteMemberExistsText(email, company), words: null };
    if (email !== null && reasons.includes(INVITE_PENDING_REASON)) return { text: invitePendingText(email, company), words: null };
    if (reasons.includes(INVITE_TENANT_INACTIVE_REASON)) return { text: inviteTenantInactiveText(company), words: null };
    return { text: INVITE_NOT_CREATED_TEXT, words: null };
  }
  if (code === "POLICY_NOT_CONFIGURED") return { text: INVITE_UNAVAILABLE_TEXT, words: null };
  if (code === "QUOTA_EXCEEDED") {
    // The limit only from the snapshot the page already read (§4.38, TAS-512) — never from the server's words.
    const limit = known?.seats?.limit ?? null;
    return {
      text: `${limit === null ? "All seats are" : limit === 1n ? "The 1 seat is" : `All ${limit} seats are`} in use, so this invitation was not created. Remove a member or revoke an invitation to free a seat.`,
      words: null,
    };
  }
  if (code === "VALIDATION_FAILED" || status === 400) {
    const reasons = refusalReasons(error);
    if (emailRefused(error)) return { text: INVITE_EMAIL_REFUSED_TEXT, words: null };
    if (reasons.includes(INVITE_PROJECT_UNAVAILABLE_REASON)) return { text: INVITE_PROJECT_UNAVAILABLE_TEXT, words: null };
    return { text: INVITE_DETAILS_REFUSED_TEXT, words: null };
  }
  if (code === "SCOPE_DENIED") {
    return { text: refusalReasons(error).includes(INVITATION_ADMIN_REQUIRED_REASON) ? INVITATION_ADMIN_REQUIRED_TEXT : INVITE_SCOPE_DENIED_TEXT, words: null };
  }
  if (code === "CAPABILITY_DISABLED" && refusalReasons(error).includes(INVITATIONS_OFF_REASON)) return { text: INVITATIONS_OFF_TEXT, words: null };
  if (code === "RATE_LIMITED") {
    return { text: `Too many invitations were sent just now. Try again in ${formatWait(refusalRetryAfter(error))}.`, words: null };
  }
  if (code === "READ_ONLY" || code === "CAPABILITY_DISABLED") {
    return { text: reasonedRefusal(error, known?.company ?? null, "invitations can’t be sent.") ?? INVITE_UNAVAILABLE_TEXT, words: null };
  }
  if (isUnanswered(status)) {
    return { text: `${brand().name} couldn’t confirm the invitation was created. Try again — it won’t create a second one.`, words: message };
  }
  return { text: INVITE_NOT_CREATED_TEXT, words: message };
}

/** The address refused on its own field (§4.59 R7): any violation of `email` — the service's `FORMAT`, or the gateway's. */
const emailRefused = (error: unknown) => refusalViolations(error).some((violation) => violation.field === "email");

/**
 * `details.projectIds` of an `INVITATION_PROJECT_UNAVAILABLE` (develop
 * `38459ba2`): the unavailable ids from the request, comma-separated — the
 * non-empty ones, in order; none when the refusal carried no list.
 */
export function unavailableProjectIds(error: unknown): string[] {
  if (!refusalReasons(error).includes(INVITE_PROJECT_UNAVAILABLE_REASON)) return [];
  const raw = apiErrorFacts(error).details?.projectIds;
  return raw === undefined ? [] : raw.split(",").map((id) => id.trim()).filter((id) => id !== "");
}

/** What an invite refusal makes the dialog do besides saying it (§4.57 R2, §4.59 R7). */
export interface InviteRefusalFollowUp {
  /** The section's lists read again. */
  reread: { members?: boolean; invitations?: boolean; quotas?: boolean } | null;
  /** The dialog's own projects read again. */
  projects: boolean;
  /** Email marked invalid and described by the note, until edited. */
  email: boolean;
  /** The project rows the refusal named (`details.projectIds`), marked until unchosen. */
  projectIds: readonly string[];
}

export function inviteRefusalFollowUp(error: unknown): InviteRefusalFollowUp {
  const code = refusalCode(error);
  const { status } = apiErrorFacts(error);
  const reasons = refusalReasons(error);
  const none: InviteRefusalFollowUp = { reread: null, projects: false, email: false, projectIds: [] };
  if (code === "INVALID_STATE" && (reasons.includes(INVITE_MEMBER_EXISTS_REASON) || reasons.includes(INVITE_PENDING_REASON))) {
    // So the member or the pending row appears behind the dialog, with the seats.
    return { ...none, reread: { members: true, invitations: true, quotas: true } };
  }
  if (code === "SCOPE_DENIED") return { ...none, reread: { members: true } };
  if (code === "VALIDATION_FAILED" || status === 400) {
    if (emailRefused(error)) return { ...none, email: true };
    // The rows `details.projectIds` names are marked, and the projects are read again.
    if (reasons.includes(INVITE_PROJECT_UNAVAILABLE_REASON)) return { ...none, projects: true, projectIds: unavailableProjectIds(error) };
  }
  return none;
}

/**
 * Leaving refused (§4.38 «Leave company»). An answer that never came is not a
 * refusal: the leave may have been applied, and pressing again — with the
 * same key — finds out (api-contract-guard B-1).
 */
export function leaveRefusalWords(error: unknown, company: string | null): RefusalWords {
  const code = refusalCode(error);
  const { status, message } = apiErrorFacts(error);
  if (code === "LAST_ADMIN") return { text: `You’re the only active admin, so you didn’t leave ${companyInside(company)}.`, words: null };
  if (code === "OWNER_MEMBERSHIP_PROTECTED") return { text: `You own ${companyInside(company)}, so you didn’t leave it.`, words: null };
  // A 401 too: its renewal got no answer, or nothing says it was applied (release-reviewer N3).
  if (error !== null && (isUnanswered(status) || status === 401) && code !== "RATE_LIMITED") {
    return { text: `${brand().name} couldn’t confirm that you left ${companyInside(company)}. Press Leave company again to check.`, words: message };
  }
  // INVALID_STATE's words may say «tenant» (§4.33), as in the rows' table: the sentence and the id only.
  return { text: `You didn’t leave ${companyInside(company)}.`, words: code === "INVALID_STATE" ? null : message };
}

/** «{failureCode} · operation {id}» — an operation's own detail line; it has no request id. */
export const operationDetail = (failureCode: string | null, operationId: string) =>
  `${failureCode ?? "FAILED"} · operation ${operationId}`;

/** The member a sentence names, from the row (no profile read, B7). */
export const membershipEmail = (member: Membership) => member.email ?? "";
