import { describe, expect, it } from "vitest";
import {
  IssueVersionConflictError,
  apiErrorFacts,
  errorDetails,
  isAccountLocked,
  isCommandPending,
  isConflict,
  isIssueVersionConflict,
  isLastAdmin,
  isMissingOrForbidden,
  isProjectArchived,
  isUndeployedRoute,
} from "./errors";
import type { IssueWriteAnswer } from "./TaskaApi";
import { ACCOUNT_LOCKED_MESSAGE } from "../lib/accountLock";
import { UNDEPLOYED_ROUTE_MESSAGE } from "./TaskaApi";
import { ApiError } from "./rest/RestTaskaApi";

// MockTaskaApi keeps its error class private, so the shape it throws is
// restated here: an Error with a `code` and no `status`. If the mock ever
// grows a status, this local stand-in is what has to change first.
class MockLikeError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details: Readonly<Record<string, string>> | null = null,
  ) {
    super(message);
  }
}

describe("isMissingOrForbidden", () => {
  it("accepts a REST 404", () => {
    expect(isMissingOrForbidden(new ApiError("Project not found", "NOT_FOUND", 404))).toBe(true);
  });

  it("accepts a REST 403", () => {
    expect(isMissingOrForbidden(new ApiError("Forbidden", "PERMISSION_DENIED", 403))).toBe(true);
  });

  // The gateway is not the only source of truth about the code: a 403 body may
  // carry something else entirely, and the mock has no status at all.
  it("accepts a status-less error by its code", () => {
    expect(isMissingOrForbidden(new MockLikeError("NOT_FOUND", "Project not found"))).toBe(true);
    expect(isMissingOrForbidden(new MockLikeError("PERMISSION_DENIED", "Not a member"))).toBe(true);
  });

  it("rejects failures that are neither missing nor forbidden", () => {
    expect(isMissingOrForbidden(new ApiError("Boom", "INTERNAL", 500))).toBe(false);
    expect(isMissingOrForbidden(new MockLikeError("INVALID_ARGUMENT", "Bad input"))).toBe(false);
    expect(isMissingOrForbidden(new Error("Failed to fetch"))).toBe(false);
  });

  it("rejects values that are not errors", () => {
    expect(isMissingOrForbidden("NOT_FOUND")).toBe(false);
    expect(isMissingOrForbidden({ code: "NOT_FOUND" })).toBe(false);
    expect(isMissingOrForbidden(undefined)).toBe(false);
    expect(isMissingOrForbidden(null)).toBe(false);
  });
});

/**
 * `RestErrorResponse.details` (backend PR #199): `{string: string}`, nullable.
 * Only a plain object of strings is details; everything else is `null`, so a
 * caller reading one key never meets a value it did not expect.
 */
