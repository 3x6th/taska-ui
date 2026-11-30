import { describe, expect, it } from "vitest";
import { MalformedAnswerError, toConfirmationChallenge, toEmailChangeChallenge, wasAnswered } from "./accountCredentials";
import {
  DeletionUnconfirmedError,
  deleteAccountBody,
  deletionChallengeBody,
  deletionVerdict,
  isDefiniteDeletionRefusal,
  isUnknownAnswer,
  leavesDeletionUnknown,
  toDeletionPrerequisites,
  type DeletionPrerequisites,
} from "./accountDeletion";
import { WorkspaceClosedError, apiErrorFacts, isWorkspaceClosed } from "./errors";

/*
 * The account deletion's narrowing (TAS-508, api-contract-guard B3, B5, B7):
 * what a 200 must hold to be read at all, the order the screen reads it in
 * (art-director R4), the bodies byte for byte, and the client's own error.
 */

const wire = (overrides: Record<string, unknown> = {}) => ({
  allowed: true,
  ownedTenantIds: [],
  lastAdminTenantIds: [],
  policyReady: true,
  ownedTenantCount: "0",
  lastAdminTenantCount: "0",
  hasMore: false,
  ...overrides,
});

const prerequisites = (overrides: Partial<DeletionPrerequisites> = {}): DeletionPrerequisites => ({
  allowed: true,
  ownedTenantIds: [],
  lastAdminTenantIds: [],
  policyReady: true,
  ownedTenantCount: "0",
  lastAdminTenantCount: "0",
  hasMore: false,
  ...overrides,
});

const refusal = (status: number, code: string) => Object.assign(new Error(code), { status, code, requestId: "rid" });

describe("toDeletionPrerequisites (B7)", () => {
  it("keeps a whole answer, the counts as sent and each sample deduplicated", () => {
    expect(
      toDeletionPrerequisites(
        wire({ allowed: false, ownedTenantIds: ["a", "a", "b", 7, ""], ownedTenantCount: "1000000000000000000", hasMore: "yes" }),
      ),
    ).toEqual({
      allowed: false,
      ownedTenantIds: ["a", "b"],
      lastAdminTenantIds: [],
      policyReady: true,
      ownedTenantCount: "1000000000000000000",
      lastAdminTenantCount: "0",
      hasMore: false,
    });
  });

  it("a 200 that does not narrow is no answer: booleans, lists and the blueprint's decimal", () => {
    for (const broken of [
      null,
      "ok",
      wire({ allowed: "true" }),
      wire({ policyReady: undefined }),
      wire({ ownedTenantIds: "a" }),
      wire({ lastAdminTenantIds: undefined }),
      wire({ ownedTenantCount: 0 }),
      wire({ ownedTenantCount: "01" }),
      wire({ lastAdminTenantCount: "-1" }),
      wire({ lastAdminTenantCount: "12345678901234567890" }),
    ]) {
      expect(toDeletionPrerequisites(broken)).toBeNull();
    }
  });
});

describe("deletionVerdict — R4's order, first match wins, and never on doubt", () => {
  it("not ready wins over everything, then blocked, then not allowed; allowed only with both counts zero", () => {
    expect(deletionVerdict(prerequisites({ policyReady: false, ownedTenantCount: "2", allowed: true }))).toEqual({ kind: "not-ready" });
    expect(deletionVerdict(prerequisites({ ownedTenantCount: "2", ownedTenantIds: ["x"], allowed: true }))).toEqual({
      kind: "blocked",
      owned: { count: "2", ids: ["x"] },
      lastAdmin: { count: "0", ids: [] },
    });
    expect(deletionVerdict(prerequisites({ lastAdminTenantCount: "1", allowed: false })).kind).toBe("blocked");
    expect(deletionVerdict(prerequisites({ allowed: false }))).toEqual({ kind: "refused" });
    expect(deletionVerdict(prerequisites())).toEqual({ kind: "allowed" });
  });

  it("zero counts beside a sample the counts deny fail closed to «can't be deleted right now»", () => {
    expect(deletionVerdict(prerequisites({ ownedTenantIds: ["x"] }))).toEqual({ kind: "refused" });
    expect(deletionVerdict(prerequisites({ lastAdminTenantIds: ["x"] }))).toEqual({ kind: "refused" });
  });
});

