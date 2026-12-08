import { describe, expect, it } from "vitest";
import { TenancyUnavailableError, WorkspaceClosedError } from "../api/errors";
import type { WorkspaceClosedEvent } from "../api/TaskaApi";
import { MismatchedApprovalError } from "../lib/connectRequest";
import {
  CONNECT_ACCOUNT_MISMATCH_TEXT,
  CONNECT_SPENT_TEXT,
  CONNECT_UNKNOWN_TEXT,
  approveRefusal,
  connectChosenText,
  connectLead,
  enterRefusal,
} from "./connectText";

/*
 * DESIGN.md §4.51's words and its refusal table, row by row (TAS-544;
 * art-director's addendum A–E, api-contract-guard ruling 7): each call's
 * refusals are read for that call, the tail «Choose another company.» only
 * while another row can be chosen (BL2), the server's words only in
 * «couldn't confirm», the request id whenever there is one.
 */

/** A refusal shaped as both implementations throw one: an HTTP status and the Problem's fields. */
const problem = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(`server words for ${code}`), { status, code, requestId: `rid-${code}`, details: null, reasons: [], ...extra });
const network = () => new TypeError("Failed to fetch");
const closedBy = (reason: string): WorkspaceClosedEvent => ({
  reason,
  tenantId: "t-1",
  tenantName: "Northwind",
  requestId: `rid-${reason}`,
  reasons: [],
  message: "words",
});

describe("the lead", () => {
  it("names an https app's host in its own piece, and the access asked for", () => {
    expect(connectLead("claude.ai", true)).toEqual({
      before: "The app at ",
      host: "claude.ai",
      after: " is asking for read and write access to Taska.",
    });
    expect(connectLead(null, false)).toEqual({ before: "An app", host: null, after: " is asking for read access to Taska." });
  });

  it("says the chosen company once an approval may exist", () => {
    expect(connectChosenText("Initech")).toBe(
      "You chose Initech for it. Continue to confirm on the next page; to use another company, start connecting again from the app.",
    );
    expect(connectChosenText(null)).toContain("You chose this company for it.");
  });
});

describe("entering the company refused — nothing is locked", () => {
  it("MEMBERSHIP_INACTIVE disables the row, with the tail only while another row is there", () => {
    expect(enterRefusal(problem(403, "MEMBERSHIP_INACTIVE"), "Globex", true)).toEqual({
      text: "You no longer have access to Globex, so the app can’t work in it. Choose another company.",
      serverWords: null,
      requestId: "rid-MEMBERSHIP_INACTIVE",
      effect: "inactive",
    });
    expect(enterRefusal(problem(403, "MEMBERSHIP_INACTIVE"), "Globex", false).text).toBe(
      "You no longer have access to Globex, so the app can’t work in it.",
    );
  });

  it.each([
    ["404 TENANT_NOT_FOUND", problem(404, "TENANT_NOT_FOUND")],
    ["the mock's 409 INVALID_STATE", problem(409, "INVALID_STATE")],
  ])("%s is a company that can't be opened", (_name, error) => {
    expect(enterRefusal(error, "Hooli", true)).toMatchObject({
      text: "Hooli can’t be opened, so the app can’t work in it. Choose another company.",
      effect: "cant-open",
    });
    expect(enterRefusal(error, null, false).text).toBe("This company can’t be opened, so the app can’t work in it.");
  });

  it("READ_ONLY or CAPABILITY_DISABLED: §4.35's clause when the reasons name one, else «right now»", () => {
    expect(enterRefusal(problem(403, "READ_ONLY", { reasons: ["OWNER_PAUSE"] }), "Initech", true)).toMatchObject({
      text: "Initech is paused, so no app can be connected to it right now.",
      effect: "none",
    });
    expect(enterRefusal(problem(403, "CAPABILITY_DISABLED"), "Initech", true).text).toBe("Apps can’t be connected to Initech right now.");
  });

  it("a 429 says the wait; no answer says «couldn't confirm» without words; a 5xx with them — none locks", () => {
    expect(enterRefusal(problem(429, "RATE_LIMITED", { retryAfterSeconds: 30 }), "A", true)).toMatchObject({
      text: "Too many attempts. Try again in 30 seconds.",
      effect: "none",
    });
    expect(enterRefusal(network(), "A", true)).toEqual({
      text: "Taska couldn’t open A right now. Press Continue to try again.",
      serverWords: null,
      requestId: null,
      effect: "none",
    });
    expect(enterRefusal(network(), null, false).text).toBe("Taska couldn’t open this company right now. Press Continue to try again.");
    expect(enterRefusal(problem(503, "DEPENDENCY_UNAVAILABLE"), "A", true)).toMatchObject({
      text: "Taska couldn’t open A right now. Press Continue to try again.",
      serverWords: "server words for DEPENDENCY_UNAVAILABLE",
      effect: "none",
    });
  });

  it("anything else, and a context the tab left, is «Other» with the id it has", () => {
    expect(enterRefusal(problem(400, "VALIDATION_FAILED"), "A", true)).toEqual({
      text: "The app was not connected to A.",
      serverWords: null,
      requestId: "rid-VALIDATION_FAILED",
      effect: "none",
    });
    expect(enterRefusal(new WorkspaceClosedError(), "A", true)).toMatchObject({ text: "The app was not connected to A.", requestId: null });
  });
});

