import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOCK_MAILBOX_KEY, type MockMailboxEntry } from "../api/mock/MockTenantServer";
import { WEB_SESSION_KEY } from "../api/webSession";
import { ADMIN_MOCK_SESSION_KEY, ADMIN_TOKEN_KEYS, ADMIN_WEB_SESSION, createAdminApi } from "./adminApi";

/**
 * Taska Admin's session lives under its own keys (TAS-526), in both builds, so
 * the product signing in or out on the same origin — and the companies build
 * deleting the legacy pair at sign-in (B8) — leaves it alone, and the other way
 * round.
 */
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("createAdminApi", () => {
  it("keeps the REST session in the admin's token pair, on today's client and never the companies one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ accessToken: "a", refreshToken: "r", expiresIn: 3600 }), { status: 200, headers: { "Content-Type": "application/json" } })),
    );
    window.localStorage.setItem("taska.accessToken", "product-access");
    const api = createAdminApi("rest", "/api/v1");
    expect(api.getTenancy().companies).toBe(false);
    expect(api.hasSession()).toBe(false);

    await api.login({ email: "mark@example.com", password: "x" });
    expect(window.localStorage.getItem(ADMIN_TOKEN_KEYS.access)).toBe("a");
    expect(window.localStorage.getItem(ADMIN_TOKEN_KEYS.refresh)).toBe("r");
    expect(window.localStorage.getItem("taska.accessToken")).toBe("product-access");
    expect(window.localStorage.getItem("taska.refreshToken")).toBeNull();

    await api.logout();
    expect(window.localStorage.getItem(ADMIN_TOKEN_KEYS.access)).toBeNull();
    expect(window.localStorage.getItem("taska.accessToken")).toBe("product-access");
  });

  it("keeps the mock session under the admin's key", async () => {
    window.localStorage.setItem("taska.mockSession", "product-session");
    const api = createAdminApi("mock");
    expect(api.hasSession()).toBe(false);

    await api.login({ email: "mark@example.com", password: "x" });
    expect(window.localStorage.getItem(ADMIN_MOCK_SESSION_KEY)).not.toBeNull();
    expect(window.localStorage.getItem("taska.mockSession")).toBe("product-session");
    expect(createAdminApi("mock").hasSession()).toBe(true);
  });

  it("is classic when the build says nothing — the define is the console build's own (TAS-510)", () => {
    expect(import.meta.env.TASKA_ADMIN_WEB_SESSION).toBeUndefined();
    expect(createAdminApi("rest", "/api/v1").getTenancy()).toEqual({ companies: false, providerSignIn: true, accessTokenCreate: true, adminConsole: true });
  });

  it("off a web session, signs in on today's classic route, with no Idempotency-Key (TAS-510)", async () => {
    const fetch = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify({ accessToken: "a", refreshToken: "r", expiresIn: 3600 }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetch);
    const api = createAdminApi("rest", "/api/v1", false);
    await expect(api.signIn({ email: "mark@example.com", password: "x" })).resolves.toMatchObject({ status: "SIGNED_IN" });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/v1/auth/login");
    expect(init?.method).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.has("Idempotency-Key")).toBe(false);
    expect(window.localStorage.getItem(ADMIN_TOKEN_KEYS.access)).toBe("a");
    expect(window.localStorage.getItem(ADMIN_WEB_SESSION.accountKey)).toBeNull();
  });

  it("on a web session, signs in on the web-session route under the admin's record, never the product's (TAS-510)", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ sessionId: "s", userId: "u", accessToken: "a", refreshToken: "r-0123456789abcdef0123456789", tokenType: "Bearer", expiresIn: 900, mfaVerified: false }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetch);
    window.localStorage.setItem(WEB_SESSION_KEY, "product-account");
    const api = createAdminApi("rest", "/api/v1", true);
    expect(api.getTenancy()).toEqual({ companies: false, providerSignIn: false, accessTokenCreate: false, adminConsole: true });
    await expect(api.signIn({ email: "anna@example.com", password: "x" })).resolves.toEqual({ status: "SIGNED_IN", userId: "u" });
    expect((fetch.mock.calls[0] as unknown[])[0]).toBe("/api/v1/auth/web-sessions");
    expect(window.localStorage.getItem(ADMIN_WEB_SESSION.accountKey)).not.toBeNull();
    expect(window.localStorage.getItem(WEB_SESSION_KEY)).toBe("product-account");
    expect(window.localStorage.getItem(ADMIN_TOKEN_KEYS.access)).toBeNull();
  });

  it("on a web session, the mock asks Mark for his emailed code (TAS-510)", async () => {
    const api = createAdminApi("mock", undefined, true);
    const answer = await api.signIn({ email: "mark@example.com", password: "x" });
    expect(answer.status).toBe("ADMIN_MFA_REQUIRED");
    if (answer.status !== "ADMIN_MFA_REQUIRED") return;
    const mail = (JSON.parse(window.localStorage.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[]).at(-1);
    await expect(api.verifyAdminMfa(answer.challenge.challengeId, mail?.code ?? "")).resolves.toMatchObject({ status: "SIGNED_IN" });
    expect(window.localStorage.getItem(ADMIN_WEB_SESSION.accountKey)).not.toBeNull();
    expect(window.localStorage.getItem(ADMIN_MOCK_SESSION_KEY)).toBeNull();
    await expect(api.getCurrentUser()).resolves.toMatchObject({ email: "mark@example.com" });
  });
});


it("applies a one-shot profile refusal only after admitting the account session", async () => {
  const api = createAdminApi("mock", "/api/v1", true);
  window.localStorage.setItem("taska.mockTenantHooks", JSON.stringify({
    refuseNext: { getCurrentUser: { status: 503, code: "SERVICE_UNAVAILABLE" } },
  }));
  await expect(api.getCurrentUser()).rejects.toMatchObject({ status: 401 });
  expect(JSON.parse(window.localStorage.getItem("taska.mockTenantHooks")!).refuseNext.getCurrentUser.code).toBe("SERVICE_UNAVAILABLE");
  await api.signIn({ email: "anna@example.com", password: "mock-accepts-anything" });
  await expect(api.getCurrentUser()).rejects.toMatchObject({ status: 503, code: "SERVICE_UNAVAILABLE" });
  await expect(api.getCurrentUser()).resolves.toMatchObject({ email: "anna@example.com" });
});
