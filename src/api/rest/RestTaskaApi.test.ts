import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, OAUTH_PROVIDER_SEGMENTS, RestTaskaApi, toOAuthExchange } from "./RestTaskaApi";
import { DIRECTORY_QUERY_REFUSAL_MESSAGE, UNDEPLOYED_ROUTE_MESSAGE } from "../TaskaApi";
import { ATTACHMENT_MAX_SIZE_BYTES, attachmentSizeRefusalMessage } from "../attachments";
import { AVATAR_MAX_SIZE_BYTES } from "../avatars";
import { ObjectStoreError } from "../objectStore";
import { issueLinkTypeLabel } from "../../lib/format";
import {
  IssueVersionConflictError,
  apiErrorFacts,
  hasRefusalReason,
  isConflict,
  isDisplayNameInvalid,
  isMissingOrForbidden,
  isProjectArchived,
  isSignupDisabled,
  isTransitionConflict,
  isUndeployedRoute,
} from "../errors";
import { ESTIMATE_MAX_MESSAGE, STORY_POINTS_RANGE_MESSAGE } from "../planningFields";
import type { UpdateIssueInput } from "../TaskaApi";

/**
 * The 401 path is the one piece of RestTaskaApi the UI cannot see for itself:
 * whether a rejected session is repaired quietly or announced once. TAS-150
 * turns that announcement into a redirect to the login form, so these tests pin
 * both halves — the repair that must stay silent and the death that must be
 * reported exactly once, however many parallel calls saw the 401.
 */
describe("RestTaskaApi session expiry", () => {
  // jsdom has no fetch; the object only needs the members request() reads.
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const seedTokens = () => {
    window.localStorage.setItem("taska.accessToken", "expired-access");
    window.localStorage.setItem("taska.refreshToken", "stale-refresh");
  };

  const storedTokens = () => ({
    access: window.localStorage.getItem("taska.accessToken"),
    refresh: window.localStorage.getItem("taska.refreshToken"),
  });

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("clears the tokens and reports the expiry once when the refresh also fails", async () => {
    seedTokens();
    const fetchStub = vi.fn(async (input: string) =>
      input.endsWith("/auth/refresh")
        ? answer(401, { code: "UNAUTHENTICATED", message: "Refresh token expired" })
        : answer(401, { code: "UNAUTHENTICATED", message: "Access token expired" }),
    );
    vi.stubGlobal("fetch", fetchStub);

    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    // Six parallel calls: the board fires roughly this many, and every one of
    // them sees the same 401. One expiry, not six.
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => api.getCurrentUser()));

    // The call still rejects: the redirect is driven by the callback, not by
    // swallowing the error.
    expect(results.every((result) => result.status === "rejected")).toBe(true);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(storedTokens()).toEqual({ access: null, refresh: null });
    expect(api.hasSession()).toBe(false);
  });

  it("retries the request after a successful refresh and reports nothing", async () => {
    seedTokens();
    let meCalls = 0;
    const fetchStub = vi.fn(async (input: string) => {
      if (input.endsWith("/auth/refresh")) {
        return answer(200, { accessToken: "fresh-access", refreshToken: "fresh-refresh", expiresIn: 3600 });
      }
      meCalls += 1;
      return meCalls === 1
        ? answer(401, { code: "UNAUTHENTICATED", message: "Access token expired" })
        : answer(200, { id: "user-1", email: "anna@example.com", displayName: "Anna", status: "ACTIVE" });
    });
    vi.stubGlobal("fetch", fetchStub);

    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    await expect(api.getCurrentUser()).resolves.toMatchObject({ email: "anna@example.com" });

    expect(meCalls).toBe(2);
    expect(expired).not.toHaveBeenCalled();
    expect(storedTokens()).toEqual({ access: "fresh-access", refresh: "fresh-refresh" });
    expect(api.hasSession()).toBe(true);
  });

  it("reports the expiry when the retried request is rejected again", async () => {
    seedTokens();
    const fetchStub = vi.fn(async (input: string) =>
      input.endsWith("/auth/refresh")
        ? answer(200, { accessToken: "fresh-access", refreshToken: "fresh-refresh", expiresIn: 3600 })
        : answer(401, { code: "UNAUTHENTICATED", message: "Access token expired" }),
    );
    vi.stubGlobal("fetch", fetchStub);

    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    // The refresh succeeds, so the request is retried — and the gateway rejects
    // the brand-new token too. Nothing is left to try, and before TAS-150 this
    // branch fell through silently with the tokens still in storage.
    await expect(api.getCurrentUser()).rejects.toThrow("Access token expired");

    expect(expired).toHaveBeenCalledTimes(1);
    expect(storedTokens()).toEqual({ access: null, refresh: null });
    expect(api.hasSession()).toBe(false);
  });

  it("leaves a newly signed-in session alone when a 401 from the previous one lands late", async () => {
    seedTokens();
    let resolveRefresh!: (response: Response) => void;
    const pendingRefresh = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });
    const fetchStub = vi.fn(async (input: string) => {
      if (input.endsWith("/auth/refresh")) return pendingRefresh;
      if (input.endsWith("/auth/login")) {
        return answer(200, { accessToken: "second-access", refreshToken: "second-refresh", expiresIn: 3600 });
      }
      return answer(401, { code: "UNAUTHENTICATED", message: "Access token expired" });
    });
    vi.stubGlobal("fetch", fetchStub);

    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    // The dead session's request is in the air, its refresh hanging.
    const stale = api.getCurrentUser();
    await vi.waitFor(() => expect(fetchStub).toHaveBeenCalledTimes(2));

    // Meanwhile the user gives up, signs out and signs back in successfully.
    await api.logout();
    await api.login({ email: "anna@example.com", password: "correct" });

    // Only now does the old refresh answer — about a session that no longer
    // exists. Acting on it would clear the tokens the user just earned and put
    // "your session expired" on the login form of a session that works.
    resolveRefresh(answer(401, { code: "UNAUTHENTICATED", message: "Refresh token expired" }));
    await expect(stale).rejects.toThrow();

    expect(expired).not.toHaveBeenCalled();
    expect(storedTokens()).toEqual({ access: "second-access", refresh: "second-refresh" });
    expect(api.hasSession()).toBe(true);
  });

  it("reports the expiry when a 401 arrives with no refresh token to try", async () => {
    window.localStorage.setItem("taska.accessToken", "expired-access");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(401, { code: "UNAUTHENTICATED", message: "Access token expired" })),
    );

    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    await expect(api.getCurrentUser()).rejects.toThrow("Access token expired");

    expect(expired).toHaveBeenCalledTimes(1);
    expect(api.hasSession()).toBe(false);
  });

  it("does not report an expiry when the user signs out", async () => {
    seedTokens();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(204, undefined)),
    );

    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    await api.logout();

    // Signing out clears the session but is not an expiry: "your session
    // expired" on the login screen would be a lie.
    expect(expired).not.toHaveBeenCalled();
    expect(api.hasSession()).toBe(false);
  });

  it("stops calling a listener that unsubscribed", async () => {
    seedTokens();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(401, { code: "UNAUTHENTICATED", message: "Access token expired" })),
    );

    const api = new RestTaskaApi();
    const expired = vi.fn();
    const unsubscribe = api.onSessionExpired(expired);
    unsubscribe();

    await expect(api.getCurrentUser()).rejects.toThrow();

    expect(expired).not.toHaveBeenCalled();
  });
});

/**
 * `globalRole` is the first field the UI reads that the deployed gateway may
 * simply not send, and whose contract carries a value — UNSPECIFIED — that is
 * not a role. These cases pin the narrowing: two roles pass through, everything
 * else becomes "not stated", and the rest of the profile survives either way.
 */
describe("RestTaskaApi current user", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const me = (extra: Record<string, unknown>) => ({
    id: "user-1",
    email: "anna@example.com",
    displayName: "Anna Ivanova",
    status: "ACTIVE",
    ...extra,
  });

  const getCurrentUserWith = async (body: unknown) => {
    window.localStorage.setItem("taska.accessToken", "valid-access");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(200, body)),
    );
    return new RestTaskaApi().getCurrentUser();
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps GLOBAL_ADMIN", async () => {
    await expect(getCurrentUserWith(me({ globalRole: "GLOBAL_ADMIN" }))).resolves.toEqual({
      id: "user-1",
      email: "anna@example.com",
      displayName: "Anna Ivanova",
      status: "ACTIVE",
      color: undefined,
      globalRole: "GLOBAL_ADMIN",
    });
  });

  /**
   * The account has no login since backend PR #219 (TAS-388):
   * `ValidateAccessTokenResponseDto` drops it. A gateway that still sends one
   * is not read — the profile is the same object with the field or without it.
   */
  it("does not carry a login a gateway still sends", async () => {
    const user = await getCurrentUserWith(me({ login: "anna", globalRole: "USER" }));

    expect(user).toEqual({
      id: "user-1",
      email: "anna@example.com",
      displayName: "Anna Ivanova",
      status: "ACTIVE",
      color: undefined,
      globalRole: "USER",
    });
    // `toEqual` passes over a key whose value is `undefined`; the key itself
    // must not be there.
    expect(user).not.toHaveProperty("login");
  });

  /**
   * The reader's own avatar, on the profile since backend PR #193 (TAS-223):
   * a nullable `AvatarDto`, of which `id` and `downloadUrl` are read, and at
   * that PR's head `3bd33cac` a required boolean `avatarUnavailable` beside it.
   * `avatar: null` comes both for no avatar and for a profile read the gateway
   * could not make; the flag is what tells them apart (`false` / `true`), and
   * it is copied only when it is a boolean, never defaulted.
   */
  it("reads the avatar's link and id off the profile, with the flag the server sent", async () => {
    const user = await getCurrentUserWith(
      me({
        avatar: {
          id: "avatar-1",
          objectKey: "avatars/user-1/face.png",
          fileName: "face.png",
          contentType: "image/png",
          sizeBytes: 2048,
          createdAt: "2026-10-16T08:00:00Z",
          downloadUrl: "https://store.example/face.png?sig=1",
        },
        avatarUnavailable: false,
      }),
    );

    expect(user).toMatchObject({
      avatarUrl: "https://store.example/face.png?sig=1",
      avatarId: "avatar-1",
      avatarUnavailable: false,
    });
  });

  it("tells no photo from a failed profile read by the flag, not by the avatar", async () => {
    const none = await getCurrentUserWith(me({ avatar: null, avatarUnavailable: false }));
    expect(none).toMatchObject({ avatarUrl: null, avatarId: null, avatarUnavailable: false });

    const failed = await getCurrentUserWith(me({ avatar: null, avatarUnavailable: true }));
    expect(failed).toMatchObject({ avatarUrl: null, avatarId: null, avatarUnavailable: true });
  });

  it("narrows avatarUpload, and leaves it off when it is not a whole one (TAS-592, §4.59 R10)", async () => {
    const upload = { allowed: false, disabledFlags: ["AVATAR_UPLOAD"], maxSizeBytes: 1_500_000, contentTypes: ["image/png"], unavailable: false };
    await expect(getCurrentUserWith(me({ avatarUpload: upload }))).resolves.toMatchObject({ avatarUpload: upload });
    for (const broken of [null, { ...upload, maxSizeBytes: "1500000" }, { ...upload, disabledFlags: "AVATAR_UPLOAD" }, { allowed: true }]) {
      expect(await getCurrentUserWith(me({ avatarUpload: broken }))).not.toHaveProperty("avatarUpload");
    }
  });

  it("copies the flag on its own, whether or not the avatar came", async () => {
    // Independent of the avatar spread: a body with the flag and no `avatar`
    // key still carries the flag, and leaves the avatar unstated.
    const user = await getCurrentUserWith(me({ avatarUnavailable: true }));
    expect(user.avatarUnavailable).toBe(true);
    expect(user).not.toHaveProperty("avatarUrl");
  });

  it.each([
    ["absent", {}],
    ["the string \"true\"", { avatarUnavailable: "true" }],
    ["null", { avatarUnavailable: null }],
    ["a number", { avatarUnavailable: 1 }],
  ])("leaves the flag off when it is %s, rather than calling it false", async (_case, extra) => {
    // `false` would be this client stating that the profile read worked, which
    // the server did not say.
    const user = await getCurrentUserWith(me({ avatar: null, ...extra }));

    expect(user).not.toHaveProperty("avatarUnavailable");
    expect(user.avatarUrl).toBeNull();
  });

  it.each([
    ["an explicit null", { avatar: null }],
    ["an avatar with no link", { avatar: { id: "avatar-1" } }],
    ["an avatar with an empty link", { avatar: { id: "avatar-1", downloadUrl: "" } }],
  ])("reads %s as no picture to draw", async (_case, extra) => {
    const user = await getCurrentUserWith(me(extra));

    expect(user.avatarUrl).toBeNull();
  });

  it("leaves the avatar unstated when the gateway predates the field", async () => {
    // Absent is not `null`: nobody was told anything (see `User.avatarUrl`).
    const user = await getCurrentUserWith(me({}));

    expect(user).not.toHaveProperty("avatarUrl");
    expect(user).not.toHaveProperty("avatarId");
    expect(user).not.toHaveProperty("avatarUnavailable");
  });

  it("maps USER", async () => {
    await expect(getCurrentUserWith(me({ globalRole: "USER" }))).resolves.toMatchObject({
      email: "anna@example.com",
      globalRole: "USER",
    });
  });

  it.each([
    ["the field is missing", {}],
    ["the value is the UNSPECIFIED zero value", { globalRole: "UNSPECIFIED" }],
    ["the value is a role this build has never heard of", { globalRole: "SUPER_ADMIN" }],
    ["the value is not a string at all", { globalRole: 3 }],
    ["the value is explicitly null", { globalRole: null }],
  ])("reports no role when %s, and still maps the rest of the profile", async (_case, extra) => {
    const user = await getCurrentUserWith(me(extra));

    expect(user.globalRole).toBeUndefined();
    expect(user).toMatchObject({
      id: "user-1",
      email: "anna@example.com",
      displayName: "Anna Ivanova",
      status: "ACTIVE",
    });
  });

  /**
   * TAS-173. The contract types `status` as `UserStatusDto` since backend PR
   * #200, which added the zero value `UNSPECIFIED` to it, and the gateway's
   * `AuthMapper` can write `null`. A string the build does not know is kept
   * — it is printed as it came — while "no status stated" in any spelling is
   * `null`, which the profile menu draws as "—" instead of throwing on it.
   */
  it.each([
    ["explicitly null", { status: null }],
    ["missing", { status: undefined }],
    ["not a string", { status: 2 }],
    ["the UNSPECIFIED zero value", { status: "UNSPECIFIED" }],
  ])("reads a status that is %s as none", async (_case, extra) => {
    const user = await getCurrentUserWith(me(extra));
    expect(user.status).toBeNull();
    expect(user.displayName).toBe("Anna Ivanova");
  });

  it("keeps a status this build has no word for as it came", async () => {
    const user = await getCurrentUserWith(me({ status: "SUSPENDED" }));
    expect(user.status).toBe("SUSPENDED");
  });
});

/**
 * `GET /meta` (backend TAS-217, TAS-173). Five dictionaries of code/name pairs,
 * mapped defensively and never checked against this build's unions — the codes
 * it does not know are the point of asking. And the request carries nothing a
 * browser would not: no `cache` mode and no `If-None-Match`, so a 304 is the
 * browser's to resolve against the answer it stored, never this code's.
 */
describe("RestTaskaApi dictionaries", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const getMetaWith = async (status: number, body: unknown) => {
    window.localStorage.setItem("taska.accessToken", "valid-access");
    const fetchStub = vi.fn(async (_input: string, _init?: RequestInit) => answer(status, body));
    vi.stubGlobal("fetch", fetchStub);
    const api = new RestTaskaApi();
    return { api, fetchStub, result: api.getMeta() };
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps every dictionary and keeps codes this build does not know", async () => {
    const { result, fetchStub } = await getMetaWith(200, {
      issueTypes: [{ code: "TASK", name: "Task", selectable: true }, { code: "EPIC", name: "Epic" }],
      priorities: [{ code: "URGENT", name: "Срочный" }],
      linkTypes: [{ code: "BLOCKS", name: "Blocks", selectable: true }],
      notificationTypes: [{ code: "ISSUE_CREATED", name: "Issue created", selectable: true }],
      userStatuses: [{ code: "ACTIVE", name: "Active", selectable: true }],
      actionChannels: [
        { code: "UI", name: "UI", selectable: true },
        { code: "API_TOKEN", name: "API", selectable: true },
        { code: "MCP", name: "MCP", selectable: true },
        { code: "WEBHOOK", name: "Webhook", selectable: true },
      ],
    });

    await expect(result).resolves.toEqual({
      issueTypes: [
        { code: "TASK", name: "Task", selectable: true },
        { code: "EPIC", name: "Epic", selectable: true },
      ],
      priorities: [{ code: "URGENT", name: "Срочный", selectable: true }],
      linkTypes: [{ code: "BLOCKS", name: "Blocks", selectable: true }],
      linkViewTypes: null,
      notificationTypes: [{ code: "ISSUE_CREATED", name: "Issue created", selectable: true }],
      userStatuses: [{ code: "ACTIVE", name: "Active", selectable: true }],
      // Backend TAS-443: every channel, `API_TOKEN` named "API", a new one kept.
      actionChannels: [
        { code: "UI", name: "UI", selectable: true },
        { code: "API_TOKEN", name: "API", selectable: true },
        { code: "MCP", name: "MCP", selectable: true },
        { code: "WEBHOOK", name: "Webhook", selectable: true },
      ],
    });
    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/meta");
  });

  /**
   * Backend #201 (develop `e8a8d316b326`): `selectable` on every pair, `false`
   * for the placeholders and `true` by default — so its absence, on a gateway
   * older than the PR, is `true` — and `linkViewTypes`, spelled with the
   * gRPC prefix and its two placeholders, read the way a link row is.
   */
  it("reads selectable as true unless the row says false, and strips the link view types as a row's are", async () => {
    const { result } = await getMetaWith(200, {
      notificationTypes: [
        { code: "ISSUE_CREATED", name: "Issue created" },
        { code: "UNKNOWN", name: "Unknown", selectable: false },
        { code: "MEMBER_ADDED", name: "Member added", selectable: "no" },
      ],
      linkViewTypes: [
        { code: "ISSUE_LINK_VIEW_TYPE_UNSPECIFIED", name: "Unspecified", selectable: false },
        { code: "ISSUE_LINK_VIEW_TYPE_BLOCKS", name: "Blocks", selectable: true },
        { code: "ISSUE_LINK_VIEW_TYPE_IS_BLOCKED_BY", name: "Is blocked by", selectable: true },
        { code: "UNRECOGNIZED", name: "Unrecognized", selectable: false },
        { code: "SUPERSEDES", name: "Supersedes" },
      ],
    });

    const meta = await result;
    expect(meta.notificationTypes).toEqual([
      { code: "ISSUE_CREATED", name: "Issue created", selectable: true },
      { code: "UNKNOWN", name: "Unknown", selectable: false },
      { code: "MEMBER_ADDED", name: "Member added", selectable: true },
    ]);
    expect(meta.linkViewTypes).toEqual([
      { code: "BLOCKS", name: "Blocks", selectable: true },
      { code: "IS_BLOCKED_BY", name: "Is blocked by", selectable: true },
      { code: "SUPERSEDES", name: "Supersedes", selectable: true },
    ]);
  });

  it("sends no cache mode and no conditional header of its own", async () => {
    const { result, fetchStub } = await getMetaWith(200, { issueTypes: [] });
    await result;
    const init = fetchStub.mock.calls[0][1] ?? {};
    expect(init).not.toHaveProperty("cache");
    const headers = Object.keys((init.headers ?? {}) as Record<string, string>).map((name) => name.toLowerCase());
    expect(headers).not.toContain("if-none-match");
    expect(headers).toContain("authorization");
  });

  it("reads a dictionary that is missing or not a list as absent, and drops rows it cannot use", async () => {
    const { result } = await getMetaWith(200, {
      issueTypes: "TASK",
      priorities: [
        { code: "LOW", name: "Низкий" },
        { code: "", name: "blank" },
        { code: "  ", name: "spaces" },
        { name: "no code" },
        { code: 3, name: "number" },
        null,
        "HIGH",
        { code: "LOW", name: "duplicate" },
        { code: "URGENT" },
        { code: "TRIVIAL", name: 7 },
      ],
      linkTypes: null,
      actionChannels: "MCP",
    });

    await expect(result).resolves.toEqual({
      issueTypes: null,
      priorities: [
        { code: "LOW", name: "Низкий", selectable: true },
        { code: "URGENT", name: "", selectable: true },
        { code: "TRIVIAL", name: "", selectable: true },
      ],
      linkTypes: null,
      linkViewTypes: null,
      notificationTypes: null,
      userStatuses: null,
      // Optional in the contract (backend TAS-443): not a list reads as none.
      actionChannels: [],
    });
  });

  it("answers every dictionary absent for a body that is not an object", async () => {
    const { result } = await getMetaWith(200, "not json at all");
    await expect(result).resolves.toEqual({
      issueTypes: null,
      priorities: null,
      linkTypes: null,
      linkViewTypes: null,
      notificationTypes: null,
      userStatuses: null,
      actionChannels: [],
    });
  });

  it("goes through the session path on a 401, like every other read", async () => {
    window.localStorage.setItem("taska.accessToken", "valid-access");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(401, { code: "UNAUTHENTICATED", message: "Access token expired" })),
    );
    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    await expect(api.getMeta()).rejects.toThrow("Access token expired");
    expect(expired).toHaveBeenCalledTimes(1);
  });
});

/**
 * The people directory and invitations (backend #204, TAS-204, develop
 * `e8a8d316b326`): the query trimmed and never sent short, the page read
 * defensively, and the one write whose HTTP status is part of the answer.
 */
describe("RestTaskaApi people directory and invitations", () => {
  const answer = (status: number, body: unknown, requestId: string | null = null) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (name: string) => (name === "X-Request-Id" ? requestId : null) },
      json: async () => body,
    }) as unknown as Response;

  const apiAnswering = (status: number, body: unknown, requestId: string | null = null) => {
    window.localStorage.setItem("taska.accessToken", "valid-access");
    const fetchStub = vi.fn(async (_input: string, _init?: RequestInit) => answer(status, body, requestId));
    vi.stubGlobal("fetch", fetchStub);
    return { api: new RestTaskaApi(), fetchStub };
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("searches with the trimmed query and the page it was given", async () => {
    const { api, fetchStub } = apiAnswering(200, {
      items: [{ id: "u-1", displayName: "Anna Ivanova", email: "anna@example.com", avatarUrl: null }],
      hasMore: true,
    });

    await expect(api.searchUsers({ query: "  anna ", page: 1, pageSize: 20 })).resolves.toEqual({
      items: [{ id: "u-1", displayName: "Anna Ivanova", email: "anna@example.com", avatarUrl: null }],
      hasMore: true,
    });
    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/users?query=anna&page=1&pageSize=20");
  });

  it.each([["ab"], ["  ab  "], [""], ["👍👍"]])(
    "never sends a query under three code points once trimmed (%j), in auth-service's own words",
    async (query) => {
      const { api, fetchStub } = apiAnswering(200, { items: [], hasMore: false });

      await expect(api.searchUsers({ query })).rejects.toMatchObject({
        code: "INVALID_ARGUMENT",
        status: 400,
        message: DIRECTORY_QUERY_REFUSAL_MESSAGE,
      });
      expect(fetchStub).not.toHaveBeenCalled();
    },
  );

  it("counts code points, not UTF-16 units: three emoji are a query", async () => {
    const { api, fetchStub } = apiAnswering(200, { items: [], hasMore: false });
    await api.searchUsers({ query: "👍👍👍" });
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("reads a page defensively: rows without an id dropped, a blank avatar is none, hasMore only when said", async () => {
    const { api } = apiAnswering(200, {
      items: [
        { id: "u-1", displayName: "Anna", email: "anna@example.com", avatarUrl: "https://store/a.png" },
        { displayName: "No id", email: "x@example.com" },
        { id: "u-2", email: "bare@example.com", avatarUrl: "" },
        null,
      ],
      hasMore: "yes",
    });

    await expect(api.searchUsers({ query: "example" })).resolves.toEqual({
      items: [
        { id: "u-1", displayName: "Anna", email: "anna@example.com", avatarUrl: "https://store/a.png" },
        { id: "u-2", displayName: "", email: "bare@example.com", avatarUrl: null },
      ],
      hasMore: false,
    });
  });

  it("reads created from the HTTP status: 201 is a new account, 200 an existing invitation", async () => {
    const body = {
      userId: "u-9",
      status: "INVITED",
      deliveryQueued: true,
      expiresAt: "2026-10-26T19:00:00Z",
    };
    const created = apiAnswering(201, body);
    await expect(created.api.inviteUser({ email: "new@example.com" })).resolves.toEqual({
      ...body,
      created: true,
    });
    const init = created.fetchStub.mock.calls[0][1];
    expect(created.fetchStub.mock.calls[0][0]).toBe("/api/v1/auth/invitations");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ email: "new@example.com" });

    const again = apiAnswering(200, { ...body, deliveryQueued: false });
    await expect(again.api.inviteUser({ email: "new@example.com", displayName: "  ", resend: false })).resolves.toEqual({
      ...body,
      deliveryQueued: false,
      created: false,
    });
    expect(JSON.parse(String(again.fetchStub.mock.calls[0][1]?.body))).toEqual({ email: "new@example.com" });
  });

  it("sends a name and resend only when they say something", async () => {
    const { api, fetchStub } = apiAnswering(200, { userId: "u", status: "INVITED", deliveryQueued: true, expiresAt: "" });
    await api.inviteUser({ email: "a@b.io", displayName: "Ann", resend: true });
    expect(JSON.parse(String(fetchStub.mock.calls[0][1]?.body))).toEqual({ email: "a@b.io", displayName: "Ann", resend: true });
  });

  it("hands a 429's wait over from details, where a browser can read it", async () => {
    const { api } = apiAnswering(
      429,
      {
        code: "RESOURCE_EXHAUSTED",
        message: "Invitation was sent recently; try again later",
        details: { retryAfterSeconds: "42" },
      },
      "req-429",
    );

    const refusal = await api.inviteUser({ email: "a@b.io", resend: true }).catch((error: unknown) => error);
    expect(refusal).toMatchObject({
      status: 429,
      code: "RESOURCE_EXHAUSTED",
      requestId: "req-429",
      details: { retryAfterSeconds: "42" },
    });
  });
});

/**
 * Project members and the reader's own role (TAS-219), written against backend
 * PR #152 at head `1ad6ffad815d` while it was open — the member route answered
 * 405 on 2026-09-12, and `GET /projects/{id}/membership` answered the
 * static-resource 404. The PR merged into `develop` `1cfe4d79f074` and is
 * deployed: measured on 2026-09-16 without a token, the member route answers
 * 401, and `docs/contract/openapi.yml` carries it and `currentUserRole`. This
 * is the leg the stand runs.
 *
 * Three asymmetries are what they are really for: the array is `members` and
 * not `items`; a member row's `role` is typed as an *open* string because
 * MapStruct's read-side conversion is a generic `.name()` off an enum column
 * — so a role project-service adds later, before this build has a name for
 * it, would arrive verbatim, while `currentUserRole` cannot, because its own
 * mapper returns `null` rather than emit anything unmapped; and `getMembership`
 * is derived from the project read rather than fetched, with no floor under it —
 * a role it cannot read is `null`, not VIEWER (TAS-226).
 */
