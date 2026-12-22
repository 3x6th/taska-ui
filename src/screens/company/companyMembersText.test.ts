import { describe, expect, it } from "vitest";
import type { Invitation } from "../../api/tenantMembers";
import {
  demoteQuestion,
  expiredLine,
  inviteHeadText,
  inviteRefusalFollowUp,
  inviteRefusalWords,
  invitationsPhrase,
  leadText,
  leaveQuestion,
  leaveRefusalWords,
  memberRefusalWords,
  pendingLine,
  pendingLineSegments,
  removeQuestion,
  resendWaitSeconds,
  resentStatus,
  revokedExpiredStatus,
  revokedStatus,
  roleWord,
  seatLineText,
  suspendQuestion,
} from "./companyMembersText";

/*
 * Every sentence of Company › Members (DESIGN.md §4.38, TAS-502) — the seat
 * line from the server's numbers, the strips' true sentences with the
 * invitations phrase, and the refusal table by Problem.code.
 */

const refusal = (status: number | null, code: string, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error("server words"), { ...(status === null ? {} : { status }), code, requestId: "rid", details: null, reasons: [], ...extra });

const invitation = (overrides: Partial<Invitation> = {}): Invitation => ({
  id: "i",
  tenantId: "t",
  email: "kai@example.com",
  role: "MEMBER",
  state: "PENDING",
  issuedAt: "2026-11-05T10:30:00Z",
  lastSentAt: null,
  resendAvailableAt: null,
  expiresAt: "2026-11-12T10:30:00Z",
  createdBy: "anna",
  projectGrants: [],
  version: "1",
  ...overrides,
});

const NOW = new Date("2026-11-05T10:00:00Z");

describe("the lead and the role words", () => {
  it("names the company, else «this company»; Owner, Admin, Member, or the role as it came", () => {
    expect(leadText("Northwind", true)).toBe("Everyone in Northwind, and the people invited to join.");
    expect(leadText(null, false)).toBe("Everyone in this company. Only its admins can invite people or change members.");
    expect([roleWord("TENANT_ADMIN", true), roleWord("TENANT_ADMIN"), roleWord("MEMBER"), roleWord("AUDITOR"), roleWord(null)]).toEqual([
      "Owner",
      "Admin",
      "Member",
      "AUDITOR",
      "Unknown role",
    ]);
  });
});

describe("the seat line (B4): the server's numbers, as they are", () => {
  it("in use, full, over the limit, unlimited — with the held tail", () => {
    expect(seatLineText({ used: 3n, reserved: 0n, limit: 5n })).toEqual({ text: "3 of 5 seats in use", full: false });
    expect(seatLineText({ used: 3n, reserved: 1n, limit: 5n })).toEqual({ text: "4 of 5 seats in use · 1 held by an invitation", full: false });
    expect(seatLineText({ used: 4n, reserved: 1n, limit: 5n })).toEqual({ text: "All 5 seats are in use · 1 held by an invitation", full: true });
    expect(seatLineText({ used: 6n, reserved: 2n, limit: 5n })).toEqual({ text: "8 of 5 seats in use · 2 held by invitations", full: true });
    expect(seatLineText({ used: 12n, reserved: 3n, limit: null })).toEqual({ text: "15 seats in use · no limit · 3 held by invitations", full: false });
    expect(seatLineText({ used: 1n, reserved: 0n, limit: null }).text).toBe("1 seat in use · no limit");
  });

  it("the invite modal's head says the free seats only when they were read", () => {
    expect(inviteHeadText("Northwind", { used: 3n, reserved: 1n, limit: 5n })).toBe(
      "The invitation holds one of Northwind’s seats until it’s accepted, revoked or expires. 1 of 5 are free.",
    );
    expect(inviteHeadText(null, null)).toBe("The invitation holds one of this company’s seats until it’s accepted, revoked or expires.");
    expect(inviteHeadText("Acme", { used: 9n, reserved: 0n, limit: null })).not.toMatch(/free/);
  });
});

