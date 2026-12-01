import { describe, expect, it, vi } from "vitest";
import { WorkspaceClosedError, apiErrorFacts } from "../../api/errors";
import { AccountRequestVoidedError, resendOnceIfVoided } from "./accountRequests";

/* `/account`'s writes when the tab's company closes while one is out (TAS-509, release-reviewer B1). */

describe("resendOnceIfVoided", () => {
  it("answers the first send, sending nothing more", async () => {
    const send = vi.fn().mockResolvedValue("done");
    await expect(resendOnceIfVoided(send)).resolves.toBe("done");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends once more after a voided answer, and answers that", async () => {
    const send = vi.fn().mockRejectedValueOnce(new WorkspaceClosedError()).mockResolvedValueOnce("done");
    await expect(resendOnceIfVoided(send)).resolves.toBe("done");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("a second void is a plain error with nothing of the server's, which reaches a rollback", async () => {
    const send = vi.fn().mockRejectedValue(new WorkspaceClosedError());
    const error = await resendOnceIfVoided(send).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(AccountRequestVoidedError);
    expect(error).not.toBeInstanceOf(WorkspaceClosedError);
    expect(apiErrorFacts(error)).toEqual({ message: null, requestId: null, status: null, code: null, details: null });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("any other failure, of either send, is that failure — never resent", async () => {
    const refused = Object.assign(new Error("Unavailable"), { status: 503 });
    const first = vi.fn().mockRejectedValue(refused);
    await expect(resendOnceIfVoided(first)).rejects.toBe(refused);
    expect(first).toHaveBeenCalledTimes(1);
    const second = vi.fn().mockRejectedValueOnce(new WorkspaceClosedError()).mockRejectedValueOnce(refused);
    await expect(resendOnceIfVoided(second)).rejects.toBe(refused);
    expect(second).toHaveBeenCalledTimes(2);
  });
});
