import { matchQuery, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useMutation } from "../hooks/useMutation";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { apiErrorFacts, isUndeployedRoute, isWorkspaceClosed, namesRefusal, refusalDetailsCode } from "../api/errors";
import { useAddressedCompanyName } from "../hooks/useCompanies";
import { sendIntent, type SentIntent } from "../lib/intentKey";
import { refusalWords } from "../lib/projectArchive";
import type { AddIssueWorklogInput, UpdateIssueWorklogInput } from "../api/TaskaApi";
import { UNDEPLOYED_ROUTE_MESSAGE, WORKLOG_COMMENT_MAX_LENGTH } from "../api/TaskaApi";
import { taskaApi } from "../api/client";
import type { IssueWorklog, IssueWorklogPage } from "../domain/types";
import { DELETED_USER_IN_SENTENCE } from "../lib/deletedUser";
import { personFor, type Person } from "../lib/people";
import { formatDuration } from "../lib/planning";
import {
  WORKLOG_DATE_REFUSED,
  WORKLOG_DELETE_AUTHOR_TEXT,
  WORKLOG_DELETE_CONFLICT_TEXT,
  WORKLOG_DURATION_HINT,
  WORKLOG_EDIT_AUTHOR_TEXT,
  WORKLOG_EDIT_CONFLICT_TEXT,
  WORKLOG_EDIT_GONE_TEXT,
  addInputOf,
  applyWorklogUpdate,
  draftOf,
  drawnWorklogs,
  formatWorkDate,
  hasProblems,
  localDateOnly,
  updateInputOf,
  withWorklogAdded,
  withWorklogRemoved,
  withWorklogReplaced,
  withWriteAnswer,
  worklogDayCap,
  type WorklogDayCap,
  worklogDraftProblems,
  worklogTotalText,
  worklogsTotalCount,
  type WorklogDraft,
  type WorklogDraftField,
  type WorklogDraftProblems,
} from "../lib/worklog";
import { Avatar } from "./Avatar";
import { ErrorNote } from "./ErrorNote";
import { issueWorklogsKey, issueWorklogsOptions, type IssueWorklogPages } from "./issueWorklogsQuery";
import { RequestId } from "./RequestId";
import { Unknown } from "./Unknown";

/** The id an optimistic entry carries until the server answers. No server row can have it. */
const optimisticWorklogPrefix = "tk-optimistic-worklog-";

/** The worklog writes of one issue, so the section can tell whether another is still in flight. */
const worklogMutationKey = (issueId: string) => ["worklog-write", issueId] as const;

const emptyDraft = (today: string): WorklogDraft => ({ duration: "", workDate: today, comment: "" });

/** The order the boxes are checked and focused in, which is the order they sit in. */
const draftFields: WorklogDraftField[] = ["duration", "workDate", "comment"];

interface WorklogNotice {
  text: string;
  requestId: string | null;
}

/** An open editor: its draft, whether a save was tried, and whether the server refused its date (§4.54). */
interface WorklogEditing {
  id: string;
  draft: WorklogDraft;
  attempted: boolean;
  dateRefused?: boolean;
  /**
   * A 409 `VERSION_CONFLICT` refused this editor's Save (§4.56 S9): Save waits
   * — `aria-disabled`, `data-busy` — until the list's read settles, the one the
   * refusal starts or one already out, so a press cannot go out with the
   * version just refused while a newer one may be on its way. Any answer ends
   * the wait, whatever version it brings, and so does a failure; the next Save
   * goes with the version the list then holds, and if that is still the
   * refused one it meets the 409 again.
   */
  awaitingReread?: boolean;
}

/** The server refused the entry's day (§4.54): said in the date box's slot, not as a notice. */
const workDateRefused = (error: unknown) => refusalDetailsCode(error) === "INVALID_WORK_DATE";

/**
 * DESIGN.md §4.56 S9: the trusted profile's refusals of an entry's change or
 * delete, read by `code` then `details.code` and never by their words (develop
 * `55021b13`): the entry changed since it was read (409 `VERSION_CONFLICT`),
 * gone (404 `RESOURCE_NOT_FOUND`), somebody else's (403
 * `RESOURCE_AUTHOR_REQUIRED`). A classic 404 or 403 names none of them, and
 * an undeployed route's 404 never does.
 */
type EntryRefusal = "conflict" | "gone" | "author" | null;
const entryRefusal = (error: unknown): EntryRefusal =>
  namesRefusal(error, "VERSION_CONFLICT")
    ? "conflict"
    : namesRefusal(error, "RESOURCE_NOT_FOUND")
      ? "gone"
      : namesRefusal(error, "RESOURCE_AUTHOR_REQUIRED")
        ? "author"
        : null;

/** The box's problems, with the server's refusal of the date in the date box's slot when the box has none of its own. */
const withDateRefusal = (problems: WorklogDraftProblems, refused: boolean): WorklogDraftProblems =>
  refused && !problems.workDate ? { ...problems, workDate: WORKLOG_DATE_REFUSED } : problems;

