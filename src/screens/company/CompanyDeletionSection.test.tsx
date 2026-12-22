import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { companiesHarness } from "../../test/companiesHarness";
import { createLocalLockManager } from "../../api/webSession";
import { readDeletion, rememberDeletion, rememberAcceptedDeletion } from "../../lib/tenantDeletion";
import { TenantDeletionContextChangedError } from "../../api/tenantDeletion";
import { WorkspaceClosedError } from "../../api/errors";
import { CompanyDeletionSection } from "./CompanyDeletionSection";

const { api, state } = vi.hoisted(() => {
  const user = "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6";
  const tenantId = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
  const challengeId = "7a2c9d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
  const state = {
    user, tenantId, challengeId,
    workspace: { tenantId, tenantSessionId: "source-a", tenantName: "Northwind" } as { tenantId: string; tenantSessionId: string; tenantName: string; administrative?: boolean } | null,
    company: { id: tenantId, ownerId: user, name: "Northwind", lifecycle: "ACTIVE", restrictions: [] as string[], version: "2" },
    actor: user, account: user, family: "source-family" as string | null, allowed: true, expiresMs: 30_000,
  };
  const api = {
    getCurrentUser: vi.fn(async () => ({ id: state.user })),
    getTenant: vi.fn(async () => ({ ...state.company })),
    getTenantCapabilities: vi.fn(async () => ({ tenantId, actorUserId: state.actor, expiresAt: new Date(Date.now() + state.expiresMs).toISOString(), capabilities: [{ action: "tenant.delete", allowed: state.allowed, denialCodes: [], restrictions: [], disabledFlags: [] }], wireReconciliationTargetSeconds: null })),
    currentAccountId: () => state.account,
    currentAccountSessionId: () => state.family,
    currentWorkspace: () => state.workspace,
    onWorkspaceChange: () => () => {},
    createTenantDeletionChallenge: vi.fn(async () => ({ challengeId, expiresAt: new Date(Date.now() + 600_000).toISOString(), delivery: "EMAIL", maskedDestination: "a***@example.com" })),
    deleteTenant: vi.fn(async () => ({ id: challengeId, tenantId, type: "DELETE_TENANT", state: "RUNNING" })),
  };
  return { api, state };
});
vi.mock("../../api/client", () => ({ taskaApi: api }));
const A = state.tenantId;
function open() {
  const harness = companiesHarness({ companyId: A, path: "/company/delete" });
  const view = render(<CompanyDeletionSection />, { wrapper: harness.wrapper });
  return { ...harness, ...view };
}
async function confirmName() {
  await screen.findByLabelText("Company name");
  fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Northwind" } });
  fireEvent.click(screen.getByRole("checkbox"));
}
async function codeStep() {
  const scope = open();
  await confirmName();
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  await screen.findByLabelText("Code");
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "00-12 34\u00a056" } });
  return scope;
}
beforeEach(() => {
  vi.clearAllMocks();
  api.getCurrentUser.mockReset().mockImplementation(async () => ({ id: state.user }));
  api.getTenant.mockReset().mockImplementation(async () => ({ ...state.company }));
  api.getTenantCapabilities.mockReset().mockImplementation(async () => ({
    tenantId: A,
    actorUserId: state.actor,
    expiresAt: new Date(Date.now() + state.expiresMs).toISOString(),
    capabilities: [{ action: "tenant.delete", allowed: state.allowed, denialCodes: [], restrictions: [], disabledFlags: [] }],
    wireReconciliationTargetSeconds: null,
  }));
  localStorage.clear();
  Object.assign(state.company, { name: "Northwind", ownerId: state.user, lifecycle: "ACTIVE", version: "2", restrictions: [] });
  state.workspace = { tenantId: A, tenantSessionId: "source-a", tenantName: "Northwind" };
  state.actor = state.user; state.allowed = true; state.expiresMs = 30_000;
  state.account = state.user; state.family = "source-family";
  api.deleteTenant.mockResolvedValue({ id: state.challengeId, tenantId: A, type: "DELETE_TENANT", state: "RUNNING" });
  vi.stubGlobal("navigator", { ...navigator, locks: createLocalLockManager() });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Company deletion form", () => {
  it.each(["owner", "capability", "actor"])("does not send for invalid %s authority", async guard => {
    if (guard === "owner") state.company.ownerId = "another-owner";
    if (guard === "capability") state.allowed = false;
    if (guard === "actor") state.actor = "another-actor";
    open();
    await screen.findByText(guard === "owner" ? "Only the company’s owner can delete it." : /Deletion is not allowed/);
    expect(api.createTenantDeletionChallenge).not.toHaveBeenCalled();
    expect(api.deleteTenant).not.toHaveBeenCalled();
  });
  it("requires exact name and acknowledgement, normalizes pasted code, uses separate keys, and preserves account scope", async () => {
    const scope = open();
    await screen.findByLabelText("Company name");
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "northwind" } });
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: "Send code" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Northwind" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus());
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "00-12 34\u00a056" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
    await waitFor(() => expect(api.deleteTenant).toHaveBeenCalledTimes(1));
    const [company, body, version, key] = api.deleteTenant.mock.calls[0] as unknown as [string, Record<string, unknown>, string, string];
    expect([company, body, version]).toEqual([A, { challengeId: state.challengeId, code: "00123456", confirmed: true, confirmedName: "Northwind" }, "2"]);
    expect(key).not.toBe((api.createTenantDeletionChallenge.mock.calls[0] as unknown[])[2]);
    await waitFor(() => expect(scope.go).toHaveBeenCalledWith(`/companies/deletion?company=${A}`, { replace: true }));
    const record = readDeletion(localStorage, state.user, A)!;
    expect(record.operationId).toBe(state.challengeId);
    expect(JSON.stringify(record)).not.toContain("Northwind");
    expect(JSON.stringify(record)).not.toContain("00123456");
  });
  it.each(["name", "version"])("does not delete if %s changed after sending the code", async field => {
    await codeStep();
    if (field === "name") state.company.name = "New name";
    else state.company.version = "3";
    fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
    await screen.findByText("The company changed. Review its current name and confirm again.");
    expect(api.deleteTenant).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Code")).toBeNull();
  });
  it("refreshes expiring permissions without losing an unchanged confirmation", async () => {
    state.expiresMs = 90;
    await codeStep();
    await waitFor(() => expect(api.getTenantCapabilities.mock.calls.length).toBeGreaterThanOrEqual(3));
    expect(screen.getByLabelText("Company name")).toHaveValue("Northwind");
    expect(screen.getByLabelText("Code")).toHaveValue("00123456");
    expect(screen.getByRole("checkbox")).toBeChecked();
  });
  it("422 may mean a wrong code: keeps input and offers another attempt", async () => {
    await codeStep();
    api.deleteTenant.mockRejectedValueOnce(Object.assign(new Error(), { status: 422, code: "CONFIRMATION_EXPIRED" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
    await screen.findByText(/It may be incorrect, expired or no longer available/);
    expect(screen.getByLabelText("Code")).toHaveValue("00123456");
    expect(screen.getByRole("button", { name: "Delete company" })).toBeEnabled();
    expect(readDeletion(localStorage, state.user, A)).toBeNull();
  });
  it("unknown outcomes repeat the same key/body, not a fresh create; a different code is held back", async () => {
    const scope = await codeStep();
    api.deleteTenant.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
    await screen.findByText(/The request’s outcome is unknown/);
    expect(readDeletion(localStorage, state.user, A)?.operationId).toBeNull();
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "11111111" } });
    fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
    await screen.findByText(/Retry with the same code/);
    expect(api.deleteTenant).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "00123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
    await waitFor(() => expect(api.deleteTenant).toHaveBeenCalledTimes(2));
    expect(api.deleteTenant.mock.calls[1].slice(0, 4)).toEqual(api.deleteTenant.mock.calls[0].slice(0, 4));
    expect((api.deleteTenant.mock.calls[0] as unknown[])[4]).toEqual({ afterUnknown: false });
    expect((api.deleteTenant.mock.calls[1] as unknown[])[4]).toEqual({ afterUnknown: true });
    await waitFor(() => expect(scope.go).toHaveBeenCalled());
  });
  it("does not navigate B or send after the old form waited for another tab's lock", async () => {
    let release!: () => void;
    vi.stubGlobal("navigator", { ...navigator, locks: { request: async (_key: string, _options: object, run: () => Promise<void>) => { await new Promise<void>(done => { release = done; }); return run(); } } });
    const scope = await codeStep();
    fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
    await waitFor(() => expect(release).toBeDefined());
    scope.unmount();
    state.workspace = { tenantId: "B", tenantSessionId: "source-b", tenantName: "Globex" };
    release();
    await new Promise(done => setTimeout(done, 10));
    expect(api.deleteTenant).not.toHaveBeenCalled();
    expect(scope.go).not.toHaveBeenCalled();
  });
  it("does not send if the final capability belongs to a different actor", async () => {
    await codeStep();
    state.actor = "another-actor";
    fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
    await screen.findByText(/Company deletion was not accepted/);
    expect(api.deleteTenant).not.toHaveBeenCalled();
  });
  it("cannot send when the pending intent cannot be persisted", async () => {
    await codeStep();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
    await screen.findByText(/Company deletion was not accepted/);
    expect(api.deleteTenant).not.toHaveBeenCalled();
  });
  it.each([412, 428])("treats %s as a version conflict without silently retrying", async status => {
    await codeStep();
    api.deleteTenant.mockRejectedValueOnce(Object.assign(new Error(), { status, code: "VERSION_CONFLICT" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
    await screen.findByText("The company changed. Cancel and review it before trying again.");
    expect(api.deleteTenant).toHaveBeenCalledTimes(1);
    expect(readDeletion(localStorage, state.user, A)).toBeNull();
  });

  it("another tab's saved request wins over a fresh final press", async () => {
    const scope = await codeStep();
    rememberDeletion(localStorage, { v: 1, userId: state.user, tenantId: A, version: "2", challengeId: state.challengeId, key: crypto.randomUUID(), operationId: null });
    fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
    await waitFor(() => expect(scope.go).toHaveBeenCalled());
    expect(api.deleteTenant).not.toHaveBeenCalled();
  });
});


it.each(["getCurrentUser", "getTenant", "getTenantCapabilities"] as const)("keeps requestId from an initial %s failure", async method => {
  api[method].mockRejectedValue(Object.assign(new Error("unavailable"), { status: 503, requestId: `read-${method}` }));
  open();
  expect(await screen.findByText(`read-${method}`, {}, { timeout: 5000 })).toBeVisible();
  expect(api.createTenantDeletionChallenge).not.toHaveBeenCalled();
});
it("keeps requestId from the authority refresh before requesting a code", async () => {
  open(); await confirmName();
  api.getTenantCapabilities.mockRejectedValueOnce(Object.assign(new Error("unavailable"), { status: 503, requestId: "fresh-capability-read" }));
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  expect(await screen.findByText("fresh-capability-read")).toBeVisible();
  expect(api.createTenantDeletionChallenge).not.toHaveBeenCalled();
});


it("focuses each committed step once and leaves later query renders alone", async () => {
  const scope = await codeStep();
  const input = screen.getByLabelText("Code");
  input.focus();
  await act(async () => { await scope.client.invalidateQueries(); });
  expect(input).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.getByLabelText("Company name")).toHaveFocus());
  const ack = screen.getByRole("checkbox");
  ack.focus();
  await act(async () => { await scope.client.invalidateQueries(); });
  expect(ack).toHaveFocus();
});


