import { trimDisplayName } from "../lib/displayName";
import { toMembership, type Membership, type ProjectGrantRole } from "./tenantMembers";

/*
 * Accepting a company invitation (TAS-503) — the blueprint's
 * `InvitationTokenRequest`, `InvitationPreview`, `AcceptInvitationRequest`,
 * `InvitationAcceptance` and `SkippedProjectGrant`
 * (`docs/contract/b2b/b2b-openapi.yaml` at develop `758f8fc6`; the gateway's
 * own at develop `13e240d2`, which implements both routes — TAS-564 adds
 * `acceptanceOpen`, `projectName` and the two skip reasons). Neither route is
 * on the stand, which runs the classic profile (docs/ai/API-DIVERGENCE.md
 * «TAS-503»). Reached only in the B2B build.
 *
 * Named apart from the platform invitation's `InvitationPreview` and
 * `acceptInvitation` (TAS-208, DESIGN.md §4.27): another route, another screen
 * (§4.44), and the two never read as one.
 */

/** `InvitationTokenRequest.token`'s bounds. */
export const INVITATION_TOKEN_MIN = 32;
export const INVITATION_TOKEN_MAX = 512;

/**
 * `AcceptInvitationRequest.password`'s bounds — the blueprint's minimum, not the platform's 8 (§4.27). In code points.
 * The gateway checks only these (field `password`); auth-service then applies the account policy
 * (`PasswordValidator`: an uppercase letter, a digit, a symbol, at most 72 UTF-8 bytes). Since develop `38459ba2`
 * (TAS-599) each refusal marks `password` in `violations` and names its rule in `details.reason` —
 * `PASSWORD_LENGTH`, `PASSWORD_UTF8_LIMIT`, `PASSWORD_UPPER_REQUIRED`, `PASSWORD_DIGIT_REQUIRED`,
 * `PASSWORD_SPECIAL_REQUIRED` (`JOIN_PASSWORD_REASONS`). The client restates the policy in the hint, as the
 * recovery does (`NEW_PASSWORD_HINT`), and never checks it itself.
 */
export const JOIN_PASSWORD_MIN = 12;
export const JOIN_PASSWORD_MAX = 128;

/** The password rules a refused new account names (`AcceptInvitationRequest.password`, develop `38459ba2`). */
export const JOIN_PASSWORD_REASONS: readonly string[] = [
  "PASSWORD_LENGTH",
  "PASSWORD_UTF8_LIMIT",
  "PASSWORD_UPPER_REQUIRED",
  "PASSWORD_DIGIT_REQUIRED",
  "PASSWORD_SPECIAL_REQUIRED",
];

/** `AcceptInvitationRequest.displayName`'s maximum, in code points after trimming — 128 since develop `51aeb232` (TAS-556; it was 120). */
export const JOIN_DISPLAY_NAME_MAX = 128;

/**
 * `InvitationPreview` as this build reads it. `requiresAccount` is the one
 * field read strictly — **`true`: an account already exists for the invited
 * address** (sign in with it); **`false`: none does** (the new-identity form).
 * The contract says so at develop `13e240d2` (an INVITED or LOCKED account
 * included). Any other value makes the preview unusable
 * (`UnusableInvitationAnswerError`): the client never guesses a branch. The
 * other three are kept as sent, `null` when they are not text — the mask is
 * printed exactly as it came and compared with nothing; the expiry is shown and
 * never decided on by the client.
 *
 * `acceptanceOpen` (develop `13e240d2`, TAS-564 B3): whether the company takes
 * members now — ACTIVE, with no owner's pause or platform block; a dispute or
 * an ended paid period does not close it. `false` draws the closed card before
 * the form; anything but a boolean is `null`, and the screen does what it did
 * before the field existed (the form, and the refusal on Join).
 *
 * `acceptanceBlockedReasons` (develop `38459ba2`, TAS-599, required there):
 * what stops the acceptance — `OWNER_PAUSE`, `PLATFORM_BLOCK`,
 * `PAYMENT_DISPUTE`, `TENANT_DELETING`, `TENANT_INACTIVE`, kept open — empty
 * when `acceptanceOpen` is `true`. The closed card names the first known one
 * (DESIGN.md §4.59 R7). Not a list on the wire: `[]`, and the card says what
 * it said before the field existed.
 */
