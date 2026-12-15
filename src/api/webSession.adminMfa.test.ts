import { describe, expect, it, vi } from "vitest";
import { LAST_COMPANY_KEY } from "../lib/lastCompany";
import { MemoryStorage } from "../test/memoryStorage";
import { ACCOUNT_REVISION_KEY, MalformedAnswerError } from "./accountCredentials";
import { AdminMfaUnconfirmedError } from "./adminMfa";
import {
  ACCOUNT_REFRESH_LOCK,
  LEGACY_ACCESS_TOKEN_KEY,
  TAB_KEY,
  WEB_SESSION_KEY,
  WebSessionClient,
  createLocalLockManager,
  type B2bTransport,
  type LockManagerLike,
  type WebSessionProfile,
} from "./webSession";

/*
 * TAS-510: a GLOBAL_ADMIN's emailed code in the session layer (DESIGN.md
 * §4.58 «Ключи», B-1) — the keys of verify and resend, the two 401s that are
 * never an expiry — and Taska Admin's account-only profile (§5.8 R8), which
 * touches nothing of the product's.
 */

const CHALLENGE = {
  challengeId: "8f0e2a4c-1b3d-4e5f-8a7b-9c0d1e2f3a4b",
  purpose: "ADMIN_LOGIN",
  expiresAt: "2026-12-10T10:10:00Z",
  delivery: "EMAIL",
  maskedDestination: "m•••@example.com",
  retryAfterSeconds: 60,
  resendsRemaining: 3,
};
const ADMIN_PROFILE: WebSessionProfile = { accountKey: "taska.admin.webSession", refreshLock: "taska.admin.webSessionRefresh", companies: false };

const refusal = (status: number, code: string, details: Record<string, string> | null = null) =>
  Object.assign(new Error(code), { status, code, requestId: `rid-${code}`, details, reasons: [] });
const lost = () => new TypeError("Failed to fetch");
const session = (tag: string) => ({
  sessionId: "account-session",
  userId: "mark",
  accessToken: `${tag}-access`,
  refreshToken: `${tag}-refresh-0123456789abcdef0123456789`,
  tokenType: "Bearer",
  expiresIn: 900,
  mfaVerified: true,
});

/** Only the routes these tests reach; anything else is a test that went somewhere it should not. */
function transport() {
  const unexpected = (name: string) => () => {
    throw new Error(`unexpected ${name}`);
  };
  const routes = {
    startWebSession: vi.fn(async () => CHALLENGE as unknown),
    verifyAdminMfa: vi.fn(async () => session("g0") as unknown),
    resendAdminMfa: vi.fn(async () => CHALLENGE as unknown),
    refreshWebSession: vi.fn(async () => session("g1") as unknown),
  };
  const fake = new Proxy(routes, {
    get: (target, property: string) => (property in target ? target[property as keyof typeof target] : unexpected(property)),
  });
  return { routes, transport: fake as unknown as B2bTransport };
}

function client(options: { local?: MemoryStorage; tab?: MemoryStorage; profile?: WebSessionProfile; locks?: LockManagerLike } = {}) {
  const { routes, transport: fake } = transport();
  const local = options.local ?? new MemoryStorage();
  const tab = options.tab ?? new MemoryStorage();
  const web = new WebSessionClient({
    transport: fake,
    local,
    session: tab,
    locks: options.locks ?? createLocalLockManager(),
    ownershipWaitMs: 25,
    events: null,
    profile: options.profile,
  });
  return { web, routes, local, tab };
}

