import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { IssueWorklog, IssueWorklogPage } from "../domain/types";
import {
  addDays,
  addInputOf,
  applyWorklogUpdate,
  drawnWorklogs,
  formatWorkDate,
  localDateOnly,
  sortWorklogs,
  updateInputOf,
  withWorklogAdded,
  withWorklogRemoved,
  withWriteAnswer,
  worklogDayCap,
  worklogDraftProblems,
  worklogTotalText,
  worklogsTotalCount,
} from "./worklog";

const entry = (overrides: Partial<IssueWorklog>): IssueWorklog => ({
  id: "w",
  issueId: "i",
  projectId: "p",
  authorUserId: "u",
  spentMinutes: 60,
  workDate: "2026-10-09",
  comment: null,
  createdAt: "2026-10-09T09:00:00Z",
  updatedAt: null,
  version: null,
  ...overrides,
});

describe("worklog drafts", () => {
  const today = "2026-10-10";
  const draft = (duration: string, workDate = today, comment = "") => ({ duration, workDate, comment });
  /** The cap at the reader's today (no `latestWorkDate`, or one at or after today). */
  const local = { day: today, byServer: false };

  it.each([
    ["1h 30m", 90],
    ["90m", 90],
    ["1.5h", 90],
    ["2h", 120],
    ["45", 45],
  ])("accepts %s as %i minutes", (duration, minutes) => {
    expect(worklogDraftProblems(draft(duration), local)).toEqual({});
    expect(addInputOf(draft(duration)).spentMinutes).toBe(minutes);
  });

  it.each([
    ["", "Enter the time spent, e.g. 1h 30m."],
    ["soon", "Write the time in hours and minutes, e.g. 1h 30m, 90m or 1.5h."],
    ["0m", "The time spent has to be at least 1 minute."],
    ["-5", "The time spent has to be at least 1 minute."],
    ["1.51h", "The time spent has to come to whole minutes."],
  ])("refuses %j with a sentence that says why", (duration, message) => {
    expect(worklogDraftProblems(draft(duration), local).duration).toBe(message);
  });

  it("refuses a day after today, and an empty day, but not a day long past", () => {
    expect(worklogDraftProblems(draft("1h", "2026-10-11"), local).workDate).toBe("Work cannot be logged for a day that has not come yet.");
    expect(worklogDraftProblems(draft("1h", ""), local).workDate).toBe("Pick the day the work was done.");
    expect(worklogDraftProblems(draft("1h", "2019-01-01"), local)).toEqual({});
  });

  // §4.57 R14: a cap that is the server's day, before the reader's today, is named.
  it("past a server's cap, says the day it takes — never «has not come yet»", () => {
    vi.setSystemTime(new Date("2026-10-10T12:00:00Z"));
    onTestFinished(() => { vi.useRealTimers(); });
    const server = { day: "2026-10-09", byServer: true };
    expect(worklogDraftProblems(draft("1h", "2026-10-09"), server)).toEqual({});
    expect(worklogDraftProblems(draft("1h", "2026-10-10"), server).workDate).toBe(
      "Ladzu accepts work up to Oct 9 right now. Choose that day or an earlier one.",
    );
  });

  // TAS-564 B11 as §4.57 R14 rules it: the earlier of the reader's today and latestWorkDate — grace days never offered.
  it("caps at the earlier of today and the first page's latestWorkDate, else today", () => {
    const listed = (latestWorkDate: string | null): IssueWorklogPage => ({
      items: [],
      page: 0,
      pageSize: 20,
      totalCount: 0,
      hasMore: false,
      maxFutureDays: 1,
      latestWorkDate,
    });
    // A server ahead of the reader (grace days): the reader's today.
    expect(worklogDayCap([listed("2026-10-11"), listed("2026-10-08")], today)).toEqual({ day: today, byServer: false });
    expect(worklogDayCap([listed(today)], today)).toEqual({ day: today, byServer: false });
    // A server behind the reader (its today still yesterday): the server's day.
    expect(worklogDayCap([listed("2026-10-09"), listed("2026-10-12")], today)).toEqual({ day: "2026-10-09", byServer: true });
    expect(worklogDayCap([listed(null)], today)).toEqual({ day: today, byServer: false });
    expect(worklogDayCap([listed("10/09/2026")], today)).toEqual({ day: today, byServer: false });
    expect(worklogDayCap([], today)).toEqual({ day: today, byServer: false });
  });

  it("does not refuse a day after today when the entry already holds it", () => {
    expect(worklogDraftProblems(draft("1h", "2026-10-11"), local, "2026-10-11")).toEqual({});
    expect(worklogDraftProblems(draft("1h", "2026-10-12"), local, "2026-10-11").workDate).toMatch(/has not come yet/);
  });

  it("refuses a comment past 2000 characters", () => {
    expect(worklogDraftProblems(draft("1h", today, "x".repeat(2001)), local).comment).toMatch(/2000/);
  });

  it("leaves a blank comment out of an add", () => {
    expect(addInputOf(draft("1h", today, "   "))).toEqual({ spentMinutes: 60, workDate: today });
    expect(addInputOf(draft("1h", today, " Pairing "))).toEqual({ spentMinutes: 60, workDate: today, comment: "Pairing" });
  });

  it("sends only the fields an edit changed, an emptied comment as an empty string, and nothing for no change", () => {
    const stored = entry({ comment: "Pairing" });
    expect(updateInputOf(stored, draft("1h", "2026-10-09", "Pairing"))).toEqual({});
    expect(updateInputOf(stored, draft("1h 15m", "2026-10-09", "Pairing"))).toEqual({ spentMinutes: 75 });
    expect(updateInputOf(stored, draft("60m", "2026-10-08", ""))).toEqual({ workDate: "2026-10-08", comment: "" });
  });

  it("lays an update over an entry as the server stores it", () => {
    expect(applyWorklogUpdate(entry({ comment: "x" }), { comment: "" }).comment).toBeNull();
    expect(applyWorklogUpdate(entry({}), { spentMinutes: 5 }).spentMinutes).toBe(5);
  });
});

