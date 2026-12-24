import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import type { AdminGrantRequest } from "../adminGrants";
import { createLocalLockManager } from "../webSession";
import { createAccountSessionMockApi, createCompaniesMockApi } from "./mockCompanies";
import { MockTaskaApi } from "./MockTaskaApi";
import { MOCK_ACCOUNTS_KEY, MOCK_MAILBOX_KEY, MOCK_TENANT_HOOKS_KEY, MOCK_TENANT_IDS, type MockMailboxEntry } from "./MockTenantServer";
import { MOCK_ADMIN_GRANTS_KEY } from "./MockAdminGrants";
const profile = { accountKey: "test.admin.webSession", refreshLock: "test.admin.refresh", companies: false };
const input: AdminGrantRequest = { kind: "PAT", name: "Audit report", scope: { kind: "TENANT_SET", tenantIds: [MOCK_TENANT_IDS.globex, MOCK_TENANT_IDS.northwind] }, level: "READ", manageGlobalAccounts: false, expiresInDays: 30 };
const key = () => crypto.randomUUID();
function browser() {
  const local = new MemoryStorage(), clock = { now: Date.now() };
  const locks = createLocalLockManager();
  const open = () => createAccountSessionMockApi({ profile, local, session: new MemoryStorage(), locks, events: null, latencyMs: 0, now: () => clock.now });
  return { local, clock, open };
}
async function admin() {
  const scope = browser(), api = scope.open();
  const answer = await api.signIn({ email: "mark@example.com", password: "x" });
  if (answer.status !== "ADMIN_MFA_REQUIRED") throw new Error("Missing MFA fixture");
  const mail = (JSON.parse(scope.local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[]).at(-1);
  await api.verifyAdminMfa(answer.challenge.challengeId, mail?.code ?? "");
  return { ...scope, api };
}

describe("administrative grants mock and account session", () => {
  it("refuses an unfinished login, an ordinary user, classic and company clients", async () => {
    const { open } = browser(), pending = open();
    await pending.signIn({ email: "mark@example.com", password: "x" });
    await expect(pending.listAdminIntegrationGrants()).rejects.toBeDefined();
    const ordinary = open();
    await ordinary.signIn({ email: "anna@example.com", password: "x" });
    await expect(ordinary.createAdminIntegrationGrant(input, key())).rejects.toMatchObject({ status: 403, code: "PERMISSION_DENIED" });
    await expect(new MockTaskaApi().listAdminIntegrationGrants()).rejects.toBeDefined();
    const companies = createCompaniesMockApi({ local: new MemoryStorage(), session: new MemoryStorage(), events: null, latencyMs: 0 });
    await expect(companies.listAdminIntegrationGrants()).rejects.toBeDefined();
  });
  it("lists own grants and all company metadata page by page without membership fabrication", async () => {
    const { api } = await admin();
    const first = await api.listAdminIntegrationGrants({ limit: 2 });
    const second = await api.listAdminIntegrationGrants({ limit: 2, cursor: first.nextCursor! });
    expect(new Set([...first.items, ...second.items].map(g => g.id)).size).toBe(4);
    expect(first.items.every(g => g.actorUserId === api.currentAccountId())).toBe(true);
    const companies = await api.listAdministrativeTenants({ limit: 2 });
    const more = await api.listAdministrativeTenants({ limit: 2, cursor: companies.nextCursor! });
    expect(companies.items).toHaveLength(2);
    expect(new Set([...companies.items, ...more.items].map(g => g.id)).size).toBe(4);
    expect(api.currentWorkspace()).toBeNull();
  });
  it("creates a PAT, replays its exact request only before 60s, never persists the secret", async () => {
    const { api, local, clock } = await admin();
    const press = key(), created = await api.createAdminIntegrationGrant(input, press);
    expect(created.secret !== null).toBe(true);
    expect((local.getItem(MOCK_ADMIN_GRANTS_KEY) ?? "").includes(created.secret!)).toBe(false);
    clock.now += 59_999;
    const retry = await api.createAdminIntegrationGrant(input, press);
    expect(retry.secret === created.secret).toBe(true);
    expect(retry.grant.id).toBe(created.grant.id);
    clock.now += 1;
    await expect(api.createAdminIntegrationGrant(input, press)).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_CONFLICT" });
    expect((await api.listAdminIntegrationGrants()).items).toHaveLength(5);
  });
  it("rejects empty scope and implicit account-management authority", async () => {
    const { api } = await admin();
    await expect(api.createAdminIntegrationGrant({ ...input, scope: { kind: "TENANT_SET", tenantIds: [] } }, key())).rejects.toMatchObject({ status: 400 });
    await expect(api.createAdminIntegrationGrant({ ...input, manageGlobalAccounts: true }, key())).rejects.toMatchObject({ status: 400 });
  });
  it("PAT replacement keeps its credential and starts a new expiry; stale versions and revoked are distinct", async () => {
    const { api, clock } = await admin();
    const created = await api.createAdminIntegrationGrant(input, key());
    clock.now += 86_400_000;
    const replaced = await api.replaceAdminIntegrationGrant(created.grant.id, { ...input, expiresInDays: 60 }, created.grant.version, key());
    expect(replaced).not.toHaveProperty("secret");
    expect(Date.parse(replaced.expiresAt)).toBe(clock.now + 60 * 86_400_000);
    await expect(api.replaceAdminIntegrationGrant(replaced.id, input, "1", key())).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    await api.revokeAdminIntegrationGrant(replaced.id, replaced.version, key());
    await expect(api.revokeAdminIntegrationGrant(replaced.id, "3", key())).rejects.toMatchObject({ code: "TOKEN_REVOKED" });
  });
  it("OAuth replace requires exactly the original client and fixed kind; expired remains revocable", async () => {
    const { api } = await admin();
    const page = await api.listAdminIntegrationGrants();
    const oauth = page.items.find(g => g.name === "Operations OAuth")!;
    const body = { ...input, kind: "OAUTH" as const, scope: { kind: "PLATFORM" as const }, oauthClientId: "other" };
    await expect(api.replaceAdminIntegrationGrant(oauth.id, body, oauth.version, key())).rejects.toMatchObject({ status: 400 });
    const replaced = await api.replaceAdminIntegrationGrant(oauth.id, { ...body, oauthClientId: "ops-console" }, oauth.version, key());
    expect(replaced.kind).toBe("OAUTH");
    expect(replaced).not.toHaveProperty("oauthClientId");
    const expired = page.items.find(g => g.name === "Expired audit")!;
    await expect(api.replaceAdminIntegrationGrant(expired.id, input, expired.version, key())).rejects.toMatchObject({ status: 400 });
    await expect(api.revokeAdminIntegrationGrant(expired.id, expired.version, key())).resolves.toBeUndefined();
  });
  it("a lost create keeps one grant and the original key; changes in UUID order conflict", async () => {
    const { api, local } = await admin();
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ loseAnswer: ["createAdminIntegrationGrant"] }));
    const press = key();
    await expect(api.createAdminIntegrationGrant(input, press)).rejects.toBeInstanceOf(TypeError);
    const retry = await api.createAdminIntegrationGrant(input, press);
    expect(retry.grant.name).toBe(input.name);
    expect((await api.listAdminIntegrationGrants()).items).toHaveLength(5);
    await expect(api.createAdminIntegrationGrant({ ...input, scope: { kind: "TENANT_SET", tenantIds: [...input.scope.kind === "TENANT_SET" ? input.scope.tenantIds : []].reverse() } }, press)).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });
  it("does not replay the one-time token after account proof changes", async () => {
    const { api, local } = await admin();
    const press = key();
    const { grant } = await api.createAdminIntegrationGrant(input, press);
    const accounts = JSON.parse(local.getItem(MOCK_ACCOUNTS_KEY) ?? "{}") as { passwords?: Record<string, string> };
    accounts.passwords ??= {};
    accounts.passwords[api.currentAccountId()!] = "changed-mock-proof";
    local.setItem(MOCK_ACCOUNTS_KEY, JSON.stringify(accounts));
    await expect(api.createAdminIntegrationGrant(input, press)).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    await expect(api.replaceAdminIntegrationGrant(grant.id, input, grant.version, key())).rejects.toMatchObject({ status: 403, code: "ADMIN_GRANT_REQUIRED" });
  });
});

