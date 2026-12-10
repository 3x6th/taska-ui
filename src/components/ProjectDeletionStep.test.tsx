import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi } from "../api/TaskaApi";
import type { TenantOperation } from "../api/tenants";
import type { Project, ProjectContext } from "../domain/types";
import { CompanyAddressContext } from "../lib/companyAddress";
import { tabbables } from "../lib/focusTrap";
import { projectContextKey } from "../lib/projectContext";
import { ProjectDeletionStore, ProjectDeletionsContext } from "../lib/projectDeletions";
import { EditProjectModal } from "./EditProjectModal";
import { DeleteProjectModal } from "./ProjectDeletionStep";

/*
 * The permanent deletion's step (TAS-531, DESIGN.md §4.53 R2–R4, R8, R9), read
 * off the requests it sends: unavailable until the key matches, the trimmed
 * key sent, Enter and Cmd/Ctrl+Enter, the latch, the same intent after an
 * answer that never came and a new one after any answer — and Edit project's
 * second row, its content change and `Esc`.
 */

const COMPANY = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";

interface Sent {
  tenantId: string;
  projectId: string;
  version: string;
  confirmedProjectKey: string;
  key: string;
}

const { fakeApi, calls, answer } = vi.hoisted(() => {
  const state: { sent: Sent[]; answers: Array<() => Promise<unknown>> } = { sent: [], answers: [] };
  const api = {
    deleteProjectIrreversibly: (tenantId: string, projectId: string, confirmation: { version: string; confirmedProjectKey: string }, key: string) => {
      state.sent.push({ tenantId, projectId, ...confirmation, key });
      const next = state.answers.shift();
      return next ? next() : Promise.reject(new Error("no answer set"));
    },
    getTenantOperation: () => new Promise(() => undefined),
    onWorkspaceChange: () => () => undefined,
    currentWorkspace: () => null,
    getProjectTaskQuota: () => new Promise(() => undefined),
    listProjects: async () => [],
    getProjectContext: () => new Promise(() => undefined),
    updateProject: async () => ({}),
    archiveProject: async () => ({}),
  };
  return {
    fakeApi: api as unknown as TaskaApi,
    calls: state,
    answer: (...next: Array<() => Promise<unknown>>) => state.answers.push(...next),
  };
});

vi.mock("../api/client", () => ({ taskaApi: fakeApi }));

const operation = (projectId: string): TenantOperation => ({
  id: "op-1",
  type: "PROJECT_DELETE",
  state: "RUNNING",
  createdAt: "2026-12-10T10:00:00Z",
  updatedAt: "2026-12-10T10:00:00Z",
  tenantId: COMPANY,
  resourceId: projectId,
  failureCode: null,
});
const accepted = (projectId = "project-1") => () => Promise.resolve(operation(projectId));
const refused = (status: number, code: string) => () => Promise.reject(Object.assign(new Error("the server's words"), { status, code, requestId: "rid-1" }));
const lost = () => () => Promise.reject(new TypeError("Failed to fetch"));
/** An answer that never comes until `release` is called. */
function held() {
  let release: () => void = () => undefined;
  const promise = new Promise<unknown>((resolve) => {
    release = () => resolve(operation("project-1"));
  });
  return { answer: () => promise, release };
}

const project = (extra: Partial<Project> = {}): Project => ({
  id: "project-1",
  projectKey: "WEB",
  name: "Website",
  createdBy: "user-anna",
  createdAt: "2026-08-01T09:00:00Z",
  updatedAt: "2026-08-01T09:00:00Z",
  archivedAt: null,
  version: "7",
  description: "The storefront",
  color: null,
  currentUserRole: "ADMIN",
  ...extra,
});

function providers(store: ProjectDeletionStore | null, companies = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(["project-stats"], [{ projectId: "project-1", issueCount: 12, memberCount: 2, members: [] }]);
  const address = { companyId: COMPANY, go: () => undefined, href: (path: string) => path };
  const wrap = (children: ReactNode) => (
    <QueryClientProvider client={queryClient}>
      <CompanyAddressContext.Provider value={companies ? address : null}>
        <ProjectDeletionsContext.Provider value={store}>{children}</ProjectDeletionsContext.Provider>
      </CompanyAddressContext.Provider>
    </QueryClientProvider>
  );
  return { queryClient, wrap };
}

function newStore() {
  return new ProjectDeletionStore({ read: () => new Promise(() => undefined) });
}

