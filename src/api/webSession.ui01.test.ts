import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../test/memoryStorage";
import { MalformedAnswerError } from "./accountCredentials";
import { WorkspaceClosedError } from "./errors";
import { TAB_KEY, WEB_SESSION_KEY, WebSessionClient, createLocalLockManager, type B2bTransport, type WebSessionProfile } from "./webSession";

/*
 * UI-01 on the companies build's web session (and Taska Admin's, which is the
 * same client on its own profile): one renewal per wave of 401s however late a
 * refusal lands, no retry on behalf of an account that has gone, and an answer
 * that does not hold a whole session opens nothing and leaves nothing a reload
 * could read as one. The account family is `WEB_GLOBAL`, the company family a
 * tab's `WEB_TENANT` session.
 */

const USER = "user-a";
const NORTHWIND = "tenant-northwind";
const ADMIN_PROFILE: WebSessionProfile = { accountKey: "taska.admin.webSession", refreshLock: "taska.admin.webSessionRefresh", companies: false };

const refusal = (status: number, code: string) => Object.assign(new Error(code), { status, code, requestId: `rid-${code}`, details: null, reasons: [] });
const denied = () => refusal(401, "AUTHENTICATION_REQUIRED");

const accessSession = (sessionId: string, tag: string, extra: { tenantId?: string; userId?: string } = {}) => ({
  sessionId,
  userId: extra.userId ?? USER,
  ...(extra.tenantId ? { tenantId: extra.tenantId } : {}),
  accessToken: `${tag}-access`,
  refreshToken: `${tag}-refresh-0123456789abcdef0123456789`,
  tokenType: "Bearer",
  expiresIn: 900,
  mfaVerified: false,
});

const accountRecord = (tag = "g0", userId = USER) => ({
  v: 1,
  userId,
  sessionId: "account-session",
  mfaVerified: false,
  accessToken: `${tag}-access`,
  refreshToken: `${tag}-refresh-0123456789abcdef0123456789`,
});

/**
 * The routes these tests reach, scripted; any other route answers nothing, so
 * a sign-out that grows a request of its own does not break what is pinned here.
 * The account family's refresh token starts `g`, a company's `t`.
 */
function scripted() {
  const routes = {
    startWebSession: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => accessSession("account-session", "g0")),
    verifyAdminMfa: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => accessSession("account-session", "g0")),
    refreshWebSession: vi.fn<(refreshToken: string, key: string) => Promise<unknown>>(async (refreshToken) =>
      refreshToken.startsWith("g") ? accessSession("account-session", "g1") : accessSession("ts-1", "r1", { tenantId: NORTHWIND }),
    ),
    createTenantSession: vi.fn<(bearer: string, tenantId: string, key: string) => Promise<unknown>>(async (_bearer, tenantId) =>
      accessSession("ts-1", "t1", { tenantId }),
    ),
    revokeTenantSession: vi.fn(async () => undefined),
  };
  const transport = new Proxy(routes, {
    get: (target, property: string) => (property in target ? target[property as keyof typeof target] : async () => undefined),
  }) as unknown as B2bTransport;
  return { routes, transport };
}

function openTab(local: MemoryStorage, options: { profile?: WebSessionProfile; tab?: MemoryStorage } = {}) {
  const { routes, transport } = scripted();
  const client = new WebSessionClient({
    transport,
    local,
    session: options.tab ?? new MemoryStorage(),
    locks: createLocalLockManager(),
    ownershipWaitMs: 25,
    events: null,
    profile: options.profile,
  });
  const expired = vi.fn();
  client.onSessionExpired(expired);
  return { client, routes, expired };
}

/** A pending answer the test hands over when it chooses to. */
function gate() {
  let open!: () => void;
  const promise = new Promise<void>((done) => {
    open = done;
  });
  return { promise, open };
}

const record = (local: MemoryStorage, key = WEB_SESSION_KEY) => {
  const raw = local.getItem(key);
  return raw === null ? null : (JSON.parse(raw) as Record<string, unknown>);
};

/** A request whose first send is held until `held` opens, then refused; every later send answers by its bearer. */
const heldThenRefused = (held: ReturnType<typeof gate>, sent: Array<string | null>, refuse: (bearer: string | null, send: number) => boolean) => {
  return async (bearer: string | null) => {
    sent.push(bearer);
    const send = sent.length;
    if (send === 1) {
      await held.promise;
      throw denied();
    }
    if (refuse(bearer, send)) throw denied();
    return bearer;
  };
};

