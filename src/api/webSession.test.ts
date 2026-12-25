import { afterEach, describe, expect, it, vi } from "vitest";
import { MismatchedApprovalError } from "../lib/connectRequest";
import { MemoryStorage } from "../test/memoryStorage";
import { TenancyUnavailableError, WorkspaceClosedError, apiErrorFacts, refusalReasons } from "./errors";
import { UnconfirmedInvitationAnswerError, UnusableInvitationAnswerError } from "./tenantInvitations";
import { LAST_COMPANY_KEY } from "../lib/lastCompany";
import {
  LEGACY_ACCESS_TOKEN_KEY,
  LEGACY_REFRESH_TOKEN_KEY,
  TAB_KEY,
  WEB_SESSION_KEY,
  WebSessionClient,
  createLocalLockManager,
  defaultLockManager,
  type B2bTransport,
  type LockManagerLike,
} from "./webSession";
import type { WorkspaceClosedEvent, WorkspaceLeftEvent, WorkspacePendingEvent, WorkspaceRestrictedEvent } from "./TaskaApi";
import { TENANT_CREATION_KEY } from "./tenantCreation";
import { ACCOUNT_REVISION_KEY, MalformedAnswerError, wasAnswered } from "./accountCredentials";
import { DeletionUnconfirmedError } from "./accountDeletion";
import { onTenantExportRecordsForgotten, tenantExportKey } from "./tenantExports";

/*
 * The companies build's session layer (TAS-500) against a scripted transport.
 * Two clients over one `localStorage` and one lock manager are two tabs of one
 * browser; a copied `sessionStorage` is a duplicated tab.
 */

const USER = "user-a";
const NORTHWIND = "tenant-northwind";
const GLOBEX = "tenant-globex";
const GRANT = "3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d";

/** A refusal shaped as both implementations throw one: an HTTP status and the Problem's fields. */
const refusal = (status: number, code: string, reasons: string[] = []) =>
  Object.assign(new Error(code), { status, code, requestId: `rid-${code}`, details: null, reasons });

const accessSession = (sessionId: string, tag: string, tenantId?: string) => ({
  sessionId,
  userId: USER,
  ...(tenantId ? { tenantId } : {}),
  accessToken: `${tag}-access`,
  refreshToken: `${tag}-refresh-0123456789abcdef0123456789`,
  tokenType: "Bearer",
  expiresIn: 900,
  mfaVerified: false,
});

const accountRecord = (tag = "g0") => ({
  v: 1,
  userId: USER,
  sessionId: "account-session",
  mfaVerified: false,
  accessToken: `${tag}-access`,
  refreshToken: `${tag}-refresh-0123456789abcdef0123456789`,
});

/** A GLOBAL_ADMIN's challenge, as `POST /auth/web-sessions` answers one (TAS-510). */
const ADMIN_CHALLENGE = {
  challengeId: "8f0e2a4c-1b3d-4e5f-8a7b-9c0d1e2f3a4b",
  purpose: "ADMIN_LOGIN",
  expiresAt: "2026-11-04T10:00:00Z",
  delivery: "EMAIL",
  maskedDestination: "m•••@example.com",
  retryAfterSeconds: 60,
  resendsRemaining: 3,
};

function signedIn(local: MemoryStorage, tag = "g0") {
  local.setItem(WEB_SESSION_KEY, JSON.stringify(accountRecord(tag)));
}

/** A transport that mints a new company session per create, `ts-1`, `ts-2`… with tokens `t1-access`, `t2-access`… */
function fakeTransport() {
  let minted = 0;
  return {
    startWebSession: vi.fn<B2bTransport["startWebSession"]>(async () => accessSession("account-session", "g0")),
    // TAS-510: Mark's code opens the same account session a password does.
    verifyAdminMfa: vi.fn<B2bTransport["verifyAdminMfa"]>(async () => accessSession("account-session", "g0")),
    resendAdminMfa: vi.fn<B2bTransport["resendAdminMfa"]>(async (challengeId) => ({ ...ADMIN_CHALLENGE, challengeId })),
    refreshWebSession: vi.fn<B2bTransport["refreshWebSession"]>(async (refreshToken) => {
      if (refreshToken.startsWith("g")) return accessSession("account-session", "g1");
      const sessionId = `ts-${refreshToken.slice(1, refreshToken.indexOf("-"))}`;
      return accessSession(sessionId, `r${sessionId}`, NORTHWIND);
    }),
    listAdministrativeTenants: vi.fn<B2bTransport["listAdministrativeTenants"]>(async () => ({ items: [] })),
    listTenants: vi.fn<B2bTransport["listTenants"]>(async () => ({
      items: [
        { id: NORTHWIND, name: "Northwind", ownerId: USER, lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "3" },
        { id: GLOBEX, name: "Globex", ownerId: "someone", lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-02T09:00:00Z", version: "3" },
      ],
    })),
    createTenantSession: vi.fn<B2bTransport["createTenantSession"]>(async (_bearer, tenantId) => {
      minted += 1;
      return accessSession(`ts-${minted}`, `t${minted}`, tenantId);
    }),
    revokeTenantSession: vi.fn<B2bTransport["revokeTenantSession"]>(async () => undefined),
    revokeWebSession: vi.fn<B2bTransport["revokeWebSession"]>(async () => undefined),
    listBillingPlans: vi.fn<B2bTransport["listBillingPlans"]>(async () => ({ items: [] })),
    createTenant: vi.fn<B2bTransport["createTenant"]>(async (_bearer, input) => ({
      tenant: { id: "tenant-new", name: input.name, ownerId: USER, lifecycle: "PROVISIONING", restrictions: [], createdAt: "2026-11-04T10:00:00Z", version: "1" },
      operation: { id: "operation-new", type: "TENANT_PROVISION", state: "PENDING", createdAt: "2026-11-04T10:00:00Z", updatedAt: "2026-11-04T10:00:00Z", tenantId: "tenant-new" },
    })),
    getTenant: vi.fn<B2bTransport["getTenant"]>(async (_bearer, tenantId) => ({
      id: tenantId, name: "Northwind", ownerId: USER, lifecycle: "AWAITING_PAYMENT", restrictions: ["PENDING_FIRST_PAYMENT"], createdAt: "2026-05-01T09:00:00Z", version: "4",
    })),
    getTenantOperation: vi.fn<B2bTransport["getTenantOperation"]>(async (_bearer, tenantId, operationId) => ({
      id: operationId, type: "TENANT_PROVISION", state: "RUNNING", createdAt: "2026-11-04T10:00:00Z", updatedAt: "2026-11-04T10:00:01Z", tenantId,
    })),
    cancelTenantCreation: vi.fn<B2bTransport["cancelTenantCreation"]>(async (_bearer, tenantId) => ({
      id: tenantId, name: "Northwind", ownerId: USER, lifecycle: "OWNER_CANCELLED", restrictions: ["PENDING_FIRST_PAYMENT"], createdAt: "2026-05-01T09:00:00Z", version: "5",
    })),
    // TAS-502.
    listTenantMembers: vi.fn<B2bTransport["listTenantMembers"]>(async (_bearer, tenantId) => ({
      items: [{ id: "m-1", tenantId, userId: USER, role: "TENANT_ADMIN", state: "ACTIVE", isOwner: false, displayName: "A", email: "a@example.com", version: "1" }],
    })),
    setTenantMemberRole: vi.fn<B2bTransport["setTenantMemberRole"]>(async (_bearer, tenantId, userId, role) => ({
      id: "m-1", tenantId, userId, role, state: "ACTIVE", isOwner: false, displayName: "A", email: "a@example.com", version: "2",
    })),
    setTenantMemberState: vi.fn<B2bTransport["setTenantMemberState"]>(async (_bearer, tenantId, userId, state) => ({
      id: "m-1", tenantId, userId, role: "MEMBER", state, isOwner: false, displayName: "A", email: "a@example.com", version: "2",
    })),
    removeTenantMember: vi.fn<B2bTransport["removeTenantMember"]>(async (_bearer, tenantId) => ({
      id: "op-remove", type: "removeTenantMember", state: "PENDING", createdAt: "2026-11-05T10:00:00Z", updatedAt: "2026-11-05T10:00:00Z", tenantId,
    })),
    leaveTenant: vi.fn<B2bTransport["leaveTenant"]>(async (_bearer, tenantId) => ({
      id: "op-leave", type: "leaveTenant", state: "SUCCEEDED", createdAt: "2026-11-05T10:00:00Z", updatedAt: "2026-11-05T10:00:00Z", tenantId,
    })),
    listTenantInvitations: vi.fn<B2bTransport["listTenantInvitations"]>(async () => ({ items: [] })),
    createTenantInvitation: vi.fn<B2bTransport["createTenantInvitation"]>(async (_bearer, tenantId, input) => ({
      id: "inv-1", tenantId, email: input.email, role: input.role, state: "PENDING", expiresAt: "2026-11-12T10:00:00Z", createdBy: USER, projectGrants: input.projectGrants, version: "1",
    })),
    resendTenantInvitation: vi.fn<B2bTransport["resendTenantInvitation"]>(async (_bearer, tenantId, invitationId) => ({
      id: invitationId, tenantId, email: "kai@example.com", role: "MEMBER", state: "PENDING", expiresAt: "2026-11-12T10:00:00Z", createdBy: USER, projectGrants: [], version: "2",
    })),
    revokeTenantInvitation: vi.fn<B2bTransport["revokeTenantInvitation"]>(async () => undefined),
    getTenantQuotas: vi.fn<B2bTransport["getTenantQuotas"]>(async (_bearer, tenantId) => ({
      tenantId, version: "1", quotas: [{ kind: "SEAT", used: "4", reserved: "1", limit: "5", unlimited: false }], asOf: "2026-11-05T10:00:00Z",
    })),
    // TAS-504.
    renameTenant: vi.fn<B2bTransport["renameTenant"]>(async (_bearer, tenantId, name) => ({
      id: tenantId, name, ownerId: USER, lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "5",
    })),
    pauseTenant: vi.fn<B2bTransport["pauseTenant"]>(async (_bearer, tenantId) => ({
      id: tenantId, name: "Northwind", ownerId: USER, lifecycle: "ACTIVE", restrictions: ["OWNER_PAUSE"], createdAt: "2026-05-01T09:00:00Z", version: "5",
    })),
    resumeTenant: vi.fn<B2bTransport["resumeTenant"]>(async (_bearer, tenantId) => ({
      id: tenantId, name: "Northwind", ownerId: USER, lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "6",
    })),
    transferTenantOwnership: vi.fn<B2bTransport["transferTenantOwnership"]>(async (_bearer, tenantId, newOwnerUserId) => ({
      id: tenantId, name: "Northwind", ownerId: newOwnerUserId, lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "5",
    })),
    getSubscription: vi.fn<B2bTransport["getSubscription"]>(async (_bearer, tenantId) => ({
      tenantId, planVersionId: "plan-team", version: "2", paidThrough: "2026-12-07T09:00:00Z", renewalCancelled: false, autopayState: "CONSENTED",
    })),
    // TAS-512.
    getEntitlement: vi.fn<B2bTransport["getEntitlement"]>(async (_bearer, tenantId) => ({
      tenantId, version: "3", planVersionId: "plan-free", coveragePeriodId: "period-1", validFrom: "2026-05-01T09:00:00Z", validUntil: "2026-12-07T09:00:00Z",
      restrictions: [], limits: [{ kind: "TASK_LIFETIME", limit: "50", unlimited: false }], features: ["projects.basic"], issuedAt: "2026-11-05T10:00:00Z",
    })),
    // TAS-528.
    getProjectTaskQuota: vi.fn<B2bTransport["getProjectTaskQuota"]>(async (_bearer, _tenantId, projectId) => ({
      kind: "TASK_LIFETIME", projectId, used: "47", reserved: "0", limit: "50", unlimited: false, version: "48",
    })),
    // TAS-531.
    deleteProjectIrreversibly: vi.fn<B2bTransport["deleteProjectIrreversibly"]>(async (_bearer, tenantId, projectId) => ({
      id: "4f1c2d3e-5a6b-4c7d-8e9f-0a1b2c3d4e5f", type: "PROJECT_DELETE", state: "RUNNING", tenantId, resourceId: projectId,
      createdAt: "2026-12-10T10:00:00Z", updatedAt: "2026-12-10T10:00:00Z",
    })),
    // TAS-527.
    requestPasswordRecovery: vi.fn<B2bTransport["requestPasswordRecovery"]>(async () => ({ accepted: true, retryAfterSeconds: 60 })),
    completePasswordRecovery: vi.fn<B2bTransport["completePasswordRecovery"]>(async () => undefined),
    changeAccountPassword: vi.fn<B2bTransport["changeAccountPassword"]>(async () => undefined),
    requestAccountEmailChange: vi.fn<B2bTransport["requestAccountEmailChange"]>(async () => ({
      challengeId: "challenge-1", purpose: "CHANGE_EMAIL", expiresAt: "2026-11-11T10:10:00Z", delivery: "EMAIL", maskedDestination: "a•••@example.com",
    })),
    resendAccountEmailChange: vi.fn<B2bTransport["resendAccountEmailChange"]>(async (_bearer: string, challengeId: string) => ({
      challengeId, purpose: "CHANGE_EMAIL", expiresAt: "2026-11-11T10:10:00Z", delivery: "EMAIL", maskedDestination: "a***@example.com", retryAfterSeconds: 60,
    })),
    confirmAccountEmailChange: vi.fn<B2bTransport["confirmAccountEmailChange"]>(async () => undefined),
    createTenantDeletionChallenge: vi.fn<B2bTransport["createTenantDeletionChallenge"]>(),
    deleteTenant: vi.fn<B2bTransport["deleteTenant"]>(),
    // TAS-508.
    getAccountDeletionPrerequisites: vi.fn<B2bTransport["getAccountDeletionPrerequisites"]>(async () => ({
      allowed: true, ownedTenantIds: [], lastAdminTenantIds: [], policyReady: true, ownedTenantCount: "0", lastAdminTenantCount: "0", hasMore: false,
      reason: "", channels: [{ channel: "EMAIL", maskedDestination: "a***@example.com" }], ownedTenants: [], lastAdminTenants: [],
    })),
    createAccountDeletionChallenge: vi.fn<B2bTransport["createAccountDeletionChallenge"]>(async () => ({
      challengeId: "deletion-1", purpose: "DELETE_ACCOUNT", expiresAt: "2026-11-20T10:10:00Z", delivery: "EMAIL", maskedDestination: "a•••@example.com",
    })),
    deleteAccount: vi.fn<B2bTransport["deleteAccount"]>(async () => ({
      id: "op-delete", type: "deleteAccount", state: "PENDING", createdAt: "2026-11-20T10:00:00Z", updatedAt: "2026-11-20T10:00:00Z",
    })),
    // TAS-505.
    createTenantExport: vi.fn<B2bTransport["createTenantExport"]>(async (_bearer, tenantId) => ({
      id: EXPORT_ID, tenantId, state: "QUEUED", createdAt: "2026-11-20T21:04:00Z",
    })),
    getTenantExport: vi.fn<B2bTransport["getTenantExport"]>(async (_bearer, tenantId, exportId) => ({
      id: exportId, tenantId, state: "READY", createdAt: "2026-11-20T21:04:00Z", expiresAt: "2026-11-21T21:04:02Z", sizeBytes: "1234",
    })),
    downloadTenantExport: vi.fn<B2bTransport["downloadTenantExport"]>(async () => new Blob(["PK"], { type: "application/zip" })),
    // TAS-524.
    listTenantActivity: vi.fn<B2bTransport["listTenantActivity"]>(async (_bearer, tenantId) => ({
      items: [{ id: "record-1", tenantId, createdAt: "2026-11-05T10:00:00Z", actor: { userId: USER, platformAdmin: false }, kind: "TENANT_PAUSED", target: { type: "TENANT", id: tenantId }, outcome: "SUCCEEDED" }],
    })),
    // TAS-503.
    previewTenantInvitation: vi.fn<B2bTransport["previewTenantInvitation"]>(async () => ({
      status: 200,
      body: { tenantName: "Northwind", invitedEmailMasked: "a•••@example.com", expiresAt: "2026-11-27T14:32:00Z", requiresAccount: true },
      requestId: "rid-preview",
    })),
    acceptTenantInvitation: vi.fn<B2bTransport["acceptTenantInvitation"]>(async () => ({
      status: 200,
      body: {
        membership: { id: "m-9", tenantId: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01", userId: USER, role: "MEMBER", state: "ACTIVE", isOwner: false, version: "1" },
        grantedProjects: [],
        skippedProjects: [],
      },
      requestId: "rid-accept",
    })),
    // TAS-509.
    createTenantPersonalToken: vi.fn<B2bTransport["createTenantPersonalToken"]>(async (_bearer, body) => ({
      metadata: { id: "pat-1", tenantId: body.tenantId, name: body.name, scopes: body.scopes, createdAt: "2026-11-20T10:00:00Z", expiresAt: "2026-12-20T10:00:00Z", revoked: false },
      secret: "tsk_pat_0123456789abcdefghijklmnopqrstuvwxyzABCDEFG",
    })),
    // TAS-544: the service's answer — the state as Java's URLEncoder writes it, `~` as `%7E`.
    approveTenantOAuthGrant: vi.fn<B2bTransport["approveTenantOAuthGrant"]>(async (_bearer, body) => ({
      body: {
        grantId: GRANT,
        redirectPath: `/consent?state=${encodeURIComponent(body.authorizationRequestId).replace(/~/g, "%7E")}&tenant_grant=${GRANT}`,
        tenantId: body.tenantId,
      },
      requestId: "rid-201",
    })),
    // TAS-513.
    getBillingProfile: vi.fn(async () => ({})),
    putBillingProfile: vi.fn(async () => ({})),
    listInvoices: vi.fn<B2bTransport["listInvoices"]>(async () => ({ items: [] })),
    getInvoice: vi.fn<B2bTransport["getInvoice"]>(async (_bearer, tenantId, invoiceId) => ({ id: invoiceId, tenantId, state: "OPEN" })),
    createCheckout: vi.fn<B2bTransport["createCheckout"]>(async (_bearer, _tenantId, invoiceId) => ({ id: "checkout-1", invoiceId, state: "CREATED" })),
    getCheckout: vi.fn<B2bTransport["getCheckout"]>(async (_bearer, _tenantId, checkoutId) => ({ id: checkoutId, invoiceId: "invoice-1", state: "PENDING" })),
    getInvoiceDocument: vi.fn<B2bTransport["getInvoiceDocument"]>(async () => ({
      contentType: "application/pdf",
      disposition: null,
      body: new Blob(["%PDF-1.4"], { type: "application/pdf" }),
    })),
    requestFullSubscriptionRefund: vi.fn<B2bTransport["requestFullSubscriptionRefund"]>(async () => ({})),
    listRefunds: vi.fn<B2bTransport["listRefunds"]>(async () => ({ items: [] })),
    listDisputes: vi.fn<B2bTransport["listDisputes"]>(async () => ({ items: [] })),
    getTenantCapabilities: vi.fn<B2bTransport["getTenantCapabilities"]>(async (_bearer, tenantId) => ({ tenantId, durationsSeconds: {} })),
    // TAS-515.
    changeSubscriptionPlan: vi.fn<B2bTransport["changeSubscriptionPlan"]>(async (_bearer, tenantId) => ({
      subscription: { tenantId, planVersionId: "plan-team", version: "3", renewalCancelled: false, autopayState: "DISABLED" },
      effect: "AFTER_PAYMENT",
      invoiceId: "invoice-2",
      operationId: "operation-1",
    })),
    cancelSubscriptionRenewal: vi.fn<B2bTransport["cancelSubscriptionRenewal"]>(async (_bearer, tenantId) => ({
      tenantId, planVersionId: "plan-team", version: "3", renewalCancelled: true, autopayState: "CONSENTED",
    })),
    resumeSubscriptionRenewal: vi.fn<B2bTransport["resumeSubscriptionRenewal"]>(async (_bearer, tenantId) => ({
      tenantId, planVersionId: "plan-team", version: "4", renewalCancelled: false, autopayState: "CONSENTED",
    })),
    setAutopayConsent: vi.fn<B2bTransport["setAutopayConsent"]>(async () => ({ id: "mandate-1", state: "DISABLED", version: "41" })),
  };
}

const EXPORT_ID = "6f1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c";

type FakeTransport = ReturnType<typeof fakeTransport>;

function openTab(options: {
  local: MemoryStorage;
  session?: MemoryStorage;
  transport?: FakeTransport;
  locks?: LockManagerLike;
  events?: EventTarget | null;
}) {
  const transport = options.transport ?? fakeTransport();
  const session = options.session ?? new MemoryStorage();
  const client = new WebSessionClient({
    transport,
    local: options.local,
    session,
    locks: options.locks ?? createLocalLockManager(),
    ownershipWaitMs: 25,
    events: options.events ?? null,
  });
  return { client, transport, session };
}

/** A pending answer the test hands over when it chooses to. */
function gate<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const stored = (storage: MemoryStorage, key: string) => {
  const raw = storage.getItem(key);
  return raw === null ? null : (JSON.parse(raw) as Record<string, unknown>);
};

describe("the account family is rotated once across tabs, with its key recorded first (B1)", () => {
  it("two tabs refused together send one refresh, and both retry with the new pair", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const locks = createLocalLockManager();
    const transport = fakeTransport();
    const refreshed = gate<void>();
    const pendingAtSend: unknown[] = [];
    transport.refreshWebSession.mockImplementation(async () => {
      pendingAtSend.push(stored(local, WEB_SESSION_KEY)?.pending);
      await refreshed.promise;
      return accessSession("account-session", "g1");
    });
    const a = openTab({ local, transport, locks });
    const b = openTab({ local, transport, locks });
    const refusedOnStale = async (bearer: string | null) => {
      if (bearer === "g0-access") throw refusal(401, "AUTHENTICATION_REQUIRED");
      return bearer;
    };

    const fromA = a.client.call("session", refusedOnStale);
    const fromB = b.client.call("session", refusedOnStale);
    await vi.waitFor(() => expect(transport.refreshWebSession).toHaveBeenCalledTimes(1));
    refreshed.resolve();

    await expect(fromA).resolves.toBe("g1-access");
    await expect(fromB).resolves.toBe("g1-access");
    expect(transport.refreshWebSession).toHaveBeenCalledTimes(1);
    const [sentToken, sentKey] = transport.refreshWebSession.mock.calls[0];
    expect(sentToken).toBe(accountRecord().refreshToken);
    // The key was in storage before the request left, and is gone with the new pair.
    expect(pendingAtSend).toEqual([{ key: sentKey }]);
    expect(stored(local, WEB_SESSION_KEY)).toEqual(accountRecord("g1"));
  });

  it("retries a rotation that got no answer with the same key, from the record", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const transport = fakeTransport();
    transport.refreshWebSession
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(accessSession("account-session", "g1"));
    const { client } = openTab({ local, transport });
    const refusedOnStale = async (bearer: string | null) => {
      if (bearer === "g0-access") throw refusal(401, "AUTHENTICATION_REQUIRED");
      return bearer;
    };

    // No answer: the request keeps its 401, nobody is signed out, the key stays.
    await expect(client.call("session", refusedOnStale)).rejects.toMatchObject({ status: 401 });
    const firstKey = transport.refreshWebSession.mock.calls[0][1];
    expect(stored(local, WEB_SESSION_KEY)?.pending).toEqual({ key: firstKey });

    await expect(client.call("session", refusedOnStale)).resolves.toBe("g1-access");
    expect(transport.refreshWebSession.mock.calls[1]).toEqual([accountRecord().refreshToken, firstKey]);
    expect(stored(local, WEB_SESSION_KEY)).toEqual(accountRecord("g1"));
  });

  it("a refused rotation signs every tab out: the record goes and the account session is announced dead", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const transport = fakeTransport();
    transport.refreshWebSession.mockRejectedValue(refusal(401, "TOKEN_REVOKED"));
    const { client } = openTab({ local, transport });
    const expired = vi.fn();
    client.onSessionExpired(expired);

    await expect(
      client.call("session", async () => {
        throw refusal(401, "AUTHENTICATION_REQUIRED");
      }),
    ).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(client.hasSession()).toBe(false);
  });

  it("falls back to an in-page lock manager where the browser has none (jsdom)", async () => {
    expect((navigator as Navigator & { locks?: unknown }).locks).toBeUndefined();
    const locks = defaultLockManager();
    const order: string[] = [];
    const first = locks.request("x", {}, async () => {
      order.push("first");
      await Promise.resolve();
      order.push("first done");
    });
    const second = locks.request("x", {}, () => {
      order.push("second");
    });
    await Promise.all([first, second]);
    expect(order).toEqual(["first", "first done", "second"]);
  });
});

