import { MockAdminManagement } from "./MockAdminManagement";
import { managementRow, validateManagementQuery, type ManagementQuery, type ManagementCommand } from "../adminManagement";
import { MockAdminFinance } from "./MockAdminFinance";
import type { FinanceCommand, FinanceQuery } from "../adminFinance";
import type { AdminCursorPage, AdminGrantRequest } from "../adminGrants";
import type { ListTenantsParams } from "../tenants";
import { MockAdminGrants } from "./MockAdminGrants";
import { appUrl } from "../../lib/appLinks";
import type { UserStatusChange } from "../../domain/types";
import { ADMIN_SCOPE_PLATFORM, PLATFORM_SCOPED_OPERATIONS } from "../adminScope";
import { TenancyUnavailableError, WorkspaceClosedError } from "../errors";
import {
  UnreadableGlobalAccountError,
  globalAccountIfMatch,
  globalAccountStatusChange,
  toGlobalAccount,
  type GlobalAccountAction,
} from "../globalAccounts";
import { newIdempotencyKey } from "../tenantCreation";
import {
  ACCOUNT_SESSION_TENANCY,
  ACCOUNT_SESSION_WITHHELD_OPERATIONS,
  B2B_TENANCY,
  isRetryableOutboxService,
  type LoginInput,
  type TaskaApi,
} from "../TaskaApi";
import { WebSessionClient, type LockManagerLike, type WebSessionProfile } from "../webSession";
import { MockTaskaApi, MockTaskaStore, requireAdminWriteReason } from "./MockTaskaApi";
import { MockProblemError, MockTenantServer, type MockRouteKind } from "./MockTenantServer";

/*
 * The companies build's mock (TAS-500): the same `WebSessionClient` the REST
 * implementation runs on, talking to `MockTenantServer` instead of the
 * gateway — so the credential a call carries, its renewal, its context epoch
 * and the meaning of every refusal are decided by the one shared layer, and
 * the two implementations cannot drift apart on any of it.
 */

/**
 * What each `TaskaApi` method is in the companies build — a `Record` over
 * every key, so a method added to the interface does not compile until it is
 * placed here.
 *
 * - `session`: answered by the session layer itself;
 * - `withheld`: not offered in this build, refused without a request
 *   (`TENANCY_WITHHELD_OPERATIONS`);
 * - `public`: sent without a credential, as the REST leg sends it (`skipAuth`);
 * - `sync`: not a request at all (the provider's start address);
 * - `account`: the account's own routes — GLOBAL_SELF, the avatar, tokens and
 *   connected apps, `/meta` — which either session may call (api-contract-guard
 *   §2); answered from the account's store — except, since TAS-509, the token
 *   and connection lists and their revokes, which `MockTenantServer` answers
 *   from its shared state, so a second tab sees what the first made;
 * - `tenant-self`: the reader's own notifications and their settings, Telegram
 *   with them (TENANT_SELF, TAS-325) — a company session, not stopped by a
 *   restriction;
 * - `tenant-read` / `tenant-write`: the company's data. The object-store legs
 *   (`putAttachmentBytes`, `getAttachmentBytes`) are reads here: the mock's
 *   bucket is the company's store, and a restriction stops the confirm, not
 *   the bytes.
 */
type MockRoute = "session" | "withheld" | "public" | "sync" | MockRouteKind;