const refusedOn = (stale: string) => async (bearer: string | null) => {
  if (bearer === stale) throw denied();
  return bearer;
};

describe("the account family: one rotation per wave, however late a refusal lands", () => {
  it("a 401 delivered after the rotation finished is retried once with the rotated access token, with no second refresh", async () => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(accountRecord("g0")));
    const { client, routes, expired } = openTab(local);
    const held = gate();
    const sentByB: Array<string | null> = [];

    const b = client.call("session", heldThenRefused(held, sentByB, (bearer) => bearer === "g0-access"));
    await vi.waitFor(() => expect(sentByB).toEqual(["g0-access"]));
    await expect(client.call("session", refusedOn("g0-access"))).resolves.toBe("g1-access");
    expect(routes.refreshWebSession).toHaveBeenCalledTimes(1);

    // Only now does B's refusal of the old access token land.
    held.open();

    await expect(b).resolves.toBe("g1-access");
    expect(sentByB).toEqual(["g0-access", "g1-access"]);
    expect(routes.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(record(local)).toEqual(accountRecord("g1"));
    expect(expired).not.toHaveBeenCalled();
  });

  it("a late request whose retry is refused too ends the account session once, with no second refresh", async () => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(accountRecord("g0")));
    const { client, routes, expired } = openTab(local);
    const held = gate();
    const sentByB: Array<string | null> = [];

    const b = client.call("session", heldThenRefused(held, sentByB, () => true));
    await vi.waitFor(() => expect(sentByB).toHaveLength(1));
    await expect(client.call("session", refusedOn("g0-access"))).resolves.toBe("g1-access");
    held.open();

    await expect(b).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(sentByB).toEqual(["g0-access", "g1-access"]);
    expect(routes.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(client.hasSession()).toBe(false);
  });

  it("after a sign-out, a late 401 is neither retried nor renewed nor reported", async () => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(accountRecord("g0")));
    const { client, routes, expired } = openTab(local);
    const held = gate();
    const sentByB: Array<string | null> = [];

    const b = client.call("session", heldThenRefused(held, sentByB, () => true));
    await vi.waitFor(() => expect(sentByB).toHaveLength(1));
    await client.signOut();
    held.open();

    await expect(b).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(sentByB).toEqual(["g0-access"]);
    expect(routes.refreshWebSession).not.toHaveBeenCalled();
    expect(expired).not.toHaveBeenCalled();
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
  });

  it("after another account signs in, a late 401 of the first one sends nothing on the new account's behalf and leaves its record alone", async () => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(accountRecord("g0")));
    const { client, routes, expired } = openTab(local);
    routes.startWebSession.mockResolvedValueOnce(accessSession("other-session", "b0", { userId: "user-b" }));
    const held = gate();
    const sentByB: Array<string | null> = [];

    const b = client.call("session", heldThenRefused(held, sentByB, () => true));
    await vi.waitFor(() => expect(sentByB).toHaveLength(1));
    await client.signOut();
    await client.signIn({ email: "b@example.com", password: "x" });
    held.open();

    await expect(b).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(sentByB).toEqual(["g0-access"]);
    expect(routes.refreshWebSession).not.toHaveBeenCalled();
    expect(expired).not.toHaveBeenCalled();
    expect(record(local)).toMatchObject({ userId: "user-b", sessionId: "other-session", accessToken: "b0-access" });
  });

  it("Taska Admin's profile: two 401s together, and one landing after the rotation, cost one refresh", async () => {
    const local = new MemoryStorage();
    local.setItem(ADMIN_PROFILE.accountKey, JSON.stringify(accountRecord("g0")));
    const { client, routes, expired } = openTab(local, { profile: ADMIN_PROFILE });
    const held = gate();
    const sentByLate: Array<string | null> = [];

    const late = client.call("session", heldThenRefused(held, sentByLate, (bearer) => bearer === "g0-access"));
    await vi.waitFor(() => expect(sentByLate).toHaveLength(1));
    const together = await Promise.all([client.call("session", refusedOn("g0-access")), client.call("session", refusedOn("g0-access"))]);
    expect(together).toEqual(["g1-access", "g1-access"]);
    held.open();

    await expect(late).resolves.toBe("g1-access");
    expect(routes.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(record(local, ADMIN_PROFILE.accountKey)).toEqual(accountRecord("g1"));
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(expired).not.toHaveBeenCalled();
  });
});