describe("RestTaskaApi project members", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const project = (extra: Record<string, unknown> = {}) => ({
    id: "project-1",
    projectKey: "TAS",
    name: "Taska Platform",
    createdBy: "user-anna",
    createdAt: "2026-08-01T09:00:00Z",
    updatedAt: "2026-08-01T09:00:00Z",
    archivedAt: null,
    ...extra,
  });

  // The unused parameter is what types `mock.calls[0]`, and the path these
  // cases ask for is half of what they are checking.
  const call = async <T>(body: unknown, invoke: (api: RestTaskaApi) => Promise<T>) => {
    window.localStorage.setItem("taska.accessToken", "valid-access");
    const fetchStub = vi.fn(async (_input: string) => answer(200, body));
    vi.stubGlobal("fetch", fetchStub);
    const result = await invoke(new RestTaskaApi());
    return { result, fetchStub };
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /**
   * `GET /projects/{projectId}/context` (backend #169, TAS-212, merged) — the board's
   * one frame read since TAS-251. Each part goes through its own route's mapper.
   */
  describe("the project context", () => {
    const status = (id: string, statusKey: string, sortOrder: number) => ({
      id,
      statusKey,
      name: statusKey,
      category: statusKey,
      sortOrder,
    });
    const workflow = (id: string) => ({ id, name: id, version: 1, statuses: [status("s1", "TODO", 10)], transitions: [] });

    it("asks the context route and keys the workflows by the types it lists, dropping a type it cannot name", async () => {
      const { result, fetchStub } = await call(
        {
          project: project({ currentUserRole: "MEMBER" }),
          members: [],
          labels: [],
          workflows: [
            { issueType: "BUG", workflow: workflow("bug") },
            { issueType: null, workflow: workflow("unknown") },
            { issueType: "TASK", workflow: workflow("task") },
          ],
        },
        (api) => api.getProjectContext("project-1"),
      );

      expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/projects/project-1/context");
      expect(fetchStub).toHaveBeenCalledTimes(1);
      expect(result.role).toBe("MEMBER");
      expect(Object.keys(result.workflows).sort()).toEqual(["BUG", "TASK"]);
      expect(result.workflows.TASK).toEqual(workflow("task"));
      expect(result.workflows.STORY).toBeUndefined();
    });

    // TAS-173: a type this build has no name for still keys its workflow — that
    // workflow is where its issues' columns come from. Only a type that is not
    // there at all is dropped, and a key spelled like a prototype member is a
    // key like any other.
    it("keeps the workflow of a type this build does not know, and drops only one with no type", async () => {
      const { result } = await call(
        {
          project: project({ currentUserRole: "MEMBER" }),
          members: [],
          labels: [],
          workflows: [
            { issueType: "EPIC", workflow: workflow("epic") },
            { issueType: "", workflow: workflow("blank") },
            { issueType: 4, workflow: workflow("number") },
            { issueType: "__proto__", workflow: workflow("proto") },
            { issueType: "TASK", workflow: workflow("task") },
          ],
        },
        (api) => api.getProjectContext("project-1"),
      );

      expect(Object.keys(result.workflows)).toEqual(["EPIC", "__proto__", "TASK"]);
      expect(result.workflows.EPIC).toEqual(workflow("epic"));
      expect(Object.getPrototypeOf(result.workflows)).toBe(Object.prototype);
      expect(Object.hasOwn(result.workflows, "__proto__")).toBe(true);
    });

    it("answers no workflows at all for a project that allows no type", async () => {
      const { result } = await call(
        { project: project({ currentUserRole: "ADMIN" }), members: [], labels: [], workflows: [] },
        (api) => api.getProjectContext("project-1"),
      );
      expect(result.workflows).toEqual({});
    });

    it("maps members as the member route does — blank names unnamed, name order, addedAt kept — and labels to three fields", async () => {
      const { result } = await call(
        {
          project: project({ currentUserRole: "ADMIN" }),
          members: [
            { userId: "user-ghost", role: "MEMBER", displayName: "", email: "", avatar: null, addedAt: "2026-08-02T09:00:00Z" },
            { userId: "user-mark", role: "MEMBER", displayName: "Mark Ruiz", email: "mark@example.com", avatar: null },
            { userId: "user-anna", role: "ADMIN", displayName: "Anna Ivanova", email: "anna@example.com" },
          ],
          labels: [{ id: "label-1", name: "backend", color: "#4f7cf0" }],
          workflows: [],
        },
        (api) => api.getProjectContext("project-1"),
      );

      expect(result.members.map((member) => member.userId)).toEqual(["user-anna", "user-mark", "user-ghost"]);
      expect(result.members[2]).toEqual({ userId: "user-ghost", role: "MEMBER", addedAt: "2026-08-02T09:00:00Z" });
      expect(result.labels).toEqual([{ id: "label-1", name: "backend", color: "#4f7cf0" }]);
    });

    it("states no role, rather than a floor, when the project carries none", async () => {
      const { result } = await call(
        { project: project(), members: [], labels: [], workflows: [] },
        (api) => api.getProjectContext("project-1"),
      );
      expect(result.role).toBeNull();
    });
  });

  it("unwraps `members`, not `items`, and asks the route the PR adds", async () => {
    const { result, fetchStub } = await call(
      {
        members: [
          { userId: "user-anna", role: "ADMIN", displayName: "Anna Ivanova", email: "anna@example.com" },
          { userId: "user-mark", role: "MEMBER", displayName: "Mark Ruiz", email: "mark@example.com" },
        ],
      },
      (api) => api.listMembers("project-1"),
    );

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/projects/project-1/members");
    expect(result).toEqual([
      {
        userId: "user-anna",
        role: "ADMIN",
        user: { displayName: "Anna Ivanova", email: "anna@example.com", avatarUrl: null },
      },
      {
        userId: "user-mark",
        role: "MEMBER",
        user: { displayName: "Mark Ruiz", email: "mark@example.com", avatarUrl: null },
      },
    ]);
  });

  // The server's order is stable, by `user_id`, which is not an order a UI
  // wants (see `listMembers`'s own doc), so these pin the client-side name sort
  // rather than the wire order.
  it("sorts by display name rather than the order the response body used", async () => {
    const { result } = await call(
      {
        members: [
          { userId: "user-mark", role: "MEMBER", displayName: "Mark Ruiz", email: "mark@example.com" },
          { userId: "user-anna", role: "ADMIN", displayName: "Anna Ivanova", email: "anna@example.com" },
        ],
      },
      (api) => api.listMembers("project-1"),
    );

    expect(result.map((member) => member.userId)).toEqual(["user-anna", "user-mark"]);
  });

  it("puts a row with no name after every named row", async () => {
    const { result } = await call(
      {
        members: [
          { userId: "user-ghost", role: "MEMBER" },
          { userId: "user-anna", role: "ADMIN", displayName: "Anna Ivanova", email: "anna@example.com" },
        ],
      },
      (api) => api.listMembers("project-1"),
    );

    expect(result.map((member) => member.userId)).toEqual(["user-anna", "user-ghost"]);
  });

  it("reads a deleted account's row as its role and the mark — no name, address or picture, whatever came (TAS-529)", async () => {
    const { result } = await call(
      {
        members: [
          {
            userId: "user-sofia",
            role: "ADMIN",
            displayName: "Deleted user",
            email: "sofia@example.com",
            avatar: { downloadUrl: "https://store.example/sofia.png" },
            addedAt: "2026-06-01T09:00:00Z",
            deleted: true,
          },
          // Only `true` is the mark: a row merely called so is a person.
          { userId: "user-dee", role: "MEMBER", displayName: "Deleted user", email: "dee@example.com", deleted: "true" },
        ],
      },
      (api) => api.listMembers("project-1"),
    );

    expect(result).toEqual([
      { userId: "user-dee", role: "MEMBER", user: { displayName: "Deleted user", email: "dee@example.com", avatarUrl: null } },
      { userId: "user-sofia", role: "ADMIN", addedAt: "2026-06-01T09:00:00Z", deleted: true },
    ]);
  });

  it("tiebreaks on userId, so two nameless rows and two same-named rows both land in one order", async () => {
    const { result } = await call(
      {
        members: [
          { userId: "user-b", role: "MEMBER" },
          { userId: "user-a", role: "MEMBER" },
          { userId: "user-z", role: "MEMBER", displayName: "Anna Ivanova" },
          { userId: "user-y", role: "MEMBER", displayName: "Anna Ivanova" },
        ],
      },
      (api) => api.listMembers("project-1"),
    );

    expect(result.map((member) => member.userId)).toEqual(["user-y", "user-z", "user-a", "user-b"]);
  });

  it("tiebreaks on userId even when two distinct names collate equal, e.g. NFC vs NFD of the same accent", async () => {
    // `"\u00e9x"` is one precomposed code point for an accented e, followed
    // by "x"; `"e\u0301x"` reaches the same accented e by combining a plain
    // "e" with a combining acute accent, then "x". Different strings by
    // `===` (length 2 versus 3), but `localeCompare` calls them equal, which
    // used to return 0 straight out of the name branch and strand these two
    // on wire order instead of reaching the `userId` tiebreak below.
    const { result } = await call(
      {
        members: [
          { userId: "user-b", role: "MEMBER", displayName: "e\u0301x" },
          { userId: "user-a", role: "MEMBER", displayName: "\u00e9x" },
        ],
      },
      (api) => api.listMembers("project-1"),
    );

    expect(result.map((member) => member.userId)).toEqual(["user-a", "user-b"]);
  });

  it("reads `items` as nothing, because that is not what this response is called", async () => {
    const { result } = await call(
      { items: [{ userId: "user-anna", role: "ADMIN", displayName: "Anna Ivanova" }] },
      (api) => api.listMembers("project-1"),
    );

    expect(result).toEqual([]);
  });

  it("answers an empty list for a 200 that carries no `members` key at all", async () => {
    const { result } = await call({}, (api) => api.listMembers("project-1"));

    expect(result).toEqual([]);
  });

  it.each([
    ["the proto zero value, defensive rather than reachable through this column today", "UNSPECIFIED"],
    ["a role this build has never heard of", "OWNER"],
    ["a number where a string was promised", 7],
    ["an explicit null", null],
    ["nothing at all", undefined],
  ])("lands a member role of %s as null rather than passing it up", async (_case, role) => {
    const { result } = await call(
      { members: [{ userId: "user-anna", role, displayName: "Anna Ivanova", email: "anna@example.com" }] },
      (api) => api.listMembers("project-1"),
    );

    expect(result).toEqual([
      {
        userId: "user-anna",
        role: null,
        user: { displayName: "Anna Ivanova", email: "anna@example.com", avatarUrl: null },
      },
    ]);
  });

  it("keeps a row the server did not name, with no `user` to draw a blank from", async () => {
    const { result } = await call(
      { members: [{ userId: "user-ghost", role: "MEMBER", email: "ghost@example.com" }] },
      (api) => api.listMembers("project-1"),
    );

    // The id survives — it is what an avatar colour and a watcher lookup are
    // keyed on — but `user` is absent, so every screen takes its own
    // unknown-person path instead of drawing an empty name.
    expect(result).toEqual([{ userId: "user-ghost", role: "MEMBER", user: undefined }]);
  });

  it("drops a row with no `userId`, because there is nothing to key a picker option on", async () => {
    // Not reachable off `ProjectMemberDetailsDto` as backend PR #152 builds it,
    // where `userId` is the join key — this pins the mapper's own refusal to
    // invent one, not a shape anyone has observed the gateway send.
    const { result } = await call(
      {
        members: [
          { role: "MEMBER", displayName: "No Id At All" },
          { userId: "user-anna", role: "ADMIN", displayName: "Anna Ivanova", email: "anna@example.com" },
        ],
      },
      (api) => api.listMembers("project-1"),
    );

    expect(result).toEqual([
      {
        userId: "user-anna",
        role: "ADMIN",
        // `null`, not absent: the row carried no avatar and the row is where
        // the question is answered, inline (TAS-220).
        user: { displayName: "Anna Ivanova", email: "anna@example.com", avatarUrl: null },
      },
    ]);
  });

  it("treats a blank display name as no name rather than as a name", async () => {
    const { result } = await call(
      { members: [{ userId: "user-ghost", role: "MEMBER", displayName: "   ", email: "ghost@example.com" }] },
      (api) => api.listMembers("project-1"),
    );

    expect(result[0]?.user).toBeUndefined();
  });

  it("takes the avatar's download link off the row and nothing else, and carries neither addedAt nor addedBy", async () => {
    // TAS-220 picks up what TAS-219 deliberately left: `AvatarDto` is declared
    // on the row with a presigned `downloadUrl`, and reading it here is what
    // makes a board of faces one request rather than one per person. The
    // server fills it since TAS-225 (see `RestProjectMember`). The other six
    // fields stay dropped — none of them is drawn, and `createdAt` among them
    // is declared and never populated. The two timestamps are not on
    // `ProjectMemberDetailsDto` at all.
    const { result } = await call(
      {
        members: [
          {
            userId: "user-anna",
            role: "ADMIN",
            displayName: "Anna Ivanova",
            email: "anna@example.com",
            avatar: {
              id: "avatar-1",
              objectKey: "avatars/anna.png",
              fileName: "anna.png",
              contentType: "image/png",
              sizeBytes: 2048,
              downloadUrl: "https://example.invalid/anna.png",
            },
          },
        ],
      },
      (api) => api.listMembers("project-1"),
    );

    expect(result[0]).not.toHaveProperty("avatar");
    expect(result[0]?.addedAt).toBeUndefined();
    expect(result[0]?.addedBy).toBeUndefined();
    expect(result[0]?.user).toEqual({
      displayName: "Anna Ivanova",
      email: "anna@example.com",
      avatarUrl: "https://example.invalid/anna.png",
    });
  });

  it("reads a row whose avatar is null, or whose avatar carries no link, as no avatar", async () => {
    // Two shapes the schema allows and one answer, because both mean the same
    // thing to a reader — and `""` matters more than it looks: an empty string
    // in an `<img src>` re-requests the current document.
    const { result } = await call(
      {
        members: [
          { userId: "user-anna", role: "ADMIN", displayName: "Anna Ivanova", email: "a@example.com", avatar: null },
          { userId: "user-mark", role: "MEMBER", displayName: "Mark Lee", email: "m@example.com", avatar: {} },
          {
            userId: "user-sofia",
            role: "MEMBER",
            displayName: "Sofia Reyes",
            email: "s@example.com",
            avatar: { downloadUrl: "" },
          },
        ],
      },
      (api) => api.listMembers("project-1"),
    );

    expect(result.map((member) => member.user?.avatarUrl)).toEqual([null, null, null]);
  });

  it("drops a picture the server gave no name to, rather than drawing a face over Unknown", async () => {
    const { result } = await call(
      {
        members: [
          { userId: "user-ghost", role: "MEMBER", avatar: { downloadUrl: "https://example.invalid/ghost.png" } },
        ],
      },
      (api) => api.listMembers("project-1"),
    );

    // The avatar rides inside `user`, so it shares its condition. Every screen
    // reads `member.user` to choose between drawing a person and taking its own
    // unknown-person path, and a face over "Unknown" would claim an identity
    // the response never stated.
    expect(result[0]?.user).toBeUndefined();
  });

  it("derives the membership from the project read, and never asks for /membership", async () => {
    const { result, fetchStub } = await call(project({ currentUserRole: "ADMIN" }), (api) =>
      api.getMembership("project-1"),
    );

    expect(result).toEqual({ role: "ADMIN", isMember: true, projectExists: true });
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/projects/project-1");
    expect(String(fetchStub.mock.calls[0][0])).not.toContain("membership");
  });

  it.each([
    ["MEMBER" as const],
    ["VIEWER" as const],
  ])("passes %s through as the role the server stated", async (role) => {
    const { result } = await call(project({ currentUserRole: role }), (api) => api.getMembership("project-1"));

    expect(result.role).toBe(role);
  });

  it.each([
    ["the key is absent, as it was before TAS-137 deployed", {}],
    ["the field is explicitly null", { currentUserRole: null }],
    ["the value is one this build does not recognise", { currentUserRole: "UNSPECIFIED" }],
  ])("answers no role, rather than VIEWER, when %s", async (_case, extra) => {
    const { result } = await call(project(extra), (api) => api.getMembership("project-1"));

    // Resolved, not rejected: the read answered, so nothing here is a failure to
    // retry or classify. And `null`, not the VIEWER it used to be floored to —
    // VIEWER is a permission the server states, and this answer states none. The
    // board draws the two differently (TAS-226).
    expect(result).toEqual({ role: null, isMember: true, projectExists: true });
  });

  it("rejects rather than reporting a false absence when the project read is refused", async () => {
    window.localStorage.setItem("taska.accessToken", "valid-access");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(403, { code: "PERMISSION_DENIED", message: "Not a member of this project" })),
    );

    // `isMember: false` is not an answer this method can give: the project read
    // is membership-checked, so a refusal *is* the answer and the board draws
    // §4.18 from the rejection.
    await expect(new RestTaskaApi().getMembership("project-1")).rejects.toThrow("Not a member of this project");
  });
});

/**
 * Creating, editing and archiving a project (TAS-148, TAS-149), backend PRs
 * #155 and #159 as merged — both deployed, answering 401 without a token on
 * 2026-10-23 where they answered 405 before.
 *
 * What the edit cases are really about is the body: which keys are on it and
 * which are not. Absent is "keep", an explicit `null` is "clear", so an extra
 * key is a change nobody asked for, a missing one is a change that silently
 * does not happen, and a `null` that went missing is a clear that did not.
 */
describe("RestTaskaApi project writes", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (name: string) => (name === "X-Request-Id" ? "req-1" : null) },
      json: async () => body,
    }) as unknown as Response;

  const project = (extra: Record<string, unknown> = {}) => ({
    id: "project-1",
    projectKey: "TAS",
    name: "Taska Platform",
    createdBy: "user-anna",
    createdAt: "2026-08-01T09:00:00Z",
    updatedAt: "2026-08-01T09:00:00Z",
    archivedAt: null,
    description: null,
    color: null,
    ...extra,
  });

  const call = async <T>(body: unknown, invoke: (api: RestTaskaApi) => Promise<T>, status = 200) => {
    window.localStorage.setItem("taska.accessToken", "valid-access");
    const fetchStub = vi.fn(async (_input: string, _init?: RequestInit) => answer(status, body));
    vi.stubGlobal("fetch", fetchStub);
    const result = await invoke(new RestTaskaApi());
    return { result, fetchStub };
  };

  /** The body as the gateway would parse it, which is what every case here reads. */
  const sentBody = (fetchStub: { mock: { calls: unknown[][] } }) =>
    JSON.parse(String((fetchStub.mock.calls[0][1] as RequestInit).body));

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the description and the colour on create, which it used to drop", async () => {
    // Until TAS-148 this method sent `projectKey` and `name` and nothing else,
    // so the create form's Description box reached no server at all.
    const { fetchStub } = await call(project(), (api) =>
      api.createProject({ projectKey: "NEW", name: "New Thing", description: "Why it exists", color: "#0052cc" }),
    );

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/projects");
    expect(sentBody(fetchStub)).toEqual({
      projectKey: "NEW",
      name: "New Thing",
      description: "Why it exists",
      color: "#0052cc",
    });
  });

  it("omits both rather than sending them empty when the caller left them out", async () => {
    const { fetchStub } = await call(project(), (api) => api.createProject({ projectKey: "NEW", name: "New Thing" }));

    expect(sentBody(fetchStub)).toEqual({ projectKey: "NEW", name: "New Thing" });
  });

  it("lets a 404 on the project list reach the caller instead of reading it as no projects", async () => {
    // TAS-207: the empty list is `200 { items: [] }` now, so a 404 is a real
    // failure and is no longer folded into `[]`.
    await expect(
      call({ code: "NOT_FOUND", message: "Projects not found" }, (api) => api.listProjects(), 404),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("reads an empty project list as an empty list", async () => {
    const { result } = await call({ items: [], deletions: [] }, (api) => api.listProjects());

    expect(result).toEqual([]);
  });

  // TAS-592 (§4.59 R9): `deletions` is required (the contract; `ProjectMapper.java:88` sets it in both builds).
  it("reads the list's deletions with it, one request; without a deletions list the answer is broken", async () => {
    const wire = {
      items: [],
      deletions: [
        { projectId: "p-1", projectKey: "WEB", name: "Website", operationId: "op-1", state: "RUNNING" },
        { projectId: "p-2", projectKey: "MOB", operationId: "op-2", state: "RUNNING", failureCode: "DEPENDENCY_UNAVAILABLE" },
        { projectId: "p-3", projectKey: "OPS", operationId: "op-3", state: "MANUAL_REVIEW", failureCode: "INVALID_STATE" },
        { projectId: "p-4", projectKey: "NEW", operationId: "op-4", state: "PAUSED" },
        { projectId: "p-5", operationId: "op-5", state: "RUNNING" },
      ],
    };
    const { result, fetchStub } = await call(wire, (api) => api.listProjectsWithDeletions());
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      items: [],
      deletions: [
        { projectId: "p-1", projectKey: "WEB", name: "Website", operationId: "op-1", state: "RUNNING", failureCode: null },
        { projectId: "p-2", projectKey: "MOB", name: null, operationId: "op-2", state: "RUNNING", failureCode: "DEPENDENCY_UNAVAILABLE" },
        { projectId: "p-3", projectKey: "OPS", name: null, operationId: "op-3", state: "MANUAL_REVIEW", failureCode: "INVALID_STATE" },
      ],
    });
    for (const body of [{ items: [] }, { items: [], deletions: null }, { items: [], deletions: {} }]) {
      await expect(call(body, (api) => api.listProjects())).rejects.toMatchObject({ name: "MalformedProjectListError" });
    }
  });

  it("PATCHes the project path with only the fields it was given", async () => {
    const { result, fetchStub } = await call(project({ name: "Taska Core" }), (api) =>
      api.updateProject("project-1", { name: "Taska Core" }),
    );

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/projects/project-1");
    expect((fetchStub.mock.calls[0][1] as RequestInit).method).toBe("PATCH");
    expect(sentBody(fetchStub)).toEqual({ name: "Taska Core" });
    expect(result.name).toBe("Taska Core");
  });

  it("sends an empty description as written", async () => {
    // The test for "named" is `!== undefined`, not truthiness. The server
    // stores a blank description as `null`; whether to send one is the
    // caller's call, and this leg does not tidy it away.
    const { fetchStub } = await call(project(), (api) => api.updateProject("project-1", { description: "" }));

    expect(sentBody(fetchStub)).toEqual({ description: "" });
  });

  it("sends an explicit null colour, because that is what clears one", async () => {
    const { fetchStub } = await call(project(), (api) => api.updateProject("project-1", { color: null }));

    // Exactly this body: the key present and holding `null`.
    expect(String((fetchStub.mock.calls[0][1] as RequestInit).body)).toBe('{"color":null}');
  });

  it("sends an explicit null description, because that is what clears one", async () => {
    const { fetchStub } = await call(project(), (api) => api.updateProject("project-1", { description: null }));

    expect(String((fetchStub.mock.calls[0][1] as RequestInit).body)).toBe('{"description":null}');
  });

  it("sends nothing at all for a body with nothing in it", async () => {
    // A 200 on the server, not a 400 — the service logs "nothing to update".
    // The UI declines to spend the request; this leg does not have to.
    const { fetchStub } = await call(project(), (api) => api.updateProject("project-1", {}));

    expect(sentBody(fetchStub)).toEqual({});
    // And no `null` invented for the keys the caller left out — that would clear them.
    expect(String((fetchStub.mock.calls[0][1] as RequestInit).body)).toBe("{}");
  });

  it("reports a 403 as the refusal it is, with the server's own words", async () => {
    window.localStorage.setItem("taska.accessToken", "valid-access");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(403, { code: "PERMISSION_DENIED", message: "Only a project admin can update a project" })),
    );

    const failure = await new RestTaskaApi()
      .updateProject("project-1", { name: "Nope" })
      .catch((error: unknown) => error);

    // Not "you are signed out": this route refuses a non-member and a member
    // below ADMIN with the same `PERMISSION_DENIED`, and the session is fine.
    expect(isMissingOrForbidden(failure)).toBe(true);
    expect(isConflict(failure)).toBe(false);
    expect((failure as Error).message).toBe("Only a project admin can update a project");
  });

  it("recognises the concurrent-edit 409 as a conflict rather than a bad request", async () => {
    // `ABORTED` on the server, mapped to 409 by `RestErrorMapper`. Both arms of
    // `isConflict` match it, which is what lets the dialog say "retry" instead
    // of "the gateway would not accept this".
    window.localStorage.setItem("taska.accessToken", "valid-access");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        answer(409, {
          code: "ABORTED",
          message: "Project was concurrently modified by another request, please retry",
        }),
      ),
    );

    const failure = await new RestTaskaApi()
      .updateProject("project-1", { name: "Nope" })
      .catch((error: unknown) => error);

    expect(isConflict(failure)).toBe(true);
    expect(isMissingOrForbidden(failure)).toBe(false);
    expect((failure as Error).message).toMatch(/concurrently modified/);
  });

  it("archives with a DELETE on the project path, no body, and answers the row", async () => {
    const archivedAt = "2026-10-23T10:00:00Z";
    const { result, fetchStub } = await call(project({ archivedAt, currentUserRole: "ADMIN" }), (api) =>
      api.archiveProject("project-1"),
    );

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/projects/project-1");
    const init = fetchStub.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe("DELETE");
    expect(init.body).toBeUndefined();
    expect(result).toMatchObject({ id: "project-1", archivedAt, currentUserRole: "ADMIN" });
  });

  it("carries an archived project's refusal with its reason and its request id", async () => {
    // What every write of an archived project answers (backend PR #159 as
    // merged). `details.reason` is what the UI keys on, never the sentence.
    const failure = await call(
      { code: "FAILED_PRECONDITION", message: "Project is archived", details: { reason: "PROJECT_ARCHIVED" } },
      (api) => api.updateProject("project-1", { name: "Too late" }),
      400,
    ).catch((error: unknown) => error);

    expect(apiErrorFacts(failure)).toMatchObject({
      status: 400,
      code: "FAILED_PRECONDITION",
      message: "Project is archived",
      requestId: "req-1",
      details: { reason: "PROJECT_ARCHIVED" },
    });
    expect(isProjectArchived(failure)).toBe(true);
    expect(isMissingOrForbidden(failure)).toBe(false);
  });

  it("carries a null description and a null colour through untouched", async () => {
    // Both are `nullable: true` on `ProjectResponseDto`, and the api-gateway
    // sets no Jackson inclusion override — so a project with neither arrives
    // carrying both keys with `null` in them, not missing.
    const { result } = await call(project(), (api) => api.updateProject("project-1", { name: "Taska" }));

    expect(result.description).toBeNull();
    expect(result.color).toBeNull();
  });
});

/**
 * Issue links (TAS-157). The contract asks for `linkType` (a closed enum) and
 * answers with `viewLinkType` (another enum, prefixed, since backend PR #200).
 * These cases pin that asymmetry in place — the request must not drift to the
 * response's spelling, and the response must survive a value this build has
 * never heard of, because the inverse of a `BLOCKS` seen from the other end is
 * exactly such a value.
 */
describe("RestTaskaApi issue links", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const link = (extra: Record<string, unknown> = {}) => ({
    id: "link-1",
    projectId: "project-1",
    sourceIssueId: "issue-1",
    targetIssueId: "issue-2",
    viewLinkType: "BLOCKS",
    createdBy: "user-1",
    createdAt: "2026-06-19T09:10:00Z",
    ...extra,
  });

  // The parameters exist so `mock.calls[0]` is typed: the path and the init are
  // what these cases assert on.
  const stubFetch = (body: unknown, status = 200) => {
    const fetchStub = vi.fn(async (_input: string, _init?: { method?: string; body?: string }) =>
      answer(status, body),
    );
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the list from the issue-scoped path", async () => {
    const fetchStub = stubFetch({ items: [link()] });

    const links = await new RestTaskaApi().listIssueLinks("project-1", "issue-1");

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/issues/issue-1/links");
    expect(fetchStub.mock.calls[0][1]).toMatchObject({ method: "GET" });
    expect(links).toEqual([
      {
        id: "link-1",
        projectId: "project-1",
        sourceIssueId: "issue-1",
        targetIssueId: "issue-2",
        viewLinkType: "BLOCKS",
        createdBy: "user-1",
        createdAt: "2026-06-19T09:10:00Z",
        // The list route resolves no target; only the detail read does (TAS-214).
        target: null,
      },
    ]);
  });

  it("passes an unknown viewLinkType through instead of dropping or coercing the link", async () => {
    stubFetch({ items: [link({ viewLinkType: "IS_BLOCKED_BY" }), link({ id: "link-2", viewLinkType: "SUPERSEDES" })] });

    const links = await new RestTaskaApi().listIssueLinks("project-1", "issue-2");

    // The response field is not the request enum, and narrowing it to one would
    // throw away the values that make it worth having.
    expect(links.map((item) => item.viewLinkType)).toEqual(["IS_BLOCKED_BY", "SUPERSEDES"]);
  });

  it("strips the protobuf prefix the gateway sends, and reads the two non-relations as none", async () => {
    // `IssueMapper` writes the proto enum's `.name()` (backend `60d62ee`), so
    // the wire carries `ISSUE_LINK_VIEW_TYPE_IS_BLOCKED_BY`. `UNSPECIFIED` is
    // the zero value with its prefix gone; `UNRECOGNIZED` is what `.name()`
    // answers for a number the gateway does not know, and has no prefix.
    stubFetch({
      items: [
        link({ viewLinkType: "ISSUE_LINK_VIEW_TYPE_IS_BLOCKED_BY" }),
        link({ id: "link-2", viewLinkType: "ISSUE_LINK_VIEW_TYPE_UNSPECIFIED" }),
        link({ id: "link-3", viewLinkType: "UNSPECIFIED" }),
        link({ id: "link-4", viewLinkType: "UNRECOGNIZED" }),
        link({ id: "link-5", viewLinkType: "" }),
        link({ id: "link-6", viewLinkType: "ISSUE_LINK_VIEW_TYPE_SUPERSEDES" }),
      ],
    });

    const links = await new RestTaskaApi().listIssueLinks("project-1", "issue-1");

    expect(links.map((item) => item.viewLinkType)).toEqual(["IS_BLOCKED_BY", "", "", "", "", "SUPERSEDES"]);
    expect(links.map((item) => issueLinkTypeLabel(item.viewLinkType))).toEqual([
      "Is blocked by",
      "Linked",
      "Linked",
      "Linked",
      "Linked",
      // As it came (TAS-173): no longer humanised to a word the server never sent.
      "SUPERSEDES",
    ]);
  });

  it("survives a link that states no relation at all", async () => {
    stubFetch({ items: [link({ viewLinkType: undefined }), link({ id: "link-2", viewLinkType: 7 })] });

    const links = await new RestTaskaApi().listIssueLinks("project-1", "issue-1");

    // Nothing in `IssueLinkResponseDto` is `required`, so an absent or
    // non-string value is a shape the contract permits. It becomes "no relation
    // stated", never a relation we made up.
    expect(links.map((item) => item.viewLinkType)).toEqual(["", ""]);
    expect(links).toHaveLength(2);
  });

  it("treats a response with no items as an empty list", async () => {
    stubFetch({});

    await expect(new RestTaskaApi().listIssueLinks("project-1", "issue-1")).resolves.toEqual([]);
  });

  it("posts targetIssueId and linkType — the request spelling, not the response one", async () => {
    const fetchStub = stubFetch(link({ viewLinkType: "DUPLICATES" }), 201);

    const created = await new RestTaskaApi().createIssueLink("project-1", "issue-1", {
      targetIssueId: "issue-2",
      linkType: "DUPLICATES",
    });

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/issues/issue-1/links");
    const request = fetchStub.mock.calls[0][1];
    expect(request?.method).toBe("POST");
    expect(JSON.parse(String(request?.body))).toEqual({ targetIssueId: "issue-2", linkType: "DUPLICATES" });
    expect(created.viewLinkType).toBe("DUPLICATES");
  });

  it("deletes a link at the contract's path and expects no body", async () => {
    const fetchStub = stubFetch(undefined, 204);

    await expect(new RestTaskaApi().deleteIssueLink("project-1", "issue-1", "link-1")).resolves.toBeUndefined();

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/issues/issue-1/links/link-1");
    expect(fetchStub.mock.calls[0][1]).toMatchObject({ method: "DELETE" });
  });

  it("escapes the issue and link ids rather than letting them reshape the path", async () => {
    const fetchStub = stubFetch(undefined, 204);

    await new RestTaskaApi().deleteIssueLink("project-1", "../../issues", "../links");

    expect(String(fetchStub.mock.calls[0][0])).not.toContain("/../");
  });
});

/**
 * The read-only admin endpoints (TAS-155). The filter syntax is the part worth
 * pinning: the contract specifies it in prose and a free-form
 * `additionalProperties` object, so nothing validates it and a drift would
 * silently return the wrong rows rather than fail.
 */
