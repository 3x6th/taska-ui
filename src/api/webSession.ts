import { forgetDeletion, readDeletion, rememberAcceptedDeletion } from "../lib/tenantDeletion";
import { TenantDeletionContextChangedError, tenantDeletionChallenge, tenantDeletionOperation } from "./tenantDeletion";
import type { DeleteTenantBody, DeleteTenantOptions, TenantDeletionChallenge } from "./tenantDeletion";
import { MismatchedApprovalError, checkApprovalAnswer, oauthOrigin, type ApprovedOAuthGrant } from "../lib/connectRequest";
import { clearLastCompany, readLastCompany, writeLastCompany } from "../lib/lastCompany";
import type { IssuedAccessToken } from "../domain/types";
import { toIssuedTenantToken, type AccessTokenScopes } from "./accessTokens";
import {
  ACCOUNT_REVISION_KEY,
  MalformedAnswerError,
  emailChangeConfirmBody,
  emailChangeStartBody,
  passwordChangeBody,
  recoveryCompleteBody,
  recoveryRequestBody,
  toAccountRevision,
  toConfirmationChallenge,
  toDeliveryAcknowledgement,
  toEmailChangeChallenge,
  type DeliveryAcknowledgement,
  type EmailChangeChallenge,
  type EmailChangeConfirmBody,
  type EmailChangeStartBody,
  type PasswordChangeBody,
  type PasswordRecoveryCompleteBody,
  type PasswordRecoveryRequestBody,
} from "./accountCredentials";
import {
  DeletionUnconfirmedError,
  deleteAccountBody,
  deletionChallengeBody,
  isDefiniteDeletionRefusal,
  isUnknownAnswer,
  toDeletionPrerequisites,
  type AccountDeletionChallenge,
  type AccountDeletionOperation,
  type DeleteAccountBody,
  type DeleteAccountOptions,
  type DeletionChallengeBody,
  type DeletionChannelName,
  type DeletionPrerequisites,
} from "./accountDeletion";
import {
  AdminMfaUnconfirmedError,
  adminMfaChallengeReason,
  adminMfaOutcomeUnknown,
  toAdminMfaChallenge,
  type AdminMfaChallenge,
} from "./adminMfa";
import { TenancyUnavailableError, WorkspaceClosedError, apiErrorFacts, isWorkspaceClosed, refusalCode, refusalReasons } from "./errors";
import { SessionExpiredSignal, WorkspaceClosedSignal } from "./session";
import type {
  CreateTenantAccessTokenInput,
  LoginInput,
  SignInResult,
  SignOutResult,
  TenantOAuthConsentInput,
  Workspace,
  WorkspaceClosedEvent,
  WorkspaceLeftEvent,
  WorkspacePendingEvent,
  WorkspaceRestrictedEvent,
} from "./TaskaApi";
import { SIGNED_OUT, TRANSPORT_FAILURE_REASON } from "./TaskaApi";
import { TENANT_CREATION_KEY } from "./tenantCreation";
import {
  UnreadableAnswerError,
  documentFileName,
  httpsOnly,
  isPdfType,
  toAutopayConsentResult,
  toCheckout,
  toCompanyDurations,
  toInvoiceDetail,
  toInvoicePage,
  toPlanChange,
  toDisputePage,
  toRefundPage,
  type AutopayConsentResult,
  type ChangePlanInput,
  type Checkout,
  type CompanyDurations,
  type DocumentAnswer,
  type InvoiceDetail,
  type InvoiceDocument,
  type InvoicePage,
  type PlanChange,
  type RedirectPolicy,
  type DisputePage,
  type RefundPage,
  type FullRefundInput,
  type ListRefundParams,
  type Refund,
  fullRefundAnswer,
  type ReturnTarget,
} from "./billing";
import { billingBuyerBody, billingProfileVersion, toBillingProfile, type BillingBuyer, type BillingProfile } from "./billingProfile";
import { clearCheckoutAttempts } from "./checkoutAttempt";
import {
  ofCompanyActivity,
  toCompanyActivityPage,
  type CompanyActivityPage,
  type ListTenantActivityParams,
} from "./tenantActivity";
import {
  eitherSignal,
  forgetAllTenantExportRecords,
  ofExport,
  toExport,
  untilAborted,
  type CreateExportInput,
  type DownloadExportOptions,
  type Export,
} from "./tenantExports";
import {
  UnconfirmedInvitationAnswerError,
  UnusableInvitationAnswerError,
  acceptTenantInvitationBody,
  toTenantInvitationAcceptance,
  toTenantInvitationPreview,
  type AcceptTenantInvitationBody,
  type AcceptTenantInvitationInput,
  type InvitationAnswer,
  type TenantInvitationAcceptance,
  type TenantInvitationPreview,
} from "./tenantInvitations";
import {
  toInvitation,
  toInvitationPage,
  toMembership,
  toMembershipPage,
  toProjectTaskQuota,
  toQuotaSnapshot,
  type CreateInvitationInput,
  type Invitation,
  type InvitationPage,
  type KnownMembershipRole,
  type ListCompanyPageParams,
  type ListInvitationPageParams,
  type Membership,
  type MembershipPage,
  type ProjectTaskQuota,
  type QuotaSnapshot,
} from "./tenantMembers";
import {
  ForeignCompanyAnswerError,
  ofCompany,
  toCreateTenantResult,
  toEntitlement,
  toPlanVersionPage,
  toSubscription,
  toTenant,
  toTenantOperation,
  toTenantPage,
  type CreateTenantInput,
  type CreateTenantResult,
  type Entitlement,
  type ListBillingPlansParams,
  type ListTenantsParams,
  type PlanVersionPage,
  type Subscription,
  type Tenant,
  type TenantOperation,
  type TenantPage,
} from "./tenants";

/*
 * The companies build's session layer (TAS-500), shared by both
 * implementations: `RestTaskaApi` hands it a transport that calls the B2B
 * blueprint's routes over `fetch`, the mock one that calls `MockTenantServer`.
 * Everything that decides *which* credential a request carries, when it is
 * renewed, and whether its answer still belongs to the tab lives here, once —
 * so the two implementations cannot drift apart on it.
 *
 * The specification is api-contract-guard's pre-build design
 * (docs/ai/reviews/TAS-500/contract-guard-design.md §2–§5, B1–B3, B8):
 *
 * - **Two families.** The account session (WEB_GLOBAL) is one record,
 *   `taska.webSession` in `localStorage`, shared by every tab of the browser.
 *   The company session (WEB_TENANT) is the tab's own, `taska.tab` in
 *   `sessionStorage`. WEB_GLOBAL is sent only for the company list and the
 *   company-session commands — and, in a tab with no company, for the account
 *   routes; everything else in a company goes with the tab's WEB_TENANT.
 * - **Rotation is single-use** (contracts §2), so a refresh token is rotated
 *   only with the `Idempotency-Key` recorded next to it before the request
 *   leaves; a retry sends the same key and gets the same pair from the
 *   server's 60-second receipt; the key is cleared with the new pair written in
 *   the same `setItem`. The account family rotates under the Web Lock
 *   `taska.web-session.refresh`, re-reading the record inside it, so two tabs
 *   never rotate it together (B1). The company family is renewed only by the
 *   tab holding the lock `taska.tenant-session.<id>`, held for the document's
 *   life; a tab that cannot take it within `ownershipWaitMs` is a duplicate
 *   and mints a session of its own without ever touching the copy (B2).
 * - **The context epoch** (B3). Every request captures it; it moves on a
 *   switch, a closed company, a re-selected session, signing in and signing
 *   out; an answer for an older epoch — success or failure — becomes
 *   `WorkspaceClosedError`, and the older epoch's `AbortController` is aborted.
 *   **One exception, `deleteAccount`** (TAS-508, B4): once sent, its 202 is
 *   answered whatever the epoch did, and a refusal after a move is
 *   `DeletionUnconfirmedError`, never `WorkspaceClosedError`.
 *   A request made while a transition is in flight waits for it, and is then
 *   refused without being sent if the epoch moved meanwhile.
 */

export const WEB_SESSION_KEY = "taska.webSession";
export const TAB_KEY = "taska.tab";
/** Today's build's pair. Never read in the companies build, and deleted at its sign-in (B8). */
export const LEGACY_ACCESS_TOKEN_KEY = "taska.accessToken";
export const LEGACY_REFRESH_TOKEN_KEY = "taska.refreshToken";
export const ACCOUNT_REFRESH_LOCK = "taska.web-session.refresh";

/**
 * Which web session a client is (TAS-510, api-contract-guard B-2): where its
 * account record lives, the lock its renewal runs under, and whether it is the
 * product's — with companies, and what they leave in this browser (the tab's
 * company, a creation in progress, export records, the last company, payment
 * attempts, the legacy pair deleted at sign-in, another tab's account
 * change). Taska Admin's web session (§5.8 R8) is the account alone, under its
 * own record and lock, and touches none of the product's.
 */
export interface WebSessionProfile {
  readonly accountKey: string;
  readonly refreshLock: string;
  readonly companies: boolean;
}

/** The product's companies build. */
export const PRODUCT_WEB_SESSION: WebSessionProfile = Object.freeze({
  accountKey: WEB_SESSION_KEY,
  refreshLock: ACCOUNT_REFRESH_LOCK,
  companies: true,
});
export const companySessionLock = (tenantSessionId: string) => `taska.tenant-session.${tenantSessionId}`;
/**
 * How long a tab waits for its company session's ownership lock before it
 * concludes it is a duplicate. Not `ifAvailable`: a reload's new document can
 * ask before the old one has released it (api-contract-guard §3, inferred).
 */
export const OWNERSHIP_WAIT_MS = 1500;
/**
 * How long a sign-out waits for the server to confirm the session ended
 * (TAS-592, DESIGN.md §4.59 R1), from the press: its turn behind a transition
 * already under way, the `DELETE`, and the one rotation and second `DELETE` an
 * expired access token asks for. Longer is answered as no status (R2).
 */
export const SIGN_OUT_BOUND_MS = 8000;

/** The part of `navigator.locks` this uses; injected so jsdom, which has none, can drive it. */
export interface LockManagerLike {
  request<T>(name: string, options: { signal?: AbortSignal }, callback: () => Promise<T> | T): Promise<T>;
}

/** The blueprint's five session routes, as each implementation sends them. Answers are narrowed here, not there. */
export interface B2bTransport {
  /** `POST /auth/web-sessions` — public. */
  startWebSession(input: LoginInput, idempotencyKey: string): Promise<unknown>;
  /** `POST /auth/web-sessions/refresh` — public; renews both families. */
  refreshWebSession(refreshToken: string, idempotencyKey: string): Promise<unknown>;
  /** TAS-510: `POST /auth/mfa/challenges/{challengeId}/verify` — public, body `{code}`; 200 `AccessSession` (WEB_GLOBAL). */
  verifyAdminMfa(challengeId: string, code: string, idempotencyKey: string): Promise<unknown>;
  /** TAS-510: `POST /auth/mfa/challenges/{challengeId}/resend` — public, no body; 200 `MfaChallenge`. */
  resendAdminMfa(challengeId: string, idempotencyKey: string): Promise<unknown>;
  /** `GET /tenants` with WEB_GLOBAL. */
  listTenants(bearer: string, params: ListTenantsParams, signal: AbortSignal): Promise<unknown>;
  listAdministrativeTenants(bearer: string, params: ListTenantsParams, signal: AbortSignal): Promise<unknown>;
  /** `POST /auth/tenant-sessions` with WEB_GLOBAL — 201 `AccessSession` with `tenantId`. */
  createTenantSession(bearer: string, tenantId: string, idempotencyKey: string): Promise<unknown>;
  /** `DELETE /auth/tenant-sessions/{sessionId}` with WEB_GLOBAL — 204. */
  revokeTenantSession(bearer: string, tenantSessionId: string, idempotencyKey: string): Promise<void>;
  /**
   * TAS-592: `DELETE /auth/web-sessions/current` with WEB_GLOBAL and the
   * caller's `Idempotency-Key` — 204: the server ends the account session the
   * bearer belongs to, every company session made under it, and their refresh
   * tokens (TAS-566). A company session's bearer is 403 `SESSION_REQUIRED`; a
   * bearer already ended fails authentication, 401.
   */
  revokeWebSession(bearer: string, idempotencyKey: string, signal: AbortSignal): Promise<void>;
  /** `GET /billing/plans` — public, no credential (TAS-501). */
  listBillingPlans(params: ListBillingPlansParams, signal: AbortSignal): Promise<unknown>;
  /** `POST /tenants` with WEB_GLOBAL and the caller's `Idempotency-Key` — 202 `CreateTenantResponse`. */
  createTenant(bearer: string, input: CreateTenantInput, idempotencyKey: string): Promise<unknown>;
  /** `GET /tenants/{tenantId}` with that company's WEB_TENANT. */
  getTenant(bearer: string | null, tenantId: string, signal: AbortSignal): Promise<unknown>;
  /** `GET /tenants/{tenantId}/operations/{operationId}` with that company's WEB_TENANT. */
  getTenantOperation(bearer: string | null, tenantId: string, operationId: string, signal: AbortSignal): Promise<unknown>;
  createTenantDeletionChallenge(bearer: string | null, tenantId: string, channel: DeletionChannelName, key: string): Promise<unknown>;
  deleteTenant(bearer: string | null, tenantId: string, body: DeleteTenantBody, version: string, key: string): Promise<unknown>;

  /** `POST /tenants/{tenantId}/cancel-creation` with WEB_TENANT, `Idempotency-Key` and `If-Match: "{version}"`. */
  cancelTenantCreation(bearer: string | null, tenantId: string, version: string, idempotencyKey: string): Promise<unknown>;

  /*
   * A company's members, invitations and seats (TAS-502), all with that
   * company's WEB_TENANT. `version` goes as `If-Match: "{version}"`; every
   * write carries the caller's `Idempotency-Key`.
   */

  /** `GET /tenants/{tenantId}/members?cursor&limit` — 200 `MembershipPage`. */
  listTenantMembers(bearer: string | null, tenantId: string, params: ListCompanyPageParams, signal: AbortSignal): Promise<unknown>;
  /** `PATCH /tenants/{tenantId}/members/{userId}/role` `{role}` with the key and `If-Match` — 200 `Membership`. */
  setTenantMemberRole(
    bearer: string | null,
    tenantId: string,
    userId: string,
    role: KnownMembershipRole,
    version: string,
    idempotencyKey: string,
  ): Promise<unknown>;
  /** `PATCH /tenants/{tenantId}/members/{userId}/state` `{state}` with the key and `If-Match` — 200 `Membership`. */
  setTenantMemberState(
    bearer: string | null,
    tenantId: string,
    userId: string,
    state: "ACTIVE" | "SUSPENDED",
    version: string,
    idempotencyKey: string,
  ): Promise<unknown>;
  /** `DELETE /tenants/{tenantId}/members/{userId}`, no body, the key and `If-Match` — 202 `Operation`. */
  removeTenantMember(bearer: string | null, tenantId: string, userId: string, version: string, idempotencyKey: string): Promise<unknown>;
  /** `POST /tenants/{tenantId}/leave` `{confirmed: true}` with the key, **no `If-Match`** (the blueprint's; ask A20) — 202 `Operation`. */
  leaveTenant(bearer: string | null, tenantId: string, idempotencyKey: string): Promise<unknown>;
  /** `GET /tenants/{tenantId}/invitations?state&cursor&limit` — 200 `InvitationPage`. */
  listTenantInvitations(bearer: string | null, tenantId: string, params: ListInvitationPageParams, signal: AbortSignal): Promise<unknown>;
  /** `POST /tenants/{tenantId}/invitations` `{email, role, projectGrants}` with the key — 201 `Invitation`. */
  createTenantInvitation(bearer: string | null, tenantId: string, input: CreateInvitationInput, idempotencyKey: string): Promise<unknown>;
  /** `POST /tenants/{tenantId}/invitations/{invitationId}/resend`, no body, the key only — 200 `Invitation`. */
  resendTenantInvitation(bearer: string | null, tenantId: string, invitationId: string, idempotencyKey: string): Promise<unknown>;
  /** `DELETE /tenants/{tenantId}/invitations/{invitationId}` with the key and `If-Match` — 204. */
  revokeTenantInvitation(
    bearer: string | null,
    tenantId: string,
    invitationId: string,
    version: string,
    idempotencyKey: string,
  ): Promise<void>;
  /** `GET /tenants/{tenantId}/quotas` — 200 `QuotaSnapshot`. */
  getTenantQuotas(bearer: string | null, tenantId: string, signal: AbortSignal): Promise<unknown>;

  /*
   * The company's name, owner and pause (TAS-504), with that company's
   * WEB_TENANT. Every command carries the caller's `Idempotency-Key` and
   * `If-Match: "{version}"` (`Tenant.version`, ask A31) and answers 200 `Tenant`.
   */

  /** `PATCH /tenants/{tenantId}` `{name}`. */
  renameTenant(bearer: string | null, tenantId: string, name: string, version: string, idempotencyKey: string): Promise<unknown>;
  /** `PUT /tenants/{tenantId}/pause` `{confirmed: true}`. */
  pauseTenant(bearer: string | null, tenantId: string, version: string, idempotencyKey: string): Promise<unknown>;
  /** `DELETE /tenants/{tenantId}/pause`, no body. */
  resumeTenant(bearer: string | null, tenantId: string, version: string, idempotencyKey: string): Promise<unknown>;
  /** `POST /tenants/{tenantId}/ownership-transfer` `{newOwnerUserId, confirmed: true}`, in that order. */
  transferTenantOwnership(
    bearer: string | null,
    tenantId: string,
    newOwnerUserId: string,
    version: string,
    idempotencyKey: string,
  ): Promise<unknown>;
  /** `GET /tenants/{tenantId}/billing/subscription` — 200 `Subscription`, the owner's read. */
  getSubscription(bearer: string | null, tenantId: string, signal: AbortSignal): Promise<unknown>;

  /** `GET /tenants/{tenantId}/billing/entitlement` with that company's WEB_TENANT — 200 `Entitlement`, every member's read (TAS-512). */
  getEntitlement(bearer: string | null, tenantId: string, signal: AbortSignal): Promise<unknown>;

  /*
   * The company's invoices and their hosted checkout (TAS-513), the owner's
   * only, with that company's WEB_TENANT.
   */

  /** `GET /tenants/{tenantId}/billing/invoices?cursor&limit` — 200 `InvoicePage`. */
  getBillingProfile(bearer: string | null, tenantId: string, signal: AbortSignal): Promise<unknown>;
  putBillingProfile(bearer: string | null, tenantId: string, buyer: BillingBuyer, version: string, key: string, signal: AbortSignal): Promise<unknown>;
  listInvoices(bearer: string | null, tenantId: string, params: ListCompanyPageParams, signal: AbortSignal): Promise<unknown>;
  /** `GET /tenants/{tenantId}/billing/invoices/{invoiceId}` — 200 `Invoice`. */
  getInvoice(bearer: string | null, tenantId: string, invoiceId: string, signal: AbortSignal): Promise<unknown>;
  /** `POST /tenants/{tenantId}/billing/invoices/{invoiceId}/checkout` `{returnTarget, confirmed: true}` with the key — 201 `Checkout`. */
  createCheckout(bearer: string | null, tenantId: string, invoiceId: string, returnTarget: ReturnTarget, idempotencyKey: string): Promise<unknown>;
  /** `GET /tenants/{tenantId}/billing/checkout/{checkoutId}` — 200 `Checkout`. */
  getCheckout(bearer: string | null, tenantId: string, checkoutId: string, signal: AbortSignal): Promise<unknown>;

