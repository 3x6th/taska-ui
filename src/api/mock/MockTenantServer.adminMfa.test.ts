import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { apiErrorFacts, refusalCode } from "../errors";
import type { TaskaApi } from "../TaskaApi";
import { WEB_SESSION_KEY, createLocalLockManager } from "../webSession";
import { MockTaskaStore } from "./MockTaskaApi";
import { MOCK_MAILBOX_KEY, MOCK_TENANT_HOOKS_KEY, MockTenantServer, type MockMailboxEntry } from "./MockTenantServer";
import { createCompaniesMockApi } from "./mockCompanies";

/*
 * TAS-510: a GLOBAL_ADMIN's emailed code in the companies mock (develop
 * `13e240d2`, `AdminMfaStore`; api-contract-guard's pre-build review §6). The
 * three public routes are driven both through the session layer, as the app
 * drives them, and straight on the server's transport, where the keys are the
 * test's to choose.
 */

const MARK = { email: "mark@example.com", password: "mock-accepts-anything" };
const KEYS = [
  "0b9a7c1e-4d2f-4a6b-8c3d-1e2f3a4b5c6d",
  "1c8b6d2f-5e3a-4b7c-9d4e-2f3a4b5c6d7e",
  "2d7c5e3a-6f4b-4c8d-ae5f-3a4b5c6d7e8f",
  "3e6d4f4b-7a5c-4d9e-bf6a-4b5c6d7e8f9a",
];

function server(now: () => number = Date.now) {
  const local = new MemoryStorage();
  const accountStore = new MockTaskaStore();
  const tenantServer = new MockTenantServer({ storage: local, accountStore, latencyMs: 0, now });
  return { local, accountStore, tenantServer, transport: tenantServer.transport() };
}

/** A role raised under a live session (TAS-510 guard finding 1): the store's account made a GLOBAL_ADMIN in place. */
function raiseToGlobalAdmin(store: MockTaskaStore, email: string) {
  const users = (store as unknown as { users: { email: string; globalRole?: string | null }[] }).users;
  const user = users.find((item) => item.email === email);
  if (!user) throw new Error(`no ${email} in the seed`);
  user.globalRole = "GLOBAL_ADMIN";
}

const session = (answer: unknown) => answer as { accessToken: string; refreshToken: string };

function app(now?: () => number) {
  const local = new MemoryStorage();
  const api = createCompaniesMockApi({
    local,
    session: new MemoryStorage(),
    locks: createLocalLockManager(),
    events: null,
    latencyMs: 0,
    ownershipWaitMs: 25,
    now,
  });
  return { local, api };
}

const mailbox = (local: MemoryStorage) => JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[];
const codes = (local: MemoryStorage) => mailbox(local).filter((mail) => mail.kind === "ADMIN_LOGIN_CODE");
const lastCode = (local: MemoryStorage) => codes(local).at(-1)?.code ?? "";
const hooks = (local: MemoryStorage, value: Record<string, unknown>) => local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(value));
const refusal = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (caught: unknown) => caught,
  );
  return { status: apiErrorFacts(error).status, code: refusalCode(error) };
};
const wrong = (code: string) => (code === "00000000" ? "11111111" : "00000000");
/** The refusal with its `details` — the reason, the attempts left, the wait (TAS-592, develop `38459ba2`). */
const refusalDetails = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (caught: unknown) => caught,
  );
  return { status: apiErrorFacts(error).status, code: refusalCode(error), details: apiErrorFacts(error).details };
};

async function challenge(api: TaskaApi) {
  const answer = await api.signIn(MARK);
  if (answer.status !== "ADMIN_MFA_REQUIRED") throw new Error("expected a challenge");
  return answer.challenge;
}