describe("a company session is the tab's own (B2)", () => {
  it("a duplicated tab never uses, renews or revokes the copied session, and mints its own before it answers", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const locks = createLocalLockManager();
    const a = openTab({ local, locks });
    const original = await a.client.enterCompany(NORTHWIND);
    expect(original.tenantSessionId).toBe("ts-1");

    const copied = a.session.copy();
    const transport = fakeTransport();
    transport.createTenantSession.mockImplementation(async (_bearer, tenantId) =>
      accessSession("ts-dup", "dup", tenantId),
    );
    const b = openTab({ local, locks, session: copied, transport });
    // Nothing is offered before the tab knows whose the session is.
    expect(b.client.currentWorkspace()).toBeNull();

    const own = await b.client.enterCompany(NORTHWIND);
    expect(own).toEqual({ tenantId: NORTHWIND, tenantName: null, tenantSessionId: "ts-dup", administrative: false, mfaVerified: false });
    expect(transport.createTenantSession).toHaveBeenCalledTimes(1);
    expect(transport.createTenantSession.mock.calls[0][0]).toBe("g0-access");
    expect(transport.refreshWebSession).not.toHaveBeenCalled();
    expect(transport.revokeTenantSession).not.toHaveBeenCalled();

    const bearers: (string | null)[] = [];
    await b.client.call("session", async (bearer) => bearers.push(bearer));
    expect(bearers).toEqual(["dup-access"]);
    expect(stored(copied, TAB_KEY)).toMatchObject({ tenantSessionId: "ts-dup", accessToken: "dup-access" });

    // The original tab still has, and uses, its own.
    expect(a.client.currentWorkspace()).toEqual(original);
    expect(stored(a.session, TAB_KEY)).toMatchObject({ tenantSessionId: "ts-1", accessToken: "t1-access" });
    await a.client.call("session", async (bearer) => bearers.push(bearer));
    expect(bearers).toEqual(["dup-access", "t1-access"]);
  });

  it("a reload takes the tab's session back without a request", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const first = openTab({ local });
    await first.client.enterCompany(NORTHWIND);
    // The old document is gone and its lock with it: a new manager, the same storages.
    const reloaded = openTab({ local, session: first.session });
    await vi.waitFor(() => expect(reloaded.client.currentWorkspace()?.tenantSessionId).toBe("ts-1"));
    await reloaded.client.enterCompany(NORTHWIND);
    expect(reloaded.transport.createTenantSession).not.toHaveBeenCalled();
  });

  it("only the owning tab renews its company family", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const { client, transport } = openTab({ local });
    await client.enterCompany(NORTHWIND);
    const answers = await client.call("session", async (bearer) => {
      if (bearer === "t1-access") throw refusal(401, "AUTHENTICATION_REQUIRED");
      return bearer;
    });
    expect(answers).toBe("rts-1-access");
    expect(transport.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(transport.refreshWebSession.mock.calls[0][0]).toBe("t1-refresh-0123456789abcdef0123456789");
  });
});

describe("an answer of a context the tab has left never lands (B3)", () => {
  for (const outcome of ["success", "failure"] as const) {
    it(`a late ${outcome} after a switch is WorkspaceClosedError, and its request was aborted`, async () => {
      const local = new MemoryStorage();
      signedIn(local);
      const { client } = openTab({ local });
      await client.enterCompany(NORTHWIND);
      const late = gate<string>();
      let signal: AbortSignal | null = null;
      const asked = client.call("session", (_bearer, given) => {
        signal = given;
        return late.promise;
      });
      await vi.waitFor(() => expect(signal).not.toBeNull());

      await client.enterCompany(GLOBEX);
      expect((signal as AbortSignal | null)?.aborted).toBe(true);
      if (outcome === "success") late.resolve("Northwind's projects");
      else late.reject(refusal(404, "RESOURCE_NOT_FOUND"));
      await expect(asked).rejects.toBeInstanceOf(WorkspaceClosedError);
    });
  }

  it("a request asked once a switch has begun waits and goes to the new company; one asked before is discarded", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const { client, transport } = openTab({ local });
    await client.enterCompany(NORTHWIND);
    const before = gate<string>();
    const askedBefore = client.call("session", () => before.promise);
    const created = gate<unknown>();
    transport.createTenantSession.mockImplementationOnce(() => created.promise);
    const switching = client.enterCompany(GLOBEX);
    // Asked twice for the same company: one transition, one answer.
    expect(client.enterCompany(GLOBEX)).toBe(switching);
    const send = vi.fn(async (bearer: string | null) => bearer);
    const askedAfter = client.call("session", send);
    created.resolve(accessSession("ts-g", "g-company", GLOBEX));
    await switching;
    before.resolve("Northwind's answer");
    await expect(askedBefore).rejects.toBeInstanceOf(WorkspaceClosedError);
    await expect(askedAfter).resolves.toBe("g-company-access");
    expect(send).toHaveBeenCalledTimes(1);
    expect(transport.createTenantSession).toHaveBeenCalledTimes(2);
  });

  it("a refused switch discards what waited for it rather than sending it with no company", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const { client, transport } = openTab({ local });
    transport.createTenantSession.mockRejectedValueOnce(refusal(403, "MEMBERSHIP_INACTIVE"));
    const entering = client.enterCompany(GLOBEX);
    const send = vi.fn(async () => "sent");
    const asked = client.call("session", send);
    await expect(entering).rejects.toMatchObject({ code: "MEMBERSHIP_INACTIVE" });
    await expect(asked).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(send).not.toHaveBeenCalled();
  });

  it("settles the tab's company once a reload's restoration is done", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const first = openTab({ local });
    await first.client.enterCompany(NORTHWIND);
    const reloaded = openTab({ local, session: first.session });
    await expect(reloaded.client.settleWorkspace()).resolves.toMatchObject({ tenantId: NORTHWIND, tenantSessionId: "ts-1" });
    const fresh = openTab({ local });
    await expect(fresh.client.settleWorkspace()).resolves.toBeNull();
  });

  it("entering the company the tab is in sends nothing; switching revokes the previous session best-effort", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const { client, transport } = openTab({ local });
    const changes = vi.fn();
    client.onWorkspaceChange(changes);
    await client.enterCompany(NORTHWIND);
    await client.enterCompany(NORTHWIND);
    expect(transport.createTenantSession).toHaveBeenCalledTimes(1);

    transport.revokeTenantSession.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const next = await client.enterCompany(GLOBEX);
    expect(next.tenantId).toBe(GLOBEX);
    expect(transport.revokeTenantSession).toHaveBeenCalledWith("g0-access", "ts-1", expect.any(String));
    expect(stored(local, LAST_COMPANY_KEY)).toEqual({ userId: USER, companyId: GLOBEX });
    expect(client.lastCompanyHint()).toBe(GLOBEX);
    expect(changes).toHaveBeenCalled();
  });

  it("signing out moves the epoch, ends the account session with the account's token and forgets the hint", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const { client, transport, session } = openTab({ local });
    await client.enterCompany(NORTHWIND);
    const late = gate<string>();
    const asked = client.call("session", () => late.promise);
    await client.signOut();
    late.resolve("too late");
    await expect(asked).rejects.toBeInstanceOf(WorkspaceClosedError);
    // TAS-592: one request ends the account session and, by the server's cascade, the company's.
    expect(transport.revokeWebSession).toHaveBeenCalledTimes(1);
    expect(transport.revokeWebSession).toHaveBeenCalledWith("g0-access", expect.any(String), expect.any(AbortSignal));
    expect(transport.revokeTenantSession).not.toHaveBeenCalled();
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(local.getItem(LAST_COMPANY_KEY)).toBeNull();
    expect(session.getItem(TAB_KEY)).toBeNull();
    expect(client.hasSession()).toBe(false);
    expect(client.currentWorkspace()).toBeNull();
  });
});