describe("RestTaskaApi read-only admin", () => {
  // `_input` exists only so the stubs below declare the parameter they are
  // asserted on; without it `mock.calls[0][0]` is not typed.
  const answer = (body: unknown, _input?: string) =>
    ({
      status: 200,
      ok: true,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const rowsBody = {
    data: [{ id: "1", email: "a@example.com" }],
    pagination: { currentPage: 2, pageSize: 20, totalRows: 41, totalPages: 3, hasNext: true, hasPrev: true },
    meta: { service: "auth", table: "users", columns: ["id", "email"], sortableColumns: ["id"], filterableColumns: [] },
  };

  /** Runs a query and hands back the URL that actually went out. */
  const urlFor = async (query: Parameters<RestTaskaApi["listAdminRows"]>[0], body: unknown = rowsBody) => {
    const fetchStub = vi.fn(async (input: string) => answer(body, input));
    vi.stubGlobal("fetch", fetchStub);
    await new RestTaskaApi().listAdminRows(query);
    return new URL(fetchStub.mock.calls[0][0], "http://localhost");
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks for the catalog at the contract's path", async () => {
    const fetchStub = vi.fn(async (input: string) => answer({ services: [] }, input));
    vi.stubGlobal("fetch", fetchStub);

    await expect(new RestTaskaApi().getAdminCatalog()).resolves.toEqual({ services: [] });
    // `/readonly/catalog` since backend b22a2e0 (TAS-103). The old
    // `/readonly/metadata` 404s, which took the whole admin area down with it —
    // this endpoint is the first call the section makes.
    expect(fetchStub.mock.calls[0][0]).toContain("/readonly/catalog");
    expect(fetchStub.mock.calls[0][0]).not.toContain("/readonly/metadata");
  });

  it("renames the wire's `data` to `rows` and passes pagination and meta through", async () => {
    const fetchStub = vi.fn(async () => answer(rowsBody));
    vi.stubGlobal("fetch", fetchStub);

    const result = await new RestTaskaApi().listAdminRows({ service: "auth", table: "users" });

    expect(result.rows).toEqual([{ id: "1", email: "a@example.com" }]);
    expect(result.pagination.totalRows).toBe(41);
    expect(result.meta.columns).toEqual(["id", "email"]);
  });

  it("survives a response that omits data and the meta lists", async () => {
    const result = await (async () => {
      const fetchStub = vi.fn(async () =>
        answer({ pagination: rowsBody.pagination, meta: { service: "auth", table: "users" } }),
      );
      vi.stubGlobal("fetch", fetchStub);
      return new RestTaskaApi().listAdminRows({ service: "auth", table: "users" });
    })();

    // Nothing declares these required in the contract, and a table cannot draw
    // a header from `undefined`.
    expect(result.rows).toEqual([]);
    expect(result.meta.columns).toEqual([]);
    expect(result.meta.sortableColumns).toEqual([]);
    expect(result.meta.filterableColumns).toEqual([]);
  });

  it("puts the service and table in the path and the paging in the query", async () => {
    const url = await urlFor({ service: "auth", table: "users", page: 2, pageSize: 20 });

    expect(url.pathname).toContain("/readonly/auth/users");
    // The wire is 0-based, the domain and the URL are not: page 2 of the
    // console is `page=1` on the gateway.
    expect(url.searchParams.get("page")).toBe("1");
    expect(url.searchParams.get("pageSize")).toBe("20");
  });

  it("sends the first page as 0 and never sends a negative one", async () => {
    // `page=0` used to be a 400 and is now the default. The conversion lives
    // here alone, so it is pinned here alone.
    expect((await urlFor({ service: "auth", table: "users", page: 1 })).searchParams.get("page")).toBe("0");
    // Nothing should produce this — `readViewState` clamps to 1 — but a
    // negative page on the wire is a 400 that costs the reader the whole table.
    expect((await urlFor({ service: "auth", table: "users", page: 0 })).searchParams.get("page")).toBe("0");
    expect((await urlFor({ service: "auth", table: "users" })).searchParams.has("page")).toBe(false);
  });

  it("moves the answered page back onto the domain's 1-based count", async () => {
    const fetchStub = vi.fn(async () =>
      answer({
        data: [{ id: "1" }],
        // The gateway's second page.
        pagination: { currentPage: 1, pageSize: 20, totalRows: 41, totalPages: 3, hasNext: true, hasPrev: true },
        meta: { service: "auth", table: "users" },
      }),
    );
    vi.stubGlobal("fetch", fetchStub);

    const result = await new RestTaskaApi().listAdminRows({ service: "auth", table: "users", page: 2 });

    // The pager, the URL and everything above this line count from 1.
    expect(result.pagination.currentPage).toBe(2);
    // Basis-independent, so they arrive exactly as stated.
    expect(result.pagination.hasPrev).toBe(true);
    expect(result.pagination.hasNext).toBe(true);
    expect(result.pagination.totalPages).toBe(3);
  });

  // `null + 1` is 1, so a null here used to read as the first page: "Page 1 of
  // 5" printed over page 3's rows, with Next then stepping to 2. Nothing in the
  // contract forbids the null — none of the pagination fields is required — and
  // every sibling field already treats absent and null the same.
  it("does not read a null page number as the first page", async () => {
    const fetchStub = vi.fn(async () =>
      answer({
        data: [{ id: "1" }],
        pagination: { currentPage: null, pageSize: 20, totalRows: 41, totalPages: 3, hasNext: true, hasPrev: true },
        meta: { service: "auth", table: "users" },
      }),
    );
    vi.stubGlobal("fetch", fetchStub);

    const result = await new RestTaskaApi().listAdminRows({ service: "auth", table: "users", page: 3 });

    // The page we asked for, which is the only thing anyone knows here.
    expect(result.pagination.currentPage).toBe(3);
  });

  it("sends order only alongside a sort column", async () => {
    const sorted = await urlFor({ service: "auth", table: "users", sort: "email", order: "desc" });
    expect(sorted.searchParams.get("sort")).toBe("email");
    expect(sorted.searchParams.get("order")).toBe("desc");

    const unsorted = await urlFor({ service: "auth", table: "users", order: "desc" });
    expect(unsorted.searchParams.has("sort")).toBe(false);
  });

  // Every key carries its operator now. The gateway splits on the last dot and
  // answers 400 both for a key without one ("Filter key must contain operator")
  // and for an operator it does not know — the old bare-equality spelling is
  // not merely unfashionable, it fails.
  it.each([
    ["equals", "status", "status.equals", "active"],
    ["contains", "email", "email.contains", "@gmail.com"],
    ["from", "created_at", "created_at.from", "2026-01-01T00:00:00Z"],
    ["to", "created_at", "created_at.to", "2026-12-31T23:59:59Z"],
  ] as const)("spells the %s filter on %s as %s", async (operator, column, expectedKey, value) => {
    const url = await urlFor({
      service: "auth",
      table: "users",
      filters: [{ column, operator, value }],
    });

    expect(url.searchParams.get(expectedKey)).toBe(value);
    // The bare column name is not a filter key any more, for any operator.
    expect(url.searchParams.has(column)).toBe(false);
  });

  it("treats an empty filter value as no filter rather than as matching empty", async () => {
    // Kept after the operator rename, and now agreed with by the server: a
    // blank value is "Filter value must not be empty", a 400 that costs the
    // reader the table for an input they merely cleared.
    const url = await urlFor({
      service: "auth",
      table: "users",
      filters: [{ column: "email", operator: "contains", value: "" }],
    });

    expect(url.searchParams.has("email.contains")).toBe(false);
    expect([...url.searchParams.keys()].some((key) => key.startsWith("email"))).toBe(false);
  });

  it("cannot collide with the paging keys, because every filter key carries its operator", async () => {
    // The server owns the column names, so a table with a column called `page`
    // is its prerogative. The operator suffix is what keeps the two apart now:
    // `page.equals` is not `page`, so no rename is needed and none happens.
    const url = await urlFor({
      service: "admin",
      table: "admin_audit_log",
      page: 3,
      sort: "created_at",
      filters: [
        { column: "page", operator: "equals", value: "99" },
        { column: "sort", operator: "equals", value: "nonsense" },
      ],
    });

    expect(url.searchParams.get("page")).toBe("2");
    expect(url.searchParams.get("sort")).toBe("created_at");
    expect(url.searchParams.get("page.equals")).toBe("99");
    expect(url.searchParams.get("sort.equals")).toBe("nonsense");
  });

  it("fills in a pagination block the server did not send rather than letting the pager crash", async () => {
    const fetchStub = vi.fn(async () => answer({ data: [{ id: "1" }], meta: { service: "auth", table: "users" } }));
    vi.stubGlobal("fetch", fetchStub);

    const result = await new RestTaskaApi().listAdminRows({ service: "auth", table: "users", page: 2 });

    expect(result.pagination.currentPage).toBe(2);
    expect(result.pagination.totalPages).toBe(1);
    expect(result.pagination.hasNext).toBe(false);
  });

  it("names the table we asked for when the server does not echo it back", async () => {
    const fetchStub = vi.fn(async () => answer({ data: [], pagination: rowsBody.pagination, meta: {} }));
    vi.stubGlobal("fetch", fetchStub);

    const result = await new RestTaskaApi().listAdminRows({ service: "auth", table: "users" });

    // Without this the response cannot be matched against the catalog, and the
    // console refuses to render rows it cannot check for sensitive columns.
    expect(result.meta.service).toBe("auth");
    expect(result.meta.table).toBe("users");
  });

  it("gives back a walkable catalog even when the server omits every list", async () => {
    const fetchStub = vi.fn(async () => answer({ services: [{ name: "auth" }] }));
    vi.stubGlobal("fetch", fetchStub);

    const catalog = await new RestTaskaApi().getAdminCatalog();

    // The screen walks these; a missing list is a render crash, and with no
    // error boundary that is a blank page rather than a blank console.
    expect(catalog.services[0].tables).toEqual([]);
    await expect(
      (async () => {
        const empty = vi.fn(async () => answer({}));
        vi.stubGlobal("fetch", empty);
        return new RestTaskaApi().getAdminCatalog();
      })(),
    ).resolves.toEqual({ services: [] });
  });

  // `ColumnMetadataDto` has no `required` block, so the gateway may legally send
  // a column with no `sensitive` at all — while the domain type asserts a
  // boolean and the whole masking rule reads it. Absent has to mean sensitive:
  // defaulting it to `false` drops the column's lock, prints the masking literal
  // as data, and lets the column be sorted on.
  it("treats a column with no sensitive flag as sensitive", async () => {
    const fetchStub = vi.fn(async () =>
      answer({
        services: [
          {
            name: "auth",
            tables: [
              {
                name: "credentials",
                columns: [{ name: "id", type: "uuid", sensitive: false }, { name: "secret_hash", type: "text" }],
              },
            ],
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchStub);

    const catalog = await new RestTaskaApi().getAdminCatalog();
    const columns = catalog.services[0].tables[0].columns;

    expect(columns[0].sensitive).toBe(false);
    expect(columns[1].sensitive).toBe(true);
  });

  // `HIDE` deletes the key from the row rather than nulling it, and that is the
  // only thing telling the console "withheld" apart from "empty". Anything on
  // the way through that filled the gap in — a `?? null`, a per-row mapper —
  // would turn a withheld secret into a value that reads as absent, and only
  // against the real gateway: the mock and the screen fakes cannot show it.
  it("lets a key the server removed from a row stay removed", async () => {
    const fetchStub = vi.fn(async () =>
      answer({
        data: [{ id: "c1", user_id: "u1" }],
        meta: { service: "auth", table: "credentials", columns: ["id", "user_id", "secret_hash"] },
        pagination: { currentPage: 0, pageSize: 20, totalRows: 1, totalPages: 1, hasNext: false, hasPrev: false },
      }),
    );
    vi.stubGlobal("fetch", fetchStub);

    const rows = await new RestTaskaApi().listAdminRows({ service: "auth", table: "credentials", page: 1 });

    expect("secret_hash" in rows.rows[0]).toBe(false);
    expect(rows.rows[0].secret_hash).toBeUndefined();
    // The column is still named, which is what puts a header over an empty cell.
    expect(rows.meta.columns).toContain("secret_hash");
  });

  it("escapes a service or table name rather than letting it reshape the path", async () => {
    const url = await urlFor({ service: "auth", table: "../../users" });

    expect(url.pathname).not.toContain("/../");
  });

  it("reads one row by its key and unwraps `data`", async () => {
    const row = { id: "0f3d5cb0-3a0e-4e3a-9d19-6d0a1f3a9c11", email: "anna@example.com" };
    const fetchStub = vi.fn(async (input: string) => answer({ data: row }, input));
    vi.stubGlobal("fetch", fetchStub);

    const result = await new RestTaskaApi().getAdminRow({
      service: "auth",
      table: "users",
      id: "0f3d5cb0-3a0e-4e3a-9d19-6d0a1f3a9c11",
    });

    expect(result).toEqual(row);
    expect(String(fetchStub.mock.calls[0][0])).toContain(
      "/readonly/auth/users/0f3d5cb0-3a0e-4e3a-9d19-6d0a1f3a9c11",
    );
  });

  it("passes a missing row's 404 up as a 404, so the card can say the row is gone", async () => {
    const fetchStub = vi.fn(
      async () =>
        ({
          status: 404,
          ok: false,
          headers: { get: () => "req-42" },
          json: async () => ({ code: "NOT_FOUND", message: "Row not found" }),
        }) as unknown as Response,
    );
    vi.stubGlobal("fetch", fetchStub);

    // The card tells a missing row apart from a refusal and from a fault, and
    // it can only do that if the status survives the trip.
    await expect(
      new RestTaskaApi().getAdminRow({ service: "auth", table: "users", id: "nope" }),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("escapes a row id rather than letting it reshape the path", async () => {
    const fetchStub = vi.fn(async (input: string) => answer({ data: {} }, input));
    vi.stubGlobal("fetch", fetchStub);

    await new RestTaskaApi().getAdminRow({ service: "auth", table: "users", id: "../../../etc" });

    expect(String(fetchStub.mock.calls[0][0])).not.toContain("/../");
  });

  // The Events section's summary (TAS-167). In the vendored contract and on the
  // deployed gateway since backend PR #141 (TAS-105) merged 2026-08-27 — this
  // comment said "not deployed yet" until TAS-194. What these tests still pin is
  // the half the mock cannot: the exact request, and the mapping of a response
  // in which nothing is `required`.
  it("asks for the problems summary with no query at all", async () => {
    const fetchStub = vi.fn(async (input: string) => answer({ events: [], counts: [] }, input));
    vi.stubGlobal("fetch", fetchStub);

    await new RestTaskaApi().getProblematicOutboxSummary();

    const url = String(fetchStub.mock.calls[0][0]);
    expect(url).toContain("/readonly/outbox/problematic-summary");
    // The contract offers an optional `serviceKey` and the UI never narrows:
    // the section is about every service at once, so a parameter here would be
    // surface with no caller.
    expect(url).not.toContain("?");
  });

  it("fills in every optional the summary's schema leaves out", async () => {
    // Nothing in `ProblematicOutboxEventsSummaryResponseDto` is `required`, and
    // a published event legitimately carries no error and no processing time.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        answer({
          events: [{ id: "e1", status: "NEW", serviceKey: "auth", createdAt: "2026-08-20T09:00:00Z" }],
          counts: [{ serviceKey: "auth" }],
        }),
      ),
    );

    const summary = await new RestTaskaApi().getProblematicOutboxSummary();

    expect(summary.events[0]).toEqual({
      id: "e1",
      aggregateType: "",
      aggregateId: "",
      eventType: "",
      payload: "",
      status: "NEW",
      createdAt: "2026-08-20T09:00:00Z",
      // Absent stays absent: `null` prints as the section's dash, where "" would
      // print as a blank cell that reads like a value nobody typed.
      publishedAt: null,
      attempts: 0,
      lastErrorMessage: null,
      processingStartedAt: null,
      requestId: null,
      serviceKey: "auth",
      reason: "",
      // Absent is not retryable: a Retry button is never offered on a guess.
      retryable: false,
    });
    // A hole in the matrix would read as "unknown" for a service that is fine.
    expect(summary.counts[0]).toEqual({
      serviceKey: "auth",
      overdueNewCount: 0,
      stuckProcessingCount: 0,
      failedCount: 0,
    });
    // Absent means nothing was cut, which is the only reading that does not put
    // a truncation notice over a complete list.
    expect(summary.notAllShown).toBe(false);
  });

  it("survives a summary that states nothing at all", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer({})));

    await expect(new RestTaskaApi().getProblematicOutboxSummary()).resolves.toEqual({
      events: [],
      counts: [],
      notAllShown: false,
    });
  });

  it("reads retryable as the server states it, and only an explicit true as true", async () => {
    // Backend PR #195 (TAS-200): required on the wire, computed by admin-service
    // with the rule its retry command applies. Anything but `true` — `false`, an
    // absent field, a value of the wrong type — draws no Retry button.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        answer({
          events: [
            { id: "failed", status: "FAILED", retryable: true },
            { id: "young-stuck", status: "PROCESSING", retryable: false },
            { id: "absent", status: "FAILED" },
            { id: "string", status: "FAILED", retryable: "true" },
          ],
        }),
      ),
    );

    const summary = await new RestTaskaApi().getProblematicOutboxSummary();

    expect(summary.events.map((event) => [event.id, event.retryable])).toEqual([
      ["failed", true],
      ["young-stuck", false],
      ["absent", false],
      ["string", false],
    ]);
  });

  it("keeps the server's order instead of sorting the events itself", async () => {
    // Oldest first is the endpoint's own semantics: it says when this started,
    // and re-sorting would misdescribe which events the server cut off the end.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        answer({
          events: [
            { id: "older", createdAt: "2026-08-01T00:00:00Z" },
            { id: "newer", createdAt: "2026-08-09T00:00:00Z" },
            { id: "oldest", createdAt: "2026-07-01T00:00:00Z" },
          ],
        }),
      ),
    );

    const summary = await new RestTaskaApi().getProblematicOutboxSummary();

    expect(summary.events.map((event) => event.id)).toEqual(["older", "newer", "oldest"]);
  });

  /** `GET /readonly/audit-entries` (backend PR #197, TAS-160; TAS-251, TAS-265). */
  describe("the audit log", () => {
    const auditBody = {
      entries: [
        {
          id: "5e7a0700-2c4b-4d1e-9f3a-6b8c0d2e4f1a",
          actorUserId: "e65186a2-b807-42ae-a66f-711be116a93b",
          actorDisplayName: "Mark Lee",
          actorEmail: "mark@example.com",
          action: "BLOCK_USER",
          targetService: "auth",
          targetTable: "users",
          targetId: "c47a9b21-6d5e-4f0b-8c72-9e13a4f8d602",
          oldValue: '{"status":"ACTIVE"}',
          newValue: '{"status":"BLOCKED"}',
          reason: "Left the company",
          requestId: "req-1",
          createdAt: "2026-10-09T16:40:00Z",
        },
      ],
      pagination: { currentPage: 1, pageSize: 20, totalRows: 41, totalPages: 3, hasNext: true, hasPrev: true },
    };

    it("asks at the contract's path with a 0-based page and only the filters that carry a value", async () => {
      const fetchStub = vi.fn(async (input: string) => answer(auditBody, input));
      vi.stubGlobal("fetch", fetchStub);

      const result = await new RestTaskaApi().listAuditEntries({
        page: 2,
        pageSize: 20,
        action: "BLOCK_USER",
        targetId: "",
        createdAtFrom: "2026-10-01",
        createdAtTo: "2026-10-09",
      });

      const url = new URL(fetchStub.mock.calls[0][0], "http://localhost");
      expect(url.pathname).toMatch(/\/readonly\/audit-entries$/);
      expect(Object.fromEntries(url.searchParams)).toEqual({
        page: "1",
        pageSize: "20",
        action: "BLOCK_USER",
        createdAtFrom: "2026-10-01",
        createdAtTo: "2026-10-09",
      });
      // The `+ 1` half of the conversion: the wire's page 1 is the domain's 2.
      expect(result.pagination).toMatchObject({ currentPage: 2, totalRows: 41 });
      expect(result.entries).toEqual([auditBody.entries[0]]);
    });

    it("maps what arrives — every row of it, and nothing that is not a string", async () => {
      // A page longer than the one asked for is the server's statement, and
      // nothing here slices it.
      const many = Array.from({ length: 25 }, () => auditBody.entries[0]);
      const odd = { id: 42, actorDisplayName: 7, actorEmail: { address: "x" }, oldValue: { status: "ACTIVE" }, newValue: null };
      const fetchStub = vi.fn(async () => answer({ entries: [...many, odd] }));
      vi.stubGlobal("fetch", fetchStub);

      const result = await new RestTaskaApi().listAuditEntries({ page: 1, pageSize: 20 });

      expect(result.entries).toHaveLength(26);
      expect(result.entries[25]).toEqual({
        id: null,
        actorUserId: null,
        actorDisplayName: null,
        actorEmail: null,
        action: null,
        targetService: null,
        targetTable: null,
        targetId: null,
        reason: null,
        requestId: null,
        createdAt: null,
        oldValue: '{"status":"ACTIVE"}',
        newValue: null,
      });
      // No pagination on the wire: the caller's own page, and one page of what came.
      expect(result.pagination).toMatchObject({ currentPage: 1, pageSize: 20, totalRows: 26, totalPages: 1 });
    });

    /**
     * The actor since backend PR #219 (TAS-388): a snapshot of the name and the
     * email. A historical entry has the old login in the name and no email —
     * the gateway writes `"actorEmail": null`, and sets a field only when the
     * record has it, so an omitted one reads the same. `""` names no one — the
     * id included, or the actor cell would draw an empty "account id".
     */
    it("reads the actor's name and email, and an absent, null or empty one as none", async () => {
      const { actorDisplayName: _name, actorEmail: _email, ...anonymous } = auditBody.entries[0];
      const fetchStub = vi.fn(async () =>
        answer({
          entries: [
            { ...anonymous, actorDisplayName: "mark", actorEmail: null },
            { ...anonymous, actorDisplayName: "mark" },
            { ...anonymous, actorEmail: "mark@example.com" },
            { ...anonymous, actorDisplayName: "", actorEmail: "" },
            anonymous,
            // The id is the same: an empty one names no one, and is none.
            { ...anonymous, actorUserId: "" },
          ],
        }),
      );
      vi.stubGlobal("fetch", fetchStub);

      const { entries } = await new RestTaskaApi().listAuditEntries({});

      expect(entries.map((entry) => [entry.actorDisplayName, entry.actorEmail])).toEqual([
        ["mark", null],
        ["mark", null],
        [null, "mark@example.com"],
        [null, null],
        [null, null],
        [null, null],
      ]);
      // The id stays whatever the name: it is what the detail and the filter use.
      expect(entries.slice(0, 5).every((entry) => entry.actorUserId === "e65186a2-b807-42ae-a66f-711be116a93b")).toBe(
        true,
      );
      expect(entries[5].actorUserId).toBeNull();
    });

    it("does not fall back to the retired actorLogin a gateway older than #219 sends", async () => {
      // No compensation (AGENTS.md): the row says who acted in the fields the
      // contract names, or it does not. Nor is the actor looked up by id.
      const { actorDisplayName: _name, actorEmail: _email, ...anonymous } = auditBody.entries[0];
      const fetchStub = vi.fn(async () => answer({ entries: [{ ...anonymous, actorLogin: "mark" }] }));
      vi.stubGlobal("fetch", fetchStub);

      const [entry] = (await new RestTaskaApi().listAuditEntries({})).entries;

      expect(entry).toMatchObject({ actorDisplayName: null, actorEmail: null });
      expect(entry).not.toHaveProperty("actorLogin");
      expect(fetchStub).toHaveBeenCalledTimes(1);
    });

    it("carries the entry's id, and reads an absent or empty one as none", async () => {
      // Nothing in the schema is `required`, the id included, and `""` names
      // nothing — keyed by it, every such row would be one React row.
      const { id: _id, ...withoutId } = auditBody.entries[0];
      const fetchStub = vi.fn(async () =>
        answer({ entries: [auditBody.entries[0], withoutId, { ...withoutId, id: "" }, { ...withoutId, id: null }] }),
      );
      vi.stubGlobal("fetch", fetchStub);

      const result = await new RestTaskaApi().listAuditEntries({});

      expect(result.entries.map((entry) => entry.id)).toEqual(["5e7a0700-2c4b-4d1e-9f3a-6b8c0d2e4f1a", null, null, null]);
    });

    it("passes the gateway's binding refusal up with its status, its sentence and no details", async () => {
      // What a non-UUID actor id is answered with, before authentication — the
      // section never sends one, and this pins what it would meet if it did.
      const fetchStub = vi.fn(
        async () =>
          ({
            status: 400,
            ok: false,
            headers: { get: (name: string) => (name === "X-Request-Id" ? "req-400" : null) },
            json: async () => ({ code: "INVALID_ARGUMENT", message: "Invalid request parameters", details: null }),
          }) as unknown as Response,
      );
      vi.stubGlobal("fetch", fetchStub);

      await expect(new RestTaskaApi().listAuditEntries({ actorUserId: "mark" })).rejects.toMatchObject({
        status: 400,
        code: "INVALID_ARGUMENT",
        message: "Invalid request parameters",
        requestId: "req-400",
        details: null,
      });
    });
  });
});

/**
 * The label routes (TAS-120). What matters here is what leaves the browser —
 * the path, the method and the body — because that is the half of the contract
 * a screen cannot check for itself, plus the two places a missing field would
 * otherwise reach a component: an issue with no `labels` and a label with no
 * `color`.
 */
/**
 * `GET /issues/search`, and mostly about the two things that must never reach
 * the wire: a query below the minimum, and an empty one. The gateway answers
 * `400` for both — the contract says so too since backend PR #200 — so the
 * obvious implementation, which sets `query` on every keystroke, turns a
 * cleared field into an error.
 */
describe("RestTaskaApi issue search", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const stubFetch = (body: unknown, status = 200) => {
    const fetchStub = vi.fn(async (_input: string) => answer(status, body));
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refuses a short or empty query without spending a request", async () => {
    const fetchStub = stubFetch({ items: [], totalCount: 0 });
    const api = new RestTaskaApi();

    // Two characters is below the contract's `minLength: 3`, and so is the
    // empty string; the gateway would answer both with its binding 400. The
    // sentence is the client's own (`SEARCH_QUERY_TOO_SHORT_MESSAGE`), not the
    // gateway's "Invalid request parameters", because nothing was asked.
    await expect(api.searchIssues({ query: "bo" })).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      status: 400,
      message: "Search query must be at least 3 characters",
    });
    await expect(api.searchIssues({ query: "" })).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(api.searchIssues({ query: "  " })).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });

    // The point of the guard: the gateway is never asked a question it has
    // already been measured refusing.
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("omits the query entirely when the caller states none", async () => {
    const fetchStub = stubFetch({ items: [], totalCount: 0 });

    await new RestTaskaApi().searchIssues({ projectId: "project-1" });

    const url = String(fetchStub.mock.calls[0][0]);
    expect(url).toContain("/issues/search?");
    expect(url).toContain("projectId=project-1");
    // Absent, not empty. `query=` is the 400 this whole guard is about.
    expect(url).not.toContain("query=");
  });

  it("sends every filter the endpoint takes, and trims the query it sends", async () => {
    const fetchStub = stubFetch({ items: [], totalCount: 0 });

    await new RestTaskaApi().searchIssues({
      query: "  board  ",
      projectId: "project-1",
      statusKey: "IN_PROGRESS",
      assigneeId: "user-1",
      reporterId: "user-2",
      priority: "HIGH",
      issueType: "BUG",
      page: 2,
      pageSize: 25,
    });

    const url = new URL(String(fetchStub.mock.calls[0][0]), "http://localhost");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      query: "board",
      projectId: "project-1",
      statusKey: "IN_PROGRESS",
      assigneeId: "user-1",
      reporterId: "user-2",
      priority: "HIGH",
      issueType: "BUG",
      page: "2",
      pageSize: "25",
    });
  });

  it("maps the short DTO to a hit and keeps it short", async () => {
    stubFetch({
      items: [
        {
          id: "issue-1",
          issueKey: "TAS-101",
          summary: "Login form validation fails on empty email",
          issueType: "BUG",
          priority: "HIGH",
          assigneeId: "user-mark",
        },
        // The gateway's own spelling of "nobody", same as the list endpoint.
        { id: "issue-2", issueKey: "WEB-12", summary: "Responsive board layout", issueType: "STORY", priority: "MEDIUM", assigneeId: "" },
      ],
      totalCount: 42,
    });

    const page = await new RestTaskaApi().searchIssues({ query: "board", pageSize: 2 });

    expect(page.items).toEqual([
      {
        id: "issue-1",
        issueKey: "TAS-101",
        summary: "Login form validation fails on empty email",
        issueType: "BUG",
        priority: "HIGH",
        assigneeId: "user-mark",
        // Neither response states it. `IssueShortResponseDto` declares
        // `storyPoints` — in the contract and in the deployed gateway's
        // `/v3/api-docs`, measured 2026-09-11 — and a hit whose issue has no
        // estimate still arrives without the key, so both of these read "not
        // estimated" rather than `undefined`.
        storyPoints: null,
        // A gateway that predates TAS-218 sends none of the three.
        projectId: null,
        projectKey: null,
        statusKey: null,
        // Nor TAS-418's and TAS-432's look — absent, as for a type deleted from the registry.
        issueTypeName: null,
        issueTypeColor: null,
        issueTypeShape: null,
        issueTypeIcon: null,
      },
      {
        id: "issue-2",
        issueKey: "WEB-12",
        summary: "Responsive board layout",
        issueType: "STORY",
        priority: "MEDIUM",
        assigneeId: null,
        storyPoints: null,
        projectId: null,
        projectKey: null,
        statusKey: null,
        issueTypeName: null,
        issueTypeColor: null,
        issueTypeShape: null,
        issueTypeIcon: null,
      },
    ]);
    // The count is of the whole matching set, not of the page.
    expect(page.totalCount).toBe(42);
    expect(page.page).toBe(0);
  });

  it("carries the type's look TAS-418 and TAS-432 put on the hit, a blank name and a value outside the sets read as none", async () => {
    stubFetch({
      items: [
        { id: "issue-1", issueKey: "TAS-101", summary: "s", issueType: "REQUEST", priority: "HIGH", issueTypeName: "Request", issueTypeColor: "teal", issueTypeShape: "square", issueTypeIcon: "headset" },
        { id: "issue-2", issueKey: "TAS-102", summary: "s", issueType: "SPIKE", priority: "HIGH", issueTypeName: "  ", issueTypeColor: "pink", issueTypeShape: "triangle", issueTypeIcon: "rocket" },
        { id: "issue-3", issueKey: "TAS-103", summary: "s", issueType: "OLD", priority: "HIGH", issueTypeName: null, issueTypeColor: null, issueTypeShape: null, issueTypeIcon: null },
        // A type without an icon: the wire's null (PR #256 head 1c747de7), or the key left out — read alike.
        { id: "issue-4", issueKey: "TAS-104", summary: "s", issueType: "BUG", priority: "HIGH", issueTypeName: "Bug", issueTypeColor: "red", issueTypeShape: "circle" },
        { id: "issue-5", issueKey: "TAS-105", summary: "s", issueType: "INCIDENT", priority: "HIGH", issueTypeName: "Incident", issueTypeColor: "amber", issueTypeShape: "diamond", issueTypeIcon: null },
      ],
      totalCount: 5,
    });

    const { items } = await new RestTaskaApi().searchIssues({ query: "board" });

    expect(
      items.map(({ issueTypeName, issueTypeColor, issueTypeShape, issueTypeIcon }) => [
        issueTypeName,
        issueTypeColor,
        issueTypeShape,
        issueTypeIcon,
      ]),
    ).toEqual([
      ["Request", "teal", "square", "headset"],
      [null, null, null, null],
      [null, null, null, null],
      ["Bug", "red", "circle", null],
      ["Incident", "amber", "diamond", null],
    ]);
  });

  it("carries the project and the status key TAS-218 put on the hit, blank read as absent", async () => {
    stubFetch({
      items: [
        { id: "issue-1", issueKey: "TAS-101", summary: "s", issueType: "BUG", priority: "HIGH", assigneeId: "", projectId: "project-tas", projectKey: "TAS", statusKey: "IN_PROGRESS" },
        { id: "issue-2", issueKey: "WEB-12", summary: "s", issueType: "TASK", priority: "LOW", assigneeId: "", projectId: "", statusKey: "BLOCKED" },
      ],
      totalCount: 2,
    });

    const { items } = await new RestTaskaApi().searchIssues({ query: "board" });

    expect(items[0]).toMatchObject({ projectId: "project-tas", projectKey: "TAS", statusKey: "IN_PROGRESS" });
    // A key this build does not know is kept verbatim; a blank project is none.
    expect(items[1]).toMatchObject({ projectId: null, projectKey: null, statusKey: "BLOCKED" });
  });

  it("never hydrates a hit, whatever the board does with a list", async () => {
    const fetchStub = stubFetch({
      items: [{ id: "issue-1", issueKey: "TAS-101", summary: "One", issueType: "TASK", priority: "LOW" }],
      totalCount: 1,
    });

    await new RestTaskaApi().searchIssues({ query: "one" });

    // The search DTO is still `IssueShortResponseDto`, so filling in a status
    // would mean a `getIssue` per hit on every keystroke — and the owner ruled
    // against hydrating on the frontend on 2026-08-23 (TAS-178). `listIssues`
    // needs none of this any more: its own DTO is a whole issue (TAS-195).
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("reads a page the gateway sent no items for as empty rather than throwing", async () => {
    stubFetch({ totalCount: 0 });

    await expect(new RestTaskaApi().searchIssues({ query: "nothing" })).resolves.toMatchObject({
      items: [],
      totalCount: 0,
    });
  });
});

/**
 * `GET /projects/{projectId}/issues`, which until TAS-195 followed itself with
 * one `GET /issues/{issueId}` per row because `ListIssuesResponseDto.items` was
 * the short DTO and a kanban card cannot pick a column without a `status`. The
 * items are `IssueResponseDto` now — measured on the deployed gateway on
 * 2026-09-08, `status` a key and `labels` populated — so what these cases pin is
 * that the board still gets a whole card, and gets it from one request.
 */
describe("RestTaskaApi issue list", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const stubFetch = (body: unknown, status = 200) => {
    const fetchStub = vi.fn(async (_input: string) => answer(status, body));
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  const row = {
    id: "issue-1",
    projectId: "project-1",
    issueNumber: 101,
    issueKey: "TAS-101",
    issueType: "BUG",
    summary: "Login form validation fails on empty email",
    description: "Submitting an empty email shows no error",
    status: "IN_PROGRESS",
    priority: "HIGH",
    assigneeId: "user-mark",
    reporterId: "user-anna",
    createdAt: "2026-08-20T09:00:00Z",
    updatedAt: "2026-08-21T10:00:00Z",
    version: 3,
    labels: [{ id: "label-1", name: "backend", color: "#0052cc" }],
  };

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds a whole board card out of the one list request", async () => {
    const fetchStub = stubFetch({ items: [row], totalCount: 1 });

    const page = await new RestTaskaApi().listIssues("project-1", { pageSize: 100 });

    // One request for a hundred cards. The assertion is the story: the same
    // page used to cost up to a hundred and one.
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(String(fetchStub.mock.calls[0][0])).toContain("/projects/project-1/issues?");

    const [issue] = page.items;
    // The two fields the N+1 existed for. A card without them cannot be drawn
    // in a column or given its chips, so they are asserted by value rather than
    // through a `toMatchObject` that would pass on an absent one.
    expect(issue.status).toBe("IN_PROGRESS");
    expect(issue.labels).toEqual([{ id: "label-1", name: "backend", color: "#0052cc" }]);
    // And the rest of what DESIGN.md §4.8 puts on the card.
    expect(issue).toMatchObject({
      id: "issue-1",
      issueKey: "TAS-101",
      issueType: "BUG",
      priority: "HIGH",
      summary: "Login form validation fails on empty email",
      description: "Submitting an empty email shows no error",
      assigneeId: "user-mark",
      createdAt: "2026-08-20T09:00:00Z",
    });
    expect(page).toMatchObject({ page: 0, pageSize: 100, totalCount: 1 });
  });

  it("defaults the fields toIssue folds, and leaves the rest of a bare row undefined", async () => {
    // `ListIssuesResponseDto` marks nothing required, and a gateway older than
    // merged PR #148 states none of the five, so a row this bare is legal — and
    // a card that renders "undefined" for a story-point count is the failure.
    stubFetch({ items: [{ id: "issue-2", issueKey: "TAS-102", assigneeId: "" }], totalCount: 1 });

    const [issue] = (await new RestTaskaApi().listIssues("project-1")).items;

    expect(issue.labels).toEqual([]);
    // `""` is how the gateway spells "nobody"; one shape of it reaches the UI.
    expect(issue.assigneeId).toBeNull();
    expect(issue.deletedAt).toBeNull();
    // Defaulted for the write path: `UpdateIssueRequestDto` requires
    // `description` and `updateIssue` sends `current.description`, which is a
    // row this mapper produced — so an `undefined` here leaves a full-replace
    // PUT missing a required key. Not for the board's filter, which tests
    // `summary` first — and the block below pins `summary` as `undefined` on
    // this very row, so that filter would have thrown before reaching this
    // field at all.
    expect(issue.description).toBe("");
    expect(issue).toMatchObject({
      storyPoints: null,
      startDate: null,
      dueDate: null,
      originalEstimateMinutes: null,
      remainingEstimateMinutes: null,
    });

    // The gap this test does *not* close, asserted rather than left for a
    // reader to infer from its name: everything else the wire may omit arrives
    // `undefined` under a type that says `string`. `status` is deliberate —
    // `toIssue` explains why an invented column is worse than a missing card —
    // and the other three are simply not defaulted, which is a decision each
    // needs on its own rather than a sweep. Defaulting any of them should break
    // this line and make that decision visible.
    expect(issue.status).toBeUndefined();
    expect(issue.summary).toBeUndefined();
    expect(issue.priority).toBeUndefined();
    expect(issue.createdAt).toBeUndefined();
  });

  // TAS-173: the type, the status and the priority are passed through as the
  // server sent them. Narrowing one here would drop the issue or invent a
  // value; the screens print an unknown code by the one label rule instead.
  it("passes a type, a status and a priority this build does not know through untouched", async () => {
    stubFetch({
      items: [{ id: "issue-3", issueKey: "WEB-15", issueType: "EPIC", status: "IN_REVIEW", priority: "URGENT" }],
      totalCount: 1,
    });

    const [issue] = (await new RestTaskaApi().listIssues("project-1")).items;

    expect(issue).toMatchObject({ issueType: "EPIC", status: "IN_REVIEW", priority: "URGENT" });
  });

  it("reads a page the gateway sent no items for as empty rather than throwing", async () => {
    // The same case the search block pins, and the one where the schema
    // actually allows it: `SearchIssuesResponseDto` requires `items`,
    // `ListIssuesResponseDto` requires nothing. Unguarded this rejected with a
    // `TypeError` — an error with no `code` and no `requestId`, which the board
    // can only report as unreadable.
    stubFetch({ totalCount: 0 });

    await expect(new RestTaskaApi().listIssues("project-1")).resolves.toMatchObject({
      items: [],
      page: 0,
      pageSize: 0,
      totalCount: 0,
    });
  });

  it("pages exactly as it did before, and carries the server-side filters", async () => {
    const fetchStub = stubFetch({ items: [row], totalCount: 42 });

    const stated = await new RestTaskaApi().listIssues("project-1", {
      status: "IN_PROGRESS",
      assigneeId: "user-mark",
      page: 2,
      pageSize: 20,
    });

    const url = String(fetchStub.mock.calls[0][0]);
    expect(url).toContain("status=IN_PROGRESS");
    expect(url).toContain("assigneeId=user-mark");
    expect(url).toContain("page=2");
    expect(url).toContain("pageSize=20");
    // The page echoes what was asked; the count is of the whole set.
    expect(stated).toMatchObject({ page: 2, pageSize: 20, totalCount: 42 });

    // With nothing stated, the page falls back to the first one and to the
    // number of items that actually came back — unchanged by TAS-195.
    vi.unstubAllGlobals();
    stubFetch({ items: [row], totalCount: 1 });
    await expect(new RestTaskaApi().listIssues("project-1")).resolves.toMatchObject({ page: 0, pageSize: 1 });
  });
});

/**
 * `GET /projects/{projectId}/board` since backend #205 (TAS-213), the board
 * screen's one issue read (TAS-202): every parameter optional, `columns` and
 * `unplacedIssues`, and cards that carry their type, priority, status,
 * description, dates, version, the assignee's name and face, and their labels
 * as names and colours.
 */
