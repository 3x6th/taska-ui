import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { capabilityOf } from "../billing";
import { createLocalLockManager } from "../webSession";
import { createCompaniesMockApi } from "./mockCompanies";
import { MockTaskaStore } from "./MockTaskaApi";
import {
  MOCK_ACCOUNTS_KEY,
  MOCK_MAILBOX_KEY,
  MOCK_PLAN_IDS,
  MOCK_SERVER_KEY,
  MOCK_TENANT_HOOKS_KEY,
  MOCK_TENANT_IDS,
  MockTenantServer,
  type MockMailboxEntry,
} from "./MockTenantServer";

const A = MOCK_TENANT_IDS.northwind;
const B = MOCK_TENANT_IDS.globex;
const key = () => crypto.randomUUID();
function browser(hooks: Record<string, unknown> = {}, now: () => number = Date.now) {
  const local = new MemoryStorage();
  local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(hooks));
  const locks = createLocalLockManager();
  const open = () => createCompaniesMockApi({ local, session: new MemoryStorage(), locks, events: null, latencyMs: 0, ownershipWaitMs: 25, now });
  return { local, open };
}
const mail = (local: MemoryStorage) => (JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[]).filter(row => row.kind === "TENANT_DELETION_CODE");
async function owner(hooks: Record<string, unknown> = {}, now: () => number = Date.now) {
  const scope = browser(hooks, now), api = scope.open();
  await api.signIn({ email: "anna@example.com", password: "x" });
  await api.enterCompany(A);
  return { ...scope, api };
}

