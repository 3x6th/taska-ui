import { describe, expect, it } from "vitest";
import { MalformedAnswerError, toConfirmationChallenge, toEmailChangeChallenge, wasAnswered } from "./accountCredentials";
import {
  DeletionUnconfirmedError,
  deleteAccountBody,
  deletionChallengeBody,
  deletionVerdict,
  isAccountDeleting,
  isDefiniteDeletionRefusal,
  isPolicyNotConfigured,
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
  reason: "",
  channels: [{ channel: "EMAIL", maskedDestination: "d***@example.com" }],
  ownedTenants: [],
  lastAdminTenants: [],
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
  reason: null,
  channels: [{ channel: "EMAIL", maskedDestination: "d***@example.com" }],
  ownedTenants: [],
  lastAdminTenants: [],
  ...overrides,
});

const refusal = (status: number, code: string) => Object.assign(new Error(code), { status, code, requestId: "rid" });

describe("toDeletionPrerequisites (B7, TAS-559 guard 3.1)", () => {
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
      reason: null,
      channels: [{ channel: "EMAIL", maskedDestination: "d***@example.com" }],
      ownedTenants: [],
      lastAdminTenants: [],
    });
  });

  it("reads the reason, the channels and both named samples: first of each, unreadable entries dropped, unknown values kept", () => {
    const read = toDeletionPrerequisites(
      wire({
        reason: "SOMETHING_NEW",
        channels: [
          { channel: "TELEGRAM", maskedDestination: "Telegram (привязан)" },
          { channel: "EMAIL", maskedDestination: 7 },
          { channel: "EMAIL", maskedDestination: "second" },
          { channel: "" },
          "EMAIL",
          { channel: "PIGEON", maskedDestination: null },
        ],
        ownedTenants: [
          { id: "t-1", name: "", lifecycle: "ACTIVE", resolutions: ["TRANSFER", "DELETE", 3, "TRANSFER", "NEW_WAY"] },
          { id: "t-1", name: "again" },
          { name: "no id" },
          { id: "t-2", name: 5, resolutions: "TRANSFER" },
        ],
        lastAdminTenants: [{ id: "a-1", name: "Acme" }, { id: "a-1", name: "Acme 2" }, { id: 9 }],
      }),
    );
    expect(read).toMatchObject({
      reason: "SOMETHING_NEW",
      channels: [
        { channel: "TELEGRAM", maskedDestination: "Telegram (привязан)" },
        { channel: "EMAIL", maskedDestination: null },
        { channel: "PIGEON", maskedDestination: null },
      ],
      ownedTenants: [
        { id: "t-1", name: "", lifecycle: "ACTIVE", resolutions: ["TRANSFER", "DELETE", "NEW_WAY"] },
        { id: "t-2", name: "", lifecycle: null, resolutions: [] },
      ],
      lastAdminTenants: [{ id: "a-1", name: "Acme" }],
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
      wire({ channels: undefined }),
      wire({ channels: { channel: "EMAIL" } }),
      wire({ ownedTenants: null }),
      wire({ lastAdminTenants: "a" }),
    ]) {
      expect(toDeletionPrerequisites(broken)).toBeNull();
    }
  });
});