describe("the rows' second lines", () => {
  it("pending: who invited, the expiry as sent, the projects; once the clock passed it, «Expired · releasing its seat»", () => {
    expect(pendingLine(invitation({ projectGrants: [{ projectId: "p", role: "MEMBER" }] }), "you", false, NOW)).toMatch(
      /^Invited by you · Expires Nov 12, \d\d:30 · 1 project$/,
    );
    expect(pendingLine(invitation(), null, false, NOW)).toMatch(/^Expires Nov 12, \d\d:30$/);
    expect(pendingLine(invitation({ projectGrants: [{ projectId: "p", role: "MEMBER" }, { projectId: "q", role: "VIEWER" }] }), "Priya Nair", false, NOW)).toMatch(/ · 2 projects$/);
    expect(pendingLine(invitation(), "you", true, NOW)).toBe("Expired · releasing its seat");
  });

  // §4.57 R1: «Last sent» only when `lastSentAt` parses; each date-time its own segment, for a `<time>` that never wraps.
  it("pending: «Last sent» between who invited and the expiry, only when the server sent a date-time", () => {
    const sent = invitation({ lastSentAt: "2026-11-05T09:15:00Z", projectGrants: [{ projectId: "p", role: "MEMBER" }, { projectId: "q", role: "VIEWER" }] });
    expect(pendingLine(sent, "you", false, NOW)).toMatch(/^Invited by you · Last sent Nov 5, \d\d:15 · Expires Nov 12, \d\d:30 · 2 projects$/);
    const segments = pendingLineSegments(sent, "you", false, NOW);
    expect(segments.map((segment) => [segment.text, segment.time?.dateTime ?? null])).toEqual([
      ["Invited by you", null],
      ["Last sent ", "2026-11-05T09:15:00Z"],
      ["Expires ", "2026-11-12T10:30:00Z"],
      ["2 projects", null],
    ]);
    // Absent or not a date-time: left out — never «Not sent» or «queued».
    expect(pendingLine(invitation({ lastSentAt: null }), "you", false, NOW)).toMatch(/^Invited by you · Expires Nov 12, \d\d:30$/);
    expect(pendingLine(invitation({ lastSentAt: "soon" }), "you", false, NOW)).not.toMatch(/Last sent|Not sent|queued/);
    // Another year adds the year (§4.37).
    expect(pendingLine(invitation({ lastSentAt: "2025-12-30T09:15:00Z" }), null, false, NOW)).toMatch(/^Last sent Dec 30, 2025, \d\d:15 · /);
    // Past the expiry: unchanged, no Last sent.
    expect(pendingLine(sent, "you", true, NOW)).toBe("Expired · releasing its seat");
  });

  it("expired: the day, and who invited", () => {
    expect(expiredLine(invitation({ state: "EXPIRED", expiresAt: "2026-11-03T10:00:00Z" }), "you", NOW)).toBe("Expired Nov 3 · invited by you");
    expect(expiredLine(invitation({ state: "EXPIRED", expiresAt: "2025-11-03T10:00:00Z" }), null, NOW)).toBe("Expired Nov 3, 2025");
  });

  it("an invitation a deleted account sent: «a deleted user» inside the sentence (TAS-529, art-director §1)", () => {
    expect(pendingLine(invitation(), "a deleted user", false, NOW)).toMatch(/^Invited by a deleted user · Expires Nov 12, \d\d:30$/);
    expect(expiredLine(invitation({ state: "EXPIRED", expiresAt: "2026-11-03T10:00:00Z" }), "a deleted user", NOW)).toBe(
      "Expired Nov 3 · invited by a deleted user",
    );
  });
});

