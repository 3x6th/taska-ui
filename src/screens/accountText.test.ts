import { describe, expect, it } from "vitest";
import { MalformedAnswerError } from "../api/accountCredentials";
import {
  CODE_NOT_RIGHT_TEXT,
  OWNED_PROVISIONING_TEXT,
  RESEND_EXHAUSTED_TEXT,
  RESEND_UNREADABLE_TEXT,
  SIGN_IN_CHANGED_TEXT,
  VIOLATION_SENTENCES,
  answered,
  backLabel,
  codeResentStatus,
  codeResentText,
  codeSentText,
  companiesCountText,
  deletionChannelNotReadyText,
  deletionCodeTargetText,
  isDeadCode,
  isDeadLink,
  isEmailInUse,
  isOperatorRequired,
  isReauthenticationRequired,
  isResendLimit,
  isWholeCode,
  normalizeCode,
  ownedResolution,
  recoveryLead,
  recoverySentText,
  resendOutcomeUnknown,
  tooManyWaitSeconds,
  violatedFields,
  violationLines,
  violationSentence,
} from "./accountText";

/*
 * The words of TAS-527 that depend on a value (art-director's «Copy» table,
 * api-contract-guard's Addendum): which refusal a failure is, the violations'
 * lines, the code step's sentence and the code as it is sent.
 */

const problem = (status: number | null, code: string | null, violations: Array<{ field: string; code: string; message: string }> = []) =>
  Object.assign(new Error("the server's words"), { status, code, requestId: "rid", details: null, violations });

const FIELDS = [
  { name: "currentPassword", label: "Current password" },
  { name: "newPassword", label: "New password" },
];

describe("the dead link and the dead code", () => {
  it("a link is dead on a 401 of any code, a 422 CONFIRMATION_EXPIRED, or a violation named exactly token", () => {
    expect(isDeadLink(problem(401, "AUTHENTICATION_REQUIRED"))).toBe(true);
    expect(isDeadLink(problem(401, "TOKEN_REVOKED"))).toBe(true);
    expect(isDeadLink(problem(422, "CONFIRMATION_EXPIRED"))).toBe(true);
    expect(isDeadLink(problem(400, "VALIDATION_FAILED", [{ field: "token", code: "INVALID", message: "m" }]))).toBe(true);
    // Not: another 422, a violation on another field or one only like `token`, no answer.
    expect(isDeadLink(problem(422, "QUOTA_EXCEEDED"))).toBe(false);
    expect(isDeadLink(problem(422, "CONFIRMATION_REQUIRED"))).toBe(false);
    expect(isDeadLink(problem(400, "VALIDATION_FAILED", [{ field: "newPassword", code: "INVALID", message: "m" }]))).toBe(false);
    expect(isDeadLink(problem(400, "VALIDATION_FAILED", [{ field: "body.token", code: "INVALID", message: "m" }]))).toBe(false);
    expect(isDeadLink(new TypeError("Failed to fetch"))).toBe(false);
  });

  it("a code is dead on 422 CONFIRMATION_EXPIRED and 404 RESOURCE_NOT_FOUND only", () => {
    expect(isDeadCode(problem(422, "CONFIRMATION_EXPIRED"))).toBe(true);
    expect(isDeadCode(problem(404, "RESOURCE_NOT_FOUND"))).toBe(true);
    for (const error of [problem(422, "QUOTA_EXCEEDED"), problem(422, "INVITATION_EXPIRED"), problem(404, "TENANT_NOT_FOUND"), problem(401, "AUTHENTICATION_REQUIRED")]) {
      expect(isDeadCode(error)).toBe(false);
    }
  });
});

