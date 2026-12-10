import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi } from "../api/TaskaApi";
import type { IssueWorklog, IssueWorklogPage } from "../domain/types";
import { addDays, formatWorkDate, localDateOnly } from "../lib/worklog";
import { IssueWorklogSection } from "./IssueWorklogSection";

/**
 * What the section does with answers the mock never gives: a write the server
 * refuses (the optimistic row has to go back), and the gateway's
 * static-resource 404 of a gateway that does not serve the route.
 */
const PROJECT = "p-1";
const ISSUE = "i-1";
const ANNA = "u-anna";

const { fakeApi, state } = vi.hoisted(() => {
  const state = {
    worklogs: [] as IssueWorklog[],
    /** What the server states beside the entries, when a test needs other than the truth. */
    totalCount: undefined as number | null | undefined,
    hasMore: undefined as boolean | null | undefined,
    /** The list's `latestWorkDate` (TAS-564 B11); `null` — not stated. */
    latestWorkDate: null as string | null,
    listFailure: null as Error | null,
    /** A failure for every page past the first. */
    nextPageFailure: null as Error | null,
    /** The page reads, in order. */
    pageReads: [] as { page?: number; pageSize?: number }[],
    writeFailure: null as Error | null,
    updates: [] as unknown[],
    /** Each edit's and delete's `expectedVersion` (`If-Match`), in order (§4.56 S9). */
    versions: [] as (number | null)[],
    /** Each write's `Idempotency-Key`, in order (TAS-556). */
    keys: [] as string[],
    /** What a write answers with, author left out unless a test says otherwise. */
    updateAnswer: null as IssueWorklog | null,
    /** Every read after the first never answers: what is drawn is what the section put in the cache. */
    rereadsHeld: false,
    /** Every read after the first answers once this settles, with what `state` says then. */
    rereadGate: null as Promise<void> | null,
  };
  const api = {
    // `GET /meta` (TAS-173), answered with no dictionaries: every reader then
    // uses the build's own words and sets, which is what these tests are about.
    getMeta: async () => ({ issueTypes: null, priorities: null, linkTypes: null, notificationTypes: null, userStatuses: null }),
    // The server's paging (backend TAS-421): `state.worklogs` in its order, a
    // page at a time, with the count and `hasMore` it states.
    listIssueWorklogs: async (_p: string, _i: string, params: { page?: number; pageSize?: number } = {}) => {
      state.pageReads.push(params);
      if (state.rereadsHeld && state.pageReads.length > 1) return new Promise<IssueWorklogPage>(() => {});
      if (state.rereadGate && state.pageReads.length > 1) await state.rereadGate;
      if (state.listFailure) throw state.listFailure;
      const page = params.page ?? 0;
      const pageSize = params.pageSize ?? 20;
      if (page > 0 && state.nextPageFailure) throw state.nextPageFailure;
      const items = state.worklogs.slice(page * pageSize, page * pageSize + pageSize);
      return {
        items,
        page,
        pageSize,
        totalCount: state.totalCount === undefined ? state.worklogs.length : state.totalCount,
        hasMore: state.hasMore === undefined ? page * pageSize + items.length < state.worklogs.length : state.hasMore,
        maxFutureDays: 1,
        latestWorkDate: state.latestWorkDate,
      } satisfies IssueWorklogPage;
    },
    addIssueWorklog: async (_p: string, _i: string, _input: unknown, key: string) => {
      state.keys.push(key);
      if (state.writeFailure) throw state.writeFailure;
      throw new Error("not used");
    },
    updateIssueWorklog: async (_p: string, _i: string, _w: string, input: unknown, version: number | null, key: string) => {
      state.keys.push(key);
      state.versions.push(version);
      state.updates.push(input);
      if (state.writeFailure) throw state.writeFailure;
      if (state.updateAnswer) return state.updateAnswer;
      throw new Error("not used");
    },
    deleteIssueWorklog: async (_p: string, _i: string, _w: string, version: number | null, key: string) => {
      state.keys.push(key);
      state.versions.push(version);
      if (state.writeFailure) throw state.writeFailure;
    },
  };
  return { fakeApi: api as unknown as TaskaApi, state };
});

vi.mock("../api/client", () => ({ taskaApi: fakeApi }));

const entry: IssueWorklog = {
  id: "w-1",
  issueId: ISSUE,
  projectId: PROJECT,
  authorUserId: ANNA,
  spentMinutes: 45,
  workDate: "2026-06-13",
  comment: "Pairing",
  createdAt: "2026-06-13T09:00:00Z",
  updatedAt: "2026-06-13T09:00:00Z",
  version: 3,
};

const refusal = (message: string, status: number, code: string) =>
  Object.assign(new Error(message), { status, code, requestId: "req-251" });

function renderSection(props: Partial<{ canLog: boolean; isProjectAdmin: boolean; timeSpentMinutes: number | null }> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <IssueWorklogSection
        canLog={props.canLog ?? true}
        currentUserId={ANNA}
        isProjectAdmin={props.isProjectAdmin ?? true}
        issueId={ISSUE}
        prefetched={false}
        projectId={PROJECT}
        userById={new Map([[ANNA, { id: ANNA, displayName: "Anna Ivanova" }]])}
        writeScope={`issue-write:${ISSUE}`}
        // The issue's own total (backend TAS-431): the seeded entry's 45m unless a test says otherwise.
        timeSpentMinutes={props.timeSpentMinutes === undefined ? 45 : props.timeSpentMinutes}
      />
    </QueryClientProvider>,
  );
}

