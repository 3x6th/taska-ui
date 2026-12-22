import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi } from "../api/TaskaApi";
import type { ManagementCommand, ManagementResource, ManagementResult, ManagementQuery } from "../api/adminManagement";
import { MockAdminManagement } from "../api/mock/MockAdminManagement";
import { MOCK_ACCOUNT_IDS as ids, MockTaskaStore } from "../api/mock/MockTaskaApi";
import { MockTenantServer } from "../api/mock/MockTenantServer";
import { MemoryStorage } from "../test/memoryStorage";
import { AdminHostContext } from "./adminHost";
import { AdminManagementSection } from "./AdminManagementSection";
let who: string;
let listeners: Set<() => void>;
let model: MockAdminManagement;
let api: TaskaApi;
let execute: ReturnType<typeof vi.fn>;
function setup(resource: ManagementResource = "accounts", onManagementAccessEnded?: (actor: string, receipt: string) => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const tree = (kind: ManagementResource) => <QueryClientProvider client={client}><AdminHostContext.Provider value={{ api, onManagementAccessEnded }}><AdminManagementSection resource={kind} /></AdminHostContext.Provider></QueryClientProvider>;
  const rendered = render(tree(resource));
  return { rerender: (kind: ManagementResource) => rendered.rerender(tree(kind)) };
}
const field = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function lookup(id: string = ids.sofia) {
  field("Account UUID", id);
  fireEvent.click(screen.getByRole("button", { name: "Look up account" }));
  await screen.findByRole("region", { name: "Selected record" });
}
async function review(action = "Block account") {
  fireEvent.click(await screen.findByRole("button", { name: action }));
  field("Reason", "Verified reason");
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  fireEvent.click(screen.getByRole("checkbox"));
  return within(screen.getByRole("dialog")).getByRole("button", { name: action });
}
beforeEach(() => {
  who = ids.mark; listeners = new Set();
  const local = new MemoryStorage();
  const store = new MockTaskaStore(); store.restoreSession(ids.mark);
  const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
  model = new MockAdminManagement(local, store, () => server.managementCompanies(), () => server.managementPlans(), (id, enabled) => server.managementPlatformBlock(id, enabled));
  execute = vi.fn(async (command: ManagementCommand) => model.execute(command));
  api = { currentAccountId: () => who, currentAccountSessionId: () => "test-family", onWorkspaceChange: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    readAdminManagement: vi.fn(async (query: ManagementQuery) => model.read(query)), executeAdminManagement: execute,
  } as unknown as TaskaApi;
});
describe("administrative management UI", () => {
  it("looks up once, focuses Cancel then Back restores Review without losing text", async () => {
    setup(); await lookup();
    expect(api.readAdminManagement).toHaveBeenCalledTimes(1);
    await review();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(dialog).toHaveTextContent("State: Active → Blocked");
    expect(dialog).not.toHaveTextContent("Before:");
    expect(dialog).not.toHaveTextContent("Confirmedtrue");
    fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));
    expect(screen.getByRole("button", { name: "Review action" })).toHaveFocus();
    expect(screen.getByLabelText("Reason")).toHaveValue("Verified reason");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("keeps the original request across navigation after a lost response", async () => {
    execute.mockImplementationOnce(async command => { model.execute(command); throw new TypeError("lost"); });
    const ui = setup(); await lookup(); fireEvent.click(await review());
    await screen.findByRole("button", { name: "Retry same request" });
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    ui.rerender("flags");
    fireEvent.click(await screen.findByRole("button", { name: "Resume original request" }));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
    await screen.findByRole("region", { name: "Administrative action result" });
    expect(execute.mock.calls[0][0]).toEqual(execute.mock.calls[1][0]);
    expect(execute.mock.calls[1][0].resource).toBe("accounts");
  });
  it("hides data, commands and replay after a definite denial while keeping its request ID", async () => {
    execute.mockRejectedValueOnce(Object.assign(new Error("Refused"), { status: 403, code: "SCOPE_DENIED", requestId: "management-denied" }));
    setup(); await lookup(); fireEvent.click(await review());
    expect(await screen.findByText("management-denied")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Selected record" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resume original request" })).not.toBeInTheDocument();
  });
  it("preserves reason and accessible server errors after a definite validation refusal", async () => {
    execute.mockRejectedValueOnce(Object.assign(new Error("Invalid fields"), { status: 400, code: "VALIDATION_FAILED", requestId: "validation-id",
      violations: [{ field: "reason", code: "INVALID", message: "Use a verified explanation." }] }));
    setup(); await lookup(); fireEvent.click(await review());
    const reason = await screen.findByLabelText("Reason");
    await waitFor(() => expect(reason).toHaveFocus());
    expect(reason).toHaveValue("Verified reason");
    expect(reason).toHaveAttribute("aria-invalid", "true");
    expect(reason).toHaveAccessibleDescription("Use a verified explanation.");
    expect(screen.getAllByText("Use a verified explanation.")).toHaveLength(1);
    expect(screen.getByText("validation-id")).toBeVisible();
  });
  it("a version conflict needs a refresh and a new confirmation", async () => {
    execute.mockImplementationOnce(async command => { model.execute(command); throw Object.assign(new Error("Changed"), { status: 412, details: { code: "VERSION_CONFLICT" } }); });
    setup(); await lookup(); fireEvent.click(await review());
    await screen.findByText(/The version changed/);
    expect(screen.getByRole("dialog").querySelector(".primary-button")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await screen.findByRole("button", { name: "Unblock account" });
    fireEvent.click(await review("Unblock account"));
    await screen.findByRole("region", { name: "Administrative action result" });
    expect(execute.mock.calls[1][0].key).not.toBe(execute.mock.calls[0][0].key);
    expect(execute.mock.calls[1][0].version).toBe("2");
  });
  it("removes the previous account's view and ignores its delayed result", async () => {
    let release!: (result: ManagementResult) => void;
    execute.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    setup(); await lookup(); fireEvent.click(await review());
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    act(() => { who = ids.anna; listeners.forEach(listener => listener()); });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => release({ row: { id: ids.sofia, version: "2", fields: { userId: ids.sofia, state: "BLOCKED", role: "USER" } } }));
    expect(screen.queryByRole("region", { name: "Administrative action result" })).not.toBeInTheDocument();
  });
  it("REST unavailable shows neither an empty error nor an unusable create button", async () => {
    vi.mocked(api.readAdminManagement).mockResolvedValue({ items: [], nextCursor: null, unavailable: "Administrative plan commands are unavailable." });
    setup("plans");
    await screen.findByText("Administrative plan commands are unavailable.");
    expect(screen.queryByRole("button", { name: "Create draft" })).not.toBeInTheDocument();
    expect(screen.queryByText("No plans on this page.")).not.toBeInTheDocument();
    expect(execute).not.toHaveBeenCalled();
  });
});