it.each(["request", "confirm"].flatMap(stage =>
  ["unobserved family", "observed family", "account", "workspace", "administrative"].map(change => ({ stage, change })),
))("holds back $stage before fresh reads after a changed $change", async ({ stage, change }) => {
  const scope = stage === "confirm" ? await codeStep() : open();
  if (stage === "request") await confirmName();
  const reads = [api.getTenant.mock.calls.length, api.getTenantCapabilities.mock.calls.length];
  const requests = api.createTenantDeletionChallenge.mock.calls.length;
  if (change === "unobserved family") state.family = null;
  if (change === "observed family") state.family = "replacement-family";
  if (change === "account") state.account = "replacement-account";
  if (change === "workspace") state.workspace = { tenantId: "B", tenantSessionId: "source-b", tenantName: "Globex" };
  if (change === "administrative") state.workspace = { ...state.workspace!, administrative: true };
  fireEvent.click(screen.getByRole("button", { name: stage === "confirm" ? "Delete company" : "Send code" }));
  const reload = await screen.findByRole("button", { name: "Reload company" });
  expect(reload).toHaveFocus();
  expect(screen.getByRole("alert")).toHaveTextContent("Your sign-in or company changed");
  expect(screen.queryByLabelText("Code")).toBeNull();
  expect(screen.queryByLabelText("Company name")).toBeNull();
  expect([api.getTenant.mock.calls.length, api.getTenantCapabilities.mock.calls.length]).toEqual(reads);
  expect(api.createTenantDeletionChallenge).toHaveBeenCalledTimes(requests);
  expect(api.deleteTenant).not.toHaveBeenCalled();
  expect(readDeletion(localStorage, state.user, A)).toBeNull();
  expect(scope.go).not.toHaveBeenCalled();
});

