import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceClosedError } from "../api/errors";
import type { TaskaApi } from "../api/TaskaApi";
import type { Notification, NotificationPage } from "../domain/types";
import { createQueryClient, STALE_TIME_MS } from "../lib/queryClient";
import { NotificationsBell } from "./NotificationsBell";

/**
 * What the popover says in place of its rows (DESIGN.md §4.12, TAS-608). The
 * rows themselves, the two writes and the dismissal are tested where the bell
 * is mounted, in src/screens/BoardScreen.test.tsx.
 *
 * On the app's own client: its one retry and its 20 s are what decide when a
 * read counts as failed and when opening asks again.
 */
const { fakeApi, inbox } = vi.hoisted(() => {
  const inbox = {
    items: [] as unknown[],
    failure: null as Error | null,
    /** While true a read waits for `release`. */
    held: false,
    waiting: [] as (() => void)[],
    reads: 0,
    release() {
      inbox.held = false;
      inbox.waiting.splice(0).forEach((resolve) => resolve());
    },
  };
  const api = {
    listNotifications: async () => {
      inbox.reads += 1;
      if (inbox.held) await new Promise<void>((resolve) => inbox.waiting.push(resolve));
      if (inbox.failure) throw inbox.failure;
      const items = inbox.items as Notification[];
      return { items, pageSize: 20, offset: 0, unreadCount: items.filter((item) => !item.readAt).length } satisfies NotificationPage;
    },
    markAllNotificationsRead: async () => {
      inbox.items = (inbox.items as Notification[]).map((item) => ({ ...item, readAt: "2026-08-01T09:00:00Z" }));
      return { updatedCount: inbox.items.length };
    },
  };
  return { fakeApi: api as unknown as TaskaApi, inbox };
});

vi.mock("../api/client", () => ({ taskaApi: fakeApi }));

const FAILED = "Notifications could not be loaded. Reopen this panel to try again.";
const LOADING = "Loading notifications";
const EMPTY = "No notifications yet.";
const REQUEST_ID = "7c0b6a52-1f4e-4d0a-9b7e-2f5f0c1d9e33";
/** A read fails for good only after the client's one retry, a second later. */
const AFTER_RETRY = { timeout: 3000 };

const refused = () => Object.assign(new Error("Access denied"), { status: 403, code: "FORBIDDEN", requestId: REQUEST_ID });

const notification = (id: string): Notification => ({
  id,
  notificationType: "MEMBER_ADDED",
  title: `Notification ${id}`,
  body: `Body of ${id}`,
  issueId: null,
  issueKey: null,
  projectId: null,
  createdAt: "2026-08-01T08:00:00Z",
  readAt: null,
  sourceEventId: `event-${id}`,
  tenantId: null,
});

function Bar() {
  const bar = useRef<HTMLElement>(null);
  return (
    <header ref={bar}>
      <NotificationsBell bar={bar} />
    </header>
  );
}

