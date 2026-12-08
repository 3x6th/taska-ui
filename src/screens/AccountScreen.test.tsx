import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceClosedError } from "../api/errors";
import type { AccessTokenList, ConnectedApps } from "../domain/types";
import { companiesHarness } from "../test/companiesHarness";
import { AccountScreen } from "./AccountScreen";

/*
 * DESIGN.md §4.45 «Токены и подключения вне компании» (TAS-509, art-director's
 * addendum ruling 4, api-contract-guard B3): `/account` — every token and
 * connected app of the reader, revoke and the app-wide disconnect, nothing to
 * create, and the way back to the picker.
 */

const NORTHWIND = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const CLAUDE = "4c7dd987-4192-4b58-a16c-55bb07c01a28";

const { api } = vi.hoisted(() => ({
  api: {
    getCurrentUser: vi.fn(),
    listAccessTokens: vi.fn(),
    revokeAccessToken: vi.fn(),
    createTenantAccessToken: vi.fn(),
    listConnectedApps: vi.fn(),
    revokeConnectedApp: vi.fn(),
    listTenants: vi.fn(),
    currentWorkspace: vi.fn(() => null),
    onWorkspaceChange: vi.fn(() => () => {}),
  },
}));
vi.mock("../api/client", () => ({ taskaApi: api }));

const props = { theme: "light" as const, toggleTheme: () => {}, onLogout: () => {}, logoutPending: false };

let tokens: AccessTokenList;
let apps: ConnectedApps;

beforeEach(() => {
  vi.resetAllMocks();
  api.currentWorkspace.mockReturnValue(null);
  api.onWorkspaceChange.mockReturnValue(() => {});
  api.getCurrentUser.mockResolvedValue({ id: "anna", email: "anna@example.com" });
  tokens = {
    tokens: [
      { id: "t-1", name: "Northwind bot", tokenPrefix: "tsk_pat_Nw4k", scopes: ["read"], createdAt: "2026-11-10T10:00:00Z", expiresAt: "2099-12-10T10:00:00Z", lastUsedAt: null, tenantId: NORTHWIND },
    ],
    policy: { maxLifetimeDays: 90, maxActiveTokens: 10 },
  };
  apps = {
    available: true,
    items: [
      { appId: CLAUDE, name: "Claude", host: "claude.ai", metadataUrl: null, scopes: ["read"], connectedAt: null, lastUsedAt: null, expiresAt: null, tenantId: NORTHWIND },
      { appId: CLAUDE, name: "Claude", host: "claude.ai", metadataUrl: null, scopes: ["read"], connectedAt: null, lastUsedAt: null, expiresAt: null, tenantId: null },
    ],
  };
  api.listAccessTokens.mockImplementation(async () => structuredClone(tokens));
  api.listConnectedApps.mockImplementation(async () => structuredClone(apps));
  api.listTenants.mockResolvedValue({ items: [{ id: NORTHWIND, name: "Northwind", ownerId: "anna", lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "1" }] });
  api.revokeAccessToken.mockResolvedValue(undefined);
  api.revokeConnectedApp.mockResolvedValue(undefined);
});

describe("/account", () => {
  it("draws both lists under their headings, with counts and company lines, and nothing to create", async () => {
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    expect(screen.getByRole("heading", { level: 1, name: "Tokens and apps" })).not.toHaveFocus();
    expect(document.title).toBe("Tokens and apps — Taska");
    expect(
      screen.getByText(
        "Your access tokens and connected apps in every company. You can revoke and disconnect them here; to create a token, open a company.",
      ),
    ).toBeVisible();
    const tokenList = await screen.findByRole("list", { name: "Access tokens 1" });
    expect(within(tokenList).getByText("Company: Northwind")).toBeVisible();
    const appList = await screen.findByRole("list", { name: "Connected apps 2" });
    expect(within(appList).getByText("Company: Not stated")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Create token" })).toBeNull();
    expect(screen.queryByRole("region", { name: /Connect an AI/ })).toBeNull();
    expect(screen.getByRole("link", { name: "All companies" })).toHaveAttribute("href", "/companies");
    expect(api.createTenantAccessToken).not.toHaveBeenCalled();
  });

  it("takes focus on its heading when it comes from the picker", async () => {
    const { wrapper } = companiesHarness({ path: "/account", state: { focusHeading: true } });
    render(<AccountScreen {...props} />, { wrapper });
    expect(screen.getByRole("heading", { level: 1, name: "Tokens and apps" })).toHaveFocus();
  });

  it("revokes a token and, with the section's last row gone, puts focus on the section's heading", async () => {
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    const list = await screen.findByRole("list", { name: "Access tokens 1" });
    fireEvent.click(within(list).getByRole("button", { name: "Revoke Northwind bot" }));
    fireEvent.click(within(list).getByRole("button", { name: "Revoke token" }));
    expect(await screen.findByText("No access tokens.")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "Access tokens" })).toHaveFocus());
    expect(api.revokeAccessToken).toHaveBeenCalledWith("t-1");
  });

  it("disconnects the app from every company, and focus goes to the section's heading", async () => {
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    const list = await screen.findByRole("list", { name: "Connected apps 2" });
    fireEvent.click(within(list).getByRole("button", { name: "Disconnect Claude from every company" }));
    expect(
      screen.getByText(
        "Disconnect Claude from every company? A connection that names no company can’t be disconnected on its own, so both of its connections stop at once: Northwind and one that names no company. It will need your permission to connect again.",
      ),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    expect(await screen.findByText("No connected apps.")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "Connected apps" })).toHaveFocus());
    expect(api.revokeConnectedApp).toHaveBeenCalledWith(CLAUDE, null);
  });

  it("disconnects the app from one company alone, sending it, and focus goes to the row left (TAS-556)", async () => {
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    const list = await screen.findByRole("list", { name: "Connected apps 2" });
    fireEvent.click(within(list).getByRole("button", { name: "Disconnect Claude from Northwind" }));
    expect(
      screen.getByText("Disconnect Claude from Northwind? Its access there stops at once, and it will need your permission to connect again."),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    const left = await screen.findByRole("list", { name: "Connected apps 1" });
    expect(within(left).getByText("Company: Not stated")).toBeVisible();
    await waitFor(() => expect(within(left).getByRole("button", { name: "Disconnect Claude" })).toHaveFocus());
    expect(api.revokeConnectedApp).toHaveBeenCalledWith(CLAUDE, NORTHWIND);
    const said = document.querySelectorAll(".account-section .visually-hidden[role=status]")[1];
    await waitFor(() => expect(said?.textContent).toBe("Claude was disconnected from Northwind."));
  });

  it("says a failed read in each section, with Try again", async () => {
    api.listAccessTokens.mockRejectedValue(Object.assign(new Error("Unavailable"), { status: 503, requestId: "rid-1" }));
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    // The list's own one retry, after react-query's backoff.
    expect(await screen.findByText("Your access tokens could not be loaded.", undefined, { timeout: 4000 })).toBeVisible();
    expect(await screen.findByRole("list", { name: "Connected apps 2" })).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
  });
});