describe("the approval refused", () => {
  it("MEMBERSHIP_INACTIVE closes the company: the event says it, the row is disabled", () => {
    expect(approveRefusal(new WorkspaceClosedError(), closedBy("MEMBERSHIP_INACTIVE"), "Initech", true)).toEqual({
      text: "You no longer have access to Initech, so the app can’t work in it. Choose another company.",
      serverWords: null,
      requestId: "rid-MEMBERSHIP_INACTIVE",
      effect: "inactive",
    });
    expect(approveRefusal(problem(403, "MEMBERSHIP_INACTIVE"), null, "Initech", false).effect).toBe("inactive");
  });

  it("another closing code is «Other» with its id; a closure nobody announced is an unknown outcome", () => {
    expect(approveRefusal(new WorkspaceClosedError(), closedBy("TENANT_MISMATCH"), "Initech", true)).toEqual({
      text: "The app was not connected to Initech.",
      serverWords: null,
      requestId: "rid-TENANT_MISMATCH",
      effect: "none",
    });
    expect(approveRefusal(new WorkspaceClosedError(), null, "Initech", true)).toMatchObject({ text: CONNECT_UNKNOWN_TEXT, effect: "unknown" });
  });

  it("409 INVALID_STATE uses the request up", () => {
    expect(approveRefusal(problem(409, "INVALID_STATE"), null, "Initech", true)).toEqual({
      text: CONNECT_SPENT_TEXT,
      serverWords: null,
      requestId: "rid-INVALID_STATE",
      effect: "spent",
    });
  });

  it("403 ACCOUNT_MISMATCH — as a Problem's code or in the legacy envelope's details — says another account, with no tail, and re-keys (TAS-556)", () => {
    const expected = { text: CONNECT_ACCOUNT_MISMATCH_TEXT, serverWords: null, requestId: "rid-ACCOUNT_MISMATCH", effect: "rekey" };
    expect(approveRefusal(problem(403, "ACCOUNT_MISMATCH"), null, "Initech", true)).toEqual(expected);
    expect(
      approveRefusal(problem(403, "PERMISSION_DENIED", { requestId: "rid-ACCOUNT_MISMATCH", details: { code: "ACCOUNT_MISMATCH" } }), null, "Initech", true),
    ).toEqual(expected);
    expect(CONNECT_ACCOUNT_MISMATCH_TEXT).toBe(
      "You’re signed in to Taska as a different account than the one connecting this app. Sign in as that account, then start connecting again from the app.",
    );
  });

  it("CAPABILITY_DISABLED by details.disabledFlags: MCP — no tail; only FREE_MCP — the free plan, the tail per BL2", () => {
    const disabled = (flags: string | null) =>
      problem(403, "CAPABILITY_DISABLED", { details: flags === null ? null : { disabledFlags: flags } });
    expect(approveRefusal(disabled("MCP"), null, "Northwind", true).text).toBe("Apps can’t be connected to Northwind right now.");
    expect(approveRefusal(disabled("MCP,FREE_MCP"), null, "Northwind", true).text).toBe("Apps can’t be connected to Northwind right now.");
    expect(approveRefusal(disabled("FREE_MCP"), null, "Northwind", true)).toMatchObject({
      text: "Apps can’t be connected to Northwind on its free plan. Choose another company.",
      effect: "none",
    });
    expect(approveRefusal(disabled("FREE_MCP"), null, "Northwind", false).text).toBe("Apps can’t be connected to Northwind on its free plan.");
    expect(approveRefusal(disabled(null), null, "Northwind", true).text).toBe("Apps can’t be connected to Northwind right now.");
  });

  it("5xx (503 too), 408 and no answer: «couldn't confirm», locked, the server's words only when there was an answer", () => {
    expect(approveRefusal(problem(503, "DEPENDENCY_UNAVAILABLE"), null, "A", true)).toEqual({
      text: CONNECT_UNKNOWN_TEXT,
      serverWords: "server words for DEPENDENCY_UNAVAILABLE",
      requestId: "rid-DEPENDENCY_UNAVAILABLE",
      effect: "unknown",
    });
    expect(approveRefusal(problem(408, "UNKNOWN"), null, "A", true).effect).toBe("unknown");
    expect(approveRefusal(network(), null, "A", true)).toEqual({ text: CONNECT_UNKNOWN_TEXT, serverWords: null, requestId: null, effect: "unknown" });
  });

  it("a 429 keeps the key and locks nothing", () => {
    expect(approveRefusal(problem(429, "RATE_LIMITED", { retryAfterSeconds: 120 }), null, "A", true)).toMatchObject({
      text: "Too many attempts. Try again in 2 minutes.",
      effect: "none",
    });
  });

  it("a 201 that failed the check: no navigation, locked, its id if the transport had one", () => {
    expect(approveRefusal(new MismatchedApprovalError("rid-201"), null, "Initech", true)).toEqual({
      text: "Taska’s answer didn’t match this connection request, so the app was not connected to Initech. Start connecting again from the app.",
      serverWords: null,
      requestId: "rid-201",
      effect: "mismatch",
    });
    expect(approveRefusal(new MismatchedApprovalError(null), null, "Initech", true).requestId).toBeNull();
  });

  it.each(["SCOPE_DENIED", "SESSION_REQUIRED", "VALIDATION_FAILED", "IDEMPOTENCY_CONFLICT", "MFA_REQUIRED", "SOMETHING_NEW"])(
    "%s is «Other»: no server words, no tail, no lock, the row stays",
    (code) => {
      expect(approveRefusal(problem(code === "VALIDATION_FAILED" ? 400 : 403, code), null, "Initech", true)).toEqual({
        text: "The app was not connected to Initech.",
        serverWords: null,
        requestId: `rid-${code}`,
        effect: "none",
      });
    },
  );

  it("today's «No static resource» 404 and 422 are «Other» too", () => {
    expect(approveRefusal(problem(404, "NOT_FOUND"), null, "A", true).effect).toBe("none");
    expect(approveRefusal(problem(422, "QUOTA_EXCEEDED"), null, "A", true).effect).toBe("none");
    // Refused without a request — never «couldn't confirm».
    expect(approveRefusal(new TenancyUnavailableError("approveTenantOAuthGrant"), null, "A", true)).toMatchObject({ effect: "none", requestId: null });
  });
});