it("does not mix in known plan drafts when switching to another management section", async () => {
  const ui = setup("plans");
  const create = await screen.findByRole("button", { name: "Create draft" });
  await waitFor(() => expect(create).toBeEnabled());
  fireEvent.click(create);
  field("Plan code", "PILOT"); field("Plan name", "Pilot");
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create draft" }));
  await screen.findByRole("region", { name: "Administrative action result" });
  for (const resource of ["companies", "accounts", "flags"] as ManagementResource[]) {
    ui.rerender(resource);
    expect(screen.queryByRole("button", { name: /Pilot/ })).not.toBeInTheDocument();
  }
  ui.rerender("plans");
  expect(await screen.findByRole("button", { name: /Pilot/ })).toBeVisible();
});

it("focuses a neutral server result only after the accepted read settles", async () => {
  setup(); await lookup(); fireEvent.click(await review());
  const heading = await screen.findByRole("heading", { name: "Server response" });
  await waitFor(() => expect(heading).toHaveFocus());
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("unknown Escape returns focus to Resume and discarding focuses an honest local result", async () => {
  execute.mockRejectedValueOnce(new TypeError("lost"));
  setup(); await lookup(); fireEvent.click(await review());
  await screen.findByRole("button", { name: "Retry same request" });
  fireEvent.keyDown(window, { key: "Escape" });
  const resume = await screen.findByRole("button", { name: "Resume original request" });
  await waitFor(() => expect(resume).toHaveFocus());
  fireEvent.click(screen.getByRole("button", { name: "Discard replay" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
  fireEvent.click(within(dialog).getByRole("checkbox"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Discard replay" }));
  const heading = await screen.findByRole("heading", { name: "Original replay discarded" });
  await waitFor(() => expect(heading).toHaveFocus());
  expect(execute).toHaveBeenCalledTimes(1);
});

it.each([412, 409, 404])("does not recover an unverified draft after a definite publication refusal %i and navigation", async status => {
  const ui = setup("plans");
  const create = await screen.findByRole("button", { name: "Create draft" });
  await waitFor(() => expect(create).toBeEnabled());
  fireEvent.click(create);
  field("Plan code", "PILOT");
  field("Plan name", "Pilot");
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create draft" }));
  await screen.findByRole("heading", { name: "Server response" });
  execute.mockRejectedValueOnce(Object.assign(new Error("Publication refused"), { status, code: status === 412 ? "VERSION_CONFLICT" : "INVALID_STATE" }));
  fireEvent.click(screen.getByRole("button", { name: "Publish version" }));
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Publish version" }));
  expect(await screen.findByText(status === 412 ? "VERSION_CONFLICT" : "INVALID_STATE")).toBeVisible();
  await waitFor(() => expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Publish version" })).toBeDisabled());
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  ui.rerender("flags");
  ui.rerender("plans");
  await waitFor(() => expect(screen.queryByText("Loading plans…")).not.toBeInTheDocument());
  expect(screen.queryByRole("button", { name: /Pilot/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Publish version" })).not.toBeInTheDocument();
  expect(execute).toHaveBeenCalledTimes(2);
});

it.each(["SUCCEEDED", "FAILED", "MANUAL_REVIEW", "RUNNING"])("keeps the actual cleanup state %s when own access ends", async state => {
  const ended = vi.fn();
  execute.mockResolvedValueOnce({ operation: { id: crypto.randomUUID(), type: "DELETE_ACCOUNT", state } });
  setup("accounts", ended);
  await lookup(ids.mark);
  fireEvent.click(await review("Delete account"));
  await waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
  expect(ended.mock.calls[0][0]).toBe(ids.mark);
  expect(ended.mock.calls[0][1]).toContain(state);
  if (state === "SUCCEEDED") {
    expect(ended.mock.calls[0][1]).toContain("cleanup completed");
    expect(ended.mock.calls[0][1]).not.toContain("Completion is not confirmed");
  }
});

describe("management confirmation shortcuts", () => {
  it.each(["ctrlKey", "metaKey"])("%s+Enter reviews, requires confirmation, ignores IME/repeats and sends once while busy", async modifier => {
    setup(); await lookup();
    fireEvent.click(screen.getByRole("button", { name: "Block account" }));
    const reason = screen.getByLabelText("Reason");
    field("Reason", "Verified keyboard review");
    const press = (target: HTMLElement, extra = {}) => fireEvent.keyDown(target, { key: "Enter", [modifier]: true, ...extra });
    press(reason, { isComposing: true });
    press(reason, { keyCode: 229 });
    press(reason, { repeat: true });
    expect(screen.getByRole("button", { name: "Review action" })).toBeVisible();
    press(reason);
    const checkbox = screen.getByRole("checkbox");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    press(checkbox);
    expect(execute).not.toHaveBeenCalled();
    fireEvent.click(checkbox);
    press(checkbox, { isComposing: true });
    press(checkbox, { keyCode: 229 });
    press(checkbox, { repeat: true });
    expect(execute).not.toHaveBeenCalled();
    let complete!: (result: ManagementResult) => void;
    execute.mockImplementationOnce(() => new Promise<ManagementResult>(resolve => { complete = resolve; }));
    press(checkbox);
    press(checkbox);
    press(checkbox, { repeat: true });
    expect(execute).toHaveBeenCalledTimes(1);
    const sent = execute.mock.calls[0][0] as ManagementCommand;
    expect(sent.body).toEqual({ confirmed: true, reason: "Verified keyboard review", action: "BLOCK" });
    await act(async () => complete(model.execute(sent)));
    await screen.findByRole("heading", { name: "Server response" });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("a repeated key cannot retry an unknown request, while a new shortcut preserves the same command", async () => {
    execute.mockImplementationOnce(async command => { model.execute(command); throw new TypeError("lost"); });
    setup(); await lookup(); await review();
    const checkbox = screen.getByRole("checkbox");
    fireEvent.keyDown(checkbox, { key: "Enter", ctrlKey: true });
    await screen.findByRole("button", { name: "Retry same request" });
    fireEvent.keyDown(checkbox, { key: "Enter", ctrlKey: true, repeat: true });
    fireEvent.keyDown(checkbox, { key: "Enter", ctrlKey: true, isComposing: true });
    expect(execute).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(checkbox, { key: "Enter", ctrlKey: true });
    await screen.findByRole("heading", { name: "Server response" });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[1][0]).toEqual(execute.mock.calls[0][0]);
  });

  it.each(["ctrlKey", "metaKey"])("discard via %s+Enter requires acknowledgement and never sends another command", async modifier => {
    execute.mockRejectedValueOnce(new TypeError("lost"));
    setup(); await lookup(); fireEvent.click(await review());
    await screen.findByRole("button", { name: "Retry same request" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard replay" }));
    const checkbox = screen.getByRole("checkbox");
    const press = (extra = {}) => fireEvent.keyDown(checkbox, { key: "Enter", [modifier]: true, ...extra });
    press();
    expect(screen.getByRole("dialog", { name: "Discard the original replay?" })).toBeVisible();
    fireEvent.click(checkbox);
    press({ isComposing: true }); press({ repeat: true });
    expect(screen.getByRole("dialog", { name: "Discard the original replay?" })).toBeVisible();
    const reads = vi.mocked(api.readAdminManagement).mock.calls.length;
    press(); press();
    await screen.findByRole("heading", { name: "Original replay discarded" });
    expect(api.readAdminManagement).toHaveBeenCalledTimes(reads + 1);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("retains the destructive recipe and numeric input modes with string values", async () => {
    const ui = setup(); await lookup(ids.nina);
    expect(screen.getByRole("button", { name: "Delete account" })).toHaveClass("management-delete-button");
    await review("Delete account");
    const deletion = within(screen.getByRole("dialog")).getByRole("button", { name: "Delete account" });
    expect(deletion).toHaveClass("management-delete-button");
    expect(deletion).not.toHaveClass("primary-button");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    ui.rerender("plans");
    const create = await screen.findByRole("button", { name: "Create draft" });
    await waitFor(() => expect(create).toBeEnabled());
    fireEvent.click(create);
    for (const label of ["Price in EUR minor units", "SEAT limit", "PROJECT limit", "STORAGE BYTES limit", "TASK LIFETIME limit"]) {
      expect(screen.getByLabelText(label)).toHaveAttribute("inputmode", "numeric");
      expect((screen.getByLabelText(label) as HTMLInputElement).type).toBe("text");
    }
    expect(screen.getByLabelText("Plan name")).not.toHaveAttribute("inputmode");
    field("Price in EUR minor units", "9007199254740993");
    expect(screen.getByLabelText("Price in EUR minor units")).toHaveValue("9007199254740993");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    ui.rerender("flags");
    fireEvent.click(await screen.findByRole("button", { name: /WIRE_RECONCILIATION_TARGET_SECONDS/ }));
    fireEvent.click(screen.getByRole("button", { name: "Change flag" }));
    expect(screen.getByLabelText("New duration in seconds")).toHaveAttribute("inputmode", "numeric");
  });
});