describe("signing out ends the account session on the server (TAS-592, DESIGN.md §4.59 R1–R2)", () => {
  async function inNorthwind(options: { events?: EventTarget; transport?: FakeTransport; local?: MemoryStorage; locks?: LockManagerLike } = {}) {
    const local = options.local ?? new MemoryStorage();
    if (local.getItem(WEB_SESSION_KEY) === null) signedIn(local);
    const tab = openTab({ local, events: options.events, transport: options.transport, locks: options.locks });
    await tab.client.enterCompany(NORTHWIND);
    return { ...tab, local };
  }

  it("with no company selected it is the same one request, with the account's bearer and a UUID key", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const { client, transport } = openTab({ local });
    await expect(client.signOut()).resolves.toEqual({ unconfirmed: null });
    expect(transport.revokeWebSession).toHaveBeenCalledTimes(1);
    expect(transport.revokeWebSession.mock.calls[0][0]).toBe("g0-access");
    expect(transport.revokeTenantSession).not.toHaveBeenCalled();
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(client.hasSession()).toBe(false);
  });

  it("inside a company it goes with the account's bearer, never the company session's, and revokes nothing else", async () => {
    const { client, transport, session, local } = await inNorthwind();
    expect(client.currentWorkspace()?.tenantSessionId).toBe("ts-1");
    await client.signOut();
    expect(transport.revokeWebSession.mock.calls.map((call) => call[0])).toEqual(["g0-access"]);
    expect(transport.revokeTenantSession).not.toHaveBeenCalled();
    expect(session.getItem(TAB_KEY)).toBeNull();
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(local.getItem(LAST_COMPANY_KEY)).toBeNull();
  });

  it("keeps the record while the request is out, and drops it with the answer", async () => {
    const answered = gate<void>();
    const transport = fakeTransport();
    transport.revokeWebSession.mockImplementationOnce(() => answered.promise);
    const { client, local } = await inNorthwind({ transport });
    const version = client.accountContextVersion();
    const out = client.signOut();
    expect(client.accountContextVersion()).toBe(version);
    await vi.waitFor(() => expect(transport.revokeWebSession).toHaveBeenCalledTimes(1));
    expect(local.getItem(WEB_SESSION_KEY)).not.toBeNull();
    // Asked while it is out: refused unsent once the sign-out is done.
    const sent = vi.fn(async () => "sent");
    const asked = client.call("session", sent);
    answered.resolve();
    await expect(out).resolves.toEqual({ unconfirmed: null });
    await expect(asked).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(sent).not.toHaveBeenCalled();
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    // The tab's own sign-out is no other account: the screen that asked for it stays (TAS-521, B1).
    expect(client.accountContextVersion()).toBe(version);
  });

  it("moves the account version when another account's session is in the record by the time the sign-out is answered", async () => {
    const answered = gate<void>();
    const transport = fakeTransport();
    transport.revokeWebSession.mockImplementationOnce(() => answered.promise);
    const { client, local } = await inNorthwind({ transport });
    const version = client.accountContextVersion();
    const out = client.signOut();
    await vi.waitFor(() => expect(transport.revokeWebSession).toHaveBeenCalledTimes(1));
    const replacement = JSON.stringify({ ...accountRecord("b"), userId: "user-b", sessionId: "b-family" });
    local.setItem(WEB_SESSION_KEY, replacement);
    answered.resolve();
    await out;
    expect(client.accountContextVersion()).toBeGreaterThan(version);
    expect(client.currentAccountId()).toBe("user-b");
    expect(local.getItem(WEB_SESSION_KEY)).toBe(replacement);
  });

  it("does not send an explicit sign-out under a replacement family before storage delivery", async () => {
    const { client, local, transport } = await inNorthwind();
    const replacement = JSON.stringify({ ...accountRecord(), sessionId: "replacement-family", accessToken: "replacement-access" });
    local.setItem(WEB_SESSION_KEY, replacement);
    await expect(client.signOut(USER)).resolves.toEqual({ unconfirmed: null });
    expect(transport.revokeWebSession).not.toHaveBeenCalled();
    expect(local.getItem(WEB_SESSION_KEY)).toBe(replacement);
  });

  it("an explicit sign-out uses the rotated token of the same original family", async () => {
    const { client, local, transport } = await inNorthwind();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(accountRecord("g1")));
    await expect(client.signOut(USER)).resolves.toEqual({ unconfirmed: null });
    expect(transport.revokeWebSession.mock.calls.map(call => call[0])).toEqual(["g1-access"]);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
  });

  it.each([
    ["no status", new TypeError("Failed to fetch"), null],
    ["a 503", refusal(503, "SERVICE_UNAVAILABLE"), "rid-SERVICE_UNAVAILABLE"],
    ["a 403", refusal(403, "SESSION_REQUIRED"), "rid-SESSION_REQUIRED"],
    ["a 404", refusal(404, "RESOURCE_NOT_FOUND"), "rid-RESOURCE_NOT_FOUND"],
    ["a 408", refusal(408, "REQUEST_TIMEOUT"), "rid-REQUEST_TIMEOUT"],
  ])("%s is unconfirmed — the records go all the same, nothing is retried and no expiry is announced (R2)", async (_name, error, requestId) => {
    const transport = fakeTransport();
    transport.revokeWebSession.mockRejectedValueOnce(error);
    const { client, local, session } = await inNorthwind({ transport });
    const expired = vi.fn();
    client.onSessionExpired(expired);
    await expect(client.signOut()).resolves.toEqual({ unconfirmed: { requestId } });
    expect(transport.revokeWebSession).toHaveBeenCalledTimes(1);
    expect(transport.refreshWebSession).not.toHaveBeenCalled();
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(session.getItem(TAB_KEY)).toBeNull();
    expect(client.hasSession()).toBe(false);
    expect(expired).not.toHaveBeenCalled();
  });

  it("an answer that does not come within the bound is unconfirmed, and the records go", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const transport = fakeTransport();
    let signal: AbortSignal | null = null;
    transport.revokeWebSession.mockImplementationOnce((_bearer, _key, given) => {
      signal = given;
      return new Promise<void>(() => undefined);
    });
    const client = new WebSessionClient({ transport, local, session: new MemoryStorage(), locks: createLocalLockManager(), events: null, signOutBoundMs: 20 });
    await expect(client.signOut()).resolves.toEqual({ unconfirmed: { requestId: null } });
    expect((signal as AbortSignal | null)?.aborted).toBe(true);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
  });

  it("a 401 on an expired access token rotates the account once under the lock and sends the same key again (session loss)", async () => {
    const transport = fakeTransport();
    transport.revokeWebSession.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    const { client, local } = await inNorthwind({ transport });
    await expect(client.signOut()).resolves.toEqual({ unconfirmed: null });
    expect(transport.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(transport.refreshWebSession.mock.calls[0][0]).toBe(accountRecord().refreshToken);
    const [first, second] = transport.revokeWebSession.mock.calls;
    expect([first[0], second[0]]).toEqual(["g0-access", "g1-access"]);
    expect(second[1]).toBe(first[1]);
    // The rotated pair is not kept: the record goes with the sign-out.
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
  });

  it("a 401 whose rotation is refused is the session already gone: a quiet sign-out, no expiry (session loss)", async () => {
    const transport = fakeTransport();
    transport.revokeWebSession.mockRejectedValueOnce(refusal(401, "TOKEN_REVOKED"));
    transport.refreshWebSession.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    const { client, local } = await inNorthwind({ transport });
    const expired = vi.fn();
    client.onSessionExpired(expired);
    await expect(client.signOut()).resolves.toEqual({ unconfirmed: null });
    expect(transport.revokeWebSession).toHaveBeenCalledTimes(1);
    expect(expired).not.toHaveBeenCalled();
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
  });

  it("a 401 whose rotation gets no answer is unconfirmed", async () => {
    const transport = fakeTransport();
    transport.revokeWebSession.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    transport.refreshWebSession.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { client } = await inNorthwind({ transport });
    await expect(client.signOut()).resolves.toEqual({ unconfirmed: { requestId: null } });
    expect(transport.revokeWebSession).toHaveBeenCalledTimes(1);
  });

  it("a 401 after the rotation is the session ended meanwhile: quiet; another refusal there is unconfirmed", async () => {
    const quiet = fakeTransport();
    quiet.revokeWebSession.mockRejectedValue(refusal(401, "AUTHENTICATION_REQUIRED"));
    await expect((await inNorthwind({ transport: quiet })).client.signOut()).resolves.toEqual({ unconfirmed: null });
    expect(quiet.revokeWebSession).toHaveBeenCalledTimes(2);

    const loud = fakeTransport();
    loud.revokeWebSession.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED")).mockRejectedValueOnce(refusal(503, "SERVICE_UNAVAILABLE"));
    await expect((await inNorthwind({ transport: loud })).client.signOut()).resolves.toEqual({
      unconfirmed: { requestId: "rid-SERVICE_UNAVAILABLE" },
    });
  });

  it("a rotation still out when the bound ends never writes its pair back", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const transport = fakeTransport();
    transport.revokeWebSession.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    const rotated = gate<unknown>();
    transport.refreshWebSession.mockImplementationOnce(() => rotated.promise);
    const client = new WebSessionClient({ transport, local, session: new MemoryStorage(), locks: createLocalLockManager(), events: null, signOutBoundMs: 20 });
    await expect(client.signOut()).resolves.toEqual({ unconfirmed: { requestId: null } });
    rotated.resolve(accessSession("account-session", "g1"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(client.hasSession()).toBe(false);
  });

  it("a company switch in flight is cancelled: it answers WorkspaceClosedError and the tab holds no company", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const transport = fakeTransport();
    const minted = gate<unknown>();
    transport.createTenantSession.mockImplementationOnce(() => minted.promise);
    const { client, session } = openTab({ local, transport });
    const switching = client.enterCompany(GLOBEX);
    await vi.waitFor(() => expect(transport.createTenantSession).toHaveBeenCalledTimes(1));
    const out = client.signOut();
    minted.resolve(accessSession("ts-9", "t9", GLOBEX));
    await expect(switching).rejects.toBeInstanceOf(WorkspaceClosedError);
    await expect(out).resolves.toEqual({ unconfirmed: null });
    // The company session minted under the account is ended by the server's cascade, not on its own.
    expect(transport.revokeWebSession).toHaveBeenCalledTimes(1);
    expect(transport.revokeTenantSession).not.toHaveBeenCalled();
    expect(client.currentWorkspace()).toBeNull();
    expect(session.getItem(TAB_KEY)).toBeNull();
    expect(local.getItem(LAST_COMPANY_KEY)).toBeNull();
  });

  it("a sibling tab sees the record go and closes as an expired session; its late 401 renews nothing", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const locks = createLocalLockManager();
    const eventsA = new EventTarget();
    const eventsB = new EventTarget();
    const transport = fakeTransport();
    const a = await inNorthwind({ local, transport, locks, events: eventsA });
    const b = await inNorthwind({ local, transport, locks, events: eventsB });
    const expiredA = vi.fn();
    const expiredB = vi.fn();
    a.client.onSessionExpired(expiredA);
    b.client.onSessionExpired(expiredB);
    // B's request is out when A signs out; the server's cascade has ended B's company session by its answer.
    const late = gate<string>();
    const asked = b.client.call("session", () => late.promise);
    await a.client.signOut();
    // The browser tells the other tabs (and never the one that wrote).
    eventsB.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY }));
    late.reject(refusal(401, "TOKEN_REVOKED"));
    await expect(asked).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(expiredB).toHaveBeenCalledTimes(1);
    expect(expiredA).not.toHaveBeenCalled();
    expect(b.client.currentWorkspace()).toBeNull();
    expect(transport.refreshWebSession).not.toHaveBeenCalled();
    expect(transport.createTenantSession).toHaveBeenCalledTimes(2);
  });

  it("another tab dropping the record while this one is signing out is no expiry here", async () => {
    const answered = gate<void>();
    const events = new EventTarget();
    const transport = fakeTransport();
    transport.revokeWebSession.mockImplementationOnce(() => answered.promise);
    const { client, local } = await inNorthwind({ transport, events });
    const expired = vi.fn();
    client.onSessionExpired(expired);
    const out = client.signOut();
    await vi.waitFor(() => expect(transport.revokeWebSession).toHaveBeenCalledTimes(1));
    local.removeItem(WEB_SESSION_KEY);
    events.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY }));
    answered.resolve();
    await expect(out).resolves.toEqual({ unconfirmed: null });
    expect(expired).not.toHaveBeenCalled();
  });

  it("with no account record there is nothing to end and nothing is sent", async () => {
    const { client, transport } = openTab({ local: new MemoryStorage() });
    await expect(client.signOut()).resolves.toEqual({ unconfirmed: null });
    expect(transport.revokeWebSession).not.toHaveBeenCalled();
  });

  it("an account found dead by a switch still out is no expiry to announce while signing out", async () => {
    const transport = fakeTransport();
    const { client, local } = await inNorthwind({ transport });
    const refused = gate<unknown>();
    transport.createTenantSession.mockImplementationOnce(() => refused.promise);
    transport.refreshWebSession.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    const expired = vi.fn();
    client.onSessionExpired(expired);
    const switching = client.enterCompany(GLOBEX);
    await vi.waitFor(() => expect(transport.createTenantSession).toHaveBeenCalledTimes(2));
    const out = client.signOut();
    refused.reject(refusal(401, "TOKEN_REVOKED"));
    await expect(switching).rejects.toBeInstanceOf(WorkspaceClosedError);
    await expect(out).resolves.toEqual({ unconfirmed: null });
    expect(expired).not.toHaveBeenCalled();
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
  });

  it("the bound counts from the press: behind a switch that never answers the records go, and the switch, answering late, holds nothing", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const transport = fakeTransport();
    const minted = gate<unknown>();
    transport.createTenantSession.mockImplementationOnce(() => minted.promise);
    const session = new MemoryStorage();
    const client = new WebSessionClient({ transport, local, session, locks: createLocalLockManager(), events: null, signOutBoundMs: 20 });
    const switching = client.enterCompany(GLOBEX);
    await vi.waitFor(() => expect(transport.createTenantSession).toHaveBeenCalledTimes(1));
    await expect(client.signOut()).resolves.toEqual({ unconfirmed: { requestId: null } });
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(client.hasSession()).toBe(false);
    minted.resolve(accessSession("ts-9", "t9", GLOBEX));
    await expect(switching).rejects.toBeInstanceOf(WorkspaceClosedError);
    // The next sign-in, asked after it, finds the queue in order and its own session in place.
    await client.signIn({ email: "a@example.com", password: "x" });
    expect(client.hasSession()).toBe(true);
    expect(client.currentWorkspace()).toBeNull();
    expect(session.getItem(TAB_KEY)).toBeNull();
    expect(transport.revokeWebSession).not.toHaveBeenCalled();
  });

  describe("the page goes away while it is out", () => {
    /** A sign-out from Northwind whose `DELETE` is never answered. */
    async function leaving() {
      const events = new EventTarget();
      const transport = fakeTransport();
      transport.revokeWebSession.mockImplementationOnce(() => new Promise<void>(() => undefined));
      const tab = await inNorthwind({ transport, events });
      const expired = vi.fn();
      tab.client.onSessionExpired(expired);
      const out = tab.client.signOut();
      await vi.waitFor(() => expect(transport.revokeWebSession).toHaveBeenCalledTimes(1));
      expect(tab.local.getItem(WEB_SESSION_KEY)).not.toBeNull();
      return { ...tab, events, out, expired };
    }

    it("the records go with it: the next page of this browser opens signed out", async () => {
      const { local, session, events } = await leaving();
      events.dispatchEvent(new Event("pagehide"));
      expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
      expect(session.getItem(TAB_KEY)).toBeNull();
      expect(local.getItem(LAST_COMPANY_KEY)).toBeNull();
      const next = openTab({ local, session });
      expect(next.client.hasSession()).toBe(false);
      await expect(next.client.settleWorkspace()).resolves.toBeNull();
    });

    it("back from the page cache it is answered at once, unconfirmed, and holds nothing; another return asks nothing", async () => {
      const { client, events, out, expired } = await leaving();
      events.dispatchEvent(new Event("pagehide"));
      const settled = vi.fn();
      void out.then(settled);
      // An ordinary `pageshow`, as at the end of every load, is no return.
      events.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: false }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(settled).not.toHaveBeenCalled();
      events.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
      await expect(out).resolves.toEqual({ unconfirmed: { requestId: null } });
      expect(client.hasSession()).toBe(false);
      expect(client.currentWorkspace()).toBeNull();
      expect(expired).not.toHaveBeenCalled();
    });

    it("Ladzu Admin's session goes the same way, and nothing of the product's", async () => {
      const key = "taska.admin.webSession";
      const local = new MemoryStorage();
      local.setItem(key, JSON.stringify(accountRecord()));
      signedIn(local);
      const events = new EventTarget();
      const transport = fakeTransport();
      transport.revokeWebSession.mockImplementationOnce(() => new Promise<void>(() => undefined));
      const client = new WebSessionClient({
        transport,
        local,
        session: new MemoryStorage(),
        locks: createLocalLockManager(),
        events,
        profile: { accountKey: key, refreshLock: "taska.admin.refresh", companies: false },
      });
      void client.signOut();
      await vi.waitFor(() => expect(transport.revokeWebSession).toHaveBeenCalledTimes(1));
      events.dispatchEvent(new Event("pagehide"));
      expect(local.getItem(key)).toBeNull();
      expect(local.getItem(WEB_SESSION_KEY)).not.toBeNull();
    });

    it("with no sign-out out, a page going away keeps the session", async () => {
      const events = new EventTarget();
      const { client, local, session } = await inNorthwind({ events });
      events.dispatchEvent(new Event("pagehide"));
      expect(local.getItem(WEB_SESSION_KEY)).not.toBeNull();
      expect(session.getItem(TAB_KEY)).not.toBeNull();
      // Nor after one that was answered, when the reader has signed in again.
      await client.signOut();
      await client.signIn({ email: "a@example.com", password: "x" });
      events.dispatchEvent(new Event("pagehide"));
      expect(client.hasSession()).toBe(true);
    });
  });

  describe("another tab meanwhile", () => {
    /** Two tabs of one browser: what one writes, the other hears. */
    function twoTabs() {
      const local = new MemoryStorage();
      signedIn(local);
      const locks = createLocalLockManager();
      const tab = () => {
        const events = new EventTarget();
        const transport = fakeTransport();
        const opened = openTab({ local, locks, events, transport });
        const expired = vi.fn();
        opened.client.onSessionExpired(expired);
        return { ...opened, expired, hears: () => events.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY })) };
      };
      return { local, a: tab(), b: tab() };
    }
    const record = (local: MemoryStorage) => stored(local, WEB_SESSION_KEY) as { userId: string; sessionId: string } | null;

    it.each(["before", "after"])("a rotation out in one tab writes nothing back when another signs out, its `storage` heard %s the answer", async (heard) => {
      const { local, a, b } = twoTabs();
      const rotated = gate<unknown>();
      b.transport.listTenants.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
      b.transport.refreshWebSession.mockImplementationOnce(() => rotated.promise);
      const listed = b.client.listTenants();
      await vi.waitFor(() => expect(b.transport.refreshWebSession).toHaveBeenCalledTimes(1));
      await expect(a.client.signOut()).resolves.toEqual({ unconfirmed: null });
      if (heard === "before") b.hears();
      rotated.resolve(accessSession("account-session", "g1"));
      await expect(listed).rejects.toBeInstanceOf(WorkspaceClosedError);
      if (heard === "after") b.hears();
      expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
      expect(b.client.hasSession()).toBe(false);
      expect(b.client.currentAccountId()).toBeNull();
      expect(b.expired).toHaveBeenCalledTimes(1);
      // Signed out, not asking again: one read, one rotation.
      expect(b.transport.listTenants).toHaveBeenCalledTimes(1);
      expect(b.transport.refreshWebSession).toHaveBeenCalledTimes(1);
    });

    it("a rotation refused after another tab signed out and in again does not sign the new session out", async () => {
      const { local, a, b } = twoTabs();
      const rotated = gate<unknown>();
      b.transport.listTenants.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
      b.transport.refreshWebSession.mockImplementationOnce(() => rotated.promise);
      const listed = b.client.listTenants();
      await vi.waitFor(() => expect(b.transport.refreshWebSession).toHaveBeenCalledTimes(1));
      await a.client.signOut();
      a.transport.startWebSession.mockResolvedValueOnce(accessSession("account-session-2", "n0"));
      await a.client.signIn({ email: "a@example.com", password: "x" });
      rotated.reject(refusal(401, "AUTHENTICATION_REQUIRED"));
      await expect(listed).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(record(local)).toMatchObject({ sessionId: "account-session-2", accessToken: "n0-access" });
      expect(b.expired).not.toHaveBeenCalled();
      expect(b.client.hasSession()).toBe(true);
    });

    it.each(["the company list", "an account route"])("%s refused again after its rotation says nothing about a session signed in since", async (route) => {
      const { local, a, b } = twoTabs();
      const again = gate<never>();
      const send = vi
        .fn<() => Promise<never>>()
        .mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"))
        .mockImplementationOnce(() => again.promise);
      b.transport.listTenants.mockImplementation(send);
      const asked = route === "the company list" ? b.client.listTenants() : b.client.call("session", send);
      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
      await a.client.signOut();
      a.transport.startWebSession.mockResolvedValueOnce(accessSession("account-session-2", "n0"));
      await a.client.signIn({ email: "a@example.com", password: "x" });
      again.reject(refusal(401, "TOKEN_REVOKED"));
      await expect(asked).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(record(local)).toMatchObject({ sessionId: "account-session-2" });
      expect(b.expired).not.toHaveBeenCalled();
      expect(send).toHaveBeenCalledTimes(2);
    });

    it("a sign-in made there while this sign-out waits its turn is not the session it ends", async () => {
      const { local, a, b } = twoTabs();
      const minted = gate<unknown>();
      a.transport.createTenantSession.mockImplementationOnce(() => minted.promise);
      const switching = a.client.enterCompany(NORTHWIND);
      await vi.waitFor(() => expect(a.transport.createTenantSession).toHaveBeenCalledTimes(1));
      const out = a.client.signOut();
      b.transport.startWebSession.mockResolvedValueOnce(accessSession("account-session-2", "n0"));
      await b.client.signIn({ email: "a@example.com", password: "x" });
      minted.resolve(accessSession("ts-9", "t9", NORTHWIND));
      await expect(switching).rejects.toBeInstanceOf(WorkspaceClosedError);
      await expect(out).resolves.toEqual({ unconfirmed: null });
      expect(a.transport.revokeWebSession.mock.calls.map((call) => call[0])).toEqual(["g0-access"]);
      expect(record(local)).toMatchObject({ sessionId: "account-session-2" });
      expect(a.client.currentWorkspace()).toBeNull();
    });

    it.each([
      ["the same account", USER],
      ["another account", "user-b"],
    ])("a sign-in made there while this sign-out is out stays — %s — and this tab goes on with it, its own company gone", async (_name, userId) => {
      const { local, a, b } = twoTabs();
      await a.client.enterCompany(NORTHWIND);
      const answered = gate<void>();
      a.transport.revokeWebSession.mockImplementationOnce(() => answered.promise);
      const out = a.client.signOut();
      await vi.waitFor(() => expect(a.transport.revokeWebSession).toHaveBeenCalledTimes(1));
      // The other tab signs out first, then in again.
      await b.client.signOut();
      a.hears();
      b.transport.startWebSession.mockResolvedValueOnce({ ...accessSession("account-session-2", "n0"), userId });
      await b.client.signIn({ email: "b@example.com", password: "x" });
      a.hears();
      local.setItem(LAST_COMPANY_KEY, "kept");
      // This tab's session ended with the other's sign-out: its `DELETE` is refused, and nothing is sent for the new one.
      answered.reject(refusal(401, "TOKEN_REVOKED"));
      await expect(out).resolves.toEqual({ unconfirmed: null });
      expect(a.transport.revokeWebSession.mock.calls.map((call) => call[0])).toEqual(["g0-access"]);
      expect(a.transport.refreshWebSession).not.toHaveBeenCalled();
      expect(record(local)).toMatchObject({ userId, sessionId: "account-session-2" });
      expect(local.getItem(LAST_COMPANY_KEY)).toBe("kept");
      expect(a.client.currentWorkspace()).toBeNull();
      expect(a.session.getItem(TAB_KEY)).toBeNull();
      expect(a.client.hasSession()).toBe(true);
      expect(a.client.currentAccountId()).toBe(userId);
      expect(a.expired).not.toHaveBeenCalled();
    });
  });
});

describe("credentials per route (§2)", () => {
  it("a tab without a company sends the account's; in a company, the company's — and the list always the account's", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const { client, transport } = openTab({ local });
    const bearers: (string | null)[] = [];
    await client.call("session", async (bearer) => bearers.push(bearer));
    await client.call("none", async (bearer) => bearers.push(bearer));
    await client.enterCompany(NORTHWIND);
    await client.call("session", async (bearer) => bearers.push(bearer));
    await client.listTenants({ limit: 100 });
    expect(bearers).toEqual(["g0-access", null, "t1-access"]);
    expect(transport.listTenants).toHaveBeenCalledWith("g0-access", { limit: 100 }, expect.any(AbortSignal));
    // The list taught the tab its company's name.
    expect(client.currentWorkspace()).toEqual({ tenantId: NORTHWIND, tenantName: "Northwind", tenantSessionId: "ts-1", administrative: false, mfaVerified: false });
  });
});

describe("refusals (§5)", () => {
  async function inNorthwind() {
    const local = new MemoryStorage();
    signedIn(local);
    const tab = openTab({ local });
    await tab.client.enterCompany(NORTHWIND);
    const closed: WorkspaceClosedEvent[] = [];
    tab.client.onWorkspaceClosed((event) => closed.push(event));
    const expired = vi.fn();
    tab.client.onSessionExpired(expired);
    return { ...tab, local, closed, expired };
  }

  it("403 MEMBERSHIP_INACTIVE closes the company with its code and request id, and revokes it best-effort", async () => {
    const { client, transport, closed, session } = await inNorthwind();
    await expect(
      client.call("session", async () => {
        throw refusal(403, "MEMBERSHIP_INACTIVE");
      }),
    ).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(closed).toEqual([
      {
        reason: "MEMBERSHIP_INACTIVE",
        tenantId: NORTHWIND,
        tenantName: null,
        requestId: "rid-MEMBERSHIP_INACTIVE",
        reasons: [],
        // The server's own words travel to the screen (api-contract-guard N1).
        message: "MEMBERSHIP_INACTIVE",
      },
    ]);
    expect(client.currentWorkspace()).toBeNull();
    expect(session.getItem(TAB_KEY)).toBeNull();
    await vi.waitFor(() => expect(transport.revokeTenantSession).toHaveBeenCalledWith("g0-access", "ts-1", expect.any(String)));
  });

  it("the legacy envelope's details.reason closes it the same way", async () => {
    const { client, closed } = await inNorthwind();
    const legacy = Object.assign(new Error("Membership is not active"), {
      status: 403,
      code: "PERMISSION_DENIED",
      details: { reason: "MEMBERSHIP_INACTIVE" },
    });
    await expect(client.call("session", async () => Promise.reject(legacy))).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(closed.map((event) => event.reason)).toEqual(["MEMBERSHIP_INACTIVE"]);
  });

  it("403 TENANT_MISMATCH closes the company with its words and request id, and never switches it", async () => {
    const { client, transport, closed } = await inNorthwind();
    await expect(
      client.call("session", async () => {
        throw refusal(403, "TENANT_MISMATCH");
      }),
    ).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(closed).toEqual([
      { reason: "TENANT_MISMATCH", tenantId: NORTHWIND, tenantName: null, requestId: "rid-TENANT_MISMATCH", reasons: [], message: "TENANT_MISMATCH" },
    ]);
    expect(client.currentWorkspace()).toBeNull();
    // Never an automatic switch to some other company: one session was made, the first.
    expect(transport.createTenantSession).toHaveBeenCalledTimes(1);
  });

  // TAS-504 (api-contract-guard B2) narrowed this on purpose: a pause or a
  // block keeps the company (the next describe); any other reason closes it.
  it("a read refused CAPABILITY_DISABLED with another reason closes the company with them; the same refusal of a write does not", async () => {
    const { client, closed } = await inNorthwind();
    const disputed = () => refusal(403, "CAPABILITY_DISABLED", ["PAYMENT_DISPUTE"]);
    const write = client.call("session", async () => Promise.reject(disputed()));
    await expect(write).rejects.toMatchObject({ code: "CAPABILITY_DISABLED" });
    expect(closed).toEqual([]);
    await expect(client.call("session", async () => Promise.reject(disputed()), { read: true })).rejects.toBeInstanceOf(
      WorkspaceClosedError,
    );
    expect(closed.map((event) => [event.reason, event.reasons])).toEqual([["CAPABILITY_DISABLED", ["PAYMENT_DISPUTE"]]]);
    expect(client.currentWorkspace()).toBeNull();
  });

  it("403 READ_ONLY refuses that one action with its reasons; the company stays open", async () => {
    const { client, closed } = await inNorthwind();
    const readOnly = refusal(403, "READ_ONLY", ["OWNER_PAUSE"]);
    const answer = client.call("session", async () => Promise.reject(readOnly));
    await expect(answer).rejects.toBe(readOnly);
    expect(refusalReasons(await answer.catch((error: unknown) => error))).toEqual(["OWNER_PAUSE"]);
    expect(closed).toEqual([]);
    expect(client.currentWorkspace()?.tenantSessionId).toBe("ts-1");
  });

  it("a refused company renewal re-selects the company once: a new session, a new context", async () => {
    const { client, transport, closed } = await inNorthwind();
    transport.refreshWebSession.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    const changes = vi.fn();
    client.onWorkspaceChange(changes);
    await expect(
      client.call("session", async () => {
        throw refusal(401, "AUTHENTICATION_REQUIRED");
      }),
    ).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(client.currentWorkspace()).toEqual({ tenantId: NORTHWIND, tenantName: null, tenantSessionId: "ts-2", administrative: false, mfaVerified: false });
    expect(changes).toHaveBeenCalled();
    expect(closed).toEqual([]);
  });

  for (const [answer, reason] of [
    [refusal(403, "MEMBERSHIP_INACTIVE"), "MEMBERSHIP_INACTIVE"],
    [refusal(404, "TENANT_NOT_FOUND"), "TENANT_NOT_FOUND"],
    [refusal(409, "INVALID_STATE"), "INVALID_STATE"],
    [new TypeError("Failed to fetch"), "TRANSPORT_FAILURE"],
  ] as const) {
    it(`a re-selection answered ${reason} closes the company with that reason`, async () => {
      const { client, transport, closed, expired } = await inNorthwind();
      transport.refreshWebSession.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
      transport.createTenantSession.mockRejectedValueOnce(answer);
      await expect(
        client.call("session", async () => {
          throw refusal(401, "AUTHENTICATION_REQUIRED");
        }),
      ).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(closed.map((event) => event.reason)).toEqual([reason]);
      expect(client.currentWorkspace()).toBeNull();
      expect(expired).not.toHaveBeenCalled();
    });
  }

  it("a re-selection whose account session is dead signs out, not closes", async () => {
    const { client, transport, closed, expired, local } = await inNorthwind();
    transport.refreshWebSession.mockRejectedValue(refusal(401, "AUTHENTICATION_REQUIRED"));
    transport.createTenantSession.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    await expect(
      client.call("session", async () => {
        throw refusal(401, "AUTHENTICATION_REQUIRED");
      }),
    ).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(closed).toEqual([]);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
  });

  it("a revoke's own 401 — backend PR #288's answer for an unknown id — never signs out", async () => {
    const { client, transport, expired, local } = await inNorthwind();
    transport.revokeTenantSession.mockRejectedValue(refusal(401, "AUTHENTICATION_REQUIRED"));
    await client.leaveCompany();
    await vi.waitFor(() => expect(transport.revokeTenantSession).toHaveBeenCalledTimes(2));
    expect(transport.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(expired).not.toHaveBeenCalled();
    expect(local.getItem(WEB_SESSION_KEY)).not.toBeNull();
  });
});

describe("sign-in (§6, B8)", () => {
  it("stores one account record, deletes the legacy pair and drops a tab of another account", async () => {
    const local = new MemoryStorage();
    local.setItem(LEGACY_ACCESS_TOKEN_KEY, "legacy-access");
    local.setItem(LEGACY_REFRESH_TOKEN_KEY, "legacy-refresh");
    const { client, transport } = openTab({ local });
    await expect(client.signIn({ email: "anna@example.com", password: "x" })).resolves.toEqual({
      status: "SIGNED_IN",
      userId: USER,
    });
    expect(transport.startWebSession).toHaveBeenCalledWith({ email: "anna@example.com", password: "x" }, expect.any(String));
    expect(stored(local, WEB_SESSION_KEY)).toEqual(accountRecord("g0"));
    expect(local.getItem(LEGACY_ACCESS_TOKEN_KEY)).toBeNull();
    expect(local.getItem(LEGACY_REFRESH_TOKEN_KEY)).toBeNull();
  });

  it("a GLOBAL_ADMIN's challenge (200 MfaChallenge) is the code step, narrowed, with nothing stored (TAS-510)", async () => {
    const local = new MemoryStorage();
    const transport = fakeTransport();
    transport.startWebSession.mockResolvedValueOnce({ ...ADMIN_CHALLENGE, extra: "ignored" });
    const { client } = openTab({ local, transport });
    await expect(client.signIn({ email: "mark@example.com", password: "x" })).resolves.toEqual({
      status: "ADMIN_MFA_REQUIRED",
      challenge: ADMIN_CHALLENGE,
    });
    expect(local.keys()).toEqual([]);
    expect(client.hasSession()).toBe(false);
  });

  it("a challenge missing a field the contract requires is an answer this build cannot read, and stores nothing", async () => {
    const local = new MemoryStorage();
    const transport = fakeTransport();
    transport.startWebSession.mockResolvedValueOnce({ ...ADMIN_CHALLENGE, maskedDestination: undefined });
    const { client } = openTab({ local, transport });
    await expect(client.signIn({ email: "mark@example.com", password: "x" })).rejects.toBeInstanceOf(MalformedAnswerError);
    expect(local.keys()).toEqual([]);
  });

  it("403 MFA_REQUIRED — a role changed under the password — rejects as it came, never the code step (TAS-510)", async () => {
    const local = new MemoryStorage();
    const transport = fakeTransport();
    const raced = refusal(403, "MFA_REQUIRED");
    transport.startWebSession.mockRejectedValueOnce(raced);
    const { client } = openTab({ local, transport });
    await expect(client.signIn({ email: "mark@example.com", password: "x" })).rejects.toBe(raced);
    expect(local.keys()).toEqual([]);
  });

  it("any other refusal rejects as it came", async () => {
    const local = new MemoryStorage();
    const transport = fakeTransport();
    const notThere = refusal(404, "NOT_FOUND");
    transport.startWebSession.mockRejectedValueOnce(notThere);
    const { client } = openTab({ local, transport });
    await expect(client.signIn({ email: "anna@example.com", password: "x" })).rejects.toBe(notThere);
    expect(local.keys()).toEqual([]);
  });
});

describe("another tab changes the account (§4)", () => {
  it("the record removed elsewhere drops this tab's company and announces the account session gone", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const events = new EventTarget();
    const { client, transport, session } = openTab({ local, events });
    await client.enterCompany(NORTHWIND);
    const expired = vi.fn();
    client.onSessionExpired(expired);

    local.removeItem(WEB_SESSION_KEY);
    events.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY }));
    expect(client.currentWorkspace()).toBeNull();
    expect(session.getItem(TAB_KEY)).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
    expect(transport.revokeTenantSession).not.toHaveBeenCalled();
  });

  it("a sibling's rotation of the same account changes nothing here", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const events = new EventTarget();
    const { client } = openTab({ local, events });
    await client.enterCompany(NORTHWIND);
    signedIn(local, "g9");
    events.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY }));
    expect(client.currentWorkspace()?.tenantSessionId).toBe("ts-1");
  });
});

