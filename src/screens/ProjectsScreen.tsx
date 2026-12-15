import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMutation } from "../hooks/useMutation";
import { Pencil, Plus, Search } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { taskaApi } from "../api/client";
import { apiErrorFacts, reportable } from "../api/errors";
import { ApiNotice } from "../components/ApiNotice";
import { Avatar } from "../components/Avatar";
import { ColorSwatches, type ColorChoice } from "../components/ColorSwatches";
import { useCompanyName } from "../hooks/useCompanies";
import { useCompanyAddress } from "../lib/companyAddress";
import { EditProjectModal } from "../components/EditProjectModal";
import { ErrorNote } from "../components/ErrorNote";
import { RequestId } from "../components/RequestId";
import { Modal } from "../components/Modal";
import { ThemeToggle } from "../components/ThemeToggle";
import { TopBar } from "../components/TopBar";
import { PendingValue, Unknown } from "../components/Unknown";
import type { Project, ProjectStats } from "../domain/types";
import { useUnanswered } from "../hooks/useUnanswered";
import { PROJECT_STATS_KEY, projectStatsQueryOptions } from "../lib/boardQuery";
import { companyWriteRefusalText } from "../lib/companyRestrictions";
import { computedProjectColor, keyBadgeStyle, labelColorChoices } from "../lib/format";
import { deletedPerson } from "../lib/people";
import { focusNonControl } from "../lib/inputModality";
import { projectsQueryOptions, useProjectDeletionSummaries } from "../lib/projectDeletionSummaries";
import { useProjectDeletionStore, useProjectDeletions, type ProjectDeletion } from "../lib/projectDeletions";
import { QUOTA_WRITE_META } from "./company/companyPlan";
import {
  CHECK_AGAIN,
  MANUAL_REVIEW_DETAIL,
  deletedStatus,
  deletingConsequence,
  deletingFact,
  failedDetail,
  failedSentence,
  manualReviewConsequence,
  manualReviewStatus,
  unreadableSentence,
  DELETION_NOT_FOUND_TEXT,
  deletionSummaryLine,
} from "./projectDeletionText";
import type { ScreenProps } from "./App";

