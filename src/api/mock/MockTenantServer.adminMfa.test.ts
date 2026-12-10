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
  const tenantServer = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0, now });
  return { local, transport: tenantServer.transport() };
}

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

  it("answers a verify key already answered with 401 without looking at the code — after a success too", async () => {
    const { transport, local } = server();
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    const right = lastCode(local);
    await expect(refusal(transport.verifyAdminMfa(challengeId, wrong(right), KEYS[1]))).resolves.toEqual({
      status: 401,
      code: "INVALID_MFA_CHALLENGE",
    });
    // The same key with the right code: 401, the code unread.
    await expect(refusal(transport.verifyAdminMfa(challengeId, right, KEYS[1]))).resolves.toEqual({ status: 401, code: "INVALID_MFA_CHALLENGE" });
    await expect(transport.verifyAdminMfa(challengeId, right, KEYS[2])).resolves.toMatchObject({ accessToken: expect.any(String) });
    await expect(refusal(transport.verifyAdminMfa(challengeId, right, KEYS[2]))).resolves.toEqual({ status: 401, code: "INVALID_MFA_CHALLENGE" });
  });

  it("resends a new code after the minute, makes the old one wrong, keeps the deadline, and stops at three", async () => {
    let now = Date.parse("2026-12-10T10:00:00Z");
    const { transport, local } = server(() => now);
    const first = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string; expiresAt: string };
    const old = lastCode(local);
    await expect(refusal(transport.resendAdminMfa(first.challengeId, KEYS[1]))).resolves.toEqual({ status: 429, code: "MFA_RETRY_LATER" });
    now += 60_000;
    const resent = (await transport.resendAdminMfa(first.challengeId, KEYS[1])) as { expiresAt: string; retryAfterSeconds: number };
    expect(resent).toMatchObject({ challengeId: first.challengeId, expiresAt: first.expiresAt, retryAfterSeconds: 60 });
    expect(lastCode(local)).not.toBe(old);
    // The same accepted key answers the challenge as it is, with no mail.
    await transport.resendAdminMfa(first.challengeId, KEYS[1]);
    expect(codes(local)).toHaveLength(2);
    await expect(refusal(transport.verifyAdminMfa(first.challengeId, old, KEYS[2]))).resolves.toEqual({ status: 401, code: "INVALID_MFA_CHALLENGE" });
    for (const key of [KEYS[2], KEYS[3]]) {
      now += 60_000;
      await transport.resendAdminMfa(first.challengeId, key);
    }
    now += 60_000;
    await expect(refusal(transport.resendAdminMfa(first.challengeId, "4f5e3a5c-8b6d-4eaf-8a7b-5c6d7e8f9a0b"))).resolves.toEqual({
      status: 429,
      code: "MFA_RETRY_LATER",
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

  it("loses a verify's answer after the session opened: the same key again is then 401 (ask B4)", async () => {
    const { transport, local } = server();
    const { challengeId } = (await transport.startWebSession(MARK, KEYS[0])) as { challengeId: string };
    hooks(local, { loseAnswer: ["verifyAdminMfa"] });
    await expect(transport.verifyAdminMfa(challengeId, lastCode(local), KEYS[1])).rejects.toBeInstanceOf(TypeError);
    await expect(refusal(transport.verifyAdminMfa(challengeId, lastCode(local), KEYS[1]))).resolves.toEqual({
      status: 401,
      code: "INVALID_MFA_CHALLENGE",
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

  it("answers a locked account's password with the gateway's 403 SCOPE_DENIED and its deadline", async () => {
    const { api } = app();
    const caught = await api.signIn({ email: "omar@example.com", password: "x" }).catch((error: unknown) => error);
    expect(apiErrorFacts(caught)).toMatchObject({ status: 403, details: { lockedUntil: expect.any(String) } });
    expect(refusalCode(caught)).toBe("SCOPE_DENIED");
  });
});