export const MOCK_COMPANY_ROUTES: Readonly<Record<keyof TaskaApi, MockRoute>> = {
  readAdminManagement: "withheld",
  executeAdminManagement: "withheld",
  login: "withheld",
  acceptInvitation: "public",
  previewInvitation: "public",
  getAuthMethods: "public",
  requestSignup: "public",
  oauthStartUrl: "sync",
  exchangeOAuthCode: "withheld",
  completeOAuthSignup: "withheld",
  refresh: "withheld",
  logout: "session",
  getCurrentUser: "account",
  updateMyDisplayName: "account",
  getNotificationPreferences: "tenant-self",
  updateNotificationPreferences: "tenant-self",
  createTelegramLink: "tenant-self",
  confirmTelegramLink: "tenant-self",
  disconnectTelegram: "tenant-self",
  listConnectedApps: "account",
  revokeConnectedApp: "account",
  revokeConnectedAppWithoutTenant: "account",
  listAccessTokens: "account",
  createAccessToken: "withheld",
  revokeAccessToken: "account",
  // TAS-509: a token for the tab's company, with its company session — picked
  // by the session layer as for the REST leg. The list and revoke above stay
  // the account's, answered from the server's shared state.
  createTenantAccessToken: "session",
  // TAS-544: an app's connection for the tab's company, with its company
  // session — picked by the session layer as for the REST leg.
  approveTenantOAuthGrant: "session",
  hasSession: "session",
  onSessionExpired: "session",
  getTenancy: "session",
  signIn: "session",
  // TAS-510: a GLOBAL_ADMIN's emailed code — public routes, their keys the
  // session layer's, as for the REST leg.
  verifyAdminMfa: "session",
  resendAdminMfa: "session",
  listTenants: "session",
  listAdministrativeTenants: "session",
  accountMfaVerified: "session",
  currentAccountSessionId: "session",
  accountContextVersion: "session",
  enterCompany: "session",
  leaveCompany: "session",
  currentWorkspace: "session",
  settleWorkspace: "session",
  onWorkspaceChange: "session",
  onWorkspaceClosed: "session",
  onWorkspacePending: "session",
  onWorkspaceLeft: "session",
  onWorkspaceRestricted: "session",
  lastCompanyHint: "session",
  // TAS-508: what the tab holds, never a request.
  currentAccountId: "session",
  observedAccountId: "session",
  // TAS-501: the session layer picks their credentials, as for the REST leg —
  // none for the plans, the account's for creating, the company session for
  // the other three (`MockTenantServer`'s "tenant-control" kind).
  listBillingPlans: "session",
  createTenant: "session",
  getTenant: "session",
  getTenantOperation: "session",
  getTenantDeletionOperation: "session",
  assertTenantDeletionContext: "session",
  createTenantDeletionChallenge: "session",
  deleteTenant: "session",
  cancelTenantCreation: "session",
  // TAS-502: every one with the tab's company session, picked by the session
  // layer as for the REST leg; `MockTenantServer` checks it the blueprint's way.
  listTenantMembers: "session",
  setTenantMemberRole: "session",
  setTenantMemberState: "session",
  removeTenantMember: "session",
  leaveTenant: "session",
  listTenantInvitations: "session",
  createTenantInvitation: "session",
  resendTenantInvitation: "session",
  revokeTenantInvitation: "session",
  getTenantQuotas: "session",
  reenterCompany: "session",
  // TAS-504: the company's name, owner and pause, with the tab's company
  // session, picked by the session layer as for the REST leg.
  renameTenant: "session",
  pauseTenant: "session",
  resumeTenant: "session",
  transferTenantOwnership: "session",
  getSubscription: "session",
  // TAS-512: every member's plan read, with the tab's company session, picked
  // by the session layer as for the REST leg.
  getEntitlement: "session",
  // TAS-513: the owner's invoices and checkout, with the tab's company session,
  // picked by the session layer as for the REST leg.
  listAdminFinance: "withheld",
  getAdminFinanceInvoice: "withheld",
  executeAdminFinance: "withheld",
  getBillingProfile: "session",
  putBillingProfile: "session",
  listInvoices: "session",
  getInvoice: "session",
  createCheckout: "session",
  getCheckout: "session",
  // TAS-514: the document and the refunds (the owner's) and the durations
  // (every member's), with the tab's company session, as for the REST leg.
  getInvoiceDocument: "session",
  listRefunds: "session",
  requestFullSubscriptionRefund: "session",
  getTenantCapabilities: "session",
  // TAS-516: the owner's disputes, with the tab's company session.
  listDisputes: "session",
  // TAS-528: the project's issue counter, with the tab's company session,
  // picked by the session layer as for the REST leg.
  getProjectTaskQuota: "session",
  // TAS-531 (api-contract-guard §5): the session layer's, as for the REST leg — never `tenant-write`, which refuses under any restriction where develop's RECOVERY profile lets admins through.
  deleteProjectIrreversibly: "session",
  // TAS-527: the session layer picks the credential — none for the two
  // recovery routes, the account session for the three commands — as for the
  // REST leg; `MockTenantServer` answers them the blueprint's way.
  requestPasswordRecovery: "session",
  completePasswordRecovery: "session",
  changeAccountPassword: "session",
  requestAccountEmailChange: "session",
  // TAS-559: the code's resend, with the account session, as for the REST leg.
  resendAccountEmailChange: "session",
  confirmAccountEmailChange: "session",
  onAccountChanged: "session",
  // TAS-508: the account session for all three, picked by the session layer
  // as for the REST leg — the deletion's epoch rule with it.
  getAccountDeletionPrerequisites: "session",
  createAccountDeletionChallenge: "session",
  deleteAccount: "session",
  // TAS-505: the company's work export, with the tab's company session, picked
  // by the session layer as for the REST leg — the read and the download as
  // reads (`{read: true}`), the create as a command.
  createTenantExport: "session",
  getTenantExport: "session",
  downloadTenantExport: "session",
  // TAS-524: the company's log (proposed on TAS-523), with the tab's company
  // session, picked by the session layer as for the REST leg.
  listTenantActivity: "session",
  // TAS-503: the session layer picks their credentials, as for the REST leg —
  // none for the preview and a new identity, the account's for an existing one.
  previewTenantInvitation: "session",
  acceptTenantInvitation: "session",
  // TAS-515: the owner's plan change, renewal and automatic payments, with the
  // tab's company session, picked by the session layer as for the REST leg.
  changeSubscriptionPlan: "session",
  cancelSubscriptionRenewal: "session",
  resumeSubscriptionRenewal: "session",
  setAutopayConsent: "session",
  getMeta: "account",
  listProjects: "tenant-read",
  // TAS-592 (§4.59 R9): the store's projects, and `MockTenantServer.serve` adds the company's deletions.
  listProjectsWithDeletions: "tenant-read",
  createProject: "tenant-write",
  getProject: "tenant-read",
  updateProject: "tenant-write",
  archiveProject: "tenant-write",
  getProjectContext: "tenant-read",
  getMembership: "tenant-read",
  listMembers: "tenant-read",
  addProjectMember: "tenant-write",
  changeProjectMemberRole: "tenant-write",
  removeProjectMember: "tenant-write",
  searchUsers: "tenant-read",
  inviteUser: "withheld",
  listIssues: "tenant-read",
  getBoard: "tenant-read",
  getBoardColumnPage: "tenant-read",
  getProjectStats: "tenant-read",
  searchIssues: "tenant-read",
  getIssue: "tenant-read",
  getIssueByKey: "tenant-read",
  createIssue: "tenant-write",
  updateIssue: "tenant-write",
  transitionIssue: "tenant-write",
  deleteIssue: "tenant-write",
  listIssueLinks: "tenant-read",
  createIssueLink: "tenant-write",
  deleteIssueLink: "tenant-write",
  listProjectLabels: "tenant-read",
  createProjectLabel: "tenant-write",
  updateProjectLabel: "tenant-write",
  deleteProjectLabel: "tenant-write",
  listIssueLabels: "tenant-read",
  addIssueLabel: "tenant-write",
  removeIssueLabel: "tenant-write",
  listIssueWatchers: "tenant-read",
  watchIssue: "tenant-write",
  unwatchIssue: "tenant-write",
  addIssueWatcher: "tenant-write",
  removeIssueWatcher: "tenant-write",
  listAttachments: "tenant-read",
  createAttachmentUploadUrl: "tenant-write",
  putAttachmentBytes: "tenant-read",
  confirmAttachmentUpload: "tenant-write",
  getAttachmentDownloadUrl: "tenant-read",
  getAttachmentBytes: "tenant-read",
  deleteAttachment: "tenant-write",
  createAvatarUploadUrl: "account",
  putAvatarBytes: "account",
  confirmAvatarUpload: "account",
  deleteMyAvatar: "account",
  listIssueWorklogs: "tenant-read",
  addIssueWorklog: "tenant-write",
  updateIssueWorklog: "tenant-write",
  deleteIssueWorklog: "tenant-write",
  listProjectWorkflows: "tenant-read",
  createProjectIssueType: "tenant-write",
  updateProjectIssueType: "tenant-write",
  deleteProjectIssueType: "tenant-write",
  reorderProjectIssueTypes: "tenant-write",
  createProjectWorkflow: "tenant-write",
  addWorkflowStatus: "tenant-write",
  addWorkflowTransition: "tenant-write",
  updateProjectWorkflow: "tenant-write",
  deleteProjectWorkflow: "tenant-write",
  updateWorkflowStatus: "tenant-write",
  deleteWorkflowStatus: "tenant-write",
  updateWorkflowTransition: "tenant-write",
  deleteWorkflowTransition: "tenant-write",
  listComments: "tenant-read",
  addComment: "tenant-write",
  updateComment: "tenant-write",
  deleteComment: "tenant-write",
  listNotifications: "tenant-self",
  markNotificationRead: "tenant-self",
  markAllNotificationsRead: "tenant-self",
  getAdminCatalog: "withheld",
  listAdminRows: "withheld",
  getAdminRow: "withheld",
  getProblematicOutboxSummary: "withheld",
  listAuditEntries: "withheld",
  listAdminIntegrationGrants: "withheld",
  createAdminIntegrationGrant: "withheld",
  replaceAdminIntegrationGrant: "withheld",
  revokeAdminIntegrationGrant: "withheld",
  retryOutboxEvent: "withheld",
  blockUser: "withheld",
  unblockUser: "withheld",
  resetCredentialLockout: "withheld",
  updateUserDisplayName: "withheld",
};