describe("RestTaskaApi board", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  // The second parameter exists so `mock.calls[0][1]` is typed: this route is a
  // read and the cases below say so.
  const stubFetch = (body: unknown, status = 200) => {
    const fetchStub = vi.fn(async (_input: string, _init?: { method?: string }) => answer(status, body));
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  const emptyBoard = { projectId: "project-1", columns: [], unplacedIssues: [] };

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks for the whole board with nothing on the URL when nothing is stated", async () => {
    const fetchStub = stubFetch(emptyBoard);

    await new RestTaskaApi().getBoard("project-1");

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/projects/project-1/board");
    expect(fetchStub.mock.calls[0][1]).toMatchObject({ method: "GET" });
  });

  it("sends `includeDone=true` and nothing else for the board screen's read", async () => {
    const fetchStub = stubFetch(emptyBoard);

    await new RestTaskaApi().getBoard("project-1", { includeDone: true });

    // The whole URL, not a substring: no type, no filter.
    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/projects/project-1/board?includeDone=true");
  });

  it("sends every filter the route takes, the page size, `includeDone` only when true and `query` as given", async () => {
    const fetchStub = stubFetch(emptyBoard);

    await new RestTaskaApi().getBoard("project-1", {
      issueType: "BUG",
      assigneeId: "275417fd-2b3c-4a1d-9f60-1c2d3e4f5a6b",
      labelId: "760798da-9e59-4c54-aaac-4c93de82e68a",
      includeDone: true,
      priority: "HIGH",
      query: "Board",
      pageSizePerColumn: 200,
      doneSince: "2026-11-03T09:30:00.000Z",
    });

    const url = new URL(String(fetchStub.mock.calls[0][0]), "http://localhost");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      issueType: "BUG",
      assigneeId: "275417fd-2b3c-4a1d-9f60-1c2d3e4f5a6b",
      labelId: "760798da-9e59-4c54-aaac-4c93de82e68a",
      includeDone: "true",
      priority: "HIGH",
      query: "Board",
      pageSizePerColumn: "200",
      // Backend TAS-525: as given — the board screen's Done window «2 weeks».
      doneSince: "2026-11-03T09:30:00.000Z",
    });
    // Encoded on the wire: the `:` of an instant is escaped by URLSearchParams.
    expect(String(fetchStub.mock.calls[0][0])).toContain("&doneSince=2026-11-03T09%3A30%3A00.000Z");

    // `false` is the same request as saying nothing. `query` goes as given —
    // the board screen trims it and never sends a blank one; the gateway
    // refuses an empty one (`minLength: 1`), as the mock does.
    vi.unstubAllGlobals();
    const second = stubFetch(emptyBoard);
    await new RestTaskaApi().getBoard("project-1", { includeDone: false, query: " qa " });
    expect(second.mock.calls[0][0]).toBe("/api/v1/projects/project-1/board?query=+qa+");
  });

  // Backend TAS-392: each column and the unplaced bucket state their true count
  // and whether more lie past the page; read defensively — a count that is not
  // a whole number is unknown, never the cards drawn, and `hasMore` that is not
  // a boolean is worked out from a known count, else unknown.
  it("reads the counts of a capped board, and an unreadable one as unknown", async () => {
    const card = {
      id: "issue-1",
      issueKey: "API-1",
      summary: "One",
      issueType: "TASK",
      priority: "HIGH",
      statusKey: "TODO",
      createdAt: "2026-10-20T09:00:00Z",
      updatedAt: "2026-10-21T09:00:00Z",
      version: 1,
    };
    stubFetch({
      projectId: "project-1",
      columns: [
        { statusKey: "TODO", name: "To Do", category: "TODO", sortOrder: 10, issues: [card], totalCount: 250, hasMore: true },
        { statusKey: "DOING", name: "Doing", category: "IN_PROGRESS", sortOrder: 20, issues: [], totalCount: "7", hasMore: "yes" },
        { statusKey: "DONE", name: "Done", category: "DONE", sortOrder: 30, issues: [card], totalCount: 4 },
        { statusKey: "LATER", name: "Later", category: "TODO", sortOrder: 40, issues: [], totalCount: -1, hasMore: false },
      ],
      unplacedIssues: [],
      unplacedTotalCount: 0,
      unplacedHasMore: false,
    });

    const board = await new RestTaskaApi().getBoard("project-1", { includeDone: true, pageSizePerColumn: 200 });

    expect(board.columns.map((column) => [column.statusKey, column.totalCount, column.hasMore])).toEqual([
      ["TODO", 250, true],
      ["DOING", null, null],
      // No `hasMore`: the count says there are more than drawn.
      ["DONE", 4, true],
      ["LATER", null, false],
    ]);
    expect(board).toMatchObject({ unplacedTotalCount: 0, unplacedHasMore: false });
  });

  it("maps the columns, the cards outside their workflow, the joined people and the labels", async () => {
    const card = {
      id: "issue-1",
      issueKey: "API-1",
      summary: "Board endpoint",
      issueType: "TASK",
      priority: "HIGH",
      statusKey: "TODO",
      description: "Columns from the server",
      createdAt: "2026-10-20T09:00:00Z",
      updatedAt: "2026-10-21T09:00:00Z",
      version: 3,
      // On the wire and not read: no card draws them.
      storyPoints: 2.5,
      dueDate: "2026-11-01",
      commentCount: 4,
      attachmentCount: 1,
      assignee: { id: "275417fd-2b3c-4a1d-9f60-1c2d3e4f5a6b", displayName: "Anna Ivanova", avatarUrl: "https://store.example/a.png" },
      labels: [
        { id: "760798da-9e59-4c54-aaac-4c93de82e68a", name: "backend", color: "#0052cc" },
        // A label with no id is no chip anybody can address.
        { name: "orphan", color: "#ff0000" },
      ],
    };
    stubFetch({
      projectId: "c9594240-4c60-478d-8eb1-9c8986cd39c1",
      columns: [
        { statusKey: "TODO", name: "To Do", category: "TODO", sortOrder: 10, issues: [card] },
        // Present and empty.
        { statusKey: "DONE", name: "Done", category: "DONE", sortOrder: 30, issues: [] },
      ],
      unplacedIssues: [
        {
          ...card,
          id: "issue-2",
          issueKey: "API-2",
          issueType: "BUG",
          statusKey: "BLOCKED_BY_QA",
          description: null,
          // What the gateway sends when its profile read fails: an id and no name.
          assignee: { id: "3b9a1f22-0c4d-4e5f-8a1b-2c3d4e5f6a7b", displayName: null, avatarUrl: null },
          // And when its label read fails: nothing, silently (backend A2).
          labels: [],
        },
        // A blank name is "not named", and an absent assignee is nobody.
        { ...card, id: "issue-3", issueKey: "API-3", assignee: { id: "3b9a1f22-0c4d-4e5f-8a1b-2c3d4e5f6a7b", displayName: " " } },
        { ...card, id: "issue-4", issueKey: "API-4", assignee: null, labels: undefined },
      ],
    });

    const board = await new RestTaskaApi().getBoard("c9594240-4c60-478d-8eb1-9c8986cd39c1", { includeDone: true });

    const mapped = {
      id: "issue-1",
      issueKey: "API-1",
      summary: "Board endpoint",
      issueType: "TASK",
      priority: "HIGH",
      statusKey: "TODO",
      description: "Columns from the server",
      createdAt: "2026-10-20T09:00:00Z",
      updatedAt: "2026-10-21T09:00:00Z",
      version: 3,
      assignee: { id: "275417fd-2b3c-4a1d-9f60-1c2d3e4f5a6b", displayName: "Anna Ivanova", avatarUrl: "https://store.example/a.png", deleted: false },
      labels: [{ id: "760798da-9e59-4c54-aaac-4c93de82e68a", name: "backend", color: "#0052cc" }],
    };
    expect(board).toEqual({
      projectId: "c9594240-4c60-478d-8eb1-9c8986cd39c1",
      // No counts on this wire: unknown, never the cards drawn.
      unplacedTotalCount: null,
      unplacedHasMore: null,
      columns: [
        { statusKey: "TODO", name: "To Do", category: "TODO", sortOrder: 10, issues: [mapped], totalCount: null, hasMore: null },
        { statusKey: "DONE", name: "Done", category: "DONE", sortOrder: 30, issues: [], totalCount: null, hasMore: null },
      ],
      unplacedIssues: [
        {
          ...mapped,
          id: "issue-2",
          issueKey: "API-2",
          issueType: "BUG",
          statusKey: "BLOCKED_BY_QA",
          description: null,
          assignee: { id: "3b9a1f22-0c4d-4e5f-8a1b-2c3d4e5f6a7b", displayName: null, avatarUrl: null, deleted: false },
          labels: [],
        },
        { ...mapped, id: "issue-3", issueKey: "API-3", assignee: { id: "3b9a1f22-0c4d-4e5f-8a1b-2c3d4e5f6a7b", displayName: null, avatarUrl: null, deleted: false } },
        { ...mapped, id: "issue-4", issueKey: "API-4", assignee: null, labels: [] },
      ],
    });
    // Four fields are not read at all.
    expect(Object.keys(board.columns[0].issues[0])).not.toContain("storyPoints");
  });

  it("reads a board with no `unplacedIssues` key as one with none", async () => {
    stubFetch({ projectId: "project-1", columns: [] });

    await expect(new RestTaskaApi().getBoard("project-1")).resolves.toEqual({
      projectId: "project-1",
      columns: [],
      unplacedIssues: [],
      unplacedTotalCount: null,
      unplacedHasMore: null,
    });
  });

  // Backend TAS-525: a done column continues after `afterUpdatedAt`, with the
  // board's `doneSince`; both as given.
  it("asks for a done column's page after an updatedAt cursor, with the board's doneSince", async () => {
    const fetchStub = stubFetch({ statusKey: "DONE", issues: [], totalCount: 0, hasMore: false });

    await new RestTaskaApi().getBoardColumnPage("project-1", "DONE", {
      afterUpdatedAt: "2026-11-16T10:00:00Z",
      afterId: "7a1b2c3d-0000-4000-8000-000000000101",
      includeDone: true,
      pageSize: 200,
      doneSince: "2026-11-03T09:30:00.000Z",
    });

    expect(fetchStub.mock.calls[0][0]).toBe(
      "/api/v1/projects/project-1/board/columns/DONE/issues?afterUpdatedAt=2026-11-16T10%3A00%3A00Z&afterId=7a1b2c3d-0000-4000-8000-000000000101&includeDone=true&pageSize=200&doneSince=2026-11-03T09%3A30%3A00.000Z",
    );

    // Both instants together go as given too: refusing them is the gateway's
    // controller's, in its words (`BOARD_CURSOR_PAIR_MESSAGE`).
    vi.unstubAllGlobals();
    const both = stubFetch({ statusKey: "DONE", issues: [], totalCount: 0, hasMore: false });
    await new RestTaskaApi().getBoardColumnPage("project-1", "DONE", {
      afterCreatedAt: "2026-01-01T00:00:00Z",
      afterUpdatedAt: "2026-11-16T10:00:00Z",
      afterId: "7a1b2c3d-0000-4000-8000-000000000101",
    });
    expect(Object.fromEntries(new URL(String(both.mock.calls[0][0]), "http://localhost").searchParams)).toEqual({
      afterCreatedAt: "2026-01-01T00:00:00Z",
      afterUpdatedAt: "2026-11-16T10:00:00Z",
      afterId: "7a1b2c3d-0000-4000-8000-000000000101",
    });
  });

  // Backend TAS-430: a column's next page — the cursor, the board's filters,
  // `includeDone` only when true, `query` as given, the page size.
  it("asks for a column's page after the cursor, with the board's filters and the page size", async () => {
    const fetchStub = stubFetch({ statusKey: "IN_REVIEW", issues: [], totalCount: 0, hasMore: false });

    await new RestTaskaApi().getBoardColumnPage("project-1", "IN_REVIEW", {
      afterCreatedAt: "2026-10-20T09:00:00Z",
      afterId: "7a1b2c3d-0000-4000-8000-000000000101",
      issueType: "EPIC",
      assigneeId: "275417fd-2b3c-4a1d-9f60-1c2d3e4f5a6b",
      labelId: "760798da-9e59-4c54-aaac-4c93de82e68a",
      includeDone: true,
      priority: "HIGH",
      query: "Board",
      pageSize: 200,
    });

    const url = new URL(String(fetchStub.mock.calls[0][0]), "http://localhost");
    expect(url.pathname).toBe("/api/v1/projects/project-1/board/columns/IN_REVIEW/issues");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      afterCreatedAt: "2026-10-20T09:00:00Z",
      afterId: "7a1b2c3d-0000-4000-8000-000000000101",
      issueType: "EPIC",
      assigneeId: "275417fd-2b3c-4a1d-9f60-1c2d3e4f5a6b",
      labelId: "760798da-9e59-4c54-aaac-4c93de82e68a",
      includeDone: "true",
      priority: "HIGH",
      query: "Board",
      pageSize: "200",
    });
    expect(fetchStub.mock.calls[0][1]).toMatchObject({ method: "GET" });

    // Nothing stated: the first page, nothing on the URL; a key is a path segment.
    vi.unstubAllGlobals();
    const second = stubFetch({ statusKey: "A B", issues: [], totalCount: 0, hasMore: false });
    await new RestTaskaApi().getBoardColumnPage("project-1", "A B", { includeDone: false });
    expect(second.mock.calls[0][0]).toBe("/api/v1/projects/project-1/board/columns/A%20B/issues");
  });

  it("reads a deleted assignee by the mark alone, and only `true` as the mark (TAS-529)", async () => {
    const card = (id: string, assignee: unknown) => ({
      id,
      issueKey: id.toUpperCase(),
      summary: "Card",
      issueType: "TASK",
      priority: "LOW",
      statusKey: "TODO",
      createdAt: "2026-10-20T09:00:00Z",
      updatedAt: "2026-10-20T09:00:00Z",
      version: 1,
      assignee,
      labels: [],
    });
    stubFetch({
      statusKey: "TODO",
      issues: [
        card("api-1", { id: "u-1", displayName: "Deleted user", avatarUrl: "https://store.example/u1.png", deleted: true }),
        card("api-2", { id: "u-2", displayName: "", deleted: "true" }),
      ],
      totalCount: 2,
      hasMore: false,
    });

    const page = await new RestTaskaApi().getBoardColumnPage("project-1", "TODO", {});

    expect(page.issues.map((issue) => issue.assignee)).toEqual([
      { id: "u-1", displayName: null, avatarUrl: null, deleted: true },
      { id: "u-2", displayName: null, avatarUrl: null, deleted: false },
    ]);
  });

  it("maps a column's page as the board maps a column: its cards, and its counts read defensively", async () => {
    const card = {
      id: "issue-201",
      issueKey: "OPS-201",
      summary: "Weekly backup check",
      issueType: "TASK",
      priority: "LOW",
      statusKey: "DONE",
      createdAt: "2026-10-20T09:00:00Z",
      updatedAt: "2026-10-21T09:00:00Z",
      version: 2,
      assignee: { id: "u-1", displayName: "  ", avatarUrl: "" },
      labels: [{ id: "l-1", name: "ops", color: "#123456" }, { name: "no id" }],
    };
    stubFetch({ statusKey: "DONE", issues: [card], totalCount: 205, hasMore: false });

    await expect(new RestTaskaApi().getBoardColumnPage("project-1", "DONE")).resolves.toEqual({
      statusKey: "DONE",
      issues: [
        {
          id: "issue-201",
          issueKey: "OPS-201",
          summary: "Weekly backup check",
          issueType: "TASK",
          priority: "LOW",
          statusKey: "DONE",
          description: null,
          createdAt: "2026-10-20T09:00:00Z",
          updatedAt: "2026-10-21T09:00:00Z",
          version: 2,
          assignee: { id: "u-1", displayName: null, avatarUrl: null, deleted: false },
          labels: [{ id: "l-1", name: "ops", color: "#123456" }],
        },
      ],
      totalCount: 205,
      hasMore: false,
    });

    // An unreadable count is unknown, and the column asked about stands in for
    // an answer that names none.
    vi.unstubAllGlobals();
    stubFetch({ issues: [card], totalCount: "205" });
    await expect(new RestTaskaApi().getBoardColumnPage("project-1", "DONE")).resolves.toMatchObject({
      statusKey: "DONE",
      totalCount: null,
      hasMore: null,
    });
    // `hasMore` is never worked out from the count: it counts the whole column,
    // so 3 against a page of none says nothing about what follows this page.
    vi.unstubAllGlobals();
    stubFetch({ statusKey: "DONE", totalCount: 3 });
    await expect(new RestTaskaApi().getBoardColumnPage("project-1", "DONE")).resolves.toEqual({
      statusKey: "DONE",
      issues: [],
      totalCount: 3,
      hasMore: null,
    });
    vi.unstubAllGlobals();
    stubFetch({ statusKey: "DONE", issues: [card], totalCount: 205, hasMore: "yes" });
    await expect(new RestTaskaApi().getBoardColumnPage("project-1", "DONE")).resolves.toMatchObject({
      totalCount: 205,
      hasMore: null,
    });
  });
});

/**
 * `GET /project-stats` (backend TAS-211): the project cards' one read.
 */
describe("RestTaskaApi project stats", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;
  const stubFetch = (body: unknown, status = 200) => {
    const fetchStub = vi.fn(async (_input: string, _init?: { method?: string }) => answer(status, body));
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps counts, keeps the preview in the server's order, and never reads a missing count as zero", async () => {
    const fetchStub = stubFetch({
      items: [
        {
          projectId: "project-1",
          issueCount: 9,
          memberCount: 7,
          members: [
            // Zed before Anna: the server's `addedAt` order, not a name order.
            { userId: "user-z", role: "MEMBER", displayName: "Zed", email: "zed@example.com", avatar: { downloadUrl: "https://store.example/z.png" }, addedAt: "2026-01-01T00:00:00Z" },
            { userId: "user-a", role: "ADMIN", displayName: "Anna", email: "anna@example.com", avatar: null, addedAt: "2026-02-01T00:00:00Z" },
            // A row with no id is dropped, as on the member list.
            { role: "VIEWER", displayName: "Nobody" },
          ],
        },
        { projectId: "project-2", issueCount: 0, memberCount: null },
        // An entry naming no project draws no card.
        { issueCount: 3, memberCount: 1, members: [] },
      ],
    });

    const stats = await new RestTaskaApi().getProjectStats();

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/project-stats");
    expect(stats).toEqual([
      {
        projectId: "project-1",
        issueCount: 9,
        memberCount: 7,
        members: [
          {
            userId: "user-z",
            role: "MEMBER",
            addedAt: "2026-01-01T00:00:00Z",
            user: { displayName: "Zed", email: "zed@example.com", avatarUrl: "https://store.example/z.png" },
          },
          {
            userId: "user-a",
            role: "ADMIN",
            addedAt: "2026-02-01T00:00:00Z",
            user: { displayName: "Anna", email: "anna@example.com", avatarUrl: null },
          },
        ],
      },
      // `0` is a count; `null` is the server not saying.
      { projectId: "project-2", issueCount: 0, memberCount: null, members: [] },
    ]);
  });

  it("answers an empty list for `{items: []}` and for no `items` at all", async () => {
    stubFetch({ items: [] });
    await expect(new RestTaskaApi().getProjectStats()).resolves.toEqual([]);
    vi.unstubAllGlobals();
    stubFetch({});
    await expect(new RestTaskaApi().getProjectStats()).resolves.toEqual([]);
  });

  it("rejects with the gateway's code and request id, all or nothing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        ({
          status: 503,
          ok: false,
          headers: { get: (name: string) => (name === "X-Request-Id" ? "5f1a-req" : null) },
          json: async () => ({ code: "UNAVAILABLE", message: "project-service is unavailable" }),
        }) as unknown as Response,
      ),
    );

    await expect(new RestTaskaApi().getProjectStats()).rejects.toMatchObject({
      code: "UNAVAILABLE",
      message: "project-service is unavailable",
      requestId: "5f1a-req",
    });
  });
});

describe("RestTaskaApi labels", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const stubFetch = (route: (input: string) => unknown, status = 200) => {
    const fetchStub = vi.fn(async (input: string, _init?: { method?: string; body?: string }) =>
      answer(status, route(input)),
    );
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the project's labels and fills in what the response left out", async () => {
    const fetchStub = stubFetch(() => ({
      items: [
        {
          id: "label-1",
          projectId: "project-1",
          name: "backend",
          color: "#0052cc",
          createdBy: "user-1",
          createdAt: "2026-08-20T09:00:00Z",
          deletedAt: null,
        },
        // Nothing in `ProjectLabelResponseDto` is required, so this is a legal
        // answer — and every field a screen reads has to survive it.
        { id: "label-2" },
      ],
    }));

    const labels = await new RestTaskaApi().listProjectLabels("project-1");

    expect(String(fetchStub.mock.calls[0][0])).toContain("/projects/project-1/labels");
    expect(labels[0]).toEqual({
      id: "label-1",
      projectId: "project-1",
      name: "backend",
      color: "#0052cc",
      createdBy: "user-1",
      createdAt: "2026-08-20T09:00:00Z",
      deletedAt: null,
    });
    // The project comes from the path the caller asked with, never from nothing.
    expect(labels[1]).toEqual({
      id: "label-2",
      projectId: "project-1",
      name: "",
      color: "",
      createdBy: "",
      createdAt: "",
      deletedAt: null,
    });
  });

  it("sends the name and the colour when a label is created", async () => {
    const fetchStub = stubFetch(() => ({ id: "label-9", name: "frontend", color: "#8b5cf6" }), 201);

    await new RestTaskaApi().createProjectLabel("project-1", { name: "frontend", color: "#8b5cf6" });

    const [url, init] = fetchStub.mock.calls[0];
    expect(String(url)).toContain("/projects/project-1/labels");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body ?? "{}")).toEqual({ name: "frontend", color: "#8b5cf6" });
  });

  it("PATCHes both fields, because the contract requires both even for a rename", async () => {
    const fetchStub = stubFetch(() => ({ id: "label-1", name: "platform", color: "#0052cc" }));

    await new RestTaskaApi().updateProjectLabel("project-1", "label-1", {
      name: "platform",
      color: "#0052cc",
    });

    const [url, init] = fetchStub.mock.calls[0];
    expect(String(url)).toContain("/projects/project-1/labels/label-1");
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(init?.body ?? "{}")).toEqual({ name: "platform", color: "#0052cc" });
  });

  it("deletes a project label by id", async () => {
    const fetchStub = stubFetch(() => undefined, 204);

    await new RestTaskaApi().deleteProjectLabel("project-1", "label-1");

    const [url, init] = fetchStub.mock.calls[0];
    expect(String(url)).toContain("/projects/project-1/labels/label-1");
    expect(init?.method).toBe("DELETE");
  });

  it("posts the label id to the issue's own label route and takes it off again", async () => {
    const fetchStub = stubFetch(() => ({ issueId: "issue-1", labelId: "label-1" }), 201);

    const api = new RestTaskaApi();
    await api.addIssueLabel("project-1", "issue-1", "label-1");

    const [addUrl, addInit] = fetchStub.mock.calls[0];
    expect(String(addUrl)).toContain("/projects/project-1/issues/issue-1/labels");
    expect(addInit?.method).toBe("POST");
    expect(JSON.parse(addInit?.body ?? "{}")).toEqual({ labelId: "label-1" });

    vi.unstubAllGlobals();
    const removeStub = stubFetch(() => undefined, 204);
    await api.removeIssueLabel("project-1", "issue-1", "label-1");

    const [removeUrl, removeInit] = removeStub.mock.calls[0];
    expect(String(removeUrl)).toContain("/projects/project-1/issues/issue-1/labels/label-1");
    expect(removeInit?.method).toBe("DELETE");
  });

  it("escapes the ids rather than letting them reshape the path", async () => {
    const fetchStub = stubFetch(() => undefined, 204);

    await new RestTaskaApi().removeIssueLabel("../../admin", "issue-1", "../../../etc");

    expect(String(fetchStub.mock.calls[0][0])).not.toContain("/../");
  });

  it("carries the label filter into the issue list query", async () => {
    const fetchStub = stubFetch(() => ({
      items: [{ id: "issue-1", labels: [{ id: "label-1", name: "backend", color: "#0052cc" }] }],
      totalCount: 1,
    }));

    const page = await new RestTaskaApi().listIssues("project-1", { labelId: "label-1", pageSize: 100 });

    expect(String(fetchStub.mock.calls[0][0])).toContain("labelId=label-1");
    // The list DTO carries the labels itself since TAS-195, so the board's chips
    // come out of this one response — no detail read behind it.
    expect(page.items[0].labels).toEqual([{ id: "label-1", name: "backend", color: "#0052cc" }]);
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("tells a detail read that sent no labels from one that sent none", async () => {
    // Since TAS-246 the panel's read carries its labels as a part of its own,
    // and issue-service leaves a part unset when its source fails. Absent or
    // `null` is "not sent", and the panel says so; `[]` is an empty list.
    stubFetch(() => ({ issue: { id: "issue-1", summary: "No labels here" }, history: [] }));
    expect((await new RestTaskaApi().getIssue("project-1", "issue-1")).issue.labels).toBeNull();

    stubFetch(() => ({ issue: { id: "issue-1", summary: "No labels here", labels: null }, history: [] }));
    expect((await new RestTaskaApi().getIssue("project-1", "issue-1")).issue.labels).toBeNull();

    stubFetch(() => ({ issue: { id: "issue-1", summary: "No labels here", labels: [] }, history: [] }));
    expect((await new RestTaskaApi().getIssue("project-1", "issue-1")).issue.labels).toEqual([]);
  });

  it("reads an issue's labels and keeps one whose colour never arrived", async () => {
    const fetchStub = stubFetch(() => ({
      items: [
        { id: "label-1", name: "backend", color: "#0052cc" },
        { id: "label-2", name: "no colour" },
      ],
    }));

    const labels = await new RestTaskaApi().listIssueLabels("project-1", "issue-1");

    expect(String(fetchStub.mock.calls[0][0])).toContain("/projects/project-1/issues/issue-1/labels");
    // Kept, not dropped: the label is on the issue whatever the gateway failed
    // to say about it, and the chip falls back to the accent when it is drawn.
    expect(labels).toEqual([
      { id: "label-1", name: "backend", color: "#0052cc" },
      { id: "label-2", name: "no colour", color: "" },
    ]);
  });
});

/**
 * The five watcher routes (TAS-193). All five are on the deployed gateway, and
 * that is measured rather than read off backend PR #144: `GET …/watchers` on
 * issue `API-2` answered `200 {"totalCount":1,"watchers":[{…}]}` with a
 * `GLOBAL_ADMIN` token on 2026-09-08, and on 2026-09-09 each of the five was
 * probed with an invalid uuid and no credentials — `GET`, both `…/watchers/me`
 * verbs and `DELETE …/watchers/{userId}` answer `400 INVALID_ARGUMENT`, `POST
 * …/watchers` answers `415 UNSUPPORTED_MEDIA_TYPE` after matching the route,
 * and a `…/watchers-nope` control answers the static-resource `404`.
 *
 * What that establishes is that the paths exist. The four write *answers* are
 * still read out of the contract, so what these cases pin is the request this
 * client sends and the facts it reads back — not proof that the gateway sends
 * those bodies.
 */
describe("RestTaskaApi watchers", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const stubFetch = (route: (input: string) => unknown, status = 200) => {
    const fetchStub = vi.fn(async (input: string, _init?: { method?: string; body?: string }) =>
      answer(status, route(input)),
    );
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the array the gateway actually sends, which is `watchers` and not `items`", async () => {
    // The body is the measured one, field for field. Every other list on this
    // gateway answers with `items`, so a mapper that reached for that here
    // would map a populated answer to an empty list and never fail — the
    // failure this case exists to make loud.
    const fetchStub = stubFetch(() => ({
      totalCount: 1,
      watchers: [
        {
          id: "6f1d2c33-0aa1-4a1e-9d10-1b2c3d4e5f60",
          issueId: "issue-1",
          projectId: "project-1",
          userId: "user-9",
          createdAt: "2026-09-02T10:15:00Z",
          createdBy: "user-9",
        },
      ],
      // Present and ignored, so a gateway that grew an `items` alias could not
      // make this test pass by accident.
      items: [],
    }));

    const result = await new RestTaskaApi().listIssueWatchers("project-1", "issue-1");

    expect(String(fetchStub.mock.calls[0][0])).toContain("/projects/project-1/issues/issue-1/watchers");
    expect(result.totalCount).toBe(1);
    expect(result.watchers).toEqual([
      {
        id: "6f1d2c33-0aa1-4a1e-9d10-1b2c3d4e5f60",
        issueId: "issue-1",
        projectId: "project-1",
        userId: "user-9",
        createdAt: "2026-09-02T10:15:00Z",
        createdBy: "user-9",
        displayName: null,
        avatarUrl: null,
        deleted: false,
      },
    ]);
  });

  it("keeps a count of zero and turns a missing one into null", async () => {
    // No field of any watcher schema is `required`, so both of these are legal
    // answers — and they mean different things. "Nobody is watching" is a fact
    // about the issue; "the server did not say" is an admission about the
    // response, and a `?? 0` here would print the first over the second.
    stubFetch(() => ({ watchers: [] }));
    await expect(new RestTaskaApi().listIssueWatchers("project-1", "issue-1")).resolves.toEqual({
      watchers: [],
      totalCount: null,
    });

    stubFetch(() => ({ totalCount: 0, watchers: [] }));
    await expect(new RestTaskaApi().listIssueWatchers("project-1", "issue-1")).resolves.toEqual({
      watchers: [],
      totalCount: 0,
    });
  });

  it("fills a row's issue and project from the path, and never its user", async () => {
    stubFetch(() => ({ watchers: [{ id: "watch-1" }] }));

    const { watchers } = await new RestTaskaApi().listIssueWatchers("project-1", "issue-1");

    // The route was scoped to this project and this issue, so those two are
    // recovered rather than invented. Nothing in the request says who is
    // watching, so `userId` stays blank and the panel draws an unnamed row —
    // it does not attribute the subscription to somebody.
    expect(watchers[0]).toEqual({
      id: "watch-1",
      issueId: "issue-1",
      projectId: "project-1",
      userId: "",
      createdAt: "",
      createdBy: "",
      displayName: null,
      avatarUrl: null,
      deleted: false,
    });
  });

  it("sends no body on either half of the me pair", async () => {
    const put = stubFetch(() => ({ watcher: { id: "watch-1", userId: "user-9" }, watchersCount: 2 }));
    const watched = await new RestTaskaApi().watchIssue("project-1", "issue-1");

    const [putUrl, putInit] = put.mock.calls[0];
    expect(String(putUrl)).toContain("/projects/project-1/issues/issue-1/watchers/me");
    expect(putInit?.method).toBe("PUT");
    // The contract declares no request schema for this route and says the user
    // comes from the Gateway context. A body would be a claim the JWT already
    // answers.
    expect(putInit?.body).toBeUndefined();
    expect(watched.watchersCount).toBe(2);
    expect(watched.watcher).toMatchObject({ userId: "user-9", issueId: "issue-1", projectId: "project-1" });

    const del = stubFetch(() => ({ issueId: "issue-1", removed: true, watchersCount: 1 }));
    await new RestTaskaApi().unwatchIssue("project-1", "issue-1");

    const [delUrl, delInit] = del.mock.calls[0];
    expect(String(delUrl)).toContain("/projects/project-1/issues/issue-1/watchers/me");
    expect(delInit?.method).toBe("DELETE");
    expect(delInit?.body).toBeUndefined();
  });

  it("reads `removed` as sent, and treats an unstated one as nothing removed", async () => {
    stubFetch(() => ({ issueId: "issue-1", removed: false, watchersCount: 3 }));
    await expect(new RestTaskaApi().unwatchIssue("project-1", "issue-1")).resolves.toEqual({
      issueId: "issue-1",
      removed: false,
      watchersCount: 3,
    });

    // A response that omits the flag has not claimed a subscription was
    // deleted, and announcing a change nobody can evidence is what this field
    // exists to prevent. The end state is the same either way.
    stubFetch(() => ({ watchersCount: 3 }));
    await expect(new RestTaskaApi().unwatchIssue("project-1", "issue-1")).resolves.toEqual({
      issueId: "issue-1",
      removed: false,
      watchersCount: 3,
    });
  });

  it("names the user in the body when an admin adds one, and in the path when one is removed", async () => {
    const post = stubFetch(() => ({ watcher: { id: "watch-2", userId: "user-7" }, watchersCount: 4 }));
    await new RestTaskaApi().addIssueWatcher("project-1", "issue-1", "user-7");

    const [postUrl, postInit] = post.mock.calls[0];
    expect(String(postUrl)).toContain("/projects/project-1/issues/issue-1/watchers");
    expect(String(postUrl)).not.toContain("/watchers/me");
    expect(postInit?.method).toBe("POST");
    expect(JSON.parse(postInit?.body ?? "{}")).toEqual({ userId: "user-7" });

    const del = stubFetch(() => ({ issueId: "issue-1", removed: true, watchersCount: 3 }));
    await expect(
      new RestTaskaApi().removeIssueWatcher("project-1", "issue-1", "user-7"),
    ).resolves.toMatchObject({ removed: true, watchersCount: 3 });

    const [delUrl, delInit] = del.mock.calls[0];
    expect(String(delUrl)).toContain("/projects/project-1/issues/issue-1/watchers/user-7");
    expect(delInit?.method).toBe("DELETE");
  });

  it("carries a 403 on an admin route up as one, rather than as an empty answer", async () => {
    stubFetch(() => ({ code: "PERMISSION_DENIED", message: "Not allowed role" }), 403);

    const failure = await new RestTaskaApi()
      .addIssueWatcher("project-1", "issue-1", "user-7")
      .catch((error: unknown) => error);

    expect(isMissingOrForbidden(failure)).toBe(true);
    expect(failure).toMatchObject({ status: 403, code: "PERMISSION_DENIED", message: "Not allowed role" });
  });
});

/**
 * The admin user writes (TAS-186). All three are on the deployed gateway since
 * backend PR #146, measured 2026-09-08 — but only far enough to know the paths
 * are mapped (an invalid uuid answers `400 INVALID_ARGUMENT`), because probing
 * further would mean mutating a real account. So the success and refusal bodies
 * below are still read out of the backend source rather than off the wire, and
 * what these pin is the shape the client sends and the facts it reads back
 * (docs/ai/API-DIVERGENCE.md).
 */