describe("deletionVerdict — §4.55 R6's order, first match wins, and never on doubt", () => {
  const owned = { id: "x", name: "X", lifecycle: "ACTIVE", resolutions: ["TRANSFER"] };

  it("already being deleted wins over everything; then not ready, blocked, not allowed; allowed only with both counts zero", () => {
    expect(deletionVerdict(prerequisites({ reason: "ACCOUNT_DELETING", policyReady: false, ownedTenantCount: "2", allowed: false }))).toEqual({
      kind: "deleting",
    });
    expect(deletionVerdict(prerequisites({ policyReady: false, ownedTenantCount: "2", allowed: true }))).toEqual({ kind: "not-ready" });
    expect(deletionVerdict(prerequisites({ ownedTenantCount: "2", ownedTenantIds: ["x"], ownedTenants: [owned], allowed: true }))).toEqual({
      kind: "blocked",
      owned: { count: "2", rows: [owned] },
      lastAdmin: { count: "0", rows: [] },
    });
    expect(deletionVerdict(prerequisites({ lastAdminTenantCount: "1", allowed: false })).kind).toBe("blocked");
    expect(deletionVerdict(prerequisites({ allowed: false }))).toEqual({ kind: "refused" });
    expect(deletionVerdict(prerequisites({ allowed: false, reason: "INVALID_STATE" }))).toEqual({ kind: "refused" });
    expect(deletionVerdict(prerequisites())).toEqual({
      kind: "allowed",
      channels: [{ channel: "EMAIL", maskedDestination: "d***@example.com" }],
    });
  });

  it("zero counts beside a sample the counts deny fail closed to «can't be deleted right now»", () => {
    expect(deletionVerdict(prerequisites({ ownedTenantIds: ["x"] }))).toEqual({ kind: "refused" });
    expect(deletionVerdict(prerequisites({ lastAdminTenantIds: ["x"] }))).toEqual({ kind: "refused" });
    expect(deletionVerdict(prerequisites({ ownedTenants: [owned] }))).toEqual({ kind: "refused" });
    expect(deletionVerdict(prerequisites({ lastAdminTenants: [{ id: "x", name: "X" }] }))).toEqual({ kind: "refused" });
    expect(deletionVerdict(prerequisites({ allowed: false, reason: "LAST_ADMIN" }))).toEqual({ kind: "refused" });
  });

  it("offers EMAIL then TELEGRAM, whatever order they came in, and nothing else; none offered is no channel", () => {
    expect(
      deletionVerdict(
        prerequisites({
          channels: [
            { channel: "PIGEON", maskedDestination: null },
            { channel: "TELEGRAM", maskedDestination: "Telegram (привязан)" },
            { channel: "EMAIL", maskedDestination: "d***@example.com" },
          ],
        }),
      ),
    ).toEqual({
      kind: "allowed",
      channels: [
        { channel: "EMAIL", maskedDestination: "d***@example.com" },
        { channel: "TELEGRAM", maskedDestination: "Telegram (привязан)" },
      ],
    });
    // TAS-564 B10 / §4.57 R13: the read lists only ready channels, so none listed is «not ready» — failing closed.
    expect(deletionVerdict(prerequisites({ channels: [] }))).toEqual({ kind: "not-ready" });
    expect(deletionVerdict(prerequisites({ channels: [{ channel: "PIGEON", maskedDestination: null }] }))).toEqual({ kind: "not-ready" });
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

describe("the email change's challenge (TAS-559 guard 2.2, 2.4)", () => {
  const challenge = (retryAfterSeconds?: unknown) => ({
    challengeId: "c-1",
    purpose: "CHANGE_EMAIL",
    expiresAt: "2026-11-20T10:10:00Z",
    delivery: "EMAIL",
    maskedDestination: "n***@example.com",
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  });

  it("keeps a whole 0–60 wait, and reads anything else — missing, fractional, out of range — as none", () => {
    expect(toEmailChangeChallenge(challenge(42))).toEqual({
      challengeId: "c-1",
      expiresAt: "2026-11-20T10:10:00Z",
      delivery: "EMAIL",
      maskedDestination: "n***@example.com",
      retryAfterSeconds: 42,
      resendsRemaining: null,
    });
    expect(toEmailChangeChallenge(challenge(0))?.retryAfterSeconds).toBe(0);
    expect(toEmailChangeChallenge(challenge(60))?.retryAfterSeconds).toBe(60);
    for (const wait of [undefined, null, "42", 4.5, -1, 61]) {
      expect(toEmailChangeChallenge(challenge(wait))?.retryAfterSeconds, String(wait)).toBeNull();
    }
  });

  it("keeps the resends left as a whole 0–3 (develop 55021b13, DESIGN.md §4.56 S1), and anything else as none", () => {
    for (const left of [0, 1, 2, 3]) {
      expect(toEmailChangeChallenge({ ...challenge(30), resendsRemaining: left })?.resendsRemaining).toBe(left);
    }
    for (const left of [undefined, null, "2", 1.5, -1, 4]) {
      expect(toEmailChangeChallenge({ ...challenge(30), resendsRemaining: left })?.resendsRemaining, String(left)).toBeNull();
    }
  });
});

describe("the bodies (the blueprint's fields, in its order)", () => {
  it("the channel chosen, and `confirmed: true` — never anything else", () => {
    expect(JSON.stringify(deletionChallengeBody("EMAIL"))).toBe('{"channel":"EMAIL"}');
    expect(JSON.stringify(deletionChallengeBody("TELEGRAM"))).toBe('{"channel":"TELEGRAM"}');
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

  it("a 5xx is definite or unknown by the server's details.outcome (develop 55021b13, §4.56 S6); without it, by the code", () => {
    const outcome = (status: number, code: string, value: string) =>
      Object.assign(new Error(code), { status, code, requestId: "rid", details: { code, outcome: value } });
    expect(isDefiniteDeletionRefusal(outcome(503, "DEPENDENCY_UNAVAILABLE", "NOT_APPLIED"))).toBe(true);
    expect(isUnknownAnswer(outcome(503, "DEPENDENCY_UNAVAILABLE", "NOT_APPLIED"))).toBe(false);
    expect(isDefiniteDeletionRefusal(outcome(503, "POLICY_NOT_CONFIGURED", "UNKNOWN"))).toBe(false);
    expect(isUnknownAnswer(outcome(503, "POLICY_NOT_CONFIGURED", "UNKNOWN"))).toBe(true);
    expect(isUnknownAnswer(outcome(504, "INTERNAL", "UNKNOWN"))).toBe(true);
    // An outcome the build does not know is read as if absent.
    expect(isDefiniteDeletionRefusal(outcome(503, "POLICY_NOT_CONFIGURED", "MAYBE"))).toBe(true);
    expect(isUnknownAnswer(outcome(503, "DEPENDENCY_UNAVAILABLE", "MAYBE"))).toBe(true);
  });

  it("names ACCOUNT_DELETING (409) and a definite POLICY_NOT_CONFIGURED (503) by code, then details.code", () => {
    expect(isAccountDeleting(refusal(409, "ACCOUNT_DELETING"))).toBe(true);
    expect(isAccountDeleting(Object.assign(new Error("x"), { status: 409, code: "ABORTED", details: { code: "ACCOUNT_DELETING" } }))).toBe(true);
    expect(isAccountDeleting(refusal(409, "INVALID_STATE"))).toBe(false);
    expect(isAccountDeleting(refusal(400, "ACCOUNT_DELETING"))).toBe(false);
    expect(isPolicyNotConfigured(refusal(503, "POLICY_NOT_CONFIGURED"))).toBe(true);
    expect(
      isPolicyNotConfigured(
        Object.assign(new Error("x"), { status: 503, code: "POLICY_NOT_CONFIGURED", details: { code: "POLICY_NOT_CONFIGURED", outcome: "UNKNOWN" } }),
      ),
    ).toBe(false);
    expect(isPolicyNotConfigured(refusal(503, "DEPENDENCY_UNAVAILABLE"))).toBe(false);
    expect(isPolicyNotConfigured(refusal(409, "POLICY_NOT_CONFIGURED"))).toBe(false);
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