describe("errorDetails", () => {
  it("keeps a plain object of strings, as a frozen copy", () => {
    const wire = { lockedUntil: "2026-09-22T11:55:50.398486Z" };
    const details = errorDetails(wire);
    expect(details).toEqual(wire);
    expect(details).not.toBe(wire);
    expect(Object.isFrozen(details)).toBe(true);
    expect(errorDetails({})).toEqual({});
  });

  it("reads absent, null and every shape that is not an object of strings as none", () => {
    expect(errorDetails(undefined)).toBeNull();
    expect(errorDetails(null)).toBeNull();
    expect(errorDetails("lockedUntil")).toBeNull();
    expect(errorDetails(["2026-09-22T11:55:50Z"])).toBeNull();
    expect(errorDetails({ lockedUntil: 1758541950 })).toBeNull();
    expect(errorDetails({ lockedUntil: "2026-09-22T11:55:50Z", attempts: 5 })).toBeNull();
    expect(errorDetails({ lockedUntil: { at: "2026-09-22T11:55:50Z" } })).toBeNull();
    expect(errorDetails({ lockedUntil: null })).toBeNull();
    expect(errorDetails(new Date())).toBeNull();
  });

  it("does not let __proto__ or an inherited key pass for a stated one", () => {
    // `JSON.parse` makes `__proto__` an ordinary own key, and the copy keeps it
    // one: the answer's prototype is not replaced, and a string there is data.
    const parsed = errorDetails(JSON.parse('{"__proto__":"x","lockedUntil":"2026-09-22T11:55:50Z"}'));
    expect(parsed).not.toBeNull();
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(Object.hasOwn(parsed!, "__proto__")).toBe(true);
    expect(parsed!.lockedUntil).toBe("2026-09-22T11:55:50Z");
    // An object under `__proto__` is not a string, so the whole answer is none.
    expect(errorDetails(JSON.parse('{"__proto__":{"lockedUntil":"2026-09-22T11:55:50Z"}}'))).toBeNull();
    // And a key that is only inherited is not a stated one: an object whose
    // prototype is anything but `Object.prototype` (or nothing) is not details.
    expect(errorDetails(Object.create({ lockedUntil: "2026-09-22T11:55:50Z" }))).toBeNull();
    const bare = errorDetails(Object.assign(Object.create(null), { lockedUntil: "2026-09-22T11:55:50Z" }));
    expect(bare).toEqual({ lockedUntil: "2026-09-22T11:55:50Z" });
  });

  it("is what apiErrorFacts reports for both implementations' errors", () => {
    const fromRest = new ApiError("Account is locked", "PERMISSION_DENIED", 403, "req-1", undefined, {
      lockedUntil: "2026-09-22T11:55:50Z",
    });
    const fromMock = Object.assign(new MockLikeError("PERMISSION_DENIED", "Account is locked"), {
      details: { lockedUntil: "2026-09-22T11:55:50Z" },
    });
    expect(apiErrorFacts(fromRest).details).toEqual({ lockedUntil: "2026-09-22T11:55:50Z" });
    expect(apiErrorFacts(fromMock).details).toEqual({ lockedUntil: "2026-09-22T11:55:50Z" });
    // Every other error — the gateway's `details: null`, an error with no such
    // field, something that is not an error — reports none.
    expect(apiErrorFacts(new ApiError("Project not found", "NOT_FOUND", 404)).details).toBeNull();
    expect(apiErrorFacts(new Error("Failed to fetch")).details).toBeNull();
    expect(apiErrorFacts(Object.assign(new Error("odd"), { details: ["x"] })).details).toBeNull();
    expect(apiErrorFacts("PERMISSION_DENIED").details).toBeNull();
  });
});

describe("isUndeployedRoute", () => {
  // Spring's static-resource fallback, as measured on 2026-09-06 against a
  // route the gateway had not mapped. The tail is the request path, which is
  // why the predicate matches a substring.
  const staticResource = "No static resource api/v1/projects/p-1/issues/i-1/attachments for request '…'.";

  // All three arms in one test on purpose: the predicate is an `and`, and each
  // half is load-bearing for a different reason, so they are only meaningful
  // read together.
  //
  // The message arm is the obvious one — a deployed route's own 404 says
  // "Issue not found", and matching the status alone would read a missing
  // issue as a missing deployment.
  //
  // **The status arm is the one a future simplification will delete**, because
  // the message looks specific enough to stand by itself. It is not, and the
  // reason is a rule rather than an anecdote: a predicate may match the
  // signature that was measured and must not be widened past it. What was
  // measured is the pair — Spring's static-resource fallback raises
  // `NoResourceFoundException`, a 404 by construction, so this string has only
  // ever been seen with that status. Dropping the status arm does not simplify
  // the measurement, it generalises beyond it: the predicate would then fire on
  // any future response that happens to carry the string, and a 5xx is the
  // example that would hurt, because the profile menu answers "broken" and
  // "incomplete" differently — on "undeployed" it says this gateway does not
  // serve profile photos yet, takes the photo controls away and does not ask
  // again until the page reloads. Relax this to a message-only match and every
  // other test in this repository still passes.
  // Compensating for behaviour nobody has observed is the thing
  // docs/ai/API-DIVERGENCE.md exists to refuse; matching only what was observed
  // is the same rule read forwards.
  it("wants the 404 and the message together, and refuses either one alone", () => {
    expect(isUndeployedRoute(new ApiError(staticResource, "NOT_FOUND", 404), UNDEPLOYED_ROUTE_MESSAGE)).toBe(true);
    expect(isUndeployedRoute(new ApiError("Issue not found", "NOT_FOUND", 404), UNDEPLOYED_ROUTE_MESSAGE)).toBe(false);
    expect(isUndeployedRoute(new ApiError(staticResource, "INTERNAL", 500), UNDEPLOYED_ROUTE_MESSAGE)).toBe(false);
  });

  // The 405 arm TAS-148 added is gone (TAS-149, api-contract-guard): every
  // route this build calls is mapped for its method now, so a 405 could only be
  // a bug of ours — the ordinary refusal, never "not on this gateway yet".
  it("does not read a 405 as an undeployed route", () => {
    expect(
      isUndeployedRoute(
        new ApiError("Request method 'PATCH' is not supported.", "METHOD_NOT_ALLOWED", 405),
        UNDEPLOYED_ROUTE_MESSAGE,
      ),
    ).toBe(false);
  });
});