describe("RestTaskaApi admin user writes", () => {
  // `_input` exists only so the stubs below declare the parameter they are
  // asserted on; without it `mock.calls[0][0]` is not typed.
  const answer = (status: number, body: unknown, requestId?: string, _input?: string) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (name: string) => (name === "X-Request-Id" ? (requestId ?? null) : null) },
      json: async () => body,
    }) as unknown as Response;

  // A real instant, under the name the wire actually uses. This fixture used to
  // carry the 1970 epoch, which encoded a belief about the backend — that it
  // left the field unset — that turned out to be stale; and it then spelled the
  // field `updatedAt`, which the gateway never sent
  // (`AdminUserManagementMapper.setChangedAt`), so the test agreed with the
  // bug. A fixture is data, not a claim, and one carrying a retired assumption
  // is how the assumption gets read back as evidence.
  const change = {
    userId: "1cf0dc4e-0000-4000-8000-000000000001",
    previousStatus: "ACTIVE",
    currentStatus: "BLOCKED",
    changedAt: "2026-08-25T14:03:11Z",
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts the reason to the block path and reads the transition back", async () => {
    const fetchStub = vi.fn(async (input: string) => answer(200, change, undefined, input));
    vi.stubGlobal("fetch", fetchStub);

    const result = await new RestTaskaApi().blockUser(change.userId, "Left the company");

    const [url, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(`/admin/users/${change.userId}/block`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body)) as unknown).toEqual({ reason: "Left the company" });
    expect(result).toEqual(change);
  });

  it("posts to the unblock path, which is the same body and a different route", async () => {
    const fetchStub = vi.fn(async (input: string) =>
      answer(200, { ...change, previousStatus: "BLOCKED", currentStatus: "ACTIVE" }, undefined, input),
    );
    vi.stubGlobal("fetch", fetchStub);

    const result = await new RestTaskaApi().unblockUser(change.userId, "Back from leave");

    expect(String(fetchStub.mock.calls[0][0])).toContain(`/admin/users/${change.userId}/unblock`);
    expect(result.currentStatus).toBe("ACTIVE");
  });

  it("reads the timestamp under the wire's name and does not fall back to the one it never sent", async () => {
    // TAS-188's first fact. `AdminUserManagementMapper` calls `setChangedAt`
    // and `UserStatusResponseDto` requires `changedAt`; this client read
    // `updatedAt`, which produced `undefined` in a field typed `string` with no
    // error and nothing on screen to notice.
    //
    // No fallback to the old name, and that is a decision rather than an
    // omission: the routes were unmapped on every gateway that ran before
    // backend PR #146, and the first one to serve them serves `changedAt`, so no
    // gateway has ever answered `updatedAt` and accepting it would be a
    // compatibility shim for a version of the backend that never existed.
    const fetchStub = vi.fn(async (input: string) =>
      answer(200, { userId: change.userId, previousStatus: "ACTIVE", currentStatus: "BLOCKED", updatedAt: change.changedAt }, undefined, input),
    );
    vi.stubGlobal("fetch", fetchStub);

    const result = await new RestTaskaApi().blockUser(change.userId, "Left the company");

    expect(result.changedAt).toBeUndefined();
    expect(Object.keys(result).sort()).toEqual(["changedAt", "currentStatus", "previousStatus", "userId"]);
  });

  it("posts to the reset-lockout path, which is the third route and the same body", async () => {
    const fetchStub = vi.fn(async (input: string) =>
      answer(200, { ...change, previousStatus: "LOCKED", currentStatus: "ACTIVE" }, undefined, input),
    );
    vi.stubGlobal("fetch", fetchStub);

    const result = await new RestTaskaApi().resetCredentialLockout(change.userId, "Called in, identity confirmed");

    const [url, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(`/admin/users/${change.userId}/reset-lockout`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body)) as unknown).toEqual({ reason: "Called in, identity confirmed" });
    // The server always reports this transition for a successful reset, which
    // is why the confirmation can name it before asking.
    expect(result).toMatchObject({ previousStatus: "LOCKED", currentStatus: "ACTIVE" });
  });

  it("guards the reset-lockout reason on this side of the wire too", async () => {
    const fetchStub = vi.fn(async (input: string) => answer(200, change, undefined, input));
    vi.stubGlobal("fetch", fetchStub);
    const api = new RestTaskaApi();

    await expect(api.resetCredentialLockout(change.userId, " \n ")).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      status: 400,
      message: "A reason is required",
    });
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("carries the reset-lockout refusal up as the 400 it is, code and wording intact", async () => {
    // Measured off `AdminUserManagementServiceImpl.resetCredentialLockout` and
    // `RestErrorMapper.mapGrpcCodeToHttpStatus`: FAILED_PRECONDITION maps to
    // **400**, not to the 409 the backend PR's own gateway test asserts — that
    // test mocks the client's error and measures nothing. The section reads
    // this by its code (`isConflict`), which is the half that survives either
    // answer.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(400, { code: "FAILED_PRECONDITION", message: "User is not in LOCKED status" }, "req-4")),
    );

    await expect(new RestTaskaApi().resetCredentialLockout(change.userId, "Not locked")).rejects.toMatchObject({
      status: 400,
      code: "FAILED_PRECONDITION",
      message: "User is not in LOCKED status",
      requestId: "req-4",
    });
  });

  it("passes both of reset-lockout's 404 sentences through as they arrived", async () => {
    // One status and one code for two different things — no such user, and a
    // locked account with no PASSWORD credential row. Nothing may branch on the
    // wording, so nothing may replace it either.
    for (const message of ["User not found", "Credential not found"]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => answer(404, { code: "NOT_FOUND", message })),
      );

      await expect(new RestTaskaApi().resetCredentialLockout(change.userId, "Reason")).rejects.toMatchObject({
        status: 404,
        code: "NOT_FOUND",
        message,
      });
    }
  });

  it("trims the reason and never sends a blank one", async () => {
    const fetchStub = vi.fn(async (input: string) => answer(200, change, undefined, input));
    vi.stubGlobal("fetch", fetchStub);
    const api = new RestTaskaApi();

    await api.blockUser(change.userId, "  Left the company  ");
    expect(JSON.parse(String((fetchStub.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as unknown).toEqual({
      reason: "Left the company",
    });

    // Whitespace-only is `@NotBlank` on the server, so the request is not spent
    // at all — and the refusal wears the same code and wording the mock uses,
    // so a caller cannot tell which side stopped it.
    await expect(api.blockUser(change.userId, "   ")).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      status: 400,
      message: "A reason is required",
    });
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("refuses an over-long reason on this side too, exactly as the mock does", async () => {
    // The interchangeability rule AGENTS.md states, pinned on the side that
    // used to break it: the mock has always refused a reason past 550 and this
    // implementation sent it, so the same call answered differently in the two
    // modes. Same code, same status, same sentence, and no request spent.
    const fetchStub = vi.fn(async (input: string) => answer(200, change, undefined, input));
    vi.stubGlobal("fetch", fetchStub);
    const api = new RestTaskaApi();

    for (const write of [
      () => api.blockUser(change.userId, "x".repeat(551)),
      () => api.unblockUser(change.userId, "x".repeat(600)),
      () => api.resetCredentialLockout(change.userId, "x".repeat(551)),
    ]) {
      await expect(write()).rejects.toMatchObject({
        code: "INVALID_ARGUMENT",
        status: 400,
        message: "A reason is at most 550 characters",
      });
    }
    expect(fetchStub).not.toHaveBeenCalled();

    // 550 exactly goes out — the bound is inclusive, and it is measured on the
    // trimmed value, so trailing whitespace is not what tips a reason over it.
    await api.blockUser(change.userId, `  ${"x".repeat(550)}  `);
    expect(JSON.parse(String((fetchStub.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as unknown).toEqual({
      reason: "x".repeat(550),
    });
  });

  it("percent-encodes the user id rather than pasting it into the path", async () => {
    const fetchStub = vi.fn(async (input: string) => answer(200, change, undefined, input));
    vi.stubGlobal("fetch", fetchStub);

    await new RestTaskaApi().blockUser("a/b?c", "Reason");

    expect(String(fetchStub.mock.calls[0][0])).toContain("/admin/users/a%2Fb%3Fc/block");
  });

  it("carries the gateway's status, code, wording and request id up to the dialog", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        answer(409, { code: "FAILED_PRECONDITION", message: "Cannot block the last active global admin" }, "req-9"),
      ),
    );

    await expect(new RestTaskaApi().blockUser(change.userId, "Testing the guard")).rejects.toMatchObject({
      status: 409,
      code: "FAILED_PRECONDITION",
      message: "Cannot block the last active global admin",
      requestId: "req-9",
    });
  });
});

/**
 * `POST /admin/outbox/{service}/{eventId}/retry` (TAS-194, backend TAS-106) as
 * `RestTaskaApi` puts it on the wire.
 *
 * What is pinned here and nowhere else: the path, the body, and the reason
 * guard's *own* bound. The mock demonstrates which events may be retried and
 * what the retry changes; only this side can show that the request carries
 * `{reason}` to `/admin/outbox/{service}/{eventId}/retry` and that a 1000-
 * character reason is sent rather than refused — the mistake a shared guard with
 * the admin user writes' 550 would have made, silently, at the boundary.
 */
describe("RestTaskaApi outbox retry", () => {
  const answer = (status: number, body: unknown, requestId?: string, _input?: string) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (name: string) => (name === "X-Request-Id" ? (requestId ?? null) : null) },
      json: async () => body,
    }) as unknown as Response;

  const eventId = "7e00001-0000-4000-8000-000000000001";
  const accepted = { eventId, status: "NEW", attempts: 5 };

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts the reason to the retry path and reads the new state back", async () => {
    const fetchStub = vi.fn(async (input: string) => answer(200, accepted, undefined, input));
    vi.stubGlobal("fetch", fetchStub);

    const result = await new RestTaskaApi().retryOutboxEvent("project", eventId, "  Kafka is back  ");

    const [url, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`/api/v1/admin/outbox/project/${eventId}/retry`);
    expect(init.method).toBe("POST");
    // Trimmed, which is also what admin-service stores in the audit row.
    expect(JSON.parse(String(init.body)) as unknown).toEqual({ reason: "Kafka is back" });
    expect(result).toEqual({ eventId, status: "NEW", attempts: 5 });
  });

  it("reads an omitted or null attempts as null rather than as zero", async () => {
    // `attempts` is outside the schema's `required` list *and* declared
    // nullable, so both spellings arrive — and neither is the number 0, which
    // would say the event has never been tried.
    vi.stubGlobal("fetch", vi.fn(async () => answer(200, { eventId, status: "NEW" })));
    await expect(new RestTaskaApi().retryOutboxEvent("auth", eventId, "Go")).resolves.toMatchObject({
      attempts: null,
    });

    vi.stubGlobal("fetch", vi.fn(async () => answer(200, { eventId, status: "NEW", attempts: null })));
    await expect(new RestTaskaApi().retryOutboxEvent("auth", eventId, "Go")).resolves.toMatchObject({
      attempts: null,
    });
  });

  it("escapes the event id rather than letting it reshape the path", async () => {
    const fetchStub = vi.fn(async (input: string) => answer(200, accepted, undefined, input));
    vi.stubGlobal("fetch", fetchStub);

    await new RestTaskaApi().retryOutboxEvent("issue", "../../../users/1/block", "Nice try");

    expect(String(fetchStub.mock.calls[0][0])).not.toContain("/../");
  });

  /**
   * The whole reason this route has a guard of its own. 550 is the admin *user*
   * writes' limit; this one accepts 1000, and a build that shared the constant
   * would refuse 551 here — a request the server would have taken — with a
   * message naming a number the contract does not state for this route.
   */
  it("sends a 1000-character reason and refuses 1001, without reaching the network", async () => {
    const fetchStub = vi.fn(async (input: string) => answer(200, accepted, undefined, input));
    vi.stubGlobal("fetch", fetchStub);

    await new RestTaskaApi().retryOutboxEvent("auth", eventId, "x".repeat(1000));
    expect(fetchStub).toHaveBeenCalledTimes(1);

    await expect(new RestTaskaApi().retryOutboxEvent("auth", eventId, "x".repeat(1001))).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      status: 400,
      message: "A reason is at most 1000 characters",
    });
    // Refused here, so nothing was spent on a request that could not succeed.
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("refuses a blank reason before the request, with the same sentence the mock uses", async () => {
    const fetchStub = vi.fn(async (input: string) => answer(200, accepted, undefined, input));
    vi.stubGlobal("fetch", fetchStub);

    await expect(new RestTaskaApi().retryOutboxEvent("auth", eventId, "   ")).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      status: 400,
      message: "A reason is required",
    });
    expect(fetchStub).not.toHaveBeenCalled();
  });

  /**
   * The refusal this feature is most careful about, and the one a status check
   * alone would misfile. `FAILED_PRECONDITION` maps to **400**, not 409, so the
   * dialog reaches its "conflict" sentence through `isConflict`'s code arm —
   * and the request id has to survive, because this area is where it earns its
   * place.
   */
  it("carries the not-eligible refusal through as a 400 with its code and request id", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        answer(
          400,
          { code: "FAILED_PRECONDITION", message: "Outbox event with status NEW is not eligible for retry" },
          "req-42",
        ),
      ),
    );

    await expect(new RestTaskaApi().retryOutboxEvent("auth", eventId, "Testing the guard")).rejects.toMatchObject({
      status: 400,
      code: "FAILED_PRECONDITION",
      message: "Outbox event with status NEW is not eligible for retry",
      requestId: "req-42",
    });
  });
});

/**
 * The five planning fields (TAS-189) as `RestTaskaApi` reads them and puts them
 * on a create. The edit is a PATCH since TAS-246 and has its own block below.
 */
describe("RestTaskaApi issue planning fields", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  interface Init {
    method?: string;
    body?: string;
  }

  const stubFetch = (route: (input: string, init?: Init) => unknown, status = 200) => {
    const fetchStub = vi.fn(async (input: string, init?: Init) => answer(status, route(input, init)));
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  /** The detail read, with whatever the gateway of the day carries on it. */
  const storedIssue = (planning: Record<string, unknown> = {}) => ({
    issue: {
      id: "issue-1",
      projectId: "project-1",
      issueNumber: 101,
      issueKey: "TAS-101",
      issueType: "BUG",
      summary: "Login form validation fails on empty email",
      description: "Returns a 500 instead of a 400.",
      status: "IN_PROGRESS",
      priority: "HIGH",
      assigneeId: "user-mark",
      reporterId: "user-anna",
      createdAt: "2026-06-12T09:10:00Z",
      updatedAt: "2026-06-12T09:11:00Z",
      version: 4,
      deletedAt: null,
      labels: [],
      ...planning,
    },
    history: [],
  });

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("folds an absent planning field to null instead of leaving it undefined", async () => {
    // The trap a spread hides: five members typed `number | null` that are
    // actually `undefined`, which type-checks and renders "undefined".
    stubFetch(() => storedIssue());

    const { issue } = await new RestTaskaApi().getIssue("project-1", "issue-1");

    expect(issue).toMatchObject({
      storyPoints: null,
      startDate: null,
      dueDate: null,
      originalEstimateMinutes: null,
      remainingEstimateMinutes: null,
    });
    for (const key of ["storyPoints", "startDate", "dueDate", "originalEstimateMinutes", "remainingEstimateMinutes"]) {
      expect(Object.values(issue)).not.toContain(undefined);
      expect(issue).toHaveProperty(key);
    }
  });

  it("sends only the planning fields a create states", async () => {
    const fetchStub = stubFetch(() => storedIssue({ storyPoints: 2.5 }).issue, 201);

    await new RestTaskaApi().createIssue("project-1", {
      issueType: "TASK",
      summary: "Plan the migration",
      description: "With dates.",
      priority: "MEDIUM",
      storyPoints: 2.5,
      startDate: "2026-09-01",
      // Explicitly nothing, and on a create that is the same as not saying it.
      dueDate: null,
    }, crypto.randomUUID());

    expect(JSON.parse(fetchStub.mock.calls[0][1]?.body ?? "{}")).toEqual({
      issueType: "TASK",
      summary: "Plan the migration",
      description: "With dates.",
      priority: "MEDIUM",
      storyPoints: 2.5,
      startDate: "2026-09-01",
    });
  });

  // Backend TAS-428: the column's status goes on the create; "New" sends none.
  it("puts statusKey on a create only when one is stated", async () => {
    const fetchStub = stubFetch(() => storedIssue().issue, 201);

    await new RestTaskaApi().createIssue("project-1", {
      issueType: "EPIC",
      statusKey: "IN_REVIEW",
      summary: "From the column",
      description: "",
      priority: "MEDIUM",
    }, crypto.randomUUID());
    await new RestTaskaApi().createIssue("project-1", { issueType: "TASK", summary: "From New", description: "", priority: "LOW" }, crypto.randomUUID());

    expect(JSON.parse(fetchStub.mock.calls[0][1]?.body ?? "{}")).toEqual({
      issueType: "EPIC",
      statusKey: "IN_REVIEW",
      summary: "From the column",
      description: "",
      priority: "MEDIUM",
    });
    expect(JSON.parse(fetchStub.mock.calls[1][1]?.body ?? "{}")).not.toHaveProperty("statusKey");
  });

  // Backend TAS-431: the issue's own total, on every issue answer, read as a
  // whole number of minutes >= 0 or nothing.
  it("reads timeSpentMinutes off the issue as whole minutes, and anything else as null", async () => {
    for (const [wire, read] of [
      [3150, 3150],
      [0, 0],
      [undefined, null],
      [null, null],
      [-5, null],
      [1.5, null],
      ["90", null],
    ] as const) {
      vi.unstubAllGlobals();
      stubFetch(() => storedIssue(wire === undefined ? {} : { timeSpentMinutes: wire }));
      const { issue } = await new RestTaskaApi().getIssue("project-1", "issue-1");
      expect(issue.timeSpentMinutes, String(wire)).toBe(read);
    }
    vi.unstubAllGlobals();
    stubFetch(() => ({ ...storedIssue().issue, timeSpentMinutes: 45 }));
    await expect(new RestTaskaApi().getIssueByKey("TAS-101")).resolves.toMatchObject({ timeSpentMinutes: 45 });
  });

  // Backend TAS-431: the people a history event's payload names, by id —
  // each summary read like `actor`, anything that is not one left out.
  it("reads a history event's participants by id, and none when the field is absent or not a map", async () => {
    stubFetch(() => ({
      ...storedIssue(),
      history: [
        {
          id: "h-1",
          eventType: "ASSIGNED",
          actorUserId: "user-anna",
          occurredAt: "2026-06-12T09:12:00Z",
          payload: { previousAssigneeId: null, assigneeId: "user-vera" },
          participants: {
            "user-vera": { id: "user-vera", displayName: "Vera Former", avatarUrl: "" },
            "user-blank": { displayName: " " },
            "user-broken": "not a summary",
          },
        },
        { id: "h-2", eventType: "CREATED", actorUserId: "user-anna", occurredAt: "2026-06-12T09:10:00Z", payload: {} },
        { id: "h-3", eventType: "CREATED", actorUserId: "user-anna", occurredAt: "2026-06-12T09:10:00Z", payload: {}, participants: [] },
      ],
    }));

    const { history } = await new RestTaskaApi().getIssue("project-1", "issue-1");

    expect(history[0].participants).toEqual({
      "user-vera": { id: "user-vera", displayName: "Vera Former", avatarUrl: null, deleted: false },
      "user-blank": { id: "user-blank", displayName: null, avatarUrl: null, deleted: false },
    });
    expect(history[1].participants).toEqual({});
    expect(history[2].participants).toEqual({});
  });

  it("refuses a create the gateway would refuse, without spending the request", async () => {
    const fetchStub = stubFetch(() => storedIssue().issue, 201);

    await expect(
      new RestTaskaApi().createIssue("project-1", {
        issueType: "TASK",
        summary: "Backwards",
        description: "",
        priority: "LOW",
        startDate: "2026-09-30",
        dueDate: "2026-09-01",
      }, crypto.randomUUID()),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT", status: 400 });

    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("carries storyPoints off a search hit and folds an absent one to null", async () => {
    stubFetch(() => ({
      items: [
        { id: "issue-1", issueKey: "TAS-101", summary: "One", issueType: "BUG", priority: "HIGH", storyPoints: 0 },
        { id: "issue-2", issueKey: "TAS-102", summary: "Two", issueType: "TASK", priority: "LOW" },
      ],
      totalCount: 2,
    }));

    const { items } = await new RestTaskaApi().searchIssues({ query: "form" });

    // Zero is an estimate; the missing one is not.
    expect(items[0].storyPoints).toBe(0);
    expect(items[1].storyPoints).toBeNull();
    // And the hit is still as narrow as `IssueShortResponseDto`.
    expect(Object.keys(items[0]).sort()).toEqual([
      "assigneeId",
      "id",
      "issueKey",
      "issueType",
      "issueTypeColor",
      "issueTypeIcon",
      "issueTypeName",
      "issueTypeShape",
      "priority",
      "projectId",
      "projectKey",
      "statusKey",
      "storyPoints",
      "summary",
    ]);
  });
});


/**
 * The issue edit as `RestTaskaApi` puts it on the wire since TAS-246:
 * `PATCH /issues/{issueId}` with `If-Match`, one request, and a body of only
 * what the caller stated (backend TAS-215, read at develop `60d62ee`). What is
 * pinned here cannot be seen from the mock: the headers, the exact body, and
 * how a 409 is told apart from any other.
 */
describe("RestTaskaApi issue writes", () => {
  interface Init {
    method?: string;
    body?: string;
    headers?: Record<string, string>;
  }
  interface Reply {
    status: number;
    body?: unknown;
    requestId?: string;
  }

  const answer = ({ status, body, requestId }: Reply) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (name: string) => (name === "X-Request-Id" ? (requestId ?? null) : null) },
      json: async () => body,
    }) as unknown as Response;

  const stubFetch = (reply: (input: string, init?: Init) => Reply) => {
    const fetchStub = vi.fn(async (input: string, init?: Init) => answer(reply(input, init)));
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  /** `IssueResponseDto` as the PATCH answers it — `labels` always `[]`, on 200 and 409 alike. */
  const issueBody = (over: Record<string, unknown> = {}) => ({
    id: "issue-1",
    projectId: "project-1",
    issueNumber: 101,
    issueKey: "TAS-101",
    issueType: "BUG",
    summary: "Login form validation fails on empty email",
    description: "Returns a 500 instead of a 400.",
    status: "IN_PROGRESS",
    priority: "HIGH",
    assigneeId: "user-mark",
    reporterId: "user-anna",
    createdAt: "2026-06-12T09:10:00Z",
    updatedAt: "2026-06-12T09:11:00Z",
    version: 5,
    deletedAt: null,
    labels: [],
    storyPoints: 3,
    startDate: "2026-06-15",
    dueDate: "2026-06-26",
    ...over,
  });

  const sentBody = (fetchStub: ReturnType<typeof stubFetch>, call = 0) =>
    JSON.parse(fetchStub.mock.calls[call][1]?.body ?? "{}") as Record<string, unknown>;

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends one PATCH with If-Match and only the key that changed", async () => {
    const fetchStub = stubFetch(() => ({ status: 200, body: issueBody({ summary: "Revisited" }) }));

    await new RestTaskaApi().updateIssue("project-1", "issue-1", { summary: "Revisited" }, 4);

    // No read before the write: a merge patch leaves what it does not mention.
    expect(fetchStub).toHaveBeenCalledTimes(1);
    const [path, init] = fetchStub.mock.calls[0];
    expect(path).toBe("/api/v1/issues/issue-1");
    expect(init?.method).toBe("PATCH");
    expect(init?.headers?.["If-Match"]).toBe('"4"');
    expect(sentBody(fetchStub)).toEqual({ summary: "Revisited" });
  });

  // Backend TAS-422: a transition carries the version too, and a stale one is
  // 409 ABORTED with the current version and status in `details`.
  it("sends a transition with If-Match when it holds a version, and only then", async () => {
    const fetchStub = stubFetch(() => ({ status: 200, body: { issue: issueBody({ status: "DONE", version: 6 }), history: [] } }));
    const api = new RestTaskaApi();

    await api.transitionIssue("project-1", "issue-1", "t-close", 5);
    await api.transitionIssue("project-1", "issue-1", "t-close");

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/issues/issue-1/transition/t-close");
    expect(fetchStub.mock.calls[0][1]?.method).toBe("PUT");
    expect(fetchStub.mock.calls[0][1]?.headers?.["If-Match"]).toBe('"5"');
    expect(fetchStub.mock.calls[1][1]?.headers?.["If-Match"]).toBeUndefined();
  });

  it("carries a stale transition's 409 ABORTED as the code, details and request id, and refuses an unusable version unsent", async () => {
    const fetchStub = stubFetch(() => ({
      status: 409,
      requestId: "req-422",
      body: {
        code: "ABORTED",
        message: "Issue version does not match expected version",
        details: { currentVersion: "7", currentStatus: "IN_PROGRESS" },
      },
    }));
    const api = new RestTaskaApi();

    const refused = await api.transitionIssue("project-1", "issue-1", "t-close", 5).catch((error: unknown) => error);

    expect(apiErrorFacts(refused)).toMatchObject({
      status: 409,
      code: "ABORTED",
      requestId: "req-422",
      details: { currentVersion: "7", currentStatus: "IN_PROGRESS" },
    });
    expect(isTransitionConflict(refused)).toBe(true);
    // Never retried here, with the current version or otherwise.
    expect(fetchStub).toHaveBeenCalledTimes(1);

    await expect(api.transitionIssue("project-1", "issue-1", "t-close", 0)).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      status: 400,
    });
    await expect(api.transitionIssue("project-1", "issue-1", "t-close", 1.5)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("keeps null for every clearable key, leaves undefined out, and sends a zero", async () => {
    const fetchStub = stubFetch(() => ({ status: 200, body: issueBody() }));
    const api = new RestTaskaApi();

    await api.updateIssue(
      "project-1",
      "issue-1",
      {
        description: null,
        assigneeId: null,
        storyPoints: null,
        startDate: null,
        dueDate: null,
        originalEstimateMinutes: null,
        remainingEstimateMinutes: null,
        priority: undefined,
      },
      4,
    );
    expect(sentBody(fetchStub)).toEqual({
      description: null,
      assigneeId: null,
      storyPoints: null,
      startDate: null,
      dueDate: null,
      originalEstimateMinutes: null,
      remainingEstimateMinutes: null,
    });

    await api.updateIssue("project-1", "issue-1", { storyPoints: 0, originalEstimateMinutes: 0 }, 4);
    expect(sentBody(fetchStub, 1)).toEqual({ storyPoints: 0, originalEstimateMinutes: 0 });
  });

  it("never puts a key outside the contract on the wire", async () => {
    const fetchStub = stubFetch(() => ({ status: 200, body: issueBody() }));
    const wide = { priority: "LOW", version: 9, labels: [], status: "DONE" } as unknown as UpdateIssueInput;

    await new RestTaskaApi().updateIssue("project-1", "issue-1", wide, 4);

    expect(sentBody(fetchStub)).toEqual({ priority: "LOW" });
  });

  it("maps the answer without labels, which this route never fills", async () => {
    stubFetch(() => ({ status: 200, body: issueBody({ storyPoints: 0, assigneeId: "" }) }));

    const answer = await new RestTaskaApi().updateIssue("project-1", "issue-1", { storyPoints: 0 }, 4);

    expect(answer).not.toHaveProperty("labels");
    expect(answer).toMatchObject({ version: 5, storyPoints: 0, assigneeId: null, remainingEstimateMinutes: null });
  });

  it("turns a 409 carrying the issue into a version conflict with the server's issue", async () => {
    stubFetch(() => ({
      status: 409,
      body: issueBody({ version: 7, priority: "LOW" }),
      requestId: "req-409",
    }));

    const failure = await new RestTaskaApi()
      .updateIssue("project-1", "issue-1", { priority: "HIGH" }, 4)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(IssueVersionConflictError);
    const conflict = failure as IssueVersionConflictError;
    expect(conflict).toMatchObject({ expectedVersion: 4, requestId: "req-409", status: 409 });
    expect(conflict.current).toMatchObject({ id: "issue-1", version: 7, priority: "LOW" });
    expect(conflict.current).not.toHaveProperty("labels");
    expect(isConflict(conflict)).toBe(true);
    expect(apiErrorFacts(conflict)).toMatchObject({ requestId: "req-409", status: 409 });
  });

  it("leaves a 409 without an issue in it as the plain ApiError it is", async () => {
    stubFetch(() => ({ status: 409, body: { code: "ABORTED", message: "Concurrent update" } }));

    const failure = await new RestTaskaApi()
      .updateIssue("project-1", "issue-1", { priority: "HIGH" }, 4)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).not.toBeInstanceOf(IssueVersionConflictError);
    expect(failure).toMatchObject({ status: 409, code: "ABORTED", message: "Concurrent update" });
  });

  it("passes the server's date-order refusal through in its own words", async () => {
    // The merged pair is the server's to check since TAS-246; the client no
    // longer refuses a date against the stored one.
    const sentence = "Start date: 2026-07-01 must not be after Due date: 2026-06-26";
    const fetchStub = stubFetch(() => ({ status: 400, body: { code: "INVALID_ARGUMENT", message: sentence } }));

    await expect(
      new RestTaskaApi().updateIssue("project-1", "issue-1", { startDate: "2026-07-01" }, 4),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT", status: 400, message: sentence });
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("refuses what cannot succeed without spending a request", async () => {
    const fetchStub = stubFetch(() => ({ status: 200, body: issueBody() }));
    const api = new RestTaskaApi();
    const refused = (input: UpdateIssueInput, version = 4) =>
      expect(api.updateIssue("project-1", "issue-1", input, version)).rejects.toMatchObject({ status: 400 });

    // A version the gateway cannot parse, and one issue-service will not take.
    await expect(api.updateIssue("project-1", "issue-1", { priority: "LOW" }, 0)).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      message: "body.version must be positive",
    });
    await expect(api.updateIssue("project-1", "issue-1", { priority: "LOW" }, 1.5)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await refused({ priority: "LOW" }, Number.NaN);
    // A blank summary.
    await expect(api.updateIssue("project-1", "issue-1", { summary: "  " }, 4)).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      message: "body.summary must not be blank",
    });
    // The planning-field refusals the input decides alone.
    await expect(api.updateIssue("project-1", "issue-1", { storyPoints: -0.5 }, 4)).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      message: STORY_POINTS_RANGE_MESSAGE,
    });
    for (const input of [
      { storyPoints: Number.NaN },
      { storyPoints: 1000 },
      { storyPoints: 1.235 },
      { originalEstimateMinutes: 30.5 },
      { remainingEstimateMinutes: -1 },
      { startDate: "2026-02-30" },
      { startDate: "2026-08-02", dueDate: "2026-08-01" },
    ]) {
      await refused(input);
    }
    await expect(
      api.updateIssue("project-1", "issue-1", { originalEstimateMinutes: 2_147_483_648 }, 4),
    ).rejects.toMatchObject({ message: ESTIMATE_MAX_MESSAGE });

    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("retries a refreshed 401 with the same If-Match", async () => {
    window.localStorage.setItem("taska.refreshToken", "stale-refresh");
    let patches = 0;
    const fetchStub = stubFetch((input) => {
      if (input.endsWith("/auth/refresh")) {
        return { status: 200, body: { accessToken: "fresh-access", refreshToken: "fresh-refresh", expiresIn: 3600 } };
      }
      patches += 1;
      return patches === 1
        ? { status: 401, body: { code: "UNAUTHENTICATED", message: "Access token expired" } }
        : { status: 200, body: issueBody() };
    });

    await new RestTaskaApi().updateIssue("project-1", "issue-1", { priority: "LOW" }, 4);

    const writes = fetchStub.mock.calls.filter(([, init]) => init?.method === "PATCH");
    expect(writes).toHaveLength(2);
    expect(writes.map(([, init]) => init?.headers?.["If-Match"])).toEqual(['"4"', '"4"']);
    expect(writes.map(([, init]) => init?.body)).toEqual([writes[0][1]?.body, writes[0][1]?.body]);
  });
});

/**
 * The attachment routes (TAS-190) as `RestTaskaApi` puts them on the wire.
 *
 * Two things here cannot be seen from the mock and are the reason this block
 * exists. The **middle leg** is a raw cross-origin PUT that must carry the
 * signed `Content-Type` and *nothing else* — no bearer token, no request id, no
 * `Accept` — because a presigned URL authenticates itself and every extra
 * header is one more thing a preflight has to have been told to allow. And its
 * failures must arrive in a shape that `src/api/errors.ts` cannot mistake for a
 * gateway answer.
 */
