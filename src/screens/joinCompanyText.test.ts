import { describe, expect, it } from "vitest";
import { WorkspaceClosedError } from "../api/errors";
import { MockProblemError } from "../api/mock/MockTenantServer";
import { ApiError } from "../api/rest/RestTaskaApi";
import { UnconfirmedInvitationAnswerError, UnusableInvitationAnswerError } from "../api/tenantInvitations";
import {
  acceptOutcomeOf,
  acceptRefusalText,
  accountReadyFromState,
  accountReadyText,
  closedLead,
  finalRefusalCard,
  grantedLineText,
  joinedRoleText,
  keepsAttempt,
  mismatchText,
  noTokenCard,
  previewRefusalCard,
  previewRefusalKind,
  refusalServerWords,
  refusalShowsRequestId,
  sessionLineText,
  skippedLinesText,
  usablePreview,
} from "./joinCompanyText";

/* DESIGN.md §4.41's words and api-contract-guard Q3's rows (TAS-503), pinned. */

const problem = (status: number, code: string, options: { reasons?: string[]; violations?: { field: string; message: string }[] } = {}) =>
  new MockProblemError(
    status,
    code,
    `${code} title`,
    options.reasons ?? [],
    null,
    (options.violations ?? []).map((item) => ({ ...item, code: "INVALID" })),
  );

describe("the preview's refusals", () => {
  it("maps codes, never sentences, to §4.41's rows", () => {
    expect(previewRefusalKind(problem(401, "AUTHENTICATION_REQUIRED"))).toBe("dead");
    expect(previewRefusalKind(problem(404, "RESOURCE_NOT_FOUND"))).toBe("dead");
    expect(previewRefusalKind(problem(409, "INVALID_STATE"))).toBe("accepted");
    expect(previewRefusalKind(problem(422, "INVITATION_EXPIRED"))).toBe("expired");
    expect(previewRefusalKind(problem(400, "VALIDATION_FAILED"))).toBe("incomplete");
    expect(previewRefusalKind(problem(403, "READ_ONLY"))).toBe("closed");
    expect(previewRefusalKind(problem(403, "CAPABILITY_DISABLED"))).toBe("closed");
    expect(previewRefusalKind(problem(429, "RATE_LIMITED"))).toBe("rate-limited");
    expect(previewRefusalKind(problem(503, "DEPENDENCY_UNAVAILABLE"))).toBe("unconfirmed");
    expect(previewRefusalKind(new TypeError("Failed to fetch"))).toBe("unconfirmed");
    expect(previewRefusalKind(new WorkspaceClosedError())).toBe("unconfirmed");
    expect(previewRefusalKind(new UnconfirmedInvitationAnswerError(202))).toBe("unconfirmed");
    expect(previewRefusalKind(new UnusableInvitationAnswerError())).toBe("unusable");
    // The stand's static-resource 404 is no dead link: the route is not there.
    expect(previewRefusalKind(new ApiError("No static resource api/v1/tenant-invitations/preview", "NOT_FOUND", 404))).toBe("unusable");
    expect(previewRefusalKind(problem(409, "IDEMPOTENCY_CONFLICT"))).toBe("unusable");
  });

  it("words each card, signed in or out; the server's words only where it answered and the code is unknown or a 5xx", () => {
    expect(previewRefusalCard(problem(404, "RESOURCE_NOT_FOUND"), true)).toEqual({
      title: "This invitation link doesn’t work",
      text: "It was revoked, replaced by a newer email, or already accepted. If you already joined, the company is in your list; otherwise ask the person who invited you to invite you again.",
      note: null,
      retry: false,
    });
    expect(previewRefusalCard(problem(409, "INVALID_STATE"), false).text).toBe("If you accepted it, sign in to open the company.");
    const down = previewRefusalCard(problem(503, "DEPENDENCY_UNAVAILABLE"), false);
    expect(down).toMatchObject({ title: "Company invitation", retry: true, note: { text: "This invitation could not be checked.", serverWords: "DEPENDENCY_UNAVAILABLE title" } });
    expect(previewRefusalCard(new TypeError("Failed to fetch"), false).note?.serverWords).toBeNull();
    expect(previewRefusalCard(problem(429, "RATE_LIMITED"), false).note).toMatchObject({ text: "Too many attempts. Try again in a few minutes.", serverWords: null });
    expect(previewRefusalCard(new UnusableInvitationAnswerError(), true)).toMatchObject({ retry: false, note: { text: "This invitation could not be opened." } });
    // The id of an answer that was not one (api-contract-guard N1), with no words.
    expect(previewRefusalCard(new UnusableInvitationAnswerError("rid-200"), true).note).toEqual({
      text: "This invitation could not be opened.",
      serverWords: null,
      requestId: "rid-200",
    });
    expect(previewRefusalCard(new UnconfirmedInvitationAnswerError(202, "rid-202"), true).note).toEqual({
      text: "This invitation could not be checked.",
      serverWords: null,
      requestId: "rid-202",
    });
    expect(noTokenCard(true).text).toBe(
      "A company invitation opens from the link in its email. If you already accepted it, the company is in your list.",
    );
  });

  it("a preview without its company, mask or a readable expiry is not drawn as a working state", () => {
    const whole = { tenantName: "Globex", invitedEmailMasked: "n•••@example.com", expiresAt: "2026-11-27T14:32:00Z", requiresAccount: true };
    expect(usablePreview(whole)).toBe(true);
    expect(usablePreview({ ...whole, tenantName: null })).toBe(false);
    expect(usablePreview({ ...whole, expiresAt: "soon" })).toBe(false);
  });
});

