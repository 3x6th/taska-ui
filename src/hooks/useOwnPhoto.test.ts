import { describe, expect, it } from "vitest";
import { failedConfirmOutcome } from "./useOwnPhoto";

/*
 * What a refused avatar confirm left on the server (TAS-507, DESIGN.md §5.9
 * «Confirm отказал»): `["me"]` when the file was chosen against the one
 * re-read the refusal costs, by the avatar's id. The first case that fits
 * wins: saved, not saved, unknown with nothing to show, unknown.
 */

/** A profile read that carried a photo. */
const photo = (id: string) => ({ avatarId: id, avatarUnavailable: false });
/** A profile read that carried `avatar: null` and said "none". */
const none = { avatarId: null, avatarUnavailable: false };
/** A profile read whose own avatar read failed: `avatar: null, avatarUnavailable: true`. */
const unreadable = { avatarId: null, avatarUnavailable: true };
/** A gateway older than TAS-223: no avatar field, no flag. */
const fieldless = {};

describe("failedConfirmOutcome", () => {
  describe("saved — say nothing, draw the new photo", () => {
    it("the answer's photo has another id than the one held when the file was chosen", () => {
      expect(failedConfirmOutcome(photo("old"), photo("new"))).toBe("saved");
    });

    it("there was no photo when the file was chosen, and now there is one", () => {
      expect(failedConfirmOutcome(none, photo("new"))).toBe("saved");
    });

    it("an absent flag on the snapshot is not a failed read: no photo is still comparable", () => {
      expect(failedConfirmOutcome({ avatarId: null }, photo("new"))).toBe("saved");
    });
  });

  describe("not saved — the confirm's own sentence and words", () => {
    it("the answer holds the same photo as before", () => {
      expect(failedConfirmOutcome(photo("old"), photo("old"))).toBe("not-saved");
    });

    it("the answer holds no photo, whatever there was before", () => {
      expect(failedConfirmOutcome(none, none)).toBe("not-saved");
      expect(failedConfirmOutcome(photo("old"), none)).toBe("not-saved");
      expect(failedConfirmOutcome(unreadable, none)).toBe("not-saved");
      expect(failedConfirmOutcome(fieldless, none)).toBe("not-saved");
      expect(failedConfirmOutcome(undefined, none)).toBe("not-saved");
    });

    it("an answer without the flag but with `avatar: null` is still no photo", () => {
      expect(failedConfirmOutcome(photo("old"), { avatarId: null })).toBe("not-saved");
    });
  });

  describe("unknown, nothing to show — the answer's own avatar read failed", () => {
    it("whatever the snapshot held", () => {
      expect(failedConfirmOutcome(photo("old"), unreadable)).toBe("unknown-unshown");
      expect(failedConfirmOutcome(none, unreadable)).toBe("unknown-unshown");
      expect(failedConfirmOutcome(unreadable, unreadable)).toBe("unknown-unshown");
      expect(failedConfirmOutcome(fieldless, unreadable)).toBe("unknown-unshown");
    });

    it("also on an answer that carries the flag without the avatar field", () => {
      expect(failedConfirmOutcome(photo("old"), { avatarUnavailable: true })).toBe("unknown-unshown");
    });
  });

  describe("unknown — the cache keeps what it holds", () => {
    it("the re-read failed", () => {
      expect(failedConfirmOutcome(photo("old"), null)).toBe("unknown");
      expect(failedConfirmOutcome(none, null)).toBe("unknown");
      expect(failedConfirmOutcome(undefined, null)).toBe("unknown");
    });

    it("the answer carried no avatar field", () => {
      expect(failedConfirmOutcome(photo("old"), fieldless)).toBe("unknown");
      expect(failedConfirmOutcome(none, fieldless)).toBe("unknown");
      expect(failedConfirmOutcome(none, { avatarUnavailable: false })).toBe("unknown");
    });
  });

  describe("unknown — the cache takes the answer's photo, which has nothing to be compared with", () => {
    it("the snapshot's own read had failed", () => {
      expect(failedConfirmOutcome(unreadable, photo("new"))).toBe("unknown");
    });

    it("the snapshot carried no avatar field, or there was none", () => {
      expect(failedConfirmOutcome(fieldless, photo("new"))).toBe("unknown");
      expect(failedConfirmOutcome(undefined, photo("new"))).toBe("unknown");
    });
  });
});
