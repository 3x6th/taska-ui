import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../test/memoryStorage";
import {
  CONNECT_REQUEST_KEY,
  CONNECT_REQUEST_LIFETIME_MS,
  MismatchedApprovalError,
  appHostOf,
  asksWrite,
  cancelUrl,
  captureConnectRequest,
  checkApprovalAnswer,
  connectRouteUrl,
  consentUrl,
  forgetConnectRequest,
  lockedTo,
  oauthOrigin,
  parseConnectQuery,
  parseOAuthOrigin,
  readConnectRequest,
  scopeTokens,
  withKeyFor,
  withoutKeyFor,
  writeConnectRequest,
  type ConnectLandingWindow,
  type ConnectRequest,
} from "./connectRequest";

/*
 * TAS-544's proposal for TAS-543 (DESIGN.md §4.51, api-contract-guard rulings
 * 1 and 3–6): the origin variable, the entry's capture in both router modes,
 * the request's life in sessionStorage, and the check every 201 must pass.
 */

const NOW = Date.parse("2026-11-30T12:00:00Z");
const NORTHWIND = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const GLOBEX = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b02";
const GRANT = "3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d";
const KEY = "8c3e2a10-5b4d-4f6e-9a7b-1c2d3e4f5a6b";
const STATE = "aZ09_.~=-state";
const ORIGIN = "https://oauth.taska.ozero.dev";

/** A landing page as `captureConnectRequest` sees it, with the address it is replaced by recorded. */
function landing(pathname: string, search: string): ConnectLandingWindow & { replaced: string[] } {
  const replaced: string[] = [];
  return {
    location: { pathname, search },
    history: { replaceState: (_data: unknown, _unused: string, url?: string | URL | null) => replaced.push(String(url)) },
    replaced,
  };
}

const entry = (params: Record<string, string>) => `?${new URLSearchParams(params)}`;
const valid = { state: STATE, client_id: "https://claude.ai/oauth/client", scope: "read write offline_access" };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the authorization server's origin (ruling 4)", () => {
  it.each([
    ["https://oauth.taska.ozero.dev", ORIGIN],
    ["https://oauth.taska.ozero.dev/", ORIGIN],
    ["http://localhost:8099", "http://localhost:8099"],
    ["http://127.0.0.1:8099/", "http://127.0.0.1:8099"],
    ["http://[::1]:8099", "http://[::1]:8099"],
  ])("takes %s as %s", (value, origin) => {
    expect(parseOAuthOrigin(value)).toBe(origin);
  });

  it.each([
    undefined,
    "",
    "oauth.taska.ozero.dev",
    "http://oauth.taska.ozero.dev",
    "https://oauth.taska.ozero.dev/consent",
    "https://oauth.taska.ozero.dev//",
    "https://oauth.taska.ozero.dev?x=1",
    "https://oauth.taska.ozero.dev#x",
    "https://user@oauth.taska.ozero.dev",
    "https://OAUTH.taska.ozero.dev",
    "https://oauth.taska.ozero.dev:443",
    "ftp://oauth.taska.ozero.dev",
    "javascript:alert(1)",
  ])("refuses %s", (value) => {
    expect(parseOAuthOrigin(value)).toBeNull();
  });

  it("reads the build variable at call time", () => {
    vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", "https://oauth.example/");
    expect(oauthOrigin()).toBe("https://oauth.example");
    vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", "https://oauth.example/path");
    expect(oauthOrigin()).toBeNull();
    vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", "");
    expect(oauthOrigin()).toBeNull();
  });
});