/* --------------------------------------------- creating a company (TAS-501) */

describe("creating a company goes with the account session (api-contract-guard B1)", () => {
  async function inNorthwind() {
    const local = new MemoryStorage();
    signedIn(local);
    const tab = openTab({ local });
    await tab.client.enterCompany(NORTHWIND);
    return { ...tab, local };
  }

  it("from inside a company, createTenant sends WEB_GLOBAL — never the company's — with the caller's key and the body exactly", async () => {
    const { client, transport } = await inNorthwind();
    const result = await client.createTenant({ name: "Acme", planVersionId: "plan-free" }, "key-1");
    expect(transport.createTenant).toHaveBeenCalledWith("g0-access", { name: "Acme", planVersionId: "plan-free" }, "key-1");
    expect(result.tenant).toMatchObject({ id: "tenant-new", name: "Acme", lifecycle: "PROVISIONING" });
    expect(result.operation).toMatchObject({ id: "operation-new", state: "PENDING" });
    // The tab is still in Northwind: creating is not entering.
    expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
  });

  it("a 401 rotates the account family once and sends again with the same key and the same body", async () => {
    const { client, transport } = await inNorthwind();
    transport.createTenant.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    await client.createTenant({ name: "Acme", planVersionId: "plan-team" }, "key-2");
    expect(transport.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(transport.createTenant.mock.calls).toEqual([
      ["g0-access", { name: "Acme", planVersionId: "plan-team" }, "key-2"],
      ["g1-access", { name: "Acme", planVersionId: "plan-team" }, "key-2"],
    ]);
  });

  it("learns the new company's name, so the tab that enters it next is not «This company»", async () => {
    const { client } = await inNorthwind();
    await client.createTenant({ name: "Acme", planVersionId: "plan-free" }, "key-3");
    await expect(client.enterCompany("tenant-new")).resolves.toMatchObject({ tenantId: "tenant-new", tenantName: "Acme" });
  });

  it("an answer that lands after signing out is WorkspaceClosedError, and a refusal is the server's as it came", async () => {
    const { client, transport } = await inNorthwind();
    const held = gate<unknown>();
    transport.createTenant.mockReturnValueOnce(held.promise);
    const asked = client.createTenant({ name: "Acme", planVersionId: "plan-free" }, "key-4");
    await client.signOut();
    held.resolve({});
    await expect(asked).rejects.toBeInstanceOf(WorkspaceClosedError);

    const other = await inNorthwind();
    const used = refusal(409, "FREE_ELIGIBILITY_USED");
    other.transport.createTenant.mockRejectedValueOnce(used);
    await expect(other.client.createTenant({ name: "Acme", planVersionId: "plan-free" }, "key-5")).rejects.toBe(used);
  });

  it("the plans go with no credential; the company's own reads and its cancel go with the tab's company session", async () => {
    const { client, transport } = await inNorthwind();
    await client.listBillingPlans({ limit: 100 });
    expect(transport.listBillingPlans).toHaveBeenCalledWith({ limit: 100 }, expect.any(AbortSignal));
    await expect(client.getTenant(NORTHWIND)).resolves.toMatchObject({ lifecycle: "AWAITING_PAYMENT", creationDeadline: null });
    expect(transport.getTenant).toHaveBeenCalledWith("t1-access", NORTHWIND, expect.any(AbortSignal));
    await client.getTenantOperation(NORTHWIND, "operation-1");
    expect(transport.getTenantOperation).toHaveBeenCalledWith("t1-access", NORTHWIND, "operation-1", expect.any(AbortSignal));
    await expect(client.cancelTenantCreation(NORTHWIND, "4", "key-6")).resolves.toMatchObject({ lifecycle: "OWNER_CANCELLED" });
    expect(transport.cancelTenantCreation).toHaveBeenCalledWith("t1-access", NORTHWIND, "4", "key-6");
  });

  it("signing out forgets the tab's creation attempt", async () => {
    const { client, session } = await inNorthwind();
    session.setItem(TENANT_CREATION_KEY, JSON.stringify({ v: 1, userId: USER, key: "k", name: "Acme", planVersionId: "p", sentAt: "x" }));
    await client.signOut();
    expect(session.getItem(TENANT_CREATION_KEY)).toBeNull();
  });
});

describe("a company that has never opened is not closed by its refusals (api-contract-guard B4)", () => {
  async function inPending() {
    const local = new MemoryStorage();
    signedIn(local);
    const tab = openTab({ local });
    await tab.client.enterCompany(NORTHWIND);
    const closed: WorkspaceClosedEvent[] = [];
    const pending: WorkspacePendingEvent[] = [];
    tab.client.onWorkspaceClosed((event) => closed.push(event));
    tab.client.onWorkspacePending((event) => pending.push(event));
    return { ...tab, closed, pending };
  }

  it("a content read refused for PENDING_FIRST_PAYMENT tells the shell, keeps the session, revokes nothing and rejects as refused", async () => {
    const { client, transport, closed, pending } = await inPending();
    const refused = refusal(403, "CAPABILITY_DISABLED", ["PENDING_FIRST_PAYMENT"]);
    await expect(client.call("session", async () => Promise.reject(refused), { read: true })).rejects.toBe(refused);
    expect(pending).toEqual([
      { tenantId: NORTHWIND, code: "CAPABILITY_DISABLED", reasons: ["PENDING_FIRST_PAYMENT"], requestId: "rid-CAPABILITY_DISABLED" },
    ]);
    expect(closed).toEqual([]);
    expect(client.currentWorkspace()?.tenantSessionId).toBe("ts-1");
    expect(transport.revokeTenantSession).not.toHaveBeenCalled();
    // The session still answers the company's own reads.
    await expect(client.getTenant(NORTHWIND)).resolves.toMatchObject({ id: NORTHWIND });
  });

  it("so does code PAYMENT_PENDING on a read; on a write it is that write's refusal and nothing more", async () => {
    const { client, closed, pending } = await inPending();
    const refused = refusal(409, "PAYMENT_PENDING");
    await expect(client.call("session", async () => Promise.reject(refused))).rejects.toBe(refused);
    expect(pending).toEqual([]);
    await expect(client.call("session", async () => Promise.reject(refused), { read: true })).rejects.toBe(refused);
    expect(pending.map((event) => event.code)).toEqual(["PAYMENT_PENDING"]);
    expect(closed).toEqual([]);
  });

  it("a pause still closes the company, and a lapsed membership wins over the payment reason", async () => {
    const { client, closed, pending } = await inPending();
    await expect(
      client.call("session", async () => Promise.reject(refusal(403, "MEMBERSHIP_INACTIVE", ["PENDING_FIRST_PAYMENT"])), { read: true }),
    ).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(closed.map((event) => event.reason)).toEqual(["MEMBERSHIP_INACTIVE"]);
    expect(pending).toEqual([]);
  });
});


describe("a company's members, invitations and seats (TAS-502)", () => {
  async function inNorthwind() {
    const local = new MemoryStorage();
    signedIn(local);
    const tab = openTab({ local });
    await tab.client.enterCompany(NORTHWIND);
    const closed: WorkspaceClosedEvent[] = [];
    tab.client.onWorkspaceClosed((event) => closed.push(event));
    return { ...tab, local, closed };
  }

  it("every route goes with the tab's company session, the caller's key and the row's version", async () => {
    const { client, transport } = await inNorthwind();
    await client.listTenantMembers(NORTHWIND, { limit: 100 });
    await client.setTenantMemberRole(NORTHWIND, USER, "MEMBER", "4", "key-role");
    await client.setTenantMemberState(NORTHWIND, USER, "SUSPENDED", "5", "key-state");
    await client.removeTenantMember(NORTHWIND, USER, "6", "key-remove");
    await client.listTenantInvitations(NORTHWIND, { cursor: "c", limit: 100 });
    await client.createTenantInvitation(NORTHWIND, { email: "kai@example.com", role: "MEMBER", projectGrants: [{ projectId: "p", role: "VIEWER" }] }, "key-invite");
    await client.resendTenantInvitation(NORTHWIND, "inv-1", "key-resend");
    await client.revokeTenantInvitation(NORTHWIND, "inv-1", "2", "key-revoke");
    await expect(client.getTenantQuotas(NORTHWIND)).resolves.toMatchObject({ quotas: [{ kind: "SEAT", used: "4" }] });
    expect(transport.listTenantMembers.mock.calls[0].slice(0, 3)).toEqual(["t1-access", NORTHWIND, { limit: 100 }]);
    expect(transport.setTenantMemberRole.mock.calls[0]).toEqual(["t1-access", NORTHWIND, USER, "MEMBER", "4", "key-role"]);
    expect(transport.setTenantMemberState.mock.calls[0]).toEqual(["t1-access", NORTHWIND, USER, "SUSPENDED", "5", "key-state"]);
    expect(transport.removeTenantMember.mock.calls[0]).toEqual(["t1-access", NORTHWIND, USER, "6", "key-remove"]);
    expect(transport.listTenantInvitations.mock.calls[0].slice(0, 3)).toEqual(["t1-access", NORTHWIND, { cursor: "c", limit: 100 }]);
    // The body is the three fields, in one order, so a retry sends the same bytes.
    expect(JSON.stringify(transport.createTenantInvitation.mock.calls[0][2])).toBe(
      '{"email":"kai@example.com","role":"MEMBER","projectGrants":[{"projectId":"p","role":"VIEWER"}]}',
    );
    expect(transport.resendTenantInvitation.mock.calls[0]).toEqual(["t1-access", NORTHWIND, "inv-1", "key-resend"]);
    expect(transport.revokeTenantInvitation.mock.calls[0]).toEqual(["t1-access", NORTHWIND, "inv-1", "2", "key-revoke"]);
    expect(transport.getTenantQuotas.mock.calls[0].slice(0, 2)).toEqual(["t1-access", NORTHWIND]);
  });

  it("a call for a company the tab does not hold is refused without a request — never a TENANT_MISMATCH that would close it", async () => {
    const { client, transport, closed } = await inNorthwind();
    await expect(client.listTenantMembers(GLOBEX)).rejects.toBeInstanceOf(WorkspaceClosedError);
    await expect(client.setTenantMemberRole(GLOBEX, USER, "MEMBER", "1", "k")).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(transport.listTenantMembers).not.toHaveBeenCalled();
    expect(transport.setTenantMemberRole).not.toHaveBeenCalled();
    expect(closed).toEqual([]);
    // And with no company at all, nothing goes with the account session either.
    await client.leaveCompany();
    await expect(client.getTenantQuotas(NORTHWIND)).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(transport.getTenantQuotas).not.toHaveBeenCalled();
  });

  it("a 401 renews the company family and retries once with the same key, body and version", async () => {
    const { client, transport } = await inNorthwind();
    transport.setTenantMemberRole.mockImplementationOnce(async () => {
      throw refusal(401, "AUTHENTICATION_REQUIRED");
    });
    await client.setTenantMemberRole(NORTHWIND, USER, "MEMBER", "4", "key-role");
    expect(transport.setTenantMemberRole.mock.calls.map((call) => call.slice(1))).toEqual([
      [NORTHWIND, USER, "MEMBER", "4", "key-role"],
      [NORTHWIND, USER, "MEMBER", "4", "key-role"],
    ]);
    expect(transport.setTenantMemberRole.mock.calls[1][0]).not.toBe(transport.setTenantMemberRole.mock.calls[0][0]);
  });

  it("leaving: on a 202 that is not FAILED the company session is released, and nothing draws §4.35", async () => {
    const { client, transport, closed } = await inNorthwind();
    const operation = await client.leaveTenant(NORTHWIND, "key-leave");
    expect(operation).toMatchObject({ state: "SUCCEEDED" });
    expect(transport.leaveTenant.mock.calls[0]).toEqual(["t1-access", NORTHWIND, "key-leave"]);
    expect(client.currentWorkspace()).toBeNull();
    expect(transport.revokeTenantSession).toHaveBeenCalledWith("g0-access", "ts-1", expect.any(String));
    expect(closed).toEqual([]);
  });

  it("a closing refusal while leaving closes nothing; a FAILED operation keeps the session", async () => {
    const { client, transport, closed } = await inNorthwind();
    const held = gate<unknown>();
    transport.leaveTenant.mockImplementationOnce(() => held.promise);
    const leaving = client.leaveTenant(NORTHWIND, "key-leave");
    await vi.waitFor(() => expect(transport.leaveTenant).toHaveBeenCalled());
    // A read in flight meets the server's removal of the reader meanwhile.
    const inactive = refusal(403, "MEMBERSHIP_INACTIVE");
    await expect(client.call("session", async () => Promise.reject(inactive), { read: true })).rejects.toBe(inactive);
    expect(closed).toEqual([]);
    held.resolve({ id: "op", type: "leaveTenant", state: "FAILED", failureCode: "DEPENDENCY_UNAVAILABLE", createdAt: "x", updatedAt: "x" });
    await expect(leaving).resolves.toMatchObject({ state: "FAILED", failureCode: "DEPENDENCY_UNAVAILABLE" });
    expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
    // After it, the closing rule is back.
    await expect(client.call("session", async () => Promise.reject(inactive))).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(closed.map((event) => event.reason)).toEqual(["MEMBERSHIP_INACTIVE"]);
  });

  it("a leave whose answer was lost, retried with its key and refused 401/403/404, is the same success", async () => {
    const { client, transport, closed } = await inNorthwind();
    transport.leaveTenant.mockImplementationOnce(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toBeInstanceOf(TypeError);
    expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
    transport.leaveTenant.mockImplementationOnce(async () => {
      throw refusal(404, "TENANT_NOT_FOUND");
    });
    await expect(client.leaveTenant(NORTHWIND, "key-leave")).resolves.toBeNull();
    expect(transport.leaveTenant.mock.calls.map((call) => call[2])).toEqual(["key-leave", "key-leave"]);
    expect(client.currentWorkspace()).toBeNull();
    expect(closed).toEqual([]);
  });

  it("a first leave refused 403 MEMBERSHIP_INACTIVE or 404 TENANT_NOT_FOUND is that refusal, never «left» (M3)", async () => {
    for (const refused of [refusal(403, "MEMBERSHIP_INACTIVE"), refusal(404, "TENANT_NOT_FOUND")]) {
      const { client, transport, closed } = await inNorthwind();
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw refused;
      });
      await expect(client.leaveTenant(NORTHWIND, "key-first")).rejects.toBe(refused);
      expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
      expect(closed).toEqual([]);
    }
  });

  it("a lost leave is any answer that never came — none, 408 or 5xx — and never a 429 (M4)", async () => {
    for (const [lost, isLost] of [
      [new TypeError("Failed to fetch"), true],
      [refusal(408, "TIMEOUT"), true],
      [refusal(503, "DEPENDENCY_UNAVAILABLE"), true],
      [refusal(429, "RATE_LIMITED"), false],
    ] as const) {
      const { client, transport } = await inNorthwind();
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw lost;
      });
      await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toBe(lost);
      const gone = refusal(404, "TENANT_NOT_FOUND");
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw gone;
      });
      if (isLost) await expect(client.leaveTenant(NORTHWIND, "key-leave")).resolves.toBeNull();
      else await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toBe(gone);
    }
  });

  it("the retry of a lost leave is «left» by its code: another 403 or 404 is that refusal (ruling 2b)", async () => {
    for (const other of [refusal(403, "SCOPE_DENIED"), refusal(404, "RESOURCE_NOT_FOUND")]) {
      const { client, transport } = await inNorthwind();
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw new TypeError("Failed to fetch");
      });
      await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toBeInstanceOf(TypeError);
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw other;
      });
      await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toBe(other);
      expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
    }
    // 403 MEMBERSHIP_INACTIVE on the retry is «left».
    const { client, transport } = await inNorthwind();
    transport.leaveTenant.mockImplementationOnce(async () => {
      throw refusal(502, "DEPENDENCY_UNAVAILABLE");
    });
    await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toMatchObject({ status: 502 });
    transport.leaveTenant.mockImplementationOnce(async () => {
      throw refusal(403, "MEMBERSHIP_INACTIVE");
    });
    await expect(client.leaveTenant(NORTHWIND, "key-leave")).resolves.toBeNull();
    expect(client.currentWorkspace()).toBeNull();
  });

  it("with a lost leave open, another request's «no longer a member» is the leave applied: released, no closure (B-1)", async () => {
    const { client, transport, closed } = await inNorthwind();
    const left: WorkspaceLeftEvent[] = [];
    client.onWorkspaceLeft((event) => left.push(event));
    transport.leaveTenant.mockImplementationOnce(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toBeInstanceOf(TypeError);
    // A background re-read meets the server's answer first.
    await expect(
      client.call("session", async () => Promise.reject(refusal(403, "MEMBERSHIP_INACTIVE")), { read: true }),
    ).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(closed).toEqual([]);
    expect(left).toEqual([{ tenantId: NORTHWIND, tenantName: null }]);
    expect(client.currentWorkspace()).toBeNull();
    expect(transport.revokeTenantSession).toHaveBeenCalledWith("g0-access", "ts-1", expect.any(String));
  });

  it("…through renewal too: a refused refresh and a re-selection refused 404 TENANT_NOT_FOUND are «left»", async () => {
    const { client, transport, closed } = await inNorthwind();
    const left: WorkspaceLeftEvent[] = [];
    client.onWorkspaceLeft((event) => left.push(event));
    transport.leaveTenant.mockImplementationOnce(async () => {
      throw refusal(504, "DEPENDENCY_UNAVAILABLE");
    });
    await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toMatchObject({ status: 504 });
    transport.refreshWebSession.mockImplementationOnce(async () => {
      throw refusal(401, "TOKEN_REVOKED");
    });
    transport.createTenantSession.mockImplementationOnce(async () => {
      throw refusal(404, "TENANT_NOT_FOUND");
    });
    await expect(
      client.call("session", async () => Promise.reject(refusal(401, "TOKEN_REVOKED")), { read: true }),
    ).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(closed).toEqual([]);
    expect(left.map((event) => event.tenantId)).toEqual([NORTHWIND]);
    // Without a lost leave the same refusal is a closure, as TAS-500 has it.
    const second = await inNorthwind();
    await expect(
      second.client.call("session", async () => Promise.reject(refusal(403, "MEMBERSHIP_INACTIVE"))),
    ).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(second.closed.map((event) => event.reason)).toEqual(["MEMBERSHIP_INACTIVE"]);
  });

  describe("how long a lost leave is remembered (release-reviewer R2-M1, api-contract-guard P1/P2, L-a)", () => {
    async function lostLeave() {
      const tab = await inNorthwind();
      const left: WorkspaceLeftEvent[] = [];
      tab.client.onWorkspaceLeft((event) => left.push(event));
      tab.transport.leaveTenant.mockImplementationOnce(async () => {
        throw refusal(503, "DEPENDENCY_UNAVAILABLE");
      });
      await expect(tab.client.leaveTenant(NORTHWIND, "key-leave")).rejects.toMatchObject({ status: 503 });
      return { ...tab, left };
    }
    const inactive = () => refusal(403, "MEMBERSHIP_INACTIVE");
    const readRefused = (client: WebSessionClient, error: unknown) =>
      client.call("session", async () => Promise.reject(error), { read: true });

    it("A: a switch away and back is a new session — its «no longer a member» is a closure, not «left»", async () => {
      const { client, closed, left } = await lostLeave();
      await client.enterCompany(GLOBEX);
      await client.enterCompany(NORTHWIND);
      await expect(readRefused(client, inactive())).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(left).toEqual([]);
      expect(closed.map((event) => [event.tenantId, event.reason])).toEqual([[NORTHWIND, "MEMBERSHIP_INACTIVE"]]);
    });

    it("B: signing out and in forgets it", async () => {
      const { client, closed, left } = await lostLeave();
      await client.signOut();
      await client.signIn({ email: "a@example.com", password: "x" });
      await client.enterCompany(NORTHWIND);
      await expect(readRefused(client, inactive())).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(left).toEqual([]);
      expect(closed.map((event) => event.reason)).toEqual(["MEMBERSHIP_INACTIVE"]);
    });

    it("C: a successful re-selection is a new session — a later refusal is a closure", async () => {
      const { client, transport, closed, left } = await lostLeave();
      transport.refreshWebSession.mockImplementationOnce(async () => {
        throw refusal(401, "TOKEN_REVOKED");
      });
      await expect(readRefused(client, refusal(401, "TOKEN_REVOKED"))).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(client.currentWorkspace()?.tenantSessionId).toBe("ts-2");
      await expect(readRefused(client, inactive())).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(left).toEqual([]);
      expect(closed.map((event) => event.reason)).toEqual(["MEMBERSHIP_INACTIVE"]);
    });

    it("D: a 2xx of that session after the loss proves it still works — the leave did not apply", async () => {
      const { client, closed, left } = await lostLeave();
      await expect(client.call("session", async () => "an answer", { read: true })).resolves.toBe("an answer");
      await expect(readRefused(client, refusal(404, "TENANT_NOT_FOUND"))).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(left).toEqual([]);
      expect(closed.map((event) => event.reason)).toEqual(["TENANT_NOT_FOUND"]);
    });

    it("N4: a 2xx of a request sent before the loss — in flight when it was lost — proves nothing", async () => {
      const tab = await inNorthwind();
      const left: WorkspaceLeftEvent[] = [];
      tab.client.onWorkspaceLeft((event) => left.push(event));
      const inFlight = gate<string>();
      const sendRead = vi.fn(() => inFlight.promise);
      const read = tab.client.call("session", sendRead, { read: true });
      await vi.waitFor(() => expect(sendRead).toHaveBeenCalled());
      tab.transport.leaveTenant.mockImplementationOnce(async () => {
        throw refusal(503, "DEPENDENCY_UNAVAILABLE");
      });
      await expect(tab.client.leaveTenant(NORTHWIND, "key-leave")).rejects.toMatchObject({ status: 503 });
      inFlight.resolve("an answer from before");
      await expect(read).resolves.toBe("an answer from before");
      await expect(readRefused(tab.client, inactive())).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(tab.closed).toEqual([]);
      expect(left.map((event) => event.tenantId)).toEqual([NORTHWIND]);
    });

    it("N2: a retry lost again moves the record on — a read sent while the retry was out proves nothing", async () => {
      const { client, transport, closed, left } = await lostLeave();
      const retry = gate<unknown>();
      transport.leaveTenant.mockImplementationOnce(() => retry.promise);
      const leaving = client.leaveTenant(NORTHWIND, "key-leave");
      await vi.waitFor(() => expect(transport.leaveTenant).toHaveBeenCalledTimes(2));
      const inFlight = gate<string>();
      const sendRead = vi.fn(() => inFlight.promise);
      const read = client.call("session", sendRead, { read: true });
      // The read is sent before the retry's answer is lost.
      await vi.waitFor(() => expect(sendRead).toHaveBeenCalled());
      retry.reject(new TypeError("Failed to fetch"));
      await expect(leaving).rejects.toBeInstanceOf(TypeError);
      inFlight.resolve("sent while the retry was out");
      await expect(read).resolves.toBe("sent while the retry was out");
      await expect(readRefused(client, inactive())).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(closed).toEqual([]);
      expect(left.map((event) => event.tenantId)).toEqual([NORTHWIND]);
    });

    it("P1: a retry answered 429 keeps it — a later 404 retry is «left»", async () => {
      const { client, transport } = await lostLeave();
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw refusal(429, "RATE_LIMITED");
      });
      await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toMatchObject({ status: 429 });
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw refusal(404, "TENANT_NOT_FOUND");
      });
      await expect(client.leaveTenant(NORTHWIND, "key-leave")).resolves.toBeNull();
    });

    it("P2: a retry answered 429 keeps it — a background MEMBERSHIP_INACTIVE is «left»", async () => {
      const { client, transport, closed, left } = await lostLeave();
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw refusal(429, "RATE_LIMITED");
      });
      await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toMatchObject({ status: 429 });
      await expect(readRefused(client, inactive())).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(closed).toEqual([]);
      expect(left.map((event) => event.tenantId)).toEqual([NORTHWIND]);
    });

    // TAS-504 (B2): a pause no longer closes at all — and it is never «left».
    it("N2: only MEMBERSHIP_INACTIVE and TENANT_NOT_FOUND say «left» — a pause keeps the company, another reason closes it", async () => {
      const { client, closed, left } = await lostLeave();
      const paused = refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"]);
      await expect(readRefused(client, paused)).rejects.toBe(paused);
      expect(left).toEqual([]);
      expect(closed).toEqual([]);
      expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
      await expect(readRefused(client, refusal(403, "CAPABILITY_DISABLED", ["PAYMENT_DISPUTE"]))).rejects.toBeInstanceOf(
        WorkspaceClosedError,
      );
      expect(left).toEqual([]);
      expect(closed.map((event) => event.reason)).toEqual(["CAPABILITY_DISABLED"]);
    });

    it("N3: another company's refusal closes that company", async () => {
      const { client, closed, left } = await lostLeave();
      await client.enterCompany(GLOBEX);
      await expect(readRefused(client, inactive())).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(left).toEqual([]);
      expect(closed.map((event) => [event.tenantId, event.reason])).toEqual([[GLOBEX, "MEMBERSHIP_INACTIVE"]]);
    });

    it("N6: a definite refusal of the retry closes the record — a later refusal is a closure", async () => {
      const { client, transport, closed, left } = await lostLeave();
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw refusal(409, "LAST_ADMIN");
      });
      await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toMatchObject({ code: "LAST_ADMIN" });
      await expect(readRefused(client, inactive())).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(left).toEqual([]);
      expect(closed.map((event) => event.reason)).toEqual(["MEMBERSHIP_INACTIVE"]);
    });

    it("a 202 on the retry forgets it: a FAILED operation keeps the session, and a later refusal is a closure", async () => {
      const { client, transport, closed, left } = await lostLeave();
      transport.leaveTenant.mockImplementationOnce(async () => ({
        id: "op", type: "leaveTenant", state: "FAILED", failureCode: "DEPENDENCY_UNAVAILABLE", createdAt: "x", updatedAt: "x",
      }));
      await expect(client.leaveTenant(NORTHWIND, "key-leave")).resolves.toMatchObject({ state: "FAILED" });
      expect(client.currentWorkspace()?.tenantSessionId).toBe("ts-1");
      await expect(readRefused(client, inactive())).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(left).toEqual([]);
      expect(closed.map((event) => event.reason)).toEqual(["MEMBERSHIP_INACTIVE"]);
    });

    it("a «left» release forgets it: the company entered again is closed by its refusal", async () => {
      const { client, closed, left } = await lostLeave();
      await expect(readRefused(client, inactive())).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(left).toHaveLength(1);
      await client.enterCompany(NORTHWIND);
      await expect(readRefused(client, inactive())).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(left).toHaveLength(1);
      expect(closed.map((event) => event.reason)).toEqual(["MEMBERSHIP_INACTIVE"]);
    });

    it("a 401 on the retry is «left» only when renewal was refused and re-selection said «no longer a member»", async () => {
      const { client, transport, closed } = await lostLeave();
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw refusal(401, "TOKEN_REVOKED");
      });
      transport.refreshWebSession.mockImplementationOnce(async () => {
        throw refusal(401, "TOKEN_REVOKED");
      });
      transport.createTenantSession.mockImplementationOnce(async () => {
        throw refusal(404, "TENANT_NOT_FOUND");
      });
      await expect(client.leaveTenant(NORTHWIND, "key-leave")).resolves.toBeNull();
      expect(client.currentWorkspace()).toBeNull();
      expect(closed).toEqual([]);
    });

    it("L-a: a 401 whose refresh got no answer is no «left» — the record stays, and a later 404 retry is", async () => {
      const { client, transport, closed } = await lostLeave();
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw refusal(401, "TOKEN_REVOKED");
      });
      transport.refreshWebSession.mockImplementationOnce(async () => {
        throw new TypeError("Failed to fetch");
      });
      await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toMatchObject({ status: 401 });
      expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
      expect(closed).toEqual([]);
      transport.leaveTenant.mockImplementationOnce(async () => {
        throw refusal(404, "TENANT_NOT_FOUND");
      });
      await expect(client.leaveTenant(NORTHWIND, "key-leave")).resolves.toBeNull();
    });
  });

  it("a first leave refused LAST_ADMIN is that refusal: the session stays, nothing closes", async () => {
    const { client, transport, closed } = await inNorthwind();
    transport.leaveTenant.mockImplementationOnce(async () => {
      throw refusal(409, "LAST_ADMIN");
    });
    await expect(client.leaveTenant(NORTHWIND, "key-leave")).rejects.toMatchObject({ code: "LAST_ADMIN" });
    expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
    expect(closed).toEqual([]);
  });

  it("re-entering after the reader's own change mints a new session, then revokes the old one; the epoch moves", async () => {
    const { client, transport } = await inNorthwind();
    const before = client.currentWorkspace();
    const old = client.call("session", () => new Promise(() => {}));
    transport.createTenantSession.mockClear();
    transport.revokeTenantSession.mockClear();
    await client.reenterCompany(NORTHWIND);
    // The new session first, the old one revoked after it (release-reviewer L2).
    expect(transport.createTenantSession.mock.invocationCallOrder[0]).toBeLessThan(
      transport.revokeTenantSession.mock.invocationCallOrder[0],
    );
    expect(client.currentWorkspace()).toMatchObject({ tenantId: NORTHWIND, tenantSessionId: "ts-2" });
    expect(client.currentWorkspace()?.tenantSessionId).not.toBe(before?.tenantSessionId);
    expect(transport.revokeTenantSession).toHaveBeenCalledWith("g0-access", "ts-1", expect.any(String));
    await expect(old).rejects.toBeInstanceOf(WorkspaceClosedError);
    await client.listTenantMembers(NORTHWIND);
    expect(transport.listTenantMembers.mock.calls.at(-1)?.[0]).toBe("t2-access");
  });

  it("a re-entry that gets no answer keeps the session the tab has; one refused MEMBERSHIP_INACTIVE closes the company", async () => {
    const { client, transport, closed } = await inNorthwind();
    transport.createTenantSession.mockImplementationOnce(async () => {
      throw new TypeError("Failed to fetch");
    });
    await client.reenterCompany(NORTHWIND);
    expect(client.currentWorkspace()?.tenantSessionId).toBe("ts-1");
    expect(closed).toEqual([]);
    transport.createTenantSession.mockImplementationOnce(async () => {
      throw refusal(403, "MEMBERSHIP_INACTIVE");
    });
    await client.reenterCompany(NORTHWIND);
    expect(client.currentWorkspace()).toBeNull();
    expect(closed.map((event) => event.reason)).toEqual(["MEMBERSHIP_INACTIVE"]);
  });
});

