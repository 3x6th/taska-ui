import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { WorkspaceClosedError, apiErrorFacts, refusalCode, refusalReasons, refusalViolations } from "../errors";
import type { TaskaApi, WorkspaceClosedEvent, WorkspaceRestrictedEvent } from "../TaskaApi";
import { readAllPages, seatsOf, type Invitation, type Membership } from "../tenantMembers";
import { createLocalLockManager } from "../webSession";
import { MOCK_ACCOUNT_IDS, MOCK_PROJECT_IDS, MockTaskaStore } from "./MockTaskaApi";
import {
  MOCK_INVITATION_IDS,
  MOCK_SERVER_KEY,
  MOCK_TENANT_HOOKS_KEY,
  MOCK_TENANT_IDS,
  MOCK_TENANT_PROJECT_IDS,
  MockTenantServer,
} from "./MockTenantServer";
import { createCompaniesMockApi } from "./mockCompanies";
import { memberRefusalWords } from "../../screens/company/companyMembersText";

/*
 * The companies mock's members, invitations and seats (TAS-502,
 * api-contract-guard §7 with the orchestrator's rulings): the fixtures, PR
 * #287's order of checks, the per-policy restrictions, the durable receipts,
 * what a suspension, removal, demotion and leave take, expiry on the
 * lifecycle clock, and the parity points against the REST leg.
 */

const OMAR = "d58f0e73-4b2c-4c9d-8e15-3f6a70b2c9d4";
const { anna, sofia, tom, priya } = MOCK_ACCOUNT_IDS;
const NW: string = MOCK_TENANT_IDS.northwind;

function browser(now?: () => number) {
  const local = new MemoryStorage();
  const locks = createLocalLockManager();
  const open = (session = new MemoryStorage()) =>
    createCompaniesMockApi({ local, session, locks, events: null, latencyMs: 0, ownershipWaitMs: 25, now });
  return { local, open };
}

async function inCompany(email: string, tenantId: string, setup?: (local: MemoryStorage) => void, now?: () => number) {
  const { local, open } = browser(now);
  setup?.(local);
  const api = open();
  await api.signIn({ email, password: "x" });
  await api.enterCompany(tenantId);
  return { api, local, open };
}

const key = () => crypto.randomUUID();
const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: unknown) => error,
  );
const members = (api: TaskaApi, tenantId = NW) => readAllPages((params) => api.listTenantMembers(tenantId, params));
const invitations = (api: TaskaApi, tenantId = NW) => readAllPages((params) => api.listTenantInvitations(tenantId, params));
const seats = async (api: TaskaApi, tenantId = NW) => seatsOf(await api.getTenantQuotas(tenantId));
const row = (rows: Membership[], userId: string) => rows.find((item) => item.userId === userId) as Membership;
const facts = (error: unknown) => ({ status: apiErrorFacts(error).status, code: refusalCode(error) });
const hooks = (local: MemoryStorage, value: Record<string, unknown>) => local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(value));