describe("the entry's query (ruling 3)", () => {
  it("takes the three, decoding the scope's plus signs, client_id byte for byte", () => {
    expect(parseConnectQuery("?state=abc&client_id=https%3A%2F%2Fclaude.ai%2Fx&scope=read+write")).toEqual({
      state: "abc",
      clientId: "https://claude.ai/x",
      scope: "read write",
    });
    expect(parseConnectQuery(entry({ ...valid, client_id: "my client" }))?.clientId).toBe("my client");
  });

  it.each([
    ["no state", { client_id: "c", scope: "read" }],
    ["no client_id", { state: "s", scope: "read" }],
    ["no scope", { state: "s", client_id: "c" }],
    ["a state with a space", { ...valid, state: "a b" }],
    ["a state with a slash", { ...valid, state: "a/b" }],
    ["an empty state", { ...valid, state: "" }],
    ["a 257-character state", { ...valid, state: "s".repeat(257) }],
    ["a client_id with a leading space", { ...valid, client_id: " c" }],
    ["a blank client_id", { ...valid, client_id: "   " }],
    ["a 2049-character client_id", { ...valid, client_id: "c".repeat(2049) }],
    ["a scope without read", { ...valid, scope: "write" }],
    ["an unknown scope token", { ...valid, scope: "read admin" }],
    ["a repeated scope token", { ...valid, scope: "read read" }],
    ["a double space", { ...valid, scope: "read  write" }],
    ["an empty scope", { ...valid, scope: "" }],
  ])("refuses %s", (_name, params) => {
    expect(parseConnectQuery(entry(params as Record<string, string>))).toBeNull();
  });

  it("refuses a parameter given twice", () => {
    expect(parseConnectQuery(`${entry(valid)}&state=other`)).toBeNull();
  });

  it("accepts the limits themselves", () => {
    expect(parseConnectQuery(entry({ ...valid, state: "s".repeat(256), client_id: "c".repeat(2048) }))).not.toBeNull();
  });

  it("reads the scope into the lead's wording", () => {
    expect(scopeTokens("offline_access read")).toEqual(["offline_access", "read"]);
    expect(asksWrite("read offline_access")).toBe(false);
    expect(asksWrite("read write")).toBe(true);
  });
});

describe("captureConnectRequest (ruling 6), in both router modes", () => {
  it.each([
    ["/connect", "browser", "/", "/connect"],
    ["/connect/", "browser", "/", "/connect"],
    ["/connect", "hash", "/", "/#/connect"],
    ["/connect/", "hash", "/", "/#/connect"],
    ["/taska-ui/connect", "hash", "/taska-ui/", "/taska-ui/#/connect"],
    ["/taska-ui/connect/", "browser", "/taska-ui/", "/taska-ui/connect"],
  ] as const)("stores the request on %s and replaces the address with the %s route under %s", (path, mode, base, route) => {
    const storage = new MemoryStorage();
    const page = landing(path, entry(valid));
    expect(captureConnectRequest(page, base, mode, { storage, now: NOW })).toBe(true);
    expect(page.replaced).toEqual([route]);
    expect(page.replaced[0]).not.toContain("state");
    expect(readConnectRequest({ storage, now: NOW })).toEqual({
      state: STATE,
      clientId: valid.client_id,
      scope: valid.scope,
      capturedAt: NOW,
      keys: {},
      lockedTenantId: null,
    });
  });

  it.each(["/", "/login", "/connects", "/x/connect", "/c/abc/connect", "/auth/callback"])("never reads a request on %s", (path) => {
    const storage = new MemoryStorage();
    const page = landing(path, entry(valid));
    expect(captureConnectRequest(page, "/", "hash", { storage, now: NOW })).toBe(false);
    expect(page.replaced).toEqual([]);
    expect(storage.getItem(CONNECT_REQUEST_KEY)).toBeNull();
  });

  it("never reads a request from the root's connect under another base", () => {
    const page = landing("/connect", entry(valid));
    expect(captureConnectRequest(page, "/taska-ui/", "hash", { storage: new MemoryStorage(), now: NOW })).toBe(false);
  });

  it("a new request replaces the stored one — keys, lock and all; an invalid one leaves none", () => {
    const storage = new MemoryStorage();
    captureConnectRequest(landing("/connect", entry(valid)), "/", "browser", { storage, now: NOW });
    writeConnectRequest(lockedTo(withKeyFor(readConnectRequest({ storage, now: NOW })!, NORTHWIND, KEY), NORTHWIND), storage);

    captureConnectRequest(landing("/connect", entry({ ...valid, state: "second" })), "/", "browser", { storage, now: NOW + 1000 });
    expect(readConnectRequest({ storage, now: NOW + 1000 })).toMatchObject({ state: "second", keys: {}, lockedTenantId: null, capturedAt: NOW + 1000 });

    const page = landing("/connect", entry({ ...valid, scope: "write" }));
    captureConnectRequest(page, "/", "browser", { storage, now: NOW + 2000 });
    expect(page.replaced).toEqual(["/connect"]);
    expect(storage.getItem(CONNECT_REQUEST_KEY)).toBeNull();
  });

  it("a landing without the entry's parameters — a reload of /connect — keeps what is stored", () => {
    const storage = new MemoryStorage();
    captureConnectRequest(landing("/connect", entry(valid)), "/", "browser", { storage, now: NOW });
    const reload = landing("/connect", "?utm=x");
    expect(captureConnectRequest(reload, "/", "browser", { storage, now: NOW + 5000 })).toBe(true);
    expect(reload.replaced).toEqual(["/connect"]);
    expect(readConnectRequest({ storage, now: NOW + 5000 })?.state).toBe(STATE);
  });

  it("builds the route for both schemes, with or without the base's slash", () => {
    expect(connectRouteUrl("/", "hash")).toBe("/#/connect");
    expect(connectRouteUrl("/base", "hash")).toBe("/base/#/connect");
    expect(connectRouteUrl("/base", "browser")).toBe("/base/connect");
  });
});

