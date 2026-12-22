import { brand } from "./brand";
import type { RouterMode } from "./appLinks";

/**
 * Choosing one company for an app's OAuth connection (TAS-544, DESIGN.md §4.51;
 * the companies build only) — TAS-543, which oauth-server implements at
 * develop `51aeb232` (backend PR #355, TAS-556); the stand runs the classic
 * profile, so none of it is exercised there yet. What the UI relies on, in one
 * module, so a change on the server rewires this file and not the screen:
 *
 * - **the entry**: the consent page in company mode, without `tenant_grant`,
 *   sends the reader with `location.replace` to `{base}connect?state=…&
 *   client_id=…&scope=…` — a path and a query, never a fragment. On Pages that
 *   path is a copy of `index.html` in `dist/connect/` (scripts/callbackLanding.ts,
 *   companies build only). `captureConnectRequest`, called from src/main.tsx
 *   before the router mounts, validates the query and takes it out of the
 *   address; `#/connect?…` is never read;
 * - **the approval**: `{tenantId, authorizationRequestId}` and nothing else —
 *   the server reads the client and the scopes from the request it holds, so
 *   `client_id` and `scope` here are for the reader's eyes only;
 * - **the exit**: after the approval, `consentUrl(origin, redirectPath)`; the
 *   consent page then posts `tenant_grant` with `decision=allow`;
 * - **Cancel**: `cancelUrl(origin, state)` — `{origin}/consent?state=…&
 *   tenant_choice=cancelled`, which the consent page reads (`consent.js` at
 *   `51aeb232`: the card with Deny first, no second trip here);
 * - **the origin**: the build variable `VITE_TASKA_OAUTH_ORIGIN`, and only it
 *   (`oauthOrigin`) — the contract says nothing about where the app gets it.
 *
 * The request lives in the tab's `sessionStorage` (`taska.connectRequest`)
 * with the idempotency keys per company and `lockedTenantId` — never in the
 * DOM, router state, the remembered address, `localStorage` or the console
 * (api-contract-guard ruling 5). Every access to storage is guarded: a storage
 * that refuses keeps nothing, and the step then says the request isn't valid.
 */

/** The route the step is drawn at, outside every company (§5.1). */
export const CONNECT_ROUTE = "/connect";

/** `/connect`'s document title (§4.34, §4.51). */
export const CONNECT_DOCUMENT_TITLE = `Connect an app — ${brand().name}`;

/** The tab's `sessionStorage` key (§6 «connect request»). */
export const CONNECT_REQUEST_KEY = "taska.connectRequest";

/** A stored request older than this is dropped when read (§4.51 «Запрос»). */
export const CONNECT_REQUEST_LIFETIME_MS = 10 * 60 * 1000;

const STATE_PATTERN = /^[A-Za-z0-9_.~=-]{1,256}$/;
const CLIENT_ID_MAX = 2048;
const SCOPE_TOKENS: ReadonlySet<string> = new Set(["read", "write", "offline_access"]);
/** A lowercase canonical UUID — the grant id, the company id and the key the service compares by `toString()`. */
const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);
// eslint-disable-next-line no-control-regex -- the point is to refuse control characters.
const CONTROL = /[\u0000-\u001f\u007f]/;

/* ------------------------------------------------------------- the origin */

/**
 * The authorization server's origin from a build value (api-contract-guard
 * ruling 4): an `https:` origin with nothing after it — at most one trailing
 * `/` — and `http:` only for `localhost`, `127.0.0.1` and `[::1]`. Anything
 * else (a path, a query, a fragment, userinfo, another scheme, a port spelt
 * the default way) is no origin at all.
 */
export function parseOAuthOrigin(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const secure = url.protocol === "https:";
  const loopback = url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
  if (!secure && !loopback) return null;
  const bare = value.endsWith("/") ? value.slice(0, -1) : value;
  return url.origin === bare ? url.origin : null;
}

/**
 * `VITE_TASKA_OAUTH_ORIGIN` — a statement about the build: set only for a build
 * whose stand's consent page already hands the reader to this step (TAS-543).
 * Read at call time, so a test can set it per case.
 */
export function oauthOrigin(): string | null {
  return parseOAuthOrigin(import.meta.env.VITE_TASKA_OAUTH_ORIGIN);
}

/* ------------------------------------------------------------ the request */

