import { describe, expect, it } from "vitest";
import { ApiError } from "../api/rest/RestTaskaApi";
import { retryAfterSeconds } from "./retryAfter";

describe("retryAfterSeconds", () => {
  it("reads the 429's wait from details as a whole positive number, and only from there", () => {
    const refusal = (details: Record<string, string> | null) =>
      new ApiError("Invitation was sent recently; try again later", "RESOURCE_EXHAUSTED", 429, "req", undefined, details);

    expect(retryAfterSeconds(refusal({ retryAfterSeconds: "42" }))).toBe(42);
    const unreadable: (Record<string, string> | null)[] = [
      null,
      {},
      { retryAfterSeconds: "0" },
      { retryAfterSeconds: "4.5" },
      { retryAfterSeconds: "soon" },
    ];
    for (const details of unreadable) {
      expect(retryAfterSeconds(refusal(details))).toBeNull();
    }
  });
});
