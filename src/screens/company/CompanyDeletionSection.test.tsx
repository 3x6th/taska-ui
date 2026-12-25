import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { companiesHarness } from "../../test/companiesHarness";
import { createLocalLockManager } from "../../api/webSession";
import { readDeletion, rememberDeletion, rememberAcceptedDeletion, forgetDeletion, deletionRecordKey } from "../../lib/tenantDeletion";
import { TenantDeletionContextChangedError } from "../../api/tenantDeletion";
import { CompanyDeletionSection } from "./CompanyDeletionSection";

const { api, state } = vi.hoisted(() => {
  const user = "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6";
  const tenantId = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
  const challengeId = "7a2c9d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
  const state = {
    user, tenantId, challengeId,
    workspace: { tenantId, tenantSessionId: "source-a", tenantName: "Northwind" } as { tenantId: string; tenantSessionId: string; tenantName: string; administrative?: boolean } | null,
    company: { id: tenantId, ownerId: user, name: "Northwind", lifecycle: "ACTIVE", restrictions: [] as string[], version: "2" },
    actor: user, allowed: true, expiresMs: 30_000,
  };
  const api = {
    getCurrentUser: vi.fn(async () => ({ id: state.user })),
    getTenant: vi.fn(async () => ({ ...state.company })),
    getTenantCapabilities: vi.fn(async () => ({ tenantId, actorUserId: state.actor, evaluatedAt: new Date(Date.now()).toISOString(), expiresAt: new Date(Date.now() + state.expiresMs).toISOString(), capabilities: [{ action: "tenant.delete", allowed: state.allowed, denialCodes: [], restrictions: [], disabledFlags: [] }], wireReconciliationTargetSeconds: null })),
    assertTenantDeletionContext: vi.fn(() => {}),
    accountContextVersion: () => 1,
    currentAccountId: () => state.user,
    currentWorkspace: () => state.workspace,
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
    evaluatedAt: new Date(Date.now()).toISOString(), expiresAt: new Date(Date.now() + state.expiresMs).toISOString(),
    capabilities: [{ action: "tenant.delete", allowed: state.allowed, denialCodes: [], restrictions: [], disabledFlags: [] }],
    wireReconciliationTargetSeconds: null,
  }));
  localStorage.clear();
  Object.assign(state.company, { name: "Northwind", ownerId: state.user, lifecycle: "ACTIVE", version: "2", restrictions: [] });
  state.workspace = { tenantId: A, tenantSessionId: "source-a", tenantName: "Northwind" };
  state.actor = state.user; state.allowed = true; state.expiresMs = 30_000;
  api.deleteTenant.mockResolvedValue({ id: state.challengeId, tenantId: A, type: "DELETE_TENANT", state: "RUNNING" });
  vi.stubGlobal("navigator", { ...navigator, locks: createLocalLockManager() });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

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
  it("rate limits already expired server answers without extending their permission", async () => {
    vi.useFakeTimers(); state.expiresMs = -5000;
    open();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(api.getTenantCapabilities).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Send code" })).toBeDisabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(4999); });
    expect(api.getTenantCapabilities).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(api.getTenantCapabilities).toHaveBeenCalledTimes(2);
    expect(api.createTenantDeletionChallenge).not.toHaveBeenCalled();
  });
  it("uses server lease at receipt when the browser clock is ahead", async () => {
    const received = Date.now();
    api.getTenantCapabilities.mockImplementation(async () => ({ tenantId: A, actorUserId: state.user,
      evaluatedAt: new Date(received - 60_000).toISOString(), expiresAt: new Date(received - 30_000).toISOString(),
      capabilities: [{ action: "tenant.delete", allowed: true, denialCodes: [], restrictions: [], disabledFlags: [] }], wireReconciliationTargetSeconds: null }));
    open(); await confirmName();
    expect(screen.getByRole("button", { name: "Send code" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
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

it("an administrative session never offers deletion even to its owner", async () => {
  state.workspace!.administrative = true; open();
  await screen.findByText(/unavailable in a platform administration session/);
  expect(screen.queryByRole("button", { name: "Send code" })).toBeNull();
  expect(api.createTenantDeletionChallenge).not.toHaveBeenCalled();
});
it("after lost response and expired retry, an explicit ACTIVE check restarts with a new code", async () => {
  await codeStep();
  api.deleteTenant.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  await screen.findByText(/The request’s outcome is unknown/);
  api.deleteTenant.mockRejectedValueOnce(Object.assign(new Error(), { status: 422, code: "CONFIRMATION_EXPIRED" }));
  fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
  await waitFor(() => expect(api.deleteTenant).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "Check company" }));
  fireEvent.click(await screen.findByRole("button", { name: "Start again" }));
  await screen.findByRole("button", { name: "Send code" });
  expect(readDeletion(localStorage, state.user, A)).toBeNull();
  expect(screen.queryByLabelText("Code")).toBeNull();
  expect(screen.getByLabelText("Company name")).toHaveValue("");
  expect(screen.getByRole("checkbox")).not.toBeChecked();
});
it.each([[429, "RATE_LIMITED", /Wait before requesting/], [409, "INVALID_STATE", /Choose another channel/]] as const)("explains code-delivery refusal %s", async (status, code, message) => {
  open(); await confirmName();
  api.createTenantDeletionChallenge.mockRejectedValueOnce(Object.assign(new Error(), { status, code, requestId: "delivery-refusal" }));
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(screen.getByText("delivery-refusal")).toBeVisible();
});

it("a conflict on a freshly started deletion says it may already be under way and links to the companies", async () => {
  await codeStep();
  api.deleteTenant.mockRejectedValueOnce(Object.assign(new Error(), { status: 409, code: "IDEMPOTENCY_CONFLICT", requestId: "late-first-command" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This company may already be being deleted. Check its status in your companies.");
  expect(screen.queryByText(/not accepted/)).toBeNull();
  expect(screen.getByText("late-first-command")).toBeVisible();
  expect(screen.getByRole("link", { name: "Open your companies" })).toHaveAttribute("href", "/companies");
  // The record and the next command are handled as for any other refusal.
  expect(readDeletion(localStorage, state.user, A)).toBeNull();
  expect(screen.getByRole("button", { name: "Delete company" })).toBeEnabled();
  expect(api.deleteTenant).toHaveBeenCalledTimes(1);
});
it("any other refusal keeps its own words and offers no link", async () => {
  await codeStep();
  api.deleteTenant.mockRejectedValueOnce(Object.assign(new Error(), { status: 409, code: "INVALID_STATE" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Company deletion was not accepted.");
  expect(screen.queryByRole("link", { name: "Open your companies" })).toBeNull();
});

it("restores the saved form after an explicit restart without remounting", async () => {
  rememberDeletion(localStorage, { v: 1, userId: state.user, tenantId: A, version: "2", challengeId: state.challengeId, key: crypto.randomUUID(), operationId: null });
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Check company" }));
  fireEvent.click(await screen.findByRole("button", { name: "Start again" }));
  await screen.findByRole("button", { name: "Send code" });
  expect(screen.getByLabelText("Company name")).toHaveValue("");
  expect(readDeletion(localStorage, state.user, A)).toBeNull();
});

it("checks the frozen SDK context before any destructive form refresh", async () => {
  open(); await confirmName();
  const reads = api.getTenant.mock.calls.length;
  api.assertTenantDeletionContext.mockImplementationOnce(() => { throw new TenantDeletionContextChangedError(false); });
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  expect(await screen.findByRole("button", { name: "Reload company" })).toHaveFocus();
  expect(api.getTenant).toHaveBeenCalledTimes(reads);
  expect(api.createTenantDeletionChallenge).not.toHaveBeenCalled();
});

it.each(["removed", "replaced", "accepted"])("does not replay an unknown intent %s by another tab before Storage delivery", async change => {
  await codeStep(); api.deleteTenant.mockRejectedValueOnce(new TypeError("lost before acceptance"));
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  const retry = await screen.findByRole("button", { name: "Retry same request" });
  const record = readDeletion(localStorage, state.user, A)!;
  if (change === "removed") localStorage.removeItem(deletionRecordKey(state.user, A));
  else localStorage.setItem(deletionRecordKey(state.user, A), JSON.stringify(change === "replaced" ? { ...record, key: crypto.randomUUID() } : { ...record, operationId: state.challengeId }));
  fireEvent.click(retry);
  expect(await screen.findByRole("button", { name: "Reload company" })).toHaveFocus();
  expect(api.deleteTenant).toHaveBeenCalledTimes(1);
  expect(readDeletion(localStorage, state.user, A)?.key).toEqual(change === "removed" ? undefined : change === "accepted" ? record.key : expect.any(String));
  if (change === "removed") expect(readDeletion(localStorage, state.user, A)).toBeNull();
});
it("immediately invalidates an old code form after another tab restarts its saved request", async () => {
  await codeStep(); api.deleteTenant.mockRejectedValueOnce(new TypeError("lost"));
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  await screen.findByRole("button", { name: "Retry same request" });
  act(() => forgetDeletion(localStorage, readDeletion(localStorage, state.user, A)!));
  expect(await screen.findByRole("button", { name: "Reload company" })).toHaveFocus();
  expect(screen.queryByLabelText("Code")).toBeNull();
  expect(api.deleteTenant).toHaveBeenCalledTimes(1);
});
it("coordinates recovery and retry while an ACTIVE read is pending", async () => {
  await codeStep(); api.deleteTenant.mockRejectedValueOnce(new TypeError("lost"));
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  const retry = await screen.findByRole("button", { name: "Retry same request" });
  let release!: () => void;
  api.getTenant.mockImplementationOnce(async () => { await new Promise<void>(resolve => { release = resolve; }); return { ...state.company }; });
  fireEvent.click(screen.getByRole("button", { name: "Check company" }));
  await waitFor(() => expect(release).toBeDefined());
  expect(retry).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(retry);
  expect(api.deleteTenant).toHaveBeenCalledTimes(1);
  await act(async () => release());
  fireEvent.click(await screen.findByRole("button", { name: "Start again" }));
  await screen.findByRole("button", { name: "Send code" });
  expect(screen.getByLabelText("Company name")).toHaveFocus();
  expect(screen.queryByRole("link", { name: "Open company to check deletion" })).toBeNull();
  expect(api.deleteTenant).toHaveBeenCalledTimes(1);
});
it("lets the server check a fresh code despite a browser clock eleven minutes ahead", async () => {
  api.createTenantDeletionChallenge.mockResolvedValueOnce({ challengeId: state.challengeId, expiresAt: new Date(Date.now() - 60_000).toISOString(), delivery: "EMAIL", maskedDestination: "a***@example.com" });
  await codeStep();
  fireEvent.click(screen.getByRole("button", { name: "Delete company" }));
  await waitFor(() => expect(api.deleteTenant).toHaveBeenCalledTimes(1));
});
