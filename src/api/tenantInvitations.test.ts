import { describe, expect, it } from "vitest";
import { TenancyUnavailableError, apiErrorFacts, isWorkspaceClosed, refusalCode } from "./errors";
import { MockTaskaApi } from "./mock/MockTaskaApi";
import {
  UnconfirmedInvitationAnswerError,
  UnusableInvitationAnswerError,
  acceptTenantInvitationBody,
  isUnconfirmedInvitationAnswer,
  isUnusableInvitationAnswer,
  toTenantInvitationAcceptance,
  toTenantInvitationPreview,
} from "./tenantInvitations";

/*
 * The company invitation's wire shapes (TAS-503, api-contract-guard Q2, Q6,
 * Q7): `requiresAccount` strict, the acceptance's lists kept or `null`, the
 * body exactly, and the two client-made errors no gateway predicate reads.
 */

describe("the preview", () => {
  it("reads requiresAccount as a strict boolean — anything else is no preview", () => {
    const wire = {
      tenantName: "Northwind",
      invitedEmailMasked: "k***@example.com",
      expiresAt: "2026-11-27T14:32:00Z",
      requiresAccount: true,
      acceptanceOpen: true,
      acceptanceBlockedReasons: [],
    };
    expect(toTenantInvitationPreview(wire)).toEqual(wire);
    expect(toTenantInvitationPreview({ ...wire, requiresAccount: false })?.requiresAccount).toBe(false);
    for (const value of ["true", 1, null, undefined]) {
      expect(toTenantInvitationPreview({ ...wire, requiresAccount: value }), String(value)).toBeNull();
    }
    expect(toTenantInvitationPreview(null)).toBeNull();
    expect(toTenantInvitationPreview([])).toBeNull();
  });

  it("keeps the mask as sent and nulls what is not text", () => {
    expect(toTenantInvitationPreview({ tenantName: "", invitedEmailMasked: 7, requiresAccount: false })).toEqual({
      tenantName: null,
      invitedEmailMasked: null,
      expiresAt: null,
      requiresAccount: false,
      acceptanceOpen: null,
      acceptanceBlockedReasons: [],
    });
    expect(toTenantInvitationPreview({ invitedEmailMasked: "  a•••@x  ", requiresAccount: true })?.invitedEmailMasked).toBe("  a•••@x  ");
  });

  // TAS-564 B3: a boolean as sent; anything else is null — the screen then does what it did before the field.
  it("reads acceptanceOpen as a boolean, else null", () => {
    const wire = { tenantName: "Northwind", invitedEmailMasked: "k***@example.com", expiresAt: "2026-11-27T14:32:00Z", requiresAccount: true };
    expect(toTenantInvitationPreview({ ...wire, acceptanceOpen: false })?.acceptanceOpen).toBe(false);
    for (const value of ["false", 0, null, undefined]) {
      expect(toTenantInvitationPreview({ ...wire, acceptanceOpen: value })?.acceptanceOpen, String(value)).toBeNull();
    }
  });

  // §4.59 R7 (develop `38459ba2`): the reasons as sent, kept open; anything but a list is none.
  it("reads acceptanceBlockedReasons as a list of codes, else empty", () => {
    const wire = { tenantName: "Northwind", invitedEmailMasked: "k***@example.com", expiresAt: "2026-11-27T14:32:00Z", requiresAccount: true };
    expect(
      toTenantInvitationPreview({ ...wire, acceptanceOpen: false, acceptanceBlockedReasons: ["OWNER_PAUSE", "", 7, "SOMETHING_NEW"] })
        ?.acceptanceBlockedReasons,
    ).toEqual(["OWNER_PAUSE", "SOMETHING_NEW"]);
    for (const value of ["OWNER_PAUSE", null, undefined]) {
      expect(toTenantInvitationPreview({ ...wire, acceptanceBlockedReasons: value })?.acceptanceBlockedReasons, String(value)).toEqual([]);
    }
  });
});