  /*
   * TAS-514: the invoice's document, the company's refunds — the owner's —
   * and its capabilities' durations (every member's), with that company's
   * WEB_TENANT.
   */

  /**
   * `GET /tenants/{tenantId}/billing/invoices/{invoiceId}/document` — 200
   * `application/pdf`, answered as its type, its readable disposition and its
   * bytes; a refusal rejects as every other route's does.
   */
  getInvoiceDocument(bearer: string | null, tenantId: string, invoiceId: string, signal: AbortSignal): Promise<DocumentAnswer>;
  /** `GET /tenants/{tenantId}/billing/refunds?cursor&limit` — 200 `RefundPage`. */
  requestFullSubscriptionRefund(bearer: string | null, tenantId: string, input: FullRefundInput, idempotencyKey: string): Promise<unknown>;
  listRefunds(bearer: string | null, tenantId: string, params: ListRefundParams, signal: AbortSignal): Promise<unknown>;
  /** `GET /tenants/{tenantId}/billing/disputes?cursor&limit` — 200 `DisputePage` (TAS-516), the owner's. */
  listDisputes(bearer: string | null, tenantId: string, params: ListCompanyPageParams, signal: AbortSignal): Promise<unknown>;
  /** `GET /tenants/{tenantId}/capabilities` — 200 `Capabilities`. */
  getTenantCapabilities(bearer: string | null, tenantId: string, signal: AbortSignal): Promise<unknown>;

  /*
   * The company's plan change, renewal and automatic payments (TAS-515), the
   * owner's only, with that company's WEB_TENANT. Every one carries the
   * caller's `Idempotency-Key` and `If-Match: "{Subscription.version}"`.
   */

  /** `POST /tenants/{tenantId}/billing/plan-changes` `{planVersionId, currency, paymentMethod, confirmed: true}` — 200 `PlanChange`. */
  changeSubscriptionPlan(bearer: string | null, tenantId: string, input: ChangePlanInput, version: string, idempotencyKey: string): Promise<unknown>;
  /** `PUT /tenants/{tenantId}/billing/renewal-cancellation` `{confirmed: true}` — 200 `Subscription`. */
  cancelSubscriptionRenewal(bearer: string | null, tenantId: string, version: string, idempotencyKey: string): Promise<unknown>;
  /** `DELETE /tenants/{tenantId}/billing/renewal-cancellation`, no body — 200 `Subscription`. */
  resumeSubscriptionRenewal(bearer: string | null, tenantId: string, version: string, idempotencyKey: string): Promise<unknown>;
  /** `PUT /tenants/{tenantId}/billing/autopay` `{consent: false, confirmed: true}` — 200 `AutopayMandate`. */
  setAutopayConsent(bearer: string | null, tenantId: string, consent: false, version: string, idempotencyKey: string): Promise<unknown>;

  /** `GET /tenants/{tenantId}/projects/{projectId}/task-quota` with that company's WEB_TENANT — 200 `QuotaUsage` (TAS-528). */
  getProjectTaskQuota(bearer: string | null, tenantId: string, projectId: string, signal: AbortSignal): Promise<unknown>;
  /**
   * `POST /tenants/{tenantId}/projects/{projectId}/deletion` with that company's
   * WEB_TENANT, `Idempotency-Key`, `If-Match: "{version}"` and exactly
   * `{confirmed: true, confirmedProjectKey}` — 202 `Operation` (TAS-531).
   */
  deleteProjectIrreversibly(
    bearer: string | null,
    tenantId: string,
    projectId: string,
    version: string,
    confirmedProjectKey: string,
    idempotencyKey: string,
  ): Promise<unknown>;

  /*
   * The account's own credentials (TAS-527). Every one carries the caller's
   * `Idempotency-Key` and no `If-Match`; each body is the blueprint's fields
   * exactly, in its order (`src/api/accountCredentials.ts`).
   */

  /** `POST /auth/password-recovery` `{email}` — public (PUBLIC_AUTH), no credential; 202 `DeliveryAcknowledgement`. */
  requestPasswordRecovery(body: PasswordRecoveryRequestBody, idempotencyKey: string): Promise<unknown>;
  /** `POST /auth/password-recovery/complete` `{token, newPassword}` — no credential, the token is in the body; 204. */
  completePasswordRecovery(body: PasswordRecoveryCompleteBody, idempotencyKey: string): Promise<void>;
  /** `PUT /account/password` `{currentPassword, newPassword}` with WEB_GLOBAL; 204. */
  changeAccountPassword(bearer: string, body: PasswordChangeBody, idempotencyKey: string): Promise<void>;
  /** `POST /account/email-changes` `{newEmail, currentPassword?}` with WEB_GLOBAL; 201 `EmailChangeChallenge`. */
  requestAccountEmailChange(bearer: string, body: EmailChangeStartBody, idempotencyKey: string): Promise<unknown>;
  /**
   * `POST /account/email-changes/{challengeId}/resend` with WEB_GLOBAL, **no
   * body and no `Content-Type`** (any body, `{}` included, is the gateway's 400
   * on `body`); 201 `EmailChangeChallenge` (TAS-559).
   */
  resendAccountEmailChange(bearer: string, challengeId: string, idempotencyKey: string): Promise<unknown>;
  /** `POST /account/email-changes/confirm` `{challengeId, code}` with WEB_GLOBAL; 204. */
  confirmAccountEmailChange(bearer: string, body: EmailChangeConfirmBody, idempotencyKey: string): Promise<void>;

  /*
   * Deleting the account (TAS-508), with WEB_GLOBAL: the two commands carry
   * the caller's `Idempotency-Key`, each body the blueprint's fields exactly,
   * in its order (`src/api/accountDeletion.ts`). No abort signal on the
   * commands: an answer that left is never cut off by the tab moving on.
   */

  /** `GET /account/deletion-prerequisites` with WEB_GLOBAL; 200 `DeletionPrerequisites`. */
  getAccountDeletionPrerequisites(bearer: string): Promise<unknown>;
  /** `POST /account/deletion-challenges` `{channel}` with WEB_GLOBAL; 201 `AccountDeletionChallengeDto`. */
  createAccountDeletionChallenge(bearer: string, body: DeletionChallengeBody, idempotencyKey: string): Promise<unknown>;
  /** `POST /account/deletion` `{challengeId, code, confirmed}` with WEB_GLOBAL; 202 `Operation`. */
  deleteAccount(bearer: string, body: DeleteAccountBody, idempotencyKey: string): Promise<unknown>;

  /*
   * The company's work export (TAS-505), with that company's WEB_TENANT.
   */

  /** `POST /tenants/{tenantId}/exports` `{includeAttachments, format: "JSON_ZIP"}`, in that order, with the key — 202 `Export`. */
  createTenantExport(bearer: string | null, tenantId: string, input: CreateExportInput, idempotencyKey: string): Promise<unknown>;
  /** `GET /tenants/{tenantId}/exports/{exportId}` — 200 `Export`. */
  getTenantExport(bearer: string | null, tenantId: string, exportId: string, signal: AbortSignal): Promise<unknown>;
  /**
   * `GET /tenants/{tenantId}/exports/{exportId}/content` — 200 `application/zip`,
   * the whole body as a `Blob`; `onProgress` hears the bytes received so far.
   * A refusal is a Problem; a body that cannot be read to its end rejects with
   * no status, as an answer that never came does.
   */
  downloadTenantExport(
    bearer: string | null,
    tenantId: string,
    exportId: string,
    signal: AbortSignal,
    onProgress?: (received: number) => void,
  ): Promise<Blob>;

  /**
   * `GET /tenants/{tenantId}/activity?limit&actorUserId&kind…&cursor` with that
   * company's WEB_TENANT — 200 `ActivityPage`, the admins' and the owner's read
   * (TAS-524; proposed on TAS-523, not in the blueprint). `kind` goes repeated,
   * sorted and de-duplicated (`activitySearch`).
   */
  listTenantActivity(bearer: string | null, tenantId: string, params: ListTenantActivityParams, signal: AbortSignal): Promise<unknown>;

  /*
   * Accepting a company invitation (TAS-503): both public (`security: []`),
   * both with an `Idempotency-Key`. The status comes back beside the body,
   * because only a 200 is an answer (TAS-336 A135, answered at `13e240d2`).
   */

  /** `POST /tenant-invitations/preview` `{token}`, never with a credential. */
  previewTenantInvitation(token: string, idempotencyKey: string, signal: AbortSignal): Promise<InvitationAnswer>;
  /**
   * `POST /tenant-invitations/accept` with the body exactly as given — the
   * account's WEB_GLOBAL for an existing identity, `null` (no Authorization)
   * for a new one.
   */
  acceptTenantInvitation(bearer: string | null, body: AcceptTenantInvitationBody, idempotencyKey: string): Promise<InvitationAnswer>;

  /**
   * `POST /account/tenant-tokens` `{tenantId, name, scopes, expiresInDays}`, in
   * that order, with that company's WEB_TENANT and the caller's
   * `Idempotency-Key` — 201 `PersonalTokenCreated` (TAS-509).
   */
  createTenantPersonalToken(bearer: string | null, body: TenantPersonalTokenBody, idempotencyKey: string): Promise<unknown>;

  /**
   * `POST /auth/tenant-oauth-consents` `{tenantId, authorizationRequestId}`, in
   * that order and nothing else — the gateway's `TenantOAuthConsentRequestDto`
   * is `additionalProperties: false` with those two fields at develop
   * `51aeb232` (TAS-556, B1): the server takes the client and the scopes from
   * the authorization request itself — with that company's WEB_TENANT and the
   * caller's `Idempotency-Key` — 201 `TenantOAuthConsentResultDto` (TAS-544).
   * Answers the body and the response's `X-Request-Id` (`null` when there was
   * none), so a 201 that fails the answer check still names itself.
   */
  approveTenantOAuthGrant(
    bearer: string | null,
    body: TenantOAuthConsentBody,
    idempotencyKey: string,
  ): Promise<{ body: unknown; requestId: string | null }>;
}

/**
 * `TenantOAuthConsentRequestDto` as the session layer hands it to a transport:
 * exactly these two fields, in the contract's order (develop `51aeb232`,
 * TAS-556) — any other key is refused 400 by the gateway.
 */
export interface TenantOAuthConsentBody {
  tenantId: string;
  authorizationRequestId: string;
}

/** `PersonalTokenRequest` as the session layer hands it to a transport: built field by field, in the blueprint's order. */
export interface TenantPersonalTokenBody {
  tenantId: string;
  name: string;
  scopes: AccessTokenScopes;
  expiresInDays: number;
}

/** `AccessSession` as this layer reads it: the four strings it needs, `tenantId` only on a company session. */
export interface AccessSession {
  sessionId: string;
  userId: string;
  tenantId: string | null;
  accessToken: string;
  refreshToken: string;
  mfaVerified: boolean;
  administrative: boolean;
}

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/** An `AccessSession`, or `null` for an answer that does not hold one. `tokenType` and `expiresIn` are not needed. */
export function toAccessSession(wire: unknown): AccessSession | null {
  if (typeof wire !== "object" || wire === null) return null;
  const row = wire as Record<string, unknown>;
  const sessionId = text(row.sessionId);
  const userId = text(row.userId);
  const accessToken = text(row.accessToken);
  const refreshToken = text(row.refreshToken);
  if (sessionId === null || userId === null || accessToken === null || refreshToken === null) return null;
  if (row.mfaVerified !== undefined && typeof row.mfaVerified !== "boolean") return null;
  if (row.administrative !== undefined && typeof row.administrative !== "boolean") return null;
  const tenantId = text(row.tenantId);
  const administrative = row.administrative === true;
  const mfaVerified = row.mfaVerified === true;
  if (administrative && (!mfaVerified || tenantId === null)) return null;
  return { sessionId, userId, tenantId, accessToken, refreshToken, mfaVerified, administrative };
}

/**
 * `LoginResult` is `AccessSession | MfaChallenge` with no discriminator; the
 * challenge is the one with a `challengeId` and no `accessToken`.
 */
export function isMfaChallenge(wire: unknown): boolean {
  if (typeof wire !== "object" || wire === null) return false;
  const row = wire as Record<string, unknown>;
  return text(row.challengeId) !== null && row.accessToken === undefined;
}

interface AccountRecord {
  v: 1;
  /** Absent only in a record written before assurance was retained. */
  mfaVerified?: boolean;
  userId: string;
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  /** The key of a rotation that was sent and not yet answered: the retry must send it again. */
  pending?: { key: string };
}

interface TabRecord {
  v: 1;
  accountSessionId?: string;
  mfaVerified?: boolean;
  administrative?: boolean;
  tabId: string;
  userId: string;
  tenantId: string;
  tenantName: string | null;
  tenantSessionId: string;
  accessToken: string;
  refreshToken: string;
  pending?: { key: string };
}

const pendingOf = (value: unknown): { key: string } | undefined => {
  if (typeof value !== "object" || value === null) return undefined;
  const key = text((value as Record<string, unknown>).key);
  return key === null ? undefined : { key };
};

function toAccountRecord(value: unknown): AccountRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const row = value as Record<string, unknown>;
  const userId = text(row.userId);
  const sessionId = text(row.sessionId);
  const accessToken = text(row.accessToken);
  const refreshToken = text(row.refreshToken);
  if (row.v !== 1 || userId === null || sessionId === null || accessToken === null || refreshToken === null) return null;
  const pending = pendingOf(row.pending);
  return { v: 1, userId, sessionId, accessToken, refreshToken, ...(typeof row.mfaVerified === "boolean" ? { mfaVerified: row.mfaVerified } : {}), ...(pending ? { pending } : {}) };
}

function toTabRecord(value: unknown): TabRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const row = value as Record<string, unknown>;
  const tabId = text(row.tabId);
  const userId = text(row.userId);
  const tenantId = text(row.tenantId);
  const tenantSessionId = text(row.tenantSessionId);
  const accessToken = text(row.accessToken);
  const refreshToken = text(row.refreshToken);
  if (
    row.v !== 1 ||
    tabId === null ||
    userId === null ||
    tenantId === null ||
    tenantSessionId === null ||
    accessToken === null ||
    refreshToken === null
  ) {
    return null;
  }
  const pending = pendingOf(row.pending);
  return {
    v: 1,
    tabId,
    userId,
    tenantId,
    tenantName: text(row.tenantName),
    tenantSessionId,
    ...(text(row.accountSessionId) ? { accountSessionId: text(row.accountSessionId)! } : {}),
    accessToken,
    refreshToken,
    ...(typeof row.mfaVerified === "boolean" ? { mfaVerified: row.mfaVerified } : {}),
    ...(typeof row.administrative === "boolean" ? { administrative: row.administrative } : {}),
    ...(pending ? { pending } : {}),
  };
}

const abortError = () => new DOMException("The lock request was aborted", "AbortError");

/**
 * An in-page lock manager with `navigator.locks`' semantics for what this file
 * uses: exclusive, first come first served, a waiting request abortable by its
 * signal. The fallback where the browser has none (jsdom, older engines) — and
 * there it cannot coordinate tabs, which is the residual risk the guard named;
 * shared between two clients it *is* the browser's manager, which is how the
 * unit tests stand in two tabs.
 */
export function createLocalLockManager(): LockManagerLike {
  const held = new Set<string>();
  const waiting = new Map<string, Array<() => void>>();
  return {
    request<T>(name: string, options: { signal?: AbortSignal }, callback: () => Promise<T> | T): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const grant = () => {
          held.add(name);
          Promise.resolve()
            .then(callback)
            .then(resolve, reject)
            .finally(() => {
              held.delete(name);
              waiting.get(name)?.shift()?.();
            });
        };
        const { signal } = options;
        if (signal?.aborted) {
          reject(abortError());
          return;
        }
        if (!held.has(name)) {
          grant();
          return;
        }
        const queue = waiting.get(name) ?? [];
        waiting.set(name, queue);
        const onAbort = () => {
          const index = queue.indexOf(take);
          if (index >= 0) queue.splice(index, 1);
          reject(abortError());
        };
        const take = () => {
          signal?.removeEventListener("abort", onAbort);
          grant();
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        queue.push(take);
      });
    },
  };
}

/** `navigator.locks` when the browser has it, the in-page manager otherwise. */
export function defaultLockManager(): LockManagerLike {
  const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  if (!locks) return createLocalLockManager();
  return {
    request: <T>(name: string, options: { signal?: AbortSignal }, callback: () => Promise<T> | T) =>
      locks.request(name, options, () => callback()) as Promise<T>,
  };
}

const randomKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `taska-${Date.now()}-${Math.random().toString(16).slice(2)}`;

interface Epoch {
  readonly value: number;
  readonly controller: AbortController;
}

const newEpoch = (value: number): Epoch => ({ value, controller: new AbortController() });

/** A leave whose answer never came (`WebSessionClient.lostLeaves`). */
interface LostLeave {
  tenantId: string;
  /** The company session it was sent with: only that session's refusals can say it was applied. */
  tenantSessionId: string;
  /** The number of the last request sent when it was recorded: a 2xx of a later one proves the session still works. */
  after: number;
}

interface Owned {
  record: TabRecord;
  release: () => void;
}

/** Refusals that close the tab's company wherever they come from (§5). */
export const CLOSING_CODES: ReadonlySet<string> = new Set([
  "MEMBERSHIP_INACTIVE",
  "TENANT_NOT_FOUND",
  "TENANT_REQUIRED",
  "TENANT_MISMATCH",
]);

/**
 * The restrictions whose content refusal keeps the company (TAS-504,
 * api-contract-guard B2): a pause and a block close the company's projects,
 * not the company — Settings or the Company zone (§5.10), its own reads and
 * the owner's Resume in Company › General go on with the same session
 * (DESIGN.md §4.35).
 */
const CONTENT_CLOSING_REASONS: readonly string[] = ["OWNER_PAUSE", "PLATFORM_BLOCK"];

const closesContentOnly = (reasons: readonly string[]) => reasons.some((reason) => CONTENT_CLOSING_REASONS.includes(reason));

/**
 * What a request is, for the refusal rules: `read` — a GET, whose
 * `CAPABILITY_DISABLED` is an answer about the company (§4.35); `content` — a
 * read of the company's projects, whose success lifts a pause's or a block's
 * mark (TAS-504). The REST leg marks every GET a read and only the project
 * routes content; the mock, its `tenant-read` routes both.
 */
export interface RequestOptions {
  /** Frozen actor of an administrative command, checked at bearer selection and retry. */
  expectedAccountId?: string;
  /** An account's own route inside a company: a refusal for want of membership does not close an administrator's company. */
  membershipBound?: boolean;
  read?: boolean;
  content?: boolean;
  /** Confirmation flows may veto a fresh company selection after their original family changed. */
  canReselect?: () => boolean;
}

/** Something that never got an answer from a server: no HTTP status (`fetch`'s `TypeError`, an abort). */
const isTransportFailure = (error: unknown) => apiErrorFacts(error).status === null;

/** The account family is gone — refused, or replaced by another account. Internal; callers turn it into closure. */
class AccountGone extends Error {
  constructor(readonly refused: boolean) {
    super(refused ? "The account session could not be renewed" : "The account session was replaced");
    this.name = "AccountGone";
  }
}

type RotateOutcome = "rotated" | "unreachable" | "refused" | "replaced";
type RenewOutcome = "renewed" | "unreachable" | "closed";