describe("the fixtures (§7)", () => {
  it("Northwind is full: four members, Omar suspended among them, Kai's invitation holding the fifth seat, Zoe's expired", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const rows = await members(api);
    expect(rows.map((item) => [item.displayName, item.role, item.state, item.isOwner]).sort()).toEqual(
      [
        ["Anna Ivanova", "TENANT_ADMIN", "ACTIVE", true],
        ["Omar Haddad", "MEMBER", "SUSPENDED", false],
        ["Sofia Reyes", "MEMBER", "ACTIVE", false],
        ["Tom Becker", "MEMBER", "ACTIVE", false],
      ].sort(),
    );
    expect(row(rows, OMAR).version).toBe("2");
    expect(row(rows, anna)).toMatchObject({ email: "anna@example.com", tenantId: NW, version: "1", avatarPath: null });
    expect(await seats(api)).toEqual({ used: 4n, reserved: 1n, limit: 5n });
    // The server's order: `issuedAt` newest first (develop `13e240d2`, TAS-564 B1); `lastSentAt` once dispatched.
    const sent = await invitations(api);
    expect(sent.map((item) => [item.email, item.state, item.role, item.createdBy])).toEqual([
      ["kai@example.com", "PENDING", "MEMBER", anna],
      ["zoe@example.com", "EXPIRED", "TENANT_ADMIN", anna],
    ]);
    expect(Date.parse(sent[0].issuedAt ?? "")).toBeGreaterThan(Date.parse(sent[1].issuedAt ?? ""));
    expect(sent[0].lastSentAt).toBe(sent[0].issuedAt);
    expect(sent[0].projectGrants).toEqual([{ projectId: MOCK_PROJECT_IDS.web, role: "MEMBER" }]);
  });

  it("the store's raw answers carry decimal strings, no avatarPath and no bookkeeping of the mock's", async () => {
    const local = new MemoryStorage();
    const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    const transport = server.transport();
    const account = (await transport.startWebSession({ email: "anna@example.com", password: "x" }, key())) as { accessToken: string };
    const company = (await transport.createTenantSession(account.accessToken, NW, key())) as { accessToken: string };
    const signal = new AbortController().signal;
    const page = (await transport.listTenantMembers(company.accessToken, NW, {}, signal)) as { items: Record<string, unknown>[] };
    expect(page).not.toHaveProperty("nextCursor");
    for (const item of page.items) {
      expect(Object.keys(item).sort()).toEqual(["displayName", "email", "id", "isOwner", "role", "state", "tenantId", "userId", "version"]);
      expect(item.version).toMatch(/^[0-9]+$/);
    }
    const quotas = (await transport.getTenantQuotas(company.accessToken, NW, signal)) as Record<string, unknown>;
    expect(quotas).toMatchObject({
      tenantId: NW,
      version: expect.stringMatching(/^[0-9]+$/),
      // TAS-512: the three rows the blueprint allows — Northwind's three projects against the FREE limit of 1
      // (the platform's bypass, no OVER_QUOTA) and its seeded bytes of 100 MB.
      quotas: [
        { kind: "SEAT", used: "4", reserved: "1", limit: "5", unlimited: false, version: expect.stringMatching(/^[0-9]+$/) },
        { kind: "PROJECT", used: "3", reserved: "0", limit: "1", unlimited: false, version: expect.stringMatching(/^[0-9]+$/) },
        { kind: "STORAGE_BYTES", used: expect.stringMatching(/^[0-9]+$/), reserved: "0", limit: "100000000", unlimited: false, version: expect.stringMatching(/^[0-9]+$/) },
      ],
    });
    const tenants = (await transport.listTenants(account.accessToken, {}, signal)) as { items: Record<string, unknown>[] };
    for (const tenant of tenants.items) {
      expect(tenant).not.toHaveProperty("seatLimit");
      expect(tenant).not.toHaveProperty("generation");
      expect(tenant).not.toHaveProperty("quotaVersion");
      // TAS-504: the subscription is the owner's read, never on the Tenant wire.
      expect(tenant).not.toHaveProperty("subscription");
      // TAS-512: nor the entitlement's version or the quota bookkeeping.
      expect(tenant).not.toHaveProperty("entitlementVersion");
      expect(tenant).not.toHaveProperty("quotaBreach");
      // TAS-514: nor how the server picks a company's invoices' method.
      expect(tenant).not.toHaveProperty("invoiceMethod");
    }
    // v20 since TAS-531 joined v18 and v19; v19 TAS-531's (the permanent deletions of projects); v18 TAS-564's (the invitations' lastSentAt, names on grants, the resend cooldown);
    // v17 since TAS-559 (how a session was opened, and when); v16 since TAS-556 (Umbrella's announced terms, approvals without the access level);
    // v15 since TAS-516's merge onto every companies story (payment facts, paid periods and disputes;
    // Soylent Corp); v14 TAS-514's (each invoice's snapshots, Cyberdyne's wire fixtures, receipts
    // and refunds); v13 TAS-515's (the subscription commands' receipts;
    // no announced change on Umbrella); v12 was TAS-513's (the invoices, their checkouts and payments),
    // v11 TAS-544's (the approvals of apps' connections for one company), v10 TAS-509's (the
    // account's tokens and connections), v9 TAS-503's (the invitations' links, the accounts they
    // create), v8 TAS-529's (the deleted account's REMOVED Initech membership), v7 TAS-508's (Pied
    // Piper and its two members).
    expect(JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}").v).toBe(20);
  });

  it("keeps TAS-500's directory: Northwind's ACTIVE people are Anna, Sofia and Tom", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const emails = (await api.searchUsers({ query: "example.com" })).items.map((user) => user.email).sort();
    expect(emails).toEqual(["anna@example.com", "sofia@example.com", "tom@example.com"]);
  });

  it("Umbrella has Priya as a second admin and Lena's invitation of hers; Globex shows Anna its directory and seats only", async () => {
    const umbrella = await inCompany("tom@example.com", MOCK_TENANT_IDS.umbrella);
    expect((await members(umbrella.api, MOCK_TENANT_IDS.umbrella)).map((item) => [item.displayName, item.role, item.state]).sort()).toEqual([
      ["Anna Ivanova", "MEMBER", "SUSPENDED"],
      ["Priya Nair", "TENANT_ADMIN", "ACTIVE"],
      ["Tom Becker", "TENANT_ADMIN", "ACTIVE"],
    ]);
    expect((await invitations(umbrella.api, MOCK_TENANT_IDS.umbrella)).map((item) => [item.email, item.createdBy])).toEqual([
      ["lena@example.com", priya],
    ]);
    const globex = await inCompany("anna@example.com", MOCK_TENANT_IDS.globex);
    expect((await members(globex.api, MOCK_TENANT_IDS.globex)).length).toBe(2);
    // TAS-503: Nina's and Tom's invitations hold two of Globex's seats (Rita's is revoked, Anna's accepted).
    expect(await seats(globex.api, MOCK_TENANT_IDS.globex)).toEqual({ used: 2n, reserved: 2n, limit: 5n });
    expect(facts(await caught(invitations(globex.api, MOCK_TENANT_IDS.globex)))).toEqual({ status: 403, code: "SCOPE_DENIED" });
  });
});