export function ProjectsScreen({ theme, toggleTheme, onLogout, logoutPending }: ScreenProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  /**
   * The project whose edit dialog is open: the last row the list held for it,
   * and where its card stood in the grid then. Kept up to date below while the
   * row is listed, and kept as it was once the row has gone — see the render.
   */
  const [editing, setEditing] = useState<{ row: Project; index: number } | null>(null);
  /**
   * The page's one status line (DESIGN.md §4.11, «Успех» from `/projects`):
   * "{KEY} archived. It no longer appears in Projects." Mounted from the first
   * frame and visually hidden, so the sentence that lands in it is announced.
   * Held until the next archive or until the reader leaves the page.
   */
  const [status, setStatus] = useState("");
  /**
   * The project focus goes to once an archived card has left the grid — after
   * this page's archive, or after the dialog of a card somebody else archived
   * is closed; `null` for "New project".
   */
  const focusAfterArchive = useRef<{ id: string | null } | null>(null);
  const newProjectButton = useRef<HTMLButtonElement>(null);

  const [filter, setFilter] = useState("");
  // The companies build (TAS-500, DESIGN.md §5.1): «N projects · {Company}» —
  // on a phone the switcher is not in the bar, and the reader's own name is
  // in the avatar.
  const companyId = useCompanyAddress()?.companyId ?? null;
  const companyName = useCompanyName(companyId);

  // A company created just now and already working (TAS-501, DESIGN.md
  // §4.36 «Ответ 202»): focus on «New project», and the page's status says it
  // is ready — no toast, no greeting. Read once on arrival, then taken out of
  // the history entry, so a reload does not say it again.
  const [arrivedReady] = useState(
    () =>
      companyId !== null &&
      typeof location.state === "object" &&
      location.state !== null &&
      (location.state as { companyReady?: unknown }).companyReady === true,
  );
  useEffect(() => {
    if (!arrivedReady) return;
    newProjectButton.current?.focus();
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
    // On arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const readyName = arrivedReady ? companyName : null;
  useEffect(() => {
    // After the first frame, so the status line that is already mounted announces it.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- an arrival's announcement, once its name is known.
    if (readyName !== null) setStatus(`${readyName} is ready.`);
  }, [readyName]);

  const meQuery = useQuery({ queryKey: ["me"], queryFn: () => taskaApi.getCurrentUser() });
  // TAS-592 (§4.59 R9): the list's read leaves its `deletions` beside it — one request.
  const projectsQuery = useQuery(projectsQueryOptions(queryClient));
  const deletionSummaries = useProjectDeletionSummaries();
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);

  /**
   * Filtered on the client, and correct by construction rather than as a
   * compromise: `GET /projects` returns the whole list unpaginated, so there is
   * no second page for a filter here to be wrong about. Name **and** key,
   * because the key is what the reader knows a project by on every card and in
   * every issue key. No endpoint for this exists and none is needed — the one
   * search route the gateway has is for issues.
   */
  const visibleProjects = useMemo(() => {
    const normalized = filter.trim().toLowerCase();
    if (!normalized) return projects;
    return projects.filter(
      (project) =>
        project.name.toLowerCase().includes(normalized) || project.projectKey.toLowerCase().includes(normalized),
    );
  }, [filter, projects]);
  const filtering = filter.trim().length > 0;

  // The cards' counts and faces, for every card at once (TAS-202, backend
  // TAS-211): one `GET /project-stats` beside `GET /projects`, in parallel —
  // the grid is drawn from the list and never waits for the numbers. It
  // replaced an issue read and a member read per card, 2N requests that were
  // all asked again on every return to the tab.
  const statsQuery = useQuery(projectStatsQueryOptions());
  // Position-free: an entry is found by its project, never by its index —
  // the answer may leave a listed project out (a membership that vanished
  // between the server's two calls is dropped, not zeroed).
  const statsByProject = useMemo(
    () => new Map((statsQuery.data ?? []).map((entry) => [entry.projectId, entry])),
    [statsQuery.data],
  );
  const statsUnread = useUnanswered(statsQuery);

  /**
   * The tab's own deletions in this company (TAS-531, DESIGN.md §4.53 R5–R8):
   * one line each between the heading and the grid, from the tab's record —
   * the list no longer carries the project. Empty in today's build.
   */
  const deletionStore = useProjectDeletionStore();
  const deletions = useProjectDeletions();
  /** The list's deletions this tab does not follow (§4.59 R9): its own are drawn by `DeletionLine` only. */
  const othersDeletions = useMemo(() => {
    const own = new Set(deletions.map((deletion) => deletion.projectId));
    return deletionSummaries.filter((summary) => !own.has(summary.projectId));
  }, [deletions, deletionSummaries]);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const deletionsRef = useRef<HTMLDivElement>(null);
  /** A deletion that ended while focus was in its line: the heading takes it once the line is gone (R6). */
  const focusHeading = useRef(false);
  useEffect(() => {
    if (deletionStore === null) return;
    return deletionStore.onOutcome((outcome) => {
      const key = outcome.deletion.projectKey;
      if (outcome.kind === "succeeded") {
        // Matched on the data attribute rather than built into a selector, so an id needs no escaping.
        const line = [...(deletionsRef.current?.querySelectorAll<HTMLElement>("[data-deletion-project]") ?? [])].find(
          (node) => node.dataset.deletionProject === outcome.deletion.projectId,
        );
        if (line?.contains(document.activeElement)) focusHeading.current = true;
        setStatus(deletedStatus(key));
      } else if (outcome.kind === "failed") {
        setStatus(failedSentence(key));
      } else {
        setStatus(manualReviewStatus(key));
      }
    });
  }, [deletionStore]);
  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    focusNonControl(headingRef.current);
  }, [deletions]);
  // The lines `FAILED` drew go when the page is left (R6) — after a tick, so StrictMode's rehearsal unmount lets nothing go.
  const releaseTimer = useRef<number | null>(null);
  useEffect(() => {
    if (deletionStore === null) return;
    if (releaseTimer.current !== null) window.clearTimeout(releaseTimer.current);
    releaseTimer.current = null;
    return () => {
      releaseTimer.current = window.setTimeout(() => deletionStore.releaseShown(), 0);
    };
  }, [deletionStore]);

  /**
   * The open dialog's row, resolved against the live list every render, so
   * its own optimistic patch and a rename from elsewhere both reach it.
   *
   * When the row leaves `["projects"]` under the open dialog — somebody else
   * archived the project, and a refetch (this dialog's own refused Save
   * included) no longer lists it — the dialog does not vanish under the
   * reader. It stays on the last row seen, read-only, until it is closed
   * (DESIGN.md §4.11, «Архив пришёл отказом Save на `/projects`»). Looked up in
   * the unfiltered list, so a rename that takes the card out of the filter is
   * not mistaken for that; its place in the grid is the filtered one, which is
   * where focus has to go on close. Updated during render — the pattern
   * `GlobalSearch` uses — so no frame draws the stale row.
   */
  const listedRow = editing ? projects.find((project) => project.id === editing.row.id) : undefined;
  const listedIndex = editing ? visibleProjects.findIndex((project) => project.id === editing.row.id) : -1;
  if (
    editing &&
    listedRow &&
    (listedRow !== editing.row || (listedIndex >= 0 && listedIndex !== editing.index))
  ) {
    setEditing({ row: listedRow, index: listedIndex >= 0 ? listedIndex : editing.index });
  }
  const editingProject = editing ? (listedRow ?? editing.row) : null;
  // Only against a list that answered: no data is not "the row left".
  const editingUnlisted = editing !== null && listedRow === undefined && projectsQuery.data !== undefined;

  const projectsUnread = useUnanswered(projectsQuery);
  /**
   * An archived project leaves the grid in the frame the dialog closes in —
   * the dialog takes it out of `["projects"]` before it closes — so this only
   * decides where focus goes and what is said. Focus: the card that takes the
   * archived one's place, else the one before it, else "New project", read
   * off the grid as it stands, filter included. Nothing animates.
   */
  const projectArchived = (archived: Project) => {
    const index = visibleProjects.findIndex((project) => project.id === archived.id);
    const remaining = visibleProjects.filter((project) => project.id !== archived.id);
    const next = index < 0 ? undefined : (remaining[index] ?? remaining[index - 1]);
    focusAfterArchive.current = { id: next?.id ?? null };
    setStatus(`${archived.projectKey} archived. It no longer appears in Projects.`);
  };
  /**
   * Closing the dialog. Over a row that has left the list, focus goes where it
   * goes after an archive — the card now in that card's place, else the one
   * before it, else "New project" — and nothing is said: the dialog already
   * said it (§4.11). Otherwise the dialog hands focus back to its opener itself.
   */
  const closeEditor = () => {
    if (editing && editingUnlisted) {
      const next = visibleProjects[editing.index] ?? visibleProjects[editing.index - 1];
      focusAfterArchive.current = { id: next?.id ?? null };
    }
    setEditing(null);
  };
  // After the commit that took the card away, and after the dialog's own
  // cleanup, which hands focus to its opener only when focus fell to <body> —
  // and that opener, the archived card's pencil, has gone with the card.
  useEffect(() => {
    const target = focusAfterArchive.current;
    if (!target) return;
    focusAfterArchive.current = null;
    // Matched on the data attribute rather than built into a selector, so an
    // id needs no escaping.
    const card = [...document.querySelectorAll<HTMLButtonElement>("button.project-card")].find(
      (node) => target.id !== null && node.dataset.projectId === target.id,
    );
    (card ?? newProjectButton.current)?.focus();
  });

  return (
    <main className="page-shell">
      <TopBar
        right={<ThemeToggle theme={theme} onToggle={toggleTheme} />}
        user={meQuery.data}
        userLoading={meQuery.isPending}
        loggingOut={logoutPending}
        onLogout={onLogout}
      />
      <section className="projects-page">
        <p className="visually-hidden" role="status">
          {status}
        </p>
        <div className="projects-heading">
          <div>
            {/* A place focus is put when a deletion whose line held it is done (R6, §7 exception 4); never a Tab stop. */}
            <h1 ref={headingRef} tabIndex={-1}>
              Projects
            </h1>
            {/* The count says what is on screen and, when that is not all of
                them, what it is out of. "2 projects" under an active filter
                would be a claim about the account rather than about the
                filter. The noun agrees with the last number said — the
                total, filtered or not: «1 project», «1 of 1 project»; unknown
                stays «projects». */}
            <p>
              {projectsUnread.unanswered ? (
                <Unknown />
              ) : filtering ? (
                `${visibleProjects.length} of ${projects.length}`
              ) : (
                projects.length
              )}{" "}
              {!projectsUnread.unanswered && projects.length === 1 ? "project" : "projects"} ·{" "}
              {companyId !== null ? (companyName ?? "Company") : (meQuery.data?.displayName ?? "Member")}
            </p>
          </div>
          <div className="projects-heading-actions">
            <label className="search-box">
              <Search aria-hidden="true" size={15} />
              <span className="visually-hidden">Filter projects by name or key</span>
              <input
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Filter projects"
                type="text"
                value={filter}
              />
            </label>
            <button className="primary-button" onClick={() => setCreating(true)} ref={newProjectButton} type="button">
              <Plus size={15} />
              New project
            </button>
          </div>
        </div>

        {deletions.length > 0 || othersDeletions.length > 0 ? (
          <div className="projects-deletions" ref={deletionsRef}>
            {deletions.map((deletion) => (
              <DeletionLine company={companyName} deletion={deletion} key={deletion.projectId} />
            ))}
            {/* §4.59 R9: the server's, for a deletion this tab does not follow — no actions, `--fg-2`. */}
            {othersDeletions.map((summary) => (
              <p className="projects-deletion-line projects-deletion-summary" key={summary.projectId}>
                {deletionSummaryLine(summary)}
              </p>
            ))}
          </div>
        ) : null}

        {projectsUnread.unanswered ? (
          <ApiNotice error={projectsUnread.error}>The project list could not be loaded.</ApiNotice>
        ) : statsUnread.unanswered ? (
          // One line for the whole grid, not one per card: the read is all or
          // nothing, so it fails for every card at once and the reader needs
          // the reason once — with the server's words and the request id. Only
          // while there is no answer at all: a failed re-read over one keeps
          // the numbers it has and says nothing (DESIGN.md §4.8).
          <ApiNotice error={statsUnread.error} live="polite">
            Members and issue counts could not be loaded, so the cards show them as unknown.
          </ApiNotice>
        ) : null}

        {/* Not while the read has already failed: a retry puts the query back
            into `pending`, and four skeleton cards under a banner saying the
            list could not be loaded is the same lie in a different shape. */}
        {projectsQuery.isPending && !projectsUnread.unanswered ? (
          <div className="project-grid">
            {Array.from({ length: 4 }).map((_, index) => (
              <div className="project-card skeleton-card" key={index} />
            ))}
          </div>
        ) : filtering && visibleProjects.length === 0 ? (
          // A filter that matches nothing is not an account with no projects,
          // and the two must not read the same (§5.6).
          <p className="projects-empty">No projects match “{filter.trim()}”.</p>
        ) : projectsQuery.isSuccess && projects.length === 0 ? (
          // No projects at all (§5.6, both builds — TAS-501): one line, and no
          // second primary — «New project» in the heading is the action.
          <p className="projects-empty projects-none">No projects yet.</p>
        ) : (
          <div className="project-grid">
            {visibleProjects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                stats={statsByProject.get(project.id)}
                // Loading is not unknown (§5.6): a card whose entry has not
                // arrived while the read is out — the first visit, or a project
                // just created — draws pending values. Not during the retry of
                // a read that failed with nothing to show, where the banner
                // already says the numbers are unknown and they stay that way.
                // A refetch keeps the numbers it has: an entry in hand wins.
                pending={!statsByProject.has(project.id) && statsQuery.isFetching && !statsUnread.unanswered}
                onEdit={() => setEditing({ row: project, index: visibleProjects.indexOf(project) })}
                onOpen={() => navigate(`/projects/${project.id}/board`)}
              />
            ))}
          </div>
        )}
      </section>
      {creating ? <NewProjectModal onClose={() => setCreating(false)} onCreated={() => queryClient.invalidateQueries({ queryKey: ["projects"] })} /> : null}
      {/* The row the list currently holds, while it holds one: the dialog's own
          optimistic patch lands in `["projects"]`, and a captured object would
          go on showing the name it opened with. */}
      {editingProject ? (
        <EditProjectModal
          onArchived={() => projectArchived(editingProject)}
          onClose={closeEditor}
          project={editingProject}
          unlisted={editingUnlisted}
        />
      ) : null}
    </main>
  );
}