export interface WebSessionDeps {
  transport: B2bTransport;
  local: Storage;
  session: Storage;
  locks?: LockManagerLike;
  newKey?: () => string;
  ownershipWaitMs?: number;
  /** Where `storage` events arrive — `window` in a browser; `null` listens to none. */
  events?: Pick<EventTarget, "addEventListener" | "removeEventListener"> | null;
  /** Which payment-page addresses a `Checkout` may carry (TAS-513): `https:` only unless the mock says otherwise. */
  redirectPolicy?: RedirectPolicy;
  /** The product's (`PRODUCT_WEB_SESSION`) unless given — Taska Admin's is its own (TAS-510, B-2). */
  profile?: WebSessionProfile;
  /** `SIGN_OUT_BOUND_MS` unless given — a test's shorter bound. */
  signOutBoundMs?: number;
}

/** Which credential a request goes with: none (a public route), or the tab's (WEB_TENANT in a company, else WEB_GLOBAL). */
export type RequestCredential = "none" | "session";

export class WebSessionClient {
  private readonly transport: B2bTransport;
  private readonly profile: WebSessionProfile;
  private readonly redirectPolicy: RedirectPolicy;
  private readonly local: Storage;
  private readonly session: Storage;
  private readonly locks: LockManagerLike;
  private readonly newKey: () => string;
  private readonly ownershipWaitMs: number;
  private readonly signOutBoundMs: number;
  /**
   * Sign-outs asked of this tab and not finished (TAS-592), each with the
   * account session it ends and its 8 seconds: while one is out, the account
   * going — by this tab's own drop, or by another tab's — is no expiry to
   * announce; the reader asked to leave.
   */
  private readonly signOuts = new Set<{ account: AccountRecord | null; readonly bound: AbortController }>();
  /** This document's own id — kept by a reload (the record's), replaced in a duplicate. */
  private readonly documentTabId: string;

  private epoch: Epoch = newEpoch(0);
  /** Moves with the account only (sign-in, sign-out, expiry, another account) — what the company list is guarded by. */
  private accountEpoch: Epoch = newEpoch(0);
  private owned: Owned | null = null;
  private view: Workspace | null = null;
  private accountUserId: string | null;
  private accountFamilyId: string | null;
  private contextVersion = 0;
  private accountAssurance: boolean | undefined;
  private readonly restoring: Promise<void>;
  /** The tab record's company while `restore()` has not finished: the company the tab is already in. */
  private restoringTenantId: string | null = null;
  /** The company a switch has been asked for and not finished — one transition per company at a time. */
  private entering: { tenantId: string; promise: Promise<Workspace> } | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private renewing: { promise: Promise<RenewOutcome>; guards: Set<() => boolean> } | null = null;
  private rotating: Promise<RotateOutcome> | null = null;
  private readonly names = new Map<string, string>();
  /** The companies of the reader's own list as last read (`listTenants`) — never the platform directory's. */
  private readonly memberOf = new Set<string>();
  /**
   * The company this tab is leaving (TAS-502, api-contract-guard B6), from
   * `leaveTenant`'s send until its company session is released: a closing
   * refusal meanwhile — the server may already have removed the reader —
   * closes nothing and draws no §4.35; it rejects its own request.
   */
  private leaving: string | null = null;
  /**
   * Leaves whose answer never came — no status, 408 or 5xx; never a 429, which
   * says the leave was not taken (api-contract-guard M4) — by key, with the
   * company and **the company session** they were sent with, and the number of
   * the last request sent before the answer was lost. While one is open, a
   * refusal of that same session saying the reader is no longer in the company
   * means the leave was applied: released as left, never closed (B-1).
   *
   * How long one lives (release-reviewer R2-M1): until the leave is answered
   * — 202, or a definite refusal (a 429 keeps it); until any later request of
   * that session is answered 2xx, which proves it still works and so the leave
   * did not apply; and until the account changes. A new session of the
   * company — a switch away and back, a successful re-selection — never
   * matches it.
   */
  private readonly lostLeaves = new Map<string, LostLeave>();
  /** Every request a company session sends is numbered, so a 2xx can tell whether it was sent after a leave was lost. */
  private sent = 0;
  /**
   * Set while a leave is out, when the re-selection behind a refused renewal
   * of its session was itself refused «no longer a member» — the one 401 that
   * counts as «left» on a retry (ruling 2b; not an unreachable refresh, L-a).
   */
  private leaveRefusedBySelection: string | null = null;
  /**
   * The account deletion whose answer never came (TAS-559, guard 3.5): the
   * bearer it went with, for its challenge and code, in memory only. The
   * server replays a deletion by that bearer's digest, the challenge and the
   * code before it looks at the session, so the retry of the same press sends
   * exactly this bearer — not a renewed one, which it would answer 404 once
   * the first press made an operation. Let go on a 202, a definite refusal,
   * and whenever the account's epoch moves (sign-out, another account, an
   * expiry).
   */
  private lostDeletion: { userId: string; bearer: string; challengeId: string; code: string } | null = null;
  /**
   * A verify of an admin's sign-in code whose answer never came — no status,
   * a 408 or a 5xx (TAS-510, B-1) — with its key, for that code only, in
   * memory only, as `lostDeletion` keeps its own. The same code pressed again
   * goes with the same key; another code with a new one. While it is held, a
   * 401 of that challenge may be the lost press's own success or its spent
   * attempt, and is `AdminMfaUnconfirmedError`. Let go on a session, on the
   * next `signIn` (a new start: the code step began again) and whenever the
   * account's epoch moves.
   */
  private lostVerify: { challengeId: string; code: string; key: string } | null = null;
  /** A resend whose answer never came, with its key (B-1): the next press of the same challenge sends it again. */
  private lostResend: { challengeId: string; key: string } | null = null;
  private readonly expired = new SessionExpiredSignal();
  private readonly changeListeners = new Set<() => void>();
  /** `onAccountChanged` (TAS-527). */
  private readonly accountListeners = new Set<() => void>();
  private readonly closed = new WorkspaceClosedSignal<WorkspaceClosedEvent>();
  private readonly pending = new WorkspaceClosedSignal<WorkspacePendingEvent>();
  private readonly left = new WorkspaceClosedSignal<WorkspaceLeftEvent>();
  private readonly restrictedSignal = new WorkspaceClosedSignal<WorkspaceRestrictedEvent>();
  /**
   * The company whose project content a read found closed by a pause or a
   * block (TAS-504, B2) — kept across a re-entry of the same company, lifted by
   * a `Tenant` answer without those reasons or a content read that succeeded,
   * and by anything that takes the company from the tab.
   */
  private restriction: { tenantId: string } | null = null;

  constructor(deps: WebSessionDeps) {
    this.transport = deps.transport;
    this.profile = deps.profile ?? PRODUCT_WEB_SESSION;
    this.redirectPolicy = deps.redirectPolicy ?? httpsOnly;
    this.local = deps.local;
    this.session = deps.session;
    this.locks = deps.locks ?? defaultLockManager();
    this.newKey = deps.newKey ?? randomKey;
    this.ownershipWaitMs = deps.ownershipWaitMs ?? OWNERSHIP_WAIT_MS;
    this.signOutBoundMs = deps.signOutBoundMs ?? SIGN_OUT_BOUND_MS;
    this.documentTabId = this.newKey();
    const initialAccount = this.readAccount();
    this.accountUserId = initialAccount?.userId ?? null;
    this.accountFamilyId = initialAccount?.sessionId ?? null;
    this.accountAssurance = initialAccount?.mfaVerified;
    deps.events?.addEventListener("storage", this.onStorage);
    deps.events?.addEventListener("pagehide", this.onPageHide);
    deps.events?.addEventListener("pageshow", this.onPageShow);
    const tab = this.readTab();
    this.restoringTenantId = tab !== null && tab.userId === this.accountUserId ? tab.tenantId : null;
    // At once, so the ownership wait starts with the page rather than with the
    // first request; every request and transition waits for it.
    this.restoring = this.restore()
      .catch(() => undefined)
      .finally(() => {
        this.restoringTenantId = null;
      });
  }

  /* ---------------------------------------------------------------- account */

  /** The tab holds an account session — not "the server still accepts it". */
  hasSession(): boolean {
    return this.readAccount() !== null;
  }

  onSessionExpired(listener: () => void): () => void {
    return this.expired.subscribe(listener);
  }

  signIn(input: LoginInput): Promise<SignInResult> {
    return this.serialize(async (): Promise<SignInResult> => {
      await this.restoring;
      // A new start: whatever an earlier code step lost is not this one's (TAS-510).
      this.lostVerify = null;
      this.lostResend = null;
      // 403 `MFA_REQUIRED` rejects as it came (TAS-510, guard §5): a role
      // changed between the password and the answer — «sign in again», never
      // the code step, which only a challenge opens.
      const answer = await this.transport.startWebSession(input, this.newKey());
      if (isMfaChallenge(answer)) {
        const challenge = toAdminMfaChallenge(answer);
        if (challenge === null) throw new MalformedAnswerError();
        return { status: "ADMIN_MFA_REQUIRED", challenge };
      }
      const session = toAccessSession(answer);
      if (session === null || session.tenantId !== null) throw new MalformedAnswerError();
      this.takeAccountSession(session);
      return { status: "SIGNED_IN", userId: session.userId };
    });
  }

  /**
   * TAS-510: a GLOBAL_ADMIN's emailed code (B-1). The key is the lost press's
   * when the same code of the same challenge is pressed again after an answer
   * that never came; else a new one. 200 opens the account session as
   * `signIn` does. A 401 after an unknown outcome is
   * `AdminMfaUnconfirmedError`. A public route: its 401 is its own refusal,
   * never a renewal or `onSessionExpired`.
   */
  verifyAdminMfa(challengeId: string, code: string): Promise<SignInResult> {
    return this.serialize(async (): Promise<SignInResult> => {
      await this.restoring;
      const lost = this.lostVerify;
      // The same code of the same challenge after an answer that never came: the same key, so the server answers it once.
      const again = lost !== null && lost.challengeId === challengeId && lost.code === code;
      const key = lost !== null && again ? lost.key : this.newKey();
      let answer: unknown;
      try {
        answer = await this.transport.verifyAdminMfa(challengeId, code, key);
      } catch (error) {
        if (adminMfaOutcomeUnknown(error)) {
          this.lostVerify = { challengeId, code, key };
          throw error;
        }
        // A 401 with no reason to a key the server has seen — an older server
        // — leaves it unknown whether the lost press signed in or spent an
        // attempt, and says so (DESIGN.md §4.58) for as long as the same code
        // is sent. Since develop `38459ba2` the lost success is 409
        // `MFA_ALREADY_VERIFIED` and a lost refusal names its reason (TAS-592).
        if (again && apiErrorFacts(error).status === 401 && adminMfaChallengeReason(error) === null) {
          throw new AdminMfaUnconfirmedError(apiErrorFacts(error).requestId);
        }
        this.lostVerify = null;
        throw error;
      }
      this.lostVerify = null;
      const session = toAccessSession(answer);
      if (session === null || session.tenantId !== null) throw new MalformedAnswerError();
      this.takeAccountSession(session);
      return { status: "SIGNED_IN", userId: session.userId };
    });
  }

  /** TAS-510: a new code inside the same challenge — a new key per press, the lost press's after an answer that never came. */
  resendAdminMfa(challengeId: string): Promise<AdminMfaChallenge> {
    return this.serialize(async (): Promise<AdminMfaChallenge> => {
      await this.restoring;
      const key = this.lostResend !== null && this.lostResend.challengeId === challengeId ? this.lostResend.key : this.newKey();
      let answer: unknown;
      try {
        answer = await this.transport.resendAdminMfa(challengeId, key);
      } catch (error) {
        this.lostResend = adminMfaOutcomeUnknown(error) ? { challengeId, key } : null;
        throw error;
      }
      this.lostResend = null;
      const challenge = toAdminMfaChallenge(answer);
      if (challenge === null || challenge.challengeId !== challengeId) throw new MalformedAnswerError();
      return challenge;
    });
  }

  /**
   * The account session an answer opened — `signIn`'s and `verifyAdminMfa`'s
   * alike — over whatever this tab held: its company dropped (and revoked with
   * the account it was made with), and, in the product, the previous account's
   * exports forgotten and the legacy pair deleted (B8).
   */
  private takeAccountSession(session: AccessSession): void {
    const previous = this.readAccount();
    const owned = this.owned;
    this.moveAccountEpoch(this.accountUserId === null);
    if (owned) {
      this.dropOwned();
      if (previous) void this.revokeQuietly(owned.record.tenantSessionId, previous, false);
    }
    this.removeTab();
    if (this.profile.companies) {
      // Another account over a live one is the account's boundary too (TAS-505, §4.46 «Память»):
      // the exports this browser remembers were the previous account's.
      if (previous !== null && previous.userId !== session.userId) forgetAllTenantExportRecords(this.local);
      this.removeItem(this.local, LEGACY_ACCESS_TOKEN_KEY);
      this.removeItem(this.local, LEGACY_REFRESH_TOKEN_KEY);
    }
    this.writeAccount({
      v: 1,
      userId: session.userId,
      sessionId: session.sessionId,
      mfaVerified: session.mfaVerified,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
    });
    this.accountUserId = session.userId;
    this.accountFamilyId = session.sessionId;
    this.notifyChange();
  }

  /**
   * Log out (TAS-592, DESIGN.md §4.59 R1–R2): the account session is ended on
   * the server — one `DELETE /auth/web-sessions/current` with the account's
   * bearer, never a company's, whose 204 ends every company session made
   * under it as well, so none is revoked on its own — and then everything
   * this browser holds for the account is dropped, **whatever the answer**: a
   * sign-out never leaves the reader inside. With no company selected it is
   * the same request.
   *
   * The epochs move at the call, not when the queue reaches it: a company
   * switch in flight answers `WorkspaceClosedError`, as does whatever the tab
   * asked meanwhile, unsent. The record stays while the request is out, so
   * the page can say it is in flight — and goes at once with a page that is
   * left meanwhile (`onPageHide`); a sibling tab learns of the end from
   * the record going (`storage`), when the server has already ended its
   * company session, so its late 401s find no account to renew with and end
   * in the expired-session branch.
   *
   * A 401 is an expired access token, as for any account command: one
   * rotation under the lock, then the same `DELETE` with the same key; a
   * refused rotation means the session is gone already — as quiet as a 204.
   * No status, the 8-second bound (`SIGN_OUT_BOUND_MS`), a 408, a 5xx, a 403,
   * a 404 and the rest are `unconfirmed`, with the gateway's request id when
   * it answered (R2). Never retried: nothing is left to retry with.
   *
   * The bound counts from the press, the wait for a hung switch included: out
   * of time there, the records go and the caller is answered all the same.
   * The queue keeps its order — what is asked next still waits for the switch,
   * which finds no account when it answers, as after another tab's sign-out.
   */
  signOut(expectedAccountId?: string): Promise<SignOutResult> {
    const account = this.readAccount();
    if (expectedAccountId !== undefined && (!account || account.userId !== expectedAccountId || account.sessionId !== this.accountFamilyId)) return Promise.resolve(SIGNED_OUT);
    const bound = new AbortController();
    const asked = { account, bound };
    this.signOuts.add(asked);
    // Cancel old requests now; the local logout UI owns this transition until its result.
    this.moveAccountEpoch(true);
    const timer = setTimeout(() => bound.abort(), this.signOutBoundMs);
    const ended = this.serialize(async (): Promise<SignOutResult> => {
      await this.restoring;
      if (bound.signal.aborted) return SIGNED_OUT;
      // The asked session's pair may have been rotated in the wait. Another session there is a newer sign-in's
      // (another tab's), and not the one asked to end.
      const held = this.readAccount();
      if (held === null || asked.account === null || held.sessionId === asked.account.sessionId) asked.account = held;
      try {
        return asked.account === null ? SIGNED_OUT : await this.endAccountSession(asked.account, bound.signal);
      } finally {
        if (!bound.signal.aborted) this.dropSignedOut(asked.account);
      }
    });
    return untilAborted(ended, bound.signal)
      .catch((error: unknown): SignOutResult => {
        this.dropSignedOut(asked.account);
        return { unconfirmed: { requestId: apiErrorFacts(error).requestId } };
      })
      .finally(() => {
        clearTimeout(timer);
        this.signOuts.delete(asked);
      });
  }

  /** `DELETE /auth/web-sessions/current` for `account`, within the sign-out's bound — what it confirmed. */
  private async endAccountSession(account: AccountRecord, bound: AbortSignal): Promise<SignOutResult> {
    const key = this.newKey();
    const unconfirmed = (error: unknown): SignOutResult => ({ unconfirmed: { requestId: apiErrorFacts(error).requestId } });
    const send = (bearer: string) => untilAborted(this.transport.revokeWebSession(bearer, key, bound), bound);
    try {
      try {
        await send(account.accessToken);
        return SIGNED_OUT;
      } catch (error) {
        if (apiErrorFacts(error).status !== 401) return unconfirmed(error);
      }
      const outcome = await untilAborted(this.rotateAccount(account), bound);
      if (outcome === "unreachable") return { unconfirmed: { requestId: null } };
      // Refused: the session had ended already. Replaced: nothing of this account is left here to end it with.
      if (outcome !== "rotated") return SIGNED_OUT;
      const renewed = this.readAccount();
      // «Rotated» may also be another tab's new sign-in of the same account: a session nobody asked to end.
      if (renewed === null || renewed.sessionId !== account.sessionId) return SIGNED_OUT;
      try {
        await send(renewed.accessToken);
        return SIGNED_OUT;
      } catch (error) {
        return apiErrorFacts(error).status === 401 ? SIGNED_OUT : unconfirmed(error);
      }
    } catch (error) {
      // The bound: no answer within it, as no status.
      return unconfirmed(error);
    }
  }

  /**
   * Everything this browser holds for the account, dropped by a sign-out —
   * after the server's answer, or without one. Only for the session that was
   * signed out: another one in the record is another tab's sign-in since, and
   * it stays with what the browser keeps for its account. This tab lets go of
   * its own all the same, and holds that account from then on, as every tab of
   * the browser does (`onStorage`): `/login` finds a session and goes on into
   * it.
   */
  private dropSignedOut(account: AccountRecord | null): void {
    const held = this.readAccount();
    const newer = held !== null && held.sessionId !== account?.sessionId ? held : null;
    // The tab's own sign-out keeps its screens: whoever asked for it clears
    // what the account read, and a form that signs out on its way — an
    // invitation's activation — still has its answer to show. Another account
    // in the record takes the screens away.
    this.moveAccountEpoch(newer === null);
    if (this.owned) this.dropOwned();
    this.removeTab();
    if (this.profile.companies) {
      this.removeItem(this.session, TENANT_CREATION_KEY);
      // TAS-513: the account's payment attempts go with it (`taska.checkout.{userId}.*`).
      const userId = account?.userId ?? this.accountUserId;
      if (userId && userId !== newer?.userId) clearCheckoutAttempts(this.local, userId);
      // The exports this browser remembers are the account's (TAS-505, ruling 3).
      if (newer === null) forgetAllTenantExportRecords(this.local);
    }
    if (newer === null) {
      this.removeItem(this.local, this.profile.accountKey);
      if (this.profile.companies) clearLastCompany(this.local);
    }
    this.accountUserId = newer?.userId ?? null;
    this.accountFamilyId = newer?.sessionId ?? null;
    this.notifyChange();
  }

  /**
   * The page is going — closed, reloaded, left — while a sign-out is out
   * (TAS-592, §4.59 R1): its answer may never be read here, so the records go
   * now, and the next page opens signed out.
   */
  private readonly onPageHide = () => {
    for (const { account } of this.signOuts) this.dropSignedOut(account);
  };