describe("a pause or a block closes the projects, not the company (TAS-504, api-contract-guard B2)", () => {
  async function inNorthwind() {
    const local = new MemoryStorage();
    signedIn(local);
    const tab = openTab({ local });
    await tab.client.enterCompany(NORTHWIND);
    const closed: WorkspaceClosedEvent[] = [];
    const pending: WorkspacePendingEvent[] = [];
    const restricted: WorkspaceRestrictedEvent[] = [];
    tab.client.onWorkspaceClosed((event) => closed.push(event));
    tab.client.onWorkspacePending((event) => pending.push(event));
    tab.client.onWorkspaceRestricted((event) => restricted.push(event));
    return { ...tab, local, closed, pending, restricted };
  }
  const contentRead = (client: WebSessionClient, error: unknown) =>
    client.call("session", async () => Promise.reject(error), { read: true, content: true });

  for (const reasons of [["OWNER_PAUSE"], ["PLATFORM_BLOCK"], ["PLATFORM_BLOCK", "OWNER_PAUSE", "PAYMENT_EXPIRED"]]) {
    it(`a content read refused CAPABILITY_DISABLED ${reasons.join(", ")} keeps the session, revokes nothing, marks the tab and rejects as refused`, async () => {
      const { client, transport, closed, pending, restricted } = await inNorthwind();
      // A request already out when the refusal lands is not discarded: the epoch did not move.
      let release!: (value: string) => void;
      const inFlight = client.call("session", () => new Promise<string>((resolve) => (release = resolve)));
      const refused = refusal(403, "CAPABILITY_DISABLED", reasons);
      await expect(contentRead(client, refused)).rejects.toBe(refused);
      release("answered");
      await expect(inFlight).resolves.toBe("answered");
      expect(restricted).toEqual([{ tenantId: NORTHWIND, restricted: true, reasons, requestId: "rid-CAPABILITY_DISABLED" }]);
      expect(closed).toEqual([]);
      expect(pending).toEqual([]);
      expect(client.currentWorkspace()?.tenantSessionId).toBe("ts-1");
      expect(transport.revokeTenantSession).not.toHaveBeenCalled();
      // The company's own reads still go with the same session.
      await client.getSubscription(NORTHWIND);
      expect(transport.getSubscription.mock.calls[0][0]).toBe("t1-access");
    });
  }

  it("PENDING_FIRST_PAYMENT beside a pause is the never-opened company's (TAS-501), not this mark", async () => {
    const { client, pending, restricted, closed } = await inNorthwind();
    await expect(contentRead(client, refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE", "PENDING_FIRST_PAYMENT"]))).rejects.toMatchObject({
      code: "CAPABILITY_DISABLED",
    });
    expect(pending.map((event) => event.reasons)).toEqual([["OWNER_PAUSE", "PENDING_FIRST_PAYMENT"]]);
    expect(restricted).toEqual([]);
    expect(closed).toEqual([]);
  });

  it("a write refused the same way is that write's refusal and marks nothing; a lapsed membership still closes", async () => {
    const { client, restricted, closed } = await inNorthwind();
    await expect(client.call("session", async () => Promise.reject(refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"])))).rejects.toMatchObject({
      code: "CAPABILITY_DISABLED",
    });
    expect(restricted).toEqual([]);
    await expect(contentRead(client, refusal(403, "MEMBERSHIP_INACTIVE", ["OWNER_PAUSE"]))).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(closed.map((event) => event.reason)).toEqual(["MEMBERSHIP_INACTIVE"]);
  });

  it("the mark is lifted by a Tenant answer without either reason — never by one that still carries one", async () => {
    const { client, transport, restricted } = await inNorthwind();
    await contentRead(client, refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"])).catch(() => undefined);
    transport.getTenant.mockResolvedValueOnce({ id: NORTHWIND, name: "Northwind", ownerId: USER, lifecycle: "ACTIVE", restrictions: ["OWNER_PAUSE"], version: "4" });
    await client.getTenant(NORTHWIND);
    transport.pauseTenant.mockClear();
    await client.pauseTenant(NORTHWIND, "4", "key-pause");
    expect(restricted.map((event) => event.restricted)).toEqual([true]);
    // The owner's own resume answers the company without the pause.
    await client.resumeTenant(NORTHWIND, "5", "key-resume");
    expect(restricted.at(-1)).toEqual({ tenantId: NORTHWIND, restricted: false, reasons: [], requestId: null });
    // Said once: another answer without a mark to lift says nothing.
    await client.resumeTenant(NORTHWIND, "6", "key-resume-2");
    expect(restricted.map((event) => event.restricted)).toEqual([true, false]);
  });

  it("…and by a content read that answers — not by a read of the reader's own routes", async () => {
    const { client, restricted } = await inNorthwind();
    await contentRead(client, refusal(403, "CAPABILITY_DISABLED", ["PLATFORM_BLOCK"])).catch(() => undefined);
    await client.call("session", async () => "me", { read: true });
    await client.call("session", async () => "notifications");
    expect(restricted.map((event) => event.restricted)).toEqual([true]);
    await client.call("session", async () => "projects", { read: true, content: true });
    expect(restricted.map((event) => event.restricted)).toEqual([true, false]);
  });

  it("…and by anything that takes the company from the tab; a re-entry of the same company keeps it", async () => {
    const { client, restricted } = await inNorthwind();
    await contentRead(client, refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"])).catch(() => undefined);
    await client.reenterCompany(NORTHWIND);
    expect(restricted.map((event) => event.restricted)).toEqual([true]);
    await client.enterCompany(GLOBEX);
    expect(restricted.map((event) => [event.tenantId, event.restricted])).toEqual([
      [NORTHWIND, true],
      [NORTHWIND, false],
    ]);
    await contentRead(client, refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"])).catch(() => undefined);
    await client.signOut();
    expect(restricted.map((event) => [event.tenantId, event.restricted]).slice(2)).toEqual([
      [GLOBEX, true],
      [GLOBEX, false],
    ]);
  });
});

describe("the company's name, owner and pause (TAS-504, api-contract-guard §1)", () => {
  async function inNorthwind() {
    const local = new MemoryStorage();
    signedIn(local);
    const tab = openTab({ local });
    await tab.client.enterCompany(NORTHWIND);
    const closed: WorkspaceClosedEvent[] = [];
    tab.client.onWorkspaceClosed((event) => closed.push(event));
    return { ...tab, local, closed };
  }

  it("every command goes with the tab's company session, the caller's key and version; the answer is a Tenant", async () => {
    const { client, transport } = await inNorthwind();
    await expect(client.renameTenant(NORTHWIND, "Northwind Traders", "4", "key-rename")).resolves.toMatchObject({
      id: NORTHWIND,
      name: "Northwind Traders",
      version: "5",
    });
    // The new name is the tab's at once (the switcher, the title, the menu read it, §4.39).
    expect(client.currentWorkspace()?.tenantName).toBe("Northwind Traders");
    await expect(client.pauseTenant(NORTHWIND, "5", "key-pause")).resolves.toMatchObject({ restrictions: ["OWNER_PAUSE"] });
    await expect(client.resumeTenant(NORTHWIND, "6", "key-resume")).resolves.toMatchObject({ restrictions: [] });
    await expect(client.transferTenantOwnership(NORTHWIND, "user-b", "7", "key-transfer")).resolves.toMatchObject({ ownerId: "user-b" });
    expect(transport.renameTenant.mock.calls[0]).toEqual(["t1-access", NORTHWIND, "Northwind Traders", "4", "key-rename"]);
    expect(transport.pauseTenant.mock.calls[0]).toEqual(["t1-access", NORTHWIND, "5", "key-pause"]);
    expect(transport.resumeTenant.mock.calls[0]).toEqual(["t1-access", NORTHWIND, "6", "key-resume"]);
    expect(transport.transferTenantOwnership.mock.calls[0]).toEqual(["t1-access", NORTHWIND, "user-b", "7", "key-transfer"]);
  });

  it("the subscription: the company session, paidThrough as sent or null, an unknown autopay state kept", async () => {
    const { client, transport } = await inNorthwind();
    await expect(client.getSubscription(NORTHWIND)).resolves.toEqual({
      tenantId: NORTHWIND,
      planVersionId: "plan-team",
      version: "2",
      paidThrough: "2026-12-07T09:00:00Z",
      autopayState: "CONSENTED",
      renewalCancelled: false,
      // TAS-512: the announced terms, absent here.
      scheduledPlanVersionId: null,
      scheduledEffectiveAt: null,
      // TAS-556: the terms in force and the announced ones, absent here.
      currentTerms: null,
      announcedTerms: null,
    });
    expect(transport.getSubscription.mock.calls[0].slice(0, 2)).toEqual(["t1-access", NORTHWIND]);
    transport.getSubscription.mockResolvedValueOnce({ tenantId: NORTHWIND, planVersionId: "plan-free", version: "1", renewalCancelled: false, autopayState: "PAUSED_BY_BANK" });
    await expect(client.getSubscription(NORTHWIND)).resolves.toMatchObject({ paidThrough: null, autopayState: "PAUSED_BY_BANK" });
  });

  it("a call for a company the tab does not hold is refused without a request", async () => {
    const { client, transport, closed } = await inNorthwind();
    await expect(client.renameTenant(GLOBEX, "X", "1", "k")).rejects.toBeInstanceOf(WorkspaceClosedError);
    await expect(client.pauseTenant(GLOBEX, "1", "k")).rejects.toBeInstanceOf(WorkspaceClosedError);
    await expect(client.resumeTenant(GLOBEX, "1", "k")).rejects.toBeInstanceOf(WorkspaceClosedError);
    await expect(client.transferTenantOwnership(GLOBEX, "user-b", "1", "k")).rejects.toBeInstanceOf(WorkspaceClosedError);
    await expect(client.getSubscription(GLOBEX)).rejects.toBeInstanceOf(WorkspaceClosedError);
    for (const route of [transport.renameTenant, transport.pauseTenant, transport.resumeTenant, transport.transferTenantOwnership, transport.getSubscription]) {
      expect(route).not.toHaveBeenCalled();
    }
    expect(closed).toEqual([]);
  });

  it("a 401 renews the company family and sends the same command again: the same key, body and version", async () => {
    const { client, transport } = await inNorthwind();
    transport.transferTenantOwnership.mockImplementationOnce(async () => {
      throw refusal(401, "AUTHENTICATION_REQUIRED");
    });
    await client.transferTenantOwnership(NORTHWIND, "user-b", "7", "key-transfer");
    expect(transport.transferTenantOwnership.mock.calls.map((call) => call.slice(1))).toEqual([
      [NORTHWIND, "user-b", "7", "key-transfer"],
      [NORTHWIND, "user-b", "7", "key-transfer"],
    ]);
    expect(transport.transferTenantOwnership.mock.calls.map((call) => call[0])).toEqual(["t1-access", "rts-1-access"]);
  });

  it("a refusal is the command's own: READ_ONLY, OWNER_REQUIRED and a subscription read refused for a pause close and mark nothing", async () => {
    const { client, transport, closed } = await inNorthwind();
    const restricted: WorkspaceRestrictedEvent[] = [];
    client.onWorkspaceRestricted((event) => restricted.push(event));
    transport.renameTenant.mockRejectedValueOnce(refusal(403, "READ_ONLY", ["OWNER_PAUSE"]));
    await expect(client.renameTenant(NORTHWIND, "X", "4", "k")).rejects.toMatchObject({ code: "READ_ONLY", reasons: ["OWNER_PAUSE"] });
    transport.pauseTenant.mockRejectedValueOnce(refusal(403, "OWNER_REQUIRED"));
    await expect(client.pauseTenant(NORTHWIND, "4", "k")).rejects.toMatchObject({ code: "OWNER_REQUIRED" });
    transport.getSubscription.mockRejectedValueOnce(refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"]));
    await expect(client.getSubscription(NORTHWIND)).rejects.toMatchObject({ code: "CAPABILITY_DISABLED" });
    expect(closed).toEqual([]);
    expect(restricted).toEqual([]);
    expect(client.currentWorkspace()?.tenantSessionId).toBe("ts-1");
  });
});

describe("an app's connection approved for one company (TAS-544, api-contract-guard ruling 1)", () => {
  const ORIGIN = "https://oauth.example";
  const STATE = "Kx7~state";
  const input = { authorizationRequestId: STATE };
  const KEY = "8c3e2a10-5b4d-4f6e-9a7b-1c2d3e4f5a6b";

  async function inNorthwind() {
    vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", ORIGIN);
    const local = new MemoryStorage();
    signedIn(local);
    const tab = openTab({ local });
    await tab.client.enterCompany(NORTHWIND);
    return tab;
  }

  afterEach(() => vi.unstubAllEnvs());

  it("sends exactly the contract's two fields in its order (develop 51aeb232, TAS-556), the key, and the company session; the checked answer back", async () => {
    const { client, transport } = await inNorthwind();
    await expect(client.approveTenantOAuthGrant(NORTHWIND, input, KEY)).resolves.toEqual({
      grantId: GRANT,
      tenantId: NORTHWIND,
      redirectPath: `/consent?state=Kx7%7Estate&tenant_grant=${GRANT}`,
    });
    const [bearer, body, key] = transport.approveTenantOAuthGrant.mock.calls[0];
    expect(bearer).toBe("t1-access");
    expect(key).toBe(KEY);
    expect(JSON.stringify(body)).toBe(
      `{"tenantId":"${NORTHWIND}","authorizationRequestId":"${STATE}"}`,
    );
  });

  it("a 401 renews the company session and sends the same key and bytes again", async () => {
    const { client, transport } = await inNorthwind();
    transport.approveTenantOAuthGrant.mockImplementationOnce(async () => {
      throw refusal(401, "AUTHENTICATION_REQUIRED");
    });
    await expect(client.approveTenantOAuthGrant(NORTHWIND, input, KEY)).resolves.toMatchObject({ grantId: GRANT });
    const calls = transport.approveTenantOAuthGrant.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls.map(([bearer]) => bearer)).toEqual(["t1-access", "rts-1-access"]);
    expect(calls.map(([, , key]) => key)).toEqual([KEY, KEY]);
    expect(JSON.stringify(calls[1][1])).toBe(JSON.stringify(calls[0][1]));
  });

  it("a tab not holding that company, and a build without the origin, send nothing", async () => {
    const { client, transport } = await inNorthwind();
    await expect(client.approveTenantOAuthGrant(GLOBEX, input, KEY)).rejects.toBeInstanceOf(WorkspaceClosedError);
    vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", "https://oauth.example/consent");
    await expect(client.approveTenantOAuthGrant(NORTHWIND, input, KEY)).rejects.toBeInstanceOf(TenancyUnavailableError);
    expect(transport.approveTenantOAuthGrant).not.toHaveBeenCalled();
  });

  it.each([
    ["another company", { tenantId: GLOBEX }],
    ["another state", { redirectPath: `/consent?state=other&tenant_grant=${GRANT}` }],
    ["another origin", { redirectPath: `//evil.example/consent?state=${STATE}&tenant_grant=${GRANT}` }],
    ["a grant that is not a UUID", { grantId: "g-1", redirectPath: `/consent?state=${STATE}&tenant_grant=g-1` }],
  ])("a 201 naming %s rejects MismatchedApprovalError with its request id, and nothing of the answer", async (_name, change) => {
    const { client, transport } = await inNorthwind();
    transport.approveTenantOAuthGrant.mockImplementationOnce(async (_bearer, body) => ({
      body: { grantId: GRANT, redirectPath: `/consent?state=${body.authorizationRequestId}&tenant_grant=${GRANT}`, tenantId: body.tenantId, ...change },
      requestId: "rid-201",
    }));
    const error = await client.approveTenantOAuthGrant(NORTHWIND, input, KEY).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(MismatchedApprovalError);
    expect((error as MismatchedApprovalError).requestId).toBe("rid-201");
    expect(JSON.stringify(error)).not.toContain(STATE);
    // A write: the company stays the tab's.
    expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
  });

  it("CAPABILITY_DISABLED rejects the call only; MEMBERSHIP_INACTIVE closes the company and says so", async () => {
    const { client, transport } = await inNorthwind();
    const closed: WorkspaceClosedEvent[] = [];
    client.onWorkspaceClosed((event) => closed.push(event));
    transport.approveTenantOAuthGrant.mockImplementationOnce(async () => {
      throw Object.assign(refusal(403, "CAPABILITY_DISABLED"), { details: { disabledFlags: "FREE_MCP" } });
    });
    await expect(client.approveTenantOAuthGrant(NORTHWIND, input, KEY)).rejects.toMatchObject({ code: "CAPABILITY_DISABLED" });
    expect(closed).toEqual([]);
    transport.approveTenantOAuthGrant.mockImplementationOnce(async () => {
      throw refusal(403, "MEMBERSHIP_INACTIVE");
    });
    await expect(client.approveTenantOAuthGrant(NORTHWIND, input, KEY)).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(closed.map((event) => [event.reason, event.requestId])).toEqual([["MEMBERSHIP_INACTIVE", "rid-MEMBERSHIP_INACTIVE"]]);
  });
});

/* ------------------------------------ the account's own credentials (TAS-527) */

describe("the account's credentials: credentials, bodies, proof and the cross-tab signal (TAS-527)", () => {
  async function inNorthwind(events: EventTarget | null = null) {
    const local = new MemoryStorage();
    signedIn(local);
    const tab = openTab({ local, events });
    await tab.client.enterCompany(NORTHWIND);
    return { ...tab, local };
  }

  it("the two recovery routes go with no credential, the bodies exactly, and a 401 there renews nothing", async () => {
    const { client, transport } = await inNorthwind();
    await expect(client.requestPasswordRecovery("anna@example.com", "key-r")).resolves.toEqual({ retryAfterSeconds: 60 });
    expect(transport.requestPasswordRecovery).toHaveBeenCalledWith({ email: "anna@example.com" }, "key-r");
    await client.completePasswordRecovery("t".repeat(43), "a long new password", "key-c");
    expect(transport.completePasswordRecovery).toHaveBeenCalledWith({ token: "t".repeat(43), newPassword: "a long new password" }, "key-c");
    expect(Object.keys(transport.completePasswordRecovery.mock.calls[0][0])).toEqual(["token", "newPassword"]);

    const dead = refusal(401, "AUTHENTICATION_REQUIRED");
    transport.completePasswordRecovery.mockRejectedValueOnce(dead);
    await expect(client.completePasswordRecovery("t".repeat(43), "a long new password", "key-d")).rejects.toBe(dead);
    expect(transport.refreshWebSession).not.toHaveBeenCalled();
    expect(client.hasSession()).toBe(true);
    expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
  });

  it("every 202 is the acknowledgement; only a whole wait ≥ 0 is read (enumeration safety, B4)", async () => {
    const { client, transport } = await inNorthwind();
    for (const [body, wait] of [
      [{ accepted: true, retryAfterSeconds: 0 }, 0],
      [{ accepted: true, retryAfterSeconds: 12.5 }, null],
      [{ accepted: true }, null],
      [{ accepted: false, retryAfterSeconds: 30, sent: true }, 30],
      [undefined, null],
    ] as const) {
      transport.requestPasswordRecovery.mockResolvedValueOnce(body);
      await expect(client.requestPasswordRecovery("x@example.com", "k")).resolves.toEqual({ retryAfterSeconds: wait });
    }
  });

  it("from inside a company the three commands send WEB_GLOBAL, never the company's, with the caller's key and the bodies exactly", async () => {
    const { client, transport } = await inNorthwind();
    await client.changeAccountPassword("old one", "a long new password", "key-p");
    expect(transport.changeAccountPassword).toHaveBeenCalledWith("g0-access", { currentPassword: "old one", newPassword: "a long new password" }, "key-p");
    const challenge = await client.requestAccountEmailChange("new@example.com", "old one", "key-e");
    expect(transport.requestAccountEmailChange).toHaveBeenCalledWith("g0-access", { newEmail: "new@example.com", currentPassword: "old one" }, "key-e");
    expect(Object.keys(transport.requestAccountEmailChange.mock.calls[0][1])).toEqual(["newEmail", "currentPassword"]);
    expect(challenge).toEqual({
      challengeId: "challenge-1",
      expiresAt: "2026-11-11T10:10:00Z",
      delivery: "EMAIL",
      maskedDestination: "a•••@example.com",
      retryAfterSeconds: null,
      resendsRemaining: null,
    });
    // `currentPassword: null` is left out, not sent.
    await client.requestAccountEmailChange("new@example.com", null, "key-f");
    expect(transport.requestAccountEmailChange.mock.calls[1][1]).toEqual({ newEmail: "new@example.com" });
    await client.confirmAccountEmailChange("challenge-1", "12345678", "key-g");
    expect(transport.confirmAccountEmailChange).toHaveBeenCalledWith("g0-access", { challengeId: "challenge-1", code: "12345678" }, "key-g");
    expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
  });

  it("a challenge for another purpose, or without an id, is refused as malformed; a strange delivery is kept as sent", async () => {
    const { client, transport } = await inNorthwind();
    transport.requestAccountEmailChange.mockResolvedValueOnce({ challengeId: "c", purpose: "DELETE_ACCOUNT", expiresAt: "2026-11-11T10:10:00Z", delivery: "EMAIL", maskedDestination: "m" });
    await expect(client.requestAccountEmailChange("new@example.com", "p", "k1")).rejects.toBeInstanceOf(MalformedAnswerError);
    transport.requestAccountEmailChange.mockResolvedValueOnce({ purpose: "CHANGE_EMAIL" });
    const malformed = await client.requestAccountEmailChange("new@example.com", "p", "k2").catch((error: unknown) => error);
    expect(malformed).toBeInstanceOf(MalformedAnswerError);
    // Answered, with nothing of anybody's server in it: no status, code, id or words.
    expect(wasAnswered(malformed)).toBe(true);
    expect(apiErrorFacts(malformed)).toEqual({ message: null, requestId: null, status: null, code: null, details: null });
    transport.requestAccountEmailChange.mockResolvedValueOnce({ challengeId: "c", purpose: "CHANGE_EMAIL", expiresAt: "soon", delivery: "PIGEON" });
    await expect(client.requestAccountEmailChange("new@example.com", "p", "k3")).resolves.toEqual({
      challengeId: "c",
      expiresAt: null,
      delivery: "PIGEON",
      maskedDestination: null,
      retryAfterSeconds: null,
      resendsRemaining: null,
    });
  });

  it("Send a new code (TAS-559 guard 2.1): WEB_GLOBAL, the challenge and the key, no body; another challenge's 201 is malformed", async () => {
    const { client, transport } = await inNorthwind();
    const changed = vi.fn();
    client.onAccountChanged(changed);
    await expect(client.resendAccountEmailChange("challenge-1", "key-n")).resolves.toEqual({
      challengeId: "challenge-1",
      expiresAt: "2026-11-11T10:10:00Z",
      delivery: "EMAIL",
      maskedDestination: "a***@example.com",
      retryAfterSeconds: 60,
      resendsRemaining: null,
    });
    expect(transport.resendAccountEmailChange).toHaveBeenCalledWith("g0-access", "challenge-1", "key-n");
    transport.resendAccountEmailChange.mockResolvedValueOnce({
      challengeId: "challenge-2",
      purpose: "CHANGE_EMAIL",
      expiresAt: "2026-11-11T10:10:00Z",
      delivery: "EMAIL",
      maskedDestination: "a***@example.com",
    });
    await expect(client.resendAccountEmailChange("challenge-1", "key-o")).rejects.toBeInstanceOf(MalformedAnswerError);
    transport.resendAccountEmailChange.mockResolvedValueOnce({ challengeId: "challenge-1", purpose: "DELETE_ACCOUNT" });
    await expect(client.resendAccountEmailChange("challenge-1", "key-p")).rejects.toBeInstanceOf(MalformedAnswerError);
    // A refusal is passed on as it came; a resend never tells of an account change.
    const tooMany = Object.assign(refusal(429, "RATE_LIMITED"), { retryAfterSeconds: 60 });
    transport.resendAccountEmailChange.mockRejectedValueOnce(tooMany);
    await expect(client.resendAccountEmailChange("challenge-1", "key-q")).rejects.toBe(tooMany);
    expect(changed).not.toHaveBeenCalled();
    expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
  });

  it("proof: a 401 that survives a successful rotation is the command's own refusal — the retry's, as it came, nobody signed out (F3)", async () => {
    const { client, transport, local } = await inNorthwind();
    const expired = vi.fn();
    client.onSessionExpired(expired);
    // The first may be an expired access token's; the retry's is the command's own, and its id is the one to show.
    const first = Object.assign(refusal(401, "AUTHENTICATION_REQUIRED"), { requestId: "rid-expired-token" });
    const second = Object.assign(refusal(401, "AUTHENTICATION_REQUIRED"), { requestId: "rid-the-command" });
    transport.changeAccountPassword.mockRejectedValueOnce(first).mockRejectedValueOnce(second);
    await expect(client.changeAccountPassword("typo", "a long new password", "key-1")).rejects.toBe(second);
    // Rotated once, sent twice with the same key and body, and the account lives on.
    expect(transport.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(transport.changeAccountPassword.mock.calls).toEqual([
      ["g0-access", { currentPassword: "typo", newPassword: "a long new password" }, "key-1"],
      ["g1-access", { currentPassword: "typo", newPassword: "a long new password" }, "key-1"],
    ]);
    expect(expired).not.toHaveBeenCalled();
    expect(client.hasSession()).toBe(true);
    expect(stored(local, WEB_SESSION_KEY)).toEqual(accountRecord("g1"));
    expect(client.currentWorkspace()?.tenantId).toBe(NORTHWIND);
  });

  it("without proof the same 401 still ends the account — the rule `proof` is the exception to", async () => {
    const { client, transport } = await inNorthwind();
    const expired = vi.fn();
    client.onSessionExpired(expired);
    transport.createTenant
      .mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"))
      .mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    await expect(client.createTenant({ name: "Acme", planVersionId: "plan-free" }, "key-x")).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("a refused rotation is the account dying, with proof too: every tab signs out, and the command is WorkspaceClosedError", async () => {
    const { client, transport } = await inNorthwind();
    const expired = vi.fn();
    client.onSessionExpired(expired);
    transport.confirmAccountEmailChange.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    transport.refreshWebSession.mockRejectedValueOnce(refusal(401, "TOKEN_REVOKED"));
    await expect(client.confirmAccountEmailChange("c", "12345678", "key-2")).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(client.hasSession()).toBe(false);
  });

  it("no answer at all is passed on as it came, with nothing renewed (a retry sends the same key)", async () => {
    const { client, transport } = await inNorthwind();
    const lost = new TypeError("Failed to fetch");
    transport.requestAccountEmailChange.mockRejectedValueOnce(lost);
    await expect(client.requestAccountEmailChange("new@example.com", "p", "key-3")).rejects.toBe(lost);
    expect(transport.refreshWebSession).not.toHaveBeenCalled();
  });

  it("a 204 writes the data-free signal and tells this tab; another tab of the same account is told by `storage`", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const locks = createLocalLockManager();
    const eventsB = new EventTarget();
    const transport = fakeTransport();
    const a = openTab({ local, locks, transport });
    const b = openTab({ local, locks, transport, events: eventsB });
    await a.client.enterCompany(NORTHWIND);
    await b.client.enterCompany(GLOBEX);
    const heardA = vi.fn();
    const heardB = vi.fn();
    a.client.onAccountChanged(heardA);
    b.client.onAccountChanged(heardB);

    await a.client.confirmAccountEmailChange("challenge-1", "12345678", "key-4");
    expect(heardA).toHaveBeenCalledTimes(1);
    const signal = local.getItem(ACCOUNT_REVISION_KEY);
    const parsed = JSON.parse(signal ?? "null") as Record<string, unknown>;
    // A nonce and the account's id — never the address, the password, the code or any answer.
    expect(Object.keys(parsed).sort()).toEqual(["nonce", "userId"]);
    expect(parsed.userId).toBe(USER);
    expect(signal).not.toContain("12345678");
    expect(signal).not.toContain("challenge-1");

    eventsB.dispatchEvent(new StorageEvent("storage", { key: ACCOUNT_REVISION_KEY, newValue: signal }));
    expect(heardB).toHaveBeenCalledTimes(1);
    // Another account's signal, and one that is not a signal, are nothing to this tab.
    eventsB.dispatchEvent(new StorageEvent("storage", { key: ACCOUNT_REVISION_KEY, newValue: JSON.stringify({ nonce: "n", userId: "someone-else" }) }));
    eventsB.dispatchEvent(new StorageEvent("storage", { key: ACCOUNT_REVISION_KEY, newValue: "not json" }));
    expect(heardB).toHaveBeenCalledTimes(1);
    // Nothing else moved: B keeps its company and its session.
    expect(b.client.currentWorkspace()?.tenantId).toBe(GLOBEX);

    await a.client.changeAccountPassword("p", "a long new password", "key-5");
    expect(heardA).toHaveBeenCalledTimes(2);
  });

  it("a refused command writes no signal and tells nobody", async () => {
    const { client, transport, local } = await inNorthwind();
    const heard = vi.fn();
    client.onAccountChanged(heard);
    transport.changeAccountPassword.mockRejectedValueOnce(refusal(400, "VALIDATION_FAILED"));
    await expect(client.changeAccountPassword("p", "short", "key-6")).rejects.toMatchObject({ status: 400 });
    expect(local.getItem(ACCOUNT_REVISION_KEY)).toBeNull();
    expect(heard).not.toHaveBeenCalled();
  });

  it("an answer that lands after signing out is WorkspaceClosedError", async () => {
    const { client, transport } = await inNorthwind();
    const held = gate<undefined>();
    transport.confirmAccountEmailChange.mockReturnValueOnce(held.promise);
    const asked = client.confirmAccountEmailChange("c", "12345678", "key-7");
    await vi.waitFor(() => expect(transport.confirmAccountEmailChange).toHaveBeenCalledTimes(1));
    await client.signOut();
    held.resolve(undefined);
    await expect(asked).rejects.toBeInstanceOf(WorkspaceClosedError);
  });
});

/* ------------------------------------------- deleting the account (TAS-508) */

describe("deleting the account: credentials, bodies, narrowing and the epoch rule (TAS-508, api-contract-guard B3, B4, B7)", () => {
  async function inNorthwind(events: EventTarget | null = null, local = new MemoryStorage(), locks = createLocalLockManager(), transport = fakeTransport()) {
    if (local.getItem(WEB_SESSION_KEY) === null) signedIn(local);
    const tab = openTab({ local, events, locks, transport });
    await tab.client.enterCompany(NORTHWIND);
    return { ...tab, local };
  }

  it("from inside a company all three send WEB_GLOBAL with the caller's key and the bodies exactly", async () => {
    const { client, transport } = await inNorthwind();
    await expect(client.getAccountDeletionPrerequisites()).resolves.toMatchObject({ allowed: true, policyReady: true });
    expect(transport.getAccountDeletionPrerequisites).toHaveBeenCalledWith("g0-access");
    await expect(client.createAccountDeletionChallenge("EMAIL", "key-c")).resolves.toEqual({
      challengeId: "deletion-1",
      expiresAt: "2026-11-20T10:10:00Z",
      delivery: "EMAIL",
      maskedDestination: "a•••@example.com",
    });
    expect(transport.createAccountDeletionChallenge).toHaveBeenCalledWith("g0-access", { channel: "EMAIL" }, "key-c");
    await client.createAccountDeletionChallenge("TELEGRAM", "key-t");
    expect(transport.createAccountDeletionChallenge).toHaveBeenLastCalledWith("g0-access", { channel: "TELEGRAM" }, "key-t");
    await expect(client.deleteAccount("deletion-1", "12345678", "key-d")).resolves.toMatchObject({ id: "op-delete", state: "PENDING" });
    expect(transport.deleteAccount).toHaveBeenCalledWith("g0-access", { challengeId: "deletion-1", code: "12345678", confirmed: true }, "key-d");
    expect(Object.keys(transport.deleteAccount.mock.calls[0][1])).toEqual(["challengeId", "code", "confirmed"]);
    // Nobody is signed out by the session layer: the screen does that.
    expect(client.hasSession()).toBe(true);
  });

  it("a read that does not narrow and a challenge for another purpose are malformed; a 202 that does not narrow is null, accepted", async () => {
    const { client, transport } = await inNorthwind();
    transport.getAccountDeletionPrerequisites.mockResolvedValueOnce({ allowed: "yes", policyReady: true });
    await expect(client.getAccountDeletionPrerequisites()).rejects.toBeInstanceOf(MalformedAnswerError);
    transport.createAccountDeletionChallenge.mockResolvedValueOnce({ challengeId: "c", purpose: "CHANGE_EMAIL", delivery: "EMAIL" });
    await expect(client.createAccountDeletionChallenge("EMAIL", "k")).rejects.toBeInstanceOf(MalformedAnswerError);
    transport.deleteAccount.mockResolvedValueOnce({ state: "PENDING" });
    await expect(client.deleteAccount("c", "12345678", "k")).resolves.toBeNull();
  });

  it("the read and the challenge are ordinary account commands: a refused renewal signs every tab out", async () => {
    const { client, transport } = await inNorthwind();
    const expired = vi.fn();
    client.onSessionExpired(expired);
    transport.getAccountDeletionPrerequisites.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    transport.refreshWebSession.mockRejectedValueOnce(refusal(401, "TOKEN_REVOKED"));
    await expect(client.getAccountDeletionPrerequisites()).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("after an unknown answer, a 401 a renewal cannot cure, or after one that did, is unconfirmed — and nobody is expired here", async () => {
    const { client, transport } = await inNorthwind();
    const expired = vi.fn();
    client.onSessionExpired(expired);
    // Renewal refused: the earlier press may have revoked every session.
    transport.deleteAccount.mockRejectedValueOnce(refusal(401, "TOKEN_REVOKED"));
    transport.refreshWebSession.mockRejectedValueOnce(refusal(401, "TOKEN_REVOKED"));
    await expect(client.deleteAccount("c", "12345678", "key-1", { afterUnknown: true })).rejects.toBeInstanceOf(DeletionUnconfirmedError);
    expect(expired).not.toHaveBeenCalled();
    expect(client.hasSession()).toBe(true);

    // Renewed, and the retry — same key, same body — still 401 (`proof`).
    const other = await inNorthwind();
    other.transport.deleteAccount.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED")).mockRejectedValueOnce(refusal(401, "TOKEN_REVOKED"));
    await expect(other.client.deleteAccount("c", "12345678", "key-2", { afterUnknown: true })).rejects.toBeInstanceOf(DeletionUnconfirmedError);
    expect(other.transport.deleteAccount.mock.calls.map((call) => call[2])).toEqual(["key-2", "key-2"]);
  });

  it("on any other press a 401 was refused at authentication — the account commands' way, never unconfirmed (build note 1)", async () => {
    // A refused renewal signs every tab out, as for TAS-527's commands.
    const { client, transport } = await inNorthwind();
    const expired = vi.fn();
    client.onSessionExpired(expired);
    transport.deleteAccount.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    transport.refreshWebSession.mockRejectedValueOnce(refusal(401, "TOKEN_REVOKED"));
    await expect(client.deleteAccount("c", "12345678", "key-3")).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(client.hasSession()).toBe(false);

    // A 401 that survives a renewal that succeeded is the command's own refusal, answered as it came — the retry's.
    const other = await inNorthwind();
    const otherExpired = vi.fn();
    other.client.onSessionExpired(otherExpired);
    const own = Object.assign(refusal(401, "AUTHENTICATION_REQUIRED"), { requestId: "rid-the-command" });
    other.transport.deleteAccount.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED")).mockRejectedValueOnce(own);
    await expect(other.client.deleteAccount("c", "12345678", "key-4", { afterUnknown: false })).rejects.toBe(own);
    expect(otherExpired).not.toHaveBeenCalled();
    expect(other.client.hasSession()).toBe(true);

    // A 401 whose renewal got no answer: as it came too.
    const third = await inNorthwind();
    const first = refusal(401, "AUTHENTICATION_REQUIRED");
    third.transport.deleteAccount.mockRejectedValueOnce(first);
    third.transport.refreshWebSession.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(third.client.deleteAccount("c", "12345678", "key-5")).rejects.toBe(first);
  });

  it("a refusal with a status, and no answer at all, are passed on as they came", async () => {
    const { client, transport } = await inNorthwind();
    const wrong = refusal(400, "VALIDATION_FAILED");
    transport.deleteAccount.mockRejectedValueOnce(wrong);
    await expect(client.deleteAccount("c", "00000000", "k")).rejects.toBe(wrong);
    const gone = new TypeError("Failed to fetch");
    transport.deleteAccount.mockRejectedValueOnce(gone);
    await expect(client.deleteAccount("c", "12345678", "k")).rejects.toBe(gone);
    expect(transport.refreshWebSession).not.toHaveBeenCalled();
  });

  it("nothing is sent once the tab has signed out", async () => {
    const { client, transport } = await inNorthwind();
    await client.signOut();
    await expect(client.deleteAccount("c", "12345678", "k")).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(transport.deleteAccount).not.toHaveBeenCalled();
  });

  describe("the retry after an unknown answer goes with the bearer the lost press went with (TAS-559 guard 3.5)", () => {
    it("pinned: the same bearer, key and body after a renewal in between, with no renewal of its own", async () => {
      const { client, transport } = await inNorthwind();
      transport.deleteAccount.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await expect(client.deleteAccount("c", "12345678", "key-l")).rejects.toBeInstanceOf(TypeError);
      expect(transport.deleteAccount.mock.calls[0][0]).toBe("g0-access");
      // Another account command renews the family meanwhile.
      transport.getAccountDeletionPrerequisites.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
      await client.getAccountDeletionPrerequisites();
      expect(transport.refreshWebSession).toHaveBeenCalledTimes(1);
      const refreshes = transport.refreshWebSession.mock.calls.length;
      await expect(client.deleteAccount("c", "12345678", "key-l", { afterUnknown: true })).resolves.toMatchObject({ id: "op-delete" });
      expect(transport.deleteAccount.mock.calls[1]).toEqual(["g0-access", { challengeId: "c", code: "12345678", confirmed: true }, "key-l"]);
      expect(transport.refreshWebSession).toHaveBeenCalledTimes(refreshes);
      // The 202 lets the pin go: a later press goes with the current bearer.
      await client.deleteAccount("c", "12345678", "key-m", { afterUnknown: true });
      expect(transport.deleteAccount.mock.calls[2][0]).toBe("g1-access");
    });

    it("a 401 on the pinned bearer is unconfirmed — never a renewal, never «not deleted» — and nobody is expired", async () => {
      const { client, transport } = await inNorthwind();
      const expired = vi.fn();
      client.onSessionExpired(expired);
      transport.deleteAccount.mockRejectedValueOnce(refusal(504, "INTERNAL"));
      await expect(client.deleteAccount("c", "12345678", "key-a")).rejects.toMatchObject({ status: 504 });
      transport.deleteAccount.mockRejectedValueOnce(refusal(401, "TOKEN_REVOKED"));
      await expect(client.deleteAccount("c", "12345678", "key-a", { afterUnknown: true })).rejects.toBeInstanceOf(DeletionUnconfirmedError);
      expect(transport.refreshWebSession).not.toHaveBeenCalled();
      expect(expired).not.toHaveBeenCalled();
    });

    it("only for the same challenge and code; a definite refusal, a sign-out and another code let it go", async () => {
      const { client, transport } = await inNorthwind();
      const lose = async (key: string) => {
        transport.deleteAccount.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        await client.deleteAccount("c", "12345678", key).catch(() => undefined);
      };
      const renew = async () => {
        transport.getAccountDeletionPrerequisites.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
        await client.getAccountDeletionPrerequisites();
      };
      await lose("key-1");
      await renew();
      // Another code is another request: the current bearer — and its definite refusal ends the unknown, as the screen's phase does.
      transport.deleteAccount.mockRejectedValueOnce(refusal(400, "VALIDATION_FAILED"));
      await client.deleteAccount("c", "87654321", "key-2", { afterUnknown: true }).catch(() => undefined);
      expect(transport.deleteAccount.mock.calls.at(-1)?.[0]).toBe("g1-access");
      await client.deleteAccount("c", "12345678", "key-3", { afterUnknown: true });
      expect(transport.deleteAccount.mock.calls.at(-1)?.[0]).toBe("g1-access");

      // The same code, pinned; its definite refusal lets the pin go.
      transport.deleteAccount.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await client.deleteAccount("c", "12345678", "key-4").catch(() => undefined);
      expect(transport.deleteAccount.mock.calls.at(-1)?.[0]).toBe("g1-access");
      transport.refreshWebSession.mockResolvedValueOnce(accessSession("account-session", "g2"));
      await renew();
      transport.deleteAccount.mockRejectedValueOnce(refusal(422, "CONFIRMATION_EXPIRED"));
      await client.deleteAccount("c", "12345678", "key-4", { afterUnknown: true }).catch(() => undefined);
      expect(transport.deleteAccount.mock.calls.at(-1)?.[0]).toBe("g1-access");
      await client.deleteAccount("c", "12345678", "key-5", { afterUnknown: true });
      expect(transport.deleteAccount.mock.calls.at(-1)?.[0]).toBe("g2-access");
    });

    it("while the lost press is open, a 404 on its challenge is unconfirmed — another code, unpinned; never a dead code (§4.55, H1)", async () => {
      const { client, transport } = await inNorthwind();
      transport.deleteAccount.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await expect(client.deleteAccount("c", "12345678", "key-x")).rejects.toBeInstanceOf(TypeError);
      // Another code is another request — the current bearer — and the server's 404 is its proof failing, not a dead code.
      transport.deleteAccount.mockRejectedValueOnce(refusal(404, "RESOURCE_NOT_FOUND"));
      await expect(client.deleteAccount("c", "87654321", "key-y", { afterUnknown: true })).rejects.toBeInstanceOf(DeletionUnconfirmedError);
      expect(transport.deleteAccount.mock.calls.at(-1)?.[1]).toEqual({ challengeId: "c", code: "87654321", confirmed: true });
      // The same, whatever the caller says of the phase: the session layer's own memory decides.
      transport.deleteAccount.mockRejectedValueOnce(refusal(404, "RESOURCE_NOT_FOUND"));
      await expect(client.deleteAccount("c", "11111111", "key-z")).rejects.toBeInstanceOf(DeletionUnconfirmedError);
      // And the pin is kept: the first code's retry still goes with its bearer.
      await client.deleteAccount("c", "12345678", "key-x", { afterUnknown: true });
      expect(transport.deleteAccount.mock.calls.at(-1)?.[0]).toBe("g0-access");
    });

    it("another code whose answer is lost too, then its pinned retry answered 404: unconfirmed (H1)", async () => {
      const { client, transport } = await inNorthwind();
      transport.deleteAccount.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await client.deleteAccount("c", "12345678", "key-x").catch(() => undefined);
      transport.getAccountDeletionPrerequisites.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
      await client.getAccountDeletionPrerequisites();
      // The second code goes with the renewed bearer, and its answer is lost as well: it is the pin now.
      transport.deleteAccount.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await expect(client.deleteAccount("c", "87654321", "key-y", { afterUnknown: true })).rejects.toBeInstanceOf(TypeError);
      expect(transport.deleteAccount.mock.calls.at(-1)?.[0]).toBe("g1-access");
      transport.deleteAccount.mockRejectedValueOnce(refusal(404, "RESOURCE_NOT_FOUND"));
      await expect(client.deleteAccount("c", "87654321", "key-y", { afterUnknown: true })).rejects.toBeInstanceOf(DeletionUnconfirmedError);
      expect(transport.deleteAccount.mock.calls.at(-1)?.[0]).toBe("g1-access");
      expect(transport.refreshWebSession).toHaveBeenCalledTimes(1);
    });

    it("a 404 with no lost press, or on another challenge, is as it came — the latter lets the pin go", async () => {
      const { client, transport } = await inNorthwind();
      const gone = refusal(404, "RESOURCE_NOT_FOUND");
      transport.deleteAccount.mockRejectedValueOnce(gone);
      await expect(client.deleteAccount("c", "12345678", "key-a")).rejects.toBe(gone);

      transport.deleteAccount.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await client.deleteAccount("c", "12345678", "key-b").catch(() => undefined);
      const other = refusal(404, "RESOURCE_NOT_FOUND");
      transport.deleteAccount.mockRejectedValueOnce(other);
      await expect(client.deleteAccount("d", "12345678", "key-c", { afterUnknown: true })).rejects.toBe(other);
      expect((client as unknown as { lostDeletion: unknown }).lostDeletion).toBeNull();
    });

    it("a sign-out lets it go", async () => {
      const local = new MemoryStorage();
      signedIn(local);
      const tab = openTab({ local });
      await tab.client.enterCompany(NORTHWIND);
      tab.transport.deleteAccount.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await tab.client.deleteAccount("c", "12345678", "key-s").catch(() => undefined);
      await tab.client.signOut();
      signedIn(local);
      const again = openTab({ local, transport: tab.transport });
      await again.client.enterCompany(NORTHWIND);
      await again.client.deleteAccount("c", "12345678", "key-s", { afterUnknown: true });
      expect(tab.transport.deleteAccount.mock.calls.at(-1)?.[0]).toBe("g0-access");
      // The first tab's own memory is gone with its sign-out.
      expect((tab.client as unknown as { lostDeletion: unknown }).lostDeletion).toBeNull();
    });
  });

  it("a sibling tab's expiry while a deletion is in flight: the 202 that arrives is honoured, never discarded (B4)", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const locks = createLocalLockManager();
    const eventsA = new EventTarget();
    const transport = fakeTransport();
    const a = await inNorthwind(eventsA, local, locks, transport);
    // Tab B: the same account, no company — the company list is its request.
    const b = openTab({ local, locks, transport });
    const expiredA = vi.fn();
    a.client.onSessionExpired(expiredA);
    const held = gate<unknown>();
    a.transport.deleteAccount.mockReturnValueOnce(held.promise);
    const asked = a.client.deleteAccount("c", "12345678", "key-x");
    await vi.waitFor(() => expect(a.transport.deleteAccount).toHaveBeenCalledTimes(1));

    // Tab B's request meets the revocation, its renewal is refused, and it expires the account everywhere.
    b.transport.listTenants.mockRejectedValueOnce(refusal(401, "TOKEN_REVOKED"));
    b.transport.refreshWebSession.mockRejectedValueOnce(refusal(401, "TOKEN_REVOKED"));
    await expect(b.client.listTenants()).rejects.toBeInstanceOf(WorkspaceClosedError);
    eventsA.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY }));
    expect(expiredA).toHaveBeenCalledTimes(1);
    expect(a.client.hasSession()).toBe(false);

    held.resolve({ id: "op-delete", type: "deleteAccount", state: "PENDING", createdAt: "2026-11-20T10:00:00Z", updatedAt: "2026-11-20T10:00:00Z" });
    await expect(asked).resolves.toMatchObject({ id: "op-delete", state: "PENDING" });
  });

  it("…and a refusal that arrives after the epoch moved is unconfirmed, never «not deleted»", async () => {
    const local = new MemoryStorage();
    signedIn(local);
    const events = new EventTarget();
    const a = await inNorthwind(events, local);
    const held = gate<unknown>();
    a.transport.deleteAccount.mockReturnValueOnce(held.promise);
    const asked = a.client.deleteAccount("c", "12345678", "key-y");
    await vi.waitFor(() => expect(a.transport.deleteAccount).toHaveBeenCalledTimes(1));
    local.removeItem(WEB_SESSION_KEY);
    events.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY }));
    held.reject(refusal(409, "LAST_ADMIN"));
    await expect(asked).rejects.toBeInstanceOf(DeletionUnconfirmedError);
  });
});

/* ------------------------------------------ the company's work export (TAS-505) */

describe("the company's work export (TAS-505, rulings 3 and 4)", () => {
  const remember = (local: MemoryStorage, tenantId: string) =>
    local.setItem(tenantExportKey(tenantId), JSON.stringify({ v: 1, userId: USER, exportId: EXPORT_ID, includeAttachments: false }));

  async function inNorthwind(events: EventTarget | null = null) {
    const local = new MemoryStorage();
    signedIn(local);
    const tab = openTab({ local, events });
    await tab.client.enterCompany(NORTHWIND);
    remember(local, NORTHWIND);
    remember(local, GLOBEX);
    local.setItem("taska.unrelated", "kept");
    return { ...tab, local };
  }

  const exportKeys = (local: MemoryStorage) => local.keys().filter((key) => key.startsWith("taska.tenantExport.v1:"));

  /** How often the account's boundary was told (the tab's downloads go with it, N2). */
  function boundary() {
    let told = 0;
    const stop = onTenantExportRecordsForgotten(() => {
      told += 1;
    });
    return { told: () => told, stop };
  }

  it("signing out forgets every company's remembered export, and tells the boundary", async () => {
    const { client, local } = await inNorthwind();
    const heard = boundary();
    await client.signOut();
    expect(exportKeys(local)).toEqual([]);
    expect(local.getItem("taska.unrelated")).toBe("kept");
    expect(heard.told()).toBe(1);
    heard.stop();
  });

  it("an account session that dies forgets them too", async () => {
    const { client, transport, local } = await inNorthwind();
    const heard = boundary();
    transport.refreshWebSession.mockRejectedValue(refusal(401, "AUTHENTICATION_REQUIRED"));
    transport.createTenantSession.mockRejectedValueOnce(refusal(401, "AUTHENTICATION_REQUIRED"));
    await expect(
      client.call("session", async () => {
        throw refusal(401, "AUTHENTICATION_REQUIRED");
      }),
    ).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(exportKeys(local)).toEqual([]);
    expect(heard.told()).toBe(1);
    heard.stop();
  });

  it("another account in a sibling tab forgets them; the same account's rotation does not", async () => {
    const events = new EventTarget();
    const { local } = await inNorthwind(events);
    const heard = boundary();
    signedIn(local, "g9");
    events.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY }));
    expect(exportKeys(local)).toHaveLength(2);
    expect(heard.told()).toBe(0);
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...accountRecord("g9"), userId: "user-b" }));
    events.dispatchEvent(new StorageEvent("storage", { key: WEB_SESSION_KEY }));
    expect(exportKeys(local)).toEqual([]);
    expect(heard.told()).toBe(1);
    heard.stop();
  });

  it("signing in as another account over a live one forgets them and tells the boundary; the same account again does not (N5)", async () => {
    const { client, transport, local } = await inNorthwind();
    const heard = boundary();
    await client.signIn({ email: "a@example.com", password: "x" });
    expect(exportKeys(local)).toHaveLength(2);
    expect(heard.told()).toBe(0);
    transport.startWebSession.mockResolvedValueOnce({ ...accessSession("account-session-b", "g5"), userId: "user-b" });
    await client.signIn({ email: "b@example.com", password: "x" });
    expect(exportKeys(local)).toEqual([]);
    expect(local.getItem("taska.unrelated")).toBe("kept");
    expect(heard.told()).toBe(1);
    heard.stop();
  });

  it("a boundary listener that throws neither stops sign-out half-way nor the listeners after it (guard N1)", async () => {
    const { client, local } = await inNorthwind();
    const throwing = onTenantExportRecordsForgotten(() => {
      throw new Error("a listener that throws");
    });
    const heard = boundary();
    await expect(client.signOut()).resolves.toEqual({ unconfirmed: null });
    throwing();
    heard.stop();
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(exportKeys(local)).toEqual([]);
    expect(client.hasSession()).toBe(false);
    expect(heard.told()).toBe(1);
  });

  it("a 202 whose id is not a UUID holds no export, as one with no id: the create fails and nothing is followed", async () => {
    const { client, transport } = await inNorthwind();
    transport.createTenantExport.mockResolvedValueOnce({ id: "export-1", tenantId: NORTHWIND, state: "QUEUED", createdAt: "2026-11-20T21:04:00Z" });
    await expect(client.createTenantExport(NORTHWIND, { includeAttachments: false }, "key-2")).rejects.toThrow("The answer held no export.");
    transport.createTenantExport.mockResolvedValueOnce({ tenantId: NORTHWIND, state: "QUEUED", createdAt: "2026-11-20T21:04:00Z" });
    await expect(client.createTenantExport(NORTHWIND, { includeAttachments: false }, "key-3")).rejects.toThrow("The answer held no export.");
  });

  it("all three go with the tab's company session; the create's body field by field, the key the caller's", async () => {
    const { client, transport } = await inNorthwind();
    await expect(client.createTenantExport(NORTHWIND, { includeAttachments: true }, "key-1")).resolves.toMatchObject({ id: EXPORT_ID, state: "QUEUED" });
    expect(transport.createTenantExport).toHaveBeenCalledWith("t1-access", NORTHWIND, { includeAttachments: true }, "key-1");
    await expect(client.getTenantExport(NORTHWIND, EXPORT_ID)).resolves.toMatchObject({ state: "READY", sizeBytes: "1234" });
    expect(transport.getTenantExport).toHaveBeenCalledWith("t1-access", NORTHWIND, EXPORT_ID, expect.any(AbortSignal));
    await expect(client.downloadTenantExport(NORTHWIND, EXPORT_ID)).resolves.toBeInstanceOf(Blob);
    expect(transport.downloadTenantExport).toHaveBeenCalledWith("t1-access", NORTHWIND, EXPORT_ID, expect.any(AbortSignal), undefined);
  });

  it("the download is a read: CAPABILITY_DISABLED with a pause marks the company, closes nothing", async () => {
    const { client, transport } = await inNorthwind();
    const restricted: WorkspaceRestrictedEvent[] = [];
    const closed: WorkspaceClosedEvent[] = [];
    client.onWorkspaceRestricted((event) => restricted.push(event));
    client.onWorkspaceClosed((event) => closed.push(event));
    const refused = refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"]);
    transport.downloadTenantExport.mockRejectedValueOnce(refused);
    await expect(client.downloadTenantExport(NORTHWIND, EXPORT_ID)).rejects.toBe(refused);
    expect(restricted).toEqual([expect.objectContaining({ tenantId: NORTHWIND, restricted: true })]);
    expect(closed).toEqual([]);
  });

  it("the caller's Cancel and the context's move both reach the transport's signal", async () => {
    const { client, transport } = await inNorthwind();
    let heard: AbortSignal | null = null;
    transport.downloadTenantExport.mockImplementation((_bearer, _tenantId, _exportId, signal) => {
      heard = signal;
      return new Promise<Blob>(() => {});
    });
    const cancel = new AbortController();
    const cancelled = client.downloadTenantExport(NORTHWIND, EXPORT_ID, { signal: cancel.signal });
    await vi.waitFor(() => expect(heard).not.toBeNull());
    cancel.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    expect((heard as AbortSignal | null)?.aborted).toBe(true);

    heard = null;
    const left = client.downloadTenantExport(NORTHWIND, EXPORT_ID);
    await vi.waitFor(() => expect(heard).not.toBeNull());
    await client.leaveCompany();
    await expect(left).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect((heard as AbortSignal | null)?.aborted).toBe(true);
  });
});