describe("the violations' lines (B6; DESIGN.md §4.55 R3)", () => {
  it("one alone: the client's own sentence for its field — never the gateway's «Invalid value» — and the field it names", () => {
    const error = problem(400, "VALIDATION_FAILED", [{ field: "currentPassword", code: "INVALID_VALUE", message: "Invalid value" }]);
    expect(violationLines(error, FIELDS)).toEqual([{ field: "currentPassword", text: "That password isn’t right." }]);
    expect([...violatedFields(error, FIELDS)]).toEqual(["currentPassword"]);
  });

  it("the map (§4.56 S2): one sentence per field and code, the sentence naming it — no «Label:» prefix; a code it lacks takes the field's last column", () => {
    const table = Object.fromEntries(
      ["newEmail", "email", "currentPassword", "newPassword", "code"].map((field) => [
        field,
        ["MISMATCH", "REQUIRED", "FORMAT", "INVALID_VALUE", "SOMETHING_NEW"].map((code) => violationSentence(field, code)),
      ]),
    );
    expect(table).toEqual({
      newEmail: ["Enter a valid email address.", "Enter the new email address.", "Enter a valid email address.", "Enter a valid email address.", "Enter a valid email address."],
      email: ["Enter a valid email address.", "Enter your email.", "Enter a valid email address.", "Enter a valid email address.", "Enter a valid email address."],
      currentPassword: ["That password isn’t right.", "Enter your current password.", "That password isn’t right.", "That password isn’t right.", "That password isn’t right."],
      newPassword: [
        "That password doesn’t meet the rule under New password.",
        "Enter a new password.",
        "That password doesn’t meet the rule under New password.",
        "That password doesn’t meet the rule under New password.",
        "That password doesn’t meet the rule under New password.",
      ],
      code: ["That code isn’t right.", "Enter the code.", "That code isn’t right.", "That code isn’t right.", "That code isn’t right."],
    });
    expect(violationSentence("token", "REQUIRED")).toBeNull();
    // Not an inherited name: only the table's own fields.
    expect(violationSentence("toString", "REQUIRED")).toBeNull();
  });

  it("REAUTH_REQUIRED on any field is one line of the form's, unmarked, after the fields' and before the general one (§4.56 S2)", () => {
    const error = problem(400, "VALIDATION_FAILED", [
      { field: "body", code: "X", message: "m" },
      { field: "currentPassword", code: "REAUTH_REQUIRED", message: "Sign in again to continue" },
      { field: "newEmail", code: "REQUIRED", message: "This field is required" },
    ]);
    const fields = [
      { name: "newEmail", label: "New email" },
      { name: "currentPassword", label: "Current password" },
    ];
    expect(violationLines(error, fields)).toEqual([
      { field: "newEmail", text: "Enter the new email address." },
      { field: null, text: SIGN_IN_CHANGED_TEXT },
      { field: null, text: null },
    ]);
    expect([...violatedFields(error, fields)]).toEqual(["newEmail"]);
    expect(SIGN_IN_CHANGED_TEXT).toBe("Your sign-in changed while Taska was checking this. Sign out and sign in again, then try once more.");
  });

  it("several: in the form's order, one line per field; any field outside the form or the map is one general line, unmarked, last", () => {
    const error = problem(400, "VALIDATION_FAILED", [
      { field: "body", code: "X", message: "Something about the body." },
      { field: "newPassword", code: "INVALID", message: "Too short." },
      { field: "currentPassword", code: "INVALID", message: "Too long." },
      { field: "currentPassword", code: "INVALID", message: "Again." },
      { field: "code", code: "INVALID", message: "Not this form's." },
    ]);
    expect(violationLines(error, FIELDS)).toEqual([
      { field: "currentPassword", text: "That password isn’t right." },
      { field: "newPassword", text: "That password doesn’t meet the rule under New password." },
      { field: null, text: null },
    ]);
    expect([...violatedFields(error, FIELDS)].sort()).toEqual(["currentPassword", "newPassword"]);
    // A field the form has but the map does not name is the general line too.
    expect(violationLines(problem(400, "VALIDATION_FAILED", [{ field: "token", code: "X", message: "m" }]), [{ name: "token", label: "Token" }])).toEqual([
      { field: null, text: null },
    ]);
  });

  it("none for anything but a 400 — and never from the server's words", () => {
    expect(violationLines(problem(409, "INVALID_STATE", [{ field: "newEmail", code: "X", message: "m" }]), FIELDS)).toEqual([]);
    expect(violationLines(problem(400, "VALIDATION_FAILED"), FIELDS)).toEqual([]);
  });
});