describe("the work log section", () => {
  beforeEach(() => {
    state.worklogs = [entry];
    state.totalCount = undefined;
    state.hasMore = undefined;
    state.latestWorkDate = null;
    state.listFailure = null;
    state.nextPageFailure = null;
    state.pageReads = [];
    state.writeFailure = null;
    state.updates = [];
    state.keys = [];
    state.versions = [];
    state.updateAnswer = null;
    state.rereadsHeld = false;
    state.rereadGate = null;
  });

  it("says the gateway does not serve work logs yet, and offers no form, on the static-resource 404", async () => {
    state.listFailure = refusal("No static resource api/v1/projects/p-1/issues/i-1/worklogs.", 404, "NOT_FOUND");
    renderSection();

    expect(await screen.findByText("This gateway does not serve work logs yet.")).toBeVisible();
    expect(screen.queryByText("No work logged yet")).toBeNull();
    expect(screen.queryByText("The work log could not be loaded.")).toBeNull();
    expect(screen.queryByRole("form", { name: "Log work" })).toBeNull();
  });

  it("says a failed read in the panel's one error box, with the server's words and the request id", async () => {
    // A refusal, so the read is not asked twice (`issueWorklogsOptions`).
    state.listFailure = refusal("Not allowed role", 403, "PERMISSION_DENIED");
    renderSection();

    // `ErrorNote` since TAS-192 — the box every write refusal in the panel
    // uses — rather than the screen-level banner, so the panel has one look.
    const sentence = await screen.findByText("The work log could not be loaded. Not allowed role");
    expect(sentence.closest(".error-note")).not.toBeNull();
    expect(document.querySelector(".api-notice")).toBeNull();
    expect(screen.getByText("req-251")).toBeVisible();
    // State on opening, not an answer to an action: no live region, as the
    // comments' read failure has none.
    expect(sentence.closest("[role='status'], [role='alert'], [aria-live]")).toBeNull();
  });

  it("closes a Delete question on Esc from the Delete that asked, and gives it focus", async () => {
    renderSection();
    const remove = await screen.findByRole("button", { name: /^Delete 45m logged/ });
    fireEvent.click(remove);
    expect(screen.getByRole("button", { name: "Delete entry" })).toBeVisible();

    // Shift+Tab from Cancel lands on the Delete that opened the strip; Esc there
    // has to close it as it does from inside the strip.
    remove.focus();
    fireEvent.keyDown(remove, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Delete entry" })).toBeNull();
    expect(remove).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(remove).toHaveFocus());

    // And from inside it, as before.
    fireEvent.click(remove);
    fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Delete entry" })).toBeNull();
    await waitFor(() => expect(remove).toHaveFocus());
  });

  it("takes a refused add back off the list and puts the entry back in the boxes", async () => {
    state.writeFailure = refusal("Not allowed role", 403, "PERMISSION_DENIED");
    renderSection();
    await screen.findByText("Pairing");

    const form = screen.getByRole("form", { name: "Log work" });
    fireEvent.change(within(form).getByLabelText("Time spent"), { target: { value: "2h" } });
    fireEvent.click(within(form).getByRole("button", { name: "Log work" }));

    expect(await screen.findByText("Your work log entry was not saved. Not allowed role")).toBeVisible();
    await waitFor(() => expect(document.querySelectorAll(".worklog-row")).toHaveLength(1));
    expect(within(form).getByLabelText("Time spent")).toHaveValue("2h");
    expect(screen.getByText("req-251")).toBeVisible();
  });

  // TAS-564 B11 as §4.57 R14 rules it: the cap is the earlier of the reader's today and latestWorkDate.
  it("caps the date box at today when the list states no latestWorkDate, or a later one — grace days are not offered", async () => {
    const today = localDateOnly();
    renderSection();
    await screen.findByText("Pairing");
    expect(within(screen.getByRole("form", { name: "Log work" })).getByLabelText("Date")).toHaveAttribute("max", today);
    cleanup();

    state.latestWorkDate = addDays(today, 1);
    renderSection();
    await screen.findByText("Pairing");
    const form = screen.getByRole("form", { name: "Log work" });
    const date = within(form).getByLabelText("Date");
    expect(date).toHaveAttribute("max", today);
    expect(date).toHaveValue(today);
    fireEvent.change(within(form).getByLabelText("Time spent"), { target: { value: "1h" } });
    fireEvent.change(date, { target: { value: addDays(today, 1) } });
    fireEvent.click(within(form).getByRole("button", { name: "Log work" }));
    expect(await within(form).findByText("Work cannot be logged for a day that has not come yet.")).toBeVisible();
  });

  it("caps the date box at a latestWorkDate before today: its max, a new entry's day, and the sentence that names it", async () => {
    const today = localDateOnly();
    const yesterday = addDays(today, -1);
    state.latestWorkDate = yesterday;
    renderSection();
    await screen.findByText("Pairing");
    const form = screen.getByRole("form", { name: "Log work" });
    const date = within(form).getByLabelText("Date");
    expect(date).toHaveAttribute("max", yesterday);
    // A new entry's day follows the cap once the list states it.
    await waitFor(() => expect(date).toHaveValue(yesterday));
    fireEvent.change(within(form).getByLabelText("Time spent"), { target: { value: "1h" } });
    fireEvent.change(date, { target: { value: today } });
    fireEvent.click(within(form).getByRole("button", { name: "Log work" }));
    expect(await within(form).findByText(`Taska accepts work up to ${formatWorkDate(yesterday)} right now. Choose that day or an earlier one.`)).toBeVisible();
    fireEvent.change(date, { target: { value: yesterday } });
    expect(within(form).queryByText(/Taska accepts work up to/)).toBeNull();
  });

  it("a refused day reads the list again, and the cap follows the server's latestWorkDate (§4.57 R14)", async () => {
    const today = localDateOnly();
    const yesterday = addDays(today, -1);
    state.writeFailure = Object.assign(new Error("Invalid request parameters"), {
      status: 400,
      code: "INVALID_ARGUMENT",
      details: { code: "INVALID_WORK_DATE" },
    });
    renderSection();
    await screen.findByText("Pairing");
    const reads = state.pageReads.length;
    let release = () => {};
    state.rereadGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const form = screen.getByRole("form", { name: "Log work" });
    const date = within(form).getByLabelText("Date");
    expect(date).toHaveAttribute("max", today);
    // The server's day moved back meanwhile.
    state.latestWorkDate = yesterday;
    fireEvent.change(within(form).getByLabelText("Time spent"), { target: { value: "2h" } });
    fireEvent.click(within(form).getByRole("button", { name: "Log work" }));
    await waitFor(() => expect(date).toHaveAccessibleDescription("Taska didn’t accept this date. Choose an earlier day."));
    expect(date).toHaveValue(today);
    release();
    await waitFor(() => expect(date).toHaveAttribute("max", yesterday));
    expect(state.pageReads.length).toBe(reads + 1);
    // The entry was on the day it was given, so it follows the cap — and the refusal of the day it left goes
    // with it: no «didn't accept» beside a day Taska takes (release-reviewer N3).
    expect(date).toHaveValue(yesterday);
    expect(date).not.toHaveAttribute("aria-invalid");
    expect(within(form).queryByText(/didn’t accept this date/)).toBeNull();
    expect(within(form).getByLabelText("Time spent")).toHaveValue("2h");
  });

  it("a refused day the reader chose stays, with its refusal, when the cap moves (§4.57 R14)", async () => {
    const today = localDateOnly();
    state.writeFailure = Object.assign(new Error("Invalid request parameters"), {
      status: 400,
      code: "INVALID_ARGUMENT",
      details: { code: "INVALID_WORK_DATE" },
    });
    renderSection();
    await screen.findByText("Pairing");
    let release = () => {};
    state.rereadGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const form = screen.getByRole("form", { name: "Log work" });
    const date = within(form).getByLabelText("Date");
    state.latestWorkDate = addDays(today, -1);
    fireEvent.change(within(form).getByLabelText("Time spent"), { target: { value: "2h" } });
    fireEvent.change(date, { target: { value: "2026-06-01" } });
    fireEvent.click(within(form).getByRole("button", { name: "Log work" }));
    await waitFor(() => expect(date).toHaveAccessibleDescription("Taska didn’t accept this date. Choose an earlier day."));
    release();
    await waitFor(() => expect(date).toHaveAttribute("max", addDays(today, -1)));
    expect(date).toHaveValue("2026-06-01");
    expect(date).toHaveAttribute("aria-invalid", "true");
    expect(date).toHaveAccessibleDescription("Taska didn’t accept this date. Choose an earlier day.");
  });

  it("a refused day is the date box's: its sentence under Date, focused, and no notice (§4.54, TAS-556)", async () => {
    state.writeFailure = Object.assign(new Error("Invalid request parameters"), {
      status: 400,
      code: "INVALID_ARGUMENT",
      requestId: "req-date",
      details: { code: "INVALID_WORK_DATE" },
    });
    renderSection();
    await screen.findByText("Pairing");
    const form = screen.getByRole("form", { name: "Log work" });
    fireEvent.change(within(form).getByLabelText("Time spent"), { target: { value: "2h" } });
    fireEvent.click(within(form).getByRole("button", { name: "Log work" }));

    const date = within(form).getByLabelText("Date");
    await waitFor(() => expect(date).toHaveAccessibleDescription("Taska didn’t accept this date. Choose an earlier day."));
    expect(date).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(date).toHaveFocus());
    expect(screen.queryByText(/was not saved/)).toBeNull();
    expect(screen.queryByText("req-date")).toBeNull();
    expect(within(form).getByLabelText("Time spent")).toHaveValue("2h");
    // Another day clears it.
    fireEvent.change(date, { target: { value: "2026-06-01" } });
    expect(date).not.toHaveAttribute("aria-invalid");
  });

  it("an edit's refused day reopens the editor with the sentence under its Date", async () => {
    state.writeFailure = Object.assign(new Error("Invalid request parameters"), { status: 400, code: "INVALID_ARGUMENT", details: { code: "INVALID_WORK_DATE" } });
    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: /^Edit 45m logged/ }));
    const editor = screen.getByRole("form", { name: /^Edit 45m logged/ });
    fireEvent.change(within(editor).getByLabelText("Time spent"), { target: { value: "1h" } });
    fireEvent.click(within(editor).getByRole("button", { name: "Save" }));
    const date = await waitFor(() => within(screen.getByRole("form", { name: /^Edit 45m logged/ })).getByLabelText("Date"));
    await waitFor(() => expect(date).toHaveAccessibleDescription("Taska didn’t accept this date. Choose an earlier day."));
    await waitFor(() => expect(date).toHaveFocus());
    expect(screen.queryByText(/was not saved/)).toBeNull();
  });

  it("each write carries a key: the same one when the same entry is sent again after no answer, a new one after a refusal (§4.54)", async () => {
    state.writeFailure = new TypeError("Failed to fetch");
    renderSection();
    await screen.findByText("Pairing");
    const form = screen.getByRole("form", { name: "Log work" });
    const send = async () => {
      fireEvent.change(within(form).getByLabelText("Time spent"), { target: { value: "2h" } });
      fireEvent.click(within(form).getByRole("button", { name: "Log work" }));
      await waitFor(() => expect(screen.getByText(/Your work log entry was not saved/)).toBeVisible());
    };
    await send();
    await send();
    expect(state.keys).toHaveLength(2);
    expect(state.keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(state.keys[1]).toBe(state.keys[0]);
    state.writeFailure = refusal("Not allowed role", 403, "PERMISSION_DENIED");
    await send();
    await send();
    expect(state.keys[2]).toBe(state.keys[0]);
    expect(state.keys[3]).not.toBe(state.keys[0]);
  });

  it("marks Log work aria-disabled while the duration is empty", async () => {
    renderSection();
    await screen.findByText("Pairing");
    const form = screen.getByRole("form", { name: "Log work" });
    const button = within(form).getByRole("button", { name: "Log work" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.change(within(form).getByLabelText("Time spent"), { target: { value: "2h" } });
    expect(button).not.toHaveAttribute("aria-disabled");
  });

  it("puts a refused delete back", async () => {
    state.writeFailure = refusal("Not allowed role", 403, "PERMISSION_DENIED");
    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: /^Delete 45m logged/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete entry" }));

    expect(await screen.findByText("The work log entry was not deleted. Not allowed role")).toBeVisible();
    expect(screen.getByText("Pairing")).toBeVisible();
  });

  it("sends nothing for an edit that changed nothing", async () => {
    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: /^Edit 45m logged/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("button", { name: "Save" })).toBeNull());
    expect(state.updates).toEqual([]);
  });

  it("puts a refused edit back and reopens the editor with what was typed", async () => {
    state.writeFailure = refusal("Worklog with id: w-1 not found", 404, "NOT_FOUND");
    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: /^Edit 45m logged/ }));
    const editor = screen.getByRole("form", { name: /^Edit 45m logged/ });
    fireEvent.change(within(editor).getByLabelText("Time spent"), { target: { value: "1h" } });
    fireEvent.click(within(editor).getByRole("button", { name: "Save" }));

    expect(await screen.findByText(/Your change to the work log entry was not saved/)).toBeVisible();
    expect(state.updates).toEqual([{ spentMinutes: 60 }]);
    expect(screen.getByText("45m logged")).toBeVisible();
    expect(within(screen.getByRole("form", { name: /^Edit 45m logged/ })).getByLabelText("Time spent")).toHaveValue("1h");
  });

  /*
   * DESIGN.md §4.56 S9 (TAS-562, develop `55021b13`): an edit and a delete
   * carry the entry's version, and the trusted profile's refusals are read by
   * `details.code` and said in the client's own words — never the server's
   * Russian message.
   */
  const trusted = (status: number, code: string, message: string, detailsCode: string) =>
    Object.assign(new Error(message), { status, code, requestId: "req-562", details: { code: detailsCode } });
  const editTo = async (value: string) => {
    fireEvent.click(await screen.findByRole("button", { name: /^Edit 45m logged/ }));
    const editor = screen.getByRole("form", { name: /^Edit 45m logged/ });
    fireEvent.change(within(editor).getByLabelText("Time spent"), { target: { value } });
    fireEvent.click(within(editor).getByRole("button", { name: "Save" }));
  };
  const deleteEntry = async () => {
    fireEvent.click(await screen.findByRole("button", { name: /^Delete 45m logged/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete entry" }));
  };

  it("an edit and a delete carry the version the list read; a version is part of the intent (§4.56 S9)", async () => {
    state.writeFailure = new TypeError("Failed to fetch");
    renderSection();
    await editTo("1h");
    await screen.findByText(/Your change to the work log entry was not saved/);
    fireEvent.click(within(screen.getByRole("form", { name: /^Edit 45m logged/ })).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(state.versions).toEqual([3, 3]));
    // The same entry at the same version after no answer: the same key.
    expect(state.keys[1]).toBe(state.keys[0]);
  });

  it("the same change at another version is another intent: after no answer, a re-read with a new version sends a new key", async () => {
    state.writeFailure = new TypeError("Failed to fetch");
    renderSection();
    await screen.findByRole("button", { name: /^Edit 45m logged/ });
    // Changed elsewhere while the change was out: the re-read after no answer brings it.
    state.worklogs = [{ ...entry, spentMinutes: 50, version: 4 }];
    await editTo("1h");
    await screen.findByText(/Your change to the work log entry was not saved/);
    const editor = await screen.findByRole("form", { name: /^Edit 50m logged/ });
    fireEvent.click(within(editor).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(state.versions).toEqual([3, 4]));
    // Same entry, same change: only the version differs, and it alone makes a new intent.
    expect(state.updates).toEqual([{ spentMinutes: 60 }, { spentMinutes: 60 }]);
    expect(state.keys[1]).not.toBe(state.keys[0]);
  });

  it("an edit refused as changed elsewhere keeps the draft, says so in its own words, and puts the caret at the end of Time spent", async () => {
    state.writeFailure = trusted(409, "ABORTED", "VERSION_CONFLICT", "VERSION_CONFLICT");
    renderSection();
    await editTo("1h");

    expect(await screen.findByText(/the entry was changed elsewhere after you opened it/)).toBeVisible();
    expect(screen.getByText("req-562")).toBeVisible();
    const box = within(screen.getByRole("form", { name: /^Edit 45m logged/ })).getByLabelText("Time spent");
    expect(box).toHaveValue("1h");
    await waitFor(() => expect(box).toHaveFocus());
    expect((box as HTMLInputElement).selectionStart).toBe(2);
    expect(screen.getByText("45m logged")).toBeVisible();
    expect(screen.queryByText(/VERSION_CONFLICT/)).toBeNull();
  });

  it("after a conflict Save waits for the list's re-read — in flight, a press sends nothing — then goes with the version it brought", async () => {
    state.writeFailure = trusted(409, "ABORTED", "VERSION_CONFLICT", "VERSION_CONFLICT");
    state.rereadsHeld = true;
    renderSection();
    await editTo("1h");
    await screen.findByText(/the entry was changed elsewhere after you opened it/);
    const save = within(screen.getByRole("form", { name: /^Edit 45m logged/ })).getByRole("button", { name: "Save" });
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(save).toHaveAttribute("data-busy", "true");
    fireEvent.click(save);
    expect(state.versions).toEqual([3]);
  });

  it("the re-read after a conflict brings the entry's new version, and the next Save carries it", async () => {
    state.writeFailure = trusted(409, "ABORTED", "VERSION_CONFLICT", "VERSION_CONFLICT");
    renderSection();
    await screen.findByRole("button", { name: /^Edit 45m logged/ });
    // Changed elsewhere after this list was read.
    state.worklogs = [{ ...entry, version: 4 }];
    await editTo("1h");
    await screen.findByText(/the entry was changed elsewhere after you opened it/);
    const save = within(screen.getByRole("form", { name: /^Edit 45m logged/ })).getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).not.toHaveAttribute("aria-disabled"));
    expect(save).not.toHaveAttribute("data-busy");
    state.writeFailure = null;
    state.updateAnswer = { ...entry, spentMinutes: 60, version: 5 };
    fireEvent.click(save);
    await waitFor(() => expect(state.versions).toEqual([3, 4]));
    // Another intent: another key.
    expect(state.keys[1]).not.toBe(state.keys[0]);
  });

  it("a re-read after a conflict that brings the refused version itself still releases Save, and the press sends that version", async () => {
    state.writeFailure = trusted(409, "ABORTED", "VERSION_CONFLICT", "VERSION_CONFLICT");
    let answerReread = () => {};
    state.rereadGate = new Promise<void>((resolve) => {
      answerReread = resolve;
    });
    renderSection();
    await editTo("1h");
    await screen.findByText(/the entry was changed elsewhere after you opened it/);
    const save = within(screen.getByRole("form", { name: /^Edit 45m logged/ })).getByRole("button", { name: "Save" });
    expect(save).toHaveAttribute("aria-disabled", "true");

    // A lagging read: the list answers with version 3 again, the one refused.
    answerReread();
    await waitFor(() => expect(save).not.toHaveAttribute("aria-disabled"));
    expect(save).not.toHaveAttribute("data-busy");
    fireEvent.click(save);
    await waitFor(() => expect(state.versions).toEqual([3, 3]));
  });

  it("after a conflict another write's own cache update is not the read Save waits for: it waits on for that write's re-read", async () => {
    state.writeFailure = trusted(409, "ABORTED", "VERSION_CONFLICT", "VERSION_CONFLICT");
    let answerReread = () => {};
    state.rereadGate = new Promise<void>((resolve) => {
      answerReread = resolve;
    });
    renderSection();
    await editTo("1h");
    await screen.findByText(/the entry was changed elsewhere after you opened it/);

    // An entry logged meanwhile: its write cancels the held re-read, draws its row, is refused, and reads the list again.
    const form = screen.getByRole("form", { name: "Log work" });
    fireEvent.change(within(form).getByLabelText("Time spent"), { target: { value: "2h" } });
    fireEvent.click(within(form).getByRole("button", { name: "Log work" }));
    await screen.findByText(/Your work log entry was not saved/);
    await waitFor(() => expect(state.pageReads).toHaveLength(3));
    const save = within(screen.getByRole("form", { name: /^Edit 45m logged/ })).getByRole("button", { name: "Save" });
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(save).toHaveAttribute("data-busy", "true");

    answerReread();
    await waitFor(() => expect(save).not.toHaveAttribute("aria-disabled"));
  });

  it("after a conflict a re-read that fails releases Save; the press goes with the refused version and the next conflict makes it wait again", async () => {
    state.writeFailure = trusted(409, "ABORTED", "VERSION_CONFLICT", "VERSION_CONFLICT");
    renderSection();
    await screen.findByRole("button", { name: /^Edit 45m logged/ });
    // The re-read the conflict starts is refused (a refusal: not asked twice).
    state.listFailure = refusal("Not allowed role", 403, "PERMISSION_DENIED");
    await editTo("1h");
    const sentence = await screen.findByText(/the entry was changed elsewhere after you opened it/);
    const readFailure = await screen.findByText("The work log could not be loaded. Not allowed role");

    const editor = screen.getByRole("form", { name: /^Edit 45m logged/ });
    const save = within(editor).getByRole("button", { name: "Save" });
    await waitFor(() => expect(save).not.toHaveAttribute("aria-disabled"));
    expect(save).not.toHaveAttribute("data-busy");
    // The conflict sentence stays; the read failure is said under it, not live, with its own id.
    expect(sentence).toBeVisible();
    expect(sentence.compareDocumentPosition(readFailure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(readFailure.closest("[aria-live]")).toBeNull();
    expect(screen.getByText("req-562")).toBeVisible();
    expect(screen.getByText("req-251")).toBeVisible();
    // The draft stays and focus does not move.
    const box = within(editor).getByLabelText("Time spent");
    expect(box).toHaveValue("1h");
    expect(box).toHaveFocus();

    // The list still holds the refused version: the press sends it and meets the conflict again.
    state.writeFailure = Object.assign(trusted(409, "ABORTED", "VERSION_CONFLICT", "VERSION_CONFLICT"), { requestId: "req-562-again" });
    state.rereadsHeld = true;
    fireEvent.click(save);
    await waitFor(() => expect(state.versions).toEqual([3, 3]));
    expect(await screen.findByText("req-562-again")).toBeVisible();
    const reopened = screen.getByRole("form", { name: /^Edit 45m logged/ });
    expect(within(reopened).getByLabelText("Time spent")).toHaveValue("1h");
    const waiting = within(reopened).getByRole("button", { name: "Save" });
    await waitFor(() => expect(waiting).toHaveAttribute("aria-disabled", "true"));
    expect(waiting).toHaveAttribute("data-busy", "true");
    fireEvent.click(waiting);
    expect(state.versions).toEqual([3, 3]);
  });

  it("an edit of an entry deleted elsewhere takes the row away, closes the editor and focuses the heading", async () => {
    state.rereadsHeld = true;
    state.writeFailure = trusted(404, "NOT_FOUND", "Запись не найдена или удалена", "RESOURCE_NOT_FOUND");
    renderSection();
    await editTo("1h");

    expect(await screen.findByText("Your change was not saved: the work log entry was deleted elsewhere.")).toBeVisible();
    expect(screen.queryByText("Pairing")).toBeNull();
    expect(screen.queryByRole("form", { name: /^Edit/ })).toBeNull();
    await waitFor(() => expect(screen.getByRole("heading", { name: /Work log/ })).toHaveFocus());
    expect(screen.queryByText(/Запись/)).toBeNull();
  });

  it("an edit refused as somebody else's entry puts the row back, closes the editor and focuses its Edit", async () => {
    state.writeFailure = trusted(403, "PERMISSION_DENIED", "Для изменения записи нужны права автора", "RESOURCE_AUTHOR_REQUIRED");
    renderSection();
    await editTo("1h");

    expect(await screen.findByText("Your change was not saved: only the entry’s author can change it.")).toBeVisible();
    expect(screen.getByText("45m logged")).toBeVisible();
    expect(screen.queryByRole("form", { name: /^Edit/ })).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: /^Edit 45m logged/ })).toHaveFocus());
    expect(screen.queryByText(/Для изменения/)).toBeNull();
  });

  it("after an author refusal, a re-read that takes the focused Edit away hands focus to the heading, not the page", async () => {
    state.writeFailure = trusted(403, "PERMISSION_DENIED", "Для изменения записи нужны права автора", "RESOURCE_AUTHOR_REQUIRED");
    let answerReread = () => {};
    state.rereadGate = new Promise<void>((resolve) => {
      answerReread = resolve;
    });
    // A MEMBER: Edit only on their own entries.
    renderSection({ isProjectAdmin: false });
    await editTo("1h");
    await screen.findByText("Your change was not saved: only the entry’s author can change it.");
    await waitFor(() => expect(screen.getByRole("button", { name: /^Edit 45m logged/ })).toHaveFocus());

    // The re-read says the entry is somebody else's: its Edit goes while it holds focus.
    state.worklogs = [{ ...entry, authorUserId: "u-boris" }];
    answerReread();
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Edit 45m logged/ })).toBeNull());
    await waitFor(() => expect(screen.getByRole("heading", { name: /Work log/ })).toHaveFocus());
    expect(screen.getByText("Your change was not saved: only the entry’s author can change it.")).toBeVisible();
  });

  it("a delete refused as changed elsewhere or somebody else's puts the row back with its own sentence", async () => {
    state.writeFailure = trusted(409, "ABORTED", "VERSION_CONFLICT", "VERSION_CONFLICT");
    renderSection();
    await deleteEntry();
    expect(
      await screen.findByText("This work log entry was not deleted: it was changed elsewhere after the list was loaded. The list now shows the latest version."),
    ).toBeVisible();
    expect(screen.getByText("Pairing")).toBeVisible();
    expect(state.versions).toEqual([3]);

    state.writeFailure = trusted(403, "PERMISSION_DENIED", "Для изменения записи нужны права автора", "RESOURCE_AUTHOR_REQUIRED");
    await deleteEntry();
    expect(await screen.findByText("This work log entry was not deleted: only its author can delete it.")).toBeVisible();
    expect(screen.getByText("Pairing")).toBeVisible();
  });

  it("a delete of an entry already deleted elsewhere leaves the row gone and says nothing", async () => {
    state.rereadsHeld = true;
    state.writeFailure = trusted(404, "NOT_FOUND", "Запись не найдена или удалена", "RESOURCE_NOT_FOUND");
    renderSection();
    await deleteEntry();

    await waitFor(() => expect(state.keys).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("Pairing")).toBeNull());
    expect(screen.queryByText(/was not deleted/)).toBeNull();
    expect(screen.getByRole("heading", { name: /Work log/ })).toHaveFocus();
  });

  it("offers a VIEWER no form and no row actions", async () => {
    renderSection({ canLog: false, isProjectAdmin: false });
    await screen.findByText("Pairing");
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  /** `count` entries, newest first, one a day back from Jun 30, by Anna. */
  const many = (count: number) =>
    Array.from({ length: count }, (_, index) => {
      const day = new Date(Date.UTC(2026, 5, 30 - index)).toISOString().slice(0, 10);
      return { ...entry, id: `w-${String(index).padStart(3, "0")}`, workDate: day, comment: `Entry ${index}`, spentMinutes: 30 };
    });
  const heading = () => screen.getByRole("heading", { name: /^Work log/ });

  // Backend TAS-421: the list is paged at 100 and the pill is the server's
  // count; backend TAS-431: the total is the issue's own, drawn on the first
  // page already (DESIGN.md §4.24).
  it("reads 100 a page, counts by the server, and draws the issue's total with only the first page read", async () => {
    state.worklogs = many(105);
    renderSection({ timeSpentMinutes: 3150 });

    await waitFor(() => expect(document.querySelectorAll(".worklog-row")).toHaveLength(100));
    expect(state.pageReads).toEqual([{ page: 0, pageSize: 100 }]);
    expect(heading().querySelector(".count-pill")).toHaveTextContent("105");
    expect(document.querySelector(".worklog-total")).toHaveTextContent("52h 30m logged");
    const foot = document.querySelector(".list-more") as HTMLElement;
    expect(foot.tagName).toBe("LI");
    expect(foot).toBe(document.querySelector(".worklog-list")?.lastElementChild);
    expect(within(foot).getByText("100 of 105 shown")).toBeVisible();
    const more = within(foot).getByRole("button", { name: "Show more work log entries" });
    expect(more).toHaveTextContent("Show more");
    expect(more).toHaveAccessibleDescription("100 of 105 shown");
  });

  it("appends the next page on Show more, focuses its first row, and draws no foot and the same total", async () => {
    state.worklogs = many(105);
    renderSection({ timeSpentMinutes: 3150 });
    const more = await screen.findByRole("button", { name: "Show more work log entries" });
    more.focus();
    fireEvent.click(more);

    await waitFor(() => expect(document.querySelectorAll(".worklog-row")).toHaveLength(105));
    expect(state.pageReads).toEqual([{ page: 0, pageSize: 100 }, { page: 1, pageSize: 100 }]);
    const first = screen.getByText("Entry 100").closest("li") as HTMLElement;
    await waitFor(() => expect(first).toHaveFocus());
    expect(first).toHaveAttribute("tabindex", "-1");
    expect(document.querySelector(".list-more")).toBeNull();
    expect(document.querySelector(".worklog-total")).toHaveTextContent("52h 30m logged");
    expect(heading().querySelector(".count-pill")).toHaveTextContent("105");
  });

  it("says a failed Show more in the notice slot with the request id, keeps the rows, and keeps focus on the button", async () => {
    state.worklogs = many(105);
    // A refusal, so the page is not asked twice (`issueWorklogsOptions`).
    state.nextPageFailure = refusal("Not allowed role", 403, "PERMISSION_DENIED");
    renderSection();
    const more = await screen.findByRole("button", { name: "Show more work log entries" });
    more.focus();
    fireEvent.click(more);

    expect(await screen.findByText("More work log entries could not be loaded. Not allowed role")).toBeVisible();
    expect(screen.getByText("req-251")).toBeVisible();
    expect(document.querySelectorAll(".worklog-row")).toHaveLength(100);
    expect(screen.queryByText(/The work log could not be loaded/)).toBeNull();
    expect(more).toHaveFocus();
    expect(screen.getByRole("button", { name: "Show more work log entries" })).toBeVisible();
  });

  it("names an unstated count Unknown, and never reads an unstated hasMore as complete", async () => {
    state.totalCount = null;
    state.hasMore = null;
    renderSection();

    await screen.findByText("Pairing");
    expect(heading().querySelector(".count-pill")).toHaveTextContent("unknown");
    expect(document.querySelector(".list-more")).toBeNull();
  });

  // Backend TAS-431 (§4.24): the total is the issue's `timeSpentMinutes`, never
  // a sum of the rows read — here one row of 45m on an issue with 10h logged.
  it("draws the issue's timeSpentMinutes as the total, not the rows' sum, and none when it is not stated", async () => {
    renderSection({ timeSpentMinutes: 600 });
    await screen.findByText("Pairing");
    expect(document.querySelector(".worklog-total")).toHaveTextContent("10h logged");
    cleanup();

    renderSection({ timeSpentMinutes: null });
    await screen.findByText("Pairing");
    expect(document.querySelector(".worklog-total")).toBeNull();
  });

  // Backend TAS-421: each row names its author — a former member by the
  // summary, then the member list, then Unknown (DESIGN.md §4.24).
  it("names the author from the row's summary, then the member list, then Unknown", async () => {
    state.worklogs = [
      { ...entry, id: "w-a", authorUserId: "u-former", author: { id: "u-former", displayName: "Former Member", avatarUrl: null, deleted: false }, comment: "By a former member" },
      { ...entry, id: "w-b", author: null, comment: "By a member" },
      { ...entry, id: "w-c", authorUserId: "u-gone", author: null, comment: "By nobody named" },
    ];
    renderSection({ isProjectAdmin: false });

    const row = async (text: string) => (await screen.findByText(text)).closest("li") as HTMLElement;
    expect((await row("By a former member")).querySelector(".worklog-head strong")).toHaveTextContent("Former Member");
    expect((await row("By a member")).querySelector(".worklog-head strong")).toHaveTextContent("Anna Ivanova");
    const gone = await row("By nobody named");
    expect(gone.querySelector(".worklog-head strong")).toHaveTextContent("Unknown");
    expect(gone.querySelector(".avatar")).toHaveAttribute("aria-label", "Unknown");
  });

  // TAS-529: a deleted account is «Deleted user» in the head, on §4.4's
  // neutral circle, and «a deleted user» inside the row's accessible names;
  // what the reader may do with the entry does not change.
  it("names a deleted author by the mark alone, «a deleted user» in the sentences, the permissions unchanged", async () => {
    state.worklogs = [
      {
        ...entry,
        id: "w-d",
        authorUserId: "u-sofia",
        author: { id: "u-sofia", displayName: null, avatarUrl: null, deleted: true },
        comment: "By a deleted account",
      },
    ];
    renderSection({ isProjectAdmin: true });

    const row = (await screen.findByText("By a deleted account")).closest("li") as HTMLElement;
    const head = row.querySelector(".worklog-head strong");
    expect(head).toHaveTextContent(/^Deleted user$/);
    expect(head).toHaveClass("person-deleted");
    const circle = row.querySelector(".avatar");
    expect(circle).toHaveClass("avatar-deleted");
    expect(circle).toHaveAttribute("aria-label", "Deleted user");
    expect(circle?.getAttribute("style")).toBeNull();
    const edit = within(row).getByRole("button", { name: /^Edit / });
    expect(edit.getAttribute("aria-label")).toMatch(/ by a deleted user$/);
    expect(within(row).getByRole("button", { name: /^Delete / }).getAttribute("aria-label")).toMatch(/ by a deleted user$/);
  });

  it("keeps a row's author when the edit's answer leaves it out", async () => {
    state.worklogs = [{ ...entry, authorUserId: "u-former", author: { id: "u-former", displayName: "Former Member", avatarUrl: null, deleted: false } }];
    state.updateAnswer = { ...entry, authorUserId: "u-former", spentMinutes: 60 };
    // The re-read never answers, so the row drawn is the answer laid over it.
    state.rereadsHeld = true;
    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: /^Edit 45m logged/ }));
    const editor = screen.getByRole("form", { name: /^Edit 45m logged/ });
    fireEvent.change(within(editor).getByLabelText("Time spent"), { target: { value: "1h" } });
    fireEvent.click(within(editor).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(state.updates).toEqual([{ spentMinutes: 60 }]));
    await waitFor(() => expect(document.querySelector(".worklog-duration")).toHaveTextContent("1h"));
    expect(document.querySelector(".worklog-head strong")).toHaveTextContent("Former Member");
  });
});