describe("a company invitation's answers that are not one (TAS-503, api-contract-guard N1)", () => {
  it("carry the answer's request id on the client-side error, with no status, code or words", async () => {
    const { client, transport } = openTab({ local: new MemoryStorage() });
    transport.previewTenantInvitation.mockResolvedValueOnce({ status: 200, body: { requiresAccount: "yes" }, requestId: "rid-unusable" });
    const unusable = await client.previewTenantInvitation("t".repeat(43)).catch((error: unknown) => error);
    expect(unusable).toBeInstanceOf(UnusableInvitationAnswerError);
    expect(apiErrorFacts(unusable)).toEqual({ message: null, requestId: "rid-unusable", status: null, code: null, details: null });
    transport.acceptTenantInvitation.mockResolvedValueOnce({ status: 202, body: {}, requestId: "rid-202" });
    const unconfirmed = await client
      .acceptTenantInvitation({ kind: "new", token: "t".repeat(43), displayName: "Kai", password: "a long enough password" }, crypto.randomUUID())
      .catch((error: unknown) => error);
    expect(unconfirmed).toBeInstanceOf(UnconfirmedInvitationAnswerError);
    expect(apiErrorFacts(unconfirmed).requestId).toBe("rid-202");
  });
});


describe("server-selected platform access (TAS-521)", () => {
  const adminSession = (id = "ts-admin", tag = "admin", tenant = NORTHWIND) => ({
    ...accessSession(id, tag, tenant), administrative: true, mfaVerified: true,
  });
  function adminTab(events: EventTarget | null = null) {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...accountRecord(), mfaVerified: true }));
    const transport = fakeTransport();
    transport.createTenantSession.mockImplementation(async (_bearer, tenant) => adminSession("ts-admin", "admin", tenant));
    transport.refreshWebSession.mockImplementation(async () => adminSession());
    return { local, ...openTab({ local, transport, events }) };
  }

  it("keeps proof through selection and renewal, uses global bearer for catalog, and never overwrites the last ordinary company", async () => {
    const { client, local, transport } = adminTab();
    const before = local.getItem(LAST_COMPANY_KEY);
    await client.enterCompany(NORTHWIND);
    expect(client.currentWorkspace()).toMatchObject({ administrative: true, mfaVerified: true });
    expect(local.getItem(LAST_COMPANY_KEY)).toBe(before);
    await client.listAdministrativeTenants({ limit: 50, cursor: "opaque" });
    expect(transport.listAdministrativeTenants).toHaveBeenCalledWith("g0-access", { limit: 50, cursor: "opaque" }, expect.any(AbortSignal));
    let first = true;
    await client.call("session", async () => { if (first) { first = false; throw refusal(401, "TOKEN_REVOKED"); } return "ok"; });
    expect(client.currentWorkspace()).toMatchObject({ administrative: true, mfaVerified: true, tenantSessionId: "ts-admin" });
  });

  it("remembers an administrative session's company when the reader's own list names it, never the directory's (N1)", async () => {
    const { client, local, transport } = adminTab();
    transport.listAdministrativeTenants.mockResolvedValue({
      items: [{ id: GLOBEX, name: "Globex", ownerId: "x", lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "1" }],
    });
    transport.listTenants.mockResolvedValue({
      items: [{ id: NORTHWIND, name: "Northwind", ownerId: USER, lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "3" }],
    });
    await client.listTenants();
    await client.listAdministrativeTenants();
    await client.enterCompany(NORTHWIND);
    expect(client.currentWorkspace()).toMatchObject({ administrative: true });
    expect(client.lastCompanyHint()).toBe(NORTHWIND);
    await client.enterCompany(GLOBEX);
    expect(client.currentWorkspace()).toMatchObject({ tenantId: GLOBEX, administrative: true });
    expect(client.lastCompanyHint()).toBe(NORTHWIND);
    expect(transport.listTenants).toHaveBeenCalledTimes(1);
    expect(stored(local, LAST_COMPANY_KEY)).toEqual({ userId: USER, companyId: NORTHWIND });
  });

  it("one administrator's list says nothing about the next: no last company for B from A's memberships", async () => {
    const { client, local, transport } = adminTab();
    await client.listTenants();
    await client.signOut();
    transport.startWebSession.mockResolvedValueOnce({ ...accessSession("b-session", "b"), userId: "admin-b", mfaVerified: true });
    await client.signIn({ email: "b@example.com", password: "x" });
    transport.createTenantSession.mockResolvedValueOnce({ ...adminSession("ts-b", "tb"), userId: "admin-b" });
    await client.enterCompany(NORTHWIND);
    expect(client.currentWorkspace()).toMatchObject({ tenantId: NORTHWIND, administrative: true });
    expect(client.lastCompanyHint()).toBeNull();
    expect(local.getItem(LAST_COMPANY_KEY)).toBeNull();
  });

  it("MFA_REQUIRED on opening a company ends the account session, as on a re-selection", async () => {
    const { client, local, transport } = adminTab();
    const expired = vi.fn();
    client.onSessionExpired(expired);
    transport.createTenantSession.mockRejectedValueOnce(refusal(403, "MFA_REQUIRED"));
    await expect(client.enterCompany(NORTHWIND)).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(client.hasSession()).toBe(false);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("MFA_REQUIRED for an account another tab has replaced leaves the newer session alone", async () => {
    const { client, local, transport } = adminTab();
    const answer = gate<unknown>();
    transport.createTenantSession.mockImplementationOnce(() => answer.promise);
    const entering = client.enterCompany(NORTHWIND).catch((error: unknown) => error);
    await vi.waitFor(() => expect(transport.createTenantSession).toHaveBeenCalledTimes(1));
    const replacement = JSON.stringify({ ...accountRecord("b"), userId: "user-b", sessionId: "b-family" });
    local.setItem(WEB_SESSION_KEY, replacement);
    answer.reject(refusal(403, "MFA_REQUIRED"));
    expect(await entering).toBeInstanceOf(Error);
    expect(local.getItem(WEB_SESSION_KEY)).toBe(replacement);
  });

  it.each([{ administrative: true, mfaVerified: false }, { administrative: "true", mfaVerified: true }, { administrative: true, mfaVerified: "true" }])("rejects contradictory proof %j", async (flags) => {
    const { client, transport } = adminTab();
    transport.createTenantSession.mockResolvedValue({ ...adminSession(), ...flags });
    await expect(client.enterCompany(NORTHWIND)).rejects.toThrow();
    expect(client.currentWorkspace()).toBeNull();
  });

  it("a member-only refusal leaves the board and mode open, while MFA loss closes the family", async () => {
    const { client } = adminTab();
    await client.enterCompany(NORTHWIND);
    await expect(client.call("session", async () => { throw refusal(403, "MEMBERSHIP_INACTIVE"); }, { membershipBound: true })).rejects.toMatchObject({ code: "MEMBERSHIP_INACTIVE" });
    await expect(client.call("session", async () => "board")).resolves.toBe("board");
    expect(client.currentWorkspace()?.administrative).toBe(true);
    await expect(client.call("session", async () => { throw refusal(403, "MFA_REQUIRED"); })).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(client.hasSession()).toBe(false);
  });

  it("reload confirms mode with the original pending rotation key before publishing it", async () => {
    const { client, session, local, transport } = adminTab();
    await client.enterCompany(NORTHWIND);
    const record = stored(session, TAB_KEY)!;
    session.setItem(TAB_KEY, JSON.stringify({ ...record, pending: { key: "original-refresh-key" } }));
    const pending = gate<unknown>();
    transport.refreshWebSession.mockImplementation(async () => pending.promise);
    const next = openTab({ local, session, transport }).client;
    expect(next.currentWorkspace()).toBeNull();
    await vi.waitFor(() => expect(transport.refreshWebSession).toHaveBeenCalledWith(record.refreshToken, "original-refresh-key"));
    pending.resolve(adminSession("ts-admin", "new"));
    await expect(next.settleWorkspace()).resolves.toMatchObject({ administrative: true, mfaVerified: true });
    expect(stored(session, TAB_KEY)?.pending).toBeUndefined();
  });

  it("legacy tab records reselect before publishing and duplicate tabs get their own session", async () => {
    const { client, session, local, transport } = adminTab();
    await client.enterCompany(NORTHWIND);
    const record = stored(session, TAB_KEY)!;
    delete record.administrative; delete record.mfaVerified;
    session.setItem(TAB_KEY, JSON.stringify(record));
    transport.createTenantSession.mockResolvedValue(adminSession("ts-fresh", "fresh"));
    const next = openTab({ local, session, transport }).client;
    expect(next.currentWorkspace()).toBeNull();
    await expect(next.settleWorkspace()).resolves.toMatchObject({ tenantSessionId: "ts-fresh", administrative: true });
    expect(transport.createTenantSession).toHaveBeenCalledTimes(2);
  });

  it("same-user replacement family invalidates the old workspace and never replays a 401 with the new bearer", async () => {
    const events = new EventTarget();
    const { client, local } = adminTab(events);
    await client.enterCompany(NORTHWIND);
    const result = gate<unknown>();
    const request = client.call("session", async () => result.promise);
    await Promise.resolve();
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...accountRecord("new"), sessionId: "new-family", mfaVerified: false }));
    events.dispatchEvent(Object.assign(new Event("storage"), { key: WEB_SESSION_KEY }));
    result.resolve("old answer");
    await expect(request).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(client.currentWorkspace()).toBeNull();
    expect(client.accountMfaVerified()).toBe(false);
  });
});