describe("the code step's sentence and the code as sent", () => {
  const now = new Date(2026, 10, 11, 13, 0);
  const at = (hours: number, minutes: number, day = 11) => new Date(2026, 10, day, hours, minutes).toISOString();

  it("where the code went, by the mask and the channel, then until when — a clock today, a date past it", () => {
    expect(codeSentText({ delivery: "EMAIL", maskedDestination: "a•••@example.com", expiresAt: at(13, 10) }, now)).toBe(
      "We sent a code to a•••@example.com. It works until 13:10.",
    );
    // TELEGRAM's mask — the server's Russian literal — is never printed (TAS-559 guard 3.4).
    expect(codeSentText({ delivery: "TELEGRAM", maskedDestination: null, expiresAt: null }, now)).toBe("We sent a code to your Telegram.");
    expect(codeSentText({ delivery: "EMAIL", maskedDestination: null, expiresAt: null }, now)).toBe("We sent a code by email.");
    expect(codeSentText({ delivery: "TELEGRAM", maskedDestination: null, expiresAt: null }, now)).toBe("We sent a code to your Telegram.");
    expect(codeSentText({ delivery: "PIGEON", maskedDestination: null, expiresAt: null }, now)).toBe("We sent you a code.");
    expect(codeSentText({ delivery: null, maskedDestination: "x", expiresAt: at(0, 5, 12) }, now)).toBe("We sent a code to x. It works until Nov 12, 00:05.");
  });

  it("strips whitespace — the no-break space too — and every dash, and nothing else", () => {
    expect(normalizeCode(" 1234 5678 ")).toBe("12345678");
    expect(normalizeCode("1234-5678")).toBe("12345678");
    expect(normalizeCode("1234 5678–−")).toBe("12345678");
    // No truncation, no other digits converted: `isWholeCode` decides what may be sent.
    expect(normalizeCode("123456789")).toBe("123456789");
    expect(normalizeCode("١٢٣٤٥٦٧٨")).toBe("١٢٣٤٥٦٧٨");
    expect(normalizeCode("12ab")).toBe("12ab");
  });

  it("only eight ASCII digits, once normalized, may be sent; anything else is R3's sentence on Code (H1b)", () => {
    expect(isWholeCode(normalizeCode(" 1234-5678 "))).toBe(true);
    for (const typed of ["", "1234567", "123456789", "١٢٣٤٥٦٧٨", "1234567a", "12345678\n9"]) expect(isWholeCode(normalizeCode(typed)), typed).toBe(false);
    expect(CODE_NOT_RIGHT_TEXT).toBe("That code isn’t right.");
    expect(VIOLATION_SENTENCES.code.other).toBe(CODE_NOT_RIGHT_TEXT);
  });
});

