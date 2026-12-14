import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RestTaskaApi } from "./RestTaskaApi";
import { MalformedAnswerError } from "../accountCredentials";

/*
 * UI-01 on today's classic session pair (TAS-590, TAS-591): a 200 that is not
 * a whole pair opens no session and leaves nothing a reload could read as one;
 * and one wave of 401s costs one refresh, however late its last refusal lands.
 */

const KEYS = { access: "taska.accessToken", refresh: "taska.refreshToken" } as const;

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const denied = () => answer(401, { code: "UNAUTHENTICATED", message: "Access token expired" });
const me = { id: "user-1", email: "anna@example.com", displayName: "Anna", status: "ACTIVE" };
const pair = (name: string) => ({ accessToken: `${name}-access`, refreshToken: `${name}-refresh`, expiresIn: 3600 });

/** A response the test hands over when it chooses to. */
const pending = () => {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve: (response: Response) => resolve(response) };
};

const stored = () => ({ access: window.localStorage.getItem(KEYS.access), refresh: window.localStorage.getItem(KEYS.refresh) });
/** Every value in storage, so a partial pair written under any key would show. */
const everyStoredValue = () =>
  Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.getItem(window.localStorage.key(index) ?? ""));
const authorization = (init?: RequestInit) => (init?.headers as Record<string, string> | undefined)?.Authorization;
const isRefresh = (url: string) => url.endsWith("/auth/refresh");
const refreshCalls = (fetch: { mock: { calls: unknown[][] } }) => fetch.mock.calls.filter(([url]) => isRefresh(url as string));
/** Lets every queued continuation run, so a 401 that has arrived has been acted on. */
const settle = () => new Promise((done) => setTimeout(done, 0));

