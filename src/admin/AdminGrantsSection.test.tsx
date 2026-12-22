import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminGrant, AdminGrantRequest } from "../api/adminGrants";
import type { TaskaApi } from "../api/TaskaApi";
import { WorkspaceClosedError } from "../api/errors";
import { AdminHostContext } from "./adminHost";
import { AdminGrantsSection } from "./AdminGrantsSection";
const { api, state, listeners, defaults } = vi.hoisted(() => {
  const actor = "ac66fa89-1b9a-4bd1-a571-88be2995ab27";
  const id = "922e9874-4124-4aeb-b4a9-7ab4d984d101";
  const company = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
  const other = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b02";
  const listeners = new Set<() => void>();
  const grant = { id, actorUserId: actor, kind: "PAT", name: "Audit report", scope: { kind: "TENANT_SET", tenantIds: [company] }, level: "READ", manageGlobalAccounts: false, version: "1", expiresAt: "2099-01-01T10:00:00Z", revoked: false };
  const state = { actor, family: "original-family", company, other, role: "GLOBAL_ADMIN", grants: [grant] as AdminGrant[] };
  const defaults = {
    me: async () => ({ id: state.actor, globalRole: state.role }),
    list: async () => ({ items: state.grants, nextCursor: null }),
    create: async (body: AdminGrantRequest) => {
      const created: AdminGrant = { ...grant, id: "922e9874-4124-4aeb-b4a9-7ab4d984d109", name: body.name, kind: body.kind, scope: { kind: body.scope.kind, tenantIds: body.scope.kind === "TENANT_SET" ? body.scope.tenantIds : [] }, level: body.level, manageGlobalAccounts: body.manageGlobalAccounts };
      state.grants = [...state.grants, created];
      return { grant: created, secret: body.kind === "PAT" ? "not-a-real-credential-just-a-test-marker" : null };
    },
    replace: async (id: string, body: AdminGrantRequest) => ({ ...grant, id, name: body.name, kind: body.kind, version: "2" }),
    revoke: async () => undefined,
    companies: async (page: { cursor?: string }) => ({ items: page.cursor ? [{ id: other, name: "Same company" }] : [{ id: company, name: "Same company" }], nextCursor: page.cursor ? null : "second-page" }),
  };
  const api = {
    currentAccountId: () => state.actor,
    currentAccountSessionId: () => state.family,
    onWorkspaceChange: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    getCurrentUser: vi.fn(defaults.me),
    listAdminIntegrationGrants: vi.fn(defaults.list),
    createAdminIntegrationGrant: vi.fn(defaults.create),
    replaceAdminIntegrationGrant: vi.fn(defaults.replace),
    revokeAdminIntegrationGrant: vi.fn(defaults.revoke),
    listAdministrativeTenants: vi.fn(defaults.companies),
  };
  return { api, state, listeners, defaults };
});
const ACTOR = state.actor;
function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><AdminHostContext.Provider value={{ api: api as unknown as TaskaApi }}><MemoryRouter><AdminGrantsSection /></MemoryRouter></AdminHostContext.Provider></QueryClientProvider>);
  return { ...view, client };
}
async function createForm() {
  const scope = open();
  fireEvent.click(await screen.findByRole("button", { name: "Create grant" }));
  await screen.findByRole("group", { name: "Companies" });
  fireEvent.change(screen.getByLabelText("Name", { exact: true }), { target: { value: "A new grant" } });
  return scope;
}
async function review() {
  const scope = await createForm();
  fireEvent.click(within(screen.getByRole("group", { name: "Companies" })).getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Review permissions" }));
  return scope;
}
beforeEach(() => {
  vi.clearAllMocks();
  state.actor = ACTOR; state.family = "original-family"; state.role = "GLOBAL_ADMIN";
  state.grants = [{ id: "922e9874-4124-4aeb-b4a9-7ab4d984d101", actorUserId: ACTOR, kind: "PAT", name: "Audit report", scope: { kind: "TENANT_SET", tenantIds: [state.company] }, level: "READ", manageGlobalAccounts: false, version: "1", expiresAt: "2099-01-01T10:00:00Z", revoked: false }];
  api.getCurrentUser.mockReset().mockImplementation(defaults.me);
  api.listAdminIntegrationGrants.mockReset().mockImplementation(defaults.list);
  api.createAdminIntegrationGrant.mockReset().mockImplementation(defaults.create);
  api.replaceAdminIntegrationGrant.mockReset().mockImplementation(defaults.replace);
  api.revokeAdminIntegrationGrant.mockReset().mockImplementation(defaults.revoke);
  api.listAdministrativeTenants.mockReset().mockImplementation(defaults.companies);
});
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.unstubAllGlobals(); });