it.each(["request", "confirm"].flatMap(stage =>
  ["family", "account"].map(change => ({ stage, change })),
))("checks a changed $change after the $stage authority reads fail in the strict SDK", async ({ stage, change }) => {
  const scope = stage === "confirm" ? await codeStep() : open();
  if (stage === "request") await confirmName();
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  api.getTenant.mockImplementationOnce(async () => { await wait; throw new WorkspaceClosedError(); });
  const reads = api.getTenant.mock.calls.length;
  const requests = api.createTenantDeletionChallenge.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: stage === "confirm" ? "Delete company" : "Send code" }));
  await waitFor(() => expect(api.getTenant).toHaveBeenCalledTimes(reads + 1));
  if (change === "family") state.family = null;
  else state.account = "replacement-account";
  await act(async () => { release(); });
  const reload = await screen.findByRole("button", { name: "Reload company" });
  expect(reload).toHaveFocus();
  expect(screen.getByRole("alert")).toHaveTextContent("Your sign-in or company changed");
  expect(screen.queryByLabelText("Code")).toBeNull();
  expect(api.createTenantDeletionChallenge).toHaveBeenCalledTimes(requests);
  expect(api.deleteTenant).not.toHaveBeenCalled();
  expect(readDeletion(localStorage, state.user, A)).toBeNull();
  expect(scope.go).not.toHaveBeenCalled();
});