describe("isAccountLocked", () => {
  it("accepts the gateway's locked-account refusal", () => {
    expect(isAccountLocked(new ApiError(ACCOUNT_LOCKED_MESSAGE, "PERMISSION_DENIED", 403))).toBe(true);
  });

  // The accommodation `isConflict` already documents, and the reason it is not
  // optional here: MockApiError carries no HTTP status, so without this arm
  // mock mode could not reproduce the refusal and the login screen's lock
  // branch would ship with nothing having run it.
  it("accepts the mock's status-less version of it", () => {
    expect(isAccountLocked(new MockLikeError("PERMISSION_DENIED", ACCOUNT_LOCKED_MESSAGE))).toBe(true);
  });

  // The two refusals this route actually mixes with. Every other failure
  // `AuthServiceImpl.login` can raise is one of these, which is what makes the
  // code alone enough to decide the branch on a PUBLIC route.
  it("refuses the other ways a sign-in fails", () => {
    expect(isAccountLocked(new ApiError("Invalid credentials", "UNAUTHENTICATED", 401))).toBe(false);
    expect(isAccountLocked(new ApiError("Email must not be blank", "FAILED_PRECONDITION", 400))).toBe(false);
    expect(isAccountLocked(new MockLikeError("UNAUTHENTICATED", "Invalid credentials"))).toBe(false);
  });

  // The wording is never consulted: a sentence the backend has reworded once
  // already cannot be what decides whether the account is locked.
  it("ignores the message entirely", () => {
    expect(isAccountLocked(new ApiError("Заблокировано", "PERMISSION_DENIED", 403))).toBe(true);
    expect(isAccountLocked(new ApiError(ACCOUNT_LOCKED_MESSAGE, "UNAUTHENTICATED", 401))).toBe(false);
  });

  // A 403 whose body named some other code, or none that parsed. Both hands
  // are needed: this is the half `isMissingOrForbidden` would have got wrong,
  // since it accepts a bare 403.
  it("refuses a 403 that does not name PERMISSION_DENIED", () => {
    expect(isAccountLocked(new ApiError("Forbidden", "UNKNOWN", 403))).toBe(false);
    expect(isMissingOrForbidden(new ApiError("Forbidden", "UNKNOWN", 403))).toBe(true);
  });

  // TAS-510 (api-contract-guard note 1, ask B6): `POST /auth/web-sessions`
  // answers a lock as a Problem — 403 `SCOPE_DENIED` with `details.lockedUntil`
  // — so on a 403 the deadline decides, whatever the code.
  it("accepts any 403 that carries details.lockedUntil, and nothing else by that arm", () => {
    const deadline = { lockedUntil: "2026-12-10T10:15:00Z" };
    expect(isAccountLocked(new ApiError("scope_denied", "SCOPE_DENIED", 403, "rid", undefined, deadline))).toBe(true);
    expect(isAccountLocked(new ApiError("scope_denied", "SCOPE_DENIED", 403, "rid"))).toBe(false);
    expect(isAccountLocked(new ApiError("invalid", "AUTHENTICATION_REQUIRED", 401, "rid", undefined, deadline))).toBe(false);
    expect(isAccountLocked(new ApiError("unverified", "MFA_DESTINATION_UNVERIFIED", 403, "rid"))).toBe(false);
  });

  it("refuses values that are not errors", () => {
    expect(isAccountLocked("PERMISSION_DENIED")).toBe(false);
    expect(isAccountLocked({ code: "PERMISSION_DENIED" })).toBe(false);
    expect(isAccountLocked(null)).toBe(false);
  });
});