describe("the company family: one renewal per wave, however late a refusal lands", () => {
  async function inNorthwind() {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(accountRecord("g0")));
    const tab = new MemoryStorage();
    const opened = openTab(local, { tab });
    await opened.client.enterCompany(NORTHWIND);
    return { ...opened, local, tab };
  }

  it("two 401s together renew the company family once, and both are retried with the renewed token", async () => {
    const { client, routes, expired } = await inNorthwind();
    const renewal = gate();
    routes.refreshWebSession.mockImplementationOnce(async () => {
      await renewal.promise;
      return accessSession("ts-1", "r1", { tenantId: NORTHWIND });
    });

    const first = client.call("session", refusedOn("t1-access"));
    const second = client.call("session", refusedOn("t1-access"));
    await vi.waitFor(() => expect(routes.refreshWebSession).toHaveBeenCalledTimes(1));
    renewal.open();

    await expect(first).resolves.toBe("r1-access");
    await expect(second).resolves.toBe("r1-access");
    expect(routes.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(routes.refreshWebSession.mock.calls[0][0]).toBe("t1-refresh-0123456789abcdef0123456789");
    expect(expired).not.toHaveBeenCalled();
  });

  it("a 401 delivered after the renewal finished is retried once with the renewed token, with no second refresh", async () => {
    const { client, routes, tab, expired } = await inNorthwind();
    const held = gate();
    const sentByB: Array<string | null> = [];

    const b = client.call("session", heldThenRefused(held, sentByB, (bearer) => bearer === "t1-access"));
    await vi.waitFor(() => expect(sentByB).toEqual(["t1-access"]));
    await expect(client.call("session", refusedOn("t1-access"))).resolves.toBe("r1-access");
    held.open();

    await expect(b).resolves.toBe("r1-access");
    expect(sentByB).toEqual(["t1-access", "r1-access"]);
    expect(routes.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(record(tab, TAB_KEY)).toMatchObject({ tenantSessionId: "ts-1", accessToken: "r1-access" });
    expect(expired).not.toHaveBeenCalled();
  });

  it("a retry refused again is that request's refusal: no second renewal, no loop", async () => {
    const { client, routes, expired } = await inNorthwind();
    const sent: Array<string | null> = [];

    await expect(
      client.call("session", async (bearer) => {
        sent.push(bearer);
        throw denied();
      }),
    ).rejects.toMatchObject({ status: 401 });

    expect(sent).toEqual(["t1-access", "r1-access"]);
    expect(routes.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(client.currentWorkspace()?.tenantSessionId).toBe("ts-1");
    expect(expired).not.toHaveBeenCalled();
  });

  it("after a sign-out, a late 401 from the company renews nothing and reports nothing", async () => {
    const { client, routes, expired } = await inNorthwind();
    const held = gate();
    const sentByB: Array<string | null> = [];

    const b = client.call("session", heldThenRefused(held, sentByB, () => true));
    await vi.waitFor(() => expect(sentByB).toHaveLength(1));
    await client.signOut();
    held.open();

    await expect(b).rejects.toBeInstanceOf(WorkspaceClosedError);
    expect(sentByB).toEqual(["t1-access"]);
    expect(routes.refreshWebSession).not.toHaveBeenCalled();
    expect(expired).not.toHaveBeenCalled();
  });
});

/** Answers that are not a whole account session, for a route that should have answered one. */
const NOT_A_SESSION: ReadonlyArray<{ name: string; body: unknown }> = [
  { name: "an empty object", body: {} },
  { name: "no access token", body: { ...accessSession("account-session", "g1"), accessToken: undefined } },
  { name: "no refresh token", body: { ...accessSession("account-session", "g1"), refreshToken: undefined } },
  { name: "an empty access token", body: { ...accessSession("account-session", "g1"), accessToken: "" } },
  { name: "an empty refresh token", body: { ...accessSession("account-session", "g1"), refreshToken: "" } },
  { name: "no session id", body: { ...accessSession("account-session", "g1"), sessionId: undefined } },
  { name: "no user id", body: { ...accessSession("account-session", "g1"), userId: undefined } },
  { name: "a company session", body: accessSession("ts-9", "g1", { tenantId: NORTHWIND }) },
  { name: "null", body: null },
];

describe("an answer that is not a whole session opens nothing and stores nothing", () => {
  for (const { name, body } of NOT_A_SESSION) {
    it(`sign-in answered with ${name}: rejected as unreadable, nothing stored, and a reload has no session`, async () => {
      const local = new MemoryStorage();
      const { client, routes } = openTab(local);
      routes.startWebSession.mockResolvedValueOnce(body);

      await expect(client.signIn({ email: "anna@example.com", password: "x" })).rejects.toBeInstanceOf(MalformedAnswerError);

      expect(local.keys()).toEqual([]);
      expect(client.hasSession()).toBe(false);
      expect(openTab(local).client.hasSession()).toBe(false);
    });

    it(`Taska Admin's code answered with ${name}: rejected as unreadable, nothing stored under either app's keys`, async () => {
      const local = new MemoryStorage();
      const { client, routes } = openTab(local, { profile: ADMIN_PROFILE });
      routes.verifyAdminMfa.mockResolvedValueOnce(body);

      await expect(client.verifyAdminMfa("8f0e2a4c-1b3d-4e5f-8a7b-9c0d1e2f3a4b", "12345678")).rejects.toBeInstanceOf(MalformedAnswerError);

      expect(local.keys()).toEqual([]);
      expect(openTab(local, { profile: ADMIN_PROFILE }).client.hasSession()).toBe(false);
    });
  }

  for (const { name, body } of [
    ...NOT_A_SESSION,
    { name: "another account's session", body: accessSession("account-session", "g1", { userId: "user-b" }) },
  ]) {
    it(`a rotation answered with ${name} is refused: the account session ends once and no half record is left`, async () => {
      const local = new MemoryStorage();
      local.setItem(WEB_SESSION_KEY, JSON.stringify(accountRecord("g0")));
      const { client, routes, expired } = openTab(local);
      routes.refreshWebSession.mockResolvedValueOnce(body);
      const sent: Array<string | null> = [];

      await expect(
        client.call("session", async (bearer) => {
          sent.push(bearer);
          throw denied();
        }),
      ).rejects.toBeInstanceOf(WorkspaceClosedError);

      expect(sent).toEqual(["g0-access"]);
      expect(expired).toHaveBeenCalledTimes(1);
      expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
      expect(openTab(local).client.hasSession()).toBe(false);
    });
  }

  for (const { name, body } of [
    { name: "no access token", body: { ...accessSession("ts-1", "t1", { tenantId: NORTHWIND }), accessToken: undefined } },
    { name: "an empty refresh token", body: { ...accessSession("ts-1", "t1", { tenantId: NORTHWIND }), refreshToken: "" } },
    { name: "another company's session", body: accessSession("ts-1", "t1", { tenantId: "tenant-globex" }) },
    { name: "an account session", body: accessSession("ts-1", "t1") },
    { name: "another account's session", body: accessSession("ts-1", "t1", { tenantId: NORTHWIND, userId: "user-b" }) },
  ]) {
    it(`choosing a company answered with ${name}: rejected, no company session kept, the account session untouched`, async () => {
      const local = new MemoryStorage();
      local.setItem(WEB_SESSION_KEY, JSON.stringify(accountRecord("g0")));
      const tab = new MemoryStorage();
      const { client, routes, expired } = openTab(local, { tab });
      routes.createTenantSession.mockResolvedValueOnce(body);

      await expect(client.enterCompany(NORTHWIND)).rejects.toThrow();

      expect(tab.getItem(TAB_KEY)).toBeNull();
      expect(client.currentWorkspace()).toBeNull();
      expect(record(local)).toEqual(accountRecord("g0"));
      expect(client.hasSession()).toBe(true);
      expect(expired).not.toHaveBeenCalled();
    });
  }

  it("a company renewal answered without a token is refused: the company is chosen again, never kept half-renewed", async () => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(accountRecord("g0")));
    const tab = new MemoryStorage();
    const { client, routes, expired } = openTab(local, { tab });
    await client.enterCompany(NORTHWIND);
    routes.refreshWebSession.mockResolvedValueOnce({ ...accessSession("ts-1", "r1", { tenantId: NORTHWIND }), accessToken: undefined });
    routes.createTenantSession.mockResolvedValueOnce(accessSession("ts-2", "t2", { tenantId: NORTHWIND }));

    await expect(client.call("session", refusedOn("t1-access"))).rejects.toBeInstanceOf(WorkspaceClosedError);

    expect(record(tab, TAB_KEY)).toMatchObject({ tenantSessionId: "ts-2", accessToken: "t2-access", refreshToken: "t2-refresh-0123456789abcdef0123456789" });
    expect(client.currentWorkspace()?.tenantSessionId).toBe("ts-2");
    expect(expired).not.toHaveBeenCalled();
  });
});

