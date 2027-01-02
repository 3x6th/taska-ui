import type { DeletionChannelName } from "../accountDeletion";
import type { DeleteTenantBody } from "../tenantDeletion";
import { brand } from "../../lib/brand";
import { MANAGEMENT_MOCK_KEY } from "../adminManagement";
import type { AccessToken, AccessTokenList, AccessTokenPolicy, ConnectedApp, ConnectedApps } from "../../domain/types";
import { normalizeDisplayName } from "../../lib/displayName";
import { apiErrorFacts, toFieldViolations, type ErrorDetails, type FieldViolation } from "../errors";
import type { LoginInput } from "../TaskaApi";
import { activityKindsParam, isKnownActivityKind, type ListTenantActivityParams } from "../tenantActivity";
import {
  isKnownMembershipRole,
  isKnownProjectGrantRole,
  invitationEmailProblem,
  sameInvitationEmail,
  trimInvitationEmail,
  type CreateInvitationInput,
  type KnownMembershipRole,
  type ListCompanyPageParams,
  type ListInvitationPageParams,
} from "../tenantMembers";
import { tenantNameProblem, type CreateTenantInput, type ListBillingPlansParams, type ListTenantsParams } from "../tenants";
import type { DeleteAccountBody, DeletionChallengeBody } from "../accountDeletion";
import { billingBuyerBody, type BillingBuyer, type BillingProfile } from "../billingProfile";
import type { DocumentAnswer } from "../billing";
import { hasControlCharacter, type FullRefundInput, type ListRefundParams } from "../billing";
import {
  INVITATION_TOKEN_MAX,
  INVITATION_TOKEN_MIN,
  JOIN_DISPLAY_NAME_MAX,
  JOIN_PASSWORD_MAX,
  JOIN_PASSWORD_MIN,
  type AcceptTenantInvitationBody,
  type InvitationAnswer,
} from "../tenantInvitations";
import type { B2bTransport, TenantOAuthConsentBody, TenantPersonalTokenBody } from "../webSession";
import { sha256Hex } from "./digest";
import { DEFAULT_MOCK_FLAGS } from "./mockPlatformFlags";
import type { MockNotificationChannel } from "./MockNotificationPreferences";
import {
  MOCK_ACCOUNT_IDS,
  MOCK_DELETED_ACCOUNT_ID,
  MOCK_FORMER_ACCOUNT_ID,
  MOCK_PROJECT_IDS,
  MockTaskaStore,
  passwordPolicyRefusal,
  type MockTenantSeed,
} from "./MockTaskaApi";

/*
 * The companies build's mock server (TAS-500, api-contract-guard §7, B7): the
 * B2B blueprint's session routes, and the session check in front of every data
 * call, enforced — not a flag that says somebody signed in. A data call's
 * bearer resolves to a session, the session to a company, and the company to
 * its own `MockTaskaStore`; a credential of the wrong kind, an expired or
 * revoked one, a suspended membership or a paused company is refused here the
 * way the blueprint says the gateway will refuse it.
 *
 * **Shared by every tab** through `localStorage` `taska.mockServer.v21`: the
 * companies, memberships, sessions and tokens — since TAS-501 the FREE
 * ledger, the creations' operations and their durable receipts, since TAS-502
 * the invitations, the seat limits, the membership generation and the member
 * writes' durable receipts, since TAS-504 each company's subscription, since
 * TAS-512 each company's entitlement version, its scheduled plan, the quota
 * kinds it is over and every project's lifetime issue counter, since TAS-524
 * each company's activity log, since TAS-505 the work exports and their
 * durable receipts, since TAS-503 each invitation's link token, the accounts
 * an invitation created, the project rows an acceptance granted and the
 * acceptances' durable receipts, since TAS-509 every account's personal
 * access tokens (metadata only — the company each names and its shown prefix,
 * **never the secret or a hash of it**) and app connections, and since
 * TAS-544 the approvals of apps' connections for one company (one per account
 * and authorization request, the request's `state` kept only as its SHA-256
 * digest), since TAS-513 each company's invoices, their numbering, their
 * checkouts and the checkouts' durable receipts, and since TAS-515 each
 * subscription's plan change, renewal calendar and mandate, and the
 * subscription commands' durable receipts, and since TAS-514 each invoice's
 * snapshots as issued, the bank receipts an admin records and the refunds, and
 * since TAS-516 each settled invoice's payment fact, the paid periods they
 * granted and the company's disputes, and since TAS-531 every project's
 * permanent deletion — its operation, its phase and its receipt —
 * read and written on every operation, so a second tab — or a duplicated one
 * — meets the same server.
 * (v1 was TAS-500's, v2 TAS-501's, v3 TAS-502's, v4 TAS-504's, v5 TAS-512's,
 * v6 TAS-524's, v7 TAS-508's (merge train 2026-12-01), whose seed adds Pied Piper
 * and its two members — a v6 record lacks them; v8 TAS-529's (merge train
 * 2026-12-01), whose seed adds the deleted account's REMOVED Initech
 * membership — a v7 record lacks it; v9 is TAS-503's (merge train
 * 2026-12-01), whose seed adds the invitations' link tokens, five more
 * pending invitations and Globex's archived ARC project, and whose state adds
 * the accounts an invitation created, the granted project rows and the
 * acceptances' receipts — a v8 record lacks them, and a v9 record without
 * them was another branch's build's and is re-seeded; v10 is TAS-509's (merge
 * train 2026-12-01), whose seed adds Anna's tokens and connections and whose
 * state adds the two stores that hold them — a v9 record lacks them; v11 is
 * TAS-544's (merge train 2026-12-01), whose state adds the approvals of apps'
 * connections for one company — a v10 record lacks them; v12 is TAS-513's
 * (merge train 2026-12-01), whose seed adds the fixture invoices and whose
 * state adds the invoices, their number sequence, the checkouts and the
 * checkouts' receipts — a v11 record lacks them; v13 is TAS-515's (merge
 * train 2026-12-01), whose seed drops Umbrella's announced Team v2 and marks
 * its renewal issued, and whose state adds the subscription commands'
 * receipts — a v12 record lacks them; v14 is TAS-514's (merge train
 * 2026-12-01), whose seed adds Cyberdyne Systems and its wire invoices,
 * receipts and refund, and whose state adds each invoice's snapshots as issued
 * (buyer, seller, lines, bank details, FX quote, matched money), the bank
 * receipts and the refunds — a v13 record lacks them; v15 is TAS-516's (merge
 * train 2026-12-01), whose seed adds Soylent Corp, its two paid renewals, its
 * declined full refund and its two disputes, and whose state adds each settled
 * invoice's payment fact, the paid periods they granted and the disputes — a
 * v14 record lacks them; v16 is TAS-556's, whose seed gives Umbrella an
 * announced change of its plan's terms (Team v2, from its paid-through) and
 * whose stored approvals of apps' connections drop the access level — the
 * approval now names only the company and the request, so a v15 approval's
 * body digest would never match a replay; v17 is TAS-559's, whose sessions
 * carry how they were opened (`assurance`, PASSWORD or SOCIAL) and when on the
 * lifecycle clock (`createdAt`) — the email change's re-authentication of an
 * account with no password reads them; a session without them (none is left
 * after the bump) reads as a password sign-in of unknown age; v18 is
 * TAS-564's, whose invitations carry when the stand-in mail last went out
 * (`lastSentAt`) and when a resend last rotated the link (`lastResendAt`, the
 * cooldown's clock, never on the wire), whose stored emails are canonical
 * (trimmed, lowercased) and whose grants keep the project's name and the
 * membership version they were accepted on — an older record has none of
 * them — and whether a new identity accepted it through its own
 * registration (`acceptedViaRegistration`, added within v18: absent reads as
 * no, which is what every seeded acceptance is). v19 was TAS-531's, whose
 * state adds every project's permanent deletion (`projectDeletions`) and
 * whose operations may name the project they are about (`resourceId`); the
 * two were built side by side, and v20 joins both — a v18 or v19 record is
 * read as absent and re-seeded, like every earlier bump. (The account
 * routes' own record, `taska.mockAccounts.v1`, gains the resend's and the
 * deletion's receipts additively: a record without them reads them as empty.)
 * (Before the train TAS-544's own branch
 * wrote the same shape under its own v7, TAS-513's its own under its own v6,
 * TAS-515's its own under its own v7, TAS-514's its own under its own
 * v8, and TAS-516's its own under its own v9 — other keys, never read here.) Each
 * bump re-seeds, signing every mock account out once. TAS-505 did **not** bump it: its two stores are
 * additive and a record without them reads them as empty. Nor did TAS-528: it
 * persists nothing new — the counter it reads and moves is TAS-512's
 * `taskLifetime`, and a new issue's key receipts live in this page's memory.
 * Nor did TAS-510: a session's `mfaVerified` is additive — absent, as on every
 * session before it, is a session opened without the emailed code — and the
 * administrators' sign-in challenges live in `taska.mockAccounts.v1`.)
 * Each company's projects and issues are this page's own, in memory, as
 * today's mock's are: they reset with a reload — the lifetime counters do not.
 *
 * This narrows docs/ai/API-DIVERGENCE.md's "The mock has a session flag but no
 * session enforcement" for the companies build only; today's build's mock is
 * untouched and enforces nothing.
 */

export const MOCK_SERVER_KEY = "taska.mockServer.v21";

/**
 * `localStorage` key for the server's test hooks, as JSON — the seam
 * `taska.mockAuthMethods` set (src/api/mock/mockAuthFixtures.ts): the e2e suite
 * sets it with `page.addInitScript` or `page.evaluate`, a person clicking
 * through sets it in the console, and it is read on every operation.
 *
 * - `suspend`: memberships answered as `SUSPENDED` whatever their state, as
 *   `[{"tenantId": "…", "userId": "…"}]` — take one out and it is active again;
 * - `accessTtlSeconds`: the lifetime of every access token issued from now on
 *   (the blueprint's is 60–900; default 900), to make renewal happen;
 * - `delayMs`: extra latency per operation, keyed by a blueprint operation id
 *   (`startWebSession`, `refreshWebSession`, `listTenants`,
 *   `createTenantSession`, `revokeTenantSession`) or a `TaskaApi` method name;
 * - `contentReadUnderRestriction`: the global flag below for this browser —
 *   `false` refuses every content read of a paused or blocked company with 403
 *   `CAPABILITY_DISABLED` and its restrictions (ask A2c). A company awaiting its
 *   first payment refuses them whatever the flag says (TAS-501, B5).
 *
 * Creating a company (TAS-501, api-contract-guard §9):
 *
 * - `clockOffsetMs`: moves the **lifecycle clock** — deadlines, provisioning,
 *   new companies' `createdAt` — and nothing else (tokens keep the real one),
 *   so `+ 11 days` closes Stark Industries on the next read;
 * - `provisioning`: `{stepMs, outcome, failureCode}` — an operation is PENDING
 *   for `stepMs` (default 1200), RUNNING for as long again, then `outcome`
 *   (`SUCCEEDED` by default, or `FAILED` / `MANUAL_REVIEW`); a FREE company
 *   turns ACTIVE when its operation succeeds and stays PROVISIONING otherwise;
 * - `refuseNext`: `{[operation]: {status, code, reasons?, retryAfterSeconds?}}`,
 *   the next call of that operation refused so — once, then forgotten (429,
 *   503, 422, 409 PAYMENT_PENDING…);
 * - `loseAnswer`: `["createTenant"]` — the next creation commits and then
 *   answers like a dropped connection, once (the reload replays it); since
 *   TAS-502 `"leaveTenant"` too — the leave is applied, its answer lost;
 * - `firstPaymentConfirmed`: `[tenantId]` — an AWAITING_PAYMENT company opens
 *   (stands in for TAS-513);
 * - `latePaymentConfirmed`: `[tenantId]` — an AUTO_CLOSED company opens
 *   (D216); never an OWNER_CANCELLED one.
 *
 * A company's members and invitations (TAS-502, api-contract-guard §7):
 *
 * - `refuseNext` and `delayMs` take the new operation ids too
 *   (`listTenantMembers`, `setTenantMemberRole`, `setTenantMemberState`,
 *   `removeTenantMember`, `leaveTenant`, `listTenantInvitations`,
 *   `createTenantInvitation`, `resendTenantInvitation`,
 *   `revokeTenantInvitation`, `getTenantQuotas`) — `LAST_ADMIN` is reachable
 *   only this way, because every company's owner is an admin the server
 *   protects;
 * - `clockOffsetMs` also expires invitations;
 * - `memberOperationStepMs`: a removal's operation is PENDING for this long,
 *   RUNNING as long again, then `memberOperationOutcome` (`SUCCEEDED` by
 *   default, `FAILED` with `memberOperationFailureCode`, or `MANUAL_REVIEW`);
 *   the default 0 removes at once;
 * - `restrict`: `{[tenantId]: string[]}`, restrictions added to a company for
 *   the member routes only — `PAYMENT_EXPIRED` shows the RECOVERY policy
 *   (a removal allowed, a role or state change `READ_ONLY`); an invite or a
 *   Resend is 403 `READ_ONLY` under any restriction, a revoke under a pause,
 *   a block, a dispute or an unpaid first payment — each naming the
 *   restrictions in `reasons` (develop `38459ba2`);
 * - `platformFlags.INVITATIONS: false`: the platform's invitations flag off —
 *   an invite or a Resend is 403 `CAPABILITY_DISABLED` [`INVITATIONS`].
 *
 * The company's name, owner and pause (TAS-504, api-contract-guard §6):
 *
 * - `refuseNext`, `delayMs` and `loseAnswer` take `renameTenant`,
 *   `pauseTenant`, `resumeTenant`, `transferTenantOwnership` and
 *   `getSubscription` — a lost command is applied and then answered like a
 *   dropped connection, once;
 * - `platformBlock`: `{[tenantId]: boolean}` — stands in for the platform's
 *   `setPlatformBlock` (GLOBAL_ADMIN): `true` adds `PLATFORM_BLOCK`, `false`
 *   lifts it, a company not named keeps what it has (Hooli is seeded blocked);
 * - `ownerPauseEnabled` (default `true`): `false` refuses a new pause 403
 *   `CAPABILITY_DISABLED` (D93/D94) — never a resume;
 * - `ownershipTransferEnabled` (default `true`): `false` refuses a transfer
 *   403 `CAPABILITY_DISABLED`;
 * - `clockOffsetMs` also ends paid periods: an ACTIVE company whose
 *   `paidThrough` has passed gets `PAYMENT_EXPIRED`, which a resume never
 *   lifts (D131);
 * - `contentReadUnderRestriction: false` closes content — and the members
 *   list with it (DIRECTORY inherits CONTENT_READ, access-matrix.json) — under
 *   a pause or a block only, never under a dispute, an ended period or a quota;
 *   the reader's notifications stay readable. Whether the directory should be
 *   the control plane there instead is ask A42.
 *
 * The company's plan, usage and restrictions (TAS-512, api-contract-guard §5):
 *
 * - `refuseNext`, `delayMs` and `loseAnswer` take `getEntitlement` too, and
 *   `loseAnswer` also `getTenantQuotas`;
 * - `applyPlan`: `{[tenantId]: planVersionId}` — stands in for a plan change
 *   made elsewhere (TAS-483): applied once per value set — the plan swapped,
 *   the seat limit set, the entitlement version moved, and `OVER_QUOTA` set
 *   with every quota kind over its new limit; a FREE plan ends the paid
 *   coverage as develop's Paid→FREE does (TAS-515 F8): CONSENTED automatic
 *   payments go DISABLED, SUSPENDED stay, `renewalCancelled` is kept (A73);
 * - `taskLifetime`: `{[projectId]: n}` — a project's lifetime issue counter set
 *   to `n`, once per value; past a finite `TASK_LIFETIME` the company is
 *   `OVER_QUOTA`;
 * - `paymentDispute`: `{[tenantId]: boolean}` — sets or lifts
 *   `PAYMENT_DISPUTE`, the restriction only (TAS-516: no dispute row comes with
 *   it); since TAS-515 a dispute switches automatic payments off
 *   (DISABLED), and lifting it never turns them back on (F7).
 *
 * A project's issue counter and the create's key (TAS-528, api-contract-guard
 * §6):
 *
 * - `refuseNext`, `delayMs` and `loseAnswer` take `getProjectTaskQuota` and
 *   `createIssue` — a lost create is stored and counted, then answered like a
 *   dropped connection, once; a retry with the same key and body answers the
 *   same issue and counts nothing;
 * - `count`: `[operation]` — every call of those operations from now on adds
 *   one to `calls[operation]` in these hooks, refused or not — how the e2e
 *   suite counts requests the mock answers without a network.
 *
 * The account's own credentials (TAS-527, api-contract-guard §8):
 *
 * - `refuseNext`, `delayMs` and `loseAnswer` take `requestPasswordRecovery`,
 *   `completePasswordRecovery`, `changeAccountPassword`,
 *   `requestAccountEmailChange`, `resendAccountEmailChange` (TAS-559) and
 *   `confirmAccountEmailChange` — a lost command is applied and then answered
 *   like a dropped connection, once;
 * - `clockOffsetMs` also expires recovery links (15 minutes) and email-change
 *   codes (10 minutes), runs out the 60 s before a code may be sent again,
 *   and ages a sign-in for the no-password email change (TAS-559);
 * - `passwordUnset` (TAS-556): `true` — `GET /users/me`, and the `PATCH` that
 *   answers the same profile, say `passwordSet: false`, the account having no
 *   password yet (§4.42 «Пароля нет»), until a password is set here through
 *   the routes above — then `true`, as a native session's would. Absent, the
 *   field is left out, as before. TAS-559: with it, a sign-in of an account
 *   with no password set here stands for a provider's (`SOCIAL`) — the
 *   companies mock has no provider sign-in — and such an account may start an
 *   email change without a password within 300 s of it; after that, 403
 *   `REAUTHENTICATION_REQUIRED` (TAS-562).
 *
 * Deleting the account (TAS-508, api-contract-guard §4, B5, N3):
 *
 * - `refuseNext`, `delayMs` and `loseAnswer` take
 *   `getAccountDeletionPrerequisites`, `createAccountDeletionChallenge` and
 *   `deleteAccount` — a lost deletion is applied (the account tombstoned, every
 *   session revoked) and then answered like a dropped connection, once;
 * - `accountDeletionPolicyReady` (default `true`): `false` is the policy not
 *   configured — the read `policyReady: false` (`allowed: false`, `reason`
 *   `POLICY_NOT_CONFIGURED` where it would have been allowed), and both
 *   commands 503 `POLICY_NOT_CONFIGURED` with `details.outcome` `NOT_APPLIED`
 *   (TAS-562, develop `55021b13`) — a confirmation whose bearer already made
 *   the deletion 503 `DEPENDENCY_UNAVAILABLE`, `UNKNOWN`;
 * - `accountDeletionAllowed` (default `true`): `false` is an account whose
 *   deletion is under way — the read `allowed: false`, counts 0, `reason`
 *   `ACCOUNT_DELETING`, both commands 409 `ACCOUNT_DELETING` (TAS-562);
 * - `accountDeletionReason` (TAS-559): with `accountDeletionAllowed: false`,
 *   the `reason` the read answers instead of `ACCOUNT_DELETING` — `""` or
 *   `INVALID_STATE` reach «not allowed with nothing to name» — and both
 *   commands then 409 `INVALID_STATE`;
 * - `accountDeletionChannels` (TAS-559, default `["EMAIL"]`): the channels
 *   the account has — `["EMAIL", "TELEGRAM"]` adds a linked Telegram, with no
 *   mask (develop `55021b13`), whose code lands in the stand-in inbox with
 *   `channel: "TELEGRAM"`; `[]` none;
 * - `accountDeletionChannelsNotReady` (TAS-562; TAS-564 B10): those of them
 *   that cannot carry a code — the read lists **only the ready ones**
 *   (develop `13e240d2`, `AccountDeletionStore`), and with none ready answers
 *   `policyReady: false` and `allowed: false`; the hook drives readiness, not
 *   visibility. A challenge or a confirmation by a channel that is not ready —
 *   the race after a read that offered it — is still 503
 *   `POLICY_NOT_CONFIGURED`, `NOT_APPLIED`;
 * - `clockOffsetMs` also expires deletion codes (10 minutes) and runs out the
 *   60 s between two deletion challenges.
 *
 * The company's work export (TAS-505, api-contract-guard ruling 9;
 * docs/ai/API-DIVERGENCE.md «TAS-505»):
 *
 * - `refuseNext`, `delayMs` and `loseAnswer` take `createTenantExport`,
 *   `getTenantExport` and `downloadTenantExport` — a lost create is committed
 *   and then answered like a dropped connection, once (the same key replays
 *   it); a lost download is a body cut off; `delayMs` of a download is spent
 *   sending it, half the bytes half-way;
 * - `exportEnabled` (default `true`): `false` is the platform's flag off
 *   (D101) — a **new** create is 403 `CAPABILITY_DISABLED` with no reasons,
 *   after its receipt, so a replay still answers its export; reads and
 *   downloads ignore it;
 * - `exportStepMs` (default 1200): an export is QUEUED this long, RUNNING as
 *   long again, then `exportOutcome` (`READY` by default, or `FAILED`), on
 *   the lifecycle clock;
 * - `exportTtlMs` (default 24 h): a READY export's `expiresAt` is its first
 *   READY plus this, fixed then; from it, it reads EXPIRED and its content is
 *   404 — `clockOffsetMs` gets there too;
 * - `exportAccessLost`: `[exportId]` — the export's actor has lost access to
 *   part of it since (D169): read and download are 403 `SCOPE_DENIED`, as
 *   they are for a company-wide export of somebody no longer an admin.
 *
 * The company's activity (TAS-524, api-contract-guard B8 — a route proposed
 * on TAS-523, not in the blueprint):
 *
 * - `refuseNext`, `delayMs` and `loseAnswer` take `listTenantActivity`;
 * - `platformBlock` writes the record of the block it sets or lifts
 *   (`TENANT_BLOCKED`, `TENANT_UNBLOCKED`), by Mark as an administrator of
 *   Taska, without his name or email.
 *
 * A deleted account (TAS-529, api-contract-guard §6 and Addendum 2):
 *
 * - `deletedAccounts`: `[{"userId": "…", "cleanup": true}]` — the account is
 *   deleted from now on: every summary of it on every read is the mark alone
 *   (`deleted: true`, no name, address or picture), its memberships come back
 *   marked, and the directory never finds it. `cleanup` (default `true`) is
 *   the deletion's second half, done once: each ACTIVE or SUSPENDED membership
 *   of the account removed — its seat, sessions, pending invitations, project
 *   rows and assignments with it (`removeMembership`), and nothing written in
 *   any history or inbox. `cleanup: false` is the window between the two
 *   halves (`state-machines.md:132`): marked on every read, nothing removed.
 *   It models a deletion the server accepted, so an account that owns a
 *   company is not one to give it (an owner cannot be deleted); nothing here
 *   checks. Taking an entry out unmarks the account — what the cleanup removed
 *   stays removed.
 *
 * `MOCK_DELETED_ACCOUNT_ID` is deleted whatever the hooks say: the seed's own
 * account after its cleanup (Initech's HLP-3).
 *
 * Accepting a company invitation (TAS-503, api-contract-guard Q8):
 *
 * - `refuseNext`, `delayMs` and `loseAnswer` take `previewTenantInvitation`
 *   and `acceptTenantInvitation` — a lost acceptance is applied and then
 *   answered like a dropped connection, once (the same key replays it);
 * - `restrict` reaches the acceptance too (develop `38459ba2`,
 *   `TenantInvitationAcceptanceService.blockedReasons`): `OWNER_PAUSE`,
 *   `PLATFORM_BLOCK`, `PAYMENT_DISPUTE` (`paymentDispute`) and
 *   `PENDING_FIRST_PAYMENT` close it — 403 `READ_ONLY` with them in
 *   `reasons`, and the preview's `acceptanceOpen: false` with
 *   `acceptanceBlockedReasons`; a DELETING company is [`TENANT_DELETING`],
 *   any other lifecycle but ACTIVE [`TENANT_INACTIVE`]; a financial READ_ONLY
 *   and any other restriction accept;
 * - `acceptSkips`: `{[projectId]: reason}` — that grant skipped at acceptance
 *   with that reason, for a reason this build does not know (the server names
 *   only `PROJECT_REMOVED` and `PROJECT_UNAVAILABLE`, TAS-564 B5).
 *
 * Tokens for one company and the account's connections (TAS-509,
 * api-contract-guard ruling 6):
 *
 * - `platformFlags`: `{PERSONAL_API_TOKENS, FREE_PERSONAL_API_TOKENS}` — the
 *   platform's two switches (platform-wide, PLATFORM-FLAGS.md); defaults
 *   `true` and `false`, so a company on the FREE plan (Northwind, Globex)
 *   refuses a new token 403 `CAPABILITY_DISABLED` unless the second is `true`;
 * - `refuseNext`, `delayMs` and `loseAnswer` take `createTenantPersonalToken`
 *   — a lost create is made and then answered like a dropped connection, once;
 *   the same key within 60 s replays it.
 *
 * An app's connection for one company (TAS-544, api-contract-guard ruling 8):
 *
 * - `platformFlags` also takes `MCP` and `FREE_MCP` — defaults `true` and
 *   `false`, so a FREE company (Northwind, Globex) refuses an approval 403
 *   `CAPABILITY_DISABLED` with `details.disabledFlags` `FREE_MCP`, and `MCP`
 *   off refuses every company with `MCP` (both, comma-joined, when both apply);
 * - `consentClaimWindowMs`: how long an approval waits for the consent page's
 *   claim (default 10 minutes) — past it, a replay of the same key is 409
 *   `INVALID_STATE`;
 * - `refuseNext`, `delayMs` and `loseAnswer` take `approveTenantOAuthGrant` —
 *   a lost approval is made and then answered like a dropped connection, once;
 *   the same key replays the same grant;
 * - `consentAccountMismatch` (TAS-556): `true` — every approval is 403
 *   `ACCOUNT_MISMATCH`, the request another account's, and nothing is stored.
 *
 * The trusted profile's notification settings (TAS-556):
 *
 * - `notificationChannelsOff`: `["IN_APP", "EMAIL", "TELEGRAM"]`, any of them
 *   — each named channel is answered `…Available: false`, Taska having turned
 *   it off for now; the saved switch is kept.
 *
 * The company's invoices and their hosted checkout (TAS-513,
 * api-contract-guard §5 and its addendum) — **all payment state is here**,
 * none in a screen:
 *
 * - `refuseNext`, `delayMs` and `loseAnswer` take `listInvoices`,
 *   `getInvoice`, `createCheckout` and `getCheckout` — a lost `createCheckout`
 *   has made its checkout, so the same key answers it again;
 * - `checkoutOff`: `{status, code, reasons?}` — every `createCheckout` refused
 *   so for as long as it is set (503 `POLICY_NOT_CONFIGURED`, the stand's
 *   default; 403 `CAPABILITY_DISABLED` with or without `reasons`);
 * - `settlementDelayMs` (default 2500): how long after the provider's success
 *   the server settles — the invoice PAID, the company opened or its paid
 *   period moved on — so a checkout `SUCCEEDED` is seen before `PAID`;
 * - `checkoutTtlMs` (default 30 minutes): a checkout's life; a cancelled one
 *   stays PENDING until then, and is EXPIRED after (A56);
 * - `resolveCheckout`: `{[invoiceId]: "SUCCEEDED" | "FAILED"}` — the provider's
 *   late answer for the invoice's open or UNKNOWN checkout, once per checkout;
 * - `clockOffsetMs` also expires an OPEN invoice at its `dueAt`, and its open
 *   checkouts with it.
 *
 * The company's plan change, renewal and automatic payments (TAS-515,
 * api-contract-guard's pre-build ruling §6) — the owner's commands, each with
 * `If-Match` = `Subscription.version` and a durable receipt per (company,
 * actor, key):
 *
 * - `refuseNext`, `delayMs` and `loseAnswer` take `changeSubscriptionPlan`,
 *   `cancelSubscriptionRenewal`, `resumeSubscriptionRenewal` and
 *   `setAutopayConsent` — a lost command is applied, its answer lost, once;
 * - `autopaySuspended`: `{[tenantId]: true}` — CONSENTED automatic payments
 *   become SUSPENDED (no writer on develop names the event, A69); taking the
 *   hook out never restores them;
 * - `autopayConsentEnabled` (default `true`): `false` refuses
 *   `setAutopayConsent` 403 `CAPABILITY_DISABLED` (the AUTOPAY flag);
 * - `clockOffsetMs` also runs the renewal calendar — its window opens 7 days
 *   before `paidThrough`; a RENEWAL records its actual issue time and is due
 *   at `paidThrough`, only with renewal on and no change active — and a
 *   NEXT_PERIOD change's boundary: paid, the plan switches
 *   there with a month from it; unpaid, the date goes and the plan id stays.
 *
 * The company's bank-transfer invoices, their documents and refunds (TAS-514,
 * api-contract-guard's pre-build ruling §7 with its addendum B17) — **an admin's
 * side, as hooks**: the owner reads no receipt on any route, and nothing here
 * is on `TaskaApi`. Every one is applied once per id and evaluated on every
 * read, like `resolveCheckout`:
 *
 * - `issueMethod`: `{[tenantId | "*"]: "WIRE" | "PSP"}` — the method of the
 *   invoices the server issues from then on, for that company, or with `*` for
 *   any company not named (invented — nothing on the wire says who picks it,
 *   A78); Cyberdyne Systems is seeded WIRE. A WIRE invoice is EUR only and
 *   carries all five bank details; a WIRE first payment is due a week after
 *   issuance, never after the creation deadline;
 * - `wireDetailsVariant: "long"` — wire invoices issued from then on carry a
 *   200-character beneficiary and a 140-character reference (layout review);
 * - `wireReceipts`: `[{id, tenantId, amountMinor, occurredAt?, precision?}]` —
 *   the admin records a bank statement line (`occurredAt` defaults to the
 *   lifecycle clock; `precision` `INSTANT` or `DAY`); nothing the owner reads
 *   changes;
 * - `confirmWire`: `{[receiptId]: invoiceId}` — the admin matches the receipt
 *   to the invoice and confirms it (matching at confirmation, not at record —
 *   invented). Arrived by `dueAt`: short of the rest, matched — PARTIALLY_PAID,
 *   `matchedUnallocated` up, nothing covered; the rest reached, one allocation
 *   of the whole total — PAID, the excess left on the receipt, the period from
 *   the confirmation (a first or resumed month) or from the current end (an
 *   early renewal). Arrived late: a first payment while the creation is still
 *   open — the invoice EXPIRED, nothing activated, a replacement INITIAL
 *   (`replacesInvoiceId`, due a week on, never after the unchanged deadline);
 *   a closed or cancelled creation — a return, except D216 (AUTO_CLOSED, paid
 *   in full by the earlier of due and deadline: it opens); a renewal of a
 *   company neither blocked nor deleted — PAID, a new month from the
 *   confirmation (D247); a plan change, a blocked or deleted company, DAY
 *   precision on the due date, money for an invoice not here — nothing
 *   visible (A88, B09). An invoice already PAID: all of it is a duplicate;
 * - `returnUnallocated`: `[receiptId]` — the admin returns the receipt's whole
 *   unallocated money: one Refund per receipt, REQUESTED, WIRE, fee borne by
 *   Taska, its reason from what happened (EXCESS, LATE_FIRST_PAYMENT,
 *   CLOSED_CREATION, INCOMPLETE_BANK_PAYMENT, DUPLICATE_PAYMENT); never
 *   automatic, never coverage. Money matched on time is marked
 *   return-required on its receipt when the invoice expires (G2, L06.4–5):
 *   from then on nothing but a timely payment reaching the total takes it —
 *   a late one that settles the invoice never does — and a return, once
 *   started, is never undone; before it expires none of it goes back;
 * - `refundProgress`: `{[receiptId]: state}` — the receipt's refund moves to
 *   that state (APPROVED and REJECTED decided now, SUBMITTING submitted now);
 *   CONFIRMED gives the money back — the receipt holds nothing and the
 *   invoice's `matchedUnallocated` falls by it;
 * - `evidenceComplete`: `[receiptId]` — the refund's evidence is complete: the
 *   WIRE SLA set, frozen once, `sendDueAt` = `decisionDueAt` five business
 *   dates on, Mon–Fri, the evidence date excluded, the same UTC time (no
 *   holidays, not Madrid's wall clock — invented);
 * - `holdExpiry`: `[invoiceId]` — an OPEN or PARTIALLY_PAID invoice stays as it
 *   is past its `dueAt` (develop's own behaviour: nothing expires there yet);
 * - `documentOff: true` — the document is 503 `POLICY_NOT_CONFIGURED`;
 *   `documentType` — the `Content-Type` it answers with instead of
 *   `application/pdf`;
 * - `reconciliationTargetSeconds`: a number replaces the capabilities' 86 400
 *   seconds; `null` leaves the duration out;
 * - `refuseNext`, `delayMs` and `loseAnswer` take `getInvoiceDocument`,
 *   `listRefunds` and `getTenantCapabilities`;
 * - `clockOffsetMs` also expires a PARTIALLY_PAID invoice at its `dueAt`; its
 *   `matchedUnallocated` stays until its return is CONFIRMED or a later
 *   settlement pays the invoice and zeroes it.
 *
 * A company's refunds of a whole subscription payment and its disputes
 * (TAS-516, api-contract-guard's pre-build ruling §4 with its addendum) — the
 * admin's side again, as hooks; the owner reads only `listRefunds` and
 * `listDisputes`. Every hook is applied once per id and evaluated on every read:
 *
 * - `refuseNext`, `delayMs` and `loseAnswer` take `listDisputes`;
 * - `subscriptionRefund`: `{[refundId]: {tenantId, invoiceId, reasonCode}}` —
 *   Taska requests a full refund of a PAID invoice's payment for its owner
 *   (invented, A83: nothing on the wire says who does): BILLING_ERROR,
 *   SERVICE_FAILURE or MANDATORY, the amount the allocation, the method the
 *   payment's; refused without a payment fact (the seeded invoices other than
 *   Cyberdyne's and Soylent's, and any invoice opened by `firstPaymentConfirmed`
 *   have none), under an open dispute, or with an active or confirmed refund;
 * - `refundEvidence`: `[refundId]` — a WIRE refund's evidence complete: the SLA
 *   set, frozen once (`refundProgress`' receipts keep `evidenceComplete`);
 * - `refundState`: `{[refundId]: state}` — a SUBSCRIPTION_FULL refund moved
 *   along L07's chain only (REQUESTED → APPROVED | REJECTED; APPROVED →
 *   SUBMITTING; SUBMITTING → CONFIRMED | UNKNOWN | FAILED; UNKNOWN → CONFIRMED
 *   | FAILED); a WIRE one reaches APPROVED, SUBMITTING, UNKNOWN or CONFIRMED
 *   only after its evidence; `decidedAt` and `submittedAt` are set once and
 *   never cleared; CONFIRMED revokes the payment's period, as a lost dispute does;
 * - `disputeOpen`: `{[disputeId]: {tenantId, invoiceId, state?}}` — a PSP
 *   chargeback on a PAID invoice's payment (a WIRE payment is ignored, assumed
 *   PSP-only: A91), `OPEN` or `NEEDS_REVIEW`; automatic payments go DISABLED;
 *   `PAYMENT_DISPUTE` is set only while the payment backs the current GRANTED
 *   period — and lifted once no open dispute does (L07), on every read;
 * - `disputeReview`: `[disputeId]` — an OPEN one becomes NEEDS_REVIEW;
 * - `disputeOutcome`: `{[disputeId]: outcome}` — terminal and immutable,
 *   `resolvedAt` now. WON and WITHDRAWN_CONFIRMED lift `PAYMENT_DISPUTE`
 *   (unless another open dispute is on current coverage), and neither moves
 *   `paidThrough`, restores an ended period nor turns automatic payments back
 *   on. LOST_FULL_REFUND and LOST_PARTIAL_COVERAGE_REVOKED revoke the payment's
 *   whole period: `paidThrough` falls back to the latest GRANTED period's end
 *   that has started — past it, or with none left, `PAYMENT_EXPIRED` — automatic
 *   payments DISABLED, renewal cancelled (develop's, A93), the invoice stays
 *   PAID and no refund is made.
 *
 * The stand-in payment page (`/mock-checkout/{token}`, the mock build only)
 * reads its checkout by an opaque token only this server maps back
 * (`mockCheckoutPage`) and reports the provider's outcome
 * (`observeMockCheckout`) — neither is on `TaskaApi`, as a provider webhook is
 * on no gateway route.
 *
 * A GLOBAL_ADMIN's emailed code (TAS-510):
 *
 * - `mfaDestinationUnverified`: every administrator's address unconfirmed —
 *   the start, the verify and the resend answer 403
 *   `MFA_DESTINATION_UNVERIFIED`;
 * - `adminSessionsUncoded`: every administrator's web session reads as opened
 *   without the code — every route 403 `MFA_REQUIRED`, the renewal 401;
 * - `refuseNext`, `delayMs` and `loseAnswer` take `verifyAdminMfa` and
 *   `resendAdminMfa`.
 *
 * A project's permanent deletion (TAS-531, api-contract-guard §7):
 *
 * - `refuseNext`, `delayMs`, `loseAnswer` and `count` take
 *   `deleteProjectIrreversibly` — a lost one is accepted, recorded and the
 *   project hidden, then answered like a dropped connection, once; the same
 *   key with the same project, `If-Match` and typed key answers the same
 *   operation as it now is;
 * - `projectDeletion`: `{steps?, stepMs?, outcome?, retrying?}` — how an
 *   accepted deletion moves. It is `RUNNING` until its operation has been read
 *   `steps` times (default 2) or `stepMs` has passed on the lifecycle clock
 *   (default 15000), whichever is first, then `outcome`: `SUCCEEDED` (the
 *   default — the project and everything in it go, and the company's PROJECT
 *   and STORAGE usage fall), `MANUAL_REVIEW` (`failureCode` `INVALID_STATE`;
 *   the project stays hidden and counted) or `STALL` (`RUNNING` for ever —
 *   develop without the operator's list of companies, A190). `retrying: true`
 *   answers `RUNNING` with `failureCode` `DEPENDENCY_UNAVAILABLE` until then.
 *
 * Everything time- or hook-driven is evaluated on every read of the server's
 * state: there are no timers.
 */
export const MOCK_TENANT_HOOKS_KEY = "taska.mockTenantHooks";

/**
 * TAS-527: the credentials' own record, **beside** `taska.mockServer` and never
 * inside it (api-contract-guard F6 — the open branches bump that key's version
 * with shapes of their own). Shared by every tab: the passwords set through
 * TAS-527 and the confirmed addresses, both by account; the recovery links and
 * the email-change challenges; and the five routes' receipts. **Digests only**
 * for every secret — a password, a link's token, a code and a body that held
 * one are kept as a one-way digest, as a server keeps them, so nothing typed or
 * sent can be read back out of the browser's storage.
 */
export const MOCK_ACCOUNTS_KEY = "taska.mockAccounts.v1";

/**
 * TAS-527: the stand-in inbox — what a mail would have carried, newest last,
 * the last 50. The one place a link's token and a code are kept in the clear,
 * because that is what an inbox is. **Read by the e2e suite and by a person in
 * the console only** (`page.evaluate`, `localStorage`); nothing outside this
 * mock imports it, and `TaskaApi` has no reader for it (api-contract-guard §8).
 * An entry is made only for an existing `ACTIVE` account: the 202 is the same
 * either way.
 */
export const MOCK_MAILBOX_KEY = "taska.mockMailbox.v1";

export interface MockMailboxEntry {
  to: string;
  /** TAS-510: `ADMIN_LOGIN_CODE` — a GLOBAL_ADMIN's sign-in code, with the challenge it confirms. */
  kind: "PASSWORD_RECOVERY" | "EMAIL_CHANGE_CODE" | "ACCOUNT_DELETION_CODE" | "TENANT_DELETION_CODE" | "ADMIN_LOGIN_CODE";
  /** TAS-559: a deletion code sent to the account's Telegram (`accountDeletionChannels`) rather than its address. */
  channel?: "TELEGRAM";
  /** `PASSWORD_RECOVERY`: `{origin}{base}reset-password?token={token}` — the A99 shape. */
  link?: string;
  /** `EMAIL_CHANGE_CODE`, (TAS-508) `ACCOUNT_DELETION_CODE` and (TAS-510) `ADMIN_LOGIN_CODE`: the eight digits, and the challenge they confirm. */
  code?: string;
  challengeId?: string;
  at: string;
}

export interface MockRefusalHook {
  status: number;
  code: string;
  title?: string;
  reasons?: string[];
  retryAfterSeconds?: number;
  violations?: FieldViolation[];
}

export interface MockTenantHooks {
  /** TAS-635: explicit buyer on the internal first-invoice command, test-only.
   * No public createTenant field and no default buyer. Never used for plan changes. */
  initialInvoiceBuyer?: BillingBuyer;
  billingProfilePolicyUnavailable?: boolean;
  /** TAS-619: no commercial profile is published — a new `putBillingProfile` is 503 `POLICY_NOT_CONFIGURED`, after the replay check and before any write. */
  billingProfileNotConfigured?: boolean;
  billingProfileOptions?: BillingProfile["configuredOptions"];
  suspend?: Array<{ tenantId: string; userId: string }>;
  accessTtlSeconds?: number;
  delayMs?: Record<string, number>;
  contentReadUnderRestriction?: boolean;
  clockOffsetMs?: number;
  provisioning?: { stepMs?: number; outcome?: string; failureCode?: string };
  refuseNext?: Record<string, MockRefusalHook>;
  loseAnswer?: string[];
  firstPaymentConfirmed?: string[];
  latePaymentConfirmed?: string[];
  memberOperationStepMs?: number;
  memberOperationOutcome?: string;
  memberOperationFailureCode?: string;
  restrict?: Record<string, string[]>;
  platformBlock?: Record<string, boolean>;
  ownerPauseEnabled?: boolean;
  ownershipTransferEnabled?: boolean;
  applyPlan?: Record<string, string>;
  taskLifetime?: Record<string, number>;
  paymentDispute?: Record<string, boolean>;
  count?: string[];
  calls?: Record<string, number>;
  accountDeletionPolicyReady?: boolean;
  accountDeletionAllowed?: boolean;
  accountDeletionReason?: string;
  accountDeletionChannels?: string[];
  accountDeletionChannelsNotReady?: string[];
  exportEnabled?: boolean;
  exportStepMs?: number;
  exportTtlMs?: number;
  exportOutcome?: string;
  exportAccessLost?: string[];
  deletedAccounts?: Array<{ userId: string; cleanup?: boolean }>;
  acceptSkips?: Record<string, string>;
  platformFlags?: { PERSONAL_API_TOKENS?: boolean; FREE_PERSONAL_API_TOKENS?: boolean; MCP?: boolean; FREE_MCP?: boolean; INVITATIONS?: boolean };
  consentClaimWindowMs?: number;
  consentAccountMismatch?: boolean;
  notificationChannelsOff?: string[];
  passwordUnset?: boolean;
  checkoutOff?: MockRefusalHook;
  settlementDelayMs?: number;
  checkoutTtlMs?: number;
  resolveCheckout?: Record<string, string>;
  autopaySuspended?: Record<string, boolean>;
  autopayConsentEnabled?: boolean;
  issueMethod?: Record<string, string>;
  wireDetailsVariant?: string;
  wireReceipts?: MockWireReceiptHook[];
  confirmWire?: Record<string, string>;
  returnUnallocated?: string[];
  refundProgress?: Record<string, string>;
  evidenceComplete?: string[];
  holdExpiry?: string[];
  documentOff?: boolean;
  documentType?: string;
  reconciliationTargetSeconds?: number | null;
  subscriptionRefund?: Record<string, { tenantId: string; invoiceId: string; reasonCode: string }>;
  refundEvidence?: string[];
  refundState?: Record<string, string>;
  disputeOpen?: Record<string, { tenantId: string; invoiceId: string; state?: string }>;
  disputeReview?: string[];
  disputeOutcome?: Record<string, string>;
  /**
   * TAS-510: every GLOBAL_ADMIN's address is unconfirmed (`email_verified_at`
   * null, TAS-481) — the start, the verify and the resend answer 403
   * `MFA_DESTINATION_UNVERIFIED`. Unset, every address is confirmed.
   */
  mfaDestinationUnverified?: boolean;
  /**
   * TAS-510: every GLOBAL_ADMIN web session reads as opened without the code
   * — a role raised under a live session (`web_sessions.assurance` other than
   * `ADMIN_EMAIL_MFA`): its routes answer 403 `MFA_REQUIRED` and its renewal
   * 401, as `adminSessionUncoded` says. Unset, only a session that really was
   * opened without the code is.
   */
  adminSessionsUncoded?: boolean;
  /**
   * TAS-592 (develop `38459ba2`, `FreeIdentityRpc`; DESIGN.md §4.59 R8): the
   * accounts, by address, whose address is not confirmed for a free company —
   * an account created before the proof existed (no backfill). A FREE
   * `POST /tenants` is 422 `CONFIRMATION_REQUIRED` until the account confirms
   * its own address (an email change to it, `freeConfirmed`) or a new one.
   * Unset, every address is confirmed.
   */
  freeUnconfirmed?: string[];
  tenantDeletion?: { stepMs?: number; outcome?: string };
  projectDeletion?: { steps?: number; stepMs?: number; outcome?: string; retrying?: boolean };
}

/** A bank statement line as the admin records it (TAS-514): the server's own id for it, chosen by whoever sets the hook. */
export interface MockWireReceiptHook {
  id: string;
  tenantId: string;
  amountMinor: string;
  /** When the money arrived; the lifecycle clock when absent. */
  occurredAt?: string;
  precision?: "INSTANT" | "DAY";
}

/** The fixture companies' ids (fixed, `createdAt` ascending in this order). */
export const MOCK_TENANT_IDS = {
  northwind: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01",
  globex: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b02",
  initech: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b03",
  umbrella: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b04",
  hooli: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b05",
  massive: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b06",
  longName: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b07",
  /** TAS-501: Tom's company awaiting its first payment, the deadline ~10 days ahead. */
  stark: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b08",
  /** TAS-501: Tom's cancelled creation. */
  wayne: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b09",
  /** TAS-501: Sofia's deleted FREE company, unlisted — deletion did not give her FREE back. */
  vandelay: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b0a",
  /** TAS-508: Mark's company, where Dana is a plain member — the account that can be deleted from inside a company. */
  piedPiper: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b0b",
  /** TAS-514: Tom's company that pays by bank transfer — every wire fixture is its own (…5b0c since the merge train: …5b0b is Pied Piper's). */
  cyberdyne: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b0c",
  /** TAS-516: Tom's company under a payment dispute — Team v2, paid online (…5b0d since the merge train: …5b0c is Cyberdyne's). */
  soylent: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b0d",
} as const;

/**
 * The people only the companies build has (TAS-508), added to its account and
 * company stores and to no other: Dana Novak, a `MEMBER` of Pied Piper and
 * nothing else — she owns no company and is nowhere the last active admin, so
 * her account can be deleted from Settings › Account. Every fixture account
 * of today's seed owns a company or has none (Nina), so one more person was the
 * way to that without changing what any other spec reads. Pied Piper's owner
 * and only admin is Mark — the GLOBAL_ADMIN, who never gets a session here, so
 * no picker another spec reads gains a company.
 */
export const MOCK_COMPANIES_ACCOUNTS = {
  dana: { id: "a3c5e7f9-2b4d-4e6f-8a1c-3e5f7a9b1d26", email: "dana@example.com", displayName: "Dana Novak" },
} as const;

/**
 * The mock's catalogue (TAS-501): fixed ids, the mock's own codes — the UI
 * never compares a code — and each plan's `kind` (FREE for Free, PAID for both
 * Teams). Free and Team are `PUBLISHED`; Team's first version is
 * `RETIRED`, listed and never offered, so the screen's filter has something to
 * leave out. TAS-515 publishes Starter (€10) and Business (€40) — invented
 * (art-director B15), so a company on Team v1 (€15) reaches all three
 * outcomes of a plan change: Free at once, a cheaper plan after its payment,
 * a dearer one from the next period.
 */
export const MOCK_PLAN_IDS = {
  free: "7d2c4e1a-5b3f-4a6c-9e8d-0f1a2b3c4d01",
  team: "7d2c4e1a-5b3f-4a6c-9e8d-0f1a2b3c4d02",
  teamRetired: "7d2c4e1a-5b3f-4a6c-9e8d-0f1a2b3c4d03",
  starter: "7d2c4e1a-5b3f-4a6c-9e8d-0f1a2b3c4d04",
  business: "7d2c4e1a-5b3f-4a6c-9e8d-0f1a2b3c4d05",
} as const;

interface MockPlan {
  kind: "FREE" | "PAID";
  id: string;
  code: string;
  version: string;
  name: string;
  price: { amountMinor: string; currency: string; exponent: number };
  period: string;
  limits: Array<{ kind: string; limit?: string; unlimited: boolean }>;
  capabilities: string[];
  state: string;
  publishedAt: string;
}

const MOCK_PLANS: readonly MockPlan[] = [
  {
    kind: "FREE",
    id: MOCK_PLAN_IDS.free,
    code: "mock-free",
    version: "1",
    name: "Free",
    price: { amountMinor: "0", currency: "EUR", exponent: 2 },
    period: "NONE",
    limits: [
      { kind: "PROJECT", limit: "1", unlimited: false },
      { kind: "SEAT", limit: "5", unlimited: false },
      { kind: "STORAGE_BYTES", limit: "100000000", unlimited: false },
      { kind: "TASK_LIFETIME", limit: "50", unlimited: false },
    ],
    capabilities: ["projects.basic"],
    state: "PUBLISHED",
    publishedAt: "2026-05-01T00:00:00Z",
  },
  {
    kind: "PAID",
    id: MOCK_PLAN_IDS.teamRetired,
    code: "mock-team",
    version: "1",
    name: "Team",
    price: { amountMinor: "1500", currency: "EUR", exponent: 2 },
    period: "CALENDAR_MONTH",
    limits: [
      { kind: "PROJECT", limit: "3", unlimited: false },
      { kind: "SEAT", limit: "25", unlimited: false },
      // TAS-512: Umbrella is on this version, and its usage reads all four.
      { kind: "STORAGE_BYTES", limit: "2000000000", unlimited: false },
      { kind: "TASK_LIFETIME", unlimited: true },
    ],
    capabilities: ["projects.basic"],
    state: "RETIRED",
    publishedAt: "2026-01-01T00:00:00Z",
  },
  {
    kind: "PAID",
    id: MOCK_PLAN_IDS.team,
    code: "mock-team",
    version: "2",
    name: "Team",
    price: { amountMinor: "2000", currency: "EUR", exponent: 2 },
    period: "CALENDAR_MONTH",
    limits: [
      { kind: "PROJECT", limit: "5", unlimited: false },
      { kind: "SEAT", limit: "50", unlimited: false },
      { kind: "STORAGE_BYTES", limit: "5000000000", unlimited: false },
      { kind: "TASK_LIFETIME", unlimited: true },
    ],
    capabilities: ["projects.basic", "projects.unlimited-issues"],
    state: "PUBLISHED",
    publishedAt: "2026-05-01T00:00:00Z",
  },
  // TAS-515, invented (B15): one paid plan cheaper than Team v1, one dearer than Team v2.
  {
    id: MOCK_PLAN_IDS.starter,
    kind: "PAID",
    code: "mock-starter",
    version: "1",
    name: "Starter",
    price: { amountMinor: "1000", currency: "EUR", exponent: 2 },
    period: "CALENDAR_MONTH",
    limits: [
      { kind: "PROJECT", limit: "2", unlimited: false },
      { kind: "SEAT", limit: "10", unlimited: false },
      { kind: "STORAGE_BYTES", limit: "1000000000", unlimited: false },
      { kind: "TASK_LIFETIME", unlimited: true },
    ],
    capabilities: ["projects.basic"],
    state: "PUBLISHED",
    publishedAt: "2026-11-01T00:00:00Z",
  },
  {
    id: MOCK_PLAN_IDS.business,
    kind: "PAID",
    code: "mock-business",
    version: "1",
    name: "Business",
    price: { amountMinor: "4000", currency: "EUR", exponent: 2 },
    period: "CALENDAR_MONTH",
    limits: [
      { kind: "PROJECT", limit: "20", unlimited: false },
      { kind: "SEAT", limit: "200", unlimited: false },
      { kind: "STORAGE_BYTES", limit: "50000000000", unlimited: false },
      { kind: "TASK_LIFETIME", unlimited: true },
    ],
    capabilities: ["projects.basic", "projects.unlimited-issues"],
    state: "PUBLISHED",
    publishedAt: "2026-11-01T00:00:00Z",
  },
];

/**
 * The fixture invoices (TAS-513), fixed ids: what the server has issued for
 * the seeded paid companies — each one's INITIAL, and Umbrella's RENEWAL.
 */
export const MOCK_INVOICE_IDS = {
  initechInitial: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e01",
  umbrellaInitial: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e02",
  hooliInitial: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e03",
  massiveInitial: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e04",
  longNameInitial: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e05",
  /** Stark Industries' first payment: OPEN, due at its creation deadline. */
  starkInitial: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e06",
  wayneInitial: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e07",
  /** Umbrella's renewal of Team v1: OPEN, due at its paid-through. */
  umbrellaRenewal: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e08",
  /**
   * TAS-514, Cyberdyne Systems — all by bank transfer but the plan change: its
   * first invoice, EXPIRED because the money arrived after its due date
   * (refunded, LATE_FIRST_PAYMENT); the replacement that opened it, PAID, in
   * three lines; a plan change in US dollars, online, VOID; and its renewal,
   * OPEN, due at its paid-through.
   */
  cyberdyneLateInitial: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e09",
  cyberdyneInitial: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e0a",
  cyberdynePlanChange: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e0b",
  cyberdyneRenewal: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e0c",
  /** TAS-516, Soylent Corp: the previous month's RENEWAL and the current one's — both PAID, online. */
  soylentPrevious: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e0d",
  soylentCurrent: "4b8e2a1c-6d3f-4e5a-9b7c-1a2b3c4d5e0e",
} as const;

/** TAS-516, Soylent Corp's disputes (fixed ids): the WON one on the previous payment and the open one on the current. */
export const MOCK_DISPUTE_IDS = {
  soylentPrevious: "6c9f3b2d-7e4a-4f6b-8d1c-2b3c4d5e6f01",
  soylentCurrent: "6c9f3b2d-7e4a-4f6b-8d1c-2b3c4d5e6f02",
} as const;

/**
 * TAS-514: the bank's details on every wire invoice this mock issues —
 * **invalid by construction**: the country `XX` is no ISO country and the
 * check digits `00` never pass mod-97, so nothing can be paid to it. Neither
 * the BIC nor the bank is real.
 */
export const MOCK_WIRE_BENEFICIARY = `${brand().name} Mock S.L. (test only)`;
export const MOCK_WIRE_IBAN = "XX00MOCK0000000000000000";
export const MOCK_WIRE_BIC = "MOCKESM0XXX";
export const MOCK_WIRE_BANK = "Mock Bank";
/** The reference the mock gives a wire invoice — never the number itself (Q8); invented. */
export const mockWireReference = (number: string) => `TASKA-${number}`;

/** The projects the fixture companies add of their own (fixed ids). Globex's WEB shares its key with Northwind's. */
export const MOCK_TENANT_PROJECT_IDS = {
  globexWeb: "5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c01",
  globexFinance: "5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c02",
  initechHelpdesk: "5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c03",
  umbrellaResearch: "5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c04",
  hooliSearch: "5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c05",
  longNameProject: "5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c07",
  /** TAS-503: Globex's archived ARC — a grant to it is skipped `PROJECT_UNAVAILABLE` at acceptance. */
  globexArchive: "5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c08",
  /** TAS-508: Pied Piper's one project, with an issue assigned to Dana. */
  piedPiperCompression: "5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c0b",
  /** TAS-514: Cyberdyne's one project (…0c0c since the merge train: …0c08 is Globex's archive). */
  cyberdyneSkynet: "5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c0c",
  /** TAS-516: Soylent Corp's one project. */
  soylentFood: "5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c09",
} as const;

/** A company name at the blueprint's maximum, 120 characters, for the layout review. */
export const MOCK_LONG_TENANT_NAME =
  "Consolidated Intercontinental Widget Manufacturing and Logistics Holdings of Northern Europe, Asia and the Pacific Coast";

const { anna, sofia, tom, priya, mark } = MOCK_ACCOUNT_IDS;
const dana = MOCK_COMPANIES_ACCOUNTS.dana.id;
/** Omar Haddad — in today's seed the LOCKED account; here also Northwind's suspended member (TAS-502). */
const omar = "d58f0e73-4b2c-4c9d-8e15-3f6a70b2c9d4";

/** The fixture invitations' ids (TAS-502; TAS-503 added the last six). */
export const MOCK_INVITATION_IDS = {
  /** Northwind, pending: Kai, invited by Anna as a Member of WEB, holds Northwind's fifth seat. No account yet. */
  kai: "9c1f2e3d-4b5a-4c6d-8e7f-0a1b2c3d4e01",
  /** Northwind, expired two days before the seed. */
  zoe: "9c1f2e3d-4b5a-4c6d-8e7f-0a1b2c3d4e02",
  /** Umbrella, pending, sent by Priya — revoked when Tom demotes her. No account yet; a Viewer of RND. */
  lena: "9c1f2e3d-4b5a-4c6d-8e7f-0a1b2c3d4e03",
  /** Globex, pending, by Priya: Nina, who has an account and no company — two grants, one project gone, one archived. */
  nina: "9c1f2e3d-4b5a-4c6d-8e7f-0a1b2c3d4e04",
  /** Globex, pending, by Priya: Tom, who has an account — no project grants at all. */
  tom: "9c1f2e3d-4b5a-4c6d-8e7f-0a1b2c3d4e05",
  /** Initech (paused), pending, by Sofia: an address with no account. */
  ines: "9c1f2e3d-4b5a-4c6d-8e7f-0a1b2c3d4e06",
  /** Hooli (blocked), pending, by Priya: an address with no account. */
  hana: "9c1f2e3d-4b5a-4c6d-8e7f-0a1b2c3d4e07",
  /** Globex, revoked by Priya: its link answers as an unknown one. */
  rita: "9c1f2e3d-4b5a-4c6d-8e7f-0a1b2c3d4e08",
  /** Globex, accepted by Anna in May — the invitation her membership came from. */
  annaGlobex: "9c1f2e3d-4b5a-4c6d-8e7f-0a1b2c3d4e09",
} as const;

/** The seeded links' tokens: 43 characters, as the platform mints them, and readable. */
const seedToken = (name: string) => `mock-join-${name}-`.padEnd(43, "0");

/**
 * What each fixture invitation's email link carries after `?token=` (TAS-503)
 * — exported for the tests and the e2e suite, which have no inbox. The mock
 * keeps tokens in its state in clear, having no mailbox to send them to;
 * nothing puts one on the wire but this list, and a resend replaces the
 * invitation's token, so a link from before it answers as an unknown one.
 */
export const MOCK_TENANT_INVITATION_TOKENS = {
  kai: seedToken("kai"),
  zoe: seedToken("zoe"),
  lena: seedToken("lena"),
  nina: seedToken("nina"),
  tom: seedToken("tom"),
  ines: seedToken("ines"),
  hana: seedToken("hana"),
  rita: seedToken("rita"),
  annaGlobex: seedToken("anna-globex"),
} as const;

/** A project id no company holds: Nina's grant to a project deleted since she was invited. */
export const MOCK_REMOVED_PROJECT_ID = "5a1e9c3d-7b2f-4d6a-8e0c-2f4b6d8a0c99";

type MembershipRole = "TENANT_ADMIN" | "MEMBER";
type MembershipState = "ACTIVE" | "SUSPENDED" | "REMOVED";

/**
 * A company's subscription (TAS-504; `Subscription`, TAS-314) — **never on the
 * `Tenant` wire**, answered only by `getSubscription`, to the owner.
 * `paidThrough` is the exclusive end of the current paid coverage, absent for
 * FREE and before the first payment (ask A37); a pause or a block never moves
 * it (D129, D145).
 */
interface StoredSubscription {
  planVersionId: string;
  version: string;
  paidThrough?: string;
  anchorDay?: number;
  renewalCancelled: boolean;
  autopayState: string;
  /**
   * TAS-515: the owner's NEXT_PERIOD choice (develop's `writeSelection`) — the
   * plan it moves to and when. The date goes once the boundary passes unpaid;
   * the id stays (`SubscriptionStore.java:629-640`).
   */
  scheduledPlanVersionId?: string;
  scheduledEffectiveAt?: string;
  /** TAS-515: the plan change in force — develop's off-wire `active_plan_change_id`. Never on the wire (A63). */
  activeChange?: StoredPlanChange;
  /** TAS-515: the `paidThrough` the renewal calendar has issued a RENEWAL for. Never on the wire. */
  renewalIssuedFor?: string;
  /** TAS-515: `AutopayMandate.version` — deliberately never the subscription's. Never on the wire. */
  mandateVersion?: number;
  /**
   * TAS-556 (TAS-483): a catalogue notice of new terms for the plan the
   * company is on — `fromPlanVersionId` — moving it to `planVersionId` at
   * `effectiveAt` (absent while the server has not set the date). On the wire
   * as `announcedTerms` only while the company is still on `fromPlanVersionId`:
   * a plan change makes it moot. Never written by an owner's choice, which is
   * `scheduled*`.
   */
  announced?: { id: string; fromPlanVersionId: string; planVersionId: string; effectiveAt?: string };
}

/**
 * A plan change awaiting its payment (TAS-515): AFTER_PAYMENT switches once
 * its invoice settles, NEXT_PERIOD at its boundary if its invoice settled by
 * then. It ends when its invoice expires (the mock's choice, recorded), and a
 * new selection supersedes it.
 */
interface StoredPlanChange {
  operationId: string;
  planVersionId: string;
  effect: "AFTER_PAYMENT" | "NEXT_PERIOD";
  invoiceId: string;
  effectiveAt?: string;
  /** Its invoice settled (NEXT_PERIOD): the switch waits for the boundary. */
  paidAt?: string;
}

interface StoredTenant {
  id: string;
  name: string;
  ownerId: string;
  lifecycle: string;
  restrictions: string[];
  createdAt: string;
  creationDeadline?: string;
  /** TAS-556: the operation that created it (`TenantDto.creationOperationId`) — a company created here; the seed's have none. */
  creationOperationId?: string;
  version: string;
  ownerVersion: string;
  /** TAS-504. Never on the wire. */
  subscription: StoredSubscription;
  /** The plan's SEAT limit, a decimal string, or `null` for an unlimited one (TAS-502). Never on the wire. */
  seatLimit: string | null;
  /** `QuotaSnapshot.version`: moves whenever `used` or `reserved` does. Never on the wire. */
  quotaVersion: number;
  /** The membership generation: moves with every change to a membership, and the members cursor is bound to it. */
  generation: number;
  /** TAS-512: `Entitlement.version` — moves with the plan, a restriction or the coverage. Never on the `Tenant` wire. */
  entitlementVersion: number;
  /**
   * TAS-512: the quota kinds a plan change left over their limits, and
   * `TASK_LIFETIME` while a project's counter is past a finite one. `OVER_QUOTA`
   * is in `restrictions` exactly while this is not empty. Never on the wire.
   */
  quotaBreach: string[];
  /** TAS-512: the last `applyPlan` value applied, so one value is applied once. Never on the wire. */
  appliedPlan?: string;
  /** TAS-514: how the server issues this company's invoices when no hook says otherwise (`PSP` when absent). Never on the wire. */
  invoiceMethod?: string;
  billingProfile?: BillingProfile;
}

interface StoredMembership {
  id: string;
  tenantId: string;
  userId: string;
  role: MembershipRole;
  state: MembershipState;
  version: number;
  /** Not on the wire (`Membership` has no `joinedAt`); the list's order, `(joinedAt, userId)` as develop has it. */
  joinedAt: string;
}

/**
 * An invitation (TAS-502). `issuedAt` orders the list and, since develop
 * `13e240d2` (TAS-564 B1), is on the wire with `lastSentAt` — when the
 * stand-in mail last went out, absent until the first one did. Never on the
 * wire: `token` — the link's secret, kept in clear only because the mock has
 * no mailbox — `lastResendAt` (the resend cooldown's clock), `acceptedBy`,
 * `acceptedAt`, `acceptedMembershipVersion`, `acceptedViaRegistration`
 * (accepted by a new identity, through the invitation's own registration —
 * `acceptance_registration_id`; absent for any other acceptance), and each
 * grant's `outcome`, `outcomeReason` and `projectName` (target-data-model
 * `invitation_project_grants`).
 */
interface StoredInvitation {
  id: string;
  tenantId: string;
  email: string;
  role: MembershipRole;
  state: string;
  issuedAt: string;
  lastSentAt?: string;
  lastResendAt?: string;
  expiresAt: string;
  createdBy: string;
  projectGrants: Array<{
    projectId: string;
    role: string;
    outcome?: "GRANTED" | "SKIPPED";
    outcomeReason?: string;
    projectName?: string;
  }>;
  version: number;
  token: string;
  acceptedBy?: string;
  acceptedAt?: string;
  acceptedMembershipVersion?: number;
  acceptedViaRegistration?: boolean;
}

/** An account a company invitation created (TAS-503). Its password is never kept — the mock's sign-in takes any. */
interface StoredAccount {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

/** One change to a person's project rows in a company, in `seq` order with `cleared` (TAS-503: the grants of an acceptance). */
type MemberChange =
  | { kind: "clear"; userId: string; seq: number }
  | { kind: "grant"; userId: string; projectId: string; role: string; seq: number };

type SessionKind = "WEB_GLOBAL" | "WEB_TENANT";

interface StoredSession {
  id: string;
  kind: SessionKind;
  userId: string;
  tenantId?: string;
  /** A company session's account session: it is revoked with it and expires with it (PR #288). */
  parentId?: string;
  /** The family's absolute end — 7 days, PR #288's (contracts §11 allows 1–90). */
  expiresAt: number;
  revokedAt?: number;
  /**
   * TAS-559 (v17): how an account session was opened — `PASSWORD`, or
   * `SOCIAL` for a provider sign-in — and when, on the lifecycle clock (so
   * `clockOffsetMs` ages it). Set on a WEB_GLOBAL session only; a company
   * session reads its parent's; a renewal changes neither. Absent on a record
   * written before: a password sign-in of unknown age.
   */
  assurance?: "PASSWORD" | "SOCIAL";
  createdAt?: number;
  /**
   * TAS-510: opened by a GLOBAL_ADMIN's emailed code (`ADMIN_EMAIL_MFA`) —
   * answered as `mfaVerified`, by every renewal too. Absent: opened without
   * one, as every session before TAS-510 was.
   */
  mfaVerified?: true;
  administrative?: true;
}

interface WireAccessSession {
  sessionId: string;
  userId: string;
  tenantId?: string;
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  mfaVerified: boolean;
  administrative: boolean;
}

interface StoredRefresh {
  sessionId: string;
  spentAt?: number;
  /** The rotation that spent it: the same key within 60 s answers the same pair (contracts §7). */
  receipt?: { key: string; at: number; answer: WireAccessSession };
}

interface StoredReceipt {
  operation: string;
  hash: string;
  at: number;
  answer: unknown;
}

/** A creation's provisioning (TAS-501). `state` moves with the lifecycle clock until it is terminal, then stays. */
interface StoredOperation {
  id: string;
  tenantId: string;
  actorId: string;
  type: string;
  createdAt: string;
  state: string;
  updatedAt: string;
  failureCode?: string;
  /** A removal's subject (TAS-502) — never on the wire. */
  subjectUserId?: string;
  /** A project deletion's project (TAS-531) — on the wire, as develop sends it. */
  resourceId?: string;
}

/**
 * A project's permanent deletion (TAS-531, api-contract-guard §7 rule 4): its
 * receipt and its phase in one record. Keyed for a replay by company, actor
 * and `Idempotency-Key`, with the request as sent — the project, `If-Match`
 * and the typed key — so the same request answers the same operation and
 * another is 409. `phase` is what every company store this page builds applies,
 * on its build and on every request (the `cleared` precedent): `DELETING` hides
 * the project, `DELETED` purges it. `reads` counts its operation's reads, for
 * the `projectDeletion` hook's `steps`.
 */
interface StoredProjectDeletion {
  tenantId: string;
  projectId: string;
  operationId: string;
  actorId: string;
  key: string;
  version: string;
  keyText: string;
  phase: "DELETING" | "DELETED";
  reads: number;
}

/**
 * A creation's receipt — **durable**, unlike the 60-second secret receipt of
 * the session routes (B2): develop replays a creation by reading the company
 * row, for as long as the key exists. Keyed by `{actor}:{key}`; `hash` is the
 * body exactly as sent.
 */
interface StoredCreation {
  hash: string;
  tenantId: string;
  operationId: string;
}

interface StoredMoney {
  amountMinor: string;
  currency: string;
  exponent: number;
}

interface StoredAddress {
  country: string;
  postalCode: string;
  city: string;
  line1: string;
  line2?: string;
}

/** The buyer as the invoice was issued to it (TAS-514, F1): copied once, at issuance — a rename never reaches it. */
type StoredBuyer = BillingBuyer;

interface StoredSeller {
  legalName: string;
  registrationId: string;
  taxId?: string;
  address: StoredAddress;
}

interface StoredLine {
  description: string;
  quantity: number;
  net: StoredMoney;
  /** `rate` a fraction («0.21», develop's), kept on the wire though the client draws none (A84). */
  taxes: Array<{ label: string; rate: string; amount: StoredMoney }>;
  total: StoredMoney;
}

interface StoredWire {
  beneficiaryName: string;
  iban: string;
  bic: string;
  bankName: string;
  reference: string;
}

interface StoredFxQuote {
  baseCurrency: string;
  quoteCurrency: string;
  rate: string;
  source: string;
  observedAt: string;
  expiresAt: string;
}

/**
 * An invoice (TAS-513) — issued by the server only: the INITIAL one when a
 * paid company is created (the mock's answer to A53), a RENEWAL by its
 * calendar. Never written by a client: there is no `createInvoice` here.
 * TAS-514: its buyer, seller, lines, bank details and FX quote are stored when
 * it is issued and never written again (F1); `matchedUnallocated` is the bank
 * money matched to it and not allocated — a partial payment, or money waiting
 * to go back once it expired.
 */
interface StoredInvoice {
  id: string;
  tenantId: string;
  number: string;
  purpose: string;
  state: string;
  planVersionId: string;
  total: StoredMoney;
  allocated: StoredMoney;
  remaining: StoredMoney;
  issuedAt: string;
  dueAt: string;
  paymentMethod: string;
  version: number;
  replacesInvoiceId?: string;
  buyer: StoredBuyer;
  billingProfileVersion?: string;
  seller: StoredSeller;
  lines: StoredLine[];
  wireInstructions?: StoredWire;
  fxQuote?: StoredFxQuote;
  matchedUnallocated: StoredMoney;
}

/**
 * A bank statement line an admin recorded (TAS-514; `PaymentFact` on develop)
 * — **admin-only, never on an owner's route**. `outcome` is what its
 * confirmation did; `unallocated` the money of it that went to no invoice,
 * which only a return (`StoredRefund`) gives back.
 */
interface StoredWireReceipt {
  id: string;
  tenantId: string;
  /** The payment fact's id, as a refund names its source (`Refund.paymentId`). */
  paymentId: string;
  amount: StoredMoney;
  occurredAt: string;
  precision: "INSTANT" | "DAY";
  observedAt: string;
  invoiceId?: string;
  confirmedAt?: string;
  /**
   * `RETURN_REQUIRED` (G2, L06.4–5): money matched on time to an invoice that
   * then expired — it goes back unless, before its return has started, a
   * timely payment reaches the total (it then joins the settlement, `confirmReceipt`).
   */
  outcome?: "MATCHED" | "RETURN_REQUIRED" | "ALLOCATED" | "LATE_FIRST_PAYMENT" | "CLOSED_CREATION" | "LATE_PARTIAL" | "DUPLICATE_PAYMENT";
  unallocated: StoredMoney;
  refundId?: string;
}

/**
 * A settled invoice's payment fact (TAS-516) — **internal, never on an owner's
 * route**: `Refund.paymentId` and `Dispute.paymentId` are the wire's only trace
 * of it. One per invoice, the whole allocation (A89).
 */
interface StoredPaymentFact {
  paymentId: string;
  tenantId: string;
  invoiceId: string;
  method: string;
  amount: StoredMoney;
}

/** A paid period a payment granted (TAS-516) — internal, never on an owner's route; a revocation ends the whole of it. */
interface StoredPeriod {
  id: string;
  tenantId: string;
  invoiceId: string;
  paymentId: string;
  startsAt: string;
  endsAt: string;
  state: "GRANTED" | "REVOKED";
}

/** A dispute (TAS-516) — written by the admin's hooks only; `finalOutcome` and `resolvedAt` once, then immutable. */
interface StoredDispute {
  id: string;
  tenantId: string;
  paymentId: string;
  state: string;
  openedAt: string;
  version: number;
  resolvedAt?: string;
  finalOutcome?: string;
  confirmedMoneyFactId?: string;
}

/**
 * A refund (TAS-514): an UNALLOCATED_RETURN of one receipt's money, moved by the
 * admin's hooks only — or since TAS-516 a SUBSCRIPTION_FULL of a payment's whole
 * allocation, with no receipt.
 */
interface StoredRefund {
  id: string;
  tenantId: string;
  receiptId?: string;
  invoiceId?: string;
  paymentIds?: string[];
  requestedBy?: string;
  paymentId: string;
  kind: string;
  state: string;
  amount: StoredMoney;
  requestedAt: string;
  confirmedAt?: string;
  version: number;
  reasonCode: string;
  sourceMethod: string;
  feeBearer?: string;
  evidenceCompletedAt?: string;
  businessCalendarId?: string;
  calendarVersion?: string;
  slaPolicyVersion?: string;
  slaSnapshot?: Record<string, unknown>;
  decisionDueAt?: string;
  sendDueAt?: string;
  decidedAt?: string;
  submittedAt?: string;
}

/**
 * A hosted checkout (TAS-513). `token` is the stand-in page's opaque key — on
 * the wire only inside `redirectUrl`, never in a receipt. The provider's
 * observation lands at `observeAt` (a 3-D Secure success that comes later);
 * the server settles at `settleAt`, after a `SUCCEEDED` — two steps, so a
 * success is seen before the invoice is PAID.
 */
interface StoredCheckout {
  id: string;
  tenantId: string;
  invoiceId: string;
  actorId: string;
  returnTarget: string;
  state: string;
  createdAt: string;
  expiresAt: string;
  token: string;
  observeAt?: string;
  observe?: string;
  settleAt?: string;
  settled?: boolean;
  /** `resolveCheckout` has answered for it. */
  resolved?: boolean;
}

/**
 * A company's work export (TAS-505). `scope` and `includeAttachments` are
 * never on the wire (asks A156); the outcome, its first READY and its expiry
 * are fixed by the lifecycle clock when RUNNING ends (`evaluate`) and never
 * move again — no read, retry or download extends them (D143).
 */
interface StoredExport {
  id: string;
  tenantId: string;
  actorId: string;
  /** What a TENANT_ADMIN's export holds (every project), or anyone else's (their own projects) — D168/D169. */
  scope: "COMPANY" | "PERMITTED_PROJECTS";
  includeAttachments: boolean;
  createdAt: string;
  outcome?: "READY" | "FAILED";
  readyAt?: string;
  expiresAt?: string;
  sizeBytes?: string;
}

/** A record's target (TAS-524): who or what the action was about, named as it was at the write. */
interface StoredActivityTarget {
  type: string;
  id: string;
  displayName?: string;
  email?: string;
}

/**
 * One entry of a company's log (TAS-524, api-contract-guard B8): written in
 * the same change as the action it records, and never changed after — names
 * snapshotted at write from the account store. `seq` is the mock's own order
 * (never on the wire): the keyset cursor breaks a tie of `createdAt` with it.
 */
interface StoredActivity {
  id: string;
  tenantId: string;
  seq: number;
  createdAt: string;
  actor: { userId: string; displayName?: string; email?: string; platformAdmin: boolean };
  kind: string;
  target: StoredActivityTarget;
  details?: Record<string, unknown>;
  outcome: "SUCCEEDED";
}

/**
 * A personal access token as the server keeps it for the lists (TAS-509): the
 * metadata `PersonalAccessTokenRepository` lists — legacy tokens with no
 * company and company tokens alike — and **never the secret, nor a hash of
 * it**. A revoked token is taken out (the list never shows one).
 */
interface StoredPersonalToken extends AccessToken {
  userId: string;
}

/** One app's connection in one company, or in none (TAS-509) — oauth-server's grouping (`ConnectedAppStore`). */
interface StoredConnection extends ConnectedApp {
  userId: string;
}

/**
 * A create's secret receipt (TAS-509, contracts §7): **this page's memory
 * only**, never the shared state — the secret must not reach storage. By
 * `{userId}:{key}`; `answer` is dropped once the 60 s are over, the rest kept,
 * so a late retry is told `INVALID_STATE` rather than given a second token.
 */
interface TokenReceipt {
  hash: string;
  tokenId: string;
  at: number;
  answer: { metadata: unknown; secret: string } | null;
}

/**
 * An app's connection approved for one company (TAS-544, ruling 8) — never the
 * request's `state`, only its SHA-256 digest. One per account and request:
 * a second approval of the same request, for any company, is 409
 * `INVALID_STATE`. `bodyDigest` is the company and the state digest a replay
 * of the same key must repeat — the body's two fields since TAS-556.
 */
interface StoredOAuthGrant {
  userId: string;
  stateDigest: string;
  key: string;
  bodyDigest: string;
  tenantId: string;
  grantId: string;
  claimExpiresAt: number;
}

interface ServerState {
  v: 20;
  tenants: StoredTenant[];
  memberships: StoredMembership[];
  sessions: StoredSession[];
  access: Record<string, { sessionId: string; expiresAt: number }>;
  refresh: Record<string, StoredRefresh>;
  receipts: Record<string, StoredReceipt>;
  /** Who has used their one FREE company, and on which (contracts §8): by account, never restored. */
  freeLedger: Record<string, string>;
  operations: StoredOperation[];
  creations: Record<string, StoredCreation>;
  /** Cancel receipts, `{actor}:{key}` — the answer a replay of the same key gets. */
  cancels: Record<string, { hash: string; answer: unknown }>;
  /** TAS-502. */
  invitations: StoredInvitation[];
  /**
   * The member writes' receipts — **durable**, `{actor}:{operation}:{key}`:
   * the same key with the same request (body and `If-Match`) answers what it
   * answered, with another is 409 `IDEMPOTENCY_CONFLICT`. A removal's receipt
   * names its operation, whose state is read as it is now.
   */
  memberReceipts: Record<string, { hash: string; answer: unknown; operationId?: string }>;
  /**
   * People whose project rows and assignments a suspension, removal or leave
   * cleared (contracts §8), so that a company store this page builds from the
   * seed — after a reload, or in another tab — leaves them out too.
   */
  cleared: Array<{ tenantId: string; userId: string; seq: number }>;
  /**
   * TAS-512: every project's lifetime issue counter (contracts §8): up by one
   * when a new issue is stored, never down — deleting an issue frees nothing —
   * and never derived from issue numbers. Keyed by project, with the company
   * it belongs to. A project not here has created none.
   */
  taskLifetime: Record<string, { tenantId: string; count: number }>;
  /** The `taskLifetime` hook's values already applied, by project — one value is applied once. */
  lifetimeApplied: Record<string, number>;
  /** TAS-505: every company's work exports. Absent from a record written before Export (Export bumped nothing) — read as empty when absent. */
  exports: StoredExport[];
  /**
   * TAS-505: the creates' receipts — **durable**, `{actor}:{tenantId}:{key}`:
   * the same key with the same body answers the export as it now is, with
   * another body is 409 `IDEMPOTENCY_CONFLICT`. Absent before TAS-505 — empty.
   */
  exportReceipts: Record<string, { hash: string; exportId: string }>;
  /** TAS-524: every company's log, the newest `ACTIVITY_CAP` of each kept. */
  activity: StoredActivity[];
  /** TAS-503: the accounts company invitations created, applied to the account store and every company store. */
  accounts: StoredAccount[];
  /**
   * TAS-503: the project rows acceptances granted — `seq` shared with
   * `cleared`, so a person removed and invited back is cleared and then
   * granted, in that order, in every store built from the seed.
   */
  granted: Array<{ tenantId: string; userId: string; projectId: string; role: string; seq: number }>;
  /**
   * TAS-503: the acceptances' receipts — **durable**, keyed
   * `{userId}:acceptTenantInvitation:{key}` for an existing identity and
   * `token:{digest}:acceptTenantInvitation:{key}` for a new one. `hash` is a
   * SHA-256 of the canonical body, never the body: the token and a new
   * identity's password stay out of storage.
   */
  inviteReceipts: Record<string, { hash: string; answer: unknown }>;
  /** TAS-509: every account's personal access tokens, without their secrets. */
  personalTokens: StoredPersonalToken[];
  /** TAS-509: every account's app connections, one per app and company. */
  connections: StoredConnection[];
  /** TAS-544: apps' connections approved for one company, waiting for the consent page's claim. */
  oauthGrants: StoredOAuthGrant[];
  /** TAS-513. */
  invoices: StoredInvoice[];
  /** The next invoice number's sequence. */
  invoiceSeq: number;
  checkouts: StoredCheckout[];
  /** TAS-514: the bank receipts an admin recorded, and the refunds of their money. */
  wireReceipts: StoredWireReceipt[];
  refunds: StoredRefund[];
  /** TAS-516: each settled invoice's payment fact, the periods they granted, and the disputes — none but the disputes on an owner's route. */
  paymentFacts: StoredPaymentFact[];
  periods: StoredPeriod[];
  disputes: StoredDispute[];
  /**
   * `createCheckout`'s receipts — durable, `{actor}:{tenant}:{key}`: the same
   * key with the same body answers the checkout it made, as it is now; with
   * another body, 409 `IDEMPOTENCY_CONFLICT`. The answer itself is never kept:
   * it carries the page's address.
   */
  checkoutReceipts: Record<string, { hash: string; checkoutId: string }>;
  /**
   * TAS-515: the subscription commands' receipts — durable, `{tenant}:{actor}:{key}`,
   * checked before `If-Match` (develop's SPC 68-81): the same request (operation,
   * `If-Match` and body) answers what it answered — a refused FREE change its
   * refusal (SPC 404-406) —, another is 409 `IDEMPOTENCY_CONFLICT`.
   */
  billingReceipts: Record<string, { hash: string; answer?: unknown; refusal?: { status: number; code: string; title: string } }>;
  /** TAS-531: every project's permanent deletion, in the order accepted. */
  tenantChallenges: Record<string, { tenantId: string; userId: string; targetVersion: string; code: string; expiresAt: number; sentAt: number; used: boolean; consumedKey?: string; attempts: number; rejectedKeys: string[] }>;
  projectDeletions: StoredProjectDeletion[];
}

/**
 * The stores a record may lack and read as empty — TAS-505's two: Export did
 * not bump the key, so a v9 record written before it lacks both. TAS-503's
 * three (the accounts an invitation created, the granted project rows, the
 * acceptances' receipts) arrived **with** the v9 bump, TAS-509's two (the
 * accounts' tokens and connections) with the v10 bump, and TAS-544's one (the
 * approvals of apps' connections) with the v11 bump, TAS-513's four (the
 * invoices, their number sequence, the checkouts and their receipts) with the
 * v12 bump, TAS-515's one (the subscription commands' receipts) with the
 * v13 bump, TAS-514's two (the bank receipts an admin recorded and the
 * refunds) with the v14 bump, and TAS-516's three (the payment facts, the paid
 * periods and the disputes) with the v15 bump, so every v15 record this build
 * wrote carries them: they are required (release-reviewer N1, merge train).
 * v16 (TAS-556), v17 (TAS-559) and v18 (TAS-564) add no store; v19 (TAS-531)
 * adds its one (`projectDeletions`) with the bump; v20, which joins v18 and
 * v19, adds none.
 */
type AdditiveStore = "exports" | "exportReceipts" | "tenantChallenges";

/** The record as stored: the additive stores may be absent, and read as empty. */
type StoredState = Omit<ServerState, AdditiveStore> & Partial<Pick<ServerState, AdditiveStore>>;

/**
 * Every store a v20 record must carry, by shape — all of them were in the
 * record since TAS-508's first v7 write, v8 (TAS-529) added none, v9
 * (TAS-503) added its own three with the bump, v10 (TAS-509) its own two
 * with the bump, v11 (TAS-544) its one with the bump, v12 (TAS-513) its
 * four — the invoices, their number sequence, the checkouts and the
 * checkouts' receipts — with the bump, v13 (TAS-515) its one — the
 * subscription commands' receipts — with the bump, v14 (TAS-514) its two
 * — the bank receipts and the refunds — with the bump, and v15 (TAS-516) its
 * three — the payment facts, the paid periods and the disputes — with the
 * bump, v16 (TAS-556), v17 (TAS-559) and v18 (TAS-564) none, v19 (TAS-531)
 * its one — the projects' permanent deletions — with the bump, v20 (both
 * joined) none, and v21 (TAS-592) none — its account facts (`freeConfirmed`)
 * are read with a default — so a record under the same key
 * that lacks one, or holds it in another shape, was written by another
 * branch's build (api-contract-guard, release-reviewer N1, merge train) and is
 * read as absent: reseeded. Keyed by the type, so a store added to `ServerState`
 * cannot be left out of the check. The additive stores read as empty instead.
 */
const REQUIRED_STORES: Record<Exclude<keyof ServerState, "v" | AdditiveStore>, "array" | "record" | "number"> = {
  tenants: "array",
  memberships: "array",
  sessions: "array",
  access: "record",
  refresh: "record",
  receipts: "record",
  freeLedger: "record",
  operations: "array",
  creations: "record",
  cancels: "record",
  invitations: "array",
  memberReceipts: "record",
  cleared: "array",
  taskLifetime: "record",
  lifetimeApplied: "record",
  activity: "array",
  accounts: "array",
  granted: "array",
  inviteReceipts: "record",
  personalTokens: "array",
  connections: "array",
  oauthGrants: "array",
  invoices: "array",
  invoiceSeq: "number",
  checkouts: "array",
  checkoutReceipts: "record",
  billingReceipts: "record",
  wireReceipts: "array",
  refunds: "array",
  paymentFacts: "array",
  periods: "array",
  disputes: "array",
  projectDeletions: "array",
};

const isPlainRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const hasShape = (value: unknown, shape: "array" | "record" | "number") =>
  shape === "array" ? Array.isArray(value) : shape === "record" ? isPlainRecord(value) : typeof value === "number" && Number.isFinite(value);

/** A parsed record is this version's only when it is v20 and every required store is there in its shape. */
function isStoredState(parsed: unknown): parsed is StoredState {
  if (!isPlainRecord(parsed) || parsed.v !== 20) return false;
  return Object.entries(REQUIRED_STORES).every(([store, shape]) => hasShape(parsed[store], shape));
}

/** TAS-527's record (`MOCK_ACCOUNTS_KEY`). Every secret in it is a `digest`. */
interface AccountsState {
  v: 1;
  /** Account → the digest of the password TAS-527 set. Without one, sign-in takes any password, as it always has here. */
  passwords: Record<string, string>;
  /** Account → its confirmed new address. */
  emails: Record<string, string>;
  /**
   * TAS-592: the accounts whose current address an email change confirmed —
   * their own address again, or a new one — so it is confirmed for a free
   * company whatever `freeUnconfirmed` says. Absent in a record written before.
   */
  freeConfirmed: Record<string, true>;
  /** A recovery link, by the digest of its token: single use, 15 minutes on the lifecycle clock. */
  recoveries: Record<string, { userId: string; expiresAt: number; usedAt?: number }>;
  /**
   * A confirmation challenge by its id: the code's digest, 10 minutes, five
   * attempts — and, since TAS-508, its `purpose` (api-contract-guard B5e): a
   * stored challenge without one is an email change's, as every challenge
   * before TAS-508 was. A confirm checks the purpose (another is 404), and a new
   * challenge supersedes only the open ones of its own purpose — so an email
   * code never deletes the account and a deletion code never changes the email.
   */
  challenges: Record<
    string,
    {
      userId: string;
      purpose?: ChallengePurpose;
      /** The address an email change's code confirms; none on a deletion's. */
      newEmail?: string;
      code: string;
      expiresAt: number;
      attempts: number;
      closedAt?: number;
      exhausted?: boolean;
      /**
       * TAS-559: when the current code went out, on the lifecycle clock — the
       * resend's 60 s and a deletion challenge's — and, for an email change,
       * how many resends it has had and the digests of every code it has
       * carried (a new one is never an old one). Absent on a challenge written
       * before: no wait, no resend yet.
       */
      sentAt?: number;
      revision?: number;
      codes?: string[];
      /** A deletion's channel (TAS-559); absent — EMAIL. */
      channel?: "EMAIL" | "TELEGRAM";
    }
  >;
  /**
   * The account routes' receipts, `{operation}:{actor}:{key}`: the body's
   * digest and the answer a replay gets — or, for the email change's command
   * phase (TAS-559), the refusal it got.
   */
  receipts: Record<string, { hash: string; answer: unknown; refusal?: StoredRefusal; at: number }>;
  /**
   * TAS-508: the accounts deleted, with when — tombstoned in every store of
   * every tab on its next operation (`syncAccounts`). Absent in a record
   * written before TAS-508.
   */
  deleted: Record<string, number>;
  /**
   * TAS-559 (guard 3.8d), the deletion's receipts, 24 hours each, keyed by
   * what the server keys them by: a refused attempt by its `Idempotency-Key`
   * (with the bearer's and the request's digests), the operation a challenge
   * made by the challenge (with the same two digests and its 202), and the
   * keys bound to an operation. Absent in a record written before.
   */
  deletionAttempts: Record<string, { credential: string; request: string; refusal: StoredRefusal; at: number }>;
  deletionOperations: Record<string, { operationId: string; credential: string; request: string; answer: unknown; at: number }>;
  deletionKeys: Record<string, { operationId: string; at: number }>;
  /**
   * TAS-510 (develop `13e240d2`, `AdminMfaStore`; api-contract-guard §6): a
   * GLOBAL_ADMIN's sign-in challenges by id — the account, the address the
   * codes went to, the current code's digest and every earlier one's, ten
   * minutes from issue on the lifecycle clock (never extended), the failed
   * attempts (five), the resends (three, 60 s apart) and when the last code
   * went out, and when it was verified. TAS-592 (develop `38459ba2`): the
   * verify keys a wrong code was refused under (`rejectedKeys`, a replay of
   * one is the same refusal and spends nothing) and the key that verified it
   * (`verifiedKey`, whose replay is 409 `MFA_ALREADY_VERIFIED`). Absent in a
   * record written before.
   */
  adminChallenges: Record<
    string,
    {
      userId: string;
      email: string;
      code: string;
      codes: string[];
      issuedAt: number;
      expiresAt: number;
      sentAt: number;
      attempts: number;
      resends: number;
      verifiedAt?: number;
      rejectedKeys?: string[];
      verifiedKey?: string;
    }
  >;
  /**
   * TAS-510: the keys two routes saw, `{start|resend}:{key}` → the
   * challenge: a start's key is the challenge's attempt id; a resend's, once
   * accepted, the challenge as it is. A verify's are the challenge's own
   * since TAS-592 (`rejectedKeys`, `verifiedKey`). Absent in a record written
   * before.
   */
  adminMfaKeys: Record<string, { challengeId: string; at: number }>;
}

/** A refusal kept by a receipt (TAS-559): enough to answer it again, with a request id of its own. */
interface StoredRefusal {
  status: number;
  code: string;
  title: string;
  violations?: FieldViolation[];
  retryAfterSeconds: number | null;
  details?: Record<string, string>;
}

type ChallengePurpose = "CHANGE_EMAIL" | "DELETE_ACCOUNT";

/** A stored challenge's purpose: one written before TAS-508 carries none and was an email change's (B5e). */
const purposeOf = (challenge: { purpose?: ChallengePurpose }): ChallengePurpose => challenge.purpose ?? "CHANGE_EMAIL";

/** What a deletion answers `Operation.type` with — `DELETE_ACCOUNT` at develop `270ac16d` (TAS-559 guard 3.8e). */
const DELETE_ACCOUNT_OPERATION_TYPE = "DELETE_ACCOUNT";

/** A recovery link's lifetime (contracts.md: 15 minutes, configurable 5–30). */
const RECOVERY_TTL_MS = 15 * 60_000;
/** An email-change code's lifetime and attempts (contracts.md: 10 minutes, 5 attempts). */
const CHALLENGE_TTL_MS = 10 * 60_000;
const CHALLENGE_ATTEMPTS = 5;
/** The blueprint's bound on each id sample of `DeletionPrerequisites` (TAS-508). */
const DELETION_SAMPLE = 1000;
/** TAS-559: an email change's code may be sent again three times, each 60 s after the last; a deletion challenge 60 s after the last. */
const EMAIL_RESENDS = 3;
const RESEND_WAIT_MS = 60_000;
/** TAS-559: how recent a provider sign-in stands in for the password of an account with none (`reauth`). */
const SOCIAL_REAUTH_MS = 300_000;
/** The email change's routes, whose refusals carry their code as the title (TAS-559 guard 4.2). */
const EMAIL_CHANGE_OPERATIONS: ReadonlySet<string> = new Set([
  "requestAccountEmailChange",
  "resendAccountEmailChange",
  "confirmAccountEmailChange",
]);

/**
 * `ownedTenants[].resolutions` by lifecycle (migration 0021 at develop
 * `55021b13`, TAS-562 BLK-8): a `DELETING` company waits for its deletion; one
 * still `PROVISIONING` has none; an `AWAITING_PAYMENT` or `AUTO_CLOSED` one has
 * its creation cancelled only when it is a paid creation with no first payment
 * yet (`creation_kind = 'PAID'`), else none; any other is transferred or
 * deleted. Here every company in those two lifecycles is exactly that — a free
 * creation goes `PROVISIONING`, and a first payment opens a paid one — so they
 * all answer `CANCEL_CREATION`.
 */
function deletionResolutions(lifecycle: string): string[] {
  if (lifecycle === "DELETING") return ["WAIT_FOR_DELETION"];
  if (lifecycle === "PROVISIONING") return [];
  if (lifecycle === "AWAITING_PAYMENT" || lifecycle === "AUTO_CLOSED") return ["CANCEL_CREATION"];
  return ["TRANSFER", "DELETE"];
}

/**
 * The address an email change or a deletion code goes to, trimmed and
 * lowercased, or `null` for one the gateway refuses (`EmailChangeStore.email`):
 * at most 320 characters, `[^\s@]+@[^\s@]+\.[^\s@]+` whole.
 */
function normalizedEmail(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 320) return null;
  const email = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** The account routes' mask (TAS-559): the first character, `***`, then the domain — `a***@example.com`. */
function accountMask(email: string): string {
  const at = email.indexOf("@");
  return at > 0 ? `${email.slice(0, 1)}***${email.slice(at)}` : "***";
}
/** What the 202 says every time, for every address (no account enumeration). */
const RECOVERY_RETRY_AFTER_S = 60;
const MAILBOX_LIMIT = 50;

/**
 * A one-way digest, for the secrets this mock keeps (`MOCK_ACCOUNTS_KEY`):
 * two passes of cyrb53 with different seeds. Not cryptography — a mock's
 * stand-in for a server's hash, so the browser's storage never holds what was
 * typed.
 */
function digest(value: string): string {
  const pass = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let index = 0; index < value.length; index += 1) {
      const char = value.charCodeAt(index);
      h1 = Math.imul(h1 ^ char, 2654435761);
      h2 = Math.imul(h2 ^ char, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
  };
  return `${pass(1)}${pass(2)}`;
}

/** 32 random bytes, base64url without padding — the blueprint's recovery token. */
function recoveryToken(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** Eight random digits. */
function confirmationCode(): string {
  const [value] = globalThis.crypto.getRandomValues(new Uint32Array(1));
  return String(value % 100_000_000).padStart(8, "0");
}

/**
 * An address as MFA's challenge masks one (`startWebSession`): the first
 * character, then the domain — `maskedDestination`'s rule: «k•••@example.com».
 */
const maskEmail = (email: string) => email.replace(/^(.).*(@.*)$/, "$1•••$2");

/**
 * An address as an invitation's preview masks it (develop `13e240d2`,
 * `TenantInvitationAcceptanceService.mask`; TAS-564 B8): the first code point,
 * ASCII `***`, then everything from the last `@` — «k***@example.com».
 */
const maskInvitationEmail = (email: string) => {
  const first = [...email][0] ?? "";
  return `${first}***${email.slice(email.lastIndexOf("@"))}`;
};

/** The length the blueprint's `minLength` / `maxLength` count: code points. */
const codePoints = (value: string) => [...value].length;

/**
 * A refusal as the blueprint's gateway answers one: an HTTP status and a
 * `Problem` — `code`, `title` as the message, `requestId`, `reasons`. Read by
 * the same duck-typed helpers as `ApiError` (`apiErrorFacts`, `refusalCode`,
 * `refusalReasons`), so the session layer cannot tell the two apart — which is
 * the point. `details` is always `null`: a Problem has none.
 */
export class MockProblemError extends Error {
  /** A Problem's `details`: `null` but for the few refusals that carry one (TAS-544's `disabledFlags`). */
  readonly details: ErrorDetails | null;
  readonly requestId: string;

  constructor(
    readonly status: number,
    readonly code: string,
    title: string,
    readonly reasons: readonly string[] = [],
    /** The wait a 429 names — `Retry-After` on the wire (api-contract-guard N1). */
    readonly retryAfterSeconds: number | null = null,
    violations: readonly FieldViolation[] = [],
    details: ErrorDetails | null = null,
  ) {
    super(title);
    this.name = "MockProblemError";
    this.details = details;
    this.requestId = uuid();
    // Only on a refusal that names fields (TAS-502): a Problem without
    // `violations` carries none, as TAS-501's refusals are pinned to.
    if (violations.length > 0) this.violations = violations;
  }

  /** `Problem.violations`, the fields a `VALIDATION_FAILED` names (TAS-502); absent when it names none. */
  readonly violations?: readonly FieldViolation[];
}

const problem = (status: number, code: string, title: string, reasons: readonly string[] = [], retryAfterSeconds: number | null = null) =>
  new MockProblemError(status, code, title, reasons, retryAfterSeconds);

const invalid = (title: string, violations: readonly FieldViolation[]) =>
  new MockProblemError(400, "VALIDATION_FAILED", title, [], null, violations);

/**
 * A refusal of the account routes at develop `270ac16d` (TAS-559): the code as
 * its title, as the gateway's top-level message is (guard 4.2).
 */
const accountRefusal = (status: number, code: string, retryAfterSeconds: number | null = null) =>
  new MockProblemError(
    status,
    code,
    code,
    [],
    retryAfterSeconds,
    [],
    // A 429 names its wait twice, as the gateway does: `Retry-After` and `details.retryAfterSeconds`.
    retryAfterSeconds === null ? null : { retryAfterSeconds: String(retryAfterSeconds) },
  );

/**
 * TAS-592 (develop `38459ba2`, `AdminMfaStore.invalid`): 401
 * `INVALID_MFA_CHALLENGE` naming why in `details.reason` — and, for a wrong
 * code, the attempts left as a string.
 */
const challengeRefusal = (reason: "CODE_MISMATCH" | "ATTEMPTS_EXHAUSTED" | "EXPIRED" | "CONSUMED" | "STALE", attemptsRemaining?: number) =>
  new MockProblemError(401, "INVALID_MFA_CHALLENGE", "INVALID_MFA_CHALLENGE", [], null, [], {
    code: "INVALID_MFA_CHALLENGE",
    reason,
    ...(attemptsRemaining === undefined ? {} : { attemptsRemaining: String(attemptsRemaining) }),
  });

/** A 429 `MFA_RETRY_LATER` naming its wait (`Retry-After` and `details.retryAfterSeconds`, a string), or `RESEND_LIMIT` with none. */
const mfaRetryLater = (seconds: number | "RESEND_LIMIT") =>
  seconds === "RESEND_LIMIT"
    ? new MockProblemError(429, "MFA_RETRY_LATER", "MFA_RETRY_LATER", [], null, [], { code: "MFA_RETRY_LATER", reason: "RESEND_LIMIT" })
    : new MockProblemError(429, "MFA_RETRY_LATER", "MFA_RETRY_LATER", [], seconds, [], {
        code: "MFA_RETRY_LATER",
        retryAfterSeconds: String(seconds),
      });

/**
 * The gateway's words for a violation's code at develop `55021b13`
 * (`GatewayErrorHandler`, TAS-562): the four it names, and `INVALID_VALUE` —
 * «Invalid value» — for anything else.
 */
const VIOLATION_MESSAGES: Readonly<Record<string, string>> = {
  REQUIRED: "This field is required",
  FORMAT: "Invalid format",
  MISMATCH: "The value does not match",
  REAUTH_REQUIRED: "Sign in again to continue",
};

/**
 * The gateway's 400 on one field (guard 2.5d; TAS-562 at develop `55021b13`):
 * exactly one violation, its code `REQUIRED`, `FORMAT`, `MISMATCH` or
 * `REAUTH_REQUIRED` with the gateway's English words for it, or
 * `INVALID_VALUE` «Invalid value» for any other.
 */
const accountViolation = (field: string, violation = "INVALID_VALUE") => {
  const code = Object.hasOwn(VIOLATION_MESSAGES, violation) ? violation : "INVALID_VALUE";
  const message = code === "INVALID_VALUE" ? "Invalid value" : VIOLATION_MESSAGES[code];
  return new MockProblemError(400, "VALIDATION_FAILED", "VALIDATION_FAILED", [], null, [{ field, code, message }]);
};

/**
 * The gateway's strict body for `POST /tenants/{t}/invitations` at develop
 * `13e240d2` (`TenantManagementController.createInvitation`,
 * `TenantRestInput`), checked before tenant-service sees the request — its
 * refusal as `accountViolation` (one field, no reasons), or `null` for a body
 * it passes on. In its order: a field missing is `REQUIRED`; `role` blank
 * `REQUIRED`, else anything but MEMBER or TENANT_ADMIN `FORMAT`;
 * `projectGrants` not a list or over 100 `FORMAT`; for each grant, not an
 * object of two fields `FORMAT` on `projectGrants`, its `projectId` blank
 * `REQUIRED`, else not a canonical UUID `FORMAT` (on `projectId`), its `role`
 * blank `REQUIRED` (on `role`), else anything but ADMIN, MEMBER or VIEWER
 * `FORMAT` on `projectGrants.role`; then `email` blank `REQUIRED`, over 254
 * `FORMAT`. What passes is checked by the service (`INVITATION_INPUT`).
 */
function invitationBodyViolation(input: unknown): MockProblemError | null {
  const body = isPlainRecord(input) ? input : {};
  const missing = ["email", "role", "projectGrants"].find((field) => !Object.hasOwn(body, field));
  if (missing !== undefined) return accountViolation(missing, "REQUIRED");
  // `TenantRestInput.text`: absent, null or blank is REQUIRED; not a string, or longer than `max`, FORMAT.
  const text = (owner: Record<string, unknown>, field: string, max: number) => {
    const value = owner[field];
    if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) return accountViolation(field, "REQUIRED");
    return typeof value !== "string" || value.length > max ? accountViolation(field, "FORMAT") : null;
  };
  const role = text(body, "role", 32) ?? (isKnownMembershipRole(body.role) ? null : accountViolation("role", "FORMAT"));
  if (role !== null) return role;
  const grants = body.projectGrants;
  if (!Array.isArray(grants) || grants.length > 100) return accountViolation("projectGrants", "FORMAT");
  for (const grant of grants as unknown[]) {
    if (!isPlainRecord(grant) || Object.keys(grant).length !== 2) return accountViolation("projectGrants", "FORMAT");
    const project = text(grant, "projectId", 36) ?? (UUID_PATTERN.test(grant.projectId as string) ? null : accountViolation("projectId", "FORMAT"));
    if (project !== null) return project;
    const grantRole = text(grant, "role", 32) ?? (isKnownProjectGrantRole(grant.role) ? null : accountViolation("projectGrants.role", "FORMAT"));
    if (grantRole !== null) return grantRole;
  }
  return text(body, "email", 254);
}

/** A deletion command's 503 (develop `55021b13`, `AccountDeletionStore`): `details.outcome` says whether anything was done. */
const deletionUnavailable = (code: "POLICY_NOT_CONFIGURED" | "DEPENDENCY_UNAVAILABLE") =>
  new MockProblemError(503, code, code, [], null, [], { code, outcome: code === "POLICY_NOT_CONFIGURED" ? "NOT_APPLIED" : "UNKNOWN" });

/** The fourth resend of an email change (develop `55021b13`): 429 with `details.reason` `RESEND_LIMIT`, no wait, nothing in `reasons`. */
const resendLimit = () =>
  new MockProblemError(429, "RATE_LIMITED", "RATE_LIMITED", [], null, [], { code: "RATE_LIMITED", reason: "RESEND_LIMIT" });

const toStoredRefusal = (error: MockProblemError): StoredRefusal => ({
  status: error.status,
  code: error.code,
  title: error.message,
  ...(error.violations !== undefined ? { violations: [...error.violations] } : {}),
  retryAfterSeconds: error.retryAfterSeconds,
  ...(error.details !== null ? { details: { ...error.details } } : {}),
});

const storedRefusal = (refusal: StoredRefusal) =>
  new MockProblemError(
    refusal.status,
    refusal.code,
    refusal.title,
    [],
    refusal.retryAfterSeconds,
    refusal.violations ?? [],
    refusal.details ?? null,
  );

const uuid = () =>
  globalThis.crypto?.randomUUID?.() ??
  "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** An `Idempotency-Key` develop accepts for a creation: a canonical, lowercase UUID (`TenantRegistryService.java:81`). */
const CANONICAL_KEY = UUID_PATTERN;

/**
 * What a new issue's `Idempotency-Key` is bound to (TAS-528, H1): the project
 * and every field the body carries — `null` and absent alike, as the REST leg
 * omits both — in one order, whatever order the caller built them in.
 */
function issueCreateHash(projectId: string, input: unknown): string {
  const body = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const sent = Object.keys(body)
    .filter((name) => body[name] !== undefined && body[name] !== null)
    .sort()
    .map((name) => [name, body[name]]);
  return JSON.stringify([projectId, sent]);
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const FAMILY_LIFETIME_MS = 7 * DAY;
const SECRET_RECEIPT_MS = 60_000;
/** How long an approved connection waits for the consent page's claim (TAS-544; the service's 10 minutes). */
const CONSENT_CLAIM_WINDOW_MS = 10 * MINUTE;
const DEFAULT_ACCESS_TTL_S = 900;
/** The window a paid creation has for its first payment — develop's default (the blueprint allows 1–90 days). */
const CREATION_WINDOW_MS = 30 * DAY;
const DEFAULT_PROVISIONING_STEP_MS = 1200;
const TERMINAL_OPERATION_STATES: ReadonlySet<string> = new Set(["SUCCEEDED", "FAILED", "MANUAL_REVIEW"]);
/** An invitation's lifetime (contracts §8: 7 days by default, configurable 1–30). */
const INVITATION_TTL_MS = 7 * DAY;
/** The operation type of a removal (TAS-502) — the screens never key on it. */
const REMOVE_OPERATION_TYPE = "removeTenantMember";
/** A project's permanent deletion (TAS-531): the type develop sends. Its operations move by their own rule (`advanceProjectDeletion`). */
const PROJECT_DELETE_TYPE = "PROJECT_DELETE";
/** TAS-531, the mock's own pace: an accepted deletion ends on its operation's second read, or 15 s on the lifecycle clock. */
const DEFAULT_PROJECT_DELETION_STEPS = 2;
const DEFAULT_PROJECT_DELETION_STEP_MS = 15_000;
/** The restrictions develop's RECOVERY profile refuses a project deletion under for everyone (`CapabilityEvaluator.java:464-469`). */
const PROJECT_DELETE_REFUSED: readonly string[] = ["PLATFORM_BLOCK", "OWNER_PAUSE", "PAYMENT_DISPUTE", "PENDING_FIRST_PAYMENT"];
/** …and for a project admin who is not a company admin as well (`CapabilityEvaluator.java:360-363`). */
const PROJECT_DELETE_ADMINS_ONLY: readonly string[] = ["PAYMENT_EXPIRED", "OVER_QUOTA"];
/** `If-Match`'s largest version (develop: an int). */
const MAX_PROJECT_VERSION = 2_147_483_647n;
const LEAVE_OPERATION_TYPE = "leaveTenant";
/** The restrictions the RECOVERY policy allows remove and revoke under (access-matrix.json; api-contract-guard §2). */
const RECOVERY_ALLOWED: ReadonlySet<string> = new Set(["PAYMENT_EXPIRED", "OVER_QUOTA"]);
/**
 * The restrictions that close a company to new members (develop `38459ba2`,
 * `blockedReasons`: the INVITE_ACCEPT profile) — a financial READ_ONLY and
 * anything else accept. Named sorted, as the service sorts them.
 */
const INVITE_ACCEPT_CLOSING: ReadonlySet<string> = new Set(["OWNER_PAUSE", "PAYMENT_DISPUTE", "PENDING_FIRST_PAYMENT", "PLATFORM_BLOCK"]);
/** The restrictions that stop a revoke (develop `38459ba2`: `invitation.revoke`'s RECOVERY profile). */
const INVITE_REVOKE_CLOSING: readonly string[] = ["PLATFORM_BLOCK", "OWNER_PAUSE", "PAYMENT_DISPUTE", "PENDING_FIRST_PAYMENT"];

/**
 * tenant-service's restriction refusal (develop `38459ba2`, `TenantCommandGuard.require`,
 * `TenantInvitations.restricted`): 403 `READ_ONLY`, every reason in `reasons`, the first in `details.reason`.
 */
const readOnlyRefusal = (codes: readonly string[], title = "Invitation restricted") =>
  new MockProblemError(403, "READ_ONLY", title, codes, null, [], { code: "READ_ONLY", reason: codes[0] ?? "", reasons: codes.join(",") });

/** tenant-service's `failure(status, code, reason)`: the code, and the reason in `reasons` and `details.reason`. */
const reasonedProblem = (status: number, code: string, title: string, reason: string, extra: Record<string, string> = {}, violations: readonly FieldViolation[] = []) =>
  new MockProblemError(status, code, title, [reason], null, violations, { code, reason, ...extra });

/** The gateway's one violation for a `field` the service named (`GatewayErrorHandler`): its code, and its fixed message. */
const serviceViolation = (field: string, code: "FORMAT" | "INVALID_VALUE"): FieldViolation => ({
  field,
  code,
  message: code === "FORMAT" ? "Invalid format" : "Invalid value",
});
/** auth-service's `PasswordValidator` messages (`passwordPolicyRefusal`) and the reason each is sent with at develop `38459ba2`. */
const PASSWORD_POLICY_REASONS: Readonly<Record<string, string>> = {
  "Password is required": "PASSWORD_REQUIRED",
  "Password must be at least 8 characters and not exceed 128 characters": "PASSWORD_LENGTH",
  "Password exceeds the BCrypt limit of 72 UTF-8 bytes": "PASSWORD_UTF8_LIMIT",
  "Password must have at least 1 upper character": "PASSWORD_UPPER_REQUIRED",
  "Password must have at least 1 digit character": "PASSWORD_DIGIT_REQUIRED",
  "Password must have at least 1 special character": "PASSWORD_SPECIAL_REQUIRED",
};
/** The resend's cooldown from the later of the last resend and the issue (develop `13e240d2`, `TenantInvitations`). */
const INVITATION_RESEND_COOLDOWN_MS = 60_000;
/** A new link's token: 32 random bytes as unpadded base64url, 43 characters (auth-service's shape). */
function randomToken(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** One limit of a plan of this mock's catalogue, a decimal string — `null` for an unlimited one or a kind it does not name. */
const planLimitOf = (planId: string, kind: string, plans: readonly MockPlan[] = MOCK_PLANS): string | null => {
  const limit = plans.find((plan) => plan.id === planId)?.limits.find((item) => item.kind === kind);
  return limit && !limit.unlimited && limit.limit ? limit.limit : null;
};
/** The SEAT limit of a plan of this mock's catalogue, a decimal string — `null` for unlimited. */
const seatLimitOf = (planId: string): string | null => planLimitOf(planId, "SEAT");
/** The quota kinds a plan change re-checks, in the snapshot's order then the entitlement's. */
const BREACH_KINDS: readonly string[] = ["SEAT", "PROJECT", "STORAGE_BYTES", "TASK_LIFETIME"];

/** How long a paid period the mock starts on a confirmed first payment lasts — its own choice (TAS-504). */
const PAID_PERIOD_MS = 30 * DAY;
/** TAS-515, the mock's own choices: an AFTER_PAYMENT invoice is due a week after the change; the RENEWAL window opens a week before the end, with actual issue time recorded. */
const PLAN_CHANGE_DUE_MS = 7 * DAY;
const RENEWAL_LEAD_MS = 7 * DAY;
/** The restrictions the AUTOPAY profile refuses `setAutopayConsent` under (`CapabilityEvaluator.java:456-462`, A68). */
const AUTOPAY_DENIED: readonly string[] = ["OWNER_PAUSE", "PLATFORM_BLOCK", "PAYMENT_DISPUTE", "PENDING_FIRST_PAYMENT"];

/** TAS-513, the mock's own choices: a checkout's life, the settlement's delay, and a late 3-D Secure success. */
const CHECKOUT_TTL_MS = 30 * MINUTE;
const DEFAULT_SETTLEMENT_DELAY_MS = 2500;
const LATE_SUCCESS_MS = 20_000;
/** The checkouts the server's unique index counts as active for their invoice (`payment_attempts_invoice_active_uniq`). */
const ACTIVE_CHECKOUT_STATES: ReadonlySet<string> = new Set(["CREATED", "PENDING", "UNKNOWN", "SUCCEEDED"]);
const OPEN_CHECKOUT_STATES: ReadonlySet<string> = new Set(["CREATED", "PENDING"]);
/** TAS-514: the capabilities' `WIRE_RECONCILIATION_TARGET_SECONDS` — develop's default (`0003-platform-flags.sql`). */
const DEFAULT_RECONCILIATION_TARGET_S = 86_400;
/** The invoice states a wire payment may still arrive for. */
const PAYABLE_BY_WIRE: ReadonlySet<string> = new Set(["OPEN", "PARTIALLY_PAID"]);
/** The states the `refundProgress` hook may move a refund to. */
const REFUND_PROGRESS: ReadonlySet<string> = new Set(["APPROVED", "SUBMITTING", "UNKNOWN", "CONFIRMED", "FAILED", "REJECTED"]);
/** L07's chain, the only moves `refundState` makes (TAS-516, guard Q3). */
const REFUND_STATE_MOVES: Readonly<Record<string, readonly string[]>> = {
  REQUESTED: ["APPROVED", "REJECTED"],
  APPROVED: ["SUBMITTING"],
  SUBMITTING: ["CONFIRMED", "UNKNOWN", "FAILED"],
  UNKNOWN: ["CONFIRMED", "FAILED"],
};
/** The states a WIRE refund reaches only after its evidence is complete (guard §4, F4). */
const WIRE_AFTER_EVIDENCE: ReadonlySet<string> = new Set(["APPROVED", "SUBMITTING", "UNKNOWN", "CONFIRMED"]);
/** The reasons a SUBSCRIPTION_FULL carries (`RefundRequest`, guard §1); «changed my mind» is not one. */
const SUBSCRIPTION_REFUND_REASONS: ReadonlySet<string> = new Set(["BILLING_ERROR", "SERVICE_FAILURE", "MANDATORY"]);
/** The refund states that stop another full refund of the same payment: active ones, and one already done. */
const FULL_REFUND_BLOCKERS: ReadonlySet<string> = new Set(["REQUESTED", "APPROVED", "SUBMITTING", "UNKNOWN", "CONFIRMED"]);
const OPEN_DISPUTE_STATES: ReadonlySet<string> = new Set(["OPEN", "NEEDS_REVIEW"]);
/** `DisputeOutcome` and the terminal state each one makes. */
const DISPUTE_OUTCOME_STATE: Readonly<Record<string, string>> = {
  WON: "WON",
  WITHDRAWN_CONFIRMED: "WITHDRAWN",
  LOST_FULL_REFUND: "LOST",
  LOST_PARTIAL_COVERAGE_REVOKED: "LOST",
};

const money = (amountMinor: string, currency = "EUR", exponent = 2): StoredMoney => ({ amountMinor, currency, exponent });
const zeroOf = (total: StoredMoney): StoredMoney => ({ ...total, amountMinor: "0" });
const planPrice = (planVersionId: string, plans: readonly MockPlan[] = MOCK_PLANS): StoredMoney => {
  const price = plans.find((plan) => plan.id === planVersionId)?.price;
  return price ? { ...price } : money("0");
};
const invoiceNumber = (seq: number) => `TSK-2026-${String(seq).padStart(5, "0")}`;

/** The outcomes the stand-in payment page offers (art-director B12). */
export type MockCheckoutOutcome = "succeeds" | "fails" | "cancel" | "unknown" | "succeedsLater";

/** What the stand-in payment page draws of its checkout — no address, no key. */
export interface MockCheckoutPage {
  checkoutId: string;
  company: string | null;
  invoiceNumber: string | null;
  amount: StoredMoney | null;
  /** Whether it still takes an outcome: CREATED or PENDING, and not expired. */
  open: boolean;
}

/**
 * A minimal valid PDF of an invoice's stored snapshot (TAS-514, invented): one
 * page of Helvetica in WinAnsi — so «—» and «€» are one byte each and every
 * offset in the cross-reference table is exact — marked as no tax document.
 */
function mockInvoicePdf(invoice: StoredInvoice): Uint8Array {
  const amount = (value: StoredMoney) => {
    const digits = value.amountMinor.padStart(value.exponent + 1, "0");
    const whole = digits.slice(0, digits.length - value.exponent);
    return `${value.currency} ${value.exponent > 0 ? `${whole}.${digits.slice(digits.length - value.exponent)}` : whole}`;
  };
  const lines = [
    "MOCK — not a tax document",
    `Invoice ${invoice.number}`,
    `Issued ${invoice.issuedAt}`,
    `Due ${invoice.dueAt}`,
    `Billed to ${invoice.buyer.name}`,
    `From ${invoice.seller.legalName}`,
    ...invoice.lines.map((line) => `${line.description} x${line.quantity}: ${amount(line.total)}`),
    `Total ${amount(invoice.total)}`,
    ...(invoice.wireInstructions ? [`Reference ${invoice.wireInstructions.reference}`] : []),
  ];
  const WIN_ANSI: Readonly<Record<string, number>> = { "€": 0x80, "—": 0x97, "–": 0x96, "’": 0x92 };
  // One character, one byte: anything WinAnsi has no byte for (an emoji in a company's name) is «?».
  const single = (text: string) => Array.from(text, (char) => (WIN_ANSI[char] !== undefined || (char.length === 1 && char.charCodeAt(0) < 0x100) ? char : "?")).join("");
  const escape = (text: string) => single(text).replace(/[\\()]/g, (char) => `\\${char}`);
  const content = `BT /F1 12 Tf 56 780 Td 18 TL ${lines.map((line) => `(${escape(line)}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(body, (char) => WIN_ANSI[char] ?? char.charCodeAt(0));
}

/** TAS-505: how long an export is QUEUED, and RUNNING after that (the `exportStepMs` hook's default). */
const DEFAULT_EXPORT_STEP_MS = 1200;
/** TAS-505: a READY export's lifetime from its first READY (D143's default 24 h; the `exportTtlMs` hook's default). */
const DEFAULT_EXPORT_TTL_MS = DAY;
/** The one archive format the blueprint has (`ExportRequest.format`). */
const EXPORT_FORMAT = "JSON_ZIP";

/* ------------------------------------------------- the export's archive (TAS-505) */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 (IEEE 802.3), as a zip entry carries it. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * A zip of `files`, each **stored** (no compression), UTF-8 names, the DOS
 * time `at` in UTC — the smallest archive every unzip opens. Deterministic: the
 * same files and instant give the same bytes, so a READY export's `sizeBytes`
 * is its content's length on every download.
 */
export function storedZip(files: ReadonlyArray<{ name: string; data: Uint8Array }>, at: Date): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const time = (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | Math.floor(at.getUTCSeconds() / 2);
  const date = ((Math.max(at.getUTCFullYear(), 1980) - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate();
  const entries = files.map((file) => ({ name: encoder.encode(file.name), data: file.data, crc: crc32(file.data) }));
  const localSize = entries.reduce((sum, entry) => sum + 30 + entry.name.length + entry.data.length, 0);
  const centralSize = entries.reduce((sum, entry) => sum + 46 + entry.name.length, 0);
  const bytes = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  const offsets: number[] = [];
  for (const entry of entries) {
    offsets.push(offset);
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 0x0800, true);
    view.setUint16(offset + 8, 0, true);
    view.setUint16(offset + 10, time, true);
    view.setUint16(offset + 12, date, true);
    view.setUint32(offset + 14, entry.crc, true);
    view.setUint32(offset + 18, entry.data.length, true);
    view.setUint32(offset + 22, entry.data.length, true);
    view.setUint16(offset + 26, entry.name.length, true);
    view.setUint16(offset + 28, 0, true);
    bytes.set(entry.name, offset + 30);
    bytes.set(entry.data, offset + 30 + entry.name.length);
    offset += 30 + entry.name.length + entry.data.length;
  }
  const centralStart = offset;
  entries.forEach((entry, index) => {
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 20, true);
    view.setUint16(offset + 8, 0x0800, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, time, true);
    view.setUint16(offset + 14, date, true);
    view.setUint32(offset + 16, entry.crc, true);
    view.setUint32(offset + 20, entry.data.length, true);
    view.setUint32(offset + 24, entry.data.length, true);
    view.setUint16(offset + 28, entry.name.length, true);
    // Extra field, comment, disk, internal and external attributes: none.
    view.setUint32(offset + 42, offsets[index], true);
    bytes.set(entry.name, offset + 46);
    offset += 46 + entry.name.length;
  });
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 8, entries.length, true);
  view.setUint16(offset + 10, entries.length, true);
  view.setUint32(offset + 12, offset - centralStart, true);
  view.setUint32(offset + 16, centralStart, true);
  return bytes;
}

/**
 * The mock's archive of an export: one `manifest.json`, saying what it is.
 * The mock does not gather the company's projects — the content is the
 * backend's (TAS-372); what the client is tested on is that a real zip
 * arrives, whole, and is saved.
 */
function exportArchive(item: { id: string; tenantId: string; createdAt: string; includeAttachments: boolean }): Uint8Array<ArrayBuffer> {
  const manifest = {
    format: EXPORT_FORMAT,
    exportId: item.id,
    tenantId: item.tenantId,
    createdAt: item.createdAt,
    includeAttachments: item.includeAttachments,
    note: "A mock archive: the work export is not on the gateway yet (TAS-372).",
  };
  const data = new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`);
  return storedZip([{ name: "manifest.json", data }], new Date(item.createdAt));
}

/** How many records of a company's log the mock keeps — the newest (TAS-524, B8). */
export const ACTIVITY_CAP = 500;
/** A `actorUserId` the activity route accepts: a UUID, either case. */
const ACTOR_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Newest first: `createdAt` descending, then the mock's sequence descending. */
const newestFirst = (a: StoredActivity, b: StoredActivity) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.seq - a.seq;

/** Sets or lifts one restriction, kept in `RESTRICTION_ORDER`; a change moves the company's version. */
function setRestriction(tenant: StoredTenant, code: string, on: boolean): boolean {
  if (tenant.restrictions.includes(code) === on) return false;
  tenant.restrictions = orderedRestrictions(on ? [...tenant.restrictions, code] : tenant.restrictions.filter((item) => item !== code));
  tenant.version = nextVersion(tenant.version);
  return true;
}

/** An invoice paid in full (TAS-513): everything allocated in one allocation, nothing left or matched aside, a new version. */
function markPaid(invoice: StoredInvoice): void {
  invoice.state = "PAID";
  invoice.allocated = { ...invoice.total };
  invoice.remaining = zeroOf(invoice.total);
  invoice.matchedUnallocated = zeroOf(invoice.total);
  invoice.version += 1;
}

/** A settled invoice's payment fact (TAS-516): one per invoice, the whole allocation — however many receipts made it up (A89). */
function recordPayment(state: ServerState, invoice: StoredInvoice): void {
  if (state.paymentFacts.some((fact) => fact.invoiceId === invoice.id)) return;
  state.paymentFacts.push({ paymentId: uuid(), tenantId: invoice.tenantId, invoiceId: invoice.id, method: invoice.paymentMethod, amount: { ...invoice.total } });
}

/** The period a payment granted (TAS-516): the last `PAID_PERIOD_MS` up to the paid-through it set, as every period this mock starts. */
function grantPeriod(state: ServerState, tenant: StoredTenant, invoiceId: string): void {
  const end = tenant.subscription.paidThrough;
  const fact = state.paymentFacts.find((item) => item.invoiceId === invoiceId);
  if (end === undefined || fact === undefined) return;
  state.periods.push({
    id: uuid(),
    tenantId: tenant.id,
    invoiceId,
    paymentId: fact.paymentId,
    startsAt: new Date(Date.parse(end) - PAID_PERIOD_MS).toISOString(),
    endsAt: end,
    state: "GRANTED",
  });
}

/**
 * An invoice has expired (G2, L06.4–5): the money matched to it on time is set
 * to go back, on its receipts — so a return follows the receipt, and only a
 * timely payment reaching the total can still settle with it, while no return
 * has started.
 */
function markReturnRequired(state: ServerState, invoiceId: string): void {
  for (const receipt of state.wireReceipts) {
    if (receipt.invoiceId === invoiceId && receipt.outcome === "MATCHED") receipt.outcome = "RETURN_REQUIRED";
  }
}

/* --------------------------------------- an invoice's snapshots (TAS-514, F1) */

/** BillingProfiles.bind at backend a5afe23b; only internal invoice commands carry these fields. */
export function bindMockInvoiceBuyer(
  profile: Pick<BillingProfile, "version" | "buyer"> | undefined,
  request: { buyer?: BillingBuyer; billingProfileVersion?: string } = {},
): { buyer: BillingBuyer; billingProfileVersion?: string } {
  const copyBuyer = (buyer: BillingBuyer): BillingBuyer => {
    try { return billingBuyerBody(buyer); }
    catch { throw problem(400, "VALIDATION_FAILED", "Invalid billing details"); }
  };
  const version = profile?.version ?? "0";
  if (request.billingProfileVersion !== undefined && request.billingProfileVersion !== version) {
    throw problem(412, "VERSION_CONFLICT", "Billing profile changed");
  }
  if (!profile?.buyer) {
    if (version !== "0" || !request.buyer) throw problem(400, "BILLING_PROFILE_REQUIRED", "Billing details are required");
    return { buyer: copyBuyer(request.buyer), ...(request.billingProfileVersion === undefined ? {} : { billingProfileVersion: request.billingProfileVersion }) };
  }
  const buyer = copyBuyer(profile.buyer);
  if (request.buyer && JSON.stringify(copyBuyer(request.buyer)) !== JSON.stringify(buyer)) {
    throw problem(412, "VERSION_CONFLICT", "Billing profile changed");
  }
  return { buyer, billingProfileVersion: version };
}

/** Historical seed snapshots only; never a source for an invoice command. */
function buyerOf(tenant: Pick<StoredTenant, "id" | "name">): StoredBuyer {
  if (tenant.id === MOCK_TENANT_IDS.cyberdyne) {
    return {
      kind: "BUSINESS",
      name: tenant.name,
      email: "accounts@cyberdyne.example",
      address: { country: "ES", postalCode: "28013", city: "Madrid", line1: "14 Mock Avenue", line2: "Floor 3" },
      taxId: "XX-CYB-0001",
    };
  }
  return { kind: "BUSINESS", name: tenant.name, email: "billing@example.com", address: { country: "ES", postalCode: "28001", city: "Madrid", line1: "1 Mock Street" } };
}

/** The seller every mock invoice names — invented, and marked as a test. */
const MOCK_SELLER: StoredSeller = {
  legalName: `${brand().name} Mock S.L. (test only)`,
  registrationId: "MOCK-0000",
  taxId: "XX-MOCK-0000",
  address: { country: "ES", postalCode: "28001", city: "Madrid", line1: "2 Mock Street" },
};

/** One line, the plan by its catalogue name at issuance, no tax. */
function planLines(planVersionId: string, total: StoredMoney, plans: readonly MockPlan[] = MOCK_PLANS): StoredLine[] {
  const plan = plans.find((item) => item.id === planVersionId);
  return [{ description: `${plan?.name ?? "Plan"} plan`, quantity: 1, net: { ...total }, taxes: [], total: { ...total } }];
}

/**
 * A wire invoice's bank details (invalid by construction); `long` for the layout
 * review's 200 and 140 characters. Built here, not at module level: a top-level
 * template literal survives tree-shaking and would carry a mock string into the
 * REST bundle (art-director B17).
 */
function wireDetails(number: string, variant: string | undefined): StoredWire {
  if (variant === "long") {
    const reference = `${mockWireReference(number)}-`;
    const beneficiary = `${MOCK_WIRE_BENEFICIARY} — consolidated settlement account for invoices issued to companies on the mock server, kept long on purpose so that the bank details wrap`;
    return {
      beneficiaryName: beneficiary.padEnd(200, ".").slice(0, 200),
      iban: MOCK_WIRE_IBAN,
      bic: MOCK_WIRE_BIC,
      bankName: MOCK_WIRE_BANK,
      reference: `${reference}${"0123456789".repeat(14)}`.slice(0, 140),
    };
  }
  return { beneficiaryName: MOCK_WIRE_BENEFICIARY, iban: MOCK_WIRE_IBAN, bic: MOCK_WIRE_BIC, bankName: MOCK_WIRE_BANK, reference: mockWireReference(number) };
}

/** A wire first payment's due date (invented, after the blueprint's 7 days): a week after issuance, never after the deadline. */
const WIRE_DUE_MS = 7 * DAY;

const addMoney = (a: StoredMoney, b: StoredMoney): StoredMoney => ({ ...a, amountMinor: (BigInt(a.amountMinor) + BigInt(b.amountMinor)).toString() });
const subtractMoney = (a: StoredMoney, b: StoredMoney): StoredMoney => {
  const left = BigInt(a.amountMinor) - BigInt(b.amountMinor);
  return { ...a, amountMinor: (left > 0n ? left : 0n).toString() };
};
const isPositive = (value: StoredMoney | undefined) => value !== undefined && BigInt(value.amountMinor) > 0n;

/**
 * Five business dates after `from` (`WIRE_RETURN_ES_V1`'s count, invented
 * here): Mon–Fri, the evidence date itself excluded, no holidays, the same UTC
 * time of day — not Madrid's wall clock.
 */
function businessDatesAfter(from: number, count: number): number {
  let at = from;
  let left = count;
  while (left > 0) {
    at += DAY;
    const weekday = new Date(at).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return at;
}

/** The WIRE SLA set a refund gets once its evidence is complete — every field at once, frozen. */
export function wireSla(evidenceAt: number): Pick<
  StoredRefund,
  "evidenceCompletedAt" | "businessCalendarId" | "calendarVersion" | "slaPolicyVersion" | "slaSnapshot" | "decisionDueAt" | "sendDueAt"
> {
  const due = new Date(businessDatesAfter(evidenceAt, 5)).toISOString();
  return {
    evidenceCompletedAt: new Date(evidenceAt).toISOString(),
    businessCalendarId: "MOCK-ES-BANKING",
    calendarVersion: "mock-2026-1",
    slaPolicyVersion: "WIRE_RETURN_ES_V1",
    slaSnapshot: {
      businessDays: 5,
      feeBearer: "TASKA",
      countingRule: "T_PLUS_5_BUSINESS_DATES_SAME_LOCAL_TIME",
      timezone: "Europe/Madrid",
      calendarDigest: "0".repeat(64),
      excludeEvidenceDate: true,
      dstGapRule: "NEXT_VALID_INSTANT",
      dstOverlapRule: "LATER_OFFSET",
    },
    decisionDueAt: due,
    sendDueAt: due,
  };
}

/** A subscription with no paid period: FREE, or a paid plan before its first payment (TAS-504). */
const unpaid = (planVersionId: string): StoredSubscription => ({
  planVersionId,
  version: "1",
  renewalCancelled: false,
  autopayState: "DISABLED",
});

/**
 * The order a refusal names a company's restrictions in, and the order they
 * are kept in (api-contract-guard §6) — a code this mock does not know, last.
 */
const RESTRICTION_ORDER: readonly string[] = [
  "PLATFORM_BLOCK",
  "OWNER_PAUSE",
  "PAYMENT_DISPUTE",
  "PENDING_FIRST_PAYMENT",
  "PAYMENT_EXPIRED",
  "OVER_QUOTA",
];
const orderedRestrictions = (codes: readonly string[]): string[] => {
  const rank = (code: string) => {
    const index = RESTRICTION_ORDER.indexOf(code);
    return index === -1 ? RESTRICTION_ORDER.length : index;
  };
  return [...new Set(codes)].sort((a, b) => rank(a) - rank(b));
};

/** The two restrictions that close a company's projects when the global read flag is off (contracts §5, D82). */
const closesContent = (codes: readonly string[]) => codes.includes("OWNER_PAUSE") || codes.includes("PLATFORM_BLOCK");

/**
 * The blueprint's restriction rule for rename and a transfer (access-matrix.json
 * `tenant.*`; api-contract-guard §4): rename (NORMAL) lets none through, a
 * transfer (TRANSFER) the owner's own pause only (D244). Anything else is 403
 * `READ_ONLY` with every current restriction as `reasons`. Develop's rename has
 * no restriction gate at `a0499412` (`TenantRenameService`); this mock keeps
 * the blueprint's. Pause and resume follow develop (`OWNER_CONTROL_REFUSED`).
 */
type TenantPolicy = "NORMAL" | "TRANSFER";
const POLICY_ALLOWS: Readonly<Record<TenantPolicy, ReadonlySet<string>>> = {
  NORMAL: new Set(),
  TRANSFER: new Set(["OWNER_PAUSE"]),
};

/**
 * Pause and resume under these are 403 `CAPABILITY_DISABLED` with the first of
 * them present as the one reason; every other restriction lets them through
 * (develop `TenantRestrictionService.java:168-181`).
 */
const OWNER_CONTROL_REFUSED: readonly string[] = ["PLATFORM_BLOCK", "PAYMENT_DISPUTE"];

/** Which restriction rule a member route answers to (access-matrix.json `membership.*`, `invitation.*`). */
type MemberPolicy = "DIRECTORY" | "SEATS" | "ADMIN_READ" | "NORMAL" | "RECOVERY" | "LEAVE";
const nextVersion = (version: string) => (/^[0-9]+$/.test(version) ? (BigInt(version) + 1n).toString() : "1");
/**
 * Whether a paused or blocked company's projects can still be read — the
 * blueprint leaves it to a separate global flag (contracts §5). **This mock's
 * value: true**, so Initech and Hooli read and refuse every write with
 * `READ_ONLY` and their restrictions as `reasons`.
 */
export const MOCK_PROJECT_CONTENT_READ_UNDER_RESTRICTION = true;

/**
 * What a `MockTenantServer` call is, for the session check: the routes of a
 * company (`tenant-read`, `tenant-write`, and `tenant-self` — the reader's own
 * notifications and their settings, which a restriction does not stop), and
 * the account's own routes (`account`), which either session may call.
 */
export type MockRouteKind = "tenant-read" | "tenant-write" | "tenant-self" | "account";

/**
 * The fixture companies (api-contract-guard §7, with art-director's layout
 * account). Anna signs in to three: Northwind (owner, company admin), Globex
 * (member, OPS only), Initech (member; paused). Umbrella has suspended her and
 * is not listed. Sofia — the layout account — has five: Northwind, Initech
 * (owner), Hooli (blocked by Taska), Massive Dynamic (closed) and one with a
 * 120-character name. Nina has none. Mark is the GLOBAL_ADMIN and never gets a
 * session.
 *
 * TAS-501 adds the creation's states on Tom (api-contract-guard §9): Stark
 * Industries awaiting its first payment, created 20 days before the seed with
 * the 30-day window — so its deadline is ~10 days ahead; Wayne Enterprises,
 * cancelled; and Massive Dynamic, closed since its deadline passed in June.
 * The FREE ledger: Anna used hers on Northwind, Priya on Globex, and Sofia on
 * Vandelay — deleted and unlisted, because deleting a company does not give
 * the allowance back; Nina and Tom have theirs.
 *
 * TAS-502 adds the members' states and the invitations (api-contract-guard
 * §7): Northwind (FREE, 5 seats) is full — Anna, Sofia, Tom and Omar
 * (suspended, so still holding his seat) use four, Kai's pending invitation
 * holds the fifth, and Zoe's has expired; Umbrella has Priya as a second
 * admin, with Lena's invitation of hers pending; Globex is Anna's member view;
 * Initech, paused, keeps its directory readable and its Leave open; Hooli,
 * blocked, refuses Priya's admin writes `READ_ONLY`.
 *
 * TAS-504 adds each company's subscription (api-contract-guard §6), never on
 * the `Tenant` wire: Northwind and Globex are FREE — no `paidThrough`, autopay
 * DISABLED — so a transfer of either is refused; Initech (paused, Sofia) is
 * paid 32 days past the seed, Umbrella (Tom) 45, Hooli (blocked, Priya) 38
 * and the long-named company (Priya) 50 — every one past the largest clock
 * offset the earlier tests use (29 days), so none of them expires there.
 * Stark, Wayne and Massive Dynamic have never been paid. Who may be the new
 * owner: Initech's Anna (ACTIVE member), Umbrella's Priya (ACTIVE admin) — and
 * Umbrella's Anna is SUSPENDED, refused.
 *
 * TAS-512 adds the plans' usage and their terms (api-contract-guard §5):
 * Northwind (FREE) holds 3 projects against a limit of 1 and Globex (FREE) 3
 * (4 since TAS-503's archived ARC, which PROJECT counts) — the platform's bypass, which sets no `OVER_QUOTA` (contracts §8 «может»,
 * ask A46); Northwind's lifetime counters are TAS 47, WEB 50 and MOB 12, so
 * WEB refuses a new issue while it can still be edited, moved and commented
 * on, and TAS takes three more. Umbrella is on Team v1 (€15, 25 seats, now
 * retired) and RND at 50 on a plan without a task limit. The long-named
 * company's renewal is cancelled; `applyPlan` moving it to FREE is AC2 — its
 * LNG at 64 is then past the free limit. Initech's HLP is at 12.
 *
 * TAS-503 gives every invitation its link's token (`MOCK_TENANT_INVITATION_TOKENS`)
 * and adds the acceptance's cases (api-contract-guard Q8), each within its
 * company's seats: at Globex (FREE, 5 seats, 2 used) Nina — an account with no
 * company — invited by Priya as a Member with OPS as a Member, WEB as a Viewer,
 * a project deleted since (`MOCK_REMOVED_PROJECT_ID`) and the archived ARC;
 * Tom, invited with no projects at all; Rita's invitation, revoked; and
 * Anna's, accepted in May — so Globex holds 2 seats and 2 reservations. Paused
 * Initech has an invitation for Ines and blocked Hooli one for Hana, both
 * addresses with no account. Kai (Northwind) and Lena (Umbrella) have no
 * account either; Zoe's has expired. A financial READ_ONLY and a dispute come
 * from the hooks (`restrict`, `paymentDispute`), not from a seed.
 *
 * TAS-508 adds Pied Piper (Team, paid 40 days past the seed): Mark its owner
 * and only admin, Dana (`MOCK_COMPANIES_ACCOUNTS`) a plain `MEMBER` with an
 * issue assigned to her — the account that can be deleted from inside a
 * company. Who can delete: Nina (no company) and Dana; Anna (Northwind, owner
 * and only active admin), Sofia (Initech), Tom and Priya are blocked.
 *
 * TAS-515 drops TAS-512's Team v1 → v2 «announcement» on Umbrella: develop
 * writes the scheduled fields only for the owner's own NEXT_PERIOD change
 * (api-contract-guard §0.2), so a scheduled or pending change now comes from
 * the owner's actions. Umbrella's renewal invoice renews the plan it is on.
 * The FREE ledger is unchanged: Tom still has his, so Umbrella → Free applies
 * at once, and Priya — who used hers on Globex — is refused it on the
 * long-named company through the same route.
 */
function seedTenants(
  seedAt: number,
): Pick<
  ServerState,
  "tenants" | "memberships" | "freeLedger" | "invitations" | "taskLifetime" | "invoices" | "invoiceSeq" | "wireReceipts" | "refunds" | "paymentFacts" | "periods" | "disputes"
> {
  const at = (day: number) => `2026-05-${String(day).padStart(2, "0")}T09:00:00Z`;
  const iso = (ms: number) => new Date(ms).toISOString();
  const tenant = (
    id: string,
    name: string,
    ownerId: string,
    day: number,
    lifecycle = "ACTIVE",
    restrictions: string[] = [],
    seatLimit: string | null = seatLimitOf(MOCK_PLAN_IDS.team),
    subscription: StoredSubscription = unpaid(MOCK_PLAN_IDS.team),
  ): StoredTenant => ({
    id,
    name,
    ownerId,
    lifecycle,
    restrictions,
    createdAt: at(day),
    version: "3",
    ownerVersion: "1",
    subscription,
    seatLimit,
    quotaVersion: 1,
    generation: 1,
    entitlementVersion: 1,
    quotaBreach: [],
  });
  /** Team (v2 unless named), paid `days` past the seed; the anchor is that day of the month. */
  const paid = (days: number, autopayState: string, planVersionId: string = MOCK_PLAN_IDS.team): StoredSubscription => {
    const through = new Date(seedAt + days * DAY);
    return {
      planVersionId,
      version: "2",
      paidThrough: through.toISOString(),
      anchorDay: through.getUTCDate(),
      renewalCancelled: false,
      autopayState,
    };
  };
  const umbrellaPaid = paid(45, "CONSENTED", MOCK_PLAN_IDS.teamRetired);
  const named = (id: string, name: string) => ({ id, name });
  const free = seatLimitOf(MOCK_PLAN_IDS.free);
  const freePlan = unpaid(MOCK_PLAN_IDS.free);
  const ids = MOCK_TENANT_IDS;
  // TAS-516: Soylent Corp pays online, Team v2 both months: the previous period has ended, the current one ends in twelve days,
  // a payment dispute is open on it. A dispute on the previous payment was won, and a refund of it declined.
  const soylentPaid = paid(12, "DISABLED");
  const soylentCurrentStart = seedAt + 12 * DAY - PAID_PERIOD_MS;
  const soylentPreviousStart = soylentCurrentStart - PAID_PERIOD_MS;
  const soylentCreated = soylentPreviousStart - DAY;
  const soylentPaymentPrevious = "1a2b3c4d-5e6f-4a7b-8c9d-000000000951";
  const soylentPaymentCurrent = "1a2b3c4d-5e6f-4a7b-8c9d-000000000952";
  const soylent = named(ids.soylent, "Soylent Corp");
  const joined = new Map<string, string>([
    [ids.northwind, at(1)],
    [ids.globex, at(2)],
    [ids.initech, at(3)],
    [ids.umbrella, at(4)],
    [ids.hooli, at(5)],
    [ids.massive, at(6)],
    [ids.longName, at(7)],
    [ids.stark, iso(seedAt - 20 * DAY)],
    [ids.wayne, iso(seedAt - 5 * DAY)],
    [ids.vandelay, at(10)],
    [ids.piedPiper, at(11)],
    [ids.cyberdyne, iso(seedAt - 40 * DAY)],
    [ids.soylent, iso(soylentCreated)],
  ]);
  // TAS-514: Cyberdyne Systems pays by bank transfer. Its first invoice's money arrived two days after its
  // due date while the creation was still open: refunded, and a replacement issued — paid in time, which
  // opened it 26 days ago. A plan change in US dollars, online, was VOIDed; its renewal is OPEN, due at the
  // paid-through, four days ahead.
  const cyberdyneCreated = seedAt - 40 * DAY;
  const cyberdyneOpened = seedAt - 26 * DAY;
  const cyberdyneThrough = new Date(cyberdyneOpened + PAID_PERIOD_MS).toISOString();
  const cyberdyne = named(ids.cyberdyne, "Cyberdyne Systems");
  const member = (
    tenantId: string,
    userId: string,
    role: MembershipRole,
    state: MembershipState = "ACTIVE",
    version = 1,
  ): StoredMembership => ({
    id: uuid(),
    tenantId,
    userId,
    role,
    state,
    version,
    joinedAt: joined.get(tenantId) ?? at(1),
  });
  return {
    tenants: [
      tenant(ids.northwind, "Northwind", anna, 1, "ACTIVE", [], free, freePlan),
      tenant(ids.globex, "Globex", priya, 2, "ACTIVE", [], free, freePlan),
      tenant(ids.initech, "Initech", sofia, 3, "ACTIVE", ["OWNER_PAUSE"], undefined, paid(32, "CONSENTED")),
      // Team v1 (retired), its renewal already issued (TAS-513) — so the calendar does not issue a second one (TAS-515).
      // TAS-556: the catalogue has announced Team v2's terms for it, from its paid-through.
      tenant(ids.umbrella, "Umbrella", tom, 4, "ACTIVE", [], seatLimitOf(MOCK_PLAN_IDS.teamRetired), {
        ...umbrellaPaid,
        renewalIssuedFor: umbrellaPaid.paidThrough,
        announced: {
          id: "6c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e56",
          fromPlanVersionId: MOCK_PLAN_IDS.teamRetired,
          planVersionId: MOCK_PLAN_IDS.team,
          effectiveAt: umbrellaPaid.paidThrough,
        },
      }),
      // Blocked: no automatic payment is taken while it is (D145).
      tenant(ids.hooli, "Hooli", priya, 5, "ACTIVE", ["PLATFORM_BLOCK"], undefined, paid(38, "SUSPENDED")),
      {
        ...tenant(ids.massive, "Massive Dynamic", tom, 6, "AUTO_CLOSED", ["PENDING_FIRST_PAYMENT"]),
        creationDeadline: "2026-06-05T09:00:00Z",
      },
      // TAS-512: its renewal is cancelled — read-only at the paid-through, never moved to FREE on its own (D213).
      tenant(ids.longName, MOCK_LONG_TENANT_NAME, priya, 7, "ACTIVE", [], undefined, { ...paid(50, "DISABLED"), renewalCancelled: true }),
      {
        ...tenant(ids.stark, "Stark Industries", tom, 8, "AWAITING_PAYMENT", ["PENDING_FIRST_PAYMENT"]),
        createdAt: iso(seedAt - 20 * DAY),
        creationDeadline: iso(seedAt - 20 * DAY + CREATION_WINDOW_MS),
        version: "1",
      },
      {
        ...tenant(ids.wayne, "Wayne Enterprises", tom, 9, "OWNER_CANCELLED", ["PENDING_FIRST_PAYMENT"]),
        createdAt: iso(seedAt - 5 * DAY),
        creationDeadline: iso(seedAt - 5 * DAY + CREATION_WINDOW_MS),
        version: "2",
      },
      tenant(ids.vandelay, "Vandelay Industries", sofia, 10, "DELETED", [], free, freePlan),
      // TAS-508: Dana's only company, Mark's; paid, so nobody's FREE allowance moves.
      tenant(ids.piedPiper, "Pied Piper", mark, 11, "ACTIVE", [], undefined, paid(40, "CONSENTED")),
      {
        ...tenant(ids.cyberdyne, "Cyberdyne Systems", tom, 11, "ACTIVE", [], seatLimitOf(MOCK_PLAN_IDS.team), {
          planVersionId: MOCK_PLAN_IDS.team,
          version: "4",
          paidThrough: cyberdyneThrough,
          anchorDay: new Date(cyberdyneThrough).getUTCDate(),
          renewalCancelled: false,
          autopayState: "DISABLED",
          renewalIssuedFor: cyberdyneThrough,
        }),
        createdAt: iso(cyberdyneCreated),
        invoiceMethod: "WIRE",
      },
      {
        ...tenant(ids.soylent, "Soylent Corp", tom, 12, "ACTIVE", ["PAYMENT_DISPUTE"], seatLimitOf(MOCK_PLAN_IDS.team), soylentPaid),
        createdAt: iso(soylentCreated),
      },
    ],
    memberships: [
      member(ids.northwind, anna, "TENANT_ADMIN"),
      member(ids.northwind, sofia, "MEMBER"),
      member(ids.northwind, tom, "MEMBER"),
      member(ids.northwind, omar, "MEMBER", "SUSPENDED", 2),
      member(ids.globex, priya, "TENANT_ADMIN"),
      member(ids.globex, anna, "MEMBER"),
      member(ids.initech, sofia, "TENANT_ADMIN"),
      member(ids.initech, anna, "MEMBER"),
      // TAS-529: the deleted account's membership, ended by its deletion's cleanup — listed nowhere, holding no seat.
      member(ids.initech, MOCK_DELETED_ACCOUNT_ID, "MEMBER", "REMOVED", 2),
      member(ids.umbrella, tom, "TENANT_ADMIN"),
      member(ids.umbrella, priya, "TENANT_ADMIN"),
      member(ids.umbrella, anna, "MEMBER", "SUSPENDED"),
      member(ids.hooli, priya, "TENANT_ADMIN"),
      member(ids.hooli, sofia, "MEMBER"),
      member(ids.massive, tom, "TENANT_ADMIN"),
      member(ids.massive, sofia, "MEMBER"),
      member(ids.longName, priya, "TENANT_ADMIN"),
      member(ids.longName, sofia, "MEMBER"),
      member(ids.stark, tom, "TENANT_ADMIN"),
      member(ids.wayne, tom, "TENANT_ADMIN"),
      member(ids.vandelay, sofia, "TENANT_ADMIN", "REMOVED"),
      member(ids.piedPiper, mark, "TENANT_ADMIN"),
      member(ids.piedPiper, dana, "MEMBER"),
      member(ids.cyberdyne, tom, "TENANT_ADMIN"),
      // An admin who is not the owner: no Billing, no document, no refund (TAS-514 B10).
      member(ids.cyberdyne, priya, "TENANT_ADMIN"),
      member(ids.soylent, tom, "TENANT_ADMIN"),
      // An admin who is not the owner: no disputes read at all (TAS-516 B10).
      member(ids.soylent, priya, "TENANT_ADMIN"),
    ],
    freeLedger: { [anna]: ids.northwind, [priya]: ids.globex, [sofia]: ids.vandelay },
    invitations: [
      {
        id: MOCK_INVITATION_IDS.kai,
        tenantId: ids.northwind,
        email: "kai@example.com",
        role: "MEMBER",
        state: "PENDING",
        issuedAt: iso(seedAt - 2 * DAY),
        lastSentAt: iso(seedAt - 2 * DAY),
        expiresAt: iso(seedAt + 5 * DAY),
        createdBy: anna,
        projectGrants: [{ projectId: MOCK_PROJECT_IDS.web, role: "MEMBER" }],
        version: 1,
        token: MOCK_TENANT_INVITATION_TOKENS.kai,
      },
      {
        id: MOCK_INVITATION_IDS.zoe,
        tenantId: ids.northwind,
        email: "zoe@example.com",
        role: "TENANT_ADMIN",
        state: "EXPIRED",
        issuedAt: iso(seedAt - 9 * DAY),
        lastSentAt: iso(seedAt - 9 * DAY),
        expiresAt: iso(seedAt - 2 * DAY),
        createdBy: anna,
        projectGrants: [],
        version: 2,
        token: MOCK_TENANT_INVITATION_TOKENS.zoe,
      },
      {
        id: MOCK_INVITATION_IDS.lena,
        tenantId: ids.umbrella,
        email: "lena@example.com",
        role: "MEMBER",
        state: "PENDING",
        issuedAt: iso(seedAt - 1 * DAY),
        lastSentAt: iso(seedAt - 1 * DAY),
        expiresAt: iso(seedAt + 6 * DAY),
        createdBy: priya,
        projectGrants: [{ projectId: MOCK_TENANT_PROJECT_IDS.umbrellaResearch, role: "VIEWER" }],
        version: 1,
        token: MOCK_TENANT_INVITATION_TOKENS.lena,
      },
      {
        id: MOCK_INVITATION_IDS.nina,
        tenantId: ids.globex,
        email: "nina@example.com",
        role: "MEMBER",
        state: "PENDING",
        issuedAt: iso(seedAt - 1 * DAY),
        lastSentAt: iso(seedAt - 1 * DAY),
        expiresAt: iso(seedAt + 6 * DAY),
        createdBy: priya,
        projectGrants: [
          { projectId: MOCK_PROJECT_IDS.ops, role: "MEMBER" },
          { projectId: MOCK_TENANT_PROJECT_IDS.globexWeb, role: "VIEWER" },
          { projectId: MOCK_REMOVED_PROJECT_ID, role: "MEMBER" },
          { projectId: MOCK_TENANT_PROJECT_IDS.globexArchive, role: "MEMBER" },
        ],
        version: 1,
        token: MOCK_TENANT_INVITATION_TOKENS.nina,
      },
      {
        id: MOCK_INVITATION_IDS.tom,
        tenantId: ids.globex,
        email: "tom@example.com",
        role: "MEMBER",
        state: "PENDING",
        issuedAt: iso(seedAt - 1 * DAY),
        // No dispatch confirmed yet: the row has no «Last sent» (TAS-564 B1).
        expiresAt: iso(seedAt + 6 * DAY),
        createdBy: priya,
        projectGrants: [],
        version: 1,
        token: MOCK_TENANT_INVITATION_TOKENS.tom,
      },
      {
        id: MOCK_INVITATION_IDS.ines,
        tenantId: ids.initech,
        email: "ines@example.com",
        role: "MEMBER",
        state: "PENDING",
        issuedAt: iso(seedAt - 1 * DAY),
        lastSentAt: iso(seedAt - 1 * DAY),
        expiresAt: iso(seedAt + 6 * DAY),
        createdBy: sofia,
        projectGrants: [{ projectId: MOCK_TENANT_PROJECT_IDS.initechHelpdesk, role: "MEMBER" }],
        version: 1,
        token: MOCK_TENANT_INVITATION_TOKENS.ines,
      },
      {
        id: MOCK_INVITATION_IDS.hana,
        tenantId: ids.hooli,
        email: "hana@example.com",
        role: "MEMBER",
        state: "PENDING",
        issuedAt: iso(seedAt - 1 * DAY),
        lastSentAt: iso(seedAt - 1 * DAY),
        expiresAt: iso(seedAt + 6 * DAY),
        createdBy: priya,
        projectGrants: [],
        version: 1,
        token: MOCK_TENANT_INVITATION_TOKENS.hana,
      },
      {
        id: MOCK_INVITATION_IDS.rita,
        tenantId: ids.globex,
        email: "rita@example.com",
        role: "MEMBER",
        state: "REVOKED",
        issuedAt: iso(seedAt - 3 * DAY),
        lastSentAt: iso(seedAt - 3 * DAY),
        expiresAt: iso(seedAt + 4 * DAY),
        createdBy: priya,
        projectGrants: [],
        version: 2,
        token: MOCK_TENANT_INVITATION_TOKENS.rita,
      },
      {
        id: MOCK_INVITATION_IDS.annaGlobex,
        tenantId: ids.globex,
        email: "anna@example.com",
        role: "MEMBER",
        state: "ACCEPTED",
        issuedAt: at(1),
        lastSentAt: at(1),
        expiresAt: at(8),
        createdBy: priya,
        projectGrants: [{ projectId: MOCK_PROJECT_IDS.ops, role: "MEMBER", outcome: "GRANTED" }],
        version: 2,
        token: MOCK_TENANT_INVITATION_TOKENS.annaGlobex,
        acceptedBy: anna,
        acceptedAt: at(2),
      },
    ],
    taskLifetime: Object.fromEntries(
      MOCK_TASK_LIFETIME_SEED.map(([tenantId, projectId, count]) => [projectId, { tenantId, count }]),
    ),
    // TAS-513: what the server issued — every paid company's INITIAL, and the
    // RENEWAL of Umbrella's Team v1 (TAS-515: no longer onto an announced v2).
    // TAS-514: each with its snapshots as issued, the buyer the company's name then.
    invoices: [
      seedInvoice(1001, MOCK_INVOICE_IDS.initechInitial, named(ids.initech, "Initech"), "INITIAL", "PAID", MOCK_PLAN_IDS.team, at(3), DAY * 30),
      seedInvoice(1002, MOCK_INVOICE_IDS.umbrellaInitial, named(ids.umbrella, "Umbrella"), "INITIAL", "PAID", MOCK_PLAN_IDS.teamRetired, at(4), DAY * 30),
      seedInvoice(1003, MOCK_INVOICE_IDS.hooliInitial, named(ids.hooli, "Hooli"), "INITIAL", "PAID", MOCK_PLAN_IDS.team, at(5), DAY * 30),
      seedInvoice(1004, MOCK_INVOICE_IDS.massiveInitial, named(ids.massive, "Massive Dynamic"), "INITIAL", "EXPIRED", MOCK_PLAN_IDS.team, at(6), DAY * 30),
      seedInvoice(1005, MOCK_INVOICE_IDS.longNameInitial, named(ids.longName, MOCK_LONG_TENANT_NAME), "INITIAL", "PAID", MOCK_PLAN_IDS.team, at(7), DAY * 30),
      seedInvoice(
        1006,
        MOCK_INVOICE_IDS.starkInitial,
        named(ids.stark, "Stark Industries"),
        "INITIAL",
        "OPEN",
        MOCK_PLAN_IDS.team,
        iso(seedAt - 20 * DAY),
        CREATION_WINDOW_MS,
      ),
      seedInvoice(
        1007,
        MOCK_INVOICE_IDS.wayneInitial,
        named(ids.wayne, "Wayne Enterprises"),
        "INITIAL",
        "VOID",
        MOCK_PLAN_IDS.team,
        iso(seedAt - 5 * DAY),
        CREATION_WINDOW_MS,
      ),
      seedInvoice(
        1008,
        MOCK_INVOICE_IDS.umbrellaRenewal,
        named(ids.umbrella, "Umbrella"),
        "RENEWAL",
        "OPEN",
        MOCK_PLAN_IDS.teamRetired,
        iso(seedAt - DAY),
        // Due at the paid-through, never after it (TAS-515, art-director NB4): as the calendar issues it.
        Date.parse(umbrellaPaid.paidThrough ?? iso(seedAt)) - (seedAt - DAY),
      ),
      // TAS-514: Cyberdyne's, numbered in a series of their own so that the next invoice issued is still
      // TSK-2026-01009 (the TAS-515 specs read it).
      seedInvoice(901, MOCK_INVOICE_IDS.cyberdyneLateInitial, cyberdyne, "INITIAL", "EXPIRED", MOCK_PLAN_IDS.team, iso(cyberdyneCreated), WIRE_DUE_MS, {
        method: "WIRE",
      }),
      seedInvoice(902, MOCK_INVOICE_IDS.cyberdyneInitial, cyberdyne, "INITIAL", "PAID", MOCK_PLAN_IDS.team, iso(seedAt - 30 * DAY), WIRE_DUE_MS, {
        method: "WIRE",
        replacesInvoiceId: MOCK_INVOICE_IDS.cyberdyneLateInitial,
        // Three lines summing to the catalogue's €20 (B17).
        lines: [
          { description: "Team plan", quantity: 1, net: money("1500"), taxes: [], total: money("1500") },
          { description: "Additional seats", quantity: 5, net: money("400"), taxes: [], total: money("400") },
          { description: "Storage add-on", quantity: 1, net: money("100"), taxes: [], total: money("100") },
        ],
      }),
      // Online, in US dollars: Business's €40 at 1.0832, rounded half up once — $43.33, VAT a fraction (B17).
      seedInvoice(903, MOCK_INVOICE_IDS.cyberdynePlanChange, cyberdyne, "PLAN_CHANGE", "VOID", MOCK_PLAN_IDS.business, iso(seedAt - 15 * DAY), PLAN_CHANGE_DUE_MS, {
        method: "PSP",
        total: money("4333", "USD"),
        lines: [
          {
            description: "Business plan",
            quantity: 1,
            net: money("3581", "USD"),
            taxes: [{ label: "VAT", rate: "0.21", amount: money("752", "USD") }],
            total: money("4333", "USD"),
          },
        ],
        fxQuote: {
          baseCurrency: "EUR",
          quoteCurrency: "USD",
          rate: "1.0832",
          source: "Mock FX desk",
          observedAt: iso(seedAt - 15 * DAY - 10 * MINUTE),
          expiresAt: iso(seedAt - 15 * DAY + 50 * MINUTE),
        },
      }),
      seedInvoice(904, MOCK_INVOICE_IDS.cyberdyneRenewal, cyberdyne, "RENEWAL", "OPEN", MOCK_PLAN_IDS.team, iso(Date.parse(cyberdyneThrough) - RENEWAL_LEAD_MS), RENEWAL_LEAD_MS, {
        method: "WIRE",
      }),
      // TAS-516: Soylent Corp's, numbered in a series of their own too (`invoiceSeq` does not move).
      seedInvoice(951, MOCK_INVOICE_IDS.soylentPrevious, soylent, "RENEWAL", "PAID", MOCK_PLAN_IDS.team, iso(soylentPreviousStart - RENEWAL_LEAD_MS), RENEWAL_LEAD_MS),
      seedInvoice(952, MOCK_INVOICE_IDS.soylentCurrent, soylent, "RENEWAL", "PAID", MOCK_PLAN_IDS.team, iso(soylentCurrentStart - RENEWAL_LEAD_MS), RENEWAL_LEAD_MS),
    ],
    // TAS-514: what the admin recorded for Cyberdyne's first payment — the late money returned, the replacement's allocated.
    wireReceipts: [
      {
        id: "7e1a0c55-4d2b-4c1e-9f3a-000000000901",
        tenantId: ids.cyberdyne,
        paymentId: "8f2b1d66-5e3c-4d2f-8a4b-000000000901",
        amount: money("2000"),
        occurredAt: iso(seedAt - 31 * DAY),
        precision: "INSTANT",
        observedAt: iso(seedAt - 31 * DAY),
        invoiceId: MOCK_INVOICE_IDS.cyberdyneLateInitial,
        confirmedAt: iso(seedAt - 30 * DAY),
        outcome: "LATE_FIRST_PAYMENT",
        unallocated: money("0"),
        refundId: "9a3c2e77-6f4d-4e3a-9b5c-000000000901",
      },
      {
        id: "7e1a0c55-4d2b-4c1e-9f3a-000000000902",
        tenantId: ids.cyberdyne,
        paymentId: "8f2b1d66-5e3c-4d2f-8a4b-000000000902",
        amount: money("2000"),
        occurredAt: iso(seedAt - 27 * DAY),
        precision: "INSTANT",
        observedAt: iso(seedAt - 27 * DAY),
        invoiceId: MOCK_INVOICE_IDS.cyberdyneInitial,
        confirmedAt: iso(cyberdyneOpened),
        outcome: "ALLOCATED",
        unallocated: money("0"),
      },
    ],
    refunds: [
      {
        id: "9a3c2e77-6f4d-4e3a-9b5c-000000000901",
        tenantId: ids.cyberdyne,
        receiptId: "7e1a0c55-4d2b-4c1e-9f3a-000000000901",
        paymentId: "8f2b1d66-5e3c-4d2f-8a4b-000000000901",
        kind: "UNALLOCATED_RETURN",
        state: "CONFIRMED",
        amount: money("2000"),
        requestedAt: iso(seedAt - 30 * DAY),
        confirmedAt: iso(seedAt - 24 * DAY),
        version: 4,
        reasonCode: "LATE_FIRST_PAYMENT",
        sourceMethod: "WIRE",
        feeBearer: "TASKA",
        ...wireSla(seedAt - 30 * DAY),
        decidedAt: iso(seedAt - 29 * DAY),
        submittedAt: iso(seedAt - 25 * DAY),
      },
      // TAS-516: a full refund of Soylent's previous payment, asked for and declined.
      {
        id: "9a3c2e77-6f4d-4e3a-9b5c-000000000951",
        tenantId: ids.soylent,
        paymentId: soylentPaymentPrevious,
        kind: "SUBSCRIPTION_FULL",
        state: "REJECTED",
        amount: money("2000"),
        requestedAt: iso(soylentCurrentStart - 2 * DAY),
        version: 2,
        reasonCode: "BILLING_ERROR",
        sourceMethod: "PSP",
        decidedAt: iso(soylentCurrentStart - DAY),
      },
    ],
    // TAS-516: internal, never on an owner's route. Cyberdyne's first payment, by bank transfer; Soylent's two, online.
    paymentFacts: [
      {
        paymentId: "8f2b1d66-5e3c-4d2f-8a4b-000000000902",
        tenantId: ids.cyberdyne,
        invoiceId: MOCK_INVOICE_IDS.cyberdyneInitial,
        method: "WIRE",
        amount: money("2000"),
      },
      { paymentId: soylentPaymentPrevious, tenantId: ids.soylent, invoiceId: MOCK_INVOICE_IDS.soylentPrevious, method: "PSP", amount: money("2000") },
      { paymentId: soylentPaymentCurrent, tenantId: ids.soylent, invoiceId: MOCK_INVOICE_IDS.soylentCurrent, method: "PSP", amount: money("2000") },
    ],
    periods: [
      {
        id: "3d4e5f60-7a8b-4c9d-8e1f-000000000902",
        tenantId: ids.cyberdyne,
        invoiceId: MOCK_INVOICE_IDS.cyberdyneInitial,
        paymentId: "8f2b1d66-5e3c-4d2f-8a4b-000000000902",
        startsAt: iso(cyberdyneOpened),
        endsAt: cyberdyneThrough,
        state: "GRANTED",
      },
      {
        id: "3d4e5f60-7a8b-4c9d-8e1f-000000000951",
        tenantId: ids.soylent,
        invoiceId: MOCK_INVOICE_IDS.soylentPrevious,
        paymentId: soylentPaymentPrevious,
        startsAt: iso(soylentPreviousStart),
        endsAt: iso(soylentCurrentStart),
        state: "GRANTED",
      },
      {
        id: "3d4e5f60-7a8b-4c9d-8e1f-000000000952",
        tenantId: ids.soylent,
        invoiceId: MOCK_INVOICE_IDS.soylentCurrent,
        paymentId: soylentPaymentCurrent,
        startsAt: iso(soylentCurrentStart),
        endsAt: soylentPaid.paidThrough ?? iso(seedAt + 12 * DAY),
        state: "GRANTED",
      },
    ],
    // TAS-516: seeded OPEN; NEEDS_REVIEW comes by the `disputeReview` hook (art-director's fixtures).
    disputes: [
      {
        id: MOCK_DISPUTE_IDS.soylentPrevious,
        tenantId: ids.soylent,
        paymentId: soylentPaymentPrevious,
        state: "WON",
        openedAt: iso(soylentPreviousStart + 5 * DAY),
        resolvedAt: iso(soylentPreviousStart + 12 * DAY),
        finalOutcome: "WON",
        version: 2,
      },
      {
        id: MOCK_DISPUTE_IDS.soylentCurrent,
        tenantId: ids.soylent,
        paymentId: soylentPaymentCurrent,
        state: "OPEN",
        openedAt: iso(seedAt - 2 * DAY),
        version: 1,
      },
    ],
    invoiceSeq: 1009,
  };
}

/**
 * One seeded invoice: PAID ones fully allocated, the rest with all of it still
 * to pay; its snapshots as they were at issuance — the buyer the company then,
 * one line of its plan — unless `extra` gives its own (TAS-514).
 */
function seedInvoice(
  seq: number,
  id: string,
  tenant: Pick<StoredTenant, "id" | "name">,
  purpose: string,
  state: string,
  planVersionId: string,
  issuedAt: string,
  dueInMs: number,
  extra: { method?: string; replacesInvoiceId?: string; total?: StoredMoney; lines?: StoredLine[]; fxQuote?: StoredFxQuote } = {},
): StoredInvoice {
  const total = extra.total ?? planPrice(planVersionId);
  const number = invoiceNumber(seq);
  const method = extra.method ?? "PSP";
  return {
    id,
    tenantId: tenant.id,
    number,
    purpose,
    state,
    planVersionId,
    total,
    allocated: state === "PAID" ? { ...total } : zeroOf(total),
    remaining: state === "PAID" ? zeroOf(total) : { ...total },
    issuedAt,
    dueAt: new Date(Date.parse(issuedAt) + dueInMs).toISOString(),
    paymentMethod: method,
    version: state === "OPEN" ? 1 : 2,
    ...(extra.replacesInvoiceId === undefined ? {} : { replacesInvoiceId: extra.replacesInvoiceId }),
    buyer: buyerOf(tenant),
    seller: { ...MOCK_SELLER, address: { ...MOCK_SELLER.address } },
    lines: extra.lines ?? planLines(planVersionId, total),
    ...(method === "WIRE" && total.currency === "EUR" ? { wireInstructions: wireDetails(number, undefined) } : {}),
    ...(extra.fxQuote === undefined ? {} : { fxQuote: extra.fxQuote }),
    matchedUnallocated: zeroOf(total),
  };
}

/**
 * The seeded lifetime issue counters (TAS-512, api-contract-guard §5) — the
 * server's own numbers, not the stores' issue counts: a counter counts every
 * issue the project ever created, deleted ones included.
 */
export const MOCK_TASK_LIFETIME_SEED: ReadonlyArray<readonly [tenantId: string, projectId: string, count: number]> = [
  [MOCK_TENANT_IDS.northwind, MOCK_PROJECT_IDS.taska, 47],
  [MOCK_TENANT_IDS.northwind, MOCK_PROJECT_IDS.web, 50],
  [MOCK_TENANT_IDS.northwind, MOCK_PROJECT_IDS.mob, 12],
  [MOCK_TENANT_IDS.globex, MOCK_PROJECT_IDS.ops, 3],
  [MOCK_TENANT_IDS.globex, MOCK_TENANT_PROJECT_IDS.globexWeb, 2],
  [MOCK_TENANT_IDS.globex, MOCK_TENANT_PROJECT_IDS.globexFinance, 1],
  [MOCK_TENANT_IDS.initech, MOCK_TENANT_PROJECT_IDS.initechHelpdesk, 12],
  [MOCK_TENANT_IDS.umbrella, MOCK_TENANT_PROJECT_IDS.umbrellaResearch, 50],
  [MOCK_TENANT_IDS.hooli, MOCK_TENANT_PROJECT_IDS.hooliSearch, 1],
  [MOCK_TENANT_IDS.longName, MOCK_TENANT_PROJECT_IDS.longNameProject, 64],
];

/** TAS-524: a person who left Northwind and whose account is gone — the record names nobody (B8). */
export const MOCK_FORMER_MEMBER_ID = "f3a9c2d1-6b7e-4d8f-9a0b-1c2d3e4f5a60";

/** The long-named company's contractors (TAS-524): each invited, reminded and revoked — 120 records in all. */
export const MOCK_ACTIVITY_CONTRACTORS = 40;

type ProfileOf = (userId: string) => { displayName: string; email: string } | null;

/**
 * The seeded logs (TAS-524, api-contract-guard B8), each at or before the
 * seed: what led to the seeded state, in the order it happened, so `seq` rises
 * with time. Names are snapshotted from the account store as a write would.
 *
 * Northwind: Anna created it, invited Zoe as an Admin (since expired), suspended
 * Omar, a former member without an account left, Anna invited Kai, and Mark —
 * an administrator of Taska, nameless — resent Kai's invitation. Globex: Priya
 * created it. Initech: Sofia paused it. Umbrella: Tom created it, made Priya an
 * Admin, suspended Anna, did something this build has no word for
 * (`TENANT_EXPORTED`), and Priya invited Lena. Hooli: Mark blocked it. The
 * long-named company: Priya created it under a shorter name and renamed it,
 * invited Sofia, who accepted, and then invited, reminded and revoked forty
 * contractors — more than two pages at 50, ending in the seeded state (no
 * pending invitation). Every other company: nothing. No record is `DENIED`.
 */
function seedActivity(seedAt: number, profileOf: ProfileOf): StoredActivity[] {
  const ids = MOCK_TENANT_IDS;
  const iso = (ms: number) => new Date(ms).toISOString();
  const records: StoredActivity[] = [];
  const person = (userId: string) => {
    const profile = profileOf(userId);
    return profile ? { userId, displayName: profile.displayName, email: profile.email } : { userId };
  };
  const actor = (userId: string) => ({ ...person(userId), platformAdmin: false });
  const taska = { userId: MOCK_ACCOUNT_IDS.mark, platformAdmin: true };
  const member = (userId: string): StoredActivityTarget => {
    const { userId: id, ...named } = person(userId);
    return { type: "MEMBER", id, ...named };
  };
  const invitation = (id: string, email: string): StoredActivityTarget => ({ type: "INVITATION", id, email });
  const company = (id: string, displayName: string): StoredActivityTarget => ({ type: "TENANT", id, displayName });
  const add = (
    tenantId: string,
    at: string,
    by: StoredActivity["actor"],
    kind: string,
    target: StoredActivityTarget,
    details?: Record<string, unknown>,
  ) => {
    const seq = records.length + 1;
    records.push({
      id: `a1c7e000-0000-4000-8000-${seq.toString(16).padStart(12, "0")}`,
      tenantId,
      seq,
      createdAt: at,
      actor: by,
      kind,
      target,
      ...(details ? { details } : {}),
      outcome: "SUCCEEDED",
    });
  };
  const before = (days: number) => iso(seedAt - days * DAY);

  add(ids.northwind, "2026-05-01T09:00:00Z", actor(anna), "TENANT_CREATED", company(ids.northwind, "Northwind"));
  add(ids.northwind, before(9), actor(anna), "INVITATION_CREATED", invitation(MOCK_INVITATION_IDS.zoe, "zoe@example.com"), { role: "TENANT_ADMIN" });
  add(ids.northwind, before(6), actor(anna), "MEMBER_SUSPENDED", member(omar));
  add(ids.northwind, before(4), actor(MOCK_FORMER_MEMBER_ID), "MEMBER_LEFT", member(MOCK_FORMER_MEMBER_ID));
  add(ids.northwind, before(2), actor(anna), "INVITATION_CREATED", invitation(MOCK_INVITATION_IDS.kai, "kai@example.com"), { role: "MEMBER" });
  add(ids.northwind, before(1), taska, "INVITATION_RESENT", invitation(MOCK_INVITATION_IDS.kai, "kai@example.com"));

  add(ids.globex, "2026-05-02T09:00:00Z", actor(priya), "TENANT_CREATED", company(ids.globex, "Globex"));

  add(ids.initech, before(3), actor(sofia), "TENANT_PAUSED", company(ids.initech, "Initech"));

  add(ids.umbrella, "2026-05-04T09:00:00Z", actor(tom), "TENANT_CREATED", company(ids.umbrella, "Umbrella"));
  add(ids.umbrella, before(20), actor(tom), "ROLE_CHANGED", member(priya), { fromRole: "MEMBER", toRole: "TENANT_ADMIN" });
  add(ids.umbrella, before(8), actor(tom), "MEMBER_SUSPENDED", member(anna));
  add(ids.umbrella, before(5), actor(tom), "TENANT_EXPORTED", company(ids.umbrella, "Umbrella"));
  add(ids.umbrella, before(1), actor(priya), "INVITATION_CREATED", invitation(MOCK_INVITATION_IDS.lena, "lena@example.com"), { role: "MEMBER" });

  add(ids.hooli, before(7), taska, "TENANT_BLOCKED", company(ids.hooli, "Hooli"));

  const earlier = "Consolidated Widget Holdings";
  const sofiaInvitation = "9c1f2e3d-4b5a-4c6d-8e7f-0a1b2c3d4f00";
  add(ids.longName, "2026-05-07T09:00:00Z", actor(priya), "TENANT_CREATED", company(ids.longName, earlier));
  add(ids.longName, "2026-05-08T09:00:00Z", actor(priya), "TENANT_RENAMED", company(ids.longName, MOCK_LONG_TENANT_NAME), {
    fromName: earlier,
    toName: MOCK_LONG_TENANT_NAME,
  });
  add(ids.longName, "2026-05-09T09:00:00Z", actor(priya), "INVITATION_CREATED", invitation(sofiaInvitation, "sofia@example.com"), { role: "MEMBER" });
  add(ids.longName, "2026-05-10T09:00:00Z", actor(sofia), "INVITATION_ACCEPTED", invitation(sofiaInvitation, "sofia@example.com"));
  // An hour apart, ending eleven hours before the seed.
  const start = seedAt - (3 * MOCK_ACTIVITY_CONTRACTORS + 10) * 60 * MINUTE;
  for (let n = 1; n <= MOCK_ACTIVITY_CONTRACTORS; n += 1) {
    const email = `contractor-${String(n).padStart(2, "0")}@example.com`;
    const id = `9c1f2e3d-4b5a-4c6d-8e7f-${n.toString(16).padStart(12, "0")}`;
    const hour = (step: number) => iso(start + (3 * (n - 1) + step) * 60 * MINUTE);
    add(ids.longName, hour(0), actor(priya), "INVITATION_CREATED", invitation(id, email), { role: "MEMBER" });
    add(ids.longName, hour(1), actor(priya), "INVITATION_RESENT", invitation(id, email));
    add(ids.longName, hour(2), actor(priya), "INVITATION_REVOKED", invitation(id, email));
  }
  return records;
}

/** TAS-509: the seeded tokens' ids — Anna's two of today's seed, with no company, and one in each of two of her companies. */
export const MOCK_TOKEN_IDS = {
  laptop: "7d0c1a52-4b8e-4f43-9a41-2f5d8c6b1e01",
  weekly: "7d0c1a52-4b8e-4f43-9a41-2f5d8c6b1e02",
  northwind: "7d0c1a52-4b8e-4f43-9a41-2f5d8c6b1e03",
  globex: "7d0c1a52-4b8e-4f43-9a41-2f5d8c6b1e04",
} as const;

/** TAS-509: the seeded apps — Claude connected in two of Anna's companies, ChatGPT connected in none. */
export const MOCK_APP_IDS = {
  claude: "4c7dd987-4192-4b58-a16c-55bb07c01a28",
  chatgpt: "5d8ee098-5203-4c69-b27f-66cc18d12b39",
} as const;

/**
 * The legacy list's policy, which the company tokens share (TAS-509; backend
 * `PersonalTokenProperties`): 90 days at most — the company store takes
 * `min(90, policy)` — and ten unexpired tokens per account, whatever their
 * company.
 */
const TOKEN_POLICY: AccessTokenPolicy = { maxLifetimeDays: 90, maxActiveTokens: 10 };
const TENANT_TOKEN_MAX_DAYS = 90;
/** `PersonalAccessTokenService`'s value: `tsk_pat_` and 32 random bytes, unpadded base64url. The list keeps 12 characters of it. */
const TOKEN_SECRET_PREFIX = "tsk_pat_";
const TOKEN_SHOWN_PREFIX = TOKEN_SECRET_PREFIX.length + 4;

function tokenSecret(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  const base64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return TOKEN_SECRET_PREFIX + base64;
}

/** `java.net.URLEncoder.encode(value, UTF_8)`: `*`, `-`, `.`, `_` and alphanumerics kept, a space as `+`, `~` as `%7E`. */
export function javaUrlEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/[!'()~]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, "+");
}

/** `OAuthConsentResult` for a grant: the consent page's path with the request's state and the grant (`TenantOAuthGrantGrpcService`). */
function consentAnswer(grant: { grantId: string; tenantId: string }, state: string): unknown {
  return {
    grantId: grant.grantId,
    redirectPath: `/consent?state=${javaUrlEncode(state)}&tenant_grant=${grant.grantId}`,
    tenantId: grant.tenantId,
  };
}

/** Code-unit order, as the database compares. */
const byUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Anna's tokens and connections (TAS-509, api-contract-guard ruling 6). Tokens:
 * today's seed's two, which name no company, and one each in Northwind and
 * Globex. Connections: Claude in Northwind and in Initech — one app, two
 * companies — and ChatGPT in none, the row today's gateway would send for
 * every app. Every other account starts with neither.
 */
function seedIntegrations(seedAt: number): Pick<ServerState, "personalTokens" | "connections"> {
  const iso = (offset: number) => new Date(seedAt + offset).toISOString();
  const hour = 60 * MINUTE;
  const ids = MOCK_TENANT_IDS;
  return {
    personalTokens: [
      {
        userId: anna,
        id: MOCK_TOKEN_IDS.laptop,
        name: "Claude Code on laptop",
        tokenPrefix: "tsk_pat_3fA9",
        scopes: ["read", "write"],
        createdAt: iso(-12 * DAY),
        expiresAt: iso(18 * DAY),
        lastUsedAt: iso(-2 * hour),
        tenantId: null,
      },
      {
        userId: anna,
        id: MOCK_TOKEN_IDS.weekly,
        name: "Weekly report script",
        tokenPrefix: "tsk_pat_Qm7x",
        scopes: ["read"],
        createdAt: iso(-3 * DAY),
        expiresAt: iso(87 * DAY),
        lastUsedAt: null,
        tenantId: null,
      },
      {
        userId: anna,
        id: MOCK_TOKEN_IDS.northwind,
        name: "Northwind deploy bot",
        tokenPrefix: "tsk_pat_Nw4k",
        scopes: ["read", "write"],
        createdAt: iso(-6 * DAY),
        expiresAt: iso(24 * DAY),
        lastUsedAt: iso(-1 * DAY),
        tenantId: ids.northwind,
      },
      {
        userId: anna,
        id: MOCK_TOKEN_IDS.globex,
        name: "Globex weekly export",
        tokenPrefix: "tsk_pat_Gx2p",
        scopes: ["read"],
        createdAt: iso(-1 * DAY),
        expiresAt: iso(29 * DAY),
        lastUsedAt: null,
        tenantId: ids.globex,
      },
    ],
    connections: [
      {
        userId: anna,
        appId: MOCK_APP_IDS.claude,
        name: "Claude",
        host: "claude.ai",
        metadataUrl: "https://claude.ai/.well-known/oauth-client",
        scopes: ["offline_access", "read", "write"],
        connectedAt: iso(-8 * DAY),
        lastUsedAt: iso(-1 * DAY),
        expiresAt: iso(30 * DAY),
        tenantId: ids.northwind,
      },
      {
        userId: anna,
        appId: MOCK_APP_IDS.claude,
        name: "Claude",
        host: "claude.ai",
        metadataUrl: "https://claude.ai/.well-known/oauth-client",
        scopes: ["offline_access", "read"],
        connectedAt: iso(-5 * DAY),
        lastUsedAt: iso(-2 * DAY),
        expiresAt: iso(30 * DAY),
        tenantId: ids.initech,
      },
      {
        userId: anna,
        appId: MOCK_APP_IDS.chatgpt,
        name: "ChatGPT",
        host: "chatgpt.com",
        metadataUrl: null,
        scopes: ["offline_access", "read"],
        connectedAt: iso(-2 * DAY),
        lastUsedAt: iso(-3 * hour),
        expiresAt: iso(28 * DAY),
        tenantId: null,
      },
    ],
  };
}

/**
 * The comment and work-log writes the trusted profile keys (TAS-556), each with
 * the index of its `idempotencyKey` argument on `TaskaApi` — the work log's
 * writes one further on since TAS-562, behind their `expectedVersion`.
 */
const SUBRESOURCE_WRITES: Readonly<Record<string, number>> = {
  addComment: 3,
  updateComment: 5,
  deleteComment: 4,
  addIssueWorklog: 3,
  updateIssueWorklog: 5,
  deleteIssueWorklog: 4,
};

/** The account routes this server answers from its shared state (TAS-509), not from the account's in-memory store. */
const SHARED_ACCOUNT_OPERATIONS: ReadonlySet<string> = new Set([
  "listAccessTokens",
  "revokeAccessToken",
  "listConnectedApps",
  "revokeConnectedApp",
  "revokeConnectedAppWithoutTenant",
]);

/**
 * The routes that carry `AdminReadScope` in the contract (TAS-592, §4.59 R12):
 * a `WEB_GLOBAL` session reaches them only with `X-Admin-Scope: PLATFORM`,
 * else 403 `PERMISSION_DENIED`, `details.code` `ADMIN_SCOPE_DENIED`
 * (`GatewayContextFactory:393-424`); and the header anywhere else, with any
 * other value, from a company's session or without the platform role and its
 * code, is the same 403 before routing. The server's own list — not the
 * client's `PLATFORM_SCOPED_OPERATIONS` — so a client that stops naming the
 * scope, or names it everywhere, is refused here.
 */
const ADMIN_SCOPE_ROUTES: ReadonlySet<string> = new Set([
  "getAdminCatalog",
  "listAdminRows",
  "getAdminRow",
  "listAuditEntries",
  "getProblematicOutboxSummary",
  "retryOutboxEvent",
]);

/** The gateway's refusal of a platform read without the scope (`denied("ADMIN_SCOPE_DENIED")`). */
const adminScopeDenied = () =>
  new MockProblemError(403, "PERMISSION_DENIED", "ADMIN_SCOPE_DENIED", [], null, [], { code: "ADMIN_SCOPE_DENIED" });

/** `GET` and `PATCH /users/me`: both answer the account's profile, whose `passwordSet` the `passwordUnset` hook speaks for (TAS-556). */
const PROFILE_OPERATIONS: ReadonlySet<string> = new Set(["getCurrentUser", "updateMyDisplayName"]);

/**
 * Each company's projects. Northwind is today's seed's TAS, WEB and MOB — with
 * Anna, its admin, on all three, Sofia on WEB only, Tom a viewer of TAS and
 * MOB as before; Mark and Priya, who are not in Northwind, are not on them.
 * Globex keeps OPS (Priya, and Anna as a member) and adds a WEB of its own —
 * another id, the same key, numbered from 12 as Northwind's is, so
 * `/browse/WEB-12` is a different issue in each — and FIN, neither of which
 * Anna is on.
 */
const TENANT_SEEDS: Readonly<Record<string, MockTenantSeed>> = {
  [MOCK_TENANT_IDS.northwind]: {
    keep: [
      { projectId: MOCK_PROJECT_IDS.taska, members: [[anna, "ADMIN"], [tom, "VIEWER"]] },
      { projectId: MOCK_PROJECT_IDS.web, members: [[anna, "ADMIN"], [sofia, "MEMBER"]] },
      { projectId: MOCK_PROJECT_IDS.mob, members: [[anna, "ADMIN"], [tom, "VIEWER"]] },
    ],
    add: [],
  },
  [MOCK_TENANT_IDS.globex]: {
    keep: [{ projectId: MOCK_PROJECT_IDS.ops, members: [[priya, "ADMIN"], [anna, "MEMBER"]] }],
    add: [
      {
        id: MOCK_TENANT_PROJECT_IDS.globexWeb,
        key: "WEB",
        name: "Globex Web",
        description: "Globex's storefront",
        createdAt: "2026-06-09T09:00:00Z",
        members: [[priya, "ADMIN"]],
        firstNumber: 12,
        issues: [
          {
            summary: "Checkout button overlaps the basket total on narrow screens",
            issueType: "BUG",
            status: "TODO",
            priority: "HIGH",
            assigneeId: priya,
            reporterId: priya,
          },
          {
            summary: "Translate the storefront into Spanish",
            issueType: "TASK",
            status: "IN_PROGRESS",
            priority: "MEDIUM",
            assigneeId: null,
            reporterId: priya,
          },
        ],
      },
      {
        id: MOCK_TENANT_PROJECT_IDS.globexFinance,
        key: "FIN",
        name: "Finance",
        description: "Invoices and quarterly close",
        createdAt: "2026-06-09T09:01:00Z",
        members: [[priya, "ADMIN"]],
        issues: [
          {
            summary: "Close Q2 books",
            issueType: "TASK",
            status: "TODO",
            priority: "HIGH",
            assigneeId: priya,
            reporterId: priya,
          },
        ],
      },
      // TAS-503: archived before Nina's invitation is accepted — listed nowhere, counted in PROJECT usage.
      {
        id: MOCK_TENANT_PROJECT_IDS.globexArchive,
        key: "ARC",
        name: "Archive",
        description: "Last year's work",
        createdAt: "2026-06-09T09:06:00Z",
        archivedAt: "2026-07-01T09:00:00Z",
        members: [[priya, "ADMIN"]],
        issues: [],
      },
    ],
  },
  [MOCK_TENANT_IDS.initech]: {
    keep: [],
    add: [
      {
        id: MOCK_TENANT_PROJECT_IDS.initechHelpdesk,
        key: "HLP",
        name: "Helpdesk",
        description: "Internal IT requests",
        createdAt: "2026-06-09T09:02:00Z",
        members: [[sofia, "ADMIN"], [anna, "MEMBER"]],
        issues: [
          {
            summary: "Replace the printer on floor 3",
            issueType: "TASK",
            status: "TODO",
            priority: "LOW",
            assigneeId: anna,
            reporterId: sofia,
          },
          {
            summary: "TPS report cover sheets are out of stock",
            issueType: "BUG",
            status: "IN_PROGRESS",
            priority: "MEDIUM",
            assigneeId: sofia,
            reporterId: sofia,
          },
          // TAS-529: HLP-3, the issue of a deleted account (`MOCK_DELETED_ACCOUNT_ID`), as it reads after the
          // deletion's cleanup: reporter, assignee once, author of a comment, a work log entry and an
          // attachment — and, beside it, an account nobody can name, drawn «Unknown». The assignment is
          // gone (the cleanup writes no history), its ASSIGNED row stays.
          {
            summary: "Move the office VPN to the new gateway",
            issueType: "TASK",
            status: "IN_PROGRESS",
            priority: "MEDIUM",
            assigneeId: null,
            reporterId: MOCK_DELETED_ACCOUNT_ID,
            story: [
              { minutesAfter: 10, kind: "history", eventType: "ASSIGNED", actorId: sofia, payload: { previousAssigneeId: null, assigneeId: MOCK_DELETED_ACCOUNT_ID } },
              { minutesAfter: 30, kind: "history", eventType: "TRANSITIONED", actorId: MOCK_DELETED_ACCOUNT_ID, payload: { from: "TODO", to: "IN_PROGRESS" } },
              { minutesAfter: 35, kind: "comment", authorId: MOCK_DELETED_ACCOUNT_ID, body: "The new gateway takes the old client profiles. Testing with two laptops first." },
              {
                minutesAfter: 50,
                kind: "attachment",
                uploadedBy: MOCK_DELETED_ACCOUNT_ID,
                fileName: "vpn-client-profiles.txt",
                contentType: "text/plain",
                sizeBytes: 1824,
                checksum: "6512bd43d9caa6e02c990b0a82652dca",
              },
              { minutesAfter: 70, kind: "worklog", authorId: MOCK_DELETED_ACCOUNT_ID, minutes: 120, workDate: "2026-06-09", comment: "Both laptops connect." },
              { minutesAfter: 90, kind: "worklog", authorId: MOCK_FORMER_ACCOUNT_ID, minutes: 30, workDate: "2026-06-09", comment: null },
              { minutesAfter: 120, kind: "comment", authorId: anna, body: "Thanks — I will roll it out to the rest of the floor." },
            ],
          },
        ],
      },
    ],
  },
  [MOCK_TENANT_IDS.umbrella]: {
    keep: [],
    add: [
      {
        id: MOCK_TENANT_PROJECT_IDS.umbrellaResearch,
        key: "RND",
        name: "Research",
        createdAt: "2026-06-09T09:03:00Z",
        members: [[tom, "ADMIN"], [priya, "ADMIN"]],
        issues: [],
      },
    ],
    // TAS-556: the owner's two notices — the catalogue's new terms for Team
    // (Plan, §4.40) and the renewal that is due (Billing, §4.52). English, as
    // every mock sample is; develop's billing-service words them in Russian.
    notices: [
      {
        type: "PLAN_TERMS_NOTICE",
        title: "Your plan's terms are changing soon",
        body: "Open the company's plan settings.",
        recipientId: tom,
        createdAt: "2026-11-30T09:00:00Z",
      },
      {
        type: "BILLING_NOTICE",
        title: "Your plan needs renewing",
        body: "Open the company's billing settings.",
        recipientId: tom,
        createdAt: "2026-12-01T09:00:00Z",
      },
    ],
  },
  [MOCK_TENANT_IDS.hooli]: {
    keep: [],
    add: [
      {
        id: MOCK_TENANT_PROJECT_IDS.hooliSearch,
        key: "HOO",
        name: "Hooli Search",
        createdAt: "2026-06-09T09:04:00Z",
        members: [[priya, "ADMIN"], [sofia, "MEMBER"]],
        issues: [
          {
            summary: "Middle-out compression benchmark",
            issueType: "TASK",
            status: "TODO",
            priority: "MEDIUM",
            assigneeId: sofia,
            reporterId: priya,
          },
        ],
      },
    ],
  },
  // TAS-508: an issue assigned to Dana, so a deletion's unassigning can be seen.
  [MOCK_TENANT_IDS.piedPiper]: {
    keep: [],
    add: [
      {
        id: MOCK_TENANT_PROJECT_IDS.piedPiperCompression,
        key: "PIP",
        name: "Compression",
        createdAt: "2026-06-09T09:06:00Z",
        members: [[mark, "ADMIN"], [dana, "MEMBER"]],
        issues: [
          {
            summary: "Benchmark the middle-out codec on video",
            issueType: "TASK",
            status: "IN_PROGRESS",
            priority: "MEDIUM",
            assigneeId: dana,
            reporterId: mark,
          },
        ],
      },
    ],
  },
  [MOCK_TENANT_IDS.longName]: {
    keep: [],
    add: [
      {
        id: MOCK_TENANT_PROJECT_IDS.longNameProject,
        key: "LNG",
        name: "Fulfilment",
        createdAt: "2026-06-09T09:05:00Z",
        members: [[priya, "ADMIN"], [sofia, "MEMBER"]],
        issues: [
          {
            summary: "Label printer queue stalls after 500 jobs",
            issueType: "BUG",
            status: "TODO",
            priority: "HIGH",
            assigneeId: null,
            reporterId: priya,
          },
        ],
      },
    ],
  },
  // TAS-514: Cyberdyne's one project, so the company has a Projects page to land on.
  [MOCK_TENANT_IDS.cyberdyne]: {
    keep: [],
    add: [
      {
        id: MOCK_TENANT_PROJECT_IDS.cyberdyneSkynet,
        key: "SKY",
        name: "Skynet",
        createdAt: "2026-10-02T09:00:00Z",
        members: [[tom, "ADMIN"], [priya, "MEMBER"]],
        issues: [
          {
            summary: "Pay the renewal by bank transfer",
            issueType: "TASK",
            status: "TODO",
            priority: "MEDIUM",
            assigneeId: tom,
            reporterId: tom,
          },
        ],
      },
    ],
  },
  // TAS-516: Soylent Corp's one project, so the company opens on something; its state is all on Billing.
  [MOCK_TENANT_IDS.soylent]: {
    keep: [],
    add: [
      {
        id: MOCK_TENANT_PROJECT_IDS.soylentFood,
        key: "FOOD",
        name: "Food supply",
        createdAt: "2026-09-24T09:00:00Z",
        members: [[tom, "ADMIN"], [priya, "MEMBER"]],
        issues: [
          {
            summary: "Plan the quarterly menu",
            issueType: "TASK",
            status: "TODO",
            priority: "MEDIUM",
            assigneeId: tom,
            reporterId: tom,
          },
        ],
      },
    ],
  },
};

const EMPTY_SEED: MockTenantSeed = { keep: [], add: [] };

/** The two ends that close a company to new sessions in this mock (blueprint silent, ask A2). */
const CLOSED_LIFECYCLES: ReadonlySet<string> = new Set(["AUTO_CLOSED", "OWNER_CANCELLED", "DELETING"]);

export interface MockTenantServerOptions {
  storage: Storage;
  /** The account directory and the account's own routes: the store sign-in checks passwords against. */
  accountStore: MockTaskaStore;
  /** Base latency of a session route, ms (default 80); data routes keep the store's own. Tests pass 0. */
  latencyMs?: number;
  /** The clock, for tests. */
  now?: () => number;
  /**
   * TAS-513: the stand-in payment page's address for a checkout's token — the
   * app's own `/mock-checkout/{token}`, in the build's routing scheme.
   */
  checkoutUrl?: (token: string) => string;
}

const defaultCheckoutUrl = (token: string) =>
  new URL(`/mock-checkout/${encodeURIComponent(token)}`, globalThis.location?.origin ?? "http://localhost").href;

export class MockTenantServer {
  /** Private refund explanations exist only in this page, never in persisted records or receipts. */
  private readonly refundReasons = new Map<string, string>();
  private readonly storage: Storage;
  private readonly accountStore: MockTaskaStore;
  private readonly latencyMs: number;
  private readonly now: () => number;
  private readonly checkoutUrl: (token: string) => string;
  /** This page's company stores, built on first use from `TENANT_SEEDS`. */
  private readonly stores = new Map<string, MockTaskaStore>();
  /** Used only when `storage` refuses (a locked-down profile): the state then lives as long as the page. */
  private memory: ServerState | null = null;
  /** The `cleared` and `granted` entries each of this page's company stores has applied, by `seq` (TAS-502, TAS-503). */
  private readonly appliedClears = new Map<string, Set<number>>();
  /** The accounts invitations created, as of the last load — what a company store built later adopts (TAS-503). */
  private knownAccounts: readonly StoredAccount[] = [];
  /** TAS-531: the deletions as last loaded — what a company store built between loads applies. */
  private knownDeletions: readonly StoredProjectDeletion[] = [];
  /**
   * A new issue's receipts, `{tenant}:{actor}:{key}` (TAS-528, H1): the body's
   * hash and the issue it made. In this page's memory, as the stores' issues
   * are — a reload forgets both.
   */
  private readonly issueReceipts = new Map<string, { hash: string; answer: unknown }>();
  /** TAS-556: the comment and work-log writes' receipts, by `{company}:{account}:{operation}:{key}` — this page's memory. */
  private readonly subresourceReceipts = new Map<string, { hash: string; answer: unknown }>();
  /** TAS-509: the creates' secret receipts — this page's memory, never the shared state (`TokenReceipt`). */
  private readonly tokenReceipts = new Map<string, TokenReceipt>();

  constructor(options: MockTenantServerOptions) {
    this.storage = options.storage;
    this.accountStore = options.accountStore;
    this.latencyMs = options.latencyMs ?? 80;
    this.now = options.now ?? Date.now;
    this.checkoutUrl = options.checkoutUrl ?? defaultCheckoutUrl;
    // Nina is today's seed's BLOCKED account; here she is the account without
    // a company, so she has to be able to sign in.
    this.accountStore.overrideAccountStatus(MOCK_ACCOUNT_IDS.nina, "ACTIVE");
    // TAS-556: the companies build's stores answer as the trusted profile does.
    this.accountStore.useNativeProfile(null);
    // TAS-508: the companies build's own people, and the accounts already
    // deleted in this browser — a sign-up, which asks the account store
    // directly, must find a deleted address free from the first operation on.
    for (const account of Object.values(MOCK_COMPANIES_ACCOUNTS)) this.accountStore.addCompaniesAccount(account);
    this.syncAccounts();
  }

  /** The blueprint routes the session layer sends — TAS-500's five, and TAS-501's creation routes. */
  transport(): B2bTransport {
    return {
      startWebSession: (input, key) => this.startWebSession(input, key),
      refreshWebSession: (refreshToken, key) => this.refreshWebSession(refreshToken, key),
      verifyAdminMfa: (challengeId, code, key) => this.verifyAdminMfa(challengeId, code, key),
      resendAdminMfa: (challengeId, key) => this.resendAdminMfa(challengeId, key),
      listTenants: (bearer, params) => this.listTenants(bearer, params),
      listAdministrativeTenants: (bearer, params) => this.listAdministrativeTenants(bearer, params),
      createTenantSession: (bearer, tenantId, key) => this.createTenantSession(bearer, tenantId, key),
      revokeTenantSession: (bearer, tenantSessionId) => this.revokeTenantSession(bearer, tenantSessionId),
      revokeWebSession: (bearer, key) => this.revokeWebSession(bearer, key),
      listBillingPlans: (params) => this.listBillingPlans(params),
      createTenant: (bearer, input, key) => this.createTenant(bearer, input, key),
      getTenant: (bearer, tenantId) => this.getTenant(bearer, tenantId),
      createTenantDeletionChallenge: (bearer, tenantId, channel, key) => this.createTenantDeletionChallenge(bearer, tenantId, channel, key),
      deleteTenant: (bearer, tenantId, body, version, key) => this.deleteTenant(bearer, tenantId, body, version, key),
      getTenantOperation: (bearer, tenantId, operationId) => this.getTenantOperation(bearer, tenantId, operationId),
      cancelTenantCreation: (bearer, tenantId, version, key) => this.cancelTenantCreation(bearer, tenantId, version, key),
      listTenantMembers: (bearer, tenantId, params) => this.listTenantMembers(bearer, tenantId, params),
      setTenantMemberRole: (bearer, tenantId, userId, role, version, key) =>
        this.setTenantMemberRole(bearer, tenantId, userId, role, version, key),
      setTenantMemberState: (bearer, tenantId, userId, memberState, version, key) =>
        this.setTenantMemberState(bearer, tenantId, userId, memberState, version, key),
      removeTenantMember: (bearer, tenantId, userId, version, key) => this.removeTenantMember(bearer, tenantId, userId, version, key),
      leaveTenant: (bearer, tenantId, key) => this.leaveTenant(bearer, tenantId, key),
      listTenantInvitations: (bearer, tenantId, params) => this.listTenantInvitations(bearer, tenantId, params),
      createTenantInvitation: (bearer, tenantId, input, key) => this.createTenantInvitation(bearer, tenantId, input, key),
      resendTenantInvitation: (bearer, tenantId, invitationId, key) => this.resendTenantInvitation(bearer, tenantId, invitationId, key),
      revokeTenantInvitation: (bearer, tenantId, invitationId, version, key) =>
        this.revokeTenantInvitation(bearer, tenantId, invitationId, version, key),
      getTenantQuotas: (bearer, tenantId) => this.getTenantQuotas(bearer, tenantId),
      renameTenant: (bearer, tenantId, name, version, key) => this.renameTenant(bearer, tenantId, name, version, key),
      pauseTenant: (bearer, tenantId, version, key) => this.pauseTenant(bearer, tenantId, version, key),
      resumeTenant: (bearer, tenantId, version, key) => this.resumeTenant(bearer, tenantId, version, key),
      transferTenantOwnership: (bearer, tenantId, newOwnerUserId, version, key) =>
        this.transferTenantOwnership(bearer, tenantId, newOwnerUserId, version, key),
      getSubscription: (bearer, tenantId) => this.getSubscription(bearer, tenantId),
      getEntitlement: (bearer, tenantId) => this.getEntitlement(bearer, tenantId),
      getBillingProfile: (bearer, tenantId) => this.getBillingProfile(bearer, tenantId),
      putBillingProfile: (bearer, tenantId, buyer, version, key) => this.putBillingProfile(bearer, tenantId, buyer, version, key),
      listInvoices: (bearer, tenantId, params) => this.listInvoices(bearer, tenantId, params),
      getInvoice: (bearer, tenantId, invoiceId) => this.getInvoice(bearer, tenantId, invoiceId),
      createCheckout: (bearer, tenantId, invoiceId, returnTarget, key) => this.createCheckout(bearer, tenantId, invoiceId, returnTarget, key),
      getCheckout: (bearer, tenantId, checkoutId) => this.getCheckout(bearer, tenantId, checkoutId),
      getInvoiceDocument: (bearer, tenantId, invoiceId) => this.getInvoiceDocument(bearer, tenantId, invoiceId),
      requestFullSubscriptionRefund: (bearer, tenantId, input, key) => this.requestFullSubscriptionRefund(bearer, tenantId, input, key),
      listRefunds: (bearer, tenantId, params) => this.listRefunds(bearer, tenantId, params),
      listDisputes: (bearer, tenantId, params) => this.listDisputes(bearer, tenantId, params),
      getTenantCapabilities: (bearer, tenantId) => this.getTenantCapabilities(bearer, tenantId),
      getProjectTaskQuota: (bearer, tenantId, projectId) => this.getProjectTaskQuota(bearer, tenantId, projectId),
      deleteProjectIrreversibly: (bearer, tenantId, projectId, version, keyText, key) =>
        this.deleteProjectIrreversibly(bearer, tenantId, projectId, version, keyText, key),
      requestPasswordRecovery: (body, key) => this.requestPasswordRecovery(body, key),
      completePasswordRecovery: (body, key) => this.completePasswordRecovery(body, key),
      changeAccountPassword: (bearer, body, key) => this.changeAccountPassword(bearer, body, key),
      requestAccountEmailChange: (bearer, body, key) => this.requestAccountEmailChange(bearer, body, key),
      resendAccountEmailChange: (bearer, challengeId, key) => this.resendAccountEmailChange(bearer, challengeId, key),
      confirmAccountEmailChange: (bearer, body, key) => this.confirmAccountEmailChange(bearer, body, key),
      getAccountDeletionPrerequisites: (bearer) => this.getAccountDeletionPrerequisites(bearer),
      createAccountDeletionChallenge: (bearer, body, key) => this.createAccountDeletionChallenge(bearer, body, key),
      deleteAccount: (bearer, body, key) => this.deleteAccount(bearer, body, key),
      createTenantExport: (bearer, tenantId, input, key) => this.createTenantExport(bearer, tenantId, input, key),
      getTenantExport: (bearer, tenantId, exportId) => this.getTenantExport(bearer, tenantId, exportId),
      downloadTenantExport: (bearer, tenantId, exportId, signal, onProgress) =>
        this.downloadTenantExport(bearer, tenantId, exportId, signal, onProgress),
      listTenantActivity: (bearer, tenantId, params) => this.listTenantActivity(bearer, tenantId, params),
      previewTenantInvitation: (token, key) => this.previewTenantInvitation(token, key),
      acceptTenantInvitation: (bearer, body, key) => this.acceptTenantInvitation(bearer, body, key),
      createTenantPersonalToken: (bearer, body, key) => this.createTenantPersonalToken(bearer, body, key),
      approveTenantOAuthGrant: (bearer, body, key) => this.approveTenantOAuthGrant(bearer, body, key),
      changeSubscriptionPlan: (bearer, tenantId, input, version, key) => this.changeSubscriptionPlan(bearer, tenantId, input, version, key),
      cancelSubscriptionRenewal: (bearer, tenantId, version, key) => this.setRenewalCancelled(bearer, tenantId, true, version, key),
      resumeSubscriptionRenewal: (bearer, tenantId, version, key) => this.setRenewalCancelled(bearer, tenantId, false, version, key),
      setAutopayConsent: (bearer, tenantId, consent, version, key) => this.setAutopayConsent(bearer, tenantId, consent, version, key),
    };
  }

  /**
   * `X-Admin-Scope` as `GatewayContextFactory` reads it (TAS-592, §4.59 R12):
   * present — only `PLATFORM`, only on a platform route (a retry of `auth`,
   * `issue` or `project`), only from a `WEB_GLOBAL` session opened with the
   * administrator's code (here: `mfaVerified`, which only a GLOBAL_ADMIN's
   * session carries); absent — a `WEB_GLOBAL` session's platform reads are
   * refused. And a session without a company retries `auth` alone: the events
   * of `project` and `issue` belong to a company, so the platform's scope does
   * not reach them (`AdminAuditAccess.retry`). Every refusal is 403
   * `ADMIN_SCOPE_DENIED`.
   */
  private checkAdminScope(state: ServerState, bearer: string, operation: string, args: readonly unknown[], adminScope: string | undefined): void {
    const session = this.sessionOf(state, bearer, "legacy");
    const platformRoute =
      ADMIN_SCOPE_ROUTES.has(operation) && (operation !== "retryOutboxEvent" || ["auth", "issue", "project"].includes(String(args[0])));
    if (adminScope !== undefined) {
      if (adminScope !== "PLATFORM" || !platformRoute || session.kind !== "WEB_GLOBAL" || session.mfaVerified !== true) throw adminScopeDenied();
      if (operation === "retryOutboxEvent" && args[0] !== "auth") throw adminScopeDenied();
      return;
    }
    if (session.kind === "WEB_GLOBAL" && platformRoute) throw adminScopeDenied();
  }

  applyManagementAccounts(store: MockTaskaStore): void {
    try {
      const management = JSON.parse(this.storage.getItem(MANAGEMENT_MOCK_KEY) ?? "{}");
      for (const [id, row] of Object.entries(management.accounts ?? {})) {
        store.applyManagementAccount(id, row as { role: string; state: string; version: string }, management.blockedFrom?.[id]);
      }
    } catch { /* An unreadable optional mock record never grants access. */ }
  }

  managementRevokeAccess(userId: string): void {
    this.write(state => {
      for (const session of state.sessions.filter(row => row.userId === userId && row.parentId === undefined)) this.revokeFamily(state, session);
    });
  }

  /** Management and product share immutable plan versions in the mock backend storage. */
  private configuration(): { plans?: MockPlan[]; flags?: Array<Record<string, unknown>> } {
    return JSON.parse(this.storage.getItem(MANAGEMENT_MOCK_KEY) ?? "{}");
  }

  private plans(): readonly MockPlan[] {
    const versions = new Map(MOCK_PLANS.map(plan => [plan.id, plan]));
    for (const plan of this.configuration().plans ?? []) versions.set(plan.id, plan);
    return [...versions.values()];
  }

  private selectablePlans(): readonly MockPlan[] {
    const latest = new Map<string, MockPlan>();
    for (const plan of this.plans().filter(plan => plan.state === "PUBLISHED")) {
      const previous = latest.get(plan.code);
      if (!previous || BigInt(plan.version) > BigInt(previous.version)) latest.set(plan.code, plan);
    }
    return [...latest.values()];
  }

  private planLimitOf(planId: string, kind: string): string | null {
    return planLimitOf(planId, kind, this.plans());
  }

  private seatLimitOf(planId: string): string | null {
    return this.planLimitOf(planId, "SEAT");
  }

  private planPrice(planId: string): StoredMoney {
    return planPrice(planId, this.plans());
  }

  private planLines(planId: string, total: StoredMoney): StoredLine[] {
    return planLines(planId, total, this.plans());
  }

  /** The stored kind decides FREE, never its price. */
  private isFreePlan(planId: string): boolean {
    return this.plans().find(plan => plan.id === planId)?.kind === "FREE";
  }

  private booleanFlag(key: string, fallback: boolean): boolean {
    const flag = (this.configuration().flags ?? DEFAULT_MOCK_FLAGS).find(flag => flag.key === key);
    return flag?.type === "BOOLEAN" && typeof flag.booleanValue === "boolean" ? flag.booleanValue : fallback;
  }

  private durationFlag(key: string, fallback: number): number {
    const flag = (this.configuration().flags ?? DEFAULT_MOCK_FLAGS).find(flag => flag.key === key);
    return flag?.type === "DURATION_SECONDS" && typeof flag.integerValue === "string" ? Number(flag.integerValue) : fallback;
  }

  /** Digest the complete versioned public snapshot, without exposing flag names. */
  private flagConfigurationVersion(): string {
    const flags = (this.configuration().flags ?? DEFAULT_MOCK_FLAGS).map(flag => Object.fromEntries(
      Object.entries(flag).sort(([left], [right]) => left.localeCompare(right)),
    )).sort((left, right) => String(left.key).localeCompare(String(right.key)));
    return sha256Hex(JSON.stringify(flags));
  }

  private exportEnabled(): boolean {
    return this.hooks().exportEnabled ?? this.booleanFlag("EXPORT", true);
  }

  private creationWindowMs(): number {
    return this.durationFlag("UNPAID_CREATION_WINDOW_SECONDS", CREATION_WINDOW_MS / 1000) * 1000;
  }

  managementPlans(): Record<string, unknown>[] {
    return MOCK_PLANS.filter(plan => plan.state === "PUBLISHED").map(plan => structuredClone(plan) as unknown as Record<string, unknown>);
  }

  managementCompanies(): Record<string, unknown>[] {
    return this.read(state => state.tenants.map(tenant => this.wireTenant(tenant) as Record<string, unknown>));
  }

  /** The self-service deletion's own check (`deletionBlockers`), for the administrative one: the only active admin of a company. */
  managementLastCompanyAdmin(userId: string): boolean {
    return this.read(state => this.deletionBlockers(state, userId).lastAdmin.length > 0);
  }

  managementPlatformBlock(id: string, enabled: boolean): Record<string, unknown> {
    return this.write(state => {
      const tenant = state.tenants.find(row => row.id === id);
      if (!tenant || tenant.lifecycle === "DELETED") throw problem(404, "TENANT_NOT_FOUND", "Company not found");
      if (tenant.lifecycle === "DELETING") throw problem(409, "INVALID_STATE", "Company is being deleted");
      if (tenant.restrictions.includes("PLATFORM_BLOCK") !== enabled) {
        setRestriction(tenant, "PLATFORM_BLOCK", enabled);
      }
      return this.wireTenant(tenant) as Record<string, unknown>;
    });
  }

  /**
   * `GET /admin/accounts/{userId}` (TAS-592, §4.59 R12) over Taska Admin's
   * store: `AdminAccountDto`, or 404 `RESOURCE_NOT_FOUND`. The session's check
   * is `serve`'s, as the console's other routes.
   */
  administrativeFinanceCompanies(): import("../adminFinance").FinanceCompany[] {
    return this.read(state => state.tenants.filter(t => t.lifecycle !== "DELETED").map(t => ({
      id: t.id, name: t.name, lifecycle: t.lifecycle, restrictions: [...t.restrictions],
    })));
  }

  getGlobalAccount(store: MockTaskaStore, userId: string): { userId: string; role: string; state: string; version: string } {
    const account = UUID_PATTERN.test(userId) ? store.globalAccount(userId) : null;
    if (account === null) throw problem(404, "RESOURCE_NOT_FOUND", "Account not found");
    try {
      const row = JSON.parse(this.storage.getItem(MANAGEMENT_MOCK_KEY) ?? "{}").accounts?.[userId];
      if (row?.state === "DELETED") return { ...account, state: "DELETED", version: row.version };
    } catch { /* Optional management state does not create an account. */ }
    return account;
  }

  /**
   * `POST /admin/accounts/{userId}/actions` with `BLOCK` or `UNBLOCK` (TAS-592,
   * §4.59 R12), in `GlobalAccountController` and `GlobalAccountStore` order:
   * the headers and the body (400 `VALIDATION_FAILED` — a UUID key, a quoted
   * version, `confirmed: true`, a reason), the account (404), the version (412
   * `VERSION_CONFLICT`), the state (409 `INVALID_STATE`), the last active
   * platform administrator (409 `LAST_ADMIN`). `refuseNext.changeGlobalAccount`
   * answers once after the read — a 412 there is the account changing between
   * Taska Admin's read and its write.
   */
  changeGlobalAccount(
    store: MockTaskaStore,
    userId: string,
    body: { action?: unknown; reason?: unknown; confirmed?: unknown },
    ifMatch: string,
    key: string,
  ): { userId: string; role: string; state: string; version: string } {
    const quoted = /^"([1-9][0-9]{0,18})"$/.exec(ifMatch);
    const reason = typeof body.reason === "string" ? body.reason : "";
    if (!UUID_PATTERN.test(key) || quoted === null || body.confirmed !== true || reason.trim() === "" || reason.length > 1000) {
      throw problem(400, "VALIDATION_FAILED", "Invalid account command");
    }
    if (body.action !== "BLOCK" && body.action !== "UNBLOCK") throw problem(400, "VALIDATION_FAILED", "Invalid account command");
    const before = this.getGlobalAccount(store, userId);
    const refused = this.takeRefusal("changeGlobalAccount");
    if (refused) throw refused;
    if (quoted[1] !== before.version) throw problem(412, "VERSION_CONFLICT", "VERSION_CONFLICT");
    if (before.state === "DELETED") throw problem(409, "INVALID_STATE", "The account was deleted");
    const refusal = store.changeGlobalAccountState(userId, body.action);
    if (refusal !== null) throw problem(409, refusal, refusal);
    const after = this.getGlobalAccount(store, userId);
    this.managementRevokeAccess(userId);
    const raw = this.storage.getItem(MANAGEMENT_MOCK_KEY);
    if (raw) {
      const management = JSON.parse(raw);
      management.accounts[userId] = after;
      management.blockedFrom ??= {};
      if (body.action === "BLOCK") management.blockedFrom[userId] = before.state;
      else delete management.blockedFrom[userId];
      this.storage.setItem(MANAGEMENT_MOCK_KEY, JSON.stringify(management));
    }
    return after;
  }

  /**
   * One data call: the bearer checked against `kind`, then `run` on the store
   * it opens — the company's for a company route, the account's for the
   * account's own — signed in as the bearer's account.
   *
   * Since TAS-512 three company writes meet the plan's quotas here, after the
   * session's check (a restriction is `READ_ONLY` first) and before the store
   * writes (api-contract-guard §5): `createIssue` — see `createIssueOnce`;
   * `createProject` — 422 when `used + 1 > limit`; `createAttachmentUploadUrl`
   * — 422 when `used + reserved + size > limit`. `args` are the method's.
   */
  async serve<T>(
    bearer: string | null,
    kind: MockRouteKind,
    operation: string,
    run: (store: MockTaskaStore) => Promise<T>,
    args: readonly unknown[] = [],
    /** The request's `X-Admin-Scope` (TAS-592, §4.59 R12) — what the client named, or nothing. */
    adminScope?: string,
  ): Promise<T> {
    await this.delay(operation, 0);
    const deleted = this.deletedAccountIds();
    const { grant, members, cleared } = this.read((state) => {
      // The gateway's check, before anything a service says (`TENANT_REQUIRED` and the rest).
      if (bearer) this.checkAdminScope(state, bearer, operation, args, adminScope);
      const granted = this.authorize(state, bearer, kind, operation);
      const tenantId = granted.tenantId;
      // The company's directory is its active members (TENANT_DIRECTORY, backend TAS-321).
      const active =
        tenantId === null
          ? null
          : new Set(
              state.memberships
                .filter((item) => item.tenantId === tenantId && this.membershipState(state, tenantId, item.userId) === "ACTIVE")
                .map((item) => item.userId),
            );
      return { grant: granted, members: active, cleared: tenantId === null ? [] : this.memberChangesOf(state, tenantId) };
    });
    // The administrative role recheck can fail after session admission, just as a real profile read can.
    if (kind === "account" && grant.tenantId === null && operation === "getCurrentUser") {
      const refusal = this.takeRefusal(operation);
      if (refusal) throw refusal;
    }
    // TAS-509: the account's tokens and connections are the server's, shared
    // by every tab, rather than this page's account store's.
    if (kind === "account" && SHARED_ACCOUNT_OPERATIONS.has(operation)) {
      if (this.latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, this.latencyMs));
      return this.accountIntegration(operation, grant.userId, args) as T;
    }
    const store = kind === "account" || grant.tenantId === null ? this.accountStore : this.tenantStore(grant.tenantId);
    if (grant.tenantId !== null && store !== this.accountStore) this.applyMemberChanges(grant.tenantId, cleared);
    store.setAdministrativeAccess(grant.administrative === true ? grant.userId : null);
    if (!store.restoreSession(grant.userId)) throw problem(401, "AUTHENTICATION_REQUIRED", "Invalid session");
    store.notificationPreferences.channelsOff = new Set(
      (this.hooks().notificationChannelsOff ?? []).filter(
        (channel): channel is MockNotificationChannel => channel === "IN_APP" || channel === "EMAIL" || channel === "TELEGRAM",
      ),
    );
    if (store !== this.accountStore) store.scopeDirectory(members);
    store.markDeletedAccounts(deleted);
    if (grant.tenantId === null || store === this.accountStore) {
      const passwordSet = PROFILE_OPERATIONS.has(operation) ? this.hookedPasswordSet(grant.userId) : null;
      if (passwordSet === null) return run(store);
      return { ...((await run(store)) as object), passwordSet } as T;
    }
    // TAS-531: from the deletion's 202 every route that names the project answers the store's 404.
    if (typeof args[0] === "string") store.refuseDeletingProject(args[0]);
    if (operation === "createIssue") return this.createIssueOnce(grant.tenantId, grant.userId, args, store, run);
    const subresource = Object.hasOwn(SUBRESOURCE_WRITES, operation) ? SUBRESOURCE_WRITES[operation] : undefined;
    if (subresource !== undefined) return this.subresourceWriteOnce(grant.tenantId, grant.userId, operation, subresource, args, run, store);
    const counted = this.meetQuota(grant.tenantId, operation, args, store, grant.administrative === true);
    const answer = await run(store);
    counted?.();
    if (operation === "listProjectsWithDeletions") return this.withProjectDeletions(grant.tenantId, grant.userId, answer) as T;
    return answer;
  }

  /**
   * `GET /projects`' `deletions` (TAS-592, DESIGN.md §4.59 R9; develop
   * `38459ba2`, the contract's `listMyProjects`): the company's deletions not
   * yet done — `RUNNING`, its `failureCode` while it retries, or
   * `MANUAL_REVIEW` — shown to the one who asked for it and to the company's
   * admins and owner, to nobody else. The key is the project's (the one the
   * deletion confirmed); the name is left out, as the contract allows.
   */
  private withProjectDeletions(tenantId: string, userId: string, answer: unknown): unknown {
    const deletions = this.read((state) => {
      const tenant = state.tenants.find((item) => item.id === tenantId);
      const role = state.memberships.find((item) => item.tenantId === tenantId && item.userId === userId)?.role;
      const admin = tenant?.ownerId === userId || role === "TENANT_ADMIN";
      return state.projectDeletions.flatMap((deletion) => {
        if (deletion.tenantId !== tenantId || deletion.phase !== "DELETING") return [];
        if (deletion.actorId !== userId && !admin) return [];
        const operation = state.operations.find((item) => item.id === deletion.operationId);
        if (operation === undefined || (operation.state !== "RUNNING" && operation.state !== "MANUAL_REVIEW")) return [];
        return [
          {
            projectId: deletion.projectId,
            projectKey: deletion.keyText,
            name: null,
            operationId: deletion.operationId,
            state: operation.state,
            failureCode: operation.failureCode ?? null,
          },
        ];
      });
    });
    return { ...(answer as object), deletions };
  }

  /**
   * `POST /projects/{p}/issues` in the companies build (TAS-512, TAS-528,
   * api-contract-guard §6 rules 7–8, M2), after the session's check: a
   * `refuseNext` hook; the project's own checks — the store's 404, then the
   * archive, **before** the counter, as develop checks the lifecycle before
   * `allocate`; then the key's receipt — the same key with the same body
   * answers the issue it made and counts nothing, with another body 409
   * `IDEMPOTENCY_CONFLICT`; then the lifetime counter at or over a finite
   * `TASK_LIFETIME` is a `Problem` since develop `55021b13` (TAS-562 BLK-8;
   * a legacy 400 `FAILED_PRECONDITION` under TAS-556) — 422 `QUOTA_EXCEEDED`,
   * `details` `{code: QUOTA_EXCEEDED, quotaKind, quotaLimit, quotaUsed}`, no
   * reasons. A stored issue
   * moves the counter up and keeps its receipt; a refusal keeps none, so a
   * refused body may be sent again with the same key. Receipts live in this
   * page's memory, as its stores' issues do. `loseAnswer` drops the answer
   * once it is stored.
   */
  private async createIssueOnce<T>(
    tenantId: string,
    userId: string,
    args: readonly unknown[],
    store: MockTaskaStore,
    run: (store: MockTaskaStore) => Promise<T>,
  ): Promise<T> {
    const refusal = this.takeRefusal("createIssue");
    if (refusal) throw refusal;
    const projectId = typeof args[0] === "string" ? args[0] : "";
    store.refuseIssueCreateLifecycle(projectId);
    const key = typeof args[2] === "string" && args[2] !== "" ? `${tenantId}:${userId}:${args[2]}` : null;
    const hash = issueCreateHash(projectId, args[1]);
    const receipt = key === null ? undefined : this.issueReceipts.get(key);
    if (receipt !== undefined) {
      if (receipt.hash !== hash) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
      if (this.takeLostAnswer("createIssue")) throw new TypeError("Failed to fetch");
      return receipt.answer as T;
    }
    this.read((state) => {
      const planVersionId = state.tenants.find((item) => item.id === tenantId)?.subscription.planVersionId ?? "";
      const limit = this.planLimitOf(planVersionId, "TASK_LIFETIME");
      const used = this.lifetimeCount(state, tenantId, projectId);
      // A `Problem` since develop `55021b13`: 422 `QUOTA_EXCEEDED`, the counter in `details`.
      if (limit !== null && BigInt(used) >= BigInt(limit)) {
        throw new MockProblemError(422, "QUOTA_EXCEEDED", "QUOTA_EXCEEDED", [], null, [], {
          code: "QUOTA_EXCEEDED",
          quotaKind: "TASK_LIFETIME",
          quotaLimit: String(limit),
          quotaUsed: String(used),
        });
      }
    });
    const answer = await run(store);
    this.write((state) => {
      state.taskLifetime[projectId] = { tenantId, count: this.lifetimeCount(state, tenantId, projectId) + 1 };
    });
    if (key !== null) this.issueReceipts.set(key, { hash, answer });
    if (this.takeLostAnswer("createIssue")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * A comment or work-log write in the trusted profile (TAS-556, develop
   * `51aeb232`: the gateway's `IssueSubresourceScope`, then issue-service's
   * `TenantIssueSubresourceApi` and its store), after the session's check:
   *
   * 1. the key — none is 400 `BAD_REQUEST` "IDEMPOTENCY_KEY_REQUIRED", a blank
   *    one or one over 200 characters "INVALID_IDEMPOTENCY_KEY";
   * 2. the key's receipt, by company, account, operation and key — the same
   *    request answers what it answered first, another body is 409
   *    `ALREADY_EXISTS` "IDEMPOTENCY_KEY_REUSED" with `details.code`
   *    `IDEMPOTENCY_KEY_REUSED` (develop `55021b13`);
   * 3. the store's write — where the comment's and the work-log entry's
   *    `If-Match` is checked (409 `ABORTED` "VERSION_CONFLICT", `details.code`
   *    `VERSION_CONFLICT`), an entry gone or another's refused with
   *    `details.code` `RESOURCE_NOT_FOUND` / `RESOURCE_AUTHOR_REQUIRED`, and a
   *    work date past today + 1 refused `INVALID_WORK_DATE`
   *    (`MockTaskaStore.useNativeProfile`).
   *
   * A refusal keeps no receipt, so a refused request may be sent again with
   * the same key. Receipts live in this page's memory, as its stores' content
   * does. Today's build's mock ignores the key and `If-Match`, as the classic
   * profile does.
   */
  private async subresourceWriteOnce<T>(
    tenantId: string,
    userId: string,
    operation: string,
    keyAt: number,
    args: readonly unknown[],
    run: (store: MockTaskaStore) => Promise<T>,
    store: MockTaskaStore,
  ): Promise<T> {
    const key = args[keyAt];
    if (typeof key !== "string") throw problem(400, "BAD_REQUEST", "IDEMPOTENCY_KEY_REQUIRED");
    if (key.trim() === "" || key.length > 200) throw problem(400, "BAD_REQUEST", "INVALID_IDEMPOTENCY_KEY");
    const receiptKey = `${tenantId}:${userId}:${operation}:${key}`;
    const hash = JSON.stringify(args.filter((_, index) => index !== keyAt));
    const receipt = this.subresourceReceipts.get(receiptKey);
    if (receipt !== undefined) {
      if (receipt.hash !== hash) {
        throw new MockProblemError(409, "ALREADY_EXISTS", "IDEMPOTENCY_KEY_REUSED", [], null, [], { code: "IDEMPOTENCY_KEY_REUSED" });
      }
      return structuredClone(receipt.answer) as T;
    }
    const answer = await run(store);
    this.subresourceReceipts.set(receiptKey, { hash, answer: structuredClone(answer) });
    return answer;
  }

  /** A project's lifetime counter in this company — 0 for one that has created none (TAS-512). Never down. */
  private lifetimeCount(state: ServerState, tenantId: string, projectId: string): number {
    const entry = state.taskLifetime[projectId];
    return entry !== undefined && entry.tenantId === tenantId ? entry.count : 0;
  }

  /**
   * The plan's quota in front of two of the writes that use one (see `serve`;
   * a new issue's is `createIssueOnce`), or `null` for any other operation.
   * Answers what to record once the write has been stored.
   */
  private meetQuota(tenantId: string, operation: string, args: readonly unknown[], store: MockTaskaStore, administrative = false): (() => void) | null {
    const exceeded = (title: string) => problem(422, "QUOTA_EXCEEDED", title);
    const planOf = (state: ServerState) => state.tenants.find((item) => item.id === tenantId)?.subscription.planVersionId ?? "";
    if (operation === "createProject") {
      this.read((state) => {
        const limit = this.planLimitOf(planOf(state), "PROJECT");
        if (!administrative && limit !== null && BigInt(store.projectCount()) + 1n > BigInt(limit)) throw exceeded("The tenant has reached its plan's project limit");
      });
      return () => this.bumpQuotaVersion(tenantId);
    }
    if (operation === "createAttachmentUploadUrl") {
      const input = typeof args[2] === "object" && args[2] !== null ? (args[2] as { sizeBytes?: unknown }) : {};
      const size = typeof input.sizeBytes === "number" && Number.isInteger(input.sizeBytes) && input.sizeBytes > 0 ? BigInt(input.sizeBytes) : 0n;
      this.read((state) => {
        const limit = this.planLimitOf(planOf(state), "STORAGE_BYTES");
        const usage = store.storageUsage();
        if (!administrative && limit !== null && usage.used + usage.reserved + size > BigInt(limit)) throw exceeded("The tenant has reached its plan's storage limit");
      });
      return () => this.bumpQuotaVersion(tenantId);
    }
    if (operation === "confirmAttachmentUpload" || operation === "deleteAttachment" || operation === "archiveProject") {
      return () => this.bumpQuotaVersion(tenantId);
    }
    return null;
  }

  private bumpQuotaVersion(tenantId: string): void {
    this.write((state) => {
      const tenant = state.tenants.find((item) => item.id === tenantId);
      if (tenant) tenant.quotaVersion += 1;
    });
  }

  /* ------------------------------------------------------------ the routes */

  /**
   * `POST /auth/web-sessions`. The password is checked as today's mock checks
   * it (any password for an `ACTIVE` account; a locked account's refusal as
   * it is) — unless TAS-527 has set one for the account, which is then the
   * only one, and an address changed through TAS-527 signs in instead of the
   * old one. A GLOBAL_ADMIN gets an `MfaChallenge` and no session, its code
   * in the stand-in inbox (TAS-510, `adminChallenge`). A locked account is
   * the gateway's Problem: 403 `ACCOUNT_LOCKED` with `details.lockedUntil`
   * since develop `38459ba2` (TAS-592; `SCOPE_DENIED` at `13e240d2`).
   */
  private async startWebSession(input: LoginInput, key: string): Promise<unknown> {
    await this.delay("startWebSession");
    return this.write((state) => {
      const replay = this.replay(state, key, "startWebSession", input.email);
      if (replay !== undefined) return replay;
      try {
        this.accountStore.login(input);
      } catch (error) {
        const { code, details } = apiErrorFacts(error);
        if (code === "UNAUTHENTICATED") throw problem(401, "AUTHENTICATION_REQUIRED", "Invalid credentials");
        // TAS-592 (develop `38459ba2`): 403 `ACCOUNT_LOCKED`, the code in `details` too, with `lockedUntil`.
        if (code === "PERMISSION_DENIED" && details !== null && Object.hasOwn(details, "lockedUntil")) {
          throw new MockProblemError(403, "ACCOUNT_LOCKED", "ACCOUNT_LOCKED", [], null, [], {
            code: "ACCOUNT_LOCKED",
            lockedUntil: details.lockedUntil,
          });
        }
        throw error;
      }
      const user = this.accountStore.currentUser();
      // TAS-527: once a password has been set here, it is the one that signs in.
      const password = this.readAccounts().passwords[user.id];
      if (password !== undefined && password !== digest(input.password)) {
        throw problem(401, "AUTHENTICATION_REQUIRED", "Invalid credentials");
      }
      // A GLOBAL_ADMIN's key is its challenge's attempt id, kept with the
      // challenge (`adminMfaKeys`): no session, so no issuance receipt.
      if (user.globalRole === "GLOBAL_ADMIN") {
        if (!CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
        const userId = user.id;
        const email = user.email;
        return this.accountsWrite((accounts) => this.adminChallenge(accounts, userId, email, key));
      }
      const session: StoredSession = {
        id: uuid(),
        kind: "WEB_GLOBAL",
        userId: user.id,
        expiresAt: this.now() + FAMILY_LIFETIME_MS,
        // TAS-559: an account with no password (`passwordUnset`, none set
        // here) can only have come in through a provider — TAS-426's sign-in,
        // which this mock does not carry — so its session is a SOCIAL one.
        assurance: password === undefined && this.hooks().passwordUnset === true ? "SOCIAL" : "PASSWORD",
        createdAt: this.lifecycleNow(),
      };
      state.sessions.push(session);
      const answer = this.issue(state, session);
      state.receipts[key] = { operation: "startWebSession", hash: input.email, at: this.now(), answer };
      return answer;
    });
  }

  /**
   * TAS-510, the start's answer to a GLOBAL_ADMIN's right password (develop
   * `13e240d2`, `AdminMfaStore`; api-contract-guard §1a, §6). The address
   * first: unconfirmed (the hook) is 403 `MFA_DESTINATION_UNVERIFIED`. Then
   * the key, which is the challenge's attempt id: seen before, its challenge
   * while that is live — no mail; 429 `MFA_RETRY_LATER` until it expires
   * while it is out of attempts; else 401 `INVALID_MFA_CHALLENGE` with why
   * (`EXPIRED`, `CONSUMED`), so starting again takes a new key. A new key:
   * the account's live challenge if it has one (same id, code and attempts;
   * no mail); 429 `MFA_RETRY_LATER` while its last code went out less than
   * 60 s ago — a verified challenge's included — or, out of attempts, until
   * it expires; else a new challenge, its code mailed to the stand-in inbox.
   * Every 429 names its wait (TAS-592, develop `38459ba2`).
   */
  private adminChallenge(accounts: AccountsState, userId: string, email: string, key: string): unknown {
    if (this.hooks().mfaDestinationUnverified === true) throw accountRefusal(403, "MFA_DESTINATION_UNVERIFIED");
    const at = this.lifecycleNow();
    const seen = accounts.adminMfaKeys[`start:${key}`];
    if (seen !== undefined) {
      const challenge = accounts.adminChallenges[seen.challengeId];
      if (challenge === undefined || challenge.userId !== userId) throw challengeRefusal("STALE");
      if (this.adminChallengeExhausted(challenge)) throw mfaRetryLater(this.secondsUntil(challenge.expiresAt));
      this.adminChallengeCheck(challenge, null);
      return this.adminChallengeView(seen.challengeId, challenge);
    }
    const latest = Object.entries(accounts.adminChallenges)
      .filter(([, challenge]) => challenge.userId === userId)
      .sort(([, a], [, b]) => b.issuedAt - a.issuedAt)[0];
    if (latest !== undefined) {
      const [challengeId, challenge] = latest;
      if (this.adminChallengeLive(challenge)) {
        accounts.adminMfaKeys[`start:${key}`] = { challengeId, at: this.now() };
        return this.adminChallengeView(challengeId, challenge);
      }
      let next = challenge.sentAt + RESEND_WAIT_MS;
      if (this.adminChallengeExhausted(challenge) && challenge.expiresAt > next) next = challenge.expiresAt;
      if (at < next) throw mfaRetryLater(this.secondsUntil(next));
    }
    const challengeId = uuid();
    const code = confirmationCode();
    accounts.adminChallenges[challengeId] = {
      userId,
      email,
      code: digest(code),
      codes: [digest(code)],
      issuedAt: at,
      expiresAt: at + CHALLENGE_TTL_MS,
      sentAt: at,
      attempts: 0,
      resends: 0,
    };
    accounts.adminMfaKeys[`start:${key}`] = { challengeId, at: this.now() };
    this.deliver({ to: email, kind: "ADMIN_LOGIN_CODE", code, challengeId });
    return this.adminChallengeView(challengeId, accounts.adminChallenges[challengeId]);
  }

  /** A challenge a code may still confirm: not verified, inside its ten minutes, under five failed attempts. */
  private adminChallengeLive(challenge: AccountsState["adminChallenges"][string]): boolean {
    return challenge.verifiedAt === undefined && challenge.attempts < CHALLENGE_ATTEMPTS && this.lifecycleNow() < challenge.expiresAt;
  }

  /** Out of attempts and not yet expired (`AdminMfaStore.exhausted`). */
  private adminChallengeExhausted(challenge: AccountsState["adminChallenges"][string]): boolean {
    return challenge.verifiedAt === undefined && challenge.attempts >= CHALLENGE_ATTEMPTS && this.lifecycleNow() < challenge.expiresAt;
  }

  /**
   * `AdminMfaStore.rejection` at develop `38459ba2` (TAS-592), for a challenge
   * of an account still a GLOBAL_ADMIN: expired, `EXPIRED`; verified — 409
   * `MFA_ALREADY_VERIFIED` to the verify key that verified it, else
   * `CONSUMED`; out of attempts, `ATTEMPTS_EXHAUSTED`.
   */
  private adminChallengeCheck(challenge: AccountsState["adminChallenges"][string], verifyKey: string | null): void {
    if (this.lifecycleNow() >= challenge.expiresAt) throw challengeRefusal("EXPIRED");
    if (challenge.verifiedAt !== undefined) {
      if (verifyKey !== null && verifyKey === challenge.verifiedKey) throw accountRefusal(409, "MFA_ALREADY_VERIFIED");
      throw challengeRefusal("CONSUMED");
    }
    if (challenge.attempts >= CHALLENGE_ATTEMPTS) throw challengeRefusal("ATTEMPTS_EXHAUSTED");
  }

  /** Whole seconds from the lifecycle clock to `at`, rounded up, never below one (a 429's `Retry-After`). */
  private secondsUntil(at: number): number {
    return Math.max(1, Math.ceil((at - this.lifecycleNow()) / 1000));
  }

  /**
   * `MfaChallenge`: the deadline as issued, the server's mask, the resends
   * left (TAS-592) and the wait before a resend from now, rounded up — 0 once
   * none are left, as `AdminMfaStore.response` answers it.
   */
  private adminChallengeView(challengeId: string, challenge: AccountsState["adminChallenges"][string]) {
    const resendsRemaining = Math.max(0, EMAIL_RESENDS - challenge.resends);
    return {
      challengeId,
      purpose: "ADMIN_LOGIN",
      expiresAt: new Date(challenge.expiresAt).toISOString(),
      delivery: "EMAIL",
      maskedDestination: maskEmail(challenge.email),
      retryAfterSeconds:
        resendsRemaining === 0 ? 0 : Math.max(0, Math.ceil((challenge.sentAt + RESEND_WAIT_MS - this.lifecycleNow()) / 1000)),
      resendsRemaining,
    };
  }

  /**
   * The challenge a verify or a resend names, for the account it was issued
   * to while that account is still a GLOBAL_ADMIN; else 401
   * `INVALID_MFA_CHALLENGE` `STALE`, as an unknown id is. Its address
   * confirmed — else 403 `MFA_DESTINATION_UNVERIFIED`, before whether it is
   * still live.
   */
  private adminChallengeOf(accounts: AccountsState, challengeId: string) {
    const challenge = accounts.adminChallenges[challengeId];
    const profile = challenge === undefined ? null : this.accountStore.accountProfile(challenge.userId);
    if (challenge === undefined || profile?.globalRole !== "GLOBAL_ADMIN") throw challengeRefusal("STALE");
    if (this.hooks().mfaDestinationUnverified === true) throw accountRefusal(403, "MFA_DESTINATION_UNVERIFIED");
    return challenge;
  }

  /**
   * TAS-510: `POST /auth/mfa/challenges/{challengeId}/verify` — public. The
   * key canonical (400 `VALIDATION_FAILED`), the code a non-blank string of at
   * most eight characters (400 `VALIDATION_FAILED`) and then exactly eight
   * digits (400 `INVALID_MFA_CODE`) — before the challenge is looked up. Then
   * the challenge's account and address (`adminChallengeOf`: 401, or 403
   * `MFA_DESTINATION_UNVERIFIED`), as develop `13e240d2` locks the user
   * before anything else (`AdminMfaStore.withChallenge`). Then, at develop
   * `38459ba2` (TAS-592), why it can no longer verify (`adminChallengeCheck`:
   * 401 with a reason, or 409 `MFA_ALREADY_VERIFIED` to the key that verified
   * it). A key a wrong code was refused under answers the same refusal and
   * spends nothing; a wrong code spends an attempt — 401 `CODE_MISMATCH` with
   * the attempts left, `ATTEMPTS_EXHAUSTED` at the fifth. The right one
   * verifies the challenge and opens a WEB_GLOBAL session with
   * `mfaVerified`. `loseAnswer` drops the answer after all of it happened.
   */
  private async verifyAdminMfa(challengeId: string, code: string, key: string): Promise<unknown> {
    const operation = "verifyAdminMfa";
    await this.delay(operation);
    if (typeof key !== "string" || !CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
    if (typeof code !== "string" || code.trim() === "") throw accountViolation("code", "REQUIRED");
    if (code.length > 8) throw accountViolation("code", "FORMAT");
    if (!/^[0-9]{8}$/.test(code)) throw accountRefusal(400, "INVALID_MFA_CODE");
    const refusal = this.takeRefusal(operation);
    if (refusal) throw refusal;
    const answer = this.write((state) =>
      this.accountsWrite((accounts) => {
        // The account and its address first — the server locks the user
        // (`AdminMfaStore.lockUser`) before it reads the challenge's keys.
        const challenge = this.adminChallengeOf(accounts, challengeId);
        this.adminChallengeCheck(challenge, key);
        const wrong = (remaining: number) => (remaining === 0 ? challengeRefusal("ATTEMPTS_EXHAUSTED") : challengeRefusal("CODE_MISMATCH", remaining));
        if ((challenge.rejectedKeys ?? []).includes(key)) throw wrong(CHALLENGE_ATTEMPTS - challenge.attempts);
        if (challenge.code !== digest(code)) {
          challenge.attempts += 1;
          challenge.rejectedKeys = [...(challenge.rejectedKeys ?? []), key];
          throw wrong(CHALLENGE_ATTEMPTS - challenge.attempts);
        }
        challenge.verifiedAt = this.lifecycleNow();
        challenge.verifiedKey = key;
        const session: StoredSession = {
          id: uuid(),
          kind: "WEB_GLOBAL",
          userId: challenge.userId,
          expiresAt: this.now() + FAMILY_LIFETIME_MS,
          assurance: "PASSWORD",
          createdAt: this.lifecycleNow(),
          mfaVerified: true,
        };
        state.sessions.push(session);
        return this.issue(state, session);
      }),
    );
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * TAS-510: `POST /auth/mfa/challenges/{challengeId}/resend` — public, no
   * body. The key canonical; one that was accepted before answers the
   * challenge as it now is, with no mail, while it is live. Then the
   * challenge (`adminChallengeOf`); not live, 401 with why; three resends
   * already — 429 `MFA_RETRY_LATER` `RESEND_LIMIT`, no wait; less than 60 s
   * since the last code — the same 429 naming the seconds left (TAS-592,
   * develop `38459ba2`). Else a new code, never an earlier one, mailed; the
   * old one is wrong from now on; the deadline and the attempts stay. A
   * refused resend keeps no key.
   */
  private async resendAdminMfa(challengeId: string, key: string): Promise<unknown> {
    const operation = "resendAdminMfa";
    await this.delay(operation);
    if (typeof key !== "string" || !CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
    const refusal = this.takeRefusal(operation);
    if (refusal) throw refusal;
    const answer = this.accountsWrite((accounts) => {
      const challenge = this.adminChallengeOf(accounts, challengeId);
      this.adminChallengeCheck(challenge, null);
      const seen = accounts.adminMfaKeys[`resend:${key}`];
      if (seen !== undefined && seen.challengeId === challengeId) return this.adminChallengeView(challengeId, challenge);
      if (challenge.resends >= EMAIL_RESENDS) throw mfaRetryLater("RESEND_LIMIT");
      if (this.lifecycleNow() < challenge.sentAt + RESEND_WAIT_MS) throw mfaRetryLater(this.secondsUntil(challenge.sentAt + RESEND_WAIT_MS));
      let code = confirmationCode();
      while (challenge.codes.includes(digest(code))) code = confirmationCode();
      challenge.code = digest(code);
      challenge.codes = [...challenge.codes, challenge.code];
      challenge.resends += 1;
      challenge.sentAt = this.lifecycleNow();
      accounts.adminMfaKeys[`resend:${key}`] = { challengeId, at: this.now() };
      this.deliver({ to: challenge.email, kind: "ADMIN_LOGIN_CODE", code, challengeId });
      return this.adminChallengeView(challengeId, challenge);
    });
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `POST /auth/web-sessions/refresh`, for both families. Single use: the
   * spent token with the same key within 60 s answers the same pair, after
   * that 409 `INVALID_STATE`; with a different key it is a reuse, which
   * revokes the family — an account session with every company session under
   * it. Every other refusal is backend PR #288's one 401 "Invalid session",
   * including a company session whose membership is no longer active (ask A3).
   */
  private async refreshWebSession(refreshToken: string, key: string): Promise<unknown> {
    await this.delay("refreshWebSession");
    return this.write((state) => {
      const entry = state.refresh[refreshToken];
      if (!entry) throw problem(401, "AUTHENTICATION_REQUIRED", "Invalid session");
      const session = state.sessions.find((item) => item.id === entry.sessionId);
      if (!session) throw problem(401, "AUTHENTICATION_REQUIRED", "Invalid session");
      // TAS-510: a GLOBAL_ADMIN's family opened without the code is not renewed
      // — checked before a replay, as `WebSessionStore.rotateLocked` does.
      if (this.adminSessionUncoded(state, session) || (session.administrative && !this.isPlatformAdmin(state, session))) {
        throw problem(401, "TOKEN_REVOKED", "Invalid session");
      }
      if (!this.alive(state, session)) throw problem(401, "TOKEN_REVOKED", "Invalid session");
      if (entry.spentAt !== undefined) {
        if (entry.receipt && entry.receipt.key === key) {
          if (this.now() - entry.receipt.at <= SECRET_RECEIPT_MS) return entry.receipt.answer;
          throw problem(409, "INVALID_STATE", "The refresh was already used");
        }
        this.revokeFamily(state, session);
        throw problem(401, "TOKEN_REVOKED", "Invalid session");
      }
      if (!this.alive(state, session)) throw problem(401, "TOKEN_REVOKED", "Invalid session");
      if (session.kind === "WEB_TENANT" && !session.administrative && this.membershipState(state, session.tenantId ?? "", session.userId) !== "ACTIVE") {
        session.revokedAt = this.now();
        throw problem(401, "TOKEN_REVOKED", "Invalid session");
      }
      const answer = this.issue(state, session);
      entry.spentAt = this.now();
      entry.receipt = { key, at: this.now(), answer };
      return answer;
    });
  }

  /**
   * `GET /tenants`, as the gateway contract at develop `a0499412` has it: the
   * companies the reader is an `ACTIVE` member of, in any lifecycle but
   * `DELETED`, in `(createdAt, id)` order, `limit` 1–100 (default 50), an
   * opaque cursor bound to the reader, `nextCursor` absent at the end. The
   * items carry no `membership` (this build does not read it).
   */
  private async listTenants(bearer: string, params: ListTenantsParams): Promise<unknown> {
    await this.delay("listTenants");
    return this.read((state) => {
      const grant = this.authorizeCommand(state, bearer);
      const limit = params.limit ?? 50;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw problem(400, "VALIDATION_FAILED", "limit must be 1–100");
      const offset = params.cursor === undefined ? 0 : this.readCursor(params.cursor, grant.userId);
      const listed = state.tenants
        .filter((tenant) => tenant.lifecycle !== "DELETED" && this.membershipState(state, tenant.id, grant.userId) === "ACTIVE")
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const items = listed.slice(offset, offset + limit).map((tenant) => this.wireTenant(tenant));
      const next = offset + limit;
      return next < listed.length ? { items, nextCursor: this.writeCursor(next, grant.userId) } : { items };
    });
  }

  /** Separate platform directory: never a membership source. Cursor belongs to this account family and page size. */
  private async listAdministrativeTenants(bearer: string, params: ListTenantsParams): Promise<unknown> {
    await this.delay("listAdministrativeTenants");
    return this.read((state) => {
      const session = this.sessionOf(state, bearer);
      if (session.kind !== "WEB_GLOBAL" || !this.isPlatformAdmin(state, session)) {
        throw problem(403, "SCOPE_DENIED", "Platform access is required");
      }
      const refusal = this.takeRefusal("listAdministrativeTenants");
      if (refusal) throw refusal;
      const limit = params.limit ?? 50;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw problem(400, "VALIDATION_FAILED", "limit must be 1–100");
      const scope = `platform:${session.userId}:${session.id}:${limit}`;
      const after = params.cursor === undefined ? null : this.readPlatformCursor(params.cursor, scope);
      const compare = (a: Pick<StoredTenant, "createdAt" | "id">, b: Pick<StoredTenant, "createdAt" | "id">) =>
        Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      const rows = state.tenants.filter((tenant) => tenant.lifecycle !== "DELETED" && (!after || compare(tenant, after) > 0))
        .sort(compare);
      const items = rows.slice(0, limit).map((tenant) => this.wireTenant(tenant));
      return rows.length > limit ? { items, nextCursor: btoa(JSON.stringify({ kind: "platform-tenants", scope,
        createdAt: rows[limit - 1].createdAt, id: rows[limit - 1].id })) } : { items };
    });
  }

  /**
   * `POST /auth/tenant-sessions`. Who may: an `ACTIVE` member. A company the
   * reader is not in is the same 404 `TENANT_NOT_FOUND` as one that does not
   * exist; a suspended membership is 403 `MEMBERSHIP_INACTIVE`; a deleted
   * company is 404; and **this mock's** answer for a closed one (`AUTO_CLOSED`,
   * `OWNER_CANCELLED`, `DELETING`) is 409 `INVALID_STATE` — the blueprint does
   * not say (ask A2), so the screens render whatever the answer is.
   */
  private async createTenantSession(bearer: string, tenantId: string, key: string): Promise<unknown> {
    await this.delay("createTenantSession");
    return this.write((state) => {
      const grant = this.authorizeCommand(state, bearer);
      if (!UUID_PATTERN.test(tenantId)) throw problem(400, "VALIDATION_FAILED", "tenantId must be a UUID");
      const tenant = state.tenants.find((item) => item.id === tenantId);
      const parent = state.sessions.find((item) => item.id === grant.sessionId);
      const administrative = parent !== undefined && this.isPlatformAdmin(state, parent);
      const membership = this.membershipState(state, tenantId, grant.userId);
      if (!tenant || tenant.lifecycle === "DELETED" || (administrative && tenant.lifecycle === "DELETING") ||
          (!administrative && (membership === null || membership === "REMOVED"))) {
        throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
      }
      if (!administrative && membership !== "ACTIVE") throw problem(403, "MEMBERSHIP_INACTIVE", "Membership is not active");
      if (!administrative && CLOSED_LIFECYCLES.has(tenant.lifecycle)) throw problem(409, "INVALID_STATE", "The company is closed");
      const hash = `${grant.userId}:${grant.sessionId}:${tenantId}:${administrative}`;
      const replay = this.replay(state, key, "createTenantSession", hash);
      if (replay !== undefined) {
        const child = state.sessions.find((item) => item.id === (replay as WireAccessSession).sessionId);
        if (!child || !this.alive(state, child)) throw problem(401, "TOKEN_REVOKED", "Invalid session");
        return replay;
      }
      const session: StoredSession = {
        id: uuid(),
        kind: "WEB_TENANT",
        userId: grant.userId,
        tenantId,
        ...(administrative ? { administrative: true as const, mfaVerified: true as const } : {}),
        parentId: grant.sessionId,
        expiresAt: parent?.expiresAt ?? this.now() + FAMILY_LIFETIME_MS,
      };
      state.sessions.push(session);
      const answer = this.issue(state, session);
      state.receipts[key] = { operation: "createTenantSession", hash, at: this.now(), answer };
      return answer;
    });
  }

  /**
   * `DELETE /auth/tenant-sessions/{id}`: 204 for the reader's own company
   * session, revoked or not; **404 `RESOURCE_NOT_FOUND` for an id that is not
   * one** — the blueprint's (contracts §6). Backend PR #288 answers 401
   * "Invalid session" there instead, which the session layer is written not to
   * read as the account dying.
   */
  private async revokeTenantSession(bearer: string, tenantSessionId: string): Promise<void> {
    await this.delay("revokeTenantSession");
    this.write((state) => {
      const grant = this.authorizeCommand(state, bearer);
      if (!UUID_PATTERN.test(tenantSessionId)) throw problem(400, "VALIDATION_FAILED", "sessionId must be a UUID");
      const session = state.sessions.find(
        (item) => item.id === tenantSessionId && item.kind === "WEB_TENANT" && item.userId === grant.userId,
      );
      if (!session) throw problem(404, "RESOURCE_NOT_FOUND", "Session not found");
      session.revokedAt ??= this.now();
    });
  }

  /**
   * `DELETE /auth/web-sessions/current` (TAS-592; backend TAS-566,
   * `AuthSessionGrpcService.revokeWebSession` at develop `38459ba2`): the
   * bearer's own account session ends, with every company session made under
   * it and their refresh tokens (`revokeFamily`); other sign-ins of the
   * account stay. The bearer is checked first — one already ended is 401, as
   * any ended session's — then the kind: a company session's bearer is 403
   * `SESSION_REQUIRED` (`TenantManagementClient.global`). A key seen before
   * on another operation is 409 `IDEMPOTENCY_CONFLICT`. A hook's refusal
   * (`refuseNext.revokeWebSession`) answers instead and ends nothing; a lost
   * answer (`loseAnswer`) ends the session and answers no status.
   */
  private async revokeWebSession(bearer: string, key: string): Promise<void> {
    await this.delay("revokeWebSession");
    const refusal = this.takeRefusal("revokeWebSession");
    if (refusal) throw refusal;
    this.write((state) => {
      const session = this.sessionOf(state, bearer);
      if (session.kind !== "WEB_GLOBAL") {
        throw new MockProblemError(403, "SESSION_REQUIRED", "SESSION_REQUIRED", [], null, [], { code: "SESSION_REQUIRED" });
      }
      if (!UUID_PATTERN.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a UUID");
      const replay = this.replay(state, key, "revokeWebSession", session.id);
      if (replay !== undefined) return;
      this.revokeFamily(state, session);
      state.receipts[key] = { operation: "revokeWebSession", hash: session.id, at: this.now(), answer: null };
    });
    if (this.takeLostAnswer("revokeWebSession")) throw new TypeError("Failed to fetch");
  }

  /* ------------------------------------------------ creating a company (TAS-501) */

  /** `GET /billing/plans`: public, `limit` 1–100 (default 50), every state, `nextCursor` absent at the end. */
  private async listBillingPlans(params: ListBillingPlansParams): Promise<unknown> {
    await this.delay("listBillingPlans");
    const refusal = this.takeRefusal("listBillingPlans");
    if (refusal) throw refusal;
    const limit = params.limit ?? 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw problem(400, "VALIDATION_FAILED", "limit must be 1–100");
    const offset = params.cursor === undefined ? 0 : this.readCursor(params.cursor, "billing-plans");
    // Keep the inherited RETIRED fixture visible, but only the latest publication is selectable.
    const selectable = new Set(this.selectablePlans().map(plan => plan.id));
    const plans = this.plans().filter(plan => plan.state === "RETIRED" || selectable.has(plan.id));
    const items = plans.slice(offset, offset + limit).map(plan => structuredClone(plan));
    const next = offset + limit;
    return next < plans.length ? { items, nextCursor: this.writeCursor(next, "billing-plans") } : { items };
  }

  /**
   * `POST /tenants` — develop's order (`TenantRegistryService`, TAS-310): the
   * account session only (a company session is 403 `SCOPE_DENIED`); a key
   * that is not a canonical UUID is 400; a key seen before with the same body
   * replays the company **as it is now** (a deleted one, or one the reader is
   * no longer an active member of, is 404 `TENANT_NOT_FOUND`), with another
   * body is 409 `IDEMPOTENCY_CONFLICT`; then the name (the shared rule) and a
   * `PUBLISHED` plan, both 400 `VALIDATION_FAILED` without violations; then,
   * for FREE, the address confirmed for it — 422 `CONFIRMATION_REQUIRED`
   * (TAS-592, `freeUnconfirmed`) — and the FREE ledger, 409
   * `FREE_ELIGIBILITY_USED`. A FREE company starts
   * PROVISIONING; a paid one AWAITING_PAYMENT with the 30-day deadline and
   * `PENDING_FIRST_PAYMENT`, and never touches the ledger. The operation is
   * answered as develop answers it — PENDING, `updatedAt = createdAt` — on
   * the first send and on every replay (ask A12).
   */
  private async createTenant(bearer: string, input: CreateTenantInput, key: string): Promise<unknown> {
    await this.delay("createTenant");
    const answer = this.write((state) => {
      const grant = this.authorizeCommand(state, bearer);
      const refusal = this.takeRefusal("createTenant");
      if (refusal) throw refusal;
      if (!CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
      const hash = JSON.stringify({ name: input.name, planVersionId: input.planVersionId });
      const receiptKey = `${grant.userId}:${key}`;
      const receipt = state.creations[receiptKey];
      if (receipt) {
        if (receipt.hash !== hash) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
        const tenant = state.tenants.find((item) => item.id === receipt.tenantId);
        const operation = state.operations.find((item) => item.id === receipt.operationId);
        if (!tenant || !operation || tenant.lifecycle === "DELETED" || this.membershipState(state, tenant.id, grant.userId) !== "ACTIVE") {
          throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
        }
        return this.creationAnswer(tenant, operation);
      }
      if (typeof input.name !== "string" || tenantNameProblem(input.name) !== null) {
        throw problem(400, "VALIDATION_FAILED", "Invalid request");
      }
      const plan = this.selectablePlans().find(item => item.id === input.planVersionId);
      if (!plan) throw problem(400, "VALIDATION_FAILED", "Invalid request");
      const free = plan.kind === "FREE";
      if (free && !this.freeAddressConfirmed(grant.userId)) {
        throw new MockProblemError(422, "CONFIRMATION_REQUIRED", "CONFIRMATION_REQUIRED", [], null, [], { code: "CONFIRMATION_REQUIRED" });
      }
      if (free && state.freeLedger[grant.userId] !== undefined) {
        throw problem(409, "FREE_ELIGIBILITY_USED", "The free company allowance has been used");
      }
      const createdMs = this.lifecycleNow();
      const createdAt = new Date(createdMs).toISOString();
      const tenant: StoredTenant = {
        id: uuid(),
        name: input.name,
        ownerId: grant.userId,
        lifecycle: free ? "PROVISIONING" : "AWAITING_PAYMENT",
        restrictions: free ? [] : ["PENDING_FIRST_PAYMENT"],
        createdAt,
        ...(free ? {} : { creationDeadline: new Date(createdMs + this.creationWindowMs()).toISOString() }),
        version: "1",
        ownerVersion: "1",
        // FREE, or a paid plan before its first payment: no paid period yet (TAS-504).
        subscription: unpaid(plan.id),
        seatLimit: this.seatLimitOf(plan.id),
        quotaVersion: 1,
        generation: 1,
        entitlementVersion: 1,
        quotaBreach: [],
      };
      const operation: StoredOperation = {
        id: uuid(),
        tenantId: tenant.id,
        actorId: grant.userId,
        type: "TENANT_PROVISION",
        createdAt,
        state: "PENDING",
        updatedAt: createdAt,
      };
      tenant.creationOperationId = operation.id;
      // Validate and issue before writing the company, membership, operation or receipt:
      // write() persists even on refusal. No buyer is accepted by the public creation DTO.
      if (!free) {
        const deadline = Date.parse(tenant.creationDeadline!);
        const wire = this.methodFor(tenant) === "WIRE";
        this.issueInvoice(state, tenant, "INITIAL", plan.id, createdMs, wire ? Math.min(createdMs + WIRE_DUE_MS, deadline) : deadline, {
          buyer: this.hooks().initialInvoiceBuyer,
        });
      }
      state.tenants.push(tenant);
      state.memberships.push({
        id: uuid(),
        tenantId: tenant.id,
        userId: grant.userId,
        role: "TENANT_ADMIN",
        state: "ACTIVE",
        version: 1,
        joinedAt: createdAt,
      });
      state.operations.push(operation);
      if (free) state.freeLedger[grant.userId] = tenant.id;
      state.creations[receiptKey] = { hash, tenantId: tenant.id, operationId: operation.id };
      // TAS-524: the company's first record, at its creation.
      this.recordActivity(state, tenant.id, "TENANT_CREATED", this.activityActor(grant.userId), { type: "TENANT", id: tenant.id, displayName: input.name }, undefined, createdAt);
      // A zero `stepMs` finishes provisioning in the same answer.
      this.evaluate(state);
      return this.creationAnswer(tenant, operation);
    });
    // Committed, and the answer never arrives (AC 3): the same key replays it.
    if (this.takeLostAnswer("createTenant")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** `GET /tenants/{tenantId}` — the tab's company session of that company; not stopped by a restriction. */
  private async getTenant(bearer: string | null, tenantId: string): Promise<unknown> {
    await this.delay("getTenant");
    return this.read((state) => this.wireTenant(this.authorizeControl(state, bearer, tenantId, "getTenant").tenant));
  }

  /** `GET /tenants/{tenantId}/operations/{operationId}` — its actor only; another's, or another company's, is 404. */
  private async getTenantOperation(bearer: string | null, tenantId: string, operationId: string): Promise<unknown> {
    await this.delay("getTenantOperation");
    return this.write((state) => {
      const actor = this.sessionOf(state, bearer ?? "");
      const ownDeletion = state.operations.find(op => op.id === operationId && op.tenantId === tenantId && op.actorId === actor.userId && op.type === "DELETE_TENANT");
      if (ownDeletion && (actor.kind === "WEB_GLOBAL" || actor.tenantId === tenantId)) {
        const refusal = this.takeRefusal("getTenantOperation");
        if (refusal) throw refusal;
        return this.wireOperation(ownDeletion, false);
      }
      if (actor.kind === "WEB_GLOBAL") throw problem(404, "RESOURCE_NOT_FOUND", "Operation not found");
      const { session, tenant } = this.authorizeControl(state, bearer, tenantId, "getTenantOperation");
      if (!UUID_PATTERN.test(operationId)) throw problem(400, "VALIDATION_FAILED", "operationId must be a UUID");
      // TAS-531 (develop `TenantOperationController.java:38-77`, `ProjectDeletions.java:218-223`): a project
      // deletion's operation is project-service's — read by whoever asked for it or by a company admin
      // (`implicitAdmin`); anybody else gets its 404 — `RESOURCE_NOT_FOUND` since develop `38459ba2`
      // (`ProjectDeletions.java:210-228`, TAS-565; `OPERATION_NOT_FOUND` before, A191).
      const deletion = state.projectDeletions.find((item) => item.operationId === operationId && item.tenantId === tenantId);
      const deleting = deletion === undefined ? undefined : state.operations.find((item) => item.id === operationId);
      if (deletion !== undefined && deleting !== undefined) {
        const role = state.memberships.find((item) => item.tenantId === tenantId && item.userId === session.userId)?.role;
        const admin = tenant.ownerId === session.userId || role === "TENANT_ADMIN";
        if (deletion.actorId !== session.userId && !admin) throw problem(404, "RESOURCE_NOT_FOUND", "Operation not found");
        if (!TERMINAL_OPERATION_STATES.has(deleting.state)) {
          deletion.reads += 1;
          this.advanceProjectDeletion(state, deletion, deleting);
          this.applyProjectDeletions(state.projectDeletions);
        }
        return this.wireOperation(deleting, false);
      }
      const operation = state.operations.find(
        (item) => item.id === operationId && item.tenantId === tenantId && item.actorId === session.userId,
      );
      if (!operation) throw problem(404, "RESOURCE_NOT_FOUND", "Operation not found");
      return this.wireOperation(operation, false);
    });
  }

  /**
   * `POST /tenants/{tenantId}/cancel-creation`: the owner only (403
   * `OWNER_REQUIRED`), the lifecycle before the version (409 `INVALID_STATE`
   * once it no longer awaits payment, then 412 `VERSION_CONFLICT`), and a
   * durable receipt per `{actor}:{key}`. The deadline is never extended.
   */
  private async cancelTenantCreation(bearer: string | null, tenantId: string, version: string, key: string): Promise<unknown> {
    await this.delay("cancelTenantCreation");
    return this.write((state) => {
      const { session, tenant } = this.authorizeControl(state, bearer, tenantId, "cancelTenantCreation");
      if (!CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
      const receiptKey = `${session.userId}:${key}`;
      const hash = `${tenantId}:${version}`;
      const receipt = state.cancels[receiptKey];
      if (receipt) {
        if (receipt.hash !== hash) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
        return receipt.answer;
      }
      if (tenant.ownerId !== session.userId) throw problem(403, "OWNER_REQUIRED", "Only the owner can cancel the creation");
      if (tenant.lifecycle !== "AWAITING_PAYMENT") throw problem(409, "INVALID_STATE", "The company is not awaiting payment");
      if (!/^[0-9]+$/.test(version)) throw problem(428, "VALIDATION_FAILED", "If-Match is required");
      if (version !== tenant.version) throw problem(412, "VERSION_CONFLICT", "The company has changed");
      tenant.lifecycle = "OWNER_CANCELLED";
      tenant.version = nextVersion(tenant.version);
      const answer = this.wireTenant(tenant);
      state.cancels[receiptKey] = { hash, answer };
      return answer;
    });
  }

  /* ------------------------------ members, invitations and seats (TAS-502) */

  /*
   * api-contract-guard §7, with the orchestrator's rulings: PR #287's order of
   * checks — (1) the company ACTIVE, (2) the caller ACTIVE, (3) the caller a
   * TENANT_ADMIN, (4) the route's restriction policy, (5) the key's receipt,
   * (6) the target, (7) the owner, (8) the version, (9) the last admin, (10)
   * apply — **except where develop deviates from the blueprint**: a change to
   * a target that is not ACTIVE is 409 `INVALID_STATE` (never the caller's
   * 403 `MEMBERSHIP_INACTIVE`, ask A17), and a change to the caller's own
   * membership never refuses the caller's next request (no stale-generation
   * refusal, ask A18 — the role is checked online, contracts §2).
   */

  /**
   * `GET /tenants/{t}/members`: ACTIVE and SUSPENDED, `(joinedAt, userId)`,
   * `limit` 1–100 (default 50), the cursor bound to the reader, the company
   * and the membership generation — a change meanwhile makes it a 400, as
   * develop does. The profile fields come from the account store (the
   * blueprint's to-be, TAS-321); `avatarPath` is never sent (no route loads
   * it, B7).
   */
  private async listTenantMembers(bearer: string | null, tenantId: string, params: ListCompanyPageParams): Promise<unknown> {
    await this.delay("listTenantMembers");
    return this.read((state) => {
      const { session, tenant } = this.administrativeRead(state, bearer, tenantId, "listTenantMembers") ?? this.authorizeMembers(state, bearer, tenantId, "listTenantMembers", "DIRECTORY");
      const limit = this.pageLimit(params);
      const bound = `members:${tenantId}:${tenant.generation}`;
      const offset = params.cursor === undefined ? 0 : this.readCursor(params.cursor, `${session.userId}:${bound}`);
      const listed = state.memberships
        .filter((item) => item.tenantId === tenantId && (item.state === "ACTIVE" || item.state === "SUSPENDED"))
        .sort((a, b) => (a.joinedAt < b.joinedAt ? -1 : a.joinedAt > b.joinedAt ? 1 : a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
      const items = listed.slice(offset, offset + limit).map((item) => this.wireMembership(state, tenant, item));
      const next = offset + limit;
      return next < listed.length ? { items, nextCursor: this.writeCursor(next, `${session.userId}:${bound}`) } : { items };
    });
  }

  /**
   * `PATCH …/members/{userId}/role`. A demotion revokes the person's pending
   * invitations (L03, B03) and nothing else: their sessions stay, and the role
   * is checked online on their next request (contracts §2, ruling 2 — only a
   * suspension or a removal ends a person's access). The same role is a no-op
   * 200 at the same version.
   */
  private async setTenantMemberRole(
    bearer: string | null,
    tenantId: string,
    userId: string,
    role: KnownMembershipRole,
    version: string,
    key: string,
  ): Promise<unknown> {
    await this.delay("setTenantMemberRole");
    return this.write((state) => {
      const { session, tenant } = this.authorizeMembers(state, bearer, tenantId, "setTenantMemberRole", "NORMAL");
      if (!isKnownMembershipRole(role)) {
        throw invalid("Invalid request", [{ field: "role", code: "INVALID", message: "role must be MEMBER or TENANT_ADMIN" }]);
      }
      const receipt = this.memberReceipt(state, session.userId, "setTenantMemberRole", key, { userId, role, version });
      if (receipt.replay !== undefined) return receipt.replay;
      const target = this.targetMembership(state, tenantId, userId);
      if (this.membershipState(state, tenantId, userId) !== "ACTIVE") {
        throw problem(409, "INVALID_STATE", "The membership is not active");
      }
      if (tenant.ownerId === userId) throw problem(409, "OWNER_MEMBERSHIP_PROTECTED", "The owner's membership is protected");
      this.checkVersion(version, target.version);
      if (target.role === role) return receipt.keep(this.wireMembershipChange(state, tenant, target));
      if (target.role === "TENANT_ADMIN" && this.otherActiveAdmins(state, tenantId, userId) === 0) {
        throw problem(409, "LAST_ADMIN", "The last active admin cannot be demoted");
      }
      const fromRole = target.role;
      target.role = role;
      target.version += 1;
      tenant.generation += 1;
      if (role === "MEMBER") this.revokeInvitationsBy(state, tenant, userId);
      this.recordActivity(state, tenantId, "ROLE_CHANGED", this.activityActor(session.userId), this.activityMember(userId), { fromRole, toRole: role });
      return receipt.keep(this.wireMembershipChange(state, tenant, target));
    });
  }

  /**
   * `PATCH …/members/{userId}/state`. Suspending keeps the seat and revokes
   * the person's company sessions, pending invitations, project rows and
   * assignments (contracts §8); reactivating restores none of them and
   * answers MEMBER, whatever the role was (L03).
   */
  private async setTenantMemberState(
    bearer: string | null,
    tenantId: string,
    userId: string,
    memberState: "ACTIVE" | "SUSPENDED",
    version: string,
    key: string,
  ): Promise<unknown> {
    await this.delay("setTenantMemberState");
    return this.write((state) => {
      const { session, tenant } = this.authorizeMembers(state, bearer, tenantId, "setTenantMemberState", "NORMAL");
      if (memberState !== "ACTIVE" && memberState !== "SUSPENDED") {
        throw invalid("Invalid request", [{ field: "state", code: "INVALID", message: "state must be ACTIVE or SUSPENDED" }]);
      }
      const receipt = this.memberReceipt(state, session.userId, "setTenantMemberState", key, { userId, state: memberState, version });
      if (receipt.replay !== undefined) return receipt.replay;
      const target = this.targetMembership(state, tenantId, userId);
      const now = this.membershipState(state, tenantId, userId);
      if (memberState === "SUSPENDED" && now !== "ACTIVE") throw problem(409, "INVALID_STATE", "The membership is not active");
      if (memberState === "ACTIVE" && now !== "SUSPENDED") throw problem(409, "INVALID_STATE", "The membership is not suspended");
      if (tenant.ownerId === userId) throw problem(409, "OWNER_MEMBERSHIP_PROTECTED", "The owner's membership is protected");
      this.checkVersion(version, target.version);
      if (memberState === "SUSPENDED") {
        if (target.role === "TENANT_ADMIN" && this.otherActiveAdmins(state, tenantId, userId) === 0) {
          throw problem(409, "LAST_ADMIN", "The last active admin cannot be suspended");
        }
        target.state = "SUSPENDED";
        this.cutOff(state, tenant, userId);
      } else {
        target.state = "ACTIVE";
        target.role = "MEMBER";
      }
      target.version += 1;
      tenant.generation += 1;
      this.recordActivity(
        state,
        tenantId,
        memberState === "SUSPENDED" ? "MEMBER_SUSPENDED" : "MEMBER_REACTIVATED",
        this.activityActor(session.userId),
        this.activityMember(userId),
      );
      return receipt.keep(this.wireMembershipChange(state, tenant, target));
    });
  }

  /**
   * `DELETE …/members/{userId}` — 202 with an operation of its own; the
   * removal is applied, and the seat released, when it succeeds
   * (`memberOperationStepMs`). A removal already under way is 409.
   */
  private async removeTenantMember(bearer: string | null, tenantId: string, userId: string, version: string, key: string): Promise<unknown> {
    await this.delay("removeTenantMember");
    return this.write((state) => {
      const { session, tenant } = this.authorizeMembers(state, bearer, tenantId, "removeTenantMember", "RECOVERY");
      const receiptKey = `${session.userId}:removeTenantMember:${key}`;
      if (!CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
      const hash = JSON.stringify({ userId, version });
      const stored = state.memberReceipts[receiptKey];
      if (stored) {
        if (stored.hash !== hash) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
        const operation = state.operations.find((item) => item.id === stored.operationId);
        return operation ? this.wireOperation(operation, false) : stored.answer;
      }
      const target = this.targetMembership(state, tenantId, userId);
      if (tenant.ownerId === userId) throw problem(409, "OWNER_MEMBERSHIP_PROTECTED", "The owner's membership is protected");
      this.checkVersion(version, target.version);
      if (state.operations.some((item) => item.subjectUserId === userId && item.tenantId === tenantId && !TERMINAL_OPERATION_STATES.has(item.state))) {
        throw problem(409, "INVALID_STATE", "The member is already being removed");
      }
      if (
        target.role === "TENANT_ADMIN" &&
        this.membershipState(state, tenantId, userId) === "ACTIVE" &&
        this.otherActiveAdmins(state, tenantId, userId) === 0
      ) {
        throw problem(409, "LAST_ADMIN", "The last active admin cannot be removed");
      }
      const createdAt = new Date(this.lifecycleNow()).toISOString();
      const operation: StoredOperation = {
        id: uuid(),
        tenantId,
        actorId: session.userId,
        type: REMOVE_OPERATION_TYPE,
        createdAt,
        state: "PENDING",
        updatedAt: createdAt,
        subjectUserId: userId,
      };
      state.operations.push(operation);
      // A zero step finishes the removal in the same answer.
      this.evaluate(state);
      const answer = this.wireOperation(operation, false);
      state.memberReceipts[receiptKey] = { hash, answer, operationId: operation.id };
      return answer;
    });
  }

  /**
   * `POST …/leave` (TENANT_SELF): never refused by a restriction; the owner
   * and the last active admin are; applied at once, as a removal of oneself —
   * 202 with a SUCCEEDED operation. The transport always sends
   * `{confirmed: true}`, so the 422 `CONFIRMATION_REQUIRED` is unreachable here.
   */
  private async leaveTenant(bearer: string | null, tenantId: string, key: string): Promise<unknown> {
    await this.delay("leaveTenant");
    const answer = this.write((state) => {
      const { session, tenant, actor } = this.authorizeMembers(state, bearer, tenantId, "leaveTenant", "LEAVE");
      const receipt = this.memberReceipt(state, session.userId, "leaveTenant", key, { confirmed: true });
      if (receipt.replay !== undefined) return receipt.replay;
      if (tenant.ownerId === session.userId) throw problem(409, "OWNER_MEMBERSHIP_PROTECTED", "The owner cannot leave the company");
      if (actor.role === "TENANT_ADMIN" && this.otherActiveAdmins(state, tenantId, session.userId) === 0) {
        throw problem(409, "LAST_ADMIN", "The last active admin cannot leave");
      }
      this.removeMembership(state, tenant, actor);
      const at = new Date(this.lifecycleNow()).toISOString();
      const operation: StoredOperation = {
        id: uuid(),
        tenantId,
        actorId: session.userId,
        type: LEAVE_OPERATION_TYPE,
        createdAt: at,
        state: "SUCCEEDED",
        updatedAt: at,
      };
      state.operations.push(operation);
      this.recordActivity(state, tenantId, "MEMBER_LEFT", this.activityActor(session.userId), this.activityMember(session.userId), undefined, at);
      return receipt.keep(this.wireOperation(operation, false));
    });
    // Applied, and the answer never arrives (`loseAnswer: ["leaveTenant"]`, B-1).
    if (this.takeLostAnswer("leaveTenant")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `GET …/invitations` (a company admin's): newest first by `(issuedAt, id)`
   * (develop `13e240d2`); since `38459ba2` `state` (PENDING or EXPIRED, else
   * 400) filters by the state **before** paging, and the cursor is bound to
   * the filter as to the admin and the company.
   */
  private async listTenantInvitations(bearer: string | null, tenantId: string, params: ListInvitationPageParams): Promise<unknown> {
    await this.delay("listTenantInvitations");
    return this.read((state) => {
      const { session } =
        this.administrativeRead(state, bearer, tenantId, "listTenantInvitations") ??
        this.authorizeInvitations(state, bearer, tenantId, "listTenantInvitations");
      const limit = this.pageLimit(params);
      const filter = params.state;
      if (filter !== undefined && filter !== "PENDING" && filter !== "EXPIRED") throw problem(400, "VALIDATION_FAILED", "state must be PENDING or EXPIRED");
      const bound = `${session.userId}:invitations:${tenantId}${filter === undefined ? "" : `:${filter}`}`;
      const offset = params.cursor === undefined ? 0 : this.readCursor(params.cursor, bound);
      const listed = state.invitations
        .filter((item) => item.tenantId === tenantId && (filter === undefined || item.state === filter))
        .sort((a, b) => (a.issuedAt > b.issuedAt ? -1 : a.issuedAt < b.issuedAt ? 1 : a.id > b.id ? -1 : a.id < b.id ? 1 : 0));
      const items = listed.slice(offset, offset + limit).map((item) => this.wireInvitation(item));
      const next = offset + limit;
      return next < listed.length ? { items, nextCursor: this.writeCursor(next, bound) } : { items };
    });
  }

  /**
   * `POST …/invitations`, in develop `38459ba2`'s order (TAS-564 B8, P3;
   * TAS-599). First the gateway's strict body (`invitationBodyViolation`): a
   * role, the grants' count and shape, a grant's project id or role, a blank
   * or over-long address — each a 400 `VALIDATION_FAILED` on one field, no
   * reasons. Then tenant-service's own input check (`TenantInvitations`'
   * `validate`): an address its validator refuses — `email` `FORMAT`
   * [`INVITATION_INPUT`] — or one project granted twice
   * [`INVITATION_PROJECT_DUPLICATE`], checked before the key's receipt. A
   * replay answers the same invitation as it is now. Then the grants naming a
   * project that is not this company's open one are 400 on
   * `projectGrants.projectId` [`INVITATION_PROJECT_UNAVAILABLE`] with their
   * ids in `details.projectIds`; a company that is not ACTIVE 409
   * `INVALID_STATE` [`TENANT_INACTIVE`]; any restriction 403 `READ_ONLY`
   * naming each; the address of a current member (ACTIVE or SUSPENDED, by
   * account) 409 [`MEMBER_ALREADY_EXISTS`], checked before one with a pending
   * invitation 409 [`INVITATION_ALREADY_PENDING`]; the INVITATIONS flag off
   * 403 `CAPABILITY_DISABLED` [`INVITATIONS`]. Then the seat: `used +
   * reserved + 1 ≤ limit`, else 422 `QUOTA_EXCEEDED`. The address is stored and answered
   * canonical — trimmed, lowercased. Seven days on the lifecycle clock. The
   * 201 has no `lastSentAt`: the stand-in mail goes out right after it.
   *
   * One simplification: the mock authorizes before it reads the body — its
   * one `authorizeMembers` stands for the gateway's credential checks and the
   * service's admin check alike — so a non-admin's malformed request is 403
   * here, where tenant-service runs `validate` before its admin check.
   * Unreachable from the UI, which offers Invite to admins only.
   */
  private async createTenantInvitation(
    bearer: string | null,
    tenantId: string,
    input: CreateInvitationInput,
    key: string,
  ): Promise<unknown> {
    await this.delay("createTenantInvitation");
    return this.write((state) => {
      // The lifecycle and the restrictions are checked after the input, with their own reasons (below).
      const { session, tenant } = this.authorizeInvitations(state, bearer, tenantId, "createTenantInvitation");
      // The gateway reads the key before the body.
      this.checkKey(key);
      const bodyRefusal = invitationBodyViolation(input);
      if (bodyRefusal !== null) throw bodyRefusal;
      const grants = input.projectGrants;
      const email = input.email.trim().toLowerCase();
      // tenant-service's `validate` (develop `38459ba2`): the address on its field, then a project granted twice.
      if (invitationEmailProblem(trimInvitationEmail(input.email)) !== null) {
        throw reasonedProblem(400, "VALIDATION_FAILED", "Invalid email address", "INVITATION_INPUT", { field: "email", violation: "FORMAT" }, [
          serviceViolation("email", "FORMAT"),
        ]);
      }
      if (new Set(grants.map((grant) => grant.projectId)).size !== grants.length) {
        throw reasonedProblem(400, "VALIDATION_FAILED", "Duplicate project grant", "INVITATION_PROJECT_DUPLICATE", { field: "projectGrants.projectId" }, [
          serviceViolation("projectGrants.projectId", "INVALID_VALUE"),
        ]);
      }
      const receipt = this.memberReceipt(state, session.userId, "createTenantInvitation", key, {
        email: input.email,
        role: input.role,
        projectGrants: input.projectGrants,
      });
      // A replay answers the same invitation as it is now, and sends nothing (develop `38459ba2`, `replay`).
      if (receipt.replay !== undefined) {
        const replayed = state.invitations.find((item) => item.id === (receipt.replay as { id?: unknown } | null)?.id);
        return replayed ? this.wireInvitation(replayed) : receipt.replay;
      }
      const store = this.tenantStore(tenantId);
      this.applyMemberChanges(tenantId, this.memberChangesOf(state, tenantId));
      // `checkSources`: the unavailable ones from the request, comma-separated, in its order.
      const unavailable = grants.filter((grant) => !store.hasOpenProject(grant.projectId)).map((grant) => grant.projectId);
      if (unavailable.length > 0) {
        throw reasonedProblem(
          400,
          "VALIDATION_FAILED",
          "Selected project unavailable",
          "INVITATION_PROJECT_UNAVAILABLE",
          { field: "projectGrants.projectId", projectIds: unavailable.join(",") },
          [serviceViolation("projectGrants.projectId", "INVALID_VALUE")],
        );
      }
      if (tenant.lifecycle !== "ACTIVE") throw reasonedProblem(409, "INVALID_STATE", "The tenant is not active", "TENANT_INACTIVE");
      // `invitation.create`'s NORMAL profile: any restriction, each named.
      const restricted = orderedRestrictions(this.restrictionsOf(tenant));
      if (restricted.length > 0) throw readOnlyRefusal(restricted);
      const isMember = state.memberships.some(
        (item) =>
          item.tenantId === tenantId &&
          (item.state === "ACTIVE" || item.state === "SUSPENDED") &&
          sameInvitationEmail(this.accountStore.accountProfile(item.userId)?.email ?? null, email),
      );
      if (isMember) throw reasonedProblem(409, "INVALID_STATE", "This email belongs to a member of the tenant", "MEMBER_ALREADY_EXISTS");
      if (state.invitations.some((item) => item.tenantId === tenantId && item.state === "PENDING" && sameInvitationEmail(item.email, email))) {
        throw reasonedProblem(409, "INVALID_STATE", "An invitation to this email is already pending", "INVITATION_ALREADY_PENDING");
      }
      // `invitationTtl`: the platform's INVITATIONS flag off.
      this.checkInvitationsFlag();
      const seats = this.seatCounts(state, tenant);
      if (tenant.seatLimit !== null && seats.used + seats.reserved + 1n > BigInt(tenant.seatLimit)) {
        throw problem(422, "QUOTA_EXCEEDED", "No seat is free");
      }
      const issued = this.lifecycleNow();
      const invitation: StoredInvitation = {
        id: uuid(),
        tenantId,
        email,
        role: input.role,
        state: "PENDING",
        issuedAt: new Date(issued).toISOString(),
        expiresAt: new Date(issued + this.durationFlag("INVITATION_TTL_SECONDS", INVITATION_TTL_MS / 1000) * 1000).toISOString(),
        createdBy: session.userId,
        projectGrants: grants.map((grant) => ({ projectId: grant.projectId, role: grant.role })),
        version: 1,
        // The email's link (TAS-503) — never on the wire.
        token: randomToken(),
      };
      state.invitations.push(invitation);
      tenant.quotaVersion += 1;
      this.recordActivity(
        state,
        tenantId,
        "INVITATION_CREATED",
        this.activityActor(session.userId),
        { type: "INVITATION", id: invitation.id, email: invitation.email },
        { role: invitation.role },
        invitation.issuedAt,
      );
      const answer = receipt.keep(this.wireInvitation(invitation));
      // The stand-in mail goes out right after the answer (the server's dispatch is asynchronous).
      invitation.lastSentAt = invitation.issuedAt;
      return answer;
    });
  }

  /**
   * `POST …/invitations/{id}/resend` (develop `13e240d2`, TAS-564 B8, P1): the
   * caller an active company admin, checked as for the list (`ADMIN_READ`;
   * `TenantInvitations.mutate` checks no company state but DELETED —
   * `SeatQuotaStore.lock`'s 404 `TENANT_NOT_FOUND`, first, as
   * `authorizeMembers` has it), the key's receipt, the invitation (404
   * `RESOURCE_NOT_FOUND` [`INVITATION_NOT_FOUND`]) — any restriction is 403
   * `READ_ONLY` naming each before the invitation is read (develop
   * `38459ba2`, `commandGuard.check`); then, as the create does (`rotate`'s
   * `admin(…, true)`), a company that is not ACTIVE 409 `INVALID_STATE`
   * [`TENANT_INACTIVE`] and the INVITATIONS flag off 403
   * `CAPABILITY_DISABLED` [`INVITATIONS`]. Then PENDING
   * only — REVOKED 404 `RESOURCE_NOT_FOUND` [`INVITATION_REVOKED`], ACCEPTED
   * 409 `INVALID_STATE` [`INVITATION_ACCEPTED`], EXPIRED 422; then 60 s from
   * the later of the last resend and the issue — right after the create too —
   * else 429 `RATE_LIMITED` naming the wait in `Retry-After` and
   * `details.retryAfterSeconds` (the seconds left, plus one). A new link, the
   * same `expiresAt`, no seat, version + 1. Since TAS-503 the new link is a
   * new token, which **replaces** the old one: the earlier email's link
   * answers as an unknown one, 404 (state-machines.md:34). The 200 carries the
   * `lastSentAt` before it; the stand-in mail goes out right after.
   */
  private async resendTenantInvitation(bearer: string | null, tenantId: string, invitationId: string, key: string): Promise<unknown> {
    await this.delay("resendTenantInvitation");
    return this.write((state) => {
      const { session, tenant } = this.authorizeInvitations(state, bearer, tenantId, "resendTenantInvitation");
      const receipt = this.memberReceipt(state, session.userId, "resendTenantInvitation", key, { invitationId });
      if (receipt.replay !== undefined) return receipt.replay;
      // `commandGuard.check(INVITATION_RESEND)` before the invitation is read (develop `38459ba2`): any restriction, each named.
      const restricted = orderedRestrictions(this.restrictionsOf(tenant));
      if (restricted.length > 0) throw readOnlyRefusal(restricted);
      const invitation = this.targetInvitation(state, tenantId, invitationId);
      if (tenant.lifecycle !== "ACTIVE") throw reasonedProblem(409, "INVALID_STATE", "The tenant is not active", "TENANT_INACTIVE");
      this.checkInvitationsFlag();
      if (invitation.state === "EXPIRED") throw reasonedProblem(422, "INVITATION_EXPIRED", "The invitation has expired", "INVITATION_EXPIRED");
      if (invitation.state === "REVOKED") throw reasonedProblem(404, "RESOURCE_NOT_FOUND", "Invitation not found", "INVITATION_REVOKED");
      if (invitation.state !== "PENDING") throw reasonedProblem(409, "INVALID_STATE", "The invitation is no longer pending", "INVITATION_ACCEPTED");
      const now = this.lifecycleNow();
      const next = Date.parse(invitation.lastResendAt ?? invitation.issuedAt) + INVITATION_RESEND_COOLDOWN_MS;
      if (now < next) {
        const wait = Math.floor((next - now) / 1000) + 1;
        throw new MockProblemError(429, "RATE_LIMITED", "Повторная отправка пока недоступна", [], wait, [], { retryAfterSeconds: String(wait) });
      }
      invitation.version += 1;
      invitation.token = randomToken();
      invitation.lastResendAt = new Date(now).toISOString();
      this.recordActivity(state, tenantId, "INVITATION_RESENT", this.activityActor(session.userId), {
        type: "INVITATION",
        id: invitation.id,
        email: invitation.email,
      });
      const answer = receipt.keep(this.wireInvitation(invitation));
      invitation.lastSentAt = invitation.lastResendAt;
      return answer;
    });
  }

  /**
   * `DELETE …/invitations/{id}` with `If-Match` (develop `13e240d2`, TAS-564
   * B8, P1): the caller an active company admin, checked as for the list
   * (`ADMIN_READ`), and no lifecycle but DELETED (`SeatQuotaStore.lock`'s
   * 404 `TENANT_NOT_FOUND`, first, as `authorizeMembers` has it). Since
   * develop `38459ba2` the RECOVERY profile applies after the receipt: a
   * pause, a block or a dispute is 403 `READ_ONLY` naming them; an ended paid
   * period or a company over its limits still revokes and frees the seat.
   * Then the gateway's request
   * (`TenantRestInput.mutation`, before tenant-service): the key (400), then
   * `If-Match` — missing 428 `VERSION_CONFLICT`, malformed 400
   * `VALIDATION_FAILED` (TAS-564 N3). Then tenant-service: the key's
   * receipt, the invitation (404 `RESOURCE_NOT_FOUND`
   * [`INVITATION_NOT_FOUND`]), a stale version 412, ACCEPTED 409
   * `INVALID_STATE` [`INVITATION_ACCEPTED`]; a REVOKED or EXPIRED one with
   * the current version is a 204 that changes nothing. A PENDING one is
   * revoked and its seat released. 204.
   *
   * The create's simplification holds here too: `authorizeMembers` stands
   * for the gateway's credential checks and tenant-service's admin check
   * alike, so a non-admin's request with no `If-Match` is 403 here, where
   * the gateway answers 428 before tenant-service's admin check.
   */
  private async revokeTenantInvitation(
    bearer: string | null,
    tenantId: string,
    invitationId: string,
    version: string,
    key: string,
  ): Promise<void> {
    await this.delay("revokeTenantInvitation");
    this.write((state) => {
      const { session, tenant } = this.authorizeInvitations(state, bearer, tenantId, "revokeTenantInvitation");
      // The gateway reads the key, then `If-Match`, before tenant-service is called (TAS-564 N3).
      this.checkKey(key);
      this.checkVersionHeader(version);
      const receipt = this.memberReceipt(state, session.userId, "revokeTenantInvitation", key, { invitationId, version });
      if (receipt.replay !== undefined) return;
      // `invitation.revoke`'s RECOVERY profile (develop `38459ba2`): a pause, a block or a dispute stops it; an ended
      // paid period, a company over its limits and the INVITATIONS flag off do not.
      const restricted = orderedRestrictions(this.restrictionsOf(tenant)).filter((code) => INVITE_REVOKE_CLOSING.includes(code));
      if (restricted.length > 0) throw readOnlyRefusal(restricted);
      const invitation = this.targetInvitation(state, tenantId, invitationId);
      // A stale version: 412.
      this.checkVersion(version, invitation.version);
      if (invitation.state === "ACCEPTED") throw reasonedProblem(409, "INVALID_STATE", "The invitation was accepted", "INVITATION_ACCEPTED");
      if (invitation.state !== "PENDING") {
        // Closed already: nothing to close (`PendingInvitations` touches only PENDING rows).
        receipt.keep(null);
        return;
      }
      invitation.state = "REVOKED";
      invitation.version += 1;
      tenant.quotaVersion += 1;
      // A seat freed may bring the company back within its plan (TAS-512).
      this.reconcileBreaches(state, tenant);
      this.recordActivity(state, tenantId, "INVITATION_REVOKED", this.activityActor(session.userId), {
        type: "INVITATION",
        id: invitation.id,
        email: invitation.email,
      });
      receipt.keep(null);
    });
  }

  /**
   * `GET …/quotas`: since TAS-512 the three rows the blueprint allows, SEAT,
   * PROJECT and STORAGE_BYTES — PROJECT counts every project of the company,
   * archived ones included; STORAGE_BYTES is the confirmed bytes, reserved
   * the upload links not yet confirmed. Never refused by a restriction.
   */
  private async getTenantQuotas(bearer: string | null, tenantId: string): Promise<unknown> {
    await this.delay("getTenantQuotas");
    const answer = this.read((state) => {
      const { tenant } = this.administrativeRead(state, bearer, tenantId, "getTenantQuotas") ?? this.authorizeMembers(state, bearer, tenantId, "getTenantQuotas", "SEATS");
      const seats = this.seatCounts(state, tenant);
      const store = this.tenantStore(tenantId);
      const storage = store.storageUsage();
      const version = String(tenant.quotaVersion);
      const limitOf = (limit: string | null) => (limit === null ? { unlimited: true } : { limit, unlimited: false });
      const plan = tenant.subscription.planVersionId;
      return {
        tenantId,
        version,
        quotas: [
          // `QuotaUsage` requires `version` and `unlimited` (api-contract-guard N3).
          { kind: "SEAT", used: seats.used.toString(), reserved: seats.reserved.toString(), ...limitOf(tenant.seatLimit), version },
          { kind: "PROJECT", used: String(store.projectCount()), reserved: "0", ...limitOf(this.planLimitOf(plan, "PROJECT")), version },
          {
            kind: "STORAGE_BYTES",
            used: storage.used.toString(),
            reserved: storage.reserved.toString(),
            ...limitOf(this.planLimitOf(plan, "STORAGE_BYTES")),
            version,
          },
        ],
        asOf: new Date(this.now()).toISOString(),
      };
    });
    if (this.takeLostAnswer("getTenantQuotas")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `GET /tenants/{t}/billing/entitlement` (TAS-512, api-contract-guard §5):
   * TAS-502's order of checks (the session, `TENANT_REQUIRED`, a `refuseNext`
   * hook, the path, `TENANT_MISMATCH`, `TENANT_NOT_FOUND`, a company still
   * being set up 409, the caller ACTIVE); any role; never refused by a
   * restriction. The answer is the blueprint's whole `Entitlement` — the
   * client keeps four fields of it.
   */
  private async getEntitlement(bearer: string | null, tenantId: string): Promise<unknown> {
    await this.delay("getEntitlement");
    const answer = this.read((state) => this.wireEntitlement(this.authorizeMembers(state, bearer, tenantId, "getEntitlement", "SEATS").tenant));
    if (this.takeLostAnswer("getEntitlement")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /* -------------------------------- accepting a company invitation (TAS-503) */

  /*
   * api-contract-guard's pre-build verdict Q3, Q5 and Q8, brought to develop
   * `13e240d2` (`TenantInvitationAcceptanceService`, TAS-564 B8):
   *
   * - preview: the key (400) → the body (400) → the token and its company,
   *   as tenant-service's `load` reads them together (404 for a token unknown,
   *   replaced by a resend, or revoked, and for a DELETED company — before any
   *   check of the invitation's state; `load` filters only DELETED, so a
   *   DELETING company loads) → `refuseNext` → the invitation's state (409
   *   `INVALID_STATE` accepted, 422 `INVITATION_EXPIRED`) → 200, masked with
   *   ASCII `***`. Never refused by a restriction and no receipt: it spends
   *   nothing. `requiresAccount` is `true` exactly when an account with the
   *   address exists, whatever its status; `acceptanceOpen` is whether the
   *   company is ACTIVE with no owner's pause or platform block — false for a
   *   DELETING one, which previews closed.
   * - accept: a bearer that was sent and is not valid 401 (the gateway
   *   resolves the credential before its handler reads the key) → the key →
   *   the body → with no bearer and no new identity, 401
   *   `AUTHENTICATION_REQUIRED` (the gateway's, before tenant-service is
   *   called — TAS-564 G1) → the token and its company (`load`: 404 for a
   *   DELETED one, the account's own accepted replay included) → the
   *   receipt → `refuseNext` → the state. An
   *   ACCEPTED invitation answers its own account 200 with the membership as
   *   it is now, under any key — an existing identity signed in with the
   *   account that accepted it; a new identity only when this invitation was
   *   accepted through its own registration (`acceptedViaRegistration`,
   *   `beginRegistration`'s `acceptance_registration_id`), and then after the
   *   password policy (400, below) — anyone else 409 `INVALID_STATE`.
   *   Otherwise, as tenant-service's `requireAcceptable` runs before the
   *   identity is resolved (TAS-564 P2): expired 422 → the company closed
   *   (`acceptance_open` false — not ACTIVE, DELETING included, paused or
   *   blocked — 403 `READ_ONLY` with no reasons) → the identity. Existing:
   *   another address 422 `INVITATION_EMAIL_MISMATCH` — either web-session
   *   kind is taken. New:
   *   auth-service's password policy first, a 400 `VALIDATION_FAILED` that
   *   names no field, then an account for the address 401. The server has
   *   one exception to that 401 (`InvitationRegistrationRpc`'s
   *   `resumePendingAccount`): an account an invitation created, still
   *   INVITED and not activated, is resumed when its own password is given.
   *   The UI never sends the new-identity form for an address with an
   *   account (`requiresAccount`), and the mock's invitation-made accounts
   *   are ACTIVE, so the mock does not model it. → the effect. A
   *   current member (ACTIVE or SUSPENDED) keeps the membership it has,
   *   answered as it is, and the seat the invitation held is released; its
   *   grants apply only to an ACTIVE one — a SUSPENDED one's are skipped
   *   `PROJECT_UNAVAILABLE`.
   *
   *   The mock keeps no passwords, so it cannot verify one: a new identity's
   *   retry on an invitation its registration accepted is 200 with any
   *   password the policy takes, where auth-service's
   *   `verifyRegisteredPassword` answers 401 to one that is not the account's.
   */

  /** `POST /tenant-invitations/preview`. */
  private async previewTenantInvitation(token: unknown, key: string): Promise<InvitationAnswer> {
    await this.delay("previewTenantInvitation");
    const body = this.read((state) => {
      if (!CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
      const checked = this.invitationToken(token);
      const invitation = this.invitationByToken(state, checked);
      const tenant = this.invitationTenant(state, invitation);
      const refusal = this.takeRefusal("previewTenantInvitation");
      if (refusal) throw refusal;
      this.checkInvitationState(invitation);
      return {
        tenantName: tenant.name,
        invitedEmailMasked: maskInvitationEmail(invitation.email),
        expiresAt: invitation.expiresAt,
        requiresAccount: this.accountStore.accountIdByEmail(invitation.email) !== null,
        acceptanceOpen: this.acceptanceBlockedReasons(tenant).length === 0,
        acceptanceBlockedReasons: this.acceptanceBlockedReasons(tenant),
      };
    });
    if (this.takeLostAnswer("previewTenantInvitation")) throw new TypeError("Failed to fetch");
    // An answer names its request, as the gateway's `X-Request-Id` does (api-contract-guard N1).
    return { status: 200, body, requestId: uuid() };
  }

  /** `POST /tenant-invitations/accept`. */
  private async acceptTenantInvitation(
    bearer: string | null,
    request: AcceptTenantInvitationBody,
    key: string,
  ): Promise<InvitationAnswer> {
    await this.delay("acceptTenantInvitation");
    const body = this.write((state) => {
      // (1) a bearer that was sent: the gateway resolves it before its handler reads anything (401 when not valid).
      const session = bearer ? this.sessionOf(state, bearer) : null;
      // (2) the key, (3) the body.
      if (!CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
      const { token, identity, canonical } = this.acceptRequest(request);
      // (4) no bearer and no new identity: the gateway's 401, before tenant-service is called (TAS-564 G1).
      if (identity === null && session === null) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
      // (5) the token and its company (`load`: a DELETED one is 404).
      const invitation = this.invitationByToken(state, token);
      const tenant = this.invitationTenant(state, invitation);
      // (6) the receipt: a digest of the canonical body, never the body. (4) left a new identity or a session.
      const hash = sha256Hex(canonical);
      const scope = identity !== null ? `token:${sha256Hex(token)}` : (session as StoredSession).userId;
      const stored = state.inviteReceipts[`${scope}:acceptTenantInvitation:${key}`];
      if (stored) {
        if (stored.hash !== hash) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
        return stored.answer;
      }
      // (7) the hook, (8) the invitation's state.
      const refusal = this.takeRefusal("acceptTenantInvitation");
      if (refusal) throw refusal;
      if (invitation.state === "ACCEPTED") {
        // The account that accepted it gets its membership as it is now, under any key; anyone else 409.
        const own =
          identity === null
            ? session !== null &&
              session.userId === invitation.acceptedBy &&
              sameInvitationEmail(this.accountStore.accountProfile(session.userId)?.email ?? null, invitation.email)
            : invitation.acceptedViaRegistration === true;
        const membership = state.memberships.find((item) => item.tenantId === invitation.tenantId && item.userId === invitation.acceptedBy);
        if (!own || !membership) throw problem(409, "INVALID_STATE", "The invitation was already accepted");
        // A new identity on its own registration: auth-service's policy, then (not modelled) its password.
        if (identity !== null) this.refuseByPasswordPolicy(identity.password);
        return this.acceptanceAnswer(state, tenant, membership, invitation);
      }
      this.checkInvitationState(invitation);
      // (9) the company closed — not ACTIVE (DELETING included), paused, blocked or disputed: `requireAcceptable`,
      // before the identity is resolved (TAS-564 P2); its reasons named since develop `38459ba2`.
      const blocked = this.acceptanceBlockedReasons(tenant);
      if (blocked.length > 0) throw readOnlyRefusal(blocked);
      // (10) the identity — an existing one has a session: (4) answered a request with neither.
      if (identity === null) {
        const email = this.accountStore.accountProfile((session as StoredSession).userId)?.email ?? null;
        if (!sameInvitationEmail(email, invitation.email)) {
          throw problem(422, "INVITATION_EMAIL_MISMATCH", "The invitation is for another email address");
        }
      } else {
        // auth-service's `register`: the policy, then the address.
        this.refuseByPasswordPolicy(identity.password);
        if (this.accountStore.accountIdByEmail(invitation.email) !== null) {
          throw problem(401, "AUTHENTICATION_REQUIRED", "Sign in to accept this invitation");
        }
      }
      // A current member who is SUSPENDED (develop `38459ba2`, `acceptLocked`): 409 [`MEMBERSHIP_SUSPENDED`], and the
      // invitation and its seat are kept.
      if (identity === null) {
        const own = state.memberships.find((item) => item.tenantId === tenant.id && item.userId === (session as StoredSession).userId);
        if (own && own.state !== "REMOVED" && this.membershipState(state, tenant.id, own.userId) === "SUSPENDED") {
          throw reasonedProblem(409, "INVALID_STATE", "Membership is suspended", "MEMBERSHIP_SUSPENDED");
        }
      }
      // (11) the effect.
      const at = new Date(this.lifecycleNow()).toISOString();
      let userId: string;
      if (identity === null) {
        userId = (session as StoredSession).userId;
      } else {
        const account: StoredAccount = { id: uuid(), email: invitation.email, displayName: identity.displayName, createdAt: at };
        state.accounts.push(account);
        this.applyAccounts(state);
        userId = account.id;
      }
      const row = state.memberships.find((item) => item.tenantId === tenant.id && item.userId === userId);
      const current = row !== undefined && row.state !== "REMOVED";
      let membership: StoredMembership;
      if (row && current) {
        // A current member keeps the membership it has; the seat the invitation held is released below.
        membership = row;
      } else if (row) {
        // A removed member invited back: the same row, ACTIVE again — without the project rows it lost.
        row.state = "ACTIVE";
        row.role = invitation.role;
        row.version += 1;
        row.joinedAt = at;
        membership = row;
      } else {
        membership = { id: uuid(), tenantId: tenant.id, userId, role: invitation.role, state: "ACTIVE", version: 1, joinedAt: at };
        state.memberships.push(membership);
      }
      // The reservation becomes the seat (one PENDING less, one ACTIVE more) — or, for a current member, is released.
      if (!current) tenant.generation += 1;
      tenant.quotaVersion += 1;
      invitation.state = "ACCEPTED";
      invitation.version += 1;
      invitation.acceptedBy = userId;
      invitation.acceptedAt = at;
      invitation.acceptedMembershipVersion = membership.version;
      // Through its own registration (`acceptance_registration_id`): only then may a new identity replay it (P4).
      if (identity !== null) invitation.acceptedViaRegistration = true;
      const active = this.membershipState(state, tenant.id, userId) === "ACTIVE";
      // The grants, re-checked against the company as it is now.
      const store = this.tenantStore(tenant.id);
      this.applyMemberChanges(tenant.id, this.memberChangesOf(state, tenant.id));
      const forced = this.hooks().acceptSkips ?? {};
      for (const grant of invitation.projectGrants) {
        const hooked = forced[grant.projectId];
        const availability = store.projectAvailability(grant.projectId);
        const reason =
          typeof hooked === "string" && hooked !== ""
            ? hooked
            : availability === "missing"
              ? "PROJECT_REMOVED"
              : availability === "archived" || !active
                ? "PROJECT_UNAVAILABLE"
                : null;
        if (reason !== null) {
          grant.outcome = "SKIPPED";
          grant.outcomeReason = reason;
          continue;
        }
        grant.outcome = "GRANTED";
        grant.projectName = store.projectName(grant.projectId) ?? undefined;
        if (!state.granted.some((item) => item.tenantId === tenant.id && item.userId === userId && item.projectId === grant.projectId)) {
          state.granted.push({ tenantId: tenant.id, userId, projectId: grant.projectId, role: grant.role, seq: this.nextSeq(state) });
        }
      }
      this.applyMemberChanges(tenant.id, this.memberChangesOf(state, tenant.id));
      // The company's log (TAS-524, B8), as the success path's last step: by
      // the person who accepted, about the invitation — a replay writes none.
      this.recordActivity(
        state,
        tenant.id,
        "INVITATION_ACCEPTED",
        this.activityActor(userId),
        { type: "INVITATION", id: invitation.id, email: invitation.email },
        undefined,
        at,
      );
      const answer = this.acceptanceAnswer(state, tenant, membership, invitation);
      state.inviteReceipts[`${identity !== null ? `token:${sha256Hex(token)}` : userId}:acceptTenantInvitation:${key}`] = { hash, answer };
      return answer;
    });
    // Applied, and the answer never arrives (`loseAnswer: ["acceptTenantInvitation"]`): the same key replays it.
    if (this.takeLostAnswer("acceptTenantInvitation")) throw new TypeError("Failed to fetch");
    return { status: 200, body, requestId: uuid() };
  }

  /**
   * What stops an acceptance (develop `38459ba2`, `blockedReasons`): a DELETING
   * company [`TENANT_DELETING`], any other lifecycle but ACTIVE
   * [`TENANT_INACTIVE`], else its closing restrictions, sorted. Empty — open.
   */
  private acceptanceBlockedReasons(tenant: StoredTenant): string[] {
    if (tenant.lifecycle === "DELETING") return ["TENANT_DELETING"];
    if (tenant.lifecycle !== "ACTIVE") return ["TENANT_INACTIVE"];
    return this.restrictionsOf(tenant)
      .filter((code) => INVITE_ACCEPT_CLOSING.has(code))
      .sort();
  }

  /**
   * An accepted invitation's answer, from what was stored at acceptance: each
   * granted project with its name — skipped `PROJECT_UNAVAILABLE` once the
   * membership is no longer ACTIVE or no longer the one it was accepted on —
   * and each skipped one with its reason (develop `13e240d2`,
   * `continueAcceptance`).
   */
  private acceptanceAnswer(state: ServerState, tenant: StoredTenant, membership: StoredMembership, invitation: StoredInvitation) {
    const still =
      this.membershipState(state, tenant.id, membership.userId) === "ACTIVE" &&
      (invitation.acceptedMembershipVersion === undefined || invitation.acceptedMembershipVersion === membership.version);
    const store = this.tenantStore(tenant.id);
    const grantedProjects: Array<{ projectId: string; projectName: string | null; role: string }> = [];
    const skippedProjects: Array<{ projectId: string; reason: string }> = [];
    for (const grant of invitation.projectGrants) {
      if (grant.outcome === "GRANTED" && still) {
        grantedProjects.push({ projectId: grant.projectId, projectName: grant.projectName ?? store.projectName(grant.projectId), role: grant.role });
      } else if (grant.outcome === "GRANTED") {
        skippedProjects.push({ projectId: grant.projectId, reason: "PROJECT_UNAVAILABLE" });
      } else if (grant.outcome === "SKIPPED") {
        skippedProjects.push({ projectId: grant.projectId, reason: grant.outcomeReason ?? "PROJECT_UNAVAILABLE" });
      }
    }
    return { membership: this.wireMembership(state, tenant, membership), grantedProjects, skippedProjects };
  }

  /** `InvitationTokenRequest.token`: a string of 32–512 characters, else 400 with the field. */
  private invitationToken(token: unknown): string {
    if (typeof token !== "string" || token.length < INVITATION_TOKEN_MIN || token.length > INVITATION_TOKEN_MAX) {
      throw invalid("Invalid request", [
        { field: "token", code: "INVALID", message: `token must be ${INVITATION_TOKEN_MIN}–${INVITATION_TOKEN_MAX} characters` },
      ]);
    }
    return token;
  }

  /**
   * auth-service's password policy after the gateway's 12–128 (develop
   * `38459ba2`, `PasswordValidator.validateForInvitation`): `password` marked
   * `FORMAT` (`REQUIRED` when blank) and the rule in `details.reason`.
   */
  private refuseByPasswordPolicy(password: string): void {
    const policy = passwordPolicyRefusal(password);
    if (policy === null) return;
    const reason = PASSWORD_POLICY_REASONS[policy] ?? "PASSWORD_LENGTH";
    const violation = reason === "PASSWORD_REQUIRED" ? "REQUIRED" : "FORMAT";
    throw reasonedProblem(400, "VALIDATION_FAILED", policy, reason, { field: "password", violation }, [
      { field: "password", code: violation, message: violation === "REQUIRED" ? "This field is required" : "Invalid format" },
    ]);
  }

  /**
   * `AcceptInvitationRequest`: the token, and either none of `displayName`,
   * `password` and `termsAccepted` or all three — a name of 1–120 code points
   * after the trim with no control character, a password of 12–128 code
   * points, `termsAccepted: true`. Each failure is a violation of its field.
   * `canonical` is what the receipt's digest is made of: the fields as sent,
   * in the schema's order.
   */
  private acceptRequest(request: unknown): { token: string; identity: { displayName: string; password: string } | null; canonical: string } {
    const row = typeof request === "object" && request !== null ? (request as Record<string, unknown>) : {};
    const violations: FieldViolation[] = [];
    const token = row.token;
    if (typeof token !== "string" || token.length < INVITATION_TOKEN_MIN || token.length > INVITATION_TOKEN_MAX) {
      violations.push({ field: "token", code: "INVALID", message: `token must be ${INVITATION_TOKEN_MIN}–${INVITATION_TOKEN_MAX} characters` });
    }
    const fields = ["displayName", "password", "termsAccepted"] as const;
    const present = fields.filter((field) => Object.hasOwn(row, field));
    let identity: { displayName: string; password: string } | null = null;
    if (present.length > 0 && present.length < fields.length) {
      for (const field of fields.filter((item) => !present.includes(item))) {
        violations.push({ field, code: "REQUIRED", message: "displayName, password and termsAccepted are sent together" });
      }
    } else if (present.length === fields.length) {
      const name = normalizeDisplayName(row.displayName);
      if (name === null || [...name].length > JOIN_DISPLAY_NAME_MAX) {
        violations.push({
          field: "displayName",
          code: "INVALID",
          message: `displayName must be 1–${JOIN_DISPLAY_NAME_MAX} characters with no control characters`,
        });
      }
      const length = typeof row.password === "string" ? [...row.password].length : -1;
      if (length < JOIN_PASSWORD_MIN || length > JOIN_PASSWORD_MAX) {
        violations.push({ field: "password", code: "FORMAT", message: "Invalid format" });
      }
      if (row.termsAccepted !== true) violations.push({ field: "termsAccepted", code: "INVALID", message: "termsAccepted must be true" });
      identity = { displayName: name ?? "", password: typeof row.password === "string" ? row.password : "" };
    }
    // The gateway's own length rule names it (develop `38459ba2`): a password under 12 code points, alone at fault.
    const short = identity !== null && typeof row.password === "string" && [...row.password].length < JOIN_PASSWORD_MIN;
    if (violations.length === 1 && short) {
      throw reasonedProblem(400, "VALIDATION_FAILED", "Invalid password length", "PASSWORD_LENGTH", { field: "password", violation: "FORMAT" }, violations);
    }
    if (violations.length > 0) throw invalid("Invalid request", violations);
    const canonical = JSON.stringify(
      identity === null
        ? { token }
        : { token, displayName: row.displayName, password: row.password, termsAccepted: row.termsAccepted },
    );
    return { token: token as string, identity, canonical };
  }

  /** The invitation a link's token names — 404 for none, and for a revoked one, which is hidden the same way (Q3 R1). */
  private invitationByToken(state: ServerState, token: string): StoredInvitation {
    const invitation = state.invitations.find((item) => item.token === token);
    if (!invitation || invitation.state === "REVOKED") throw problem(404, "RESOURCE_NOT_FOUND", "Invitation not found");
    return invitation;
  }

  /**
   * The invitation's company as tenant-service's `load` reads it with the
   * token (develop `13e240d2`): only DELETED is filtered out — 404, before any
   * check of the invitation's state. A DELETING company loads; its
   * `acceptance_open` is false, so the preview says closed and the accept is
   * 403 `READ_ONLY` with no reasons, as for a paused one.
   */
  private invitationTenant(state: ServerState, invitation: StoredInvitation): StoredTenant {
    const tenant = state.tenants.find((item) => item.id === invitation.tenantId);
    if (!tenant || tenant.lifecycle === "DELETED") throw problem(404, "RESOURCE_NOT_FOUND", "Invitation not found");
    return tenant;
  }

  /** The invitation's state — accepted: 409 `INVALID_STATE`; expired: 422 `INVITATION_EXPIRED`; anything but PENDING: 409. The accept answers its own account's ACCEPTED one before this. */
  private checkInvitationState(invitation: StoredInvitation): void {
    if (invitation.state === "EXPIRED") throw problem(422, "INVITATION_EXPIRED", "The invitation has expired");
    if (invitation.state !== "PENDING") throw problem(409, "INVALID_STATE", "The invitation was already accepted");
  }

  /* ------------------------------------- a project's issue counter (TAS-528) */

  /**
   * `GET /tenants/{t}/projects/{p}/task-quota` (api-contract-guard §6 rules
   * 1–7): the member routes' order of checks up to the caller ACTIVE, then a
   * content read's lifecycle gates — awaiting the first payment 409
   * `PAYMENT_PENDING` [`PENDING_FIRST_PAYMENT`], any other state but ACTIVE
   * 409 `INVALID_STATE`, a pause or a block with the read flag off 403
   * `CAPABILITY_DISABLED` with every restriction; never refused for
   * `OVER_QUOTA`, `PAYMENT_EXPIRED` or a dispute (the read answers under
   * financial READ_ONLY). Then the project's ACL: a project of this company
   * the reader is a member of — any role — or any of its projects for a
   * company admin or the owner (implicit project ADMIN); anything else,
   * another company's project included, is the concealed 404
   * `RESOURCE_NOT_FOUND`. Archived projects answer.
   *
   * The answer is the blueprint's `QuotaUsage` exactly: `used` the counter a
   * new issue is checked against (0 for a project that has created none),
   * `reserved` "0", the plan's `TASK_LIFETIME` as `limit` or `unlimited`, and
   * `version` — the mock's own — the counter plus one.
   */
  private async getProjectTaskQuota(bearer: string | null, tenantId: string, projectId: string): Promise<unknown> {
    await this.delay("getProjectTaskQuota");
    const answer = this.read((state) => {
      if (!bearer) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
      const session = this.sessionOf(state, bearer);
      if (session.kind === "WEB_GLOBAL") throw problem(400, "TENANT_REQUIRED", "A company session is required");
      const refusal = this.takeRefusal("getProjectTaskQuota");
      if (refusal) throw refusal;
      if (!UUID_PATTERN.test(tenantId)) throw problem(400, "VALIDATION_FAILED", "tenantId must be a UUID");
      if (session.tenantId !== tenantId) throw problem(403, "TENANT_MISMATCH", "The session is for another tenant");
      const tenant = state.tenants.find((item) => item.id === tenantId);
      if (!tenant || tenant.lifecycle === "DELETED") throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
      const actor = state.memberships.find((item) => item.tenantId === tenantId && item.userId === session.userId);
      if (!actor || this.membershipState(state, tenantId, session.userId) !== "ACTIVE") {
        throw problem(403, "MEMBERSHIP_INACTIVE", "Membership is not active");
      }
      if (tenant.lifecycle === "AWAITING_PAYMENT" || tenant.restrictions.includes("PENDING_FIRST_PAYMENT")) {
        throw problem(409, "PAYMENT_PENDING", "The company awaits its first payment", ["PENDING_FIRST_PAYMENT"]);
      }
      if (tenant.lifecycle !== "ACTIVE") throw problem(409, "INVALID_STATE", "The tenant is not active");
      if (closesContent(tenant.restrictions) && !this.contentReadUnderRestriction()) {
        throw problem(403, "CAPABILITY_DISABLED", "Project content is not available", orderedRestrictions(tenant.restrictions));
      }
      if (!UUID_PATTERN.test(projectId)) throw problem(400, "VALIDATION_FAILED", "projectId must be a UUID");
      const store = this.tenantStore(tenantId);
      this.applyMemberChanges(tenantId, this.memberChangesOf(state, tenantId));
      if (!store.restoreSession(session.userId)) throw problem(401, "AUTHENTICATION_REQUIRED", "Invalid session");
      const companyAdmin = actor.role === "TENANT_ADMIN" || tenant.ownerId === session.userId;
      if (!store.canReadProject(projectId, companyAdmin)) throw problem(404, "RESOURCE_NOT_FOUND", "Project not found");
      const count = this.lifetimeCount(state, tenantId, projectId);
      const limit = this.planLimitOf(tenant.subscription.planVersionId, "TASK_LIFETIME");
      return {
        kind: "TASK_LIFETIME",
        projectId,
        used: String(count),
        reserved: "0",
        ...(limit === null ? { unlimited: true } : { limit, unlimited: false }),
        version: String(count + 1),
      };
    });
    if (this.takeLostAnswer("getProjectTaskQuota")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `POST /tenants/{t}/projects/{p}/deletion` (TAS-531, api-contract-guard §7
   * rule 1), in develop's order of checks (`ProjectDeletionController.java`,
   * `ProjectDeletions.java`, `TenantProjectApi.java:203-229`):
   *
   * 1. the company session — none 401, the account's 400 `TENANT_REQUIRED`,
   *    then `refuseNext`, another company's 403 `TENANT_MISMATCH`, a deleted
   *    one 404, a lapsed membership 403 `MEMBERSHIP_INACTIVE`, a company not
   *    open 409 `INVALID_STATE` (one awaiting its first payment goes on, to
   *    be refused by the restriction below);
   * 2. the request — the project id, the key (a canonical UUID), `If-Match`
   *    (none 428 `VERSION_CONFLICT`; malformed, negative or past an int 400)
   *    and the typed key (1–64 characters) — 400 `VALIDATION_FAILED`. The
   *    session layer always sends `confirmed: true`, so develop's 422 for
   *    `confirmed: false` cannot be reached through it;
   * 3. the key's receipt, by company, actor and key: the same project,
   *    `If-Match` and typed key answer the operation as it now is — the role
   *    and the restriction checked again while the project still exists —
   *    and anything else is 409 `IDEMPOTENCY_CONFLICT`;
   * 4. the project, archived and being deleted included: none, or one the
   *    reader is not on (unless a company admin), is the concealed 404
   *    `RESOURCE_NOT_FOUND`;
   * 5. the role — a project ADMIN, the owner or a company admin — else 403
   *    `SCOPE_DENIED`;
   * 6. develop's RECOVERY profile: everyone is refused 403 `READ_ONLY` (the
   *    first reason) under `PLATFORM_BLOCK`, `OWNER_PAUSE`, `PAYMENT_DISPUTE`
   *    and `PENDING_FIRST_PAYMENT`, and a project admin who is not a company
   *    admin under `PAYMENT_EXPIRED` and `OVER_QUOTA` too;
   * 7. a stale `If-Match` 412 `VERSION_CONFLICT`; a typed key that is not the
   *    project's, exactly and case-sensitively, 422 `CONFIRMATION_REQUIRED`;
   * 8. a project already being deleted 409 `PROJECT_DELETING` — outside the
   *    contract's dictionary (A191);
   * 9. otherwise a `RUNNING` `PROJECT_DELETE` operation naming the project
   *    (`resourceId`), its record and receipt, and the project hidden from
   *    every read and write — its place and its bytes still counted.
   *
   * A refusal stores nothing. `loseAnswer` drops the answer once it is stored.
   */
  private async deleteProjectIrreversibly(
    bearer: string | null,
    tenantId: string,
    projectId: string,
    version: string,
    keyText: string,
    key: string,
  ): Promise<unknown> {
    await this.delay("deleteProjectIrreversibly");
    const answer = this.write((state) => {
      if (!bearer) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
      const session = this.sessionOf(state, bearer);
      if (session.kind === "WEB_GLOBAL") throw problem(400, "TENANT_REQUIRED", "A company session is required");
      const refusal = this.takeRefusal("deleteProjectIrreversibly");
      if (refusal) throw refusal;
      if (!UUID_PATTERN.test(tenantId)) throw problem(400, "VALIDATION_FAILED", "tenantId must be a UUID");
      if (session.tenantId !== tenantId) throw problem(403, "TENANT_MISMATCH", "The session is for another tenant");
      const tenant = state.tenants.find((item) => item.id === tenantId);
      if (!tenant || tenant.lifecycle === "DELETED") throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
      const actor = state.memberships.find((item) => item.tenantId === tenantId && item.userId === session.userId);
      if (!actor || this.membershipState(state, tenantId, session.userId) !== "ACTIVE") {
        throw problem(403, "MEMBERSHIP_INACTIVE", "Membership is not active");
      }
      if (tenant.lifecycle !== "ACTIVE" && tenant.lifecycle !== "AWAITING_PAYMENT") throw problem(409, "INVALID_STATE", "The tenant is not active");
      if (!UUID_PATTERN.test(projectId)) throw problem(400, "VALIDATION_FAILED", "projectId must be a UUID");
      this.checkKey(key);
      if (version === "") throw problem(428, "VERSION_CONFLICT", "If-Match is required");
      if (!/^(0|[1-9][0-9]*)$/.test(version) || BigInt(version) > MAX_PROJECT_VERSION) {
        throw problem(400, "VALIDATION_FAILED", "If-Match must be a quoted version");
      }
      if (keyText.length < 1 || [...keyText].length > 64) throw problem(400, "VALIDATION_FAILED", "confirmedProjectKey must be 1–64 characters");

      const store = this.tenantStore(tenantId);
      this.applyMemberChanges(tenantId, this.memberChangesOf(state, tenantId));
      if (!store.restoreSession(session.userId)) throw problem(401, "AUTHENTICATION_REQUIRED", "Invalid session");
      const companyAdmin = actor.role === "TENANT_ADMIN" || tenant.ownerId === session.userId;
      const restrictions = orderedRestrictions(this.restrictionsOf(tenant));
      const allowed = (target: { admin: boolean }) => {
        if (!target.admin) throw problem(403, "SCOPE_DENIED", "Only a project or company admin can delete a project");
        const refused = restrictions.find(
          (code) => PROJECT_DELETE_REFUSED.includes(code) || (!companyAdmin && PROJECT_DELETE_ADMINS_ONLY.includes(code)),
        );
        if (refused !== undefined) throw problem(403, "READ_ONLY", "The tenant is read-only", [refused]);
      };

      const receipt = state.projectDeletions.find((item) => item.tenantId === tenantId && item.actorId === session.userId && item.key === key);
      if (receipt !== undefined) {
        if (receipt.projectId !== projectId || receipt.version !== version || receipt.keyText !== keyText) {
          throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
        }
        const operation = state.operations.find((item) => item.id === receipt.operationId);
        if (!operation) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
        if (receipt.phase === "DELETING") {
          const target = store.deletionTarget(projectId, companyAdmin);
          if (target === null) throw problem(404, "RESOURCE_NOT_FOUND", "Project not found");
          allowed(target);
        }
        return this.wireOperation(operation, false);
      }

      const target = store.deletionTarget(projectId, companyAdmin);
      if (target === null) throw problem(404, "RESOURCE_NOT_FOUND", "Project not found");
      allowed(target);
      if (target.version !== version) throw problem(412, "VERSION_CONFLICT", "The project has changed");
      if (target.projectKey !== keyText) throw problem(422, "CONFIRMATION_REQUIRED", "The project key does not match");
      if (target.deleting) throw problem(409, "PROJECT_DELETING", "The project is being deleted");

      const at = new Date(this.lifecycleNow()).toISOString();
      const operation: StoredOperation = {
        id: uuid(),
        tenantId,
        actorId: session.userId,
        type: PROJECT_DELETE_TYPE,
        createdAt: at,
        state: "RUNNING",
        updatedAt: at,
        resourceId: projectId,
      };
      state.operations.push(operation);
      state.projectDeletions.push({
        tenantId,
        projectId,
        operationId: operation.id,
        actorId: session.userId,
        key,
        version,
        keyText,
        phase: "DELETING",
        reads: 0,
      });
      store.hideProject(projectId);
      return this.wireOperation(operation, false);
    });
    if (this.takeLostAnswer("deleteProjectIrreversibly")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /* ----------------------------------------- the company's activity (TAS-524) */

  /**
   * `GET /tenants/{t}/activity` — proposed on TAS-523, not in the blueprint
   * (api-contract-guard B8). The invitations list's order of checks
   * (`ADMIN_READ`: a company session of exactly this company, a `refuseNext`
   * hook, the company there, 409 while it is being set up, the caller ACTIVE,
   * a company admin — 403 `SCOPE_DENIED` for a member), and no restriction
   * refuses it. Then the parameters, each refusal a 400 `VALIDATION_FAILED`
   * whose violation names it: `limit` 1–100, `actorUserId` a UUID, every
   * `kind` one of the sixteen, `cursor` one this route wrote for the same
   * reader, company and filters. Newest first — `createdAt`, then the mock's
   * sequence — on a keyset cursor, so records written at the head meanwhile
   * neither repeat nor shift a later page; a filter without a match is an
   * empty page. The cursor never expires here (the proposal's 15 minutes is
   * the server's).
   */
  private async listTenantActivity(bearer: string | null, tenantId: string, params: ListTenantActivityParams): Promise<unknown> {
    await this.delay("listTenantActivity");
    const answer = this.read((state) => {
      const { session } =
        this.administrativeRead(state, bearer, tenantId, "listTenantActivity") ??
        this.authorizeMembers(state, bearer, tenantId, "listTenantActivity", "ADMIN_READ");
      const violations: FieldViolation[] = [];
      const limit = params.limit ?? 50;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) violations.push({ field: "limit", code: "INVALID", message: "limit must be 1-100" });
      const actorId = params.actorUserId;
      if (actorId !== undefined && !ACTOR_ID_PATTERN.test(actorId)) {
        violations.push({ field: "actorUserId", code: "INVALID", message: "actorUserId must be a UUID" });
      }
      const kinds = activityKindsParam(params.kinds);
      if (kinds.some((kind) => !isKnownActivityKind(kind))) violations.push({ field: "kind", code: "INVALID", message: "kind is not an activity kind" });
      if (violations.length > 0) throw invalid("Invalid request", violations);
      const bound = `${session.userId}:activity:${tenantId}:${actorId?.toLowerCase() ?? ""}:${kinds.join(",")}`;
      const after = params.cursor === undefined ? null : this.readActivityCursor(params.cursor, bound);
      const listed = state.activity
        .filter(
          (item) =>
            item.tenantId === tenantId &&
            (actorId === undefined || item.actor.userId === actorId.toLowerCase()) &&
            (kinds.length === 0 || kinds.includes(item.kind)) &&
            (after === null || Date.parse(item.createdAt) < after.t || (Date.parse(item.createdAt) === after.t && item.seq < after.s)),
        )
        .sort(newestFirst);
      const page = listed.slice(0, limit);
      const last = page[page.length - 1];
      const items = page.map((item) => this.wireActivity(item));
      return listed.length > limit && last ? { items, nextCursor: this.writeActivityCursor(last, bound) } : { items };
    });
    if (this.takeLostAnswer("listTenantActivity")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** `ActivityRecord` as the proposal has it: optional names absent, `details` only when the kind carries them. */
  private wireActivity(item: StoredActivity): unknown {
    const { seq: _seq, details, actor, target, ...rest } = item;
    return { ...rest, actor: { ...actor }, target: { ...target }, ...(details ? { details: structuredClone(details) } : {}) };
  }

  private writeActivityCursor(item: StoredActivity, bound: string): string {
    return btoa(JSON.stringify({ t: Date.parse(item.createdAt), s: item.seq, b: bound }));
  }

  /** The record a cursor continues after, or a 400 naming `cursor` — another reader's, company's or filter's included. */
  private readActivityCursor(cursor: string, bound: string): { t: number; s: number } {
    try {
      const parsed = JSON.parse(atob(cursor)) as { t?: unknown; s?: unknown; b?: unknown };
      if (parsed.b === bound && typeof parsed.t === "number" && Number.isFinite(parsed.t) && typeof parsed.s === "number" && Number.isInteger(parsed.s)) {
        return { t: parsed.t, s: parsed.s };
      }
    } catch {
      // falls through to the refusal
    }
    throw invalid("Invalid request", [{ field: "cursor", code: "INVALID", message: "cursor is not valid for this request" }]);
  }

  /** The person as the account store names them now — a write snapshots it (B8); an id nobody holds, bare. */
  private person(userId: string): { userId: string; displayName?: string; email?: string } {
    const profile = this.accountStore.accountProfile(userId);
    return profile ? { userId, displayName: profile.displayName, email: profile.email } : { userId };
  }

  private activityActor(userId: string): StoredActivity["actor"] {
    return { ...this.person(userId), platformAdmin: false };
  }

  private activityMember(userId: string): StoredActivityTarget {
    const { userId: id, ...named } = this.person(userId);
    return { type: "MEMBER", id, ...named };
  }

  /**
   * A record of an action that took effect (B8) — called as the last step of
   * a write's success path, so a refusal, a replay and a no-op write none; on
   * the lifecycle clock unless `at` says when. The newest `ACTIVITY_CAP` of the
   * company's are kept.
   */
  private recordActivity(
    state: ServerState,
    tenantId: string,
    kind: string,
    actor: StoredActivity["actor"],
    target: StoredActivityTarget,
    details?: Record<string, unknown>,
    at: string = new Date(this.lifecycleNow()).toISOString(),
  ): void {
    const seq = state.activity.reduce((top, item) => Math.max(top, item.seq), 0) + 1;
    state.activity.push({ id: uuid(), tenantId, seq, createdAt: at, actor, kind, target, ...(details ? { details } : {}), outcome: "SUCCEEDED" });
    const own = state.activity.filter((item) => item.tenantId === tenantId);
    if (own.length <= ACTIVITY_CAP) return;
    const dropped = new Set(own.sort(newestFirst).slice(ACTIVITY_CAP));
    state.activity = state.activity.filter((item) => !dropped.has(item));
  }

  /* --------------------------- tokens for one company, the account's lists (TAS-509) */

  /**
   * `POST /account/tenant-tokens` (`createTenantPersonalToken`, TAS-509) in
   * api-contract-guard ruling 6's order — the service's, where the blueprint
   * is silent the mock's own (docs/ai/API-DIVERGENCE.md «TAS-509»):
   *
   * 1. a bearer and a live session (401), then a `refuseNext` hook;
   * 2. the body's shape and the key — `tenantId` a UUID, `name` 1–100,
   *    `scopes` one or two unique of `read` / `write`, `expiresInDays` a whole
   *    1–90, nothing else; the key a canonical UUID — 400 `VALIDATION_FAILED`,
   *    no violations (the TAS-501 precedent);
   * 3. the credential: the account session is 403 `SESSION_REQUIRED`, another
   *    company's session 403 `TENANT_MISMATCH`;
   * 4. the company there (404 `TENANT_NOT_FOUND`) and the caller ACTIVE in it
   *    (403 `MEMBERSHIP_INACTIVE`);
   * 5. the platform's flags: `PERSONAL_API_TOKENS` off, or a FREE company
   *    without `FREE_PERSONAL_API_TOKENS`, is 403 `CAPABILITY_DISABLED` with no
   *    reasons — never a pause, a block, a payment or the lifecycle;
   * 6. the trimmed name, the canonical scopes and the lifetime against
   *    `min(90, policy)` — 400 `VALIDATION_FAILED`;
   * 7. the key's receipt, after admission so a replay is admitted again: the
   *    same body within 60 s answers the same token and secret; another body
   *    409 `IDEMPOTENCY_CONFLICT`; after 60 s, or once the token is revoked or
   *    expired, 409 `INVALID_STATE`;
   * 8. the cap: as many unexpired tokens as the policy allows — legacy and
   *    every company's alike — is 422 `QUOTA_EXCEEDED`.
   *
   * No rate budget (only the hook), and no notification of the creation in the
   * companies build. The token is stored without its value; the value lives in
   * the receipt, in this page's memory, for the 60 s.
   */
  private async createTenantPersonalToken(bearer: string | null, body: TenantPersonalTokenBody, key: string): Promise<unknown> {
    await this.delay("createTenantPersonalToken");
    const answer = this.write((state) => {
      if (!bearer) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
      const session = this.sessionOf(state, bearer);
      const refusal = this.takeRefusal("createTenantPersonalToken");
      if (refusal) throw refusal;
      const wire = (typeof body === "object" && body !== null ? body : {}) as unknown as Record<string, unknown>;
      const { tenantId, name, scopes, expiresInDays } = wire;
      const shaped =
        Object.keys(wire).every((field) => ["tenantId", "name", "scopes", "expiresInDays"].includes(field)) &&
        typeof tenantId === "string" &&
        UUID_PATTERN.test(tenantId) &&
        typeof name === "string" &&
        name.length >= 1 &&
        name.length <= 100 &&
        Array.isArray(scopes) &&
        scopes.length >= 1 &&
        scopes.length <= 2 &&
        new Set(scopes).size === scopes.length &&
        scopes.every((scope) => scope === "read" || scope === "write") &&
        typeof expiresInDays === "number" &&
        Number.isInteger(expiresInDays) &&
        expiresInDays >= 1 &&
        expiresInDays <= TENANT_TOKEN_MAX_DAYS;
      if (!shaped || !CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Invalid request");
      if (session.kind === "WEB_GLOBAL") throw problem(403, "SESSION_REQUIRED", "A company session is required");
      if (session.tenantId !== tenantId) throw problem(403, "TENANT_MISMATCH", "The session is for another tenant");
      const tenant = state.tenants.find((item) => item.id === tenantId);
      if (!tenant || tenant.lifecycle === "DELETED") throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
      if (this.membershipState(state, tenantId, session.userId) !== "ACTIVE") {
        throw problem(403, "MEMBERSHIP_INACTIVE", "Membership is not active");
      }
      const flags = this.hooks().platformFlags ?? {};
      const tokensOn = flags.PERSONAL_API_TOKENS !== false;
      const freeOn = flags.FREE_PERSONAL_API_TOKENS === true;
      if (!tokensOn || (this.isFreePlan(tenant.subscription.planVersionId) && !freeOn)) {
        throw problem(403, "CAPABILITY_DISABLED", "Personal API tokens are not available");
      }
      const trimmed = name.trim();
      const asked = [...scopes].sort().join(",");
      if (!trimmed || trimmed.length > 100 || (asked !== "read" && asked !== "read,write")) {
        throw problem(400, "VALIDATION_FAILED", "Invalid request");
      }
      if (expiresInDays > Math.min(TENANT_TOKEN_MAX_DAYS, TOKEN_POLICY.maxLifetimeDays)) {
        throw problem(400, "VALIDATION_FAILED", "Token lifetime is outside policy");
      }
      const now = this.now();
      const receiptKey = `${session.userId}:${key}`;
      const hash = JSON.stringify({ tenantId, name, scopes: asked, expiresInDays });
      const receipt = this.tokenReceipts.get(receiptKey);
      if (receipt) {
        if (receipt.hash !== hash) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
        const live = state.personalTokens.some(
          (token) => token.id === receipt.tokenId && token.userId === session.userId && Date.parse(token.expiresAt) > now,
        );
        if (now - receipt.at > SECRET_RECEIPT_MS || !live || receipt.answer === null) {
          receipt.answer = null;
          throw problem(409, "INVALID_STATE", "The token's value is no longer available");
        }
        return structuredClone(receipt.answer);
      }
      const active = state.personalTokens.filter((token) => token.userId === session.userId && Date.parse(token.expiresAt) > now);
      if (active.length >= TOKEN_POLICY.maxActiveTokens) throw problem(422, "QUOTA_EXCEEDED", "Active token limit reached");

      const secret = tokenSecret();
      const token: StoredPersonalToken = {
        userId: session.userId,
        id: uuid(),
        name: trimmed,
        tokenPrefix: secret.slice(0, TOKEN_SHOWN_PREFIX),
        scopes: asked === "read" ? ["read"] : ["read", "write"],
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + expiresInDays * DAY).toISOString(),
        lastUsedAt: null,
        tenantId,
      };
      state.personalTokens.push(token);
      // `PersonalTokenCreated`: the blueprint's `PersonalToken` — no prefix, no last use (ask K4).
      const created = {
        metadata: {
          id: token.id,
          tenantId,
          name: token.name,
          scopes: [...token.scopes],
          createdAt: token.createdAt,
          expiresAt: token.expiresAt,
          revoked: false,
        },
        secret,
      };
      for (const [stale, entry] of this.tokenReceipts) if (entry.at < now - DAY) this.tokenReceipts.delete(stale);
      this.tokenReceipts.set(receiptKey, { hash, tokenId: token.id, at: now, answer: created });
      return structuredClone(created);
    });
    // Made, and the answer never arrives: the same key within 60 s replays it.
    if (this.takeLostAnswer("createTenantPersonalToken")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /* ----------------------------------- an app's connection for one company (TAS-544) */

  /**
   * `POST /auth/tenant-oauth-consents` (`approveTenantOAuthGrant`, TAS-544) in
   * api-contract-guard ruling 8's order — the service's
   * (`TenantOAuthGrantGrpcService`, develop `d2d9a55d`), where the blueprint is
   * silent the mock's own (docs/ai/API-DIVERGENCE.md «TAS-544»):
   *
   * 1. a bearer and a live session (401), then a `refuseNext` hook;
   * 2. the body's shape and the key — exactly `tenantId` and
   *    `authorizationRequestId` (the gateway's `TenantOAuthConsentRequestDto`
   *    at develop `51aeb232`, `additionalProperties: false`, TAS-556): `tenantId`
   *    and the key lowercase canonical UUIDs, `authorizationRequestId` 1–256,
   *    any other key — the old `clientId`, `scopes`, `approved` among them —
   *    400 `VALIDATION_FAILED`;
   * 3. the credential: the account session is 403 `SESSION_REQUIRED`, another
   *    company's session 403 `TENANT_MISMATCH`;
   * 4. the platform's flags: `MCP` off, or a FREE company without `FREE_MCP`,
   *    is 403 `CAPABILITY_DISABLED` with `details.disabledFlags` naming them,
   *    comma-joined — never `reasons`;
   * 5. the caller ACTIVE in the company — 403 `MEMBERSHIP_INACTIVE`;
   * 6. the `consentAccountMismatch` hook: the request belongs to another
   *    account — 403 `ACCOUNT_MISMATCH` (auth-service `OAuthIntrospectionClient`
   *    at `51aeb232`), and **nothing is stored**: the server does not spend the
   *    request, so the same state can be approved once the hook is off;
   * 7. the key's replay, by account: another body 409 `IDEMPOTENCY_CONFLICT`,
   *    past the claim window 409 `INVALID_STATE`, else the same grant;
   * 8. an approval of the same request by the account, for any company — 409
   *    `INVALID_STATE`;
   * 9. a new grant, waiting `consentClaimWindowMs` for the claim.
   *
   * **Any well-formed state counts as pending, and the account as matching
   * unless the hook says otherwise** — only oauth-server could judge them; the
   * client and the scopes are the server's, read from the request it holds, so
   * nothing here names them. The state is stored only as its SHA-256 digest;
   * the answer's `redirectPath` encodes it as Java's `URLEncoder` does (`~` →
   * `%7E`). No connected-app row is created: only the consent page's claim
   * makes one.
   */
  private async approveTenantOAuthGrant(
    bearer: string | null,
    body: TenantOAuthConsentBody,
    key: string,
  ): Promise<{ body: unknown; requestId: string | null }> {
    await this.delay("approveTenantOAuthGrant");
    const wire = (typeof body === "object" && body !== null ? body : {}) as unknown as Record<string, unknown>;
    const { tenantId, authorizationRequestId } = wire;
    // Before the state is read: only its digest is ever kept.
    const stateDigest = typeof authorizationRequestId === "string" ? sha256Hex(authorizationRequestId) : "";
    const answer = this.write((state) => {
      if (!bearer) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
      const session = this.sessionOf(state, bearer);
      const refusal = this.takeRefusal("approveTenantOAuthGrant");
      if (refusal) throw refusal;
      const shaped =
        Object.keys(wire).every((field) => field === "tenantId" || field === "authorizationRequestId") &&
        typeof tenantId === "string" &&
        CANONICAL_KEY.test(tenantId) &&
        typeof authorizationRequestId === "string" &&
        authorizationRequestId.length >= 1 &&
        authorizationRequestId.length <= 256;
      if (!shaped || !CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Invalid request");
      if (session.kind === "WEB_GLOBAL") throw problem(403, "SESSION_REQUIRED", "A company session is required");
      if (session.tenantId !== tenantId) throw problem(403, "TENANT_MISMATCH", "The session is for another tenant");
      const tenant = state.tenants.find((item) => item.id === tenantId);
      if (!tenant || tenant.lifecycle === "DELETED") throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
      const flags = this.hooks().platformFlags ?? {};
      const disabled = [
        ...(flags.MCP === false ? ["MCP"] : []),
        ...(this.isFreePlan(tenant.subscription.planVersionId) && flags.FREE_MCP !== true ? ["FREE_MCP"] : []),
      ];
      if (disabled.length > 0) {
        throw new MockProblemError(403, "CAPABILITY_DISABLED", "MCP is not available", [], null, [], {
          disabledFlags: disabled.join(","),
        });
      }
      if (this.membershipState(state, tenantId, session.userId) !== "ACTIVE") {
        throw problem(403, "MEMBERSHIP_INACTIVE", "Membership is not active");
      }
      // Another account's request: refused, and not spent (TAS-556).
      if (this.hooks().consentAccountMismatch === true) {
        throw new MockProblemError(403, "ACCOUNT_MISMATCH", "The authorization request belongs to another account", [], null, [], {
          code: "ACCOUNT_MISMATCH",
        });
      }
      const now = this.now();
      const bodyDigest = JSON.stringify({ tenantId, stateDigest });
      const replay = state.oauthGrants.find((grant) => grant.userId === session.userId && grant.key === key);
      if (replay) {
        if (replay.bodyDigest !== bodyDigest) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
        if (replay.claimExpiresAt <= now) throw problem(409, "INVALID_STATE", "The approval is no longer pending");
        return consentAnswer(replay, authorizationRequestId);
      }
      if (state.oauthGrants.some((grant) => grant.userId === session.userId && grant.stateDigest === stateDigest)) {
        throw problem(409, "INVALID_STATE", "The authorization request was already approved");
      }
      const window = this.hooks().consentClaimWindowMs;
      const grant: StoredOAuthGrant = {
        userId: session.userId,
        stateDigest,
        key,
        bodyDigest,
        tenantId,
        grantId: uuid(),
        claimExpiresAt: now + (typeof window === "number" && Number.isFinite(window) && window >= 0 ? window : CONSENT_CLAIM_WINDOW_MS),
      };
      // Long past their window, nobody can replay or claim them.
      state.oauthGrants = state.oauthGrants.filter((item) => item.claimExpiresAt > now - DAY);
      state.oauthGrants.push(grant);
      return consentAnswer(grant, authorizationRequestId);
    });
    // Approved, and the answer never arrives: the same key replays the same grant.
    if (this.takeLostAnswer("approveTenantOAuthGrant")) throw new TypeError("Failed to fetch");
    return { body: answer, requestId: uuid() };
  }

  /**
   * The account's own five routes over the shared state (TAS-509), after
   * `serve` checked the session — either web session, as today:
   *
   * - `listAccessTokens` — the reader's tokens that are not revoked, expired
   *   ones included, legacy and every company's, `createdAt` then `id` newest
   *   first, and the policy (`PersonalAccessTokenRepository`);
   * - `revokeAccessToken` — 204 for any id: unknown, another account's,
   *   already revoked;
   * - `listConnectedApps` — one row per app and company, `connectedAt` then
   *   `appId` newest first, a row with no company before the app's others
   *   (`ConnectedAppStore`, `tenant_id NULLS FIRST`); OAuth always on here;
   * - `revokeConnectedApp` — with a company, only that (app, company)
   *   connection, from any web session of the account — an account session or
   *   another company's included (develop `13e240d2`, `RpcMessageClaims` skips
   *   the company match for it; the contract's «из любой действующей
   *   веб-сессии», TAS-564 B9); without one, **every** connection of the app,
   *   in every company (develop `51aeb232`, `ConnectedAppsController` binds
   *   `tenantId` since TAS-556); an app id that is not a UUID is the gateway's
   *   400, as today's mock answers it, and so is a company id that is not one
   *   — `INVALID_ARGUMENT` "Invalid tenantId" there, the legacy envelope of a
   *   route outside the companies paths. 204 when nothing matched;
   * - `revokeConnectedAppWithoutTenant` (develop `55021b13`,
   *   `DELETE /users/me/connected-apps/{appId}/without-tenant`) — only the
   *   app's connections that name no company, from either web session; 204
   *   when nothing matched.
   *
   * None of the five reads which company the calling session is for.
   */
  private accountIntegration(operation: string, userId: string, args: readonly unknown[]): unknown {
    if (operation === "listAccessTokens") {
      return this.read((state): AccessTokenList => {
        const tokens = state.personalTokens
          .filter((token) => token.userId === userId)
          .sort((a, b) => byUnits(b.createdAt, a.createdAt) || byUnits(b.id, a.id))
          .map(({ userId: _owner, ...token }) => structuredClone(token));
        return { tokens, policy: { ...TOKEN_POLICY } };
      });
    }
    if (operation === "revokeAccessToken") {
      const tokenId = typeof args[0] === "string" ? args[0] : "";
      this.write((state) => {
        state.personalTokens = state.personalTokens.filter((token) => !(token.userId === userId && token.id === tokenId));
      });
      return undefined;
    }
    if (operation === "listConnectedApps") {
      return this.read((state): ConnectedApps => {
        const items = state.connections
          .filter((item) => item.userId === userId)
          .sort(
            (a, b) =>
              byUnits(b.connectedAt ?? "", a.connectedAt ?? "") ||
              byUnits(b.appId, a.appId) ||
              (a.tenantId === null ? (b.tenantId === null ? 0 : -1) : b.tenantId === null ? 1 : byUnits(a.tenantId, b.tenantId)),
          )
          .map(({ userId: _owner, ...item }) => structuredClone(item));
        return { available: true, items };
      });
    }
    const appId = typeof args[0] === "string" ? args[0] : "";
    if (!/^[0-9a-f]{1,8}-[0-9a-f]{1,4}-[0-9a-f]{1,4}-[0-9a-f]{1,4}-[0-9a-f]{1,12}$/i.test(appId)) {
      throw Object.assign(new Error("Invalid request parameters"), { code: "INVALID_ARGUMENT", details: null });
    }
    const canonical = appId
      .split("-")
      .map((part, index) => part.padStart([8, 4, 4, 4, 12][index], "0"))
      .join("-")
      .toLowerCase();
    if (operation === "revokeConnectedAppWithoutTenant") {
      this.write((state) => {
        state.connections = state.connections.filter(
          (item) => !(item.userId === userId && item.appId.toLowerCase() === canonical && item.tenantId === null),
        );
      });
      return undefined;
    }
    const company = args[1] === undefined || args[1] === null ? null : args[1];
    if (company !== null && (typeof company !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(company))) {
      throw Object.assign(new Error("Invalid tenantId"), { code: "INVALID_ARGUMENT", details: null });
    }
    const tenantId = company === null ? null : company.toLowerCase();
    this.write((state) => {
      state.connections = state.connections.filter(
        (item) =>
          !(
            item.userId === userId &&
            item.appId.toLowerCase() === canonical &&
            (tenantId === null || (item.tenantId !== null && item.tenantId.toLowerCase() === tenantId))
          ),
      );
    });
    return undefined;
  }

  /* ------------------------------- the company's name, owner and pause (TAS-504) */

  /*
   * Rename, pause and resume check in develop's order at `a0499412` (gateway
   * `TenantController` / `TenantRestrictionController`, then
   * `TenantRenameService` / `TenantRestrictionService`):
   *
   * - (1) a bearer, (2) a company session — WEB_GLOBAL is 400
   *   `TENANT_REQUIRED`, (3) a `refuseNext` hook, (4) the path's id a UUID and
   *   the session's own company (403 `TENANT_MISMATCH`) — the credential step;
   * - (5) the request: rename's `Idempotency-Key` (400), `If-Match` (missing
   *   428 `VERSION_CONFLICT`, malformed 400) and name (400
   *   `VALIDATION_FAILED`); pause's and resume's `If-Match`, then the key;
   * - (6) the company there (404), (7) the caller's membership (none 404,
   *   not ACTIVE 403 `MEMBERSHIP_INACTIVE`), (8) the caller its owner (403
   *   `OWNER_REQUIRED`), (9) ACTIVE (409 `INVALID_STATE`) —
   *   `TenantRenameService.authorize`;
   * - (10) the key's durable receipt, before every business gate: the same
   *   request answers what it answered, another is 409 `IDEMPOTENCY_CONFLICT`;
   * - (11) rename: the blueprint's NORMAL rule (403 `READ_ONLY`); pause and
   *   resume: `PLATFORM_BLOCK`, then `PAYMENT_DISPUTE`, 403
   *   `CAPABILITY_DISABLED` with that one reason, and for a pause the
   *   owner-pause flag (403 `CAPABILITY_DISABLED`, no reasons);
   * - (12) a stale `If-Match` 412, (13) apply — no change is a 200 at the
   *   same version.
   *
   * Not modelled: pause's `confirmed` (422 `CONFIRMATION_REQUIRED`; the client
   * always sends `true`), 401 `TOKEN_REVOKED`, 503 `POLICY_NOT_CONFIGURED`. A
   * company awaiting payment is 409 `INVALID_STATE` here; develop says 409
   * `PAYMENT_PENDING`.
   *
   * A transfer (not on the gateway) shares (1)–(4) and (6)–(9), then: the
   * TRANSFER rule, its flag, paid coverage (409 `INVALID_STATE`, ask A32), the
   * receipt — so a transfer's replay by its former owner is 403
   * `OWNER_REQUIRED` (ask A33) —, the body, `If-Match`, apply. No session is
   * revoked by any of them.
   */

  /** `PATCH /tenants/{t}` `{name}` — the shared name rule; the same name is a 200 at the same version. */
  private async renameTenant(bearer: string | null, tenantId: string, name: string, version: string, key: string): Promise<unknown> {
    await this.delay("renameTenant");
    const answer = this.write((state) => {
      const session = this.commandSession(state, bearer, tenantId, "renameTenant");
      this.checkKey(key);
      this.checkVersionHeader(version);
      if (typeof name !== "string" || tenantNameProblem(name) !== null) {
        throw invalid("Invalid request", [{ field: "name", code: "INVALID", message: "name must be 1-120 characters, trimmed, without control characters" }]);
      }
      const { tenant } = this.authorizeOwner(state, session, tenantId);
      const receipt = this.memberReceipt(state, session.userId, "renameTenant", key, { name, version });
      if (receipt.replay !== undefined) return receipt.replay;
      this.restrictionRule(tenant, "NORMAL");
      this.checkVersion(version, tenant.version);
      if (name !== tenant.name) {
        const fromName = tenant.name;
        tenant.name = name;
        tenant.version = nextVersion(tenant.version);
        this.recordActivity(state, tenantId, "TENANT_RENAMED", this.activityActor(session.userId), { type: "TENANT", id: tenantId, displayName: name }, {
          fromName,
          toName: name,
        });
      }
      return receipt.keep(this.wireTenant(tenant));
    });
    if (this.takeLostAnswer("renameTenant")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** `PUT /tenants/{t}/pause` — adds `OWNER_PAUSE`; a company already paused is a 200 at the same version. */
  private async pauseTenant(bearer: string | null, tenantId: string, version: string, key: string): Promise<unknown> {
    await this.delay("pauseTenant");
    const answer = this.write((state) => {
      const session = this.commandSession(state, bearer, tenantId, "pauseTenant");
      this.checkVersionHeader(version);
      this.checkKey(key);
      const { tenant } = this.authorizeOwner(state, session, tenantId);
      const receipt = this.memberReceipt(state, session.userId, "pauseTenant", key, { confirmed: true, version });
      if (receipt.replay !== undefined) return receipt.replay;
      this.ownerControlGate(tenant, true);
      this.checkVersion(version, tenant.version);
      // A pause over a pause is a no-op, and writes no record (TAS-524).
      if (setRestriction(tenant, "OWNER_PAUSE", true)) {
        this.recordActivity(state, tenantId, "TENANT_PAUSED", this.activityActor(session.userId), { type: "TENANT", id: tenantId, displayName: tenant.name });
      }
      return receipt.keep(this.wireTenant(tenant));
    });
    if (this.takeLostAnswer("pauseTenant")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `DELETE /tenants/{t}/pause` — lifts `OWNER_PAUSE` and nothing else: a
   * block, a dispute and an ended period stay (D131), and the paid period is
   * not moved. Refused under a block or a dispute. Not paused is a 200 at the
   * same version.
   */
  private async resumeTenant(bearer: string | null, tenantId: string, version: string, key: string): Promise<unknown> {
    await this.delay("resumeTenant");
    const answer = this.write((state) => {
      const session = this.commandSession(state, bearer, tenantId, "resumeTenant");
      this.checkVersionHeader(version);
      this.checkKey(key);
      const { tenant } = this.authorizeOwner(state, session, tenantId);
      const receipt = this.memberReceipt(state, session.userId, "resumeTenant", key, { version });
      if (receipt.replay !== undefined) return receipt.replay;
      this.ownerControlGate(tenant, false);
      this.checkVersion(version, tenant.version);
      if (setRestriction(tenant, "OWNER_PAUSE", false)) {
        this.recordActivity(state, tenantId, "TENANT_RESUMED", this.activityActor(session.userId), { type: "TENANT", id: tenantId, displayName: tenant.name });
      }
      return receipt.keep(this.wireTenant(tenant));
    });
    if (this.takeLostAnswer("resumeTenant")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `POST /tenants/{t}/ownership-transfer` `{newOwnerUserId, confirmed}` — a
   * paid company with current coverage only (a FREE one, or one whose period
   * has ended, is 409 `INVALID_STATE`); allowed under the owner's own pause
   * (D244). The recipient: a UUID (400), not the caller (409), a member (404
   * `RESOURCE_NOT_FOUND`), ACTIVE (409 `INVALID_STATE` — never the caller's
   * `MEMBERSHIP_INACTIVE`). Applied: the recipient owns it and is a
   * TENANT_ADMIN, the former owner stays a TENANT_ADMIN, both memberships and
   * the generation move, the old autopay consent is switched off, and no
   * session is revoked (ask A36).
   */
  private async transferTenantOwnership(
    bearer: string | null,
    tenantId: string,
    newOwnerUserId: string,
    version: string,
    key: string,
  ): Promise<unknown> {
    await this.delay("transferTenantOwnership");
    const answer = this.write((state) => {
      const session = this.commandSession(state, bearer, tenantId, "transferTenantOwnership");
      const { tenant, actor } = this.authorizeOwner(state, session, tenantId);
      this.restrictionRule(tenant, "TRANSFER");
      if (this.hooks().ownershipTransferEnabled === false) {
        throw problem(403, "CAPABILITY_DISABLED", "Transferring a company is not available");
      }
      const through = tenant.subscription.paidThrough;
      const covered = through !== undefined && Date.parse(through) > this.lifecycleNow();
      if (this.isFreePlan(tenant.subscription.planVersionId) || !covered) {
        throw problem(409, "INVALID_STATE", "The tenant has no current paid coverage");
      }
      const receipt = this.memberReceipt(state, session.userId, "transferTenantOwnership", key, { newOwnerUserId, confirmed: true, version });
      if (receipt.replay !== undefined) return receipt.replay;
      if (typeof newOwnerUserId !== "string" || !UUID_PATTERN.test(newOwnerUserId)) {
        throw invalid("Invalid request", [{ field: "newOwnerUserId", code: "INVALID", message: "newOwnerUserId must be a UUID" }]);
      }
      if (newOwnerUserId === session.userId) throw problem(409, "INVALID_STATE", "The tenant is already owned by this user");
      const recipient = state.memberships.find((item) => item.tenantId === tenantId && item.userId === newOwnerUserId);
      if (!recipient || recipient.state === "REMOVED") throw problem(404, "RESOURCE_NOT_FOUND", "Membership not found");
      if (this.membershipState(state, tenantId, newOwnerUserId) !== "ACTIVE") {
        throw problem(409, "INVALID_STATE", "The new owner's membership is not active");
      }
      this.checkVersion(version, tenant.version);
      if (tenant.billingProfile) tenant.billingProfile = { tenantId, version: nextVersion(tenant.billingProfile.version), configuredOptions: [], policyUnavailable: false };
      for (const receiptKey of Object.keys(state.billingReceipts)) {
        if (receiptKey.startsWith(`${tenantId}:`) && state.billingReceipts[receiptKey].hash.includes('"operation":"putBillingProfile"')) delete state.billingReceipts[receiptKey];
      }
      tenant.ownerId = newOwnerUserId;
      tenant.ownerVersion = nextVersion(tenant.ownerVersion);
      tenant.version = nextVersion(tenant.version);
      tenant.generation += 1;
      recipient.role = "TENANT_ADMIN";
      recipient.version += 1;
      actor.role = "TENANT_ADMIN";
      actor.version += 1;
      // The former owner's consent is never carried over: the new owner sets up their own.
      tenant.subscription = { ...tenant.subscription, autopayState: "DISABLED", version: nextVersion(tenant.subscription.version) };
      this.recordActivity(state, tenantId, "OWNERSHIP_TRANSFERRED", this.activityActor(session.userId), this.activityMember(newOwnerUserId), {
        previousOwner: this.person(session.userId),
      });
      return receipt.keep(this.wireTenant(tenant));
    });
    if (this.takeLostAnswer("transferTenantOwnership")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** `GET /tenants/{t}/billing/subscription` — the company's own session and its owner only (403 `OWNER_REQUIRED`); no restriction stops it. */
  private async getSubscription(bearer: string | null, tenantId: string): Promise<unknown> {
    await this.delay("getSubscription");
    const answer = this.read((state) => {
      const { session, tenant } = this.authorizeControl(state, bearer, tenantId, "getSubscription");
      if (tenant.ownerId !== session.userId) throw problem(403, "OWNER_REQUIRED", "Only the owner can read the subscription");
      return this.wireSubscription(tenant);
    });
    if (this.takeLostAnswer("getSubscription")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /* --------------------------------- invoices and hosted checkout (TAS-513) */

  /*
   * api-contract-guard §5 and its addendum: the company's own session of
   * exactly this company and its owner only (403 `OWNER_REQUIRED` for anybody
   * else, a company admin included), never stopped by a restriction to read;
   * a payment refused under a platform block (`READ_ONLY`) only. The checks:
   * (1) a bearer and a company session of this company (`authorizeControl`,
   * which takes a `refuseNext` hook first), (2) the owner, (3) a company still
   * being set up 409 — then each route's own.
   */

  private authorizeBilling(state: ServerState, bearer: string | null, tenantId: string, operation: string): { session: StoredSession; tenant: StoredTenant } {
    const granted = this.authorizeControl(state, bearer, tenantId, operation);
    if (granted.tenant.ownerId !== granted.session.userId) {
      throw problem(403, "OWNER_REQUIRED", "Only the owner can see the company's invoices and payments");
    }
    if (granted.tenant.lifecycle === "PROVISIONING") throw problem(409, "INVALID_STATE", "The company is still being set up");
    return granted;
  }

  private authorizeBillingProfile(state: ServerState, bearer: string | null, tenantId: string, operation: string): { session: StoredSession; tenant: StoredTenant } {
    const granted = this.authorizeControl(state, bearer, tenantId, operation);
    const { session, tenant } = granted;
    const verifiedAdmin = session.administrative === true && session.mfaVerified === true && this.isPlatformAdmin(state, session);
    if (tenant.ownerId !== session.userId && !verifiedAdmin) throw problem(403, "OWNER_REQUIRED", "Only the owner or a verified scoped administrator can access billing details");
    if (tenant.lifecycle === "PROVISIONING") throw problem(409, "INVALID_STATE", "The company is still being set up");
    return granted;
  }

  /** TAS-356: private buyer profile, separate from immutable invoices. Initial version is zero. */
  private async getBillingProfile(bearer: string | null, tenantId: string): Promise<unknown> {
    await this.delay("getBillingProfile");
    const answer = this.read((state) => {
      const { tenant } = this.authorizeBillingProfile(state, bearer, tenantId, "getBillingProfile");
      const profile = tenant.billingProfile ?? { tenantId, version: "0", configuredOptions: [], policyUnavailable: false };
      return { ...profile, configuredOptions: profile.buyer && !this.hooks().billingProfilePolicyUnavailable ? (this.hooks().billingProfileOptions ?? [{ currency: "EUR", paymentMethod: "PSP" }, { currency: "EUR", paymentMethod: "WIRE" }]) : [], policyUnavailable: !!profile.buyer && this.hooks().billingProfilePolicyUnavailable === true };
    });
    if (this.takeLostAnswer("getBillingProfile")) throw new TypeError("Failed to fetch");
    return answer;
  }
  private async putBillingProfile(bearer: string | null, tenantId: string, buyer: BillingBuyer, version: string, key: string): Promise<unknown> {
    await this.delay("putBillingProfile");
    const answer = this.write((state) => {
      const { tenant, session } = this.authorizeBillingProfile(state, bearer, tenantId, "putBillingProfile");
      let body: BillingBuyer;
      try { body = billingBuyerBody(buyer); } catch { throw problem(400, "VALIDATION_FAILED", "Invalid billing details"); }
      const receipt = this.billingReceipt(state, tenantId, session.userId, key, { operation: "putBillingProfile", version, buyer: body });
      if (receipt.replay !== undefined) return receipt.replay;
      if (this.hooks().billingProfileNotConfigured) throw problem(503, "POLICY_NOT_CONFIGURED", "No commercial profile is published");
      if (this.hooks().billingProfilePolicyUnavailable) throw problem(503, "DEPENDENCY_UNAVAILABLE", "Market rules unavailable");
      const options = this.hooks().billingProfileOptions ?? [{ currency: "EUR", paymentMethod: "PSP" }, { currency: "EUR", paymentMethod: "WIRE" }];
      if (options.length === 0) throw problem(400, "CAPABILITY_DISABLED", "No configured market");
      const previous = tenant.billingProfile?.version ?? "0";
      if (version !== previous) throw problem(412, "VERSION_CONFLICT", "The billing details changed");
      tenant.billingProfile = { tenantId, version: nextVersion(previous), buyer: body, configuredOptions: options, policyUnavailable: false } as BillingProfile;
      return receipt.keep(tenant.billingProfile);
    });
    if (this.takeLostAnswer("putBillingProfile")) throw new TypeError("Failed to fetch");
    return answer;
  }
  /** `GET /tenants/{t}/billing/invoices` — newest first, `limit` 1–100 (default 50), the cursor bound to the reader and the company. */
  private async listInvoices(bearer: string | null, tenantId: string, params: ListCompanyPageParams): Promise<unknown> {
    await this.delay("listInvoices");
    const answer = this.read((state) => {
      const { session } = this.authorizeBilling(state, bearer, tenantId, "listInvoices");
      const limit = this.pageLimit(params);
      const bound = `${session.userId}:invoices:${tenantId}`;
      const offset = params.cursor === undefined ? 0 : this.readCursor(params.cursor, bound);
      const listed = state.invoices
        .filter((invoice) => invoice.tenantId === tenantId)
        .sort((a, b) => (a.issuedAt < b.issuedAt ? 1 : a.issuedAt > b.issuedAt ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const items = listed.slice(offset, offset + limit).map((invoice) => this.wireInvoice(invoice));
      const next = offset + limit;
      return next < listed.length ? { items, nextCursor: this.writeCursor(next, bound) } : { items };
    });
    if (this.takeLostAnswer("listInvoices")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** `GET /tenants/{t}/billing/invoices/{i}` — another company's, or none, is 404 `RESOURCE_NOT_FOUND`. */
  private async getInvoice(bearer: string | null, tenantId: string, invoiceId: string): Promise<unknown> {
    await this.delay("getInvoice");
    const answer = this.read((state) => {
      this.authorizeBilling(state, bearer, tenantId, "getInvoice");
      if (!UUID_PATTERN.test(invoiceId)) throw problem(400, "VALIDATION_FAILED", "invoiceId must be a UUID");
      const invoice = state.invoices.find((item) => item.id === invoiceId && item.tenantId === tenantId);
      if (!invoice) throw problem(404, "RESOURCE_NOT_FOUND", "Invoice not found");
      return this.wireInvoice(invoice);
    });
    if (this.takeLostAnswer("getInvoice")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `POST /tenants/{t}/billing/invoices/{i}/checkout` `{returnTarget,
   * confirmed: true}` — after the access checks: the `checkoutOff` hook, the
   * key (a canonical UUID), its durable receipt (the same body answers the
   * checkout it made, **as it is now**; another body 409
   * `IDEMPOTENCY_CONFLICT`), the body, the invoice (404), a platform block
   * (403 `READ_ONLY`), the invoice payable — OPEN, PSP, nothing paid yet, due
   * in the future (`PaymentAttemptStore.accept`, PR #323), else 409
   * `INVALID_STATE` — and no other active attempt of it (409 `INVALID_STATE`
   * with no pointer back, A57). 201 `Checkout`, CREATED, its page address
   * while it is open.
   */
  private async createCheckout(bearer: string | null, tenantId: string, invoiceId: string, returnTarget: string, key: string): Promise<unknown> {
    await this.delay("createCheckout");
    const answer = this.write((state) => {
      const { session, tenant } = this.authorizeBilling(state, bearer, tenantId, "createCheckout");
      const off = this.hooks().checkoutOff;
      if (off && typeof off.status === "number" && typeof off.code === "string") {
        throw problem(off.status, off.code, off.title ?? "Online payment is not available", Array.isArray(off.reasons) ? off.reasons : []);
      }
      if (!CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
      if (!UUID_PATTERN.test(invoiceId)) throw problem(400, "VALIDATION_FAILED", "invoiceId must be a UUID");
      const receiptKey = `${session.userId}:${tenantId}:${key}`;
      const hash = JSON.stringify({ invoiceId, returnTarget, confirmed: true });
      const receipt = state.checkoutReceipts[receiptKey];
      if (receipt) {
        if (receipt.hash !== hash) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
        const made = state.checkouts.find((item) => item.id === receipt.checkoutId);
        if (made) return this.wireCheckout(made);
      }
      if (returnTarget !== "BILLING" && returnTarget !== "CREATION") {
        throw invalid("Invalid request", [{ field: "returnTarget", code: "INVALID", message: "returnTarget must be BILLING or CREATION" }]);
      }
      const invoice = state.invoices.find((item) => item.id === invoiceId && item.tenantId === tenantId);
      if (!invoice) throw problem(404, "RESOURCE_NOT_FOUND", "Invoice not found");
      if (tenant.restrictions.includes("PLATFORM_BLOCK")) {
        throw problem(403, "READ_ONLY", "The tenant is read-only", orderedRestrictions(tenant.restrictions));
      }
      const now = this.lifecycleNow();
      const payable =
        invoice.state === "OPEN" &&
        invoice.paymentMethod === "PSP" &&
        invoice.remaining.amountMinor === invoice.total.amountMinor &&
        Date.parse(invoice.dueAt) > now;
      if (!payable) throw problem(409, "INVALID_STATE", "The invoice cannot be paid");
      if (state.checkouts.some((item) => item.invoiceId === invoiceId && ACTIVE_CHECKOUT_STATES.has(item.state) && !item.settled)) {
        throw problem(409, "INVALID_STATE", "Another payment of this invoice is in progress");
      }
      const ttl = this.hooks().checkoutTtlMs;
      const life = typeof ttl === "number" && Number.isFinite(ttl) && ttl > 0 ? ttl : CHECKOUT_TTL_MS;
      const checkout: StoredCheckout = {
        id: uuid(),
        tenantId,
        invoiceId,
        actorId: session.userId,
        returnTarget,
        state: "CREATED",
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + life).toISOString(),
        token: `mcs_${uuid().replace(/-/g, "")}`,
      };
      state.checkouts.push(checkout);
      state.checkoutReceipts[receiptKey] = { hash, checkoutId: checkout.id };
      return this.wireCheckout(checkout);
    });
    if (this.takeLostAnswer("createCheckout")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** `GET /tenants/{t}/billing/checkout/{c}` — this company's checkout as it is now; another's, or none, is 404. */
  private async getCheckout(bearer: string | null, tenantId: string, checkoutId: string): Promise<unknown> {
    await this.delay("getCheckout");
    const answer = this.read((state) => {
      this.authorizeBilling(state, bearer, tenantId, "getCheckout");
      if (!UUID_PATTERN.test(checkoutId)) throw problem(400, "VALIDATION_FAILED", "checkoutId must be a UUID");
      const checkout = state.checkouts.find((item) => item.id === checkoutId && item.tenantId === tenantId);
      if (!checkout) throw problem(404, "RESOURCE_NOT_FOUND", "Checkout not found");
      return this.wireCheckout(checkout);
    });
    if (this.takeLostAnswer("getCheckout")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /* --------------------------- documents, refunds and durations (TAS-514) */

  /**
   * `GET /tenants/{t}/billing/invoices/{i}/document` (api-contract-guard §7.7):
   * the billing checks — the owner only, 403 `OWNER_REQUIRED` for anybody
   * else —, the invoice here (404 `RESOURCE_NOT_FOUND`, a DRAFT too), the
   * `documentOff` hook (503 `POLICY_NOT_CONFIGURED`), then a minimal valid PDF
   * of the stored snapshot marked «MOCK — not a tax document» (invented). No
   * `Content-Disposition` the browser could read: the gateway exposes none to
   * CORS (A79). `documentType` answers another type, for the client's check.
   */
  private async getInvoiceDocument(bearer: string | null, tenantId: string, invoiceId: string): Promise<DocumentAnswer> {
    await this.delay("getInvoiceDocument");
    const bytes = this.read((state) => {
      this.authorizeBilling(state, bearer, tenantId, "getInvoiceDocument");
      if (!UUID_PATTERN.test(invoiceId)) throw problem(400, "VALIDATION_FAILED", "invoiceId must be a UUID");
      const invoice = state.invoices.find((item) => item.id === invoiceId && item.tenantId === tenantId);
      if (!invoice || invoice.state === "DRAFT") throw problem(404, "RESOURCE_NOT_FOUND", "Invoice not found");
      if (this.hooks().documentOff === true) throw problem(503, "POLICY_NOT_CONFIGURED", "No approved invoice format");
      return mockInvoicePdf(invoice);
    });
    if (this.takeLostAnswer("getInvoiceDocument")) throw new TypeError("Failed to fetch");
    const type = this.hooks().documentType;
    const contentType = typeof type === "string" && type !== "" ? type : "application/pdf";
    return { contentType, disposition: null, body: new Blob([bytes.buffer as ArrayBuffer], { type: contentType }) };
  }

  /**
   * `GET /tenants/{t}/billing/refunds` (§7.6): the owner only, this company's,
   * keyset by `requestedAt` then `id`, newest first (A87, invented); `limit`
   * 1–100, the cursor bound to the reader and the company.
   */
  private async requestFullSubscriptionRefund(bearer: string | null, tenantId: string, input: FullRefundInput, key: string): Promise<unknown> {
    await this.delay("requestFullSubscriptionRefund");
    if (!input.reason.trim() || input.reason.length > 1000 || hasControlCharacter(input.reason) || !SUBSCRIPTION_REFUND_REASONS.has(input.reasonCode) || !UUID_PATTERN.test(input.invoiceId))
      throw problem(400, "VALIDATION_FAILED", "Choose a supported reason and enter 1–1000 characters without line breaks");
    // The mock server is persisted for cross-tab tests. Keep only a digest of private text there.
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input.reason))), value => value.toString(16).padStart(2, "0")).join("");
    const answer = this.write((state) => {
      const { session } = this.authorizeBilling(state, bearer, tenantId, "requestFullSubscriptionRefund");
      const receipt = this.billingReceipt(state, tenantId, session.userId, key, { operation: "requestFullSubscriptionRefund", invoiceId: input.invoiceId, reasonCode: input.reasonCode, reasonDigest: digest, confirmed: true });
      if (receipt.replay !== undefined) return receipt.replay;
      const invoice = state.invoices.find(item => item.id === input.invoiceId && item.tenantId === tenantId);
      if (!invoice) throw problem(404, "RESOURCE_NOT_FOUND", "Invoice not found");
      const facts = state.paymentFacts.filter(item => item.invoiceId === invoice.id && item.tenantId === tenantId);
      const existing = state.refunds.find(item => item.tenantId === tenantId && item.kind === "SUBSCRIPTION_FULL" &&
        (item.invoiceId === invoice.id || facts.some(fact => fact.paymentId === item.paymentId)) && !["REJECTED", "FAILED", "CONFIRMED"].includes(item.state));
      if (existing) return receipt.keep(this.refundReceipt(existing));
      if (invoice.state !== "PAID" || !facts.length || facts.reduce((sum, fact) => sum + BigInt(fact.amount.amountMinor), 0n) !== BigInt(invoice.total.amountMinor) ||
          facts.some(fact => fact.method !== facts[0].method || fact.amount.currency !== invoice.total.currency) || (facts[0].method === "PSP" && facts.length !== 1) ||
          state.refunds.some(item => item.tenantId === tenantId && item.kind === "SUBSCRIPTION_FULL" && item.state === "CONFIRMED" && (item.invoiceId === invoice.id || facts.some(fact => fact.paymentId === item.paymentId))) ||
          state.disputes.some(item => item.tenantId === tenantId && facts.some(fact => fact.paymentId === item.paymentId) && item.state === "LOST"))
        throw problem(409, "INVALID_STATE", "The invoice has no full refundable balance");
      const refund: StoredRefund = { id: uuid(), tenantId, invoiceId: invoice.id, paymentId: facts[0].paymentId, paymentIds: facts.map(fact => fact.paymentId), requestedBy: session.userId,
        kind: "SUBSCRIPTION_FULL", state: "REQUESTED", amount: { ...invoice.total }, requestedAt: new Date(this.lifecycleNow()).toISOString(), version: 1,
        reasonCode: input.reasonCode, sourceMethod: facts[0].method, ...(facts[0].method === "WIRE" ? { feeBearer: "TASKA" } : {}) };
      state.refunds.push(refund);
      this.refundReasons.set(refund.id, input.reason);
      return receipt.keep(this.refundReceipt(refund));
    });
    if (this.takeLostAnswer("requestFullSubscriptionRefund")) throw new TypeError("Failed to fetch");
    const result = answer as Record<string, unknown> & { id: string };
    return { ...result, reason: this.refundReasons.get(result.id) ?? "" };
  }

  private async listRefunds(bearer: string | null, tenantId: string, params: ListRefundParams): Promise<unknown> {
    await this.delay("listRefunds");
    const answer = this.read((state) => {
      const { session } = this.authorizeBilling(state, bearer, tenantId, "listRefunds");
      const limit = this.pageLimit(params);
      const bound = `${session.userId}:refunds:${tenantId}${params.invoiceId === undefined ? "" : `:${params.invoiceId}`}`;
      const offset = params.cursor === undefined ? 0 : this.readCursor(params.cursor, bound);
      const listed = state.refunds
        .filter((refund) => refund.tenantId === tenantId && (params.invoiceId === undefined || refund.invoiceId === params.invoiceId || state.paymentFacts.some(fact => fact.tenantId === tenantId && fact.paymentId === refund.paymentId && fact.invoiceId === params.invoiceId)))
        .sort((a, b) => (a.requestedAt < b.requestedAt ? 1 : a.requestedAt > b.requestedAt ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
      const items = listed.slice(offset, offset + limit).map((refund) => this.wireRefund({ ...refund, invoiceId: refund.invoiceId ?? state.paymentFacts.find(fact => fact.tenantId === tenantId && fact.paymentId === refund.paymentId)?.invoiceId }));
      const next = offset + limit;
      return next < listed.length ? { items, nextCursor: this.writeCursor(next, bound) } : { items };
    });
    if (this.takeLostAnswer("listRefunds")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `GET /tenants/{t}/billing/disputes` (TAS-516, guard §4): the owner only,
   * this company's, never refused by a restriction — 409 while provisioning;
   * keyset by `(openedAt, id)` ascending (invented, A87); `limit` 1–100, the
   * cursor bound to the reader and the company.
   */
  private async listDisputes(bearer: string | null, tenantId: string, params: ListCompanyPageParams): Promise<unknown> {
    await this.delay("listDisputes");
    const answer = this.read((state) => {
      const { session } = this.authorizeBilling(state, bearer, tenantId, "listDisputes");
      const limit = this.pageLimit(params);
      const bound = `${session.userId}:disputes:${tenantId}`;
      const offset = params.cursor === undefined ? 0 : this.readCursor(params.cursor, bound);
      const listed = state.disputes
        .filter((dispute) => dispute.tenantId === tenantId)
        .sort((a, b) => (a.openedAt < b.openedAt ? -1 : a.openedAt > b.openedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const items = listed.slice(offset, offset + limit).map((dispute) => this.wireDispute(dispute));
      const next = offset + limit;
      return next < listed.length ? { items, nextCursor: this.writeCursor(next, bound) } : { items };
    });
    if (this.takeLostAnswer("listDisputes")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** `Dispute` as the blueprint has it: `resolvedAt`, `finalOutcome` and a lost one's `confirmedMoneyFactId` only once terminal. */
  private wireDispute(dispute: StoredDispute): unknown {
    const { version, ...rest } = dispute;
    return { ...rest, version: String(version) };
  }

  /**
   * `GET /tenants/{t}/capabilities` (§7.8): any ACTIVE member of the company,
   * with its session; `durationsSeconds` the two public durations —
   * `WIRE_RECONCILIATION_TARGET_SECONDS` 86 400 unless the
   * `reconciliationTargetSeconds` hook changes it or (`null`) leaves it out,
   * `UNPAID_CREATION_WINDOW_SECONDS` the creation window. `expiresAt` 30 s on.
   * `items` (TAS-592, §4.59 R11): `export.create` only, as develop `38459ba2`
   * evaluates it (`TenantCapabilities.exportCreate`) — `SCOPE_DENIED` for a
   * company that is not ACTIVE, or paused or blocked while content is not read
   * under a restriction, with no `restrictions`; then the platform's flag
   * (`exportEnabled: false`) — `CAPABILITY_DISABLED` with `disabledFlags`
   * [`EXPORT`]; otherwise allowed.
   */
  private async getTenantCapabilities(bearer: string | null, tenantId: string): Promise<unknown> {
    await this.delay("getTenantCapabilities");
    const answer = this.read((state) => {
      const { session, tenant } = this.authorizeControl(state, bearer, tenantId, "getTenantCapabilities");
      const membership = state.memberships.find((item) => item.tenantId === tenantId && item.userId === session.userId);
      const hook = this.hooks().reconciliationTargetSeconds;
      const target = hook === undefined ? this.durationFlag("WIRE_RECONCILIATION_TARGET_SECONDS", DEFAULT_RECONCILIATION_TARGET_S) : hook;
      const now = this.now();
      return {
        tenantId,
        actorUserId: session.userId,
        policyVersion: "mock-policy-1",
        entitlementVersion: String(tenant.entitlementVersion),
        membershipVersion: String(membership?.version ?? 1),
        flagVersion: this.flagConfigurationVersion(),
        evaluatedAt: new Date(now).toISOString(),
        durationsSeconds: {
          UNPAID_CREATION_WINDOW_SECONDS: this.creationWindowMs() / 1000,
          ...(target === null ? {} : { WIRE_RECONCILIATION_TARGET_SECONDS: target }),
        },
        expiresAt: new Date(now + 30_000).toISOString(),
        items: [this.exportCreateCapability(tenant), this.tenantDeleteCapability(state, tenant, session.userId)],
      };
    });
    if (this.takeLostAnswer("getTenantCapabilities")) throw new TypeError("Failed to fetch");
    return answer;
  }

  private tenantDeleteCapability(state: ServerState, tenant: StoredTenant, userId: string) {
    const member = state.memberships.find(m => m.tenantId === tenant.id && m.userId === userId);
    const restrictions = this.restrictionsOf(tenant).filter(r => ["PLATFORM_BLOCK", "PAYMENT_DISPUTE", "PENDING_FIRST_PAYMENT"].includes(r));
    const owner = tenant.ownerId === userId && member?.state === "ACTIVE" && member.role === "TENANT_ADMIN";
    return { action: "tenant.delete", allowed: owner && tenant.lifecycle === "ACTIVE" && restrictions.length === 0,
      denialCodes: !owner ? ["OWNER_REQUIRED"] : tenant.lifecycle !== "ACTIVE" ? ["INVALID_STATE"] : restrictions.length ? ["READ_ONLY"] : [], restrictions, disabledFlags: [] };
  }

  private deletionOwner(state: ServerState, bearer: string | null, tenantId: string, operation: string) {
    const context = this.authorizeControl(state, bearer, tenantId, operation);
    if (context.session.administrative) throw problem(403, "SCOPE_DENIED", "Company deletion requires an ordinary owner session");
    const capability = this.tenantDeleteCapability(state, context.tenant, context.session.userId);
    if (!capability.allowed) throw problem(capability.denialCodes.some(code => code === "OWNER_REQUIRED" || code === "READ_ONLY") ? 403 : 409, capability.denialCodes[0], "Company deletion is not allowed", capability.restrictions);
    return context;
  }

  private async createTenantDeletionChallenge(bearer: string | null, tenantId: string, channel: DeletionChannelName, key: string): Promise<unknown> {
    await this.delay("createTenantDeletionChallenge");
    const answer = this.write(state => {
      const { session, tenant } = this.deletionOwner(state, bearer, tenantId, "createTenantDeletionChallenge");
      this.requireKey(key);
      if (channel !== "EMAIL" && channel !== "TELEGRAM") throw accountViolation("channel");
      const selected = this.deletionChannels(session.userId).find(c => c.channel === channel);
      if (!selected || !this.deletionChannelReady(channel)) throw accountRefusal(409, "INVALID_STATE");
      const receiptKey = `${session.userId}:tenantChallenge:${key}`;
      const hash = `${tenantId}:${channel}:${tenant.version}`;
      const receipt = state.receipts[receiptKey];
      if (receipt) { if (receipt.hash !== hash) throw accountRefusal(409, "IDEMPOTENCY_CONFLICT"); return receipt.answer; }
      const sentAt = this.lifecycleNow();
      if (Object.values(state.tenantChallenges).some(c => c.userId === session.userId && sentAt - c.sentAt < RESEND_WAIT_MS)) {
        throw accountRefusal(429, "RATE_LIMITED", 60);
      }
      const challengeId = uuid(), code = confirmationCode(), expiresAt = sentAt + CHALLENGE_TTL_MS;
      state.tenantChallenges[challengeId] = { tenantId, userId: session.userId, targetVersion: tenant.version, code: digest(code), expiresAt, sentAt, used: false, attempts: 0, rejectedKeys: [] };
      this.deliver({ to: selected.to, kind: "TENANT_DELETION_CODE", code, challengeId, ...(channel === "TELEGRAM" ? { channel } : {}) });
      const reply = { challengeId, purpose: "DELETE_TENANT", expiresAt: new Date(expiresAt).toISOString(), delivery: channel, maskedDestination: selected.maskedDestination ?? "Linked Telegram" };
      state.receipts[receiptKey] = { operation: "createTenantDeletionChallenge", hash, at: this.now(), answer: reply };
      return reply;
    });
    if (this.takeLostAnswer("createTenantDeletionChallenge")) throw new TypeError("Failed to fetch");
    return answer;
  }

  private async deleteTenant(bearer: string | null, tenantId: string, body: DeleteTenantBody, version: string, key: string): Promise<unknown> {
    await this.delay("deleteTenant");
    const answer = this.write(state => {
      // TenantDeletions.owner/inspect precede auth consume and every replay.
      const { session, tenant } = this.authorizeControl(state, bearer, tenantId, "deleteTenant");
      if (session.administrative) throw problem(403, "SCOPE_DENIED", "Company deletion requires an ordinary owner session");
      const member = state.memberships.find(m => m.tenantId === tenantId && m.userId === session.userId);
      if (tenant.ownerId !== session.userId || member?.role !== "TENANT_ADMIN") throw accountRefusal(403, "OWNER_REQUIRED");
      this.requireKey(key);
      if (body.confirmed !== true) throw accountViolation("confirmed");
      if (!/^[0-9]{8}$/.test(body.code)) throw accountViolation("code", "FORMAT");
      if (body.confirmedName !== tenant.name) throw accountViolation("confirmedName", "MISMATCH");
      const receiptKey = `${session.userId}:deleteTenant:${key}`;
      const hash = digest(JSON.stringify([tenantId, version, body]));
      const receipt = state.receipts[receiptKey];
      const replay = tenant.lifecycle === "DELETING";
      if (replay && (!receipt || receipt.hash !== hash)) throw accountRefusal(409, "IDEMPOTENCY_CONFLICT");
      if (!replay) {
        const capability = this.tenantDeleteCapability(state, tenant, session.userId);
        if (!capability.allowed) throw accountRefusal(capability.denialCodes.includes("READ_ONLY") ? 403 : 409, capability.denialCodes[0]);
        if (!/^[1-9][0-9]{0,18}$/.test(version) || version !== tenant.version) throw accountRefusal(412, "VERSION_CONFLICT");
      }
      const challenge = state.tenantChallenges[body.challengeId];
      if (!challenge || challenge.userId !== session.userId || challenge.tenantId !== tenantId || challenge.targetVersion !== version) throw accountRefusal(422, "CONFIRMATION_EXPIRED");
      if (challenge.expiresAt <= this.lifecycleNow() || challenge.attempts >= CHALLENGE_ATTEMPTS) throw accountRefusal(422, "CONFIRMATION_EXPIRED");
      if (challenge.used) {
        if (replay && challenge.consumedKey === key && challenge.code === digest(body.code)) {
          const operationId = (receipt!.answer as { id?: unknown }).id;
          const existing = state.operations.find(op => op.id === operationId && op.tenantId === tenantId && op.actorId === session.userId && op.type === "DELETE_TENANT");
          if (!existing) throw accountRefusal(409, "IDEMPOTENCY_CONFLICT");
          return this.wireOperation(existing, false);
        }
        throw accountRefusal(422, "CONFIRMATION_EXPIRED");
      }
      if (replay) throw accountRefusal(422, "CONFIRMATION_EXPIRED");
      if (challenge.code !== digest(body.code) || challenge.rejectedKeys.includes(key)) {
        if (!challenge.rejectedKeys.includes(key)) { challenge.attempts += 1; challenge.rejectedKeys.push(key); }
        throw accountRefusal(422, "CONFIRMATION_EXPIRED");
      }
      challenge.used = true;
      challenge.consumedKey = key;
      tenant.lifecycle = "DELETING";
      tenant.version = nextVersion(tenant.version);
      // DELETING closes ordinary content. Active membership remains available
      // for an authorized same-command replay until the operation completes.
      const at = new Date(this.lifecycleNow()).toISOString();
      const op: StoredOperation = { id: uuid(), tenantId, actorId: session.userId, type: "DELETE_TENANT", state: "PENDING", createdAt: at, updatedAt: at };
      state.operations.push(op);
      const reply = this.wireOperation(op, false);
      state.receipts[receiptKey] = { operation: "deleteTenant", hash, at: this.now(), answer: reply };
      return reply;
    });
    if (this.takeLostAnswer("deleteTenant")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** `export.create`'s element (`getTenantCapabilities`). */
  private exportCreateCapability(tenant: StoredTenant): unknown {
    const restrictions = this.restrictionsOf(tenant);
    const restricted = restrictions.includes("OWNER_PAUSE") || restrictions.includes("PLATFORM_BLOCK");
    const element = { action: "export.create", allowed: false, denialCodes: [] as string[], restrictions: [] as string[] };
    if (tenant.lifecycle !== "ACTIVE" || (restricted && !this.contentReadUnderRestriction())) return { ...element, denialCodes: ["SCOPE_DENIED"] };
    if (!this.exportEnabled()) return { ...element, denialCodes: ["CAPABILITY_DISABLED"], disabledFlags: ["EXPORT"] };
    return { ...element, allowed: true };
  }

  /** `Refund` as the blueprint has it — the SLA set only once the evidence is complete. Its receipt is never on the wire. */
  private wireRefund(refund: StoredRefund): Record<string, unknown> {
    const { receiptId: _receipt, version, amount, slaSnapshot, ...rest } = refund;
    const awaitingEvidence = refund.sourceMethod === "WIRE" && refund.state === "REQUESTED" && refund.evidenceCompletedAt === undefined;
    const due = refund.sendDueAt === undefined ? Number.NaN : Date.parse(refund.sendDueAt);
    const overdue = Number.isFinite(due) && due < this.lifecycleNow() && ["REQUESTED", "APPROVED"].includes(refund.state);
    return { ...rest, amount: { ...amount }, ...(slaSnapshot === undefined ? {} : { slaSnapshot: { ...slaSnapshot } }), version: String(version),
      reason: this.refundReasons.get(refund.id) ?? "", awaitingEvidence, overdue };
  }

  /** A replay snapshot contains no private text; the reason is projected only on the returned wire object. */
  private refundReceipt(refund: StoredRefund): Record<string, unknown> {
    const { reason: _reason, ...receipt } = this.wireRefund(refund);
    return receipt;
  }

  /* -------------------- plan change, renewal and automatic payments (TAS-515) */

  /*
   * api-contract-guard's pre-build ruling §6, develop's TAS-354 order
   * (`SubscriptionPlanChanges.java`, SPC): (1) a company session of exactly
   * this company — the `refuseNext` hook first —, the company there and
   * ACTIVE (else 409, «no subscription»), the caller ACTIVE and its owner
   * (403 `OWNER_REQUIRED`); **no restriction stops the plan commands**
   * (FINANCE_RECOVERY); automatic payments are refused `READ_ONLY` under a
   * pause, a block, a dispute or before the first payment (A68), and
   * `CAPABILITY_DISABLED` behind the flag hook; (2) the key a canonical UUID
   * and its durable receipt — replayed before the version, so a retry with the
   * same key, `If-Match` and body answers what it answered; (3) `If-Match`,
   * `Subscription.version` (428 / 412); (4) the body; (5) apply, the
   * subscription's version moving with every accepted command.
   */

  /**
   * `POST /tenants/{t}/billing/plan-changes` — develop's effect rule (SPC
   * 164-173): a FREE target IMMEDIATE (the ledger first, 409
   * `FREE_ELIGIBILITY_USED` — a refusal that still moves the version, SPC
   * 315-345); the plan it is on while paid and current IMMEDIATE (withdrawing
   * a scheduled change); a dearer one while covered NEXT_PERIOD, from the end
   * of the paid period; anything else AFTER_PAYMENT. A target that is not the
   * latest published version of its code is 404 `RESOURCE_NOT_FOUND`; another
   * version of the code it is on 409 `INVALID_STATE`
   * (`PLAN_TERMS_CHANGE_REQUIRES_NOTICE`). A paid effect needs `currency` and
   * `paymentMethod` (400). The mock issues the change's invoice itself and
   * names it in `invoiceId` (invented, A62); a new selection VOIDs every OPEN
   * invoice of the older one, RENEWAL included (invented, A65's target).
   */
  private async changeSubscriptionPlan(
    bearer: string | null,
    tenantId: string,
    input: { planVersionId: string; currency?: string; paymentMethod?: string },
    version: string,
    key: string,
  ): Promise<unknown> {
    await this.delay("changeSubscriptionPlan");
    const answer = this.write((state) => {
      const { session, tenant } = this.authorizeSubscription(state, bearer, tenantId, "changeSubscriptionPlan");
      const request = {
        operation: "changeSubscriptionPlan",
        version,
        planVersionId: input.planVersionId,
        currency: input.currency,
        paymentMethod: input.paymentMethod,
        confirmed: true,
      };
      const receipt = this.billingReceipt(state, tenantId, session.userId, key, request);
      if (receipt.replay !== undefined) return receipt.replay;
      const sub = tenant.subscription;
      this.checkVersion(version, sub.version);
      if (typeof input.planVersionId !== "string" || !UUID_PATTERN.test(input.planVersionId)) {
        throw invalid("Invalid request", [{ field: "planVersionId", code: "INVALID", message: "planVersionId must be a UUID" }]);
      }
      const target = this.plans().find((plan) => plan.id === input.planVersionId);
      const latest = target
        ? this.plans().filter((plan) => plan.code === target.code && plan.state === "PUBLISHED").sort((a, b) => BigInt(a.version) < BigInt(b.version) ? 1 : BigInt(a.version) > BigInt(b.version) ? -1 : 0)[0]
        : undefined;
      if (!target || target.state !== "PUBLISHED" || latest?.id !== target.id) throw problem(404, "RESOURCE_NOT_FOUND", "Plan version not found");
      const current = this.plans().find((plan) => plan.id === sub.planVersionId);
      if (current && current.code === target.code && current.id !== target.id) {
        // PLAN_TERMS_CHANGE_REQUIRES_NOTICE, mapped to the blueprint's code (A70).
        throw problem(409, "INVALID_STATE", "Another version of the same plan needs a notice");
      }
      const now = this.lifecycleNow();
      const covered = sub.paidThrough !== undefined && Date.parse(sub.paidThrough) > now;
      const price = (plan: MockPlan | undefined) => BigInt(plan?.price.amountMinor ?? "0");
      const effect =
        target.kind === "FREE"
          ? "IMMEDIATE"
          : target.id === sub.planVersionId && (covered || this.isFreePlan(sub.planVersionId))
            ? "IMMEDIATE"
            : covered && price(target) > price(current)
              ? "NEXT_PERIOD"
              : "AFTER_PAYMENT";
      if (effect !== "IMMEDIATE" && (input.currency === undefined || input.paymentMethod === undefined)) {
        throw invalid("Invalid request", [{ field: "currency", code: "REQUIRED", message: "A paid change needs currency and paymentMethod" }]);
      }
      const operationId = uuid();
      let invoiceId: string | undefined;
      let effectiveAt: string | undefined;
      if (target.kind === "FREE" && target.id === sub.planVersionId) {
        // The same FREE version is a no-op; another FREE version is a real selection (SPC 164-173).
        if (sub.activeChange !== undefined) {
          this.supersede(state, tenant, false);
          tenant.subscription = { ...tenant.subscription, version: nextVersion(sub.version) };
        }
        effectiveAt = new Date(now).toISOString();
      } else if (target.kind === "FREE") {
        const used = state.freeLedger[session.userId];
        if (used !== undefined && used !== tenantId) {
          // develop writes twice before it refuses: the version moves all the same.
          sub.version = nextVersion(sub.version);
          const refusal = { status: 409, code: "FREE_ELIGIBILITY_USED", title: "The free company allowance has been used" };
          receipt.refuse(refusal);
          throw problem(refusal.status, refusal.code, refusal.title);
        }
        this.toFree(state, tenant, session.userId, target.id);
        effectiveAt = new Date(now).toISOString();
      } else if (effect === "IMMEDIATE") {
        // The plan it is on: an unpaid scheduled change is dropped (SPC 221-247); a paid one is kept —
        // on develop `applied()` has granted its period, so this is a no-op and it still starts at its
        // date (guard M-2, A76).
        if (sub.activeChange?.paidAt === undefined) this.supersede(state, tenant, false);
        tenant.subscription = { ...tenant.subscription, version: nextVersion(tenant.subscription.version) };
        effectiveAt = new Date(now).toISOString();
      } else {
        // A missing buyer must not VOID existing invoices or withdraw a pending change.
        bindMockInvoiceBuyer(tenant.billingProfile);
        this.supersede(state, tenant, true);
        effectiveAt = effect === "NEXT_PERIOD" ? sub.paidThrough : undefined;
        const invoice = this.issueInvoice(state, tenant, "PLAN_CHANGE", target.id, now, effectiveAt === undefined ? now + PLAN_CHANGE_DUE_MS : Date.parse(effectiveAt), {
          method: input.paymentMethod,
        });
        invoiceId = invoice.id;
        tenant.subscription = {
          ...tenant.subscription,
          version: nextVersion(tenant.subscription.version),
          ...(effect === "NEXT_PERIOD" && effectiveAt !== undefined ? { scheduledPlanVersionId: target.id, scheduledEffectiveAt: effectiveAt } : {}),
          activeChange: {
            operationId,
            planVersionId: target.id,
            effect,
            invoiceId: invoice.id,
            ...(effectiveAt === undefined ? {} : { effectiveAt }),
          },
        };
      }
      return receipt.keep({
        subscription: this.wireSubscription(tenant),
        effect,
        ...(invoiceId === undefined ? {} : { invoiceId }),
        ...(effectiveAt === undefined ? {} : { effectiveAt }),
        operationId,
      });
    });
    if (this.takeLostAnswer("changeSubscriptionPlan")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `PUT` (cancel, `{confirmed: true}`) and `DELETE` (resume) `…/billing/renewal-cancellation`:
   * cancel needs a paid subscription with current coverage, resume a paid one
   * — an ended period too (Q6) — else 409 `INVALID_STATE`
   * (`PAID_SUBSCRIPTION_REQUIRED`, A70). Each moves the version, a no-op
   * included (develop's, A72); neither touches automatic payments, and an
   * issued RENEWAL stays OPEN (A66).
   */
  private async setRenewalCancelled(bearer: string | null, tenantId: string, cancel: boolean, version: string, key: string): Promise<unknown> {
    const operation = cancel ? "cancelSubscriptionRenewal" : "resumeSubscriptionRenewal";
    await this.delay(operation);
    const answer = this.write((state) => {
      const { session, tenant } = this.authorizeSubscription(state, bearer, tenantId, operation);
      const receipt = this.billingReceipt(state, tenantId, session.userId, key, { operation, version, ...(cancel ? { confirmed: true } : {}) });
      if (receipt.replay !== undefined) return receipt.replay;
      const sub = tenant.subscription;
      this.checkVersion(version, sub.version);
      const paid = sub.paidThrough !== undefined && !this.isFreePlan(sub.planVersionId);
      if (!paid || (cancel && Date.parse(sub.paidThrough ?? "") <= this.lifecycleNow())) {
        throw problem(409, "INVALID_STATE", "A paid subscription is required");
      }
      tenant.subscription = { ...sub, renewalCancelled: cancel, version: nextVersion(sub.version) };
      return receipt.keep(this.wireSubscription(tenant));
    });
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `PUT …/billing/autopay` — withdrawal only (`consent: true` would need a
   * payment method and a terms version nothing serves: 400, A67). CONSENTED
   * and SUSPENDED become DISABLED; the subscription's version moves; the
   * answer's mandate version is deliberately not the subscription's.
   */
  private async setAutopayConsent(bearer: string | null, tenantId: string, consent: unknown, version: string, key: string): Promise<unknown> {
    await this.delay("setAutopayConsent");
    const answer = this.write((state) => {
      const { session, tenant } = this.authorizeSubscription(state, bearer, tenantId, "setAutopayConsent");
      if (this.hooks().autopayConsentEnabled === false) throw problem(403, "CAPABILITY_DISABLED", "Automatic payments are not available");
      const restrictions = orderedRestrictions(tenant.restrictions);
      if (restrictions.some((code) => AUTOPAY_DENIED.includes(code))) throw problem(403, "READ_ONLY", "The tenant is read-only", restrictions);
      const receipt = this.billingReceipt(state, tenantId, session.userId, key, { operation: "setAutopayConsent", version, consent, confirmed: true });
      if (receipt.replay !== undefined) return receipt.replay;
      const sub = tenant.subscription;
      this.checkVersion(version, sub.version);
      if (consent !== false) {
        throw invalid("Invalid request", [{ field: "paymentMethodId", code: "REQUIRED", message: "consent=true requires paymentMethodId and termsVersion" }]);
      }
      const mandateVersion = (sub.mandateVersion ?? 40) + 1;
      tenant.subscription = { ...sub, autopayState: "DISABLED", version: nextVersion(sub.version), mandateVersion };
      return receipt.keep({
        id: tenant.id.replace(/^.{8}/, "a0a0a0a0"),
        ownerId: tenant.ownerId,
        state: "DISABLED",
        version: String(mandateVersion),
        ownerVersion: tenant.ownerVersion,
        consentChannel: "WEB",
      });
    });
    if (this.takeLostAnswer("setAutopayConsent")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** Check (1) for the four subscription commands — see the block comment above. */
  private authorizeSubscription(
    state: ServerState,
    bearer: string | null,
    tenantId: string,
    operation: string,
  ): { session: StoredSession; tenant: StoredTenant } {
    const granted = this.authorizeControl(state, bearer, tenantId, operation);
    if (granted.tenant.lifecycle !== "ACTIVE") throw problem(409, "INVALID_STATE", "The tenant has no subscription to change");
    if (granted.tenant.ownerId !== granted.session.userId) throw problem(403, "OWNER_REQUIRED", "Only the owner can change the subscription");
    return granted;
  }

  /**
   * Check (2): the key a canonical UUID and its receipt, `{tenant}:{actor}:{key}`.
   * `replay` is what the same request answered (a refusal is thrown again);
   * `keep` records an answer, `refuse` a refusal that a replay repeats.
   */
  private billingReceipt(
    state: ServerState,
    tenantId: string,
    actorId: string,
    key: string,
    request: unknown,
  ): { replay: unknown; keep: <T>(answer: T) => T; refuse: (refusal: { status: number; code: string; title: string }) => void } {
    if (!CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
    const receiptKey = `${tenantId}:${actorId}:${key}`;
    const hash = JSON.stringify(request);
    const stored = state.billingReceipts[receiptKey];
    if (stored) {
      if (stored.hash !== hash) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
      if (stored.refusal) throw problem(stored.refusal.status, stored.refusal.code, stored.refusal.title);
      return { replay: stored.answer ?? null, keep: (answer) => answer, refuse: () => undefined };
    }
    return {
      replay: undefined,
      keep: (answer) => {
        state.billingReceipts[receiptKey] = { hash, answer };
        return answer;
      },
      refuse: (refusal) => {
        state.billingReceipts[receiptKey] = { hash, refusal };
      },
    };
  }

  /**
   * A new selection supersedes the one before it (SPC 763-771): the change
   * in force ends, its invoices OPEN are VOIDed with their open checkouts —
   * and, when the new selection moves the plan, every OPEN RENEWAL too, so no
   * money is taken for coverage that will not come (A65). The scheduled date
   * and id go, and the renewal calendar may issue again.
   */
  private supersede(state: ServerState, tenant: StoredTenant, renewals: boolean): void {
    const change = tenant.subscription.activeChange;
    for (const invoice of state.invoices) {
      if (invoice.tenantId !== tenant.id || invoice.state !== "OPEN") continue;
      const older = (change !== undefined && invoice.id === change.invoiceId) || invoice.purpose === "PLAN_CHANGE" || (renewals && invoice.purpose === "RENEWAL");
      if (!older) continue;
      invoice.state = "VOID";
      invoice.version += 1;
      for (const checkout of state.checkouts) {
        if (checkout.invoiceId === invoice.id && OPEN_CHECKOUT_STATES.has(checkout.state)) checkout.state = "EXPIRED";
      }
    }
    const {
      activeChange: _change,
      scheduledPlanVersionId: _plan,
      scheduledEffectiveAt: _at,
      renewalIssuedFor: issued,
      ...kept
    } = tenant.subscription;
    // A RENEWAL VOIDed here may be issued again once nothing is in force.
    tenant.subscription = renewals ? kept : { ...kept, ...(issued === undefined ? {} : { renewalIssuedFor: issued }) };
  }

  /**
   * Paid → FREE (develop's SPC 533-553, guard §6): every coverage ends — no
   * `paidThrough`, the rest neither kept nor refunded —, CONSENTED automatic
   * payments go DISABLED and SUSPENDED stay (A69), `renewalCancelled` stays
   * (A73), the older selection's invoices are VOIDed, `PAYMENT_EXPIRED` goes
   * (FREE needs no paid period), and every kind over the free limits is
   * breached — `OVER_QUOTA`, never a refusal. With an actor, its FREE
   * allowance is spent on this company.
   */
  private toFree(state: ServerState, tenant: StoredTenant, actorId: string | null, planVersionId: string): void {
    this.supersede(state, tenant, true);
    const sub = tenant.subscription;
    tenant.subscription = {
      planVersionId,
      version: nextVersion(sub.version),
      renewalCancelled: sub.renewalCancelled,
      autopayState: sub.autopayState === "CONSENTED" ? "DISABLED" : sub.autopayState,
      ...(sub.mandateVersion === undefined ? {} : { mandateVersion: sub.mandateVersion }),
    };
    this.switchPlan(state, tenant, planVersionId);
    setRestriction(tenant, "PAYMENT_EXPIRED", false);
    if (actorId !== null) state.freeLedger[actorId] = tenant.id;
    this.reconcileBreaches(state, tenant);
  }

  /** The subscription's plan moved to `planVersionId`: its seat limit, the entitlement's version, and every kind now over its limit. */
  private switchPlan(state: ServerState, tenant: StoredTenant, planVersionId: string): void {
    tenant.subscription = { ...tenant.subscription, planVersionId };
    tenant.seatLimit = this.seatLimitOf(planVersionId);
    tenant.entitlementVersion += 1;
    tenant.quotaBreach = BREACH_KINDS.filter((kind) => !this.withinLimit(state, tenant, kind));
  }

  /**
   * An invoice the server issues (TAS-513: the INITIAL with a paid company;
   * TAS-515: a PLAN_CHANGE at the command, a RENEWAL by the calendar; TAS-514:
   * a replacement INITIAL after a late first payment) — OPEN, the plan's
   * price, by the method `methodFor` says. **Its snapshots are taken now and
   * never again** (F1): the validated billing buyer now, the plan's name now, and
   * on a wire one in euros its bank details.
   */
  private issueInvoice(
    state: ServerState,
    tenant: StoredTenant,
    purpose: string,
    planVersionId: string,
    issuedAt: number,
    dueAt: number,
    options: { replacesInvoiceId?: string; method?: string; buyer?: BillingBuyer; billingProfileVersion?: string } = {},
  ): StoredInvoice {
    const { replacesInvoiceId } = options;
    const buyer = bindMockInvoiceBuyer(tenant.billingProfile, options);
    const total = this.planPrice(planVersionId);
    const number = invoiceNumber(state.invoiceSeq);
    // A plan change's request names its method (TAS-515's always PSP); everything else is the server's pick.
    const method = options.method === "WIRE" || options.method === "PSP" ? options.method : this.methodFor(tenant);
    const wire = method === "WIRE" && total.currency === "EUR";
    const invoice: StoredInvoice = {
      id: uuid(),
      tenantId: tenant.id,
      number,
      purpose,
      state: "OPEN",
      planVersionId,
      total,
      allocated: zeroOf(total),
      remaining: { ...total },
      issuedAt: new Date(issuedAt).toISOString(),
      dueAt: new Date(dueAt).toISOString(),
      paymentMethod: wire ? "WIRE" : "PSP",
      version: 1,
      ...(replacesInvoiceId === undefined ? {} : { replacesInvoiceId }),
      ...buyer,
      seller: { ...MOCK_SELLER, address: { ...MOCK_SELLER.address } },
      lines: this.planLines(planVersionId, total),
      ...(wire ? { wireInstructions: wireDetails(number, this.hooks().wireDetailsVariant) } : {}),
      matchedUnallocated: zeroOf(total),
    };
    state.invoices.push(invoice);
    state.invoiceSeq += 1;
    return invoice;
  }

  /** Who picks an issued invoice's method — the server, per company (invented, A78): the hook, then the company's own, then PSP. */
  private methodFor(tenant: StoredTenant): "PSP" | "WIRE" {
    const hook = this.hooks().issueMethod;
    const named = typeof hook === "object" && hook !== null ? (hook[tenant.id] ?? hook["*"]) : undefined;
    const method = named ?? tenant.invoiceMethod;
    return method === "WIRE" ? "WIRE" : "PSP";
  }

  /**
   * The stand-in payment page's read of its checkout, by the opaque token
   * only this server maps back — not a gateway route, and not on `TaskaApi`.
   * Opening it is the provider's session starting: CREATED becomes PENDING.
   * `null` for a token that names nothing.
   */
  mockCheckoutPage(token: string): MockCheckoutPage | null {
    return this.write((state) => {
      const checkout = state.checkouts.find((item) => item.token === token);
      if (!checkout) return null;
      const invoice = state.invoices.find((item) => item.id === checkout.invoiceId);
      const tenant = state.tenants.find((item) => item.id === checkout.tenantId);
      const open = this.checkoutOpen(checkout);
      if (open && checkout.state === "CREATED") checkout.state = "PENDING";
      return {
        checkoutId: checkout.id,
        company: tenant?.name ?? null,
        invoiceNumber: invoice?.number ?? null,
        amount: invoice ? { ...invoice.total } : null,
        open,
      };
    });
  }

  /**
   * The provider's observation of the stand-in page's outcome (art-director
   * B12, api-contract-guard addendum) — a webhook in the real thing, so on no
   * gateway route. A success is SUCCEEDED, then **settled later**
   * (`settlementDelayMs`); a failure FAILED; a cancel changes nothing — the
   * checkout stays PENDING until it expires (A56); «unknown» is UNKNOWN until
   * `resolveCheckout` answers; a late success stays PENDING for 20 s first.
   * A checkout no longer open takes no outcome. Answers where the page goes
   * back to: the static return address, or the cancel one.
   */
  observeMockCheckout(token: string, outcome: MockCheckoutOutcome): "return" | "cancel" {
    this.write((state) => {
      const checkout = state.checkouts.find((item) => item.token === token);
      if (!checkout || !this.checkoutOpen(checkout)) return;
      const now = this.lifecycleNow();
      switch (outcome) {
        case "succeeds":
          checkout.state = "SUCCEEDED";
          checkout.settleAt = new Date(now + this.settlementDelayMs()).toISOString();
          break;
        case "fails":
          checkout.state = "FAILED";
          break;
        case "unknown":
          checkout.state = "UNKNOWN";
          break;
        case "succeedsLater":
          checkout.state = "PENDING";
          checkout.observe = "SUCCEEDED";
          checkout.observeAt = new Date(now + LATE_SUCCESS_MS).toISOString();
          break;
        case "cancel":
          checkout.state = "PENDING";
          break;
      }
    });
    return outcome === "cancel" ? "cancel" : "return";
  }

  private checkoutOpen(checkout: StoredCheckout): boolean {
    return OPEN_CHECKOUT_STATES.has(checkout.state) && Date.parse(checkout.expiresAt) > this.lifecycleNow();
  }

  private settlementDelayMs(): number {
    const delay = this.hooks().settlementDelayMs;
    return typeof delay === "number" && Number.isFinite(delay) && delay >= 0 ? delay : DEFAULT_SETTLEMENT_DELAY_MS;
  }

  /**
   * `Invoice` as the blueprint has it (TAS-514, F1): the snapshots **as they
   * were stored at issuance** — never rebuilt from the company or the plan as
   * they are now, so a rename or a transfer leaves every issued invoice as it
   * was; `wireInstructions` only on a wire one, `fxQuote` only where there is
   * one, `matchedUnallocated` the bank money matched to it and not allocated.
   */
  private wireInvoice(invoice: StoredInvoice): unknown {
    const { version, replacesInvoiceId, wireInstructions, fxQuote, buyer, seller, lines, ...rest } = invoice;
    return {
      ...rest,
      total: { ...invoice.total },
      allocated: { ...invoice.allocated },
      remaining: { ...invoice.remaining },
      buyer: { ...buyer, address: { ...buyer.address } },
      seller: { ...seller, address: { ...seller.address } },
      lines: lines.map((line) => ({ ...line, net: { ...line.net }, total: { ...line.total }, taxes: line.taxes.map((tax) => ({ ...tax, amount: { ...tax.amount } })) })),
      ...(fxQuote === undefined ? {} : { fxQuote: { ...fxQuote } }),
      ...(wireInstructions === undefined || invoice.paymentMethod !== "WIRE" ? {} : { wireInstructions: { ...wireInstructions } }),
      version: String(version),
      ...(replacesInvoiceId === undefined ? {} : { replacesInvoiceId }),
      matchedUnallocated: { ...invoice.matchedUnallocated },
    };
  }

  /** `Checkout`: the page's address only while it is open — CREATED or PENDING, unexpired (A59). */
  private wireCheckout(checkout: StoredCheckout): unknown {
    return {
      id: checkout.id,
      invoiceId: checkout.invoiceId,
      state: checkout.state,
      expiresAt: checkout.expiresAt,
      ...(this.checkoutOpen(checkout) ? { redirectUrl: this.checkoutUrl(checkout.token) } : {}),
    };
  }

  /** Checks (1)–(4) for the four commands — see the block comment above. */
  private commandSession(state: ServerState, bearer: string | null, tenantId: string, operation: string): StoredSession {
    if (!bearer) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
    const session = this.sessionOf(state, bearer);
    if (session.kind === "WEB_GLOBAL") throw problem(400, "TENANT_REQUIRED", "A company session is required");
    const refusal = this.takeRefusal(operation);
    if (refusal) throw refusal;
    if (!UUID_PATTERN.test(tenantId)) throw problem(400, "VALIDATION_FAILED", "tenantId must be a UUID");
    if (session.tenantId !== tenantId) throw problem(403, "TENANT_MISMATCH", "The session is for another tenant");
    return session;
  }

  /** Checks (6)–(9) for the four commands, in develop's `TenantRenameService.authorize` order. */
  private authorizeOwner(state: ServerState, session: StoredSession, tenantId: string): { tenant: StoredTenant; actor: StoredMembership } {
    const tenant = state.tenants.find((item) => item.id === tenantId);
    if (!tenant || tenant.lifecycle === "DELETED") throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
    const actor = state.memberships.find((item) => item.tenantId === tenantId && item.userId === session.userId);
    if (!actor) throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
    if (this.membershipState(state, tenantId, session.userId) !== "ACTIVE") throw problem(403, "MEMBERSHIP_INACTIVE", "Membership is not active");
    if (tenant.ownerId !== session.userId) throw problem(403, "OWNER_REQUIRED", "Only the owner can change the tenant");
    if (tenant.lifecycle !== "ACTIVE") throw problem(409, "INVALID_STATE", "The tenant is not active");
    return { tenant, actor };
  }

  /** Check (11) for rename and a transfer: the blueprint's rule, 403 `READ_ONLY` with every current restriction, in `RESTRICTION_ORDER`. */
  private restrictionRule(tenant: StoredTenant, policy: TenantPolicy): void {
    const restrictions = orderedRestrictions(tenant.restrictions);
    if (restrictions.some((code) => !POLICY_ALLOWS[policy].has(code))) {
      throw problem(403, "READ_ONLY", "The tenant is read-only", restrictions);
    }
  }

  /** Check (11) for pause and resume, as develop's `TenantRestrictionService.gates`: the refusing restriction first, then a pause's flag. */
  private ownerControlGate(tenant: StoredTenant, pause: boolean): void {
    const reason = OWNER_CONTROL_REFUSED.find((code) => tenant.restrictions.includes(code));
    if (reason !== undefined) throw problem(403, "CAPABILITY_DISABLED", "The action is not available for this tenant", [reason]);
    if (pause && (this.hooks().ownerPauseEnabled ?? this.booleanFlag("OWNER_PAUSE", true)) === false) {
      throw problem(403, "CAPABILITY_DISABLED", "Pausing a company is not available");
    }
  }

  /**
   * The checks in front of every member route, in PR #287's order up to the
   * receipt: a company session of exactly this company (WEB_GLOBAL is 400
   * `TENANT_REQUIRED`, another company's 403 `TENANT_MISMATCH`), the company
   * there (404), a `refuseNext` hook, (1) the lifecycle, (2) the caller's
   * membership ACTIVE, (3) a company admin where the route needs one, (4) the
   * route's restriction policy:
   *
   * - `DIRECTORY` (the members list, CONTENT_READ's rule as `authorize` has
   *   it): refused 403 `CAPABILITY_DISABLED` with the ordered restrictions
   *   before the first payment, and under a pause or a block when the global
   *   read flag is off (ask A42);
   * - `SEATS` and `LEAVE`: never;
   * - `ADMIN_READ` (the invitations list, create, resend and revoke — and
   *   the company's activity, TAS-524): no restriction policy here. Create,
   *   resend and revoke apply their own (develop `38459ba2`), 403 `READ_ONLY`
   *   naming each restriction;
   * - `NORMAL` (role, state): `READ_ONLY` under any restriction;
   * - `RECOVERY` (remove): allowed under `PAYMENT_EXPIRED` and `OVER_QUOTA`
   *   only, otherwise `READ_ONLY`.
   */
  /** Confirmed administrative reads need no synthetic membership or tenant role. */
  private administrativeRead(state: ServerState, bearer: string | null, tenantId: string, operation: string): { session: StoredSession; tenant: StoredTenant } | null {
    if (!bearer) return null;
    const session = this.sessionOf(state, bearer);
    if (!session.administrative) return null;
    const refusal = this.takeRefusal(operation);
    if (refusal) throw refusal;
    if (session.kind !== "WEB_TENANT" || session.tenantId !== tenantId) throw problem(403, "TENANT_MISMATCH", "The session is for another tenant");
    const tenant = state.tenants.find((row) => row.id === tenantId && row.lifecycle !== "DELETED" && row.lifecycle !== "DELETING");
    if (!tenant) throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
    return { session, tenant };
  }

  private authorizeMembers(
    state: ServerState,
    bearer: string | null,
    tenantId: string,
    operation: string,
    policy: MemberPolicy,
  ): { session: StoredSession; tenant: StoredTenant; actor: StoredMembership } {
    if (!bearer) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
    const session = this.sessionOf(state, bearer);
    if (session.kind === "WEB_GLOBAL") throw problem(400, "TENANT_REQUIRED", "A company session is required");
    const refusal = this.takeRefusal(operation);
    if (refusal) throw refusal;
    if (!UUID_PATTERN.test(tenantId)) throw problem(400, "VALIDATION_FAILED", "tenantId must be a UUID");
    if (session.tenantId !== tenantId) throw problem(403, "TENANT_MISMATCH", "The session is for another tenant");
    const tenant = state.tenants.find((item) => item.id === tenantId);
    if (!tenant || tenant.lifecycle === "DELETED") throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
    if (tenant.lifecycle === "DELETING") throw problem(409, "INVALID_STATE", "The tenant is being deleted");
    const read = policy === "DIRECTORY" || policy === "SEATS" || policy === "ADMIN_READ";
    if (read ? tenant.lifecycle === "PROVISIONING" : tenant.lifecycle !== "ACTIVE") {
      throw problem(409, "INVALID_STATE", "The tenant is not active");
    }
    const actor = state.memberships.find((item) => item.tenantId === tenantId && item.userId === session.userId);
    if (!actor || this.membershipState(state, tenantId, session.userId) !== "ACTIVE") {
      throw problem(403, "MEMBERSHIP_INACTIVE", "Membership is not active");
    }
    if ((policy === "ADMIN_READ" || policy === "NORMAL" || policy === "RECOVERY") && actor.role !== "TENANT_ADMIN") {
      throw problem(403, "SCOPE_DENIED", "A tenant admin is required");
    }
    const restrictions = this.restrictionsOf(tenant);
    if (
      policy === "DIRECTORY" &&
      (restrictions.includes("PENDING_FIRST_PAYMENT") || (closesContent(restrictions) && !this.contentReadUnderRestriction()))
    ) {
      throw problem(403, "CAPABILITY_DISABLED", "The directory is not available", orderedRestrictions(restrictions));
    }
    if (policy === "NORMAL" && restrictions.length > 0) throw problem(403, "READ_ONLY", "The tenant is read-only", restrictions);
    if (policy === "RECOVERY" && restrictions.some((code) => !RECOVERY_ALLOWED.has(code))) {
      throw problem(403, "READ_ONLY", "The tenant is read-only", restrictions);
    }
    return { session, tenant, actor };
  }

  /** The company's restrictions, with the `restrict` hook's added — for the member routes only. */
  private restrictionsOf(tenant: StoredTenant): string[] {
    const extra = this.hooks().restrict?.[tenant.id];
    const added = Array.isArray(extra) ? extra.filter((code): code is string => typeof code === "string" && code !== "") : [];
    return [...new Set([...tenant.restrictions, ...added])];
  }

  /**
   * (5) The key's durable receipt: a key that is not a canonical UUID is 400;
   * seen with the same request, `replay` is what it answered; with another,
   * 409 `IDEMPOTENCY_CONFLICT`. `keep` records an answer and hands it back.
   */
  private memberReceipt(
    state: ServerState,
    actorId: string,
    operation: string,
    key: string,
    request: unknown,
  ): { replay: unknown; keep: <T>(answer: T) => T } {
    this.checkKey(key);
    const receiptKey = `${actorId}:${operation}:${key}`;
    const hash = JSON.stringify(request);
    const stored = state.memberReceipts[receiptKey];
    if (stored) {
      if (stored.hash !== hash) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
      return { replay: stored.answer ?? null, keep: (answer) => answer };
    }
    return {
      replay: undefined,
      keep: (answer) => {
        state.memberReceipts[receiptKey] = { hash, answer };
        return answer;
      },
    };
  }

  /** (6) The target membership: absent or REMOVED is 404 `RESOURCE_NOT_FOUND`. */
  private targetMembership(state: ServerState, tenantId: string, userId: string): StoredMembership {
    const target = state.memberships.find((item) => item.tenantId === tenantId && item.userId === userId);
    if (!target || target.state === "REMOVED") throw problem(404, "RESOURCE_NOT_FOUND", "Membership not found");
    return target;
  }

  /** Resend's and revoke's invitation: none of this company's is 404 `RESOURCE_NOT_FOUND` [`INVITATION_NOT_FOUND`] (`TenantInvitations.current`). */
  private targetInvitation(state: ServerState, tenantId: string, invitationId: string): StoredInvitation {
    const invitation = state.invitations.find((item) => item.id === invitationId && item.tenantId === tenantId);
    if (!invitation) throw reasonedProblem(404, "RESOURCE_NOT_FOUND", "Invitation not found", "INVITATION_NOT_FOUND");
    return invitation;
  }

  /**
   * The invitation routes' caller (develop `38459ba2`, `TenantInvitations.actor`
   * and `admin`): `authorizeMembers`' `ADMIN_READ`, whose 403 `SCOPE_DENIED`
   * for a caller who is not an active admin names tenant-service's reason
   * [`INVITATION_ADMIN_REQUIRED`].
   */
  private authorizeInvitations(state: ServerState, bearer: string | null, tenantId: string, operation: string) {
    try {
      return this.authorizeMembers(state, bearer, tenantId, operation, "ADMIN_READ");
    } catch (error) {
      if (error instanceof MockProblemError && error.code === "SCOPE_DENIED") {
        throw reasonedProblem(403, "SCOPE_DENIED", "A tenant admin is required", "INVITATION_ADMIN_REQUIRED");
      }
      throw error;
    }
  }

  /** `invitationTtl` (develop `38459ba2`): the platform's INVITATIONS flag off (`platformFlags.INVITATIONS: false`) — 403 `CAPABILITY_DISABLED` [`INVITATIONS`]. */
  private checkInvitationsFlag(): void {
    if (this.hooks().platformFlags?.INVITATIONS === false) {
      throw reasonedProblem(403, "CAPABILITY_DISABLED", "Invitations are disabled", "INVITATIONS");
    }
  }

  /** An `Idempotency-Key` that is not a canonical UUID is 400. */
  private checkKey(key: string): void {
    if (!CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
  }

  /** `If-Match` as sent: missing 428 `VERSION_CONFLICT`, malformed 400 `VALIDATION_FAILED` (contracts §6). */
  private checkVersionHeader(version: string): void {
    if (version === "") throw problem(428, "VERSION_CONFLICT", "If-Match is required");
    if (!/^(0|[1-9][0-9]{0,18})$/.test(version)) throw problem(400, "VALIDATION_FAILED", "If-Match must be a quoted version");
  }

  /** (8) `If-Match`: `checkVersionHeader`, then stale 412 (contracts §6). */
  private checkVersion(version: string, current: number | string): void {
    this.checkVersionHeader(version);
    if (version !== String(current)) throw problem(412, "VERSION_CONFLICT", "The resource has changed");
  }

  /** (9) The active admins other than `userId` — the owner is always one, so this is 0 only in a fixture nobody seeds. */
  private otherActiveAdmins(state: ServerState, tenantId: string, userId: string): number {
    return state.memberships.filter(
      (item) =>
        item.tenantId === tenantId &&
        item.userId !== userId &&
        item.role === "TENANT_ADMIN" &&
        this.membershipState(state, tenantId, item.userId) === "ACTIVE",
    ).length;
  }

  /** `used` (ACTIVE and SUSPENDED memberships) and `reserved` (PENDING invitations), in BigInt. */
  private seatCounts(state: ServerState, tenant: StoredTenant): { used: bigint; reserved: bigint } {
    const used = state.memberships.filter(
      (item) => item.tenantId === tenant.id && (item.state === "ACTIVE" || item.state === "SUSPENDED"),
    ).length;
    const reserved = state.invitations.filter((item) => item.tenantId === tenant.id && item.state === "PENDING").length;
    return { used: BigInt(used), reserved: BigInt(reserved) };
  }

  /** The person's pending invitations revoked — on a suspension, removal, demotion or leave (contracts §8, L03). */
  private revokeInvitationsBy(state: ServerState, tenant: StoredTenant, userId: string): void {
    let revoked = false;
    for (const invitation of state.invitations) {
      if (invitation.tenantId !== tenant.id || invitation.createdBy !== userId || invitation.state !== "PENDING") continue;
      invitation.state = "REVOKED";
      invitation.version += 1;
      revoked = true;
    }
    if (revoked) tenant.quotaVersion += 1;
  }

  /**
   * What a suspension, a removal and a leave take from a person (contracts
   * §8): their company sessions, their pending invitations, their project
   * rows and assignments — recorded, so a store built later leaves them out.
   */
  private cutOff(state: ServerState, tenant: StoredTenant, userId: string): void {
    this.revokeSessionsOf(state, tenant, userId);
    this.revokeInvitationsBy(state, tenant, userId);
    state.cleared.push({ tenantId: tenant.id, userId, seq: this.nextSeq(state) });
    this.applyMemberChanges(tenant.id, this.memberChangesOf(state, tenant.id));
  }

  /** The next `seq` of a change to a person's project rows — one counter for `cleared` and `granted` (TAS-503). */
  private nextSeq(state: ServerState): number {
    return [...state.cleared, ...state.granted].reduce((top, item) => Math.max(top, item.seq), 0) + 1;
  }

  /** A company's clears and grants, in the order they happened. */
  private memberChangesOf(state: ServerState, tenantId: string): MemberChange[] {
    const changes: MemberChange[] = [
      ...state.cleared.filter((item) => item.tenantId === tenantId).map((item) => ({ kind: "clear" as const, userId: item.userId, seq: item.seq })),
      ...state.granted
        .filter((item) => item.tenantId === tenantId)
        .map((item) => ({ kind: "grant" as const, userId: item.userId, projectId: item.projectId, role: item.role, seq: item.seq })),
    ];
    return changes.sort((a, b) => a.seq - b.seq);
  }

  /** The person's company sessions of this company, revoked. */
  private revokeSessionsOf(state: ServerState, tenant: StoredTenant, userId: string): void {
    for (const session of state.sessions) {
      if (session.kind === "WEB_TENANT" && session.tenantId === tenant.id && session.userId === userId) session.revokedAt ??= this.now();
    }
  }

  /** A membership ended — removed or left: REMOVED, its seat free, and everything `cutOff` takes. */
  private removeMembership(state: ServerState, tenant: StoredTenant, membership: StoredMembership): void {
    membership.state = "REMOVED";
    membership.version += 1;
    tenant.generation += 1;
    tenant.quotaVersion += 1;
    this.cutOff(state, tenant, membership.userId);
    // A seat freed may bring the company back within its plan (TAS-512).
    this.reconcileBreaches(state, tenant);
  }

  /**
   * The clears and (since TAS-503) the grants this page's store of `tenantId`
   * has not applied yet, applied in `seq` order — once each.
   */
  private applyMemberChanges(tenantId: string, changes: readonly MemberChange[]): void {
    const store = this.stores.get(tenantId);
    if (!store) return;
    const applied = this.appliedClears.get(tenantId) ?? new Set<number>();
    this.appliedClears.set(tenantId, applied);
    for (const item of changes) {
      if (applied.has(item.seq)) continue;
      if (item.kind === "clear") store.forgetCompanyMember(item.userId);
      else if (isKnownProjectGrantRole(item.role)) store.grantCompanyProject(item.projectId, item.userId, item.role);
      applied.add(item.seq);
    }
  }

  private pageLimit(params: ListCompanyPageParams): number {
    const limit = params.limit ?? 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw problem(400, "VALIDATION_FAILED", "limit must be 1–100");
    return limit;
  }

  /** `Membership` as the blueprint has it (its to-be — develop sends no profile, TAS-321); never `avatarPath`. */
  /**
   * The role's and the state's answer (`TenantMembershipChangeDto`, develop
   * `38459ba2`; TAS-592 item D): the membership without the profile —
   * `displayName` and `email` empty, no deletion mark — as tenant-service
   * answers it without asking auth-service; Members reads the list again.
   */
  private wireMembershipChange(state: ServerState, tenant: StoredTenant, membership: StoredMembership): unknown {
    return {
      id: membership.id,
      tenantId: membership.tenantId,
      userId: membership.userId,
      role: membership.role,
      state: this.membershipState(state, membership.tenantId, membership.userId) ?? membership.state,
      isOwner: tenant.ownerId === membership.userId,
      version: String(membership.version),
      displayName: "",
      email: "",
    };
  }

  private wireMembership(state: ServerState, tenant: StoredTenant, membership: StoredMembership): unknown {
    // A deleted account (TAS-529): the membership and the mark — no name, no
    // address (ask A122's second option, which the blueprint cannot express).
    const deleted = this.deletedAccountIds().has(membership.userId);
    const profile = deleted ? null : this.accountStore.accountProfile(membership.userId);
    return {
      id: membership.id,
      tenantId: membership.tenantId,
      userId: membership.userId,
      role: membership.role,
      state: this.membershipState(state, membership.tenantId, membership.userId) ?? membership.state,
      isOwner: tenant.ownerId === membership.userId,
      ...(profile ? { displayName: profile.displayName, email: profile.email } : {}),
      ...(deleted ? { deleted: true } : {}),
      version: String(membership.version),
    };
  }

  /**
   * An `Invitation` on the wire: `issuedAt` always, `lastSentAt` once the
   * stand-in mail went out (TAS-564 B8); never the link's `token`, the
   * cooldown's clock, how and by whom it was accepted, or the grants'
   * outcomes (TAS-503) — none of which is on the wire.
   */
  private wireInvitation(invitation: StoredInvitation): unknown {
    const {
      token: _token,
      lastResendAt: _resent,
      lastSentAt,
      acceptedBy: _by,
      acceptedAt: _at,
      acceptedMembershipVersion: _accepted,
      acceptedViaRegistration: _registered,
      version,
      projectGrants,
      ...rest
    } = invitation;
    // A PENDING one's next resend (develop `38459ba2`, `view`): its issue or last resend plus the cooldown.
    const resendAvailableAt =
      rest.state === "PENDING" ? new Date(Date.parse(invitation.lastResendAt ?? invitation.issuedAt) + INVITATION_RESEND_COOLDOWN_MS).toISOString() : undefined;
    return {
      ...rest,
      ...(lastSentAt !== undefined ? { lastSentAt } : {}),
      ...(resendAvailableAt !== undefined ? { resendAvailableAt } : {}),
      projectGrants: projectGrants.map((grant) => ({ projectId: grant.projectId, role: grant.role })),
      version: String(version),
    };
  }

  /* ----------------------------------- the account's own credentials (TAS-527) */

  /*
   * api-contract-guard's pre-build ruling §8. The blueprint's bounds are
   * enforced as 400 `VALIDATION_FAILED` with `violations` (`newPassword`
   * 12–128, `currentPassword` 1–128, the addresses, `code` `^[0-9]{8}$`,
   * `token` 32–512); a key is required and replays its answer — another body
   * under it is 409 `IDEMPOTENCY_CONFLICT`, and a refusal is never kept as an
   * answer. Where the blueprint names no answer, this mock's (each a line of
   * docs/ai/API-DIVERGENCE.md «TAS-527»): a wrong current password is a 400
   * violation on `currentPassword`; an address in use (or the account's own)
   * is 409 `INVALID_STATE`; a dead link — unknown, used, expired — is 401
   * `AUTHENTICATION_REQUIRED`; a wrong code is a 400 violation on `code`; the
   * fifth wrong code and an expired one are 422 `CONFIRMATION_EXPIRED`; an
   * unknown, used or superseded challenge is 404 `RESOURCE_NOT_FOUND`. A
   * password change keeps the family that sent it (the account session and
   * its company sessions) and revokes every other; a recovery revokes every
   * session of the account; an email change revokes none.
   */

  /**
   * `POST /auth/password-recovery` — public. **The same 202 for every address**
   * — unknown, blocked, locked or active — `{accepted: true,
   * retryAfterSeconds: 60}`; only an existing `ACTIVE` account gets a mail.
   */
  private async requestPasswordRecovery(body: { email: string }, key: string): Promise<unknown> {
    const operation = "requestPasswordRecovery";
    await this.delay(operation);
    const refusal = this.takeRefusal(operation);
    if (refusal) throw refusal;
    this.requireKey(key);
    this.syncAccounts();
    const answer = this.accountsWrite((accounts) => {
      const receipt = this.accountReceipt(accounts, operation, "public", key, body);
      if (receipt.replay !== undefined) return receipt.replay;
      if (typeof body.email !== "string" || invitationEmailProblem(body.email) !== null || body.email !== body.email.trim()) {
        throw invalid("Invalid request", [{ field: "email", code: "INVALID", message: "The email address is not valid." }]);
      }
      const account = this.accountStore.accountByEmail(body.email);
      if (account !== null && account.status === "ACTIVE") {
        const token = recoveryToken();
        accounts.recoveries[digest(token)] = { userId: account.userId, expiresAt: this.lifecycleNow() + RECOVERY_TTL_MS };
        this.deliver({ to: account.email, kind: "PASSWORD_RECOVERY", link: `${this.appRoot()}reset-password?token=${token}` });
      }
      return receipt.keep({ accepted: true, retryAfterSeconds: RECOVERY_RETRY_AFTER_S });
    });
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `POST /auth/password-recovery/complete` — public, the token in the body.
   * The bounds first (a weak password does not spend the link), then the
   * link; on success the new password is the account's, the link and every
   * other open one are spent, and every session of the account is revoked.
   */
  private async completePasswordRecovery(body: { token: string; newPassword: string }, key: string): Promise<void> {
    const operation = "completePasswordRecovery";
    await this.delay(operation);
    const refusal = this.takeRefusal(operation);
    if (refusal) throw refusal;
    this.requireKey(key);
    this.write((state) =>
      this.accountsWrite((accounts) => {
        const receipt = this.accountReceipt(accounts, operation, "public", key, body);
        if (receipt.replay !== undefined) return;
        const violations: FieldViolation[] = [];
        const tokenLength = typeof body.token === "string" ? codePoints(body.token) : 0;
        if (tokenLength < 32 || tokenLength > 512) violations.push({ field: "token", code: "INVALID", message: "The reset token is not valid." });
        this.checkNewPassword(body.newPassword, violations);
        if (violations.length > 0) throw invalid("Invalid request", violations);
        const link = accounts.recoveries[digest(body.token)];
        if (!link || link.usedAt !== undefined || link.expiresAt <= this.lifecycleNow()) {
          throw problem(401, "AUTHENTICATION_REQUIRED", "Invalid or expired token");
        }
        const now = this.now();
        for (const item of Object.values(accounts.recoveries)) if (item.userId === link.userId) item.usedAt ??= now;
        accounts.passwords[link.userId] = digest(body.newPassword);
        for (const session of state.sessions) if (session.userId === link.userId) session.revokedAt ??= now;
        receipt.keep(null);
      }),
    );
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
  }

  /** `PUT /account/password` — either web session. The family that sent it stays signed in; every other is revoked. */
  private async changeAccountPassword(bearer: string, body: { currentPassword: string; newPassword: string }, key: string): Promise<void> {
    const operation = "changeAccountPassword";
    await this.delay(operation);
    this.write((state) => {
      const session = this.accountSession(state, bearer, operation);
      this.requireKey(key);
      this.accountsWrite((accounts) => {
        const receipt = this.accountReceipt(accounts, operation, session.userId, key, body);
        if (receipt.replay !== undefined) return;
        const violations: FieldViolation[] = [];
        this.checkCurrentPassword(accounts, session.userId, body.currentPassword, violations, true);
        this.checkNewPassword(body.newPassword, violations);
        if (violations.length > 0) throw invalid("Invalid request", violations);
        const now = this.now();
        accounts.passwords[session.userId] = digest(body.newPassword);
        for (const item of Object.values(accounts.recoveries)) if (item.userId === session.userId) item.usedAt ??= now;
        const family = session.parentId ?? session.id;
        for (const other of state.sessions) {
          if (other.userId === session.userId && (other.parentId ?? other.id) !== family) other.revokedAt ??= now;
        }
        receipt.keep(null);
      });
    });
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
  }

  /*
   * The email change at develop `270ac16d` (TAS-479; TAS-559 guard 2.5, 2.6;
   * EmailChangeStore.java). Each of the three routes checks, in order: the
   * bearer (401) and a `refuseNext` hook; the key; the body's form (a pre-phase
   * 400, never stored); the caller — a Taska administrator is 403
   * `OPERATOR_REQUIRED`; then the key's receipt — the same key with the same
   * body answers what it answered first, **a refusal of the command phase
   * included**, without spending an attempt; another body is 409
   * `IDEMPOTENCY_CONFLICT`. The start then re-authenticates (a pre-phase 400 on
   * `currentPassword`, or 403 `REAUTHENTICATION_REQUIRED`, never stored) and
   * enters the command phase, whose every answer is kept for 24 hours: a taken
   * address — any account's, the caller's own included — is 409
   * `EMAIL_IN_USE`; a wrong code a 400 on `code` (`MISMATCH`), the fifth and
   * an expired one 422 `CONFIRMATION_EXPIRED`; an unknown, used or superseded
   * challenge 404; a fourth resend 429 `RATE_LIMITED` with `details.reason`
   * `RESEND_LIMIT` and no wait, an early one 429 with the wait left, rounded
   * up, as `Retry-After` and `details.retryAfterSeconds` (develop
   * `55021b13`). Every 400 names exactly one field, with the gateway's code for
   * it (`REQUIRED`, `FORMAT`, `MISMATCH`, else `INVALID_VALUE`) and its English
   * words (`accountViolation`); every refusal's title is its code, as the
   * gateway's top-level message is. The start's rate buckets (5/min per IP,
   * 10/h per account) are not modelled, nor `REAUTH_REQUIRED` — the sign-in
   * changing while the server checks.
   */

  /**
   * `POST /account/email-changes` — either web session. The new address is
   * trimmed and lowercased, then matched `[^\s@]+@[^\s@]+\.[^\s@]+` (a 400 on
   * `newEmail`, `REQUIRED` blank, else `FORMAT`); the caller re-authenticated
   * (`emailChangeReauthenticate`: a 400 on `currentPassword`, or 403
   * `REAUTHENTICATION_REQUIRED`); then the command phase: the address free, or
   * 409 `EMAIL_IN_USE`, kept — the account's own address too, unless it is not
   * yet confirmed for a free company (TAS-592, TAS-561 in `EMAIL-CHANGE.md` at
   * develop `38459ba2`), when the code goes to it and confirming it confirms
   * it. 201 `EmailChangeChallenge`, the code mailed to the new address; a new
   * start supersedes the account's open ones.
   */
  private async requestAccountEmailChange(bearer: string, body: { newEmail: string; currentPassword?: string }, key: string): Promise<unknown> {
    const operation = "requestAccountEmailChange";
    await this.delay(operation);
    const answer = this.read((state) => {
      const session = this.accountSession(state, bearer, operation);
      this.requireKey(key);
      if (typeof body.newEmail !== "string" || body.newEmail.trim() === "") throw accountViolation("newEmail", "REQUIRED");
      const newEmail = normalizedEmail(body.newEmail);
      if (newEmail === null) throw accountViolation("newEmail", "FORMAT");
      this.refuseOperator(session.userId);
      return this.accountsWrite((accounts) => {
        const receipt = this.accountReceipt(accounts, operation, session.userId, key, { newEmail, currentPassword: body.currentPassword ?? null });
        if (receipt.replay !== undefined) return receipt.replay;
        this.emailChangeReauthenticate(state, accounts, session, body.currentPassword);
        return receipt.command(() => {
          const holder = this.accountStore.accountByEmail(newEmail);
          const ownUnconfirmed = holder !== null && holder.userId === session.userId && !this.freeAddressConfirmed(session.userId);
          if (holder !== null && !ownUnconfirmed) throw accountRefusal(409, "EMAIL_IN_USE");
          const at = this.lifecycleNow();
          // Only the account's open email changes: a deletion code stays as it was (B5e).
          for (const challenge of Object.values(accounts.challenges)) {
            if (challenge.userId === session.userId && purposeOf(challenge) === "CHANGE_EMAIL") challenge.closedAt ??= this.now();
          }
          const challengeId = uuid();
          const code = confirmationCode();
          accounts.challenges[challengeId] = {
            userId: session.userId,
            purpose: "CHANGE_EMAIL",
            newEmail,
            code: digest(code),
            expiresAt: at + CHALLENGE_TTL_MS,
            attempts: 0,
            sentAt: at,
            revision: 0,
            codes: [digest(code)],
          };
          this.deliver({ to: newEmail, kind: "EMAIL_CHANGE_CODE", code, challengeId });
          return this.emailChangeView(challengeId, accounts.challenges[challengeId]);
        });
      });
    });
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `POST /account/email-changes/{challengeId}/resend` — either web session, no
   * body (TAS-559, guard 2.5f). The command phase: the account's own open
   * email change, else 404 (unknown, another's, a deletion's, used or
   * superseded); expired or out of attempts 422; three resends already — 429
   * `RATE_LIMITED`, `details.reason` `RESEND_LIMIT`, no wait — or less than
   * 60 s since the last code — 429 with the wait left, rounded up (develop
   * `55021b13`). 201: a new code, distinct from every earlier one of the
   * challenge, mailed to the pending address — the old one dead — with
   * `expiresAt` and the attempts as they were, and one resend fewer left.
   */
  private async resendAccountEmailChange(bearer: string, challengeId: string, key: string): Promise<unknown> {
    const operation = "resendAccountEmailChange";
    await this.delay(operation);
    const answer = this.read((state) => {
      const session = this.accountSession(state, bearer, operation);
      this.requireKey(key);
      this.refuseOperator(session.userId);
      return this.accountsWrite((accounts) => {
        const receipt = this.accountReceipt(accounts, operation, session.userId, key, { challengeId });
        if (receipt.replay !== undefined) return receipt.replay;
        return receipt.command(() => {
          const challenge = this.openChallenge(accounts, challengeId, session.userId, "CHANGE_EMAIL");
          const at = this.lifecycleNow();
          if ((challenge.revision ?? 0) >= EMAIL_RESENDS) throw resendLimit();
          const wait = this.resendWaitSeconds(challenge);
          if (wait > 0) throw accountRefusal(429, "RATE_LIMITED", wait);
          const earlier = challenge.codes ?? [challenge.code];
          let code = confirmationCode();
          while (earlier.includes(digest(code))) code = confirmationCode();
          challenge.code = digest(code);
          challenge.codes = [...earlier, challenge.code];
          challenge.revision = (challenge.revision ?? 0) + 1;
          challenge.sentAt = at;
          this.deliver({ to: challenge.newEmail ?? "", kind: "EMAIL_CHANGE_CODE", code, challengeId });
          return this.emailChangeView(challengeId, challenge);
        });
      });
    });
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `POST /account/email-changes/confirm` — either web session. The code's
   * form first (a 400 on `code`, never stored); then the command phase: the
   * challenge (another account's is unknown), its time and its attempts, the
   * code, and the address checked free once more — 409 `EMAIL_IN_USE`, kept.
   * On success it is the account's, in every tab and every store, from the next
   * read on; the old one signs in to nothing.
   */
  private async confirmAccountEmailChange(bearer: string, body: { challengeId: string; code: string }, key: string): Promise<void> {
    const operation = "confirmAccountEmailChange";
    await this.delay(operation);
    this.read((state) => {
      const session = this.accountSession(state, bearer, operation);
      this.requireKey(key);
      if (typeof body.challengeId !== "string" || !UUID_PATTERN.test(body.challengeId)) throw accountViolation("challengeId");
      if (typeof body.code !== "string" || body.code.trim() === "") throw accountViolation("code", "REQUIRED");
      if (!/^[0-9]{8}$/.test(body.code)) throw accountViolation("code", "FORMAT");
      this.refuseOperator(session.userId);
      this.accountsWrite((accounts) => {
        const receipt = this.accountReceipt(accounts, operation, session.userId, key, body);
        if (receipt.replay !== undefined) return;
        receipt.command(() => {
          // A deletion's challenge is unknown here (B5e).
          const challenge = this.openChallenge(accounts, body.challengeId, session.userId, "CHANGE_EMAIL");
          this.checkCode(challenge, body.code);
          const newEmail = challenge.newEmail ?? "";
          const holder = this.accountStore.accountByEmail(newEmail);
          // TAS-592: the own address, not yet confirmed for a free company — confirmed now, nothing else changes.
          if (holder !== null && holder.userId === session.userId && !this.freeAddressConfirmed(session.userId)) {
            challenge.closedAt = this.now();
            accounts.freeConfirmed[session.userId] = true;
            return null;
          }
          if (holder !== null) throw accountRefusal(409, "EMAIL_IN_USE");
          challenge.closedAt = this.now();
          accounts.emails[session.userId] = newEmail;
          // The new address is confirmed for a free company in the same step.
          accounts.freeConfirmed[session.userId] = true;
          this.applyEmail(session.userId, newEmail);
          return null;
        });
      });
    });
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
  }

  /** The wait before a resend, in seconds: `max(0, ⌈sentAt + 60 s − now⌉)` (develop `55021b13` rounds up). */
  private resendWaitSeconds(challenge: AccountsState["challenges"][string]): number {
    return Math.max(0, Math.ceil(((challenge.sentAt ?? 0) + RESEND_WAIT_MS - this.lifecycleNow()) / 1000));
  }

  /**
   * `EmailChangeChallenge`: the view, the wait before a resend
   * (`resendWaitSeconds`) and the resends left, `max(0, 3 − revision)`
   * (develop `55021b13`).
   */
  private emailChangeView(challengeId: string, challenge: AccountsState["challenges"][string]) {
    return {
      challengeId,
      purpose: "CHANGE_EMAIL",
      expiresAt: new Date(challenge.expiresAt).toISOString(),
      delivery: "EMAIL",
      maskedDestination: accountMask(challenge.newEmail ?? ""),
      retryAfterSeconds: this.resendWaitSeconds(challenge),
      resendsRemaining: Math.max(0, EMAIL_RESENDS - (challenge.revision ?? 0)),
    };
  }

  /**
   * TAS-592: the account's current address is confirmed for a free company —
   * unless `freeUnconfirmed` names it and no email change has confirmed it
   * since.
   */
  private freeAddressConfirmed(userId: string): boolean {
    const listed = this.hooks().freeUnconfirmed;
    const email = this.accountStore.accountProfile(userId)?.email.toLowerCase() ?? null;
    if (listed === undefined || email === null || !listed.some((item) => item.toLowerCase() === email)) return true;
    return this.readAccounts().freeConfirmed[userId] === true;
  }

  /** 403 `OPERATOR_REQUIRED` for a Taska administrator, before anything else of the email change (guard 2.5c). */
  private refuseOperator(userId: string): void {
    if (this.accountStore.accountProfile(userId)?.globalRole === "GLOBAL_ADMIN") throw accountRefusal(403, "OPERATOR_REQUIRED");
  }

  /**
   * The start's re-authentication (TAS-559 guard 2.6, `reauth`; TAS-562 at
   * develop `55021b13`, `checkPassword`): an account with a password — every
   * one but a `passwordUnset` account with none set here — needs
   * `currentPassword`: absent or blank is a 400 `REQUIRED`, longer than 512
   * characters `FORMAT`, not the one set here (if there is one; otherwise any,
   * as sign-in takes any) `MISMATCH`; a provider sign-in does not excuse it.
   * An account with no password needs none — what it sends is ignored — but a
   * session opened by a provider (`SOCIAL`; a company session, its parent's)
   * no more than 300 s ago on the lifecycle clock, else 403
   * `REAUTHENTICATION_REQUIRED`.
   */
  private emailChangeReauthenticate(state: ServerState, accounts: AccountsState, session: StoredSession, currentPassword: unknown): void {
    if (this.hookedPasswordSet(session.userId) !== false) {
      if (typeof currentPassword !== "string" || currentPassword.trim() === "") throw accountViolation("currentPassword", "REQUIRED");
      if (codePoints(currentPassword) > 512) throw accountViolation("currentPassword", "FORMAT");
      const stored = accounts.passwords[session.userId];
      if (stored !== undefined && stored !== digest(currentPassword)) throw accountViolation("currentPassword", "MISMATCH");
      return;
    }
    const opened = session.parentId === undefined ? session : state.sessions.find((item) => item.id === session.parentId);
    const age = opened?.assurance === "SOCIAL" && opened.createdAt !== undefined ? this.lifecycleNow() - opened.createdAt : null;
    if (age === null || age < 0 || age > SOCIAL_REAUTH_MS) throw accountRefusal(403, "REAUTHENTICATION_REQUIRED");
  }

  /**
   * A challenge of `purpose` the account may still confirm (TAS-527's order,
   * TAS-508's purpose): unknown, another account's, another purpose's, used or
   * superseded — 404 `RESOURCE_NOT_FOUND`; out of attempts or past its ten
   * minutes — 422 `CONFIRMATION_EXPIRED`.
   */
  private openChallenge(accounts: AccountsState, challengeId: string, userId: string, purpose: ChallengePurpose) {
    const challenge = accounts.challenges[challengeId];
    if (
      !challenge ||
      challenge.userId !== userId ||
      purposeOf(challenge) !== purpose ||
      (challenge.closedAt !== undefined && !challenge.exhausted)
    ) {
      throw accountRefusal(404, "RESOURCE_NOT_FOUND");
    }
    if (challenge.exhausted || challenge.attempts >= CHALLENGE_ATTEMPTS || challenge.expiresAt <= this.lifecycleNow()) {
      throw accountRefusal(422, "CONFIRMATION_EXPIRED");
    }
    return challenge;
  }

  /** The code: a wrong one is a 400 on `code` (`MISMATCH`, develop `55021b13`), the fifth wrong one closes the challenge 422. */
  private checkCode(challenge: AccountsState["challenges"][string], code: string): void {
    if (challenge.code === digest(code)) return;
    challenge.attempts += 1;
    if (challenge.attempts >= CHALLENGE_ATTEMPTS) {
      challenge.exhausted = true;
      challenge.closedAt = this.now();
      throw accountRefusal(422, "CONFIRMATION_EXPIRED");
    }
    throw accountViolation("code", "MISMATCH");
  }

  /* --------------------------------------------- deleting the account (TAS-508) */

  /*
   * The gateway's three routes at develop `270ac16d` (TAS-461;
   * AccountDeletionStore.java; TAS-559 guard 3.8), each a line of
   * docs/ai/API-DIVERGENCE.md «TAS-559» where the mock stands in:
   *
   * - who blocks: an owner of a company in any lifecycle but `OWNER_CANCELLED`
   *   and `DELETED`, and the only `ACTIVE` `TENANT_ADMIN` of such a company; the
   *   read names both — the owned ones with the ways out of each
   *   (`resolutions`, migration 0021: `deletionResolutions`) — sampled in id
   *   order, and both commands check them again: the owner first, 409
   *   `OWNER_MEMBERSHIP_PROTECTED`, then 409 `LAST_ADMIN`;
   * - the policy is configured unless the `accountDeletionPolicyReady` hook
   *   says not, and a channel can carry a code unless
   *   `accountDeletionChannelsNotReady` names it: the read lists only the
   *   ready channels, none when the policy is not configured, and its
   *   `policyReady` is whether it lists any (develop `13e240d2`, TAS-564 B10)
   *   — where it would have been allowed it is not, `reason`
   *   `POLICY_NOT_CONFIGURED`; both commands are 503 `POLICY_NOT_CONFIGURED`
   *   with `details.outcome` `NOT_APPLIED` when the policy is not configured,
   *   Send code by a channel that is not ready too, and a confirmation of a
   *   code that went by one;
   * - `accountDeletionAllowed: false` is an account whose deletion is under way
   *   — `reason` `ACCOUNT_DELETING` (or the `accountDeletionReason` hook's),
   *   both commands 409 `ACCOUNT_DELETING`;
   * - the channels: `accountDeletionChannels` (default `["EMAIL"]` — the
   *   account's verified address; `TELEGRAM` is the mock's stand-in for a
   *   linked Telegram, `[]` for none). EMAIL's mask is
   *   `a***@domain`; TELEGRAM has none (develop `55021b13`); a channel not
   *   offered is 409 `INVALID_STATE`; a second challenge within 60 s of the
   *   last is 429 `RATE_LIMITED` with `Retry-After: 60`; the same key for
   *   another channel is 409 `IDEMPOTENCY_CONFLICT`;
   * - the code: absent or blank — a 400 on `code`, `REQUIRED`; not eight
   *   digits — `FORMAT`; wrong — `MISMATCH` (the gateway's English words for
   *   each); the fifth wrong and an expired one — 422 `CONFIRMATION_EXPIRED`;
   *   unknown, used, superseded or another purpose's — 404 `RESOURCE_NOT_FOUND`;
   * - the deletion, in order: the key; the body; the policy (503, above); a
   *   refusal kept for this key (the same bearer and request — else 409
   *   `IDEMPOTENCY_CONFLICT`) is answered again; **an operation the challenge
   *   already made** is answered again — its 202 — to the bearer, challenge
   *   and code that made it, with any key, for 24 hours; the same bearer with
   *   another code is 409 `ACCOUNT_DELETING`, another live session of the
   *   account too, and any other bearer 404 (develop `55021b13`,
   *   `operationProof`); only then the session (401 and a `refuseNext` hook),
   *   the blockers, the challenge's channel, the challenge and the code. So a
   *   retry after a lost answer finds its 202 although the deletion revoked
   *   every session — with the bearer it went with;
   * - the 202: `{id, type: "DELETE_ACCOUNT", state: "RUNNING", createdAt,
   *   updatedAt}`, and **at that moment** the account is tombstoned and every
   *   session of it revoked; no later state of the operation is anywhere to be
   *   read;
   * - what the deletion takes (N3, TAS-494): every `ACTIVE` and `SUSPENDED`
   *   membership ends — paused, blocked and disputed companies included (D249)
   *   — freeing its seat, with its company sessions, the invitations the account
   *   sent and its project rows and assignments; the pending invitations
   *   addressed to it are revoked; the address leaves the account, so signing in
   *   with it is an unknown account's refusal and a sign-up may take it again.
   *   Companies, projects, issues and comments stay. The FREE-used mark stays
   *   (retention ES_V1). The name history shows is the mock's, not the
   *   server's (TAS-529).
   */

  /** `GET /account/deletion-prerequisites` — either web session. */
  private async getAccountDeletionPrerequisites(bearer: string): Promise<unknown> {
    const operation = "getAccountDeletionPrerequisites";
    await this.delay(operation);
    const answer = this.read((state) => {
      const session = this.accountSession(state, bearer, operation);
      const { owned, lastAdmin } = this.deletionBlockers(state, session.userId);
      // Only the channels that can carry a code, and none when the policy is not configured; with none, not ready
      // (develop `13e240d2`, `AccountDeletionStore.prerequisites`; TAS-564 B10).
      const channels = this.deletionPolicyReady()
        ? this.deletionChannels(session.userId).filter((item) => this.deletionChannelReady(item.channel))
        : [];
      const policyReady = channels.length > 0;
      const hooks = this.hooks();
      const deleting = hooks.accountDeletionAllowed === false;
      const counted = !deleting;
      const blocked = deleting || owned.length > 0 || lastAdmin.length > 0;
      const reason = deleting
        ? typeof hooks.accountDeletionReason === "string"
          ? hooks.accountDeletionReason
          : "ACCOUNT_DELETING"
        : owned.length > 0
          ? "OWNER_MEMBERSHIP_PROTECTED"
          : lastAdmin.length > 0
            ? "LAST_ADMIN"
            : policyReady
              ? ""
              : "POLICY_NOT_CONFIGURED";
      const ownedSample = counted ? owned.slice(0, DELETION_SAMPLE) : [];
      const adminSample = counted ? lastAdmin.slice(0, DELETION_SAMPLE) : [];
      return {
        allowed: policyReady && !blocked,
        ownedTenantIds: ownedSample.map((tenant) => tenant.id),
        lastAdminTenantIds: adminSample.map((tenant) => tenant.id),
        policyReady,
        ownedTenantCount: String(counted ? owned.length : 0),
        lastAdminTenantCount: String(counted ? lastAdmin.length : 0),
        hasMore: counted && (owned.length > DELETION_SAMPLE || lastAdmin.length > DELETION_SAMPLE),
        reason,
        channels: channels.map(({ channel, maskedDestination }) => (maskedDestination === null ? { channel } : { channel, maskedDestination })),
        ownedTenants: ownedSample.map((tenant) => ({
          id: tenant.id,
          name: tenant.name,
          lifecycle: tenant.lifecycle,
          resolutions: deletionResolutions(tenant.lifecycle),
        })),
        lastAdminTenants: adminSample.map((tenant) => ({ id: tenant.id, name: tenant.name })),
      };
    });
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** `POST /account/deletion-challenges` — either web session. A new challenge supersedes the account's open deletion ones only. */
  private async createAccountDeletionChallenge(bearer: string, body: DeletionChallengeBody, key: string): Promise<unknown> {
    const operation = "createAccountDeletionChallenge";
    await this.delay(operation);
    const answer = this.read((state) => {
      const session = this.accountSession(state, bearer, operation);
      this.requireKey(key);
      // The server's order (`AccountDeletionStore.start`): the policy, the body, the blockers, the channel offered, then ready.
      if (!this.deletionPolicyReady()) throw deletionUnavailable("POLICY_NOT_CONFIGURED");
      const channel = typeof body === "object" && body !== null ? body.channel : undefined;
      if (channel !== "EMAIL" && channel !== "TELEGRAM") throw accountViolation("channel");
      this.refuseDeletion(state, session.userId);
      const selected = this.deletionChannels(session.userId).find((item) => item.channel === channel);
      if (selected === undefined) throw accountRefusal(409, "INVALID_STATE");
      if (!this.deletionChannelReady(channel)) throw deletionUnavailable("POLICY_NOT_CONFIGURED");
      return this.accountsWrite((accounts) => {
        const receipt = this.accountReceipt(accounts, operation, session.userId, key, { channel });
        if (receipt.replay !== undefined) return receipt.replay;
        const at = this.lifecycleNow();
        const recent = Object.values(accounts.challenges).some(
          (challenge) =>
            challenge.userId === session.userId &&
            purposeOf(challenge) === "DELETE_ACCOUNT" &&
            challenge.sentAt !== undefined &&
            at < challenge.sentAt + RESEND_WAIT_MS,
        );
        if (recent) throw accountRefusal(429, "RATE_LIMITED", RESEND_WAIT_MS / 1000);
        for (const challenge of Object.values(accounts.challenges)) {
          if (challenge.userId === session.userId && purposeOf(challenge) === "DELETE_ACCOUNT") challenge.closedAt ??= this.now();
        }
        const challengeId = uuid();
        const code = confirmationCode();
        const expiresAt = at + CHALLENGE_TTL_MS;
        accounts.challenges[challengeId] = {
          userId: session.userId,
          purpose: "DELETE_ACCOUNT",
          code: digest(code),
          expiresAt,
          attempts: 0,
          sentAt: at,
          channel,
        };
        this.deliver({ to: selected.to, kind: "ACCOUNT_DELETION_CODE", code, challengeId, ...(channel === "TELEGRAM" ? { channel } : {}) });
        return receipt.keep({
          challengeId,
          purpose: "DELETE_ACCOUNT",
          expiresAt: new Date(expiresAt).toISOString(),
          delivery: channel,
          // No mask for TELEGRAM (develop `55021b13`, `AccountDeletionController`).
          ...(selected.maskedDestination === null ? {} : { maskedDestination: selected.maskedDestination }),
        });
      });
    });
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** `POST /account/deletion` — either web session. The 202 tombstones the account and revokes every session of it. */
  private async deleteAccount(bearer: string, body: DeleteAccountBody, key: string): Promise<unknown> {
    const operation = "deleteAccount";
    await this.delay(operation);
    const answer = this.write((state) => {
      if (!bearer) throw accountRefusal(401, "AUTHENTICATION_REQUIRED");
      this.requireKey(key);
      // The gateway's order (AccountDeletionController): `confirmed`, the code's form, then the challenge — one field each.
      if (body.confirmed !== true) throw accountViolation("confirmed");
      if (typeof body.code !== "string" || body.code.trim() === "") throw accountViolation("code", "REQUIRED");
      if (!/^[0-9]{8}$/.test(body.code)) throw accountViolation("code", "FORMAT");
      if (typeof body.challengeId !== "string" || !UUID_PATTERN.test(body.challengeId)) throw accountViolation("challengeId");
      const credential = digest(bearer);
      const request = digest(`${body.challengeId}\n${body.code}`);
      return this.accountsWrite((accounts) => {
        const made = accounts.deletionOperations[body.challengeId];
        // Not configured: nothing is done — unless this bearer already made the deletion, whose outcome the server can't say then.
        if (!this.deletionPolicyReady()) {
          throw deletionUnavailable(made !== undefined && made.credential === credential ? "DEPENDENCY_UNAVAILABLE" : "POLICY_NOT_CONFIGURED");
        }
        // A refusal this key was answered with, for the same bearer and request (guard 3.8d).
        const attempt = accounts.deletionAttempts[key];
        if (attempt !== undefined) {
          if (attempt.credential !== credential || attempt.request !== request) throw accountRefusal(409, "IDEMPOTENCY_CONFLICT");
          throw storedRefusal(attempt.refusal);
        }
        // The operation this challenge already made: its 202 again, to the bearer, challenge and code that made it — before the session.
        if (made !== undefined) {
          if (made.credential !== credential) {
            // Another bearer (`operationProof`): a live session of the same account is the deletion under way; any other, unknown.
            const owner = accounts.challenges[body.challengeId]?.userId;
            const access = state.access[bearer];
            const other = access === undefined || access.expiresAt <= this.now() ? undefined : state.sessions.find((item) => item.id === access.sessionId);
            const same = other !== undefined && owner !== undefined && other.userId === owner && this.alive(state, other);
            throw same ? accountRefusal(409, "ACCOUNT_DELETING") : accountRefusal(404, "RESOURCE_NOT_FOUND");
          }
          // The same bearer with another code: the deletion is under way.
          if (made.request !== request) throw accountRefusal(409, "ACCOUNT_DELETING");
          const bound = accounts.deletionKeys[key];
          if (bound !== undefined && bound.operationId !== made.operationId) throw accountRefusal(409, "IDEMPOTENCY_CONFLICT");
          accounts.deletionKeys[key] = { operationId: made.operationId, at: this.now() };
          return made.answer;
        }
        const session = this.accountSession(state, bearer, operation);
        if (accounts.deletionKeys[key] !== undefined) throw accountRefusal(409, "IDEMPOTENCY_CONFLICT");
        this.refuseDeletion(state, session.userId);
        // The challenge's channel can no longer carry a code (`confirmationPolicy`): nothing done.
        const pending = accounts.challenges[body.challengeId];
        if (pending !== undefined && pending.userId === session.userId && pending.channel !== undefined && !this.deletionChannelReady(pending.channel)) {
          throw deletionUnavailable("POLICY_NOT_CONFIGURED");
        }
        try {
          const challenge = this.openChallenge(accounts, body.challengeId, session.userId, "DELETE_ACCOUNT");
          this.checkCode(challenge, body.code);
        } catch (error) {
          // A dead or wrong code is kept for this key (`recordFailure`); an unknown challenge is not.
          if (error instanceof MockProblemError && error.status !== 404) {
            accounts.deletionAttempts[key] = { credential, request, refusal: toStoredRefusal(error), at: this.now() };
          }
          throw error;
        }
        const challenge = accounts.challenges[body.challengeId];
        challenge.closedAt = this.now();
        this.tombstone(state, accounts, session.userId);
        const at = new Date(this.lifecycleNow()).toISOString();
        const operationId = uuid();
        const reply = { id: operationId, type: DELETE_ACCOUNT_OPERATION_TYPE, state: "RUNNING", createdAt: at, updatedAt: at };
        accounts.deletionOperations[body.challengeId] = { operationId, credential, request, answer: reply, at: this.now() };
        accounts.deletionKeys[key] = { operationId, at: this.now() };
        return reply;
      });
    });
    if (this.takeLostAnswer(operation)) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * The companies that stop a deletion, in id order (the server's sample
   * order): owned — in any lifecycle but `OWNER_CANCELLED` and `DELETED` — and
   * those where the account is the only active admin.
   */
  private deletionBlockers(state: ServerState, userId: string): { owned: StoredTenant[]; lastAdmin: StoredTenant[] } {
    const ordered = [...state.tenants]
      .filter((tenant) => tenant.lifecycle !== "DELETED" && tenant.lifecycle !== "OWNER_CANCELLED")
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const owned = ordered.filter((tenant) => tenant.ownerId === userId);
    const lastAdmin = ordered.filter((tenant) => {
      const membership = state.memberships.find((item) => item.tenantId === tenant.id && item.userId === userId);
      return (
        membership?.role === "TENANT_ADMIN" &&
        this.membershipState(state, tenant.id, userId) === "ACTIVE" &&
        this.otherActiveAdmins(state, tenant.id, userId) === 0
      );
    });
    return { owned, lastAdmin };
  }

  /**
   * Both commands' re-check (`allowed`): an account whose deletion is under
   * way — 409 `ACCOUNT_DELETING` since develop `55021b13` — then an owner,
   * then the last active admin.
   */
  private refuseDeletion(state: ServerState, userId: string): void {
    const { owned, lastAdmin } = this.deletionBlockers(state, userId);
    const hooks = this.hooks();
    if (hooks.accountDeletionAllowed === false) {
      // `AccountDeletionStore.allowed`: a deletion under way is its own 409; any other reason the read gives, INVALID_STATE.
      const reason = typeof hooks.accountDeletionReason === "string" ? hooks.accountDeletionReason : "ACCOUNT_DELETING";
      throw accountRefusal(409, reason === "ACCOUNT_DELETING" ? "ACCOUNT_DELETING" : "INVALID_STATE");
    }
    if (owned.length > 0) throw accountRefusal(409, "OWNER_MEMBERSHIP_PROTECTED");
    if (lastAdmin.length > 0) throw accountRefusal(409, "LAST_ADMIN");
  }

  /**
   * The channels a deletion code can go to (`accountDeletionChannels`,
   * default EMAIL only), EMAIL first: where the mail lands in the stand-in
   * inbox, and the mask the server answers with — none for TELEGRAM (develop
   * `55021b13`).
   */
  private deletionChannels(userId: string): Array<{ channel: "EMAIL" | "TELEGRAM"; maskedDestination: string | null; to: string }> {
    const hooked = this.hooks().accountDeletionChannels;
    const names = Array.isArray(hooked) ? hooked : ["EMAIL"];
    const email = this.accountStore.accountProfile(userId)?.email ?? "";
    return (["EMAIL", "TELEGRAM"] as const)
      .filter((channel) => names.includes(channel))
      .map((channel) => ({ channel, maskedDestination: channel === "EMAIL" ? accountMask(email) : null, to: email }));
  }

  /** The deletion policy is configured (`accountDeletionPolicyReady`, default yes). */
  private deletionPolicyReady(): boolean {
    return this.hooks().accountDeletionPolicyReady !== false;
  }

  /** A channel can carry a deletion code (`accountDeletionChannelsNotReady`, default every one can). */
  private deletionChannelReady(channel: string): boolean {
    const hooked = this.hooks().accountDeletionChannelsNotReady;
    return !(Array.isArray(hooked) && hooked.includes(channel));
  }

  /**
   * The account deleted (N3): every session revoked; every `ACTIVE` and
   * `SUSPENDED` membership ended as a removal ends one (`removeMembership`);
   * the pending invitations it sent anywhere, and those addressed to it,
   * revoked; its own record — the TAS-527 password and address, its links and
   * challenges — closed; and the tombstone, in this page's stores now and in
   * every other's on its next operation.
   */
  private tombstone(state: ServerState, accounts: AccountsState, userId: string): void {
    const now = this.now();
    const email = this.accountStore.accountProfile(userId)?.email ?? null;
    for (const session of state.sessions) if (session.userId === userId) session.revokedAt ??= now;
    for (const membership of state.memberships) {
      if (membership.userId !== userId || (membership.state !== "ACTIVE" && membership.state !== "SUSPENDED")) continue;
      const tenant = state.tenants.find((item) => item.id === membership.tenantId);
      if (tenant) this.removeMembership(state, tenant, membership);
    }
    for (const invitation of state.invitations) {
      if (invitation.state !== "PENDING") continue;
      if (invitation.createdBy !== userId && !sameInvitationEmail(invitation.email, email)) continue;
      invitation.state = "REVOKED";
      invitation.version += 1;
      const tenant = state.tenants.find((item) => item.id === invitation.tenantId);
      if (tenant) tenant.quotaVersion += 1;
    }
    for (const link of Object.values(accounts.recoveries)) if (link.userId === userId) link.usedAt ??= now;
    for (const challenge of Object.values(accounts.challenges)) if (challenge.userId === userId) challenge.closedAt ??= now;
    delete accounts.passwords[userId];
    delete accounts.emails[userId];
    accounts.deleted[userId] = now;
    this.applyTombstone(userId);
  }

  /** The bearer of an account command: either web session, alive; then a `refuseNext` hook. */
  private accountSession(state: ServerState, bearer: string, operation: string): StoredSession {
    if (!bearer) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
    // `PUT /account/password` is outside `RestErrorContract.COMPANY_PATHS` at `13e240d2`; the others are inside.
    const session = this.sessionOf(state, bearer, operation === "changeAccountPassword" ? "legacy" : "problem");
    const refusal = this.takeRefusal(operation);
    if (refusal) throw refusal;
    return session;
  }

  /** `Idempotency-Key` is required on all five (the blueprint's parameter). */
  private requireKey(key: string): void {
    if (typeof key !== "string" || key.trim() === "") throw problem(400, "VALIDATION_FAILED", "Idempotency-Key is required");
  }

  /**
   * The new password's bounds: 8 to 128 characters since develop `51aeb232`
   * (`validation.password`, TAS-556; it was 12). The classes the gateway asks
   * for by default — an uppercase letter, a digit, a symbol — and its 72-byte
   * cap are not checked here.
   */
  private checkNewPassword(value: unknown, violations: FieldViolation[]): void {
    const length = typeof value === "string" ? codePoints(value) : 0;
    if (length < 8 || length > 128) {
      violations.push({ field: "newPassword", code: "INVALID", message: "The new password must be 8 to 128 characters." });
    }
  }

  /**
   * The current password: its bounds, then — for an account TAS-527 has set
   * one on — the password itself. An account without one takes any, as sign-in
   * does here. `required`: absent is a violation (the password change always;
   * the email change only for an account with a password set).
   */
  private checkCurrentPassword(
    accounts: AccountsState,
    userId: string,
    value: unknown,
    violations: FieldViolation[],
    required: boolean,
  ): void {
    const stored = accounts.passwords[userId];
    if (value === undefined && !required && stored === undefined) return;
    const length = typeof value === "string" ? codePoints(value) : 0;
    if (length < 1 || length > 128) {
      violations.push({ field: "currentPassword", code: "INVALID", message: "The current password must be 1 to 128 characters." });
      return;
    }
    if (stored !== undefined && stored !== digest(value as string)) {
      violations.push({ field: "currentPassword", code: "MISMATCH", message: "The current password is not correct." });
    }
  }

  /**
   * A receipt of one of the account routes: the same key with the same body
   * (its digest) is the answer it had, with another body 409. `keep` stores a
   * success. `command` runs the command phase of the email change (TAS-559
   * guard 2.5e) and keeps whatever it answers — a refusal too, which the same
   * key then answers again without running anything; elsewhere a refusal is
   * never kept.
   */
  private accountReceipt(
    accounts: AccountsState,
    operation: string,
    actor: string,
    key: string,
    body: unknown,
  ): { replay: unknown; keep: <T>(answer: T) => T; command: <T>(run: () => T) => T } {
    const id = `${operation}:${actor}:${key}`;
    const hash = digest(JSON.stringify(body));
    const kept = accounts.receipts[id];
    if (kept !== undefined && kept.hash !== hash) {
      throw EMAIL_CHANGE_OPERATIONS.has(operation)
        ? accountRefusal(409, "IDEMPOTENCY_CONFLICT")
        : problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
    }
    if (kept?.refusal !== undefined) throw storedRefusal(kept.refusal);
    const keep = <T,>(answer: T): T => {
      accounts.receipts[id] = { hash, answer: answer ?? null, at: this.now() };
      return answer;
    };
    return {
      replay: kept === undefined ? undefined : (kept.answer ?? null),
      keep,
      command: (run) => {
        try {
          return keep(run());
        } catch (error) {
          if (error instanceof MockProblemError) accounts.receipts[id] = { hash, answer: null, refusal: toStoredRefusal(error), at: this.now() };
          throw error;
        }
      },
    };
  }

  /** Where the app is served from, for the recovery link: the page's origin and Vite's base. */
  private appRoot(): string {
    const origin = typeof window !== "undefined" && window.location?.origin ? window.location.origin : "http://localhost";
    const base = import.meta.env.BASE_URL || "/";
    return `${origin}${base.endsWith("/") ? base : `${base}/`}`;
  }

  /** One mail into the stand-in inbox (`MOCK_MAILBOX_KEY`). */
  private deliver(entry: Omit<MockMailboxEntry, "at">): void {
    let box: MockMailboxEntry[] = [];
    try {
      const parsed: unknown = JSON.parse(this.storage.getItem(MOCK_MAILBOX_KEY) ?? "[]");
      if (Array.isArray(parsed)) box = parsed as MockMailboxEntry[];
    } catch {
      box = [];
    }
    box.push({ ...entry, at: new Date(this.now()).toISOString() });
    try {
      this.storage.setItem(MOCK_MAILBOX_KEY, JSON.stringify(box.slice(-MAILBOX_LIMIT)));
    } catch {
      // A storage that refuses: the mail is lost, as mail sometimes is.
    }
  }

  private readAccounts(): AccountsState {
    try {
      const raw = this.storage.getItem(MOCK_ACCOUNTS_KEY);
      const parsed: unknown = raw === null ? null : JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null && (parsed as AccountsState).v === 1) {
        const state = parsed as Partial<AccountsState>;
        return {
          v: 1,
          passwords: state.passwords ?? {},
          emails: state.emails ?? {},
          freeConfirmed: state.freeConfirmed ?? {},
          recoveries: state.recoveries ?? {},
          challenges: state.challenges ?? {},
          receipts: state.receipts ?? {},
          deleted: state.deleted ?? {},
          deletionAttempts: state.deletionAttempts ?? {},
          deletionOperations: state.deletionOperations ?? {},
          deletionKeys: state.deletionKeys ?? {},
          adminChallenges: state.adminChallenges ?? {},
          adminMfaKeys: state.adminMfaKeys ?? {},
        };
      }
    } catch {
      // falls through to an empty record
    }
    return {
      v: 1,
      passwords: {},
      emails: {},
      freeConfirmed: {},
      recoveries: {},
      challenges: {},
      receipts: {},
      deleted: {},
      deletionAttempts: {},
      deletionOperations: {},
      deletionKeys: {},
      adminChallenges: {},
      adminMfaKeys: {},
    };
  }

  /** Read, change, write back — also when `run` throws, as `write` does: a wrong code still counts. */
  private accountsWrite<T>(run: (accounts: AccountsState) => T): T {
    const accounts = this.readAccounts();
    try {
      return run(accounts);
    } finally {
      const now = this.now();
      for (const [id, receipt] of Object.entries(accounts.receipts)) if (receipt.at < now - DAY) delete accounts.receipts[id];
      for (const store of [accounts.deletionAttempts, accounts.deletionOperations, accounts.deletionKeys]) {
        for (const [id, entry] of Object.entries(store)) if (entry.at < now - DAY) delete store[id];
      }
      for (const [id, link] of Object.entries(accounts.recoveries)) if (link.expiresAt < this.lifecycleNow() - DAY) delete accounts.recoveries[id];
      for (const [id, challenge] of Object.entries(accounts.challenges)) {
        if (challenge.expiresAt < this.lifecycleNow() - DAY) delete accounts.challenges[id];
      }
      for (const [id, challenge] of Object.entries(accounts.adminChallenges)) {
        if (challenge.expiresAt < this.lifecycleNow() - DAY) delete accounts.adminChallenges[id];
      }
      for (const [id, entry] of Object.entries(accounts.adminMfaKeys)) if (entry.at < now - DAY) delete accounts.adminMfaKeys[id];
      try {
        this.storage.setItem(MOCK_ACCOUNTS_KEY, JSON.stringify(accounts));
      } catch {
        // A storage that refuses keeps nothing.
      }
    }
  }

  /** A confirmed address, into the account's store and every company store this page has built. */
  private applyEmail(userId: string, email: string): void {
    this.accountStore.overrideAccountEmail(userId, email);
    for (const store of this.stores.values()) store.overrideAccountEmail(userId, email);
  }

  /** A deleted account, out of the account's store and every company store this page has built (TAS-508). */
  private applyTombstone(userId: string): void {
    this.accountStore.tombstoneAccount(userId);
    for (const store of this.stores.values()) store.tombstoneAccount(userId);
  }

  /**
   * Every confirmed address and (TAS-508) every deleted account, from the
   * shared record — another tab's change is read here on this tab's next
   * operation.
   */
  private syncAccounts(): void {
    const accounts = this.readAccounts();
    for (const [userId, email] of Object.entries(accounts.emails)) this.applyEmail(userId, email);
    for (const userId of Object.keys(accounts.deleted)) this.applyTombstone(userId);
  }

  /* ------------------------------------------- the company's work export (TAS-505) */

  /*
   * api-contract-guard ruling 9, the order of checks for all three: (1) a
   * bearer and its session (401), (2) a company session — WEB_GLOBAL is 400
   * `TENANT_REQUIRED`, (3) a `refuseNext` hook, (4) the path's ids UUIDs
   * (400), (5) the session's own company (403 `TENANT_MISMATCH`), (6) the
   * company there (404 `TENANT_NOT_FOUND`), (7) not being set up and not
   * closed (409 `INVALID_STATE` — an answer the blueprint does not list for
   * the read and the download, recorded), (8) the caller ACTIVE (403
   * `MEMBERSHIP_INACTIVE`). Every ACTIVE member may export (D169, the access
   * matrix — not the create's `x-policy`, ask A150).
   */

  /**
   * `POST /tenants/{t}/exports`: after (1)–(8), the content gate, the key's
   * durable receipt (a key that is not a canonical UUID is 400; the same body
   * replays the export as it now is, another body is 409
   * `IDEMPOTENCY_CONFLICT`), then the platform's flag — after the receipt, so
   * an export accepted before the flag went off still answers (D101) — then
   * the body (400 with violations). A TENANT_ADMIN's export is the company's,
   * anyone else's their own projects (D168/D169). QUEUED at first, on the
   * lifecycle clock. No 422 and no limit on running exports, unless
   * `refuseNext` says so.
   */
  private async createTenantExport(bearer: string | null, tenantId: string, input: { includeAttachments: unknown }, key: string): Promise<unknown> {
    await this.delay("createTenantExport");
    const answer = this.write((state) => {
      const { session, tenant, actor } = this.authorizeExport(state, bearer, tenantId, "createTenantExport", null);
      this.exportContentGate(tenant);
      if (!CANONICAL_KEY.test(key)) throw problem(400, "VALIDATION_FAILED", "Idempotency-Key must be a canonical UUID");
      const receiptKey = `${session.userId}:${tenantId}:${key}`;
      const hash = JSON.stringify({ includeAttachments: input.includeAttachments, format: EXPORT_FORMAT });
      const receipt = state.exportReceipts[receiptKey];
      if (receipt) {
        if (receipt.hash !== hash) throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
        const replayed = state.exports.find((item) => item.id === receipt.exportId);
        if (!replayed) throw problem(404, "RESOURCE_NOT_FOUND", "Export not found");
        return this.wireExport(replayed);
      }
      if (!this.exportEnabled()) throw new MockProblemError(403, "CAPABILITY_DISABLED", "Exports are not available", [], null, [], { disabledFlags: "EXPORT" });
      if (typeof input.includeAttachments !== "boolean") {
        throw invalid("Invalid request", [{ field: "includeAttachments", code: "INVALID", message: "includeAttachments must be a boolean" }]);
      }
      const item: StoredExport = {
        id: uuid(),
        tenantId,
        actorId: session.userId,
        scope: actor.role === "TENANT_ADMIN" ? "COMPANY" : "PERMITTED_PROJECTS",
        includeAttachments: input.includeAttachments,
        createdAt: new Date(this.lifecycleNow()).toISOString(),
      };
      state.exports.push(item);
      state.exportReceipts[receiptKey] = { hash, exportId: item.id };
      // A zero step makes it READY in the same answer.
      this.evaluate(state);
      return this.wireExport(item);
    });
    // Committed, and the answer never arrives: the same key replays it.
    if (this.takeLostAnswer("createTenantExport")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /** `GET /tenants/{t}/exports/{e}`: after (1)–(8), the caller's own export (another's is 404), the content gate, the access. */
  private async getTenantExport(bearer: string | null, tenantId: string, exportId: string): Promise<unknown> {
    await this.delay("getTenantExport");
    const answer = this.read((state) => this.wireExport(this.readableExport(state, bearer, tenantId, exportId, "getTenantExport")));
    if (this.takeLostAnswer("getTenantExport")) throw new TypeError("Failed to fetch");
    return answer;
  }

  /**
   * `GET /tenants/{t}/exports/{e}/content`: the read's checks, then READY and
   * before `expiresAt` — otherwise 404 `RESOURCE_NOT_FOUND` (the blueprint
   * names no code for an expired or unfinished archive, ask A153). The
   * archive as `application/zip`; `delayMs` is spent sending it, and the
   * caller's signal stops it.
   */
  private async downloadTenantExport(
    bearer: string | null,
    tenantId: string,
    exportId: string,
    signal: AbortSignal,
    onProgress?: (received: number) => void,
  ): Promise<Blob> {
    await this.pause(this.latencyMs, signal);
    const bytes = this.read((state) => {
      const item = this.readableExport(state, bearer, tenantId, exportId, "downloadTenantExport");
      if (this.exportState(item) !== "READY") throw problem(404, "RESOURCE_NOT_FOUND", "Export content not found");
      return exportArchive(item);
    });
    const extra = this.hooks().delayMs?.downloadTenantExport;
    const sending = typeof extra === "number" && extra > 0 ? extra : 0;
    if (sending > 0) {
      await this.pause(sending / 2, signal);
      onProgress?.(Math.floor(bytes.length / 2));
      await this.pause(sending / 2, signal);
    }
    // The body cut off half-way: no status, as a dropped connection has none.
    if (this.takeLostAnswer("downloadTenantExport")) throw new TypeError("network error");
    onProgress?.(bytes.length);
    return new Blob([bytes], { type: "application/zip" });
  }

  /** Checks (1)–(8) for the three export routes — see the block comment above. */
  private authorizeExport(
    state: ServerState,
    bearer: string | null,
    tenantId: string,
    operation: string,
    exportId: string | null,
  ): { session: StoredSession; tenant: StoredTenant; actor: StoredMembership } {
    if (!bearer) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
    const session = this.sessionOf(state, bearer);
    if (session.kind === "WEB_GLOBAL") throw problem(400, "TENANT_REQUIRED", "A company session is required");
    const refusal = this.takeRefusal(operation);
    if (refusal) throw refusal;
    if (!UUID_PATTERN.test(tenantId)) throw problem(400, "VALIDATION_FAILED", "tenantId must be a UUID");
    if (exportId !== null && !UUID_PATTERN.test(exportId)) throw problem(400, "VALIDATION_FAILED", "exportId must be a UUID");
    if (session.tenantId !== tenantId) throw problem(403, "TENANT_MISMATCH", "The session is for another tenant");
    const tenant = state.tenants.find((item) => item.id === tenantId);
    if (!tenant || tenant.lifecycle === "DELETED") throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
    if (tenant.lifecycle === "PROVISIONING" || CLOSED_LIFECYCLES.has(tenant.lifecycle)) {
      throw problem(409, "INVALID_STATE", "The tenant is not active");
    }
    const actor = state.memberships.find((item) => item.tenantId === tenantId && item.userId === session.userId);
    if (!actor || this.membershipState(state, tenantId, session.userId) !== "ACTIVE") {
      throw problem(403, "MEMBERSHIP_INACTIVE", "Membership is not active");
    }
    return { session, tenant, actor };
  }

  /**
   * The export's lifecycle rule (CONTENT_READ, access-matrix.json): before
   * the first payment never; under a pause or a block only while the global
   * read flag allows project reading (D174). Refused 403
   * `CAPABILITY_DISABLED` — the mock's content code since TAS-500; develop's
   * evaluator sends `READ_ONLY` (A2c) — with only the restrictions that deny
   * it, never the financial ones: a read refused `CAPABILITY_DISABLED` with
   * any other reason would close the company in the session layer.
   */
  private exportContentGate(tenant: StoredTenant): void {
    if (tenant.restrictions.includes("PENDING_FIRST_PAYMENT")) {
      throw problem(403, "CAPABILITY_DISABLED", "The tenant's content is not available", ["PENDING_FIRST_PAYMENT"]);
    }
    if (closesContent(tenant.restrictions) && !this.contentReadUnderRestriction()) {
      const denying = tenant.restrictions.filter((code) => code === "OWNER_PAUSE" || code === "PLATFORM_BLOCK");
      throw problem(403, "CAPABILITY_DISABLED", "The tenant's content is not available", orderedRestrictions(denying));
    }
  }

  /**
   * The read's and the download's checks after (1)–(8): the caller's own
   * export of this company — anybody else's is the same 404 as none — then
   * the content gate, then the access (D169, ruling 9): a company-wide export
   * of somebody who is no longer a TENANT_ADMIN, or one `exportAccessLost`
   * names, is 403 `SCOPE_DENIED` (ask A154).
   */
  private readableExport(state: ServerState, bearer: string | null, tenantId: string, exportId: string, operation: string): StoredExport {
    const { session, tenant, actor } = this.authorizeExport(state, bearer, tenantId, operation, exportId);
    const item = state.exports.find((entry) => entry.id === exportId && entry.tenantId === tenantId && entry.actorId === session.userId);
    if (!item) throw problem(404, "RESOURCE_NOT_FOUND", "Export not found");
    this.exportContentGate(tenant);
    const lost = this.hooks().exportAccessLost;
    if ((item.scope === "COMPANY" && actor.role !== "TENANT_ADMIN") || (Array.isArray(lost) && lost.includes(item.id))) {
      throw problem(403, "SCOPE_DENIED", "The export holds data the caller can no longer read");
    }
    return item;
  }

  /** An export's state now: by the lifecycle clock until its outcome is fixed, then the outcome — READY until `expiresAt`, EXPIRED from it. */
  private exportState(item: StoredExport): string {
    if (item.outcome === "FAILED") return "FAILED";
    if (item.outcome === "READY") return item.expiresAt !== undefined && Date.parse(item.expiresAt) > this.lifecycleNow() ? "READY" : "EXPIRED";
    return this.lifecycleNow() - Date.parse(item.createdAt) < this.exportStepMs() ? "QUEUED" : "RUNNING";
  }

  /**
   * `Export` as the blueprint has it: `expiresAt` once READY (EXPIRED keeps
   * it), `sizeBytes` and `downloadPath` only while READY; an optional field
   * absent, never `null`. Nothing about the scope or the attachments.
   */
  private wireExport(item: StoredExport): unknown {
    const exportState = this.exportState(item);
    const ready = exportState === "READY";
    return {
      id: item.id,
      tenantId: item.tenantId,
      state: exportState,
      createdAt: item.createdAt,
      ...(item.expiresAt !== undefined && (ready || exportState === "EXPIRED") ? { expiresAt: item.expiresAt } : {}),
      ...(ready && item.sizeBytes !== undefined ? { sizeBytes: item.sizeBytes } : {}),
      ...(ready ? { downloadPath: `/api/v1/tenants/${item.tenantId}/exports/${item.id}/content` } : {}),
    };
  }

  private exportStepMs(): number {
    const step = this.hooks().exportStepMs;
    return typeof step === "number" && Number.isFinite(step) && step >= 0 ? step : DEFAULT_EXPORT_STEP_MS;
  }

  private exportTtlMs(): number {
    const ttl = this.hooks().exportTtlMs;
    return typeof ttl === "number" && Number.isFinite(ttl) && ttl > 0 ? ttl : DEFAULT_EXPORT_TTL_MS;
  }

  /** `ms` of waiting that `signal` cuts short with an `AbortError`, as an aborted `fetch` rejects. */
  private pause(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new DOMException("The download was aborted.", "AbortError"));
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException("The download was aborted.", "AbortError"));
      };
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  /* ---------------------------------------------------------- the checks */

  /** The company-session commands and the list: WEB_GLOBAL only (backend PR #288's scopes; the blueprint says any web session, ask A2). */
  private authorizeCommand(state: ServerState, bearer: string): { userId: string; sessionId: string } {
    const session = this.sessionOf(state, bearer);
    if (session.kind !== "WEB_GLOBAL") throw problem(403, "SCOPE_DENIED", "An account session is required");
    return { userId: session.userId, sessionId: session.id };
  }

  /**
   * A data call's bearer. A company route with WEB_GLOBAL is 400
   * `TENANT_REQUIRED`; a WEB_TENANT whose membership is not active is 403
   * `MEMBERSHIP_INACTIVE`, of a deleted company 404 `TENANT_NOT_FOUND`; a
   * company still PROVISIONING answers its content routes 409 `INVALID_STATE`;
   * a write in a company with any restriction is 403 `READ_ONLY` with them as
   * `reasons`; a read of one awaiting its first payment is 403
   * `CAPABILITY_DISABLED` with them.
   */
  private authorize(
    state: ServerState,
    bearer: string | null,
    kind: MockRouteKind,
    operation = "",
  ): { userId: string; tenantId: string | null; administrative?: boolean } {
    if (!bearer) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
    // The data and account routes `serve` answers are all outside the companies paths: the legacy envelope.
    const session = this.sessionOf(state, bearer, "legacy");
    if (session.kind === "WEB_GLOBAL") {
      if (kind !== "account") throw problem(400, "TENANT_REQUIRED", "A company session is required");
      return { userId: session.userId, tenantId: null };
    }
    const tenantId = session.tenantId ?? "";
    const tenant = state.tenants.find((item) => item.id === tenantId);
    if (!tenant || tenant.lifecycle === "DELETED") throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
    if ((!session.administrative || kind === "tenant-self") && this.membershipState(state, tenantId, session.userId) !== "ACTIVE") {
      throw problem(403, "MEMBERSHIP_INACTIVE", "Membership is not active");
    }
    if (tenant.lifecycle === "DELETING" && kind !== "account") {
      throw new MockProblemError(403, "PERMISSION_DENIED", "INVALID_STATE", [], null, [], { code: "INVALID_STATE" });
    }
    if (session.administrative) return { userId: session.userId, tenantId: kind === "account" ? null : tenantId, administrative: true };
    // A company still being set up has no content to serve (the blueprint is
    // silent; this mock's answer, ask A14).
    if ((kind === "tenant-read" || kind === "tenant-write") && tenant.lifecycle === "PROVISIONING") {
      throw problem(409, "INVALID_STATE", "The company is still being set up");
    }
    if (kind === "tenant-write" && tenant.restrictions.length > 0) {
      throw this.contentWriteRefusal(state, tenant, operation);
    }
    // Before its first payment, never — whatever the global flag (TAS-501, B5:
    // the blueprint's CONTENT_READ denies PENDING_FIRST_PAYMENT outright).
    if (kind === "tenant-read" && tenant.restrictions.includes("PENDING_FIRST_PAYMENT")) {
      throw problem(403, "CAPABILITY_DISABLED", "Project content is not available", tenant.restrictions);
    }
    // Only a pause or a block closes content with the flag off (contracts §5,
    // D82); a dispute, an ended period or a quota leaves it readable
    // (api-contract-guard §4). The reasons are every current restriction.
    if (kind === "tenant-read" && closesContent(tenant.restrictions) && !this.contentReadUnderRestriction()) {
      throw problem(403, "CAPABILITY_DISABLED", "Project content is not available", orderedRestrictions(tenant.restrictions));
    }
    return { userId: session.userId, tenantId };
  }

  /**
   * A write to the company's content refused under a restriction — the
   * **first** restriction only, in §4.39's order
   * (`TenantDecisionFacts.requireAllowed` takes `getRestrictions(0)`), as
   * `details.reason` and the one entry of `reasons`, as `GatewayErrorHandler`
   * fills it:
   *
   * - an issue create: a `Problem` since develop `55021b13`
   *   (`RestErrorContract.isIssueCreationQuota`, TAS-562 BLK-8) — 403
   *   `READ_ONLY` with `details` `{code: READ_ONLY, reason}`, and, while the
   *   company is only over its quota and one of its projects' lifetime
   *   counters is past a finite `TASK_LIFETIME`, `quotaKind`, `quotaLimit` and
   *   `quotaUsed` beside them (issue-service `LifetimeTaskQuota`);
   * - every other: the gateway's **legacy envelope** — the old data routes are
   *   outside `RestErrorContract.COMPANY_PATHS` (develop `51aeb232`, TAS-556
   *   B3) — 403 `PERMISSION_DENIED` "READ_ONLY" with `details`
   *   `{code: READ_ONLY, reason}`.
   *
   * The company routes keep their `Problem`s with every restriction.
   */
  private contentWriteRefusal(state: ServerState, tenant: StoredTenant, operation: string): MockProblemError {
    const restrictions = orderedRestrictions(tenant.restrictions);
    const first = restrictions[0];
    if (operation === "createIssue") {
      const details: Record<string, string> = first === undefined ? { code: "READ_ONLY" } : { code: "READ_ONLY", reason: first };
      if (restrictions.length === 1 && first === "OVER_QUOTA") {
        const limit = this.planLimitOf(tenant.subscription.planVersionId, "TASK_LIFETIME");
        const used = Object.values(state.taskLifetime)
          .filter((entry) => entry.tenantId === tenant.id)
          .reduce((max, entry) => (entry.count > max ? entry.count : max), 0);
        if (limit !== null && BigInt(used) > BigInt(limit)) {
          Object.assign(details, { quotaKind: "TASK_LIFETIME", quotaLimit: String(limit), quotaUsed: String(used) });
        }
      }
      // The issue service's words stay the message, as before the Problem (`LifetimeTaskQuota`).
      const title = details.quotaKind === undefined ? "READ_ONLY" : "TENANT_READ_ONLY_OVER_QUOTA";
      return new MockProblemError(403, "READ_ONLY", title, first === undefined ? [] : [first], null, [], details);
    }
    return new MockProblemError(
      403,
      "PERMISSION_DENIED",
      "READ_ONLY",
      first === undefined ? [] : [first],
      null,
      [],
      first === undefined ? { code: "READ_ONLY" } : { code: "READ_ONLY", reason: first },
    );
  }

  /**
   * The route kind "tenant-control" (TAS-501): `getTenant`,
   * `getTenantOperation`, `cancelTenantCreation`. A company session of exactly
   * the path's company (anything else — another company's, the account's — is
   * 403 `TENANT_MISMATCH`), an `ACTIVE` membership, and **not** stopped by a
   * restriction: a company awaiting its first payment is read and cancelled
   * with its own session (api-contract-guard §4).
   */
  private authorizeControl(
    state: ServerState,
    bearer: string | null,
    tenantId: string,
    operation: string,
  ): { session: StoredSession; tenant: StoredTenant } {
    if (!bearer) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
    const session = this.sessionOf(state, bearer);
    const refusal = this.takeRefusal(operation);
    if (refusal) throw refusal;
    if (!UUID_PATTERN.test(tenantId)) throw problem(400, "VALIDATION_FAILED", "tenantId must be a UUID");
    if (session.kind !== "WEB_TENANT" || session.tenantId !== tenantId) {
      throw problem(403, "TENANT_MISMATCH", "The session is for another tenant");
    }
    const tenant = state.tenants.find((item) => item.id === tenantId);
    if (!tenant || tenant.lifecycle === "DELETED") throw problem(404, "TENANT_NOT_FOUND", "Tenant not found");
    if (!session.administrative && this.membershipState(state, tenantId, session.userId) !== "ACTIVE") {
      throw problem(403, "MEMBERSHIP_INACTIVE", "Membership is not active");
    }
    return { session, tenant };
  }

  /**
   * `Tenant` as the wire carries it: `creationDeadline` only when there is one,
   * and none of the mock's own bookkeeping — the subscription included
   * (TAS-504: `getSubscription` is the owner's only).
   */
  private wireTenant(tenant: StoredTenant): unknown {
    const {
      seatLimit: _seats,
      quotaVersion: _quota,
      generation: _generation,
      subscription: _subscription,
      entitlementVersion: _entitlement,
      quotaBreach: _breach,
      appliedPlan: _applied,
      invoiceMethod: _method,
      billingProfile: _billingProfile,
      ...rest
    } = tenant;
    return { ...rest, restrictions: [...tenant.restrictions] };
  }

  /**
   * `Subscription`: `paidThrough` and `anchorDay` only when there is a paid
   * period (ask A37); the scheduled plan only when the owner chose one — its
   * date gone once the boundary passed unpaid (TAS-515). Never the change in
   * force, the renewal calendar or the mandate version: none is on the wire.
   */
  private wireSubscription(tenant: StoredTenant): unknown {
    const {
      planVersionId,
      version,
      paidThrough,
      anchorDay,
      renewalCancelled,
      autopayState,
      scheduledPlanVersionId,
      scheduledEffectiveAt,
      announced,
    } = tenant.subscription;
    // TAS-556: the plan version in full, as develop's `SubscriptionStore.view`
    // joins it from the catalogue whenever the version is there.
    const current = this.plans().find((plan) => plan.id === planVersionId);
    const notice =
      announced !== undefined && announced.fromPlanVersionId === planVersionId
        ? this.plans().find((plan) => plan.id === announced.planVersionId)
        : undefined;
    return {
      tenantId: tenant.id,
      planVersionId,
      version,
      ...(paidThrough === undefined ? {} : { paidThrough }),
      ...(anchorDay === undefined ? {} : { anchorDay }),
      renewalCancelled,
      ...(scheduledPlanVersionId === undefined ? {} : { scheduledPlanVersionId }),
      ...(scheduledEffectiveAt === undefined ? {} : { scheduledEffectiveAt }),
      autopayState,
      ...(current === undefined ? {} : { currentTerms: structuredClone(current) }),
      // `PlanTermsNoticeDto`: a catalogue notice, never the owner's choice; the
      // fields this build does not read are sent as develop sends them.
      ...(notice === undefined || announced === undefined
        ? {}
        : {
            announcedTerms: {
              source: "CATALOG_NOTICE",
              id: announced.id,
              plan: structuredClone(notice),
              state: "NOTICE_CREATED",
              warningSeconds: 30 * 24 * 60 * 60,
              ...(announced.effectiveAt === undefined ? {} : { effectiveAt: announced.effectiveAt }),
            },
          }),
    };
  }

  /**
   * `Entitlement` as the blueprint has it (TAS-512): the subscription's plan,
   * `validFrom` the paid period's start (the mock's 30 days before its end)
   * else the company's creation, `validUntil` the paid-through only while
   * there is one, every current restriction in order, the plan's limits and
   * its capabilities as `features`, issued now.
   */
  private wireEntitlement(tenant: StoredTenant): unknown {
    const plan = this.plans().find((item) => item.id === tenant.subscription.planVersionId);
    const through = tenant.subscription.paidThrough;
    return {
      tenantId: tenant.id,
      version: String(tenant.entitlementVersion),
      planVersionId: tenant.subscription.planVersionId,
      validFrom: through === undefined ? tenant.createdAt : new Date(Date.parse(through) - PAID_PERIOD_MS).toISOString(),
      ...(through === undefined ? {} : { validUntil: through }),
      restrictions: orderedRestrictions(tenant.restrictions),
      limits: (plan?.limits ?? []).map((limit) => ({ ...limit })),
      features: [...(plan?.capabilities ?? [])],
      issuedAt: new Date(this.now()).toISOString(),
    };
  }

  /* ------------------------------------- the plan's quotas (TAS-512) */

  /**
   * Whether the company is within its plan's limit of `kind` (api-contract-
   * guard §5): seats held (`used + reserved`), every project of its store,
   * the confirmed bytes, and every project's lifetime counter. An unlimited or
   * unnamed limit is always within.
   */
  private withinLimit(state: ServerState, tenant: StoredTenant, kind: string): boolean {
    if (kind === "SEAT") {
      if (tenant.seatLimit === null) return true;
      const seats = this.seatCounts(state, tenant);
      return seats.used + seats.reserved <= BigInt(tenant.seatLimit);
    }
    const limit = this.planLimitOf(tenant.subscription.planVersionId, kind);
    if (limit === null) return true;
    if (kind === "PROJECT") return BigInt(this.tenantStore(tenant.id).projectCount()) <= BigInt(limit);
    if (kind === "STORAGE_BYTES") return this.tenantStore(tenant.id).storageUsage().used <= BigInt(limit);
    if (kind === "TASK_LIFETIME") {
      return Object.values(state.taskLifetime).every((entry) => entry.tenantId !== tenant.id || BigInt(entry.count) <= BigInt(limit));
    }
    return true;
  }

  /**
   * `OVER_QUOTA` kept in step with the breached kinds: a kind leaves the
   * breach once it is within its limit; `TASK_LIFETIME` joins it whenever a
   * counter is past a finite limit; `OVER_QUOTA` is set exactly while one is
   * left, and a change moves the company's and the entitlement's versions.
   * Answers whether anything changed.
   */
  private reconcileBreaches(state: ServerState, tenant: StoredTenant): boolean {
    const breach = tenant.quotaBreach.filter((kind) => !this.withinLimit(state, tenant, kind));
    if (!breach.includes("TASK_LIFETIME") && !this.withinLimit(state, tenant, "TASK_LIFETIME")) breach.push("TASK_LIFETIME");
    const ordered = BREACH_KINDS.filter((kind) => breach.includes(kind));
    let changed = ordered.join() !== tenant.quotaBreach.join();
    tenant.quotaBreach = ordered;
    if (setRestriction(tenant, "OVER_QUOTA", ordered.length > 0)) {
      tenant.entitlementVersion += 1;
      changed = true;
    }
    return changed;
  }

  /**
   * A plan applied (the `applyPlan` hook, standing in for a change made
   * elsewhere, TAS-483): a FREE one as develop's Paid→FREE (`toFree`, F8,
   * without spending anybody's allowance); a paid one keeps the paid period,
   * any scheduled change dropped. The seat limit follows, the entitlement
   * version moves, and every kind over its new limit is breached
   * (`reconcileBreaches` sets `OVER_QUOTA`).
   */
  private applyPlan(state: ServerState, tenant: StoredTenant, planVersionId: string): void {
    tenant.appliedPlan = planVersionId;
    if (this.isFreePlan(planVersionId)) {
      this.toFree(state, tenant, null, planVersionId);
      return;
    }
    this.supersede(state, tenant, false);
    tenant.subscription = { ...tenant.subscription, version: nextVersion(tenant.subscription.version) };
    this.switchPlan(state, tenant, planVersionId);
  }

  /** The company a project belongs to, from the counters, else this page's stores. */
  private tenantOfProject(state: ServerState, projectId: string): string | null {
    const counted = state.taskLifetime[projectId]?.tenantId;
    if (counted) return counted;
    for (const [tenantId, seed] of Object.entries(TENANT_SEEDS)) {
      if (seed.keep.some((item) => item.projectId === projectId) || seed.add.some((item) => item.id === projectId)) return tenantId;
    }
    for (const [tenantId, store] of this.stores) if (store.hasOpenProject(projectId)) return tenantId;
    return null;
  }

  /** `Operation`; `asCreated` is develop's createTenant answer — PENDING, `updatedAt = createdAt` (ask A12). */
  private wireOperation(operation: StoredOperation, asCreated: boolean): unknown {
    const { actorId: _actor, subjectUserId: _subject, failureCode, ...rest } = operation;
    if (asCreated) return { ...rest, state: "PENDING", updatedAt: operation.createdAt };
    return { ...rest, ...(failureCode ? { failureCode } : {}) };
  }

  private creationAnswer(tenant: StoredTenant, operation: StoredOperation): unknown {
    return { tenant: this.wireTenant(tenant), operation: this.wireOperation(operation, true) };
  }

  /**
   * The bearer's live session. TAS-510: a GLOBAL_ADMIN's session — the
   * account's, or a company's under it — opened without the emailed code is
   * refused on every route, 403 `MFA_REQUIRED` (develop `13e240d2`,
   * `GatewayCredentialResolver`: `global_role` GLOBAL_ADMIN and an
   * `assurance` other than `ADMIN_EMAIL_MFA`), in the route's envelope as
   * `GatewayErrorHandler` fills it: a `Problem` on the companies paths
   * (`RestErrorContract.COMPANY_PATHS`), else the legacy envelope —
   * `PERMISSION_DENIED` "MFA_REQUIRED" with `details.code` MFA_REQUIRED.
   */
  private sessionOf(state: ServerState, bearer: string, envelope: "problem" | "legacy" = "problem"): StoredSession {
    const access = state.access[bearer];
    if (!access || access.expiresAt <= this.now()) throw problem(401, "AUTHENTICATION_REQUIRED", "Authentication required");
    const session = state.sessions.find((item) => item.id === access.sessionId);
    if (!session || !this.alive(state, session)) throw problem(401, "TOKEN_REVOKED", "Invalid session");
    if (session.administrative && !this.isPlatformAdmin(state, session)) {
      throw problem(401, "TOKEN_REVOKED", "Invalid session");
    }
    if (this.adminSessionUncoded(state, session)) {
      throw new MockProblemError(403, envelope === "legacy" ? "PERMISSION_DENIED" : "MFA_REQUIRED", "MFA_REQUIRED", [], null, [], {
        code: "MFA_REQUIRED",
      });
    }
    return session;
  }

  /**
   * TAS-510: the session — or, for a company's, the account session it was
   * made under, whose `assurance` it shares — belongs to a GLOBAL_ADMIN and
   * was not opened by the emailed code (`mfaVerified`), or the
   * `adminSessionsUncoded` hook says every one reads so. Nobody else's is.
   */
  private isPlatformAdmin(state: ServerState, session: StoredSession): boolean {
    const parent = session.parentId ? state.sessions.find((item) => item.id === session.parentId) : session;
    if (session.administrative && !state.tenants.some((tenant) => tenant.id === session.tenantId &&
        tenant.lifecycle !== "DELETING" && tenant.lifecycle !== "DELETED")) return false;
    return this.accountStore.accountProfile(session.userId)?.globalRole === "GLOBAL_ADMIN" &&
      parent?.mfaVerified === true && !this.hooks().adminSessionsUncoded;
  }

  private adminSessionUncoded(state: ServerState, session: StoredSession): boolean {
    if (this.accountStore.accountProfile(session.userId)?.globalRole !== "GLOBAL_ADMIN") return false;
    const web = session.parentId === undefined ? session : state.sessions.find((item) => item.id === session.parentId);
    return web?.mfaVerified !== true || this.hooks().adminSessionsUncoded === true;
  }

  private alive(state: ServerState, session: StoredSession): boolean {
    try {
      const managed = JSON.parse(this.storage.getItem(MANAGEMENT_MOCK_KEY) ?? "{}").accounts?.[session.userId];
      if (managed && ["DELETED", "BLOCKED"].includes(managed.state)) return false;
    } catch { /* Optional mock state cannot create a session. */ }
    if (session.revokedAt !== undefined || session.expiresAt <= this.now()) return false;
    if (session.parentId === undefined) return true;
    const parent = state.sessions.find((item) => item.id === session.parentId);
    return parent !== undefined && this.alive(state, parent);
  }

  /** The membership's state as the hooks leave it: `suspend` answers `SUSPENDED` over whatever is stored. */
  private membershipState(state: ServerState, tenantId: string, userId: string): MembershipState | null {
    const membership = state.memberships.find((item) => item.tenantId === tenantId && item.userId === userId);
    if (!membership) return null;
    const suspended = this.hooks().suspend?.some((item) => item.tenantId === tenantId && item.userId === userId);
    return suspended && membership.state === "ACTIVE" ? "SUSPENDED" : membership.state;
  }

  /** A reused refresh token ends its family: an account session with every company session under it, or the one company session. */
  private revokeFamily(state: ServerState, session: StoredSession): void {
    session.revokedAt ??= this.now();
    if (session.kind === "WEB_GLOBAL") {
      for (const child of state.sessions) if (child.parentId === session.id) child.revokedAt ??= this.now();
    }
  }

  /** A fresh pair for `session`: an access token living `accessTtlSeconds`, a refresh token of 32+ characters. */
  private issue(state: ServerState, session: StoredSession): WireAccessSession {
    const ttl = this.accessTtlSeconds();
    const accessToken = `mock-${session.kind === "WEB_GLOBAL" ? "account" : "company"}-access-${uuid()}`;
    const refreshToken = `mock-refresh-${uuid()}-${uuid()}`;
    state.access[accessToken] = { sessionId: session.id, expiresAt: this.now() + ttl * 1000 };
    state.refresh[refreshToken] = { sessionId: session.id };
    return {
      sessionId: session.id,
      userId: session.userId,
      ...(session.tenantId ? { tenantId: session.tenantId } : {}),
      accessToken,
      refreshToken,
      tokenType: "Bearer",
      expiresIn: ttl,
      mfaVerified: session.mfaVerified === true || state.sessions.find((item) => item.id === session.parentId)?.mfaVerified === true,
      administrative: session.administrative === true,
    };
  }

  /** A secret answer replayed for the same key within 60 s; the same key on another request is 409. */
  private replay(state: ServerState, key: string, operation: string, hash: string): unknown {
    const receipt = state.receipts[key];
    if (!receipt) return undefined;
    if (receipt.operation !== operation || receipt.hash !== hash) {
      throw problem(409, "IDEMPOTENCY_CONFLICT", "The key was used for another request");
    }
    if (this.now() - receipt.at > SECRET_RECEIPT_MS) throw problem(409, "INVALID_STATE", "The answer is no longer available");
    return receipt.answer;
  }

  private readPlatformCursor(cursor: string, scope: string): Pick<StoredTenant, "createdAt" | "id"> {
    try {
      const row = JSON.parse(atob(cursor)) as Record<string, unknown>;
      if (row.kind === "platform-tenants" && row.scope === scope && typeof row.createdAt === "string" &&
          Number.isFinite(Date.parse(row.createdAt)) && typeof row.id === "string" && UUID_PATTERN.test(row.id))
        return { createdAt: row.createdAt, id: row.id };
    } catch { /* Invalid opaque cursors use the same contract refusal. */ }
    throw problem(400, "VALIDATION_FAILED", "cursor is not valid");
  }

  private writeCursor(offset: number, userId: string): string {
    return btoa(JSON.stringify({ o: offset, u: userId }));
  }

  private readCursor(cursor: string, userId: string): number {
    try {
      const parsed = JSON.parse(atob(cursor)) as { o?: unknown; u?: unknown };
      if (parsed.u === userId && typeof parsed.o === "number" && Number.isInteger(parsed.o) && parsed.o >= 0) return parsed.o;
    } catch {
      // falls through to the refusal
    }
    throw problem(400, "VALIDATION_FAILED", "cursor is not valid");
  }

  /* ------------------------------------------------------------- plumbing */

  private tenantStore(tenantId: string): MockTaskaStore {
    let store = this.stores.get(tenantId);
    if (!store) {
      store = new MockTaskaStore();
      // One profile per account (TAS-507), first: the company's people and
      // their photos are the account store's rows, never a copy of its own —
      // so Nina's ACTIVE status and the companies build's own people (TAS-508),
      // which the constructor gave the account store, are here already, and
      // the seed's member rows below can name everyone they list.
      store.shareAccountProfiles(this.accountStore);
      store.useNativeProfile(tenantId);
      store.applyTenantSeed(TENANT_SEEDS[tenantId] ?? EMPTY_SEED);
      // The accounts invitations created (TAS-503), confirmed addresses (TAS-527)
      // and deleted accounts (TAS-508/529). Since TAS-507 these write the shared
      // rows the account store already carries them on (`applyAccounts`,
      // `syncAccounts`), so each is a no-op kept as the store's own guarantee.
      for (const account of this.knownAccounts) store.adoptAccount(account);
      const accounts = this.readAccounts();
      for (const [userId, email] of Object.entries(accounts.emails)) store.overrideAccountEmail(userId, email);
      for (const userId of Object.keys(accounts.deleted)) store.tombstoneAccount(userId);
      this.stores.set(tenantId, store);
      // TAS-531: a deletion accepted in another tab, or before a reload, holds here too.
      this.applyProjectDeletions(this.knownDeletions, tenantId);
    }
    return store;
  }

  /**
   * The persisted deletions, applied to the company stores this page has built
   * (TAS-531, the `cleared` precedent): `DELETING` hides the project,
   * `DELETED` purges it. Both are idempotent, so this runs on every load.
   */
  private applyProjectDeletions(deletions: readonly StoredProjectDeletion[], onlyTenantId?: string): void {
    this.knownDeletions = deletions;
    for (const deletion of deletions) {
      if (onlyTenantId !== undefined && deletion.tenantId !== onlyTenantId) continue;
      const store = this.stores.get(deletion.tenantId);
      if (!store) continue;
      if (deletion.phase === "DELETED") store.purgeProject(deletion.projectId);
      else store.hideProject(deletion.projectId);
    }
  }

  /**
   * Every accepted deletion still `RUNNING`, moved by the `projectDeletion`
   * hook (TAS-531): its end once its operation has been read `steps` times or
   * `stepMs` has passed on the lifecycle clock — unless the hook stalls it.
   * Answers whether anything changed.
   */
  private advanceProjectDeletions(state: ServerState): boolean {
    this.knownDeletions = state.projectDeletions;
    let changed = false;
    for (const deletion of state.projectDeletions) {
      const operation = state.operations.find((item) => item.id === deletion.operationId);
      if (operation && this.advanceProjectDeletion(state, deletion, operation)) changed = true;
    }
    return changed;
  }

  /** One deletion moved by the hook's rule (`advanceProjectDeletions`). */
  private advanceProjectDeletion(state: ServerState, deletion: StoredProjectDeletion, operation: StoredOperation): boolean {
    if (TERMINAL_OPERATION_STATES.has(operation.state)) return false;
    const hook = this.hooks().projectDeletion ?? {};
    const stepsHook = hook.steps;
    const steps = typeof stepsHook === "number" && Number.isInteger(stepsHook) && stepsHook >= 0 ? stepsHook : DEFAULT_PROJECT_DELETION_STEPS;
    const stepHook = hook.stepMs;
    const stepMs = typeof stepHook === "number" && Number.isFinite(stepHook) && stepHook >= 0 ? stepHook : DEFAULT_PROJECT_DELETION_STEP_MS;
    const outcome = hook.outcome === "MANUAL_REVIEW" || hook.outcome === "STALL" ? hook.outcome : "SUCCEEDED";
    const due = deletion.reads >= steps || this.lifecycleNow() - Date.parse(operation.createdAt) >= stepMs;
    const at = new Date(this.lifecycleNow()).toISOString();
    if (!due || outcome === "STALL") {
      // Retrying a dependency: still RUNNING, the code saying why (develop `ProjectDeletions.java:320-340`).
      const retrying = hook.retrying === true;
      if (retrying === (operation.failureCode === "DEPENDENCY_UNAVAILABLE")) return false;
      if (retrying) operation.failureCode = "DEPENDENCY_UNAVAILABLE";
      else delete operation.failureCode;
      operation.updatedAt = at;
      return true;
    }
    operation.updatedAt = at;
    if (outcome === "MANUAL_REVIEW") {
      operation.state = "MANUAL_REVIEW";
      operation.failureCode = "INVALID_STATE";
      return true;
    }
    operation.state = "SUCCEEDED";
    delete operation.failureCode;
    deletion.phase = "DELETED";
    // The place and the bytes go now, and only now (api-contract-guard B2): the snapshot moves.
    this.stores.get(deletion.tenantId)?.purgeProject(deletion.projectId);
    const tenant = state.tenants.find((item) => item.id === deletion.tenantId);
    if (tenant) {
      tenant.quotaVersion += 1;
      this.reconcileBreaches(state, tenant);
    }
    return true;
  }

  /**
   * The accounts company invitations created (TAS-503), adopted by the account
   * store and by every company store this page has built — on every load, so
   * a sign-in after a reload or in another tab finds the person.
   */
  private applyAccounts(state: ServerState): void {
    this.knownAccounts = state.accounts;
    for (const store of [this.accountStore, ...this.stores.values()]) {
      for (const account of state.accounts) store.adoptAccount(account);
    }
  }

  private read<T>(run: (state: ServerState) => T): T {
    return run(this.load());
  }

  /** Read, change, write back — also when `run` throws, since a refusal may have revoked a family first. */
  private write<T>(run: (state: ServerState) => T): T {
    const state = this.load();
    try {
      return run(state);
    } finally {
      this.save(state);
    }
  }

  private load(): ServerState {
    const state = this.stored();
    this.applyAccounts(state);
    this.applyManagementAccounts(this.accountStore);
    // Time and the hooks are read on every load (no timers): what changed is written back.
    const moved = this.evaluate(state);
    if (this.advanceProjectDeletions(state) || moved) this.save(state);
    // TAS-531: every store this page has built agrees with the deletions' phases.
    this.applyProjectDeletions(state.projectDeletions);
    // TAS-527: an address another tab confirmed is this page's stores' too.
    this.syncAccounts();
    return state;
  }

  private stored(): ServerState {
    try {
      const raw = this.storage.getItem(MOCK_SERVER_KEY);
      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw);
        if (isStoredState(parsed)) {
          return {
            ...parsed,
            tenantChallenges: isPlainRecord(parsed.tenantChallenges) ? parsed.tenantChallenges : {},
            exports: Array.isArray(parsed.exports) ? parsed.exports : [],
            exportReceipts: isPlainRecord(parsed.exportReceipts) ? parsed.exportReceipts : {},
          };
        }
      }
    } catch {
      if (this.memory) return this.memory;
    }
    const seedAt = this.now();
    return {
      v: 20,
      ...seedTenants(seedAt),
      activity: seedActivity(seedAt, (userId) => this.accountStore.accountProfile(userId)),
      ...seedIntegrations(seedAt),
      checkouts: [],
      checkoutReceipts: {},
      billingReceipts: {},
      lifetimeApplied: {},
      accounts: [],
      granted: [],
      inviteReceipts: {},
      sessions: [],
      access: {},
      refresh: {},
      receipts: {},
      operations: [],
      creations: {},
      cancels: {},
      memberReceipts: {},
      cleared: [],
      oauthGrants: [],
      exports: [],
      exportReceipts: {},
      tenantChallenges: {},
      projectDeletions: [],
    };
  }

  /**
   * The lifecycle clock's effects (TAS-501): an operation moves through
   * PENDING and RUNNING to its outcome by `provisioning.stepMs`, and a FREE
   * company opens when it succeeds; a confirmed first payment opens a company
   * awaiting it; a passed deadline closes it (`AUTO_CLOSED`); a late
   * confirmation reopens an auto-closed one (D216) — never a cancelled one.
   * Each change moves the company's version. Since TAS-502 a removal's
   * operation moves the same way by `memberOperationStepMs` (default 0) and
   * removes the member when it succeeds, and a pending invitation whose
   * `expiresAt` has passed is EXPIRED, its seat released. Since TAS-504 a
   * confirmed first payment starts a paid period (`PAID_PERIOD_MS`, the mock's
   * own length), an ACTIVE company whose `paidThrough` has passed gets
   * `PAYMENT_EXPIRED` (nothing here lifts it — payment is TAS-513), and the
   * `platformBlock` hook sets or lifts `PLATFORM_BLOCK`; each change moves the
   * version. Answers whether anything changed.
   */
  private evaluate(state: ServerState): boolean {
    const now = this.lifecycleNow();
    const hooks = this.hooks();
    const step = hooks.provisioning?.stepMs;
    const stepMs = typeof step === "number" && Number.isFinite(step) && step >= 0 ? step : DEFAULT_PROVISIONING_STEP_MS;
    const outcome = hooks.provisioning?.outcome;
    const terminal = outcome === "FAILED" || outcome === "MANUAL_REVIEW" ? outcome : "SUCCEEDED";
    const confirmed = new Set(Array.isArray(hooks.firstPaymentConfirmed) ? hooks.firstPaymentConfirmed : []);
    const late = new Set(Array.isArray(hooks.latePaymentConfirmed) ? hooks.latePaymentConfirmed : []);
    let changed = false;
    const open = (tenant: StoredTenant, paidAt?: number) => {
      tenant.lifecycle = "ACTIVE";
      tenant.restrictions = tenant.restrictions.filter((code) => code !== "PENDING_FIRST_PAYMENT");
      delete tenant.creationDeadline;
      tenant.version = nextVersion(tenant.version);
      // A first payment confirmed: the paid period starts (TAS-504).
      if (paidAt !== undefined && !this.isFreePlan(tenant.subscription.planVersionId)) {
        const through = new Date(paidAt + PAID_PERIOD_MS);
        tenant.subscription = {
          ...tenant.subscription,
          version: nextVersion(tenant.subscription.version),
          paidThrough: through.toISOString(),
          anchorDay: through.getUTCDate(),
        };
        tenant.entitlementVersion += 1;
      }
      changed = true;
    };

    const memberStep = hooks.memberOperationStepMs;
    const memberStepMs = typeof memberStep === "number" && Number.isFinite(memberStep) && memberStep >= 0 ? memberStep : 0;
    const memberOutcome = hooks.memberOperationOutcome;
    const memberTerminal = memberOutcome === "FAILED" || memberOutcome === "MANUAL_REVIEW" ? memberOutcome : "SUCCEEDED";
    for (const operation of state.operations) {
      if (TERMINAL_OPERATION_STATES.has(operation.state)) continue;
      // TAS-531: a project deletion moves by its own rule, below.
      if (operation.type === PROJECT_DELETE_TYPE) continue;
      if (operation.type === "DELETE_TENANT") {
        const step = this.hooks().tenantDeletion?.stepMs ?? 3000;
        if (now - Date.parse(operation.createdAt) >= step) {
          operation.state = this.hooks().tenantDeletion?.outcome ?? "SUCCEEDED";
          operation.updatedAt = new Date(now).toISOString();
          const company = state.tenants.find(t => t.id === operation.tenantId);
          if (company && operation.state === "SUCCEEDED") {
            company.lifecycle = "DELETED";
            for (const member of state.memberships) if (member.tenantId === company.id) { member.state = "REMOVED"; member.version += 1; }
          }
          changed = true;
        }
        continue;
      }

      const removal = operation.type === REMOVE_OPERATION_TYPE;
      const step = removal ? memberStepMs : stepMs;
      const end = removal ? memberTerminal : terminal;
      const started = Date.parse(operation.createdAt);
      const elapsed = now - started;
      const next = elapsed < step ? "PENDING" : elapsed < 2 * step ? "RUNNING" : end;
      if (next === operation.state) continue;
      operation.state = next;
      operation.updatedAt = new Date(next === "RUNNING" ? started + step : started + 2 * step).toISOString();
      if (next === "FAILED") {
        operation.failureCode = removal
          ? (hooks.memberOperationFailureCode ?? "DEPENDENCY_UNAVAILABLE")
          : (hooks.provisioning?.failureCode ?? "DEPENDENCY_UNAVAILABLE");
      }
      changed = true;
      const tenant = state.tenants.find((item) => item.id === operation.tenantId);
      if (removal) {
        const subject = state.memberships.find((item) => item.tenantId === operation.tenantId && item.userId === operation.subjectUserId);
        if (next === "SUCCEEDED" && tenant && subject && subject.state !== "REMOVED") {
          this.removeMembership(state, tenant, subject);
          // TAS-524: written when the removal takes effect, by the admin who asked for it.
          this.recordActivity(
            state,
            tenant.id,
            "MEMBER_REMOVED",
            this.activityActor(operation.actorId),
            this.activityMember(subject.userId),
            undefined,
            operation.updatedAt,
          );
        }
        continue;
      }
      if (next === "SUCCEEDED" && tenant?.lifecycle === "PROVISIONING") open(tenant);
    }
    for (const invitation of state.invitations) {
      if (invitation.state !== "PENDING" || Date.parse(invitation.expiresAt) > now) continue;
      invitation.state = "EXPIRED";
      invitation.version += 1;
      const tenant = state.tenants.find((item) => item.id === invitation.tenantId);
      if (tenant) tenant.quotaVersion += 1;
      changed = true;
    }
    // TAS-513: the provider's observations, their settlement, and what expires.
    if (this.evaluatePayments(state, now, open)) changed = true;
    // TAS-516: full refunds of a subscription payment, and disputes.
    if (this.evaluateDisputes(state, now)) changed = true;
    for (const tenant of state.tenants) {
      if (tenant.lifecycle === "AWAITING_PAYMENT" && confirmed.has(tenant.id)) {
        // The hook stands in for this path's settlement: the first invoice is paid with it.
        const first = state.invoices.find((item) => item.tenantId === tenant.id && item.purpose === "INITIAL" && item.state === "OPEN");
        if (first) markPaid(first);
        open(tenant, now);
      }
      else if (tenant.lifecycle === "AWAITING_PAYMENT" && tenant.creationDeadline && Date.parse(tenant.creationDeadline) <= now) {
        tenant.lifecycle = "AUTO_CLOSED";
        tenant.version = nextVersion(tenant.version);
        changed = true;
      } else if (tenant.lifecycle === "AUTO_CLOSED" && late.has(tenant.id)) open(tenant, now);
    }
    // TAS-512: the lifetime counters a hook sets, once per value.
    const lifetimes = typeof hooks.taskLifetime === "object" && hooks.taskLifetime !== null ? hooks.taskLifetime : {};
    for (const [projectId, count] of Object.entries(lifetimes)) {
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0 || state.lifetimeApplied[projectId] === count) continue;
      const tenantId = this.tenantOfProject(state, projectId);
      if (tenantId === null) continue;
      state.taskLifetime[projectId] = { tenantId, count };
      state.lifetimeApplied[projectId] = count;
      changed = true;
    }
    // TAS-529: a deleted account's cleanup, once — a membership it removed is
    // REMOVED, so a second load finds nothing left to remove.
    for (const entry of Array.isArray(hooks.deletedAccounts) ? hooks.deletedAccounts : []) {
      if (typeof entry?.userId !== "string" || entry.cleanup === false) continue;
      for (const membership of state.memberships) {
        if (membership.userId !== entry.userId || (membership.state !== "ACTIVE" && membership.state !== "SUSPENDED")) continue;
        const tenant = state.tenants.find((item) => item.id === membership.tenantId);
        if (!tenant) continue;
        this.removeMembership(state, tenant, membership);
        changed = true;
      }
    }
    // TAS-515: a NEXT_PERIOD change's boundary — never a scheduled plan applied
    // without its payment (F2). TAS-512: a plan the hook applies, a payment
    // dispute, and the quota kinds a company is over.
    const plans = typeof hooks.applyPlan === "object" && hooks.applyPlan !== null ? hooks.applyPlan : {};
    const disputes = typeof hooks.paymentDispute === "object" && hooks.paymentDispute !== null ? hooks.paymentDispute : {};
    const suspended = typeof hooks.autopaySuspended === "object" && hooks.autopaySuspended !== null ? hooks.autopaySuspended : {};
    for (const tenant of state.tenants) {
      if (this.passBoundary(state, tenant, now)) changed = true;
      const wanted = plans[tenant.id];
      if (typeof wanted === "string" && wanted !== tenant.appliedPlan && this.plans().some((plan) => plan.id === wanted)) {
        this.applyPlan(state, tenant, wanted);
        changed = true;
      }
      const dispute = disputes[tenant.id];
      if (typeof dispute === "boolean" && setRestriction(tenant, "PAYMENT_DISPUTE", dispute)) {
        tenant.entitlementVersion += 1;
        // A dispute switches automatic payments off, and lifting it never turns them back on (F7).
        if (dispute && tenant.subscription.autopayState !== "DISABLED") {
          tenant.subscription = { ...tenant.subscription, autopayState: "DISABLED", version: nextVersion(tenant.subscription.version) };
        }
        changed = true;
      }
      if (suspended[tenant.id] === true && tenant.subscription.autopayState === "CONSENTED") {
        tenant.subscription = { ...tenant.subscription, autopayState: "SUSPENDED", version: nextVersion(tenant.subscription.version) };
        changed = true;
      }
      if (this.reconcileBreaches(state, tenant)) changed = true;
    }
    // TAS-505: an export whose RUNNING has ended gets its outcome, and a READY
    // one its first READY and its expiry, fixed once (D143).
    const exportStep = this.exportStepMs();
    for (const item of state.exports) {
      if (item.outcome !== undefined) continue;
      const started = Date.parse(item.createdAt);
      if (!Number.isFinite(started) || now - started < 2 * exportStep) continue;
      const endedAt = started + 2 * exportStep;
      if (hooks.exportOutcome === "FAILED") {
        item.outcome = "FAILED";
      } else {
        item.outcome = "READY";
        item.readyAt = new Date(endedAt).toISOString();
        item.expiresAt = new Date(endedAt + this.exportTtlMs()).toISOString();
        item.sizeBytes = String(exportArchive(item).length);
      }
      changed = true;
    }
    // TAS-504: the platform's block, and paid periods that have ended.
    const blocks = typeof hooks.platformBlock === "object" && hooks.platformBlock !== null ? hooks.platformBlock : {};
    for (const tenant of state.tenants) {
      const block = blocks[tenant.id];
      if (typeof block === "boolean" && setRestriction(tenant, "PLATFORM_BLOCK", block)) {
        changed = true;
        // TAS-524: by an administrator of Taska, without a name (B8).
        this.recordActivity(state, tenant.id, block ? "TENANT_BLOCKED" : "TENANT_UNBLOCKED", { userId: MOCK_ACCOUNT_IDS.mark, platformAdmin: true }, {
          type: "TENANT",
          id: tenant.id,
          displayName: tenant.name,
        });
      }
      const through = tenant.subscription.paidThrough;
      if (tenant.lifecycle === "ACTIVE" && through !== undefined && Date.parse(through) <= now && setRestriction(tenant, "PAYMENT_EXPIRED", true)) {
        // TAS-512: the coverage ended, so the entitlement moves too.
        tenant.entitlementVersion += 1;
        changed = true;
      }
      if (this.issueRenewal(state, tenant, now)) changed = true;
    }
    return changed;
  }

  /**
   * A NEXT_PERIOD change at its boundary (`PlanCoveragePolicy.java:151-200`):
   * paid by then, the plan switches there with a month from it, the anchor
   * kept; unpaid, its date goes and the plan id stays — the invoice expired
   * at the same instant, and with it the change (the mock's choice).
   */
  private passBoundary(state: ServerState, tenant: StoredTenant, now: number): boolean {
    const sub = tenant.subscription;
    const change = sub.activeChange;
    const at = sub.scheduledEffectiveAt;
    if (at === undefined || Date.parse(at) > now) return false;
    if (change?.effect === "NEXT_PERIOD" && change.paidAt !== undefined) {
      const { activeChange: _change, scheduledPlanVersionId: _plan, scheduledEffectiveAt: _at, renewalIssuedFor: _issued, ...kept } = sub;
      const end = new Date(Date.parse(at) + PAID_PERIOD_MS);
      tenant.subscription = { ...kept, version: nextVersion(sub.version), paidThrough: end.toISOString() };
      this.switchPlan(state, tenant, change.planVersionId);
      setRestriction(tenant, "PAYMENT_EXPIRED", false);
      this.reconcileBreaches(state, tenant);
      grantPeriod(state, tenant, change.invoiceId);
      return true;
    }
    const { activeChange: _change, scheduledEffectiveAt: _at, ...kept } = sub;
    tenant.subscription = { ...kept, version: nextVersion(sub.version) };
    return true;
  }

  /**
   * The renewal calendar (invented, guard §6): a RENEWAL of the plan it is on,
   * eligible 7 days before `paidThrough`, issued when evaluated and due at it,
   * once per period — only
   * with renewal on, no plan change in force, and the period not yet over (no
   * invoice is issued after an unpaid boundary, `RenewalCalendar.java:68-73`).
   */
  private issueRenewal(state: ServerState, tenant: StoredTenant, now: number): boolean {
    const sub = tenant.subscription;
    const through = sub.paidThrough === undefined ? Number.NaN : Date.parse(sub.paidThrough);
    if (tenant.lifecycle !== "ACTIVE" || !Number.isFinite(through) || sub.renewalCancelled || sub.activeChange !== undefined) return false;
    if (this.isFreePlan(sub.planVersionId) || sub.renewalIssuedFor === sub.paidThrough || now < through - RENEWAL_LEAD_MS || now >= through) return false;
    if (state.invoices.some((invoice) => invoice.tenantId === tenant.id && invoice.purpose === "RENEWAL" && invoice.state === "OPEN")) return false;
    // WireRenewals may reuse a paid period's legacy snapshot only before the first profile save.
    const period = state.periods.find((period) => period.tenantId === tenant.id && period.state === "GRANTED" && period.endsAt === sub.paidThrough);
    const previous = this.methodFor(tenant) === "WIRE" && period
      ? state.invoices.find((invoice) => invoice.id === period.invoiceId && invoice.tenantId === tenant.id && invoice.state === "PAID" && invoice.paymentMethod === "WIRE")
      : undefined;
    const source = !tenant.billingProfile?.buyer && (tenant.billingProfile?.version ?? "0") === "0" && previous
      ? { buyer: previous.buyer } : {};
    try {
      bindMockInvoiceBuyer(tenant.billingProfile, source);
    } catch (error) {
      if (error instanceof MockProblemError && error.code === "BILLING_PROFILE_REQUIRED") return false;
      throw error;
    }
    this.issueInvoice(state, tenant, "RENEWAL", sub.planVersionId, now, through, source);
    tenant.subscription = { ...sub, renewalIssuedFor: sub.paidThrough };
    return true;
  }

  /**
   * TAS-513's two steps (api-contract-guard §5.2–5.3), on the lifecycle clock:
   * a late observation lands (`observeAt`), `resolveCheckout` answers an open
   * or UNKNOWN checkout once, an open checkout past `expiresAt` is EXPIRED, and
   * a SUCCEEDED one is **settled** at `settleAt` — its invoice PAID in full,
   * then the company opened (INITIAL) or its paid period moved on and
   * `PAYMENT_EXPIRED` lifted (RENEWAL, PLAN_CHANGE): from the current end when
   * it is still ahead, else from the settlement (D247). Then an OPEN invoice
   * past `dueAt` is EXPIRED, with its open checkouts. Answers whether anything
   * changed.
   */
  private evaluatePayments(state: ServerState, now: number, open: (tenant: StoredTenant, paidAt?: number) => void): boolean {
    const hooks = this.hooks();
    const resolve = typeof hooks.resolveCheckout === "object" && hooks.resolveCheckout !== null ? hooks.resolveCheckout : {};
    const settleDelay = this.settlementDelayMs();
    let changed = false;
    for (const checkout of state.checkouts) {
      if (checkout.observeAt !== undefined && checkout.state === "PENDING" && Date.parse(checkout.observeAt) <= now) {
        const at = Date.parse(checkout.observeAt);
        checkout.state = checkout.observe ?? "SUCCEEDED";
        if (checkout.state === "SUCCEEDED") checkout.settleAt = new Date(at + settleDelay).toISOString();
        delete checkout.observeAt;
        delete checkout.observe;
        changed = true;
      }
      const wanted = resolve[checkout.invoiceId];
      if (!checkout.resolved && (wanted === "SUCCEEDED" || wanted === "FAILED") && (OPEN_CHECKOUT_STATES.has(checkout.state) || checkout.state === "UNKNOWN")) {
        checkout.state = wanted;
        checkout.resolved = true;
        delete checkout.observeAt;
        delete checkout.observe;
        if (wanted === "SUCCEEDED") checkout.settleAt = new Date(now + settleDelay).toISOString();
        changed = true;
      }
      if (OPEN_CHECKOUT_STATES.has(checkout.state) && checkout.observeAt === undefined && Date.parse(checkout.expiresAt) <= now) {
        checkout.state = "EXPIRED";
        changed = true;
      }
      if (checkout.state === "SUCCEEDED" && !checkout.settled && checkout.settleAt !== undefined && Date.parse(checkout.settleAt) <= now) {
        checkout.settled = true;
        changed = true;
        const invoice = state.invoices.find((item) => item.id === checkout.invoiceId);
        if (invoice && invoice.state === "OPEN") this.settle(state, invoice, Date.parse(checkout.settleAt), open);
      }
    }
    // TAS-514: a PARTIALLY_PAID one expires too, its matched money kept until its return is confirmed or a
    // later settlement pays the invoice — unless `holdExpiry` keeps it past its due date, as develop does.
    const held = new Set(Array.isArray(hooks.holdExpiry) ? hooks.holdExpiry : []);
    for (const invoice of state.invoices) {
      if (!PAYABLE_BY_WIRE.has(invoice.state) || Date.parse(invoice.dueAt) > now || held.has(invoice.id)) continue;
      invoice.state = "EXPIRED";
      invoice.version += 1;
      markReturnRequired(state, invoice.id);
      for (const checkout of state.checkouts) {
        if (checkout.invoiceId === invoice.id && OPEN_CHECKOUT_STATES.has(checkout.state)) checkout.state = "EXPIRED";
      }
      // TAS-515: a plan change ends with its invoice (the mock's choice, Q4); a
      // NEXT_PERIOD one keeps its plan id without a date, as develop does past
      // an unpaid boundary.
      const tenant = state.tenants.find((item) => item.id === invoice.tenantId);
      const change = tenant?.subscription.activeChange;
      if (tenant && change?.invoiceId === invoice.id) {
        const { activeChange: _change, scheduledEffectiveAt: _at, ...kept } = tenant.subscription;
        tenant.subscription = { ...kept, version: nextVersion(kept.version) };
      }
      changed = true;
    }
    if (this.evaluateWire(state, now, open)) changed = true;
    return changed;
  }

  /**
   * TAS-514, the admin's side of a bank transfer (the hooks' block comment):
   * statement lines recorded, then confirmed against an invoice, their
   * unallocated money returned, the returns moved on and their evidence
   * completed — each once per receipt. Answers whether anything changed.
   */
  private evaluateWire(state: ServerState, now: number, open: (tenant: StoredTenant, paidAt?: number) => void): boolean {
    const hooks = this.hooks();
    const iso = (ms: number) => new Date(ms).toISOString();
    let changed = false;
    for (const entry of Array.isArray(hooks.wireReceipts) ? hooks.wireReceipts : []) {
      if (typeof entry !== "object" || entry === null || typeof entry.id !== "string" || typeof entry.tenantId !== "string") continue;
      if (typeof entry.amountMinor !== "string" || !/^[1-9][0-9]{0,17}$/.test(entry.amountMinor)) continue;
      if (state.wireReceipts.some((item) => item.id === entry.id)) continue;
      const occurred = typeof entry.occurredAt === "string" && !Number.isNaN(Date.parse(entry.occurredAt)) ? Date.parse(entry.occurredAt) : now;
      state.wireReceipts.push({
        id: entry.id,
        tenantId: entry.tenantId,
        paymentId: uuid(),
        amount: money(entry.amountMinor),
        occurredAt: iso(occurred),
        precision: entry.precision === "DAY" ? "DAY" : "INSTANT",
        observedAt: iso(now),
        unallocated: money(entry.amountMinor),
      });
      changed = true;
    }
    const confirm = typeof hooks.confirmWire === "object" && hooks.confirmWire !== null ? hooks.confirmWire : {};
    for (const [receiptId, invoiceId] of Object.entries(confirm)) {
      const receipt = state.wireReceipts.find((item) => item.id === receiptId);
      if (!receipt || receipt.confirmedAt !== undefined || typeof invoiceId !== "string") continue;
      if (this.confirmReceipt(state, receipt, invoiceId, now, open)) changed = true;
    }
    for (const receiptId of Array.isArray(hooks.returnUnallocated) ? hooks.returnUnallocated : []) {
      const receipt = state.wireReceipts.find((item) => item.id === receiptId);
      if (!receipt || receipt.refundId !== undefined || receipt.outcome === undefined || !isPositive(receipt.unallocated)) continue;
      // The receipt's own outcome decides, never its invoice's state now (G2).
      const reason = (() => {
        switch (receipt.outcome) {
          case "ALLOCATED":
            return "EXCESS";
          case "LATE_FIRST_PAYMENT":
          case "CLOSED_CREATION":
          case "DUPLICATE_PAYMENT":
            return receipt.outcome;
          case "LATE_PARTIAL":
          case "RETURN_REQUIRED":
            return "INCOMPLETE_BANK_PAYMENT";
          default:
            // MATCHED: its invoice is still waiting for the rest — nothing goes back before it has expired (D246).
            return null;
        }
      })();
      if (reason === null) continue;
      const refund: StoredRefund = {
        id: uuid(),
        tenantId: receipt.tenantId,
        receiptId: receipt.id,
        paymentId: receipt.paymentId,
        kind: "UNALLOCATED_RETURN",
        state: "REQUESTED",
        amount: { ...receipt.unallocated },
        requestedAt: iso(now),
        version: 1,
        reasonCode: reason,
        sourceMethod: "WIRE",
        feeBearer: "TASKA",
      };
      state.refunds.push(refund);
      receipt.refundId = refund.id;
      changed = true;
    }
    const progress = typeof hooks.refundProgress === "object" && hooks.refundProgress !== null ? hooks.refundProgress : {};
    for (const [receiptId, wanted] of Object.entries(progress)) {
      const receipt = state.wireReceipts.find((item) => item.id === receiptId);
      const refund = state.refunds.find((item) => item.id === receipt?.refundId);
      if (!receipt || !refund || refund.state === wanted || !REFUND_PROGRESS.has(wanted) || refund.state === "CONFIRMED" || refund.state === "REJECTED") continue;
      refund.state = wanted;
      refund.version += 1;
      if ((wanted === "APPROVED" || wanted === "REJECTED") && refund.decidedAt === undefined) refund.decidedAt = iso(now);
      if (wanted === "SUBMITTING" && refund.submittedAt === undefined && refund.evidenceCompletedAt !== undefined) refund.submittedAt = iso(now);
      if (wanted === "CONFIRMED") {
        // The money is back where it came from: the receipt holds none, and an invoice it was matched to lets it go.
        refund.confirmedAt = iso(now);
        receipt.unallocated = zeroOf(receipt.amount);
        const invoice = state.invoices.find((item) => item.id === receipt.invoiceId);
        if (invoice && (receipt.outcome === "MATCHED" || receipt.outcome === "RETURN_REQUIRED") && isPositive(invoice.matchedUnallocated)) {
          invoice.matchedUnallocated = subtractMoney(invoice.matchedUnallocated, refund.amount);
          invoice.remaining = invoice.state === "PAID" ? zeroOf(invoice.total) : subtractMoney(invoice.total, invoice.matchedUnallocated);
          invoice.version += 1;
        }
      }
      changed = true;
    }
    for (const receiptId of Array.isArray(hooks.evidenceComplete) ? hooks.evidenceComplete : []) {
      const receipt = state.wireReceipts.find((item) => item.id === receiptId);
      const refund = state.refunds.find((item) => item.id === receipt?.refundId);
      if (!refund || refund.evidenceCompletedAt !== undefined || refund.sourceMethod !== "WIRE") continue;
      Object.assign(refund, wireSla(now));
      refund.version += 1;
      changed = true;
    }
    return changed;
  }

  /**
   * One receipt confirmed against one invoice (`confirmWire`) — the outcomes in
   * the hooks' block comment. `false`, and the receipt left unconfirmed, where
   * nothing would be visible: an invoice not here or not a wire one, a void
   * one, DAY precision on its due date, a late plan change (A88), a late
   * renewal of a company blocked or not active.
   */
  private confirmReceipt(
    state: ServerState,
    receipt: StoredWireReceipt,
    invoiceId: string,
    now: number,
    open: (tenant: StoredTenant, paidAt?: number) => void,
  ): boolean {
    const invoice = state.invoices.find((item) => item.id === invoiceId && item.tenantId === receipt.tenantId);
    const tenant = state.tenants.find((item) => item.id === receipt.tenantId);
    if (!invoice || !tenant || invoice.paymentMethod !== "WIRE" || invoice.total.currency !== receipt.amount.currency) return false;
    if (tenant.lifecycle === "DELETED" || tenant.lifecycle === "DELETING" || invoice.state === "VOID" || invoice.state === "DRAFT") return false;
    const due = Date.parse(invoice.dueAt);
    const occurred = Date.parse(receipt.occurredAt);
    const dayStart = Date.UTC(new Date(occurred).getUTCFullYear(), new Date(occurred).getUTCMonth(), new Date(occurred).getUTCDate());
    if (receipt.precision === "DAY" && due >= dayStart && due < dayStart + DAY) return false;
    const arrivedBy = receipt.precision === "DAY" ? dayStart + DAY <= due : occurred <= due;
    const done = (outcome: NonNullable<StoredWireReceipt["outcome"]>, unallocated: StoredMoney) => {
      receipt.invoiceId = invoice.id;
      receipt.confirmedAt = new Date(now).toISOString();
      receipt.outcome = outcome;
      receipt.unallocated = { ...unallocated };
      return true;
    };
    if (invoice.state === "PAID") return done("DUPLICATE_PAYMENT", receipt.amount);
    // What this money may join (G2, TAS-516's guard): receipts matched to it and still waiting, and money set to go back
    // whose return has not started — on time and reaching the total, it pays the invoice even if confirmed after expiry.
    const joinable = (item: StoredWireReceipt) => item.invoiceId === invoice.id && (item.outcome === "MATCHED" || (item.outcome === "RETURN_REQUIRED" && item.refundId === undefined));
    const waiting = state.wireReceipts.filter(joinable).reduce((sum, item) => addMoney(sum, item.amount), zeroOf(invoice.total));
    const matched = addMoney(waiting, receipt.amount);
    const enough = BigInt(matched.amountMinor) >= BigInt(invoice.total.amountMinor);
    /** One allocation of the whole total: every receipt joined to it allocated, the excess left on this one. */
    const allocate = () => {
      for (const other of state.wireReceipts) {
        if (joinable(other)) {
          other.outcome = "ALLOCATED";
          other.unallocated = zeroOf(other.amount);
        }
      }
      return subtractMoney(matched, invoice.total);
    };
    if (invoice.purpose === "INITIAL") {
      const deadline = tenant.creationDeadline === undefined ? Number.POSITIVE_INFINITY : Date.parse(tenant.creationDeadline);
      if (tenant.lifecycle === "OWNER_CANCELLED") return done("CLOSED_CREATION", receipt.amount);
      const closed = tenant.lifecycle === "AUTO_CLOSED" || (tenant.lifecycle === "AWAITING_PAYMENT" && now >= deadline);
      if (closed) {
        // D216: paid in full by the earlier of its due date and the deadline — the company opens after all.
        if (!enough || occurred > Math.min(due, deadline)) return done("CLOSED_CREATION", receipt.amount);
        const excess = allocate();
        markPaid(invoice);
        recordPayment(state, invoice);
        open(tenant, now);
        grantPeriod(state, tenant, invoice.id);
        return done("ALLOCATED", excess);
      }
      if (tenant.lifecycle === "AWAITING_PAYMENT" && !arrivedBy) {
        // Late while the creation is still open (D238): nothing activates, the invoice ends, a new one is
        // issued — due a week on, never after the deadline, which does not move — and the money goes back.
        const source = !tenant.billingProfile?.buyer && (tenant.billingProfile?.version ?? "0") === "0"
          ? { buyer: invoice.buyer } : {};
        try {
          bindMockInvoiceBuyer(tenant.billingProfile, source);
        } catch (error) {
          if (error instanceof MockProblemError && error.code === "BILLING_PROFILE_REQUIRED") return false;
          throw error;
        }
        if (PAYABLE_BY_WIRE.has(invoice.state)) {
          invoice.state = "EXPIRED";
          invoice.version += 1;
          markReturnRequired(state, invoice.id);
        }
        const another = state.invoices.some((item) => item.tenantId === tenant.id && item.purpose === "INITIAL" && PAYABLE_BY_WIRE.has(item.state));
        if (!another) {
          this.issueInvoice(state, tenant, "INITIAL", invoice.planVersionId, now, Math.min(now + WIRE_DUE_MS, deadline), { replacesInvoiceId: invoice.id, method: "WIRE", ...source });
        }
        return done("LATE_FIRST_PAYMENT", receipt.amount);
      }
      // A first invoice of a company that has opened since: its money is a second payment.
      if (tenant.lifecycle !== "AWAITING_PAYMENT") return done("DUPLICATE_PAYMENT", receipt.amount);
    }
    if (!arrivedBy) {
      if (invoice.purpose !== "RENEWAL" || tenant.lifecycle !== "ACTIVE" || tenant.restrictions.includes("PLATFORM_BLOCK")) return false;
      // D247: a late renewal of a live company is paid by this money alone, with a new month from now.
      if (BigInt(receipt.amount.amountMinor) < BigInt(invoice.total.amountMinor)) return done("LATE_PARTIAL", receipt.amount);
      const excess = subtractMoney(receipt.amount, invoice.total);
      // Money matched to it and still waiting (under `holdExpiry`) is not taken by this payment: it goes back.
      markReturnRequired(state, invoice.id);
      this.settle(state, invoice, now, open);
      return done("ALLOCATED", excess);
    }
    if (!enough) {
      // On time and short of the rest (D246): matched, not allocated; nothing is covered. Confirmed only
      // once the invoice has expired, it is set to go back at once (G2).
      invoice.matchedUnallocated = addMoney(invoice.matchedUnallocated, receipt.amount);
      invoice.remaining = subtractMoney(invoice.total, invoice.matchedUnallocated);
      const stillOpen = PAYABLE_BY_WIRE.has(invoice.state);
      if (stillOpen) invoice.state = "PARTIALLY_PAID";
      invoice.version += 1;
      return done(stillOpen ? "MATCHED" : "RETURN_REQUIRED", receipt.amount);
    }
    const excess = allocate();
    this.settle(state, invoice, now, open);
    return done("ALLOCATED", excess);
  }

  /**
   * TAS-516, the admin's side of a full refund and a dispute (the hooks' block
   * comment), each once per id: a SUBSCRIPTION_FULL requested, its evidence
   * completed and moved along L07's chain, disputes opened, under review and
   * ended — and `PAYMENT_DISPUTE` set exactly while an open dispute's payment
   * backs the current GRANTED period (L07). Answers whether anything changed.
   */
  private evaluateDisputes(state: ServerState, now: number): boolean {
    const hooks = this.hooks();
    const iso = (ms: number) => new Date(ms).toISOString();
    let changed = false;
    const openOn = (paymentId: string) => state.disputes.some((dispute) => dispute.paymentId === paymentId && OPEN_DISPUTE_STATES.has(dispute.state));

    const fullRefunds = typeof hooks.subscriptionRefund === "object" && hooks.subscriptionRefund !== null ? hooks.subscriptionRefund : {};
    for (const [refundId, entry] of Object.entries(fullRefunds)) {
      if (typeof entry !== "object" || entry === null || typeof entry.tenantId !== "string" || typeof entry.invoiceId !== "string") continue;
      if (state.refunds.some((refund) => refund.id === refundId) || !SUBSCRIPTION_REFUND_REASONS.has(entry.reasonCode)) continue;
      const invoice = state.invoices.find((item) => item.id === entry.invoiceId && item.tenantId === entry.tenantId);
      const fact = state.paymentFacts.find((item) => item.invoiceId === entry.invoiceId && item.tenantId === entry.tenantId);
      if (!invoice || invoice.state !== "PAID" || !fact || openOn(fact.paymentId)) continue;
      if (state.refunds.some((refund) => refund.paymentId === fact.paymentId && FULL_REFUND_BLOCKERS.has(refund.state))) continue;
      state.refunds.push({
        id: refundId,
        tenantId: entry.tenantId,
        invoiceId: invoice.id,
        paymentId: fact.paymentId,
        paymentIds: [fact.paymentId],
        requestedBy: state.tenants.find(tenant => tenant.id === entry.tenantId)?.ownerId,
        kind: "SUBSCRIPTION_FULL",
        state: "REQUESTED",
        amount: { ...fact.amount },
        requestedAt: iso(now),
        version: 1,
        reasonCode: entry.reasonCode,
        sourceMethod: fact.method,
        ...(fact.method === "WIRE" ? { feeBearer: "TASKA" } : {}),
      });
      changed = true;
    }
    for (const refundId of Array.isArray(hooks.refundEvidence) ? hooks.refundEvidence : []) {
      const refund = state.refunds.find((item) => item.id === refundId);
      if (!refund || refund.sourceMethod !== "WIRE" || refund.evidenceCompletedAt !== undefined) continue;
      Object.assign(refund, wireSla(now));
      refund.version += 1;
      changed = true;
    }
    const moves = typeof hooks.refundState === "object" && hooks.refundState !== null ? hooks.refundState : {};
    for (const [refundId, wanted] of Object.entries(moves)) {
      const refund = state.refunds.find((item) => item.id === refundId);
      if (!refund || refund.kind !== "SUBSCRIPTION_FULL" || !REFUND_STATE_MOVES[refund.state]?.includes(wanted)) continue;
      if (refund.sourceMethod === "WIRE" && refund.evidenceCompletedAt === undefined && WIRE_AFTER_EVIDENCE.has(wanted)) continue;
      refund.state = wanted;
      refund.version += 1;
      // Set once, never cleared: they stay on the row when the state moves on (guard Q3).
      if ((wanted === "APPROVED" || wanted === "REJECTED") && refund.decidedAt === undefined) refund.decidedAt = iso(now);
      if (wanted === "SUBMITTING" && refund.submittedAt === undefined) refund.submittedAt = iso(now);
      if (wanted === "CONFIRMED") {
        refund.confirmedAt = iso(now);
        const tenant = state.tenants.find((item) => item.id === refund.tenantId);
        if (tenant) this.revokeCoverage(state, tenant, refund.paymentId, now);
      }
      changed = true;
    }

    const opened = typeof hooks.disputeOpen === "object" && hooks.disputeOpen !== null ? hooks.disputeOpen : {};
    for (const [disputeId, entry] of Object.entries(opened)) {
      if (typeof entry !== "object" || entry === null || typeof entry.tenantId !== "string" || typeof entry.invoiceId !== "string") continue;
      if (state.disputes.some((dispute) => dispute.id === disputeId)) continue;
      const invoice = state.invoices.find((item) => item.id === entry.invoiceId && item.tenantId === entry.tenantId);
      const fact = state.paymentFacts.find((item) => item.invoiceId === entry.invoiceId && item.tenantId === entry.tenantId);
      // Assumed PSP-only (guard Q2, A91): a chargeback has no meaning on a bank transfer.
      if (!invoice || invoice.state !== "PAID" || !fact || fact.method === "WIRE") continue;
      state.disputes.push({
        id: disputeId,
        tenantId: entry.tenantId,
        paymentId: fact.paymentId,
        state: entry.state === "NEEDS_REVIEW" ? "NEEDS_REVIEW" : "OPEN",
        openedAt: iso(now),
        version: 1,
      });
      const tenant = state.tenants.find((item) => item.id === entry.tenantId);
      if (tenant && tenant.subscription.autopayState !== "DISABLED") {
        tenant.subscription = { ...tenant.subscription, autopayState: "DISABLED", version: nextVersion(tenant.subscription.version) };
      }
      changed = true;
    }
    for (const disputeId of Array.isArray(hooks.disputeReview) ? hooks.disputeReview : []) {
      const dispute = state.disputes.find((item) => item.id === disputeId);
      if (!dispute || dispute.state !== "OPEN") continue;
      dispute.state = "NEEDS_REVIEW";
      dispute.version += 1;
      changed = true;
    }
    const outcomes = typeof hooks.disputeOutcome === "object" && hooks.disputeOutcome !== null ? hooks.disputeOutcome : {};
    for (const [disputeId, outcome] of Object.entries(outcomes)) {
      const dispute = state.disputes.find((item) => item.id === disputeId);
      const terminal = typeof outcome === "string" ? DISPUTE_OUTCOME_STATE[outcome] : undefined;
      if (!dispute || !OPEN_DISPUTE_STATES.has(dispute.state) || terminal === undefined) continue;
      dispute.state = terminal;
      dispute.finalOutcome = outcome;
      dispute.resolvedAt = iso(now);
      dispute.version += 1;
      if (terminal === "LOST") {
        dispute.confirmedMoneyFactId = uuid();
        const tenant = state.tenants.find((item) => item.id === dispute.tenantId);
        if (tenant) this.revokeCoverage(state, tenant, dispute.paymentId, now);
      }
      changed = true;
    }

    // The legacy `paymentDispute` hook stays restriction-only: a company it names is left to it (TAS-516, guard §4).
    const legacy = typeof hooks.paymentDispute === "object" && hooks.paymentDispute !== null ? hooks.paymentDispute : {};
    for (const tenant of state.tenants) {
      if (typeof legacy[tenant.id] === "boolean" || !state.disputes.some((dispute) => dispute.tenantId === tenant.id)) continue;
      const concerned = state.disputes.some(
        (dispute) =>
          dispute.tenantId === tenant.id &&
          OPEN_DISPUTE_STATES.has(dispute.state) &&
          state.periods.some(
            (period) => period.paymentId === dispute.paymentId && period.state === "GRANTED" && Date.parse(period.startsAt) <= now && Date.parse(period.endsAt) > now,
          ),
      );
      if (setRestriction(tenant, "PAYMENT_DISPUTE", concerned)) {
        tenant.entitlementVersion += 1;
        changed = true;
      }
    }
    return changed;
  }

  /**
   * A payment's coverage revoked (TAS-516): a lost dispute, or a confirmed full
   * refund — the whole period it granted, no part kept (D232, D251).
   * `paidThrough` falls back to the latest GRANTED period's end that has started
   * — in the past, whenever one exists (`SubscriptionStore.java:623-627`, guard
   * Q4) — and is dropped when none does; past it, or with none left, a paid plan
   * is `PAYMENT_EXPIRED`. Automatic payments DISABLED, renewal cancelled
   * (develop's, A93); the invoice stays PAID.
   */
  private revokeCoverage(state: ServerState, tenant: StoredTenant, paymentId: string, now: number): void {
    for (const period of state.periods) {
      if (period.paymentId === paymentId && period.tenantId === tenant.id) period.state = "REVOKED";
    }
    const sub = tenant.subscription;
    if (this.isFreePlan(sub.planVersionId)) return;
    const latest = state.periods
      .filter((period) => period.tenantId === tenant.id && period.state === "GRANTED" && Date.parse(period.startsAt) <= now)
      .reduce<StoredPeriod | null>((found, period) => (found === null || Date.parse(period.endsAt) > Date.parse(found.endsAt) ? period : found), null);
    const { paidThrough: _paid, anchorDay: _anchor, ...rest } = sub;
    tenant.subscription = {
      ...rest,
      version: nextVersion(sub.version),
      autopayState: "DISABLED",
      renewalCancelled: true,
      ...(latest === null ? {} : { paidThrough: latest.endsAt, anchorDay: new Date(latest.endsAt).getUTCDate() }),
    };
    tenant.entitlementVersion += 1;
    if (latest === null || Date.parse(latest.endsAt) <= now) setRestriction(tenant, "PAYMENT_EXPIRED", true);
  }

  /**
   * A settled invoice's effects (see `evaluatePayments`) — and, since TAS-516,
   * its payment fact and the period it granted, whenever the paid-through moved.
   */
  private settle(state: ServerState, invoice: StoredInvoice, at: number, open: (tenant: StoredTenant, paidAt?: number) => void): void {
    markPaid(invoice);
    recordPayment(state, invoice);
    const tenant = state.tenants.find((item) => item.id === invoice.tenantId);
    if (!tenant) return;
    const before = tenant.subscription.paidThrough;
    this.applySettlement(state, tenant, invoice, at, open);
    if (tenant.subscription.paidThrough !== before) grantPeriod(state, tenant, invoice.id);
  }

  private applySettlement(state: ServerState, tenant: StoredTenant, invoice: StoredInvoice, at: number, open: (tenant: StoredTenant, paidAt?: number) => void): void {
    if (invoice.purpose === "INITIAL") {
      // A timely first payment opens it; one confirmed after an automatic close
      // reopens only a company whose deadline it met (D216) — never a cancelled one.
      const timely = tenant.creationDeadline === undefined || at <= Date.parse(tenant.creationDeadline);
      if (tenant.lifecycle === "AWAITING_PAYMENT" || (tenant.lifecycle === "AUTO_CLOSED" && timely)) open(tenant, at);
      return;
    }
    const sub = tenant.subscription;
    if (invoice.purpose === "PLAN_CHANGE") {
      // F1 (`PlanCoveragePolicy.java:151-200`, `PaymentSettlement.java:293-337`).
      const change = sub.activeChange;
      // An older selection's invoice changes nothing (develop: PLAN_SELECTION_CHANGED; here they are VOID first).
      if (change === undefined || change.invoiceId !== invoice.id) return;
      if (change.effect === "NEXT_PERIOD") {
        // Paid before its boundary: the switch waits for it (`passBoundary`).
        tenant.subscription = { ...sub, version: nextVersion(sub.version), activeChange: { ...change, paidAt: new Date(at).toISOString() } };
        return;
      }
      // AFTER_PAYMENT: the plan now, with a new month from the payment; every coverage before it superseded.
      const { activeChange: _change, scheduledPlanVersionId: _plan, scheduledEffectiveAt: _at, renewalIssuedFor: _issued, ...kept } = sub;
      const end = new Date(at + PAID_PERIOD_MS);
      tenant.subscription = { ...kept, version: nextVersion(sub.version), paidThrough: end.toISOString(), anchorDay: end.getUTCDate() };
      this.switchPlan(state, tenant, change.planVersionId);
      setRestriction(tenant, "PAYMENT_EXPIRED", false);
      this.reconcileBreaches(state, tenant);
      return;
    }
    const through = sub.paidThrough === undefined ? Number.NaN : Date.parse(sub.paidThrough);
    const from = Number.isFinite(through) && through > at ? through : at;
    const end = new Date(from + PAID_PERIOD_MS);
    tenant.subscription = { ...sub, version: nextVersion(sub.version), paidThrough: end.toISOString(), anchorDay: end.getUTCDate() };
    tenant.entitlementVersion += 1;
    setRestriction(tenant, "PAYMENT_EXPIRED", false);
  }

  private save(state: ServerState): void {
    const now = this.now();
    // Spent and expired entries go, so the record does not grow without end.
    for (const [token, access] of Object.entries(state.access)) if (access.expiresAt < now - MINUTE) delete state.access[token];
    for (const [key, receipt] of Object.entries(state.receipts)) if (receipt.at < now - DAY) delete state.receipts[key];
    for (const [token, entry] of Object.entries(state.refresh)) {
      if (entry.spentAt !== undefined && entry.spentAt < now - DAY) delete state.refresh[token];
    }
    state.sessions = state.sessions.filter(
      (session) => session.expiresAt >= now - DAY && (session.revokedAt === undefined || session.revokedAt >= now - DAY),
    );
    try {
      this.storage.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
    } catch {
      this.memory = state;
    }
  }

  /**
   * The accounts deleted now (TAS-529): the seed's own, every `deletedAccounts`
   * hook entry, and (merge train 2026-12-01) every account TAS-508's
   * `deleteAccount` deleted in any tab — the shared record's `deleted` — so a
   * deletion made through the product is drawn by its mark like a hooked one.
   */
  private deletedAccountIds(): ReadonlySet<string> {
    const entries = this.hooks().deletedAccounts;
    const hooked = Array.isArray(entries) ? entries.flatMap((entry) => (typeof entry?.userId === "string" ? [entry.userId] : [])) : [];
    return new Set([MOCK_DELETED_ACCOUNT_ID, ...hooked, ...Object.keys(this.readAccounts().deleted)]);
  }

  /**
   * `passwordUnset` (TAS-556): the profile's `passwordSet` — `false` until the
   * account has set a password here (TAS-527's record), then `true`; `null`
   * without the hook, the field left out as before.
   */
  private hookedPasswordSet(userId: string): boolean | null {
    if (this.hooks().passwordUnset !== true) return null;
    return Object.hasOwn(this.readAccounts().passwords, userId);
  }

  private hooks(): MockTenantHooks {
    try {
      const raw = this.storage.getItem(MOCK_TENANT_HOOKS_KEY);
      const parsed: unknown = raw === null ? null : JSON.parse(raw);
      return typeof parsed === "object" && parsed !== null ? (parsed as MockTenantHooks) : {};
    } catch {
      return {};
    }
  }

  /** The lifecycle clock: the real one, moved by `clockOffsetMs`. Tokens and sessions never read it. */
  private lifecycleNow(): number {
    const offset = this.hooks().clockOffsetMs;
    return this.now() + (typeof offset === "number" && Number.isFinite(offset) ? offset : 0);
  }

  /** `refuseNext[operation]`, taken once: the refusal it describes, or `null`. */
  takeRefusal(operation: string): MockProblemError | null {
    const hooks = this.hooks();
    const entry = hooks.refuseNext?.[operation];
    if (!entry || typeof entry.status !== "number" || typeof entry.code !== "string") return null;
    delete hooks.refuseNext?.[operation];
    this.writeHooks(hooks);
    const wait = typeof entry.retryAfterSeconds === "number" && entry.retryAfterSeconds > 0 ? entry.retryAfterSeconds : null;
    return new MockProblemError(entry.status, entry.code, entry.title ?? "Refused by the mock's hook", entry.reasons ?? [], wait, toFieldViolations(entry.violations));
  }

  /** `loseAnswer` holds `operation`: taken once. */
  takeLostAnswer(operation: string): boolean {
    const hooks = this.hooks();
    if (!Array.isArray(hooks.loseAnswer) || !hooks.loseAnswer.includes(operation)) return false;
    hooks.loseAnswer = hooks.loseAnswer.filter((item) => item !== operation);
    this.writeHooks(hooks);
    return true;
  }

  /** The `count` hook (TAS-528): one more in `calls[operation]` when the hook names it. */
  private countCall(operation: string): void {
    const hooks = this.hooks();
    if (!Array.isArray(hooks.count) || !hooks.count.includes(operation)) return;
    const calls = typeof hooks.calls === "object" && hooks.calls !== null ? hooks.calls : {};
    hooks.calls = { ...calls, [operation]: (typeof calls[operation] === "number" ? calls[operation] : 0) + 1 };
    this.writeHooks(hooks);
  }

  private writeHooks(hooks: MockTenantHooks): void {
    try {
      this.storage.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(hooks));
    } catch {
      // A storage that refuses keeps the hook as it was.
    }
  }

  private contentReadUnderRestriction(): boolean {
    const flag = this.hooks().contentReadUnderRestriction;
    return typeof flag === "boolean" ? flag : MOCK_PROJECT_CONTENT_READ_UNDER_RESTRICTION;
  }

  private accessTtlSeconds(): number {
    const ttl = this.hooks().accessTtlSeconds;
    return typeof ttl === "number" && Number.isFinite(ttl) && ttl > 0 ? ttl : DEFAULT_ACCESS_TTL_S;
  }

  private async delay(operation: string, base = this.latencyMs): Promise<void> {
    this.countCall(operation);
    const extra = this.hooks().delayMs?.[operation];
    const ms = base + (typeof extra === "number" && extra > 0 ? extra : 0);
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  }
}
