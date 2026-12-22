import { describe, expect, it } from "vitest";
import { adminGrantBody, canEditGrant, grantConflict, toAdminGrant, toAdminGrantCreated, toAdminGrantPage, type AdminGrantRequest } from "./adminGrants";
import { MalformedAnswerError } from "./accountCredentials";
const id = "922e9874-4124-4aeb-b4a9-7ab4d984d101";
const raw = { id, actorUserId: id, kind: "PAT", name: "Audit", scope: { kind: "TENANT_SET", tenantIds: [id] }, level: "READ", manageGlobalAccounts: false, version: "9223372036854775807", expiresAt: "2099-01-01T00:00:00Z", revoked: false };
const input: AdminGrantRequest = { kind: "PAT", name: "Audit", scope: { kind: "TENANT_SET", tenantIds: [id] }, level: "READ", manageGlobalAccounts: false, expiresInDays: 30 };
describe("administrative grants wire model", () => {
  it("keeps precision and unknown scope/level without turning them into full access", () => {
    expect(toAdminGrant(raw).version).toBe("9223372036854775807");
    const future = toAdminGrant({ ...raw, scope: { kind: "NEW_SCOPE" }, level: "NEW_LEVEL" });
    expect(future.scope.kind).toBe("NEW_SCOPE");
    expect(future.level).toBe("NEW_LEVEL");
    expect(canEditGrant(future)).toBe(false);
    expect(canEditGrant(toAdminGrant({ ...raw, version: "0" }))).toBe(false);
  });
  it.each([{ id: "wrong" }, { version: 1 }, { revoked: "false" }, { manageGlobalAccounts: 1 }, { scope: { kind: "TENANT_SET", tenantIds: [] } }, { scope: { kind: "PLATFORM", tenantIds: [id] } }])("rejects malformed or contradictory authority %j", patch => {
    expect(() => toAdminGrant({ ...raw, ...patch })).toThrow(MalformedAnswerError);
  });
  it("does not retain an unexpected secret in any grant/list DTO", () => {
    const marker = "not-a-real-credential-just-a-test-marker";
    expect(JSON.stringify(toAdminGrantPage({ items: [{ ...raw, secret: marker }] })).includes(marker)).toBe(false);
    const created = toAdminGrantCreated({ grant: raw, secret: marker });
    expect(created.secret?.length).toBe(marker.length);
    expect(JSON.stringify(created.grant).includes(marker)).toBe(false);
    expect(toAdminGrantCreated({ grant: raw }).secret).toBeNull();
  });
  it("keeps original UUID order for retries and omits tenantIds for PLATFORM", () => {
    const second = "922e9874-4124-4aeb-b4a9-7ab4d984d102";
    expect(adminGrantBody({ ...input, scope: { kind: "TENANT_SET", tenantIds: [second, id] } }).scope).toEqual({ kind: "TENANT_SET", tenantIds: [second, id] });
    expect(adminGrantBody({ ...input, scope: { kind: "PLATFORM" } }).scope).toEqual({ kind: "PLATFORM" });
    expect(adminGrantBody(input)).not.toHaveProperty("oauthClientId");
  });
  it("distinguishes version conflict from idempotency and revoke conflicts, including nested codes", () => {
    for (const status of [412, 428]) expect(grantConflict(Object.assign(new Error(), { status }))).toBe(true);
    expect(grantConflict(Object.assign(new Error(), { status: 409, details: { code: "VERSION_CONFLICT" } }))).toBe(true);
    expect(grantConflict(Object.assign(new Error(), { status: 409, code: "IDEMPOTENCY_CONFLICT" }))).toBe(false);
    expect(grantConflict(Object.assign(new Error(), { status: 409, code: "TOKEN_REVOKED" }))).toBe(false);
  });
});
