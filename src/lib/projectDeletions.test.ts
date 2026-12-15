import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceClosedError } from "../api/errors";
import type { TenantOperation } from "../api/tenants";
import { POLL_LIMIT_MS } from "../screens/companySetupText";
import { ProjectDeletionStore, type DeletionOutcome, type ProjectDeletion, type ProjectDeletionEffects } from "./projectDeletions";

/*
 * The tab's record of its project deletions (TAS-531, DESIGN.md §4.53 R5–R7):
 * followed at §4.37's cadence, one read at a time, paused while hidden, stopped
 * after the window with «Check again», and each end said once.
 */

const WEB = "1b0d6a52-6f0e-4c1f-9f4f-0f3c8f0d2a11";
const OPERATION = "7a2c9d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";

const op = (state: string, failureCode: string | null = null): TenantOperation => ({
  id: OPERATION,
  type: "PROJECT_DELETE",
  state,
  createdAt: "2026-12-10T10:00:00Z",
  updatedAt: "2026-12-10T10:00:00Z",
  tenantId: "t",
  resourceId: WEB,
  failureCode,
});
const refused = (status: number, code: string) => Object.assign(new Error("words"), { status, code, requestId: "rid-read" });

let clock = 0;
let hidden = false;

function setup(answers: Array<TenantOperation | Error | Promise<TenantOperation>>) {
  const read = vi.fn(async () => {
    const next = answers.length > 1 ? answers.shift()! : answers[0];
    if (next instanceof Error) throw next;
    return next;
  });
  const effects = {
    read,
    accepted: vi.fn<(deletion: ProjectDeletion) => void>(),
    succeeded: vi.fn<(deletion: ProjectDeletion) => void>(),
    failed: vi.fn<(deletion: ProjectDeletion) => void>(),
  } satisfies ProjectDeletionEffects;
  const store = new ProjectDeletionStore(effects, () => clock);
  const outcomes: DeletionOutcome["kind"][] = [];
  store.onOutcome((outcome) => outcomes.push(outcome.kind));
  store.attach();
  return { store, read, effects, outcomes };
}