function renderBell() {
  const client = createQueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Bar />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

/** A re-read from elsewhere — a write that settled, a return to the tab — so the answer on screen is still fresh. */
const reread = (client: QueryClient) => act(() => client.refetchQueries({ queryKey: ["notifications"] }));

const pressBell = () => fireEvent.click(screen.getByRole("button", { name: /^Notifications(, \d+ unread)?$/ }));
const markAll = () => screen.queryByRole("button", { name: "Mark all read" });

beforeEach(() => {
  inbox.items = [];
  inbox.failure = null;
  inbox.held = false;
  inbox.waiting = [];
  inbox.reads = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the notifications popover without rows", () => {
  it("says a refused read failed, with the server's words and the request id, and never that the inbox is empty", async () => {
    inbox.failure = refused();
    renderBell();
    pressBell();

    const sentence = await screen.findByText(FAILED, undefined, AFTER_RETRY);
    // Polite: the answer to the reader's own press, not an interruption.
    expect(sentence).toHaveAttribute("role", "status");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Access denied")).toBeVisible();
    expect(screen.getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();

    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
    expect(markAll()).not.toBeInTheDocument();
    expect(document.querySelector(".notification-list")).toBeNull();
    // The trigger claims nothing either way.
    expect(screen.getByRole("button", { name: "Notifications" })).toBeVisible();
    expect(document.querySelector(".notification-dot")).toBeNull();
  });

  it("asks again when it is reopened, keeps the failure on screen meanwhile, and then shows the rows", async () => {
    inbox.failure = refused();
    renderBell();
    pressBell();
    await screen.findByText(FAILED, undefined, AFTER_RETRY);
    const readsBefore = inbox.reads;

    pressBell();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();

    inbox.failure = null;
    inbox.items = [notification("n1")];
    inbox.held = true;
    pressBell();
    await waitFor(() => expect(inbox.waiting).toHaveLength(1));

    // In flight, where the query itself has already forgotten its error.
    expect(inbox.reads).toBe(readsBefore + 1);
    expect(screen.getByText(FAILED)).toBeVisible();
    expect(screen.getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
    expect(screen.queryByText(LOADING)).not.toBeInTheDocument();

    act(() => inbox.release());
    expect(await screen.findByText("Body of n1")).toBeVisible();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
    expect(markAll()).toBeVisible();
  });

  it("says it is loading until the first answer, and offers «Mark all read» only with the rows", async () => {
    inbox.items = [notification("n1")];
    inbox.held = true;
    renderBell();
    pressBell();

    expect(screen.getByRole("status")).toHaveTextContent(LOADING);
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(markAll()).not.toBeInTheDocument();

    act(() => inbox.release());
    expect(await screen.findByText("Body of n1")).toBeVisible();
    expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
    expect(markAll()).toBeVisible();
  });

  it("says an empty inbox is empty, in the line that said it was loading, with nothing to mark", async () => {
    inbox.held = true;
    renderBell();
    pressBell();
    const line = screen.getByRole("status");
    expect(line).toHaveTextContent(LOADING);

    act(() => inbox.release());
    expect(await screen.findByText(EMPTY)).toBeVisible();
    // The same node, so the answer is announced as a change of its text.
    expect(screen.getByRole("status")).toBe(line);
    expect(line).toHaveTextContent(EMPTY);
    expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
    expect(markAll()).not.toBeInTheDocument();
    expect(document.querySelector(".notification-list")).toBeNull();
  });

  it("stops calling an inbox empty once a later read is refused, and asks again on the next opening", async () => {
    const client = renderBell();
    pressBell();
    expect(await screen.findByText(EMPTY)).toBeVisible();

    inbox.failure = refused();
    await reread(client);
    expect(await screen.findByText(FAILED)).toHaveAttribute("role", "status");
    expect(screen.getByText("Access denied")).toBeVisible();
    expect(screen.getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(markAll()).not.toBeInTheDocument();

    // Well inside the 20 s of the empty answer: the refusal is what asks.
    pressBell();
    const readsBefore = inbox.reads;
    inbox.failure = null;
    inbox.held = true;
    pressBell();
    await waitFor(() => expect(inbox.reads).toBe(readsBefore + 1));
    expect(screen.getByText(FAILED)).toBeVisible();
    expect(screen.getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();

    act(() => inbox.release());
    expect(await screen.findByText(EMPTY)).toBeVisible();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
  });

  it.each([
    ["before the first answer", false, LOADING],
    ["over an empty inbox", true, EMPTY],
  ])("takes the answer of a company session the tab has left for no failure, %s", async (_case, answered, line) => {
    if (!answered) inbox.failure = new WorkspaceClosedError();
    const client = renderBell();
    pressBell();
    if (answered) {
      await screen.findByText(EMPTY);
      inbox.failure = new WorkspaceClosedError();
      await reread(client);
    }
    await waitFor(() => expect(client.getQueryState(["notifications"])?.status).toBe("error"));

    // Neither a notice nor a blank panel: the shell says what happened.
    expect(screen.getByRole("status")).toHaveTextContent(line);
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
  });
});

describe("the notifications popover with rows", () => {
  it("keeps them, and says nothing, when a later read fails", async () => {
    // Only the clock is fake: the client's timers stay real.
    vi.useFakeTimers({ toFake: ["Date"] });
    inbox.items = [notification("n1")];
    const client = renderBell();
    pressBell();
    await screen.findByText("Body of n1");
    pressBell();

    inbox.failure = refused();
    vi.setSystemTime(Date.now() + STALE_TIME_MS + 1);
    pressBell();
    await waitFor(() => expect(client.getQueryState(["notifications"])?.status).toBe("error"), AFTER_RETRY);

    expect(screen.getByText("Body of n1")).toBeVisible();
    expect(markAll()).toBeVisible();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
    expect(screen.queryByText("Access denied")).not.toBeInTheDocument();
  });

  it("asks again on the next opening after a refused read, however fresh the rows are", async () => {
    inbox.items = [notification("n1")];
    const client = renderBell();
    pressBell();
    await screen.findByText("Body of n1");
    inbox.failure = refused();
    await reread(client);
    pressBell();

    const readsBefore = inbox.reads;
    inbox.failure = null;
    inbox.items = [notification("n2")];
    pressBell();
    expect(await screen.findByText("Body of n2")).toBeVisible();
    expect(inbox.reads).toBe(readsBefore + 1);
  });

  it("keeps «Mark all read», and the focus on it, after the press", async () => {
    inbox.items = [notification("n1")];
    const client = renderBell();
    pressBell();
    await screen.findByText("Body of n1");

    const button = screen.getByRole("button", { name: "Mark all read" });
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(inbox.reads).toBe(2));
    await waitFor(() => expect(client.isMutating() + client.isFetching()).toBe(0));

    expect(document.querySelector(".read-dot.is-unread")).toBeNull();
    expect(markAll()).toBe(button);
    expect(button).toHaveFocus();
  });
});