export interface CompaniesMockOptions {
  /** The shared storage, where the server and the account session live (default `window.localStorage`). */
  local?: Storage;
  /** The tab's storage (default `window.sessionStorage`). */
  session?: Storage;
  locks?: LockManagerLike;
  ownershipWaitMs?: number;
  events?: Pick<EventTarget, "addEventListener" | "removeEventListener"> | null;
  /** Base latency of the session routes, ms (default 80). */
  latencyMs?: number;
  now?: () => number;
}

type SessionMethods = Pick<
  TaskaApi,
  | "logout"
  | "hasSession"
  | "onSessionExpired"
  | "getTenancy"
  | "signIn"
  | "verifyAdminMfa"
  | "resendAdminMfa"
  | "listTenants"
  | "listAdministrativeTenants"
  | "accountMfaVerified"
  | "currentAccountSessionId"
  | "accountContextVersion"
  | "enterCompany"
  | "leaveCompany"
  | "currentWorkspace"
  | "settleWorkspace"
  | "onWorkspaceChange"
  | "onWorkspaceClosed"
  | "onWorkspacePending"
  | "onWorkspaceLeft"
  | "onWorkspaceRestricted"
  | "lastCompanyHint"
  | "currentAccountId"
  | "observedAccountId"
  | "listBillingPlans"
  | "createTenant"
  | "getTenant"
  | "getTenantOperation"
  | "getTenantDeletionOperation"
  | "assertTenantDeletionContext"
  | "createTenantDeletionChallenge"
  | "deleteTenant"
  | "cancelTenantCreation"
  | "listTenantMembers"
  | "setTenantMemberRole"
  | "setTenantMemberState"
  | "removeTenantMember"
  | "leaveTenant"
  | "listTenantInvitations"
  | "createTenantInvitation"
  | "resendTenantInvitation"
  | "revokeTenantInvitation"
  | "getTenantQuotas"
  | "reenterCompany"
  | "renameTenant"
  | "pauseTenant"
  | "resumeTenant"
  | "transferTenantOwnership"
  | "getSubscription"
  | "getEntitlement"
  | "getBillingProfile"
  | "putBillingProfile"
  | "listInvoices"
  | "getInvoice"
  | "createCheckout"
  | "getCheckout"
  | "getInvoiceDocument"
  | "listRefunds"
  | "requestFullSubscriptionRefund"
  | "listDisputes"
  | "getTenantCapabilities"
  | "getProjectTaskQuota"
  | "deleteProjectIrreversibly"
  | "requestPasswordRecovery"
  | "completePasswordRecovery"
  | "changeAccountPassword"
  | "requestAccountEmailChange"
  | "resendAccountEmailChange"
  | "confirmAccountEmailChange"
  | "onAccountChanged"
  | "getAccountDeletionPrerequisites"
  | "createAccountDeletionChallenge"
  | "deleteAccount"
  | "createTenantExport"
  | "getTenantExport"
  | "downloadTenantExport"
  | "listTenantActivity"
  | "previewTenantInvitation"
  | "acceptTenantInvitation"
  | "createTenantAccessToken"
  | "approveTenantOAuthGrant"
  | "changeSubscriptionPlan"
  | "cancelSubscriptionRenewal"
  | "resumeSubscriptionRenewal"
  | "setAutopayConsent"
