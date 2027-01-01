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
  model = new MockAdminManagement(local, store, () => server.managementCompanies(), () => server.managementPlans(), (id, enabled) => server.managementPlatformBlock(id, enabled), id => server.managementLastCompanyAdmin(id));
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
    const refused = await within(screen.getByRole("dialog")).findByRole("alert");
    expect(refused).toHaveTextContent(/^This record changed since you opened it\. Close, check the new values, then try again\.$/);
    expect(screen.getAllByText(/This record changed since you opened it/)).toHaveLength(1);
    expect(screen.getByRole("dialog").querySelector(".error-note-detail")).toHaveTextContent("VERSION_CONFLICT");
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
    expect(screen.queryByText(/Create a draft, then publish it/)).toBeNull();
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
  if (status === 412) {
    const refused = await within(screen.getByRole("dialog")).findByRole("alert");
    expect(refused).toHaveTextContent("This record changed since you opened it. Close, check the new values, then try again. This draft must be checked again before publication.");
    expect(screen.queryByText(/The server refused this command/)).toBeNull();
  } else expect(await screen.findByText(/The server refused this command/)).toBeVisible();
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
    for (const label of ["Price in EUR minor units", "Seats limit", "Projects limit", "Storage, bytes limit", "Lifetime tasks limit"]) {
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

it("expands a company inside its own list item and collapses it on the next press", async () => {
  setup("companies");
  const row = await screen.findByRole("button", { name: /Initech/ });
  fireEvent.click(row);
  const card = await screen.findByRole("region", { name: "Selected record" });
  expect(row.closest("li")).toContainElement(card);
  expect(row).toHaveAttribute("aria-expanded", "true");
  expect(row).toHaveAccessibleName(/Active.*Owner pause/);
  fireEvent.click(row);
  expect(screen.queryByRole("region", { name: "Selected record" })).toBeNull();
  expect(row).toHaveAttribute("aria-expanded", "false");
});
it("places the confirmed response in its company's row and updates the restriction summary", async () => {
  setup("companies");
  const row = await screen.findByRole("button", { name: /Initech/ }); fireEvent.click(row);
  fireEvent.click(await screen.findByRole("button", { name: "Block company" }));
  field("Reason", "Verified restriction");
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Block company" }));
  const result = await screen.findByRole("region", { name: "Administrative action result" });
  expect(row.closest("li")).toContainElement(result);
  await waitFor(() => expect(row).toHaveAccessibleName(/Platform block/));
});
it("shows flag values and avoids printing a duplicate identifier", async () => {
  setup("flags");
  const boolean = await screen.findByRole("button", { name: /OWNER_PAUSE/ });
  expect(boolean).toHaveAccessibleName(/true/);
  expect(boolean.querySelector("code")).toBeNull();
  expect(await screen.findByRole("button", { name: /INVITATION_TTL_SECONDS/ })).toHaveAccessibleName(/seconds/);
});
it.each(["accounts", "companies"] as ManagementResource[])("explains an exact missing %s lookup and keeps request ID out of its announcement", async resource => {
  vi.mocked(api.readAdminManagement).mockRejectedValue(Object.assign(new Error("RESOURCE_NOT_FOUND"), { status: 404, code: "RESOURCE_NOT_FOUND", requestId: "missing-record-id" }));
  setup(resource);
  if (resource === "accounts") { field("Account UUID", ids.sofia); fireEvent.click(screen.getByRole("button", { name: "Look up account" })); }
  const note = await screen.findByRole("alert");
  expect(note).toHaveTextContent(resource === "accounts" ? "No account with this UUID." : "No company with this UUID.");
  expect(note).not.toHaveTextContent("missing-record-id");
  expect(screen.getByText("missing-record-id")).toBeVisible();
  expect(document.querySelector(".management-list")).toBeNull();
});
it("marks an invalid local reason and explains it without sending a command", async () => {
  setup(); await lookup();
  fireEvent.click(await screen.findByRole("button", { name: "Block account" }));
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  expect(screen.getByLabelText("Reason")).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByLabelText("Reason")).toHaveAccessibleDescription(/Enter a reason/);
  expect(execute).not.toHaveBeenCalled();
});
it("previews the exact euro price and shows the published price in the row", async () => {
  setup("plans");
  const create = await screen.findByRole("button", { name: "Create draft" });
  await waitFor(() => expect(create).toBeEnabled()); fireEvent.click(create);
  field("Price in EUR minor units", "4000");
  expect(screen.getByLabelText("Price in EUR minor units")).toHaveAccessibleDescription(/4000 = €40/);
  expect(screen.getByLabelText("Seats limit")).toBeVisible();
});
it("keeps LAST_ADMIN accurate for either a company or a platform administrator", async () => {
  execute.mockRejectedValueOnce(Object.assign(new Error("LAST_ADMIN"), { status: 409, code: "LAST_ADMIN" }));
  setup(); await lookup(ids.nina); fireEvent.click(await review("Delete account"));
  const note = await screen.findByRole("alert");
  expect(note).toHaveTextContent("affected company or the platform");
  expect(note).not.toHaveTextContent("global administrator");
});