describe("the strips ask with only true sentences (art-director B6)", () => {
  it("the invitations phrase is counted, said only when there are some, and about oneself in the first person", () => {
    expect(invitationsPhrase(0, false)).toBe("");
    expect(invitationsPhrase(1, false)).toBe(" The invitation they sent is revoked.");
    expect(invitationsPhrase(3, true)).toBe(" The 3 invitations you sent are revoked.");
  });

  it("demote, suspend, remove and leave", () => {
    expect(demoteQuestion("Priya Nair", false, 1)).toEqual({
      sentence: "Priya Nair will be a Member and keep only the projects they were added to. The invitation they sent is revoked.",
      answer: "Make Member",
    });
    expect(demoteQuestion("Anna", true, 0)).toEqual({
      sentence:
        "You’ll be a Member and keep only the projects you were added to. You won’t be able to manage members or make yourself an admin again.",
      answer: "Make me a Member",
    });
    expect(suspendQuestion("Tom Becker", "Northwind", 0)).toBe(
      "Tom Becker loses access to Northwind at once but keeps their seat. If you reactivate them later, they come back as a Member, without their projects.",
    );
    expect(removeQuestion("Tom Becker", "Northwind", false, 2)).toBe(
      "Tom Becker is removed from Northwind and loses access at once. Their seat is freed. The 2 invitations they sent are revoked.",
    );
    expect(removeQuestion("Omar Haddad", "Northwind", true, 0)).toBe("Omar Haddad is removed from Northwind. Their seat is freed.");
    expect(leaveQuestion("Globex", 0)).toBe("You’ll lose access to Globex and its projects at once. Only an admin can invite you back.");
  });
});