describe("seats: an invitation holds one, resend takes none, revoke and expiry free it", () => {
  it("a full company refuses 422; revoking Kai frees the seat; the new invitation holds it; resend keeps the count and the expiry", async () => {
    const { api, local } = await inCompany("anna@example.com", NW);
    const input = { email: "lin@example.com", role: "MEMBER" as const, projectGrants: [] };
    expect(facts(await caught(api.createTenantInvitation(NW, input, key())))).toEqual({ status: 422, code: "QUOTA_EXCEEDED" });
    await api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", key());
    expect(await seats(api)).toEqual({ used: 4n, reserved: 0n, limit: 5n });
    const created = await api.createTenantInvitation(NW, input, key());
    expect(created).toMatchObject({ email: "lin@example.com", state: "PENDING", createdBy: anna, version: "1" });
    expect(Date.parse(created.expiresAt ?? "") - Date.now()).toBeGreaterThan(6.9 * 24 * 3600_000);
    expect(await seats(api)).toEqual({ used: 4n, reserved: 1n, limit: 5n });
    // Resend right after the create: the 60 s cooldown from the last send (develop `13e240d2`, TAS-564 B8) —
    // a 429 that names its wait, nothing changed.
    const early = await caught(api.resendTenantInvitation(NW, created.id, key()));
    expect(facts(early)).toEqual({ status: 429, code: "RATE_LIMITED" });
    expect(apiErrorFacts(early).details).toEqual({ retryAfterSeconds: expect.stringMatching(/^(5[0-9]|6[01])$/) });
    hooks(local, { clockOffsetMs: 61_000 });
    const resent = await api.resendTenantInvitation(NW, created.id, key());
    expect(resent).toMatchObject({ version: "2", expiresAt: created.expiresAt });
    expect(await seats(api)).toEqual({ used: 4n, reserved: 1n, limit: 5n });
    // And again: the cooldown counts from that resend.
    expect(facts(await caught(api.resendTenantInvitation(NW, created.id, key())))).toEqual({ status: 429, code: "RATE_LIMITED" });
    // Revoking one already revoked is the 204 no-op; resending it, 404 [INVITATION_REVOKED].
    await expect(api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "2", key())).resolves.toBeUndefined();
    expect(await seats(api)).toEqual({ used: 4n, reserved: 1n, limit: 5n });
    const revoked = await caught(api.resendTenantInvitation(NW, MOCK_INVITATION_IDS.kai, key()));
    expect([facts(revoked), refusalReasons(revoked)]).toEqual([{ status: 404, code: "RESOURCE_NOT_FOUND" }, ["INVITATION_REVOKED"]]);
    expect(facts(await caught(api.resendTenantInvitation(NW, MOCK_INVITATION_IDS.zoe, key())))).toEqual({
      status: 422,
      code: "INVITATION_EXPIRED",
    });
    // An expired one revoked: the same 204 no-op.
    const zoe = (await invitations(api)).find((item) => item.id === MOCK_INVITATION_IDS.zoe);
    await expect(api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.zoe, zoe?.version ?? "", key())).resolves.toBeUndefined();
    expect((await invitations(api)).find((item) => item.id === MOCK_INVITATION_IDS.zoe)?.state).toBe("EXPIRED");
  });

  it("an invitation expires on the lifecycle clock and releases its seat", async () => {
    const { api, local } = await inCompany("anna@example.com", NW);
    hooks(local, { clockOffsetMs: 6 * 24 * 3600_000 });
    expect((await invitations(api)).find((item) => item.id === MOCK_INVITATION_IDS.kai)?.state).toBe("EXPIRED");
    expect(await seats(api)).toEqual({ used: 4n, reserved: 0n, limit: 5n });
  });

  it("invite refusals where the blueprint is silent (A23): a foreign project, a duplicate pending address, a member's address, a bad address", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    await api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", key());
    const foreign = await caught(
      api.createTenantInvitation(NW, { email: "lin@example.com", role: "MEMBER", projectGrants: [{ projectId: MOCK_PROJECT_IDS.ops, role: "MEMBER" }] }, key()),
    );
    // develop `38459ba2` (TAS-599): the field without an index, the reason, and the unavailable ids in `details.projectIds`.
    expect(facts(foreign)).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(refusalViolations(foreign).map((item) => item.field)).toEqual(["projectGrants.projectId"]);
    expect(refusalReasons(foreign)).toEqual(["INVITATION_PROJECT_UNAVAILABLE"]);
    expect(apiErrorFacts(foreign).details?.projectIds).toBe(MOCK_PROJECT_IDS.ops);
    // A bad address: `email` FORMAT, with the reason (develop `38459ba2`).
    const bad = await caught(api.createTenantInvitation(NW, { email: "no-at-sign", role: "MEMBER", projectGrants: [] }, key()));
    expect([facts(bad), refusalViolations(bad), refusalReasons(bad)]).toEqual([
      { status: 400, code: "VALIDATION_FAILED" },
      [{ field: "email", code: "FORMAT", message: "Invalid format" }],
      ["INVITATION_INPUT"],
    ]);
    const member = await caught(api.createTenantInvitation(NW, { email: "Sofia@Example.com", role: "MEMBER", projectGrants: [] }, key()));
    expect([facts(member), refusalReasons(member)]).toEqual([{ status: 409, code: "INVALID_STATE" }, ["MEMBER_ALREADY_EXISTS"]]);
    await api.createTenantInvitation(NW, { email: "lin@example.com", role: "MEMBER", projectGrants: [] }, key());
    // Northwind is full again — free a seat, then the duplicate is the refusal.
    await api.removeTenantMember(NW, OMAR, "2", key());
    const pending = await caught(api.createTenantInvitation(NW, { email: "LIN@example.com", role: "MEMBER", projectGrants: [] }, key()));
    expect([facts(pending), refusalReasons(pending)]).toEqual([{ status: 409, code: "INVALID_STATE" }, ["INVITATION_ALREADY_PENDING"]]);
  });

  // develop `13e240d2` (TAS-564 P3): the gateway's strict body answers first, on one field and with no reasons
  // (`TenantManagementController.createInvitation`); only an address the service refuses and a project granted
  // twice reach tenant-service's fieldless [INVITATION_INPUT].
  it("the gateway refuses the body field by field before the service's INVITATION_INPUT", async () => {
    // Straight to the server: the client never sends most of these bodies.
    const server = new MockTenantServer({ storage: new MemoryStorage(), accountStore: new MockTaskaStore(), latencyMs: 0 });
    const transport = server.transport();
    const account = (await transport.startWebSession({ email: "anna@example.com", password: "x" }, key())) as { accessToken: string };
    const company = (await transport.createTenantSession(account.accessToken, NW, key())) as { accessToken: string };
    const web = MOCK_PROJECT_IDS.web;
    const send = (input: unknown) => caught(transport.createTenantInvitation(company.accessToken, NW, input as never, key()));
    const violation = async (input: unknown) => {
      const error = await send(input);
      return [facts(error), refusalViolations(error), refusalReasons(error)];
    };
    const on = (field: string, code: "REQUIRED" | "FORMAT") => [
      { status: 400, code: "VALIDATION_FAILED" },
      [{ field, code, message: code === "REQUIRED" ? "This field is required" : "Invalid format" }],
      [],
    ];
    const grant = (projectId: unknown, role: unknown = "MEMBER") => ({ projectId, role });
    const base = { email: "lin@example.com", role: "MEMBER", projectGrants: [] as unknown[] };
    expect(await violation({ ...base, role: "OWNER" })).toEqual(on("role", "FORMAT"));
    expect(await violation({ ...base, role: " " })).toEqual(on("role", "REQUIRED"));
    expect(await violation({ email: "lin@example.com", role: "MEMBER" })).toEqual(on("projectGrants", "REQUIRED"));
    const many = Array.from({ length: 101 }, (_, index) => grant(`5a1e9c3d-7b2f-4d6a-8e0c-${String(index).padStart(12, "0")}`));
    expect(await violation({ ...base, projectGrants: many })).toEqual(on("projectGrants", "FORMAT"));
    expect(await violation({ ...base, projectGrants: [{ projectId: web }] })).toEqual(on("projectGrants", "FORMAT"));
    expect(await violation({ ...base, projectGrants: [grant(42)] })).toEqual(on("projectId", "FORMAT"));
    expect(await violation({ ...base, projectGrants: [grant(web.toUpperCase())] })).toEqual(on("projectId", "FORMAT"));
    expect(await violation({ ...base, projectGrants: [grant("")] })).toEqual(on("projectId", "REQUIRED"));
    expect(await violation({ ...base, projectGrants: [grant(web, "OWNER")] })).toEqual(on("projectGrants.role", "FORMAT"));
    expect(await violation({ ...base, projectGrants: [grant(web, null)] })).toEqual(on("role", "REQUIRED"));
    // The address is read last: blank REQUIRED, past 254 FORMAT — and a bad role answers before a blank address.
    expect(await violation({ ...base, email: "  " })).toEqual(on("email", "REQUIRED"));
    expect(await violation({ ...base, email: `${"a".repeat(243)}@example.com` })).toEqual(on("email", "FORMAT"));
    expect(await violation({ ...base, email: "", role: "OWNER" })).toEqual(on("role", "FORMAT"));
    // What the gateway passes on and the service refuses (develop `38459ba2`): a project twice, on its field.
    expect(await violation({ ...base, projectGrants: [grant(web), grant(web, "VIEWER")] })).toEqual([
      { status: 400, code: "VALIDATION_FAILED" },
      [{ field: "projectGrants.projectId", code: "INVALID_VALUE", message: "Invalid value" }],
      ["INVITATION_PROJECT_DUPLICATE"],
    ]);
  });

  it("stores and answers the address canonical — trimmed, lowercased — and checks a member's address before a pending one (TAS-564 B8)", async () => {
    const { api, local } = await inCompany("anna@example.com", NW);
    await api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", key());
    const created = await api.createTenantInvitation(NW, { email: "  Lin@Example.COM ", role: "MEMBER", projectGrants: [] }, key());
    expect(created.email).toBe("lin@example.com");
    expect((await invitations(api)).find((item) => item.id === created.id)?.email).toBe("lin@example.com");
    // An address that is both a member's and a pending invitation's: the member answers.
    const stored = JSON.parse(local.getItem(MOCK_SERVER_KEY) as string) as { invitations: { id: string; email: string }[] };
    stored.invitations.find((item) => item.id === created.id)!.email = "sofia@example.com";
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(stored));
    const both = await caught(api.createTenantInvitation(NW, { email: "sofia@example.com", role: "MEMBER", projectGrants: [] }, key()));
    expect([facts(both), refusalReasons(both)]).toEqual([{ status: 409, code: "INVALID_STATE" }, ["MEMBER_ALREADY_EXISTS"]]);
  });
});