it("replaces a stale server validation error with a described local reason error", async () => {
  execute.mockRejectedValueOnce(Object.assign(new Error("Invalid fields"), { status: 400, code: "VALIDATION_FAILED", violations: [{ field: "reason", code: "INVALID", message: "Use a verified explanation." }] }));
  setup(); await lookup(); fireEvent.click(await review());
  const reason = await screen.findByLabelText("Reason");
  await waitFor(() => expect(reason).toHaveAccessibleDescription("Use a verified explanation."));
  expect(screen.getByText("Use a verified explanation.").closest(".error-note")).not.toBeNull();
  expect(reason.closest(".field")?.querySelector(".field-error")).toBeNull();
  field("Reason", ""); fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  expect(reason).toHaveAttribute("aria-invalid", "true");
  expect(reason).toHaveAccessibleDescription("Enter a reason of 1–1000 characters.");
  expect(document.getElementById(reason.getAttribute("aria-describedby")!)).toBeInTheDocument();
  expect(screen.queryByText("Use a verified explanation.")).toBeNull();
  expect(execute).toHaveBeenCalledTimes(1);
});

it("renders every violation of one field on a separate labelled line and describes it by the first line", async () => {
  execute.mockRejectedValueOnce(Object.assign(new Error("Invalid fields"), { status: 400, code: "VALIDATION_FAILED", violations: [
    { field: "reason", code: "INVALID", message: "Use a verified explanation." },
    { field: "reason", code: "TOO_SHORT", message: "Include the case reference." },
  ] }));
  setup(); await lookup(); fireEvent.click(await review());
  const reason = await screen.findByLabelText("Reason");
  await waitFor(() => expect(reason).toHaveAttribute("aria-invalid", "true"));
  const lines = [...screen.getByRole("dialog").querySelectorAll<HTMLSpanElement>(".management-error-field")];
  expect(lines.map(line => line.textContent?.trim())).toEqual([
    "Reason: Use a verified explanation.", "Reason: Include the case reference.",
  ]);
  expect(lines[0].id).not.toBe("");
  expect(lines[1].id).not.toBe(lines[0].id);
  expect(reason).toHaveAttribute("aria-describedby", lines[0].id);
  expect(reason).toHaveAccessibleDescription("Reason: Use a verified explanation.");
  expect(reason).toHaveValue("Verified reason");
});
it("orders violation lines by the visible form fields while retaining same-field server order", async () => {
  execute.mockRejectedValueOnce(Object.assign(new Error("Invalid fields"), { status: 400, code: "VALIDATION_FAILED", violations: [
    { field: "limits[3].limit", code: "INVALID", message: "Check the lifetime limit." },
    { field: "price.amountMinor", code: "INVALID", message: "Check the price." },
    { field: "name", code: "INVALID", message: "Check the plan name." },
    { field: "price.amountMinor", code: "INVALID", message: "Use whole minor units." },
  ] }));
  setup("plans");
  const create = await screen.findByRole("button", { name: "Create draft" });
  await waitFor(() => expect(create).toBeEnabled()); fireEvent.click(create);
  field("Plan code", "PILOT"); field("Plan name", "Pilot");
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create draft" }));
  const name = await screen.findByLabelText("Plan name");
  await waitFor(() => expect(name).toHaveAttribute("aria-invalid", "true"));
  const lines = [...screen.getByRole("dialog").querySelectorAll<HTMLSpanElement>(".management-error-field")];
  expect(lines.map(line => line.textContent?.trim().split(": ").at(-1))).toEqual([
    "Check the plan name.", "Check the price.", "Use whole minor units.", "Check the lifetime limit.",
  ]);
  expect(new Set(lines.map(line => line.id)).size).toBe(lines.length);
  expect(name).toHaveAttribute("aria-describedby", lines[0].id);
  expect(screen.getByLabelText("Price in EUR minor units")).toHaveAttribute("aria-describedby", lines[1].id);
  expect(screen.getByLabelText("Lifetime tasks limit")).toHaveAttribute("aria-describedby", lines[3].id);
  expect(name).toHaveFocus();
});