  /**
   * Back from the browser's page cache with that sign-out still out: its
   * records went with `onPageHide`, so nothing is waited for any more — it is
   * answered unconfirmed at once, and the page goes to its sign-in.
   */
  private readonly onPageShow = (event: Event) => {
    if (!(event as PageTransitionEvent).persisted) return;
    for (const { bound } of this.signOuts) bound.abort();
  };

  lastCompanyHint(): string | null {
    const account = this.profile.companies ? this.readAccount() : null;
    return account ? readLastCompany(this.local, account.userId) : null;
  }

  /** The held family, only while the browser still holds that same account and family. */
  currentAccountSessionId(): string | null {
    const account = this.readAccount();
    return account?.userId === this.accountUserId && account.sessionId === this.accountFamilyId ? this.accountFamilyId : null;
  }

  observedAccountId(): string | null { return this.readAccount()?.userId ?? null; }

  /** The account this tab holds a session for — moved by sign-in, sign-out, expiry and another tab's account (`notifyChange`). */
  currentAccountId(): string | null {
    return this.accountUserId;
  }

  accountContextVersion(): number { return this.contextVersion; }

  accountMfaVerified(): boolean {
    const record = this.readAccount();
    return record?.userId === this.accountUserId && record.sessionId === this.accountFamilyId && record.mfaVerified === true;
  }

  /* -------------------------------------------------------------- companies */

  async listTenants(params: ListTenantsParams = {}): Promise<TenantPage> {
    const epoch = this.accountEpoch;
    let page: TenantPage;
    try {
      page = toTenantPage(
        await this.withAccount((bearer) => this.transport.listTenants(bearer, params, epoch.controller.signal)),
      );
    } catch (error) {
      if (epoch !== this.accountEpoch) throw new WorkspaceClosedError();
      if (error instanceof AccountGone) {
        if (error.refused) this.expireAccount();
        throw new WorkspaceClosedError();
      }
      throw error;
    }
    if (epoch !== this.accountEpoch) throw new WorkspaceClosedError();
    if (params.cursor === undefined) this.memberOf.clear();
    for (const tenant of page.items) {
      this.memberOf.add(tenant.id);
      if (tenant.name !== null) this.names.set(tenant.id, tenant.name);
    }
    this.renameOwned();
    return page;
  }

  async listAdministrativeTenants(params: ListTenantsParams = {}): Promise<TenantPage> {
    const epoch = this.accountEpoch;
    try {
      const answer = await this.withAccount(bearer => this.transport.listAdministrativeTenants(bearer, params, epoch.controller.signal));
      if (epoch !== this.accountEpoch) throw new WorkspaceClosedError();
      if (typeof answer !== "object" || answer === null || !Array.isArray((answer as { items?: unknown }).items)) {
        throw new Error("The company directory response could not be verified.");
      }
      const row = answer as { items: unknown[]; nextCursor?: unknown };
      if (row.nextCursor !== undefined && row.nextCursor !== null &&
          (typeof row.nextCursor !== "string" || row.nextCursor.length === 0 || row.nextCursor.length > 2048)) {
        throw new Error("The company directory response could not be verified.");
      }
      if (row.items.some(item => typeof item !== "object" || item === null ||
          !Array.isArray((item as { restrictions?: unknown }).restrictions) ||
          ((item as { restrictions: unknown[] }).restrictions).some(value => typeof value !== "string" || value === ""))) {
        throw new Error("The company directory response could not be verified.");
      }
      const page = toTenantPage(answer);
      if (page.items.length !== row.items.length || new Set(page.items.map((item) => item.id)).size !== page.items.length ||
          (params.cursor !== undefined && page.nextCursor === params.cursor)) {
        throw new Error("The company directory response could not be verified.");
      }
      for (const tenant of page.items) if (tenant.name !== null) this.names.set(tenant.id, tenant.name);
      this.renameOwned();
      return page;
    } catch (error) {
      if (epoch !== this.accountEpoch) throw new WorkspaceClosedError();
      if (error instanceof AccountGone) {
        if (error.refused) this.expireAccount();
        throw new WorkspaceClosedError();
      }
      const code = refusalCode(error);
      if (code === "MFA_REQUIRED") { this.expireAccount(); throw new WorkspaceClosedError(); }
      if (apiErrorFacts(error).status === 403 && this.owned?.record.administrative === true) {
        this.closeWorkspace(this.owned, code ?? "SCOPE_DENIED", apiErrorFacts(error).requestId, [], null);
      }
      throw error;
    }
  }

  /**
   * The switch **begins when this is called**, not when the queue reaches it:
   * the epoch moves at once (aborting every request of the company being
   * left), and every request asked from then on is asked of `tenantId` — it
   * waits for the session and goes with it. That is what lets the shell
   * render the target company's screens, loading, in the frame of the click
   * (DESIGN.md §4.34), while nothing of the previous company can answer
   * them. A refused entry moves the epoch once more, so what waited is
   * discarded rather than sent with no company. Asked twice for the same
   * company, it is one transition and one answer.
   */
  enterCompany(tenantId: string): Promise<Workspace> {
    if (this.entering?.tenantId === tenantId) return this.entering.promise;
    if (this.companyInView() !== tenantId) this.moveEpoch();
    // Another company's pause says nothing about this one (TAS-504).
    if (this.restriction !== null && this.restriction.tenantId !== tenantId) this.liftRestriction();
    const started = this.epoch;
    // A sign-out asked while this switch is out (TAS-592, §4.59 R1) answers it `WorkspaceClosedError`.
    const accountEpoch = this.accountEpoch;
    // Only if no later switch has taken the epoch over since.
    const discardWaiting = () => {
      if (this.epoch === started) this.moveEpoch();
    };
    const promise = this.serialize(async (): Promise<Workspace> => {
      await this.restoring;
      const account = this.readAccount();
      if (account === null) {
        discardWaiting();
        throw new Error("There is no account session to enter a company with.");
      }
      const current = this.owned;
      if (current && current.record.tenantId === tenantId && current.record.userId === account.userId && this.view) {
        return this.view;
      }
      if (current) {
        this.dropOwned();
        void this.revokeQuietly(current.record.tenantSessionId);
      }
      this.notifyChange();
      try {
        await this.mint(tenantId, this.names.get(tenantId) ?? null);
      } catch (error) {
        discardWaiting();
        if (error instanceof AccountGone) {
          if (error.refused) this.expireAccount();
          throw new WorkspaceClosedError();
        }
        // The account's sign-in no longer carries its emailed code: only a new one opens a company, as in `reselect`.
        if (refusalCode(error) === "MFA_REQUIRED" && accountEpoch === this.accountEpoch && this.holds(account)) {
          this.expireAccount();
          throw new WorkspaceClosedError();
        }
        throw error;
      }
      this.notifyChange();
      if (this.view === null || accountEpoch !== this.accountEpoch) throw new WorkspaceClosedError();
      return this.view;
    });
    this.entering = { tenantId, promise };
    const done = () => {
      if (this.entering?.promise === promise) this.entering = null;
    };
    promise.then(done, done);
    return promise;
  }

  /** The tab's company as a new request would meet it: the one being entered, the one held, or the one being restored. */
  private companyInView(): string | null {
    return this.entering?.tenantId ?? this.owned?.record.tenantId ?? this.restoringTenantId;
  }

  /**
   * The tab's company once it is known — after a reload's or a duplicate's
   * restoration and any transition already asked for — or `null`.
   */
  async settleWorkspace(): Promise<Workspace | null> {
    await this.settled();
    return this.view;
  }

  leaveCompany(): Promise<void> {
    return this.serialize(async () => {
      await this.restoring;
      const owned = this.owned;
      this.moveEpoch();
      this.liftRestriction();
      if (owned) {
        this.dropOwned();
        void this.revokeQuietly(owned.record.tenantSessionId);
      }
      this.notifyChange();
    });
  }

  currentWorkspace(): Workspace | null {
    return this.view;
  }

  onWorkspaceChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  onWorkspaceClosed(listener: (event: WorkspaceClosedEvent) => void): () => void {
    return this.closed.subscribe(listener);
  }

  onWorkspacePending(listener: (event: WorkspacePendingEvent) => void): () => void {
    return this.pending.subscribe(listener);
  }

  onWorkspaceLeft(listener: (event: WorkspaceLeftEvent) => void): () => void {
    return this.left.subscribe(listener);
  }

  onWorkspaceRestricted(listener: (event: WorkspaceRestrictedEvent) => void): () => void {
    return this.restrictedSignal.subscribe(listener);
  }

  /** A read found the company's content closed by a pause or a block: the mark, said again with each refusal. */
  private markRestricted(tenantId: string, reasons: readonly string[], requestId: string | null): void {
    this.restriction = { tenantId };
    this.restrictedSignal.emit({ tenantId, restricted: true, reasons: [...reasons], requestId });
  }

  /** The mark lifted — said once, and only when there was one (for `tenantId`, when it is given). */
  private liftRestriction(tenantId?: string): void {
    const marked = this.restriction;
    if (marked === null || (tenantId !== undefined && marked.tenantId !== tenantId)) return;
    this.restriction = null;
    this.restrictedSignal.emit({ tenantId: marked.tenantId, restricted: false, reasons: [], requestId: null });
  }

  /* ------------------------------------------------ creating a company (TAS-501) */

  /** `GET /billing/plans`: public metadata, sent with no credential. */
  async listBillingPlans(params: ListBillingPlansParams = {}): Promise<PlanVersionPage> {
    return toPlanVersionPage(await this.call("none", (_bearer, signal) => this.transport.listBillingPlans(params, signal)));
  }

  /**
   * `POST /tenants` — **always the account session** (api-contract-guard B1):
   * from inside a company `call("session")` would send that company's session,
   * which the server refuses. Guarded by the account epoch, as the company list
   * is: a sign-out or another account meanwhile answers `WorkspaceClosedError`.
   * A 401 rotates the account family once and sends again — the same key and
   * the same body, because `send` is the same closure. The new company's name
   * is learnt here, so the tab that enters it next is not «This company».
   */
  async createTenant(input: CreateTenantInput, idempotencyKey: string): Promise<CreateTenantResult> {
    const epoch = this.accountEpoch;
    const body: CreateTenantInput = { name: input.name, planVersionId: input.planVersionId };
    let result: CreateTenantResult | null;
    try {
      result = toCreateTenantResult(
        await this.withAccount((bearer) => this.transport.createTenant(bearer, body, idempotencyKey)),
      );
    } catch (error) {
      if (epoch !== this.accountEpoch) throw new WorkspaceClosedError();
      if (error instanceof AccountGone) {
        if (error.refused) this.expireAccount();
        throw new WorkspaceClosedError();
      }
      throw error;
    }
    if (epoch !== this.accountEpoch) throw new WorkspaceClosedError();
    if (result === null) throw new Error("The creation answer held no company.");
    if (result.tenant.name !== null) this.names.set(result.tenant.id, result.tenant.name);
    return result;
  }

  /**
   * `GET /tenants/{tenantId}` with the tab's company session — the never-opened
   * card's read (DESIGN.md §4.37). An answer for another company is a failed
   * read, and nothing of it is learnt (TAS-512, api-contract-guard B3).
   */
  async getTenant(tenantId: string): Promise<Tenant> {
    const tenant = toTenant(await this.call("session", (bearer, signal) => this.transport.getTenant(bearer, tenantId, signal)));
    if (tenant === null) throw new Error("The answer held no company.");
    if (tenant.id !== tenantId) throw new ForeignCompanyAnswerError();
    this.learnTenant(tenant);
    return tenant;
  }

  /** `GET /tenants/{tenantId}/operations/{operationId}` with the tab's company session. */
  assertTenantDeletionContext(): void {
    if (this.owned?.record.administrative === true) throw new TenancyUnavailableError("company deletion in an administrative session");
    this.deletionAccount();
  }

  async createTenantDeletionChallenge(tenantId: string, channel: DeletionChannelName, key: string): Promise<TenantDeletionChallenge> {
    if (this.owned?.record.administrative === true) throw new TenancyUnavailableError("company deletion in an administrative session");
    const account = this.deletionAccount();
    let sent = false;
    try {
      const answer = await this.inCompany(tenantId, async bearer => {
        this.ensureDeletionAccount(account, sent);
        sent = true;
        try {
          return await this.transport.createTenantDeletionChallenge(bearer, tenantId, channel, key);
        } catch (error) {
          this.ensureDeletionAccount(account, sent);
          throw error;
        }
      }, { canReselect: () => this.holdsDeletionAccount(account) });
      this.ensureDeletionAccount(account, sent);
      return tenantDeletionChallenge(answer, channel);
    } catch (error) {
      if ((!sent && isWorkspaceClosed(error)) || !this.holdsDeletionAccount(account))
        throw new TenantDeletionContextChangedError(sent);
      throw error;
    }
  }

  async deleteTenant(tenantId: string, body: DeleteTenantBody, version: string, key: string, options: DeleteTenantOptions = {}): Promise<TenantOperation> {
    const request: DeleteTenantBody = { challengeId: body.challengeId, code: body.code, confirmed: true, confirmedName: body.confirmedName };
    if (this.owned?.record.administrative === true) throw new TenancyUnavailableError("company deletion in an administrative session");
    const account = this.deletionAccount();
    const userId = account.userId;
    const accountEpoch = this.accountEpoch;
    const companyEpoch = this.epoch;
    const source = this.owned;
    let requestSent = false;
    let accepted: TenantOperation | null = null;
    try {
      return await this.inCompany(tenantId, async bearer => {
        this.ensureDeletionAccount(account, requestSent);
        let wire: unknown;
        try {
          requestSent = true;
          wire = await this.transport.deleteTenant(bearer, tenantId, request, version, key);
        } catch (error) {
          // Record a definite first refusal before answerFor cuts off A's
          // epoch. A delayed 422 must not strand its actor in unknown forever.
          // After a previously lost response, however, this refusal cannot
          // disprove an earlier acceptance of the same frozen request.
          const status = apiErrorFacts(error).status;
          if (!options.afterUnknown && userId !== null && status !== null &&
              ([400, 403, 404, 409, 412, 422, 428, 429].includes(status) ||
                (status >= 500 && isDefiniteDeletionRefusal(error)))) {
            const record = readDeletion(this.local, userId, tenantId);
            if (record?.key === key) {
              try { forgetDeletion(this.local, record); } catch { /* Keep the conservative record when storage refuses. */ }
            }
          }
          this.ensureDeletionAccount(account, requestSent);
          throw error;
        }
        const op = tenantDeletionOperation(wire, tenantId);
        // A parallel read may have closed A, or the tab may now hold B. Keep
        // the actor's proven 202 before answerFor cuts off the company epoch.
        accepted = op;
        if (userId !== null) {
          const record = readDeletion(this.local, userId, tenantId);
          if (record?.key === key) rememberAcceptedDeletion(this.local, { ...record, operationId: op.id });
        }
        // Preserve the receipt above, but never let A's result act in a newer family.
        if (accountEpoch !== this.accountEpoch || !this.holdsDeletionAccount(account, true))
          throw new TenantDeletionContextChangedError(requestSent);
        if (source !== null && this.owned === source && this.epoch === companyEpoch) {
          this.moveEpoch();
          this.liftRestriction();
          this.dropOwned();
          if (userId !== null && readLastCompany(this.local, userId) === tenantId) clearLastCompany(this.local);
          void this.revokeQuietly(source.record.tenantSessionId);
          this.notifyChange();
        }
        return op;
      }, { canReselect: () => this.holdsDeletionAccount(account) });
    } catch (error) {
      if (accepted !== null && accountEpoch === this.accountEpoch && this.holdsDeletionAccount(account, true)) return accepted;
      if ((!requestSent && isWorkspaceClosed(error)) || !this.holdsDeletionAccount(account, accepted !== null))
        throw new TenantDeletionContextChangedError(requestSent);
      throw error;
    }
  }

  /** Pin only the destructive company flow; ordinary company requests keep their existing lifecycle. */
  private deletionAccount(): AccountRecord {
    const account = this.readAccount();
    if (account === null || account.userId !== this.accountUserId || account.sessionId !== this.accountFamilyId)
      throw new TenantDeletionContextChangedError(false);
    return account;
  }

  private holdsDeletionAccount(account: AccountRecord, allowDetached = false): boolean {
    const current = this.readAccount();
    return current === null ? allowDetached : current.userId === account.userId && current.sessionId === account.sessionId &&
      this.accountUserId === account.userId && this.accountFamilyId === account.sessionId;
  }

  private ensureDeletionAccount(account: AccountRecord, requestSent: boolean): void {
    if (!this.holdsDeletionAccount(account)) throw new TenantDeletionContextChangedError(requestSent);
  }

  async getTenantDeletionOperation(tenantId: string, operationId: string): Promise<TenantOperation> {
    // Account epoch, never the tab's WEB_TENANT (which may already belong to B).
    return tenantDeletionOperation(await this.accountCommand(bearer => this.transport.getTenantOperation(bearer, tenantId, operationId, new AbortController().signal)), tenantId, operationId);
  }

  async getTenantOperation(tenantId: string, operationId: string): Promise<TenantOperation> {
    const operation = toTenantOperation(
      await this.call("session", (bearer, signal) => this.transport.getTenantOperation(bearer, tenantId, operationId, signal)),
    );
    if (operation === null) throw new Error("The answer held no operation.");
    return operation;
  }

  /** `POST /tenants/{tenantId}/cancel-creation` with the tab's company session, the key and `If-Match`. */
  async cancelTenantCreation(tenantId: string, version: string, idempotencyKey: string): Promise<Tenant> {
    const tenant = toTenant(
      await this.call("session", (bearer) => this.transport.cancelTenantCreation(bearer, tenantId, version, idempotencyKey)),
    );
    if (tenant === null) throw new Error("The answer held no company.");
    this.learnTenant(tenant);
    return tenant;
  }

  /**
   * What a `Tenant` answer teaches the tab: its name, and — when it carries
   * neither a pause nor a block — that a content-closing mark on it is over
   * (TAS-504, DESIGN.md §4.35).
   */
  private learnTenant(tenant: Tenant): void {
    if (!closesContentOnly(tenant.restrictions)) this.liftRestriction(tenant.id);
    if (tenant.name === null) return;
    this.names.set(tenant.id, tenant.name);
    this.renameOwned();
  }

  /* -------------------------------- members, invitations and seats (TAS-502) */

  /*
   * api-contract-guard's pre-build design §1, §4 and B6, with the
   * orchestrator's rulings: every call goes with the tab's company session
   * (`call("session")`, `{read: true}` on the three reads), and only once the
   * tab holds **that** company — a call for another is refused here without a
   * request (`inCompany`), because sent it would be the server's 403
   * `TENANT_MISMATCH`, which closes the tab's own company. The key and
   * `If-Match` are the caller's: a retry of one intent sends the same ones.
   */

  async listTenantMembers(tenantId: string, params: ListCompanyPageParams = {}): Promise<MembershipPage> {
    return toMembershipPage(
      await this.inCompany(tenantId, (bearer, signal) => this.transport.listTenantMembers(bearer, tenantId, params, signal), {
        read: true,
      }),
    );
  }

  async setTenantMemberRole(
    tenantId: string,
    userId: string,
    role: KnownMembershipRole,
    version: string,
    idempotencyKey: string,
  ): Promise<Membership> {
    return this.membership(
      await this.inCompany(tenantId, (bearer) =>
        this.transport.setTenantMemberRole(bearer, tenantId, userId, role, version, idempotencyKey),
      ),
    );
  }