describe("mock company deletion matches the owner and purpose contract", () => {
  it.each(["OWNER_PAUSE", "PAYMENT_EXPIRED", "SEAT_OVERQUOTA"])("does not invent a denial for %s", async restriction => {
    const { api } = await owner({ restrict: { [A]: [restriction] } });
    expect(capabilityOf(await api.getTenantCapabilities(A), "tenant.delete")?.allowed).toBe(true);
    await expect(api.createTenantDeletionChallenge(A, "EMAIL", key())).resolves.toMatchObject({ delivery: "EMAIL" });
  });
  it.each(["PLATFORM_BLOCK", "PAYMENT_DISPUTE", "PENDING_FIRST_PAYMENT"])("refuses %s without sending a code", async restriction => {
    const { api, local } = await owner({ restrict: { [A]: [restriction] } });
    expect(capabilityOf(await api.getTenantCapabilities(A), "tenant.delete")?.allowed).toBe(false);
    await expect(api.createTenantDeletionChallenge(A, "EMAIL", key())).rejects.toMatchObject({ status: 403, code: "READ_ONLY" });
    expect(mail(local)).toHaveLength(0);
  });
  it("a non-owner admin cannot start deletion", async () => {
    const { open } = browser(), api = open();
    await api.signIn({ email: "priya@example.com", password: "x" });
    await api.enterCompany(MOCK_TENANT_IDS.cyberdyne);
    await expect(api.createTenantDeletionChallenge(MOCK_TENANT_IDS.cyberdyne, "EMAIL", key())).rejects.toMatchObject({ status: 403 });
  });
  it("challenge key replays; a new request within 60 seconds is rate limited", async () => {
    const { api, local } = await owner();
    const press = key();
    const first = await api.createTenantDeletionChallenge(A, "EMAIL", press);
    expect(await api.createTenantDeletionChallenge(A, "EMAIL", press)).toEqual(first);
    await expect(api.createTenantDeletionChallenge(A, "EMAIL", key())).rejects.toMatchObject({ status: 429 });
    expect(mail(local)).toHaveLength(1);
  });
  it("wrong code is 422 and does not sign out; corrected code uses a new key, and B survives", async () => {
    const { api, local } = await owner({ tenantDeletion: { stepMs: 0 } });
    const company = await api.getTenant(A);
    const challenge = await api.createTenantDeletionChallenge(A, "EMAIL", key());
    const code = mail(local).at(-1)!.code!;
    const wrong = code === "00000000" ? "11111111" : "00000000";
    const rejectedKey = key();
    const body = { challengeId: challenge.challengeId, code: wrong, confirmed: true as const, confirmedName: company.name! };
    await expect(api.deleteTenant(A, body, company.version!, rejectedKey)).rejects.toMatchObject({ status: 422 });
    expect(api.currentWorkspace()?.tenantId).toBe(A);
    await expect(api.deleteTenant(A, { ...body, code }, company.version!, rejectedKey)).rejects.toMatchObject({ status: 422 });
    const operation = await api.deleteTenant(A, { ...body, code }, company.version!, key());
    expect(operation.type).toBe("DELETE_TENANT");
    expect(api.currentAccountId()).not.toBeNull();
    expect(api.currentWorkspace()).toBeNull();
    await expect(api.getTenantDeletionOperation(A, operation.id)).resolves.toMatchObject({ state: "SUCCEEDED" });
    await api.enterCompany(B);
    expect(api.currentWorkspace()?.tenantId).toBe(B);
  });
  it("a genuine DELETE_ACCOUNT challenge cannot delete the same actor's new company", async () => {
    const { local, open } = browser({ provisioning: { stepMs: 0 } });
    const api = open();
    await api.signIn({ email: "dana@example.com", password: "x" });
    // Owners cannot receive an account-deletion challenge. Issue the genuine
    // challenge before this actor becomes a company owner, using public APIs.
    const accountChallenge = await api.createAccountDeletionChallenge("EMAIL", key());
    const accountMail = (JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[])
      .find(row => row.kind === "ACCOUNT_DELETION_CODE" && row.challengeId === accountChallenge.challengeId);
    const code = accountMail?.code ?? "";
    expect(/^[0-9]{8}$/.test(code)).toBe(true);
    const accountMetadata = () => {
      const state = JSON.parse(local.getItem(MOCK_ACCOUNTS_KEY) ?? "{}") as {
        challenges: Record<string, { purpose?: string; attempts: number; closedAt?: number }>;
      };
      const challenge = state.challenges[accountChallenge.challengeId];
      return { purpose: challenge.purpose, attempts: challenge.attempts, closed: challenge.closedAt !== undefined };
    };
    expect(accountMetadata()).toEqual({ purpose: "DELETE_ACCOUNT", attempts: 0, closed: false });
    const { tenant } = await api.createTenant({ name: "Purpose boundary", planVersionId: MOCK_PLAN_IDS.free }, key());
    await api.enterCompany(tenant.id);
    const company = await api.getTenant(tenant.id);
    expect(company.lifecycle).toBe("ACTIVE");
    expect(deletionOperations(local)).toHaveLength(0);

    await expect(api.deleteTenant(tenant.id, {
      challengeId: accountChallenge.challengeId,
      code,
      confirmed: true,
      confirmedName: company.name!,
    }, company.version!, key())).rejects.toMatchObject({ status: 422 });

    expect(deletionOperations(local)).toHaveLength(0);
    expect(await api.getTenant(tenant.id)).toMatchObject({ lifecycle: "ACTIVE", version: company.version });
    expect(api.currentWorkspace()?.tenantId).toBe(tenant.id);
    expect(accountMetadata()).toEqual({ purpose: "DELETE_ACCOUNT", attempts: 0, closed: false });
  });

  it("an expired genuine company code creates no operation and leaves the company intact", async () => {
    let now = Date.parse("2026-12-21T12:00:00Z");
    const { api, local } = await owner({}, () => now);
    const company = await api.getTenant(A);
    const challenge = await api.createTenantDeletionChallenge(A, "EMAIL", key());
    const code = mail(local).find(row => row.challengeId === challenge.challengeId)?.code ?? "";
    expect(/^[0-9]{8}$/.test(code)).toBe(true);
    // The boundary itself is expired; no timers or expired authentication.
    now = Date.parse(challenge.expiresAt);
    await expect(api.deleteTenant(A, {
      challengeId: challenge.challengeId,
      code,
      confirmed: true,
      confirmedName: company.name!,
    }, company.version!, key())).rejects.toMatchObject({ status: 422 });

    expect(deletionOperations(local)).toHaveLength(0);
    expect(tenantChallengeMetadata(local, challenge.challengeId)).toEqual({ used: false, attempts: 0 });
    expect(await api.getTenant(A)).toMatchObject({ lifecycle: "ACTIVE", version: company.version });
    expect(api.currentWorkspace()?.tenantId).toBe(A);
    // An expired code must not poison a later, independently requested code.
    const fresh = await api.createTenantDeletionChallenge(A, "EMAIL", key());
    expect(fresh.challengeId === challenge.challengeId).toBe(false);
    expect(deletionOperations(local)).toHaveLength(0);
  });

  it("a consumed company code cannot create a second operation, but the original key replays", async () => {
    const { local } = browser({ tenantDeletion: { stepMs: 3_600_000 } });
    // Exercise the server too: the public session layer correctly closes A
    // after 202 and would refuse a new company write before sending it.
    const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    const transport = server.transport();
    const account = await transport.startWebSession({ email: "anna@example.com", password: "x" }, key()) as { accessToken: string };
    const session = await transport.createTenantSession(account.accessToken, A, key()) as { accessToken: string };
    const company = await transport.getTenant(session.accessToken, A, new AbortController().signal) as { name: string; version: string };
    const challenge = await transport.createTenantDeletionChallenge(session.accessToken, A, "EMAIL", key()) as { challengeId: string };
    const code = mail(local).find(row => row.challengeId === challenge.challengeId)?.code ?? "";
    expect(/^[0-9]{8}$/.test(code)).toBe(true);
    const body = { challengeId: challenge.challengeId, code, confirmed: true as const, confirmedName: company.name };
    const press = key();
    const accepted = await transport.deleteTenant(session.accessToken, A, body, company.version, press) as { id: string; type: string; state: string };
    expect(accepted.type).toBe("DELETE_TENANT");
    expect(accepted.state).toBe("PENDING");
    expect(tenantChallengeMetadata(local, challenge.challengeId)).toEqual({ used: true, attempts: 0 });
    const before = deletionOperations(local);
    expect(before).toHaveLength(1);
    expect(before[0].id).toBe(accepted.id);
    let contentRead = false;
    await expect(server.serve(session.accessToken, "tenant-read", "listProjects", async () => {
      contentRead = true;
      return [];
    })).rejects.toMatchObject({ status: 403, details: { code: "INVALID_STATE" } });
    expect(contentRead).toBe(false);
    await expect(transport.listTenantMembers(session.accessToken, A, {}, new AbortController().signal)).rejects.toMatchObject({ status: 409, code: "INVALID_STATE" });

    await expect(transport.deleteTenant(session.accessToken, A, body, company.version, key())).rejects.toMatchObject({ status: 409 });
    expect(deletionOperations(local)).toEqual(before);
    await expect(transport.deleteTenant(session.accessToken, A, body, company.version, press)).resolves.toMatchObject({ id: accepted.id, type: "DELETE_TENANT", state: "PENDING" });
    expect(deletionOperations(local)).toEqual(before);
    // Receipt lookup must not upgrade a WEB_GLOBAL credential.
    await expect(transport.deleteTenant(account.accessToken, A, body, company.version, press)).rejects.toMatchObject({ status: 403 });
    expect(deletionOperations(local)).toEqual(before);
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ tenantDeletion: { stepMs: 0, outcome: "MANUAL_REVIEW" } }));
    // A replay reads the operation now, rather than its frozen initial receipt.
    await expect(transport.deleteTenant(session.accessToken, A, body, company.version, press)).resolves.toMatchObject({ id: accepted.id, state: "MANUAL_REVIEW" });
    const current = deletionOperations(local);
    expect(current).toHaveLength(1);
    expect(current[0]).toMatchObject({ id: accepted.id, state: "MANUAL_REVIEW" });
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ tenantDeletion: { stepMs: 3_600_000 }, clockOffsetMs: 600_001 }));
    // Auth checks expiry before replaying a consumed confirmation.
    await expect(transport.deleteTenant(session.accessToken, A, body, company.version, press)).rejects.toMatchObject({ status: 422 });
    expect(deletionOperations(local)).toEqual(current);
    await expect(transport.getTenantOperation(account.accessToken, A, accepted.id, new AbortController().signal)).resolves.toMatchObject({ id: accepted.id, state: "MANUAL_REVIEW" });
  });

  it("a challenge from version N cannot delete version N+1, even with its current name", async () => {
    const { api, local } = await owner();
    const before = await api.getTenant(A);
    const challenge = await api.createTenantDeletionChallenge(A, "EMAIL", key());
    const code = mail(local).find(row => row.challengeId === challenge.challengeId)?.code ?? "";
    await api.renameTenant(A, "Northwind Updated", before.version!, key());
    const current = await api.getTenant(A);
    expect(current.version === before.version).toBe(false);
    await expect(api.deleteTenant(A, { challengeId: challenge.challengeId, code, confirmed: true, confirmedName: current.name! }, current.version!, key())).rejects.toMatchObject({ status: 422 });
    expect(deletionOperations(local)).toHaveLength(0);
    expect(tenantChallengeMetadata(local, challenge.challengeId)).toEqual({ used: false, attempts: 0 });
    expect(await api.getTenant(A)).toMatchObject({ lifecycle: "ACTIVE", name: current.name, version: current.version });
  });
});

