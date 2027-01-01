import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { automaticCheckDue, billingAccessSnapshot, confirmBillingAccess, denyBillingAccess, recheckBillingAccess } from "./billingAccess";
const api = vi.hoisted(() => ({ getTenant: vi.fn(), listTenants: vi.fn() }));
vi.mock("../../api/client", () => ({ taskaApi: api }));
describe("Billing access proof generations", () => {
  it("does not let an old successful proof clear a subsequent OWNER_REQUIRED latch", async () => {
    const client = new QueryClient(); const account = new QueryClient();
    let release!: () => void;
    api.getTenant.mockImplementationOnce(async () => { await new Promise<void>((done) => { release = done; }); return { id: "t", ownerId: "me" }; });
    api.listTenants.mockResolvedValue({ items: [{ id: "t", ownerId: "me" }], nextCursor: null });
    denyBillingAccess(account, "t", "profile", "first-request");
    const old = recheckBillingAccess(client, account, "t", "me");
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    denyBillingAccess(account, "t", "profile", "second-request");
    release(); await old;
    expect(billingAccessSnapshot(account, "t").blocked).toBe(true);
    expect(automaticCheckDue(billingAccessSnapshot(account, "t"), client)).toBe(true);
    expect(billingAccessSnapshot(account, "t").requestId).toBe("second-request");
    api.getTenant.mockResolvedValue({ id: "t", ownerId: "me" });
    await recheckBillingAccess(client, account, "t", "me");
    expect(billingAccessSnapshot(account, "t").blocked).toBe(false);
    expect(billingAccessSnapshot(account, "t").requestId).toBeNull();
    client.clear(); account.clear();
  });

  it("checkout and invoice share the recheck budget; unrelated invoice answers cannot replenish it", async () => {
    const client = new QueryClient(); const account = new QueryClient();
    api.getTenant.mockResolvedValue({ id: "t", ownerId: "me" });
    api.listTenants.mockResolvedValue({ items: [{ id: "t", ownerId: "me" }], nextCursor: null });
    denyBillingAccess(account, "t", "checkout:co", "checkout-refusal");
    await recheckBillingAccess(client, account, "t", "me");
    // The successful parallel invoice never confirms the checkout that refused.
    confirmBillingAccess(account, "t", "invoice:inv");
    denyBillingAccess(account, "t", "invoice:inv", "invoice-refusal");
    expect(automaticCheckDue(billingAccessSnapshot(account, "t"), client)).toBe(false);
    await recheckBillingAccess(client, account, "t", "me");
    confirmBillingAccess(account, "t", "invoice:inv");
    denyBillingAccess(account, "t", "checkout:co", "still-refused");
    expect(automaticCheckDue(billingAccessSnapshot(account, "t"), client)).toBe(false);
    await recheckBillingAccess(client, account, "t", "me");
    confirmBillingAccess(account, "t", "checkout:co");
    denyBillingAccess(account, "t", "checkout:co", "new-situation");
    expect(automaticCheckDue(billingAccessSnapshot(account, "t"), client)).toBe(true);
    expect(billingAccessSnapshot(account, "other").blocked).toBe(false);
    expect(billingAccessSnapshot(new QueryClient(), "t").blocked).toBe(false);
    client.clear(); account.clear();
  });

  const names = (tenantOwner: string | null, listedOwner: string | null) => {
    api.getTenant.mockResolvedValue({ id: "t", ownerId: tenantOwner });
    api.listTenants.mockResolvedValue({ items: listedOwner === null ? [] : [{ id: "t", ownerId: listedOwner }], nextCursor: null });
  };
  const due = (account: QueryClient, client: QueryClient, companyId = "t") => automaticCheckDue(billingAccessSnapshot(account, companyId), client);

  it("one automatic recheck: the next refusal has none, until every refused read has answered for real", async () => {
    const client = new QueryClient(); const account = new QueryClient();
    names("me", "me");
    denyBillingAccess(account, "t", "profile", null);
    denyBillingAccess(account, "t", "refunds", null);
    expect(due(account, client)).toBe(true);
    // An answer from before the refusal, arriving while hidden, proves nothing.
    confirmBillingAccess(account, "t", "profile");
    await recheckBillingAccess(client, account, "t", "me");
    expect(billingAccessSnapshot(account, "t").blocked).toBe(false);
    confirmBillingAccess(account, "t", "profile");
    denyBillingAccess(account, "t", "refunds", null);
    expect(due(account, client)).toBe(false);
    // «Check access» is one attempt, not a new automatic one.
    await recheckBillingAccess(client, account, "t", "me");
    denyBillingAccess(account, "t", "refunds", null);
    expect(due(account, client)).toBe(false);
    await recheckBillingAccess(client, account, "t", "me");
    confirmBillingAccess(account, "t", "refunds");
    denyBillingAccess(account, "t", "refunds", null);
    expect(due(account, client)).toBe(true);
  });

  it("another company and a new session of the same one each have an automatic recheck of their own", async () => {
    const client = new QueryClient(); const account = new QueryClient();
    names("me", "me");
    denyBillingAccess(account, "t", "profile", null);
    await recheckBillingAccess(client, account, "t", "me");
    denyBillingAccess(account, "t", "profile", null);
    denyBillingAccess(account, "other", "profile", null);
    expect(due(account, client)).toBe(false);
    expect(due(account, client, "other")).toBe(true);
    expect(due(account, new QueryClient())).toBe(true);
    expect(billingAccessSnapshot(account, "t").blocked).toBe(true);
  });

  for (const [label, tenantOwner, listedOwner, blocked] of [
    ["both name the same other person: settled", "priya", "priya", false],
    ["the company names another person, the list still the reader", "priya", "me", true],
    ["the list names another person, the company still the reader", "me", "priya", true],
    ["they name two different people", "priya", "sam", true],
    ["the company is not in the list", "priya", null, true],
    ["neither names an owner", null, null, true],
  ] as const) it(`the latch after ${label}`, async () => {
    const client = new QueryClient(); const account = new QueryClient();
    names(tenantOwner, listedOwner);
    denyBillingAccess(account, "t", "profile", "rid");
    await recheckBillingAccess(client, account, "t", "me");
    expect(billingAccessSnapshot(account, "t")).toMatchObject({ blocked, checking: false, requestId: blocked ? "rid" : null });
  });
});