  async setTenantMemberState(
    tenantId: string,
    userId: string,
    state: "ACTIVE" | "SUSPENDED",
    version: string,
    idempotencyKey: string,
  ): Promise<Membership> {
    return this.membership(
      await this.inCompany(tenantId, (bearer) =>
        this.transport.setTenantMemberState(bearer, tenantId, userId, state, version, idempotencyKey),
      ),
    );
  }

  async removeTenantMember(tenantId: string, userId: string, version: string, idempotencyKey: string): Promise<TenantOperation> {
    return this.operation(
      await this.inCompany(tenantId, (bearer) => this.transport.removeTenantMember(bearer, tenantId, userId, version, idempotencyKey)),
    );
  }

  /**
   * `POST /tenants/{tenantId}/leave` — leaving the company on purpose (B6).
   * While it is out, a refusal that would close the company closes nothing
   * (`leaving`). Answered 202 with an operation that is not `FAILED`, the
   * tab's company session is released (`leaveCompany`) before this answers:
   * nothing of the company can be sent after it. An operation that is
   * `FAILED` is answered as it came, with the session kept.
   *
   * A leave whose answer never came is remembered by its key (`lostLeaves`).
   * Its retry with that key, from the same company session, is the same
   * success, answered `null`, when it is refused in a way that says the reader
   * is no longer a member (ruling 2b, by the code and never the status alone):
   * 403 `MEMBERSHIP_INACTIVE`, 404 `TENANT_NOT_FOUND`, or a 401 whose renewal
   * was refused and whose re-selection was refused «no longer a member» — not
   * a 401 whose refresh got no answer, which leaves the retry as open as it was
   * (L-a). A 429 keeps the record too; any other refusal, of a first leave or
   * of a retry, is that refusal and closes it.
   */
  async leaveTenant(tenantId: string, idempotencyKey: string): Promise<TenantOperation | null> {
    const session = this.owned?.record.tenantId === tenantId ? this.owned.record.tenantSessionId : null;
    const record = this.lostLeaves.get(idempotencyKey);
    const retry = record !== undefined && record.tenantId === tenantId && record.tenantSessionId === session;
    this.leaving = tenantId;
    this.leaveRefusedBySelection = null;
    let answer: unknown;
    try {
      answer = await this.inCompany(tenantId, (bearer) => this.transport.leaveTenant(bearer, tenantId, idempotencyKey));
    } catch (error) {
      if (!isWorkspaceClosed(error)) {
        const { status } = apiErrorFacts(error);
        const code = refusalCode(error);
        const refusedBySelection = status === 401 && session !== null && this.leaveRefusedBySelection === session;
        const gone = code === "MEMBERSHIP_INACTIVE" || code === "TENANT_NOT_FOUND" || refusedBySelection;
        if (retry && gone) {
          this.forgetLostLeaves(tenantId);
          await this.releaseLeft(tenantId);
          return null;
        }
        const unanswered = status === null || status === 408 || (status !== null && status >= 500);
        // A 401 whose refresh got no answer says nothing either (L-a): the leave stays as open as it was.
        const unrenewed = status === 401 && retry && !refusedBySelection;
        if (session !== null && (unanswered || unrenewed)) {
          // Lost again, the record moves on to now: a request sent before this
          // loss — while the retry was out — proves nothing by its 2xx (N2).
          this.lostLeaves.set(idempotencyKey, { tenantId, tenantSessionId: session, after: this.sent });
        } else if (status !== 429) {
          this.lostLeaves.delete(idempotencyKey);
        }
      }
      if (this.leaving === tenantId) this.leaving = null;
      throw error;
    }
    this.forgetLostLeaves(tenantId);
    let operation: TenantOperation;
    try {
      operation = this.operation(answer);
    } catch (error) {
      if (this.leaving === tenantId) this.leaving = null;
      throw error;
    }
    if (operation.state === "FAILED") {
      if (this.leaving === tenantId) this.leaving = null;
      return operation;
    }
    await this.releaseLeft(tenantId);
    return operation;
  }

  private forgetLostLeaves(tenantId: string): void {
    for (const [key, record] of this.lostLeaves) if (record.tenantId === tenantId) this.lostLeaves.delete(key);
  }

  /** The record of a lost leave sent with this session of this company, if one is open. */
  private lostLeaveOf(owned: Owned): LostLeave | null {
    for (const record of this.lostLeaves.values()) {
      if (record.tenantId === owned.record.tenantId && record.tenantSessionId === owned.record.tenantSessionId) return record;
    }
    return null;
  }

  /** A 2xx of a request this session sent after a leave was lost: the session works, so that leave did not apply. */
  private answeredAfterLostLeave(owned: Owned, number: number): void {
    for (const [key, record] of this.lostLeaves) {
      if (record.tenantId === owned.record.tenantId && record.tenantSessionId === owned.record.tenantSessionId && number > record.after) {
        this.lostLeaves.delete(key);
      }
    }
  }

  /** The company left: its session released, and only then the closing rule back on. */
  private async releaseLeft(tenantId: string): Promise<void> {
    try {
      if (this.owned?.record.tenantId === tenantId) await this.leaveCompany();
    } finally {
      if (this.leaving === tenantId) this.leaving = null;
    }
  }

  async listTenantInvitations(tenantId: string, params: ListInvitationPageParams = {}): Promise<InvitationPage> {
    return toInvitationPage(
      await this.inCompany(tenantId, (bearer, signal) => this.transport.listTenantInvitations(bearer, tenantId, params, signal), {
        read: true,
      }),
    );
  }

  /** The body is the three fields exactly, in one order, so a retry with the same key sends the same bytes. */
  async createTenantInvitation(tenantId: string, input: CreateInvitationInput, idempotencyKey: string): Promise<Invitation> {
    const body: CreateInvitationInput = {
      email: input.email,
      role: input.role,
      projectGrants: input.projectGrants.map((grant) => ({ projectId: grant.projectId, role: grant.role })),
    };
    return this.invitation(
      await this.inCompany(tenantId, (bearer) => this.transport.createTenantInvitation(bearer, tenantId, body, idempotencyKey)),
    );
  }

  async resendTenantInvitation(tenantId: string, invitationId: string, idempotencyKey: string): Promise<Invitation> {
    return this.invitation(
      await this.inCompany(tenantId, (bearer) => this.transport.resendTenantInvitation(bearer, tenantId, invitationId, idempotencyKey)),
    );
  }

  async revokeTenantInvitation(tenantId: string, invitationId: string, version: string, idempotencyKey: string): Promise<void> {
    await this.inCompany(tenantId, (bearer) =>
      this.transport.revokeTenantInvitation(bearer, tenantId, invitationId, version, idempotencyKey),
    );
  }

  /** The snapshot — since TAS-512 its three rows; one that names another company is a failed read (B3). */
  async getTenantQuotas(tenantId: string): Promise<QuotaSnapshot> {
    return ofCompany(
      toQuotaSnapshot(
        await this.inCompany(tenantId, (bearer, signal) => this.transport.getTenantQuotas(bearer, tenantId, signal), { read: true }),
      ),
      tenantId,
    );
  }

  /* ------------------------------------- the company's name, owner and pause (TAS-504) */

  /*
   * api-contract-guard's pre-build design §1 and B1–B5: every call with the
   * tab's company session, and only once the tab holds **that** company
   * (`inCompany`) — sent for another, it would be the server's 403
   * `TENANT_MISMATCH`, which closes the tab's own. The key and `If-Match` are
   * the caller's; a retry of one intent sends the same ones, and the body is
   * built field by field so it is the same bytes. Each answer is a `Tenant`,
   * learnt as `getTenant`'s is.
   */

  async renameTenant(tenantId: string, name: string, version: string, idempotencyKey: string): Promise<Tenant> {
    return this.tenantAnswer(
      await this.inCompany(tenantId, (bearer) => this.transport.renameTenant(bearer, tenantId, name, version, idempotencyKey)),
    );
  }

  async pauseTenant(tenantId: string, version: string, idempotencyKey: string): Promise<Tenant> {
    return this.tenantAnswer(
      await this.inCompany(tenantId, (bearer) => this.transport.pauseTenant(bearer, tenantId, version, idempotencyKey)),
    );
  }

  async resumeTenant(tenantId: string, version: string, idempotencyKey: string): Promise<Tenant> {
    return this.tenantAnswer(
      await this.inCompany(tenantId, (bearer) => this.transport.resumeTenant(bearer, tenantId, version, idempotencyKey)),
    );
  }

  async transferTenantOwnership(tenantId: string, newOwnerUserId: string, version: string, idempotencyKey: string): Promise<Tenant> {
    return this.tenantAnswer(
      await this.inCompany(tenantId, (bearer) =>
        this.transport.transferTenantOwnership(bearer, tenantId, newOwnerUserId, version, idempotencyKey),
      ),
    );
  }

  /**
   * The owner's read (B5). A control-plane read: its refusal is its own error
   * and marks nothing. An answer that names another company is a failed read
   * (TAS-512, B3).
   */
  async getSubscription(tenantId: string): Promise<Subscription> {
    return ofCompany(
      toSubscription(await this.inCompany(tenantId, (bearer, signal) => this.transport.getSubscription(bearer, tenantId, signal))),
      tenantId,
    );
  }

  /**
   * `GET /tenants/{tenantId}/billing/entitlement` (TAS-512, api-contract-guard
   * §1): every member's read, with the tab's company session of that company
   * only (`inCompany`). Control plane — **no `read` option**, so its refusal
   * marks nothing and closes nothing beyond the closing codes every request
   * has (B8). The answer is narrowed to what the Plan page draws
   * (`toEntitlement` keeps no `validUntil`, B1); one that names another company
   * is a failed read (B3).
   */
  async getEntitlement(tenantId: string): Promise<Entitlement> {
    return ofCompany(
      toEntitlement(await this.inCompany(tenantId, (bearer, signal) => this.transport.getEntitlement(bearer, tenantId, signal), { membershipBound: true })),
      tenantId,
    );
  }

  /* ------------------------------------------ invoices and checkout (TAS-513) */

  /*
   * api-contract-guard's pre-build design §1: the tab's company session of that
   * company only (`inCompany`), control plane — no `read` option, so a refusal
   * marks nothing. Each answer is narrowed (a list row keeps no buyer, seller,
   * lines or FX quote, and a wire invoice's bank details only whole —
   * TAS-514 §2; `toCheckout` keeps the page address only inside
   * `CheckoutRedirect`, and only one `redirectPolicy` accepts) and bound to what
   * was asked: another company, invoice or checkout is a failed read
   * (`ForeignCompanyAnswerError`).
   */

  async getBillingProfile(tenantId: string): Promise<BillingProfile> {
    return toBillingProfile(await this.inCompany(tenantId, (bearer, signal) => this.transport.getBillingProfile(bearer, tenantId, signal)), tenantId);
  }
  async putBillingProfile(tenantId: string, buyer: BillingBuyer, version: string, key: string): Promise<BillingProfile> {
    if (!billingProfileVersion(version)) throw new TypeError("Invalid billing profile version.");
    const body = billingBuyerBody(buyer);
    const answer = toBillingProfile(await this.inCompany(tenantId, (bearer, signal) => this.transport.putBillingProfile(bearer, tenantId, body, version, key, signal)), tenantId);
    if (!answer.buyer || BigInt(answer.version) !== BigInt(version) + 1n || JSON.stringify(answer.buyer) !== JSON.stringify(body)) throw new Error("The save could not be confirmed.");
    return answer;
  }
  async listInvoices(tenantId: string, params: ListCompanyPageParams = {}): Promise<InvoicePage> {
    const page = toInvoicePage(
      await this.inCompany(tenantId, (bearer, signal) => this.transport.listInvoices(bearer, tenantId, params, signal)),
    );
    for (const invoice of page.items) ofCompany(invoice, tenantId);
    return page;
  }

  /** The whole invoice (TAS-514 §2): its snapshots as issued, bound to the invoice and the company asked for. */
  async getInvoice(tenantId: string, invoiceId: string): Promise<InvoiceDetail> {
    const invoice = toInvoiceDetail(
      await this.inCompany(tenantId, (bearer, signal) => this.transport.getInvoice(bearer, tenantId, invoiceId, signal)),
    );
    if (invoice === null) throw new Error("The answer held no invoice.");
    if (invoice.id !== invoiceId) throw new ForeignCompanyAnswerError();
    return ofCompany(invoice, tenantId);
  }

  /*
   * TAS-514 (api-contract-guard §3, decision 5): the document by the tab's
   * company session of that company only (`inCompany`) — another company is
   * refused without a request —, control plane, so a refusal marks nothing; a
   * 401 renews and resends once, as every request here does, and an answer
   * that lands after the context moved (a sign-out, a switch) is dropped
   * unsaved (`WorkspaceClosedError`). Only `application/pdf` is a document: any
   * other 2xx is `UnreadableAnswerError`. The file name only from a readable,
   * sanitised `Content-Disposition`.
   */
  async getInvoiceDocument(tenantId: string, invoiceId: string): Promise<InvoiceDocument> {
    const answer = await this.inCompany(tenantId, (bearer, signal) => this.transport.getInvoiceDocument(bearer, tenantId, invoiceId, signal));
    if (!isPdfType(answer.contentType)) throw new UnreadableAnswerError();
    return { blob: answer.body, fileName: documentFileName(answer.disposition) };
  }

  /** The owner's refunds (TAS-514): control plane; one naming another company is a failed read. */
  async requestFullSubscriptionRefund(tenantId: string, input: FullRefundInput, idempotencyKey: string): Promise<Refund> {
    const answer = await this.inCompany(tenantId, (bearer) => this.transport.requestFullSubscriptionRefund(bearer, tenantId, input, idempotencyKey));
    return fullRefundAnswer(answer, tenantId, input.invoiceId);
  }

  async listRefunds(tenantId: string, params: ListRefundParams = {}): Promise<RefundPage> {
    const wire = await this.inCompany(tenantId, (bearer, signal) => this.transport.listRefunds(bearer, tenantId, params, signal));
    const page = toRefundPage(wire);
    // Dropping a malformed row could falsely prove that no active request exists.
    if (params.invoiceId !== undefined && page.items.length !== (wire as { items: unknown[] }).items.length) throw new UnreadableAnswerError();
    for (const refund of page.items) {
      ofCompany(refund, tenantId);
      if (params.invoiceId !== undefined && (refund.invoiceId !== params.invoiceId || refund.tenantId !== tenantId)) throw new UnreadableAnswerError();
    }
    return page;
  }

  /**
   * The owner's disputes (TAS-516): control plane — never refused by a
   * restriction; a body with no `items` array is no answer
   * (`UnreadableAnswerError`), one naming another company a failed read.
   */
  async listDisputes(tenantId: string, params: ListCompanyPageParams = {}): Promise<DisputePage> {
    const page = toDisputePage(
      await this.inCompany(tenantId, (bearer, signal) => this.transport.listDisputes(bearer, tenantId, params, signal)),
    );
    for (const dispute of page.items) ofCompany(dispute, tenantId);
    return page;
  }

  /**
   * The company's durations (TAS-514 Q3): every member's read, control plane
   * — a refusal marks nothing. A body that is not an object is no answer
   * (`UnreadableAnswerError`); one naming another company a failed read.
   */
  async getTenantCapabilities(tenantId: string): Promise<CompanyDurations> {
    const durations = toCompanyDurations(
      await this.inCompany(tenantId, (bearer, signal) => this.transport.getTenantCapabilities(bearer, tenantId, signal)),
    );
    if (durations === null) throw new UnreadableAnswerError();
    return ofCompany(durations, tenantId);
  }

  /** The body is the two fields exactly, in one order, so a retry with the same key sends the same bytes. */
  async createCheckout(tenantId: string, invoiceId: string, returnTarget: ReturnTarget, idempotencyKey: string): Promise<Checkout> {
    const checkout = toCheckout(
      await this.inCompany(tenantId, (bearer) => this.transport.createCheckout(bearer, tenantId, invoiceId, returnTarget, idempotencyKey)),
      this.redirectPolicy,
    );
    if (checkout === null) throw new Error("The answer held no checkout.");
    // It must name the invoice asked for (api-contract-guard F6): one that names another, or none, is
    // no answer about this payment — a failure without a status, so the key is kept for Pay again.
    if (checkout.invoiceId !== invoiceId) throw new ForeignCompanyAnswerError();
    return checkout;
  }

  async getCheckout(tenantId: string, checkoutId: string): Promise<Checkout> {
    const checkout = toCheckout(
      await this.inCompany(tenantId, (bearer, signal) => this.transport.getCheckout(bearer, tenantId, checkoutId, signal)),
      this.redirectPolicy,
    );
    if (checkout === null) throw new Error("The answer held no checkout.");
    if (checkout.id !== checkoutId) throw new ForeignCompanyAnswerError();
    return checkout;
  }

  /**
   * `GET /tenants/{t}/projects/{p}/task-quota` (TAS-528, api-contract-guard
   * §4): with the tab's company session of that company only (`inCompany`),
   * and a **read** (`read: true`, not `content`): a `CAPABILITY_DISABLED` with
   * a pause's or a block's reasons marks the tab as every content read's does,
   * the closing codes close it, `PAYMENT_PENDING` tells the shell — and a 404
   * is the project's answer, never the company's. The answer narrowed by
   * `toProjectTaskQuota`: another kind or another project is a failed read.
   */
  async getProjectTaskQuota(tenantId: string, projectId: string): Promise<ProjectTaskQuota> {
    return toProjectTaskQuota(
      await this.inCompany(tenantId, (bearer, signal) => this.transport.getProjectTaskQuota(bearer, tenantId, projectId, signal), { read: true }),
      projectId,
    );
  }

  /**
   * The permanent deletion of a project (TAS-531, DESIGN.md §4.53): with the
   * tab's company session of that company only, like every company write. The
   * 202's operation must be this company's and this project's — one that names
   * another (`tenantId`, `resourceId`) is not an acceptance of this request,
   * and rejects as `ForeignCompanyAnswerError` (§4.53 R6). A missing one of
   * either is the requested one's: the session it went with is.
   */
  async deleteProjectIrreversibly(
    tenantId: string,
    projectId: string,
    confirmation: { version: string; confirmedProjectKey: string },
    idempotencyKey: string,
  ): Promise<TenantOperation> {
    const operation = ofCompany(
      this.operation(
        await this.inCompany(tenantId, (bearer) =>
          this.transport.deleteProjectIrreversibly(bearer, tenantId, projectId, confirmation.version, confirmation.confirmedProjectKey, idempotencyKey),
        ),
      ),
      tenantId,
    );
    if (operation.resourceId !== null && operation.resourceId !== projectId) throw new ForeignCompanyAnswerError();
    return operation;
  }

  /* ------------------------------------------ the account's credentials (TAS-527) */

  /*
   * api-contract-guard's pre-build ruling §3, §6, §7 and F3, with the
   * orchestrator's decisions 6–8. The two recovery routes go with **no
   * credential** (`call("none")`): a 401 there is the link's, and never touches
   * a renewal or reads as a session dying. The three account commands go with
   * **the account session**, WEB_GLOBAL, from inside a company too — a company
   * session is a refresh family of its own, and the server may keep only the
   * family that presented itself (A103) — and with `proof` (`withAccount`): a
   * 401 that survives a successful rotation is the command's own refusal,
   * answered as it came, never the account expiring in every tab. The key is
   * the caller's: a retry of a press whose answer never came sends the same
   * key and the same body; any new press, a new key (decision 7).
   */

  /** `POST /auth/password-recovery`, public. The 202 is the acknowledgement whatever it holds; only its wait is read. */
  async requestPasswordRecovery(email: string, idempotencyKey: string): Promise<DeliveryAcknowledgement> {
    const body = recoveryRequestBody(email);
    return toDeliveryAcknowledgement(
      await this.call("none", () => this.transport.requestPasswordRecovery(body, idempotencyKey)),
    );
  }