describe("the challenge's purpose (B5e, B7)", () => {
  const challenge = (purpose: string) => ({
    challengeId: "c-1",
    purpose,
    expiresAt: "2026-11-20T10:10:00Z",
    delivery: "EMAIL",
    maskedDestination: "d•••@example.com",
  });

  it("a deletion's answer is only a DELETE_ACCOUNT challenge, and an email change's only a CHANGE_EMAIL one", () => {
    expect(toConfirmationChallenge(challenge("DELETE_ACCOUNT"), "DELETE_ACCOUNT")).toEqual({
      challengeId: "c-1",
      expiresAt: "2026-11-20T10:10:00Z",
      delivery: "EMAIL",
      maskedDestination: "d•••@example.com",
    });
    expect(toConfirmationChallenge(challenge("CHANGE_EMAIL"), "DELETE_ACCOUNT")).toBeNull();
    expect(toConfirmationChallenge(challenge("DELETE_TENANT"), "DELETE_ACCOUNT")).toBeNull();
    expect(toEmailChangeChallenge(challenge("DELETE_ACCOUNT"))).toBeNull();
    expect(toConfirmationChallenge({ purpose: "DELETE_ACCOUNT" }, "DELETE_ACCOUNT")).toBeNull();
  });
});

describe("the bodies (the blueprint's fields, in its order)", () => {
  it("Email only, and `confirmed: true` — never anything else", () => {
    expect(JSON.stringify(deletionChallengeBody())).toBe('{"channel":"EMAIL"}');
    expect(JSON.stringify(deleteAccountBody("c-1", "12345678"))).toBe('{"challengeId":"c-1","code":"12345678","confirmed":true}');
  });
});

describe("the refusals", () => {
  it("DeletionUnconfirmedError carries nothing of a server's, is not WorkspaceClosedError, and was not answered", () => {
    const error = new DeletionUnconfirmedError();
    expect(apiErrorFacts(error)).toEqual({ message: null, requestId: null, status: null, code: null, details: null });
    expect(isWorkspaceClosed(error)).toBe(false);
    expect(wasAnswered(error)).toBe(false);
  });

  it("after a lost press only 400, 404, 409, 422 and 503 POLICY_NOT_CONFIGURED are definite (B4)", () => {
    for (const [status, code] of [
      [400, "VALIDATION_FAILED"],
      [404, "RESOURCE_NOT_FOUND"],
      [409, "IDEMPOTENCY_CONFLICT"],
      [409, "INVALID_STATE"],
      [422, "CONFIRMATION_EXPIRED"],
      [503, "POLICY_NOT_CONFIGURED"],
    ] as const) {
      expect(isDefiniteDeletionRefusal(refusal(status, code)), `${status} ${code}`).toBe(true);
    }
    for (const [status, code] of [
      [403, "SCOPE_DENIED"],
      [429, "RATE_LIMITED"],
      [500, "INTERNAL"],
      [503, "DEPENDENCY_UNAVAILABLE"],
    ] as const) {
      expect(isDefiniteDeletionRefusal(refusal(status, code)), `${status} ${code}`).toBe(false);
    }
    expect(isDefiniteDeletionRefusal(new TypeError("Failed to fetch"))).toBe(false);
  });
});

describe("unknown answers (api-contract-guard build NB1)", () => {
  it("no status, 408 and every 5xx but 503 POLICY_NOT_CONFIGURED leave the outcome unknown; the client's own errors never do", () => {
    for (const error of [
      new TypeError("Failed to fetch"),
      refusal(408, "TIMEOUT"),
      refusal(500, "INTERNAL"),
      refusal(502, "BAD_GATEWAY"),
      refusal(503, "DEPENDENCY_UNAVAILABLE"),
      refusal(504, "INTERNAL"),
    ]) {
      expect(isUnknownAnswer(error), String(apiErrorFacts(error).status)).toBe(true);
    }
    for (const error of [
      refusal(503, "POLICY_NOT_CONFIGURED"),
      refusal(400, "VALIDATION_FAILED"),
      refusal(401, "AUTHENTICATION_REQUIRED"),
      refusal(403, "SCOPE_DENIED"),
      refusal(409, "INVALID_STATE"),
      refusal(422, "CONFIRMATION_EXPIRED"),
      refusal(429, "RATE_LIMITED"),
      new MalformedAnswerError(),
      new DeletionUnconfirmedError(),
      new WorkspaceClosedError(),
    ]) {
      expect(isUnknownAnswer(error), error.message || error.name).toBe(false);
    }
  });

  it("after an unknown press, anything not definite keeps the deletion unknown; on a first press only an unknown answer does", () => {
    expect(leavesDeletionUnknown(refusal(403, "SCOPE_DENIED"), false)).toBe(false);
    expect(leavesDeletionUnknown(refusal(403, "SCOPE_DENIED"), true)).toBe(true);
    expect(leavesDeletionUnknown(refusal(429, "RATE_LIMITED"), true)).toBe(true);
    expect(leavesDeletionUnknown(refusal(504, "INTERNAL"), false)).toBe(true);
    expect(leavesDeletionUnknown(refusal(409, "LAST_ADMIN"), true)).toBe(false);
    expect(leavesDeletionUnknown(refusal(503, "POLICY_NOT_CONFIGURED"), true)).toBe(false);
  });
});