export interface ConnectQuery {
  /** oauth-server's `state` — the approval's `authorizationRequestId`. */
  state: string;
  /** `client_id`, exactly as it came; sent byte for byte. */
  clientId: string;
  /** `scope`, space-separated, validated. */
  scope: string;
}

export const isValidState = (value: unknown): value is string => typeof value === "string" && STATE_PATTERN.test(value);

export const isValidClientId = (value: unknown): value is string =>
  typeof value === "string" && value.length >= 1 && value.length <= CLIENT_ID_MAX && value === value.trim();

/**
 * The scope's tokens, or `null` when it is not a valid one: non-empty unique
 * tokens separated by single spaces, each of read, write, offline_access, and
 * read among them — oauth-server refuses an authorization request without it,
 * and the approval store refuses scopes without it (B4).
 */
export function scopeTokens(scope: unknown): string[] | null {
  if (typeof scope !== "string" || scope === "") return null;
  const tokens = scope.split(" ");
  if (tokens.some((token) => !SCOPE_TOKENS.has(token))) return null;
  if (new Set(tokens).size !== tokens.length || !tokens.includes("read")) return null;
  return tokens;
}

/** Whether the lead says «read and write access» rather than «read access». */
export const asksWrite = (scope: string): boolean => scopeTokens(scope)?.includes("write") ?? false;

/** The three parameters the entry names. */
const CONNECT_PARAMS = ["state", "client_id", "scope"] as const;

/** Whether a query carries any of the entry's parameters — a new request, valid or not. */
export function hasConnectParams(search: string): boolean {
  const query = new URLSearchParams(search);
  return CONNECT_PARAMS.some((name) => query.has(name));
}

/**
 * The entry's query, validated (§4.51 «Запрос»): each of the three exactly
 * once, `state` `[A-Za-z0-9_.~=-]{1,256}`, `client_id` 1–2048 without
 * surrounding space, `scope` per `scopeTokens`. `URLSearchParams` decodes
 * `+` as a space, as the scope's separator is sent. `null` for anything else.
 */
export function parseConnectQuery(search: string): ConnectQuery | null {
  const query = new URLSearchParams(search);
  if (CONNECT_PARAMS.some((name) => query.getAll(name).length !== 1)) return null;
  const state = query.get("state");
  const clientId = query.get("client_id");
  const scope = query.get("scope");
  if (!isValidState(state) || !isValidClientId(clientId) || scopeTokens(scope) === null) return null;
  return { state, clientId, scope: scope as string };
}

/** The request as the tab keeps it (api-contract-guard ruling 5). */
export interface ConnectRequest extends ConnectQuery {
  /** `Date.now()` at the capture. */
  capturedAt: number;
  /** One `Idempotency-Key` per company — the same on every retry and after a return from the consent page. */
  keys: Readonly<Record<string, string>>;
  /**
   * The company an approval may exist for: written right before the approval
   * leaves, kept through an unknown outcome and the hand-off, cleared by a
   * refusal that says nothing was approved. With it the step offers only that
   * company (§4.51 «Возврат после одобрения»).
   */
  lockedTenantId: string | null;
}

/* -------------------------------------------------------------- storage */

function tabStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function toConnectRequest(value: unknown): ConnectRequest | null {
  if (typeof value !== "object" || value === null) return null;
  const row = value as Record<string, unknown>;
  const { state, clientId, scope, capturedAt, keys, lockedTenantId } = row;
  if (!isValidState(state) || !isValidClientId(clientId) || scopeTokens(scope) === null) return null;
  if (typeof capturedAt !== "number" || !Number.isFinite(capturedAt)) return null;
  if (typeof keys !== "object" || keys === null || Array.isArray(keys)) return null;
  const entries = Object.entries(keys);
  if (!entries.every(([tenantId, key]) => CANONICAL_UUID.test(tenantId) && typeof key === "string" && CANONICAL_UUID.test(key))) {
    return null;
  }
  if (lockedTenantId !== null && !(typeof lockedTenantId === "string" && CANONICAL_UUID.test(lockedTenantId))) return null;
  return {
    state,
    clientId,
    scope: scope as string,
    capturedAt,
    keys: Object.freeze(Object.fromEntries(entries) as Record<string, string>),
    lockedTenantId,
  };
}

/**
 * The stored request, or `null`. One older than ten minutes — or stamped so far
 * in the future the clock cannot be trusted — is dropped from storage here,
 * silently (§4.51); `ignoreAge` skips that, for a page restored from the
 * back-forward cache, whose memory copy the server judges.
 */