describe("RestTaskaApi attachments", () => {
  const PROJECT = "5b1e6f30-0000-4000-8000-000000000001";
  const ISSUE = "5b1e6f30-0000-4000-8000-000000000002";
  const ATTACHMENT = "5b1e6f30-0000-4000-8000-000000000003";

  const answer = (status: number, body: unknown, requestId?: string) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (name: string) => (name === "X-Request-Id" ? (requestId ?? null) : null) },
      json: async () => body,
    }) as unknown as Response;

  const row = {
    id: ATTACHMENT,
    issueId: ISSUE,
    fileName: "login-500-trace.txt",
    contentType: "text/plain",
    sizeBytes: 2411,
    uploadedBy: "1cf0dc4e-0000-4000-8000-000000000001",
    checksum: "8f14e45fceea167a5a36dedd4bea2543",
    createdAt: "2026-09-01T09:10:00Z",
  };

  const calls = (stub: ReturnType<typeof vi.fn>) =>
    stub.mock.calls as unknown as [string, RequestInit][];

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the list from the project-scoped path and normalises what the response left out", async () => {
    const fetchStub = vi.fn(async () => answer(200, { items: [row, { fileName: "half.txt" }] }));
    vi.stubGlobal("fetch", fetchStub);

    const attachments = await new RestTaskaApi().listAttachments(PROJECT, ISSUE);

    expect(calls(fetchStub)[0][0]).toBe(`/api/v1/projects/${PROJECT}/issues/${ISSUE}/attachments`);
    expect(attachments[0]).toEqual({ ...row, uploadedByUser: null });
    // A row the response only half-filled is still drawable: an empty id (so the
    // controls that need one can tell), and the issue the caller asked about.
    expect(attachments[1]).toEqual({
      id: "",
      issueId: ISSUE,
      fileName: "half.txt",
      contentType: "",
      sizeBytes: 0,
      uploadedBy: "",
      checksum: null,
      createdAt: "",
      uploadedByUser: null,
    });
  });

  it("posts the three fields leg 1 requires and reads the ticket back", async () => {
    const fetchStub = vi.fn(async () => answer(200, { uploadUrl: "https://store.example/obj?sig=1", objectKey: "obj" }));
    vi.stubGlobal("fetch", fetchStub);

    const ticket = await new RestTaskaApi().createAttachmentUploadUrl(PROJECT, ISSUE, {
      fileName: "notes.txt",
      contentType: "text/plain",
      sizeBytes: 12,
    });

    expect(calls(fetchStub)[0][0]).toBe(`/api/v1/projects/${PROJECT}/issues/${ISSUE}/attachments/upload-url`);
    expect(JSON.parse(String(calls(fetchStub)[0][1].body)) as unknown).toEqual({
      fileName: "notes.txt",
      contentType: "text/plain",
      sizeBytes: 12,
    });
    // No lifetime in the answer: `null`, never a guess (TAS-556, §4.54).
    expect(ticket).toEqual({ uploadUrl: "https://store.example/obj?sig=1", objectKey: "obj", expiresInSeconds: null });
  });

  it("refuses a bad file before any request, with the code and status the gateway would answer", async () => {
    const fetchStub = vi.fn(async () => answer(200, {}));
    vi.stubGlobal("fetch", fetchStub);
    const api = new RestTaskaApi();

    await expect(
      api.createAttachmentUploadUrl(PROJECT, ISSUE, { fileName: "a.zip", contentType: "application/x-zip-compressed", sizeBytes: 10 }),
    ).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      status: 400,
      message: "Content type not allowed: application/x-zip-compressed",
    });
    await expect(
      api.createAttachmentUploadUrl(PROJECT, ISSUE, { fileName: "a.txt", contentType: "text/plain", sizeBytes: 0 }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT", status: 400 });

    // The odd one out, and pinned as a fact about the server rather than as a
    // preference: TAS-365 (`e7b85fe0`, in `develop` `d2d9a55d`) took
    // `maximum: 2097152` off the request DTO, so the gateway's bean validation
    // no longer refuses the size, and on classic issue-service's
    // `validateFileParams` does — 400 OUT_OF_RANGE, in the sentence
    // `attachmentSizeRefusalMessage` produces (read in the code, not measured).
    // From backend PR #147 to `d2d9a55d` the gateway's `@Max` refused it first,
    // 400 INVALID_ARGUMENT like its siblings, and this test asserted that. It
    // asserted a 500 until TAS-224, which no gateway ever answered: a reading
    // of PR #147's older head `f53dca38`, with no `maximum` and no OUT_OF_RANGE
    // row in `RestErrorMapper`. The head moved to `deeedbf` (2026-09-09) with
    // both, before any gateway served the route; the 2026-09-12 re-pin updated
    // the YAML half and missed the Java half.
    await expect(
      api.createAttachmentUploadUrl(PROJECT, ISSUE, { fileName: "a.txt", contentType: "text/plain", sizeBytes: ATTACHMENT_MAX_SIZE_BYTES + 1 }),
    ).rejects.toMatchObject({
      code: "OUT_OF_RANGE",
      status: 400,
      message: attachmentSizeRefusalMessage(ATTACHMENT_MAX_SIZE_BYTES + 1),
    });

    // Nothing went out, and the codes are the ones MockTaskaApi throws for the
    // same three files, so the two modes cannot disagree about which files are
    // uploadable or about what refused them.
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("PUTs the bytes to the presigned URL with the signed content type and nothing else", async () => {
    const fetchStub = vi.fn(async () => answer(200, undefined));
    vi.stubGlobal("fetch", fetchStub);
    window.localStorage.setItem("taska.accessToken", "a-real-token");

    const body = new Blob(["trace"], { type: "text/plain" });
    await new RestTaskaApi().putAttachmentBytes("https://store.example/obj?X-Amz-Signature=abc", body, "text/plain");

    const [url, init] = calls(fetchStub)[0];
    // Absolute, and untouched by the gateway base path.
    expect(url).toBe("https://store.example/obj?X-Amz-Signature=abc");
    expect(init.method).toBe("PUT");
    // Exactly one header. A bearer token sent alongside a query-string
    // signature can itself fail the signature, and any header beyond the CORS
    // safelist has to be in `Access-Control-Allow-Headers` to survive preflight.
    expect(init.headers).toEqual({ "Content-Type": "text/plain" });
    expect(init.body).toBe(body);
    // Not routed through `request()`, so none of its machinery applies.
    expect(String(JSON.stringify(init.headers))).not.toContain("Bearer");
    expect(init.credentials).toBeUndefined();
  });

  it("sends nothing at all when the upload link is not an absolute http URL", async () => {
    const fetchStub = vi.fn(async () => answer(200, undefined));
    vi.stubGlobal("fetch", fetchStub);
    const api = new RestTaskaApi();

    // `createAttachmentUploadUrl` lands a missing `uploadUrl` as `""`, the way
    // it lands every absent field — and `fetch("")` does not fail, it resolves
    // against the document. Unguarded, a malformed gateway response would
    // therefore PUT the file's bytes to this app's own origin, where
    // `credentials: "same-origin"` stops being a no-op and attaches its
    // cookies. A relative path is the same hazard spelled out loud, and a
    // `javascript:` URL is absolute and still not somewhere to send a file.
    for (const url of ["", "/api/v1/projects", "javascript:void 0"]) {
      const error = await api.putAttachmentBytes(url, new Blob(["x"]), "text/plain").catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ObjectStoreError);
      expect(error).toMatchObject({ code: "STORAGE_URL_UNUSABLE", storeStatus: null });
      // Store-shaped, so no `status` for `isMissingOrForbidden` to read: the
      // gateway did answer, but it did not fail, and nothing was sent.
      expect((error as { status?: unknown }).status).toBeUndefined();
    }
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("sends the content type it was given rather than the blob's, so the signature still matches", async () => {
    const fetchStub = vi.fn(async () => answer(200, undefined));
    vi.stubGlobal("fetch", fetchStub);

    // A blob whose own type carries a charset — which is what several file
    // pickers produce — signed as the bare type. The signed value wins.
    const body = new Blob(["x"], { type: "text/plain;charset=utf-8" });
    await new RestTaskaApi().putAttachmentBytes("https://store.example/obj", body, "text/plain");

    expect(calls(fetchStub)[0][1].headers).toEqual({ "Content-Type": "text/plain" });
  });

  it("reports a blocked preflight as unreachable, with no status anywhere on the error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));

    const error = await new RestTaskaApi()
      .putAttachmentBytes("https://store.example/obj", new Blob(["x"]), "text/plain")
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ObjectStoreError);
    expect(error).toMatchObject({ code: "STORAGE_UNREACHABLE", storeStatus: null });
    // The load-bearing assertion of this whole block: `isMissingOrForbidden`
    // and `isConflict` read `status` and `code` off any Error, so a store
    // failure wearing either would be classified as a gateway answer.
    expect((error as { status?: unknown }).status).toBeUndefined();
    expect(isMissingOrForbidden(error)).toBe(false);
  });

  it("carries a store's 403 in storeStatus and in the message, never in status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(403, undefined)));

    const error = await new RestTaskaApi()
      .putAttachmentBytes("https://store.example/obj", new Blob(["x"]), "text/plain")
      .catch((e: unknown) => e);

    expect(error).toMatchObject({ code: "STORAGE_REJECTED", storeStatus: 403, message: "The file store answered 403." });
    expect((error as { status?: unknown }).status).toBeUndefined();
    // A gateway 403 means "not yours"; a store 403 means "this signature is no
    // longer accepted". Reading the second as the first is the bug this pins.
    expect(isMissingOrForbidden(error)).toBe(false);
  });

  it("does not sign a store 401 out of the app", async () => {
    // `request()` treats a 401 as a dead session and clears the tokens. This
    // leg must not: the 401 is somebody else's server talking about a signature.
    window.localStorage.setItem("taska.accessToken", "still-good");
    window.localStorage.setItem("taska.refreshToken", "still-good");
    const fetchStub = vi.fn(async () => answer(401, undefined));
    vi.stubGlobal("fetch", fetchStub);

    const api = new RestTaskaApi();
    const expired = vi.fn();
    api.onSessionExpired(expired);

    await expect(api.putAttachmentBytes("https://store.example/obj", new Blob(["x"]), "text/plain")).rejects.toMatchObject({
      storeStatus: 401,
    });

    expect(expired).not.toHaveBeenCalled();
    expect(api.hasSession()).toBe(true);
    // One call: no refresh, no retry.
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("confirms with the three fields the contract asks for, once, and reads the 201 back", async () => {
    const fetchStub = vi.fn(async () => answer(201, row));
    vi.stubGlobal("fetch", fetchStub);

    const attachment = await new RestTaskaApi().confirmAttachmentUpload(PROJECT, ISSUE, {
      objectKey: "obj",
      fileName: "login-500-trace.txt",
      contentType: "text/plain",
    });

    expect(calls(fetchStub)[0][0]).toBe(`/api/v1/projects/${PROJECT}/issues/${ISSUE}/attachments/confirm`);
    expect(JSON.parse(String(calls(fetchStub)[0][1].body)) as unknown).toEqual({
      objectKey: "obj",
      fileName: "login-500-trace.txt",
      contentType: "text/plain",
    });
    // No `Idempotency-Key`: the route does not read one, and this is precisely
    // the call that must not be repeated.
    expect(JSON.stringify(calls(fetchStub)[0][1].headers)).not.toContain("Idempotency-Key");
    expect(attachment).toEqual({ ...row, uploadedByUser: null });
  });

  it("does not retry a failed confirm", async () => {
    const fetchStub = vi.fn(async () => answer(503, { code: "UNAVAILABLE", message: "Service unavailable" }));
    vi.stubGlobal("fetch", fetchStub);

    await expect(
      new RestTaskaApi().confirmAttachmentUpload(PROJECT, ISSUE, { objectKey: "obj", fileName: "f.txt", contentType: "text/plain" }),
    ).rejects.toMatchObject({ status: 503 });

    // Exactly one. `object_key` has no unique constraint and the insert is
    // unconditional, so a second attempt is a second row plus a second history
    // and outbox event.
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("asks for a download link per attachment and percent-encodes the ids", async () => {
    const fetchStub = vi.fn(async () => answer(200, { downloadUrl: "https://store.example/get?sig=2", checksum: null }));
    vi.stubGlobal("fetch", fetchStub);

    const link = await new RestTaskaApi().getAttachmentDownloadUrl(PROJECT, ISSUE, "a/b?c");

    expect(calls(fetchStub)[0][0]).toBe(
      `/api/v1/projects/${PROJECT}/issues/${ISSUE}/attachments/a%2Fb%3Fc/download-url`,
    );
    expect(link).toEqual({ downloadUrl: "https://store.example/get?sig=2", checksum: null });
  });

  // TAS-253: the bytes behind a presigned link, fetched straight from the
  // store. No headers (a simple GET, no preflight), no credentials, no token.
  it("fetches a link's bytes from the store with no headers and no credentials", async () => {
    const fetchStub = vi.fn(async () => new Response("hello", { status: 200, headers: { "Content-Type": "text/plain" } }));
    vi.stubGlobal("fetch", fetchStub);

    const blob = await new RestTaskaApi().getAttachmentBytes("https://store.example/get?sig=2");

    expect(await blob.text()).toBe("hello");
    const [url, init] = calls(fetchStub)[0];
    expect(url).toBe("https://store.example/get?sig=2");
    expect(init).toEqual({ credentials: "omit" });
  });

  it("reads the store's refusal and an unreachable store as ObjectStoreError, never as a gateway answer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("denied", { status: 403 })));
    const refused = await new RestTaskaApi().getAttachmentBytes("https://store.example/get").catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ObjectStoreError);
    expect(refused).toMatchObject({ storeStatus: 403, code: "STORAGE_REJECTED" });
    expect(refused).not.toHaveProperty("status");

    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    const unreachable = await new RestTaskaApi().getAttachmentBytes("https://store.example/get").catch((error: unknown) => error);
    expect(unreachable).toBeInstanceOf(ObjectStoreError);
    expect(unreachable).toMatchObject({ storeStatus: null, code: "STORAGE_UNREACHABLE" });
  });

  it("fetches nothing for an empty or relative link", async () => {
    const fetchStub = vi.fn();
    vi.stubGlobal("fetch", fetchStub);
    await expect(new RestTaskaApi().getAttachmentBytes("")).rejects.toMatchObject({ code: "STORAGE_URL_UNUSABLE" });
    await expect(new RestTaskaApi().getAttachmentBytes("/board")).rejects.toMatchObject({ code: "STORAGE_URL_UNUSABLE" });
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("deletes by id and accepts the 204", async () => {
    const fetchStub = vi.fn(async () => answer(204, undefined));
    vi.stubGlobal("fetch", fetchStub);

    await expect(new RestTaskaApi().deleteAttachment(PROJECT, ISSUE, ATTACHMENT)).resolves.toBeUndefined();

    expect(calls(fetchStub)[0][0]).toBe(`/api/v1/projects/${PROJECT}/issues/${ISSUE}/attachments/${ATTACHMENT}`);
    expect(calls(fetchStub)[0][1].method).toBe("DELETE");
  });
});
/**
 * The avatar write routes — backend PR #150 (TAS-129), merged at `develop`
 * `368ae77355bd` and deployed on 2026-09-14. What is pinned here is the request
 * shape, the ceiling this client enforces against the one the schema declares,
 * and the one answer a reader must not misread: a write route's static-resource
 * 404, meaning "not on this gateway yet".
 */
describe("RestTaskaApi avatars", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const calls = (stub: ReturnType<typeof vi.fn>) => stub.mock.calls as unknown as [string, RequestInit][];

  const USER = "3f1f5a2e-0000-4000-8000-000000000001";

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts the three fields leg 1 requires and reads the ticket back, expiry included", async () => {
    const fetchStub = vi.fn(async () =>
      answer(200, { uploadUrl: "https://store.example/avatar?sig=1", objectKey: "obj", expiresIn: 900 }),
    );
    vi.stubGlobal("fetch", fetchStub);

    const ticket = await new RestTaskaApi().createAvatarUploadUrl({
      fileName: "face.png",
      contentType: "image/png",
      sizeBytes: 4096,
    });

    expect(calls(fetchStub)[0][0]).toBe("/api/v1/users/me/avatar/upload-url");
    expect(JSON.parse(String(calls(fetchStub)[0][1].body)) as unknown).toEqual({
      fileName: "face.png",
      contentType: "image/png",
      sizeBytes: 4096,
    });
    expect(ticket).toEqual({ uploadUrl: "https://store.example/avatar?sig=1", objectKey: "obj", expiresIn: 900 });
  });

  it("refuses anything over 2000000 bytes as the gateway does — AVATAR_SIZE_INVALID with the ceiling — before the type (TAS-592)", async () => {
    const fetchStub = vi.fn(async () => answer(200, {}));
    vi.stubGlobal("fetch", fetchStub);
    const api = new RestTaskaApi();

    // Since develop `38459ba2` the schema says `maximum: 2000000`, and the
    // gateway answers its bean validation 400 with `details.reason`
    // `AVATAR_SIZE_INVALID` and `maxSizeBytes` before the type is looked at.
    expect(AVATAR_MAX_SIZE_BYTES).toBe(2_000_000);
    for (const contentType of ["image/png", "image/gif"]) {
      await expect(
        api.createAvatarUploadUrl({ fileName: "huge", contentType, sizeBytes: AVATAR_MAX_SIZE_BYTES + 1 }),
      ).rejects.toMatchObject({ code: "INVALID_ARGUMENT", status: 400, details: { reason: "AVATAR_SIZE_INVALID", maxSizeBytes: "2000000" } });
    }

    await expect(
      api.createAvatarUploadUrl({ fileName: "wave.gif", contentType: "image/gif", sizeBytes: 4096 }),
    ).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      status: 400,
      message: "Content type not allowed: image/gif",
    });

    await expect(
      api.createAvatarUploadUrl({ fileName: "empty.png", contentType: "image/png", sizeBytes: 0 }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT", status: 400 });

    // Nothing went out, and the codes are the ones MockTaskaStore throws for
    // the same files, so the two modes cannot disagree about which pictures are
    // uploadable or about what refused them.
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("PUTs the bytes to the presigned URL with the signed content type and nothing else", async () => {
    const fetchStub = vi.fn(async () => answer(200, undefined));
    vi.stubGlobal("fetch", fetchStub);
    window.localStorage.setItem("taska.accessToken", "a-real-token");

    const body = new Blob(["png"], { type: "image/png" });
    await new RestTaskaApi().putAvatarBytes("https://store.example/avatar?X-Amz-Signature=abc", body, "image/png");

    const [url, init] = calls(fetchStub)[0];
    expect(url).toBe("https://store.example/avatar?X-Amz-Signature=abc");
    expect(init.method).toBe("PUT");
    // Exactly one header, and no bearer token: a token sent alongside a
    // query-string signature can itself fail the signature.
    expect(init.headers).toEqual({ "Content-Type": "image/png" });
    expect(String(JSON.stringify(init.headers))).not.toContain("Bearer");
  });

  it("sends nothing at all when the upload link is not an absolute http URL", async () => {
    const fetchStub = vi.fn(async () => answer(200, undefined));
    vi.stubGlobal("fetch", fetchStub);
    const api = new RestTaskaApi();

    for (const url of ["", "/api/v1/users/me", "javascript:void 0"]) {
      const error = await api.putAvatarBytes(url, new Blob(["x"]), "image/png").catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ObjectStoreError);
      expect(error).toMatchObject({ code: "STORAGE_URL_UNUSABLE", storeStatus: null });
      // Store-shaped, so no `status` for `isMissingOrForbidden` to read.
      expect((error as { status?: unknown }).status).toBeUndefined();
    }
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("keeps a store failure out of reach of the gateway predicates", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(403, undefined)));

    const error = await new RestTaskaApi()
      .putAvatarBytes("https://store.example/avatar", new Blob(["x"]), "image/png")
      .catch((e: unknown) => e);

    // One error type for both cross-origin legs (src/api/objectStore.ts), and
    // the guarantee AGENTS.md attaches to it holds for this caller as well: a
    // store's 403 is a signature that is no longer accepted, not "missing or
    // not yours".
    expect(error).toBeInstanceOf(ObjectStoreError);
    expect(error).toMatchObject({ code: "STORAGE_REJECTED", storeStatus: 403 });
    expect((error as { status?: unknown }).status).toBeUndefined();
    expect(isMissingOrForbidden(error)).toBe(false);
    expect(isConflict(error)).toBe(false);
  });

  it("confirms with the three fields the contract asks for and reads the avatar back", async () => {
    const fetchStub = vi.fn(async () =>
      answer(200, {
        id: "avatar-1",
        userId: USER,
        objectKey: "obj",
        fileName: "face.png",
        contentType: "image/png",
        sizeBytes: 4096,
        createdAt: "2026-09-14T11:14:00Z",
        downloadUrl: "https://store.example/face.png?sig=2",
      }),
    );
    vi.stubGlobal("fetch", fetchStub);

    const avatar = await new RestTaskaApi().confirmAvatarUpload({
      objectKey: "obj",
      fileName: "face.png",
      contentType: "image/png",
    });

    expect(calls(fetchStub)[0][0]).toBe("/api/v1/users/me/avatar/confirm");
    expect(JSON.parse(String(calls(fetchStub)[0][1].body)) as unknown).toEqual({
      objectKey: "obj",
      fileName: "face.png",
      contentType: "image/png",
    });
    expect(avatar.downloadUrl).toBe("https://store.example/face.png?sig=2");
    // Filled on this DTO, unlike its sibling on a member row: `UserAvatar`'s
    // `createdAt` is an audited `@CreatedDate` and both mappers carry it
    // through (`develop` `368ae77355bd`).
    expect(avatar.createdAt).toBe("2026-09-14T11:14:00Z");
  });

  it("normalises a confirm that answered without a link, rather than putting an empty string in an img", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(200, { id: "avatar-1", userId: USER })));

    const avatar = await new RestTaskaApi().confirmAvatarUpload({
      objectKey: "obj",
      fileName: "face.png",
      contentType: "image/png",
    });

    // `<img src="">` re-requests the current document — a real request to a
    // real server for a picture that is not there.
    expect(avatar.downloadUrl).toBeNull();
    // And a timestamp the answer did not carry is `null`, not an invented one:
    // the schema declares no `required` block, and the gateway's own mapper
    // writes `null` for an all-zero timestamp.
    expect(avatar).toMatchObject({ objectKey: "", fileName: "", contentType: "", sizeBytes: 0, createdAt: null });
  });

  it("deletes with no body and reads the 204 as a success", async () => {
    const fetchStub = vi.fn(async () => answer(204, undefined));
    vi.stubGlobal("fetch", fetchStub);

    await expect(new RestTaskaApi().deleteMyAvatar()).resolves.toBeUndefined();

    const [url, init] = calls(fetchStub)[0];
    expect(url).toBe("/api/v1/users/me/avatar");
    expect(init.method).toBe("DELETE");
    expect(init.body).toBeUndefined();
    // Idempotent by the contract's own words, so a second call is the same
    // request and the same answer — there is nothing here to make conditional.
    await expect(new RestTaskaApi().deleteMyAvatar()).resolves.toBeUndefined();
  });

  it("passes the undeployed-route 404 through so the menu can say which 404 it is", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        answer(404, {
          code: "NOT_FOUND",
          message: "No static resource api/v1/users/me/avatar/upload-url for request '…'.",
        }),
      ),
    );

    const error = await new RestTaskaApi()
      .createAvatarUploadUrl({ fileName: "face.png", contentType: "image/png", sizeBytes: 10 })
      .catch((e: unknown) => e);

    // Probed against the deployed gateway on 2026-09-12 without a token: all
    // four avatar routes answered this while `GET /users/me` answered 401. They
    // deployed on 2026-09-14; `UserProfileMenu` still reads the signature.
    expect(error).toMatchObject({ status: 404, message: expect.stringContaining(UNDEPLOYED_ROUTE_MESSAGE) });
    expect(isUndeployedRoute(error, UNDEPLOYED_ROUTE_MESSAGE)).toBe(true);
  });
});

/**
 * The inbox as the contract has it since backend `5a8d805a3ac3` (TAS-243): the
 * issue a notification is about is stated by id, the unread total is the
 * server's, and marking everything read is one request.
 */
describe("RestTaskaApi notifications", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  // The parameters exist so `mock.calls` is typed: the path and the init are
  // what these cases assert on.
  const stubFetch = (body: unknown, status = 200) => {
    const fetchStub = vi.fn(async (_input: string, _init?: { method?: string; body?: string }) =>
      answer(status, body),
    );
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  const notification = (extra: Record<string, unknown> = {}) => ({
    id: "5f0c7a52-1b3e-4a8d-9c61-2e7f4b9d0a13",
    notificationType: "ISSUE_ASSIGNED",
    title: "Задача назначена",
    body: "Вам назначена задача TAS-107",
    createdAt: "2026-09-27T10:15:00Z",
    readAt: null,
    sourceEventId: "a3d1e8f0-6c2b-4f97-8e45-1b0c9d7a2f36",
    ...extra,
  });

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("marks everything read in one request and reports the server's count", async () => {
    // The page-and-PATCH loop this replaces sent one read and N writes; the
    // route exists now, so anything but exactly one call is the loop surviving.
    const fetchStub = stubFetch({ updatedCount: 7 });

    await expect(new RestTaskaApi().markAllNotificationsRead()).resolves.toEqual({ updatedCount: 7 });

    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/notifications/read-all");
    expect(fetchStub.mock.calls[0][1]).toMatchObject({ method: "POST" });
    // No body: the contract declares none.
    expect(fetchStub.mock.calls[0][1]?.body).toBeUndefined();
  });

  it("reports a repeat as the zero the server answers, not as a failure", async () => {
    stubFetch({ updatedCount: 0 });

    await expect(new RestTaskaApi().markAllNotificationsRead()).resolves.toEqual({ updatedCount: 0 });
  });

  it("takes the unread total from the server, not from the page", async () => {
    // One row on the page, twelve unread in the inbox, and the row itself read:
    // any count derived from `items` would say 0 or 1.
    stubFetch({ items: [notification({ readAt: "2026-09-27T10:20:00Z" })], unreadCount: 12 });

    const page = await new RestTaskaApi().listNotifications({ unreadOnly: false, pageSize: 1, offset: 0 });

    expect(page.unreadCount).toBe(12);
    expect(page.items).toHaveLength(1);
  });

  it("maps the issue a notification is about when the gateway states it", async () => {
    stubFetch({
      items: [
        notification({
          issueId: "be54f4ca-3b2f-4d81-9f0a-1c7c0a5e11d2",
          issueKey: "TAS-107",
          projectId: "2e74e49f-0f29-4e03-b4ec-adc4dbf2382e",
        }),
      ],
      unreadCount: 1,
    });

    const [item] = (await new RestTaskaApi().listNotifications()).items;

    expect(item).toEqual({
      id: "5f0c7a52-1b3e-4a8d-9c61-2e7f4b9d0a13",
      notificationType: "ISSUE_ASSIGNED",
      title: "Задача назначена",
      body: "Вам назначена задача TAS-107",
      issueId: "be54f4ca-3b2f-4d81-9f0a-1c7c0a5e11d2",
      issueKey: "TAS-107",
      projectId: "2e74e49f-0f29-4e03-b4ec-adc4dbf2382e",
      createdAt: "2026-09-27T10:15:00Z",
      readAt: null,
      sourceEventId: "a3d1e8f0-6c2b-4f97-8e45-1b0c9d7a2f36",
      tenantId: null,
    });
  });

  it("lands the three as null whether the gateway sends null or leaves them out", async () => {
    stubFetch({
      items: [
        // Not about an issue: the gateway writes the three as null.
        notification({ id: "n-null", notificationType: "MEMBER_ADDED", issueId: null, issueKey: null, projectId: null }),
        // Absent keys, and an absent `readAt` with them: nullable and not
        // required, so an omitting gateway is within the contract.
        notification({ id: "n-absent", readAt: undefined }),
      ],
      unreadCount: 2,
    });

    const [explicit, absent] = (await new RestTaskaApi().listNotifications()).items;

    for (const item of [explicit, absent]) {
      expect(item).toMatchObject({ issueId: null, issueKey: null, projectId: null, readAt: null });
      // `toMatchObject` passes on `undefined` for a missing key too, so the
      // absence is checked on its own.
      expect(Object.values(item)).not.toContain(undefined);
    }
  });

  it("does not carry `link` or `userId` through from a gateway that still sends them", async () => {
    stubFetch({
      items: [notification({ link: "/issues/be54f4ca-3b2f-4d81-9f0a-1c7c0a5e11d2", userId: "user-9" })],
      unreadCount: 1,
    });

    const [item] = (await new RestTaskaApi().listNotifications()).items;

    expect(item).not.toHaveProperty("link");
    expect(item).not.toHaveProperty("userId");
  });

  it("passes a kind this build has no name for through unchanged", async () => {
    stubFetch({ items: [notification({ notificationType: "ISSUE_WORKLOG_ADDED" })], unreadCount: 1 });

    const [item] = (await new RestTaskaApi().listNotifications()).items;

    expect(item.notificationType).toBe("ISSUE_WORKLOG_ADDED");
  });

  it("maps a single mark the same way", async () => {
    const fetchStub = stubFetch(notification({ readAt: "2026-09-27T10:20:00Z" }));

    const item = await new RestTaskaApi().markNotificationRead("5f0c7a52-1b3e-4a8d-9c61-2e7f4b9d0a13");

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/notifications/5f0c7a52-1b3e-4a8d-9c61-2e7f4b9d0a13/read");
    expect(fetchStub.mock.calls[0][1]).toMatchObject({ method: "PATCH" });
    expect(item).toMatchObject({ readAt: "2026-09-27T10:20:00Z", issueId: null, issueKey: null, projectId: null });
  });
});

/**
 * TAS-246: the issue panel's one read, `GET /issues/{issueId}` answering
 * `IssueDetailsWithHistoryResponseDto` (backend TAS-214, develop `60d62ee`),
 * and the key lookup that opens an issue from its short address. Every field
 * the details DTO adds is read as optional, because no body carrying one has
 * been read on the stand yet.
 */