describe("the accept's outcomes", () => {
  it("sorts each refusal into its row, by the branch it was sent on", () => {
    expect(acceptOutcomeOf(problem(404, "RESOURCE_NOT_FOUND"), "existing")).toEqual({ kind: "final", refusal: "dead" });
    expect(acceptOutcomeOf(problem(409, "INVALID_STATE"), "new")).toEqual({ kind: "final", refusal: "accepted" });
    expect(acceptOutcomeOf(problem(422, "INVITATION_EXPIRED"), "new")).toEqual({ kind: "final", refusal: "expired" });
    expect(acceptOutcomeOf(problem(422, "INVITATION_EMAIL_MISMATCH"), "existing")).toEqual({ kind: "mismatch" });
    expect(acceptOutcomeOf(problem(403, "SCOPE_DENIED"), "existing")).toEqual({ kind: "not-allowed" });
    expect(acceptOutcomeOf(problem(403, "READ_ONLY", { reasons: ["OWNER_PAUSE"] }), "new")).toEqual({ kind: "closed", reasons: ["OWNER_PAUSE"] });
    expect(acceptOutcomeOf(problem(401, "AUTHENTICATION_REQUIRED"), "new")).toEqual({ kind: "account-exists" });
    // An existing identity's 401 that reached the screen is one the session layer could not renew: unconfirmed, same key.
    expect(acceptOutcomeOf(problem(401, "AUTHENTICATION_REQUIRED"), "existing")).toEqual({ kind: "unconfirmed" });
    expect(acceptOutcomeOf(new WorkspaceClosedError(), "existing")).toEqual({ kind: "account-changed" });
    expect(acceptOutcomeOf(new WorkspaceClosedError(), "new")).toEqual({ kind: "unconfirmed" });
    expect(acceptOutcomeOf(new TypeError("Failed to fetch"), "new")).toEqual({ kind: "unconfirmed" });
    expect(acceptOutcomeOf(new UnconfirmedInvitationAnswerError(202), "existing")).toEqual({ kind: "unconfirmed" });
    expect(acceptOutcomeOf(problem(503, "DEPENDENCY_UNAVAILABLE"), "existing")).toEqual({ kind: "unconfirmed" });
    expect(acceptOutcomeOf(problem(429, "RATE_LIMITED"), "existing")).toEqual({ kind: "rate-limited", wait: null });
    expect(acceptOutcomeOf(problem(400, "VALIDATION_FAILED", { violations: [{ field: "displayName", message: "x" }] }), "new")).toEqual({ kind: "name" });
    expect(
      acceptOutcomeOf(problem(400, "VALIDATION_FAILED", { violations: [{ field: "password", message: "Password must be 12 to 128 characters." }] }), "new"),
    ).toEqual({ kind: "password", text: "Password must be 12 to 128 characters." });
    expect(acceptOutcomeOf(problem(400, "VALIDATION_FAILED"), "new")).toEqual({ kind: "details" });
    expect(acceptOutcomeOf(problem(409, "IDEMPOTENCY_CONFLICT"), "new")).toEqual({ kind: "refused", unknown: false });
    expect(acceptOutcomeOf(problem(422, "QUOTA_EXCEEDED"), "existing")).toEqual({ kind: "refused", unknown: false });
    expect(acceptOutcomeOf(new ApiError("Teapot", "TEAPOT", 418), "existing")).toEqual({ kind: "refused", unknown: true });
  });

  it("keeps the key only for an answer that was not one", () => {
    expect(keepsAttempt({ kind: "unconfirmed" })).toBe(true);
    expect(keepsAttempt({ kind: "rate-limited", wait: 3 })).toBe(true);
    for (const kind of ["mismatch", "not-allowed", "details", "account-exists", "account-changed"] as const) expect(keepsAttempt({ kind })).toBe(false);
  });

  it("says §4.41's sentences", () => {
    expect(acceptRefusalText({ kind: "unconfirmed" }, "Northwind", "existing")).toBe(
      "Taska couldn’t confirm that you joined Northwind. Try again — it won’t add you twice.",
    );
    expect(acceptRefusalText({ kind: "unconfirmed" }, "Northwind", "new")).toBe(
      "Taska couldn’t confirm your account was created. Try again — it won’t create a second one.",
    );
    expect(acceptRefusalText({ kind: "account-exists" }, "Globex", "new")).toBe(
      "A Taska account for this address already exists, so no new one was created. Sign in with it to join Globex.",
    );
    expect(acceptRefusalText({ kind: "account-changed" }, "Globex", "existing")).toBe(
      "Your account changed in another tab, so this tab can’t confirm you joined Globex.",
    );
    expect(acceptRefusalText({ kind: "rate-limited", wait: 45 }, "Globex", "existing")).toBe("Too many attempts. Try again in 45 seconds.");
    expect(acceptRefusalText({ kind: "refused", unknown: true }, "Globex", "existing")).toBe("You didn’t join Globex.");
    expect(mismatchText("anna@example.com", "Globex")).toBe(
      "You’re signed in as anna@example.com, and this invitation is for another address, so you didn’t join Globex.",
    );
    expect(refusalShowsRequestId({ kind: "name" })).toBe(false);
    expect(refusalShowsRequestId({ kind: "details" })).toBe(true);
    expect(refusalServerWords({ kind: "refused", unknown: false }, problem(409, "IDEMPOTENCY_CONFLICT"))).toBeNull();
    expect(refusalServerWords({ kind: "refused", unknown: true }, new ApiError("Teapot", "TEAPOT", 418))).toBe("Teapot");
    // The unrenewable 401's words are shown, as createTenant's are.
    expect(refusalServerWords({ kind: "unconfirmed" }, new ApiError("Invalid session", "AUTHENTICATION_REQUIRED", 401))).toBe("Invalid session");
  });

  it("a company not taking members: by its reasons, the block before the pause, else the general sentence", () => {
    expect(closedLead(["OWNER_PAUSE", "PLATFORM_BLOCK"], "Hooli")).toBe("Taska has blocked Hooli, so no one can join it right now.");
    expect(closedLead(["OWNER_PAUSE"], "Initech")).toBe("Initech is paused, so no one can join it right now.");
    expect(closedLead(["PAYMENT_DISPUTE"], "Umbrella")).toBe("A payment for Umbrella is disputed, so no one can join it right now.");
    expect(closedLead(["PENDING_FIRST_PAYMENT"], "Stark")).toBe("Stark can’t take new members right now, so you didn’t join.");
    expect(closedLead([], "Stark")).toBe("Stark can’t take new members right now, so you didn’t join.");
  });

  it("a final refusal is the preview's card for that answer, with the company", () => {
    expect(finalRefusalCard("expired", "Northwind", true).text).toBe("You didn’t join Northwind. Ask the person who invited you to invite you again.");
    // Already accepted drops the lead: a 409 also comes back to someone who did join (art-director B1).
    expect(finalRefusalCard("accepted", "Northwind", true)).toMatchObject({
      title: "This invitation was already accepted",
      text: "If you accepted it, or you’re already in Northwind, the company is in your list.",
    });
    expect(finalRefusalCard("accepted", "Northwind", false).text).toBe(
      "If you accepted it, or you’re already in Northwind, sign in to open the company.",
    );
    expect(finalRefusalCard("dead", "Northwind", true).text).toMatch(/^You didn’t join Northwind\. It was revoked/);
    expect(finalRefusalCard("dead", "Northwind", false).title).toBe("This invitation link doesn’t work");
  });
});

