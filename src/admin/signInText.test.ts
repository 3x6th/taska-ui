import { describe, expect, it } from "vitest";
import { ApiError } from "../api/rest/RestTaskaApi";
import { signInRefusal, signInRefusalText } from "./signInText";

describe("Taska Admin's sign-in refusals", () => {
  it("reads a lock's deadline from the refusal, from either implementation", () => {
    const until = "2099-01-01T10:00:00Z";
    const fromRest = new ApiError(`Account is locked until ${until}. Try again later.`, "PERMISSION_DENIED", 403, "req", undefined, { lockedUntil: until });
    const fromMock = Object.assign(new Error(`Account is locked until ${until}. Try again later.`), { code: "PERMISSION_DENIED", details: { lockedUntil: until } });
    for (const error of [fromRest, fromMock]) {
      expect(signInRefusal(error)).toEqual({ kind: "locked", until: new Date(until) });
    }
  });

  it("falls back to the server's words for a PERMISSION_DENIED with no deadline", () => {
    const blocked = new ApiError("User is blocked", "PERMISSION_DENIED", 403);
    expect(signInRefusal(blocked)).toEqual({ kind: "refused", message: "User is blocked" });
  });

  it("states a 429's wait in seconds, then in whole minutes, and a minute when it read none", () => {
    const tooMany = (seconds: string | null) =>
      new ApiError("Too many requests", "RESOURCE_EXHAUSTED", 429, undefined, undefined, seconds === null ? null : { retryAfterSeconds: seconds });
    const text = (seconds: string | null) => {
      const refusal = signInRefusal(tooMany(seconds));
      if (refusal.kind === "locked") throw new Error("not a lock");
      return signInRefusalText(refusal);
    };
    expect(text("1")).toBe("Too many sign-in attempts. Try again in 1 second.");
    expect(text("89")).toBe("Too many sign-in attempts. Try again in 89 seconds.");
    expect(text("90")).toBe("Too many sign-in attempts. Try again in 2 minutes.");
    expect(text(null)).toBe("Too many sign-in attempts. Try again in a minute.");
    expect(text("soon")).toBe("Too many sign-in attempts. Try again in a minute.");
  });

  it("words the code's 429 with the wait it names, and the lock of 403 ACCOUNT_LOCKED (TAS-592, §4.59 R6)", () => {
    const later = (details: Record<string, string> | null) => new ApiError("MFA_RETRY_LATER", "MFA_RETRY_LATER", 429, "req", undefined, details);
    expect(signInRefusal(later({ code: "MFA_RETRY_LATER", retryAfterSeconds: "30" }))).toEqual({
      kind: "code",
      text: "Taska can’t send another sign-in code yet. Try again in 30 seconds.",
    });
    expect(signInRefusal(later(null))).toEqual({
      kind: "code",
      text: "Taska can’t send another sign-in code yet. Wait a few minutes, then sign in again.",
    });
    const until = "2099-01-01T10:00:00Z";
    const locked = new ApiError("Locked", "ACCOUNT_LOCKED", 403, "req", undefined, { code: "ACCOUNT_LOCKED", lockedUntil: until });
    expect(signInRefusal(locked)).toEqual({ kind: "locked", until: new Date(until) });
  });

  it("tells no answer at all apart from a refusal", () => {
    expect(signInRefusal(new TypeError("Failed to fetch"))).toEqual({ kind: "unreachable" });
    expect(signInRefusal(new ApiError("Invalid credentials", "UNAUTHENTICATED", 401))).toEqual({ kind: "refused", message: "Invalid credentials" });
    expect(signInRefusal(new ApiError("", "INTERNAL", 500))).toEqual({ kind: "refused", message: "Sign-in failed." });
  });
});