describe("the email change at 270ac16d (DESIGN.md §4.55 A)", () => {
  const now = new Date(2026, 10, 11, 13, 0);

  it("a new code: the sentence with the challenge's unchanged deadline, and the status without it", () => {
    const challenge = { maskedDestination: "n***@example.com", expiresAt: new Date(2026, 10, 11, 13, 10).toISOString() };
    expect(codeResentText(challenge, now)).toBe("We sent a new code to n***@example.com. It works until 13:10.");
    expect(codeResentStatus(challenge)).toBe("We sent a new code to n***@example.com.");
    expect(codeResentText({ maskedDestination: null, expiresAt: null }, now)).toBe("We sent a new code by email.");
    // §4.56 S1: the last one says so; a count above zero or unknown says nothing of it.
    expect(codeResentStatus({ ...challenge, resendsRemaining: 0 })).toBe("We sent a new code to n***@example.com. It’s the last one for this change.");
    expect(codeResentStatus({ maskedDestination: null, resendsRemaining: 0 })).toBe("We sent a new code by email. It’s the last one for this change.");
    expect(codeResentStatus({ ...challenge, resendsRemaining: 1 })).toBe("We sent a new code to n***@example.com.");
    expect(codeResentStatus({ ...challenge, resendsRemaining: null })).toBe("We sent a new code to n***@example.com.");
  });

  it("no more new codes: a 429 whose details.reason is RESEND_LIMIT, and nothing else (§4.56 S1)", () => {
    expect(isResendLimit(Object.assign(problem(429, "RATE_LIMITED"), { details: { code: "RATE_LIMITED", reason: "RESEND_LIMIT" } }))).toBe(true);
    expect(isResendLimit(Object.assign(problem(429, "RATE_LIMITED"), { details: { retryAfterSeconds: "30" } }))).toBe(false);
    expect(isResendLimit(problem(429, "RATE_LIMITED"))).toBe(false);
    expect(isResendLimit(Object.assign(problem(400, "VALIDATION_FAILED"), { details: { reason: "RESEND_LIMIT" } }))).toBe(false);
    expect(RESEND_EXHAUSTED_TEXT).toBe("No more new codes for this change. Start over to get a new one.");
  });

  it("a sign-in too old is 403 REAUTHENTICATION_REQUIRED (§4.56 S3), not a violation", () => {
    expect(isReauthenticationRequired(problem(403, "REAUTHENTICATION_REQUIRED"))).toBe(true);
    expect(isReauthenticationRequired(problem(400, "REAUTHENTICATION_REQUIRED"))).toBe(false);
    expect(isReauthenticationRequired(problem(403, "SCOPE_DENIED"))).toBe(false);
  });

  it("the wait after a 429: Retry-After, else details.retryAfterSeconds, else the minute", () => {
    expect(tooManyWaitSeconds(Object.assign(problem(429, "RATE_LIMITED"), { retryAfterSeconds: 42 }))).toBe(42);
    expect(tooManyWaitSeconds(Object.assign(problem(429, "RATE_LIMITED"), { details: { retryAfterSeconds: "30" } }))).toBe(30);
    expect(tooManyWaitSeconds(Object.assign(problem(429, "RATE_LIMITED"), { details: { retryAfterSeconds: "soon" } }))).toBe(60);
    expect(tooManyWaitSeconds(problem(429, "RATE_LIMITED"))).toBe(60);
  });

  it("Send a new code's unknown outcome: no status, a 408 or any 5xx; an unreadable 201 and every other status were answered (N1)", () => {
    for (const status of [null, 408, 500, 503, 504]) expect(resendOutcomeUnknown(problem(status, null)), String(status)).toBe(true);
    for (const status of [400, 403, 404, 409, 422, 429]) expect(resendOutcomeUnknown(problem(status, null)), String(status)).toBe(false);
    expect(resendOutcomeUnknown(new MalformedAnswerError())).toBe(false);
    expect(RESEND_UNREADABLE_TEXT).toBe("Taska’s answer couldn’t be read, so any new code it sent can’t be used here. Start over to get a new one.");
  });

  it("EMAIL_IN_USE is a 409 and OPERATOR_REQUIRED a 403 — by status and code both", () => {
    expect(isEmailInUse(problem(409, "EMAIL_IN_USE"))).toBe(true);
    expect(isEmailInUse(problem(409, "INVALID_STATE"))).toBe(false);
    expect(isEmailInUse(problem(400, "EMAIL_IN_USE"))).toBe(false);
    expect(isOperatorRequired(problem(403, "OPERATOR_REQUIRED"))).toBe(true);
    expect(isOperatorRequired(problem(403, "SESSION_REQUIRED"))).toBe(false);
  });
});