export interface TenantInvitationPreview {
  tenantName: string | null;
  invitedEmailMasked: string | null;
  expiresAt: string | null;
  requiresAccount: boolean;
  acceptanceOpen: boolean | null;
  acceptanceBlockedReasons: readonly string[];
}

/**
 * `SkippedProjectGrant.reason` — the two develop `13e240d2` names (TAS-564 B5):
 * `PROJECT_REMOVED`, and `PROJECT_UNAVAILABLE` (archived, closed to new
 * members, a project role no longer available, or a membership that is not
 * ACTIVE). Kept open (TAS-173): a reason this build does not know is labelled
 * from its code.
 */
export const SKIPPED_GRANT_REASONS = ["PROJECT_REMOVED", "PROJECT_UNAVAILABLE"] as const;
export type KnownSkippedGrantReason = (typeof SKIPPED_GRANT_REASONS)[number];
export type SkippedGrantReason = KnownSkippedGrantReason | (string & {});

/** `GrantedInvitationProject` (develop `13e240d2`): the project's name since TAS-564 B4 — `null` when it did not come as text. */
export interface GrantedProject {
  projectId: string | null;
  projectName: string | null;
  role: ProjectGrantRole;
}

export interface SkippedProject {
  projectId: string | null;
  reason: SkippedGrantReason;
}

/**
 * `InvitationAcceptance`, narrowed: `membership` through `toMembership`; each
 * list `null` when it did not come as a list — which draws no project lines at
 * all, never «no projects» (api-contract-guard Q6). A row without a role or a
 * reason is not a grant and is left out; an unknown role or reason is kept.
 * Each granted row names its project (develop `13e240d2`, TAS-564 B4) — the
 * screen names them, and counts by role when any name is missing; the skipped
 * ones are counted by reason. The answer carries **no session**, and the
 * screen reads nothing more.
 *
 * A 200 is not always «joined» (TAS-564 B7): the same account accepting again
 * gets its membership, and a current member gets the one it has — which may
 * be SUSPENDED. Only `membership.state` `ACTIVE` is a company to open.
 */
export interface TenantInvitationAcceptance {
  membership: Membership | null;
  grantedProjects: GrantedProject[] | null;
  skippedProjects: SkippedProject[] | null;
}

/**
 * Who accepts. `existing`: the account the reader is signed in to, sent with
 * its account session and the token alone. `new`: a new identity, proved by the
 * token's mailbox, sent with **no credential** — a foreign session on the
 * browser is neither sent nor signed out (api-contract-guard Q4) — and with the
 * name, the password and the terms. The schema's `oneOf`: none of the three,
 * or all of them.
 */
export type AcceptTenantInvitationInput =
  | { kind: "existing"; token: string }
  | { kind: "new"; token: string; displayName: string; password: string };

/** The request body exactly as sent: absent keys omitted, never `null` (a `null` key counts as present in the `oneOf`). */
export type AcceptTenantInvitationBody =
  | { token: string }
  | { token: string; displayName: string; password: string; termsAccepted: true };

/**
 * The body, built field by field in the schema's order so a retry with the
 * same key sends the same bytes: the token; for a new identity the name
 * trimmed as the server trims it, the password as typed, and `termsAccepted:
 * true` — the only value the schema allows (`enum [true]`, ask A136: it names
 * no document).
 */
export function acceptTenantInvitationBody(input: AcceptTenantInvitationInput): AcceptTenantInvitationBody {
  if (input.kind === "existing") return { token: input.token };
  return { token: input.token, displayName: trimDisplayName(input.displayName), password: input.password, termsAccepted: true };
}