describe("PR #287's order of checks, with the rulings", () => {
  it("a member is refused SCOPE_DENIED for every admin write; the directory and the seats are theirs to read", async () => {
    const { api } = await inCompany("anna@example.com", MOCK_TENANT_IDS.globex);
    const G = MOCK_TENANT_IDS.globex;
    const rows = await members(api, G);
    const priyaRow = row(rows, priya);
    for (const write of [
      () => api.setTenantMemberRole(G, priya, "MEMBER", priyaRow.version ?? "1", key()),
      () => api.setTenantMemberState(G, priya, "SUSPENDED", priyaRow.version ?? "1", key()),
      () => api.removeTenantMember(G, priya, priyaRow.version ?? "1", key()),
      () => api.createTenantInvitation(G, { email: "x@example.com", role: "MEMBER", projectGrants: [] }, key()),
    ]) {
      expect(facts(await caught(write()))).toEqual({ status: 403, code: "SCOPE_DENIED" });
    }
    expect(api.currentWorkspace()?.tenantId).toBe(G);
  });

  it("the owner is protected; a non-ACTIVE target is 409 INVALID_STATE (A17), never the caller's MEMBERSHIP_INACTIVE", async () => {
    const closed: WorkspaceClosedEvent[] = [];
    const { api } = await inCompany("anna@example.com", NW);
    api.onWorkspaceClosed((event) => closed.push(event));
    expect(facts(await caught(api.setTenantMemberRole(NW, anna, "MEMBER", "1", key())))).toEqual({ status: 409, code: "OWNER_MEMBERSHIP_PROTECTED" });
    expect(facts(await caught(api.removeTenantMember(NW, anna, "1", key())))).toEqual({ status: 409, code: "OWNER_MEMBERSHIP_PROTECTED" });
    expect(facts(await caught(api.setTenantMemberRole(NW, OMAR, "TENANT_ADMIN", "2", key())))).toEqual({ status: 409, code: "INVALID_STATE" });
    expect(facts(await caught(api.setTenantMemberState(NW, sofia, "ACTIVE", "1", key())))).toEqual({ status: 409, code: "INVALID_STATE" });
    // Suspending a target that is not ACTIVE is 409 too, never 403 (M17).
    expect(facts(await caught(api.setTenantMemberState(NW, OMAR, "SUSPENDED", "2", key())))).toEqual({ status: 409, code: "INVALID_STATE" });
    expect(facts(await caught(api.setTenantMemberRole(NW, "0c2e5a7b-1d3f-4b6a-8c9e-0f1a2b3c4d5e", "MEMBER", "1", key())))).toEqual({
      status: 404,
      code: "RESOURCE_NOT_FOUND",
    });
    expect(closed).toEqual([]);
  });

  it("If-Match: missing 428, malformed 400, stale 412; the same role is a no-op at the same version", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    expect(facts(await caught(api.setTenantMemberRole(NW, sofia, "TENANT_ADMIN", "", key())))).toEqual({ status: 428, code: "VERSION_CONFLICT" });
    expect(facts(await caught(api.setTenantMemberRole(NW, sofia, "TENANT_ADMIN", "v1", key())))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    expect(facts(await caught(api.setTenantMemberRole(NW, sofia, "TENANT_ADMIN", "7", key())))).toEqual({ status: 412, code: "VERSION_CONFLICT" });
    await expect(api.setTenantMemberRole(NW, sofia, "MEMBER", "1", key())).resolves.toMatchObject({ role: "MEMBER", version: "1" });
    await expect(api.setTenantMemberRole(NW, sofia, "TENANT_ADMIN", "1", key())).resolves.toMatchObject({ role: "TENANT_ADMIN", version: "2" });
  });

  // develop `13e240d2` (TAS-564 N3): the gateway reads the key, then `If-Match` (`TenantRestInput.mutation`), before
  // tenant-service — so before the receipt and the invitation's 404, which carries [INVITATION_NOT_FOUND]
  // (`TenantInvitations.current`) for resend and revoke alike; the screen says what it said before.
  it("revoke: the key, then If-Match missing 428 or malformed 400, before the receipt and the 404; resend's and revoke's 404 is [INVITATION_NOT_FOUND]", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const gone = "0c2e5a7b-1d3f-4b6a-8c9e-0f1a2b3c4d5e";
    // No such invitation: the header answers first.
    expect(facts(await caught(api.revokeTenantInvitation(NW, gone, "", key())))).toEqual({ status: 428, code: "VERSION_CONFLICT" });
    expect(facts(await caught(api.revokeTenantInvitation(NW, gone, "v1", key())))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    // The key before If-Match: a 400, not the 428.
    expect(facts(await caught(api.revokeTenantInvitation(NW, gone, "", "not-a-uuid")))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    // A key already used, sent with no If-Match: the 428, not the receipt's 409.
    const once = key();
    await api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", once);
    expect(facts(await caught(api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "", once)))).toEqual({ status: 428, code: "VERSION_CONFLICT" });
    const who = { name: "kai@example.com", self: false, email: "kai@example.com", company: "Northwind" };
    for (const [action, refused] of [
      ["resend", await caught(api.resendTenantInvitation(NW, gone, key()))],
      ["revoke", await caught(api.revokeTenantInvitation(NW, gone, "1", key()))],
    ] as const) {
      expect([facts(refused), refusalReasons(refused)], action).toEqual([{ status: 404, code: "RESOURCE_NOT_FOUND" }, ["INVITATION_NOT_FOUND"]]);
      expect(memberRefusalWords(action, refused, who), action).toEqual({ text: "This invitation no longer exists.", words: null });
    }
  });

  it("a key is a durable receipt: the same request replays its answer, another request is 409 IDEMPOTENCY_CONFLICT", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const once = key();
    const first = await api.setTenantMemberRole(NW, tom, "TENANT_ADMIN", "1", once);
    await expect(api.setTenantMemberRole(NW, tom, "TENANT_ADMIN", "1", once)).resolves.toEqual(first);
    expect(facts(await caught(api.setTenantMemberRole(NW, tom, "MEMBER", "2", once)))).toEqual({ status: 409, code: "IDEMPOTENCY_CONFLICT" });
    expect(facts(await caught(api.setTenantMemberRole(NW, tom, "MEMBER", "2", "not-a-uuid")))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
  });

  it("LAST_ADMIN is reachable through refuseNext, and closes nothing", async () => {
    const { api, local } = await inCompany("tom@example.com", MOCK_TENANT_IDS.umbrella);
    hooks(local, { refuseNext: { setTenantMemberRole: { status: 409, code: "LAST_ADMIN" } } });
    const refused = await caught(api.setTenantMemberRole(MOCK_TENANT_IDS.umbrella, priya, "MEMBER", "1", key()));
    expect(facts(refused)).toEqual({ status: 409, code: "LAST_ADMIN" });
    expect(api.currentWorkspace()?.tenantId).toBe(MOCK_TENANT_IDS.umbrella);
  });
});

