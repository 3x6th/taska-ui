import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { WorkspaceClosedError, apiErrorFacts, refusalCode, refusalReasons, refusalViolations } from "../errors";
import type { TaskaApi } from "../TaskaApi";
import type { TenantInvitationAcceptance } from "../tenantInvitations";
import { readAllPages, seatsOf } from "../tenantMembers";
import { createLocalLockManager } from "../webSession";
import { MOCK_ACCOUNT_IDS, MOCK_PROJECT_IDS, MockTaskaStore } from "./MockTaskaApi";
import {
  MOCK_INVITATION_IDS,
  MOCK_REMOVED_PROJECT_ID,
  MOCK_SERVER_KEY,
  MOCK_TENANT_HOOKS_KEY,
  MOCK_TENANT_IDS,
  MOCK_TENANT_INVITATION_TOKENS,
  MOCK_TENANT_PROJECT_IDS,
  MockTenantServer,
} from "./MockTenantServer";
import { createCompaniesMockApi } from "./mockCompanies";

/*
 * The companies mock's company invitations (TAS-503, api-contract-guard Q3,
 * Q5, Q8): the fixtures' previews, the order of checks, the identity rules,
 * the restrictions an acceptance meets, the durable digest receipts, the
 * accounts a new identity creates, the grants re-checked at acceptance, and
 * the lost answer that a retry with the same key confirms exactly once.
 */

const T = MOCK_TENANT_INVITATION_TOKENS;
const NW: string = MOCK_TENANT_IDS.northwind;
const GX: string = MOCK_TENANT_IDS.globex;

function browser(now?: () => number) {
  const local = new MemoryStorage();
  const locks = createLocalLockManager();
  const open = (session = new MemoryStorage()) =>
    createCompaniesMockApi({ local, session, locks, events: null, latencyMs: 0, ownershipWaitMs: 25, now });
  return { local, open };
}

const key = () => crypto.randomUUID();
const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: unknown) => error,
  );
const facts = (error: unknown) => ({ status: apiErrorFacts(error).status, code: refusalCode(error) });
const hooks = (local: MemoryStorage, value: Record<string, unknown>) => local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(value));
const seats = async (api: TaskaApi, tenantId: string) => seatsOf(await api.getTenantQuotas(tenantId));
const state = (local: MemoryStorage) =>
  JSON.parse(local.getItem(MOCK_SERVER_KEY) as string) as {
    invitations: Array<{ id: string; state: string; token: string }>;
    inviteReceipts: Record<string, { hash: string }>;
    accounts: Array<{ email: string }>;
    activity: Array<{ tenantId: string; kind: string; actor: { userId: string; email?: string }; target: { type: string; email?: string } }>;
  };
/** A company's lifecycle, set in the stored state — the mock has no route that leaves a company DELETING or DELETED. */
function setLifecycle(local: MemoryStorage, tenantId: string, lifecycle: "DELETING" | "DELETED") {
  const raw = local.getItem(MOCK_SERVER_KEY);
  if (raw === null) throw new Error("the mock's state is not stored yet");
  const stored = JSON.parse(raw) as { tenants: Array<{ id: string; lifecycle: string }> };
  const tenant = stored.tenants.find((item) => item.id === tenantId);
  if (!tenant) throw new Error(`no company ${tenantId}`);
  tenant.lifecycle = lifecycle;
  local.setItem(MOCK_SERVER_KEY, JSON.stringify(stored));
}
/** The company log's INVITATION_ACCEPTED records about the invitation sent to `email` (TAS-524, B8). */
const acceptedRecords = (local: MemoryStorage, email: string) =>
  state(local).activity.filter((record) => record.kind === "INVITATION_ACCEPTED" && record.target.email === email);

async function signedIn(email: string, setup?: (local: MemoryStorage) => void) {
  const { local, open } = browser();
  setup?.(local);
  const api = open();
  await api.signIn({ email, password: "x" });
  return { api, local, open };
}

/** A password auth-service's policy takes (develop `13e240d2`: 12+, an uppercase letter, a digit, a symbol — TAS-564 B6). */
const GOOD_PASSWORD = "A long enough password 1!";
const newIdentity = (token: string, displayName = "Kai Lindqvist", password = GOOD_PASSWORD) => ({
  kind: "new" as const,
  token,
  displayName,
  password,
});