describe("the request's life in sessionStorage (ruling 5)", () => {
  const stored = (overrides: Partial<ConnectRequest> = {}): ConnectRequest => ({
    state: STATE,
    clientId: "client",
    scope: "read",
    capturedAt: NOW,
    keys: {},
    lockedTenantId: null,
    ...overrides,
  });

  it("drops a request older than ten minutes when it is read, silently", () => {
    const storage = new MemoryStorage();
    writeConnectRequest(stored(), storage);
    expect(readConnectRequest({ storage, now: NOW + CONNECT_REQUEST_LIFETIME_MS })).not.toBeNull();
    expect(readConnectRequest({ storage, now: NOW + CONNECT_REQUEST_LIFETIME_MS + 1 })).toBeNull();
    expect(storage.getItem(CONNECT_REQUEST_KEY)).toBeNull();
  });

  it("keeps an old one for a page restored from the back-forward cache", () => {
    const storage = new MemoryStorage();
    writeConnectRequest(stored(), storage);
    expect(readConnectRequest({ storage, now: NOW + 3 * CONNECT_REQUEST_LIFETIME_MS, ignoreAge: true })?.state).toBe(STATE);
  });

  it("one key per company, kept; the lock set and released", () => {
    let request = withKeyFor(stored(), NORTHWIND, KEY);
    expect(withKeyFor(request, NORTHWIND, "another")).toBe(request);
    request = withKeyFor(request, GLOBEX, "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f");
    expect(request.keys).toEqual({ [NORTHWIND]: KEY, [GLOBEX]: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f" });
    expect(lockedTo(request, NORTHWIND).lockedTenantId).toBe(NORTHWIND);
    expect(lockedTo(lockedTo(request, NORTHWIND), null).lockedTenantId).toBeNull();
    // TAS-556: a refusal that spent nothing drops the company's key, and only its key.
    const without = withoutKeyFor(request, NORTHWIND);
    expect(without.keys).toEqual({ [GLOBEX]: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f" });
    expect(Object.isFrozen(without.keys)).toBe(true);
    expect(request.keys[NORTHWIND]).toBe(KEY);
    expect(withoutKeyFor(without, NORTHWIND)).toBe(without);
    expect(withKeyFor(without, NORTHWIND, "a-new-key").keys[NORTHWIND]).toBe("a-new-key");
  });

  it.each([
    ["not JSON", "{"],
    ["an invalid state", JSON.stringify({ ...stored(), state: "a b" })],
    ["a key that is not a UUID", JSON.stringify({ ...stored(), keys: { [NORTHWIND]: "k" } })],
    ["a lock that is not a UUID", JSON.stringify({ ...stored(), lockedTenantId: "Northwind" })],
    ["no time", JSON.stringify({ ...stored(), capturedAt: "now" })],
  ])("reads %s as no request, and drops it", (_name, raw) => {
    const storage = new MemoryStorage();
    storage.setItem(CONNECT_REQUEST_KEY, raw);
    expect(readConnectRequest({ storage, now: NOW })).toBeNull();
    expect(storage.getItem(CONNECT_REQUEST_KEY)).toBeNull();
  });

  it("survives a storage that refuses, keeping nothing", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect(() => writeConnectRequest(stored())).not.toThrow();
    expect(readConnectRequest()).toBeNull();
    expect(() => forgetConnectRequest()).not.toThrow();
    vi.restoreAllMocks();
  });

  it("never uses localStorage", () => {
    window.localStorage.clear();
    writeConnectRequest(stored());
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.getItem(CONNECT_REQUEST_KEY)).toContain(STATE);
    forgetConnectRequest();
    expect(window.sessionStorage.getItem(CONNECT_REQUEST_KEY)).toBeNull();
  });
});

describe("the lead's app", () => {
  it.each([
    ["https://claude.ai/oauth/client-metadata.json", "claude.ai"],
    ["https://bücher.example/app", "xn--bcher-kva.example"],
    ["https://a-very-long-subdomain.of-an.mcp-client.example.com:8443/x", "a-very-long-subdomain.of-an.mcp-client.example.com"],
  ])("names the https host of %s", (clientId, host) => {
    expect(appHostOf(clientId)).toBe(host);
  });

  it.each(["claude", "http://claude.ai/x", "4f1d2c3b", "urn:claude", "https://"])("says «An app» for %s", (clientId) => {
    expect(appHostOf(clientId)).toBeNull();
  });
});

describe("leaving the page", () => {
  it("Cancel goes to the consent page with the state and tenant_choice=cancelled", () => {
    expect(cancelUrl(ORIGIN, STATE)).toBe(`${ORIGIN}/consent?state=aZ09_.~%3D-state&tenant_choice=cancelled`);
  });

  it("a checked approval goes to the origin plus its path", () => {
    expect(consentUrl(ORIGIN, `/consent?state=x&tenant_grant=${GRANT}`)).toBe(`${ORIGIN}/consent?state=x&tenant_grant=${GRANT}`);
  });
});

describe("checkApprovalAnswer (ruling 1)", () => {
  const javaEncoded = "aZ09_.%7E%3D-state";
  const answer = (overrides: Record<string, unknown> = {}) => ({
    grantId: GRANT,
    redirectPath: `/consent?state=${javaEncoded}&tenant_grant=${GRANT}`,
    tenantId: NORTHWIND,
    ...overrides,
  });
  const expected = { tenantId: NORTHWIND, state: STATE, origin: ORIGIN };

  it("accepts the service's answer, `~` written as %7E", () => {
    expect(checkApprovalAnswer(answer(), expected)).toEqual(answer());
    expect(checkApprovalAnswer(answer({ redirectPath: `/consent?tenant_grant=${GRANT}&state=${STATE}` }), expected)).not.toBeNull();
  });

  it.each([
    ["no answer", null],
    ["a grant that is not a UUID", answer({ grantId: "grant-1" })],
    ["an uppercase grant", answer({ grantId: GRANT.toUpperCase(), redirectPath: `/consent?state=${javaEncoded}&tenant_grant=${GRANT.toUpperCase()}` })],
    ["another company", answer({ tenantId: GLOBEX })],
    ["no company", answer({ tenantId: undefined })],
    ["an absolute path", answer({ redirectPath: `https://evil.example/consent?state=${javaEncoded}&tenant_grant=${GRANT}` })],
    ["a protocol-relative path", answer({ redirectPath: `//evil.example/consent?state=${javaEncoded}&tenant_grant=${GRANT}` })],
    ["another path", answer({ redirectPath: `/authorize?state=${javaEncoded}&tenant_grant=${GRANT}` })],
    ["a path under consent", answer({ redirectPath: `/consent/x?state=${javaEncoded}&tenant_grant=${GRANT}` })],
    ["a backslash", answer({ redirectPath: `/consent?state=${javaEncoded}&tenant_grant=${GRANT}\\` })],
    ["a fragment", answer({ redirectPath: `/consent?state=${javaEncoded}&tenant_grant=${GRANT}#x` })],
    ["a control character", answer({ redirectPath: `/consent?state=${javaEncoded}&tenant_grant=${GRANT}\n` })],
    ["another state", answer({ redirectPath: `/consent?state=other&tenant_grant=${GRANT}` })],
    ["another grant", answer({ redirectPath: `/consent?state=${javaEncoded}&tenant_grant=${KEY}` })],
    ["a third parameter", answer({ redirectPath: `/consent?state=${javaEncoded}&tenant_grant=${GRANT}&decision=allow` })],
    ["a state twice", answer({ redirectPath: `/consent?state=${javaEncoded}&state=${javaEncoded}&tenant_grant=${GRANT}` })],
    ["an empty pair", answer({ redirectPath: `/consent?state=${javaEncoded}&&tenant_grant=${GRANT}` })],
    ["no tenant_grant", answer({ redirectPath: `/consent?state=${javaEncoded}` })],
    ["a path over 2000", answer({ redirectPath: `/consent?state=${javaEncoded}&tenant_grant=${GRANT}`.padEnd(2001, "x") })],
  ])("refuses %s", (_name, value) => {
    expect(checkApprovalAnswer(value, expected)).toBeNull();
  });

  it("the typed error names the request id it was given and nothing of the answer", () => {
    const error = new MismatchedApprovalError("rid-201");
    expect(error.requestId).toBe("rid-201");
    expect(JSON.stringify(error)).not.toContain(STATE);
    expect(new MismatchedApprovalError(null).requestId).toBeNull();
  });
});