/**
 * The issue panel's work log (TAS-251, backend PR #178): who logged how much
 * time on which day, the issue's total, and a form to log more.
 *
 * **Paged** since backend TAS-421 (DESIGN.md §4.24): 100 entries a page. The
 * pill is the server's `totalCount`, never the rows drawn; the total time is
 * the issue's `timeSpentMinutes` (backend TAS-431), drawn however many pages
 * are read — a sum over part of the list would not be one. It follows the
 * issue read every write here already makes, like the remaining estimate.
 * Past a page the list ends in §4.9's foot — "{n} of {total} shown" and "Show
 * more".
 *
 * Gated as issue-service gates it (`issue.allowed-roles` at the PR head): every
 * member reads it; ADMIN and MEMBER log time and change their own entries; only
 * an ADMIN changes somebody else's. Hiding a control is presentation — the
 * server decides.
 *
 * **Every write moves the issue.** The server raises the issue's `version` and
 * moves its remaining estimate on each add, edit and delete, so a successful
 * write re-reads the issue before the panel's next edit leaves — otherwise that
 * edit's `If-Match` would carry the old version and come back a conflict
 * nobody caused. The writes join the panel's issue-write queue (`writeScope`)
 * for the same reason: an edit made while a worklog write is in flight waits
 * for the re-read and sends the version it brought.
 *
 * **One `Idempotency-Key` per intent** (DESIGN.md §4.54, TAS-556): the same
 * key only when the same write is pressed again after an answer that never
 * came (`sendIntent`). An edit and a delete carry the entry's `version` as the
 * list read it (develop `55021b13`; `If-Match` only for a whole number ≥ 1),
 * and the trusted profile's refusals of them are §4.56 S9's (`entryRefusal`).
 */
