import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { WorkspaceClosedError } from "../errors";
import { TAB_KEY, WEB_SESSION_KEY, createLocalLockManager } from "../webSession";
import { MOCK_SERVER_KEY, MOCK_TENANT_IDS } from "./MockTenantServer";
import { createCompaniesMockApi } from "./mockCompanies";

/*
 * UI-01, the companies build: a session the server has ended dies once in the
 * tab, over the same mock the e2e suite drives (`e2e/companies-session-expiry.spec.ts`)
 * — a company read refused 401, its renewal refused, the re-selection's
 * account rotation refused, and then one `onSessionExpired` with nothing left
 * in storage. The mock has no hook for "the server ended this account's
 * sessions", so the test does what a password reset does to its record: marks
 * every session of the account revoked.
 */

function endEverySessionOnTheServer(local: Storage) {
  const state = JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}") as { sessions?: Array<{ revokedAt?: number }> };
  for (const session of state.sessions ?? []) session.revokedAt ??= Date.now();
  local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
}

describe("a session the companies mock's server ended", () => {
  it("ends once in the tab: the company read is closed, every record goes, and one expiry is announced", async () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    const api = createCompaniesMockApi({ local, session, locks: createLocalLockManager(), events: null, latencyMs: 0, ownershipWaitMs: 25 });
    await expect(api.signIn({ email: "anna@example.com", password: "mock-accepts-anything" })).resolves.toMatchObject({ status: "SIGNED_IN" });
    await api.enterCompany(MOCK_TENANT_IDS.northwind);
    await expect(api.listProjects()).resolves.not.toHaveLength(0);
    const expired = vi.fn();
    api.onSessionExpired(expired);

    endEverySessionOnTheServer(local);
    const reads = await Promise.allSettled([api.listProjects(), api.listProjects()]);

    expect(reads.every((read) => read.status === "rejected" && read.reason instanceof WorkspaceClosedError)).toBe(true);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(api.hasSession()).toBe(false);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(session.getItem(TAB_KEY)).toBeNull();
    expect(api.currentWorkspace()).toBeNull();
  });
});