const verifyKeys = (routes: ReturnType<typeof transport>["routes"]) => routes.verifyAdminMfa.mock.calls.map((call) => (call as unknown[])[2]);
const resendKeys = (routes: ReturnType<typeof transport>["routes"]) => routes.resendAdminMfa.mock.calls.map((call) => (call as unknown[])[1]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("verify's keys (B-1)", () => {
  it("one key per press with a new code, and a canonical UUID each time", async () => {
    const { web, routes } = client();
    routes.verifyAdminMfa.mockRejectedValueOnce(refusal(401, "INVALID_MFA_CHALLENGE"));
    await web.verifyAdminMfa(CHALLENGE.challengeId, "11111111").catch(() => undefined);
    await web.verifyAdminMfa(CHALLENGE.challengeId, "22222222");
    const [first, second] = verifyKeys(routes);
    expect(first).toMatch(UUID);
    expect(second).toMatch(UUID);
    expect(second).not.toBe(first);
  });

  it("the same code after an answer that never came goes with the same key; an edited code with a new one", async () => {
    for (const unknown of [lost(), refusal(408, "TIMEOUT"), refusal(502, "BAD_GATEWAY"), refusal(503, "MFA_RETRY_LATER")]) {
      const { web, routes } = client();
      routes.verifyAdminMfa.mockRejectedValueOnce(unknown).mockRejectedValueOnce(unknown);
      await web.verifyAdminMfa(CHALLENGE.challengeId, "12345678").catch(() => undefined);
      await web.verifyAdminMfa(CHALLENGE.challengeId, "12345678").catch(() => undefined);
      await web.verifyAdminMfa(CHALLENGE.challengeId, "87654321");
      const [first, again, edited] = verifyKeys(routes);
      expect(again).toBe(first);
      expect(edited).not.toBe(first);
    }
  });

  it("after a definite refusal the same code goes with a new key", async () => {
    const { web, routes } = client();
    routes.verifyAdminMfa.mockRejectedValueOnce(refusal(401, "INVALID_MFA_CHALLENGE"));
    await web.verifyAdminMfa(CHALLENGE.challengeId, "12345678").catch(() => undefined);
    await web.verifyAdminMfa(CHALLENGE.challengeId, "12345678");
    const [first, second] = verifyKeys(routes);
    expect(second).not.toBe(first);
  });

  it("a 401 to the same key after a lost answer is «couldn't confirm» — not a wrong code — with the request id", async () => {
    const { web, routes } = client();
    routes.verifyAdminMfa.mockRejectedValueOnce(lost()).mockRejectedValueOnce(refusal(401, "INVALID_MFA_CHALLENGE"));
    await expect(web.verifyAdminMfa(CHALLENGE.challengeId, "12345678")).rejects.toBeInstanceOf(TypeError);
    const error = await web.verifyAdminMfa(CHALLENGE.challengeId, "12345678").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AdminMfaUnconfirmedError);
    expect((error as AdminMfaUnconfirmedError).requestId).toBe("rid-INVALID_MFA_CHALLENGE");
    // The code never travels in the error.
    expect(JSON.stringify(error)).not.toContain("12345678");
    expect(String(error)).not.toContain("12345678");
  });

  it("since develop 38459ba2 a 401 naming its reason, and the 409 of a lost success, pass as they came (TAS-592, §4.59 R6)", async () => {
    const { web, routes } = client();
    const mismatch = refusal(401, "INVALID_MFA_CHALLENGE", { code: "INVALID_MFA_CHALLENGE", reason: "CODE_MISMATCH", attemptsRemaining: "3" });
    routes.verifyAdminMfa.mockRejectedValueOnce(lost()).mockRejectedValueOnce(mismatch);
    await expect(web.verifyAdminMfa(CHALLENGE.challengeId, "12345678")).rejects.toBeInstanceOf(TypeError);
    await expect(web.verifyAdminMfa(CHALLENGE.challengeId, "12345678")).rejects.toBe(mismatch);
    const verified = refusal(409, "MFA_ALREADY_VERIFIED", { code: "MFA_ALREADY_VERIFIED" });
    routes.verifyAdminMfa.mockRejectedValueOnce(lost()).mockRejectedValueOnce(verified);
    await expect(web.verifyAdminMfa(CHALLENGE.challengeId, "87654321")).rejects.toBeInstanceOf(TypeError);
    await expect(web.verifyAdminMfa(CHALLENGE.challengeId, "87654321")).rejects.toBe(verified);
    expect(web.hasSession()).toBe(false);
  });

  it("a new sign-in forgets a lost verify's key", async () => {
    const { web, routes } = client();
    routes.verifyAdminMfa.mockRejectedValueOnce(lost());
    await web.verifyAdminMfa(CHALLENGE.challengeId, "12345678").catch(() => undefined);
    await web.signIn({ email: "mark@example.com", password: "x" });
    await web.verifyAdminMfa(CHALLENGE.challengeId, "12345678");
    const [first, second] = verifyKeys(routes);
    expect(second).not.toBe(first);
  });

  it("an answer it cannot read opens nothing", async () => {
    const { web, routes, local } = client();
    routes.verifyAdminMfa.mockResolvedValueOnce({ ...session("g0"), accessToken: undefined });
    await expect(web.verifyAdminMfa(CHALLENGE.challengeId, "12345678")).rejects.toBeInstanceOf(MalformedAnswerError);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(web.hasSession()).toBe(false);
  });
});

describe("resend's keys (B-1)", () => {
  it("one key per press; a lost answer — 503 MFA_RETRY_LATER included — is pressed again with the same key", async () => {
    const { web, routes } = client();
    routes.resendAdminMfa.mockRejectedValueOnce(refusal(503, "MFA_RETRY_LATER"));
    await web.resendAdminMfa(CHALLENGE.challengeId).catch(() => undefined);
    await web.resendAdminMfa(CHALLENGE.challengeId);
    await web.resendAdminMfa(CHALLENGE.challengeId);
    const [first, again, next] = resendKeys(routes);
    expect(first).toMatch(UUID);
    expect(again).toBe(first);
    expect(next).not.toBe(first);
  });

  it("a definite refusal forgets the key", async () => {
    const { web, routes } = client();
    routes.resendAdminMfa.mockRejectedValueOnce(refusal(429, "MFA_RETRY_LATER"));
    await web.resendAdminMfa(CHALLENGE.challengeId).catch(() => undefined);
    await web.resendAdminMfa(CHALLENGE.challengeId);
    const [first, second] = resendKeys(routes);
    expect(second).not.toBe(first);
  });

  it("an answer naming another challenge is one this build cannot read", async () => {
    const { web, routes } = client();
    routes.resendAdminMfa.mockResolvedValueOnce({ ...CHALLENGE, challengeId: "another" });
    await expect(web.resendAdminMfa(CHALLENGE.challengeId)).rejects.toBeInstanceOf(MalformedAnswerError);
  });
});

