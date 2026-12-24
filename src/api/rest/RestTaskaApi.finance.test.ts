import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { MockAdminFinance, FINANCE_IDS as ids } from "../mock/MockAdminFinance";
import type { FinanceCommand } from "../adminFinance";
import { RestTaskaApi } from "./RestTaskaApi";
import { WorkspaceClosedError } from "../errors";
import { createLocalLockManager } from "../webSession";
const actor = "51700000-0000-4000-8000-000000000088";
const profile = { accountKey: "taska.admin.webSession", refreshLock: "finance-test", companies: false };
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
async function setup(events: EventTarget | null = null) {
  const local = new MemoryStorage();
  const finance = new MockAdminFinance(() => [], () => ({ id: actor, globalRole: "GLOBAL_ADMIN" }));
  const sent: {
    path: string;
    init: RequestInit;
  }[] = [];
  const fetch = vi.fn(async (path: string, init: RequestInit = {}) => {
    sent.push({ path, init });
    if (path === "/api/v1/auth/web-sessions")
      return json({ sessionId: "global", userId: actor, accessToken: "global-access", refreshToken: "global-refresh-0123456789abcdef0123456789", tokenType: "Bearer", expiresIn: 900, mfaVerified: true });
    if (path.includes("wire-receipts") && init.method === "POST")
      return json({ payment: finance.payments[0], invoiceId: ids.invoice, outcome: "PARTIAL_WAITING" });
    if (path.includes("/refunds/") && init.method === "POST")
      return json(finance.refunds[0]);
    if (path.includes("/invoices/"))
      return json(finance.invoices[0]);
    return json({ items: path.includes("wire-receipts") ? finance.payments : [], nextCursor: "opaque/+=" });
  });
  vi.stubGlobal("fetch", fetch);
  const api = new RestTaskaApi("/api/v1", { tenancy: false, webSession: profile, local, session: new MemoryStorage(), locks: createLocalLockManager(), events });
  await api.signIn({ email: "mark@example.com", password: "test" });
  return { api, local, sent, finance, fetch };
}
afterEach(() => vi.unstubAllGlobals());
describe("WEB_GLOBAL financial transport", () => {
  it("uses console bearer, explicit path target, exact cursor, no scope or tenant headers", async () => {
    const { api, sent } = await setup();
    await api.listAdminFinance({ collection: "receipts", cursor: "opaque/+=", limit: 20 });
    await api.getAdminFinanceInvoice(ids.company, ids.invoice);
    expect(sent[1].path).toBe("/api/v1/admin/billing/wire-receipts?limit=20&cursor=opaque%2F%2B%3D");
    expect(sent[2].path).toBe(`/api/v1/tenants/${ids.company}/billing/invoices/${ids.invoice}`);
    for (const { init } of sent.slice(1)) {
      expect(init.headers).toMatchObject({ Authorization: "Bearer global-access" });
      expect(init.headers).not.toHaveProperty("X-Admin-Scope");
      expect(init.headers).not.toHaveProperty("X-Tenant-Id");
    }
  });
  it("replays exact UUID/body/version and omits If-Match for receipt commands", async () => {
    const { api, sent } = await setup();
    const c: FinanceCommand = { action: "reconcile", actorId: actor, key: crypto.randomUUID(), id: ids.partial, body: { confirmed: true, evidenceReference: "mock/evidence", expectedInvoiceId: ids.invoice } };
    await api.executeAdminFinance(c);
    await api.executeAdminFinance(c);
    expect(sent[1]).toEqual(sent[2]);
    expect(sent[1].init.headers).not.toHaveProperty("If-Match");
    const r: FinanceCommand = { action: "decision", actorId: actor, key: crypto.randomUUID(), tenantId: ids.company, id: ids.refund, version: "7", body: { decision: "APPROVE", reason: "Verified", confirmed: true, evidenceReference: "mock/details" } };
    await api.executeAdminFinance(r);
    expect(sent[3].path).toBe(`/api/v1/admin/tenants/${ids.company}/refunds/${ids.refund}/decision`);
    expect(sent[3].init.headers).toMatchObject({ "If-Match": '"7"', "Idempotency-Key": r.key });
    expect(JSON.parse(String(sent[3].init.body))).toEqual(r.body);
  });
  it("rejects A's command when storage has switched to B before the storage event", async () => {
    const { api, local, sent } = await setup();
    const record = JSON.parse(local.getItem(profile.accountKey)!);
    local.setItem(profile.accountKey, JSON.stringify({ ...record, userId: ids.company, accessToken: "other-account" }));
    const before = sent.length;
    await expect(api.executeAdminFinance({ action: "reconcile", actorId: actor, key: crypto.randomUUID(), id: ids.partial, body: { confirmed: true, evidenceReference: "mock/evidence" } })).rejects.toThrow();
    expect(sent).toHaveLength(before);
  });
  it("preserves denial request ID and sends no financial request with classic or product credentials", async () => {
    const { api, fetch } = await setup();
    fetch.mockImplementationOnce(async () => json({ status: 403, code: "SCOPE_DENIED", requestId: "finance-denied", title: "Refused" }, 403));
    await expect(api.listAdminFinance({ collection: "receipts" })).rejects.toMatchObject({ status: 403, requestId: "finance-denied" });
    for (const other of [new RestTaskaApi("/api/v1", { tenancy: false }), new RestTaskaApi("/api/v1", { tenancy: true, local: new MemoryStorage(), session: new MemoryStorage(), events: null })]) {
      const before = fetch.mock.calls.length;
      await expect(other.listAdminFinance({ collection: "receipts" })).rejects.toThrow();
      expect(fetch).toHaveBeenCalledTimes(before);
    }
  });
});