describe("restriction policies (NORMAL, RECOVERY, LEAVE, DIRECTORY)", () => {
  it("a blocked company refuses an admin's NORMAL and RECOVERY writes READ_ONLY with its reasons, and reads its directory", async () => {
    const H = MOCK_TENANT_IDS.hooli;
    const { api } = await inCompany("priya@example.com", H);
    const rows = await members(api, H);
    expect(rows.length).toBe(2);
    for (const write of [
      () => api.setTenantMemberRole(H, sofia, "TENANT_ADMIN", "1", key()),
      () => api.removeTenantMember(H, sofia, "1", key()),
    ]) {
      const refused = await caught(write());
      expect(facts(refused)).toEqual({ status: 403, code: "READ_ONLY" });
      expect(refusalReasons(refused)).toEqual(["PLATFORM_BLOCK"]);
    }
    expect(api.currentWorkspace()?.tenantId).toBe(H);
  });

  it("under PAYMENT_EXPIRED (the restrict hook) an invite is READ_ONLY and a revoke goes through (no restriction gates it, TAS-564 P1)", async () => {
    const { api, local } = await inCompany("anna@example.com", NW);
    hooks(local, { restrict: { [NW]: ["PAYMENT_EXPIRED"] } });
    expect(facts(await caught(api.createTenantInvitation(NW, { email: "x@example.com", role: "MEMBER", projectGrants: [] }, key())))).toEqual({
      status: 403,
      code: "READ_ONLY",
    });
    await expect(api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", key())).resolves.toBeUndefined();
    // RECOVERY lets a removal through too (M18); NORMAL's role change stays READ_ONLY.
    await expect(api.removeTenantMember(NW, OMAR, "2", key())).resolves.toMatchObject({ state: "SUCCEEDED" });
    expect(facts(await caught(api.setTenantMemberRole(NW, sofia, "TENANT_ADMIN", "1", key())))).toEqual({ status: 403, code: "READ_ONLY" });
    // Under a pause RECOVERY is refused as well.
    hooks(local, { restrict: { [NW]: ["OWNER_PAUSE"] } });
    expect(facts(await caught(api.removeTenantMember(NW, tom, "1", key())))).toEqual({ status: 403, code: "READ_ONLY" });
  });

  // develop `38459ba2` (TAS-567, TAS-599): Resend's NORMAL profile refuses any restriction, naming each, before the
  // invitation is read; Revoke's RECOVERY profile refuses a pause, a block and a dispute, and lets an ended paid
  // period or a company over its limits through.
  it("Resend is 403 READ_ONLY naming the restrictions before the invitation's state; Revoke is refused by a pause, a block or a dispute only", async () => {
    const { api, local } = await inCompany("anna@example.com", NW);
    for (const restriction of ["OWNER_PAUSE", "PLATFORM_BLOCK", "PAYMENT_DISPUTE", "PAYMENT_EXPIRED"]) {
      hooks(local, { restrict: { [NW]: [restriction] } });
      for (const id of [MOCK_INVITATION_IDS.kai, MOCK_INVITATION_IDS.zoe]) {
        const resent = await caught(api.resendTenantInvitation(NW, id, key()));
        expect([facts(resent), refusalReasons(resent)], `${restriction} ${id}`).toEqual([{ status: 403, code: "READ_ONLY" }, [restriction]]);
      }
    }
    hooks(local, { restrict: { [NW]: ["OVER_QUOTA", "OWNER_PAUSE", "PLATFORM_BLOCK"] } });
    const all = await caught(api.resendTenantInvitation(NW, MOCK_INVITATION_IDS.kai, key()));
    expect(refusalReasons(all)).toEqual(["PLATFORM_BLOCK", "OWNER_PAUSE", "OVER_QUOTA"]);
    expect(apiErrorFacts(all).details?.reason).toBe("PLATFORM_BLOCK");
    for (const restriction of ["OWNER_PAUSE", "PLATFORM_BLOCK", "PAYMENT_DISPUTE"]) {
      hooks(local, { restrict: { [NW]: [restriction] } });
      const revoked = await caught(api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", key()));
      expect([facts(revoked), refusalReasons(revoked)], restriction).toEqual([{ status: 403, code: "READ_ONLY" }, [restriction]]);
    }
    hooks(local, { restrict: { [NW]: ["PAYMENT_EXPIRED", "OVER_QUOTA"] } });
    await expect(api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", key())).resolves.toBeUndefined();
    expect((await invitations(api)).find((item) => item.id === MOCK_INVITATION_IDS.kai)?.state).toBe("REVOKED");
    expect(await seats(api)).toEqual({ used: 4n, reserved: 0n, limit: 5n });
  });

  // develop `13e240d2`: `mutate` replays the key's receipt (`readMutation`) before `rotate`'s `admin(…, true)`
  // gates, so the same key's retry under a pause is its earlier 200 (release-reviewer's note 2 on 55483d3).
  it("a Resend's same-key retry under OWNER_PAUSE replays its 200; a new key is 403 READ_ONLY [OWNER_PAUSE]", async () => {
    const { api, local } = await inCompany("anna@example.com", NW);
    const sent = key();
    const first = await api.resendTenantInvitation(NW, MOCK_INVITATION_IDS.kai, sent);
    hooks(local, { restrict: { [NW]: ["OWNER_PAUSE"] } });
    await expect(api.resendTenantInvitation(NW, MOCK_INVITATION_IDS.kai, sent)).resolves.toEqual(first);
    const fresh = await caught(api.resendTenantInvitation(NW, MOCK_INVITATION_IDS.kai, key()));
    expect([facts(fresh), refusalReasons(fresh)]).toEqual([{ status: 403, code: "READ_ONLY" }, ["OWNER_PAUSE"]]);
  });

  it("a company that is not ACTIVE: Resend is 409 INVALID_STATE [TENANT_INACTIVE]; Revoke still goes through", async () => {
    const { api, local } = await inCompany("anna@example.com", NW);
    const stored = JSON.parse(local.getItem(MOCK_SERVER_KEY) as string) as { tenants: { id: string; lifecycle: string }[] };
    stored.tenants.find((item) => item.id === NW)!.lifecycle = "AWAITING_PAYMENT";
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(stored));
    const resent = await caught(api.resendTenantInvitation(NW, MOCK_INVITATION_IDS.kai, key()));
    expect([facts(resent), refusalReasons(resent)]).toEqual([{ status: 409, code: "INVALID_STATE" }, ["TENANT_INACTIVE"]]);
    await expect(api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", key())).resolves.toBeUndefined();
    expect((await invitations(api)).find((item) => item.id === MOCK_INVITATION_IDS.kai)?.state).toBe("REVOKED");
  });

  it("leaving is never refused by a restriction: Anna leaves paused Initech", async () => {
    const I = MOCK_TENANT_IDS.initech;
    const { api } = await inCompany("anna@example.com", I);
    expect((await members(api, I)).length).toBe(2);
    const operation = await api.leaveTenant(I, key());
    expect(operation).toMatchObject({ state: "SUCCEEDED", tenantId: I });
    expect(api.currentWorkspace()).toBeNull();
    const companies = await api.listTenants({ limit: 100 });
    expect(companies.items.map((tenant) => tenant.name)).toEqual(["Northwind", "Globex"]);
  });

  // Since TAS-504 (api-contract-guard B2) the refusal no longer closes the
  // company: it marks the tab, and the session stays — the rule itself is
  // TAS-502's (DIRECTORY = CONTENT_READ; whether it should be the control
  // plane is ask A42).
  it("with the content-read flag off, a paused company's directory read is refused (DIRECTORY = CONTENT_READ) — marking the tab, not closing it", async () => {
    const I = MOCK_TENANT_IDS.initech;
    const { api, local } = await inCompany("anna@example.com", I);
    hooks(local, { contentReadUnderRestriction: false });
    const closed: WorkspaceClosedEvent[] = [];
    const restricted: WorkspaceRestrictedEvent[] = [];
    api.onWorkspaceClosed((event) => closed.push(event));
    api.onWorkspaceRestricted((event) => restricted.push(event));
    const refused = await caught(members(api, I));
    expect(facts(refused)).toEqual({ status: 403, code: "CAPABILITY_DISABLED" });
    expect(refusalReasons(refused)).toEqual(["OWNER_PAUSE"]);
    expect(closed).toEqual([]);
    expect(restricted.map((event) => [event.restricted, event.reasons])).toEqual([[true, ["OWNER_PAUSE"]]]);
    expect(api.currentWorkspace()?.tenantId).toBe(I);
    // Leaving is never refused by a restriction (LEAVE).
    await expect(api.leaveTenant(I, key())).resolves.toMatchObject({ state: "SUCCEEDED" });
  });
});

describe("what a suspension, a demotion, a removal and a leave take", () => {
  it("a demotion revokes the person's pending invitations and frees their seats; their session stays, its role checked online", async () => {
    const U = MOCK_TENANT_IDS.umbrella;
    const { api, local } = await inCompany("tom@example.com", U);
    const transport = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 }).transport();
    const priyaAccount = (await transport.startWebSession({ email: "priya@example.com", password: "x" }, key())) as { accessToken: string };
    const priyaCompany = (await transport.createTenantSession(priyaAccount.accessToken, U, key())) as { accessToken: string };
    await api.setTenantMemberRole(U, priya, "MEMBER", "1", key());
    // The old session still answers — the reader's next request is not refused (ruling 2) …
    await expect(transport.getTenantQuotas(priyaCompany.accessToken, U, new AbortController().signal)).resolves.toBeTruthy();
    // … and an admin write with it is the role's refusal, checked online (contracts §2).
    await expect(
      transport.createTenantInvitation(priyaCompany.accessToken, U, { email: "x@example.com", role: "MEMBER", projectGrants: [] }, key()),
    ).rejects.toMatchObject({ status: 403, code: "SCOPE_DENIED" });
    expect((await invitations(api, U)).map((item: Invitation) => item.state)).toEqual(["REVOKED"]);
    expect((await seats(api, U))?.reserved).toBe(0n);
  });

  it("suspension keeps the seat, ends the person's session and their project rows; reactivation is a MEMBER with no projects", async () => {
    const { local, open } = browser();
    // Tom's own company session, straight from the server over the same storage.
    const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    const transport = server.transport();
    const tomAccount = (await transport.startWebSession({ email: "tom@example.com", password: "x" }, key())) as { accessToken: string };
    const tomCompany = (await transport.createTenantSession(tomAccount.accessToken, NW, key())) as { accessToken: string };
    const signal = new AbortController().signal;
    await expect(transport.listTenantMembers(tomCompany.accessToken, NW, {}, signal)).resolves.toBeTruthy();

    const admin = open();
    await admin.signIn({ email: "anna@example.com", password: "x" });
    await admin.enterCompany(NW);
    expect((await admin.listMembers(MOCK_PROJECT_IDS.taska)).map((member) => member.userId)).toContain(tom);
    await admin.setTenantMemberRole(NW, tom, "TENANT_ADMIN", "1", key());
    await admin.setTenantMemberState(NW, tom, "SUSPENDED", "2", key());
    expect(await seats(admin)).toEqual({ used: 4n, reserved: 1n, limit: 5n });
    await expect(transport.listTenantMembers(tomCompany.accessToken, NW, {}, signal)).rejects.toMatchObject({ status: 401 });
    expect((await admin.listMembers(MOCK_PROJECT_IDS.taska)).map((member) => member.userId)).not.toContain(tom);

    await admin.setTenantMemberState(NW, tom, "ACTIVE", "3", key());
    expect(row(await members(admin), tom)).toMatchObject({ role: "MEMBER", state: "ACTIVE", version: "4" });
    expect((await admin.listMembers(MOCK_PROJECT_IDS.taska)).map((member) => member.userId)).not.toContain(tom);
  });

  it("a removal is 202 with an operation; with memberOperationStepMs it is under way, and the seat is free once it succeeds", async () => {
    let clock = Date.now();
    const now = () => clock;
    const { api, local } = await inCompany("anna@example.com", NW, (storage) => hooks(storage, { memberOperationStepMs: 1000 }), now);
    const operation = await api.removeTenantMember(NW, sofia, "1", key());
    expect(operation).toMatchObject({ state: "PENDING", type: "removeTenantMember", tenantId: NW });
    expect(operation).not.toHaveProperty("subjectUserId");
    expect(facts(await caught(api.removeTenantMember(NW, sofia, "1", key())))).toEqual({ status: 409, code: "INVALID_STATE" });
    expect(await seats(api)).toEqual({ used: 4n, reserved: 1n, limit: 5n });
    clock += 2500;
    await expect(api.getTenantOperation(NW, operation.id)).resolves.toMatchObject({ state: "SUCCEEDED" });
    expect((await members(api)).map((item) => item.userId)).not.toContain(sofia);
    expect(await seats(api)).toEqual({ used: 3n, reserved: 1n, limit: 5n });
    hooks(local, {});
  });

  it("the owner cannot leave; the last-admin rule stands for any other admin", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    expect(facts(await caught(api.leaveTenant(NW, key())))).toEqual({ status: 409, code: "OWNER_MEMBERSHIP_PROTECTED" });
    expect(api.currentWorkspace()?.tenantId).toBe(NW);
  });
});