describe("platform session families and delayed ownership (TAS-521)", () => {
  it.each(["restore", "selection"] as const)("never installs account A after replacement by B while %s waits for its lock", async (path) => {
    const local = new MemoryStorage();
    signedIn(local);
    const first = openTab({ local });
    await first.client.enterCompany(NORTHWIND);
    const entered = gate<void>();
    const release = gate<void>();
    const base = createLocalLockManager();
    const locks: LockManagerLike = {
      async request(name, options, run) {
        if (name.startsWith("taska.tenant-session.")) { entered.resolve(); await release.promise; }
        return base.request(name, options, run);
      },
    };
    const events = new EventTarget();
    const tab = openTab({ local, locks, events, ...(path === "restore" ? { session: first.session.copy() } : {}) });
    const result = path === "restore" ? tab.client.settleWorkspace() : tab.client.enterCompany(NORTHWIND).catch(() => null);
    await entered.promise;
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...accountRecord("b"), userId: "user-b", sessionId: "family-b" }));
    events.dispatchEvent(Object.assign(new Event("storage"), { key: WEB_SESSION_KEY }));
    release.resolve();
    await result;
    expect(tab.client.currentAccountId()).toBe("user-b");
    expect(tab.client.currentWorkspace()).toBeNull();
    expect(stored(tab.session, TAB_KEY)).toBeNull();
    const sent = vi.fn(async (_bearer: string | null) => "global B");
    await expect(tab.client.call("session", sent)).resolves.toBe("global B");
    expect(sent.mock.calls[0][0]).toBe("b-access");
  });

  it("reload under a new global family of the same actor reselects instead of restoring the former child", async () => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...accountRecord(), mfaVerified: true }));
    const first = openTab({ local });
    await first.client.enterCompany(NORTHWIND);
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...accountRecord("new"), sessionId: "another-family", mfaVerified: true }));
    const transport = fakeTransport();
    transport.createTenantSession.mockResolvedValue({ ...accessSession("new-child", "child", NORTHWIND), administrative: true, mfaVerified: true });
    const restored = openTab({ local, session: first.session.copy(), transport });
    await expect(restored.client.settleWorkspace()).resolves.toMatchObject({ tenantSessionId: "new-child", administrative: true });
    expect(transport.createTenantSession.mock.calls[0][0]).toBe("new-access");
    expect(transport.refreshWebSession).not.toHaveBeenCalled();
  });
});