  /** `POST /auth/password-recovery/complete`, public. Signs nothing out here: the screen does, once the 204 is in hand. */
  async completePasswordRecovery(token: string, newPassword: string, idempotencyKey: string): Promise<void> {
    const body = recoveryCompleteBody(token, newPassword);
    await this.call("none", () => this.transport.completePasswordRecovery(body, idempotencyKey));
  }

  /** `PUT /account/password` with the account session. On the 204 every tab of the account is told (`onAccountChanged`). */
  async changeAccountPassword(currentPassword: string, newPassword: string, idempotencyKey: string): Promise<void> {
    const body = passwordChangeBody(currentPassword, newPassword);
    await this.accountCommand((bearer) => this.transport.changeAccountPassword(bearer, body, idempotencyKey));
    this.announceAccountChange();
  }

  /** `POST /account/email-changes` with the account session — the challenge the code step is drawn from. */
  async requestAccountEmailChange(
    newEmail: string,
    currentPassword: string | null,
    idempotencyKey: string,
  ): Promise<EmailChangeChallenge> {
    const body = emailChangeStartBody(newEmail, currentPassword);
    const challenge = toEmailChangeChallenge(
      await this.accountCommand((bearer) => this.transport.requestAccountEmailChange(bearer, body, idempotencyKey)),
    );
    if (challenge === null) throw new MalformedAnswerError();
    return challenge;
  }

  /**
   * `POST /account/email-changes/{challengeId}/resend` with the account
   * session (TAS-559, guard 2.1): the same challenge with a new code. Nothing
   * about the account changed, so no tab is told. A 201 that does not narrow,
   * or that names another challenge, is malformed: the code it may have sent
   * cannot be confirmed through the challenge the screen holds.
   */
  async resendAccountEmailChange(challengeId: string, idempotencyKey: string): Promise<EmailChangeChallenge> {
    const challenge = toEmailChangeChallenge(
      await this.accountCommand((bearer) => this.transport.resendAccountEmailChange(bearer, challengeId, idempotencyKey)),
    );
    if (challenge === null || challenge.challengeId !== challengeId) throw new MalformedAnswerError();
    return challenge;
  }

  /**
   * `POST /account/email-changes/confirm` with the account session. On the
   * 204 every tab of the account is told, this one included, and each re-reads
   * `GET /users/me`: the new address comes from that answer and from nowhere
   * else (art-director B11, B16).
   */
  async confirmAccountEmailChange(challengeId: string, code: string, idempotencyKey: string): Promise<void> {
    const body = emailChangeConfirmBody(challengeId, code);
    await this.accountCommand((bearer) => this.transport.confirmAccountEmailChange(bearer, body, idempotencyKey));
    this.announceAccountChange();
  }

  /* ------------------------------------------- deleting the account (TAS-508) */

  /*
   * api-contract-guard's pre-build verdict B3, B4 and B7. The read and the
   * challenge are ordinary account commands (`accountCommand`, `proof` as
   * TAS-527): an account family that cannot be renewed signs every tab out.
   * The deletion is not: from the moment it is sent, its answer is never
   * discarded because the account's epoch moved — a 202 that arrives is
   * answered — and whatever leaves the outcome unknown (a 401 the session
   * cannot repair, a refused renewal, a moved epoch) rejects
   * `DeletionUnconfirmedError`, with nobody signed out here: the screen signs
   * this browser out on purpose, which is not an expiry.
   */

  /** `GET /account/deletion-prerequisites` with the account session; an answer that does not narrow is malformed (B7). */
  async getAccountDeletionPrerequisites(): Promise<DeletionPrerequisites> {
    const prerequisites = toDeletionPrerequisites(
      await this.accountCommand((bearer) => this.transport.getAccountDeletionPrerequisites(bearer)),
    );
    if (prerequisites === null) throw new MalformedAnswerError();
    return prerequisites;
  }

  /** `POST /account/deletion-challenges` `{channel}` with the account session; only a `DELETE_ACCOUNT` challenge is one. */
  async createAccountDeletionChallenge(channel: DeletionChannelName, idempotencyKey: string): Promise<AccountDeletionChallenge> {
    const body = deletionChallengeBody(channel);
    const challenge = toConfirmationChallenge(
      await this.accountCommand((bearer) => this.transport.createAccountDeletionChallenge(bearer, body, idempotencyKey)),
      "DELETE_ACCOUNT",
    );
    if (challenge === null) throw new MalformedAnswerError();
    return challenge;
  }

  /**
   * `POST /account/deletion` with the account session (B3, B4, build note 1).
   * Before the send, a moved epoch or no account is `WorkspaceClosedError` —
   * nothing left. After it: the 202's operation, or `null` for one that does
   * not narrow — answered **whatever the epoch did meanwhile**. A refusal:
   *
   * - the epoch moved, or another account replaced this one —
   *   `DeletionUnconfirmedError`;
   * - after an unknown answer (`afterUnknown`), any 401 or a refused renewal —
   *   `DeletionUnconfirmedError` too: the earlier press may have revoked the
   *   very sessions this one goes with;
   * - otherwise a 401 was a refusal at authentication, not the deletion's
   *   outcome, and goes the account commands' way (TAS-527): a refused
   *   renewal signs every tab out (`WorkspaceClosedError`); a 401 after a
   *   renewal that succeeded (`proof`), or whose renewal got no answer, is
   *   answered as it came;
   * - anything else as it came.
   *
   * The retry of a press whose answer never came — `afterUnknown`, the same
   * challenge and code, the same account — goes with **the bearer that press
   * went with** (`lostDeletion`, guard 3.5), unrenewed: a 401 on it is
   * `DeletionUnconfirmedError` (the gateway does not check the token's age
   * here, so a receipt is found for 24 h by an expired one). While that press
   * is open, any 404 on its challenge — the same code or another, pinned or
   * not — is `DeletionUnconfirmedError` too: the server answers 404 to every
   * bearer and code but the ones that started the deletion (§4.55, H1). A 202
   * or another definite refusal lets the bearer go.
   */
  async deleteAccount(
    challengeId: string,
    code: string,
    idempotencyKey: string,
    options: DeleteAccountOptions = {},
  ): Promise<AccountDeletionOperation | null> {
    const body = deleteAccountBody(challengeId, code);
    const epoch = this.accountEpoch;
    await this.settled();
    const account = this.readAccount();
    if (epoch !== this.accountEpoch || account === null || account.userId !== this.accountUserId ||
        account.sessionId !== this.accountFamilyId) throw new WorkspaceClosedError();
    const lost = this.lostDeletion;
    const pinned =
      options.afterUnknown === true &&
      lost !== null &&
      lost.userId === account.userId &&
      lost.challengeId === challengeId &&
      lost.code === code
        ? lost.bearer
        : null;
    let sentWith: string | null = pinned;
    let answer: unknown;
    try {
      answer =
        pinned !== null
          ? await this.transport.deleteAccount(pinned, body, idempotencyKey)
          : await this.withAccount(
              (bearer) => {
                sentWith = bearer;
                return this.transport.deleteAccount(bearer, body, idempotencyKey);
              },
              // A confirmed account-deletion operation outlives the session it removes (B4).
              { proof: true, acceptDetachedAnswer: true },
            );
    } catch (error) {
      const current = this.readAccount();
      if (current !== null && current.userId !== account.userId) throw new WorkspaceClosedError();
      if (epoch !== this.accountEpoch) throw new DeletionUnconfirmedError();
      // While an unknown outcome is open on this challenge, a 404 on it is no
      // dead code: past the 24 hours, or to a bearer it cannot verify, the
      // server answers a press that already started the deletion with a 404
      // (DESIGN §4.55 «404 после неизвестного исхода», api-contract-guard H1;
      // develop `55021b13` answers the same account with another code or
      // another live session 409 `ACCOUNT_DELETING`, which is definite and is
      // the deletion accepted, §4.56 S5). Read before a 404 counts as
      // definite and lets the bearer go.
      if (
        apiErrorFacts(error).status === 404 &&
        lost !== null &&
        lost.userId === account.userId &&
        lost.challengeId === challengeId
      ) {
        throw new DeletionUnconfirmedError();
      }
      if (isUnknownAnswer(error) && sentWith !== null) {
        this.lostDeletion = { userId: account.userId, bearer: sentWith, challengeId, code };
      } else if (isDefiniteDeletionRefusal(error)) {
        this.lostDeletion = null;
      }
      if (pinned !== null && apiErrorFacts(error).status === 401) throw new DeletionUnconfirmedError();
      if (error instanceof AccountGone) {
        if (!error.refused || options.afterUnknown === true) throw new DeletionUnconfirmedError();
        this.expireAccount();
        throw new WorkspaceClosedError();
      }
      if (apiErrorFacts(error).status === 401 && options.afterUnknown === true) throw new DeletionUnconfirmedError();
      throw error;
    }
    const current = this.readAccount();
    if (current !== null && current.userId !== account.userId) throw new WorkspaceClosedError();
    this.lostDeletion = null;
    return toTenantOperation(answer);
  }

  /**
   * Fires when this account's password or email changed — here, after the
   * command's 204, or in another tab of the same account (`storage` on
   * `taska.accountRevision`). Returns an unsubscribe.
   */
  onAccountChanged(listener: () => void): () => void {
    this.accountListeners.add(listener);
    return () => {
      this.accountListeners.delete(listener);
    };
  }

  /**
   * One account command: WEB_GLOBAL with `proof`, guarded by the account
   * epoch as `createTenant` is — a sign-out or another account meanwhile is
   * `WorkspaceClosedError`, and an account family that could not be renewed
   * signs every tab out.
   */
  private async accountCommand<T>(send: (bearer: string) => Promise<T>): Promise<T> {
    const epoch = this.accountEpoch;
    await this.settled();
    if (epoch !== this.accountEpoch) throw new WorkspaceClosedError();
    let answer: T;
    try {
      answer = await this.withAccount(send, { proof: true });
    } catch (error) {
      if (epoch !== this.accountEpoch) throw new WorkspaceClosedError();
      if (error instanceof AccountGone) {
        if (error.refused) this.expireAccount();
        throw new WorkspaceClosedError();
      }
      throw error;
    }
    if (epoch !== this.accountEpoch) throw new WorkspaceClosedError();
    return answer;
  }

  /** The data-free signal, and this tab's own listeners — `storage` never fires in the tab that wrote it. */
  private announceAccountChange(): void {
    const userId = this.accountUserId ?? this.readAccount()?.userId ?? null;
    if (userId !== null) this.writeJson(this.local, ACCOUNT_REVISION_KEY, { nonce: this.newKey(), userId });
    this.notifyAccountChanged();
  }

  private notifyAccountChanged(): void {
    for (const listener of [...this.accountListeners]) listener();
  }

  /* -------------------------------------------- the company's work export (TAS-505) */

  /*
   * api-contract-guard's pre-build rulings 4–7: every call with the tab's
   * company session, and only once the tab holds **that** company
   * (`inCompany`). The create is a command — no `read` option, so its refusal
   * marks nothing; the read and the download go `{read: true}`, so a content
   * refusal tells the shell (§4.35) as any read's does, and without `content`,
   * so their success lifts no pause's or block's mark. The key and the body
   * are the caller's; a retry of one press sends the same ones.
   */

  async createTenantExport(tenantId: string, input: CreateExportInput, idempotencyKey: string): Promise<Export> {
    const answer = toExport(
      await this.inCompany(tenantId, (bearer) =>
        this.transport.createTenantExport(bearer, tenantId, { includeAttachments: input.includeAttachments }, idempotencyKey),
      ),
    );
    if (answer === null) throw new Error("The answer held no export.");
    return ofCompany(answer, tenantId);
  }

  async getTenantExport(tenantId: string, exportId: string): Promise<Export> {
    const answer = toExport(
      await this.inCompany(tenantId, (bearer, signal) => this.transport.getTenantExport(bearer, tenantId, exportId, signal), { read: true }),
    );
    if (answer === null) throw new Error("The answer held no export.");
    return ofExport(ofCompany(answer, tenantId), exportId);
  }

  /**
   * The archive (ruling 4), aborted by whichever comes first: the tab's
   * context moving (a switch, a closed company, signing out — then
   * `WorkspaceClosedError`, as every request of an older epoch) or the
   * caller's own signal (its Cancel — an `AbortError`). A 401 renews the
   * company session and asks again, from the first byte.
   */
  downloadTenantExport(tenantId: string, exportId: string, options: DownloadExportOptions = {}): Promise<Blob> {
    const { signal: cancel, onProgress } = options;
    return this.inCompany(
      tenantId,
      (bearer, epochSignal) => {
        const signal = eitherSignal(epochSignal, cancel);
        return untilAborted(this.transport.downloadTenantExport(bearer, tenantId, exportId, signal, onProgress), signal);
      },
      { read: true },
    );
  }

  /**
   * `GET /tenants/{tenantId}/activity` (TAS-524, api-contract-guard B1–B3):
   * the company's log, with the tab's company session of that company only
   * (`inCompany`). Control plane — **no `read` and no `content` option**, as
   * `getEntitlement`: its refusal marks nothing (a pause or a block never
   * closes it) and its success lifts no pause mark; only the closing codes
   * every request has close the company. A record that names another company
   * fails the whole page (`ForeignCompanyAnswerError`).
   */
  async listTenantActivity(tenantId: string, params: ListTenantActivityParams = {}): Promise<CompanyActivityPage> {
    return ofCompanyActivity(
      toCompanyActivityPage(
        await this.inCompany(tenantId, (bearer, signal) => this.transport.listTenantActivity(bearer, tenantId, params, signal)),
      ),
      tenantId,
    );
  }

  /* ------------------------------------- a token for one company (TAS-509) */

  /**
   * `POST /account/tenant-tokens` (api-contract-guard's TAS-509 ruling 1): with
   * the tab's company session of `tenantId` only (`inCompany`) — never the
   * account's, which the server refuses `SESSION_REQUIRED`, and never another
   * company's, which it refuses `TENANT_MISMATCH` and which would close the
   * tab's own. A write: no `read` option, so a `CAPABILITY_DISABLED` rejects
   * this one call and closes nothing; the closing codes every request has
   * close the company as they do anywhere.
   *
   * The body is built once, field by field, and `send` is one closure, so the
   * automatic retry after a 401 renewal sends the same bytes with the same
   * key. The answer is narrowed here for both implementations
   * (`toIssuedTenantToken`): one naming another company rejects
   * `ForeignCompanyAnswerError`, and its secret goes nowhere.
   */
  async createTenantAccessToken(
    tenantId: string,
    input: CreateTenantAccessTokenInput,
    idempotencyKey: string,
  ): Promise<IssuedAccessToken> {
    const body: TenantPersonalTokenBody = {
      tenantId,
      name: input.name,
      scopes: [...input.scopes] as AccessTokenScopes,
      expiresInDays: input.expiresInDays,
    };
    return toIssuedTenantToken(
      await this.inCompany(tenantId, (bearer) => this.transport.createTenantPersonalToken(bearer, body, idempotencyKey), { membershipBound: true }),
      tenantId,
    );
  }

  /* ------------------------------------- an app's connection for one company (TAS-544) */

  /**
   * `POST /auth/tenant-oauth-consents` (api-contract-guard's TAS-544 ruling 1):
   * with the tab's company session of `tenantId` only (`inCompany`) — the
   * account's is refused `SESSION_REQUIRED`, another company's
   * `TENANT_MISMATCH`, which would close the tab's own. A write: no `read`
   * option, so `CAPABILITY_DISABLED` rejects this one call and closes nothing;
   * the closing codes every request has close the company as anywhere.
   *
   * Refused without a request when the build has no valid authorization-server
   * origin (`oauthOrigin`): an approval uses up the request for the account,
   * and an answer that cannot be checked or followed must not be asked for
   * (B2). The body is built once, field by field, and `send` is one closure,
   * so the automatic retry after a 401 renewal sends the same bytes with the
   * same key. The answer is checked here, once for both implementations
   * (`checkApprovalAnswer`); one that fails rejects `MismatchedApprovalError`.
   */
  async approveTenantOAuthGrant(
    tenantId: string,
    input: TenantOAuthConsentInput,
    idempotencyKey: string,
  ): Promise<ApprovedOAuthGrant> {
    const origin = oauthOrigin();
    if (origin === null) throw new TenancyUnavailableError("approveTenantOAuthGrant");
    const body: TenantOAuthConsentBody = { tenantId, authorizationRequestId: input.authorizationRequestId };
    const { body: answer, requestId } = await this.inCompany(tenantId, (bearer) =>
      this.transport.approveTenantOAuthGrant(bearer, body, idempotencyKey),
    );
    const grant = checkApprovalAnswer(answer, { tenantId, state: input.authorizationRequestId, origin });
    if (grant === null) throw new MismatchedApprovalError(requestId);
    return grant;
  }

  /* ---------------------------- plan change, renewal and automatic payments (TAS-515) */

  /*
   * api-contract-guard's pre-build ruling §1: the tab's company session of
   * that company only (`inCompany`), control plane — no `read` option, so a
   * refusal marks nothing. The key and `If-Match` are the caller's, and a
   * retry of one intent sends the same ones; the bodies are built field by
   * field by the transport, so a retry is the same bytes. An answer naming
   * another company is `ForeignCompanyAnswerError` and one that is not an
   * object `UnreadableAnswerError`: no answer about this command either way,
   * so the intent stays open. Nothing of an answer is learnt or cached here.
   */

  async changeSubscriptionPlan(tenantId: string, input: ChangePlanInput, version: string, idempotencyKey: string): Promise<PlanChange> {
    const answer = toPlanChange(
      await this.inCompany(tenantId, (bearer) => this.transport.changeSubscriptionPlan(bearer, tenantId, input, version, idempotencyKey)),
    );
    if (answer === null) throw new UnreadableAnswerError();
    if (answer.subscription !== null) ofCompany(answer.subscription, tenantId);
    return answer;
  }

  async cancelSubscriptionRenewal(tenantId: string, version: string, idempotencyKey: string): Promise<Subscription> {
    return this.subscriptionAnswer(
      await this.inCompany(tenantId, (bearer) => this.transport.cancelSubscriptionRenewal(bearer, tenantId, version, idempotencyKey)),
      tenantId,
    );
  }

  async resumeSubscriptionRenewal(tenantId: string, version: string, idempotencyKey: string): Promise<Subscription> {
    return this.subscriptionAnswer(
      await this.inCompany(tenantId, (bearer) => this.transport.resumeSubscriptionRenewal(bearer, tenantId, version, idempotencyKey)),
      tenantId,
    );
  }

  async setAutopayConsent(tenantId: string, consent: false, subscriptionVersion: string, idempotencyKey: string): Promise<AutopayConsentResult> {
    const answer = toAutopayConsentResult(
      await this.inCompany(tenantId, (bearer) => this.transport.setAutopayConsent(bearer, tenantId, consent, subscriptionVersion, idempotencyKey)),
    );
    if (answer === null) throw new UnreadableAnswerError();
    return answer;
  }

  /** A command's `Subscription` answer: an object, of this company — or no answer about it. */
  private subscriptionAnswer(wire: unknown, tenantId: string): Subscription {
    if (typeof wire !== "object" || wire === null || Array.isArray(wire)) throw new UnreadableAnswerError();
    return ofCompany(toSubscription(wire), tenantId);
  }

  private tenantAnswer(answer: unknown): Tenant {
    const tenant = toTenant(answer);
    if (tenant === null) throw new Error("The answer held no company.");
    this.learnTenant(tenant);
    return tenant;
  }