>;

type AnyMethod = (...args: unknown[]) => unknown;

/**
 * The companies build's `TaskaApi` over the mock. Every call that is a request
 * goes through `WebSessionClient.call` with the credential the REST leg would
 * send; `MockTenantServer.serve` then checks that credential as the blueprint
 * says the gateway will, and runs the method on the store it opens.
 */
export function createCompaniesMockApi(options: CompaniesMockOptions = {}): TaskaApi {
  const local = options.local ?? window.localStorage;
  const accountStore = new MockTaskaStore();
  const server = new MockTenantServer({
    storage: local,
    accountStore,
    latencyMs: options.latencyMs,
    now: options.now,
    // TAS-513: the stand-in payment page is this app's own route, in the
    // build's routing scheme (`/#/mock-checkout/…` on a hash build).
    checkoutUrl: (token) => appUrl(`/mock-checkout/${encodeURIComponent(token)}`),
  });
  const web = new WebSessionClient({
    transport: server.transport(),
    local,
    session: options.session ?? window.sessionStorage,
    locks: options.locks,
    ownershipWaitMs: options.ownershipWaitMs,
    events: options.events === undefined ? window : options.events,
    // The mock's payment page is on this origin — accepted here, and only here.
    redirectPolicy: (url) => url.protocol === "https:" || url.origin === window.location.origin,
  });
  const apis = new Map<MockTaskaStore, MockTaskaApi>();
  const apiFor = (store: MockTaskaStore) => {
    let api = apis.get(store);
    if (!api) {
      api = new MockTaskaApi(store, { restoreSession: false });
      apis.set(store, api);
    }
    return api;
  };
  const base = apiFor(accountStore);
  const methodOf = (api: MockTaskaApi, name: keyof TaskaApi) => (api[name] as AnyMethod).bind(api);

  const sessionMethods: SessionMethods = {
    logout: (expectedAccountId?: string) => web.signOut(expectedAccountId),
    hasSession: () => web.hasSession(),
    onSessionExpired: (listener) => web.onSessionExpired(listener),
    getTenancy: () => B2B_TENANCY,
    signIn: (input) => web.signIn(input),
    verifyAdminMfa: (challengeId, code) => web.verifyAdminMfa(challengeId, code),
    resendAdminMfa: (challengeId) => web.resendAdminMfa(challengeId),
    listTenants: (params) => web.listTenants(params),
    listAdministrativeTenants: (params) => web.listAdministrativeTenants(params),
    accountMfaVerified: () => web.accountMfaVerified(),
    currentAccountSessionId: () => web.currentAccountSessionId(),
    accountContextVersion: () => web.accountContextVersion(),
    enterCompany: (tenantId) => web.enterCompany(tenantId),
    leaveCompany: () => web.leaveCompany(),
    currentWorkspace: () => web.currentWorkspace(),
    settleWorkspace: () => web.settleWorkspace(),
    onWorkspaceChange: (listener) => web.onWorkspaceChange(listener),
    onWorkspaceClosed: (listener) => web.onWorkspaceClosed(listener),
    onWorkspacePending: (listener) => web.onWorkspacePending(listener),
    onWorkspaceLeft: (listener) => web.onWorkspaceLeft(listener),
    onWorkspaceRestricted: (listener) => web.onWorkspaceRestricted(listener),
    lastCompanyHint: () => web.lastCompanyHint(),
    currentAccountId: () => web.currentAccountId(),
    observedAccountId: () => web.observedAccountId(),
    listBillingPlans: (params) => web.listBillingPlans(params),
    createTenant: (input, key) => web.createTenant(input, key),
    getTenant: (tenantId) => web.getTenant(tenantId),
    getTenantOperation: (tenantId, operationId) => web.getTenantOperation(tenantId, operationId),
    getTenantDeletionOperation: (tenantId, operationId) => web.getTenantDeletionOperation(tenantId, operationId),
    assertTenantDeletionContext: () => web.assertTenantDeletionContext(),
    createTenantDeletionChallenge: (tenantId, channel, key) => web.createTenantDeletionChallenge(tenantId, channel, key),
    deleteTenant: (tenantId, body, version, key, options) => web.deleteTenant(tenantId, body, version, key, options),
    cancelTenantCreation: (tenantId, version, key) => web.cancelTenantCreation(tenantId, version, key),
    listTenantMembers: (tenantId, params) => web.listTenantMembers(tenantId, params),
    setTenantMemberRole: (tenantId, userId, role, version, key) => web.setTenantMemberRole(tenantId, userId, role, version, key),
    setTenantMemberState: (tenantId, userId, state, version, key) => web.setTenantMemberState(tenantId, userId, state, version, key),
    removeTenantMember: (tenantId, userId, version, key) => web.removeTenantMember(tenantId, userId, version, key),
    leaveTenant: (tenantId, key) => web.leaveTenant(tenantId, key),
    listTenantInvitations: (tenantId, params) => web.listTenantInvitations(tenantId, params),
    createTenantInvitation: (tenantId, input, key) => web.createTenantInvitation(tenantId, input, key),
    resendTenantInvitation: (tenantId, invitationId, key) => web.resendTenantInvitation(tenantId, invitationId, key),
    revokeTenantInvitation: (tenantId, invitationId, version, key) => web.revokeTenantInvitation(tenantId, invitationId, version, key),
    getTenantQuotas: (tenantId) => web.getTenantQuotas(tenantId),
    reenterCompany: (tenantId) => web.reenterCompany(tenantId),
    renameTenant: (tenantId, name, version, key) => web.renameTenant(tenantId, name, version, key),
    pauseTenant: (tenantId, version, key) => web.pauseTenant(tenantId, version, key),
    resumeTenant: (tenantId, version, key) => web.resumeTenant(tenantId, version, key),
    transferTenantOwnership: (tenantId, newOwnerUserId, version, key) =>
      web.transferTenantOwnership(tenantId, newOwnerUserId, version, key),
    getSubscription: (tenantId) => web.getSubscription(tenantId),
    getEntitlement: (tenantId) => web.getEntitlement(tenantId),
    getBillingProfile: (tenantId) => web.getBillingProfile(tenantId),
    putBillingProfile: (tenantId, buyer, version, key) => web.putBillingProfile(tenantId, buyer, version, key),
    listInvoices: (tenantId, params) => web.listInvoices(tenantId, params),
    getInvoice: (tenantId, invoiceId) => web.getInvoice(tenantId, invoiceId),
    createCheckout: (tenantId, invoiceId, returnTarget, key) => web.createCheckout(tenantId, invoiceId, returnTarget, key),
    getCheckout: (tenantId, checkoutId) => web.getCheckout(tenantId, checkoutId),
    getInvoiceDocument: (tenantId, invoiceId) => web.getInvoiceDocument(tenantId, invoiceId),
    requestFullSubscriptionRefund: (tenantId, input, key) => web.requestFullSubscriptionRefund(tenantId, input, key),
    listRefunds: (tenantId, params) => web.listRefunds(tenantId, params),
    listDisputes: (tenantId, params) => web.listDisputes(tenantId, params),
    getTenantCapabilities: (tenantId) => web.getTenantCapabilities(tenantId),
    getProjectTaskQuota: (tenantId, projectId) => web.getProjectTaskQuota(tenantId, projectId),
    deleteProjectIrreversibly: (tenantId, projectId, confirmation, key) => web.deleteProjectIrreversibly(tenantId, projectId, confirmation, key),
    requestPasswordRecovery: (email, key) => web.requestPasswordRecovery(email, key),
    completePasswordRecovery: (token, newPassword, key) => web.completePasswordRecovery(token, newPassword, key),
    changeAccountPassword: (currentPassword, newPassword, key) => web.changeAccountPassword(currentPassword, newPassword, key),
    requestAccountEmailChange: (newEmail, currentPassword, key) => web.requestAccountEmailChange(newEmail, currentPassword, key),
    resendAccountEmailChange: (challengeId, key) => web.resendAccountEmailChange(challengeId, key),
    confirmAccountEmailChange: (challengeId, code, key) => web.confirmAccountEmailChange(challengeId, code, key),
    onAccountChanged: (listener) => web.onAccountChanged(listener),
    getAccountDeletionPrerequisites: () => web.getAccountDeletionPrerequisites(),
    createAccountDeletionChallenge: (channel, key) => web.createAccountDeletionChallenge(channel, key),
    deleteAccount: (challengeId, code, key, options) => web.deleteAccount(challengeId, code, key, options),
    createTenantExport: (tenantId, input, key) => web.createTenantExport(tenantId, input, key),
    getTenantExport: (tenantId, exportId) => web.getTenantExport(tenantId, exportId),
    downloadTenantExport: (tenantId, exportId, options) => web.downloadTenantExport(tenantId, exportId, options),
    listTenantActivity: (tenantId, params) => web.listTenantActivity(tenantId, params),
    previewTenantInvitation: (token) => web.previewTenantInvitation(token),
    acceptTenantInvitation: (input, key) => web.acceptTenantInvitation(input, key),
    createTenantAccessToken: (tenantId, input, key) => web.createTenantAccessToken(tenantId, input, key),
    approveTenantOAuthGrant: (tenantId, input, key) => web.approveTenantOAuthGrant(tenantId, input, key),
    changeSubscriptionPlan: (tenantId, input, version, key) => web.changeSubscriptionPlan(tenantId, input, version, key),
    cancelSubscriptionRenewal: (tenantId, version, key) => web.cancelSubscriptionRenewal(tenantId, version, key),
    resumeSubscriptionRenewal: (tenantId, version, key) => web.resumeSubscriptionRenewal(tenantId, version, key),
    setAutopayConsent: (tenantId, consent, version, key) => web.setAutopayConsent(tenantId, consent, version, key),
  };

  const api: Record<string, unknown> = {};
  for (const name of Object.keys(MOCK_COMPANY_ROUTES) as (keyof TaskaApi)[]) {
    const route = MOCK_COMPANY_ROUTES[name];
    switch (route) {
      case "session": {
        const method: unknown = sessionMethods[name as keyof SessionMethods];
        if (typeof method !== "function") throw new Error(`${name} is routed to the session layer, which has no such method`);
        api[name] = method;
        break;
      }
      case "withheld":
        api[name] = () => Promise.reject(new TenancyUnavailableError(name));
        break;
      case "sync":
        api[name] = methodOf(base, name);
        break;
      case "public":
        api[name] = (...args: unknown[]) => web.call("none", () => Promise.resolve(methodOf(base, name)(...args)));
        break;
      default:
        api[name] = (...args: unknown[]) =>
          web.call(
            "session",
            (bearer) => server.serve(bearer, route, name, (store) => Promise.resolve(methodOf(apiFor(store), name)(...args)), args),
            // The company's project content: a refusal is an answer about the
            // company (§4.35), and an answer lifts a pause's mark (TAS-504).
            { read: route === "tenant-read", membershipBound: route === "tenant-self", content: route === "tenant-read" },
          );
    }
  }
  return api as unknown as TaskaApi;
}