describe("the preview (Q3, Q8)", () => {
  it("names the company, masks the address and says whether it has an account — sent with no credential", async () => {
    const { open } = browser();
    const api = open();
    // The mask is the server's (develop `13e240d2`): the first character, «***», then from the last «@» (TAS-564 B8).
    await expect(api.previewTenantInvitation(T.kai)).resolves.toEqual({
      tenantName: "Northwind",
      invitedEmailMasked: "k***@example.com",
      expiresAt: expect.any(String),
      requiresAccount: false,
      acceptanceOpen: true,
      acceptanceBlockedReasons: [],
    });
    // Nina and Tom have accounts; the answer is the same whoever asks, and from inside a company too.
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NW);
    await expect(api.previewTenantInvitation(T.nina)).resolves.toMatchObject({ tenantName: "Globex", requiresAccount: true });
    await expect(api.previewTenantInvitation(T.tom)).resolves.toMatchObject({ invitedEmailMasked: "t***@example.com", requiresAccount: true });
    expect(api.currentWorkspace()?.tenantId).toBe(NW);
  });

  it("refuses dead links by the guard's map: expired 422, accepted 409, revoked and unknown 404, malformed 400", async () => {
    const { open } = browser();
    const api = open();
    expect(facts(await caught(api.previewTenantInvitation(T.zoe)))).toEqual({ status: 422, code: "INVITATION_EXPIRED" });
    expect(facts(await caught(api.previewTenantInvitation(T.annaGlobex)))).toEqual({ status: 409, code: "INVALID_STATE" });
    expect(facts(await caught(api.previewTenantInvitation(T.rita)))).toEqual({ status: 404, code: "RESOURCE_NOT_FOUND" });
    expect(facts(await caught(api.previewTenantInvitation("x".repeat(43))))).toEqual({ status: 404, code: "RESOURCE_NOT_FOUND" });
    const short = await caught(api.previewTenantInvitation("short"));
    expect(facts(short)).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(refusalViolations(short).map((item) => item.field)).toEqual(["token"]);
  });

  it("is never refused by a restriction (ask A133): paused Initech and blocked Hooli preview, saying acceptance is closed and why (§4.59 R7)", async () => {
    const { local, open } = browser();
    const api = open();
    await expect(api.previewTenantInvitation(T.ines)).resolves.toMatchObject({
      tenantName: "Initech",
      requiresAccount: false,
      acceptanceOpen: false,
      acceptanceBlockedReasons: ["OWNER_PAUSE"],
    });
    await expect(api.previewTenantInvitation(T.hana)).resolves.toMatchObject({
      tenantName: "Hooli",
      requiresAccount: false,
      acceptanceOpen: false,
      acceptanceBlockedReasons: ["PLATFORM_BLOCK"],
    });
    // develop `38459ba2`: a dispute closes it too, named with the others, sorted; a financial READ_ONLY does not.
    hooks(local, { paymentDispute: { [MOCK_TENANT_IDS.umbrella]: true }, restrict: { [MOCK_TENANT_IDS.umbrella]: ["PAYMENT_EXPIRED", "OWNER_PAUSE"] } });
    await expect(api.previewTenantInvitation(T.lena)).resolves.toMatchObject({ acceptanceOpen: false, acceptanceBlockedReasons: ["OWNER_PAUSE", "PAYMENT_DISPUTE"] });
    const financial = browser();
    hooks(financial.local, { restrict: { [MOCK_TENANT_IDS.umbrella]: ["PAYMENT_EXPIRED", "OVER_QUOTA"] } });
    await expect(financial.open().previewTenantInvitation(T.lena)).resolves.toMatchObject({ acceptanceOpen: true, acceptanceBlockedReasons: [] });
  });

  it("checks the key's format, keeps no receipt, and takes the hooks once", async () => {
    const { local, open } = browser();
    const api = open();
    const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    const signal = new AbortController().signal;
    await expect(server.transport().previewTenantInvitation(T.kai, "not-a-uuid", signal)).rejects.toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
    // An answer names its request, as the gateway's X-Request-Id does (parity with the REST transport).
    await expect(server.transport().previewTenantInvitation(T.kai, key(), signal)).resolves.toMatchObject({
      status: 200,
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    hooks(local, { refuseNext: { previewTenantInvitation: { status: 503, code: "DEPENDENCY_UNAVAILABLE" } } });
    expect(facts(await caught(api.previewTenantInvitation(T.kai)))).toEqual({ status: 503, code: "DEPENDENCY_UNAVAILABLE" });
    await expect(api.previewTenantInvitation(T.kai)).resolves.toMatchObject({ tenantName: "Northwind" });
    hooks(local, { loseAnswer: ["previewTenantInvitation"] });
    expect(apiErrorFacts(await caught(api.previewTenantInvitation(T.kai))).status).toBeNull();
    await expect(api.previewTenantInvitation(T.kai)).resolves.toMatchObject({ tenantName: "Northwind" });
    // Nothing was written for the previews: no receipt, nothing spent.
    expect(Object.keys((local.getItem(MOCK_SERVER_KEY) === null ? { inviteReceipts: {} } : state(local)).inviteReceipts)).toEqual([]);
  });
});

describe("an existing identity (Q4, Q8)", () => {
  it("Nina joins Globex with her account session: two projects granted, the gone and the archived one skipped, the seat converted", async () => {
    const { api } = await signedIn("nina@example.com");
    const answer = await api.acceptTenantInvitation({ kind: "existing", token: T.nina }, key());
    expect(answer.membership).toMatchObject({ tenantId: GX, role: "MEMBER", state: "ACTIVE", email: "nina@example.com", displayName: "Nina Kowal" });
    // Each granted project by name (TAS-564 B4).
    expect(answer.grantedProjects).toEqual([
      { projectId: MOCK_PROJECT_IDS.ops, projectName: "Infra and Ops", role: "MEMBER" },
      { projectId: MOCK_TENANT_PROJECT_IDS.globexWeb, projectName: "Globex Web", role: "VIEWER" },
    ]);
    expect(answer.skippedProjects).toEqual([
      { projectId: MOCK_REMOVED_PROJECT_ID, reason: "PROJECT_REMOVED" },
      { projectId: MOCK_TENANT_PROJECT_IDS.globexArchive, reason: "PROJECT_UNAVAILABLE" },
    ]);
    expect((await api.listTenants()).items.map((tenant) => tenant.name)).toEqual(["Globex"]);
    await api.enterCompany(GX);
    expect((await api.listProjects()).map((project) => project.projectKey).sort()).toEqual(["OPS", "WEB"]);
    expect(await seats(api, GX)).toEqual({ used: 3n, reserved: 1n, limit: 5n });
  });

  it("replays the same key and body as its 200; a new key is the same account's membership again (TAS-564 B7); another account is 409; another body 409 IDEMPOTENCY_CONFLICT", async () => {
    const { api, local, open } = await signedIn("nina@example.com");
    const sent = key();
    const first = await api.acceptTenantInvitation({ kind: "existing", token: T.nina }, sent);
    const before = local.getItem(MOCK_SERVER_KEY);
    await expect(api.acceptTenantInvitation({ kind: "existing", token: T.nina }, sent)).resolves.toEqual(first);
    await expect(api.acceptTenantInvitation({ kind: "existing", token: T.nina }, key())).resolves.toEqual(first);
    expect(facts(await caught(api.acceptTenantInvitation({ kind: "existing", token: T.tom }, sent)))).toEqual({ status: 409, code: "IDEMPOTENCY_CONFLICT" });
    // Somebody else with the accepted link: 409 INVALID_STATE.
    const anna = open();
    await anna.signIn({ email: "anna@example.com", password: "x" });
    expect(facts(await caught(anna.acceptTenantInvitation({ kind: "existing", token: T.nina }, key())))).toEqual({ status: 409, code: "INVALID_STATE" });
    const after = JSON.parse(local.getItem(MOCK_SERVER_KEY) as string);
    const was = JSON.parse(before as string);
    expect(after.memberships).toEqual(was.memberships);
    expect(after.granted).toEqual(was.granted);
  });

  it("logs INVITATION_ACCEPTED once per acceptance, by the accepting account — a replay or a refused retry writes none (B8)", async () => {
    const { api, local, open } = await signedIn("nina@example.com");
    expect(acceptedRecords(local, "nina@example.com")).toEqual([]);
    const sent = key();
    const answer = await api.acceptTenantInvitation({ kind: "existing", token: T.nina }, sent);
    const once = [
      expect.objectContaining({ tenantId: GX, actor: expect.objectContaining({ userId: MOCK_ACCOUNT_IDS.nina, email: "nina@example.com" }) }),
    ];
    expect(answer.membership?.userId).toBe(MOCK_ACCOUNT_IDS.nina);
    expect(acceptedRecords(local, "nina@example.com")).toEqual(once);
    await api.acceptTenantInvitation({ kind: "existing", token: T.nina }, sent);
    // A new key on the accepted invitation answers the membership again (TAS-564 B7) — and logs nothing.
    await api.acceptTenantInvitation({ kind: "existing", token: T.nina }, key());
    expect(acceptedRecords(local, "nina@example.com")).toEqual(once);
    // Another acceptance is another record, by its own account.
    const tom = open();
    await tom.signIn({ email: "tom@example.com", password: "x" });
    await tom.acceptTenantInvitation({ kind: "existing", token: T.tom }, key());
    expect(acceptedRecords(local, "tom@example.com")).toEqual([
      expect.objectContaining({ tenantId: GX, actor: expect.objectContaining({ userId: MOCK_ACCOUNT_IDS.tom, email: "tom@example.com" }) }),
    ]);
    expect(acceptedRecords(local, "nina@example.com")).toEqual(once);
  });

  it("Anna opening Nina's link is 422 INVITATION_EMAIL_MISMATCH — nothing changes and she stays signed in", async () => {
    const { api } = await signedIn("anna@example.com");
    const refused = await caught(api.acceptTenantInvitation({ kind: "existing", token: T.nina }, key()));
    expect(facts(refused)).toEqual({ status: 422, code: "INVITATION_EMAIL_MISMATCH" });
    expect(api.hasSession()).toBe(true);
    await expect(api.previewTenantInvitation(T.nina)).resolves.toMatchObject({ requiresAccount: true });
  });

  it("goes with the account session from inside a company; without a credential the server answers 401", async () => {
    const { api, local } = await signedIn("tom@example.com");
    await api.enterCompany(NW);
    await expect(api.acceptTenantInvitation({ kind: "existing", token: T.tom }, key())).resolves.toMatchObject({
      membership: { tenantId: GX },
      grantedProjects: [],
      skippedProjects: [],
    });
    // The client never sends an existing identity's accept without a session (AccountGone → WorkspaceClosedError);
    // on the wire alone, the 401 of R5.
    const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    await expect(server.transport().acceptTenantInvitation(null, { token: T.nina }, key())).rejects.toMatchObject({
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
    const signedOut = browser().open();
    await expect(signedOut.acceptTenantInvitation({ kind: "existing", token: T.nina }, key())).rejects.toBeInstanceOf(WorkspaceClosedError);
  });

  // develop `13e240d2` (TAS-564 G1): with no Authorization the route is PUBLIC, and a body of `token` alone goes to
  // `TenantInvitationAccessClient.accept`, which answers 401 with no verified actor — tenant-service is never called,
  // so neither the company nor the invitation's state answers first. A bearer that was sent is resolved
  // (`GatewayContextFactory`) before the handler reads the key.
  it("on the wire, no credential and no new identity is 401 before the token's company and state; a bearer that is not valid is 401 before the key", async () => {
    const unauthenticated = { status: 401, code: "AUTHENTICATION_REQUIRED" };
    const wire = (local: MemoryStorage) => new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 }).transport();
    const { local } = await signedIn("anna@example.com");
    // Ines's company is paused (403 with a credential), Zoe's invitation expired (422 with one).
    for (const token of [T.ines, T.zoe]) {
      await expect(wire(local).acceptTenantInvitation(null, { token }, key()), token).rejects.toMatchObject(unauthenticated);
    }
    // Kai's Northwind DELETED (404 with a credential) or DELETING (403 with one).
    for (const lifecycle of ["DELETED", "DELETING"] as const) {
      const other = await signedIn("anna@example.com");
      setLifecycle(other.local, NW, lifecycle);
      await expect(wire(other.local).acceptTenantInvitation(null, { token: T.kai }, key()), lifecycle).rejects.toMatchObject(unauthenticated);
    }
    // A bearer that is not valid, with no Idempotency-Key: 401, not the key's 400.
    await expect(wire(local).acceptTenantInvitation("not-a-bearer", { token: T.nina }, "")).rejects.toMatchObject(unauthenticated);
    // With no credential the key is still read first: 400.
    await expect(wire(local).acceptTenantInvitation(null, { token: T.ines }, "")).rejects.toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
    expect(state(local).invitations.find((item) => item.token === T.ines)?.state).toBe("PENDING");
  });
});

describe("a new identity (Q4, Q8)", () => {
  it("Kai creates an account with no credential, joins Northwind and can sign in — after a reload, in another tab", async () => {
    const { local, open } = browser();
    const api = open();
    const answer = await api.acceptTenantInvitation(newIdentity(T.kai, "  Kai Lindqvist  "), key());
    expect(answer.membership).toMatchObject({ tenantId: NW, role: "MEMBER", state: "ACTIVE", email: "kai@example.com", displayName: "Kai Lindqvist" });
    expect(answer.grantedProjects).toEqual([{ projectId: MOCK_PROJECT_IDS.web, projectName: expect.any(String), role: "MEMBER" }]);
    expect(api.hasSession()).toBe(false);
    // No password kept, and no token or password in clear in any receipt.
    const stored = local.getItem(MOCK_SERVER_KEY) as string;
    expect(stored).not.toContain(GOOD_PASSWORD);
    const receipts = Object.keys(state(local).inviteReceipts);
    expect(receipts).toEqual([expect.stringMatching(/^token:[0-9a-f]{64}:acceptTenantInvitation:/)]);
    expect(JSON.stringify(state(local).inviteReceipts)).not.toContain(T.kai);

    const kai = open();
    await expect(kai.signIn({ email: "kai@example.com", password: "anything" })).resolves.toMatchObject({ status: "SIGNED_IN" });
    expect((await kai.listTenants()).items.map((tenant) => tenant.name)).toEqual(["Northwind"]);
    await kai.enterCompany(NW);
    expect((await kai.listProjects()).map((project) => project.projectKey)).toEqual(["WEB"]);
    await expect(kai.getCurrentUser()).resolves.toMatchObject({ email: "kai@example.com", displayName: "Kai Lindqvist" });

    const owner = open();
    await owner.signIn({ email: "anna@example.com", password: "x" });
    await owner.enterCompany(NW);
    const members = await readAllPages((params) => owner.listTenantMembers(NW, params));
    expect(members.filter((item) => item.email === "kai@example.com")).toHaveLength(1);
    expect(await seats(owner, NW)).toEqual({ used: 5n, reserved: 0n, limit: 5n });
    expect((await owner.listMembers(MOCK_PROJECT_IDS.web)).some((member) => member.userId === answer.membership?.userId)).toBe(true);
  });

  it("leaves a foreign session alone: Anna stays signed in while Lena's account is created", async () => {
    const { api } = await signedIn("anna@example.com");
    await expect(api.acceptTenantInvitation(newIdentity(T.lena, "Lena Petrova"), key())).resolves.toMatchObject({
      membership: { tenantId: MOCK_TENANT_IDS.umbrella, email: "lena@example.com" },
    });
    expect(api.hasSession()).toBe(true);
    expect((await api.listTenants()).items.map((tenant) => tenant.name)).toEqual(["Northwind", "Globex", "Initech"]);
  });

  it("an address that has an account is 401 — no silent merge", async () => {
    const api = browser().open();
    expect(facts(await caught(api.acceptTenantInvitation(newIdentity(T.nina, "Nina"), key())))).toEqual({
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
  });

  it("refuses the body field by field: a short password, a blank name, a partial identity; the policy by its rule (§4.59 R7)", async () => {
    const { local } = browser();
    const api = createCompaniesMockApi({ local, session: new MemoryStorage(), events: null, latencyMs: 0 });
    const short = await caught(api.acceptTenantInvitation(newIdentity(T.kai, "Kai", "elevenchars"), key()));
    expect(facts(short)).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(refusalViolations(short)).toEqual([{ field: "password", code: "FORMAT", message: "Invalid format" }]);
    expect(refusalReasons(short)).toEqual(["PASSWORD_LENGTH"]);
    expect(refusalViolations(await caught(api.acceptTenantInvitation(newIdentity(T.kai, "   "), key()))).map((item) => item.field)).toEqual([
      "displayName",
    ]);
    const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    const partial = await caught(server.transport().acceptTenantInvitation(null, { token: T.kai, password: GOOD_PASSWORD } as never, key()));
    expect(refusalViolations(partial).map((item) => item.field)).toEqual(["displayName", "termsAccepted"]);
    // Past the gateway's 12, auth-service's policy marks `password` and names its rule (develop `38459ba2`).
    const policy = await caught(api.acceptTenantInvitation(newIdentity(T.kai, "Kai", "a long enough password"), key()));
    expect([facts(policy), refusalViolations(policy), refusalReasons(policy)]).toEqual([
      { status: 400, code: "VALIDATION_FAILED" },
      [{ field: "password", code: "FORMAT", message: "Invalid format" }],
      ["PASSWORD_UPPER_REQUIRED"],
    ]);
    for (const [password, reason] of [
      ["A long enough password", "PASSWORD_DIGIT_REQUIRED"],
      ["A long enough password 1", "PASSWORD_SPECIAL_REQUIRED"],
      [`A1!${"я".repeat(40)}`, "PASSWORD_UTF8_LIMIT"],
    ]) {
      expect(refusalReasons(await caught(api.acceptTenantInvitation(newIdentity(T.kai, "Kai", password), key()))), reason).toEqual([reason]);
    }
    // Nothing was spent.
    await expect(api.previewTenantInvitation(T.kai)).resolves.toMatchObject({ tenantName: "Northwind" });
  });

  it("the lost answer (Q5): applied, the same key confirms it once, a new key answers it again (TAS-564 B7) — seats 5 used, 0 reserved, Kai once", async () => {
    const { local, open } = browser();
    hooks(local, { loseAnswer: ["acceptTenantInvitation"] });
    const api = open();
    const sent = key();
    const input = newIdentity(T.kai);
    expect(apiErrorFacts(await caught(api.acceptTenantInvitation(input, sent))).status).toBeNull();
    // Applied with the answer lost: the log has the acceptance once, by the account it created.
    expect(acceptedRecords(local, "kai@example.com")).toHaveLength(1);
    const confirmed: TenantInvitationAcceptance = await api.acceptTenantInvitation(input, sent);
    expect(confirmed.membership?.email).toBe("kai@example.com");
    expect(acceptedRecords(local, "kai@example.com")).toEqual([
      expect.objectContaining({ tenantId: NW, actor: expect.objectContaining({ userId: confirmed.membership?.userId, email: "kai@example.com" }) }),
    ]);
    expect(facts(await caught(api.previewTenantInvitation(T.kai)))).toEqual({ status: 409, code: "INVALID_STATE" });
    await expect(api.acceptTenantInvitation(input, key())).resolves.toMatchObject({ membership: { userId: confirmed.membership?.userId } });
    expect(state(local).accounts.filter((account) => account.email === "kai@example.com")).toHaveLength(1);
    expect(acceptedRecords(local, "kai@example.com")).toHaveLength(1);
    const owner = open();
    await owner.signIn({ email: "anna@example.com", password: "x" });
    await owner.enterCompany(NW);
    expect(await seats(owner, NW)).toEqual({ used: 5n, reserved: 0n, limit: 5n });
    const members = await readAllPages((params) => owner.listTenantMembers(NW, params));
    expect(members.filter((item) => item.email === "kai@example.com")).toHaveLength(1);
  });
});

describe("an accepted invitation and a new identity (develop 13e240d2, TAS-564 P4)", () => {
  it("answers 200 only when this invitation was accepted through its own registration — after the password policy", async () => {
    const api = browser().open();
    const first = await api.acceptTenantInvitation(newIdentity(T.kai), key());
    await expect(api.acceptTenantInvitation(newIdentity(T.kai), key())).resolves.toMatchObject({ membership: { userId: first.membership?.userId } });
    // auth-service's policy still runs on the replayed registration (the password itself the mock cannot check).
    const weak = await caught(api.acceptTenantInvitation(newIdentity(T.kai, "Kai", "abcdefghijkl"), key()));
    expect([facts(weak), refusalReasons(weak)]).toEqual([{ status: 400, code: "VALIDATION_FAILED" }, ["PASSWORD_UPPER_REQUIRED"]]);
  });

  it("is 409 for one an account session accepted — even when that account was made by another invitation", async () => {
    const { local, open } = browser();
    // Lena's account, made by Umbrella's invitation.
    const joined = await open().acceptTenantInvitation(newIdentity(T.lena, "Lena Petrova"), key());
    // Anna invites the same address to Northwind (Kai's seat freed); Lena accepts it signed in.
    const anna = open();
    await anna.signIn({ email: "anna@example.com", password: "x" });
    await anna.enterCompany(NW);
    await anna.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", key());
    const invited = await anna.createTenantInvitation(NW, { email: "lena@example.com", role: "MEMBER", projectGrants: [] }, key());
    const token = state(local).invitations.find((item) => item.id === invited.id)?.token as string;
    const lena = open();
    await lena.signIn({ email: "lena@example.com", password: "x" });
    await expect(lena.acceptTenantInvitation({ kind: "existing", token }, key())).resolves.toMatchObject({
      membership: { tenantId: NW, userId: joined.membership?.userId },
    });
    // A new identity on that link: 409 — before the policy, as `beginRegistration` refuses it first.
    const stranger = open();
    for (const password of [GOOD_PASSWORD, "abcdefghijkl"]) {
      expect(facts(await caught(stranger.acceptTenantInvitation(newIdentity(token, "Lena", password), key())))).toEqual({
        status: 409,
        code: "INVALID_STATE",
      });
    }
  });
});

describe("the company's restrictions (access-control §3, INVITE_ACCEPT)", () => {
  it("a pause and a block refuse 403 READ_ONLY naming them (develop 38459ba2, §4.59 R7); the invitation stays pending", async () => {
    const { local, open } = browser();
    const api = open();
    const paused = await caught(api.acceptTenantInvitation(newIdentity(T.ines, "Ines"), key()));
    expect([facts(paused), refusalReasons(paused)]).toEqual([{ status: 403, code: "READ_ONLY" }, ["OWNER_PAUSE"]]);
    const blocked = await caught(api.acceptTenantInvitation(newIdentity(T.hana, "Hana"), key()));
    expect([facts(blocked), refusalReasons(blocked)]).toEqual([{ status: 403, code: "READ_ONLY" }, ["PLATFORM_BLOCK"]]);
    // Still pending: each link previews as it did, closed.
    for (const token of [T.ines, T.hana]) await expect(api.previewTenantInvitation(token)).resolves.toMatchObject({ requiresAccount: false, acceptanceOpen: false });
    expect(state(local).accounts).toEqual([]);
  });

  // develop `13e240d2` (TAS-564 P2): tenant-service's `requireAcceptable` before the identity is resolved;
  // for a new identity `beginRegistration` before auth-service's policy, and the policy before the address.
  it("a closed company answers before the identity: Anna on Nina's link of paused Globex is 403, not 422", async () => {
    const { api, local } = await signedIn("anna@example.com");
    hooks(local, { restrict: { [GX]: ["OWNER_PAUSE"] } });
    const refused = await caught(api.acceptTenantInvitation({ kind: "existing", token: T.nina }, key()));
    expect([facts(refused), refusalReasons(refused)]).toEqual([{ status: 403, code: "READ_ONLY" }, ["OWNER_PAUSE"]]);
  });

  it("a new identity: the closed company before the password policy, the policy before the address's account", async () => {
    const api = browser().open();
    const paused = await caught(api.acceptTenantInvitation(newIdentity(T.ines, "Ines", "abcdefghijkl"), key()));
    expect([facts(paused), refusalReasons(paused)]).toEqual([{ status: 403, code: "READ_ONLY" }, ["OWNER_PAUSE"]]);
    // Nina's address has an account: a password the policy refuses answers first, then the account.
    const weak = await caught(api.acceptTenantInvitation(newIdentity(T.nina, "Nina", "abcdefghijkl"), key()));
    expect([facts(weak), refusalReasons(weak)]).toEqual([{ status: 400, code: "VALIDATION_FAILED" }, ["PASSWORD_UPPER_REQUIRED"]]);
    expect(facts(await caught(api.acceptTenantInvitation(newIdentity(T.nina, "Nina"), key())))).toEqual({
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
  });

  it("a dispute and a first payment pending close acceptance too (develop 38459ba2, INVITE_ACCEPT) — 403 naming them", async () => {
    const disputed = browser();
    hooks(disputed.local, { paymentDispute: { [MOCK_TENANT_IDS.umbrella]: true } });
    const dispute = await caught(disputed.open().acceptTenantInvitation(newIdentity(T.lena, "Lena"), key()));
    expect([facts(dispute), refusalReasons(dispute)]).toEqual([{ status: 403, code: "READ_ONLY" }, ["PAYMENT_DISPUTE"]]);
    const pending = browser();
    hooks(pending.local, { restrict: { [MOCK_TENANT_IDS.umbrella]: ["PENDING_FIRST_PAYMENT"] } });
    const first = await caught(pending.open().acceptTenantInvitation(newIdentity(T.lena, "Lena"), key()));
    expect([facts(first), refusalReasons(first)]).toEqual([{ status: 403, code: "READ_ONLY" }, ["PENDING_FIRST_PAYMENT"]]);
  });

  it("a SUSPENDED member accepting is 409 INVALID_STATE [MEMBERSHIP_SUSPENDED]; the invitation and its seat stay (§4.59 R7)", async () => {
    const { local, open } = browser();
    // Anna suspends Sofia; Kai's pending link is then Sofia's (its address set in the store).
    const anna = open();
    await anna.signIn({ email: "anna@example.com", password: "x" });
    await anna.enterCompany(NW);
    const sofia = (await readAllPages((params) => anna.listTenantMembers(NW, params))).find((item) => item.email === "sofia@example.com");
    if (!sofia?.version) throw new Error("no Sofia in Northwind");
    await anna.setTenantMemberState(NW, sofia.userId, "SUSPENDED", sofia.version, key());
    const stored = JSON.parse(local.getItem(MOCK_SERVER_KEY) as string) as { invitations: Array<{ id: string; email: string }> };
    const invitation = stored.invitations.find((item) => item.id === MOCK_INVITATION_IDS.kai);
    if (!invitation) throw new Error("no Kai invitation");
    invitation.email = "sofia@example.com";
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(stored));
    const reader = open();
    await reader.signIn({ email: "sofia@example.com", password: "x" });
    const refused = await caught(reader.acceptTenantInvitation({ kind: "existing", token: T.kai }, key()));
    expect([facts(refused), refusalReasons(refused)]).toEqual([{ status: 409, code: "INVALID_STATE" }, ["MEMBERSHIP_SUSPENDED"]]);
    expect(state(local).invitations.find((item) => item.id === MOCK_INVITATION_IDS.kai)?.state).toBe("PENDING");
  });

  it("a financial READ_ONLY (PAYMENT_EXPIRED, OVER_QUOTA) accepts on the old reservation", async () => {
    const { local, open } = browser();
    hooks(local, { restrict: { [MOCK_TENANT_IDS.umbrella]: ["PAYMENT_EXPIRED", "OVER_QUOTA"] } });
    const api = open();
    await expect(api.acceptTenantInvitation(newIdentity(T.lena, "Lena Petrova"), key())).resolves.toMatchObject({
      membership: { tenantId: MOCK_TENANT_IDS.umbrella, state: "ACTIVE" },
      grantedProjects: [{ projectId: MOCK_TENANT_PROJECT_IDS.umbrellaResearch, projectName: expect.any(String), role: "VIEWER" }],
    });
  });

  // develop `13e240d2`, `TenantInvitationAcceptanceService.load`: the token and its company in one read that filters only
  // DELETED — so a DELETED company is 404 before any check of the invitation's state, and a DELETING one loads with
  // `acceptance_open` false, closed like a paused one. The mock has no route to either state: they are set in the store.
  it("a DELETED company is 404 on preview and accept before the invitation's state — pending, expired, accepted, and the accepting account's own replay", async () => {
    const { api, local, open } = await signedIn("anna@example.com");
    // Anna's own accepted Globex invitation answers her 200 while Globex stands.
    await expect(api.acceptTenantInvitation({ kind: "existing", token: T.annaGlobex }, key())).resolves.toMatchObject({ membership: { tenantId: GX } });
    setLifecycle(local, NW, "DELETED");
    setLifecycle(local, GX, "DELETED");
    const notFound = { status: 404, code: "RESOURCE_NOT_FOUND" };
    // Kai pending, Zoe expired (422 otherwise), Anna's accepted (409 otherwise).
    for (const token of [T.kai, T.zoe, T.annaGlobex]) expect(facts(await caught(api.previewTenantInvitation(token)))).toEqual(notFound);
    const signedOut = open();
    expect(facts(await caught(signedOut.acceptTenantInvitation(newIdentity(T.kai), key())))).toEqual(notFound);
    expect(facts(await caught(signedOut.acceptTenantInvitation(newIdentity(T.zoe, "Zoe"), key())))).toEqual(notFound);
    expect(facts(await caught(api.acceptTenantInvitation({ kind: "existing", token: T.annaGlobex }, key())))).toEqual(notFound);
    expect(state(local).accounts).toEqual([]);
  });

  // develop `13e240d2`: `load` runs before the receipt on every path, so the same key's retry meets the 404 first
  // (release-reviewer's note 2 on 55483d3).
  it("a DELETED company is 404 to the same key's retry too — before the receipt replays its 200", async () => {
    const { api, local } = await signedIn("nina@example.com");
    const sent = key();
    await expect(api.acceptTenantInvitation({ kind: "existing", token: T.nina }, sent)).resolves.toMatchObject({ membership: { tenantId: GX } });
    setLifecycle(local, GX, "DELETED");
    const retried = await caught(api.acceptTenantInvitation({ kind: "existing", token: T.nina }, sent));
    expect(facts(retried)).toEqual({ status: 404, code: "RESOURCE_NOT_FOUND" });
  });

  it("a DELETING company previews 200 with acceptance closed and refuses the accept 403 READ_ONLY [TENANT_DELETING] — before the identity, as a paused one", async () => {
    const { api, local, open } = await signedIn("anna@example.com");
    setLifecycle(local, NW, "DELETING");
    setLifecycle(local, GX, "DELETING");
    await expect(api.previewTenantInvitation(T.kai)).resolves.toMatchObject({
      tenantName: "Northwind",
      requiresAccount: false,
      acceptanceOpen: false,
      acceptanceBlockedReasons: ["TENANT_DELETING"],
    });
    // It loads, so the invitation's state still answers: Zoe's expired 422, Anna's accepted 409.
    expect(facts(await caught(api.previewTenantInvitation(T.zoe)))).toEqual({ status: 422, code: "INVITATION_EXPIRED" });
    expect(facts(await caught(api.previewTenantInvitation(T.annaGlobex)))).toEqual({ status: 409, code: "INVALID_STATE" });
    const closed = await caught(open().acceptTenantInvitation(newIdentity(T.kai, "Kai", "abcdefghijkl"), key()));
    expect([facts(closed), refusalReasons(closed)]).toEqual([{ status: 403, code: "READ_ONLY" }, ["TENANT_DELETING"]]);
    // Anna on Nina's link: the closed company before the address — 403, not 422.
    const mismatch = await caught(api.acceptTenantInvitation({ kind: "existing", token: T.nina }, key()));
    expect([facts(mismatch), refusalReasons(mismatch)]).toEqual([{ status: 403, code: "READ_ONLY" }, ["TENANT_DELETING"]]);
    expect(state(local).invitations.find((item) => item.token === T.kai)?.state).toBe("PENDING");
    expect(state(local).accounts).toEqual([]);
  });

  it("expires on the lifecycle clock: the preview is 422 and the seat is released", async () => {
    const { local, open } = browser();
    hooks(local, { clockOffsetMs: 6 * 24 * 60 * 60 * 1000 });
    const api = open();
    expect(facts(await caught(api.previewTenantInvitation(T.kai)))).toEqual({ status: 422, code: "INVITATION_EXPIRED" });
    expect(facts(await caught(api.acceptTenantInvitation(newIdentity(T.kai), key())))).toEqual({ status: 422, code: "INVITATION_EXPIRED" });
  });
});

describe("grants, tokens and the members routes", () => {
  it("acceptSkips names a reason this build may not know — SENDER_PERMISSION_LOST, gone from develop 13e240d2, is one (TAS-564 B5)", async () => {
    const { api, local } = await signedIn("nina@example.com");
    hooks(local, { acceptSkips: { [MOCK_PROJECT_IDS.ops]: "SENDER_PERMISSION_LOST", [MOCK_TENANT_PROJECT_IDS.globexWeb]: "NEW_REASON" } });
    const answer = await api.acceptTenantInvitation({ kind: "existing", token: T.nina }, key());
    expect(answer.grantedProjects).toEqual([]);
    expect(answer.skippedProjects?.map((skip) => skip.reason)).toEqual([
      "SENDER_PERMISSION_LOST",
      "NEW_REASON",
      "PROJECT_REMOVED",
      "PROJECT_UNAVAILABLE",
    ]);
  });

  it("no token is on any invitation answer; a resend replaces the token, so the earlier link answers 404", async () => {
    const { api, local } = await signedIn("anna@example.com");
    await api.enterCompany(NW);
    const listed = await readAllPages((params) => api.listTenantInvitations(NW, params));
    const resent = await api.resendTenantInvitation(NW, MOCK_INVITATION_IDS.kai, key());
    await api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, resent.version ?? "", key());
    const created = await api.createTenantInvitation(NW, { email: "lin@example.com", role: "MEMBER", projectGrants: [] }, key());
    for (const answer of [...listed, resent, created]) {
      expect(answer).not.toHaveProperty("token");
      expect(JSON.stringify(answer)).not.toMatch(/mock-join-|"token"/);
    }
    expect(facts(await caught(api.previewTenantInvitation(T.kai)))).toEqual({ status: 404, code: "RESOURCE_NOT_FOUND" });
    const minted = state(local).invitations.find((item) => item.id === created.id)?.token ?? "";
    expect(minted).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await expect(api.previewTenantInvitation(minted)).resolves.toMatchObject({ tenantName: "Northwind", requiresAccount: false });
  });

  it("a removed member invited back gets the same row, ACTIVE, without the project rows it lost", async () => {
    const { api, local, open } = await signedIn("anna@example.com");
    await api.enterCompany(NW);
    const rows = await readAllPages((params) => api.listTenantMembers(NW, params));
    const tom = rows.find((item) => item.email === "tom@example.com");
    await api.removeTenantMember(NW, MOCK_ACCOUNT_IDS.tom, tom?.version ?? "", key());
    const invitation = await api.createTenantInvitation(NW, { email: "tom@example.com", role: "MEMBER", projectGrants: [] }, key());
    const token = state(local).invitations.find((item) => item.id === invitation.id)?.token ?? "";
    const back = open();
    await back.signIn({ email: "tom@example.com", password: "x" });
    const answer = await back.acceptTenantInvitation({ kind: "existing", token }, key());
    expect(answer.membership).toMatchObject({ id: tom?.id, state: "ACTIVE", role: "MEMBER" });
    expect(answer.membership?.version).toBe(String(Number(tom?.version) + 2));
    await back.enterCompany(NW);
    expect(await back.listProjects()).toEqual([]);
  });
});