it("returns a one-shot field-validation fixture before creating a grant or an idempotency receipt", async () => {
  const { api, local } = await admin();
  const before = await api.listAdminIntegrationGrants();
  const violations = [{ field: "oauthClientId", code: "INVALID", message: "Review the OAuth client." }];
  local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ refuseNext: {
    createAdminIntegrationGrant: { status: 400, code: "VALIDATION_FAILED", violations },
  } }));
  const body: AdminGrantRequest = { ...input, kind: "OAUTH", oauthClientId: "browser-client" };
  const press = key();
  await expect(api.createAdminIntegrationGrant(body, press)).rejects.toMatchObject({ status: 400, violations });
  expect((await api.listAdminIntegrationGrants()).items).toEqual(before.items);
  await expect(api.createAdminIntegrationGrant(body, press)).resolves.toMatchObject({ grant: { kind: "OAUTH", name: body.name } });
});

it("exposes the actual admin family after MFA and replaces it on a same-account storage change", async () => {
  const { api, local, clock } = await admin();
  const first = JSON.parse(local.getItem(profile.accountKey)!);
  expect(api.currentAccountSessionId()).toBe(first.sessionId);
  const events = new EventTarget();
  const watcher = createAccountSessionMockApi({ profile, local, session: new MemoryStorage(), locks: createLocalLockManager(), events, latencyMs: 0 });
  expect(watcher.currentAccountSessionId()).toBe(first.sessionId);
  clock.now += 61_000;
  const replacement = await adminWithStorage(local, () => clock.now);
  const next = JSON.parse(local.getItem(profile.accountKey)!);
  expect(next.userId).toBe(first.userId);
  expect(next.sessionId).not.toBe(first.sessionId);
  expect(replacement.currentAccountSessionId()).toBe(next.sessionId);
  expect(watcher.currentAccountSessionId()).toBeNull();
  events.dispatchEvent(new StorageEvent("storage", { key: profile.accountKey }));
  expect(watcher.currentAccountSessionId()).toBe(next.sessionId);
});
async function adminWithStorage(local: MemoryStorage, now: () => number) {
  const api = createAccountSessionMockApi({ profile, local, session: new MemoryStorage(), locks: createLocalLockManager(), events: null, latencyMs: 0, now });
  const answer = await api.signIn({ email: "mark@example.com", password: "x" });
  if (answer.status !== "ADMIN_MFA_REQUIRED") throw new Error("Missing MFA fixture");
  const mail = (JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[]).at(-1);
  await api.verifyAdminMfa(answer.challenge.challengeId, mail?.code ?? "");
  return api;
}