export interface AccountSessionMockOptions extends CompaniesMockOptions {
  /** Whose web session: its account record and its renewal's lock (`WebSessionProfile`, without companies). */
  profile: WebSessionProfile;
}


/**
 * Taska Admin's mock on a web session (TAS-510, DESIGN.md §5.8 R8;
 * api-contract-guard §6): the sessions are `MockTenantServer`'s — the
 * password, a GLOBAL_ADMIN's emailed code, the renewal and the expiry, under
 * the profile's own record and lock, exactly as the REST leg's account-only
 * session (`RestTaskaApiOptions.webSession`) — and the data is today's mock
 * store's, as the console's always was, read as the session's account.
 *
 * Every request goes through `WebSessionClient.call` with the credential the
 * REST leg would send: the console's routes with the account's access token,
 * which `MockTenantServer.serve` checks (and a company's content refuses, as
 * the gateway does); then the method runs on the console's own store. The
 * companies' operations are refused as today's build refuses them, and so are
 * today's session routes (`ACCOUNT_SESSION_WITHHELD_OPERATIONS`).
 *
 * TAS-592 (§4.59 R12): the console's six platform routes name
 * `X-Admin-Scope: PLATFORM` as the REST leg's header does, and Block and
 * Unblock go through `getGlobalAccount` and `changeGlobalAccount` with the
 * version in `If-Match`, two requests as on the wire.
 */