/** 200 bodies that are not a whole pair: Vlad's five (TAS-590), then the shapes beside them. */
const MALFORMED: ReadonlyArray<{ name: string; body: () => Response }> = [
  { name: "an empty object", body: () => answer(200, {}) },
  { name: "no access token", body: () => answer(200, { refreshToken: "r", expiresIn: 3600 }) },
  { name: "no refresh token", body: () => answer(200, { accessToken: "a", expiresIn: 3600 }) },
  { name: "an empty access token", body: () => answer(200, { accessToken: "", refreshToken: "r", expiresIn: 3600 }) },
  { name: "an empty refresh token", body: () => answer(200, { accessToken: "a", refreshToken: "", expiresIn: 3600 }) },
  { name: "a token that is not a string", body: () => answer(200, { accessToken: 42, refreshToken: "r", expiresIn: 3600 }) },
  { name: "a null body", body: () => answer(200, null) },
  { name: "no body at all", body: () => new Response("", { status: 200 }) },
];

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("classic sign-in and refresh refuse an answer that is not a whole pair (TAS-590)", () => {
  for (const malformed of MALFORMED) {
    it(`login: a 200 with ${malformed.name} opens no session and stores nothing`, async () => {
      vi.stubGlobal("fetch", vi.fn(async () => malformed.body()));
      const api = new RestTaskaApi();

      await expect(api.login({ email: "anna@example.com", password: "correct" })).rejects.toBeInstanceOf(MalformedAnswerError);

      expect(stored()).toEqual({ access: null, refresh: null });
      expect(everyStoredValue()).not.toContain("undefined");
      expect(api.hasSession()).toBe(false);
      // A reload reads what the tab left behind — nothing.
      expect(new RestTaskaApi().hasSession()).toBe(false);
    });

    it(`refresh: a 200 with ${malformed.name} ends the session once and stores nothing`, async () => {
      window.localStorage.setItem(KEYS.access, "expired-access");
      window.localStorage.setItem(KEYS.refresh, "stale-refresh");
      const fetch = vi.fn(async (url: string) => (isRefresh(url) ? malformed.body() : denied()));
      vi.stubGlobal("fetch", fetch);
      const api = new RestTaskaApi();
      const expired = vi.fn();
      api.onSessionExpired(expired);
      const writes = vi.spyOn(Storage.prototype, "setItem");

      // The request that saw the 401 rejects with its own refusal, not the refresh's.
      await expect(api.getCurrentUser()).rejects.toMatchObject({ status: 401 });

      // Not for a moment: no write of the half pair, and no retry sent on it.
      expect(writes).not.toHaveBeenCalled();
      expect(fetch.mock.calls.filter(([url]) => !isRefresh(url))).toHaveLength(1);
      expect(refreshCalls(fetch)).toHaveLength(1);
      expect(expired).toHaveBeenCalledTimes(1);
      expect(stored()).toEqual({ access: null, refresh: null });
      expect(everyStoredValue()).not.toContain("undefined");
      expect(api.hasSession()).toBe(false);
      expect(new RestTaskaApi().hasSession()).toBe(false);
    });
  }

  it("signIn rejects rather than answering SIGNED_IN, and the sign-in form reads it as «Sign-in failed.»", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(200, { accessToken: "a" })));
    const api = new RestTaskaApi();

    const refusal = await api.signIn({ email: "anna@example.com", password: "correct" }).then(
      () => null,
      (error: unknown) => error,
    );

    expect(refusal).toBeInstanceOf(MalformedAnswerError);
    // `LoginFailure` prints the message when there is one, «Sign-in failed.» when not.
    expect((refusal as Error).message).toBe("");
    expect(api.hasSession()).toBe(false);
  });

  it("leaves the pair it found as it found it when the sign-in answer is not a whole pair", async () => {
    window.localStorage.setItem(KEYS.access, "earlier-access");
    window.localStorage.setItem(KEYS.refresh, "earlier-refresh");
    vi.stubGlobal("fetch", vi.fn(async () => answer(200, { refreshToken: "r" })));
    const api = new RestTaskaApi();

    await expect(api.login({ email: "anna@example.com", password: "correct" })).rejects.toBeInstanceOf(MalformedAnswerError);

    expect(stored()).toEqual({ access: "earlier-access", refresh: "earlier-refresh" });
  });

  it("refuses a malformed answer to a direct refresh without touching the stored pair", async () => {
    window.localStorage.setItem(KEYS.access, "current-access");
    window.localStorage.setItem(KEYS.refresh, "current-refresh");
    vi.stubGlobal("fetch", vi.fn(async () => answer(200, { accessToken: "a", refreshToken: "" })));
    const api = new RestTaskaApi();

    await expect(api.refresh("current-refresh")).rejects.toBeInstanceOf(MalformedAnswerError);

    expect(stored()).toEqual({ access: "current-access", refresh: "current-refresh" });
  });

  it("signs in with a whole pair, stores both tokens and keeps the session across a reload", async () => {
    const fetch = vi.fn(async (url: string, _init?: RequestInit) => (url.endsWith("/auth/login") ? answer(200, pair("first")) : answer(200, me)));
    vi.stubGlobal("fetch", fetch);
    const api = new RestTaskaApi();

    await expect(api.signIn({ email: "anna@example.com", password: "correct" })).resolves.toEqual({ status: "SIGNED_IN", userId: null });

    expect(stored()).toEqual({ access: "first-access", refresh: "first-refresh" });
    const reloaded = new RestTaskaApi();
    expect(reloaded.hasSession()).toBe(true);
    await expect(reloaded.getCurrentUser()).resolves.toMatchObject({ email: "anna@example.com" });
    expect(authorization(fetch.mock.calls[1][1])).toBe("Bearer first-access");
  });

  it("replaces the pair with a whole refreshed one and retries the refused request once with it", async () => {
    window.localStorage.setItem(KEYS.access, "expired-access");
    window.localStorage.setItem(KEYS.refresh, "stale-refresh");
    const sent: Array<string | undefined> = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (isRefresh(url)) return answer(200, pair("fresh"));
      sent.push(authorization(init));
      return authorization(init) === "Bearer fresh-access" ? answer(200, me) : denied();
    });
    vi.stubGlobal("fetch", fetch);
    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    await expect(api.getCurrentUser()).resolves.toMatchObject({ email: "anna@example.com" });

    expect(sent).toEqual(["Bearer expired-access", "Bearer fresh-access"]);
    expect(refreshCalls(fetch)).toHaveLength(1);
    expect(stored()).toEqual({ access: "fresh-access", refresh: "fresh-refresh" });
    expect(new RestTaskaApi().hasSession()).toBe(true);
    expect(expired).not.toHaveBeenCalled();
  });
});