/** Project only non-sensitive metadata so failed assertions cannot dump credentials or codes. */
function deletionOperations(local: MemoryStorage) {
  const state = JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}") as {
    operations: Array<{ id: string; tenantId?: string; type: string; state: string }>;
  };
  return state.operations.filter(operation => operation.type === "DELETE_TENANT")
    .map(({ id, tenantId, type, state }) => ({ id, tenantId, type, state }));
}
function tenantChallengeMetadata(local: MemoryStorage, id: string) {
  const state = JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}") as {
    tenantChallenges: Record<string, { used: boolean; attempts: number }>;
  };
  const challenge = state.tenantChallenges[id];
  return { used: challenge.used, attempts: challenge.attempts };
}

it("denies administrative confirmation and replay of an ordinary owner's issued code at the transport", async () => {
  const { local } = browser({ tenantDeletion: { stepMs: 3_600_000 } });
  const accountStore = new MockTaskaStore();
  const server = new MockTenantServer({ storage: local, accountStore, latencyMs: 0 });
  const transport = server.transport();
  const global = await transport.startWebSession({ email: "anna@example.com", password: "x" }, key()) as { accessToken: string };
  const session = await transport.createTenantSession(global.accessToken, A, key()) as { accessToken: string; sessionId: string };
  const company = await transport.getTenant(session.accessToken, A, new AbortController().signal) as { name: string; version: string };
  const challenge = await transport.createTenantDeletionChallenge(session.accessToken, A, "EMAIL", key()) as { challengeId: string };
  const body = { challengeId: challenge.challengeId, code: mail(local).find(row => row.challengeId === challenge.challengeId)!.code!, confirmed: true as const, confirmedName: company.name };
  const adminMode = (administrative: boolean) => {
    const state = JSON.parse(local.getItem(MOCK_SERVER_KEY)!) as { sessions: Array<{ id: string; administrative?: boolean; mfaVerified?: boolean }> };
    const user = (accountStore as unknown as { users: Array<{ id: string; globalRole: string }> }).users.find(row => row.id === "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6")!;
    user.globalRole = "GLOBAL_ADMIN";
    for (const row of state.sessions) Object.assign(row, { mfaVerified: true });
    Object.assign(state.sessions.find(row => row.id === session.sessionId)!, { administrative });
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
  };
  adminMode(true);
  const press = key();
  await expect(transport.createTenantDeletionChallenge(session.accessToken, A, "EMAIL", key())).rejects.toMatchObject({ status: 403, code: "SCOPE_DENIED" });
  await expect(transport.deleteTenant(session.accessToken, A, body, company.version, press)).rejects.toMatchObject({ status: 403, code: "SCOPE_DENIED" });
  expect(deletionOperations(local)).toHaveLength(0);
  expect(tenantChallengeMetadata(local, challenge.challengeId)).toEqual({ used: false, attempts: 0 });
  expect(await transport.getTenant(session.accessToken, A, new AbortController().signal)).toMatchObject({ lifecycle: "ACTIVE" });
  adminMode(false);
  const accepted = await transport.deleteTenant(session.accessToken, A, body, company.version, press) as { id: string };
  adminMode(true);
  await expect(transport.deleteTenant(session.accessToken, A, body, company.version, press)).rejects.toMatchObject({ status: 401, code: "TOKEN_REVOKED" });
  expect(deletionOperations(local)).toHaveLength(1);
  expect(deletionOperations(local)[0].id).toBe(accepted.id);
});