describe("RestTaskaApi issue details and the key lookup", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (name: string) => (name.toLowerCase() === "x-request-id" ? "req-246" : null) },
      json: async () => body,
    }) as unknown as Response;

  const stubFetch = (body: unknown, status = 200) => {
    const fetchStub = vi.fn(async (_input: string, _init?: { method?: string }) => answer(status, body));
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  const ISSUE = "a3f1c2d4-0000-4000-8000-000000000246";
  const PROJECT = "b4e2d3c5-0000-4000-8000-000000000246";
  const ANNA = "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6";
  const MARK = "e65186a2-b807-42ae-a66f-711be116a93b";

  const details = (extra: Record<string, unknown> = {}) => ({
    issue: {
      id: ISSUE,
      projectId: PROJECT,
      issueNumber: 5,
      issueKey: "API-5",
      issueType: "TASK",
      summary: "Panel from one read",
      status: "TODO",
      priority: "HIGH",
      assigneeId: MARK,
      reporterId: ANNA,
      assignee: { id: MARK, displayName: "Mark Lee" },
      reporter: { id: ANNA, displayName: "Anna Ivanova", avatarUrl: "https://store.example/anna.png" },
      createdAt: "2026-10-07T09:00:00Z",
      updatedAt: "2026-10-07T09:00:00Z",
      version: 3,
      labels: [{ id: "label-1", name: "backend", color: "#0052cc" }],
      watchers: [
        {
          id: "watch-1",
          issueId: ISSUE,
          projectId: PROJECT,
          userId: MARK,
          createdAt: "2026-10-07T09:01:00Z",
          createdBy: MARK,
          displayName: "Mark Lee",
        },
      ],
      isWatching: false,
      links: [
        {
          id: "link-1",
          projectId: PROJECT,
          sourceIssueId: ISSUE,
          targetIssueId: "c5f3e4d6-0000-4000-8000-000000000001",
          viewLinkType: "BLOCKS",
          createdBy: ANNA,
          createdAt: "2026-10-07T09:02:00Z",
          target: {
            id: "c5f3e4d6-0000-4000-8000-000000000001",
            issueKey: "WEB-9",
            summary: "Somewhere else",
            projectId: "d6a4f5e7-0000-4000-8000-000000000001",
            statusKey: "IN_REVIEW",
          },
        },
      ],
      attachments: [
        {
          id: "att-1",
          issueId: ISSUE,
          fileName: "trace.txt",
          contentType: "text/plain",
          sizeBytes: 12,
          uploadedBy: ANNA,
          checksum: null,
          createdAt: "2026-10-07T09:03:00Z",
          uploadedByUser: { id: ANNA, displayName: "Anna Ivanova" },
        },
      ],
      commentCount: 4,
      ...extra,
    },
    history: [{ id: "h-1", eventType: "CREATED", actorUserId: ANNA, occurredAt: "2026-10-07T09:00:00Z", payload: {} }],
  });

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the whole panel from one request to the issue's own path", async () => {
    const fetchStub = stubFetch(details());

    const { issue, history } = await new RestTaskaApi().getIssue(PROJECT, ISSUE);

    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(fetchStub.mock.calls[0][0]).toBe(`/api/v1/issues/${ISSUE}`);
    expect(issue.reporter).toEqual({ id: ANNA, displayName: "Anna Ivanova", avatarUrl: "https://store.example/anna.png", deleted: false });
    expect(issue.assignee).toEqual({ id: MARK, displayName: "Mark Lee", avatarUrl: null, deleted: false });
    expect(issue.labels).toEqual([{ id: "label-1", name: "backend", color: "#0052cc" }]);
    // No count on this route, so none is stated: the list's length is not one
    // the server gave, and a part that failed arrives as `[]`.
    expect(issue.watchers).toEqual({
      watchers: [expect.objectContaining({ userId: MARK, displayName: "Mark Lee", avatarUrl: null, deleted: false })],
      totalCount: null,
    });
    expect(issue.isWatching).toBe(false);
    expect(issue.links?.[0].target).toEqual({
      id: "c5f3e4d6-0000-4000-8000-000000000001",
      issueKey: "WEB-9",
      summary: "Somewhere else",
      projectId: "d6a4f5e7-0000-4000-8000-000000000001",
      statusKey: "IN_REVIEW",
    });
    expect(issue.attachments?.[0].uploadedByUser).toEqual({ id: ANNA, displayName: "Anna Ivanova", avatarUrl: null, deleted: false });
    expect(issue.commentCount).toBe(4);
    // The details DTO has no `deletedAt` and may omit `description`.
    expect(issue.deletedAt).toBeNull();
    expect(issue.description).toBe("");
    expect(history).toEqual([expect.objectContaining({ id: "h-1", issueId: ISSUE })]);
  });

  // Backend TAS-398: each history event may name its actor — a nullable
  // `UserSummaryDto`, read field by field, absent and null alike as `null`.
  it("maps each history event's actor field by field, absent and null as null", async () => {
    const body = details();
    const event = { eventType: "CREATED", actorUserId: ANNA, occurredAt: "2026-10-07T09:00:00Z", payload: {} };
    body.history = [
      { ...event, id: "h-named", actor: { id: ANNA, displayName: "Anna Ivanova", avatarUrl: "https://store.example/a.png" } },
      { ...event, id: "h-null", actor: null },
      { ...event, id: "h-absent" },
      // A blank name is none; a missing id is the event's own; an avatar that
      // is not a link is none.
      { ...event, id: "h-blank", actor: { displayName: "  ", avatarUrl: 7 } },
      { ...event, id: "h-garbage", actor: "Anna" },
    ] as typeof body.history;
    stubFetch(body);

    const { history } = await new RestTaskaApi().getIssue(PROJECT, ISSUE);

    expect(history.map((item) => [item.id, item.actor])).toEqual([
      ["h-named", { id: ANNA, displayName: "Anna Ivanova", avatarUrl: "https://store.example/a.png", deleted: false }],
      ["h-null", null],
      ["h-absent", null],
      ["h-blank", { id: ANNA, displayName: null, avatarUrl: null, deleted: false }],
      ["h-garbage", null],
    ]);
  });

  /**
   * TAS-529 (api-contract-guard §3, §5): the proposed mark of a deleted
   * account, `deleted: true`, on every person this read names. Only `true`
   * is the mark; with it the name and the picture are dropped, whatever the
   * server put there — «Deleted user» on the wire is no name to print, the
   * screen draws its own words from the mark. A blank name without it stays
   * "not named".
   */
  it("reads a deleted account by its mark alone, on every person the details read names (TAS-529)", async () => {
    const SOFIA = "16ad2404-96e3-4c51-b00d-55c5d1451d3c";
    const tombstone = { id: SOFIA, displayName: "Deleted user", avatarUrl: "https://store.example/sofia.png", deleted: true };
    const marked = { id: SOFIA, displayName: null, avatarUrl: null, deleted: true };
    const body = details({
      reporterId: SOFIA,
      assigneeId: SOFIA,
      reporter: tombstone,
      assignee: tombstone,
      watchers: [{ id: "watch-1", issueId: ISSUE, projectId: PROJECT, userId: SOFIA, createdAt: "2026-10-07T09:01:00Z", createdBy: ANNA, displayName: "Deleted user", avatarUrl: "x", deleted: true }],
      attachments: [{ id: "att-1", issueId: ISSUE, fileName: "a.txt", contentType: "text/plain", sizeBytes: 1, uploadedBy: SOFIA, checksum: null, createdAt: "2026-10-07T09:03:00Z", uploadedByUser: tombstone }],
    });
    body.history = [
      {
        id: "h-1",
        eventType: "ASSIGNED",
        actorUserId: SOFIA,
        occurredAt: "2026-10-07T09:00:00Z",
        payload: { assigneeId: SOFIA },
        actor: tombstone,
        participants: { [SOFIA]: tombstone },
      },
    ] as unknown as typeof body.history;
    stubFetch(body);

    const { issue, history } = await new RestTaskaApi().getIssue(PROJECT, ISSUE);

    expect(issue.reporter).toEqual(marked);
    expect(issue.assignee).toEqual(marked);
    expect(issue.attachments?.[0].uploadedByUser).toEqual(marked);
    expect(issue.watchers?.watchers[0]).toMatchObject({ userId: SOFIA, displayName: null, avatarUrl: null, deleted: true });
    expect(history[0].actor).toEqual(marked);
    // Kept, mark and all: it is whom «assigned a deleted user» is about.
    expect(history[0].participants).toEqual({ [SOFIA]: marked });
  });

  it.each([
    ["false", false],
    ["the string «true»", "true"],
    ["1", 1],
    ["absent", undefined],
  ])("reads a mark that is %s as none — a name stays a name, a blank stays unnamed (TAS-529)", async (_case, mark) => {
    stubFetch(
      details({
        reporter: { id: ANNA, displayName: "Deleted user", deleted: mark },
        assignee: { id: MARK, displayName: "", deleted: mark },
      }),
    );

    const { issue } = await new RestTaskaApi().getIssue(PROJECT, ISSUE);

    // Somebody called «Deleted user» is a person: no string is ever compared.
    expect(issue.reporter).toEqual({ id: ANNA, displayName: "Deleted user", avatarUrl: null, deleted: false });
    expect(issue.assignee).toEqual({ id: MARK, displayName: null, avatarUrl: null, deleted: false });
  });

  it("reads a deleted comment author by the mark alone (TAS-529)", async () => {
    stubFetch({
      items: [
        {
          id: "comment-1",
          issueId: ISSUE,
          projectId: PROJECT,
          authorUserId: ANNA,
          author: { id: ANNA, displayName: "Deleted user", avatarUrl: "https://store.example/a.png", deleted: true },
          body: "hi",
          createdAt: "2026-10-07T09:00:00Z",
          updatedAt: "2026-10-07T09:00:00Z",
          version: 1,
        },
      ],
      totalCount: 1,
    });

    const page = await new RestTaskaApi().listComments(PROJECT, ISSUE);

    expect(page.items[0].author).toEqual({ id: ANNA, displayName: null, avatarUrl: null, deleted: true });
  });

  it("reads a blank name as nobody named, which is what auth-service being down looks like", async () => {
    // The gateway answers 200 with `displayName: ""` rather than failing the
    // read (`IssueDetailsServiceImpl.getProfiles` falls back to no profiles).
    stubFetch(
      details({
        reporter: { id: ANNA, displayName: "" },
        assignee: { id: MARK, displayName: "   " },
        watchers: [{ id: "watch-1", userId: MARK, displayName: "" }],
        attachments: [{ id: "att-1", uploadedBy: ANNA, uploadedByUser: { id: ANNA, displayName: "" } }],
      }),
    );

    const { issue } = await new RestTaskaApi().getIssue(PROJECT, ISSUE);

    expect(issue.reporter).toEqual({ id: ANNA, displayName: null, avatarUrl: null, deleted: false });
    expect(issue.assignee?.displayName).toBeNull();
    expect(issue.watchers?.watchers[0].displayName).toBeNull();
    expect(issue.attachments?.[0].uploadedByUser?.displayName).toBeNull();
  });

  it.each([
    ["absent", undefined],
    ["null", null],
  ])("reads a part the response left %s as not sent, and keeps an empty one empty", async (_case, missing) => {
    const body = details({ labels: [], watchers: missing, links: missing, attachments: missing, isWatching: missing });
    if (missing === undefined) {
      delete (body.issue as Record<string, unknown>).watchers;
      delete (body.issue as Record<string, unknown>).links;
      delete (body.issue as Record<string, unknown>).attachments;
      delete (body.issue as Record<string, unknown>).isWatching;
    }
    stubFetch(body);

    const { issue } = await new RestTaskaApi().getIssue(PROJECT, ISSUE);

    expect(issue.labels).toEqual([]);
    expect(issue.watchers).toBeNull();
    expect(issue.links).toBeNull();
    expect(issue.attachments).toBeNull();
    expect(issue.isWatching).toBeNull();
  });

  it("states no watcher count for an empty list, which may be a part that failed", async () => {
    // The gateway sends a failed part as `[]` (IssueMapperTest at `60d62ee`),
    // so a "0" taken from the length would be a number nobody stated.
    stubFetch(details({ watchers: [], isWatching: true }));

    const { issue } = await new RestTaskaApi().getIssue(PROJECT, ISSUE);

    expect(issue.watchers).toEqual({ watchers: [], totalCount: null });
    expect(issue.isWatching).toBe(true);
  });

  it("drops a link target that names no issue rather than drawing half of one", async () => {
    stubFetch(details({ links: [{ id: "link-1", sourceIssueId: ISSUE, targetIssueId: "x", target: { summary: "?" } }] }));

    const { issue } = await new RestTaskaApi().getIssue(PROJECT, ISSUE);

    expect(issue.links?.[0].target).toBeNull();
  });

  it("names a comment's author from the comment list", async () => {
    stubFetch({
      items: [
        {
          id: "comment-1",
          issueId: ISSUE,
          projectId: PROJECT,
          authorUserId: ANNA,
          author: { id: ANNA, displayName: "Anna Ivanova" },
          body: "hi",
          createdAt: "2026-10-07T09:00:00Z",
          updatedAt: "2026-10-07T09:00:00Z",
          version: 1,
        },
        { id: "comment-2", issueId: ISSUE, projectId: PROJECT, authorUserId: MARK, body: "yo", createdAt: "2026-10-07T09:00:00Z", version: 1 },
      ],
      totalCount: 2,
    });

    const page = await new RestTaskaApi().listComments(PROJECT, ISSUE);

    expect(page.items[0].author).toEqual({ id: ANNA, displayName: "Anna Ivanova", avatarUrl: null, deleted: false });
    expect(page.items[1].author).toBeNull();
  });

  it("resolves a key through the by-key path, encoded and otherwise as typed", async () => {
    const fetchStub = stubFetch({ ...details().issue, labels: [] });

    const issue = await new RestTaskaApi().getIssueByKey("api-5");

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/issues/by-key/api-5");
    expect(issue).toMatchObject({ id: ISSUE, projectId: PROJECT, issueKey: "API-5" });
  });

  it("never sends a key to the issue's own path", async () => {
    const fetchStub = stubFetch({ ...details().issue, labels: [] });

    await new RestTaskaApi().getIssueByKey("API 5/../x");

    expect(fetchStub.mock.calls[0][0]).toBe("/api/v1/issues/by-key/API%205%2F..%2Fx");
  });

  it.each([
    [404, "NOT_FOUND", "Issue not found: API-404"],
    [403, "PERMISSION_DENIED", "Access denied"],
  ])("rejects a %s from the lookup as the answer it is", async (status, code, message) => {
    stubFetch({ code, message }, status);

    const failure = await new RestTaskaApi().getIssueByKey("API-404").catch((error: unknown) => error);

    expect(failure).toMatchObject({ status, code, message });
    expect(isMissingOrForbidden(failure)).toBe(true);
  });
});

/** Backend PR #178 (TAS-118): the four worklog routes, as `rest` sends and reads them. */
describe("RestTaskaApi worklogs", () => {
  const PROJECT = "b4e2d3c5-0000-4000-8000-000000000251";
  const ISSUE = "a3f1c2d4-0000-4000-8000-000000000251";
  const WORKLOG = "c5f3e4d6-0000-4000-8000-000000000251";
  const ANNA = "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6";
  const base = `/api/v1/projects/${PROJECT}/issues/${ISSUE}/worklogs`;

  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const stubFetch = (body: unknown, status = 200) => {
    const fetchStub = vi.fn(async (_input: string, _init?: RequestInit) => answer(status, body));
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };

  const entry = {
    id: WORKLOG,
    issueId: ISSUE,
    projectId: PROJECT,
    authorUserId: ANNA,
    spentMinutes: 90,
    workDate: "2026-10-09",
    createdAt: "2026-10-09T09:00:00Z",
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the list, with an absent comment and update stamp as null", async () => {
    const fetchStub = stubFetch({ items: [entry], page: 0, pageSize: 20, totalCount: 1, hasMore: false });

    const worklogs = await new RestTaskaApi().listIssueWorklogs(PROJECT, ISSUE);

    expect(fetchStub.mock.calls[0][0]).toBe(base);
    expect(worklogs).toEqual({
      items: [{ ...entry, comment: null, updatedAt: null, version: null }],
      page: 0,
      pageSize: 20,
      totalCount: 1,
      hasMore: false,
      maxFutureDays: null,
      latestWorkDate: null,
    });
  });

  // develop 13e240d2 (TAS-564 B11): the last day the server takes, both builds — only a yyyy-MM-dd day that exists.
  it("keeps the page's latestWorkDate only as a day that exists, else null", async () => {
    stubFetch({ items: [], page: 0, pageSize: 20, maxFutureDays: 1, latestWorkDate: "2026-12-11" });
    expect((await new RestTaskaApi().listIssueWorklogs(PROJECT, ISSUE)).latestWorkDate).toBe("2026-12-11");
    for (const latestWorkDate of ["2026-02-30", "2026-12-11T00:00:00Z", "", 20261211, null]) {
      stubFetch({ items: [], page: 0, pageSize: 20, latestWorkDate });
      expect((await new RestTaskaApi().listIssueWorklogs(PROJECT, ISSUE)).latestWorkDate, String(latestWorkDate)).toBeNull();
    }
  });

  // develop 55021b13 (TAS-562 BLK-7, N-3): an entry's version when above 0, and the page's maxFutureDays.
  it("keeps an entry's version only as a whole number of 1 or more, and the page's maxFutureDays only as a whole number of 0 or more", async () => {
    const versions = [3, 1, 0, -1, 1.5, "2", null];
    stubFetch({ items: versions.map((version, at) => ({ ...entry, id: `w-${at}`, version })), page: 0, pageSize: 20, maxFutureDays: 1 });
    const page = await new RestTaskaApi().listIssueWorklogs(PROJECT, ISSUE);
    expect(page.items.map((item) => item.version)).toEqual([3, 1, null, null, null, null, null]);
    expect(page.maxFutureDays).toBe(1);
    for (const maxFutureDays of [0, 7]) {
      stubFetch({ items: [], page: 0, pageSize: 20, maxFutureDays });
      expect((await new RestTaskaApi().listIssueWorklogs(PROJECT, ISSUE)).maxFutureDays).toBe(maxFutureDays);
    }
    for (const maxFutureDays of [-1, 1.5, "1", null]) {
      stubFetch({ items: [], page: 0, pageSize: 20, maxFutureDays });
      expect((await new RestTaskaApi().listIssueWorklogs(PROJECT, ISSUE)).maxFutureDays, String(maxFutureDays)).toBeNull();
    }
  });

  // Backend TAS-421: the list pages, and states its count and whether more follow.
  it("asks for a page, and reads the count and hasMore only as a number and a boolean", async () => {
    const fetchStub = stubFetch({ items: [entry], page: 2, pageSize: 100, totalCount: "205", hasMore: "yes" });

    const page = await new RestTaskaApi().listIssueWorklogs(PROJECT, ISSUE, { page: 2, pageSize: 100 });

    expect(fetchStub.mock.calls[0][0]).toBe(`${base}?page=2&pageSize=100`);
    // Unstated as the contract types them: neither a count nor "complete".
    expect(page).toMatchObject({ page: 2, pageSize: 100, totalCount: null, hasMore: null });
  });

  // Backend TAS-421: `author` on the list's rows, a nullable summary; absent
  // from a write's answer, and kept absent so the row keeps the one it knew.
  it("reads each row's author field by field, null as nobody named, and leaves an absent one absent", async () => {
    stubFetch({
      items: [
        { ...entry, id: "w-named", author: { id: ANNA, displayName: "Anna Ivanova", avatarUrl: null } },
        { ...entry, id: "w-null", author: null },
        { ...entry, id: "w-blank", author: { id: ANNA, displayName: " " } },
        { ...entry, id: "w-absent" },
      ],
      page: 0,
      pageSize: 100,
      totalCount: 4,
      hasMore: false,
    });

    const { items } = await new RestTaskaApi().listIssueWorklogs(PROJECT, ISSUE, { page: 0, pageSize: 100 });

    expect(items[0].author).toEqual({ id: ANNA, displayName: "Anna Ivanova", avatarUrl: null, deleted: false });
    expect(items[1].author).toBeNull();
    expect(items[2].author).toEqual({ id: ANNA, displayName: null, avatarUrl: null, deleted: false });
    expect(Object.hasOwn(items[3], "author")).toBe(false);

    stubFetch(entry, 201);
    const added = await new RestTaskaApi().addIssueWorklog(PROJECT, ISSUE, { spentMinutes: 90, workDate: "2026-10-09" }, "k5605");
    expect(Object.hasOwn(added, "author")).toBe(false);
  });

  it("reads a deleted author by the mark alone, and only `true` as the mark (TAS-529)", async () => {
    stubFetch({
      items: [
        { ...entry, id: "w-deleted", author: { id: ANNA, displayName: "Deleted user", avatarUrl: "https://store.example/a.png", deleted: true } },
        { ...entry, id: "w-not", author: { id: ANNA, displayName: "", deleted: "yes" } },
      ],
      page: 0,
      pageSize: 100,
      totalCount: 2,
      hasMore: false,
    });

    const { items } = await new RestTaskaApi().listIssueWorklogs(PROJECT, ISSUE, { page: 0, pageSize: 100 });

    expect(items[0].author).toEqual({ id: ANNA, displayName: null, avatarUrl: null, deleted: true });
    expect(items[1].author).toEqual({ id: ANNA, displayName: null, avatarUrl: null, deleted: false });
  });

  it("adds with the three fields, leaving out a comment it was not given", async () => {
    const fetchStub = stubFetch(entry, 201);

    await new RestTaskaApi().addIssueWorklog(PROJECT, ISSUE, { spentMinutes: 90, workDate: "2026-10-09" }, "k5630");

    expect(fetchStub.mock.calls[0][0]).toBe(base);
    expect(fetchStub.mock.calls[0][1]?.method).toBe("POST");
    expect(JSON.parse(String(fetchStub.mock.calls[0][1]?.body))).toEqual({ spentMinutes: 90, workDate: "2026-10-09" });
  });

  it("updates with only the fields it was given, an empty comment included", async () => {
    const fetchStub = stubFetch({ ...entry, comment: null });

    await new RestTaskaApi().updateIssueWorklog(PROJECT, ISSUE, WORKLOG, { comment: "" }, null, "k5640");

    expect(fetchStub.mock.calls[0][0]).toBe(`${base}/${WORKLOG}`);
    expect(fetchStub.mock.calls[0][1]?.method).toBe("PUT");
    expect(JSON.parse(String(fetchStub.mock.calls[0][1]?.body))).toEqual({ comment: "" });
  });

  it("deletes, answering nothing for a 204", async () => {
    const fetchStub = stubFetch(undefined, 204);

    await expect(new RestTaskaApi().deleteIssueWorklog(PROJECT, ISSUE, WORKLOG, null, "k5650")).resolves.toBeUndefined();

    expect(fetchStub.mock.calls[0][0]).toBe(`${base}/${WORKLOG}`);
    expect(fetchStub.mock.calls[0][1]?.method).toBe("DELETE");
  });

  it("rejects the undeployed route with the signature isUndeployedRoute reads", async () => {
    stubFetch({ code: "NOT_FOUND", message: `No static resource api/v1/projects/${PROJECT}/issues/${ISSUE}/worklogs.` }, 404);

    const failure = await new RestTaskaApi().listIssueWorklogs(PROJECT, ISSUE).catch((error: unknown) => error);

    expect(isUndeployedRoute(failure, UNDEPLOYED_ROUTE_MESSAGE)).toBe(true);
  });
});

/**
 * `RestErrorResponse` since backend PR #199 (TAS-239): `{code, message,
 * details}`, `details` a `{string: string}` or `null`. The account lock is the
 * one refusal that fills it; every other error body carries `details: null`,
 * which is what the stand answered on 2026-10-19.
 */
describe("RestTaskaApi error envelope", () => {
  const refuse = (status: number, body: unknown) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          ({
            status,
            ok: false,
            headers: { get: (name: string) => (name === "X-Request-Id" ? "req-lock" : null) },
            json: async () => body,
          }) as unknown as Response,
      ),
    );

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("carries the lock's details beside its code, status and sentence", async () => {
    refuse(403, {
      code: "PERMISSION_DENIED",
      message: "Account is locked until 2026-09-22T11:55:50.398486Z. Try again later.",
      details: { lockedUntil: "2026-09-22T11:55:50.398486Z" },
    });

    const failure = await new RestTaskaApi()
      .login({ email: "omar@example.com", password: "wrong" })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect(apiErrorFacts(failure)).toEqual({
      code: "PERMISSION_DENIED",
      status: 403,
      requestId: "req-lock",
      message: "Account is locked until 2026-09-22T11:55:50.398486Z. Try again later.",
      details: { lockedUntil: "2026-09-22T11:55:50.398486Z" },
    });
  });

  it("reads null, an absent field and a body that broke its schema as no details", async () => {
    for (const details of [null, undefined, ["x"], { lockedUntil: 1758541950 }, "lockedUntil"]) {
      refuse(400, { code: "INVALID_ARGUMENT", message: "Invalid request parameters", details });
      const failure = await new RestTaskaApi()
        .login({ email: "anna@example.com", password: "x" })
        .catch((error: unknown) => error);
      expect(failure).toMatchObject({ code: "INVALID_ARGUMENT", status: 400, details: null });
    }
  });

  it("states no details for a body that is not an envelope at all", async () => {
    refuse(502, undefined);
    const failure = await new RestTaskaApi()
      .login({ email: "anna@example.com", password: "x" })
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "UNKNOWN", status: 502, details: null });
  });
});

/**
 * Backend PR #208 (TAS-381): the four workflow routes as `rest` sends and reads
 * them — in docs/contract/openapi.yml since develop `594f637` (2026-10-22),
 * the PR's head `9a04e99` merged unchanged.
 */
describe("RestTaskaApi project workflows", () => {
  const PROJECT = "b4e2d3c5-0000-4000-8000-000000000382";
  const WORKFLOW = "c5f3e4d6-0000-4000-8000-000000000382";
  const OTHER_WORKFLOW = "c5f3e4d6-0000-4000-8000-000000000464";
  const base = `/api/v1/projects/${PROJECT}/workflows`;

  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;

  const stubFetch = (body: unknown, status = 200) => {
    const fetchStub = vi.fn(async (_input: string, _init?: RequestInit) => answer(status, body));
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };
  const sentBody = (fetchStub: ReturnType<typeof stubFetch>) => JSON.parse(String(fetchStub.mock.calls[0][1]?.body));

  const wireWorkflow = {
    id: WORKFLOW,
    name: "Default workflow",
    version: 3,
    createdAt: "2026-10-01T09:00:00Z",
    updatedAt: "2026-10-02T09:00:00Z",
    statuses: [
      { id: "s1", statusKey: "TODO", name: "To Do", category: "TODO", sortOrder: 10, createdAt: "2026-10-01T09:00:00Z" },
    ],
    transitions: [
      { id: "t1", fromStatusId: "s1", toStatusId: "s1", name: "Visible", sortOrder: 10, hidden: false, createdAt: null },
      { id: "t2", fromStatusId: "s1", toStatusId: "s1", name: "Hidden", sortOrder: 20, hidden: true },
      { id: "t3", fromStatusId: "s1", toStatusId: "s1", name: "Unsaid", sortOrder: 30 },
      { id: "t4", fromStatusId: "s1", toStatusId: "s1", name: "Stringly", sortOrder: 40, hidden: "true" },
    ],
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the list field by field: hidden only when it says true, the timestamps of a row left behind", async () => {
    const fetchStub = stubFetch({ items: [{ workflow: wireWorkflow, issueTypes: ["TASK", "EPIC"], shared: true }] });

    const [entry] = (await new RestTaskaApi().listProjectWorkflows(PROJECT)).items;

    expect(fetchStub.mock.calls[0][0]).toBe(base);
    expect(entry.workflow.statuses).toEqual([{ id: "s1", statusKey: "TODO", name: "To Do", category: "TODO", sortOrder: 10 }]);
    expect(entry.workflow.transitions.map((transition) => [transition.name, transition.hidden])).toEqual([
      ["Visible", false],
      ["Hidden", true],
      ["Unsaid", false],
      ["Stringly", false],
    ]);
    expect(entry.workflow.transitions[0]).not.toHaveProperty("createdAt");
    expect(entry.workflow).toMatchObject({ id: WORKFLOW, name: "Default workflow", version: 3 });
    // As sent: a type this build has no name for is kept, not intersected away.
    expect(entry.issueTypes).toEqual(["TASK", "EPIC"]);
  });

  it("reads shared as true unless the server said false, and drops an item with no workflow or a type with no code", async () => {
    stubFetch({
      items: [
        { workflow: wireWorkflow, issueTypes: ["TASK"], shared: false },
        { workflow: { ...wireWorkflow, id: "w2" }, issueTypes: [null, "BUG"] },
        { workflow: { ...wireWorkflow, id: "w3" }, issueTypes: [], shared: null },
        { workflow: null, issueTypes: ["STORY"], shared: false },
        { issueTypes: ["STORY"] },
      ],
    });

    const entries = (await new RestTaskaApi().listProjectWorkflows(PROJECT)).items;

    expect(entries.map((entry) => [entry.workflow.id, entry.shared, entry.issueTypes])).toEqual([
      [WORKFLOW, false, ["TASK"]],
      ["w2", true, ["BUG"]],
      ["w3", true, []],
    ]);
  });

  it("reads an answer with no items as no workflows, and no main one", async () => {
    stubFetch({});
    await expect(new RestTaskaApi().listProjectWorkflows(PROJECT)).resolves.toEqual({ mainWorkflowId: null, items: [] });
  });

  it("states mainWorkflowId as the server sent it, and a missing, null or non-UUID one as null (backend TAS-440)", async () => {
    const items = [
      { workflow: wireWorkflow, issueTypes: [], shared: true },
      { workflow: { ...wireWorkflow, id: OTHER_WORKFLOW }, issueTypes: ["TASK"], shared: false },
    ];
    // The server's word, even when it is not the entry whose types hold the
    // registry's first type: nothing is worked out from `items`.
    stubFetch({ mainWorkflowId: WORKFLOW, items });
    await expect(new RestTaskaApi().listProjectWorkflows(PROJECT)).resolves.toMatchObject({ mainWorkflowId: WORKFLOW });
    for (const wire of [null, undefined, "", "wf-1", 7]) {
      vi.unstubAllGlobals();
      stubFetch({ mainWorkflowId: wire, items });
      const list = await new RestTaskaApi().listProjectWorkflows(PROJECT);
      expect(list.mainWorkflowId).toBeNull();
      expect(list.items).toHaveLength(2);
    }
  });

  it("creates with exactly the four parts, every transition stating hidden", async () => {
    const fetchStub = stubFetch({ workflow: { ...wireWorkflow, version: 1 }, issueTypes: ["TASK"], shared: false }, 201);

    const created = await new RestTaskaApi().createProjectWorkflow(PROJECT, {
      name: "Development",
      issueTypes: ["TASK"],
      statuses: [{ statusKey: "TODO", name: "To Do", category: "TODO", sortOrder: 10 }],
      transitions: [
        { fromStatusKey: "TODO", toStatusKey: "DONE", name: "Close", sortOrder: 50, hidden: false },
        { fromStatusKey: "DONE", toStatusKey: "TODO", name: "Back", sortOrder: 60, hidden: true },
      ],
    });

    expect(fetchStub.mock.calls[0][0]).toBe(base);
    expect(fetchStub.mock.calls[0][1]?.method).toBe("POST");
    expect(sentBody(fetchStub)).toEqual({
      name: "Development",
      issueTypes: ["TASK"],
      statuses: [{ statusKey: "TODO", name: "To Do", category: "TODO", sortOrder: 10 }],
      transitions: [
        { fromStatusKey: "TODO", toStatusKey: "DONE", name: "Close", sortOrder: 50, hidden: false },
        { fromStatusKey: "DONE", toStatusKey: "TODO", name: "Back", sortOrder: 60, hidden: true },
      ],
    });
    expect(created).toMatchObject({ issueTypes: ["TASK"], shared: false, workflow: { id: WORKFLOW, version: 1 } });
  });

  // Backend PR #225: the three adds answer ProjectWorkflowDto, as the six
  // edits do. Read as the list reads an item — so the bare workflow they used
  // to answer is an entry with no id and no types that opens nothing.
  it("reads every add's answer as a ProjectWorkflowDto, hidden transitions included, shared only when not false", async () => {
    const item = { workflow: wireWorkflow, issueTypes: ["TASK", "STORY"], shared: false };
    const input = { statusKey: "QA", name: "QA", category: "IN_PROGRESS", sortOrder: 25 };

    stubFetch(item, 201);
    const added = await new RestTaskaApi().addWorkflowStatus(PROJECT, WORKFLOW, input);
    expect(added.issueTypes).toEqual(["TASK", "STORY"]);
    expect(added.shared).toBe(false);
    expect(added.workflow.transitions.map((transition) => [transition.name, transition.hidden])).toEqual([
      ["Visible", false],
      ["Hidden", true],
      ["Unsaid", false],
      ["Stringly", false],
    ]);

    stubFetch({ workflow: wireWorkflow, issueTypes: ["BUG"] }, 201);
    const unsaid = await new RestTaskaApi().addWorkflowTransition(PROJECT, WORKFLOW, {
      fromStatusKey: "TODO",
      toStatusKey: "DONE",
      name: "Close",
      sortOrder: 50,
      hidden: false,
    });
    expect(unsaid.shared).toBe(true);

    stubFetch(wireWorkflow, 201);
    const bare = await new RestTaskaApi().addWorkflowStatus(PROJECT, WORKFLOW, input);
    expect(bare).toMatchObject({ issueTypes: [], shared: true, workflow: { id: "", statuses: [], transitions: [] } });
  });

  // Backend TAS-436: the PATCH takes the whole set of types, and both binding
  // changes take `statusMappings` only as the answer to a refusal.
  it("sends a binding change's fields only when given: the set in the order handed over, the mapping when stated", async () => {
    const answer = { workflow: wireWorkflow, issueTypes: ["TASK", "BUG"], shared: false };
    const fetchStub = stubFetch(answer);
    const api = new RestTaskaApi();

    await api.updateProjectWorkflow(PROJECT, WORKFLOW, { version: 3, issueTypes: ["TASK", "BUG"] });
    await api.updateProjectWorkflow(PROJECT, WORKFLOW, {
      version: 3,
      name: "Delivery",
      issueTypes: ["TASK", "BUG"],
      statusMappings: { CODE_REVIEW: "IN_PROGRESS" },
    });
    await api.updateProjectWorkflow(PROJECT, WORKFLOW, { version: 3, name: "Delivery" });
    const bodies = fetchStub.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies).toEqual([
      { version: 3, issueTypes: ["TASK", "BUG"] },
      { version: 3, name: "Delivery", issueTypes: ["TASK", "BUG"], statusMappings: { CODE_REVIEW: "IN_PROGRESS" } },
      { version: 3, name: "Delivery" },
    ]);

    const input = {
      name: "Development",
      issueTypes: ["TASK"],
      statuses: [{ statusKey: "TODO", name: "To Do", category: "TODO", sortOrder: 10 }],
      transitions: [],
    };
    const createStub = stubFetch(answer, 201);
    await api.createProjectWorkflow(PROJECT, input);
    await api.createProjectWorkflow(PROJECT, { ...input, statusMappings: { CODE_REVIEW: "TODO" } }, { requestId: "req-wf" });
    expect(JSON.parse(String(createStub.mock.calls[0][1]?.body))).not.toHaveProperty("statusMappings");
    expect(JSON.parse(String(createStub.mock.calls[1][1]?.body)).statusMappings).toEqual({ CODE_REVIEW: "TODO" });
    const requestIdOf = (call: number) => new Headers(createStub.mock.calls[call][1]?.headers).get("X-Request-Id");
    expect([requestIdOf(0), requestIdOf(1)]).toEqual([null, "req-wf"]);

    const patchStub = stubFetch(answer);
    await api.updateProjectWorkflow(PROJECT, WORKFLOW, { version: 3, issueTypes: ["TASK"] }, { requestId: "req-patch" });
    expect(new Headers(patchStub.mock.calls[0][1]?.headers).get("X-Request-Id")).toBe("req-patch");
  });

  it("renames and deletes a workflow on its own path: only the fields given, the delete's body always JSON", async () => {
    const answer = { workflow: wireWorkflow, issueTypes: ["TASK"], shared: false };
    const renameStub = stubFetch(answer);
    const renamed = await new RestTaskaApi().updateProjectWorkflow(PROJECT, WORKFLOW, { version: 3, name: "Delivery" });
    expect(renameStub.mock.calls[0][0]).toBe(`${base}/${WORKFLOW}`);
    expect(renameStub.mock.calls[0][1]?.method).toBe("PATCH");
    expect(sentBody(renameStub)).toEqual({ version: 3, name: "Delivery" });
    expect(renamed.workflow.id).toBe(WORKFLOW);

    const sharedAnswer = { workflow: { ...wireWorkflow, id: "default" }, issueTypes: ["TASK"], shared: true };
    const deleteStub = stubFetch(sharedAnswer);
    const fallback = await new RestTaskaApi().deleteProjectWorkflow(PROJECT, WORKFLOW, {
      version: 4,
      statusMappings: { CODE_REVIEW: "IN_PROGRESS" },
    });
    expect(deleteStub.mock.calls[0][0]).toBe(`${base}/${WORKFLOW}`);
    expect(deleteStub.mock.calls[0][1]?.method).toBe("DELETE");
    expect(new Headers(deleteStub.mock.calls[0][1]?.headers).get("Content-Type")).toBe("application/json");
    expect(sentBody(deleteStub)).toEqual({ version: 4, statusMappings: { CODE_REVIEW: "IN_PROGRESS" } });
    expect(fallback).toMatchObject({ shared: true, issueTypes: ["TASK"], workflow: { id: "default" } });

    const emptyStub = stubFetch(sharedAnswer);
    await new RestTaskaApi().deleteProjectWorkflow(PROJECT, WORKFLOW, {});
    expect(sentBody(emptyStub)).toEqual({});
  });

  it("changes and deletes a status: the PATCH with only what changed, the DELETE's two query parameters only when given", async () => {
    const answer = { workflow: wireWorkflow, issueTypes: ["TASK"], shared: false };
    const patchStub = stubFetch(answer);
    await new RestTaskaApi().updateWorkflowStatus(PROJECT, WORKFLOW, "s1", {
      version: 2,
      name: "Doing",
      category: undefined,
      sortOrder: 0,
    });
    expect(patchStub.mock.calls[0][0]).toBe(`${base}/${WORKFLOW}/statuses/s1`);
    expect(patchStub.mock.calls[0][1]?.method).toBe("PATCH");
    // Never an explicit null or an absent field as one: the DTO refuses both.
    expect(sentBody(patchStub)).toEqual({ version: 2, name: "Doing", sortOrder: 0 });

    const deleteStub = stubFetch(answer);
    await new RestTaskaApi().deleteWorkflowStatus(PROJECT, WORKFLOW, "s1", { version: 2, targetStatusKey: "TODO" });
    expect(deleteStub.mock.calls[0][0]).toBe(`${base}/${WORKFLOW}/statuses/s1?version=2&targetStatusKey=TODO`);
    expect(deleteStub.mock.calls[0][1]?.method).toBe("DELETE");
    expect(deleteStub.mock.calls[0][1]?.body).toBeUndefined();

    const bareStub = stubFetch(answer);
    await new RestTaskaApi().deleteWorkflowStatus(PROJECT, WORKFLOW, "s1", {});
    expect(bareStub.mock.calls[0][0]).toBe(`${base}/${WORKFLOW}/statuses/s1`);
  });

  it("changes and deletes a transition: hidden false is sent, the DELETE's version as a query parameter", async () => {
    const answer = { workflow: wireWorkflow, issueTypes: ["TASK"], shared: false };
    const patchStub = stubFetch(answer);
    await new RestTaskaApi().updateWorkflowTransition(PROJECT, WORKFLOW, "t1", { version: 5, hidden: false });
    expect(patchStub.mock.calls[0][0]).toBe(`${base}/${WORKFLOW}/transitions/t1`);
    expect(patchStub.mock.calls[0][1]?.method).toBe("PATCH");
    expect(sentBody(patchStub)).toEqual({ version: 5, hidden: false });

    const deleteStub = stubFetch(answer);
    const after = await new RestTaskaApi().deleteWorkflowTransition(PROJECT, WORKFLOW, "t1", { version: 5 });
    expect(deleteStub.mock.calls[0][0]).toBe(`${base}/${WORKFLOW}/transitions/t1?version=5`);
    expect(deleteStub.mock.calls[0][1]?.method).toBe("DELETE");
    expect(after.workflow.transitions).toHaveLength(4);

    const bareStub = stubFetch(answer);
    await new RestTaskaApi().deleteWorkflowTransition(PROJECT, WORKFLOW, "t1", {});
    expect(bareStub.mock.calls[0][0]).toBe(`${base}/${WORKFLOW}/transitions/t1`);
  });

  it("rejects an edit's ABORTED and a delete's issue count with the code, the request id and the details as sent", async () => {
    const refuse = (status: number, body: unknown) =>
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          status,
          ok: false,
          headers: { get: (name: string) => (name === "X-Request-Id" ? "req-416" : null) },
          json: async () => body,
        })),
      );

    refuse(409, { code: "ABORTED", message: "Workflow version changed" });
    const stale = await new RestTaskaApi()
      .updateProjectWorkflow(PROJECT, WORKFLOW, { version: 1, name: "Late" })
      .catch((error: unknown) => error);
    expect(apiErrorFacts(stale)).toMatchObject({ status: 409, code: "ABORTED", requestId: "req-416", details: null });

    refuse(400, {
      code: "FAILED_PRECONDITION",
      message: "Workflow statuses have 3 issues; supply a target status mapping",
      details: { issueCount: "3", statusKeys: "CODE_REVIEW,QA" },
    });
    const counted = await new RestTaskaApi()
      .deleteWorkflowStatus(PROJECT, WORKFLOW, "s1", { version: 1 })
      .catch((error: unknown) => error);
    expect(apiErrorFacts(counted)).toMatchObject({
      status: 400,
      code: "FAILED_PRECONDITION",
      details: { issueCount: "3", statusKeys: "CODE_REVIEW,QA" },
    });
  });

  it("adds a status and a transition on their own paths, hidden false sent rather than left to the default", async () => {
    const statusStub = stubFetch(wireWorkflow, 201);
    await new RestTaskaApi().addWorkflowStatus(PROJECT, WORKFLOW, {
      statusKey: "CODE_REVIEW",
      name: "Code Review",
      category: "IN_PROGRESS",
      sortOrder: 25,
    });
    expect(statusStub.mock.calls[0][0]).toBe(`${base}/${WORKFLOW}/statuses`);
    expect(statusStub.mock.calls[0][1]?.method).toBe("POST");
    expect(sentBody(statusStub)).toEqual({ statusKey: "CODE_REVIEW", name: "Code Review", category: "IN_PROGRESS", sortOrder: 25 });

    const transitionStub = stubFetch(wireWorkflow, 201);
    await new RestTaskaApi().addWorkflowTransition(PROJECT, WORKFLOW, {
      fromStatusKey: "IN_PROGRESS",
      toStatusKey: "CODE_REVIEW",
      name: "Move to Code Review",
      sortOrder: 70,
      hidden: false,
    });
    expect(transitionStub.mock.calls[0][0]).toBe(`${base}/${WORKFLOW}/transitions`);
    expect(sentBody(transitionStub)).toEqual({
      fromStatusKey: "IN_PROGRESS",
      toStatusKey: "CODE_REVIEW",
      name: "Move to Code Review",
      sortOrder: 70,
      hidden: false,
    });
  });

  it("rejects a write with the server's words, code and request id, the shared default's refusal not a conflict status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        status: 400,
        ok: false,
        headers: { get: (name: string) => (name === "X-Request-Id" ? "req-382" : null) },
        json: async () => ({
          code: "FAILED_PRECONDITION",
          message: `Default workflow is shared by all projects and cannot be modified: id=${WORKFLOW}. Create a project workflow first`,
        }),
      })),
    );

    const failure = await new RestTaskaApi()
      .addWorkflowStatus(PROJECT, WORKFLOW, { statusKey: "QA", name: "QA", category: "IN_PROGRESS", sortOrder: 25 })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect(apiErrorFacts(failure)).toMatchObject({ status: 400, code: "FAILED_PRECONDITION", requestId: "req-382" });
  });

  it("rejects the undeployed route with the signature isUndeployedRoute reads", async () => {
    stubFetch({ code: "NOT_FOUND", message: `No static resource api/v1/projects/${PROJECT}/workflows.` }, 404);

    const failure = await new RestTaskaApi().listProjectWorkflows(PROJECT).catch((error: unknown) => error);

    expect(isUndeployedRoute(failure, UNDEPLOYED_ROUTE_MESSAGE)).toBe(true);
  });
});

