import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi, Workspace } from "../api/TaskaApi";
import { companiesHarness } from "../test/companiesHarness";
import { PlatformCompaniesScreen } from "./PlatformCompaniesScreen";
import { UserProfileMenu } from "../components/UserProfileMenu";
import { CompanySwitcher } from "../components/CompanySwitcher";
import { upsertTenant, documentTitleFor } from "../lib/companies";
import { toTenant } from "../api/tenants";

const { state, api } = vi.hoisted(() => {
  const state = { actor: "a", session: "family-a", mfa: true, role: "GLOBAL_ADMIN", workspace: null as Workspace | null,
    listeners: new Set<() => void>(), secondFails: false };
  const api = {
    getMeta: async () => ({}),
    currentAccountId: () => state.actor,
    currentAccountSessionId: () => state.session,
    accountMfaVerified: () => state.mfa,
    onWorkspaceChange: (listener: () => void) => { state.listeners.add(listener); return () => state.listeners.delete(listener); },
    currentWorkspace: () => state.workspace,
    getCurrentUser: vi.fn(async () => ({ id: state.actor, globalRole: state.role, displayName: "Mark", email: "mark@example.com" })),
    listTenants: vi.fn(async () => ({ items: [] })),
    listBillingPlans: vi.fn(async () => ({ items: [] })),
    listAdministrativeTenants: vi.fn(async (params: { cursor?: string; limit?: number }) => {
      if (params.cursor && state.secondFails) throw Object.assign(new Error("unavailable"), { status: 503, requestId: "directory-request" });
      return { items: [{ id: params.cursor ? "g" : "n", name: params.cursor ? "Globex" : "Northwind", lifecycle: "ACTIVE", restrictions: [] }],
        nextCursor: params.cursor ? null : "opaque-page-2" };
    }),
  };
  return { state, api };
});
vi.mock("../api/client", () => ({ taskaApi: api as unknown as TaskaApi }));
const props = { theme: "light" as const, toggleTheme: () => {}, onLogout: () => {}, logoutPending: false };
beforeEach(() => {
  vi.clearAllMocks();
  state.actor = "a"; state.session = "family-a"; state.mfa = true; state.role = "GLOBAL_ADMIN";
  state.workspace = null; state.listeners.clear(); state.secondFails = false;
});

describe("the separate platform directory", () => {
  it("pages explicitly without sorting or per-row reads, preserving the first page after a continuation failure", async () => {
    const { wrapper, client } = companiesHarness({ path: "/companies/platform", state: { focusHeading: true } });
    render(<PlatformCompaniesScreen {...props} />, { wrapper });
    expect(screen.getByRole("heading", { name: "Platform companies" })).toHaveFocus();
    expect(await screen.findByRole("link", { name: "Northwind" })).toHaveAttribute("href", "/c/n/projects");
    expect(api.listAdministrativeTenants).toHaveBeenCalledTimes(1);
    expect(api.listAdministrativeTenants).toHaveBeenLastCalledWith({ limit: 50 });
    state.secondFails = true;
    fireEvent.click(screen.getByRole("button", { name: "Load more companies" }));
    expect(await screen.findByText("directory-request")).toBeVisible();
    expect(screen.getByRole("link", { name: "Northwind" })).toBeVisible();
    state.secondFails = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Globex" })).toBeVisible();
    expect(api.listAdministrativeTenants).toHaveBeenLastCalledWith({ limit: 50, cursor: "opaque-page-2" });
    expect(api.listTenants).not.toHaveBeenCalled();
    expect(client.getQueryData(["tenants"])).toBeUndefined();
  });

  it.each([{ mfa: false, role: "GLOBAL_ADMIN" }, { mfa: true, role: "USER" }])("does not ask for a catalog with insufficient proof %j", async ({ mfa, role }) => {
    state.mfa = mfa; state.role = role;
    render(<PlatformCompaniesScreen {...props} />, { wrapper: companiesHarness({ path: "/companies/platform" }).wrapper });
    expect(await screen.findByText(/Platform access is not available/)).toBeVisible();
    expect(api.listAdministrativeTenants).not.toHaveBeenCalled();
  });

  it("replacement account family starts at page one and never displays old cached rows", async () => {
    const { wrapper } = companiesHarness({ path: "/companies/platform" });
    render(<PlatformCompaniesScreen {...props} />, { wrapper });
    await screen.findByRole("link", { name: "Northwind" });
    fireEvent.click(screen.getByRole("button", { name: "Load more companies" }));
    await screen.findByRole("link", { name: "Globex" });
    state.session = "family-b";
    act(() => state.listeners.forEach((listener) => listener()));
    await waitFor(() => expect(api.listAdministrativeTenants).toHaveBeenCalledTimes(3));
    expect(api.listAdministrativeTenants).toHaveBeenLastCalledWith({ limit: 50 });
    expect(screen.queryByRole("link", { name: "Globex" })).not.toBeInTheDocument();
  });
});