describe("one refresh per wave of 401s, however late a refusal lands (TAS-591)", () => {
  beforeEach(() => {
    window.localStorage.setItem(KEYS.access, "old-access");
    window.localStorage.setItem(KEYS.refresh, "old-refresh");
  });

  /**
   * Two reads that go out with the old access token and come back when the
   * test says; the refresh likewise. Every request after those two answers by
   * its bearer — `answers` decides, in order of arrival.
   */
  const harness = (answers: (bearer: string | undefined, call: number) => Response = (bearer) => (bearer === "Bearer old-access" ? denied() : answer(200, me))) => {
    const a = pending();
    const b = pending();
    const refresh = pending();
    const sent: Array<string | undefined> = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/auth/login")) return answer(200, pair("other"));
      if (isRefresh(url)) return refresh.promise;
      sent.push(authorization(init));
      if (sent.length === 1) return a.promise;
      if (sent.length === 2) return b.promise;
      return answers(authorization(init), sent.length);
    });
    vi.stubGlobal("fetch", fetch);
    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);
    const requestA = api.getCurrentUser();
    const requestB = api.getCurrentUser();
    return { api, fetch, sent, expired, a, b, refresh, requestA, requestB };
  };

  it("(a) refreshes once for two 401s that arrive together, and retries both with the new access token", async () => {
    const { fetch, sent, expired, a, b, refresh, requestA, requestB } = harness();
    await vi.waitFor(() => expect(sent).toHaveLength(2));

    a.resolve(denied());
    await vi.waitFor(() => expect(refreshCalls(fetch)).toHaveLength(1));
    b.resolve(denied());
    await settle();
    // B's refusal has joined the refresh in flight.
    expect(refreshCalls(fetch)).toHaveLength(1);
    refresh.resolve(answer(200, pair("new")));

    await expect(requestA).resolves.toMatchObject({ email: "anna@example.com" });
    await expect(requestB).resolves.toMatchObject({ email: "anna@example.com" });
    expect(refreshCalls(fetch)).toHaveLength(1);
    expect(sent).toEqual(["Bearer old-access", "Bearer old-access", "Bearer new-access", "Bearer new-access"]);
    expect(stored()).toEqual({ access: "new-access", refresh: "new-refresh" });
    expect(expired).not.toHaveBeenCalled();
  });

  it("(b) retries a 401 delivered after the refresh finished with the renewed access token, and does not refresh again", async () => {
    const { fetch, sent, expired, a, b, refresh, requestA, requestB } = harness();
    await vi.waitFor(() => expect(sent).toHaveLength(2));

    a.resolve(denied());
    await vi.waitFor(() => expect(refreshCalls(fetch)).toHaveLength(1));
    refresh.resolve(answer(200, pair("new")));
    await expect(requestA).resolves.toMatchObject({ email: "anna@example.com" });

    // Only now does B's refusal of the old access token land.
    b.resolve(denied());

    await expect(requestB).resolves.toMatchObject({ email: "anna@example.com" });
    expect(refreshCalls(fetch)).toHaveLength(1);
    expect(sent).toEqual(["Bearer old-access", "Bearer old-access", "Bearer new-access", "Bearer new-access"]);
    expect(stored()).toEqual({ access: "new-access", refresh: "new-refresh" });
    expect(expired).not.toHaveBeenCalled();
  });

  it("(b) counts a renewal that handed back the same access token as a renewal, not as no change", async () => {
    window.localStorage.setItem(KEYS.access, "same-access");
    // The two held reads are refused; both retries are accepted.
    const { fetch, sent, a, b, refresh, requestA, requestB } = harness(() => answer(200, me));
    await vi.waitFor(() => expect(sent).toHaveLength(2));

    a.resolve(denied());
    await vi.waitFor(() => expect(refreshCalls(fetch)).toHaveLength(1));
    refresh.resolve(answer(200, { accessToken: "same-access", refreshToken: "next-refresh", expiresIn: 3600 }));
    await expect(requestA).resolves.toMatchObject({ email: "anna@example.com" });
    b.resolve(denied());

    await expect(requestB).resolves.toMatchObject({ email: "anna@example.com" });
    expect(refreshCalls(fetch)).toHaveLength(1);
    expect(sent).toEqual(["Bearer same-access", "Bearer same-access", "Bearer same-access", "Bearer same-access"]);
  });

  it("(c) ends the session once, with no second refresh, when the late request's retry is refused too", async () => {
    // A's retry is accepted; B's retry, with the same renewed token, is refused.
    const { fetch, sent, expired, a, b, refresh, requestA, requestB } = harness((_bearer, call) => (call === 3 ? answer(200, me) : denied()));
    await vi.waitFor(() => expect(sent).toHaveLength(2));

    a.resolve(denied());
    await vi.waitFor(() => expect(refreshCalls(fetch)).toHaveLength(1));
    refresh.resolve(answer(200, pair("new")));
    await expect(requestA).resolves.toMatchObject({ email: "anna@example.com" });
    b.resolve(denied());

    await expect(requestB).rejects.toMatchObject({ status: 401 });
    expect(refreshCalls(fetch)).toHaveLength(1);
    expect(sent).toEqual(["Bearer old-access", "Bearer old-access", "Bearer new-access", "Bearer new-access"]);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(stored()).toEqual({ access: null, refresh: null });
    expect(new RestTaskaApi().hasSession()).toBe(false);
  });

  it("(d) after a sign-out, a late 401 from the renewed session is neither retried nor refreshed nor reported", async () => {
    const { api, fetch, sent, expired, a, b, refresh, requestA, requestB } = harness();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    a.resolve(denied());
    await vi.waitFor(() => expect(refreshCalls(fetch)).toHaveLength(1));
    refresh.resolve(answer(200, pair("new")));
    await expect(requestA).resolves.toMatchObject({ email: "anna@example.com" });

    await api.logout();
    b.resolve(denied());

    await expect(requestB).rejects.toMatchObject({ status: 401 });
    expect(sent).toEqual(["Bearer old-access", "Bearer old-access", "Bearer new-access"]);
    expect(refreshCalls(fetch)).toHaveLength(1);
    expect(expired).not.toHaveBeenCalled();
    expect(stored()).toEqual({ access: null, refresh: null });
  });

  it("(e) after another account signs in, a late 401 from the renewed session leaves the new pair untouched", async () => {
    const { api, fetch, sent, expired, a, b, refresh, requestA, requestB } = harness();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    a.resolve(denied());
    await vi.waitFor(() => expect(refreshCalls(fetch)).toHaveLength(1));
    refresh.resolve(answer(200, pair("new")));
    await expect(requestA).resolves.toMatchObject({ email: "anna@example.com" });

    await api.logout();
    await api.login({ email: "boris@example.com", password: "correct" });
    b.resolve(denied());

    await expect(requestB).rejects.toMatchObject({ status: 401 });
    // Nothing went out on the other account's behalf.
    expect(sent).toEqual(["Bearer old-access", "Bearer old-access", "Bearer new-access"]);
    expect(refreshCalls(fetch)).toHaveLength(1);
    expect(expired).not.toHaveBeenCalled();
    expect(stored()).toEqual({ access: "other-access", refresh: "other-refresh" });
    expect(api.hasSession()).toBe(true);
  });

  /**
   * Two waves back to back: the pair renewed once, and that renewed pair
   * refused in its turn. Every request is answered in order of arrival:
   * `script[n]` answers the n-th read (`"hold"` keeps it until released).
   */
  const twoWaves = (script: ReadonlyArray<"deny" | "ok" | "hold">) => {
    const held = pending();
    const secondRefresh = pending();
    const sent: Array<string | undefined> = [];
    let refreshes = 0;
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (isRefresh(url)) {
        refreshes += 1;
        return refreshes === 1 ? answer(200, pair("r1")) : secondRefresh.promise;
      }
      sent.push(authorization(init));
      const step = script[sent.length - 1] ?? "ok";
      if (step === "hold") return held.promise;
      return step === "deny" ? denied() : answer(200, me);
    });
    vi.stubGlobal("fetch", fetch);
    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);
    return { api, fetch, sent, expired, held, secondRefresh };
  };

  it("(f) a late 401 that lands while the renewed pair is itself being renewed waits for that refresh, rather than retrying a refused pair", async () => {
    // 1 B, held; 2 A, refused; 3 A's retry; 4 C on the renewed pair, refused; then the retries.
    const { api, fetch, sent, expired, held, secondRefresh } = twoWaves(["hold", "deny", "ok", "deny", "ok", "ok"]);
    const requestB = api.getCurrentUser();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await expect(api.getCurrentUser()).resolves.toMatchObject({ email: "anna@example.com" });
    const requestC = api.getCurrentUser();
    await vi.waitFor(() => expect(refreshCalls(fetch)).toHaveLength(2));

    held.resolve(denied());
    await settle();
    // B has not gone again on the pair that C just saw refused.
    expect(sent).toEqual(["Bearer old-access", "Bearer old-access", "Bearer r1-access", "Bearer r1-access"]);
    secondRefresh.resolve(answer(200, pair("r2")));

    await expect(requestB).resolves.toMatchObject({ email: "anna@example.com" });
    await expect(requestC).resolves.toMatchObject({ email: "anna@example.com" });
    expect(sent.slice(4)).toEqual(["Bearer r2-access", "Bearer r2-access"]);
    expect(refreshCalls(fetch)).toHaveLength(2);
    expect(stored()).toEqual({ access: "r2-access", refresh: "r2-refresh" });
    expect(expired).not.toHaveBeenCalled();
  });

  it("(g) a retry refused after its own pair was replaced fails alone, and does not end the session that replaced it", async () => {
    // 1 A, refused; 2 A's retry on r1, held; 3 C on r1, refused; 4 C's retry on r2.
    const { api, fetch, sent, expired, held, secondRefresh } = twoWaves(["deny", "hold", "deny", "ok"]);
    const requestA = api.getCurrentUser();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    const requestC = api.getCurrentUser();
    await vi.waitFor(() => expect(refreshCalls(fetch)).toHaveLength(2));
    secondRefresh.resolve(answer(200, pair("r2")));
    await expect(requestC).resolves.toMatchObject({ email: "anna@example.com" });

    held.resolve(denied());

    await expect(requestA).rejects.toMatchObject({ status: 401 });
    expect(sent).toEqual(["Bearer old-access", "Bearer r1-access", "Bearer r1-access", "Bearer r2-access"]);
    expect(refreshCalls(fetch)).toHaveLength(2);
    expect(expired).not.toHaveBeenCalled();
    expect(stored()).toEqual({ access: "r2-access", refresh: "r2-refresh" });
    expect(api.hasSession()).toBe(true);
  });
});