describe("parity points (§7)", () => {
  it("WEB_GLOBAL is 400 TENANT_REQUIRED; another company's session is 403 TENANT_MISMATCH", async () => {
    const local = new MemoryStorage();
    const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    const transport = server.transport();
    const account = (await transport.startWebSession({ email: "anna@example.com", password: "x" }, key())) as { accessToken: string };
    const globex = (await transport.createTenantSession(account.accessToken, MOCK_TENANT_IDS.globex, key())) as { accessToken: string };
    const signal = new AbortController().signal;
    await expect(transport.listTenantMembers(account.accessToken, NW, {}, signal)).rejects.toMatchObject({ status: 400, code: "TENANT_REQUIRED" });
    await expect(transport.listTenantMembers(globex.accessToken, NW, {}, signal)).rejects.toMatchObject({ status: 403, code: "TENANT_MISMATCH" });
    await expect(transport.getTenantQuotas(globex.accessToken, NW, signal)).rejects.toMatchObject({ status: 403, code: "TENANT_MISMATCH" });
  });

  it("the members cursor is bound to the membership generation: a change in between makes it a 400", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const first = await api.listTenantMembers(NW, { limit: 2 });
    expect(first.items.length).toBe(2);
    expect(first.nextCursor).toEqual(expect.any(String));
    await api.setTenantMemberRole(NW, sofia, "TENANT_ADMIN", "1", key());
    expect(facts(await caught(api.listTenantMembers(NW, { cursor: first.nextCursor ?? "", limit: 2 })))).toEqual({
      status: 400,
      code: "VALIDATION_FAILED",
    });
    // readAllPages starts again once, and reads the whole list.
    expect((await members(api)).length).toBe(4);
  });

  it("the session layer refuses a call for a company the tab does not hold, without a request", async () => {
    const { api, local } = await inCompany("anna@example.com", NW);
    const before = local.getItem(MOCK_SERVER_KEY);
    await expect(api.listTenantMembers(MOCK_TENANT_IDS.globex)).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(local.getItem(MOCK_SERVER_KEY)).toBe(before);
    expect(api.currentWorkspace()?.tenantId).toBe(NW);
  });

  it("a re-entry after the reader's own change is a new company session, and the tab keeps its company", async () => {
    const { api } = await inCompany("tom@example.com", MOCK_TENANT_IDS.umbrella);
    const before = api.currentWorkspace();
    await api.setTenantMemberRole(MOCK_TENANT_IDS.umbrella, priya, "MEMBER", "1", key());
    await api.reenterCompany(MOCK_TENANT_IDS.umbrella);
    const after = api.currentWorkspace();
    expect(after?.tenantId).toBe(MOCK_TENANT_IDS.umbrella);
    expect(after?.tenantSessionId).not.toBe(before?.tenantSessionId);
    await expect(members(api, MOCK_TENANT_IDS.umbrella)).resolves.toHaveLength(3);
  });

  it("a grant role outside the dictionary is refused with its field; the umbrella research project accepts Priya's grants", async () => {
    const U = MOCK_TENANT_IDS.umbrella;
    const { api } = await inCompany("tom@example.com", U);
    const created = await api.createTenantInvitation(
      U,
      { email: "ravi@example.com", role: "MEMBER", projectGrants: [{ projectId: MOCK_TENANT_PROJECT_IDS.umbrellaResearch, role: "VIEWER" }] },
      key(),
    );
    expect(created.projectGrants).toEqual([{ projectId: MOCK_TENANT_PROJECT_IDS.umbrellaResearch, role: "VIEWER" }]);
  });
});

