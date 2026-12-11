import { describe, expect, it } from "vitest";
import { WorkspaceClosedError } from "../api/errors";
import {
  archiveRowSentence,
  confirmedKey,
  deleteRowSentence,
  deletedStatus,
  deletingConsequence,
  deletingFact,
  deletionConsequence,
  deletionRefusal,
  failedDetail,
  failedSentence,
  keyCapitalization,
  keyMatches,
  manualReviewConsequence,
  manualReviewStatus,
  mismatchHint,
  noTrashSentence,
  unconfirmedUnlistedSentence,
  unreadableSentence,
} from "./projectDeletionText";

/* DESIGN.md §4.53's words (TAS-531): the zone, the step, R9's refusal table, the line and its outcomes. */

const refused = (status: number | undefined, code?: string, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error("the server's words"), { status, code, requestId: "rid-1", ...extra });

describe("the zone and the step", () => {
  it("say what goes, without promising time, a trash or a reset", () => {
    expect(deleteRowSentence("WEB")).toBe("Deleting removes WEB and all its issues permanently.");
    // The count and its noun are one word to the line breaker: a no-break space (U+00A0) between them.
    expect(deletionConsequence("WEB", 12)).toBe(
      "WEB and everything in it will be deleted for everyone: 12\u00A0issues, with their comments, attachments and work log.",
    );
    expect(deletionConsequence("WEB", 1)).toBe("WEB and everything in it will be deleted for everyone: 1\u00A0issue, with its comments, attachments and work log.");
    expect(deletionConsequence("WEB", 0)).toBe("WEB and everything in it will be deleted for everyone.");
    expect(deletionConsequence("WEB", null)).toBe(
      "WEB and everything in it will be deleted for everyone: all its issues, with their comments, attachments and work log.",
    );
    expect(noTrashSentence("WEB")).toBe(
      "This can’t be undone. There’s no trash: Taska can’t restore WEB or anything in it, and nothing from it carries over to a new project.",
    );
    expect(mismatchHint("WEB")).toBe("Type WEB exactly as shown, with the same capitals.");
  });

  it("N1: the archive row says an archived project still counts, in the companies build only", () => {
    expect(archiveRowSentence("WEB", false, "Northwind")).toBe("Archiving hides WEB from Projects and makes its board read-only.");
    expect(archiveRowSentence("WEB", true, "Northwind")).toBe(
      "Archiving hides WEB from Projects and makes its board read-only. It still counts in Northwind’s usage.",
    );
    expect(archiveRowSentence("WEB", true, null)).toBe("Archiving hides WEB from Projects and makes its board read-only. It still counts in the company’s usage.");
  });

  it("never uses the words §4.53 keeps out", () => {
    const all = [
      deleteRowSentence("K"),
      archiveRowSentence("K", true, "C"),
      deletionConsequence("K", 3),
      noTrashSentence("K"),
      mismatchHint("K"),
      deletingFact("K") + deletingConsequence("C"),
      manualReviewConsequence("C"),
      unreadableSentence("K"),
      failedSentence("K"),
      deletedStatus("K"),
      manualReviewStatus("K"),
    ].join(" ");
    for (const word of ["tenant", "workspace", "limit", "reset", "free up", "minutes", "soon"]) expect(all.toLowerCase(), word).not.toContain(word);
  });
});

describe("the typed key", () => {
  it("is trimmed of its outer spaces, then compared exactly and case-sensitively", () => {
    expect(keyMatches("WEB", "WEB")).toBe(true);
    expect(keyMatches("  WEB \t", "WEB")).toBe(true);
    expect(confirmedKey("  WEB \t")).toBe("WEB");
    expect(keyMatches("web", "WEB")).toBe(false);
    expect(keyMatches("W EB", "WEB")).toBe(false);
    expect(keyMatches("WEBB", "WEB")).toBe(false);
    expect(keyMatches("", "WEB")).toBe(false);
    expect(keyMatches("Web-2", "Web-2")).toBe(true);
    expect(keyMatches("WEB-2", "Web-2")).toBe(false);
  });

  it("asks the keyboard for capitals only for a key without lower-case letters", () => {
    expect(keyCapitalization("WEB")).toBe("characters");
    expect(keyCapitalization("WEB_2")).toBe("characters");
    expect(keyCapitalization("Web")).toBe("off");
  });
});