describe("the deletion at 270ac16d (DESIGN.md §4.55 B)", () => {
  it("an owned company's way out: the first known resolution in the table's order, with its place or none", () => {
    expect(ownedResolution(["DELETE", "TRANSFER"])).toEqual({ text: "Transfer ownership in Company\u00a0›\u00a0General.", to: "/company/general" });
    expect(ownedResolution(["CANCEL_CREATION"])).toEqual({ text: "Cancel its creation — it hasn’t opened yet.", to: "/projects" });
    expect(ownedResolution(["WAIT_FOR_DELETION"])).toEqual({ text: "It’s being deleted. Check again once it’s gone.", to: null });
    expect(ownedResolution(["DELETE"])).toEqual({
      text: "It has to be deleted, and this version of Taska can’t delete companies yet.",
      to: null,
    });
    expect(ownedResolution([])).toEqual({ text: null, to: "/company/general" });
    expect(ownedResolution(["SOMETHING_NEW"])).toEqual({ text: null, to: "/company/general" });
    // §4.56 S7: nothing known while it is set up — its own line, no address; a known one still wins.
    expect(ownedResolution([], "PROVISIONING")).toEqual({ text: OWNED_PROVISIONING_TEXT, to: null });
    expect(ownedResolution(["SOMETHING_NEW"], "PROVISIONING")).toEqual({ text: "It’s still being set up. Check again once it’s ready.", to: null });
    expect(ownedResolution(["WAIT_FOR_DELETION"], "PROVISIONING")).toEqual({ text: "It’s being deleted. Check again once it’s gone.", to: null });
    expect(ownedResolution([], "ACTIVE")).toEqual({ text: null, to: "/company/general" });
  });

  it("a channel that can't carry a code yet is named in the note (§4.56 S6)", () => {
    expect(deletionChannelNotReadyText("EMAIL")).toBe("The code was not sent: Taska can’t send codes by email right now.");
    expect(deletionChannelNotReadyText("TELEGRAM")).toBe("The code was not sent: Taska can’t send codes to Telegram right now.");
  });

  it("where the code goes with one channel, never Telegram's mask; a count with nobody named", () => {
    expect(deletionCodeTargetText({ channel: "EMAIL", maskedDestination: "d***@example.com" })).toBe("We’ll send a code to d***@example.com.");
    expect(deletionCodeTargetText({ channel: "EMAIL", maskedDestination: null })).toBe("We’ll send a code to your email.");
    expect(deletionCodeTargetText({ channel: "TELEGRAM", maskedDestination: null })).toBe("We’ll send a code to your Telegram.");
    expect(companiesCountText("1")).toBe("1 company");
    expect(companiesCountText("1000000000000000000")).toBe("1000000000000000000 companies");
  });
});

describe("the reset's words", () => {
  it("the sent sentence names only the typed address, and «another link» after a resend", () => {
    expect(recoverySentText("x@example.com", false)).toBe(
      "If x@example.com belongs to a Taska account, we’ve sent a link there. Open it to choose a new password.",
    );
    expect(recoverySentText("x@example.com", true)).toContain("we’ve sent another link there");
  });

  it("the lead says this browser is one of them when it holds a session, in Settings' verbs (decision 4, build review B2)", () => {
    expect(recoveryLead(false)).toBe(
      "Setting a new password signs you out of Taska on every device. It also revokes your access tokens and disconnects your connected apps.",
    );
    expect(recoveryLead(true)).toBe(
      "Setting a new password signs you out of Taska on every device, this browser included. It also revokes your access tokens and disconnects your connected apps.",
    );
  });

  it("the ghost says where `/login` goes: into the app with a session, to sign in without (N3)", () => {
    expect(backLabel(true)).toBe("Back to Taska");
    expect(backLabel(false)).toBe("Back to sign in");
  });

  it("an answer this build could not read is answered; nothing answered, or a client-made refusal, is not", () => {
    expect(answered(new MalformedAnswerError())).toBe(true);
    expect(answered(problem(400, "VALIDATION_FAILED"))).toBe(true);
    expect(answered(new TypeError("Failed to fetch"))).toBe(false);
    expect(answered(new Error("The answer held nothing"))).toBe(false);
  });
});
