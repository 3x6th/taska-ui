import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MalformedAnswerError } from "../api/accountCredentials";
import { ADMIN_TOKEN_KEYS, createAdminApi } from "./adminApi";
import { signInRefusal, signInRefusalText } from "./signInText";

/*
 * UI-01 on Taska Admin's classic pair (TAS-590, TAS-591), which is today's
 * client on the console's own keys: an answer that is not a whole pair stores
 * nothing under them — nor under the product's — and a reload finds no
 * session; and a 401 that lands after the pair was renewed costs no second
 * refresh.
 */

const PRODUCT_KEYS = { access: "taska.accessToken", refresh: "taska.refreshToken" } as const;

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const denied = () => answer(401, { code: "UNAUTHENTICATED", message: "Access token expired" });
const me = { id: "user-mark", email: "mark@example.com", displayName: "Mark", status: "ACTIVE", globalRole: "GLOBAL_ADMIN" };
const adminPair = () => ({ access: window.localStorage.getItem(ADMIN_TOKEN_KEYS.access), refresh: window.localStorage.getItem(ADMIN_TOKEN_KEYS.refresh) });
const productPair = () => ({ access: window.localStorage.getItem(PRODUCT_KEYS.access), refresh: window.localStorage.getItem(PRODUCT_KEYS.refresh) });
const isRefresh = (url: string) => url.endsWith("/auth/refresh");
const classic = () => createAdminApi("rest", "/api/v1", false);

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("Taska Admin's classic session refuses an answer that is not a whole pair (TAS-590)", () => {
  for (const [name, body] of [
    ["an empty object", {}],
    ["no refresh token", { accessToken: "a", expiresIn: 3600 }],
    ["an empty access token", { accessToken: "", refreshToken: "r", expiresIn: 3600 }],
  ] as const) {
    it(`a sign-in answered with ${name} stores nothing under either app's keys, and a reload has no session`, async () => {
      vi.stubGlobal("fetch", vi.fn(async () => answer(200, body)));
      const api = classic();

      await expect(api.signIn({ email: "mark@example.com", password: "x" })).rejects.toBeInstanceOf(MalformedAnswerError);

      expect(adminPair()).toEqual({ access: null, refresh: null });
      expect(productPair()).toEqual({ access: null, refresh: null });
      expect(api.hasSession()).toBe(false);
      expect(classic().hasSession()).toBe(false);
    });
  }

  it("a refresh answered without a refresh token ends the console's session once and leaves the product's pair alone", async () => {
    window.localStorage.setItem(ADMIN_TOKEN_KEYS.access, "admin-expired");
    window.localStorage.setItem(ADMIN_TOKEN_KEYS.refresh, "admin-stale");
    window.localStorage.setItem(PRODUCT_KEYS.access, "product-access");
    window.localStorage.setItem(PRODUCT_KEYS.refresh, "product-refresh");
    const fetch = vi.fn(async (url: string) => (isRefresh(url) ? answer(200, { accessToken: "a", expiresIn: 3600 }) : denied()));
    vi.stubGlobal("fetch", fetch);
    const api = classic();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    await expect(api.getCurrentUser()).rejects.toMatchObject({ status: 401 });

    expect(fetch.mock.calls.filter(([url]) => !isRefresh(url))).toHaveLength(1);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(adminPair()).toEqual({ access: null, refresh: null });
    expect(productPair()).toEqual({ access: "product-access", refresh: "product-refresh" });
    expect(classic().hasSession()).toBe(false);
  });

  it("a whole pair signs in under the console's keys and survives a reload", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(200, { accessToken: "admin-access", refreshToken: "admin-refresh", expiresIn: 3600 })));

    await expect(classic().signIn({ email: "mark@example.com", password: "x" })).resolves.toMatchObject({ status: "SIGNED_IN" });

    expect(adminPair()).toEqual({ access: "admin-access", refresh: "admin-refresh" });
    expect(productPair()).toEqual({ access: null, refresh: null });
    expect(classic().hasSession()).toBe(true);
  });

  it("the sign-in card reads the unreadable answer as «Sign-in failed.», never as Taska out of reach", () => {
    const refusal = signInRefusal(new MalformedAnswerError());
    expect(refusal).toEqual({ kind: "refused", message: "Sign-in failed." });
    if (refusal.kind === "locked") throw new Error("not a lock");
    expect(signInRefusalText(refusal)).toBe("Sign-in failed.");
  });
});

describe("Taska Admin's classic session: one refresh per wave of 401s (TAS-591)", () => {
  it("a 401 that lands after the pair was renewed is retried with the renewed token, with no second refresh", async () => {
    window.localStorage.setItem(ADMIN_TOKEN_KEYS.access, "old-access");
    window.localStorage.setItem(ADMIN_TOKEN_KEYS.refresh, "old-refresh");
    let releaseLate!: (response: Response) => void;
    const late = new Promise<Response>((resolve) => {
      releaseLate = resolve;
    });
    const sent: Array<string | undefined> = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (isRefresh(url)) return answer(200, { accessToken: "new-access", refreshToken: "new-refresh", expiresIn: 3600 });
      const bearer = (init?.headers as Record<string, string> | undefined)?.Authorization;
      sent.push(bearer);
      if (sent.length === 1) return late;
      return bearer === "Bearer new-access" ? answer(200, me) : denied();
    });
    vi.stubGlobal("fetch", fetch);
    const api = classic();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    const lateRead = api.getCurrentUser();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await expect(api.getCurrentUser()).resolves.toMatchObject({ email: "mark@example.com" });
    releaseLate(denied());

    await expect(lateRead).resolves.toMatchObject({ email: "mark@example.com" });
    expect(sent).toEqual(["Bearer old-access", "Bearer old-access", "Bearer new-access", "Bearer new-access"]);
    expect(fetch.mock.calls.filter(([url]) => isRefresh(url))).toHaveLength(1);
    expect(adminPair()).toEqual({ access: "new-access", refresh: "new-refresh" });
    expect(expired).not.toHaveBeenCalled();
  });
});
