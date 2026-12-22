import { toFieldViolations } from "../errors";
import type { AdminCursorPage, AdminGrant, AdminGrantCreated, AdminGrantRequest } from "../adminGrants";
import { adminGrantBody, grantUuid, grantVersion } from "../adminGrants";
import { MockProblemError, MOCK_ACCOUNTS_KEY, MOCK_TENANT_HOOKS_KEY, MOCK_TENANT_IDS, type MockTenantHooks } from "./MockTenantServer";
import type { MockTaskaStore } from "./MockTaskaApi";

export const MOCK_ADMIN_GRANTS_KEY = "taska.mockAdminGrants.v1";
interface StoredGrant extends AdminGrant { oauthClientId: string; issuedIdentity: string }
interface Receipt { body: string; grantId: string; version: string; at: number; create: boolean }
interface State { grants: StoredGrant[]; receipts: Record<string, Receipt> }
function fail(status: number, code: string): never { throw new MockProblemError(status, code, code.replaceAll("_", " ")); }
const wire = ({ oauthClientId: _client, issuedIdentity: _identity, ...grant }: StoredGrant): AdminGrant => structuredClone(grant);

/** A mock credential is deliberately unusable outside the mock. No secret is stored. */
const mockSecret = (grant: StoredGrant) => `tsk_pat_mock_${grant.id.replaceAll("-", "")}${grant.actorUserId.slice(0, 8)}`;

export class MockAdminGrants {
  constructor(private storage: Storage, private now: () => number = Date.now) {}

  private actor(store: MockTaskaStore): string {
    const user = store.currentUser();
    if (user.globalRole !== "GLOBAL_ADMIN" || user.status !== "ACTIVE") fail(403, "PERMISSION_DENIED"); // The gateway refuses before the grants are asked.
    return user.id;
  }
  /** Existing mock account proof changes on email/password changes; never a PAT value. */
  private identity(actor: string): string {
    const account = JSON.parse(this.storage.getItem(MOCK_ACCOUNTS_KEY) ?? "{}") as { passwords?: Record<string, string>; emails?: Record<string, string> };
    return JSON.stringify([account.passwords?.[actor] ?? null, account.emails?.[actor] ?? null]);
  }
  private state(actorUserId: string): State {
    try {
      const raw = this.storage.getItem(MOCK_ADMIN_GRANTS_KEY);
      if (raw !== null) return JSON.parse(raw) as State;
    } catch { /* An unreadable fixture cannot supply grant data. */ }
    const base = { actorUserId, issuedIdentity: this.identity(actorUserId), manageGlobalAccounts: false, version: "1", expiresAt: new Date(this.now() + 30 * 86_400_000).toISOString(), revoked: false };
    const grants: StoredGrant[] = [
      { ...base, id: "922e9874-4124-4aeb-b4a9-7ab4d984d101", name: "Read-only reporting", kind: "PAT", scope: { kind: "TENANT_SET", tenantIds: [MOCK_TENANT_IDS.northwind, MOCK_TENANT_IDS.globex] }, level: "READ", oauthClientId: "" },
      { ...base, id: "922e9874-4124-4aeb-b4a9-7ab4d984d102", name: "Operations OAuth", kind: "OAUTH", scope: { kind: "PLATFORM", tenantIds: [] }, level: "MODIFY", oauthClientId: "ops-console" },
      { ...base, id: "922e9874-4124-4aeb-b4a9-7ab4d984d103", name: "Expired audit", kind: "PAT", scope: { kind: "TENANT_SET", tenantIds: [MOCK_TENANT_IDS.umbrella] }, level: "READ", oauthClientId: "", expiresAt: new Date(this.now() - 86_400_000).toISOString() },
      { ...base, id: "922e9874-4124-4aeb-b4a9-7ab4d984d104", name: "Revoked automation", kind: "OAUTH", scope: { kind: "PLATFORM", tenantIds: [] }, level: "READ", oauthClientId: "old-console", revoked: true },
    ];
    const state = { grants, receipts: {} };
    this.save(state);
    return state;
  }
  private save(state: State) { this.storage.setItem(MOCK_ADMIN_GRANTS_KEY, JSON.stringify(state)); }

  list(store: MockTaskaStore, page: AdminCursorPage = {}) {
    const actor = this.actor(store), state = this.state(actor);
    const limit = page.limit ?? 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail(400, "VALIDATION_FAILED");
    if (page.cursor !== undefined && !grantUuid(page.cursor)) fail(400, "VALIDATION_FAILED");
    const rows = state.grants.filter(g => g.actorUserId === actor && (page.cursor === undefined || g.id > page.cursor)).sort((a, b) => a.id.localeCompare(b.id));
    const items = rows.slice(0, limit).map(wire);
    return { items, nextCursor: rows.length > limit ? items.at(-1)!.id : null };
  }