it.each([false, true])("normalizes explicit price aliases with unique stable row IDs (canonical first: %s)", async canonicalFirst => {
  const priceErrors = [
    { field: "amountMinor", code: "INVALID", message: "Check the amount." },
    { field: "price.amountMinor", code: "INVALID", message: "Check the EUR price." },
  ];
  if (canonicalFirst) priceErrors.reverse();
  execute.mockRejectedValueOnce(Object.assign(new Error("Invalid fields"), { status: 400, code: "VALIDATION_FAILED", violations: [
    { field: "amountMinor-1", code: "INVALID", message: "Keep the first raw-path error." },
    ...priceErrors,
    { field: "price.amountMinor-1", code: "INVALID", message: "Keep the second raw-path error." },
    { field: "limits[03].limit", code: "INVALID", message: "Keep the undeclared index error." },
  ] }));
  setup("plans");
  const create = await screen.findByRole("button", { name: "Create draft" });
  await waitFor(() => expect(create).toBeEnabled()); fireEvent.click(create);
  field("Plan code", "PILOT"); field("Plan name", "Pilot");
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create draft" }));
  const price = await screen.findByLabelText("Price in EUR minor units");
  await waitFor(() => expect(price).toHaveAttribute("aria-invalid", "true"));
  const lines = [...screen.getByRole("dialog").querySelectorAll<HTMLSpanElement>(".management-error-field")];
  expect(lines.map(line => line.textContent?.trim())).toEqual([
    `Price in EUR minor units: ${priceErrors[0].message}`,
    `Price in EUR minor units: ${priceErrors[1].message}`,
    "Other field: Keep the first raw-path error.",
    "Other field: Keep the second raw-path error.",
    "Other field: Keep the undeclared index error.",
  ]);
  expect(new Set([...document.querySelectorAll("[id]")].map(element => element.id)).size).toBe(document.querySelectorAll("[id]").length);
  expect(price).toHaveAttribute("aria-describedby", lines[0].id);
  expect(price).toHaveAccessibleDescription(`Price in EUR minor units: ${priceErrors[0].message}`);
  expect(screen.getByLabelText("Lifetime tasks limit")).not.toHaveAttribute("aria-invalid");
  const firstId = lines[0].id;
  field("Price in EUR minor units", "4000");
  expect(price).toHaveAttribute("aria-describedby", firstId);
  expect(document.getElementById(firstId)).toHaveTextContent(priceErrors[0].message);
  expect(price).toHaveFocus();
});
it("uses the form's exact labels for plan fields and every quota", async () => {
  const entries = [
    ["capabilities", "Capabilities (comma or newline separated)"],
    ["limits[3].limit", "Lifetime tasks limit"], ["limits[2].limit", "Storage, bytes limit"],
    ["limits[1].limit", "Projects limit"], ["limits[0].limit", "Seats limit"],
    ["price.amountMinor", "Price in EUR minor units"], ["name", "Plan name"], ["code", "Plan code"], ["kind", "Plan kind"],
  ];
  execute.mockRejectedValueOnce(Object.assign(new Error("Invalid fields"), { status: 400, code: "VALIDATION_FAILED",
    violations: entries.map(([path, label]) => ({ field: path, code: "INVALID", message: `Check ${label}.` })),
  }));
  setup("plans");
  const create = await screen.findByRole("button", { name: "Create draft" });
  await waitFor(() => expect(create).toBeEnabled()); fireEvent.click(create);
  field("Plan code", "PILOT"); field("Plan name", "Pilot");
  fireEvent.click(screen.getByRole("button", { name: "Review action" })); fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create draft" }));
  await waitFor(() => expect(screen.getByLabelText("Plan kind")).toHaveAttribute("aria-invalid", "true"));
  const lines = [...screen.getByRole("dialog").querySelectorAll<HTMLSpanElement>(".management-error-field")];
  expect(lines.map(line => line.textContent?.trim())).toEqual([...entries].reverse().map(([, label]) => `${label}: Check ${label}.`));
  for (const [, label] of entries) {
    const control = screen.getByLabelText(label);
    const line = document.getElementById(control.getAttribute("aria-describedby")!);
    expect(line).toHaveTextContent(`${label}: Check ${label}.`);
  }
  expect(screen.getByLabelText("Plan kind")).toHaveFocus();
});
it("does not give a raw suffix path the ID of another reason violation", async () => {
  execute.mockRejectedValueOnce(Object.assign(new Error("Invalid fields"), { status: 400, code: "VALIDATION_FAILED", violations: [
    { field: "reason", code: "INVALID", message: "First reason error." },
    { field: "reason", code: "INVALID", message: "Second reason error." },
    { field: "reason-1", code: "INVALID", message: "Unmapped field error." },
  ] }));
  setup(); await lookup(); fireEvent.click(await review());
  const reason = await screen.findByLabelText("Reason");
  await waitFor(() => expect(reason).toHaveAttribute("aria-invalid", "true"));
  const lines = [...screen.getByRole("dialog").querySelectorAll<HTMLSpanElement>(".management-error-field")];
  expect(lines.map(line => line.textContent?.trim())).toEqual([
    "Reason: First reason error.", "Reason: Second reason error.", "Other field: Unmapped field error.",
  ]);
  expect(new Set(lines.map(line => line.id)).size).toBe(3);
  expect(reason).toHaveAttribute("aria-describedby", lines[0].id);
  expect(reason).toHaveAccessibleDescription("Reason: First reason error.");
});
it("keeps unknown paths visible without falsely marking a control", async () => {
  execute.mockRejectedValueOnce(Object.assign(new Error("Invalid fields"), { status: 400, code: "VALIDATION_FAILED", violations: [
    { field: "reason.field", code: "INVALID", message: "Nested field error." },
    { field: "constructor", code: "INVALID", message: "Unknown field error." },
  ] }));
  setup(); await lookup(); fireEvent.click(await review());
  const reason = await screen.findByLabelText("Reason");
  await screen.findByText("Other field: Nested field error.");
  expect(reason).not.toHaveAttribute("aria-invalid");
  expect(reason).not.toHaveAttribute("aria-describedby");
  expect(screen.getByRole("alert")).toHaveTextContent("Check the details below.");
  expect(screen.getByRole("alert")).toHaveTextContent("Other field: Unknown field error.");
  expect(screen.getByRole("heading", { name: "Block account" })).toHaveFocus();
});
it("keeps quota error IDs and labels stable when the lifetime input becomes visible", async () => {
  execute.mockRejectedValueOnce(Object.assign(new Error("Invalid fields"), { status: 400, code: "VALIDATION_FAILED", violations: [
    { field: "limits[3].limit", code: "INVALID", message: "Check the lifetime limit." },
    { field: "limits[3].unlimited", code: "INVALID", message: "Check unlimited lifetime." },
  ] }));
  setup("plans");
  const create = await screen.findByRole("button", { name: "Create draft" });
  await waitFor(() => expect(create).toBeEnabled()); fireEvent.click(create);
  field("Plan kind", "PAID"); field("Plan code", "PILOT"); field("Plan name", "Pilot"); field("Price in EUR minor units", "4000");
  fireEvent.click(screen.getByRole("checkbox", { name: "Unlimited task lifetime" }));
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /I checked the target/ }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create draft" }));
  const unlimited = await screen.findByRole("checkbox", { name: "Unlimited task lifetime" });
  await waitFor(() => expect(unlimited).toHaveAttribute("aria-invalid", "true"));
  expect(screen.queryByLabelText("Lifetime tasks limit")).not.toBeInTheDocument();
  const unlimitedId = unlimited.getAttribute("aria-describedby");
  expect(unlimited).toHaveAccessibleDescription("Unlimited task lifetime: Check unlimited lifetime.");
  const hiddenLimitLine = screen.getByText("Lifetime tasks limit: Check the lifetime limit.");
  const lifetimeId = hiddenLimitLine.id;
  expect(unlimited).toHaveFocus();
  fireEvent.click(unlimited);
  expect(screen.getByLabelText("Lifetime tasks limit")).toHaveAttribute("aria-describedby", lifetimeId);
  expect(screen.getByLabelText("Lifetime tasks limit")).toHaveAccessibleDescription("Lifetime tasks limit: Check the lifetime limit.");
  expect(unlimited).toHaveAttribute("aria-describedby", unlimitedId);
  expect(new Set([...document.querySelectorAll("[id]")].map(element => element.id)).size).toBe(document.querySelectorAll("[id]").length);
});