describe("legacy account assurance and sibling rotation (TAS-521)", () => {
  const legacyRecord = () => {
    const { mfaVerified: _mfaVerified, ...legacy } = accountRecord();
    return legacy;
  };

  it.each([true, false])("migrates a stored record without MFA before sending, preserving server proof %s", async (mfaVerified) => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(legacyRecord()));
    const { client, routes, expired } = openTab(local);
    routes.refreshWebSession.mockResolvedValue({ ...accessSession("account-session", "g1"), mfaVerified });
    const sent = vi.fn(async (bearer: string | null) => bearer);
    expect(client.accountMfaVerified()).toBe(false);
    expect(client.currentWorkspace()).toBeNull();

    await expect(client.call("session", sent)).resolves.toBe("g1-access");

    expect(routes.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(record(local)).toEqual({ ...accountRecord("g1"), mfaVerified });
    expect(client.accountMfaVerified()).toBe(mfaVerified);
    expect(client.currentWorkspace()).toBeNull();
    expect(expired).not.toHaveBeenCalled();
  });

  it("a legacy refresh with no assurance field migrates conservatively without granting platform access", async () => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(legacyRecord()));
    const { client, routes, expired } = openTab(local);
    const { mfaVerified: _mfaVerified, ...oldAnswer } = accessSession("account-session", "g1");
    routes.refreshWebSession.mockResolvedValue(oldAnswer);

    await expect(client.call("session", async bearer => bearer)).resolves.toBe("g1-access");

    expect(record(local)).toEqual(accountRecord("g1"));
    expect(client.accountMfaVerified()).toBe(false);
    expect(client.currentWorkspace()).toBeNull();
    expect(expired).not.toHaveBeenCalled();
  });

  it.each([
    ["empty response", {}],
    ["missing token", { ...accessSession("account-session", "g1"), accessToken: "" }],
    ["invalid assurance", { ...accessSession("account-session", "g1"), mfaVerified: "true" }],
  ])("rejects %s during legacy migration before any data request", async (_name, answer) => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(legacyRecord()));
    const { client, routes, expired } = openTab(local);
    routes.refreshWebSession.mockResolvedValue(answer);
    const sent = vi.fn(async () => "must not send");

    await expect(client.call("session", sent)).rejects.toBeInstanceOf(WorkspaceClosedError);

    expect(sent).not.toHaveBeenCalled();
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(client.accountMfaVerified()).toBe(false);
    expect(client.currentWorkspace()).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("a refused legacy refresh expires once without sending or publishing privileges", async () => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(legacyRecord()));
    const { client, routes, expired } = openTab(local);
    routes.refreshWebSession.mockRejectedValue(denied());
    const sent = vi.fn(async () => "must not send");

    await expect(client.call("session", sent)).rejects.toBeInstanceOf(WorkspaceClosedError);

    expect(sent).not.toHaveBeenCalled();
    expect(routes.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
    expect(client.accountMfaVerified()).toBe(false);
    expect(client.currentWorkspace()).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("uses an actual sibling rotation after a delayed 401 without a storage event or another refresh", async () => {
    const local = new MemoryStorage();
    local.setItem(WEB_SESSION_KEY, JSON.stringify(accountRecord()));
    const first = openTab(local);
    const sibling = openTab(local);
    const held = gate();
    const sent: Array<string | null> = [];
    const request = first.client.call("session", heldThenRefused(held, sent, bearer => bearer === "g0-access"));
    await vi.waitFor(() => expect(sent).toEqual(["g0-access"]));

    await expect(sibling.client.call("session", refusedOn("g0-access"))).resolves.toBe("g1-access");
    expect(sibling.routes.refreshWebSession).toHaveBeenCalledTimes(1);
    expect(record(local)).toEqual(accountRecord("g1"));
    held.open();

    await expect(request).resolves.toBe("g1-access");
    expect(sent).toEqual(["g0-access", "g1-access"]);
    expect(first.routes.refreshWebSession).not.toHaveBeenCalled();
    expect(first.expired).not.toHaveBeenCalled();
    expect(sibling.expired).not.toHaveBeenCalled();
    expect(record(local)).toEqual(accountRecord("g1"));
  });
});