describe("the membership change's answer (TAS-592 item D: TenantMembershipChangeDto)", () => {
  it("a role and a state change answer the membership without the profile — the name and the address empty", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const sofiaRow = (await members(api)).find((item) => item.userId === sofia);
    const role = await api.setTenantMemberRole(NW, sofia, "TENANT_ADMIN", sofiaRow?.version ?? "", key());
    expect(role).toMatchObject({ userId: sofia, role: "TENANT_ADMIN", displayName: null, email: null });
    const suspended = await api.setTenantMemberState(NW, sofia, "SUSPENDED", role.version ?? "", key());
    expect(suspended).toMatchObject({ userId: sofia, state: "SUSPENDED", displayName: null, email: null });
    // The list still names them.
    expect((await members(api)).find((item) => item.userId === sofia)).toMatchObject({ email: "sofia@example.com" });
  });
});

describe("develop 38459ba2's invitation answers (TAS-567, TAS-599; DESIGN.md §4.59 R7)", () => {
  it("state filters before paging, the cursor bound to it; a bad state is 400", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    const all = await invitations(api);
    const pending = await readAllPages((params) => api.listTenantInvitations(NW, { ...params, state: "PENDING" }));
    const expired = await readAllPages((params) => api.listTenantInvitations(NW, { ...params, state: "EXPIRED" }));
    expect(pending.map((item) => item.id)).toEqual(all.filter((item) => item.state === "PENDING").map((item) => item.id));
    expect(expired.map((item) => item.id)).toEqual(all.filter((item) => item.state === "EXPIRED").map((item) => item.id));
    expect(pending.length).toBeGreaterThan(0);
    expect(expired.length).toBeGreaterThan(0);
    // One a page: the next page of PENDING is still PENDING, and an unfiltered cursor does not carry over.
    const first = await api.listTenantInvitations(NW, { state: "EXPIRED", limit: 1 });
    expect(first.items.map((item) => item.state)).toEqual(["EXPIRED"]);
    if (first.nextCursor !== null) {
      expect(facts(await caught(api.listTenantInvitations(NW, { cursor: first.nextCursor, limit: 1 })))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    }
    expect(facts(await caught(api.listTenantInvitations(NW, { state: "REVOKED" as never })))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
  });

  it("resendAvailableAt: a PENDING one's issue or last resend plus 60 s; none for any other state", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    await api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", key());
    const created = await api.createTenantInvitation(NW, { email: "lin@example.com", role: "MEMBER", projectGrants: [] }, key());
    expect(Date.parse(created.resendAvailableAt ?? "") - Date.parse(created.issuedAt ?? "")).toBe(60_000);
    const rows = await invitations(api);
    expect(rows.find((item) => item.id === MOCK_INVITATION_IDS.kai)?.resendAvailableAt).toBeNull();
    expect(rows.find((item) => item.id === MOCK_INVITATION_IDS.zoe)?.resendAvailableAt).toBeNull();
  });

  it("a create replay answers the same invitation as it is now, without a new one", async () => {
    const { api } = await inCompany("anna@example.com", NW);
    await api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", key());
    const sent = key();
    const input = { email: "lin@example.com", role: "MEMBER" as const, projectGrants: [] };
    const created = await api.createTenantInvitation(NW, input, sent);
    await api.revokeTenantInvitation(NW, created.id, created.version ?? "", key());
    const replayed = await api.createTenantInvitation(NW, input, sent);
    expect([replayed.id, replayed.state]).toEqual([created.id, "REVOKED"]);
    expect((await invitations(api)).filter((item) => item.email === "lin@example.com")).toHaveLength(1);
  });

  it("INVITATION_ADMIN_REQUIRED for a member; INVITATIONS off refuses an invite and a Resend, not a Revoke", async () => {
    const member = await inCompany("sofia@example.com", NW);
    const scope = await caught(member.api.listTenantInvitations(NW));
    expect([facts(scope), refusalReasons(scope)]).toEqual([{ status: 403, code: "SCOPE_DENIED" }, ["INVITATION_ADMIN_REQUIRED"]]);
    const { api, local } = await inCompany("anna@example.com", NW);
    await api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.zoe, "1", key()).catch(() => undefined);
    hooks(local, { platformFlags: { INVITATIONS: false } });
    const resent = await caught(api.resendTenantInvitation(NW, MOCK_INVITATION_IDS.kai, key()));
    expect([facts(resent), refusalReasons(resent)]).toEqual([{ status: 403, code: "CAPABILITY_DISABLED" }, ["INVITATIONS"]]);
    await expect(api.revokeTenantInvitation(NW, MOCK_INVITATION_IDS.kai, "1", key())).resolves.toBeUndefined();
    const invite = await caught(api.createTenantInvitation(NW, { email: "lin@example.com", role: "MEMBER", projectGrants: [] }, key()));
    expect([facts(invite), refusalReasons(invite)]).toEqual([{ status: 403, code: "CAPABILITY_DISABLED" }, ["INVITATIONS"]]);
  });
});
