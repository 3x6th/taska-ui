import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceClosedError } from "../api/errors";
import type { AccessTokenList, ConnectedApps } from "../domain/types";
import { useLocation } from "react-router-dom";
import { companiesHarness } from "../test/companiesHarness";
import { AccountScreen } from "./AccountScreen";

/*
 * DESIGN.md §4.45 «Токены и подключения вне компании» (TAS-509, art-director's
 * addendum ruling 4, api-contract-guard B3; §4.57 R12): `/account` — every
 * token and connected app of the reader, revoke, Disconnect on every
 * connection (TAS-564 B9), nothing to create, and the way back to the picker.
 * Since TAS-592 (§4.59 R8) «Account», its first section Email — Settings ›
 * Account's row — and «Confirm email»'s landing on its heading.
 */

const NORTHWIND = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const CLAUDE = "4c7dd987-4192-4b58-a16c-55bb07c01a28";

const { api } = vi.hoisted(() => ({
  api: {
    getCurrentUser: vi.fn(),
    requestAccountEmailChange: vi.fn(),
    confirmAccountEmailChange: vi.fn(),
    listAccessTokens: vi.fn(),
    revokeAccessToken: vi.fn(),
    createTenantAccessToken: vi.fn(),
    listConnectedApps: vi.fn(),
    revokeConnectedApp: vi.fn(),
    revokeConnectedAppWithoutTenant: vi.fn(),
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
  api.revokeConnectedAppWithoutTenant.mockResolvedValue(undefined);
});

describe("/account", () => {
  it("draws both lists under their headings, with counts and company lines, and nothing to create", async () => {
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    expect(screen.getByRole("heading", { level: 1, name: "Account" })).not.toHaveFocus();
    expect(document.title).toBe("Account — Taska");
    expect(
      screen.getByText(
        "Your email, and your access tokens and connected apps in every company. You can revoke and disconnect them here; to create a token, open a company.",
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
    expect(screen.getByRole("heading", { level: 1, name: "Account" })).toHaveFocus();
  });

  it("puts Email first — the account's address and Change email — above the tokens and the apps (§4.59 R8)", async () => {
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    expect(await screen.findByText("anna@example.com")).toBeVisible();
    await screen.findByRole("list", { name: "Access tokens 1" });
    expect(screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent)).toEqual(["Email", "Access tokens 1", "Connected apps 2"]);
    // Settings › Account's form in the trigger's place; Cancel gives it back, and the trigger takes focus.
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    expect(screen.getByLabelText("New email")).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Change email" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Change email" })).toHaveFocus());
    expect(api.requestAccountEmailChange).not.toHaveBeenCalled();
  });

  it("takes focus on the Email heading when «Confirm email» brings the reader (§4.59 R8)", () => {
    const { wrapper } = companiesHarness({ path: "/account", state: { focusEmail: true } });
    render(<AccountScreen {...props} />, { wrapper });
    expect(screen.getByRole("heading", { level: 2, name: "Email" })).toHaveFocus();
    expect(screen.getByRole("heading", { level: 1, name: "Account" })).not.toHaveFocus();
  });

  describe("how to confirm the address (§4.59 R8)", () => {
    const HINT = "To confirm this address, choose Change email and enter it again. Taska sends a code to it.";
    const createLink = () => screen.queryByRole("link", { name: "Create a company" });
    function Where() {
      return <output data-testid="state">{JSON.stringify(useLocation().state)}</output>;
    }
    const draw = (state?: unknown) => {
      const { wrapper } = companiesHarness({ path: "/account", state });
      return render(
        <>
          <AccountScreen {...props} />
          <Where />
        </>,
        { wrapper },
      );
    };
    /** Change email by `address`, to the end. */
    const confirmAs = async (address: string) => {
      api.requestAccountEmailChange.mockResolvedValue({ challengeId: "c-1", expiresAt: null, maskedEmail: "a***@example.com", retryAfterSeconds: 0, resendsRemaining: 2 });
      api.confirmAccountEmailChange.mockResolvedValue(undefined);
      fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
      fireEvent.change(screen.getByLabelText("New email"), { target: { value: address } });
      fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "x" } });
      fireEvent.click(screen.getByRole("button", { name: "Send code" }));
      fireEvent.change(await screen.findByLabelText("Code"), { target: { value: "12345678" } });
      fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    };

    it("from «Confirm email»: under the address, the form open too; «Email confirmed.» ends it and offers «Create a company»", async () => {
      draw({ focusEmail: true });
      const address = await screen.findByText("anna@example.com");
      const hint = screen.getByText(HINT);
      expect(hint).toHaveClass("settings-row-description");
      expect(address.nextElementSibling).toBe(hint);
      expect(createLink()).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Change email" }));
      expect(screen.getByText(HINT)).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await confirmAs("anna@example.com");
      const said = await screen.findByText("Email confirmed.");
      expect(screen.queryByText(HINT)).toBeNull();
      expect(createLink()).toHaveAttribute("href", "/companies/new");
      expect(said.parentElement).toContainElement(createLink());
    });

    it("another address confirms as well: the line goes, the way back is there", async () => {
      draw({ focusEmail: true });
      await confirmAs("new@example.com");
      expect(await screen.findByText("Email changed. Sign in with the new address from now on.")).toBeVisible();
      expect(screen.queryByText(HINT)).toBeNull();
      expect(createLink()).not.toBeNull();
    });

    it("any other arrival has neither, before or after", async () => {
      draw({ focusHeading: true });
      expect(await screen.findByText("anna@example.com")).toBeVisible();
      expect(screen.queryByText(HINT)).toBeNull();
      await confirmAs("anna@example.com");
      expect(await screen.findByText("Email confirmed.")).toBeVisible();
      expect(createLink()).toBeNull();
    });

    it("the history entry forgets the request once read, so a reload or Back draws no line from it", async () => {
      const first = draw({ focusEmail: true });
      await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("{}"));
      expect(await screen.findByText(HINT)).toBeVisible();
      const kept: unknown = JSON.parse(screen.getByTestId("state").textContent ?? "null");
      first.unmount();
      draw(kept);
      expect(await screen.findByText("anna@example.com")).toBeVisible();
      expect(screen.queryByText(HINT)).toBeNull();
      expect(screen.getByRole("heading", { level: 2, name: "Email" })).not.toHaveFocus();
    });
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

  it("a company's row offers Disconnect here, whatever session the tab holds, and sends its company (§4.57 R12, TAS-564 B9)", async () => {
    for (const companyId of [null, NORTHWIND]) {
      const { wrapper } = companiesHarness({ companyId, path: "/account" });
      const { unmount } = render(<AccountScreen {...props} />, { wrapper });
      const list = await screen.findByRole("list", { name: "Connected apps 2" });
      const row = within(list).getByText("Company: Northwind").closest("li") as HTMLElement;
      expect(within(row).queryByRole("link")).toBeNull();
      expect(row).not.toHaveTextContent("To disconnect it");
      fireEvent.click(within(row).getByRole("button", { name: "Disconnect Claude from Northwind" }));
      fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
      await waitFor(() => expect(api.revokeConnectedApp).toHaveBeenCalledWith(CLAUDE, NORTHWIND));
      api.revokeConnectedApp.mockClear();
      unmount();
    }
  });

  it("disconnects the app's connection that names no company alone, by …/without-tenant, and focus goes to the row left's Disconnect (§4.57 R12)", async () => {
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    const list = await screen.findByRole("list", { name: "Connected apps 2" });
    const trigger = within(list).getByRole("button", { name: "Disconnect Claude’s connection that names no company" });
    expect(trigger).not.toHaveAttribute("aria-describedby");
    fireEvent.click(trigger);
    expect(
      screen.getByText("Disconnect Claude’s connection that names no company? Only that connection stops — its connections in companies stay."),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    const left = await screen.findByRole("list", { name: "Connected apps 1" });
    expect(within(left).getByText("Company: Northwind")).toBeVisible();
    await waitFor(() => expect(within(left).getByRole("button", { name: "Disconnect Claude from Northwind" })).toHaveFocus());
    expect(api.revokeConnectedAppWithoutTenant).toHaveBeenCalledWith(CLAUDE);
    expect(api.revokeConnectedApp).not.toHaveBeenCalled();
    const said = document.querySelectorAll(".account-section .visually-hidden[role=status]")[1];
    await waitFor(() => expect(said?.textContent).toBe("Claude’s connection that names no company was disconnected."));
  });

  it("the app's only row, with no company: TAS-414's question, and with the section's last row gone focus goes to its heading", async () => {
    apps = { ...apps, items: [apps.items[1]] };
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    const list = await screen.findByRole("list", { name: "Connected apps 1" });
    fireEvent.click(within(list).getByRole("button", { name: "Disconnect Claude" }));
    expect(screen.getByText("Disconnect Claude? Its access will stop and it will need your permission to connect again.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    expect(await screen.findByText("No connected apps.")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "Connected apps" })).toHaveFocus());
    expect(api.revokeConnectedAppWithoutTenant).toHaveBeenCalledWith(CLAUDE);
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
    api.revokeConnectedAppWithoutTenant.mockRejectedValueOnce(new WorkspaceClosedError()).mockResolvedValueOnce(undefined);
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    const list = await screen.findByRole("list", { name: "Connected apps 2" });
    fireEvent.click(within(list).getByRole("button", { name: "Disconnect Claude’s connection that names no company" }));
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    await waitFor(() => expect(status(1)).toBe("Claude’s connection that names no company was disconnected."));
    expect(api.revokeConnectedAppWithoutTenant.mock.calls).toEqual([[CLAUDE], [CLAUDE]]);
    expect(within(screen.getByRole("list", { name: "Connected apps 1" })).getByText("Company: Northwind")).toBeVisible();
  });

  it("a Disconnect voided twice brings the row back, with its refusal, and reads the list again", async () => {
    api.revokeConnectedAppWithoutTenant.mockRejectedValue(new WorkspaceClosedError());
    const { wrapper } = companiesHarness({ path: "/account" });
    render(<AccountScreen {...props} />, { wrapper });
    const list = await screen.findByRole("list", { name: "Connected apps 2" });
    const reads = api.listConnectedApps.mock.calls.length;
    fireEvent.click(within(list).getByRole("button", { name: "Disconnect Claude’s connection that names no company" }));
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    expect(
      await screen.findByText(
        "The server could not confirm that Claude’s connection that names no company was disconnected. Refresh the list to check.",
      ),
    ).toBeVisible();
    expect(within(screen.getByRole("list", { name: "Connected apps 2" })).getAllByRole("listitem")).toHaveLength(2);
    expect(status(1)).toBe("Could not confirm that Claude’s connection that names no company was disconnected.");
    expect(api.revokeConnectedAppWithoutTenant).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(api.listConnectedApps.mock.calls.length).toBeGreaterThan(reads));
  });
});
