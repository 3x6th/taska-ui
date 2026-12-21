import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminGrant, AdminGrantRequest } from "../api/adminGrants";
import type { TaskaApi } from "../api/TaskaApi";
import { AdminHostContext } from "./adminHost";
import { AdminGrantsSection } from "./AdminGrantsSection";
const { api, state, listeners, defaults } = vi.hoisted(() => {
  const actor = "ac66fa89-1b9a-4bd1-a571-88be2995ab27";
  const id = "922e9874-4124-4aeb-b4a9-7ab4d984d101";
  const company = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
  const other = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b02";
  const listeners = new Set<() => void>();
  const grant = { id, actorUserId: actor, kind: "PAT", name: "Audit report", scope: { kind: "TENANT_SET", tenantIds: [company] }, level: "READ", manageGlobalAccounts: false, version: "1", expiresAt: "2099-01-01T10:00:00Z", revoked: false };
  const state = { actor, company, other, role: "GLOBAL_ADMIN", grants: [grant] as AdminGrant[] };
  const defaults = {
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
    onWorkspaceChange: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    getCurrentUser: async () => ({ id: state.actor, globalRole: state.role }),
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
  state.actor = ACTOR; state.role = "GLOBAL_ADMIN";
  state.grants = [{ id: "922e9874-4124-4aeb-b4a9-7ab4d984d101", actorUserId: ACTOR, kind: "PAT", name: "Audit report", scope: { kind: "TENANT_SET", tenantIds: [state.company] }, level: "READ", manageGlobalAccounts: false, version: "1", expiresAt: "2099-01-01T10:00:00Z", revoked: false }];
  api.listAdminIntegrationGrants.mockReset().mockImplementation(defaults.list);
  api.createAdminIntegrationGrant.mockReset().mockImplementation(defaults.create);
  api.replaceAdminIntegrationGrant.mockReset().mockImplementation(defaults.replace);
  api.revokeAdminIntegrationGrant.mockReset().mockImplementation(defaults.revoke);
  api.listAdministrativeTenants.mockReset().mockImplementation(defaults.companies);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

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
    expect(input).toHaveFocus();
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);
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