/**
 * The issue-type registry on the wire (backend #212, TAS-418; DESIGN.md
 * §4.30): the context carries it, the four writes are their routes with
 * exactly their bodies, and the reorder's answer is the whole registry.
 */
describe("RestTaskaApi issue-type registry", () => {
  const answer = (status: number, body: unknown) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: () => null },
      json: async () => body,
    }) as unknown as Response;
  const stubFetch = (body: unknown, status = 200) => {
    const fetchStub = vi.fn(async (_input: string, _init?: { method?: string; body?: string }) => answer(status, body));
    vi.stubGlobal("fetch", fetchStub);
    return fetchStub;
  };
  const sent = (fetchStub: ReturnType<typeof stubFetch>) => {
    const [url, init] = fetchStub.mock.calls[0];
    return { url, method: init?.method, body: init?.body === undefined ? undefined : JSON.parse(init.body) };
  };
  const entry = { code: "EPIC", name: "Epic", color: "purple", shape: "square", icon: "layers", sortOrder: 40 };

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("taska.accessToken", "valid-access");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the context's registry in the order sent, through the registry mapper", async () => {
    stubFetch({
      project: { id: "project-1", projectKey: "TAS", name: "T", createdBy: "u", createdAt: "x", updatedAt: "x", currentUserRole: "ADMIN" },
      members: [],
      labels: [],
      issueTypes: [
        { code: "STORY", name: "Story", color: "green", shape: "square", icon: null, sortOrder: 5 },
        { code: "TASK", name: "Task", color: "blue", shape: "square", icon: null, sortOrder: 10 },
        { code: "TASK", name: "Again", color: "red", shape: "circle", icon: null, sortOrder: 20 },
        { code: "", name: "Blank" },
        entry,
      ],
      workflows: [],
    });

    const context = await new RestTaskaApi().getProjectContext("project-1");

    expect(context.issueTypes.map((type) => type.code)).toEqual(["STORY", "TASK", "EPIC"]);
    expect(context.issueTypes[2]).toEqual(entry);
  });

  it("creates with the six declared fields at the registry path, and reads the 201 as an entry", async () => {
    const fetchStub = stubFetch(entry, 201);

    const created = await new RestTaskaApi().createProjectIssueType("project-1", {
      code: "EPIC",
      name: "Epic",
      color: "purple",
      shape: "square",
      icon: "layers",
      sortOrder: 40,
    });

    expect(sent(fetchStub)).toEqual({
      url: "/api/v1/projects/project-1/issue-types",
      method: "POST",
      body: { code: "EPIC", name: "Epic", color: "purple", shape: "square", icon: "layers", sortOrder: 40 },
    });
    // No `workflowId` in an answer that predates TAS-437: none this build can read.
    expect(created).toEqual({ ...entry, workflowId: null });
  });

  // Backend TAS-437: the create names the workflow, and the 201 is
  // `CreatedProjectIssueTypeDto` — the entry and the workflow it runs on.
  it("creates with the workflow named, reads its workflowId and generation, and never a malformed one", async () => {
    const workflowId = "c5f3e4d6-0000-4000-8000-000000000437";
    const generation = "d6a4f5e7-0000-4000-8000-000000000433";
    const fetchStub = stubFetch({ ...entry, generation, workflowId }, 201);

    const created = await new RestTaskaApi().createProjectIssueType("project-1", {
      code: "EPIC",
      name: "Epic",
      color: "purple",
      shape: "square",
      workflowId,
    });

    expect(sent(fetchStub).body).toEqual({ code: "EPIC", name: "Epic", color: "purple", shape: "square", workflowId });
    expect(created).toEqual({ ...entry, generation, workflowId });

    stubFetch({ ...entry, generation: "g-1", workflowId: "main" }, 201);
    const odd = await new RestTaskaApi().createProjectIssueType("project-1", { code: "EPIC", name: "Epic", color: "purple" });
    expect(odd.workflowId).toBeNull();
    expect(odd).not.toHaveProperty("generation");
  });

  it("reads a registry entry's generation only when it is a UUID (backend TAS-433)", async () => {
    const generation = "d6a4f5e7-0000-4000-8000-000000000433";
    stubFetch({
      project: { id: "project-1", projectKey: "TAS", name: "T", createdBy: "u", createdAt: "x", updatedAt: "x", currentUserRole: "ADMIN" },
      members: [],
      labels: [],
      issueTypes: [
        { ...entry, code: "TASK", generation },
        { ...entry, code: "BUG", generation: null },
        { ...entry, code: "STORY", generation: "not-a-uuid" },
        { ...entry, code: "SPIKE", generation: 7 },
      ],
      workflows: [],
    });

    const { issueTypes } = await new RestTaskaApi().getProjectContext("project-1");

    expect(issueTypes.map((type) => type.generation)).toEqual([generation, undefined, undefined, undefined]);
    expect(issueTypes[1]).not.toHaveProperty("generation");
  });

  it("deletes with no body on the first press, and with only the move's fields as JSON after it", async () => {
    const fetchStub = stubFetch(undefined, 204);
    const api = new RestTaskaApi();

    await api.deleteProjectIssueType("project-1", "BUG");
    expect(fetchStub.mock.calls[0][1]?.body).toBeUndefined();
    expect(new Headers((fetchStub.mock.calls[0][1] as RequestInit).headers).has("Content-Type")).toBe(false);

    await api.deleteProjectIssueType("project-1", "BUG", {
      moveIssuesTo: "TASK",
      statusMappings: { IN_PROGRESS: "TODO" },
      expectedGeneration: "d6a4f5e7-0000-4000-8000-000000000433",
    });
    const init = fetchStub.mock.calls[1][1] as RequestInit;
    expect(init.method).toBe("DELETE");
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      moveIssuesTo: "TASK",
      statusMappings: { IN_PROGRESS: "TODO" },
      expectedGeneration: "d6a4f5e7-0000-4000-8000-000000000433",
    });

    // A move with no generation to send leaves the key out, never `null`.
    await api.deleteProjectIssueType("project-1", "BUG", { moveIssuesTo: "TASK" });
    expect(JSON.parse(String(fetchStub.mock.calls[2][1]?.body))).toEqual({ moveIssuesTo: "TASK" });
  });

  it("sends X-Request-Id only on the repeat of a pending command, the one the 503 carried", async () => {
    const fetchStub = stubFetch({ ...entry, workflowId: null }, 201);
    const api = new RestTaskaApi();
    const requestIdOf = (call: number) => new Headers((fetchStub.mock.calls[call][1] as RequestInit).headers).get("X-Request-Id");

    await api.createProjectIssueType("project-1", { code: "EPIC", name: "Epic", color: "purple" });
    await api.createProjectIssueType("project-1", { code: "EPIC", name: "Epic", color: "purple" }, { requestId: "req-503" });
    await api.createProjectIssueType("project-1", { code: "EPIC", name: "Epic", color: "purple" }, {});
    await api.deleteProjectIssueType("project-1", "BUG", { moveIssuesTo: "TASK" });
    await api.deleteProjectIssueType("project-1", "BUG", { moveIssuesTo: "TASK" }, { requestId: "req-del" });

    expect([0, 1, 2, 3, 4].map(requestIdOf)).toEqual([null, "req-503", null, null, "req-del"]);
    // The repeat is the same body.
    expect(fetchStub.mock.calls[1][1]?.body).toBe(fetchStub.mock.calls[0][1]?.body);
  });

  it("creates a type without an icon by leaving the key out (backend TAS-432), and reads its null icon back", async () => {
    const fetchStub = stubFetch({ ...entry, code: "SPIKE", name: "Spike", shape: "diamond", icon: null }, 201);

    const created = await new RestTaskaApi().createProjectIssueType("project-1", {
      code: "SPIKE",
      name: "Spike",
      color: "purple",
      shape: "diamond",
    });

    const { body } = sent(fetchStub);
    expect(body).toEqual({ code: "SPIKE", name: "Spike", color: "purple", shape: "diamond" });
    expect(body).not.toHaveProperty("icon");
    expect(created).toMatchObject({ code: "SPIKE", shape: "diamond", icon: null });
  });

  it("patches only what was stated, never the code, null only for the icon, and refuses an empty patch unsent", async () => {
    const fetchStub = stubFetch({ ...entry, name: "Epics" });

    await new RestTaskaApi().updateProjectIssueType("project-1", "EPIC", {
      name: "Epics",
      color: undefined,
      shape: "circle",
      ...({ sortOrder: null, code: "OTHER" } as object),
    });

    expect(sent(fetchStub)).toEqual({
      url: "/api/v1/projects/project-1/issue-types/EPIC",
      method: "PATCH",
      body: { name: "Epics", shape: "circle" },
    });

    // «No icon» on a type that has one: `icon: null` on the wire, and nothing else (backend TAS-432).
    fetchStub.mockClear();
    const cleared = await new RestTaskaApi().updateProjectIssueType("project-1", "EPIC", { icon: null });
    expect(sent(fetchStub)).toEqual({
      url: "/api/v1/projects/project-1/issue-types/EPIC",
      method: "PATCH",
      body: { icon: null },
    });
    expect(cleared.icon).toBe("layers");

    fetchStub.mockClear();
    await expect(new RestTaskaApi().updateProjectIssueType("project-1", "EPIC", {})).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
      message: "At least one field is required",
    });
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("deletes at the code's path and keeps the refusal's reason and count for the dialog to branch on", async () => {
    const fetchStub = stubFetch(
      { code: "FAILED_PRECONDITION", message: "Issue type EPIC has 3 issues", details: { reason: "ISSUE_TYPE_IN_USE", issueCount: "3" } },
      400,
    );

    await expect(new RestTaskaApi().deleteProjectIssueType("project-1", "EPIC")).rejects.toMatchObject({
      code: "FAILED_PRECONDITION",
      details: { reason: "ISSUE_TYPE_IN_USE", issueCount: "3" },
    });
    expect(sent(fetchStub)).toMatchObject({ url: "/api/v1/projects/project-1/issue-types/EPIC", method: "DELETE" });
  });

  it("reorders with one PUT of the whole permutation and answers the registry as the server renumbered it", async () => {
    const fetchStub = stubFetch({
      items: [
        { ...entry, sortOrder: 10 },
        { code: "TASK", name: "Task", color: "blue", shape: "square", icon: null, sortOrder: 20 },
      ],
    });

    const registry = await new RestTaskaApi().reorderProjectIssueTypes("project-1", ["EPIC", "TASK"]);

    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(sent(fetchStub)).toEqual({
      url: "/api/v1/projects/project-1/issue-types/order",
      method: "PUT",
      body: { codes: ["EPIC", "TASK"] },
    });
    expect(registry.map((type) => [type.code, type.sortOrder])).toEqual([
      ["EPIC", 10],
      ["TASK", 20],
    ]);
  });

  it("refuses a type change it can see is malformed, unsent, in the gateway's own words", async () => {
    const fetchStub = stubFetch({});
    const api = new RestTaskaApi();

    await expect(
      api.updateIssue("project-1", "issue-1", { issueType: "epic" }, 3),
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Invalid issue type key", status: 400 });
    await expect(
      api.updateIssue("project-1", "issue-1", { issueType: null } as unknown as UpdateIssueInput, 3),
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: "issueType cannot be cleared", status: 400 });
    expect(fetchStub).not.toHaveBeenCalled();
  });
});

/**
 * TAS-425 against the contract at develop `78019ece`: the reader's own name
 * (`PATCH /users/me`), an admin's rename (`PATCH /admin/users/{userId}`), the
 * invitation's preview and the name sent with the password.
 */
describe("RestTaskaApi display names and the invitation preview (TAS-425)", () => {
  const answer = (status: number, body: unknown, requestId: string | null = null) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (name: string) => (name === "X-Request-Id" ? requestId : null) },
      json: async () => body,
    }) as unknown as Response;

  const apiAnswering = (status: number, body: unknown, requestId: string | null = null) => {
    window.localStorage.setItem("taska.accessToken", "valid-access");
    window.localStorage.setItem("taska.refreshToken", "valid-refresh");
    const fetchStub = vi.fn(async (_input: string, _init?: RequestInit) => answer(status, body, requestId));
    vi.stubGlobal("fetch", fetchStub);
    return { api: new RestTaskaApi(), fetchStub };
  };

  const headersOf = (init: RequestInit | undefined) => (init?.headers ?? {}) as Record<string, string>;

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("patches the reader's own name and maps the answer as GET /users/me is mapped", async () => {
    const { api, fetchStub } = apiAnswering(200, {
      id: "u-1",
      email: "anna@example.com",
      displayName: "Anna I.",
      status: "ACTIVE",
      globalRole: "USER",
      avatar: { id: "a-1", downloadUrl: "https://minio.example/a-1?sig=2" },
      avatarUnavailable: false,
    });

    await expect(api.updateMyDisplayName("Anna I.")).resolves.toEqual({
      id: "u-1",
      email: "anna@example.com",
      displayName: "Anna I.",
      status: "ACTIVE",
      color: undefined,
      globalRole: "USER",
      avatarUrl: "https://minio.example/a-1?sig=2",
      avatarId: "a-1",
      avatarUnavailable: false,
    });
    const [url, init] = fetchStub.mock.calls[0];
    expect(url).toBe("/api/v1/users/me");
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(init?.body as string)).toEqual({ displayName: "Anna I." });
    expect(headersOf(init).Authorization).toBe("Bearer valid-access");
  });

  it("carries the server's name refusal with its reason, so the field can be pointed at", async () => {
    const { api } = apiAnswering(
      400,
      {
        code: "INVALID_ARGUMENT",
        message: "Display name must contain 1 to 128 characters and no control characters or line breaks",
        details: { reason: "DISPLAY_NAME_INVALID" },
      },
      "req-name",
    );

    const refusal = await api.updateMyDisplayName("Anna\tI.").catch((error: unknown) => error);
    expect(isDisplayNameInvalid(refusal)).toBe(true);
    expect(apiErrorFacts(refusal)).toMatchObject({ status: 400, requestId: "req-name" });
  });

  it("patches an account's name on the admin path, escaped, and reads back the pair", async () => {
    const { api, fetchStub } = apiAnswering(200, { userId: "1cf0dc4e-0000-4000-8000-000000000001", displayName: "Nina K." });

    await expect(api.updateUserDisplayName("1cf0dc4e-0000-4000-8000-000000000001", "Nina K.")).resolves.toEqual({
      userId: "1cf0dc4e-0000-4000-8000-000000000001",
      displayName: "Nina K.",
    });
    const [url, init] = fetchStub.mock.calls[0];
    expect(url).toBe("/api/v1/admin/users/1cf0dc4e-0000-4000-8000-000000000001");
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(init?.body as string)).toEqual({ displayName: "Nina K." });

    await api.updateUserDisplayName("a/b", "x").catch(() => undefined);
    expect(fetchStub.mock.calls[1][0]).toBe("/api/v1/admin/users/a%2Fb");
  });

  it("previews a link without the session's token, and reads the kind as any string", async () => {
    const { api, fetchStub } = apiAnswering(200, {
      email: "leo@example.com",
      displayName: "Leo Fischer",
      kind: "INVITATION",
      expiresAt: "2026-11-01T10:00:00Z",
    });

    await expect(api.previewInvitation("tok")).resolves.toEqual({
      email: "leo@example.com",
      displayName: "Leo Fischer",
      kind: "INVITATION",
      expiresAt: "2026-11-01T10:00:00Z",
    });
    const [url, init] = fetchStub.mock.calls[0];
    expect(url).toBe("/api/v1/auth/invitations/preview");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual({ token: "tok" });
    expect(headersOf(init).Authorization).toBeUndefined();

    for (const [kind, read] of [
      ["SIGNUP", "SIGNUP"],
      ["OAUTH_SIGNUP", "OAUTH_SIGNUP"],
      [7, ""],
    ] as const) {
      fetchStub.mockResolvedValueOnce(answer(200, { email: "a@b.c", displayName: "A", kind, expiresAt: "x" }));
      expect((await api.previewInvitation("tok")).kind).toBe(read);
    }
  });

  it("never reads a preview's 401 as the session dying: no refresh, no expiry, the tokens kept", async () => {
    const { api, fetchStub } = apiAnswering(401, { code: "UNAUTHENTICATED", message: "Invalid or expired token" }, "req-401");
    const expired = vi.fn();
    api.onSessionExpired(expired);

    const refusal = await api.previewInvitation("dead").catch((error: unknown) => error);

    expect(apiErrorFacts(refusal)).toMatchObject({ status: 401, code: "UNAUTHENTICATED", requestId: "req-401" });
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(fetchStub.mock.calls.some(([input]) => input.endsWith("/auth/refresh"))).toBe(false);
    expect(expired).not.toHaveBeenCalled();
    expect(api.hasSession()).toBe(true);
    expect(window.localStorage.getItem("taska.accessToken")).toBe("valid-access");
  });

  it("sends the name with the password when there is one, and leaves the key out when there is not", async () => {
    const { api, fetchStub } = apiAnswering(204, undefined);

    await api.acceptInvitation({ token: "tok", newPassword: "Correct-horse-1", displayName: "Leo F." });
    await api.acceptInvitation({ token: "tok", newPassword: "Correct-horse-1" });

    expect(JSON.parse(fetchStub.mock.calls[0][1]?.body as string)).toEqual({
      token: "tok",
      newPassword: "Correct-horse-1",
      displayName: "Leo F.",
    });
    expect(JSON.parse(fetchStub.mock.calls[1][1]?.body as string)).toEqual({ token: "tok", newPassword: "Correct-horse-1" });
    expect(headersOf(fetchStub.mock.calls[0][1]).Authorization).toBeUndefined();
  });
});

/**
 * Sign-up and provider sign-in (TAS-426; backend TAS-423, TAS-424, develop
 * `9fcf0253`): four public routes, sent without the session, and one address
 * that is never a request.
 */
describe("RestTaskaApi sign-up and provider sign-in (TAS-426)", () => {
  const answer = (status: number, body: unknown, requestId: string | null = null) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (name: string) => (name === "X-Request-Id" ? requestId : null) },
      json: async () => {
        if (body === undefined) throw new SyntaxError("Unexpected end of JSON input");
        return body;
      },
    }) as unknown as Response;

  const apiAnswering = (status: number, body: unknown, requestId: string | null = null) => {
    const fetchStub = vi.fn(async (_input: string, _init?: RequestInit) => answer(status, body, requestId));
    vi.stubGlobal("fetch", fetchStub);
    return { api: new RestTaskaApi("https://api.example/api/v1"), fetchStub };
  };

  const headersOf = (init: RequestInit | undefined) => (init?.headers ?? {}) as Record<string, string>;

  const withOldSession = () => {
    window.localStorage.setItem("taska.accessToken", "old-access");
    window.localStorage.setItem("taska.refreshToken", "old-refresh");
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("GET /auth/methods", () => {
    it("is read without the session, and keeps the known providers in the server's order, each once", async () => {
      withOldSession();
      const { api, fetchStub } = apiAnswering(200, {
        signupEnabled: true,
        providers: ["GITHUB", "OKTA", "GOOGLE", "GITHUB", "google", 7, null, "APPLE"],
      });

      await expect(api.getAuthMethods()).resolves.toEqual({ signupEnabled: true, providers: ["GITHUB", "GOOGLE", "APPLE"] });
      const [url, init] = fetchStub.mock.calls[0];
      expect(url).toBe("https://api.example/api/v1/auth/methods");
      expect(init?.method).toBe("GET");
      expect(headersOf(init).Authorization).toBeUndefined();
    });

    it("reads sign-up as open only when the server says exactly true, and anything odd as closed with no providers", async () => {
      for (const [body, read] of [
        [{ signupEnabled: false, providers: [] }, { signupEnabled: false, providers: [] }],
        [{ signupEnabled: "true", providers: "GOOGLE" }, { signupEnabled: false, providers: [] }],
        [{}, { signupEnabled: false, providers: [] }],
        [null, { signupEnabled: false, providers: [] }],
      ] as const) {
        const { api } = apiAnswering(200, body);
        await expect(api.getAuthMethods()).resolves.toEqual(read);
      }
    });
  });

  describe("POST /auth/signup", () => {
    it("sends the address and the name without the session, and takes the bodiless 202", async () => {
      withOldSession();
      const { api, fetchStub } = apiAnswering(202, undefined);

      await expect(api.requestSignup({ email: "rosa@example.com", displayName: "Rosa Diaz" })).resolves.toBeUndefined();
      const [url, init] = fetchStub.mock.calls[0];
      expect(url).toBe("https://api.example/api/v1/auth/signup");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(init?.body as string)).toEqual({ email: "rosa@example.com", displayName: "Rosa Diaz" });
      expect(headersOf(init).Authorization).toBeUndefined();
    });

    it("carries the refusals' pairs and the 429's wait, and never reads a refusal as the session dying", async () => {
      withOldSession();
      const { api } = apiAnswering(
        403,
        { code: "PERMISSION_DENIED", message: "Signup is disabled", details: { reason: "SIGNUP_DISABLED" } },
        "req-off",
      );
      const expired = vi.fn();
      api.onSessionExpired(expired);

      const refusal = await api.requestSignup({ email: "a@b.c", displayName: "A" }).catch((error: unknown) => error);
      expect(isSignupDisabled(refusal)).toBe(true);
      expect(apiErrorFacts(refusal)).toMatchObject({ status: 403, requestId: "req-off" });
      expect(expired).not.toHaveBeenCalled();
      expect(api.hasSession()).toBe(true);
    });
  });

  describe("the provider's start address", () => {
    it("is the lower-case segment from the table and returnTo in the query, never a request", () => {
      const fetchStub = vi.fn();
      vi.stubGlobal("fetch", fetchStub);
      const api = new RestTaskaApi("https://api.example/api/v1");

      expect(api.oauthStartUrl("GOOGLE", "/projects")).toBe(
        "https://api.example/api/v1/auth/oauth/google/start?returnTo=%2Fprojects",
      );
      expect(api.oauthStartUrl("GITHUB", "/projects/p-1/board?q=a b&x=1")).toBe(
        "https://api.example/api/v1/auth/oauth/github/start?returnTo=%2Fprojects%2Fp-1%2Fboard%3Fq%3Da+b%26x%3D1",
      );
      expect(api.oauthStartUrl("APPLE", "/projects")).toContain("/auth/oauth/apple/start?");
      expect(fetchStub).not.toHaveBeenCalled();
    });

    it("never throws, for any provider and any returnTo — empty, unicode, a lone surrogate, 2 KB", () => {
      const api = new RestTaskaApi("/api/v1");
      const odd = ["", "/проекты/доска?ключ=значение", "/\uD800x", `/${"x".repeat(2048)}`, "https://evil.example/", "#/projects"];
      for (const provider of ["GOOGLE", "GITHUB", "APPLE"] as const) {
        for (const returnTo of odd) {
          let url = "";
          expect(() => {
            url = api.oauthStartUrl(provider, returnTo);
          }).not.toThrow();
          const parsed = new URL(url, "https://taska.example");
          expect(parsed.pathname).toBe(`/api/v1/auth/oauth/${provider.toLowerCase()}/start`);
          expect(typeof parsed.searchParams.get("returnTo")).toBe("string");
        }
      }
      // A value outside the type still gives an address rather than a throw.
      expect(() => api.oauthStartUrl("OKTA" as never, undefined as never)).not.toThrow();
    });

    it("keeps the provider segments as an explicit table", () => {
      expect(OAUTH_PROVIDER_SEGMENTS).toEqual({ GOOGLE: "google", GITHUB: "github", APPLE: "apple" });
    });
  });

  describe("POST /auth/oauth/exchange", () => {
    it("takes the session on SIGNED_IN as login does — without sending the old one — and answers the returnTo", async () => {
      withOldSession();
      const { api, fetchStub } = apiAnswering(200, {
        status: "SIGNED_IN",
        session: { accessToken: "new-access", refreshToken: "new-refresh", expiresIn: 900 },
        signup: null,
        returnTo: "/projects/p-1/board",
      });

      await expect(api.exchangeOAuthCode("code-1")).resolves.toEqual({ status: "SIGNED_IN", returnTo: "/projects/p-1/board" });
      const [url, init] = fetchStub.mock.calls[0];
      expect(url).toBe("https://api.example/api/v1/auth/oauth/exchange");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(init?.body as string)).toEqual({ code: "code-1" });
      expect(headersOf(init).Authorization).toBeUndefined();
      expect(window.localStorage.getItem("taska.accessToken")).toBe("new-access");
      expect(window.localStorage.getItem("taska.refreshToken")).toBe("new-refresh");
    });

    it("answers the name step on SIGNUP_REQUIRED and leaves the session alone", async () => {
      withOldSession();
      const { api } = apiAnswering(200, {
        status: "SIGNUP_REQUIRED",
        session: null,
        signup: { signupToken: "st-1", provider: "GITHUB", email: "new@example.com", suggestedDisplayName: null },
        returnTo: "/projects",
      });

      await expect(api.exchangeOAuthCode("code-2")).resolves.toEqual({
        status: "SIGNUP_REQUIRED",
        returnTo: "/projects",
        signup: { signupToken: "st-1", provider: "GITHUB", email: "new@example.com", suggestedDisplayName: null },
      });
      expect(window.localStorage.getItem("taska.accessToken")).toBe("old-access");
    });

    it.each([
      ["SIGNED_IN without tokens", { status: "SIGNED_IN", session: null, returnTo: "/projects" }],
      ["SIGNED_IN with one token", { status: "SIGNED_IN", session: { accessToken: "a" }, returnTo: "/projects" }],
      ["SIGNUP_REQUIRED without the step", { status: "SIGNUP_REQUIRED", signup: null, returnTo: "/projects" }],
      [
        "SIGNUP_REQUIRED without the address",
        { status: "SIGNUP_REQUIRED", signup: { signupToken: "st", provider: "GOOGLE" }, returnTo: "/projects" },
      ],
      ["another status", { status: "LINKED", returnTo: "/projects" }],
      ["no body", null],
    ])("throws on an answer that does not hold what it says (%s), and stores nothing", async (_case, body) => {
      withOldSession();
      const { api } = apiAnswering(200, body);
      await expect(api.exchangeOAuthCode("code")).rejects.toThrow();
      expect(window.localStorage.getItem("taska.accessToken")).toBe("old-access");
    });

    it("reads the server's nulls and absences alike, and returnTo that is not a string as empty", () => {
      expect(
        toOAuthExchange({
          status: "SIGNUP_REQUIRED",
          signup: { signupToken: "st", provider: 3, email: "e@x.y" },
          returnTo: 5,
        }),
      ).toEqual({
        status: "SIGNUP_REQUIRED",
        returnTo: "",
        signup: { signupToken: "st", provider: "", email: "e@x.y", suggestedDisplayName: null },
      });
    });

    it("never reads the code's 401 as the session dying: no refresh, no expiry, and the refusal keyed by its reason", async () => {
      withOldSession();
      const { api, fetchStub } = apiAnswering(
        401,
        { code: "UNAUTHENTICATED", message: "Invalid OAuth code", details: { reason: "STATE_INVALID" } },
        "req-code",
      );
      const expired = vi.fn();
      api.onSessionExpired(expired);

      const refusal = await api.exchangeOAuthCode("used").catch((error: unknown) => error);

      expect(hasRefusalReason(refusal, "UNAUTHENTICATED", "STATE_INVALID")).toBe(true);
      expect(apiErrorFacts(refusal).requestId).toBe("req-code");
      expect(fetchStub).toHaveBeenCalledTimes(1);
      expect(expired).not.toHaveBeenCalled();
    });

    it("does not let an answer for an older sign-in write over a newer session", async () => {
      let release: (value: Response) => void = () => {};
      vi.stubGlobal(
        "fetch",
        vi.fn(
          (input: string) =>
            new Promise<Response>((resolve) => {
              if (input.endsWith("/auth/oauth/exchange")) release = resolve;
              else resolve(answer(200, { accessToken: "login-access", refreshToken: "login-refresh", expiresIn: 1 }));
            }),
        ),
      );
      const api = new RestTaskaApi("/api/v1");
      const exchanged = api.exchangeOAuthCode("slow");
      await api.login({ email: "a@b.c", password: "x" });
      release(answer(200, { status: "SIGNED_IN", session: { accessToken: "late", refreshToken: "late" }, returnTo: "/" }));
      await exchanged;
      expect(window.localStorage.getItem("taska.accessToken")).toBe("login-access");
    });
  });

  describe("POST /auth/oauth/signup", () => {
    it("sends the step's token and the name without the session, and takes the new session", async () => {
      withOldSession();
      const { api, fetchStub } = apiAnswering(200, { accessToken: "made-access", refreshToken: "made-refresh", expiresIn: 900 });

      await expect(api.completeOAuthSignup({ signupToken: "st-1", displayName: "Rosa" })).resolves.toEqual({
        accessToken: "made-access",
        refreshToken: "made-refresh",
        expiresIn: 900,
      });
      const [url, init] = fetchStub.mock.calls[0];
      expect(url).toBe("https://api.example/api/v1/auth/oauth/signup");
      expect(JSON.parse(init?.body as string)).toEqual({ signupToken: "st-1", displayName: "Rosa" });
      expect(headersOf(init).Authorization).toBeUndefined();
      expect(window.localStorage.getItem("taska.accessToken")).toBe("made-access");
    });

    it("throws for an answer with no session in it, and stores nothing", async () => {
      withOldSession();
      const { api } = apiAnswering(200, { accessToken: "" });
      await expect(api.completeOAuthSignup({ signupToken: "st", displayName: "R" })).rejects.toThrow();
      expect(window.localStorage.getItem("taska.accessToken")).toBe("old-access");
    });
  });
});