describe("an expired session stays expired; a sign-in's pair is its own (UI-01, release-reviewer note 1)", () => {
  beforeEach(() => {
    window.localStorage.setItem(KEYS.access, "old-access");
    window.localStorage.setItem(KEYS.refresh, "old-refresh");
  });

  it("once the session is declared expired, the refresh still in flight revives nothing: its pair is dropped, its waiters are not retried, the expiry is said once, and the next sign-in stores its pair", async () => {
    const aRetry = pending();
    const secondRefresh = pending();
    const sent: Array<string | undefined> = [];
    let refreshes = 0;
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/auth/login")) return answer(200, pair("signed"));
      if (isRefresh(url)) {
        refreshes += 1;
        return refreshes === 1 ? answer(200, pair("r1")) : secondRefresh.promise;
      }
      sent.push(authorization(init));
      // 1 A, refused; 2 A's retry on r1, held; 3 C on r1, refused; then by bearer.
      if (sent.length === 1 || sent.length === 3) return denied();
      if (sent.length === 2) return aRetry.promise;
      return authorization(init) === "Bearer signed-access" ? answer(200, me) : denied();
    });
    vi.stubGlobal("fetch", fetch);
    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    const requestA = api.getCurrentUser();
    await vi.waitFor(() => expect(sent).toEqual(["Bearer old-access", "Bearer r1-access"]));
    const requestC = api.getCurrentUser();
    await vi.waitFor(() => expect(refreshCalls(fetch)).toHaveLength(2));

    // A's retry is refused on the pair the second refresh has not yet replaced: the session is declared expired.
    aRetry.resolve(denied());
    await expect(requestA).rejects.toMatchObject({ status: 401 });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(stored()).toEqual({ access: null, refresh: null });

    // Only now does the second refresh answer, with a working pair.
    secondRefresh.resolve(answer(200, pair("r2")));

    await expect(requestC).rejects.toMatchObject({ status: 401 });
    expect(sent).toEqual(["Bearer old-access", "Bearer r1-access", "Bearer r1-access"]);
    expect(stored()).toEqual({ access: null, refresh: null });
    expect(api.hasSession()).toBe(false);
    expect(new RestTaskaApi().hasSession()).toBe(false);
    // The next read goes with nothing, starts nothing and announces nothing more.
    await expect(api.getCurrentUser()).rejects.toMatchObject({ status: 401 });
    expect(sent.at(-1)).toBeUndefined();
    expect(refreshCalls(fetch)).toHaveLength(2);
    expect(expired).toHaveBeenCalledTimes(1);

    await api.login({ email: "anna@example.com", password: "correct" });
    expect(stored()).toEqual({ access: "signed-access", refresh: "signed-refresh" });
    await expect(api.getCurrentUser()).resolves.toMatchObject({ email: "anna@example.com" });
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("an expiry of the outgoing pair while a sign-in is out does not cost the sign-in its pair", async () => {
    const signIn = pending();
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith("/auth/login")) return signIn.promise;
      return denied();
    });
    vi.stubGlobal("fetch", fetch);
    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    const login = api.login({ email: "anna@example.com", password: "correct" });
    // A read that leaves while the sign-in is out, on the old pair: refused, its refresh refused — the old pair expires.
    await expect(api.getCurrentUser()).rejects.toMatchObject({ status: 401 });
    expect(expired).toHaveBeenCalledTimes(1);

    signIn.resolve(answer(200, pair("signed")));

    await expect(login).resolves.toMatchObject({ accessToken: "signed-access" });
    expect(stored()).toEqual({ access: "signed-access", refresh: "signed-refresh" });
    expect(api.hasSession()).toBe(true);
  });

  it("a refresh of the outgoing pair that answers after a sign-in stored its pair neither writes over it nor retries its request with it", async () => {
    const signIn = pending();
    const oldRefresh = pending();
    const sent: Array<string | undefined> = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/auth/login")) return signIn.promise;
      if (isRefresh(url)) return oldRefresh.promise;
      sent.push(authorization(init));
      return authorization(init) === "Bearer signed-access" ? answer(200, me) : denied();
    });
    vi.stubGlobal("fetch", fetch);
    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    const login = api.login({ email: "anna@example.com", password: "correct" });
    // A read on the old pair leaves while the sign-in is out; its refresh hangs.
    const read = api.getCurrentUser();
    await vi.waitFor(() => expect(refreshCalls(fetch)).toHaveLength(1));
    signIn.resolve(answer(200, pair("signed")));
    await login;

    oldRefresh.resolve(answer(200, pair("old-renewed")));

    await expect(read).rejects.toMatchObject({ status: 401 });
    expect(sent).toEqual(["Bearer old-access"]);
    expect(stored()).toEqual({ access: "signed-access", refresh: "signed-refresh" });
    expect(expired).not.toHaveBeenCalled();
  });
});