/**
 * The archived-project refusal (backend PR #159, TAS-146, as merged): HTTP 400
 * `{"code":"FAILED_PRECONDITION","message":"Project is archived",
 * "details":{"reason":"PROJECT_ARCHIVED"}}` on every write of an archived
 * project. `details.reason` is the key; the code alone is shared with refusals
 * that have nothing to do with archiving.
 */
describe("isProjectArchived", () => {
  const archivedDetails = { reason: "PROJECT_ARCHIVED" };

  it("accepts the gateway's archived refusal", () => {
    expect(
      isProjectArchived(new ApiError("Project is archived", "FAILED_PRECONDITION", 400, "req-1", undefined, archivedDetails)),
    ).toBe(true);
  });

  it("accepts the mock's status-less version of it", () => {
    expect(isProjectArchived(new MockLikeError("FAILED_PRECONDITION", "Project is archived", archivedDetails))).toBe(true);
  });

  // The last-admin refusal of a member write is a 400 FAILED_PRECONDITION with
  // no details — read by code alone it would be an archive nobody made.
  it("refuses a FAILED_PRECONDITION that carries no reason, the last-admin refusal included", () => {
    expect(
      isProjectArchived(new ApiError("Can't modify last admin: u in project: p", "FAILED_PRECONDITION", 400)),
    ).toBe(false);
    expect(isProjectArchived(new MockLikeError("FAILED_PRECONDITION", "Can't modify last admin: u in project: p"))).toBe(
      false,
    );
    expect(
      isProjectArchived(new ApiError("Project is archived", "FAILED_PRECONDITION", 400, "req-1", undefined, null)),
    ).toBe(false);
  });

  it("refuses another reason, and the reason on another code", () => {
    expect(
      isProjectArchived(new MockLikeError("FAILED_PRECONDITION", "Locked", { reason: "SOMETHING_ELSE" })),
    ).toBe(false);
    expect(isProjectArchived(new MockLikeError("PERMISSION_DENIED", "Project is archived", archivedDetails))).toBe(false);
  });

  // The words are never consulted.
  it("ignores the message", () => {
    expect(isProjectArchived(new MockLikeError("FAILED_PRECONDITION", "Проект в архиве", archivedDetails))).toBe(true);
    expect(isProjectArchived(new MockLikeError("FAILED_PRECONDITION", "Project is archived"))).toBe(false);
  });

  it("refuses values that are not errors", () => {
    expect(isProjectArchived({ code: "FAILED_PRECONDITION", details: archivedDetails })).toBe(false);
    expect(isProjectArchived(null)).toBe(false);
  });
});

/**
 * Backend TAS-394: the last-admin refusal of a member write is a 400
 * `FAILED_PRECONDITION` with `details.reason: "LAST_ADMIN"`. Before it the
 * dialog read every precondition that was not the archive as last-admin.
 */
describe("isLastAdmin", () => {
  const lastAdmin = { reason: "LAST_ADMIN" };

  it("accepts the gateway's refusal and the mock's status-less one", () => {
    expect(
      isLastAdmin(new ApiError("Can't modify last admin: u in project: p", "FAILED_PRECONDITION", 400, "r", undefined, lastAdmin)),
    ).toBe(true);
    expect(isLastAdmin(new MockLikeError("FAILED_PRECONDITION", "anything", lastAdmin))).toBe(true);
  });

  it("refuses the code without the reason, another reason, and the reason on another code", () => {
    expect(isLastAdmin(new ApiError("Can't modify last admin: u in project: p", "FAILED_PRECONDITION", 400))).toBe(false);
    expect(isLastAdmin(new MockLikeError("FAILED_PRECONDITION", "Project is archived", { reason: "PROJECT_ARCHIVED" }))).toBe(
      false,
    );
    expect(isLastAdmin(new MockLikeError("PERMISSION_DENIED", "x", lastAdmin))).toBe(false);
  });

  it("reads the reason as an own property only", () => {
    const inherited = new MockLikeError("FAILED_PRECONDITION", "x", Object.create(lastAdmin) as Record<string, string>);
    expect(isLastAdmin(inherited)).toBe(false);
  });
});