  /* ------------------------------------- accepting a company invitation (TAS-503) */

  /*
   * api-contract-guard's pre-build verdict Q4, Q5 and Q7: the preview always
   * with no credential and a fresh key; the accept with the account session
   * for an existing identity — from any tab, never the tab's company session —
   * and with none for a new one. Only a 200 is an answer for either.
   */

  /**
   * The last preview's company name, with the token it was for, so a 200 for
   * that token can teach the tab the company's name before its list is read
   * again (guard note 2). One entry, dropped on that 200.
   */
  private lastPreview: { token: string; tenantName: string } | null = null;

  /** `POST /tenant-invitations/preview`: no credential (`call("none")`), a fresh key per send, 200 only. */
  async previewTenantInvitation(token: string): Promise<TenantInvitationPreview> {
    const answer = await this.call("none", (_bearer, signal) => this.transport.previewTenantInvitation(token, this.newKey(), signal));
    if (answer.status !== 200) throw new UnconfirmedInvitationAnswerError(answer.status, answer.requestId);
    const preview = toTenantInvitationPreview(answer.body);
    if (preview === null) throw new UnusableInvitationAnswerError(answer.requestId);
    this.lastPreview = preview.tenantName === null ? null : { token, tenantName: preview.tenantName };
    return preview;
  }

  /**
   * `POST /tenant-invitations/accept`. A new identity goes with no credential
   * (`call("none")`): a foreign session on the browser is not sent, and its 401
   * is this request's refusal. An existing identity goes with WEB_GLOBAL
   * through `withAccount`, under the account epoch as `createTenant` does: a
   * 401 rotates the account family once and sends the same key and body again;
   * a refused rotation signs every tab out and answers `WorkspaceClosedError`,
   * as does a sign-out or another account while the request was out.
   */
  async acceptTenantInvitation(input: AcceptTenantInvitationInput, idempotencyKey: string): Promise<TenantInvitationAcceptance> {
    const body = acceptTenantInvitationBody(input);
    if (input.kind === "new") {
      const created = this.invitationAcceptance(
        await this.call("none", () => this.transport.acceptTenantInvitation(null, body, idempotencyKey)),
      );
      // The new account is not this tab's: nothing is learnt for the session it holds.
      if (this.lastPreview?.token === input.token) this.lastPreview = null;
      return created;
    }
    const epoch = this.accountEpoch;
    let answer: InvitationAnswer;
    try {
      answer = await this.withAccount((bearer) => this.transport.acceptTenantInvitation(bearer, body, idempotencyKey));
    } catch (error) {
      if (epoch !== this.accountEpoch) throw new WorkspaceClosedError();
      if (error instanceof AccountGone) {
        if (error.refused) this.expireAccount();
        throw new WorkspaceClosedError();
      }
      throw error;
    }
    if (epoch !== this.accountEpoch) throw new WorkspaceClosedError();
    const acceptance = this.invitationAcceptance(answer);
    const tenantId = acceptance.membership?.tenantId ?? null;
    if (tenantId !== null && this.lastPreview?.token === input.token) this.names.set(tenantId, this.lastPreview.tenantName);
    if (this.lastPreview?.token === input.token) this.lastPreview = null;
    return acceptance;
  }

  private invitationAcceptance(answer: InvitationAnswer): TenantInvitationAcceptance {
    if (answer.status !== 200) throw new UnconfirmedInvitationAnswerError(answer.status, answer.requestId);
    const acceptance = toTenantInvitationAcceptance(answer.body);
    if (acceptance === null) throw new UnusableInvitationAnswerError(answer.requestId);
    return acceptance;
  }

  /**
   * A new company session for the tab's company (TAS-502, the orchestrator's
   * ruling 3): after a change to the reader's own membership, so that nothing
   * cached under the old role survives — a new session is a new context, and
   * the shell remounts on the route it was on, without a notice. The new
   * session is made first and the old one revoked best-effort after it; a
   * refusal that closes the company closes it (§4.35); no answer, or any other
   * refusal, keeps the session the tab has — the server checks the role on
   * every request either way (contracts §2).
   */
  reenterCompany(tenantId: string): Promise<void> {
    return this.serialize(async () => {
      await this.restoring;
      const owned = this.owned;
      if (owned === null || owned.record.tenantId !== tenantId) return;
      let session: AccessSession;
      try {
        session = await this.createSession(tenantId);
      } catch (error) {
        if (owned !== this.owned) return;
        if (error instanceof AccountGone) {
          if (error.refused) this.expireAccount();
          return;
        }
        const code = refusalCode(error);
        if (code !== null && CLOSING_CODES.has(code)) {
          const { requestId, message } = apiErrorFacts(error);
          this.closeWorkspace(owned, code, requestId, refusalReasons(error), message);
        }
        return;
      }
      if (owned !== this.owned) {
        void this.revokeQuietly(session.sessionId);
        return;
      }
      this.moveEpoch();
      const { tenantSessionId, tenantName } = owned.record;
      this.dropOwned();
      void this.revokeQuietly(tenantSessionId);
      await this.install(session, tenantName);
      this.notifyChange();
    });
  }

  /** `call("session")` for `tenantId` only: refused without a request (`WorkspaceClosedError`) unless the tab holds it. */
  private inCompany<T>(
    tenantId: string,
    send: (bearer: string | null, signal: AbortSignal) => Promise<T>,
    options: RequestOptions = {},
  ): Promise<T> {
    return this.call(
      "session",
      (bearer, signal) => {
        const owned = this.owned;
        if (owned === null || owned.record.tenantId !== tenantId || bearer !== owned.record.accessToken) {
          return Promise.reject(new WorkspaceClosedError());
        }
        return send(bearer, signal);
      },
      options,
    );
  }

  private membership(answer: unknown): Membership {
    const membership = toMembership(answer);
    if (membership === null) throw new Error("The answer held no membership.");
    return membership;
  }

  private invitation(answer: unknown): Invitation {
    const invitation = toInvitation(answer);
    if (invitation === null) throw new Error("The answer held no invitation.");
    return invitation;
  }

  private operation(answer: unknown): TenantOperation {
    const operation = toTenantOperation(answer);
    if (operation === null) throw new Error("The answer held no operation.");
    return operation;
  }

  /* --------------------------------------------------------------- requests */

  /**
   * Sends one request through the tab's context. `send` is handed the bearer —
   * `null` for a public route, the tab's WEB_TENANT in a company, WEB_GLOBAL
   * otherwise — and the epoch's abort signal; whatever it answers or throws is
   * what the caller gets, unless the epoch moved meanwhile.
   *
   * A 401 on WEB_TENANT renews the company family (this tab owns it) and
   * retries once; a refused renewal re-selects the same company once, which is
   * a new context. A 401 on WEB_GLOBAL rotates the account family under its
   * lock and retries once; a refused rotation signs every tab out.
   * `MEMBERSHIP_INACTIVE`, `TENANT_NOT_FOUND`, `TENANT_REQUIRED` and
   * `TENANT_MISMATCH` close the company. So does a **read** refused
   * `CAPABILITY_DISABLED` with `reasons` — a company whose content cannot be
   * read is an answer about the company, not a missing page (DESIGN.md §4.35,
   * api-contract-guard N2, ask A2c) — **except** two:
   *
   * - `reasons` carrying `PENDING_FIRST_PAYMENT`, or code `PAYMENT_PENDING`:
   *   that company has never opened, and the read only tells
   *   `onWorkspacePending` (TAS-501, B4);
   * - `reasons` naming `OWNER_PAUSE` or `PLATFORM_BLOCK` (TAS-504, B2): the
   *   pause or the block closes the projects, not the company — the session
   *   and its cache stay, so the owner can still reach Resume, and the read
   *   only tells `onWorkspaceRestricted`. A content read that succeeds, or a
   *   `Tenant` answer without either reason, lifts that mark.
   *
   * `READ_ONLY`, and `CAPABILITY_DISABLED` on a write, do not close: they
   * reject that one request with their `reasons`.
   */
  async call<T>(
    credential: RequestCredential,
    send: (bearer: string | null, signal: AbortSignal) => Promise<T>,
    options: RequestOptions = {},
  ): Promise<T> {
    const epoch = this.epoch;
    const expectedSessionId = options.expectedAccountId === undefined ? undefined : this.accountFamilyId ?? undefined;
    await this.settled();
    if (epoch !== this.epoch) throw new WorkspaceClosedError();
    if (credential === "none") return this.answerFor(epoch, () => send(null, epoch.controller.signal));
    return this.withCredential(epoch, send, false, options, expectedSessionId);
  }

  private async withCredential<T>(
    epoch: Epoch,
    send: (bearer: string | null, signal: AbortSignal) => Promise<T>,
    isRetry: boolean,
    options: RequestOptions,
    expectedSessionId?: string,
  ): Promise<T> {
    // Pin the account family across waits, responses and a single token rotation.
    const ensureOwner = (current = this.readAccount()) => {
      if (options.expectedAccountId === undefined) return;
      if (!current || current.userId !== options.expectedAccountId || current.sessionId !== expectedSessionId ||
          this.accountUserId !== current.userId || this.accountFamilyId !== current.sessionId) {
        throw new WorkspaceClosedError();
      }
    };
    // The account the request left under must still be the browser's, pinned or not.
    const ensureSender = (sent: AccountRecord | null) => {
      ensureOwner();
      if (!this.sameAccountFamily(sent)) throw new WorkspaceClosedError();
    };
    ensureOwner();
    const read = options.read === true;
    const owned = this.owned;
    if (owned) {
      const account = this.readAccount();
      if (account?.userId !== owned.record.userId || account.sessionId !== this.accountFamilyId) throw new WorkspaceClosedError();
      const sent = owned.record.accessToken;
      const number = ++this.sent;
      try {
        const answer = await this.answerFor(epoch, () => send(sent, epoch.controller.signal));
        ensureSender(account);
        if (this.lostLeaves.size > 0) this.answeredAfterLostLeave(owned, number);
        // The projects answered: whatever closed them is over (TAS-504).
        if (options.content === true && owned === this.owned) this.liftRestriction(owned.record.tenantId);
        return answer;
      } catch (error) {
        ensureSender(account);
        if (isWorkspaceClosed(error)) throw error;
        const { status, requestId, message } = apiErrorFacts(error);
        if (status === 401 && !isRetry) {
          const outcome = await this.renewCompany(owned, sent, options.canReselect);
          if (epoch !== this.epoch) throw new WorkspaceClosedError();
          if (outcome === "renewed") return this.withCredential(epoch, send, true, options, expectedSessionId);
          throw error;
        }
        const code = refusalCode(error);
        const reasons = refusalReasons(error);
        if (owned.record.administrative === true && code === "MFA_REQUIRED") {
          this.expireAccount();
          throw new WorkspaceClosedError();
        }
        const personalMembershipRefusal = owned.record.administrative === true &&
          options.membershipBound === true && code === "MEMBERSHIP_INACTIVE";
        if (code !== null && CLOSING_CODES.has(code) && !personalMembershipRefusal) {
          if (this.closeWorkspace(owned, code, requestId, reasons, message)) throw new WorkspaceClosedError();
          throw error;
        }
        // A company that has never opened (TAS-501, B4): its content is
        // refused until the first payment, and that is no closure — the
        // session stays, because paying, reading the company and cancelling
        // go with it. The shell is told; the read rejects as it was refused.
        if (read && (code === "PAYMENT_PENDING" || reasons.includes("PENDING_FIRST_PAYMENT"))) {
          if (owned === this.owned) {
            this.pending.emit({ tenantId: owned.record.tenantId, code, reasons: [...reasons], requestId });
          }
          throw error;
        }
        if (read && code === "CAPABILITY_DISABLED" && reasons.length > 0) {
          // Paused or blocked (TAS-504, B2): the projects are closed, the
          // company is not — no closure, no revoke; the shell is told, and
          // the read rejects as it was refused.
          if (closesContentOnly(reasons)) {
            if (owned === this.owned) this.markRestricted(owned.record.tenantId, reasons, requestId);
            throw error;
          }
          if (this.closeWorkspace(owned, code, requestId, reasons, message)) throw new WorkspaceClosedError();
          throw error;
        }
        throw error;
      }
    }

    let account: AccountRecord | null;
    try {
      account = await this.accountForRequest();
    } catch (error) {
      if (error instanceof AccountGone) {
        if (error.refused) this.expireAccount();
        throw new WorkspaceClosedError();
      }
      throw error;
    }
    ensureOwner(account);
    try {
      const answer = await this.answerFor(epoch, () => send(account?.accessToken ?? null, epoch.controller.signal));
      ensureSender(account);
      return answer;
    } catch (error) {
      ensureSender(account);
      if (isWorkspaceClosed(error) || account === null || apiErrorFacts(error).status !== 401) throw error;
      const outcome: RotateOutcome = isRetry ? (this.holds(account) ? "refused" : "replaced") : await this.rotateAccount(account);
      ensureOwner();
      if (epoch !== this.epoch) throw new WorkspaceClosedError();
      if (outcome === "rotated") return this.withCredential(epoch, send, true, options, expectedSessionId);
      if (outcome === "unreachable") throw error;
      if (outcome === "refused") this.expireAccount();
      throw new WorkspaceClosedError();
    }
  }

  /** `run`'s answer, or `WorkspaceClosedError` when the epoch moved before it arrived — success or failure alike. */
  private async answerFor<T>(epoch: Epoch, run: () => Promise<T>): Promise<T> {
    let value: T;
    try {
      value = await run();
    } catch (error) {
      if (epoch !== this.epoch) throw new WorkspaceClosedError();
      throw error;
    }
    if (epoch !== this.epoch) throw new WorkspaceClosedError();
    return value;
  }

  /** Restoration and any transition already queued — a request waits for both before it picks a credential. */
  private async settled(): Promise<void> {
    await this.restoring;
    await this.queue;
  }

  private serialize<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /* ------------------------------------------------------- the company family */

  /** Renews the tab's company family once per stale token; re-selects the company when the renewal is refused. */
  private renewCompany(owned: Owned, staleAccessToken: string, canReselect?: () => boolean): Promise<RenewOutcome> {
    if (this.renewing) {
      if (canReselect) this.renewing.guards.add(canReselect);
      return this.renewing.promise;
    }
    const guards = new Set(canReselect ? [canReselect] : []);
    // A confirmation can join a read's existing refresh: its family veto belongs to that same flight.
    const allowed = () => [...guards].every(check => check());
    const run = (async (): Promise<RenewOutcome> => {
      if (owned !== this.owned) return "closed";
      if (owned.record.accessToken !== staleAccessToken) return "renewed";
      const refreshed = await this.refreshCompany(owned);
      if (refreshed !== "refused") return refreshed;
      if (!allowed()) return "closed";
      return this.reselect(owned, allowed);
    })();
    const renewal = { promise: run, guards };
    this.renewing = renewal;
    void run.finally(() => {
      if (this.renewing === renewal) this.renewing = null;
    });
    return run;
  }

  private async refreshCompany(owned: Owned): Promise<"renewed" | "unreachable" | "refused" | "closed"> {
    let record = owned.record;
    const key = record.pending?.key ?? this.newKey();
    if (record.pending === undefined) {
      record = { ...record, pending: { key } };
      this.keepTab(owned, record);
    }
    try {
      const session = toAccessSession(await this.transport.refreshWebSession(record.refreshToken, key));
      if (owned !== this.owned) return "closed";
      if (session === null || session.tenantId !== record.tenantId || session.userId !== record.userId ||
          session.sessionId !== record.tenantSessionId || session.administrative !== record.administrative) {
        return "refused";
      }
      const { pending: _spent, ...rest } = record;
      this.keepTab(owned, {
        ...rest, accessToken: session.accessToken, refreshToken: session.refreshToken,
        administrative: session.administrative, mfaVerified: session.mfaVerified,
      });
      this.refreshView();
      this.notifyChange();
      return "renewed";
    } catch (error) {
      if (owned !== this.owned) return "closed";
      return isTransportFailure(error) ? "unreachable" : "refused";
    }
  }

  /**
   * The company family could not be renewed and the account may still be
   * alive: ask for the same company once more (§5). A new session is a new
   * context — the epoch moves and the shell remounts on the route it was on;
   * a refusal closes the company with its code; no answer closes it with
   * `TRANSPORT_FAILURE`; a dead account signs every tab out. Either way the
   * request that asked is answered `WorkspaceClosedError`.
   */
  private async reselect(owned: Owned, canReselect?: () => boolean): Promise<RenewOutcome> {
    const { tenantId, tenantName } = owned.record;
    try {
      const session = await this.createSession(tenantId, canReselect);
      if (owned !== this.owned) {
        void this.revokeQuietly(session.sessionId);
        return "closed";
      }
      this.moveEpoch();
      this.dropOwned();
      await this.install(session, tenantName, canReselect);
      this.notifyChange();
      return "closed";
    } catch (error) {
      if (owned !== this.owned || (canReselect && !canReselect())) return "closed";
      if (error instanceof AccountGone) {
        if (error.refused) this.expireAccount();
        else {
          this.moveEpoch();
          this.dropOwned();
          this.notifyChange();
        }
        return "closed";
      }
      const { code, requestId, message } = apiErrorFacts(error);
      const transport = isTransportFailure(error);
      const reason = transport ? TRANSPORT_FAILURE_REASON : (refusalCode(error) ?? code ?? "UNKNOWN");
      if (reason === "MFA_REQUIRED" && this.readAccount()?.sessionId === this.accountFamilyId) {
        this.expireAccount();
        return "closed";
      }
      // While a leave of this company is out, the re-selection's «no longer a
      // member» is what lets its 401 read as «left» (ruling 2b).
      if (this.leaving === tenantId && (reason === "MEMBERSHIP_INACTIVE" || reason === "TENANT_NOT_FOUND")) {
        this.leaveRefusedBySelection = owned.record.tenantSessionId;
      }
      this.closeWorkspace(owned, reason, requestId, refusalReasons(error), transport ? null : message);
      return "closed";
    }
  }

  /** `POST /auth/tenant-sessions`, checked: a session for exactly this company and this account. */
  private async createSession(tenantId: string, canReselect?: () => boolean): Promise<AccessSession> {
    const key = this.newKey();
    const answer = await this.withAccount((bearer) => {
      if (canReselect && !canReselect()) throw new WorkspaceClosedError();
      return this.transport.createTenantSession(bearer, tenantId, key);
    });
    if (canReselect && !canReselect()) throw new WorkspaceClosedError();
    const session = toAccessSession(answer);
    const account = this.readAccount();
    if (account === null) throw new AccountGone(false);
    if (session === null || session.tenantId !== tenantId || session.userId !== account.userId ||
        (session.administrative && account.mfaVerified !== true)) {
      throw new Error("The company session answer held no session for that company.");
    }
    return session;
  }

  /** Makes `tenantId` this tab's company: a new session, owned by this document. */
  private async mint(tenantId: string, tenantName: string | null): Promise<void> {
    const epoch = this.accountEpoch;
    const family = this.readAccount()?.sessionId;
    const session = await this.createSession(tenantId);
    if (epoch !== this.accountEpoch || this.readAccount()?.sessionId !== family) throw new WorkspaceClosedError();
    await this.install(session, tenantName);
  }