describe("mode and membership stay independent", () => {
  it.each([[], ["PLATFORM_BLOCK"], ["OWNER_PAUSE"], ["PAYMENT_DISPUTE"]].map((restrictions) => ({ restrictions })))("keeps platform access before restriction $restrictions in accessible switcher and title", async ({ restrictions }) => {
    state.workspace = { tenantId: "n", tenantName: "Northwind", tenantSessionId: "s", administrative: true, mfaVerified: true };
    const { wrapper, client } = companiesHarness({ companyId: "n", path: "/projects" });
    client.setQueryData(["tenant", "n"], { id: "n", name: "Northwind", restrictions });
    render(<CompanySwitcher />, { wrapper });
    const trigger = await screen.findByRole("button", { name: /^Northwind, platform access,/ });
    expect(trigger.querySelector(".company-marker")).toHaveTextContent("platform access");
    fireEvent.click(trigger);
    expect(within(screen.getByRole("dialog", { name: "Companies" })).queryByRole("link", { name: /Northwind/ })).not.toBeInTheDocument();
    expect(documentTitleFor({ companyName: "Northwind", inCompany: true, picker: false, administrative: true })).toBe("Northwind (platform access) — Taska");
  });

  it("cannot insert a non-member admin read into memberships, while actual member updates remain", () => {
    const tenant = toTenant({ id: "n", name: "Northwind", restrictions: [] })!;
    expect(upsertTenant([], tenant, false)).toEqual([]);
    expect(upsertTenant([{ ...tenant, name: "Old" }], tenant, false)).toEqual([tenant]);
    expect(upsertTenant([], tenant)).toEqual([tenant]);
  });
});

it("a profile transport failure offers a retry instead of claiming lack of permission", async () => {
  api.getCurrentUser.mockRejectedValueOnce(Object.assign(new Error("network"), { status: 503, requestId: "profile-request" }));
  render(<PlatformCompaniesScreen {...props} />, { wrapper: companiesHarness({ path: "/companies/platform" }).wrapper });
  expect(await screen.findByText("Your platform access could not be checked.")).toBeVisible();
  expect(screen.getByText("profile-request")).toBeVisible();
  expect(screen.queryByText(/Platform access is not available/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("link", { name: "Northwind" })).toBeVisible();
});

it("retries a failed refresh after the complete catalog was cached, using the first page", async () => {
  const { wrapper, client } = companiesHarness({ path: "/companies/platform" });
  render(<PlatformCompaniesScreen {...props} />, { wrapper });
  await screen.findByRole("link", { name: "Northwind" });
  fireEvent.click(screen.getByRole("button", { name: "Load more companies" }));
  await screen.findByRole("link", { name: "Globex" });
  api.listAdministrativeTenants.mockRejectedValueOnce(Object.assign(new Error("unavailable"), { status: 503 }));
  await act(async () => { await client.refetchQueries({ queryKey: ["platform-tenants"] }); });
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await waitFor(() => expect(api.listAdministrativeTenants).toHaveBeenCalledTimes(5));
  expect(api.listAdministrativeTenants.mock.calls[3][0]).toEqual({ limit: 50 });
});

it("a cached access refusal remains authoritative after a later network failure and remount", async () => {
  const { wrapper, client } = companiesHarness({ path: "/companies/platform" });
  const view = render(<PlatformCompaniesScreen {...props} />, { wrapper });
  await screen.findByRole("link", { name: "Northwind" });
  api.listAdministrativeTenants.mockRejectedValueOnce(Object.assign(new Error("denied"), { status: 403, requestId: "scope-denial" }));
  await act(async () => { await client.refetchQueries({ queryKey: ["platform-tenants"] }); });
  expect(await screen.findByText(/Platform access is not available/)).toBeVisible();
  api.listAdministrativeTenants.mockRejectedValueOnce(Object.assign(new Error("network"), { status: 503 }));
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await waitFor(() => expect(api.listAdministrativeTenants).toHaveBeenCalledTimes(3));
  expect(screen.queryByRole("link", { name: "Northwind" })).not.toBeInTheDocument();
  view.unmount();
  api.listAdministrativeTenants.mockRejectedValueOnce(Object.assign(new Error("network"), { status: 503 }));
  render(<PlatformCompaniesScreen {...props} />, { wrapper });
  await waitFor(() => expect(api.listAdministrativeTenants).toHaveBeenCalledTimes(4));
  expect(screen.queryByRole("link", { name: "Northwind" })).not.toBeInTheDocument();
});


it("retains the session's company marker when the profile cannot be loaded, without offering a role-based catalog link", async () => {
  state.workspace = { tenantId: "n", tenantName: "Northwind", tenantSessionId: "s", administrative: true, mfaVerified: true };
  render(<UserProfileMenu onLogout={() => {}} />, { wrapper: companiesHarness({ companyId: "n", path: "/projects" }).wrapper });
  fireEvent.click(screen.getByRole("button", { name: "Open profile" }));
  expect(screen.getByText("Your profile could not be loaded.")).toBeVisible();
  expect(screen.getByText("Company", { exact: true })).toBeVisible();
  expect(screen.getByText("platform access", { exact: true })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Platform companies" })).not.toBeInTheDocument();
});


it("uses the standard company empty-state spacing when the platform catalog is empty", async () => {
  api.listAdministrativeTenants.mockResolvedValueOnce({ items: [], nextCursor: null });
  render(<PlatformCompaniesScreen {...props} />, { wrapper: companiesHarness({ path: "/companies/platform" }).wrapper });
  expect(await screen.findByText("No companies were returned.")).toHaveClass("auth-text", "companies-empty");
  expect(screen.queryByRole("list", { name: "Platform companies" })).not.toBeInTheDocument();
});