it.each([["VERSION_CONFLICT", 409], ["PRECONDITION_FAILED", 412], ["PRECONDITION_REQUIRED", 428]] as const)("announces %s (%i) as the changed record, with the code on the detail line", async (code, status) => {
  execute.mockRejectedValueOnce(Object.assign(new Error("The expected version is stale."), { status, code, requestId: "conflict-id" }));
  setup(); await lookup(); fireEvent.click(await review());
  const dialog = screen.getByRole("dialog");
  const note = await within(dialog).findByRole("alert");
  expect(note).toHaveTextContent(/^This record changed since you opened it\. Close, check the new values, then try again\.$/);
  expect(dialog.querySelector(".error-note-detail")).toHaveTextContent(code);
  expect(within(dialog).queryByText(/The server refused this command/)).toBeNull();
});
it.each([
  { status: 412, code: "UNKNOWN_".repeat(100) },
  { status: 409, code: "PRECONDITION_FAILED" },
])("does not add an unrecognised or unrelated diagnostic code for $status", async refusal => {
  execute.mockRejectedValueOnce(Object.assign(new Error("Server refusal."), refusal, { requestId: "diagnostic-id" }));
  setup(); await lookup(); fireEvent.click(await review());
  const dialog = screen.getByRole("dialog");
  await within(dialog).findByRole("alert");
  expect(dialog).toHaveTextContent("Server refusal.");
  expect(dialog).toHaveTextContent("diagnostic-id");
  expect(dialog).not.toHaveTextContent(refusal.code);
});
it.each([
  { status: 409, code: "ABORTED", details: { code: "VERSION_CONFLICT" } },
  { status: 409, code: "VERSION_CONFLICT" },
  { status: 412, code: "PRECONDITION_FAILED" },
  { status: 412 },
  { status: 428, code: "PRECONDITION_REQUIRED" },
])("keeps a conflicted unconfirmed replay honest and unchanged after $status $code", async refusal => {
  execute.mockImplementationOnce(async command => { model.execute(command); throw new TypeError("lost"); });
  execute.mockRejectedValueOnce(Object.assign(new Error("The expected version is stale."), refusal, { requestId: "replay-conflict-id" }));
  const ui = setup(); await lookup(); fireEvent.click(await review());
  const retry = await screen.findByRole("button", { name: "Retry same request" });
  const original = structuredClone(execute.mock.calls[0][0]);
  const reads = vi.mocked(api.readAdminManagement).mock.calls.length;
  fireEvent.click(retry);
  const dialog = screen.getByRole("dialog");
  const note = await within(dialog).findByRole("alert");
  expect(note).toHaveTextContent(/^This retry has a version conflict\. We still can’t confirm the original result\. Retry the same request or Cancel and refresh the original record\. New actions stay blocked\.$/);
  expect(within(dialog).getAllByRole("alert")).toHaveLength(1);
  expect(within(dialog).queryByText(/We couldn’t confirm whether this went through/)).not.toBeInTheDocument();
  expect(dialog).not.toHaveTextContent("Close, check the new values, then try again");
  expect(dialog.querySelector(".error-note-detail")).toHaveTextContent("The expected version is stale.");
  if (refusal.code) expect(dialog.querySelector(".error-note-detail")).toHaveTextContent(refusal.details?.code ?? refusal.code);
  expect(within(dialog).getByRole("button", { name: "Copy request id replay-conflict-id" })).toBeVisible();
  expect(within(dialog).getByRole("button", { name: "Back" })).toBeDisabled();
  expect(retry).toBeEnabled();
  expect(execute).toHaveBeenCalledTimes(2);
  expect(execute.mock.calls[1][0]).toEqual(original);
  expect(api.readAdminManagement).toHaveBeenCalledTimes(reads);
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("region", { name: "Selected record" })).toHaveTextContent("Active");
  expect(screen.getByRole("button", { name: "Block account" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Unblock account" })).toBeDisabled());
  expect(screen.getByRole("region", { name: "Selected record" })).toHaveTextContent("Blocked");
  ui.rerender("flags");
  fireEvent.click(await screen.findByRole("button", { name: "Resume original request" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("Reason: Verified reason");
  expect(screen.queryByLabelText("Reason")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Retry same request" })).toBeDisabled();
  expect(screen.getByRole("dialog")).not.toHaveTextContent("Close, check the new values, then try again");
  expect(execute).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
  const result = await screen.findByRole("region", { name: "Administrative action result" });
  expect(result).toHaveTextContent("Blocked");
  expect(execute).toHaveBeenCalledTimes(3);
  expect(execute.mock.calls[2][0]).toEqual(original);
  expect(screen.queryByRole("button", { name: "Resume original request" })).not.toBeInTheDocument();
});
it("a conflict reads the record again and keeps commands closed until a read succeeds", async () => {
  execute.mockRejectedValueOnce(Object.assign(new Error("VERSION_CONFLICT"), { status: 412, code: "VERSION_CONFLICT" }));
  setup(); await lookup(); const send = await review();
  const reads = vi.mocked(api.readAdminManagement).mock.calls.length;
  vi.mocked(api.readAdminManagement).mockRejectedValueOnce(new TypeError("offline"));
  fireEvent.click(send);
  const required = await screen.findByText(/Fresh server data is required before another command/);
  await waitFor(() => expect(api.readAdminManagement).toHaveBeenCalledTimes(reads + 1));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(required).toBeVisible();
  expect(screen.getByRole("button", { name: "Block account" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(screen.queryByText(/Fresh server data is required/)).toBeNull());
  expect(api.readAdminManagement).toHaveBeenCalledTimes(reads + 2);
  expect(screen.getByRole("button", { name: "Block account" })).toBeEnabled();
});

async function openDraft() {
  setup("plans");
  const create = await screen.findByRole("button", { name: "Create draft" });
  await waitFor(() => expect(create).toBeEnabled()); fireEvent.click(create);
  field("Plan code", "PILOT"); field("Plan name", "Pilot");
}
async function openDuration() {
  setup("flags");
  fireEvent.click(await screen.findByRole("button", { name: /INVITATION_TTL_SECONDS/ }));
  fireEvent.click(screen.getByRole("button", { name: "Change flag" }));
}
const pressReview = () => fireEvent.click(screen.getByRole("button", { name: "Review action" }));
it.each(["", "abc", "59", "2592001", "99999999999999999999"])("marks and focuses a duration of %j and names the real bounds", async value => {
  await openDuration();
  field("New duration in seconds", value); pressReview();
  const input = screen.getByLabelText("New duration in seconds");
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveFocus();
  expect(input).toHaveAccessibleDescription("Enter whole seconds from 60 to 2592000.");
  expect(screen.getByRole("alert")).toHaveTextContent("Enter whole seconds from 60 to 2592000.");
  expect(execute).not.toHaveBeenCalled();
});
it.each([
  ["Plan code", "pilot", "Plan code: use capital letters, digits and underscores, starting with a letter."],
  ["Plan code", "P".repeat(65), "Plan code: use no more than 64 characters."],
  ["Plan name", " ", "Plan name: enter a name."],
  ["Plan name", "n".repeat(121), "Plan name: use no more than 120 characters."],
  ["Price in EUR minor units", "1.50", "Price in EUR minor units: enter a whole number, digits only."],
  ["Price in EUR minor units", "100", "Price in EUR minor units: enter 0 for a free plan."],
  ["Seats limit", "0", "Seats limit: enter 1 or more."],
  ["Projects limit", "", "Projects limit: enter a whole number, digits only."],
  ["Storage, bytes limit", "9223372036854775808", "Storage, bytes limit: enter 9223372036854775807 or less."],
  ["Lifetime tasks limit", "050", "Lifetime tasks limit: remove the leading zeros."],
  ["Capabilities (comma or newline separated)", "projects.basic, Export", "Capabilities: change “Export”. Use lowercase letters, digits and _ . : - only, starting with a letter."],
  ["Capabilities (comma or newline separated)", "export, export", "Capabilities: remove the repeated “export”."],
])("marks, focuses and names only %s for %j", async (label, value, text) => {
  await openDraft();
  field(label, value); pressReview();
  const input = screen.getByLabelText(label);
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveFocus();
  expect(input).toHaveAccessibleDescription(text);
  expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(1);
  expect(execute).not.toHaveBeenCalled();
});
it("asks a paid plan for a price above zero and starts from the first failing field", async () => {
  await openDraft();
  field("Plan kind", "PAID"); field("Price in EUR minor units", "0"); field("Seats limit", "0"); pressReview();
  expect(screen.getByLabelText("Price in EUR minor units")).toHaveAccessibleDescription("Price in EUR minor units: enter more than 0 for a paid plan.");
  field("Price in EUR minor units", "4000"); pressReview();
  expect(screen.getByLabelText("Price in EUR minor units")).not.toHaveAttribute("aria-invalid");
  expect(screen.getByLabelText("Seats limit")).toHaveFocus();
});
it("a refusal repeated unchanged leaves the next keystrokes where they are typed", async () => {
  await openDraft();
  field("Plan code", ""); pressReview(); pressReview();
  expect(screen.getByLabelText("Plan code")).toHaveFocus();
  const name = screen.getByLabelText("Plan name");
  name.focus();
  field("Plan name", "Pilot p"); expect(name).toHaveFocus();
  field("Plan name", "Pilot pl"); expect(name).toHaveFocus();
});
it("a repeated refusal takes focus back to its field from the button", async () => {
  await openDuration();
  field("New duration in seconds", "1"); pressReview();
  screen.getByRole("button", { name: "Review action" }).focus(); pressReview();
  expect(screen.getByLabelText("New duration in seconds")).toHaveFocus();
});
it("hides the Flags introduction while flags are unavailable", async () => {
  vi.mocked(api.readAdminManagement).mockResolvedValue({ items: [], nextCursor: null, unavailable: "Flags are unavailable." });
  setup("flags");
  await screen.findByText("Flags are unavailable.");
  expect(screen.queryByText(/Changes apply as soon as/)).toBeNull();
});