  private async install(session: AccessSession, tenantName: string | null, canInstall?: () => boolean): Promise<void> {
    const tenantId = session.tenantId as string;
    // A brand-new id: nobody else can hold its lock, so this does not wait.
    const epoch = this.accountEpoch;
    const family = this.readAccount()?.sessionId;
    const release = await this.acquire(session.sessionId);
    const account = this.readAccount();
    if (epoch !== this.accountEpoch || account?.userId !== session.userId || account.sessionId !== family || (canInstall && !canInstall())) {
      release?.();
      throw new WorkspaceClosedError();
    }
    const record: TabRecord = {
      v: 1,
      tabId: this.documentTabId,
      userId: session.userId,
      accountSessionId: account.sessionId,
      tenantId,
      tenantName: this.names.get(tenantId) ?? tenantName,
      tenantSessionId: session.sessionId,
      mfaVerified: session.mfaVerified,
      administrative: session.administrative,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
    };
    this.writeTab(record);
    this.owned = { record, release: release ?? (() => undefined) };
    this.accountUserId = session.userId;
    this.refreshView();
    // Every company session of a verified GLOBAL_ADMIN is administrative, their
    // own companies' too: those are told by the list, when it has been read.
    if (!session.administrative || this.memberOf.has(tenantId)) writeLastCompany(this.local, session.userId, tenantId);
  }

  /**
   * The tab's record from before this document — a reload, or a duplicate's
   * copy. Owned if its lock can be had within `ownershipWaitMs`; otherwise the
   * copy is dropped unread and a session of this tab's own is made (B2).
   */
  private async restore(): Promise<void> {
    const tab = this.readTab();
    if (tab === null) return;
    const account = this.readAccount();
    if (account === null || account.userId !== tab.userId) {
      this.removeTab();
      return;
    }
    const epoch = this.accountEpoch;
    const release = await this.acquire(tab.tenantSessionId, this.ownershipWaitMs);
    const current = this.readAccount();
    if (epoch !== this.accountEpoch || current?.userId !== account.userId || current.sessionId !== account.sessionId) {
      release?.();
      return;
    }
    let restored = tab;
    if (release !== null && tab.accountSessionId === account.sessionId && tab.administrative === true) {
      const key = tab.pending?.key ?? this.newKey();
      this.writeTab({ ...tab, pending: { key } });
      try {
        const answer = toAccessSession(await this.transport.refreshWebSession(tab.refreshToken, key));
        if (epoch !== this.accountEpoch || this.readAccount()?.sessionId !== account.sessionId) { release(); return; }
        if (answer === null || answer.sessionId !== tab.tenantSessionId || answer.userId !== tab.userId ||
            answer.tenantId !== tab.tenantId || !answer.administrative || !answer.mfaVerified) throw new WorkspaceClosedError();
        const { pending: _pending, ...record } = tab;
        restored = { ...record, accessToken: answer.accessToken, refreshToken: answer.refreshToken,
          administrative: answer.administrative, mfaVerified: answer.mfaVerified };
      } catch (error) {
        release();
        if (epoch !== this.accountEpoch || this.readAccount()?.sessionId !== account.sessionId) return;
        if (isTransportFailure(error)) return;
        this.removeTab();
        if (epoch === this.accountEpoch && this.readAccount()?.sessionId === account.sessionId) {
          try { await this.mint(tab.tenantId, tab.tenantName); this.notifyChange(); } catch { /* No old mode is published. */ }
        }
        return;
      }
    }
    const verifiedMode = tab.accountSessionId === account.sessionId && typeof tab.administrative === "boolean" && typeof tab.mfaVerified === "boolean" && (!tab.administrative || tab.mfaVerified);
    if (release !== null && verifiedMode) {
      this.writeTab(restored);
      this.owned = { record: restored, release };
      this.refreshView();
      this.notifyChange();
      return;
    }
    if (release !== null) { release(); void this.revokeQuietly(tab.tenantSessionId); }
    // A duplicate or legacy record: confirm a fresh mode before publishing.
    // Another document may own that session. Never use, renew or
    // revoke the copied credentials — forget them and make this tab's own.
    this.removeTab();
    try {
      await this.mint(tab.tenantId, tab.tenantName);
      this.notifyChange();
    } catch (error) {
      if (error instanceof AccountGone && error.refused) this.expireAccount();
    }
  }

  /** The ownership lock, held until `release` — or `null` if it was not granted within `waitMs`. */
  private acquire(tenantSessionId: string, waitMs = 0): Promise<(() => void) | null> {
    return new Promise((resolve) => {
      const controller = new AbortController();
      const timer = waitMs > 0 ? setTimeout(() => controller.abort(), waitMs) : undefined;
      let release: () => void = () => undefined;
      const held = new Promise<void>((done) => {
        release = done;
      });
      this.locks
        .request(companySessionLock(tenantSessionId), waitMs > 0 ? { signal: controller.signal } : {}, () => {
          clearTimeout(timer);
          resolve(release);
          return held;
        })
        .catch(() => {
          clearTimeout(timer);
          resolve(null);
        });
    });
  }

  /**
   * Closes the tab's company with a reason the shell can word (DESIGN.md
   * §4.35). Answers whether the request that asked is to be answered
   * `WorkspaceClosedError` — `false` only while the tab is leaving this
   * company (TAS-502, B6): then nothing is closed, no §4.35 is drawn, and the
   * refusal stands as that request's answer.
   *
   * While a leave of this company whose answer never came is open, a refusal
   * that says the reader is no longer in it (`MEMBERSHIP_INACTIVE`,
   * `TENANT_NOT_FOUND`) is that leave applied (api-contract-guard B-1): the
   * company is released all the same, with no `closed` event: `left` says it,
   * and the shell goes to the picker, never to §4.35.
   */
  private closeWorkspace(
    owned: Owned,
    reason: string,
    requestId: string | null,
    reasons: readonly string[],
    message: string | null,
  ): boolean {
    if (owned !== this.owned) return true;
    if (this.leaving !== null && this.leaving === owned.record.tenantId) return false;
    const { tenantId, tenantName, tenantSessionId } = owned.record;
    if (reason === "TENANT_NOT_FOUND") this.names.delete(tenantId);
    const left = (reason === "MEMBERSHIP_INACTIVE" || reason === "TENANT_NOT_FOUND") && this.lostLeaveOf(owned) !== null;
    if (left) this.forgetLostLeaves(tenantId);
    this.moveEpoch();
    this.liftRestriction(tenantId);
    this.dropOwned();
    void this.revokeQuietly(tenantSessionId);
    this.notifyChange();
    if (left) this.left.emit({ tenantId, tenantName });
    else this.closed.emit({ reason, tenantId, tenantName, requestId, reasons: [...reasons], message });
    return true;
  }

  /* ------------------------------------------------------- the account family */

  /**
   * `send` with WEB_GLOBAL, rotating the account family once on a 401.
   *
   * `proof` (TAS-527, api-contract-guard F3) is for a command that carries a
   * credential of its own — the current password: a 401 on the retry **after
   * a rotation that succeeded** proves the account session is alive, so that
   * 401 is the command's own refusal, and it is answered as it came — the
   * retry's, whose request id is the one that names the refusal (the first
   * may have been an expired access token's). Without it the same 401 reads as
   * the account dying, and one typed password would sign every tab out. A
   * refused rotation is still the account dying, with `proof` or without.
   */
  private sameAccountFamily(expected: AccountRecord | null): boolean {
    const current = this.readAccount();
    return current?.userId === expected?.userId && current?.sessionId === expected?.sessionId;
  }

  private async accountForRequest(): Promise<AccountRecord | null> {
    let account = this.readAccount();
    if (account === null) return null;
    if (account.userId !== this.accountUserId || account.sessionId !== this.accountFamilyId) throw new AccountGone(false);
    if (account.mfaVerified === undefined) {
      const outcome = await this.rotateAccount(account);
      if (outcome === "unreachable") throw new TypeError("The account assurance could not be checked.");
      if (outcome !== "rotated") throw new AccountGone(outcome === "refused");
      account = this.readAccount();
      if (account?.userId !== this.accountUserId || account.sessionId !== this.accountFamilyId) throw new AccountGone(false);
    }
    return account;
  }

  private async withAccount<T>(
    send: (bearer: string) => Promise<T>,
    options: { proof?: boolean; acceptDetachedAnswer?: boolean } = {},
  ): Promise<T> {
    const account = await this.accountForRequest();
    if (account === null) throw new AccountGone(false);
    try {
      const answer = await send(account.accessToken);
      if (!options.acceptDetachedAnswer && !this.sameAccountFamily(account)) throw new AccountGone(false);
      return answer;
    } catch (error) {
      if (!this.sameAccountFamily(account)) throw new AccountGone(false);
      if (apiErrorFacts(error).status !== 401) throw error;
      const outcome = await this.rotateAccount(account);
      if (outcome === "unreachable") throw error;
      if (outcome !== "rotated") throw new AccountGone(outcome === "refused");
      const renewed = this.readAccount();
      if (renewed === null || renewed.userId !== account.userId || renewed.sessionId !== account.sessionId) throw new AccountGone(false);
      try {
        const answer = await send(renewed.accessToken);
        if (!options.acceptDetachedAnswer && !this.sameAccountFamily(renewed)) throw new AccountGone(false);
        return answer;
      } catch (retryError) {
        if (!this.sameAccountFamily(renewed)) throw new AccountGone(false);
        if (apiErrorFacts(retryError).status === 401) {
          if (options.proof === true) throw retryError;
          throw new AccountGone(this.holds(renewed));
        }
        throw retryError;
      }
    }
  }

  /**
   * Rotates the shared account family — once across every tab (B1). Under the
   * lock the record is read again: another tab may have rotated it already
   * (its access token is no longer the one that was refused), or left a
   * rotation half-done (`pending`), which is then finished with the same key.
   *
   * And read once more when the answer comes (TAS-592): a sign-out does not
   * take the lock, so this tab or another may have ended the session meanwhile
   * — the record gone, or a later sign-in's in its place. Then the pair is not
   * written, which would sign the browser in again after the reader signed
   * out, and a refusal says nothing about the session there now: `replaced`.
   */
  private rotateAccount(stale: AccountRecord): Promise<RotateOutcome> {
    if (this.rotating) return this.rotating;
    const run = this.locks
      .request(this.profile.refreshLock, {}, async (): Promise<RotateOutcome> => {
        let record = this.readAccount();
        if (record === null || record.userId !== stale.userId || record.sessionId !== stale.sessionId) return "replaced";
        if (record.accessToken !== stale.accessToken && record.pending === undefined) return "rotated";
        const key = record.pending?.key ?? this.newKey();
        if (record.pending === undefined) {
          record = { ...record, pending: { key } };
          this.writeAccount(record);
        }
        try {
          const session = toAccessSession(await this.transport.refreshWebSession(record.refreshToken, key));
          if (!this.holds(record)) return "replaced";
          if (session === null || session.tenantId !== null || session.userId !== record.userId || session.sessionId !== record.sessionId) return "refused";
          this.writeAccount({
            v: 1,
            userId: record.userId,
            sessionId: record.sessionId,
            mfaVerified: session.mfaVerified,
            accessToken: session.accessToken,
            refreshToken: session.refreshToken,
          });
          if (this.owned?.record.administrative === true && !session.mfaVerified) {
            this.closeWorkspace(this.owned, "MFA_REQUIRED", null, [], null);
          }
          this.notifyChange();
          return "rotated";
        } catch (error) {
          if (isTransportFailure(error)) return "unreachable";
          return this.holds(record) ? "refused" : "replaced";
        }
      })
      .catch((): RotateOutcome => "unreachable");
    this.rotating = run;
    void run.finally(() => {
      if (this.rotating === run) this.rotating = null;
    });
    return run;
  }

  /**
   * `DELETE /auth/tenant-sessions/{id}`, best effort and never thrown: a
   * session that is not revoked dies with its parent anyway. One account
   * rotation on a 401, never a sign-out on the revoke's own refusal — backend
   * PR #288 answers an unknown id 401, which must not read as the account
   * dying (§8.4). `mayRenew` is off when the account is being dropped.
   */
  private async revokeQuietly(tenantSessionId: string, account = this.readAccount(), mayRenew = true): Promise<void> {
    if (account === null) return;
    const key = this.newKey();
    try {
      await this.transport.revokeTenantSession(account.accessToken, tenantSessionId, key);
    } catch (error) {
      if (!mayRenew || apiErrorFacts(error).status !== 401) return;
      const outcome = await this.rotateAccount(account);
      if (outcome === "refused") {
        this.expireAccount();
        return;
      }
      const renewed = this.readAccount();
      if (outcome !== "rotated" || renewed === null || renewed.userId !== account.userId) return;
      await this.transport.revokeTenantSession(renewed.accessToken, tenantSessionId, key).catch(() => undefined);
    }
  }

  /** The account family is lost: every tab signs out (`onSessionExpired`, and `storage` for the others). */
  private expireAccount(): void {
    const had = this.readAccount() !== null || this.owned !== null || this.accountUserId !== null;
    this.moveAccountEpoch();
    if (this.owned) this.dropOwned();
    this.removeTab();
    if (this.profile.companies) {
      this.removeItem(this.session, TENANT_CREATION_KEY);
      forgetAllTenantExportRecords(this.local);
    }
    this.removeItem(this.local, this.profile.accountKey);
    this.accountUserId = null;
    this.accountFamilyId = null;
    this.accountAssurance = undefined;
    this.notifyChange();
    // A sign-out under way is the reader's own leaving, not an expiry (TAS-592).
    if (had && this.signOuts.size === 0) this.expired.emit();
  }

  /**
   * Another tab changed the account record. Its token rotation within the family is
   * nothing to this tab. The record gone means that tab signed out — which
   * ended this tab's company session on the server too (TAS-592) — or found
   * the family dead: this one drops its company and signs out too, without a
   * request, having no credential left to send one with. Another account means
   * this tab's company is that account's no longer.
   */
  private readonly onStorage = (event: Event) => {
    const { key, newValue } = event as StorageEvent;
    // Another tab's password or email change (TAS-527): this tab's account is
    // told, and re-reads what it shows. Nothing of the signal is shown.
    if (key === ACCOUNT_REVISION_KEY) {
      // The product's account change; Taska Admin's session has no profile screens to re-read.
      if (!this.profile.companies) return;
      const revision = toAccountRevision(newValue);
      if (revision !== null && revision.userId === this.accountUserId) this.notifyAccountChanged();
      return;
    }
    if (key !== null && key !== this.profile.accountKey) return;
    const account = this.readAccount();
    if (account !== null && account.userId === this.accountUserId && account.sessionId === this.accountFamilyId) {
      if (account.mfaVerified !== this.accountAssurance) {
        this.accountAssurance = account.mfaVerified;
        if (account.mfaVerified === false && this.owned?.record.administrative === true) {
          this.closeWorkspace(this.owned, "MFA_REQUIRED", null, [], null);
        }
        this.notifyChange();
      }
      return;
    }
    if (account === null && this.accountUserId === null && this.owned === null) return;
    const hadAccount = this.accountUserId !== null;
    this.moveAccountEpoch();
    if (this.owned) this.dropOwned();
    this.removeTab();
    if (this.profile.companies) {
      this.removeItem(this.session, TENANT_CREATION_KEY);
      forgetAllTenantExportRecords(this.local);
    }
    this.accountUserId = account?.userId ?? null;
    this.accountFamilyId = account?.sessionId ?? null;
    this.accountAssurance = account?.mfaVerified;
    this.notifyChange();
    if (account === null && hadAccount && this.signOuts.size === 0) this.expired.emit();
  };

  /* ---------------------------------------------------------------- plumbing */

  private moveEpoch(): void {
    this.epoch.controller.abort();
    this.epoch = newEpoch(this.epoch.value + 1);
  }

  /**
   * Refuses everything asked under the account so far. `preserveLogin` leaves
   * `contextVersion` where it is, so the screens and the account's query client
   * stay (`AccountSessionBoundary`, `AccountClientProvider`): for this tab's own
   * sign-in and sign-out only, whose callers go on from them.
   */
  private moveAccountEpoch(preserveLogin = false): void {
    if (!preserveLogin) this.contextVersion += 1;
    this.accountEpoch.controller.abort();
    this.accountEpoch = newEpoch(this.accountEpoch.value + 1);
    this.names.clear();
    this.memberOf.clear();
    // Sign-out, sign-in, expiry, another account: no leave of the account
    // before it says anything about the next one (release-reviewer R2-M1).
    this.lostLeaves.clear();
    this.leaveRefusedBySelection = null;
    this.lostDeletion = null;
    this.lostVerify = null;
    this.lostResend = null;
    this.moveEpoch();
    this.liftRestriction();
  }

  private dropOwned(): void {
    const owned = this.owned;
    if (owned === null) return;
    this.owned = null;
    owned.release();
    this.removeTab();
    this.refreshView();
  }

  private keepTab(owned: Owned, record: TabRecord): void {
    owned.record = record;
    this.writeTab(record);
  }

  /** The list taught the tab its company's name, or a new one. */
  private renameOwned(): void {
    const owned = this.owned;
    if (owned === null) return;
    const name = this.names.get(owned.record.tenantId) ?? null;
    if (name === null || name === owned.record.tenantName) return;
    this.keepTab(owned, { ...owned.record, tenantName: name });
    this.refreshView();
    this.notifyChange();
  }

  private refreshView(): void {
    const owned = this.owned;
    if (owned === null) {
      this.view = null;
      return;
    }
    const { tenantId, tenantName, tenantSessionId } = owned.record;
    const administrative = owned.record.administrative === true && owned.record.mfaVerified === true;
    const mfaVerified = owned.record.mfaVerified === true;
    const view = this.view;
    if (view && view.tenantId === tenantId && view.tenantName === tenantName && view.tenantSessionId === tenantSessionId && view.administrative === administrative && view.mfaVerified === mfaVerified) {
      return;
    }
    this.view = Object.freeze({ tenantId, tenantName, tenantSessionId, administrative, mfaVerified });
  }

  private notifyChange(): void {
    const account = this.readAccount();
    // Never adopts a family: one that replaced this tab's is its `storage` event's to take, with the epoch.
    if (account?.userId !== this.accountUserId || account?.sessionId !== this.accountFamilyId) this.accountFamilyId = null;
    for (const listener of [...this.changeListeners]) listener();
  }

  private readAccount(): AccountRecord | null {
    return toAccountRecord(this.readJson(this.local, this.profile.accountKey));
  }

  /** The browser still holds `account`'s session — a rotation keeps its id, a sign-out or another sign-in does not. */
  private holds(account: AccountRecord): boolean {
    const held = this.readAccount();
    return held !== null && held.userId === account.userId && held.sessionId === account.sessionId;
  }

  /** One record, one `setItem`: the pair and its pending key never land apart. */
  private writeAccount(record: AccountRecord): void {
    this.accountAssurance = record.mfaVerified;
    this.writeJson(this.local, this.profile.accountKey, record);
  }

  /** The product's tab record; an account-only session has none, and never reads or clears the product's. */
  private readTab(): TabRecord | null {
    if (!this.profile.companies) return null;
    return toTabRecord(this.readJson(this.session, TAB_KEY));
  }

  private writeTab(record: TabRecord): void {
    this.writeJson(this.session, TAB_KEY, record);
  }

  private removeTab(): void {
    if (!this.profile.companies) return;
    this.removeItem(this.session, TAB_KEY);
  }

  private readJson(storage: Storage, key: string): unknown {
    try {
      const raw = storage.getItem(key);
      return raw === null ? null : (JSON.parse(raw) as unknown);
    } catch {
      return null;
    }
  }

  private writeJson(storage: Storage, key: string, value: unknown): void {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch {
      // A storage that refuses: the session lives as long as this page does.
    }
  }

  private removeItem(storage: Storage, key: string): void {
    try {
      storage.removeItem(key);
    } catch {
      // Nothing was kept.
    }
  }
}