describe("a GLOBAL_ADMIN's emailed code in the companies mock (TAS-510)", () => {
  it("answers Mark's password with a challenge, mails the code, and opens no session", async () => {
    const { api, local } = app();
    const answer = await challenge(api);
    expect(answer).toMatchObject({ purpose: "ADMIN_LOGIN", delivery: "EMAIL", maskedDestination: "m•••@example.com", retryAfterSeconds: 60 });
    expect(Date.parse(answer.expiresAt)).toBeGreaterThan(Date.now());
    expect(codes(local)).toEqual([
      expect.objectContaining({ to: "mark@example.com", kind: "ADMIN_LOGIN_CODE", challengeId: answer.challengeId }),
    ]);
    expect(lastCode(local)).toMatch(/^[0-9]{8}$/);
    expect(api.hasSession()).toBe(false);
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
  });

  it("opens the session with the right code, never with the password alone, and the account reads as Mark", async () => {
    const { api, local } = app();
    const { challengeId } = await challenge(api);
    await expect(api.verifyAdminMfa(challengeId, lastCode(local))).resolves.toEqual({ status: "SIGNED_IN", userId: expect.any(String) });
    expect(api.hasSession()).toBe(true);
    await expect(api.getCurrentUser()).resolves.toMatchObject({ email: "mark@example.com", globalRole: "GLOBAL_ADMIN" });
  });

  it("refuses a wrong code with the one 401, spends an attempt, and ends the challenge after five", async () => {
    const { api, local } = app();
    const { challengeId } = await challenge(api);
    const right = lastCode(local);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(refusal(api.verifyAdminMfa(challengeId, wrong(right)))).resolves.toEqual({ status: 401, code: "INVALID_MFA_CHALLENGE" });
    }
    // Out of attempts: the right code is refused the same way.
    await expect(refusal(api.verifyAdminMfa(challengeId, right))).resolves.toEqual({ status: 401, code: "INVALID_MFA_CHALLENGE" });
    expect(api.hasSession()).toBe(false);
    // And a new start is refused while it has not expired — no wait named.
    await expect(refusal(api.signIn(MARK))).resolves.toEqual({ status: 429, code: "MFA_RETRY_LATER" });
  });

  it("refuses an expired challenge's right code — the server's clock decides, ten minutes", async () => {
    let now = Date.parse("2026-12-10T10:00:00Z");
    const { api, local } = app(() => now);
    const { challengeId } = await challenge(api);
    now += 10 * 60_000;
    await expect(refusal(api.verifyAdminMfa(challengeId, lastCode(local)))).resolves.toEqual({ status: 401, code: "INVALID_MFA_CHALLENGE" });
  });

  it("refuses a code that is not eight digits as a 400 before the challenge is looked up, and spends nothing", async () => {
    const { transport } = server();
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    await expect(refusal(transport.verifyAdminMfa(challengeId, "1234567", KEYS[1]))).resolves.toEqual({ status: 400, code: "INVALID_MFA_CODE" });
    await expect(refusal(transport.verifyAdminMfa(challengeId, "", KEYS[2]))).resolves.toMatchObject({ status: 400 });
    await expect(refusal(transport.verifyAdminMfa(challengeId, "123456789", KEYS[3]))).resolves.toMatchObject({ status: 400 });
    await expect(refusal(transport.verifyAdminMfa(challengeId, "12345678", "not-a-uuid"))).resolves.toEqual({
      status: 400,
      code: "VALIDATION_FAILED",
    });
  });

  it("answers the same start key with the same live challenge and no second mail; a new key with it too", async () => {
    const { transport, local } = server();
    const first = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    const again = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    const fresh = (await transport.startWebSession(MARK, KEYS[1])) as { challengeId: string };
    expect(again.challengeId).toBe(first.challengeId);
    expect(fresh.challengeId).toBe(first.challengeId);
    expect(codes(local)).toHaveLength(1);
  });

  it("answers a start key whose challenge has ended with 401, and a new key within the minute with 429", async () => {
    const { transport, local } = server();
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    await transport.verifyAdminMfa(challengeId, lastCode(local), KEYS[1]);
    await expect(refusal(transport.startWebSession(MARK, KEYS[0]))).resolves.toEqual({ status: 401, code: "INVALID_MFA_CHALLENGE" });
    // The verified challenge's code went out under a minute ago.
    await expect(refusal(transport.startWebSession(MARK, KEYS[2]))).resolves.toEqual({ status: 429, code: "MFA_RETRY_LATER" });
  });

  it("answers a refused verify key with the same refusal, spending nothing, and the key that verified with 409 (TAS-592)", async () => {
    const { transport, local } = server();
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    const right = lastCode(local);
    const mismatch = (left: string) => ({
      status: 401,
      code: "INVALID_MFA_CHALLENGE",
      details: { code: "INVALID_MFA_CHALLENGE", reason: "CODE_MISMATCH", attemptsRemaining: left },
    });
    await expect(refusalDetails(transport.verifyAdminMfa(challengeId, wrong(right), KEYS[1]))).resolves.toEqual(mismatch("4"));
    // The same key with the right code: the same refusal, the code unread, no attempt spent.
    await expect(refusalDetails(transport.verifyAdminMfa(challengeId, right, KEYS[1]))).resolves.toEqual(mismatch("4"));
    await expect(transport.verifyAdminMfa(challengeId, right, KEYS[2])).resolves.toMatchObject({ accessToken: expect.any(String) });
    // The key that verified: confirmed, and no tokens a second time.
    await expect(refusalDetails(transport.verifyAdminMfa(challengeId, right, KEYS[2]))).resolves.toEqual({
      status: 409,
      code: "MFA_ALREADY_VERIFIED",
      details: null,
    });
    // Any other key: the code was used.
    await expect(refusalDetails(transport.verifyAdminMfa(challengeId, right, KEYS[3]))).resolves.toMatchObject({
      status: 401,
      details: { reason: "CONSUMED" },
    });
  });

  it("counts the attempts down to ATTEMPTS_EXHAUSTED at the fifth wrong code; the start is then 429 until it expires (TAS-592)", async () => {
    let now = Date.parse("2026-12-10T10:00:00Z");
    const { transport, local } = server(() => now);
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    const right = lastCode(local);
    const left: unknown[] = [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const answer = await refusalDetails(transport.verifyAdminMfa(challengeId, wrong(right), crypto.randomUUID()));
      left.push(answer.details?.attemptsRemaining);
    }
    expect(left).toEqual(["4", "3", "2", "1"]);
    await expect(refusalDetails(transport.verifyAdminMfa(challengeId, wrong(right), crypto.randomUUID()))).resolves.toMatchObject({
      status: 401,
      details: { reason: "ATTEMPTS_EXHAUSTED" },
    });
    await expect(refusalDetails(transport.verifyAdminMfa(challengeId, right, crypto.randomUUID()))).resolves.toMatchObject({
      details: { reason: "ATTEMPTS_EXHAUSTED" },
    });
    now += 30_000;
    // A new start waits out the exhausted challenge — ten minutes from issue, 570 s left.
    await expect(refusalDetails(transport.startWebSession(MARK, KEYS[1]))).resolves.toEqual({
      status: 429,
      code: "MFA_RETRY_LATER",
      details: { code: "MFA_RETRY_LATER", retryAfterSeconds: "570" },
    });
  });

  it("names EXPIRED past the ten minutes, and STALE for an unknown challenge (TAS-592)", async () => {
    let now = Date.parse("2026-12-10T10:00:00Z");
    const { transport, local } = server(() => now);
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    now += 10 * 60_000;
    await expect(refusalDetails(transport.verifyAdminMfa(challengeId, lastCode(local), KEYS[1]))).resolves.toMatchObject({
      status: 401,
      details: { reason: "EXPIRED" },
    });
    await expect(refusalDetails(transport.resendAdminMfa(challengeId, KEYS[2]))).resolves.toMatchObject({ status: 401, details: { reason: "EXPIRED" } });
    const unknown = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
    await expect(refusalDetails(transport.verifyAdminMfa(unknown, "12345678", KEYS[3]))).resolves.toMatchObject({ status: 401, details: { reason: "STALE" } });
  });

  it("resends a new code after the minute, makes the old one wrong, keeps the deadline, and stops at three", async () => {
    let now = Date.parse("2026-12-10T10:00:00Z");
    const { transport, local } = server(() => now);
    const first = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string; expiresAt: string };
    expect(first).toMatchObject({ resendsRemaining: 3, retryAfterSeconds: 60 });
    const old = lastCode(local);
    now += 15_000;
    // TAS-592: the 429 names the seconds left.
    await expect(refusalDetails(transport.resendAdminMfa(first.challengeId, KEYS[1]))).resolves.toEqual({
      status: 429,
      code: "MFA_RETRY_LATER",
      details: { code: "MFA_RETRY_LATER", retryAfterSeconds: "45" },
    });
    now += 45_000;
    const resent = (await transport.resendAdminMfa(first.challengeId, KEYS[1])) as { expiresAt: string; retryAfterSeconds: number };
    expect(resent).toMatchObject({ challengeId: first.challengeId, expiresAt: first.expiresAt, retryAfterSeconds: 60, resendsRemaining: 2 });
    expect(lastCode(local)).not.toBe(old);
    // The same accepted key answers the challenge as it is, with no mail.
    await transport.resendAdminMfa(first.challengeId, KEYS[1]);
    expect(codes(local)).toHaveLength(2);
    await expect(refusal(transport.verifyAdminMfa(first.challengeId, old, KEYS[2]))).resolves.toEqual({ status: 401, code: "INVALID_MFA_CHALLENGE" });
    let last: unknown = null;
    for (const key of [KEYS[2], KEYS[3]]) {
      now += 60_000;
      last = await transport.resendAdminMfa(first.challengeId, key);
    }
    // None left: no wait to count either.
    expect(last).toMatchObject({ resendsRemaining: 0, retryAfterSeconds: 0 });
    now += 60_000;
    await expect(refusalDetails(transport.resendAdminMfa(first.challengeId, "4f5e3a5c-8b6d-4eaf-8a7b-5c6d7e8f9a0b"))).resolves.toEqual({
      status: 429,
      code: "MFA_RETRY_LATER",
      details: { code: "MFA_RETRY_LATER", reason: "RESEND_LIMIT" },
    });
  });

  it("answers an unknown challenge's verify and resend with 401", async () => {
    const { transport } = server();
    const unknown = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
    await expect(refusal(transport.verifyAdminMfa(unknown, "12345678", KEYS[0]))).resolves.toEqual({ status: 401, code: "INVALID_MFA_CHALLENGE" });
    await expect(refusal(transport.resendAdminMfa(unknown, KEYS[1]))).resolves.toEqual({ status: 401, code: "INVALID_MFA_CHALLENGE" });
  });

  it("answers every route with 403 MFA_DESTINATION_UNVERIFIED while the address is unconfirmed (the hook)", async () => {
    const { transport, local } = server();
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    hooks(local, { mfaDestinationUnverified: true });
    const unverified = { status: 403, code: "MFA_DESTINATION_UNVERIFIED" };
    await expect(refusal(transport.startWebSession(MARK, KEYS[1]))).resolves.toEqual(unverified);
    await expect(refusal(transport.verifyAdminMfa(challengeId, lastCode(local), KEYS[2]))).resolves.toEqual(unverified);
    await expect(refusal(transport.resendAdminMfa(challengeId, KEYS[3]))).resolves.toEqual(unverified);
  });

  it("loses a verify's answer after the session opened: the same key again is 409 MFA_ALREADY_VERIFIED (TAS-592)", async () => {
    const { transport, local } = server();
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    hooks(local, { loseAnswer: ["verifyAdminMfa"] });
    await expect(transport.verifyAdminMfa(challengeId, lastCode(local), KEYS[1])).rejects.toBeInstanceOf(TypeError);
    await expect(refusal(transport.verifyAdminMfa(challengeId, lastCode(local), KEYS[1]))).resolves.toEqual({
      status: 409,
      code: "MFA_ALREADY_VERIFIED",
    });
  });

  it("refuses the next verify with a hooked refusal, and spends nothing", async () => {
    const { transport, local } = server();
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    hooks(local, { refuseNext: { verifyAdminMfa: { status: 503, code: "SERVICE_UNAVAILABLE" } } });
    await expect(refusal(transport.verifyAdminMfa(challengeId, lastCode(local), KEYS[1]))).resolves.toMatchObject({ status: 503 });
    await expect(transport.verifyAdminMfa(challengeId, lastCode(local), KEYS[2])).resolves.toMatchObject({ accessToken: expect.any(String) });
  });

  it("gives Anna — no GLOBAL_ADMIN — the session at once, and no code (D243)", async () => {
    const { api, local } = app();
    await expect(api.signIn({ email: "anna@example.com", password: "x" })).resolves.toMatchObject({ status: "SIGNED_IN" });
    expect(codes(local)).toEqual([]);
  });

  it("answers a locked account's password with the gateway's 403 ACCOUNT_LOCKED and its deadline (TAS-592)", async () => {
    const { api } = app();
    const caught = await api.signIn({ email: "omar@example.com", password: "x" }).catch((error: unknown) => error);
    expect(apiErrorFacts(caught)).toMatchObject({ status: 403, details: { code: "ACCOUNT_LOCKED", lockedUntil: expect.any(String) } });
    expect(refusalCode(caught)).toBe("ACCOUNT_LOCKED");
  });

  it("checks the account's address before the key: a spent key of an unconfirmed address is 403, not 401 (guard finding 1)", async () => {
    const { transport, local } = server();
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    const right = lastCode(local);
    await expect(refusal(transport.verifyAdminMfa(challengeId, wrong(right), KEYS[1]))).resolves.toEqual({
      status: 401,
      code: "INVALID_MFA_CHALLENGE",
    });
    hooks(local, { mfaDestinationUnverified: true });
    await expect(refusal(transport.verifyAdminMfa(challengeId, right, KEYS[1]))).resolves.toEqual({
      status: 403,
      code: "MFA_DESTINATION_UNVERIFIED",
    });
  });
});