describe("late assurance refusal before a storage event (TAS-521)", () => {
  it.each(["catalog", "company"] as const)("an MFA refusal from A cannot erase B's family on %s", async (path) => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...accountRecord(), mfaVerified: true }));
    const transport = fakeTransport();
    transport.createTenantSession.mockResolvedValue({ ...accessSession("admin", "a", NORTHWIND), administrative: true, mfaVerified: true });
    const { client } = openTab({ local, transport });
    await client.enterCompany(NORTHWIND);
    const answer = gate<unknown>();
    const sent = vi.fn(async () => answer.promise);
    transport.listAdministrativeTenants.mockImplementation(sent);
    const expired = vi.fn();
    client.onSessionExpired(expired);
    const request = path === "catalog" ? client.listAdministrativeTenants() : client.call("session", sent);
    const result = request.catch((error: unknown) => error);
    await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    const replacement = JSON.stringify({ ...accountRecord("b"), userId: "user-b", sessionId: "b-family", mfaVerified: false });
    local.setItem(WEB_SESSION_KEY, replacement);
    answer.reject(refusal(403, "MFA_REQUIRED"));
    expect(await result).toBeInstanceOf(WorkspaceClosedError);
    expect(local.getItem(WEB_SESSION_KEY)).toBe(replacement);
    expect(expired).not.toHaveBeenCalled();
  });
});

it("local sign-in retains its continuation generation; a sibling's initial sign-in resets readers", async () => {
  const local = new MemoryStorage();
  const events = new EventTarget();
  const { client } = openTab({ local, events });
  const before = client.accountContextVersion();
  await client.signIn({ email: "user@example.com", password: "x" });
  expect(client.accountContextVersion()).toBe(before);
  local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...accountRecord(), sessionId: "sibling-family" }));
  events.dispatchEvent(Object.assign(new Event("storage"), { key: WEB_SESSION_KEY }));
  expect(client.accountContextVersion()).toBeGreaterThan(before);
});

it("a sibling's explicit loss of MFA in the same family removes the administrative mode without treating token rotation as a new account", async () => {
  const local = new MemoryStorage();
  local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...accountRecord(), mfaVerified: true }));
  const events = new EventTarget();
  const transport = fakeTransport();
  transport.createTenantSession.mockResolvedValue({ ...accessSession("admin", "a", NORTHWIND), administrative: true, mfaVerified: true });
  const { client } = openTab({ local, transport, events });
  await client.enterCompany(NORTHWIND);
  const version = client.accountContextVersion();
  local.setItem(WEB_SESSION_KEY, JSON.stringify({ ...accountRecord("rotated"), mfaVerified: false }));
  events.dispatchEvent(Object.assign(new Event("storage"), { key: WEB_SESSION_KEY }));
  expect(client.currentWorkspace()).toBeNull();
  expect(client.accountMfaVerified()).toBe(false);
  expect(client.accountContextVersion()).toBe(version);
  expect(client.currentAccountSessionId()).toBe("account-session");
});

it("an outcome-bound sign-out for A cannot revoke or clear the current B family", async () => {
  const local = new MemoryStorage();
  signedIn(local);
  const { client, transport } = openTab({ local });
  const replacement = JSON.stringify({ ...accountRecord("b"), userId: "user-b", sessionId: "b-family" });
  local.setItem(WEB_SESSION_KEY, replacement);
  await client.signOut(USER);
  expect(transport.revokeWebSession).not.toHaveBeenCalled();
  expect(local.getItem(WEB_SESSION_KEY)).toBe(replacement);
  expect(client.observedAccountId()).toBe("user-b");
});

it("does not send an account deletion if storage was replaced before its event", async () => {
  const local = new MemoryStorage();
  signedIn(local);
  const { client, transport } = openTab({ local });
  const replacement = JSON.stringify({ ...accountRecord("b"), userId: "user-b", sessionId: "b-family" });
  local.setItem(WEB_SESSION_KEY, replacement);
  await expect(client.deleteAccount("challenge-a", "12345678", "key-a")).rejects.toBeInstanceOf(WorkspaceClosedError);
  expect(transport.deleteAccount).not.toHaveBeenCalled();
  expect(local.getItem(WEB_SESSION_KEY)).toBe(replacement);
});