describe("the work log list", () => {
  it("orders by day, newest first, and within a day by when it was logged", () => {
    const sorted = sortWorklogs([
      entry({ id: "a", workDate: "2026-10-08", createdAt: "2026-10-08T09:00:00Z" }),
      entry({ id: "b", workDate: "2026-10-09", createdAt: "2026-10-09T08:00:00Z" }),
      entry({ id: "c", workDate: "2026-10-09", createdAt: "2026-10-09T10:00:00Z" }),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["c", "b", "a"]);
  });

  // Backend TAS-431 (DESIGN.md §4.24): the issue's own total, whatever pages are read.
  it("words the issue's timeSpentMinutes as the total, and draws none for nothing logged or nothing stated", () => {
    expect(worklogTotalText(3150)).toBe("52h 30m logged");
    expect(worklogTotalText(45)).toBe("45m logged");
    expect(worklogTotalText(120)).toBe("2h logged");
    expect(worklogTotalText(0)).toBeNull();
    expect(worklogTotalText(null)).toBeNull();
  });

  it("prints a day without moving it across a zone, and its year only when it is not this one", () => {
    const now = new Date(2026, 9, 10);
    expect(formatWorkDate("2026-10-09", now)).toBe("Oct 9");
    expect(formatWorkDate("2025-12-31", now)).toBe("Dec 31, 2025");
  });

  it("builds today from the local calendar and steps over a month end", () => {
    expect(localDateOnly(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
  });
});

/**
 * The paged work log (backend TAS-421, DESIGN.md §4.24): what is drawn from the
 * pages read so far, the count the pill shows, when the sum may be shown, and
 * the optimistic writes' bookkeeping.
 */
describe("the work log in pages", () => {
  const page = (items: IssueWorklog[], overrides: Partial<IssueWorklogPage> = {}): IssueWorklogPage => ({
    items,
    page: 0,
    pageSize: 100,
    totalCount: 10,
    hasMore: true,
    maxFutureDays: null,
    latestWorkDate: null,
    ...overrides,
  });
  const newest = entry({ id: "w-new", workDate: "2026-10-09" });
  const middle = entry({ id: "w-mid", workDate: "2026-10-05" });
  const oldest = entry({ id: "w-old", workDate: "2026-10-01" });

  it("draws every entry once, in the server's order, across pages", () => {
    const pages = [page([newest, middle]), page([middle, oldest], { page: 1, hasMore: false })];
    expect(drawnWorklogs(pages).map((item) => item.id)).toEqual(["w-new", "w-mid", "w-old"]);
  });

  it("does not draw an entry that sorts past the last one drawn while more may follow", () => {
    const older = entry({ id: "w-older", workDate: "2026-09-01" });
    // A local add of an old day lands at the front of the first page.
    expect(drawnWorklogs([page([older, newest, middle])]).map((item) => item.id)).toEqual(["w-new", "w-mid"]);
    // Once the list is complete it is drawn where it sorts.
    expect(drawnWorklogs([page([older, newest, middle], { hasMore: false })]).map((item) => item.id)).toEqual([
      "w-new",
      "w-mid",
      "w-older",
    ]);
    // An unstated hasMore is not "complete" either.
    expect(drawnWorklogs([page([older, newest, middle], { hasMore: null })]).map((item) => item.id)).toEqual([
      "w-new",
      "w-mid",
    ]);
  });

  it("counts by the first page", () => {
    expect(worklogsTotalCount([page([newest], { totalCount: 205 })])).toBe(205);
    expect(worklogsTotalCount([page([newest], { totalCount: null })])).toBeNull();
    expect(worklogsTotalCount([])).toBeNull();
  });

  it("counts an optimistic add and delete on every page, and leaves an unstated count unstated", () => {
    const pages = [page([newest]), page([oldest], { page: 1, totalCount: null })];
    const added = withWorklogAdded(pages, middle);
    expect(added[0].items.map((item) => item.id)).toEqual(["w-mid", "w-new"]);
    expect(added.map((item) => item.totalCount)).toEqual([11, null]);
    const removed = withWorklogRemoved(added, "w-old");
    expect(removed[1].items).toEqual([]);
    expect(removed.map((item) => item.totalCount)).toEqual([10, null]);
    // Removing what no page holds changes nothing.
    expect(withWorklogRemoved(removed, "w-gone").map((item) => item.totalCount)).toEqual([10, null]);
  });

  it("keeps the row's author when a write's answer leaves it out", () => {
    const named = entry({ id: "w", author: { id: "u", displayName: "Former member", avatarUrl: null, deleted: false } });
    const answer = entry({ id: "w", spentMinutes: 90 });
    expect(withWriteAnswer(named, answer)).toMatchObject({ spentMinutes: 90, author: { displayName: "Former member" } });
    expect(withWriteAnswer(named, { ...answer, author: null }).author).toBeNull();
    expect(Object.hasOwn(withWriteAnswer(entry({ id: "w" }), answer), "author")).toBe(false);
  });
});