describe("a GLOBAL_ADMIN's web session without the code (TAS-510, guard finding 1)", () => {
  /** Anna signed in with her password — no code, as she was no administrator — and then raised to one. */
  async function raisedUnderSession() {
    const opened = server();
    const answer = session(await opened.transport.startWebSession({ email: "anna@example.com", password: "x" }, KEYS[0]));
    raiseToGlobalAdmin(opened.accountStore, "anna@example.com");
    return { ...opened, answer };
  }
  const read = (tenantServer: MockTenantServer, bearer: string) =>
    tenantServer.serve(bearer, "account", "getCurrentUser", (store) => Promise.resolve(store.currentUser().email));

  it("refuses an old route with the legacy envelope: 403 PERMISSION_DENIED, details.code MFA_REQUIRED", async () => {
    const { tenantServer, answer } = await raisedUnderSession();
    const error = await read(tenantServer, answer.accessToken).catch((caught: unknown) => caught);
    expect(apiErrorFacts(error)).toMatchObject({ status: 403, code: "PERMISSION_DENIED", details: { code: "MFA_REQUIRED" } });
    expect(refusalCode(error)).toBe("MFA_REQUIRED");
  });

  it("refuses a companies route with its Problem: 403 MFA_REQUIRED", async () => {
    const { transport, answer } = await raisedUnderSession();
    const error = await transport.listTenants(answer.accessToken, {}, new AbortController().signal).catch((caught: unknown) => caught);
    expect(apiErrorFacts(error)).toMatchObject({ status: 403, code: "MFA_REQUIRED", details: { code: "MFA_REQUIRED" } });
  });

  it("does not renew it: 401 TOKEN_REVOKED", async () => {
    const { transport, answer } = await raisedUnderSession();
    await expect(refusal(transport.refreshWebSession(answer.refreshToken, KEYS[1]))).resolves.toEqual({ status: 401, code: "TOKEN_REVOKED" });
  });

  it("leaves a session opened by the code, and everybody else's, alone — unless the hook says every administrator's reads uncoded", async () => {
    const { transport, tenantServer, local } = server();
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    const mark = session(await transport.verifyAdminMfa(challengeId, lastCode(local), KEYS[1]));
    const anna = session(await transport.startWebSession({ email: "anna@example.com", password: "x" }, KEYS[2]));
    await expect(read(tenantServer, mark.accessToken)).resolves.toBe("mark@example.com");
    await expect(read(tenantServer, anna.accessToken)).resolves.toBe("anna@example.com");

    hooks(local, { adminSessionsUncoded: true });
    await expect(read(tenantServer, mark.accessToken).catch((caught: unknown) => refusalCode(caught))).resolves.toBe("MFA_REQUIRED");
    await expect(read(tenantServer, anna.accessToken)).resolves.toBe("anna@example.com");
    await expect(refusal(transport.refreshWebSession(mark.refreshToken, KEYS[3]))).resolves.toEqual({ status: 401, code: "TOKEN_REVOKED" });
  });
});
