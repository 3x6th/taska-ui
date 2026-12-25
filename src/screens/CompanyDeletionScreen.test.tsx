import { TENANTS_QUERY_KEY } from "../lib/companies";
import { createLocalLockManager } from "../api/webSession";
import { act, fireEvent, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { AuthShellFrame } from "../components/AuthShell";
import { companiesHarness } from "../test/companiesHarness";
import { CompanyDeletionLinks, CompanyDeletionScreen } from "./CompanyDeletionScreen";
import { deletionRecordKey, readDeletion, rememberAcceptedDeletion, rememberDeletion, type TenantDeletionRecord } from "../lib/tenantDeletion";

const { api, state, listeners } = vi.hoisted(() => {
  const state = { user: "6d774efa-57d8-4ae0-a27e-2984d1dfbbf6", status: "RUNNING" };
  const listeners = new Set<() => void>();
  return { state, listeners, api: {
    accountContextVersion: () => 1,
    currentAccountId: () => state.user,
    onAccountChanged: () => () => {},
    onWorkspaceChange: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    currentWorkspace: () => ({ tenantId: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01", tenantSessionId: "source-a", administrative: false }),
    getTenant: vi.fn(async () => ({ ownerId: state.user, id: "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01", lifecycle: "ACTIVE" })),
    getTenantDeletionOperation: vi.fn(async (tenantId: string, id: string) => ({ id, tenantId, type: "DELETE_TENANT", state: state.status })),
  } };
});
vi.mock("../api/client", () => ({ taskaApi: api }));
const USER = state.user;
const A = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const ID = "7a2c9d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const record: TenantDeletionRecord = { v: 1, userId: USER, tenantId: A, version: "2", challengeId: ID, key: ID, operationId: null };
function open() {
  const harness = companiesHarness({ path: `/companies/deletion?company=${A}` });
  return render(<CompanyDeletionScreen theme="light" toggleTheme={() => {}} />, { wrapper: harness.wrapper });
}
beforeEach(() => { vi.stubGlobal("navigator", { ...navigator, locks: createLocalLockManager() }); localStorage.clear(); vi.clearAllMocks(); state.user = USER; state.status = "RUNNING"; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("account-bound company deletion recovery", () => {
  it("reload with no operation ID is unknown and makes no request", async () => {
    rememberDeletion(localStorage, record);
    open();
    await screen.findByText(/Its operation ID was not received/);
    expect(api.getTenantDeletionOperation).not.toHaveBeenCalled();
  });
  it("a late 202 updates the original window without relying on a Storage event", async () => {
    rememberDeletion(localStorage, record);
    open();
    await screen.findByText(/Its operation ID was not received/);
    act(() => rememberAcceptedDeletion(localStorage, { ...record, operationId: ID }));
    await screen.findByText(/Company deletion is in progress/);
    expect(api.getTenantDeletionOperation).toHaveBeenCalledWith(A, ID);
  });
  it.each(["FAILED", "MANUAL_REVIEW", "NEW_STATE"])("does not call %s successful", async status => {
    state.status = status;
    rememberDeletion(localStorage, { ...record, operationId: ID });
    open();
    await waitFor(() => expect(api.getTenantDeletionOperation).toHaveBeenCalled());
    expect(screen.queryByText(/Company deletion completed/)).toBeNull();
    await screen.findByText(status === "FAILED" ? /operation failed/ : status === "MANUAL_REVIEW" ? /requires manual review/ : /unrecognized operation state/);
  });
  it("a failed read is not success and does not erase the known operation", async () => {
    rememberDeletion(localStorage, { ...record, operationId: ID });
    api.getTenantDeletionOperation.mockRejectedValueOnce(Object.assign(new Error(), { status: 404 }));
    open();
    await screen.findByText(/Losing access or a missing operation is not success/);
    expect(readDeletion(localStorage, USER, A)?.operationId).toBe(ID);
  });
  it("account replacement immediately hides X's saved links and stops X's reader", async () => {
    rememberDeletion(localStorage, { ...record, operationId: ID });
    const harness = companiesHarness({ path: `/companies/deletion?company=${A}` });
    render(<><CompanyDeletionLinks /><CompanyDeletionScreen theme="light" toggleTheme={() => {}} /></>, { wrapper: harness.wrapper });
    await screen.findByRole("link", { name: `Check company deletion for company ${A}` });
    await screen.findByText(/Company deletion is in progress/);
    const before = api.getTenantDeletionOperation.mock.calls.length;
    act(() => { state.user = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b02"; listeners.forEach(listener => listener()); });
    await screen.findByText(/No deletion request is saved for this company and account/);
    expect(screen.queryByRole("link", { name: `Check company deletion for company ${A}` })).toBeNull();
    expect(api.getTenantDeletionOperation).toHaveBeenCalledTimes(before);
  });
  it("polls at 1, 2, 4 seconds after the initial read", async () => {
    vi.useFakeTimers();
    rememberDeletion(localStorage, { ...record, operationId: ID });
    open();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(api.getTenantDeletionOperation).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(999); });
    expect(api.getTenantDeletionOperation).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(api.getTenantDeletionOperation).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(api.getTenantDeletionOperation).toHaveBeenCalledTimes(3);
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(api.getTenantDeletionOperation).toHaveBeenCalledTimes(4);
  });

  it("quota after a proven 202 keeps the known ID in memory, warns before reload, and never offers retry POST", async () => {
    rememberDeletion(localStorage, record);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    rememberAcceptedDeletion(localStorage, { ...record, operationId: ID });
    open();
    await screen.findByText(/Company deletion is in progress/);
    expect(await screen.findByText(/its ID could not be saved in this browser/)).toBeVisible();
    expect(screen.queryByText(/outcome is unknown/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Retry same request|Delete company/ })).toBeNull();
    expect(localStorage.getItem(deletionRecordKey(USER, A))).toContain('"operationId":null');
  });
});

it("direct opening and remount of deletion status use the app entrance", () => {
  const harness = companiesHarness({ path: `/companies/deletion?company=${A}` });
  const frame = () => <Routes><Route element={<AuthShellFrame theme="light" toggleTheme={() => {}} />}><Route path="/companies/deletion" element={<CompanyDeletionScreen theme="light" toggleTheme={() => {}} />} /></Route></Routes>;
  const first = render(frame(), { wrapper: harness.wrapper });
  expect(document.querySelector(".auth-card-wrap")).toHaveClass("is-app-entrance");
  first.unmount();
  render(frame(), { wrapper: harness.wrapper });
  expect(document.querySelector(".auth-card-wrap")).toHaveClass("is-app-entrance");
});

it("recovery labels identify each company without an extra API read", () => {
  const other = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b02";
  rememberDeletion(localStorage, record);
  rememberDeletion(localStorage, { ...record, tenantId: other });
  const harness = companiesHarness();
  render(<CompanyDeletionLinks />, { wrapper: harness.wrapper });
  for (const id of [A, other]) {
    const link = screen.getByRole("link", { name: `Check company deletion for company ${id}` });
    expect(link).toHaveAttribute("href", `/companies/deletion?company=${id}`);
    expect(link).toHaveTextContent(id.slice(-4));
  }
  expect(api.getTenantDeletionOperation).not.toHaveBeenCalled();
});

it("success removes the recovery link while leaving the completed result visible", async () => {
  state.status = "SUCCEEDED"; rememberDeletion(localStorage, { ...record, operationId: ID });
  const harness = companiesHarness({ path: `/companies/deletion?company=${A}` });
  render(<><CompanyDeletionLinks /><CompanyDeletionScreen theme="light" toggleTheme={() => {}} /></>, { wrapper: harness.wrapper });
  await screen.findByText(/Company deletion completed/);
  await waitFor(() => expect(readDeletion(localStorage, USER, A)).toBeNull());
  expect(screen.queryByRole("link", { name: `Check company deletion for company ${A}` })).toBeNull();
});
it.each(["DELETING", "read failure"])("keeps the unknown receipt when company check returns %s", async state => {
  rememberDeletion(localStorage, record); open();
  if (state === "read failure") api.getTenant.mockRejectedValueOnce(new Error("unavailable"));
  else api.getTenant.mockResolvedValueOnce({ ownerId: USER, id: A, lifecycle: state });
  fireEvent.click(await screen.findByRole("button", { name: "Check company" }));
  await screen.findByText(state === "read failure" ? /company couldn’t be checked/ : /company is not active/);
  expect(screen.queryByRole("button", { name: "Start again" })).toBeNull();
  expect(readDeletion(localStorage, USER, A)).toEqual(record);
});
it.each(["left where it fell", "moved by the reader"])("announces an ACTIVE check and hands focus to Start again only when it was %s", async focus => {
  rememberDeletion(localStorage, record); open();
  let release!: () => void;
  api.getTenant.mockImplementationOnce(async () => {
    await new Promise<void>(resolve => { release = resolve; });
    return { ownerId: USER, id: A, lifecycle: "ACTIVE" };
  });
  const check = await screen.findByRole("button", { name: "Check company" });
  const said = document.querySelector(".company-deletion-recovery [role=status]")!;
  expect(said).toBeEmptyDOMElement();
  expect(document.body).toHaveFocus();
  check.focus();
  fireEvent.click(check);
  await waitFor(() => expect(release).toBeDefined());
  const elsewhere = screen.getByRole("link", { name: "Back to companies" });
  if (focus === "moved by the reader") elsewhere.focus();
  await act(async () => release());
  const restart = await screen.findByRole("button", { name: "Start again" });
  await waitFor(() => expect(restart).toBeEnabled());
  expect(focus === "moved by the reader" ? elsewhere : restart).toHaveFocus();
  // The same node, so the region existed before its words did.
  expect(said).toBeInTheDocument();
  expect(said).toHaveTextContent("The company is still active.");
});
it("rechecks before restart and preserves a concurrently accepted operation", async () => {
  rememberDeletion(localStorage, record); open();
  fireEvent.click(await screen.findByRole("button", { name: "Check company" }));
  const restart = await screen.findByRole("button", { name: "Start again" });
  // Simulate an acceptance saved by another tab while this check was visible.
  localStorage.setItem(deletionRecordKey(USER, A), JSON.stringify({ ...record, operationId: ID }));
  fireEvent.click(restart);
  await screen.findByText(/saved request changed/);
  expect(readDeletion(localStorage, USER, A)?.operationId).toBe(ID);
});

it("removes a newly cached DELETING company after SUCCEEDED and invalidates the directory again", async () => {
  rememberDeletion(localStorage, { ...record, operationId: ID });
  const harness = companiesHarness({ path: `/companies/deletion?company=${A}` });
  render(<CompanyDeletionScreen theme="light" toggleTheme={() => {}} />, { wrapper: harness.wrapper });
  await screen.findByText(/Company deletion is in progress/);
  harness.client.setQueryData(TENANTS_QUERY_KEY, [{ id: A, lifecycle: "DELETING" }, { id: "other", lifecycle: "ACTIVE" }]);
  state.status = "SUCCEEDED";
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await screen.findByText(/Company deletion completed/);
  await waitFor(() => expect(harness.client.getQueryData(TENANTS_QUERY_KEY)).toEqual([{ id: "other", lifecycle: "ACTIVE" }]));
  expect(harness.client.getQueryState(TENANTS_QUERY_KEY)?.isInvalidated).toBe(true);
});

it("cancels a pending list while retaining newer rows so its late answer cannot resurrect a completed company", async () => {
  rememberDeletion(localStorage, { ...record, operationId: ID });
  const harness = companiesHarness({ path: `/companies/deletion?company=${A}` });
  render(<CompanyDeletionScreen theme="light" toggleTheme={() => {}} />, { wrapper: harness.wrapper });
  await screen.findByText(/Company deletion is in progress/);
  const stale = [{ id: A, lifecycle: "DELETING" }, { id: "B", lifecycle: "ACTIVE" }];
  harness.client.setQueryData(TENANTS_QUERY_KEY, stale);
  let release!: () => void;
  const pending = harness.client.fetchQuery({ queryKey: TENANTS_QUERY_KEY, staleTime: 0,
    queryFn: async () => { await new Promise<void>(resolve => { release = resolve; }); return stale; },
  }).catch(() => undefined);
  await waitFor(() => expect(release).toBeDefined());
  // Data learned after that read began must survive cancellation as well.
  harness.client.setQueryData(TENANTS_QUERY_KEY, [...stale, { id: "C", lifecycle: "ACTIVE" }]);
  state.status = "SUCCEEDED";
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await screen.findByText(/Company deletion completed/);
  await waitFor(() => expect(readDeletion(localStorage, USER, A)).toBeNull());
  expect(harness.client.getQueryState(TENANTS_QUERY_KEY)?.fetchStatus).toBe("idle");
  await act(async () => { release(); await pending; });
  expect(harness.client.getQueryData(TENANTS_QUERY_KEY)).toEqual([{ id: "B", lifecycle: "ACTIVE" }, { id: "C", lifecycle: "ACTIVE" }]);
  expect(harness.client.getQueryState(TENANTS_QUERY_KEY)?.status).toBe("success");
});
