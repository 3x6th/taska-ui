import { QueryClientProvider, focusManager, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../lib/queryClient";
import { BoardScreen } from "./BoardScreen";
import { ProjectsScreen } from "./ProjectsScreen";

/**
 * What the two busiest screens cost on the wire, and what coming back to the
 * tab costs (TAS-202): **2 screen reads (+ the profile) + 2 shell reads**, and
 * nothing on focus return.
 *
 * - `/projects` reads the list and `GET /project-stats` in parallel — never an
 *   issue or member read per card, which made it 2N + 4 requests at N projects.
 * - The board reads its context and `GET /projects/{id}/board?includeDone=true`
 *   in parallel — no issue list, no search — and its four filters ask nothing.
 * - A return to the tab re-reads only what failed (`createQueryClient`), so a
 *   screen that loaded costs nothing however stale it is; the bell re-reads its
 *   inbox when it is opened instead.
 *
 * Measured against the real `RestTaskaApi` over a stubbed `fetch` and the
 * app's own query client, so the policy pinned is the page's and every count is
 * a request that would reach the gateway — the method of
 * IssuePanelRequests.test.tsx.
 */

const PROJECT = "2e74e49f-0f29-4e03-b4ec-adc4dbf2382e";
const ANNA = "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6";
const TOM = "8b1f2a3c-4d5e-4f60-9a1b-2c3d4e5f6a7b";
const LABEL = "760798da-9e59-4c54-aaac-4c93de82e68a";
const ISSUE = "7a1b2c3d-0000-4000-8000-000000000101";
const NOW = "2026-10-20T09:00:00Z";

vi.mock("../api/client", async () => {
  // The token has to be in place before the instance reads it at construction.
  window.localStorage.setItem("taska.accessToken", "valid-access");
  const { RestTaskaApi } = await import("../api/rest/RestTaskaApi");
  return { taskaApi: new RestTaskaApi("/api/v1") };
});

/** Nine projects: enough that a per-card read would be unmistakable. */
const projectIds = [PROJECT, ...Array.from({ length: 8 }, (_, index) => `0000000${index}-1111-4222-8333-444444444444`)];

const statuses = [
  { id: "s1", statusKey: "TODO", name: "To Do", category: "TODO", sortOrder: 10 },
  { id: "s2", statusKey: "IN_PROGRESS", name: "In Progress", category: "IN_PROGRESS", sortOrder: 20 },
  { id: "s3", statusKey: "DONE", name: "Done", category: "DONE", sortOrder: 30 },
];
const workflow = {
  id: "workflow",
  name: "Default",
  version: 1,
  statuses,
  transitions: [{ id: "start", fromStatusId: "s1", toStatusId: "s2", name: "Start progress", sortOrder: 10 }],
};

const card = (number: number, issueType: string, statusKey: string, assignee: string | null, labels: unknown[] = []) => ({
  id: `7a1b2c3d-0000-4000-8000-00000000010${number}`,
  issueKey: `TAS-10${number}`,
  summary: `Issue ${number} of the board`,
  issueType,
  priority: "MEDIUM",
  statusKey,
  description: number === 1 ? "Wire the columns to the gateway" : null,
  createdAt: NOW,
  updatedAt: NOW,
  version: 1,
  assignee: assignee ? { id: assignee, displayName: assignee === ANNA ? "Anna Ivanova" : "Tom Baker", avatarUrl: null } : null,
  labels,
});

/** Switches the stub's answers for one test. */
const server = {
  /** `GET /project-stats` refuses while this is set. */
  statsFails: false,
  /** Done holds two issues and the board draws one, so it offers «Show more» (backend TAS-430). */
  doneCut: false,
  /** While set, `GET /notifications` waits for it before answering. */
  holdNotifications: null as Promise<void> | null,
};

class Refusal {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {}
}

/** A 204 with no body. */
const NO_CONTENT = Symbol("no content");

/** The project's own workflow in the Workflows list (TAS-437): Task runs on it, Bug and Story on the shared default. */
const OWN_WORKFLOW = "c5f3e4d6-0000-4000-8000-000000000437";
const ownWorkflow = { ...workflow, id: OWN_WORKFLOW, name: "Delivery" };
const sharedWorkflow = { ...workflow, id: "d6a4f5e7-0000-4000-8000-000000000437", name: "Default workflow" };

/** The writes of TAS-437 the budget measures, by method and path. */
function respondToWrite(method: string, path: string, body: unknown): unknown {
  if (method === "PATCH" && path === `/projects/${PROJECT}/workflows/${OWN_WORKFLOW}`) {
    return { workflow: { ...ownWorkflow, version: 2 }, issueTypes: (body as { issueTypes?: string[] }).issueTypes ?? ["TASK"], shared: false };
  }
  if (method === "POST" && path === `/projects/${PROJECT}/issue-types`) {
    return { ...(body as object), shape: "square", icon: null, workflowId: sharedWorkflow.id };
  }
  if (method === "DELETE" && path === `/projects/${PROJECT}/issue-types/BUG`) {
    // The first press, with no body, is refused for the bug the board holds.
    return body === undefined
      ? new Refusal(400, { code: "FAILED_PRECONDITION", message: "Issue type BUG has 1 issues", details: { reason: "ISSUE_TYPE_IN_USE", issueCount: "1" } })
      : NO_CONTENT;
  }
  return new Refusal(404, { code: "NOT_FOUND", message: `No route ${method} ${path}` });
}

/** A plausible gateway: enough of each answer for both screens and the panel to draw. */
function respond(path: string, search = new URLSearchParams()): unknown {
  if (path === `/projects/${PROJECT}/workflows`) {
    return {
      // The registry's first type, TASK, runs on the own workflow (backend TAS-440).
      mainWorkflowId: OWN_WORKFLOW,
      items: [
        { workflow: ownWorkflow, issueTypes: ["TASK"], shared: false },
        { workflow: sharedWorkflow, issueTypes: ["BUG", "STORY"], shared: true },
      ],
    };
  }
  if (path === "/projects") {
    return {
      // Required since develop `38459ba2` (TAS-592, §4.59 R9); none here.
      deletions: [],
      items: projectIds.map((id, index) => ({
        id,
        projectKey: index === 0 ? "TAS" : `P${index}`,
        name: index === 0 ? "Taska Platform" : `Project ${index}`,
        createdBy: ANNA,
        createdAt: NOW,
        updatedAt: NOW,
        currentUserRole: "ADMIN",
      })),
    };
  }
  if (path === "/project-stats") {
    if (server.statsFails) return new Refusal(503, { code: "UNAVAILABLE", message: "project-service is unavailable" });
    return {
      items: projectIds.map((projectId) => ({
        projectId,
        issueCount: 4,
        memberCount: 2,
        members: [{ userId: ANNA, role: "ADMIN", displayName: "Anna Ivanova", email: "anna@example.com", avatar: null, addedAt: NOW }],
      })),
    };
  }
  if (path === "/users/me") {
    return { id: ANNA, email: "anna@example.com", displayName: "Anna Ivanova", status: "ACTIVE", avatar: null };
  }
  if (path === "/notifications") {
    return {
      items: [
        {
          id: "n-1",
          notificationType: "ISSUE_ASSIGNED",
          title: "TAS-101 was assigned to you",
          body: "Anna Ivanova assigned it to you.",
          issueId: ISSUE,
          projectId: PROJECT,
          createdAt: NOW,
          readAt: null,
          sourceEventId: "e-1",
        },
      ],
      unreadCount: 1,
    };
  }
  if (path === "/meta") {
    return { issueTypes: null, priorities: null, linkTypes: null, notificationTypes: null, userStatuses: null };
  }
  if (path === `/projects/${PROJECT}/context`) {
    return {
      project: { id: PROJECT, projectKey: "TAS", name: "Taska Platform", createdBy: ANNA, createdAt: NOW, updatedAt: NOW, currentUserRole: "ADMIN" },
      members: [
        { userId: ANNA, role: "ADMIN", displayName: "Anna Ivanova", email: "anna@example.com", avatar: null, addedAt: NOW },
        { userId: TOM, role: "MEMBER", displayName: "Tom Baker", email: "tom@example.com", avatar: null, addedAt: NOW },
      ],
      labels: [{ id: LABEL, name: "ui", color: "#0052cc" }],
      issueTypes: [
        { code: "TASK", name: "Task", color: "blue", shape: "square", icon: null, sortOrder: 10 },
        { code: "BUG", name: "Bug", color: "red", shape: "circle", icon: null, sortOrder: 20 },
        { code: "STORY", name: "Story", color: "green", shape: "square", icon: null, sortOrder: 30 },
      ],
      workflows: ["TASK", "BUG", "STORY"].map((issueType) => ({ issueType, workflow })),
    };
  }
  if (path === `/projects/${PROJECT}/board`) {
    // The four filters, applied the way the server applies them (TAS-392),
    // and the counts it states; nothing here is cut.
    const query = search.get("query")?.toLowerCase();
    const keep = (item: ReturnType<typeof card>) =>
      (!search.has("issueType") || item.issueType === search.get("issueType")) &&
      (!search.has("assigneeId") || item.assignee?.id === search.get("assigneeId")) &&
      (!search.has("labelId") || item.labels.some((label) => (label as { id?: string }).id === search.get("labelId"))) &&
      (query === undefined || [item.issueKey, item.summary, item.description ?? ""].some((text) => text.toLowerCase().includes(query)));
    const counted = (issues: ReturnType<typeof card>[]) => ({ issues, totalCount: issues.length, hasMore: false });
    const unplaced = [card(4, "TASK", "BLOCKED_BY_QA", TOM)].filter(keep);
    return {
      projectId: PROJECT,
      columns: [
        {
          ...statuses[0],
          ...counted(
            [card(1, "TASK", "TODO", ANNA, [{ id: LABEL, name: "ui", color: "#0052cc" }]), card(2, "BUG", "TODO", TOM)].filter(keep),
          ),
        },
        { ...statuses[1], ...counted([card(3, "STORY", "IN_PROGRESS", null)].filter(keep)) },
        // Touched after it was made, so the cursor of a done column — its
        // `updatedAt` (backend TAS-525) — is told from its `createdAt`.
        server.doneCut
          ? {
              ...statuses[2],
              issues: [{ ...card(5, "TASK", "DONE", null), updatedAt: "2026-11-16T10:00:00Z" }].filter(keep),
              totalCount: 2,
              hasMore: true,
            }
          : { ...statuses[2], ...counted([]) },
      ],
      unplacedIssues: unplaced,
      unplacedTotalCount: unplaced.length,
      unplacedHasMore: false,
    };
  }
  if (path === `/projects/${PROJECT}/board/columns/DONE/issues`) {
    // The column's next page (backend TAS-430): the rest of Done.
    return { statusKey: "DONE", issues: [card(6, "TASK", "DONE", null)], totalCount: 2, hasMore: false };
  }
  if (path === `/issues/${ISSUE}`) {
    const { statusKey, assignee: _assignee, ...rest } = card(1, "TASK", "TODO", ANNA);
    return {
      issue: {
        ...rest,
        projectId: PROJECT,
        issueNumber: 101,
        status: statusKey,
        assigneeId: ANNA,
        reporterId: ANNA,
        reporter: { id: ANNA, displayName: "Anna Ivanova" },
        watchers: [],
        isWatching: false,
        links: [],
        attachments: [],
        commentCount: 0,
      },
      history: [],
    };
  }
  if (path === `/projects/${PROJECT}/issues/${ISSUE}/comments`) return { items: [], totalCount: 0 };
  if (path === `/projects/${PROJECT}/issues/${ISSUE}/worklogs`) {
    return { items: [], page: 0, pageSize: 100, totalCount: 0, hasMore: false };
  }
  // Anything else is a request this budget does not expect: answered as the
  // gateway answers a route it does not serve, and recorded all the same.
  return new Refusal(404, { code: "NOT_FOUND", message: `No route ${path}` });
}

const answer = (body: unknown) =>
  body instanceof Refusal
    ? ({ status: body.status, ok: false, headers: { get: () => null }, json: async () => body.body } as unknown as Response)
    : body === NO_CONTENT
      ? ({ status: 204, ok: true, headers: { get: () => null }, json: async () => undefined } as unknown as Response)
      : ({ status: 200, ok: true, headers: { get: () => null }, json: async () => body } as unknown as Response);

describe("the request budget of /projects and the board, and of coming back to the tab", () => {
  /** Every request, as `METHOD /path?query` with the `/api/v1` prefix off. */
  let requested: string[];
  const realNow = Date.now;
  /**
   * The board's Done window «2 weeks», the default (TAS-532, §4.13): every
   * board read sends `doneSince` — the read's moment less 14×24 h — so the
   * clock stands still for a test, and this is that cut as the URL carries it.
   */
  let doneSince: string;

  beforeEach(() => {
    window.localStorage.setItem("taska.accessToken", "valid-access");
    window.localStorage.removeItem("taska.boardDoneWindow");
    const now = realNow();
    vi.spyOn(Date, "now").mockReturnValue(now);
    doneSince = encodeURIComponent(new Date(now - 14 * 24 * 60 * 60 * 1000).toISOString());
    requested = [];
    server.statsFails = false;
    server.doneCut = false;
    server.holdNotifications = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input).replace(/^\/api\/v1/, "");
        requested.push(`${init?.method ?? "GET"} ${url}`);
        const [path, query = ""] = url.split("?");
        if (path === "/notifications" && server.holdNotifications) await server.holdNotifications;
        const method = init?.method ?? "GET";
        if (method !== "GET") return answer(respondToWrite(method, path, init?.body ? JSON.parse(String(init.body)) : undefined));
        return answer(respond(path, new URLSearchParams(query)));
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    focusManager.setFocused(undefined);
  });

  const renderAt = (path: string) => {
    const queryClient = createQueryClient();
    const board = <BoardScreen theme="light" toggleTheme={() => {}} onLogout={() => {}} logoutPending={false} />;
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route
              path="/projects"
              element={<ProjectsScreen theme="light" toggleTheme={() => {}} onLogout={() => {}} logoutPending={false} />}
            />
            <Route path="/projects/:projectId/board" element={board} />
            <Route path="/projects/:projectId/issues/:issueId" element={board} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return queryClient;
  };

  const settled = (queryClient: QueryClient) => waitFor(() => expect(queryClient.isFetching()).toBe(0));
  const since = (mark: number) => requested.slice(mark);

  /** A minute later — past `staleTime` — the tab loses focus and gets it back. */
  const leaveAndReturn = async (queryClient: QueryClient) => {
    const later = realNow() + 60_000;
    vi.spyOn(Date, "now").mockImplementation(() => later);
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
    await settled(queryClient);
  };

  it("draws /projects with the list and one stats read, and no read per card", async () => {
    const queryClient = renderAt("/projects");
    await waitFor(() => expect(screen.getAllByText("4")).toHaveLength(9));
    await settled(queryClient);

    // The two screen reads, the profile, and the shell's two: the bell's inbox
    // and `GET /meta`, once per session (TAS-173) — in the app the session
    // guard starts that one; here the top bar's search does, in the same round.
    expect([...requested].sort()).toEqual(
      ["GET /projects", "GET /project-stats", "GET /users/me", "GET /notifications", "GET /meta"].sort(),
    );
    expect(requested.filter((request) => /\/projects\/[^/]+\/(issues|members)/.test(request))).toEqual([]);
  });

  it("reads nothing on /projects when the tab comes back, however stale", async () => {
    const queryClient = renderAt("/projects");
    await waitFor(() => expect(screen.getAllByText("4")).toHaveLength(9));
    await settled(queryClient);
    const mark = requested.length;

    await leaveAndReturn(queryClient);

    expect(since(mark)).toEqual([]);
  });

  it("re-reads only a read that failed when the tab comes back", async () => {
    server.statsFails = true;
    const queryClient = renderAt("/projects");
    // The app's one retry, then the banner.
    expect(
      await screen.findByText("Members and issue counts could not be loaded, so the cards show them as unknown.", undefined, {
        timeout: 4000,
      }),
    ).toBeVisible();
    await settled(queryClient);
    const mark = requested.length;

    server.statsFails = false;
    await leaveAndReturn(queryClient);

    expect(since(mark)).toEqual(["GET /project-stats"]);
    await waitFor(() => expect(screen.getAllByText("4")).toHaveLength(9));
  });

  it("re-reads the inbox when the bell is opened past staleTime, keeping its rows meanwhile", async () => {
    const queryClient = renderAt("/projects");
    await waitFor(() => expect(screen.getAllByText("4")).toHaveLength(9));
    await settled(queryClient);
    const mark = requested.length;
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + 60_000);
    let release: () => void = () => {};
    server.holdNotifications = new Promise<void>((resolve) => {
      release = resolve;
    });

    fireEvent.click(screen.getByRole("button", { name: "Notifications, 1 unread" }));

    // The row the cache holds is on screen while the re-read is out.
    expect(await screen.findByText("TAS-101 was assigned to you")).toBeVisible();
    await waitFor(() => expect(since(mark)).toEqual(["GET /notifications"]));
    release();
    await settled(queryClient);
    expect(since(mark)).toEqual(["GET /notifications"]);

    // Closed and opened again within staleTime: nothing.
    fireEvent.click(screen.getByRole("button", { name: "Notifications, 1 unread" }));
    fireEvent.click(screen.getByRole("button", { name: "Notifications, 1 unread" }));
    await settled(queryClient);
    expect(since(mark)).toEqual(["GET /notifications"]);
  });

  it("draws the board with the context and one board read, and none of the reads they replaced", async () => {
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    await screen.findByRole("button", { name: /TAS-101/ });
    await settled(queryClient);

    expect([...requested].sort()).toEqual(
      [
        `GET /projects/${PROJECT}/context`,
        // Pass 2b's request table (TAS-392): the page size joins the URL; the
        // Done window «2 weeks» its cut (TAS-532).
        `GET /projects/${PROJECT}/board?includeDone=true&pageSizePerColumn=200&doneSince=${doneSince}`,
        "GET /users/me",
        "GET /notifications",
        "GET /meta",
      ].sort(),
    );
    for (const replaced of [
      /\/issues\?|\/issues$/,
      /\/issues\/search/,
      /\/members/,
      /\/labels/,
      /\/workflows?\b/,
      /\/membership/,
      // The registry rides the context (TAS-417): no read of its own.
      /\/issue-types/,
    ]) {
      expect(requested.filter((request) => replaced.test(request)), String(replaced)).toEqual([]);
    }
    expect(requested.some((request) => request.includes("issueType="))).toBe(false);
  });

  // Pass 2b's request table (TAS-392): one read per filter change, none for a
  // combination already read and fresh, none for Clear — and the text after
  // its pause only, trimmed, so a word typed is one read and not one a key.
  it("asks once for each new combination of filters, and nothing for one already read or for Clear", async () => {
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    await screen.findByRole("button", { name: /TAS-101/ });
    await settled(queryClient);
    const mark = requested.length;

    const type = screen.getByRole("combobox", { name: "Type" });
    fireEvent.change(type, { target: { value: "BUG" } });
    expect(await screen.findByText("1 of 4")).toBeVisible();
    fireEvent.change(type, { target: { value: "" } });
    fireEvent.click(within(document.querySelector(".assignee-row") as HTMLElement).getByRole("button", { name: "Tom Baker" }));
    expect(await screen.findByText("2 of 4")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox", { name: "Label" }), { target: { value: LABEL } });
    expect(await screen.findByText("0 of 4")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(await screen.findByText("4 of 4")).toBeVisible();
    const box = screen.getByRole("textbox", { name: "Filter issues by key, summary or description" });
    for (const typed of ["w", "wi", "wir", " wire "]) fireEvent.change(box, { target: { value: typed } });
    expect(await screen.findByText("1 of 4")).toBeVisible();
    await settled(queryClient);
    // Back to a type already read: from the cache.
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.change(type, { target: { value: "BUG" } });
    expect(await screen.findByText("1 of 4")).toBeVisible();
    await settled(queryClient);

    const board = `GET /projects/${PROJECT}/board`;
    expect(since(mark)).toEqual([
      `${board}?issueType=BUG&includeDone=true&pageSizePerColumn=200&doneSince=${doneSince}`,
      `${board}?assigneeId=${TOM}&includeDone=true&pageSizePerColumn=200&doneSince=${doneSince}`,
      `${board}?assigneeId=${TOM}&labelId=${LABEL}&includeDone=true&pageSizePerColumn=200&doneSince=${doneSince}`,
      `${board}?includeDone=true&query=wire&pageSizePerColumn=200&doneSince=${doneSince}`,
    ]);
  });

  // §5.4, §4.13 (TAS-532): the Done window is one read a change — the board
  // and its `Y` are one entry without filters — and a window already read and
  // fresh is none; «All» sends no `doneSince`. Under «All» the link picker's
  // record is that same entry, so a panel reads nothing of the board's.
  it("asks once for each Done window, nothing to go back to one, and nothing of the board's for a panel under «All»", async () => {
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    await screen.findByRole("button", { name: /TAS-101/ });
    await settled(queryClient);
    const mark = requested.length;
    const windowGroup = screen.getByRole("group", { name: "Done issues" });

    fireEvent.click(within(windowGroup).getByRole("button", { name: "All" }));
    await waitFor(() => expect(within(windowGroup).getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true"));
    await settled(queryClient);
    fireEvent.click(within(windowGroup).getByRole("button", { name: "2 weeks" }));
    await settled(queryClient);
    fireEvent.click(within(windowGroup).getByRole("button", { name: "All" }));
    await settled(queryClient);
    expect(since(mark)).toEqual([`GET /projects/${PROJECT}/board?includeDone=true&pageSizePerColumn=200`]);

    const panelMark = requested.length;
    fireEvent.click(screen.getByRole("button", { name: /TAS-101/ }));
    expect(await screen.findByRole("dialog", { name: "TAS-101 issue" })).toBeVisible();
    await settled(queryClient);
    expect(since(panelMark).filter((request) => request.includes("/board"))).toEqual([]);
  });

  // Backend TAS-430, §4.9: «Show more» is one read of the column's next page —
  // the cursor of the last card drawn, the board's filters, `includeDone`, 200
  // — and nothing else; the board is not read again. A done column's cursor is
  // its last card's `updatedAt` (backend TAS-525: `afterCreatedAt` there is a
  // 400 — TAS-532), with the very `doneSince` the board read sent.
  it("reads one column page per Show more, after the last card drawn, and nothing else", async () => {
    server.doneCut = true;
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    const more = await screen.findByRole("button", { name: "Show more Done issues" });
    await settled(queryClient);
    const mark = requested.length;

    fireEvent.click(more);
    expect(await screen.findByRole("button", { name: /TAS-106/ })).toBeVisible();
    await settled(queryClient);

    expect(since(mark)).toEqual([
      `GET /projects/${PROJECT}/board/columns/DONE/issues?afterUpdatedAt=2026-11-16T10%3A00%3A00Z&afterId=7a1b2c3d-0000-4000-8000-000000000105&includeDone=true&pageSize=200&doneSince=${doneSince}`,
    ]);
    expect(screen.queryByRole("button", { name: "Show more Done issues" })).toBeNull();
  });

  // §4.9 «Перечитывание»: a re-read of a board with one expanded column is the
  // board read and one column page — its tail, after the board's last card,
  // as deep as it was drawn — and nothing else.
  it("re-reads a board with one expanded column for one board read and one column page", async () => {
    server.doneCut = true;
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    fireEvent.click(await screen.findByRole("button", { name: "Show more Done issues" }));
    expect(await screen.findByRole("button", { name: /TAS-106/ })).toBeVisible();
    await settled(queryClient);
    const mark = requested.length;

    await act(() => queryClient.invalidateQueries({ queryKey: ["board"] }));
    await settled(queryClient);

    expect(since(mark)).toEqual([
      `GET /projects/${PROJECT}/board?includeDone=true&pageSizePerColumn=200&doneSince=${doneSince}`,
      `GET /projects/${PROJECT}/board/columns/DONE/issues?afterUpdatedAt=2026-11-16T10%3A00%3A00Z&afterId=7a1b2c3d-0000-4000-8000-000000000105&includeDone=true&pageSize=1&doneSince=${doneSince}`,
    ]);
    expect(screen.getByRole("button", { name: /TAS-106/ })).toBeVisible();
  });

  it("opens Issue types from the board's context, asking nothing (TAS-417)", async () => {
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    await screen.findByRole("button", { name: /TAS-101/ });
    await settled(queryClient);
    const mark = requested.length;

    fireEvent.click(screen.getByRole("button", { name: "Issue types" }));
    const dialog = await screen.findByRole("dialog", { name: "Issue types" });
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(3);
    await settled(queryClient);

    expect(since(mark)).toEqual([]);
  });

  // DESIGN.md §4.28 «Чтения», TAS-437: opening Workflows from the board is the
  // list; an edit of a workflow's types is the write and three re-reads — the
  // list, the context and the board — since the types it moved are not in
  // its answer.
  it("opens Workflows for the list alone, and an edit of a workflow's types for the write and three reads", async () => {
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    await screen.findByRole("button", { name: /TAS-101/ });
    await settled(queryClient);
    let mark = requested.length;

    fireEvent.click(screen.getByRole("button", { name: "Workflows" }));
    const dialog = await screen.findByRole("dialog", { name: "Workflows" });
    await within(dialog).findByRole("heading", { level: 3, name: "Delivery" });
    await settled(queryClient);
    expect(since(mark)).toEqual([`GET /projects/${PROJECT}/workflows`]);

    mark = requested.length;
    fireEvent.click(within(dialog).getByRole("button", { name: "Edit Delivery" }));
    const form = within(dialog).getByRole("form", { name: "Edit Delivery" });
    fireEvent.click(within(form).getByRole("checkbox", { name: "Bug" }));
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await within(dialog).findByText("Delivery is now used by Task and Bug.");
    await settled(queryClient);

    expect([...since(mark)].sort()).toEqual(
      [
        `PATCH /projects/${PROJECT}/workflows/${OWN_WORKFLOW}`,
        `GET /projects/${PROJECT}/workflows`,
        `GET /projects/${PROJECT}/context`,
        `GET /projects/${PROJECT}/board?includeDone=true&pageSizePerColumn=200&doneSince=${doneSince}`,
      ].sort(),
    );
  });

  // DESIGN.md §4.30 «Чтения», TAS-437: New type reads the workflow list when
  // the cache has none; a create then reads the context, the board and the
  // list it still has open again.
  it("opens New type for the workflow list, and a create for the write and the reads it changes", async () => {
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    await screen.findByRole("button", { name: /TAS-101/ });
    await settled(queryClient);
    fireEvent.click(screen.getByRole("button", { name: "Issue types" }));
    const dialog = await screen.findByRole("dialog", { name: "Issue types" });
    let mark = requested.length;

    fireEvent.click(within(dialog).getByRole("button", { name: "Add type" }));
    const form = within(dialog).getByRole("form", { name: "New type" });
    await waitFor(() => expect(within(form).getByRole("combobox", { name: "Workflow" })).toHaveValue(OWN_WORKFLOW));
    await settled(queryClient);
    expect(since(mark)).toEqual([`GET /projects/${PROJECT}/workflows`]);

    mark = requested.length;
    fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "Spike" } });
    fireEvent.click(within(form).getByRole("button", { name: "Add type" }));
    await within(dialog).findByText("Type Spike added. It uses Default workflow.");
    await settled(queryClient);
    expect([...since(mark)].sort()).toEqual(
      [
        `POST /projects/${PROJECT}/issue-types`,
        `GET /projects/${PROJECT}/context`,
        `GET /projects/${PROJECT}/board?includeDone=true&pageSizePerColumn=200&doneSince=${doneSince}`,
        `GET /projects/${PROJECT}/workflows`,
      ].sort(),
    );
  });

  // DESIGN.md §4.30 «Первое нажатие», «Чтения» (TAS-433, TAS-437): the first
  // press asks with no body; the move is a second DELETE; then the context and
  // the board are read — the workflow list is not open, and no issue is.
  it("deletes a type with issues in two DELETEs, then reads the context and the board", async () => {
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    await screen.findByRole("button", { name: /TAS-101/ });
    await settled(queryClient);
    fireEvent.click(screen.getByRole("button", { name: "Issue types" }));
    const dialog = await screen.findByRole("dialog", { name: "Issue types" });
    const mark = requested.length;

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Bug" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete type" }));
    fireEvent.change(await within(dialog).findByRole("combobox", { name: "Move them to" }), { target: { value: "TASK" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Move and delete" }));
    await within(dialog).findByText("Type Bug deleted. Its issues are now Task.");
    await settled(queryClient);

    expect(since(mark)).toEqual(
      expect.arrayContaining([`DELETE /projects/${PROJECT}/issue-types/BUG`, `DELETE /projects/${PROJECT}/issue-types/BUG`]),
    );
    expect([...since(mark)].sort()).toEqual(
      [
        `DELETE /projects/${PROJECT}/issue-types/BUG`,
        `DELETE /projects/${PROJECT}/issue-types/BUG`,
        `GET /projects/${PROJECT}/context`,
        `GET /projects/${PROJECT}/board?includeDone=true&pageSizePerColumn=200&doneSince=${doneSince}`,
      ].sort(),
    );
  });

  it("reads nothing on the board when the tab comes back, however stale", async () => {
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    await screen.findByRole("button", { name: /TAS-101/ });
    await settled(queryClient);
    const mark = requested.length;

    await leaveAndReturn(queryClient);

    expect(since(mark)).toEqual([]);
  });

  // Under the default Done window «2 weeks», the panel's link picker reads the
  // board without filters and without the window (§5.4, TAS-532) — one read
  // when the link form mounts, the only board read the panel makes.
  it("opens a panel over the board for the panel's own three reads and the link picker's whole board, nothing else of the board's", async () => {
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    fireEvent.click(await screen.findByRole("button", { name: /TAS-101/ }));
    await settled(queryClient);
    const mark = requested.length;
    // Its reads were already out with the click; count from before it.
    const opened = requested.filter((request) => request.includes(`/issues/${ISSUE}`));

    expect(await screen.findByRole("dialog", { name: "TAS-101 issue" })).toBeVisible();
    await settled(queryClient);

    expect([...opened].sort()).toEqual(
      [
        `GET /issues/${ISSUE}`,
        `GET /projects/${PROJECT}/issues/${ISSUE}/comments?page=0&pageSize=50`,
        `GET /projects/${PROJECT}/issues/${ISSUE}/worklogs?page=0&pageSize=100`,
      ].sort(),
    );
    expect(since(mark)).toEqual([]);
    expect(requested.filter((request) => request.includes("/board"))).toEqual([
      `GET /projects/${PROJECT}/board?includeDone=true&pageSizePerColumn=200&doneSince=${doneSince}`,
      `GET /projects/${PROJECT}/board?includeDone=true&pageSizePerColumn=200`,
    ]);
  });

  it("opens a panel a minute after the board loaded for the panel's own reads, and none of the board's", async () => {
    const queryClient = renderAt(`/projects/${PROJECT}/board`);
    const open = await screen.findByRole("button", { name: /TAS-101/ });
    await settled(queryClient);
    const mark = requested.length;
    // Past `staleTime`: the board and the context, which the panel's link
    // picker and label picker read beside the screen, are stale when it
    // mounts. It reuses what the screen holds and asks for neither again
    // (release-reviewer, TAS-202); the reader's own writes and the focus
    // policy are what refresh them.
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + 60_000);

    fireEvent.click(open);
    expect(await screen.findByRole("dialog", { name: "TAS-101 issue" })).toBeVisible();
    await settled(queryClient);

    expect([...since(mark)].sort()).toEqual(
      [
        `GET /issues/${ISSUE}`,
        `GET /projects/${PROJECT}/issues/${ISSUE}/comments?page=0&pageSize=50`,
        `GET /projects/${PROJECT}/issues/${ISSUE}/worklogs?page=0&pageSize=100`,
        // The link picker's whole board under «2 weeks» (§5.4, TAS-532): not in
        // the cache yet, so read once when the link form mounts.
        `GET /projects/${PROJECT}/board?includeDone=true&pageSizePerColumn=200`,
      ].sort(),
    );
  });
});
