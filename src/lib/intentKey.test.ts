import { describe, expect, it } from "vitest";
import { answerLeftOpen, isIndefinite, keyFor, sendIntent, type SentIntent } from "./intentKey";

/*
 * The key of an intent (TAS-502, api-contract-guard §4) — moved with the code
 * from Members' rules in TAS-528 (art-director N2).
 */

const refusal = (status: number | undefined, code: string) =>
  Object.assign(new Error(code), { ...(status === undefined ? {} : { status }), code, requestId: "rid", details: null, reasons: [] });

describe("the key of an intent (§4)", () => {
  it("is reused only for the same intent after an answer that never came", () => {
    const first = keyFor(null, "role:MEMBER:3");
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(keyFor({ signature: "role:MEMBER:3", key: first, open: true }, "role:MEMBER:3")).toBe(first);
    expect(keyFor({ signature: "role:MEMBER:3", key: first, open: false }, "role:MEMBER:3")).not.toBe(first);
    expect(keyFor({ signature: "role:MEMBER:3", key: first, open: true }, "role:MEMBER:4")).not.toBe(first);
  });

  it("an answer that never came is no status, 408, 429 or 5xx — never a refusal", () => {
    expect(isIndefinite(new TypeError("Failed to fetch"))).toBe(true);
    expect(isIndefinite(refusal(503, "DEPENDENCY_UNAVAILABLE"))).toBe(true);
    expect(isIndefinite(refusal(429, "RATE_LIMITED"))).toBe(true);
    expect(isIndefinite(refusal(408, "TIMEOUT"))).toBe(true);
    expect(isIndefinite(refusal(412, "VERSION_CONFLICT"))).toBe(false);
    expect(isIndefinite(refusal(409, "LAST_ADMIN"))).toBe(false);
  });
});

describe("sending one intent under its key (TAS-556, §4.54)", () => {
  it("an answer left open is one that never came or said nothing — a refusal, and a status-less code, close it", () => {
    expect(answerLeftOpen(new TypeError("Failed to fetch"))).toBe(true);
    expect(answerLeftOpen(refusal(503, "UNAVAILABLE"))).toBe(true);
    expect(answerLeftOpen(refusal(409, "ABORTED"))).toBe(false);
    expect(answerLeftOpen(refusal(400, "INVALID_ARGUMENT"))).toBe(false);
    // No status but a code: the mocks' refusals carry none, and are answers all the same.
    expect(answerLeftOpen(refusal(undefined, "ABORTED"))).toBe(false);
  });

  it("keeps the key for the same intent after a lost answer, and starts a new one after a success or a refusal", async () => {
    const sent: { current: SentIntent | null } = { current: null };
    const keys: string[] = [];
    const lost = (key: string) => {
      keys.push(key);
      return Promise.reject(new TypeError("Failed to fetch"));
    };
    await expect(sendIntent(sent, "edit:c-1:4:Hello", lost)).rejects.toBeInstanceOf(TypeError);
    expect(sent.current).toMatchObject({ signature: "edit:c-1:4:Hello", open: true });
    await expect(sendIntent(sent, "edit:c-1:4:Hello", lost)).rejects.toBeInstanceOf(TypeError);
    expect(keys[1]).toBe(keys[0]);
    // Another body is another intent.
    await expect(sendIntent(sent, "edit:c-1:4:Hello!", lost)).rejects.toBeInstanceOf(TypeError);
    expect(keys[2]).not.toBe(keys[0]);
    // A success closes it.
    await expect(sendIntent(sent, "edit:c-1:4:Hello!", async (key) => (keys.push(key), "done"))).resolves.toBe("done");
    expect(keys[3]).toBe(keys[2]);
    expect(sent.current).toBeNull();
    await sendIntent(sent, "edit:c-1:4:Hello!", async (key) => keys.push(key));
    expect(keys[4]).not.toBe(keys[3]);
    // So does a refusal.
    await expect(sendIntent(sent, "delete:c-1:5", (key) => (keys.push(key), Promise.reject(refusal(409, "ABORTED"))))).rejects.toMatchObject({
      code: "ABORTED",
    });
    expect(sent.current).toMatchObject({ open: false });
    await sendIntent(sent, "delete:c-1:5", async (key) => keys.push(key));
    expect(keys[6]).not.toBe(keys[5]);
  });
});