describe("late financial responses before storage delivery", () => {
  it.each(["read", "command"] as const)("rejects both late success and denial for %s after replacement by B", async (kind) => {
    for (const status of [200, 403]) {
      const { api, local, fetch, finance } = await setup();
      const previous = JSON.parse(local.getItem(profile.accountKey)!);
      const replacement = JSON.stringify({ ...previous, userId: ids.company, sessionId: "b-family", accessToken: "b-access" });
      fetch.mockImplementationOnce(async () => {
        local.setItem(profile.accountKey, replacement);
        return json(status === 403 ? { status, code: "SCOPE_DENIED", requestId: "late-a-denial" }
          : kind === "read" ? { items: finance.payments }
          : { payment: finance.payments[0], invoiceId: ids.invoice, outcome: "PARTIAL_WAITING" }, status);
      });
      const request = kind === "read" ? api.listAdminFinance({ collection: "receipts" })
        : api.executeAdminFinance({ action: "reconcile", actorId: actor, key: crypto.randomUUID(), id: ids.partial, body: { confirmed: true, evidenceReference: "mock/evidence" } });
      await expect(request).rejects.toBeInstanceOf(WorkspaceClosedError);
      expect(local.getItem(profile.accountKey)).toBe(replacement);
      expect(fetch).toHaveBeenCalledTimes(2);
    }
  });
  it("rejects a late response from another family of the same administrator", async () => {
    const { api, local, fetch, finance } = await setup();
    const previous = JSON.parse(local.getItem(profile.accountKey)!);
    const replacement = JSON.stringify({ ...previous, sessionId: "new-family", accessToken: "new-access" });
    fetch.mockImplementationOnce(async () => {
      local.setItem(profile.accountKey, replacement);
      return json({ items: finance.payments });
    });
    await expect(api.listAdminFinance({ collection: "receipts" })).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(local.getItem(profile.accountKey)).toBe(replacement);
  });
  it("accepts sibling token rotation within the same family", async () => {
    const { api, local, fetch, finance } = await setup();
    const previous = JSON.parse(local.getItem(profile.accountKey)!);
    fetch.mockImplementationOnce(async () => {
      local.setItem(profile.accountKey, JSON.stringify({ ...previous, accessToken: "rotated-access", refreshToken: "rotated-refresh" }));
      return json({ items: finance.payments });
    });
    const result = await api.listAdminFinance({ collection: "receipts" });
    expect(result.items.map(row => row.id)).toEqual(finance.payments.map(row => row.id));
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});


it("does not expose the original 401 if another account replaces the family during an unreachable refresh", async () => {
  const { api, local, fetch } = await setup();
  const before = JSON.parse(local.getItem(profile.accountKey)!);
  const replacement = JSON.stringify({ ...before, userId: ids.company, sessionId: "b-family", accessToken: "b-access" });
  fetch.mockImplementationOnce(async () => json({ status: 401, code: "AUTHENTICATION_REQUIRED" }, 401));
  fetch.mockImplementationOnce(async () => {
    local.setItem(profile.accountKey, replacement);
    throw new TypeError("Refresh response was lost");
  });
  await expect(api.executeAdminFinance({ action: "reconcile", actorId: actor, key: crypto.randomUUID(), id: ids.partial, body: { confirmed: true, evidenceReference: "mock/evidence" } })).rejects.toBeInstanceOf(WorkspaceClosedError);
  expect(local.getItem(profile.accountKey)).toBe(replacement);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("rejects A1's confirmed command before POST if the same actor signed into A2 without storage delivery", async () => {
  const { api, local, fetch } = await setup();
  const replacement = JSON.stringify({ ...JSON.parse(local.getItem(profile.accountKey)!), sessionId: "new-family", accessToken: "new-access" });
  local.setItem(profile.accountKey, replacement);
  await expect(api.executeAdminFinance({ action: "reconcile", actorId: actor, key: crypto.randomUUID(), id: ids.partial,
    body: { confirmed: true, evidenceReference: "mock/evidence" } })).rejects.toBeInstanceOf(WorkspaceClosedError);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(local.getItem(profile.accountKey)).toBe(replacement);
});

it("uses a rotated token for the same original family before POST", async () => {
  const { api, local, sent } = await setup();
  local.setItem(profile.accountKey, JSON.stringify({ ...JSON.parse(local.getItem(profile.accountKey)!), accessToken: "rotated-access" }));
  await expect(api.executeAdminFinance({ action: "reconcile", actorId: actor, key: crypto.randomUUID(), id: ids.partial,
    body: { confirmed: true, evidenceReference: "mock/evidence" } })).resolves.toHaveProperty("outcome", "PARTIAL_WAITING");
  expect(sent[1].init.headers).toMatchObject({ Authorization: "Bearer rotated-access" });
});

it("observes a same-actor family storage event and allows fresh reads from the replacement family", async () => {
  const events = new EventTarget();
  const { api, local, sent } = await setup(events);
  const replacement = JSON.stringify({ ...JSON.parse(local.getItem(profile.accountKey)!), sessionId: "replacement-family", accessToken: "replacement-access" });
  local.setItem(profile.accountKey, replacement);
  events.dispatchEvent(new StorageEvent("storage", { key: profile.accountKey }));
  expect(api.currentAccountSessionId()).toBe("replacement-family");
  await api.listAdminFinance({ collection: "receipts" });
  expect(sent[1].init.headers).toMatchObject({ Authorization: "Bearer replacement-access" });
  expect(local.getItem(profile.accountKey)).toBe(replacement);
});