export function IssueWorklogSection({
  projectId,
  issueId,
  canLog,
  isProjectAdmin,
  archived = false,
  currentUserId,
  userById,
  prefetched,
  writeScope,
  timeSpentMinutes,
}: {
  projectId: string;
  issueId: string;
  /** `add-worklog-roles` and `update-`/`delete-worklog-roles` for your own entries: ADMIN, MEMBER. */
  canLog: boolean;
  /** `manage-worklog-roles`: changing somebody else's entry, ADMIN only. */
  isProjectAdmin: boolean;
  /**
   * The project is archived (DESIGN.md §5.7). Logging is off through the two
   * flags above; this only keeps an entry the reader had typed and not saved —
   * the add form's, or an open editor's — on screen, read-only, when the
   * archive lands under them: their words are work (§5.5).
   */
  archived?: boolean;
  currentUserId?: string;
  userById: ReadonlyMap<string, Person>;
  /** The panel started this read before the section mounted; whatever it answered is not asked again on mount. */
  prefetched: boolean;
  /** The panel's issue-write queue (see above). */
  writeScope: string;
  /** The issue's `timeSpentMinutes` as the panel's issue read states it; `null` draws no total (§4.24). */
  timeSpentMinutes: number | null;
}) {
  const queryClient = useQueryClient();
  const formId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const today = localDateOnly();

  const read = issueWorklogsOptions(projectId, issueId);
  // Asked again on mount when the prefetch's answer belonged to a company
  // session the tab has since left (TAS-500) — and that answer is never shown.
  const worklogsQuery = useInfiniteQuery({
    ...read,
    retryOnMount: !prefetched || isWorkspaceClosed(queryClient.getQueryState(read.queryKey)?.error),
  });
  // A failed "Show more" is not a failed read: the pages already drawn stay,
  // and the foot says what did not load (§4.9).
  const loadFailed = worklogsQuery.isError && !worklogsQuery.isFetchNextPageError && !isWorkspaceClosed(worklogsQuery.error);
  const undeployed = loadFailed && isUndeployedRoute(worklogsQuery.error, UNDEPLOYED_ROUTE_MESSAGE);
  const pages = useMemo(() => worklogsQuery.data?.pages ?? [], [worklogsQuery.data]);
  const worklogs = useMemo(() => drawnWorklogs(pages), [pages]);
  // The last day a draft may name (§4.57 R14): the earlier of today and the server's `latestWorkDate`.
  const cap = worklogDayCap(pages, today);
  const totalCount = worklogsQuery.isSuccess || pages.length ? worklogsTotalCount(pages) : null;
  // The issue's own total (§4.24), whatever has been read of the list.
  const totalText = worklogTotalText(timeSpentMinutes);
  const hasMore = worklogsQuery.hasNextPage;

  const [draft, setDraft] = useState<WorklogDraft>(() => emptyDraft(today));
  // The add form's draft as last rendered, for a refusal that has to know whether its draft went back in
  // the boxes, and for the cap's follow below — declared first, so both read this render's draft.
  const draftNow = useRef(draft);
  useEffect(() => {
    draftNow.current = draft;
  });
  // The server refused the add form's date (§4.54), until the reader changes the date or sends again —
  // or the day moves with the cap.
  const [addDateRefused, setAddDateRefused] = useState(false);
  // A new entry's day is the cap (§4.57 R14): when a read lowers or lifts it, an add form whose day is
  // still the one it was given follows; a day the reader chose stays. A refusal of the day it leaves
  // goes with it (release-reviewer N3): the box no longer holds the day Taska refused.
  const givenDay = useRef(today);
  useEffect(() => {
    if (givenDay.current === cap.day) return;
    const before = givenDay.current;
    givenDay.current = cap.day;
    setDraft((current) => (current.workDate === before ? { ...current, workDate: cap.day } : current));
    if (draftNow.current.workDate === before) setAddDateRefused(false);
  }, [cap.day]);
  const [addAttempted, setAddAttempted] = useState(false);
  const [editing, setEditing] = useState<WorklogEditing | null>(null);
  const refusalCompany = useAddressedCompanyName();
  const sentAdd = useRef<SentIntent | null>(null);
  const sentUpdate = useRef<SentIntent | null>(null);
  const sentDelete = useRef<SentIntent | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<WorklogNotice | null>(null);

  /**
   * Where focus goes after the next render: back to a row's own Edit or Delete
   * button once its editor or its confirmation closes — the heading when that
   * Edit is no longer offered — or to the heading once a deleted row has left
   * with the button that removed it. `caret:` puts the caret at the end of the
   * box it names (§4.56 S9).
   */
  const pendingFocus = useRef<string | null>(null);
  const focusables = useRef(new Map<string, HTMLElement>());
  /**
   * A row's Edit that left the page holding focus — the re-read after an
   * author refusal took it away (§4.56 S9: Edit if still offered, else the
   * heading). Cleared when the same Edit comes back in the same commit: a
   * render hands each button a new ref, so React detaches and re-attaches it.
   */
  const editLeftWithFocus = useRef<string | null>(null);
  const registerFocusable = (key: string) => (node: HTMLElement | null) => {
    if (node) {
      focusables.current.set(key, node);
      if (editLeftWithFocus.current === key) editLeftWithFocus.current = null;
      return;
    }
    // Detached while still in the document, so it can still be the focused one.
    if (key.startsWith("edit:") && focusables.current.get(key) === document.activeElement) editLeftWithFocus.current = key;
    focusables.current.delete(key);
  };
  useEffect(() => {
    const left = editLeftWithFocus.current;
    editLeftWithFocus.current = null;
    const key = pendingFocus.current;
    if (!key) {
      // Only when focus went nowhere: an editor the Edit opened has already taken it.
      const active = document.activeElement;
      if (left && (!active || active === document.body || !active.isConnected)) headingRef.current?.focus();
      return;
    }
    pendingFocus.current = null;
    if (key.startsWith("caret:")) {
      const box = document.getElementById(key.slice("caret:".length));
      if (box instanceof HTMLInputElement) {
        box.focus();
        box.setSelectionRange(box.value.length, box.value.length);
      }
      return;
    }
    // `#…`: a box by its id — the date box a refusal of its day points at (§4.54).
    const target = key === "heading" ? headingRef.current : key.startsWith("#") ? document.getElementById(key.slice(1)) : focusables.current.get(key);
    (target ?? (key.startsWith("edit:") ? headingRef.current : null))?.focus();
  });

  /** §4.56 S9: the client's sentence and the request id — no server words. */
  const ownNotice = (sentence: string, error: unknown) => setNotice({ text: sentence, requestId: apiErrorFacts(error).requestId });

  const noticeOf = (sentence: string, error: unknown): WorklogNotice => {
    const { requestId } = apiErrorFacts(error);
    // The server's words, or ours for an archived project's refusal (§5.7) or a company's restriction (§4.35).
    const message = refusalWords(error, refusalCompany);
    return { text: message ? `${sentence} ${message}` : sentence, requestId };
  };
  const failed = (sentence: string, error: unknown) => setNotice(noticeOf(sentence, error));

  /** Every loaded page through one update — an optimistic write touches the count on each (§4.24). */
  const setPages = (update: (current: IssueWorklogPage[]) => IssueWorklogPage[]) =>
    queryClient.setQueryData<IssueWorklogPages>(issueWorklogsKey(projectId, issueId), (current) =>
      current ? { ...current, pages: update(current.pages) } : current,
    );

  /**
   * After a write: the issue, whose version and remaining estimate moved — and
   * only the issue. The board is not read again: a card draws nothing a worklog
   * changes (TAS-202), and its `version` is never sent anywhere. The issue's
   * re-read is awaited, so a queued edit leaves with the version it brought.
   * Then the list — every loaded page, usually one — but only once no other
   * worklog write of this issue is in flight: a re-read landing between two
   * optimistic writes would take the second one's row off the screen.
   */
  const settleIssue = () => queryClient.invalidateQueries({ queryKey: ["issue", projectId, issueId] });
  const settleList = () => {
    if (queryClient.isMutating({ mutationKey: worklogMutationKey(issueId) }) > 1) return;
    void queryClient.invalidateQueries({ queryKey: read.queryKey });
  };

  /**
   * §4.56 S9: a Save waiting after a conflict is released by the next read of
   * the list that settles — the one the refusal starts (or, while another
   * worklog write is in flight, the one that write's settling starts), or one
   * already out — with an answer, whatever version it brings, or a failure.
   * A write's own cache update is no read (`manual`), and a read another
   * write cancels has not settled: it reverts through `setState`.
   */
  useEffect(() => {
    const listKey = issueWorklogsKey(projectId, issueId);
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || !matchQuery({ queryKey: listKey, exact: true }, event.query)) return;
      const { action } = event;
      if ((action.type === "success" && !action.manual) || action.type === "error") {
        setEditing((current) => (current?.awaitingReread ? { ...current, awaitingReread: false } : current));
      }
    });
  }, [queryClient, projectId, issueId]);

  const optimisticCount = useRef(0);
  const addWorklog = useMutation({
    mutationKey: worklogMutationKey(issueId),
    scope: { id: writeScope },
    mutationFn: ({ input }: { input: AddIssueWorklogInput; draft: WorklogDraft; optimisticId: string }) =>
      sendIntent(sentAdd, JSON.stringify([issueId, input]), (key) => taskaApi.addIssueWorklog(projectId, issueId, input, key)),
    onMutate: async ({ input, optimisticId }) => {
      setNotice(null);
      await queryClient.cancelQueries({ queryKey: read.queryKey });
      const stamp = new Date().toISOString();
      // Counted at once on every page (the pill moves); drawn only if it sorts
      // among the entries already drawn (`drawnWorklogs`).
      setPages((current) =>
        withWorklogAdded(current, {
          id: optimisticId,
          issueId,
          projectId,
          authorUserId: currentUserId ?? "",
          spentMinutes: input.spentMinutes,
          workDate: input.workDate,
          comment: input.comment ?? null,
          createdAt: stamp,
          updatedAt: stamp,
          version: null,
        }),
      );
    },
    onError: (error, { draft: sent, optimisticId }) => {
      setPages((current) => withWorklogRemoved(current, optimisticId));
      // The reader's entry goes back in the boxes — unless they have started a
      // new one since, which is theirs too and is not overwritten.
      const current = draftNow.current;
      const restored = current.duration === "" && current.comment === "";
      if (restored) setDraft(sent);
      // A refused day is the date box's (§4.54) — when the entry it refused is the one in the boxes;
      // the settling's re-read brings the server's `latestWorkDate`, and the cap follows (§4.57 R14).
      if (restored && workDateRefused(error)) {
        setAddDateRefused(true);
        pendingFocus.current = `#${formId}-add-workDate`;
        return;
      }
      failed("Your work log entry was not saved.", error);
    },
    onSuccess: async (saved, { optimisticId }) => {
      setPages((current) => withWorklogReplaced(current, optimisticId, (item) => withWriteAnswer(item, saved)));
      await settleIssue();
    },
    onSettled: settleList,
  });

  const updateWorklog = useMutation({
    mutationKey: worklogMutationKey(issueId),
    scope: { id: writeScope },
    // The version is part of the intent: another `If-Match` is another request.
    mutationFn: ({ worklog, input }: { worklog: IssueWorklog; input: UpdateIssueWorklogInput; draft: WorklogDraft }) =>
      sendIntent(sentUpdate, JSON.stringify([worklog.id, input, worklog.version]), (key) =>
        taskaApi.updateIssueWorklog(projectId, issueId, worklog.id, input, worklog.version, key),
      ),
    onMutate: async ({ worklog, input }) => {
      setNotice(null);
      await queryClient.cancelQueries({ queryKey: read.queryKey });
      setPages((current) => withWorklogReplaced(current, worklog.id, (item) => applyWorklogUpdate(item, input)));
    },
    onError: (error, { worklog, draft: sent }) => {
      const refusal = entryRefusal(error);
      if (refusal === "gone") {
        // §4.56 S9: deleted elsewhere — the row is not put back, no editor;
        // the list's re-read says the rest.
        setPages((current) => withWorklogRemoved(current, worklog.id));
        ownNotice(WORKLOG_EDIT_GONE_TEXT, error);
        pendingFocus.current = "heading";
        return;
      }
      setPages((current) => withWorklogReplaced(current, worklog.id, () => worklog));
      if (refusal === "author") {
        // §4.56 S9: somebody else's — the row as saved, no editor; the board
        // reads the context again (`PERMISSION_DENIED`), and the list.
        ownNotice(WORKLOG_EDIT_AUTHOR_TEXT, error);
        pendingFocus.current = `edit:${worklog.id}`;
        return;
      }
      // Back into the editor with what the reader typed: the change is their
      // work, and a refusal is no reason to make them type it again.
      if (refusal === "conflict") {
        // §4.56 S9: changed elsewhere — Save waits for the list's read to settle (`awaitingReread`).
        setEditing({ id: worklog.id, draft: sent, attempted: false, awaitingReread: true });
        ownNotice(WORKLOG_EDIT_CONFLICT_TEXT, error);
        pendingFocus.current = `caret:${formId}-edit-duration`;
        return;
      }
      if (workDateRefused(error)) {
        // A refused day is the date box's (§4.54), focused, with no notice; the
        // settling's re-read brings the server's `latestWorkDate`, and the cap follows (§4.57 R14).
        setEditing({ id: worklog.id, draft: sent, attempted: false, dateRefused: true });
        pendingFocus.current = `#${formId}-edit-workDate`;
        return;
      }
      setEditing({ id: worklog.id, draft: sent, attempted: false });
      failed("Your change to the work log entry was not saved.", error);
    },
    onSuccess: async (saved) => {
      // The answer leaves `author` out: the row keeps the one it knew.
      setPages((current) => withWorklogReplaced(current, saved.id, (item) => withWriteAnswer(item, saved)));
      await settleIssue();
    },
    onSettled: settleList,
  });

  const deleteWorklog = useMutation({
    mutationKey: worklogMutationKey(issueId),
    scope: { id: writeScope },
    mutationFn: (worklog: IssueWorklog) =>
      sendIntent(sentDelete, JSON.stringify([worklog.id, worklog.version]), (key) =>
        taskaApi.deleteIssueWorklog(projectId, issueId, worklog.id, worklog.version, key),
      ),
    onMutate: async (worklog) => {
      setNotice(null);
      await queryClient.cancelQueries({ queryKey: read.queryKey });
      setPages((current) => withWorklogRemoved(current, worklog.id));
    },
    onError: (error, worklog) => {
      const refusal = entryRefusal(error);
      // §4.56 S9: already deleted elsewhere — the row stays gone, nothing to say; the list's re-read follows.
      if (refusal === "gone") return;
      setPages((current) =>
        current.some((page) => page.items.some((item) => item.id === worklog.id)) ? current : withWorklogAdded(current, worklog),
      );
      // Focus stays on the heading the press put it on (S9).
      if (refusal === "conflict") ownNotice(WORKLOG_DELETE_CONFLICT_TEXT, error);
      else if (refusal === "author") ownNotice(WORKLOG_DELETE_AUTHOR_TEXT, error);
      else failed("The work log entry was not deleted.", error);
    },
    onSuccess: settleIssue,
    onSettled: settleList,
  });

  const addProblems = worklogDraftProblems(draft, cap);
  const shownAddProblems = withDateRefusal(addAttempted ? addProblems : {}, addDateRefused);

  const submitAdd = () => {
    if (hasProblems(addProblems)) {
      setAddAttempted(true);
      const first = draftFields.find((field) => addProblems[field]);
      if (first) document.getElementById(`${formId}-add-${first}`)?.focus();
      return;
    }
    optimisticCount.current += 1;
    setAddDateRefused(false);
    addWorklog.mutate({
      input: addInputOf(draft),
      draft,
      optimisticId: `${optimisticWorklogPrefix}${optimisticCount.current}`,
    });
    setDraft(emptyDraft(cap.day));
    givenDay.current = cap.day;
    setAddAttempted(false);
  };

  const startEdit = (worklog: IssueWorklog) => {
    setNotice(null);
    setConfirmingId(null);
    setEditing({ id: worklog.id, draft: draftOf(worklog), attempted: false });
  };
  const closeEdit = (worklogId: string) => {
    setEditing(null);
    pendingFocus.current = `edit:${worklogId}`;
  };
  const submitEdit = (worklog: IssueWorklog) => {
    if (!editing) return;
    const problems = worklogDraftProblems(editing.draft, cap, worklog.workDate);
    if (hasProblems(problems)) {
      setEditing({ ...editing, attempted: true });
      const first = draftFields.find((field) => problems[field]);
      if (first) document.getElementById(`${formId}-edit-${first}`)?.focus();
      return;
    }
    const input = updateInputOf(worklog, editing.draft);
    // Nothing changed is nothing to send: the server refuses an empty update.
    if (Object.keys(input).length > 0) updateWorklog.mutate({ worklog, input, draft: editing.draft });
    closeEdit(worklog.id);
  };

  const openConfirm = (worklog: IssueWorklog) => {
    setNotice(null);
    setEditing(null);
    setConfirmingId((current) => (current === worklog.id ? null : worklog.id));
  };
  const cancelConfirm = (worklogId: string) => {
    setConfirmingId(null);
    pendingFocus.current = `delete:${worklogId}`;
  };
  const acceptConfirm = (worklog: IssueWorklog) => {
    setConfirmingId(null);
    pendingFocus.current = "heading";
    deleteWorklog.mutate(worklog);
  };

  // An entry the archive caught half typed stays, read-only and without its
  // button (§5.7); with nothing typed the form goes with the right to log.
  const keepsDraft = !canLog && archived && (draft.duration.trim() !== "" || draft.comment.trim() !== "");
  const showForm = (canLog || keepsDraft) && !undeployed;
  // The panel's one error box (TAS-192), worded the way this section's write
  // refusals are: its sentence, then the server's. No live region: a failed
  // read is the section's state on opening, not an answer to something the
  // reader did — the same as the comments' read failure.
  const readFailure = loadFailed ? noticeOf("The work log could not be loaded.", worklogsQuery.error) : null;

  /**
   * «Show more» (§4.9, §4.24): the next page, appended in the server's order
   * without repeats; focus goes to the first new row (a script target, not a
   * Tab stop), the scroll stays. A press while one is out does nothing. A
   * refusal is said in the section's notice slot with its request id, and
   * focus stays on the button.
   */
  const footId = `${formId}-more`;
  const showMore = async () => {
    if (worklogsQuery.isFetchingNextPage) return;
    setNotice(null);
    const before = new Set(worklogs.map((item) => item.id));
    const result = await worklogsQuery.fetchNextPage();
    if (result.isFetchNextPageError) {
      failed("More work log entries could not be loaded.", result.error);
      return;
    }
    const next = drawnWorklogs(result.data?.pages ?? []).find((item) => !before.has(item.id));
    if (next) pendingFocus.current = `row:${next.id}`;
  };

  return (
    <section aria-labelledby={`${formId}-heading`} className="issue-worklogs">
      <div className="worklog-heading">
        {/* Focusable only from script: where focus lands when a deleted row
            leaves with the button that removed it. */}
        <h3 id={`${formId}-heading`} ref={headingRef} tabIndex={-1}>
          Work log
          {/* The server's count of every entry, not the rows drawn (§4.24);
              unstated, Unknown. */}
          {totalCount === null ? (
            pages.length ? (
              <span className="count-pill">
                <Unknown />
              </span>
            ) : null
          ) : totalCount > 0 ? (
            <span className="count-pill">{totalCount}</span>
          ) : null}
        </h3>
        {totalText ? <p className="worklog-total">{totalText}</p> : null}
      </div>

      {showForm ? (
        <form
          aria-label="Log work"
          className="worklog-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (canLog) submitAdd();
          }}
        >
          <WorklogFields
            draft={draft}
            idPrefix={`${formId}-add`}
            onChange={(next) => {
              // A changed day is no longer the one the server refused.
              if (next.workDate !== draft.workDate) setAddDateRefused(false);
              setDraft(next);
            }}
            problems={shownAddProblems}
            readOnly={!canLog}
            lastDay={cap.day}
            // A typed duration or comment holds the issue panel open on Esc
            // (§4.10, TAS-380). The date alone is not the reader's text: it
            // starts at today.
            unsaved={draft.duration.trim() !== "" || draft.comment.trim() !== ""}
          />
          {canLog ? (
            <div className="worklog-form-actions">
              {/* `aria-disabled`, never `disabled` (§4.22): an empty duration reads as
                  unavailable, and a click still shows what is missing. */}
              <button
                aria-disabled={draft.duration.trim() === "" || undefined}
                className="primary-button compact-button"
                type="submit"
              >
                Log work
              </button>
            </div>
          ) : null}
        </form>
      ) : null}

      {/* One live region that stays mounted and changes its text — the
          attachments section's recipe. The request id sits under it, outside
          the region, so an announcement never reads out a uuid. */}
      <div className={notice ? "worklog-note is-error" : undefined}>
        <p aria-live="polite" className="worklog-note-sentence">
          {notice?.text ?? ""}
        </p>
        {notice?.requestId ? (
          <p className="worklog-note-detail">
            <RequestId value={notice.requestId} />
          </p>
        ) : null}
      </div>

      {undeployed ? (
        // Not an error and not an empty list: the route is not on this gateway
        // yet (backend PR #178), and neither "could not be loaded" nor "No work
        // logged yet" would be true.
        <p className="issue-links-empty is-unavailable">This gateway does not serve work logs yet.</p>
      ) : readFailure ? (
        <ErrorNote requestId={readFailure.requestId}>
          {readFailure.text}
        </ErrorNote>
      ) : null}

      {worklogsQuery.isPending ? <p className="issue-links-empty">Loading work log</p> : null}
      {pages.length && worklogs.length === 0 && totalCount === 0 ? <p className="issue-links-empty">No work logged yet</p> : null}

      {worklogs.length ? (
        <ul className="worklog-list">
          {worklogs.map((worklog) => {
            const pending = worklog.id.startsWith(optimisticWorklogPrefix);
            const mine = Boolean(currentUserId) && worklog.authorUserId === currentUserId;
            const canManage = !pending && (mine ? canLog : isProjectAdmin);
            // The row's own summary — a former member's too — then the member
            // list, then "Unknown" (§4.21, TAS-421).
            const author = personFor(worklog.authorUserId, worklog.author, userById);
            // An editor the archive caught open stays open, read-only (§5.7).
            const isEditing = (canManage || archived) && !pending && editing?.id === worklog.id;
            const confirming = canManage && confirmingId === worklog.id;
            return (
              <WorklogRow
                author={author}
                canManage={canManage}
                confirmId={`${formId}-confirm-${worklog.id}`}
                confirming={confirming}
                editing={isEditing ? editing : null}
                readOnly={!canManage}
                idPrefix={`${formId}-edit`}
                key={worklog.id}
                onAcceptConfirm={() => acceptConfirm(worklog)}
                onCancelConfirm={() => cancelConfirm(worklog.id)}
                onCancelEdit={() => closeEdit(worklog.id)}
                onDraftChange={(next) =>
                  setEditing((current) =>
                    current
                      ? { ...current, draft: next, dateRefused: current.dateRefused && next.workDate === current.draft.workDate }
                      : current,
                  )
                }
                onOpenConfirm={() => openConfirm(worklog)}
                onSave={() => submitEdit(worklog)}
                onStartEdit={() => startEdit(worklog)}
                pending={pending}
                registerFocusable={registerFocusable}
                cap={cap}
                worklog={worklog}
              />
            );
          })}
          {hasMore ? (
            // §4.9's foot, the last item of the list: how many of how many are
            // drawn, and the button that reads the next page.
            <li className="list-more">
              <span className="list-more-count" id={footId}>
                {worklogs.length} of {totalCount === null ? <Unknown /> : totalCount} shown
              </span>
              <button
                aria-describedby={footId}
                aria-disabled={worklogsQuery.isFetchingNextPage || undefined}
                aria-label="Show more work log entries"
                className="secondary-button compact-button list-more-button"
                data-busy={worklogsQuery.isFetchingNextPage || undefined}
                onClick={() => void showMore()}
                type="button"
              >
                Show more
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </section>
  );
}

function WorklogRow({
  worklog,
  author,
  pending,
  canManage,
  readOnly,
  editing,
  confirming,
  confirmId,
  idPrefix,
  cap,
  registerFocusable,
  onStartEdit,
  onCancelEdit,
  onDraftChange,
  onSave,
  onOpenConfirm,
  onCancelConfirm,
  onAcceptConfirm,
}: {
  worklog: IssueWorklog;
  author: Person | undefined;
  pending: boolean;
  canManage: boolean;
  /** An open editor that can no longer save: the archive landed under it (§5.7). */
  readOnly: boolean;
  editing: WorklogEditing | null;
  confirming: boolean;
  confirmId: string;
  idPrefix: string;
  cap: WorklogDayCap;
  registerFocusable: (key: string) => (node: HTMLElement | null) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onDraftChange: (draft: WorklogDraft) => void;
  onSave: () => void;
  onOpenConfirm: () => void;
  onCancelConfirm: () => void;
  onAcceptConfirm: () => void;
}) {
  const duration = formatDuration(worklog.spentMinutes);
  const day = formatWorkDate(worklog.workDate);
  // §4.15's word for a person nobody here can name — the comments and the
  // watchers say the same.
  const name = author?.displayName ?? "Unknown";
  // A sentence about a deleted author takes «a deleted user» (TAS-529, §1),
  // never the name slot's capitalised «Deleted user».
  const what = `${duration} logged on ${day} by ${author?.deleted ? DELETED_USER_IN_SENTENCE : name}`;
  const problems = withDateRefusal(
    editing?.attempted ? worklogDraftProblems(editing.draft, cap, worklog.workDate) : {},
    editing?.dateRefused === true,
  );
  // §4.56 S9: after a conflict, until the list's read settles — a press now
  // would go with the version just refused.
  const awaitingReread = editing?.awaitingReread === true;

  return (
    // Focusable from script only: where focus lands on the first row a «Show
    // more» brought in (§4.24) — not a Tab stop.
    <li className={`worklog-row${pending ? " is-pending" : ""}`} ref={registerFocusable(`row:${worklog.id}`)} tabIndex={-1}>
      {/* Labelled, so an author nobody names is an "Unknown" circle and not
          the "Unassigned" an unlabelled empty one says (§4.24). */}
      <Avatar label="Unknown" size="sm" user={author} />
      {/* Esc closes an open question from anywhere in the row's text column —
          the strip's two answers, and the Delete that asked, which Shift+Tab
          from Cancel lands on (§4.22). On the strip alone it did nothing there. */}
      <div
        className="worklog-main"
        onKeyDown={(event) => {
          if (confirming && event.key === "Escape") {
            // Used: the issue panel's own Esc skips a press something inside took (§4.10).
            event.preventDefault();
            event.stopPropagation();
            onCancelConfirm();
          }
        }}
      >
        <p className="worklog-head">
          <strong className={author?.deleted ? "person-deleted" : undefined}>{name}</strong>
          <span className="worklog-duration">{duration}</span>
          <time dateTime={worklog.workDate}>{day}</time>
        </p>

        {editing ? (
          <form
            aria-label={`Edit ${what}`}
            className="worklog-form is-editing"
            noValidate
            onKeyDown={(event: KeyboardEvent) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                onCancelEdit();
              }
            }}
            onSubmit={(event) => {
              event.preventDefault();
              if (!readOnly && !awaitingReread) onSave();
            }}
          >
            <WorklogFields
              autoFocus
              draft={editing.draft}
              idPrefix={idPrefix}
              onChange={onDraftChange}
              problems={problems}
              readOnly={readOnly}
              lastDay={cap.day}
            />
            <div className="worklog-form-actions">
              <button className="secondary-button compact-button" onClick={onCancelEdit} type="button">
                Cancel
              </button>
              {readOnly ? null : (
                <button
                  aria-disabled={awaitingReread || undefined}
                  className="primary-button compact-button"
                  data-busy={awaitingReread || undefined}
                  type="submit"
                >
                  Save
                </button>
              )}
            </div>
          </form>
        ) : (
          <>
            {worklog.comment ? <p className="worklog-comment">{worklog.comment}</p> : null}
            {canManage ? (
              <div className="comment-actions">
                <button
                  aria-label={`Edit ${what}`}
                  className="link-button"
                  onClick={onStartEdit}
                  ref={registerFocusable(`edit:${worklog.id}`)}
                  type="button"
                >
                  Edit
                </button>
                <button
                  aria-controls={confirming ? confirmId : undefined}
                  aria-expanded={confirming}
                  aria-label={`Delete ${what}`}
                  className="link-button"
                  onClick={onOpenConfirm}
                  ref={registerFocusable(`delete:${worklog.id}`)}
                  type="button"
                >
                  Delete
                </button>
              </div>
            ) : null}
          </>
        )}

        {confirming ? (
          // §4.22's inline confirmation: the sentence, Cancel first and focused,
          // and the answer that destroys something edged in `--danger`.
          <div className="member-confirm worklog-confirm" id={confirmId}>
            <p className="member-confirm-sentence" id={`${confirmId}-sentence`}>
              Delete {duration} logged on {day}? The time goes back to the remaining estimate.
            </p>
            <div className="member-confirm-actions">
              <button autoFocus className="secondary-button compact-button" onClick={onCancelConfirm} type="button">
                Cancel
              </button>
              <button
                aria-describedby={`${confirmId}-sentence`}
                className="secondary-button compact-button member-confirm-accept"
                onClick={onAcceptConfirm}
                type="button"
              >
                Delete entry
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The three boxes of an entry, shared by the add form and the inline editor.
 * A box that is wrong says so under itself, in place of its hint, and is
 * described by that sentence; the problems are only passed in once the reader
 * has tried to save, so nobody is scolded for a box they have not reached yet.
 *
 * `unsaved` marks every box `data-unsaved-text`, which the issue panel's Esc
 * reads (§4.10, TAS-380): with focus in any of them, Esc leaves the panel, the
 * draft and the focus where they are. The inline editor does not pass it — its
 * own Esc closes the editor first and never reaches the panel.
 */
function WorklogFields({
  draft,
  problems,
  idPrefix,
  lastDay,
  autoFocus = false,
  unsaved = false,
  readOnly = false,
  onChange,
}: {
  draft: WorklogDraft;
  problems: WorklogDraftProblems;
  idPrefix: string;
  /** The last day a draft may name (`worklogDayCap`): the date box's `max`. */
  lastDay: string;
  autoFocus?: boolean;
  unsaved?: boolean;
  /** The draft stays on screen and cannot change: the project was archived under it (§5.7). */
  readOnly?: boolean;
  onChange: (draft: WorklogDraft) => void;
}) {
  const set = (field: WorklogDraftField) => (value: string) => onChange({ ...draft, [field]: value });
  const noteId = (field: WorklogDraftField) => `${idPrefix}-${field}-note`;
  const unsavedText = unsaved ? "true" : undefined;

  return (
    <>
      <div className="worklog-form-row">
        <div className="worklog-field worklog-field-duration">
          <label htmlFor={`${idPrefix}-duration`}>Time spent</label>
          <input
            aria-describedby={noteId("duration")}
            aria-invalid={problems.duration ? true : undefined}
            autoComplete="off"
            autoFocus={autoFocus}
            data-unsaved-text={unsavedText}
            id={`${idPrefix}-duration`}
            onChange={(event) => set("duration")(event.target.value)}
            placeholder="1h 30m"
            readOnly={readOnly}
            type="text"
            value={draft.duration}
          />
          <p className={problems.duration ? "worklog-field-error" : "planning-hint"} id={noteId("duration")}>
            {problems.duration ?? WORKLOG_DURATION_HINT}
          </p>
        </div>
        <div className="worklog-field worklog-field-date">
          <label htmlFor={`${idPrefix}-workDate`}>Date</label>
          <input
            aria-describedby={problems.workDate ? noteId("workDate") : undefined}
            aria-invalid={problems.workDate ? true : undefined}
            data-unsaved-text={unsavedText}
            id={`${idPrefix}-workDate`}
            // The cap: the earlier of the reader's today and the server's `latestWorkDate` (§4.57 R14).
            max={lastDay}
            onChange={(event) => set("workDate")(event.target.value)}
            readOnly={readOnly}
            type="date"
            value={draft.workDate}
          />
          {problems.workDate ? (
            <p className="worklog-field-error" id={noteId("workDate")}>
              {problems.workDate}
            </p>
          ) : null}
        </div>
      </div>
      <div className="worklog-field">
        <label htmlFor={`${idPrefix}-comment`}>
          Comment <span className="worklog-optional">optional</span>
        </label>
        <textarea
          aria-describedby={problems.comment ? noteId("comment") : undefined}
          aria-invalid={problems.comment ? true : undefined}
          data-unsaved-text={unsavedText}
          id={`${idPrefix}-comment`}
          maxLength={WORKLOG_COMMENT_MAX_LENGTH}
          onChange={(event) => set("comment")(event.target.value)}
          readOnly={readOnly}
          rows={2}
          value={draft.comment}
        />
        {problems.comment ? (
          <p className="worklog-field-error" id={noteId("comment")}>
            {problems.comment}
          </p>
        ) : null}
      </div>
    </>
  );
}
