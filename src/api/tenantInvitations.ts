import { trimDisplayName } from "../lib/displayName";
import { toMembership, type Membership, type ProjectGrantRole } from "./tenantMembers";

/*
 * Accepting a company invitation (TAS-503) — the blueprint's
 * `InvitationTokenRequest`, `InvitationPreview`, `AcceptInvitationRequest`,
 * `InvitationAcceptance` and `SkippedProjectGrant`
 * (`docs/contract/b2b/b2b-openapi.yaml` at develop `758f8fc6`; both operations
 * and every schema they use unchanged at develop `a0499412`). Neither route is
 * on the stand — both answer the static-resource 404 — and develop has no code
 * for them (docs/ai/API-DIVERGENCE.md «TAS-503»). Reached only in the B2B build.
 *
 * Named apart from the platform invitation's `InvitationPreview` and
 * `acceptInvitation` (TAS-208, DESIGN.md §4.27): another route, another screen
 * (§4.44), and the two never read as one.
 */

/** `InvitationTokenRequest.token`'s bounds. */
export const INVITATION_TOKEN_MIN = 32;
export const INVITATION_TOKEN_MAX = 512;

/** `AcceptInvitationRequest.password`'s bounds — the blueprint's minimum, not the platform's 8 (§4.27). In code points. */
export const JOIN_PASSWORD_MIN = 12;
export const JOIN_PASSWORD_MAX = 128;

/** `AcceptInvitationRequest.displayName`'s maximum, in code points after trimming — 128 since develop `51aeb232` (TAS-556; it was 120). */
export const JOIN_DISPLAY_NAME_MAX = 128;

/**
 * `InvitationPreview` as this build reads it. `requiresAccount` is the one
 * field read strictly — **`true`: an account already exists for the invited
 * address** (sign in with it); **`false`: none does** (the new-identity form).
 * That reading is api-contract-guard's from the schema's own description
 * («Existing identity requires authenticated web session…»), about 75% sure,
 * and is ask A128. Any other value makes the preview unusable
 * (`UnusableInvitationAnswerError`): the client never guesses a branch. The
 * other three are kept as sent, `null` when they are not text — the mask is
 * printed exactly as it came and compared with nothing; the expiry is shown and
 * never decided on by the client.
 */
export interface TenantInvitationPreview {
  tenantName: string | null;
  invitedEmailMasked: string | null;
  expiresAt: string | null;
  requiresAccount: boolean;
}

/** `SkippedProjectGrant.reason`. Kept open (TAS-173): a reason this build does not know is labelled from its code. */
export const SKIPPED_GRANT_REASONS = ["PROJECT_REMOVED", "PROJECT_UNAVAILABLE", "SENDER_PERMISSION_LOST"] as const;
export type KnownSkippedGrantReason = (typeof SKIPPED_GRANT_REASONS)[number];
export type SkippedGrantReason = KnownSkippedGrantReason | (string & {});

export interface GrantedProject {
  projectId: string | null;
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
 * The answer carries **no project names and no session** (ask A132): the
 * screen counts by role and by reason and reads nothing more.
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
 * A 2xx other than the schema's one 200 (ask A135: accept lists no 202): the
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
 * `requiresAccount` (ask A128), or an acceptance that is not an object.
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
  };
}

function toGranted(wire: unknown): GrantedProject | null {
  if (typeof wire !== "object" || wire === null) return null;
  const row = wire as Record<string, unknown>;
  const role = text(row.role);
  return role === null ? null : { projectId: text(row.projectId), role };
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