it("keeps a definite permission refusal distinct from a change of session", async () => {
  open(); await confirmName();
  api.getTenant.mockRejectedValueOnce(Object.assign(new Error("refused"), { status: 403, code: "SCOPE_DENIED" }));
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  expect(await screen.findByRole("button", { name: "Check again" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Reload company" })).toBeNull();
  expect(api.createTenantDeletionChallenge).not.toHaveBeenCalled();
  expect(state.family).toBe("source-family");
});

it("checks the original family again after waiting for another tab's deletion lock", async () => {
  let release!: () => void;
  vi.stubGlobal("navigator", { ...navigator, locks: { request: async (_key: string, _options: object, run: () => Promise<void>) => {
    await new Promise<void>(resolve => { release = resolve; });
    return run();
  } } });
  const scope = await codeStep();
  const reads = api.getTenant.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  await waitFor(() => expect(release).toBeDefined());
  state.family = null;
  await act(async () => { release(); });
  expect(await screen.findByRole("button", { name: "Reload company" })).toHaveFocus();
  expect(api.getTenant).toHaveBeenCalledTimes(reads);
  expect(api.deleteTenant).not.toHaveBeenCalled();
  expect(scope.go).not.toHaveBeenCalled();
});

it("holds back an unknown-result replay under another family without losing its saved receipt", async () => {
  await codeStep();
  api.deleteTenant.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  const retry = await screen.findByRole("button", { name: "Retry same request" });
  const original = readDeletion(localStorage, state.user, A);
  const reads = api.getTenant.mock.calls.length;
  state.family = null;
  fireEvent.click(retry);
  expect(await screen.findByRole("button", { name: "Reload company" })).toHaveFocus();
  expect(api.deleteTenant).toHaveBeenCalledTimes(1);
  expect(api.getTenant).toHaveBeenCalledTimes(reads);
  expect(readDeletion(localStorage, state.user, A)).toEqual(original);
  expect(screen.queryByLabelText("Code")).toBeNull();
});

it("clears a never-sent intent and focuses Reload after the SDK detects a replaced session", async () => {
  const scope = await codeStep();
  api.deleteTenant.mockRejectedValueOnce(new TenantDeletionContextChangedError(false));
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  const reload = await screen.findByRole("button", { name: "Reload company" });
  expect(reload).toHaveFocus();
  expect(screen.getByRole("alert")).toHaveTextContent("Your sign-in or company changed");
  expect(readDeletion(localStorage, state.user, A)).toBeNull();
  expect(screen.queryByLabelText("Code")).toBeNull();
  expect(screen.queryByLabelText("Company name")).toBeNull();
  expect(screen.queryByText(/outcome is unknown/)).toBeNull();
  expect(scope.go).not.toHaveBeenCalled();
});

it("keeps an earlier unknown receipt when its retry is held back before send", async () => {
  await codeStep();
  api.deleteTenant.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  const retry = await screen.findByRole("button", { name: "Retry same request" });
  const original = readDeletion(localStorage, state.user, A);
  api.deleteTenant.mockRejectedValueOnce(new TenantDeletionContextChangedError(false));
  fireEvent.click(retry);
  await screen.findByRole("button", { name: "Reload company" });
  expect(readDeletion(localStorage, state.user, A)).toEqual(original);
});

it("retains a proven accepted receipt while removing the stale form without navigation", async () => {
  const scope = await codeStep();
  api.deleteTenant.mockImplementationOnce(async () => {
    const record = readDeletion(localStorage, state.user, A)!;
    rememberAcceptedDeletion(localStorage, { ...record, operationId: state.challengeId });
    throw new TenantDeletionContextChangedError(true);
  });
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  await screen.findByRole("button", { name: "Reload company" });
  expect(readDeletion(localStorage, state.user, A)?.operationId).toBe(state.challengeId);
  expect(scope.go).not.toHaveBeenCalled();
  expect(screen.queryByText(/outcome is unknown/)).toBeNull();
});

it("does not expose a late challenge to the stale form", async () => {
  open(); await confirmName();
  api.createTenantDeletionChallenge.mockRejectedValueOnce(new TenantDeletionContextChangedError(true));
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  await screen.findByRole("button", { name: "Reload company" });
  expect(screen.queryByLabelText("Code")).toBeNull();
  expect(api.deleteTenant).not.toHaveBeenCalled();
  expect(readDeletion(localStorage, state.user, A)).toBeNull();
});


it("a real owner in platform mode cannot use the direct deletion form even if a capability snapshot says allowed", async () => {
  state.workspace = { ...state.workspace!, administrative: true };
  open();
  expect(await screen.findByText("Company deletion is unavailable with platform access.")).toBeVisible();
  expect(screen.queryByLabelText("Company name")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Send code" })).not.toBeInTheDocument();
  expect(api.createTenantDeletionChallenge).not.toHaveBeenCalled();
  expect(api.deleteTenant).not.toHaveBeenCalled();
});