/**
 * One deletion this tab started (TAS-531, DESIGN.md §4.53 R5, R6): a line in
 * the archive line's recipe while it runs — no box, no icon, no motion, not a
 * live region; the page's status says its ends. «Check again» once the window
 * has passed or its read was refused; a `MANUAL_REVIEW` keeps its operation's
 * id to copy; a read refused or a `FAILED` become a note (§5.6, no live).
 */
function DeletionLine({ deletion, company }: { deletion: ProjectDeletion; company: string | null }) {
  const store = useProjectDeletionStore();
  const lineRef = useRef<HTMLParagraphElement>(null);
  const key = deletion.projectKey;
  const { phase, operation } = deletion;
  // Focus asked for by the 202 or by a «Check again» that found it running (R8): taken once the line is drawn.
  useEffect(() => {
    if (store?.takeFocus(deletion.projectId)) focusNonControl(lineRef.current);
  });
  useEffect(() => {
    if (phase === "failed") store?.markShown(deletion.projectId);
  }, [phase, store, deletion.projectId]);

  const checkAgain =
    phase === "stopped" || phase === "unreadable" ? (
      <button
        aria-disabled={deletion.checking || undefined}
        className="projects-deletion-check"
        onClick={() => store?.checkAgain(deletion.projectId)}
        type="button"
      >
        {CHECK_AGAIN}
      </button>
    ) : null;

  if (phase === "failed") {
    return (
      <div className="projects-deletion" data-deletion-project={deletion.projectId}>
        <ErrorNote detail={<RequestId label={failedDetail(operation.failureCode)} name="operation id" value={operation.id} />}>
          {failedSentence(key)}
        </ErrorNote>
      </div>
    );
  }
  if (phase === "unreadable") {
    return (
      <div className="projects-deletion" data-deletion-project={deletion.projectId}>
        <ErrorNote requestId={deletion.requestId}>{deletion.notFound === true ? DELETION_NOT_FOUND_TEXT : unreadableSentence(key)}</ErrorNote>
        {checkAgain}
      </div>
    );
  }
  return (
    <div className="projects-deletion" data-deletion-project={deletion.projectId}>
      <p className="projects-deletion-line" ref={lineRef} tabIndex={-1}>
        <strong>{deletingFact(key)}</strong>
        {phase === "manual-review" ? manualReviewConsequence(company) : deletingConsequence(company)}
      </p>
      {checkAgain}
      {phase === "manual-review" ? (
        <p className="projects-deletion-detail">
          <RequestId label={MANUAL_REVIEW_DETAIL} name="operation id" value={operation.id} />
        </p>
      ) : null}
    </div>
  );
}