describe("the three routes' 401s are their own", () => {
  it("never renew a session nor end one", async () => {
    const local = new MemoryStorage();
    const { web, routes } = client({ local });
    await web.verifyAdminMfa(CHALLENGE.challengeId, "12345678");
    const expired = vi.fn();
    web.onSessionExpired(expired);
    routes.verifyAdminMfa.mockRejectedValue(refusal(401, "INVALID_MFA_CHALLENGE"));
    routes.resendAdminMfa.mockRejectedValue(refusal(401, "INVALID_MFA_CHALLENGE"));
    routes.startWebSession.mockRejectedValue(refusal(401, "INVALID_MFA_CHALLENGE"));
    await web.verifyAdminMfa(CHALLENGE.challengeId, "12345678").catch(() => undefined);
    await web.resendAdminMfa(CHALLENGE.challengeId).catch(() => undefined);
    await web.signIn({ email: "mark@example.com", password: "x" }).catch(() => undefined);
    expect(routes.refreshWebSession).not.toHaveBeenCalled();
    expect(expired).not.toHaveBeenCalled();
  });
});

describe("Taska Admin's profile (§5.8 R8)", () => {
  it("keeps its record under its own key and touches none of the product's", async () => {
    const local = new MemoryStorage();
    const tab = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, "product-account");
    local.setItem(LAST_COMPANY_KEY, "product-company");
    local.setItem(LEGACY_ACCESS_TOKEN_KEY, "product-access");
    tab.setItem(TAB_KEY, "product-tab");
    const { web } = client({ local, tab, profile: ADMIN_PROFILE });

    await expect(web.signIn({ email: "mark@example.com", password: "x" })).resolves.toEqual({ status: "ADMIN_MFA_REQUIRED", challenge: CHALLENGE });
    await expect(web.verifyAdminMfa(CHALLENGE.challengeId, "12345678")).resolves.toEqual({ status: "SIGNED_IN", userId: "mark" });
    expect(web.hasSession()).toBe(true);
    expect(JSON.parse(local.getItem(ADMIN_PROFILE.accountKey) ?? "null")).toMatchObject({ userId: "mark", accessToken: "g0-access" });
    expect(local.getItem(WEB_SESSION_KEY)).toBe("product-account");
    expect(local.getItem(LAST_COMPANY_KEY)).toBe("product-company");
    expect(local.getItem(LEGACY_ACCESS_TOKEN_KEY)).toBe("product-access");
    expect(local.getItem(ACCOUNT_REVISION_KEY)).toBeNull();
    expect(web.lastCompanyHint()).toBeNull();

    await web.signOut();
    expect(local.getItem(ADMIN_PROFILE.accountKey)).toBeNull();
    expect(local.getItem(WEB_SESSION_KEY)).toBe("product-account");
    expect(local.getItem(LAST_COMPANY_KEY)).toBe("product-company");
    expect(local.getItem(LEGACY_ACCESS_TOKEN_KEY)).toBe("product-access");
    expect(tab.getItem(TAB_KEY)).toBe("product-tab");
  });

  it("rotates its family under its own lock, never the product's", async () => {
    const inner = createLocalLockManager();
    const taken: string[] = [];
    const locks: LockManagerLike = {
      request: (name, options, callback) => {
        taken.push(name);
        return inner.request(name, options, callback);
      },
    };
    const { web, routes } = client({ profile: ADMIN_PROFILE, locks });
    await web.signIn({ email: "mark@example.com", password: "x" });
    await web.verifyAdminMfa(CHALLENGE.challengeId, "12345678");
    const refusedOnStale = async (bearer: string | null) => {
      if (bearer === "g0-access") throw refusal(401, "AUTHENTICATION_REQUIRED");
      return bearer;
    };

    await expect(web.call("session", refusedOnStale)).resolves.toBe("g1-access");
    expect(routes.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(taken).toContain(ADMIN_PROFILE.refreshLock);
    expect(taken).not.toContain(ACCOUNT_REFRESH_LOCK);
  });

  it("does not take the product's account record for its own", () => {
    const local = new MemoryStorage();
    local.setItem(
      WEB_SESSION_KEY,
      JSON.stringify({ v: 1, userId: "anna", sessionId: "s", accessToken: "a", refreshToken: "r-0123456789abcdef0123456789" }),
    );
    const { web } = client({ local, profile: ADMIN_PROFILE });
    expect(web.hasSession()).toBe(false);
  });
});