describe("Integration grants UI", () => {
  it("starts with selected companies + Read, never infers platform from an empty set", async () => {
    await createForm();
    expect(screen.getByRole("radio", { name: "Selected companies" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Read" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Manage global accounts" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Review permissions" })).toBeDisabled();
    expect(api.createAdminIntegrationGrant).not.toHaveBeenCalled();
  });
  it("preserves selection across pages and confirms known names beside exact IDs, including namesakes", async () => {
    await createForm();
    fireEvent.click(within(screen.getByRole("group", { name: "Companies" })).getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Next companies" }));
    await waitFor(() => expect(api.listAdministrativeTenants).toHaveBeenCalledWith({ limit: 50, cursor: "second-page" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Next companies" })).toBeDisabled());
    fireEvent.click(within(screen.getByRole("group", { name: "Companies" })).getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Review permissions" }));
    expect(screen.getByText(`Same company (${state.company}), Same company (${state.other})`)).toBeVisible();
    expect(screen.getByText("New lifetime: 30 days from acceptance of this change.")).toBeVisible();
    expect(api.listAdministrativeTenants).toHaveBeenCalledTimes(2);
  });
  it("clears account-management consent on scope/level reduction and never restores it implicitly", async () => {
    await createForm();
    fireEvent.click(screen.getByRole("radio", { name: "Entire platform" }));
    fireEvent.click(screen.getByRole("radio", { name: "Change" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Manage global accounts" }));
    fireEvent.click(screen.getByRole("radio", { name: "Read" }));
    fireEvent.click(screen.getByRole("radio", { name: "Change" }));
    expect(screen.getByRole("checkbox", { name: "Manage global accounts" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Manage global accounts" }));
    fireEvent.click(screen.getByRole("radio", { name: "Selected companies" }));
    fireEvent.click(screen.getByRole("radio", { name: "Entire platform" }));
    expect(screen.getByRole("checkbox", { name: "Manage global accounts" })).not.toBeChecked();
  });
  it("keeps PAT only in the dialog, outside query/mutation caches, and holds Escape until manual copy", async () => {
    const { client } = await review();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    const input = await screen.findByLabelText("Integration token");
    const marker = (input as HTMLInputElement).value;
    expect(JSON.stringify(client.getQueryCache().getAll().map(query => query.state.data)).includes(marker)).toBe(false);
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Copy your integration token" })).toBeVisible();
    fireEvent.copy(input);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByLabelText("Integration token")).toBeNull();
  });
  it("failed clipboard copy is honest and keeps the token selected", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: async () => { throw new Error("denied"); } } });
    await review();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    const input = await screen.findByLabelText("Integration token") as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: "Copy token" }));
    await screen.findByText("Couldn’t copy automatically. Copy the selected token manually.");
    // The words are drawn one step before the effect that takes focus and selects.
    await waitFor(() => {
      expect(input).toHaveFocus();
      expect(input.selectionStart).toBe(0);
      expect(input.selectionEnd).toBe(input.value.length);
    });
  });
  it("OAuth replace fixes kind, requires the original client again, and repeats the connection warning on confirmation", async () => {
    state.grants[0].kind = "OAUTH";
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Replace Audit report" }));
    expect(screen.getByLabelText("Type")).toBeDisabled();
    expect(screen.getByLabelText("OAuth client ID")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Review permissions" }));
    expect(api.replaceAdminIntegrationGrant).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("OAuth client ID"), { target: { value: "original-client" } });
    fireEvent.click(screen.getByRole("button", { name: "Review permissions" }));
    expect(screen.getByText("Replacing this grant invalidates its OAuth connection. Consent must be completed again.")).toBeVisible();
    expect(within(screen.getByRole("dialog")).getByText(`Grant ID: ${state.grants[0].id}`)).toBeVisible();
  });
  it("version conflict refreshes metadata and requires a new confirmation", async () => {
    api.replaceAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error(), { status: 409, details: { code: "VERSION_CONFLICT" }, requestId: "request-version" }));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Replace Audit report" }));
    fireEvent.click(screen.getByRole("button", { name: "Review permissions" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace grant" }));
    await screen.findByText(/The grant version changed/);
    expect(screen.getByText("request-version")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Replace grant" })).toBeNull();
    await waitFor(() => expect(api.listAdminIntegrationGrants.mock.calls.length).toBeGreaterThan(1));
  });
  it("a server denial is visible with request id and never paints a created grant", async () => {
    await review();
    api.createAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error(), { status: 403, code: "SCOPE_DENIED", requestId: "request-denial" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    expect(await screen.findByText(/The server refused administrator access/)).toBeVisible();
    expect(screen.getByText("request-denial")).toBeVisible();
    expect(state.grants).toHaveLength(1);
  });
  it("unknown outcome survives dialog close in session memory, refreshes the list and resumes the exact request", async () => {
    await review();
    api.createAdminIntegrationGrant.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    await screen.findByText(/Retry repeats exactly the original request/);
    const first = api.createAdminIntegrationGrant.mock.calls[0];
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Create grant" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Replace Audit report" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Revoke Audit report" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Replace Audit report" }));
    fireEvent.click(screen.getByRole("button", { name: "Revoke Audit report" }));
    expect(api.replaceAdminIntegrationGrant).not.toHaveBeenCalled();
    expect(api.revokeAdminIntegrationGrant).not.toHaveBeenCalled();
    await waitFor(() => expect(api.listAdminIntegrationGrants.mock.calls.length).toBeGreaterThan(1));
    fireEvent.click(screen.getByRole("button", { name: "Resume original request" }));
    fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
    await screen.findByLabelText("Integration token");
    expect(api.createAdminIntegrationGrant.mock.calls[1]).toEqual(first);
    expect(screen.queryByRole("button", { name: "Resume original request" })).toBeNull();
  });
  it("a late token response is discarded after the administrator changes", async () => {
    let resolve!: (value: Awaited<ReturnType<typeof defaults.create>>) => void;
    api.createAdminIntegrationGrant.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    await review();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    await waitFor(() => expect(resolve).toBeDefined());
    act(() => { state.actor = "ac66fa89-1b9a-4bd1-a571-88be2995ab28"; listeners.forEach(listener => listener()); });
    await act(async () => { resolve({ grant: { ...state.grants[0], actorUserId: ACTOR }, secret: "not-a-real-credential-just-a-test-marker" }); });
    expect(screen.queryByLabelText("Integration token")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("a catalogue access refusal disables all grant commands and names the reason", async () => {
    api.listAdminIntegrationGrants.mockRejectedValueOnce(Object.assign(new Error(), { status: 403, code: "SCOPE_DENIED", requestId: "read-denial" }));
    open();
    expect(await screen.findByText(/Administrator access was refused/)).toBeVisible();
    expect(screen.getByText("read-denial")).toBeVisible();
    expect(screen.getByRole("button", { name: "Create grant" })).toBeDisabled();
    expect(api.createAdminIntegrationGrant).not.toHaveBeenCalled();
  });
  it("an unknown grant kind is never relabelled as PAT in its revoke confirmation", async () => {
    state.grants[0].kind = "FUTURE_KIND";
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Revoke Audit report" }));
    expect(within(screen.getByRole("dialog")).getByText("Audit report · FUTURE_KIND")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Replace Audit report" })).toBeNull();
  });

  it("an expired grant has no replace action, but revoke uses one explicit confirmation", async () => {
    state.grants[0].expiresAt = "2000-01-01T00:00:00Z";
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Revoke Audit report" }));
    expect(screen.queryByRole("button", { name: "Replace Audit report" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Review permissions" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Revoke grant" }));
    await waitFor(() => expect(api.revokeAdminIntegrationGrant).toHaveBeenCalledTimes(1));
  });
});

it("focuses changed content after commit, returns Back to Review, and never focuses the title on opening", async () => {
  await createForm();
  let dialog = screen.getByRole("dialog");
  expect(within(dialog).getByRole("heading", { level: 2 })).not.toHaveFocus();
  fireEvent.click(within(screen.getByRole("group", { name: "Companies" })).getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Review permissions" }));
  expect(within(dialog).getByRole("heading", { level: 2 })).toHaveFocus();
  fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));
  expect(screen.getByRole("button", { name: "Review permissions" })).toHaveFocus();
  expect(screen.getByLabelText("Name", { exact: true })).toHaveValue("A new grant");
  fireEvent.click(screen.getByRole("button", { name: "Review permissions" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Create grant" }));
  await screen.findByLabelText("Integration token");
  dialog = screen.getByRole("dialog");
  expect(within(dialog).getByRole("heading", { name: "Copy your integration token" })).toHaveFocus();
  const done = within(dialog).getByRole("button", { name: "Done" });
  done.focus();
  fireEvent.copy(screen.getByLabelText("Integration token"));
  expect(done).toHaveFocus();
});

it("moves focus to the dialog title when a version conflict removes the active action", async () => {
  api.replaceAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error(), { status: 412, code: "VERSION_CONFLICT" }));
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Replace Audit report" }));
  fireEvent.click(screen.getByRole("button", { name: "Review permissions" }));
  fireEvent.click(screen.getByRole("button", { name: "Replace grant" }));
  await screen.findByText(/The grant version changed/);
  expect(within(screen.getByRole("dialog")).getByRole("heading", { level: 2 })).toHaveFocus();
});

it("connects a server OAuth violation to the exact field and preserves the form for correction", async () => {
  state.grants[0].kind = "OAUTH";
  api.replaceAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error("Validation failed"), {
    status: 400, code: "VALIDATION_FAILED", requestId: "oauth-validation",
    violations: [{ field: "oauthClientId", code: "INVALID", message: "Use the original OAuth client." }],
  }));
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Replace Audit report" }));
  fireEvent.change(screen.getByLabelText("OAuth client ID"), { target: { value: "original-client" } });
  fireEvent.click(screen.getByRole("button", { name: "Review permissions" }));
  fireEvent.click(screen.getByRole("button", { name: "Replace grant" }));
  const field = await screen.findByLabelText("OAuth client ID");
  expect(field).toHaveValue("original-client");
  expect(field).toHaveFocus();
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(document.getElementById(field.getAttribute("aria-describedby")!)).toHaveTextContent("Use the original OAuth client.");
  expect(screen.getByLabelText("Name", { exact: true })).not.toHaveAttribute("aria-invalid");
  expect(screen.getByText("oauth-validation")).toBeVisible();
});

it("orders multiple server violations by fields, keeps exact words safely escaped, and links the first matching line", async () => {
  await review();
  api.createAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error("Validation failed"), {
    status: 400, violations: [
      { field: "expiresInDays", code: "INVALID", message: "Choose another lifetime." },
      { field: "name.extra", code: "INVALID", message: "An unknown field was rejected." },
      { field: "name", code: "INVALID", message: "Keep <b>literal & text</b>." },
      { field: "name", code: "INVALID", message: "Use another name." },
    ],
  }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
  await screen.findByLabelText("Name", { exact: true });
  expect([...screen.getByRole("alert").querySelectorAll(".error-note-line")].map((line) => line.textContent)).toEqual([
    "Name: Keep <b>literal & text</b>.", "Name: Use another name.",
    "Expires in days: Choose another lifetime.", "An unknown field was rejected.",
  ]);
  const name = screen.getByLabelText("Name", { exact: true });
  expect(document.getElementById(name.getAttribute("aria-describedby")!)).toHaveTextContent("Keep <b>literal & text</b>.");
  expect(screen.getByRole("alert").querySelector("b")).toBeNull();
  expect(screen.getByLabelText("Expires in days")).toHaveAttribute("aria-invalid", "true");
});

it.each(["clientId", "request.oauthClientId", "scope.tenantIds[0]"])("does not mark an unrelated control for the unknown field %s", async (field) => {
  await review();
  api.createAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error(), {
    status: 400, violations: [{ field, code: "INVALID", message: "Check the submitted details." }],
  }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
  expect(await screen.findByText("Check the submitted details.")).toBeVisible();
  expect(screen.getByRole("dialog").querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
});

it("associates a company-list violation with the Companies group without losing the selection", async () => {
  await review();
  api.createAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error(), {
    status: 400, violations: [{ field: "scope.tenantIds", code: "INVALID", message: "Review these companies." }],
  }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
  const group = await screen.findByRole("group", { name: "Companies" });
  expect(group).toHaveAttribute("aria-invalid", "true");
  expect(document.getElementById(group.getAttribute("aria-describedby")!)).toHaveTextContent("Review these companies.");
  expect(within(group).getByRole("checkbox")).toBeChecked();
});

it("displays a zero read version without offering writes forbidden by the server's positive If-Match", async () => {
  state.grants[0].version = "0";
  open();
  expect(await screen.findByRole("heading", { name: "Audit report" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Replace Audit report" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Revoke Audit report" })).not.toBeInTheDocument();
  expect(api.replaceAdminIntegrationGrant).not.toHaveBeenCalled();
  expect(api.revokeAdminIntegrationGrant).not.toHaveBeenCalled();
});

it.each(["scope", "scope.kind", "level", "manageGlobalAccounts", "kind"])("associates the exact contract field %s with its matching control", async (field) => {
  await review();
  api.createAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error(), {
    status: 400, violations: [{ field, code: "INVALID", message: "Review this permission." }],
  }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
  await screen.findByText(/^(Access scope|Access level|Manage global accounts|Type): Review this permission\.$/);
  const control = field === "scope" || field === "scope.kind" ? screen.getByRole("group", { name: "Access scope" })
    : field === "level" ? screen.getByRole("group", { name: "Access level" })
    : field === "kind" ? screen.getByLabelText("Type") : screen.getByRole("checkbox", { name: "Manage global accounts" });
  expect(control).toHaveAttribute("aria-invalid", "true");
  expect(document.getElementById(control.getAttribute("aria-describedby")!)).toHaveTextContent("Review this permission.");
});

it("keeps the unknown-outcome explanation when a retry returns field violations without an editable form", async () => {
  await review();
  api.createAdminIntegrationGrant.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
  await screen.findByText(/Retry repeats exactly the original request/);
  api.createAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error(), {
    status: 400, violations: [{ field: "oauthClientId", code: "INVALID", message: "Check the original client." }],
  }));
  fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
  expect(await screen.findByText("OAuth client ID: Check the original client.")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("The request’s outcome is unknown.");
  expect(screen.queryByRole("button", { name: "Review permissions" })).not.toBeInTheDocument();
  expect(api.createAdminIntegrationGrant.mock.calls[1]).toEqual(api.createAdminIntegrationGrant.mock.calls[0]);
});


describe("integration grants session-family boundary", () => {
  const replaceFamily = () => act(() => {
    state.family = "replacement-family";
    listeners.forEach(listener => listener());
  });

  it("discards an old confirmation and waits for a fresh role check in the replacement family", async () => {
    await review();
    let resolve!: (value: Awaited<ReturnType<typeof defaults.me>>) => void;
    api.getCurrentUser.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    replaceFamily();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Create grant" })).toBeNull();
    await waitFor(() => expect(resolve).toBeDefined());
    await act(async () => { resolve({ id: ACTOR, globalRole: "GLOBAL_ADMIN" }); });
    expect(await screen.findByRole("button", { name: "Create grant" })).toBeEnabled();
    expect(api.getCurrentUser).toHaveBeenCalledTimes(2);
    expect(api.createAdminIntegrationGrant).not.toHaveBeenCalled();
  });

  it("removes a displayed PAT and rechecks the role even for the same account", async () => {
    const { client } = await review();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    const marker = (await screen.findByLabelText("Integration token") as HTMLInputElement).value;
    state.role = "USER";
    replaceFamily();
    expect(screen.queryByLabelText("Integration token")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await screen.findByText(/Only a global administrator/)).toBeVisible();
    expect(JSON.stringify(client.getQueryCache().getAll().map(query => query.state.data)).includes(marker)).toBe(false);
    expect(api.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  it("never offers an original family's unknown command in the replacement family", async () => {
    await review();
    api.createAdminIntegrationGrant.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    await screen.findByText(/Retry repeats exactly the original request/);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Resume original request" })).toBeVisible();
    replaceFamily();
    expect(await screen.findByRole("button", { name: "Create grant" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Resume original request" })).toBeNull();
    expect(api.createAdminIntegrationGrant).toHaveBeenCalledTimes(1);
  });

  it("discards a late PAT from the old family without returning it to a new dialog or cache", async () => {
    let resolve!: (value: Awaited<ReturnType<typeof defaults.create>>) => void;
    api.createAdminIntegrationGrant.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const { client } = await review();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    await waitFor(() => expect(resolve).toBeDefined());
    replaceFamily();
    await act(async () => { resolve({ grant: state.grants[0], secret: "not-a-real-credential-just-a-test-marker" }); });
    expect(screen.queryByLabelText("Integration token")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(JSON.stringify(client.getQueryCache().getAll().map(query => query.state.data))).not.toContain("not-a-real-credential-just-a-test-marker");
  });

  it("keeps confirmation and an issued PAT through a same-family token notification", async () => {
    await review();
    act(() => listeners.forEach(listener => listener()));
    expect(screen.getByRole("dialog")).toBeVisible();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    const input = await screen.findByLabelText("Integration token");
    act(() => listeners.forEach(listener => listener()));
    expect(input).toBeVisible();
    expect(api.getCurrentUser).toHaveBeenCalledTimes(1);
    expect(api.createAdminIntegrationGrant).toHaveBeenCalledTimes(1);
  });

  it("offers a real retry when the fresh role check is unavailable", async () => {
    api.getCurrentUser.mockRejectedValueOnce(Object.assign(new Error(), { status: 503, requestId: "role-check-request" }));
    open();
    expect(await screen.findByText(/Administrator access couldn’t be checked/)).toBeVisible();
    expect(screen.getByText("role-check-request")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Create grant" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Create grant" })).toBeEnabled();
  });
});

describe("integration grants role re-check", () => {
  /** The connection drops and returns; the re-check it triggers ends in `cause`. */
  const reconnect = async (cause: unknown) => {
    const calls = api.getCurrentUser.mock.calls.length;
    api.getCurrentUser.mockRejectedValueOnce(cause);
    act(() => onlineManager.setOnline(false));
    await act(async () => { onlineManager.setOnline(true); });
    await waitFor(() => expect(api.getCurrentUser).toHaveBeenCalledTimes(calls + 1));
    // Let the rejected check reach the screen before anything is asserted about it.
    await act(async () => { await new Promise(done => setTimeout(done, 0)); });
  };
  const issue = async () => {
    await review();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    return screen.findByLabelText("Integration token");
  };
  const refused = () => Object.assign(new Error(), { status: 403, code: "ADMIN_GRANT_REQUIRED", requestId: "recheck-denial" });

  it.each([
    ["a network failure", () => new TypeError("Failed to fetch")],
    ["a 503", () => Object.assign(new Error(), { status: 503 })],
  ])("keeps the token shown once through %s", async (_, cause) => {
    const input = await issue();
    await reconnect(cause());
    expect(input).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Copy your integration token" })).toBeVisible();
    expect(screen.queryByText(/Administrator access couldn’t be checked/)).toBeNull();
  });

  it("keeps an unknown create and resumes it with the same key", async () => {
    await review();
    api.createAdminIntegrationGrant.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    await screen.findByText(/Retry repeats exactly the original request/);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await reconnect(new TypeError("Failed to fetch"));
    expect(screen.getByRole("button", { name: "Create grant" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Resume original request" }));
    fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
    await screen.findByLabelText("Integration token");
    expect(api.createAdminIntegrationGrant).toHaveBeenCalledTimes(2);
    expect(api.createAdminIntegrationGrant.mock.calls[1]).toEqual(api.createAdminIntegrationGrant.mock.calls[0]);
  });

  it("closes on a 403, stays closed through a later network failure, and reopens only on a good check", async () => {
    await issue();
    await reconnect(refused());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Create grant" })).toBeNull();
    expect(screen.getByText("recheck-denial")).toBeVisible();
    await reconnect(new TypeError("Failed to fetch"));
    expect(screen.queryByRole("button", { name: "Create grant" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Create grant" })).toBeEnabled();
    expect(screen.queryByLabelText("Integration token")).toBeNull();
  });

  it("closes when the re-check belongs to a session the tab has left, or answers for another account", async () => {
    await issue();
    await reconnect(new WorkspaceClosedError());
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: "Create grant" });
    api.getCurrentUser.mockResolvedValueOnce({ id: "ac66fa89-1b9a-4bd1-a571-88be2995ab28", globalRole: "GLOBAL_ADMIN" });
    act(() => onlineManager.setOnline(false));
    await act(async () => { onlineManager.setOnline(true); });
    expect(await screen.findByText(/Administrator access couldn’t be checked/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Create grant" })).toBeNull();
  });
});

describe("integration grants refusals and focus", () => {
  const second = "922e9874-4124-4aeb-b4a9-7ab4d984d102";
  const revoke = async (name: string) => {
    api.revokeAdminIntegrationGrant.mockImplementationOnce(async () => {
      state.grants = state.grants.map(grant => grant.name === name ? { ...grant, revoked: true } : grant);
    });
    fireEvent.click(await screen.findByRole("button", { name: `Revoke ${name}` }));
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Revoke grant" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: `Revoke ${name}` })).toBeNull());
  };

  it("hands focus after a revoke to the next grant, then the previous one, then Create grant", async () => {
    state.grants = [state.grants[0], { ...state.grants[0], id: second, name: "Middle" }, { ...state.grants[0], id: "922e9874-4124-4aeb-b4a9-7ab4d984d103", name: "Last" }];
    open();
    await revoke("Middle");
    expect(screen.getByRole("button", { name: "Revoke Last" })).toHaveFocus();
    await revoke("Last");
    expect(screen.getByRole("button", { name: "Revoke Audit report" })).toHaveFocus();
    await revoke("Audit report");
    expect(screen.getByRole("button", { name: "Create grant" })).toHaveFocus();
  });

  it("hands focus to Resume after an unknown create is cancelled, and to Create grant once it is settled or discarded", async () => {
    await review();
    api.createAdminIntegrationGrant.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    await screen.findByText(/Retry repeats exactly the original request/);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    const resume = screen.getByRole("button", { name: "Resume original request" });
    expect(resume).toHaveFocus();
    fireEvent.click(resume);
    fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
    await screen.findByLabelText("Integration token");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("button", { name: "Create grant" })).toHaveFocus();
  });

  it("puts the refusal first in the form and opens Create on the name", async () => {
    await review();
    api.createAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error(), { status: 400, code: "VALIDATION_FAILED" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    const alert = await screen.findByRole("alert");
    expect(document.querySelector(".admin-grant-form")!.firstElementChild).toContainElement(alert);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Create grant" }));
    expect(screen.getByLabelText("Name", { exact: true })).toHaveFocus();
  });

  it("says a token past its replay window can no longer be shown", async () => {
    await review();
    api.createAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error(), { status: 409, code: "IDEMPOTENCY_CONFLICT" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create grant" }));
    expect(await screen.findByText("The original request may have created a grant; its token can no longer be shown. Revoke it if you find it in the list.")).toBeVisible();
  });

  it("allows that a refused replacement concerns only this grant", async () => {
    api.replaceAdminIntegrationGrant.mockRejectedValueOnce(Object.assign(new Error(), { status: 403, code: "ADMIN_GRANT_REQUIRED" }));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Replace Audit report" }));
    fireEvent.click(screen.getByRole("button", { name: "Review permissions" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace grant" }));
    expect(await screen.findByText(/This grant may no longer be valid/)).toBeVisible();
    expect(screen.queryByText(/refused administrator access/)).toBeNull();
  });

  it("puts the state under the name and the grant ID last, and dates an expired grant in the past", async () => {
    state.grants[0].expiresAt = "2000-01-01T00:00:00Z";
    open();
    const heading = await screen.findByRole("heading", { name: "Audit report" });
    expect(heading.nextElementSibling).toHaveTextContent(`Expired ${new Date("2000-01-01T00:00:00Z").toLocaleString()}`);
    expect(heading.parentElement!.lastElementChild).toHaveTextContent(`Grant ID: ${state.grants[0].id}`);
  });
});