  mutate(store: MockTaskaStore, input: AdminGrantRequest | null, id: string | null, version: string | null, key: string): AdminGrantCreated {
    const actor = this.actor(store), state = this.state(actor), create = id === null;
    if (!grantUuid(key) || (!create && (!grantUuid(id) || !grantVersion(version)))) fail(400, "VALIDATION_FAILED");
    const body = input === null ? null : adminGrantBody(input);
    const operation = create ? "createAdminIntegrationGrant" : body === null ? "revokeAdminIntegrationGrant" : "replaceAdminIntegrationGrant";
    const hooks = JSON.parse(this.storage.getItem(MOCK_TENANT_HOOKS_KEY) ?? "{}") as MockTenantHooks;
    const refusal = hooks.refuseNext?.[operation];
    if (refusal && typeof refusal.status === "number" && typeof refusal.code === "string") {
      delete hooks.refuseNext?.[operation];
      this.storage.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(hooks));
      throw new MockProblemError(refusal.status, refusal.code, refusal.title ?? refusal.code,
        refusal.reasons ?? [], refusal.retryAfterSeconds ?? null, toFieldViolations(refusal.violations));
    }
    if (body && (!body.name.trim() || body.name.length > 100 || !["PAT", "OAUTH"].includes(body.kind) ||
      !["READ", "MODIFY"].includes(body.level) || !Number.isInteger(body.expiresInDays) || body.expiresInDays < 1 || body.expiresInDays > 90 ||
      (body.scope.kind === "TENANT_SET" && (!body.scope.tenantIds.length || body.scope.tenantIds.length > 1000 || !body.scope.tenantIds.every(grantUuid) || new Set(body.scope.tenantIds).size !== body.scope.tenantIds.length)) ||
      (body.manageGlobalAccounts && (body.scope.kind !== "PLATFORM" || body.level !== "MODIFY")) ||
      (body.kind === "OAUTH" && (!body.oauthClientId?.trim() || body.oauthClientId.length > 300)))) fail(400, "VALIDATION_FAILED");
    const receiptKey = `${actor}:${key}`, request = JSON.stringify([create ? "create" : body ? "replace" : "revoke", id, version, body]);
    const receipt = state.receipts[receiptKey];
    if (receipt) {
      const grant = state.grants.find(g => g.id === receipt.grantId && g.actorUserId === actor);
      if (receipt.body !== request || !grant || grant.version !== receipt.version || grant.issuedIdentity !== this.identity(actor) ||
        (receipt.create && grant.kind === "PAT" && (grant.revoked || Date.parse(grant.expiresAt) <= this.now() || this.now() - receipt.at >= 60_000))) fail(409, "IDEMPOTENCY_CONFLICT");
      return { grant: wire(grant), secret: receipt.create && grant.kind === "PAT" ? mockSecret(grant) : null };
    }
    let grant: StoredGrant;
    if (create) {
      if (!body) fail(400, "VALIDATION_FAILED");
      grant = {
        id: crypto.randomUUID(), actorUserId: actor, issuedIdentity: this.identity(actor), kind: body.kind, name: body.name,
        scope: { kind: body.scope.kind, tenantIds: body.scope.kind === "TENANT_SET" ? [...body.scope.tenantIds] : [] },
        level: body.level, manageGlobalAccounts: body.manageGlobalAccounts, version: "1",
        expiresAt: new Date(this.now() + body.expiresInDays * 86_400_000).toISOString(), revoked: false,
        oauthClientId: body.oauthClientId ?? "",
      };
      state.grants.push(grant);
    } else {
      grant = state.grants.find(g => g.id === id && g.actorUserId === actor) ?? fail(404, "RESOURCE_NOT_FOUND");
      if (grant.version !== version) fail(409, "VERSION_CONFLICT");
      if (grant.revoked) fail(409, "TOKEN_REVOKED");
      if (body === null) grant.revoked = true;
      else {
        if (body.kind !== grant.kind || (body.oauthClientId ?? "") !== grant.oauthClientId || Date.parse(grant.expiresAt) <= this.now()) fail(400, "VALIDATION_FAILED");
        if (grant.issuedIdentity !== this.identity(actor)) fail(403, "ADMIN_GRANT_REQUIRED");
        grant.name = body.name;
        grant.scope = { kind: body.scope.kind, tenantIds: body.scope.kind === "TENANT_SET" ? [...body.scope.tenantIds] : [] };
        grant.level = body.level;
        grant.manageGlobalAccounts = body.manageGlobalAccounts;
        grant.expiresAt = new Date(this.now() + body.expiresInDays * 86_400_000).toISOString();
      }
      grant.version = (BigInt(grant.version) + 1n).toString();
    }
    state.receipts[receiptKey] = { body: request, grantId: grant.id, version: grant.version, at: this.now(), create };
    this.save(state);
    const result = { grant: wire(grant), secret: create && grant.kind === "PAT" ? mockSecret(grant) : null };
    if (hooks.loseAnswer?.includes(operation)) {
      hooks.loseAnswer = hooks.loseAnswer.filter(name => name !== operation);
      this.storage.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(hooks));
      throw new TypeError("Failed to fetch");
    }
    return result;
  }
}