/** Moves the clock and the timers together, letting each read's answer land. */
async function advance(ms: number) {
  clock += ms;
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
  vi.useFakeTimers();
  clock = 1_000_000;
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a deletion followed", () => {
  it("is recorded at the 202, asks for focus on its line, and is read at 1, 2, 4, 8 s, then every 10 s", async () => {
    const { store, read, effects } = setup([op("RUNNING")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    expect(store.getSnapshot()).toMatchObject([{ projectId: WEB, projectKey: "WEB", phase: "running" }]);
    expect(effects.accepted).toHaveBeenCalledTimes(1);
    expect(store.wantsFocus(WEB)).toBe(true);
    expect(store.takeFocus(WEB)).toBe(true);
    expect(store.takeFocus(WEB)).toBe(false);

    expect(read).toHaveBeenCalledTimes(0);
    for (const [wait, reads] of [
      [1_000, 1],
      [2_000, 2],
      [4_000, 3],
      [8_000, 4],
      [10_000, 5],
      [10_000, 6],
    ] as const) {
      await advance(wait - 1);
      expect(read).toHaveBeenCalledTimes(reads - 1);
      await advance(1);
      expect(read).toHaveBeenCalledTimes(reads);
    }
  });

  it("SUCCEEDED: the line goes, the end is said once, and the company is read again", async () => {
    const { store, effects, outcomes } = setup([op("RUNNING"), op("SUCCEEDED")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    await advance(1_000);
    expect(store.getSnapshot()).toHaveLength(1);
    await advance(2_000);
    expect(store.getSnapshot()).toEqual([]);
    expect(outcomes).toEqual(["succeeded"]);
    expect(effects.succeeded).toHaveBeenCalledTimes(1);
    expect(store.wantsFocus(WEB)).toBe(false);
  });

  it("a replay of a finished deletion is its end at once", () => {
    const { store, outcomes, effects } = setup([op("SUCCEEDED")]);
    store.begin(WEB, "WEB", op("SUCCEEDED"));
    expect(store.getSnapshot()).toEqual([]);
    expect(outcomes).toEqual(["succeeded"]);
    expect(effects.accepted).toHaveBeenCalledTimes(1);
  });

  it("FAILED: the line becomes the failure, said once; it goes when /projects that showed it is left", async () => {
    const { store, effects, outcomes } = setup([op("FAILED", "DEPENDENCY_UNAVAILABLE")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    await advance(1_000);
    expect(store.getSnapshot()).toMatchObject([{ phase: "failed", operation: { failureCode: "DEPENDENCY_UNAVAILABLE" } }]);
    expect(outcomes).toEqual(["failed"]);
    expect(effects.failed).toHaveBeenCalledTimes(1);
    // Not shown yet: leaving /projects keeps it.
    store.releaseShown();
    expect(store.getSnapshot()).toHaveLength(1);
    store.markShown(WEB);
    store.releaseShown();
    expect(store.getSnapshot()).toEqual([]);
  });

  it("MANUAL_REVIEW: an end, not followed, said once", async () => {
    const { store, read, outcomes } = setup([op("MANUAL_REVIEW", "INVALID_STATE")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    await advance(1_000);
    expect(store.getSnapshot()).toMatchObject([{ phase: "manual-review" }]);
    expect(outcomes).toEqual(["manual-review"]);
    await advance(60_000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("RUNNING with a failureCode is a retry, followed and not said", async () => {
    const { store, outcomes } = setup([op("RUNNING", "DEPENDENCY_UNAVAILABLE")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    await advance(1_000);
    expect(store.getSnapshot()).toMatchObject([{ phase: "running" }]);
    expect(outcomes).toEqual([]);
  });
});

describe("one read at a time", () => {
  it("a return to the tab while a read is out adds none", async () => {
    let resolve: (value: TenantOperation) => void = () => undefined;
    const pending = new Promise<TenantOperation>((done) => (resolve = done));
    const { store, read } = setup([pending, op("RUNNING")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    await advance(1_000);
    expect(read).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event("visibilitychange"));
    await advance(30_000);
    expect(read).toHaveBeenCalledTimes(1);
    resolve(op("RUNNING"));
    await advance(0);
    await advance(2_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("paused while the tab is hidden, and read once on return", async () => {
    const { store, read } = setup([op("RUNNING")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    hidden = true;
    await advance(60_000);
    expect(read).toHaveBeenCalledTimes(0);
    hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await advance(0);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("nothing more is read once the company's tree is gone", async () => {
    const { store, read } = setup([op("RUNNING")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    store.detach();
    await advance(60_000);
    expect(read).toHaveBeenCalledTimes(0);
    // StrictMode's rehearsal: attached again, followed again.
    store.attach();
    await advance(1_000);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe("the window", () => {
  it("stops after five minutes with «Check again»; a check that finds it running follows it for another window, focus on the line", async () => {
    const { store, read } = setup([op("RUNNING")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    store.takeFocus(WEB);
    await advance(POLL_LIMIT_MS + 10_000);
    expect(store.getSnapshot()).toMatchObject([{ phase: "stopped" }]);
    const reads = read.mock.calls.length;
    await advance(60_000);
    expect(read).toHaveBeenCalledTimes(reads);

    store.checkAgain(WEB);
    expect(store.getSnapshot()).toMatchObject([{ phase: "stopped", checking: true }]);
    // A second press while the first is out sends nothing.
    store.checkAgain(WEB);
    await advance(0);
    expect(read).toHaveBeenCalledTimes(reads + 1);
    expect(store.getSnapshot()).toMatchObject([{ phase: "running", checking: false }]);
    expect(store.takeFocus(WEB)).toBe(true);
    await advance(1_000);
    expect(read).toHaveBeenCalledTimes(reads + 2);
  });

  it("a check that finds it done ends it", async () => {
    const answers = [op("RUNNING")];
    const { store, outcomes } = setup(answers);
    store.begin(WEB, "WEB", op("RUNNING"));
    await advance(POLL_LIMIT_MS + 10_000);
    answers[0] = op("SUCCEEDED");
    store.checkAgain(WEB);
    await advance(0);
    expect(store.getSnapshot()).toEqual([]);
    expect(outcomes).toEqual(["succeeded"]);
  });
});

describe("a read that fails", () => {
  it("without an answer is tried again at the next tick, quietly", async () => {
    const { store, read } = setup([new TypeError("Failed to fetch"), op("RUNNING")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    await advance(1_000);
    expect(store.getSnapshot()).toMatchObject([{ phase: "running" }]);
    await advance(2_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("refused (400, 403, 404, a code outside the dictionary) concludes nothing: «Check again», with the request id", async () => {
    for (const error of [refused(404, "OPERATION_NOT_FOUND"), refused(403, "SCOPE_DENIED"), refused(400, "VALIDATION_FAILED")]) {
      const { store, read, outcomes } = setup([error, op("RUNNING")]);
      store.begin(WEB, "WEB", op("RUNNING"));
      await advance(1_000);
      expect(store.getSnapshot()).toMatchObject([{ phase: "unreadable", requestId: "rid-read" }]);
      expect(outcomes).toEqual([]);
      await advance(60_000);
      expect(read).toHaveBeenCalledTimes(1);
      store.checkAgain(WEB);
      await advance(0);
      expect(store.getSnapshot()).toMatchObject([{ phase: "running", requestId: null }]);
      store.detach();
    }
  });

  it("marks a 404 RESOURCE_NOT_FOUND as an operation no longer there, and no other refusal (TAS-592, §4.59 R9)", async () => {
    for (const [error, notFound] of [
      [refused(404, "RESOURCE_NOT_FOUND"), true],
      [refused(404, "OPERATION_NOT_FOUND"), false],
      [refused(403, "SCOPE_DENIED"), false],
    ] as const) {
      const { store } = setup([error, op("RUNNING")]);
      store.begin(WEB, "WEB", op("RUNNING"));
      await advance(1_000);
      expect(store.getSnapshot()).toMatchObject([{ phase: "unreadable", notFound }]);
      store.detach();
    }
  });
});

describe("a read the session dropped (WorkspaceClosedError) while the company is still here", () => {
  it("does not freeze the line: the next read comes at the usual cadence, and the window still ends it", async () => {
    const { store, read } = setup([new WorkspaceClosedError(), op("RUNNING")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    await advance(1_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toMatchObject([{ phase: "running", checking: false }]);
    // The second read is the cadence's second step (2 s), not a new window's first.
    await advance(1_999);
    expect(read).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(read).toHaveBeenCalledTimes(2);
    // Every read dropped the same way: still followed until the window ends, then «Check again».
    const dropped = setup([new WorkspaceClosedError()]);
    store.detach();
    dropped.store.begin(WEB, "WEB", op("RUNNING"));
    await advance(POLL_LIMIT_MS + 10_000);
    expect(dropped.store.getSnapshot()).toMatchObject([{ phase: "stopped", checking: false }]);
    dropped.store.detach();
  });

  it("a «Check again» it catches ends — no longer in flight, and pressable again", async () => {
    const answers: Array<TenantOperation | Error> = [op("RUNNING")];
    const { store, read } = setup(answers);
    store.begin(WEB, "WEB", op("RUNNING"));
    await advance(POLL_LIMIT_MS + 10_000);
    expect(store.getSnapshot()).toMatchObject([{ phase: "stopped" }]);
    answers[0] = new WorkspaceClosedError();
    store.checkAgain(WEB);
    expect(store.getSnapshot()).toMatchObject([{ checking: true }]);
    await advance(0);
    expect(store.getSnapshot()).toMatchObject([{ phase: "stopped", checking: false }]);
    const reads = read.mock.calls.length;
    answers[0] = op("RUNNING");
    store.checkAgain(WEB);
    await advance(0);
    expect(read).toHaveBeenCalledTimes(reads + 1);
    expect(store.getSnapshot()).toMatchObject([{ phase: "running", checking: false }]);
  });

  it("a company really gone detaches, and nothing is read after", async () => {
    const { store, read } = setup([new WorkspaceClosedError(), op("RUNNING")]);
    store.begin(WEB, "WEB", op("RUNNING"));
    await advance(1_000);
    store.detach();
    await advance(60_000);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe("the open intent (R4)", () => {
  it("is kept per project until the 202 replaces it", () => {
    const { store } = setup([op("RUNNING")]);
    expect(store.intent(WEB)).toBeNull();
    store.setIntent(WEB, { version: "4", keyText: "WEB", key: "k", open: true });
    expect(store.intent(WEB)).toMatchObject({ key: "k", open: true });
    store.begin(WEB, "WEB", op("RUNNING"));
    expect(store.intent(WEB)).toBeNull();
    store.setIntent(WEB, { version: "4", keyText: "WEB", key: "k2", open: true });
    store.setIntent(WEB, null);
    expect(store.intent(WEB)).toBeNull();
  });
});