/**
 * A 2xx other than the schema's one 200 (TAS-336 A135, answered at
 * `13e240d2`: accept lists no 202): the
 * answer does not say the invitation was spent, so it is «not confirmed», and
 * the reader's Try again sends the same key and body. Its message is empty on
 * purpose — no client words are printed as the server's — and it has no
 * `status` or `code`, so no gateway predicate in `src/api/errors.ts` reads it
 * as a refusal: it classifies with the answers that never came. It does carry
 * the answer's `X-Request-Id` as `requestId` (api-contract-guard N1), which
 * `apiErrorFacts` reads: that answer is the one a developer looks up.
 */
export class UnconfirmedInvitationAnswerError extends Error {
  constructor(
    readonly answeredStatus: number,
    readonly requestId: string | null = null,
  ) {
    super("");
    this.name = "UnconfirmedInvitationAnswerError";
  }
}

/**
 * A 200 whose body is not usable: a preview without a boolean
 * `requiresAccount` (TAS-336 A128, answered at `13e240d2`), or an acceptance
 * that is not an object.
 * Empty message, no `status`, for the same reason as above; the answer's
 * request id as `requestId`.
 */
export class UnusableInvitationAnswerError extends Error {
  constructor(readonly requestId: string | null = null) {
    super("");
    this.name = "UnusableInvitationAnswerError";
  }
}

export const isUnconfirmedInvitationAnswer = (error: unknown): error is UnconfirmedInvitationAnswerError =>
  error instanceof UnconfirmedInvitationAnswerError;

export const isUnusableInvitationAnswer = (error: unknown): error is UnusableInvitationAnswerError =>
  error instanceof UnusableInvitationAnswerError;

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/** `InvitationPreview`, or `null` when `requiresAccount` is not a boolean (or the body is not an object). */
export function toTenantInvitationPreview(wire: unknown): TenantInvitationPreview | null {
  if (typeof wire !== "object" || wire === null) return null;
  const row = wire as Record<string, unknown>;
  if (typeof row.requiresAccount !== "boolean") return null;
  return {
    tenantName: text(row.tenantName),
    invitedEmailMasked: text(row.invitedEmailMasked),
    expiresAt: text(row.expiresAt),
    requiresAccount: row.requiresAccount,
    acceptanceOpen: typeof row.acceptanceOpen === "boolean" ? row.acceptanceOpen : null,
    acceptanceBlockedReasons: Array.isArray(row.acceptanceBlockedReasons)
      ? row.acceptanceBlockedReasons.filter((reason): reason is string => typeof reason === "string" && reason !== "")
      : [],
  };
}

function toGranted(wire: unknown): GrantedProject | null {
  if (typeof wire !== "object" || wire === null) return null;
  const row = wire as Record<string, unknown>;
  const role = text(row.role);
  return role === null ? null : { projectId: text(row.projectId), projectName: text(row.projectName), role };
}

function toSkipped(wire: unknown): SkippedProject | null {
  if (typeof wire !== "object" || wire === null) return null;
  const row = wire as Record<string, unknown>;
  const reason = text(row.reason);
  return reason === null ? null : { projectId: text(row.projectId), reason };
}

/** `InvitationAcceptance`, or `null` for a body that is not an object. */
export function toTenantInvitationAcceptance(wire: unknown): TenantInvitationAcceptance | null {
  if (typeof wire !== "object" || wire === null) return null;
  const row = wire as Record<string, unknown>;
  return {
    membership: toMembership(row.membership),
    grantedProjects: Array.isArray(row.grantedProjects)
      ? row.grantedProjects.map(toGranted).filter((grant): grant is GrantedProject => grant !== null)
      : null,
    skippedProjects: Array.isArray(row.skippedProjects)
      ? row.skippedProjects.map(toSkipped).filter((skip): skip is SkippedProject => skip !== null)
      : null,
  };
}

/**
 * What a transport hands the session layer for these two routes: the status
 * beside the body, since only a 200 is an answer, and the answer's
 * `X-Request-Id` (`null` when it carried none), for the errors above.
 */
export interface InvitationAnswer {
  status: number;
  body: unknown;
  requestId: string | null;
}