describe("R9's refusal table", () => {
  it("an answer that never came, or said nothing, re-sends the same intent", () => {
    for (const error of [new TypeError("Failed to fetch"), refused(500, "INTERNAL"), refused(503, "UNAVAILABLE"), refused(408)]) {
      const refusal = deletionRefusal(error, "WEB", "Northwind");
      expect(refusal.after).toBe("same-key");
      expect(refusal.text).toBe("Taska couldn’t confirm that the deletion started. Press Delete project again to check — it won’t start a second one.");
    }
    // No status: none of the network's words are printed as the server's.
    expect(deletionRefusal(new TypeError("Failed to fetch"), "WEB", null).words).toBeNull();
    const busy = deletionRefusal(refused(429, "RATE_LIMITED", { retryAfterSeconds: 30 }), "WEB", null);
    expect(busy.after).toBe("same-key");
    expect(busy.text).toMatch(/^Too many attempts\. Try again in /);
  });

  it("carried into the «unlisted» view, an answer that never came says the deletion may already be under way (RR-N2)", () => {
    expect(unconfirmedUnlistedSentence("WEB")).toBe(
      "Taska couldn’t confirm that the deletion of WEB started. A project leaves Projects as soon as its deletion starts, so it may already be under way.",
    );
    // Its «as soon as» is the art-director's wording and says when a project leaves the list, not when the deletion
    // ends — so it sits outside the list above, which keeps «soon» out as a promise of time.
    for (const word of ["tenant", "workspace", "limit", "reset", "free up", "minutes"]) {
      expect(unconfirmedUnlistedSentence("K").toLowerCase(), word).not.toContain(word);
    }
  });

  it("403: the company's state, the role, or a plain refusal", () => {
    const restricted = deletionRefusal(refused(403, "READ_ONLY", { reasons: ["OWNER_PAUSE"] }), "WEB", "Northwind");
    expect(restricted.after).toBe("company");
    expect(restricted.text).toMatch(/, so WEB was not deleted\.$/);
    expect(restricted.words).toBeNull();
    expect(deletionRefusal(refused(403, "READ_ONLY", { reasons: ["SOMETHING_NEW"] }), "WEB", "Northwind")).toMatchObject({
      after: "company",
      text: "WEB can’t be deleted right now.",
    });
    expect(deletionRefusal(refused(403, "SCOPE_DENIED"), "WEB", "Northwind")).toMatchObject({
      after: "role",
      text: "WEB was not deleted: only admins of this project or of Northwind can delete it.",
      words: null,
    });
    expect(deletionRefusal(refused(403, "SCOPE_DENIED"), "WEB", null).text).toBe("WEB was not deleted: only admins of this project or of this company can delete it.");
    expect(deletionRefusal(refused(403, "MFA_REQUIRED"), "WEB", null)).toMatchObject({ after: "refused", text: "WEB was not deleted.", words: "the server's words" });
  });

  it("404: the answer goes", () => {
    expect(deletionRefusal(refused(404, "RESOURCE_NOT_FOUND"), "WEB", null)).toMatchObject({
      after: "gone",
      text: "WEB no longer exists, or you no longer have access to it.",
      words: null,
    });
  });

  it("409: the key's conflict, or anything else in progress — PROJECT_DELETING is told by its status (A191)", () => {
    expect(deletionRefusal(refused(409, "IDEMPOTENCY_CONFLICT"), "WEB", null)).toMatchObject({
      after: "conflict",
      text: "Taska didn’t accept this request, so nothing new was started.",
    });
    for (const code of ["PROJECT_DELETING", "INVALID_STATE", undefined]) {
      expect(deletionRefusal(refused(409, code), "WEB", null), String(code)).toMatchObject({
        after: "busy",
        text: "WEB can’t be deleted right now: another change to it is still in progress.",
      });
    }
  });

  it("412: re-read, and the next press is a new request; 422: the field", () => {
    expect(deletionRefusal(refused(412, "VERSION_CONFLICT"), "WEB", null)).toMatchObject({
      after: "stale",
      text: "WEB was changed elsewhere after this window opened, so it was not deleted. Press Delete project again to delete it as it is now.",
      words: null,
    });
    expect(deletionRefusal(refused(422, "CONFIRMATION_REQUIRED"), "WEB", null)).toMatchObject({
      after: "mismatch",
      text: "Taska didn’t accept the key you typed, so WEB was not deleted.",
    });
  });

  it("the company closing says nothing of its own; anything else is a plain refusal with the request id", () => {
    expect(deletionRefusal(new WorkspaceClosedError(), "WEB", null).after).toBe("closed");
    expect(deletionRefusal(refused(403, "MEMBERSHIP_INACTIVE"), "WEB", null)).toMatchObject({ after: "closed", text: "" });
    expect(deletionRefusal(refused(400, "VALIDATION_FAILED"), "WEB", null)).toMatchObject({ after: "refused", text: "WEB was not deleted.", requestId: "rid-1" });
    expect(deletionRefusal(refused(428, "VERSION_CONFLICT"), "WEB", null).after).toBe("refused");
  });
});

describe("the line and its outcomes", () => {
  it("say the fact, the consequence and the end — never «was not deleted» for a failure", () => {
    expect(deletingFact("WEB")).toBe("WEB is being deleted.");
    expect(deletingConsequence("Northwind")).toBe(" It’s already hidden from everyone, and it still counts in Northwind’s usage until the deletion is done.");
    expect(manualReviewConsequence(null)).toBe(" Taska needs to check this deletion before it can finish. Until then it stays hidden and still counts in the company’s usage.");
    expect(unreadableSentence("WEB")).toBe("Taska can’t read how the deletion of WEB is going, so it can’t say whether it’s done.");
    expect(failedSentence("WEB")).toBe("Taska couldn’t finish deleting WEB. Some of its content may already be gone.");
    expect(failedDetail("DEPENDENCY_UNAVAILABLE")).toBe("DEPENDENCY_UNAVAILABLE · operation");
    expect(failedDetail(null)).toBe("FAILED · operation");
    expect(deletedStatus("WEB")).toBe("WEB was deleted.");
    expect(manualReviewStatus("WEB")).toBe("Taska needs to check the deletion of WEB before it can finish.");
  });
});