describe("the success", () => {
  it("names the role in §4.38's words, or the code", () => {
    expect(joinedRoleText("MEMBER")).toBe("You’re a Member: you work in the projects you’re added to.");
    expect(joinedRoleText("TENANT_ADMIN")).toBe("You’re an Admin: you manage members and invitations, and you’re an admin in every project.");
    expect(joinedRoleText("AUDITOR")).toBe("You joined as AUDITOR.");
    expect(joinedRoleText(null)).toBeNull();
  });

  it("counts the granted projects by role, and draws nothing for a list that did not come", () => {
    const grant = (role: string) => ({ projectId: null, role });
    expect(grantedLineText("MEMBER", [grant("VIEWER")], [])).toBe("You were added to 1 project as a Viewer.");
    expect(grantedLineText("MEMBER", [grant("MEMBER"), grant("MEMBER")], [])).toBe("You were added to 2 projects as a Member.");
    expect(grantedLineText("MEMBER", [grant("ADMIN")], [])).toBe("You were added to 1 project as an Admin.");
    expect(grantedLineText("MEMBER", [grant("VIEWER"), grant("ODD"), grant("MEMBER"), grant("ADMIN"), grant("MEMBER")], [])).toBe(
      "You were added to 5 projects: 1 as Admin, 2 as Member, 1 as Viewer, 1 as ODD.",
    );
    expect(grantedLineText("MEMBER", [grant("ODD"), grant("ODD")], [])).toBe("You were added to 2 projects as ODD.");
    expect(grantedLineText("MEMBER", [], [])).toBe("You’re not in any projects yet. A company admin can add you to them.");
    expect(grantedLineText("MEMBER", [], [{ projectId: null, reason: "PROJECT_REMOVED" }])).toBeNull();
    expect(grantedLineText("MEMBER", null, [])).toBeNull();
    expect(grantedLineText("MEMBER", [], null)).toBeNull();
    expect(grantedLineText("TENANT_ADMIN", [grant("ADMIN")], [])).toBeNull();
  });

  it("lists the skipped ones by reason in §4.41's order, then the last line", () => {
    const skip = (reason: string) => ({ projectId: null, reason });
    expect(skippedLinesText("MEMBER", [], [skip("NEW_REASON"), skip("PROJECT_UNAVAILABLE"), skip("PROJECT_REMOVED"), skip("PROJECT_REMOVED")])).toEqual([
      "2 projects from the invitation no longer exist.",
      "1 project from the invitation isn’t available right now.",
      "1 project from the invitation wasn’t added (NEW_REASON).",
      "You weren’t added to those projects. A company admin can add you later.",
    ]);
    expect(skippedLinesText("MEMBER", [], [skip("SENDER_PERMISSION_LOST")])).toEqual([
      "The person who invited you can no longer add people to 1 project.",
      "You weren’t added to that project. A company admin can add you later.",
    ]);
    expect(skippedLinesText("MEMBER", [], [skip("X"), skip("X")])[0]).toBe("2 projects from the invitation weren’t added (X).");
    expect(skippedLinesText("MEMBER", null, [skip("X")])).toEqual([]);
    // An Admin is an admin in every project: no skipped lines, as no granted line (art-director B3).
    expect(skippedLinesText("TENANT_ADMIN", [], [skip("PROJECT_REMOVED")])).toEqual([]);
    // A role this build does not know keeps both, as a Member does; no role at all too.
    expect(skippedLinesText("AUDITOR", [], [skip("PROJECT_REMOVED")])).toHaveLength(2);
    expect(skippedLinesText(null, [], [skip("PROJECT_REMOVED")])).toHaveLength(2);
    expect(grantedLineText("AUDITOR", [{ projectId: null, role: "VIEWER" }], [])).toBe("You were added to 1 project as a Viewer.");
  });

  it("says where a new account goes next, and reads that back from router state", () => {
    expect(accountReadyText("lena@example.com", "Umbrella")).toBe("Your account is ready. Sign in as lena@example.com to open Umbrella.");
    expect(accountReadyText(null, "Umbrella")).toBe("Your account is ready. Sign in with the invited address to open Umbrella.");
    expect(accountReadyFromState({ company: "Umbrella", email: "" })).toEqual({ company: "Umbrella", email: null });
    expect(accountReadyFromState("x")).toBeNull();
    expect(sessionLineText("new", null)).toBe(
      "You’re signed in on this browser. The new account will be separate — you’ll sign in to it next.",
    );
  });
});