function renderStep(target: Project = project()) {
  const store = newStore();
  const { wrap, queryClient } = providers(store);
  const onClose = vi.fn();
  const onAccepted = vi.fn();
  render(wrap(<DeleteProjectModal company="Northwind" companyId={COMPANY} onAccepted={onAccepted} onClose={onClose} project={target} />));
  const dialog = screen.getByRole("dialog", { name: "Delete project" });
  const field = within(dialog).getByLabelText("Type WEB to confirm");
  const answerButton = () => within(dialog).getByRole("button", { name: "Delete project" });
  return { store, queryClient, onClose, onAccepted, dialog, field, answerButton };
}

beforeEach(() => {
  calls.sent = [];
  calls.answers = [];
});
afterEach(() => vi.restoreAllMocks());

/** The ids an element is described by, as the texts they name, in order. */
const descriptions = (element: HTMLElement) =>
  (element.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? null);

describe("the step", () => {
  it("says whose and what goes, with the cached issue count, and opens with focus on its title (R2b, R3, R8)", () => {
    const { dialog, field, answerButton } = renderStep();
    expect(within(dialog).getByText("WEB", { selector: ".key-badge" })).toBeInTheDocument();
    expect(within(dialog).getByText("Website")).toHaveAttribute("title", "Website");
    // Text matching folds the no-break space into a space; the raw text keeps it.
    const consequence = within(dialog).getByText(
      "WEB and everything in it will be deleted for everyone: 12 issues, with their comments, attachments and work log.",
    );
    expect(consequence.textContent).toContain("12\u00A0issues");
    expect(within(dialog).getByText(/^This can’t be undone\. There’s no trash/)).toBeInTheDocument();
    // The warning is read before the field: the title has focus, as Edit project's door puts it, and is no Tab stop.
    expect(within(dialog).getByRole("heading", { name: "Delete project" })).toHaveFocus();
    expect(field).not.toHaveFocus();
    expect(tabbables(dialog)).toEqual([
      within(dialog).getByRole("button", { name: "Close" }),
      field,
      within(dialog).getByRole("button", { name: "Cancel" }),
      answerButton(),
    ]);
    expect(field).toHaveAttribute("autocapitalize", "characters");
    expect(field).toHaveAttribute("maxlength", "64");
  });

  it("describes the answer by both consequences, the first then the second (R3)", () => {
    const { answerButton } = renderStep();
    expect(descriptions(answerButton())).toEqual([
      "WEB and everything in it will be deleted for everyone: 12\u00A0issues, with their comments, attachments and work log.",
      "This can’t be undone. There’s no trash: Taska can’t restore WEB or anything in it, and nothing from it carries over to a new project.",
    ]);
  });

  it("keeps the answer steadily unavailable until the key matches — a press sends nothing, hints and selects", () => {
    const { field, answerButton } = renderStep();
    expect(answerButton()).toHaveAttribute("aria-disabled", "true");
    expect(answerButton()).toHaveClass("is-unavailable");
    // A focusable button, never `disabled` (§4.1).
    expect(answerButton()).not.toBeDisabled();
    fireEvent.change(field, { target: { value: "web" } });
    fireEvent.click(answerButton());
    expect(calls.sent).toEqual([]);
    expect(screen.getByText("Type WEB exactly as shown, with the same capitals.")).toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(field, { target: { value: "  WEB " } });
    expect(answerButton()).not.toHaveAttribute("aria-disabled");
    expect(answerButton()).toHaveAttribute("aria-describedby");
    expect(screen.queryByText("Type WEB exactly as shown, with the same capitals.")).not.toBeInTheDocument();
  });

  it("sends the trimmed key with the project's version, on Enter in the field", async () => {
    const { field, store, onAccepted, onClose } = renderStep();
    answer(accepted());
    fireEvent.change(field, { target: { value: " WEB  " } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(onAccepted).toHaveBeenCalledTimes(1));
    expect(calls.sent).toEqual([{ tenantId: COMPANY, projectId: "project-1", version: "7", confirmedProjectKey: "WEB", key: expect.any(String) }]);
    expect(store.getSnapshot()).toMatchObject([{ projectId: "project-1", projectKey: "WEB", phase: "running" }]);
    expect(store.intent("project-1")).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a held Enter's repeats are not presses: after a 412 the new version waits for a fresh press", async () => {
    const { field, answerButton } = renderStep();
    answer(refused(412, "VERSION_CONFLICT"), accepted());
    fireEvent.change(field, { target: { value: "WEB" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(await screen.findByText(/^WEB was changed elsewhere after this window opened/)).toBeInTheDocument();
    await waitFor(() => expect(answerButton()).not.toHaveAttribute("aria-disabled"));
    // The key still held: its repeats, in the field, with Cmd/Ctrl, and on the answer — whose own Enter-click is
    // taken off it (`false`: the default prevented) — send nothing.
    fireEvent.keyDown(field, { key: "Enter", repeat: true });
    fireEvent.keyDown(field, { key: "Enter", repeat: true, ctrlKey: true });
    fireEvent.keyDown(field, { key: "Enter", repeat: true, metaKey: true });
    expect(fireEvent.keyDown(answerButton(), { key: "Enter", repeat: true })).toBe(false);
    await act(async () => undefined);
    expect(calls.sent).toHaveLength(1);
    // A fresh press does.
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(calls.sent).toHaveLength(2));
    expect(calls.sent[0].key).not.toBe(calls.sent[1].key);
  });

  it("Cmd/Ctrl+Enter anywhere in the step answers too", async () => {
    const { field, answerButton, onAccepted } = renderStep();
    answer(accepted());
    fireEvent.change(field, { target: { value: "WEB" } });
    fireEvent.keyDown(answerButton(), { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(onAccepted).toHaveBeenCalledTimes(1));
    expect(calls.sent).toHaveLength(1);
  });

  it("a double click sends one request; while it is out both buttons are in flight and Esc does nothing", async () => {
    const { field, answerButton, dialog, onClose } = renderStep();
    const out = held();
    answer(out.answer);
    fireEvent.change(field, { target: { value: "WEB" } });
    // Two clicks before React has heard the first: the latch lets one through.
    fireEvent.click(answerButton());
    fireEvent.click(answerButton());
    await waitFor(() => expect(calls.sent).toHaveLength(1));
    await waitFor(() => expect(answerButton()).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(answerButton());
    expect(answerButton()).not.toHaveClass("is-unavailable");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveAttribute("aria-disabled", "true");
    expect(field).toHaveAttribute("readonly");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => out.release());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(calls.sent).toHaveLength(1);
  });

  it("after an answer that never came, the next press re-sends the same intent — key, version and typed key", async () => {
    const { field, answerButton, store } = renderStep();
    answer(lost(), refused(500, "INTERNAL"), accepted());
    fireEvent.change(field, { target: { value: "WEB" } });
    fireEvent.click(answerButton());
    expect(
      await screen.findByText("Taska couldn’t confirm that the deletion started. Press Delete project again to check — it won’t start a second one."),
    ).toBeInTheDocument();
    expect(store.intent("project-1")).toMatchObject({ open: true, keyText: "WEB", version: "7" });
    // Typed differently, still matching: what goes is the frozen intent.
    fireEvent.change(field, { target: { value: " WEB" } });
    fireEvent.click(answerButton());
    await waitFor(() => expect(calls.sent).toHaveLength(2));
    await waitFor(() => expect(answerButton()).not.toHaveAttribute("aria-disabled"));
    fireEvent.click(answerButton());
    await waitFor(() => expect(calls.sent).toHaveLength(3));
    expect(new Set(calls.sent.map((sent) => sent.key)).size).toBe(1);
    expect(calls.sent.map((sent) => [sent.version, sent.confirmedProjectKey])).toEqual([
      ["7", "WEB"],
      ["7", "WEB"],
      ["7", "WEB"],
    ]);
  });

  it("after an answer that said something, the next press is a new request with a new key", async () => {
    const { field, answerButton } = renderStep();
    answer(refused(409, "PROJECT_DELETING"), accepted());
    fireEvent.change(field, { target: { value: "WEB" } });
    fireEvent.click(answerButton());
    expect(await screen.findByText("WEB can’t be deleted right now: another change to it is still in progress.")).toBeInTheDocument();
    fireEvent.click(answerButton());
    await waitFor(() => expect(calls.sent).toHaveLength(2));
    expect(calls.sent[0].key).not.toBe(calls.sent[1].key);
  });

  it("each press of the same refusal is announced again (a new note)", async () => {
    const { field, answerButton } = renderStep();
    answer(refused(409, "PROJECT_DELETING"), refused(409, "PROJECT_DELETING"));
    fireEvent.change(field, { target: { value: "WEB" } });
    fireEvent.click(answerButton());
    const first = await screen.findByRole("alert");
    fireEvent.click(answerButton());
    await waitFor(() => expect(calls.sent).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole("alert")).not.toBe(first));
  });

  it("422: the field invalid, focused, its value selected — the server's words on the detail line", async () => {
    const { field, answerButton } = renderStep();
    answer(refused(422, "CONFIRMATION_REQUIRED"));
    fireEvent.change(field, { target: { value: "WEB" } });
    fireEvent.click(answerButton());
    expect(await screen.findByText("Taska didn’t accept the key you typed, so WEB was not deleted.")).toBeInTheDocument();
    expect(screen.getByText(/the server's words/)).toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(field, { target: { value: "WEB " } });
    expect(field).not.toHaveAttribute("aria-invalid");
  });

  it("412: the typed key stays, the version is read again with the answer in flight, and the next press is a new key", async () => {
    const { field, answerButton, queryClient } = renderStep();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    answer(refused(412, "VERSION_CONFLICT"), accepted());
    fireEvent.change(field, { target: { value: "WEB" } });
    fireEvent.click(answerButton());
    expect(
      await screen.findByText(
        "WEB was changed elsewhere after this window opened, so it was not deleted. Press Delete project again to delete it as it is now.",
      ),
    ).toBeInTheDocument();
    expect(field).toHaveValue("WEB");
    expect(invalidate).toHaveBeenCalledWith({ queryKey: projectContextKey("project-1") });
    await waitFor(() => expect(answerButton()).not.toHaveAttribute("aria-disabled"));
    fireEvent.click(answerButton());
    await waitFor(() => expect(calls.sent).toHaveLength(2));
    expect(calls.sent[0].key).not.toBe(calls.sent[1].key);
  });

  it("404: the answer goes, Cancel becomes Close, focus on the note", async () => {
    const { field, answerButton, dialog } = renderStep();
    answer(refused(404, "RESOURCE_NOT_FOUND"));
    fireEvent.change(field, { target: { value: "WEB" } });
    fireEvent.click(answerButton());
    expect(await screen.findByText("WEB no longer exists, or you no longer have access to it.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Delete project" })).not.toBeInTheDocument();
    expect(dialog.querySelector(".project-delete-cancel")).toHaveTextContent("Close");
    await waitFor(() => expect(dialog.querySelector(".project-delete-refusal")).toHaveFocus());
  });
});

describe("Edit project's second row", () => {
  function renderEdit(target: Project, options: { companies?: boolean; store?: boolean } = {}) {
    const { companies = true, store: withStore = true } = options;
    const { wrap, queryClient } = providers(withStore ? newStore() : null, companies);
    queryClient.setQueryData<Project[]>(["projects"], [target]);
    queryClient.setQueryData(projectContextKey(target.id), { project: target, role: "ADMIN" } as unknown as ProjectContext);
    const onClose = vi.fn();
    const view = render(wrap(<EditProjectModal onClose={onClose} project={target} />));
    /** The list re-read dropped the row: the dialog's caller says so (`/projects`' `unlisted`). */
    const dropFromList = () => view.rerender(wrap(<EditProjectModal onClose={onClose} project={target} unlisted />));
    return { onClose, dropFromList };
  }

  /** Into the step, the key typed, and the answer pressed — focused first, as a press of it would leave it. */
  async function pressDelete(answers: Array<() => Promise<unknown>>) {
    fireEvent.click(screen.getByRole("button", { name: "Delete project" }));
    const step = await screen.findByRole("dialog", { name: "Delete project" });
    answer(...answers);
    fireEvent.change(within(step).getByLabelText("Type WEB to confirm"), { target: { value: "WEB" } });
    const accept = within(step).getByRole("button", { name: "Delete project" });
    accept.focus();
    fireEvent.click(accept);
    return step;
  }

  it("offers deletion to the project's ADMIN in a company, under the archive row that now says it still counts", () => {
    renderEdit(project());
    const zone = screen.getByRole("region", { name: "Archive or delete project" });
    expect(within(zone).getByText("Archiving hides WEB from Projects and makes its board read-only. It still counts in the company’s usage.")).toBeInTheDocument();
    expect(within(zone).getByText("Deleting removes WEB and all its issues permanently.")).toBeInTheDocument();
    expect(within(zone).getByRole("button", { name: "Delete project" })).toBeInTheDocument();
  });

  it("offers nothing without a version, without the company's record, or in today's build", () => {
    renderEdit(project({ version: null }));
    expect(screen.queryByRole("button", { name: "Delete project" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Archive project" })).toBeInTheDocument();
  });

  it("offers nothing in today's build, where the archive row is as it was", () => {
    renderEdit(project(), { companies: false, store: false });
    expect(screen.queryByRole("button", { name: "Delete project" })).not.toBeInTheDocument();
    expect(screen.getByText("Archiving hides WEB from Projects and makes its board read-only.")).toBeInTheDocument();
  });

  it("changes the dialog's content to the step, keeps what was typed in the form, and Esc comes back with focus on the trigger", async () => {
    renderEdit(project());
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Website, renamed" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete project" }));
    const dialog = screen.getByRole("dialog", { name: "Delete project" });
    await waitFor(() => expect(within(dialog).getByRole("heading", { name: "Delete project" })).toHaveFocus());
    expect(within(dialog).getByLabelText("Type WEB to confirm")).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    const edit = await screen.findByRole("dialog", { name: "Edit project" });
    expect(within(edit).getByLabelText("Name")).toHaveValue("Website, renamed");
    await waitFor(() => expect(within(edit).getByRole("button", { name: "Delete project" })).toHaveFocus());
  });

  it("its answer is described by both consequences too", async () => {
    renderEdit(project());
    fireEvent.click(screen.getByRole("button", { name: "Delete project" }));
    const step = await screen.findByRole("dialog", { name: "Delete project" });
    expect(descriptions(within(step).getByRole("button", { name: "Delete project" }))).toEqual([
      "WEB and everything in it will be deleted for everyone: 12\u00A0issues, with their comments, attachments and work log.",
      "This can’t be undone. There’s no trash: Taska can’t restore WEB or anything in it, and nothing from it carries over to a new project.",
    ]);
  });

  it("after a 404 the step's «Close» closes the whole dialog, and so does Esc — not back to the edit view (P5)", async () => {
    const { onClose } = renderEdit(project());
    const step = await pressDelete([refused(404, "RESOURCE_NOT_FOUND")]);
    expect(await within(step).findByText("WEB no longer exists, or you no longer have access to it.")).toBeInTheDocument();
    const close = step.querySelector<HTMLButtonElement>(".project-delete-cancel");
    expect(close).toHaveTextContent("Close");
    fireEvent.click(close!);
    expect(onClose).toHaveBeenCalledTimes(1);
    // The caller decides when the dialog goes; it was not sent back to Edit project meanwhile.
    expect(screen.getByRole("dialog", { name: "Delete project" })).toBe(step);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog", { name: "Edit project" })).not.toBeInTheDocument();
  });

  it("an answer that never came, carried into the «unlisted» view, says the deletion may be under way — detail kept, not announced, focus on the note (RR-N2)", async () => {
    const { dropFromList } = renderEdit(project());
    const step = await pressDelete([refused(503, "UNAVAILABLE")]);
    // Inside the step, where the answer still is, R9's own sentence.
    expect(
      await within(step).findByText("Taska couldn’t confirm that the deletion started. Press Delete project again to check — it won’t start a second one."),
    ).toBeInTheDocument();

    dropFromList();
    const edit = await screen.findByRole("dialog", { name: "Edit project" });
    const sentence = within(edit).getByText(
      "Taska couldn’t confirm that the deletion of WEB started. A project leaves Projects as soon as its deletion starts, so it may already be under way.",
    );
    expect(within(edit).queryByText(/Press Delete project again/)).not.toBeInTheDocument();
    expect(within(edit).queryByRole("alert")).not.toBeInTheDocument();
    expect(sentence).not.toHaveAttribute("role");
    const note = edit.querySelector(".project-delete-refusal");
    // The detail stays: the server's words and the request id.
    expect(note).toHaveTextContent("the server's words");
    expect(note).toHaveTextContent("rid-1");
    await waitFor(() => expect(note).toHaveFocus());
  });

  it("a refusal that said something keeps its own sentence when it is carried into the «unlisted» view", async () => {
    const { dropFromList } = renderEdit(project());
    const step = await pressDelete([refused(409, "PROJECT_DELETING")]);
    expect(await within(step).findByText("WEB can’t be deleted right now: another change to it is still in progress.")).toBeInTheDocument();
    dropFromList();
    const edit = await screen.findByRole("dialog", { name: "Edit project" });
    expect(within(edit).getByText("WEB can’t be deleted right now: another change to it is still in progress.")).toBeInTheDocument();
    expect(within(edit).queryByText(/may already be under way/)).not.toBeInTheDocument();
    // On its note, not in Name: the edit view's return mounts the field's `autoFocus`, which is no place the reader chose (R8).
    await waitFor(() => expect(edit.querySelector(".project-delete-refusal")).toHaveFocus());
    expect(within(edit).getByLabelText("Name")).not.toHaveFocus();
  });

  it("Cancel comes back too, and the step starts untouched next time", async () => {
    renderEdit(project());
    fireEvent.click(screen.getByRole("button", { name: "Delete project" }));
    fireEvent.change(screen.getByLabelText("Type WEB to confirm"), { target: { value: "WE" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await screen.findByRole("dialog", { name: "Edit project" });
    fireEvent.click(screen.getByRole("button", { name: "Delete project" }));
    expect(screen.getByLabelText("Type WEB to confirm")).toHaveValue("");
  });
});
