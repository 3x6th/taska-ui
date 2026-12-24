import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { billingAccessSnapshot, denyBillingAccess, recheckBillingAccess } from "./billingAccess";
const api = vi.hoisted(() => ({ getTenant: vi.fn(), listTenants: vi.fn() }));
vi.mock("../../api/client", () => ({ taskaApi: api }));
describe("Billing access proof generations", () => {
  it("does not let an old successful proof clear a subsequent OWNER_REQUIRED latch", async () => {
    const client = new QueryClient(); const account = new QueryClient();
    let release!: () => void;
    api.getTenant.mockImplementationOnce(async () => { await new Promise<void>((done) => { release = done; }); return { id: "t", ownerId: "me" }; });
    api.listTenants.mockResolvedValue({ items: [{ id: "t", ownerId: "me" }], nextCursor: null });
    denyBillingAccess(account, "t", "first-request");
    const old = recheckBillingAccess(client, account, "t", "me");
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    denyBillingAccess(account, "t", "second-request");
    release(); await old;
    expect(billingAccessSnapshot(account, "t").blocked).toBe(true);
    expect(billingAccessSnapshot(account, "t").attempted).toBe(false);
    expect(billingAccessSnapshot(account, "t").requestId).toBe("second-request");
    api.getTenant.mockResolvedValue({ id: "t", ownerId: "me" });
    await recheckBillingAccess(client, account, "t", "me");
    expect(billingAccessSnapshot(account, "t").blocked).toBe(false);
    expect(billingAccessSnapshot(account, "t").requestId).toBeNull();
    client.clear(); account.clear();
  });
});
