import { describe, expect, it } from "vitest";
import { MalformedAnswerError } from "./accountCredentials";
import { toCompanyDurations } from "./billing";
import { mayDeleteTenant, isDeletionVersion, tenantDeletionChallenge, tenantDeletionOperation } from "./tenantDeletion";
import { toTenant } from "./tenants";
import { MemoryStorage } from "../test/memoryStorage";
import { deletionCompanies, forgetDeletion, readDeletion, rememberDeletion, type TenantDeletionRecord } from "../lib/tenantDeletion";

const userId = "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6";
const tenantId = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const other = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b02";
const id = "7a2c9d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const challenge = { challengeId: id, purpose: "DELETE_TENANT", delivery: "EMAIL", maskedDestination: "a***@example.com", expiresAt: "2099-01-01T10:00:00Z" };
const op = { id, type: "DELETE_TENANT", state: "RUNNING", tenantId };

describe("tenant deletion contract", () => {
  it("requires its own purpose, requested channel and a destination from the server", () => {
    expect(tenantDeletionChallenge(challenge, "EMAIL")).toMatchObject({ challengeId: id, maskedDestination: "a***@example.com" });
  });
  it.each([
    { purpose: "DELETE_ACCOUNT" }, { purpose: "CHANGE_EMAIL" }, { purpose: undefined },
    { challengeId: "x" }, { expiresAt: null }, { expiresAt: "tomorrow" },
    { delivery: "TELEGRAM" }, { maskedDestination: undefined }, { maskedDestination: " " },
  ])("fails closed on a malformed challenge %j", patch => {
    expect(() => tenantDeletionChallenge({ ...challenge, ...patch }, "EMAIL")).toThrow(MalformedAnswerError);
  });
  it.each([{ tenantId: other }, { tenantId: null }, { id: other }, { type: "DELETE_ACCOUNT" }, { state: null }])("rejects a foreign/malformed operation %j", patch => {
    expect(() => tenantDeletionOperation({ ...op, ...patch }, tenantId, id)).toThrow(MalformedAnswerError);
  });
  it("keeps unknown states without calling them successful", () => {
    expect(tenantDeletionOperation({ ...op, state: "NEW_STATE" }, tenantId, id).state).toBe("NEW_STATE");
  });
  it.each(["0", "01", "-1", "1.1", "", "10000000000000000000"])("does not send version %s", value => expect(isDeletionVersion(value)).toBe(false));
  it("requires fresh authority for this actor and tenant; pause/financial readonly do not override it", () => {
    const company = toTenant({ id: tenantId, ownerId: userId, name: "Northwind", lifecycle: "ACTIVE", restrictions: ["OWNER_PAUSE", "PAYMENT_EXPIRED"], version: "2" })!;
    const caps = toCompanyDurations({ tenantId, actorUserId: userId, evaluatedAt: new Date().toISOString(), expiresAt: challenge.expiresAt, items: [{ action: "tenant.delete", allowed: true }] })!;
    expect(mayDeleteTenant(company, caps, userId)).toBe(true);
    for (const patch of [{ actorUserId: null }, { actorUserId: other }, { tenantId: other }, { expiresAt: null }, { expiresAt: "2000-01-01Z" }, { capabilities: [] }]) {
      expect(mayDeleteTenant(company, { ...caps, ...patch }, userId)).toBe(false);
    }
    expect(mayDeleteTenant({ ...company, ownerId: other }, caps, userId)).toBe(false);
  });
});

describe("persisted deletion intent", () => {
  const record: TenantDeletionRecord = { v: 1, userId, tenantId, key: id, challengeId: id, version: "2", operationId: null };
  it("survives reload, is account/company bound, and stores neither name nor OTP", () => {
    const storage = new MemoryStorage();
    rememberDeletion(storage, record);
    expect(readDeletion(storage, userId, tenantId)).toEqual(record);
    expect(readDeletion(storage, other, tenantId)).toBeNull();
    expect(readDeletion(storage, userId, other)).toBeNull();
    expect(deletionCompanies(storage, userId)).toEqual([tenantId]);
    expect(deletionCompanies(storage, other)).toEqual([]);
    expect(Object.keys(JSON.parse(storage.getItem(storage.key(0)!)!)).sort()).toEqual(Object.keys(record).sort());
  });
  it("a late refusal cannot erase another tab's newer record", () => {
    const storage = new MemoryStorage();
    rememberDeletion(storage, { ...record, key: other, operationId: id });
    forgetDeletion(storage, record);
    expect(readDeletion(storage, userId, tenantId)?.operationId).toBe(id);
  });
  it("storage refusal prevents an unremembered command", () => {
    const storage = new MemoryStorage();
    storage.setItem = () => { throw new Error("denied"); };
    expect(() => rememberDeletion(storage, record)).toThrow("denied");
  });
});