describe("IssueVersionConflictError", () => {
  const current: IssueWriteAnswer = {
    id: "issue-1",
    projectId: "project-1",
    issueNumber: 1,
    issueKey: "TAS-1",
    issueType: "TASK",
    summary: "Changed elsewhere",
    description: "",
    status: "TODO",
    priority: "HIGH",
    assigneeId: null,
    reporterId: "user-anna",
    createdAt: "2026-10-07T09:00:00Z",
    updatedAt: "2026-10-07T09:05:00Z",
    version: 5,
    deletedAt: null,
    storyPoints: null,
    startDate: null,
    dueDate: null,
    originalEstimateMinutes: null,
    remainingEstimateMinutes: null,
    timeSpentMinutes: null,
  };
  // Both implementations throw this one class; REST hands it the gateway's
  // request id, the mock has none to hand. Nothing else may differ.
  const fromRest = new IssueVersionConflictError(current, 4, "req-409");
  const fromMock = new IssueVersionConflictError(current, 4);

  it("is recognised by its own predicate in both shapes", () => {
    expect(isIssueVersionConflict(fromRest)).toBe(true);
    expect(isIssueVersionConflict(fromMock)).toBe(true);
    expect(fromRest.current).toBe(current);
    expect(fromRest.expectedVersion).toBe(4);
    expect(fromMock.message).toBe("Version conflict: sent 4, the issue is at 5");
  });

  // The point of fixing `status` at 409 on the class: a mock conflict and a
  // gateway conflict read the same through every shared helper.
  it("reads as a conflict through the shared helpers, identically in both shapes", () => {
    expect(isConflict(fromRest)).toBe(true);
    expect(isConflict(fromMock)).toBe(true);
    expect(apiErrorFacts(fromRest)).toEqual({
      message: "Version conflict: sent 4, the issue is at 5",
      requestId: "req-409",
      status: 409,
      code: null,
      details: null,
    });
    expect(apiErrorFacts(fromMock)).toEqual({ ...apiErrorFacts(fromRest), requestId: null });
    expect(isMissingOrForbidden(fromRest)).toBe(false);
  });

  it("is not claimed by any other 409 or conflict-coded error", () => {
    expect(isIssueVersionConflict(new ApiError("Conflict", "ABORTED", 409))).toBe(false);
    expect(isIssueVersionConflict(new MockLikeError("ABORTED", "Cannot block user"))).toBe(false);
    expect(isIssueVersionConflict({ current, expectedVersion: 4, status: 409 })).toBe(false);
  });
});

/** Backend TAS-433/436/437: a 503 that says «still being applied» is told apart by code and reason. */
describe("isCommandPending", () => {
  const answer = (code: string, reason: string) => Object.assign(new Error("pending"), { code, status: 503, details: { reason } });

  it("is true only for UNAVAILABLE with one of the three pending reasons", () => {
    for (const reason of ["WORKFLOW_BINDING_CHANGE_PENDING", "ISSUE_TYPE_CREATION_PENDING", "ISSUE_TYPE_DELETION_PENDING"]) {
      expect(isCommandPending(answer("UNAVAILABLE", reason))).toBe(true);
    }
    // The same reason on an issue create is a 400 refusal (DESIGN.md §5.5), not a pending command.
    expect(isCommandPending(answer("FAILED_PRECONDITION", "ISSUE_TYPE_DELETION_PENDING"))).toBe(false);
    expect(isCommandPending(answer("UNAVAILABLE", "SOMETHING_ELSE"))).toBe(false);
    expect(isCommandPending(Object.assign(new Error("down"), { code: "UNAVAILABLE", status: 503, details: null }))).toBe(false);
  });
});