function ProjectCard({
  project,
  stats,
  pending,
  onEdit,
  onOpen,
}: {
  project: Project;
  /** This project's entry in `GET /project-stats`, or nothing when the answer has none (yet). */
  stats?: ProjectStats;
  pending: boolean;
  onEdit: () => void;
  onOpen: () => void;
}) {
  // `null` is "the server did not say", which a card must never round down to 0.
  const memberCount = stats?.memberCount ?? null;
  const issueCount = stats?.issueCount ?? null;
  // The first four of the server's five, in its order (`addedAt`, then
  // `userId`) — never re-sorted. No "+N": the full count stands beside them
  // (DESIGN.md §4.8, the exception to §4.4's stack).
  const faces = (stats?.members ?? []).slice(0, 4);
  /**
   * ADMIN only, and from the list row alone: `currentUserRole` on
   * `GET /projects` (backend TAS-137, PR #152). A row that states no role is
   * not a role, so the control is simply absent — its absence is not the
   * permission, which stays the server's (AGENTS.md, DESIGN.md §5.7), and no
   * request is spent here asking for one. Before TAS-137 deployed no row on the
   * stand stated one, so no card carried a pencil. Now every `GET /projects`
   * item carries the reader's role (read at `develop` `1cfe4d79f074`), so on
   * the stand an ADMIN's cards show the pencil, and Save reaches PR #155's
   * `PATCH`, deployed since 2026-10-23. The board's own header draws its pencil
   * from the context read it already mounts for other reasons.
   */
  const canEdit = project.currentUserRole === "ADMIN";
  /**
   * A sibling of the card rather than a child of it, because the card *is* a
   * `<button>` and a button inside a button is not markup a browser will keep.
   * The shell gives the two a shared box to be positioned in and carries the
   * hover lift for both, so the edit control does not sit still while the card
   * it belongs to rises 2px out from under it.
   */
  return (
    <div className={`project-card-shell ${canEdit ? "is-editable" : ""}`}>
      <button className="project-card" data-project-id={project.id} onClick={onOpen} type="button">
        <div className="project-card-head">
          <span className="key-badge" style={keyBadgeStyle(project.projectKey, project.color)}>
            {project.projectKey}
          </span>
          <strong>{project.name}</strong>
        </div>
        {/* `??` is not enough here and has not been since a description became
            clearable: `""` is a description the server genuinely holds, and it
            slips straight past a nullish check to render an empty paragraph
            where the placeholder belongs (§5.6 — an empty state says so). */}
        <p>{project.description?.trim() || "Project workspace"}</p>
        <div className="project-card-foot">
          <div className="avatar-stack">
            {faces.map((member) => (
              <Avatar
                key={member.userId}
                user={
                  // A deleted account's row stays in its place in the stack
                  // (TAS-529, art-director §5): the neutral circle, «Deleted user».
                  member.deleted
                    ? deletedPerson(member.userId)
                    : member.user
                    ? {
                        id: member.userId,
                        displayName: member.user.displayName,
                        color: member.user.color,
                        // Declared inline on the member row (backend TAS-137),
                        // so the faces of every card on the page cost the one
                        // stats read. The server fills it since TAS-225 (see
                        // `User.avatarUrl`); a member without one draws initials.
                        avatarUrl: member.user.avatarUrl,
                      }
                    : null
                }
                size="sm"
              />
            ))}
            {/* Three states, not two: a number, a request still in flight, and a
                request that failed. The `title` that used to stand in for the
                third was hover-only — unreachable from a touch screen and from a
                keyboard — and it called a pending read "Not loaded" as well. */}
            <span className="member-count">
              {pending ? <PendingValue /> : memberCount === null ? <Unknown /> : memberCount}{" "}
              {memberCount === 1 && !pending ? "member" : "members"}
            </span>
          </div>
          <span className="issue-count">
            <strong>{pending ? <PendingValue /> : issueCount === null ? <Unknown /> : issueCount}</strong>{" "}
            {issueCount === 1 && !pending ? "issue" : "issues"}
          </span>
        </div>
      </button>
      {canEdit ? (
        // Named with the project in it, because on a grid of cards "Edit
        // project" alone is the same name eight times over and a list of
        // buttons is one of the ways this page is read (§7).
        <button
          aria-label={`Edit ${project.name}`}
          className="icon-button project-card-edit"
          onClick={onEdit}
          title={`Edit ${project.name}`}
          type="button"
        >
          <Pencil size={14} />
        </button>
      ) : null}
    </div>
  );
}

function NewProjectModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  // The companies build (TAS-512): the company a quota or restriction refusal names (§4.40, §4.35).
  const company = useCompanyName(useCompanyAddress()?.companyId ?? null);
  const queryClient = useQueryClient();
  // All three empty. Key and Name used to open as "API" and "API Gateway", and
  // the description as "REST facade over Taska services" — demo text pre-typed
  // for every reader (TAS-148). Once Key took focus on open (TAS-299) the caret
  // landed after "API", so typing a key appended to it: "APIWEB". Create stays
  // disabled until both are at least two characters (`canSubmit`).
  const [projectKey, setProjectKey] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  /**
   * `null` is Automatic: no `color` in the body, so the project computes one
   * from its key. Default because it states nothing the reader did not choose;
   * either choice is reversible, as `PATCH` clears a colour with an explicit
   * `null` (backend PR #155, TAS-145).
   */
  const [color, setColor] = useState<string | null>(null);
  const automaticHintId = useId();

  const canSubmit = useMemo(() => projectKey.trim().length >= 2 && name.trim().length >= 2, [name, projectKey]);

  const choices = useMemo<ColorChoice[]>(
    () => [
      {
        value: null,
        // Follows the key box as it is typed, so the swatch shows the colour
        // this project would actually wear rather than a stand-in for one.
        swatch: computedProjectColor(projectKey),
        label: "Automatic colour, from the project key",
      },
      ...labelColorChoices.map((choice) => ({ value: choice, swatch: choice, label: `Colour ${choice}` })),
    ],
    [projectKey],
  );

  /**
   * A create is out (§4.1, TAS-512 api-contract-guard B-1, release-reviewer
   * L-1): set by the submit itself, before `mutate`, cleared when it settles.
   * `isPending` alone let a double click send two: react-query tells React on a
   * timeout, and nothing on this form re-renders before the second press.
   */
  const createOut = useRef(false);
  /** Where a refusal brings the modal body's view (§4.40 «Отказы квоты»). */
  const submitRef = useRef<HTMLButtonElement>(null);
  const create = useMutation({
    // Both trimmed and both omitted when empty: a blank description is a value
    // the server would store, and "no description" is not the same project as
    // one whose description is a space.
    mutationFn: () =>
      taskaApi.createProject({
        projectKey: projectKey.trim(),
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(color ? { color } : {}),
      }),
    onSuccess: async () => {
      onCreated();
      // The new project's card draws pending values until the stats read
      // answers with its entry (DESIGN.md §4.8).
      await queryClient.invalidateQueries({ queryKey: PROJECT_STATS_KEY });
      onClose();
    },
    onSettled: () => {
      createOut.current = false;
    },
    // A refused project re-reads the company's quota snapshot too (TAS-512, B4).
    meta: QUOTA_WRITE_META,
  });

  // Every new refusal brings the submit into the modal body's view, the
  // sentence right above it (§4.40 «Отказы квоты», art-director B2): at once,
  // no `behavior`, once the sentence is laid out.
  const refusal = create.isError ? create.error : null;
  useLayoutEffect(() => {
    if (refusal !== null) submitRef.current?.scrollIntoView({ block: "nearest" });
  }, [refusal]);

  return (
    <Modal busy={create.isPending} onClose={onClose} title="New project">
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          // In flight, a press asks nothing more (§4.1) — the latch for the
          // press React has not yet heard the first one's flight for.
          if (!canSubmit || create.isPending || createOut.current) return;
          createOut.current = true;
          create.mutate();
        }}
      >
        <label className="field">
          <span>Key</span>
          {/* The first field takes focus, as in every form dialog (§7): `Modal`'s
              fallback to Close is for content with nothing to fill in. */}
          <input
            autoFocus
            className="mono-input"
            value={projectKey}
            onChange={(event) => setProjectKey(event.target.value.toUpperCase())}
            maxLength={6}
          />
        </label>
        <label className="field">
          <span>Name</span>
          <input maxLength={255} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span>Description</span>
          <textarea
            // Text-work once typed: `Esc` leaves the dialog open (§4.11).
            data-unsaved-text={description !== "" ? "true" : undefined}
            maxLength={2000}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What this project is for"
            rows={3}
            value={description}
          />
        </label>
        <div className="field">
          <span>Colour</span>
          <ColorSwatches
            choices={choices}
            describedBy={automaticHintId}
            groupLabel="Project colour"
            onPick={setColor}
            selected={color}
          />
          {/* What the first swatch is, said once for both dialogs. It is the
              default and the only one whose meaning is not its colour, and
              until now the dashed ring was explained by a `title` and an
              aria-label — nothing at all on a touch screen. `--fg-3` because
              this genuinely is meta about a field (§7), and `aria-describedby`
              rather than a loose paragraph so it is announced on entering the
              group instead of read past. */}
          <p className="field-note" id={automaticHintId}>
            The first swatch is Automatic: the project takes its colour from its key.
          </p>
        </div>
        {/* The request id under the sentence (§5.6, TAS-397). */}
        {create.isError && reportable(create.error) ? (
          <ErrorNote requestId={apiErrorFacts(create.error).requestId}>
            {companyWriteRefusalText(create.error, "project", { company }) ?? create.error.message}
          </ErrorNote>
        ) : null}
        <div className="modal-actions">
          <button className="secondary-button" onClick={onClose} type="button">
            Cancel
          </button>
          {/* In flight `aria-disabled`, not `disabled`: a refused create keeps focus on it (TAS-512, §4.40). */}
          <button
            aria-disabled={create.isPending || undefined}
            className="primary-button create-project-submit"
            disabled={!canSubmit}
            ref={submitRef}
            type="submit"
          >
            Create project
          </button>
        </div>
      </form>
    </Modal>
  );
}