export function readConnectRequest(
  options: { storage?: Storage | null; now?: number; ignoreAge?: boolean } = {},
): ConnectRequest | null {
  const storage = options.storage === undefined ? tabStorage() : options.storage;
  if (storage === null) return null;
  let parsed: ConnectRequest | null;
  try {
    const raw = storage.getItem(CONNECT_REQUEST_KEY);
    if (raw === null) return null;
    parsed = toConnectRequest(JSON.parse(raw));
  } catch {
    parsed = null;
  }
  const age = (options.now ?? Date.now()) - (parsed?.capturedAt ?? 0);
  if (parsed === null || (!options.ignoreAge && (age > CONNECT_REQUEST_LIFETIME_MS || age < -CONNECT_REQUEST_LIFETIME_MS))) {
    forgetConnectRequest(storage);
    return null;
  }
  return parsed;
}

/** Writes the request whole, in one `setItem`. A storage that refuses keeps nothing. */
export function writeConnectRequest(request: ConnectRequest, storage: Storage | null = tabStorage()): void {
  if (storage === null) return;
  try {
    storage.setItem(CONNECT_REQUEST_KEY, JSON.stringify(request));
  } catch {
    // Nowhere to keep it: a reload then says the request isn't valid.
  }
}

/** On Cancel before navigating, on the approval's 409 `INVALID_STATE`, on signing out, on a replacing capture. */
export function forgetConnectRequest(storage: Storage | null = tabStorage()): void {
  if (storage === null) return;
  try {
    storage.removeItem(CONNECT_REQUEST_KEY);
  } catch {
    // Nothing to forget.
  }
}

/** The request with a key for `tenantId` — its own if it has one, else `newKey`. */
export function withKeyFor(request: ConnectRequest, tenantId: string, newKey: string): ConnectRequest {
  if (request.keys[tenantId] !== undefined) return request;
  return { ...request, keys: Object.freeze({ ...request.keys, [tenantId]: newKey }) };
}

/**
 * The request without its key for `tenantId` (TAS-556): after a refusal that
 * spent nothing on the server — 403 `ACCOUNT_MISMATCH` — the next press is a
 * new intent with a new key (DESIGN.md §4.51).
 */
export function withoutKeyFor(request: ConnectRequest, tenantId: string): ConnectRequest {
  if (request.keys[tenantId] === undefined) return request;
  const keys = { ...request.keys };
  delete keys[tenantId];
  return { ...request, keys: Object.freeze(keys) };
}

/** The request locked to `tenantId`, or released with `null`. */
export const lockedTo = (request: ConnectRequest, tenantId: string | null): ConnectRequest => ({ ...request, lockedTenantId: tenantId });

/* -------------------------------------------------------------- capture */

/** The address bar once the query is out of it: `{base}connect`, or `{base}#/connect` in a hash build. */
export function connectRouteUrl(base: string, mode: RouterMode): string {
  const root = base.endsWith("/") ? base : `${base}/`;
  return mode === "hash" ? `${root}#${CONNECT_ROUTE}` : `${root}connect`;
}

/** The browser objects `captureConnectRequest` touches, so a test can stand in for them. */
export interface ConnectLandingWindow {
  location: Pick<Location, "pathname" | "search">;
  history: Pick<History, "replaceState">;
}

/**
 * Called once, before the router mounts, in the companies build only. Answers
 * whether the page landed on `{base}connect` or `{base}connect/`. There:
 *
 * - a query carrying any of the entry's parameters is a **new request**: the
 *   stored one is dropped — and with it the choice, the keys and the lock —
 *   and the new one stored when it is valid; an invalid one leaves nothing, so
 *   the step says the request isn't valid;
 * - a query without them — a reload of `{base}connect` in a browser-routed
 *   build, a Back that reloads — keeps what is stored;
 *
 * and either way the address becomes the route, query-free.
 */
export function captureConnectRequest(
  page: ConnectLandingWindow,
  base: string,
  mode: RouterMode,
  options: { storage?: Storage | null; now?: number } = {},
): boolean {
  const root = base.endsWith("/") ? base : `${base}/`;
  const { pathname, search } = page.location;
  if (pathname !== `${root}connect` && pathname !== `${root}connect/`) return false;
  if (hasConnectParams(search)) {
    const storage = options.storage === undefined ? tabStorage() : options.storage;
    forgetConnectRequest(storage);
    const query = parseConnectQuery(search);
    if (query !== null) {
      writeConnectRequest({ ...query, capturedAt: options.now ?? Date.now(), keys: Object.freeze({}), lockedTenantId: null }, storage);
    }
  }
  page.history.replaceState(null, "", connectRouteUrl(base, mode));
  return true;
}