export function createAccountSessionMockApi(options: AccountSessionMockOptions): TaskaApi {
  const local = options.local ?? window.localStorage;
  const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: options.latencyMs, now: options.now });
  const web = new WebSessionClient({
    transport: server.transport(),
    local,
    session: options.session ?? window.sessionStorage,
    locks: options.locks,
    ownershipWaitMs: options.ownershipWaitMs,
    events: options.events === undefined ? window : options.events,
    profile: options.profile,
  });
  // The console's data: today's mock store, as Taska Admin's mock had it, never the server's.
  const store = new MockTaskaStore();
  const data = new MockTaskaApi(store, { restoreSession: false });
  const methodOf = (name: keyof TaskaApi) => (data[name] as AnyMethod).bind(data);
  const withheld: readonly string[] = ACCOUNT_SESSION_WITHHELD_OPERATIONS;
  const platformScoped: readonly string[] = PLATFORM_SCOPED_OPERATIONS;
  const requireConsoleAdmin = (operation: string) => {
    if (!["getGlobalAccount", "changeGlobalAccount", "resetCredentialLockout", "updateUserDisplayName", "inviteUser", "retryOutboxEvent"].includes(operation)) return;
    const actor = store.currentUser();
    if (actor.globalRole !== "GLOBAL_ADMIN" || actor.status !== "ACTIVE") throw new MockProblemError(403, "SCOPE_DENIED", "Administrative access was refused");
  };
  /** One console request as the account: `serve`'s session check, then `answer` on the console's store. */
  const asAccount = <T,>(operation: string, answer: () => T, args: readonly unknown[], expectedAccountId: string | undefined = web.currentAccountId() ?? undefined) =>
    web.call("session", (bearer) =>
      server.serve(
        bearer,
        "account",
        operation,
        (account) => {
          server.applyManagementAccounts(store);
          if (!store.restoreSession(account.currentUser().id)) throw new MockProblemError(401, "AUTHENTICATION_REQUIRED", "Invalid session");
          requireConsoleAdmin(operation);
          return Promise.resolve(answer());
        },
        args,
      ),
      { expectedAccountId },
    );
  const management = new MockAdminManagement(local, store, () => server.managementCompanies(), () => server.managementPlans(), (id, enabled) => server.managementPlatformBlock(id, enabled), id => server.managementLastCompanyAdmin(id), id => server.managementRevokeAccess(id));
  const finance = new MockAdminFinance(() => server.administrativeFinanceCompanies(), () => store.currentUser());
  const financeCall = async <T,>(operation: string, answer: () => T, args: readonly unknown[], expectedAccountId = web.currentAccountId()) => {
    if (!expectedAccountId) throw new TenancyUnavailableError("adminFinance");
    const result = await asAccount(operation, () => {
      const refusal = server.takeRefusal(operation);
      if (refusal) throw refusal;
      return answer();
    }, args, expectedAccountId);
    // Same failure hook as the existing mock backend: accepted command, lost HTTP answer.
    const raw = local.getItem("taska.mockTenantHooks");
    const hooks = raw ? JSON.parse(raw) as { loseAnswer?: Record<string, number> } : {};
    if ((hooks.loseAnswer?.[operation] ?? 0) > 0) {
      hooks.loseAnswer![operation] -= 1;
      local.setItem("taska.mockTenantHooks", JSON.stringify(hooks));
      throw new TypeError("Failed to fetch");
    }
    return result;
  };
  const changeGlobalAccountStatus = async (userId: string, action: GlobalAccountAction, reason: string): Promise<UserStatusChange> => {
    const body = { action, reason: requireAdminWriteReason(reason), confirmed: true as const };
    const before = toGlobalAccount(await asAccount("getGlobalAccount", () => server.getGlobalAccount(store, userId), [userId]));
    if (before === null) throw new UnreadableGlobalAccountError();
    const answer = await asAccount(
      "changeGlobalAccount",
      () => {
        management.initialize();
        return server.changeGlobalAccount(store, userId, body, globalAccountIfMatch(before.version), newIdempotencyKey());
      },
      [userId, body],
    );
    const after = toGlobalAccount(answer);
    const change = after === null ? null : globalAccountStatusChange(before, after);
    if (change === null) throw new UnreadableGlobalAccountError();
    return change;
  };
  const grants = new MockAdminGrants(local, options.now);
  // The account's own web session, answered by the session layer itself.
  const own: Partial<Record<keyof TaskaApi, unknown>> = {
    readAdminManagement: async (query: ManagementQuery) => {
      validateManagementQuery(query);
      if (query.resource === "companies" && !query.target) {
        if (web.currentAccountId() !== query.actor || !web.currentAccountSessionId()) throw new WorkspaceClosedError();
        const refusal = server.takeRefusal("readAdminManagement");
        if (refusal) throw refusal;
        const page = await web.listAdministrativeTenants({ ...(query.cursor ? { cursor: query.cursor } : {}), limit: 50 });
        return { items: page.items.map(row => managementRow("companies", row)), nextCursor: page.nextCursor };
      }
      return asAccount("readAdminManagement", () => {
      const refused = server.takeRefusal("readAdminManagement");
      if (refused) throw refused;
      return management.read(query);
      }, [], query.actor);
    },
    executeAdminManagement: async (command: ManagementCommand) => {
      const result = await asAccount("executeAdminManagement", () => {
        const refused = server.takeRefusal("executeAdminManagement");
        if (refused) throw refused;
        return management.execute(command);
      }, [], command.actor);
      if (server.takeLostAnswer("executeAdminManagement")) throw new TypeError("Failed to fetch");
      return result;
    },
    currentAccountId: () => web.currentAccountId(),
    currentAccountSessionId: () => web.currentAccountSessionId(),
    onWorkspaceChange: (listener: () => void) => web.onWorkspaceChange(listener),
    signIn: (input: LoginInput) => web.signIn(input),
    verifyAdminMfa: (challengeId: string, code: string) => web.verifyAdminMfa(challengeId, code),
    resendAdminMfa: (challengeId: string) => web.resendAdminMfa(challengeId),
    logout: (expectedAccountId?: string) => web.signOut(expectedAccountId),
    hasSession: () => web.hasSession(),
    onSessionExpired: (listener: () => void) => web.onSessionExpired(listener),
    getTenancy: () => ACCOUNT_SESSION_TENANCY,
    listAdminFinance: (query: FinanceQuery) => financeCall("listAdminFinance", () => finance.list(query), [query]),
    getAdminFinanceInvoice: (tenantId: string, invoiceId: string) => financeCall("getAdminFinanceInvoice", () => finance.invoice(tenantId, invoiceId), [tenantId, invoiceId]),
    executeAdminFinance: (command: FinanceCommand) => financeCall("executeAdminFinance", () => finance.execute(command), [], command.actorId),
    listAdminIntegrationGrants: (page?: AdminCursorPage) => asAccount("listAdminIntegrationGrants", () => grants.list(store, page), [page]),
    createAdminIntegrationGrant: (body: AdminGrantRequest, key: string) => asAccount("createAdminIntegrationGrant", () => grants.mutate(store, body, null, null, key), [body, key]),
    replaceAdminIntegrationGrant: (id: string, body: AdminGrantRequest, version: string, key: string) => asAccount("replaceAdminIntegrationGrant", () => grants.mutate(store, body, id, version, key).grant, [id, body, version, key]),
    revokeAdminIntegrationGrant: async (id: string, version: string, key: string) => { await asAccount("revokeAdminIntegrationGrant", () => grants.mutate(store, null, id, version, key), [id, version, key]); },
    listAdministrativeTenants: (params?: ListTenantsParams) => web.listAdministrativeTenants(params),
    blockUser: (userId: string, reason: string) => changeGlobalAccountStatus(userId, "BLOCK", reason),
    unblockUser: (userId: string, reason: string) => changeGlobalAccountStatus(userId, "UNBLOCK", reason),
  };

  const api: Record<string, unknown> = {};
  for (const name of Object.keys(MOCK_COMPANY_ROUTES) as (keyof TaskaApi)[]) {
    const route = MOCK_COMPANY_ROUTES[name];
    if (own[name] !== undefined) {
      api[name] = own[name];
    } else if (withheld.includes(name)) {
      api[name] = () => Promise.reject(new TenancyUnavailableError(name));
    } else if (route === "session" || route === "sync") {
      // The companies' own and what the tab holds: today's answers — a refusal without a request, or nothing.
      api[name] = methodOf(name);
    } else if (route === "public") {
      api[name] = (...args: unknown[]) => web.call("none", () => Promise.resolve(methodOf(name)(...args)));
    } else {
      // The console's routes and the account's own with the account session;
      // a company's content refused the gateway's way (400 `TENANT_REQUIRED`).
      const kind: MockRouteKind = route === "withheld" ? "account" : route;
      api[name] = (...args: unknown[]) =>
        web.call("session", (bearer) =>
          server.serve(
            bearer,
            kind,
            name,
            (account) => {
              server.applyManagementAccounts(store);
              if (!store.restoreSession(account.currentUser().id)) throw new MockProblemError(401, "AUTHENTICATION_REQUIRED", "Invalid session");
              requireConsoleAdmin(name);
              return Promise.resolve(methodOf(name)(...args));
            },
            args,
            platformScoped.includes(name) && (name !== "retryOutboxEvent" || isRetryableOutboxService(String(args[0])))
              ? ADMIN_SCOPE_PLATFORM
              : undefined,
          ),
        );
    }
  }
  return api as unknown as TaskaApi;
}