describe("the acceptance", () => {
  it("narrows the membership, keeps unknown roles and reasons, leaves out rows without one, and nulls a list that is not a list", () => {
    const answer = toTenantInvitationAcceptance({
      membership: { userId: "u", tenantId: "t", role: "MEMBER", state: "ACTIVE", email: "kai@example.com", version: "1" },
      grantedProjects: [{ projectId: "a", projectName: "Website", role: "VIEWER" }, { projectId: "b", projectName: 7, role: "OWNER" }, { projectId: "c" }, "x"],
      skippedProjects: [{ projectId: "d", reason: "PROJECT_REMOVED" }, { reason: "NEW" }, { projectId: "e" }],
    });
    expect(answer?.membership).toMatchObject({ userId: "u", tenantId: "t", email: "kai@example.com" });
    // TAS-564 B4: the project's name as text, else null.
    expect(answer?.grantedProjects).toEqual([
      { projectId: "a", projectName: "Website", role: "VIEWER" },
      { projectId: "b", projectName: null, role: "OWNER" },
    ]);
    expect(answer?.skippedProjects).toEqual([
      { projectId: "d", reason: "PROJECT_REMOVED" },
      { projectId: null, reason: "NEW" },
    ]);
    expect(toTenantInvitationAcceptance({ membership: null, grantedProjects: {}, skippedProjects: "none" })).toEqual({
      membership: null,
      grantedProjects: null,
      skippedProjects: null,
    });
    expect(toTenantInvitationAcceptance("ok")).toBeNull();
  });
});

describe("the body", () => {
  it("is {token} for an existing identity and the four fields, in the schema's order, for a new one — no nulls", () => {
    expect(JSON.stringify(acceptTenantInvitationBody({ kind: "existing", token: "t".repeat(43) }))).toBe(`{"token":"${"t".repeat(43)}"}`);
    expect(
      JSON.stringify(acceptTenantInvitationBody({ kind: "new", token: "k", displayName: "  Kai \t", password: "  as typed " })),
    ).toBe('{"token":"k","displayName":"Kai","password":"  as typed ","termsAccepted":true}');
  });
});

describe("the two client-made errors", () => {
  it("carry no status, code or words, so no gateway predicate reads them", () => {
    for (const error of [new UnconfirmedInvitationAnswerError(202), new UnusableInvitationAnswerError()]) {
      expect(apiErrorFacts(error)).toEqual({ message: null, requestId: null, status: null, code: null, details: null });
      expect(refusalCode(error)).toBeNull();
      expect(isWorkspaceClosed(error)).toBe(false);
    }
    // The answer's X-Request-Id, when the transport had one (api-contract-guard N1) — still no status, code or words.
    expect(apiErrorFacts(new UnconfirmedInvitationAnswerError(202, "rid-202"))).toEqual({ message: null, requestId: "rid-202", status: null, code: null, details: null });
    expect(apiErrorFacts(new UnusableInvitationAnswerError("rid-200")).requestId).toBe("rid-200");
    expect(isUnconfirmedInvitationAnswer(new UnconfirmedInvitationAnswerError(204))).toBe(true);
    expect(isUnusableInvitationAnswer(new UnconfirmedInvitationAnswerError(204))).toBe(false);
    expect(new UnconfirmedInvitationAnswerError(202).answeredStatus).toBe(202);
  });
});

describe("today's build", () => {
  it("the mock refuses both without touching storage", async () => {
    const api = new MockTaskaApi();
    const before = Object.keys(window.localStorage).sort();
    const session = Object.keys(window.sessionStorage).sort();
    await expect(api.previewTenantInvitation("t".repeat(43))).rejects.toBeInstanceOf(TenancyUnavailableError);
    await expect(api.acceptTenantInvitation({ kind: "existing", token: "t".repeat(43) }, crypto.randomUUID())).rejects.toBeInstanceOf(
      TenancyUnavailableError,
    );
    expect(Object.keys(window.localStorage).sort()).toEqual(before);
    expect(Object.keys(window.sessionStorage).sort()).toEqual(session);
  });
});