/* ------------------------------------------------------------- the lead */

/**
 * The app's host for the lead (§4.51 «Анатомия»): an `https:` `client_id`
 * that parses as a URL gives its `hostname` — already ASCII, punycode for an
 * international name; anything else `null`, and the lead says «An app». A
 * name the address carries is never shown.
 */
export function appHostOf(clientId: string): string | null {
  try {
    const url = new URL(clientId);
    return url.protocol === "https:" && url.hostname !== "" ? url.hostname : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------- leaving the page */

/** Cancel's address: the consent page told the reader chose no company (`tenant_choice=cancelled`, read by `consent.js` at `51aeb232`). Nothing is sent to the gateway. */
export function cancelUrl(origin: string, state: string): string {
  return `${origin}/consent?state=${encodeURIComponent(state)}&tenant_choice=cancelled`;
}

/** Where a checked approval goes: the authorization server's origin plus the answer's path. Never rendered, never logged. */
export function consentUrl(origin: string, redirectPath: string): string {
  return new URL(redirectPath, origin).href;
}

/** The one way the step leaves the page — wrapped so a test can observe it. */
export const pageNavigation = {
  assign(url: string): void {
    window.location.assign(url);
  },
};

/* --------------------------------------------------- checking the answer */

/** `OAuthConsentResult`, checked. */
export interface ApprovedOAuthGrant {
  grantId: string;
  tenantId: string;
  redirectPath: string;
}

/**
 * api-contract-guard ruling 1, once for both implementations (the session
 * layer calls it): `grantId` a lowercase canonical UUID; `tenantId` the chosen
 * company; `redirectPath` 1–2000 characters starting `/consent?`, no `\`,
 * `#`, control character or `//`; resolved against the origin it keeps the
 * origin and the path `/consent`, and its query is exactly `state` and
 * `tenant_grant`, once each, whose decoded values are the captured state and
 * the grant (Java's `URLEncoder` writes `~` as `%7E`, which decodes back).
 * `null` for an answer that fails any of it.
 */
export function checkApprovalAnswer(
  answer: unknown,
  expected: { tenantId: string; state: string; origin: string },
): ApprovedOAuthGrant | null {
  if (typeof answer !== "object" || answer === null) return null;
  const { grantId, tenantId, redirectPath } = answer as Record<string, unknown>;
  if (typeof grantId !== "string" || !CANONICAL_UUID.test(grantId)) return null;
  if (tenantId !== expected.tenantId) return null;
  if (typeof redirectPath !== "string" || redirectPath.length < 1 || redirectPath.length > 2000) return null;
  if (!redirectPath.startsWith("/consent?") || redirectPath.startsWith("//")) return null;
  if (redirectPath.includes("\\") || redirectPath.includes("#") || CONTROL.test(redirectPath)) return null;
  let url: URL;
  try {
    url = new URL(redirectPath, expected.origin);
  } catch {
    return null;
  }
  if (url.origin !== expected.origin || url.pathname !== "/consent") return null;
  const pairs = url.search.slice(1).split("&");
  const names = pairs.map((pair) => pair.split("=", 1)[0]).sort();
  if (pairs.length !== 2 || names[0] !== "state" || names[1] !== "tenant_grant" || pairs.some((pair) => !pair.includes("="))) {
    return null;
  }
  const query = url.searchParams;
  if (query.get("state") !== expected.state || query.get("tenant_grant") !== grantId) return null;
  return { grantId, tenantId: expected.tenantId, redirectPath };
}

/**
 * A 201 that failed `checkApprovalAnswer` (api-contract-guard ruling 1, N2):
 * an approval now exists, so the step locks the choice and does not follow
 * the answer. Carries the request id when the transport gave one — and nothing
 * of the answer, which is never rendered or logged.
 */
export class MismatchedApprovalError extends Error {
  constructor(readonly requestId: string | null) {
    super("The approval's answer did not match the connection request");
    this.name = "MismatchedApprovalError";
  }
}

export const isMismatchedApproval = (error: unknown): error is MismatchedApprovalError => error instanceof MismatchedApprovalError;
