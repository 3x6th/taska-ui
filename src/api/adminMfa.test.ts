import { describe, expect, it } from "vitest";
import { adminMfaAttemptsRemaining, adminMfaChallengeReason, isResendLimit, toAdminMfaChallenge } from "./adminMfa";

/* TAS-592 (develop `38459ba2`, DESIGN.md §4.59 R6): the challenge's resends and a refusal's reason, read narrowly. */

const WIRE = {
  challengeId: "8f0e2a4c-1b3d-4e5f-8a7b-9c0d1e2f3a4b",
  purpose: "ADMIN_LOGIN",
  expiresAt: "2026-12-10T10:10:00Z",
  delivery: "EMAIL",
  maskedDestination: "m•••@example.com",
  retryAfterSeconds: 60,
  resendsRemaining: 3,
};

const refusal = (status: number, details: Record<string, string> | null) =>
  Object.assign(new Error("x"), { status, code: "INVALID_MFA_CHALLENGE", requestId: null, details });

describe("toAdminMfaChallenge", () => {
  it("reads resendsRemaining, 0–3, as required", () => {
    expect(toAdminMfaChallenge(WIRE)).toMatchObject({ resendsRemaining: 3 });
    expect(toAdminMfaChallenge({ ...WIRE, resendsRemaining: 0 })).toMatchObject({ resendsRemaining: 0 });
    for (const bad of [undefined, -1, 4, 1.5, "2"]) {
      expect(toAdminMfaChallenge({ ...WIRE, resendsRemaining: bad })).toBeNull();
    }
  });
});

describe("a refused verify's reason", () => {
  it("is one of the five, else null", () => {
    for (const reason of ["CODE_MISMATCH", "ATTEMPTS_EXHAUSTED", "EXPIRED", "CONSUMED", "STALE"]) {
      expect(adminMfaChallengeReason(refusal(401, { reason }))).toBe(reason);
    }
    expect(adminMfaChallengeReason(refusal(401, { reason: "SOMETHING_NEW" }))).toBeNull();
    expect(adminMfaChallengeReason(refusal(401, null))).toBeNull();
  });

  it("counts attempts only for CODE_MISMATCH, a string 1–4", () => {
    expect(adminMfaAttemptsRemaining(refusal(401, { reason: "CODE_MISMATCH", attemptsRemaining: "4" }))).toBe(4);
    expect(adminMfaAttemptsRemaining(refusal(401, { reason: "CODE_MISMATCH", attemptsRemaining: "1" }))).toBe(1);
    for (const bad of ["0", "5", "", "two", " 3"]) {
      expect(adminMfaAttemptsRemaining(refusal(401, { reason: "CODE_MISMATCH", attemptsRemaining: bad }))).toBeNull();
    }
    expect(adminMfaAttemptsRemaining(refusal(401, { reason: "STALE", attemptsRemaining: "3" }))).toBeNull();
  });

  it("names a resend's RESEND_LIMIT only on a 429", () => {
    expect(isResendLimit(refusal(429, { code: "MFA_RETRY_LATER", reason: "RESEND_LIMIT" }))).toBe(true);
    expect(isResendLimit(refusal(429, { code: "MFA_RETRY_LATER", retryAfterSeconds: "30" }))).toBe(false);
    expect(isResendLimit(refusal(503, { reason: "RESEND_LIMIT" }))).toBe(false);
  });
});