describe("the refusal table, by Problem.code (§4.38 «Отказы»)", () => {
  const who = { name: "Priya Nair", self: false, email: "kai@example.com", company: "Umbrella" };

  it("LAST_ADMIN and OWNER_MEMBERSHIP_PROTECTED per action, without the server's words", () => {
    expect(memberRefusalWords("role", refusal(409, "LAST_ADMIN"), who)).toEqual({
      text: "Priya Nair is the only active admin, so their role did not change.",
      words: null,
    });
    expect(memberRefusalWords("role", refusal(409, "LAST_ADMIN"), { ...who, self: true }).text).toBe(
      "You are the only active admin, so your role did not change.",
    );
    expect(memberRefusalWords("suspend", refusal(409, "LAST_ADMIN"), who).text).toBe("Priya Nair is the only active admin, so they were not suspended.");
    expect(memberRefusalWords("remove", refusal(409, "OWNER_MEMBERSHIP_PROTECTED"), who).text).toBe(
      "Priya Nair owns Umbrella, so they were not removed.",
    );
  });

  it("versions, gone, restrictions, scope — members and invitations each in their words", () => {
    expect(memberRefusalWords("role", refusal(412, "VERSION_CONFLICT"), who).text).toBe(
      "Priya Nair was changed elsewhere, so nothing changed. The list now shows the latest.",
    );
    expect(memberRefusalWords("revoke", refusal(412, "VERSION_CONFLICT"), who).text).toBe(
      "This invitation changed elsewhere, so nothing changed. The list now shows the latest.",
    );
    expect(memberRefusalWords("remove", refusal(404, "RESOURCE_NOT_FOUND"), who).text).toBe("Priya Nair is no longer in Umbrella.");
    expect(memberRefusalWords("resend", refusal(404, "RESOURCE_NOT_FOUND"), who).text).toBe("This invitation no longer exists.");
    // §4.59 R7: a Resend's 422 says what to do.
    expect(memberRefusalWords("resend", refusal(422, "INVITATION_EXPIRED", { reasons: ["INVITATION_EXPIRED"] }), who).text).toBe(
      "This invitation has expired, so nothing was sent. Invite them again.",
    );
    // §4.59 R7: INVITATION_ADMIN_REQUIRED and the INVITATIONS flag, on Resend and Revoke; restrictions by §4.35's clause.
    for (const action of ["resend", "revoke"] as const) {
      expect(memberRefusalWords(action, refusal(403, "SCOPE_DENIED", { reasons: ["INVITATION_ADMIN_REQUIRED"] }), who).text).toBe(
        "Only company admins can manage invitations.",
      );
      expect(memberRefusalWords(action, refusal(403, "READ_ONLY", { reasons: ["OWNER_PAUSE", "PAYMENT_DISPUTE"] }), who).text).toBe(
        "Umbrella is paused, so invitations can’t be changed.",
      );
    }
    expect(memberRefusalWords("resend", refusal(403, "CAPABILITY_DISABLED", { reasons: ["INVITATIONS"] }), who).text).toBe(
      "Invitations are turned off for this company.",
    );
    expect(memberRefusalWords("resend", refusal(403, "SCOPE_DENIED"), who).text).toBe("Only company admins can change invitations.");
    expect(memberRefusalWords("suspend", refusal(403, "READ_ONLY"), who).text).toBe("Members can’t be changed right now.");
    // TAS-512: a known reason in the refusal names itself — the clause of §4.35.
    expect(memberRefusalWords("role", refusal(403, "READ_ONLY", { reasons: ["OVER_QUOTA"] }), who).text).toMatch(/ is over its plan’s limits, so members can’t be changed\.$/);
    expect(memberRefusalWords("revoke", refusal(403, "READ_ONLY", { reasons: ["PLATFORM_BLOCK"] }), who).text).toMatch(/^Ladzu has blocked .*, so invitations can’t be changed\.$/);
    expect(memberRefusalWords("revoke", refusal(403, "CAPABILITY_DISABLED"), who).text).toBe("Invitations can’t be changed right now.");
    expect(memberRefusalWords("role", refusal(403, "SCOPE_DENIED"), who).text).toBe("Only company admins can change members.");
    expect(memberRefusalWords("resend", refusal(429, "RATE_LIMITED", { retryAfterSeconds: 30 }), who).text).toBe(
      "An email to kai@example.com was queued moments ago. Try again in 30 seconds.",
    );
  });

  // §4.57 R3, R4: resend's and revoke's refusals by their reasons (develop `13e240d2`).
  it("resend and revoke: revoked, accepted, not configured — by reason; the rest unchanged", () => {
    expect(memberRefusalWords("resend", refusal(404, "RESOURCE_NOT_FOUND", { reasons: ["INVITATION_REVOKED"] }), who)).toEqual({
      text: "The invitation to kai@example.com was revoked, so nothing was sent.",
      words: null,
    });
    expect(memberRefusalWords("resend", refusal(404, "RESOURCE_NOT_FOUND", { reasons: ["SOMETHING_NEW"] }), who).text).toBe(
      "This invitation no longer exists.",
    );
    expect(memberRefusalWords("resend", refusal(409, "INVALID_STATE", { reasons: ["INVITATION_ACCEPTED"] }), who)).toEqual({
      text: "kai@example.com has already accepted this invitation, so nothing was sent.",
      words: null,
    });
    expect(memberRefusalWords("revoke", refusal(409, "INVALID_STATE", { reasons: ["INVITATION_ACCEPTED"] }), who)).toEqual({
      text: "kai@example.com has already accepted this invitation, so it was not revoked.",
      words: null,
    });
    expect(memberRefusalWords("resend", refusal(409, "INVALID_STATE"), who).text).toBe("The invitation email to kai@example.com was not sent again.");
    expect(memberRefusalWords("revoke", refusal(409, "INVALID_STATE", { reasons: ["SOMETHING_NEW"] }), who).text).toBe(
      "The invitation to kai@example.com was not revoked.",
    );
    // Resend under any restriction (develop `13e240d2`, TAS-564 P1): 403 READ_ONLY [TENANT_RESTRICTED] names no known
    // restriction — the general sentence, never a pause's.
    expect(memberRefusalWords("resend", refusal(403, "READ_ONLY", { reasons: ["TENANT_RESTRICTED"] }), who)).toEqual({
      text: "Invitations can’t be changed right now.",
      words: null,
    });
    // 409 [TENANT_INACTIVE]: the create's sentence (§4.57 R2), said of the email — no server words, the request id as
    // for any 409; with no company name, «This company». Revoke's 409 with that reason stays «any other 409».
    expect(memberRefusalWords("resend", refusal(409, "INVALID_STATE", { reasons: ["TENANT_INACTIVE"] }), who)).toEqual({
      text: "Umbrella can’t take new members right now, so the invitation email to kai@example.com was not sent again.",
      words: null,
    });
    expect(memberRefusalWords("resend", refusal(409, "INVALID_STATE", { reasons: ["TENANT_INACTIVE"] }), { ...who, company: null }).text).toBe(
      "This company can’t take new members right now, so the invitation email to kai@example.com was not sent again.",
    );
    expect(memberRefusalWords("revoke", refusal(409, "INVALID_STATE", { reasons: ["TENANT_INACTIVE"] }), who).text).toBe(
      "The invitation to kai@example.com was not revoked.",
    );
    // 503 POLICY_NOT_CONFIGURED: definite, never «couldn’t confirm», no server words.
    expect(memberRefusalWords("resend", refusal(503, "POLICY_NOT_CONFIGURED"), who)).toEqual({
      text: "Invitations can’t be changed right now.",
      words: null,
    });
    // 428 is «anything else»: the action's sentence and the server's words.
    expect(memberRefusalWords("revoke", refusal(428, "PRECONDITION_REQUIRED"), who)).toEqual({
      text: "The invitation to kai@example.com was not revoked.",
      words: "server words",
    });
    expect(revokedStatus("kai@example.com")).toBe("The invitation to kai@example.com was revoked. Its seat is free.");
    expect(revokedExpiredStatus("kai@example.com")).toBe("The invitation to kai@example.com had already expired. Its seat is free.");
  });

  it("a 429's wait: Retry-After, else details.retryAfterSeconds, else none", () => {
    expect(resendWaitSeconds(refusal(429, "RATE_LIMITED", { retryAfterSeconds: 30, details: { retryAfterSeconds: "45" } }))).toBe(30);
    expect(resendWaitSeconds(refusal(429, "RATE_LIMITED", { details: { retryAfterSeconds: "45" } }))).toBe(45);
    expect(resendWaitSeconds(refusal(429, "RATE_LIMITED", { details: { retryAfterSeconds: "0" } }))).toBeNull();
    expect(resendWaitSeconds(refusal(429, "RATE_LIMITED", { details: { retryAfterSeconds: "soon" } }))).toBeNull();
    expect(resendWaitSeconds(refusal(429, "RATE_LIMITED"))).toBeNull();
    expect(memberRefusalWords("resend", refusal(429, "RATE_LIMITED", { details: { retryAfterSeconds: "45" } }), who).text).toBe(
      "An email to kai@example.com was queued moments ago. Try again in 45 seconds.",
    );
  });

  it("the server's words only for a code outside the table and an answer that never came", () => {
    // INVALID_STATE never prints the server's words (§4.33: they may say «tenant»; art-director N-c).
    expect(memberRefusalWords("suspend", refusal(409, "INVALID_STATE"), who)).toEqual({ text: "Priya Nair was not suspended.", words: null });
    expect(memberRefusalWords("reactivate", refusal(409, "SOMETHING_NEW"), who)).toEqual({ text: "Priya Nair was not reactivated.", words: "server words" });
    expect(memberRefusalWords("role", refusal(503, "DEPENDENCY_UNAVAILABLE"), who)).toEqual({
      text: "Ladzu couldn’t confirm the change. The list shows what Ladzu has now.",
      words: "server words",
    });
    expect(memberRefusalWords("revoke", new TypeError("Failed to fetch"), who).text).toBe(
      "Ladzu couldn’t confirm the change. The list shows what Ladzu has now.",
    );
    expect(memberRefusalWords("resend", refusal(400, "SOMETHING_NEW"), who).text).toBe("The invitation email to kai@example.com was not sent again.");
  });

  it("the invite modal and leaving", () => {
    expect(inviteRefusalWords(refusal(422, "QUOTA_EXCEEDED")).text).toBe(
      "All seats are in use, so this invitation was not created. Remove a member or revoke an invitation to free a seat.",
    );
    expect(inviteRefusalWords(refusal(400, "VALIDATION_FAILED")).text).toBe("Ladzu didn’t accept this email or one of the chosen projects.");
    expect(inviteRefusalWords(refusal(429, "RATE_LIMITED", { retryAfterSeconds: 120 })).text).toBe(
      "Too many invitations were sent just now. Try again in 2 minutes.",
    );
    expect(inviteRefusalWords(refusal(403, "READ_ONLY")).text).toBe("Invitations can’t be sent right now.");
    // TAS-512: the reason's clause; the seat limit quoted only from the snapshot read.
    const sent = { email: "lin@example.com", company: "Northwind" };
    expect(inviteRefusalWords(refusal(403, "READ_ONLY", { reasons: ["PAYMENT_DISPUTE"] }), sent).text).toBe(
      "A payment for Northwind is disputed, so invitations can’t be sent.",
    );
    expect(inviteRefusalWords(refusal(422, "QUOTA_EXCEEDED"), { ...sent, seats: { used: 4n, reserved: 1n, limit: 5n } }).text).toBe(
      "All 5 seats are in use, so this invitation was not created. Remove a member or revoke an invitation to free a seat.",
    );
    expect(inviteRefusalWords(refusal(422, "QUOTA_EXCEEDED"), { ...sent, seats: null }).text).toMatch(/^All seats are in use, so/);
    expect(inviteRefusalWords(refusal(502, "DEPENDENCY_UNAVAILABLE"))).toEqual({
      text: "Ladzu couldn’t confirm the invitation was created. Try again — it won’t create a second one.",
      words: "server words",
    });
    expect(inviteRefusalWords(refusal(409, "INVALID_STATE"))).toEqual({ text: "This invitation was not created.", words: null });
    // TAS-564 B2: an INVALID_STATE is worded by its own reasons, an open set — never by the lists the page read.
    const known = { email: "sofia@example.com", company: "Northwind" };
    expect(inviteRefusalWords(refusal(409, "INVALID_STATE", { reasons: ["MEMBER_ALREADY_EXISTS"] }), known)).toEqual({
      text: "sofia@example.com is already a member of Northwind, so no invitation was created.",
      words: null,
    });
    expect(inviteRefusalWords(refusal(409, "INVALID_STATE", { reasons: ["INVITATION_ALREADY_PENDING"] }), { ...known, email: "kai@example.com" }).text).toBe(
      "kai@example.com already has a pending invitation to Northwind, so no new one was created.",
    );
    expect(inviteRefusalWords(refusal(409, "INVALID_STATE", { reasons: ["TENANT_INACTIVE"] }), known).text).toBe(
      "Northwind can’t take new members right now, so no invitation was created.",
    );
    expect(inviteRefusalWords(refusal(409, "INVALID_STATE", { reasons: ["TENANT_INACTIVE"] }), { ...known, company: null }).text).toBe(
      "This company can’t take new members right now, so no invitation was created.",
    );
    expect(inviteRefusalWords(refusal(409, "INVALID_STATE", { reasons: ["SOMETHING_NEW"] }), known)).toEqual({
      text: "This invitation was not created.",
      words: null,
    });
    expect(inviteRefusalWords(refusal(409, "INVALID_STATE"), known).text).toBe("This invitation was not created.");
    // 403 READ_ONLY [TENANT_RESTRICTED]: no known restriction to name.
    expect(inviteRefusalWords(refusal(403, "READ_ONLY", { reasons: ["TENANT_RESTRICTED"] }), known)).toEqual({
      text: "Invitations can’t be sent right now.",
      words: null,
    });
    // 503 POLICY_NOT_CONFIGURED: the invitations are not configured — definite, not «couldn’t confirm».
    expect(inviteRefusalWords(refusal(503, "POLICY_NOT_CONFIGURED"), known)).toEqual({ text: "Invitations can’t be sent right now.", words: null });
    // §4.59 R7: the address by its field — the service's `email` FORMAT, with INVITATION_INPUT among the reasons.
    expect(
      inviteRefusalWords(
        refusal(400, "VALIDATION_FAILED", { reasons: ["INVITATION_INPUT"], violations: [{ field: "email", code: "FORMAT", message: "Invalid format" }] }),
        known,
      ),
    ).toEqual({ text: "Ladzu didn’t accept this email address.", words: null });
    // INVITATION_INPUT with no field, and a project granted twice: the general sentence (the inference is gone).
    for (const reason of ["INVITATION_INPUT", "INVITATION_PROJECT_DUPLICATE"]) {
      expect(inviteRefusalWords(refusal(400, "VALIDATION_FAILED", { reasons: [reason] }), known), reason).toEqual({
        text: "Ladzu didn’t accept this email or one of the chosen projects.",
        words: null,
      });
    }
    // §4.59 R7: 403s by reason — the admin's, the flag's, and the restrictions' (§4.35).
    expect(inviteRefusalWords(refusal(403, "SCOPE_DENIED", { reasons: ["INVITATION_ADMIN_REQUIRED"] }), known).text).toBe(
      "Only company admins can manage invitations.",
    );
    expect(inviteRefusalWords(refusal(403, "CAPABILITY_DISABLED", { reasons: ["INVITATIONS"] }), known).text).toBe(
      "Invitations are turned off for this company.",
    );
    for (const [reason, text] of [
      ["PLATFORM_BLOCK", "Ladzu has blocked Northwind, so invitations can’t be sent."],
      ["OWNER_PAUSE", "Northwind is paused, so invitations can’t be sent."],
      ["PAYMENT_DISPUTE", "A payment for Northwind is disputed, so invitations can’t be sent."],
      ["PAYMENT_EXPIRED", "Northwind’s paid period has ended, so invitations can’t be sent."],
      ["OVER_QUOTA", "Northwind is over its plan’s limits, so invitations can’t be sent."],
    ]) {
      expect(inviteRefusalWords(refusal(403, "READ_ONLY", { reasons: [reason] }), known).text, reason).toBe(text);
    }
    expect(
      inviteRefusalWords(
        refusal(400, "VALIDATION_FAILED", { reasons: ["INVITATION_PROJECT_UNAVAILABLE"], violations: [{ field: "projectGrants.projectId", message: "x" }] }),
        known,
      ),
    ).toEqual({ text: "One of the chosen projects isn’t available, so no invitation was created.", words: null });
    expect(inviteRefusalWords(refusal(400, "SOMETHING_NEW"), known)).toEqual({
      text: "Ladzu didn’t accept this email or one of the chosen projects.",
      words: null,
    });
    // A violation of another field is never the address: the general sentence.
    const gatewayField = { violations: [{ field: "projectGrants", code: "FORMAT", message: "Invalid format" }] };
    for (const error of [
      refusal(400, "VALIDATION_FAILED", { reasons: ["INVITATION_INPUT"], ...gatewayField }),
      refusal(400, "VALIDATION_FAILED", gatewayField),
    ]) {
      expect(inviteRefusalWords(error, known)).toEqual({ text: "Ladzu didn’t accept this email or one of the chosen projects.", words: null });
    }
    expect(inviteRefusalWords(refusal(403, "SCOPE_DENIED"), known)).toEqual({ text: "Only company admins can invite people.", words: null });
    expect(leaveRefusalWords(refusal(409, "LAST_ADMIN"), "Globex").text).toBe("You’re the only active admin, so you didn’t leave Globex.");
    expect(leaveRefusalWords(refusal(409, "OWNER_MEMBERSHIP_PROTECTED"), "Globex").text).toBe("You own Globex, so you didn’t leave it.");
    // An answer that never came is not «you didn't leave»: the leave may have been applied (B-1).
    expect(leaveRefusalWords(refusal(500, "X"), null)).toEqual({
      text: "Ladzu couldn’t confirm that you left this company. Press Leave company again to check.",
      words: "server words",
    });
    expect(leaveRefusalWords(new TypeError("Failed to fetch"), "Globex").text).toBe(
      "Ladzu couldn’t confirm that you left Globex. Press Leave company again to check.",
    );
    expect(leaveRefusalWords(refusal(409, "INVALID_STATE"), "Globex")).toEqual({ text: "You didn’t leave Globex.", words: null });
    expect(leaveRefusalWords(refusal(400, "SOMETHING_NEW"), "Globex")).toEqual({ text: "You didn’t leave Globex.", words: "server words" });
    expect(leaveRefusalWords(null, "Globex").text).toBe("You didn’t leave Globex.");
    // A 401 that reached the screen is unanswered too (release-reviewer N3).
    expect(leaveRefusalWords(refusal(401, "TOKEN_REVOKED"), "Globex").text).toBe(
      "Ladzu couldn’t confirm that you left Globex. Press Leave company again to check.",
    );
  });

  it("what an invite refusal re-reads or marks (§4.57 R2, §4.59 R7)", () => {
    const lists = { members: true, invitations: true, quotas: true };
    const none = { reread: null, projects: false, email: false, projectIds: [] };
    expect(inviteRefusalFollowUp(refusal(409, "INVALID_STATE", { reasons: ["MEMBER_ALREADY_EXISTS"] }))).toEqual({ ...none, reread: lists });
    expect(inviteRefusalFollowUp(refusal(409, "INVALID_STATE", { reasons: ["INVITATION_ALREADY_PENDING"] }))).toEqual({ ...none, reread: lists });
    expect(inviteRefusalFollowUp(refusal(409, "INVALID_STATE", { reasons: ["TENANT_INACTIVE"] }))).toEqual(none);
    expect(inviteRefusalFollowUp(refusal(403, "SCOPE_DENIED"))).toEqual({ ...none, reread: { members: true } });
    // §4.59 R7: Email is marked by its field, never by INVITATION_INPUT alone.
    expect(
      inviteRefusalFollowUp(
        refusal(400, "VALIDATION_FAILED", { reasons: ["INVITATION_INPUT"], violations: [{ field: "email", code: "FORMAT", message: "Invalid format" }] }),
      ),
    ).toEqual({ ...none, email: true });
    expect(inviteRefusalFollowUp(refusal(400, "VALIDATION_FAILED", { reasons: ["INVITATION_INPUT"] }))).toEqual(none);
    // §4.59 R7: the rows details.projectIds names (comma-separated), and the projects read again.
    expect(
      inviteRefusalFollowUp(
        refusal(400, "VALIDATION_FAILED", {
          reasons: ["INVITATION_PROJECT_UNAVAILABLE"],
          details: { code: "VALIDATION_FAILED", projectIds: "p-1, p-2,," },
        }),
      ),
    ).toEqual({ ...none, projects: true, projectIds: ["p-1", "p-2"] });
    expect(inviteRefusalFollowUp(refusal(400, "VALIDATION_FAILED", { reasons: ["INVITATION_PROJECT_UNAVAILABLE"] }))).toEqual({ ...none, projects: true });
    expect(inviteRefusalFollowUp(refusal(400, "VALIDATION_FAILED"))).toEqual(none);
    // A violation of another field is not the address: Email is not marked.
    expect(
      inviteRefusalFollowUp(
        refusal(400, "VALIDATION_FAILED", { reasons: ["INVITATION_INPUT"], violations: [{ field: "role", code: "FORMAT", message: "Invalid format" }] }),
      ),
    ).toEqual(none);
  });

  it("resend's status keeps the expiry as sent", () => {
    expect(resentStatus("kai@example.com", "2026-11-12T10:30:00Z", NOW)).toMatch(
      /^Another invitation email to kai@example\.com is queued\. The earlier link stops working; it still expires Nov 12, \d\d:30\.$/,
    );
  });
});