describe("/account when the tab's company closes while a write is out (release-reviewer B1)", () => {
  const status = (section: number) => document.querySelectorAll(".account-section .visually-hidden[role=status]")[section]?.textContent ?? "";

  it("a revoke voided by the closing is sent once more, and lands", async () => {
    api.revokeAccessToken.mockRejectedValueOnce(new WorkspaceClosedError()).mockResolvedValueOnce(undefined);
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    const list = await screen.findByRole("list", { name: "Access tokens 1" });
    fireEvent.click(within(list).getByRole("button", { name: "Revoke Northwind bot" }));
    fireEvent.click(within(list).getByRole("button", { name: "Revoke token" }));
    await waitFor(() => expect(status(0)).toBe("The token “Northwind bot” was revoked."));
    expect(api.revokeAccessToken.mock.calls).toEqual([["t-1"], ["t-1"]]);
    expect(screen.getByText("No access tokens.")).toBeVisible();
  });

  it("voided twice, the row comes back with its refusal and the list is read again", async () => {
    api.revokeAccessToken.mockRejectedValue(new WorkspaceClosedError());
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    const list = await screen.findByRole("list", { name: "Access tokens 1" });
    const reads = api.listAccessTokens.mock.calls.length;
    fireEvent.click(within(list).getByRole("button", { name: "Revoke Northwind bot" }));
    fireEvent.click(within(list).getByRole("button", { name: "Revoke token" }));
    expect(await screen.findByText("The token “Northwind bot” was not revoked.", { selector: ".error-note *" })).toBeVisible();
    expect(within(screen.getByRole("list", { name: "Access tokens 1" })).getByText("Northwind bot")).toBeVisible();
    expect(status(0)).toBe("The token “Northwind bot” was not revoked.");
    expect(api.revokeAccessToken).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(api.listAccessTokens.mock.calls.length).toBeGreaterThan(reads));
  });

  it("a Disconnect voided by the closing is sent once more, and lands", async () => {
    api.revokeConnectedApp.mockRejectedValueOnce(new WorkspaceClosedError()).mockResolvedValueOnce(undefined);
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    const list = await screen.findByRole("list", { name: "Connected apps 2" });
    fireEvent.click(within(list).getByRole("button", { name: "Disconnect Claude from every company" }));
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    await waitFor(() => expect(status(1)).toBe("Claude was disconnected from every company."));
    expect(api.revokeConnectedApp.mock.calls).toEqual([
      [CLAUDE, null],
      [CLAUDE, null],
    ]);
    expect(screen.getByText("No connected apps.")).toBeVisible();
  });

  it("a Disconnect voided twice brings every row of the app back, with its refusal, and reads the list again", async () => {
    api.revokeConnectedApp.mockRejectedValue(new WorkspaceClosedError());
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    const list = await screen.findByRole("list", { name: "Connected apps 2" });
    const reads = api.listConnectedApps.mock.calls.length;
    fireEvent.click(within(list).getByRole("button", { name: "Disconnect Claude from every company" }));
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    expect(
      await screen.findByText("The server could not confirm that Claude was disconnected from every company. Refresh the list to check."),
    ).toBeVisible();
    expect(within(screen.getByRole("list", { name: "Connected apps 2" })).getAllByRole("listitem")).toHaveLength(2);
    expect(status(1)).toBe("Could not confirm that Claude was disconnected from every company.");
    expect(api.revokeConnectedApp).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(api.listConnectedApps.mock.calls.length).toBeGreaterThan(reads));
  });
});
