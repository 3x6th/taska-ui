import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceClosedError } from "../../api/errors";
import type { ConnectedApp, ConnectedApps } from "../../domain/types";
import { companiesHarness } from "../../test/companiesHarness";
import { SettingsConnectedAppsSection } from "./SettingsConnectedAppsSection";

/*
 * Settings → Connected apps in the companies build (TAS-509; DESIGN.md §5.9
 * «Connected apps — сборка B2B», art-director's addendum rulings 1 and 2,
 * api-contract-guard ruling 4 and B2): a row per app and company, and Connect
 * an AI app as one line. Disconnect on a row of the tab's company ends that
 * company's connection alone, sent with `?tenantId=` (TAS-556); another
 * company's row has none — its last line switches to that company, since the
 * server ends a company's connection only from its own session (§4.56 S11,
 * develop `55021b13`). A row that names no company goes by `…/without-tenant`
 * and ends the app's company-less connections alone.
 */

const NORTHWIND = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const INITECH = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b03";
const CLAUDE = "4c7dd987-4192-4b58-a16c-55bb07c01a28";
const CHATGPT = "5d8ee098-5203-4c69-b27f-66cc18d12b39";

const { api } = vi.hoisted(() => ({
  api: {
    getCurrentUser: vi.fn(),
    listConnectedApps: vi.fn(),
    revokeConnectedApp: vi.fn(),
    revokeConnectedAppWithoutTenant: vi.fn(),
    listTenants: vi.fn(),
    currentWorkspace: vi.fn(() => null),
    onWorkspaceChange: vi.fn(() => () => {}),
  },
}));
vi.mock("../../api/client", () => ({ taskaApi: api }));

const row = (appId: string, name: string, tenantId: string | null): ConnectedApp => ({
  appId,
  name,
  host: `${name.toLowerCase()}.example`,
  metadataUrl: null,
  scopes: ["offline_access", "read"],
  connectedAt: "2026-11-10T10:00:00Z",
  lastUsedAt: "2026-11-19T10:00:00Z",
  expiresAt: "2026-12-10T10:00:00Z",
  tenantId,
});
const GONE = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b99";
const tenantRow = (id: string, name: string) => ({ id, name, ownerId: "anna", lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "1" });

let apps: ConnectedApps;

function draw() {
  const harness = companiesHarness({ companyId: NORTHWIND, path: "/settings/connected-apps" });
  render(<SettingsConnectedAppsSection />, { wrapper: harness.wrapper });
  return harness;
}
const list = () => screen.getByRole("list", { name: "Your connected apps" });
/** The section's hidden status region. */
const said = () => document.querySelector(".visually-hidden[role=status]")?.textContent ?? "";
const names = () => within(list()).queryAllByRole("listitem").map((item) => `${item.querySelector(".token-name")?.textContent} ${within(item).getByText(/^Company: /).textContent}`);

beforeEach(() => {
  vi.resetAllMocks();
  api.currentWorkspace.mockReturnValue(null);
  api.onWorkspaceChange.mockReturnValue(() => {});
  api.getCurrentUser.mockResolvedValue({ id: "anna", email: "anna@example.com" });
  apps = { available: true, items: [row(CHATGPT, "ChatGPT", null), row(CLAUDE, "Claude", INITECH), row(CLAUDE, "Claude", NORTHWIND)] };
  api.listConnectedApps.mockImplementation(async () => structuredClone(apps));
  api.listTenants.mockResolvedValue({ items: [tenantRow(NORTHWIND, "Northwind"), tenantRow(INITECH, "Initech")] });
  vi.stubEnv("VITE_TASKA_MCP_URL", "http://localhost:8087/mcp");
});
afterEach(() => vi.unstubAllEnvs());

describe("Connected apps, companies build", () => {
  it("draws a row per app and company, each with its company line; Disconnect on the company-less row and the tab's company's, a link on another's (§4.56 S11)", async () => {
    draw();
    await screen.findAllByRole("listitem");
    expect(names()).toEqual(["ChatGPT Company: Not stated", "Claude Company: Initech", "Claude Company: Northwind"]);
    expect(screen.getByText("Each app you connect works only in the company you chose for it, with the access you gave it.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Disconnect ChatGPT" })).not.toHaveAttribute("aria-describedby");
    expect(screen.getByRole("button", { name: "Disconnect Claude from Northwind" })).not.toHaveAttribute("aria-describedby");
    // Initech is not the tab's company: no Disconnect, the last line switches to it.
    const initech = within(list()).getByText("Company: Initech").closest("li") as HTMLElement;
    expect(within(initech).queryByRole("button")).toBeNull();
    expect(initech.querySelector(".token-row-text > :last-child")).toHaveTextContent("To disconnect it, switch to Initech.");
    expect(within(initech).getByRole("link", { name: "switch to Initech" })).toHaveAttribute("href", `/c/${INITECH}/settings/connected-apps`);
  });

  it("a row of a company the reader can't open, or whose name didn't load, says why, with no link and no stop", async () => {
    apps = { available: true, items: [row(CLAUDE, "Claude", GONE)] };
    draw();
    const item = (await screen.findAllByRole("listitem"))[0];
    expect(within(item).getByText("It can be disconnected only from inside its company, which you can’t open.")).toBeVisible();
    expect(within(item).queryByRole("link")).toBeNull();
    expect(within(item).queryByRole("button")).toBeNull();
  });

  it("a row that names no company beside the app's company rows asks about that connection alone", async () => {
    apps = { available: true, items: [row(CLAUDE, "Claude", NORTHWIND), row(CLAUDE, "Claude", null)] };
    draw();
    await screen.findAllByRole("listitem");
    expect(screen.getByRole("button", { name: "Disconnect Claude from Northwind" })).toBeVisible();
    const unbound = screen.getByRole("button", { name: "Disconnect Claude’s connection that names no company" });
    expect(unbound).not.toHaveAttribute("aria-describedby");
    fireEvent.click(unbound);
    expect(
      screen.getByText("Disconnect Claude’s connection that names no company? Only that connection stops — its connections in companies stay."),
    ).toBeVisible();
  });

  it.each([
    ["", "http://localhost:8087/mcp"],
    ["https://oauth.example/consent", ""],
  ])(
    "without the authorization server's origin (%j, MCP %j) Connect an AI app keeps its heading and says in one line it can't connect one to a company yet",
    async (origin, mcp) => {
      vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", origin);
      // The line whatever the MCP address (§5.9).
      vi.stubEnv("VITE_TASKA_MCP_URL", mcp);
      draw();
      const guide = await screen.findByRole("region", { name: "Connect an AI app" });
      expect(within(guide).getByText("This version of Taska can’t connect apps to a company yet.")).toBeVisible();
      expect(within(guide).queryByRole("group", { name: "App" })).toBeNull();
      expect(within(guide).queryByRole("list")).toBeNull();
      expect(within(guide).queryByText(/The MCP server is not available yet/)).toBeNull();
      expect(within(guide).getByRole("link", { name: "create an access token" })).toHaveAttribute("href", "/settings/tokens");
    },
  );

  it("with the origin and the MCP address (TAS-544, §5.9): the B2B lead, the app choice and each app's last step with the company", async () => {
    vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", "https://oauth.example");
    draw();
    const guide = await screen.findByRole("region", { name: "Connect an AI app" });
    expect(
      within(guide).getByText(
        "Claude, ChatGPT and Cursor can work in Taska as you through Taska’s MCP server. You sign in to Taska, choose one company for the app and what to allow, and the app then appears in this list.",
      ),
    ).toBeVisible();
    expect(within(guide).queryByText("This version of Taska can’t connect apps to a company yet.")).toBeNull();
    const steps = () => within(guide).getByRole("list");
    expect(within(steps()).getByText("Choose Connect, sign in to Taska, choose a company and allow access.")).toBeVisible();
    fireEvent.click(within(guide).getByRole("button", { name: "ChatGPT" }));
    expect(
      within(steps()).getByText("Set authentication to OAuth and create the plugin, then sign in to Taska, choose a company and allow access."),
    ).toBeVisible();
    fireEvent.click(within(guide).getByRole("button", { name: "Cursor" }));
    expect(
      within(steps()).getByText("In Cursor’s MCP settings, choose to connect Taska, then sign in to Taska, choose a company and allow access."),
    ).toBeVisible();
    expect(within(guide).getByRole("link", { name: "create an access token" })).toBeVisible();
  });

  it("with the origin and no MCP address: the B2B lead, «not available yet» and the note", async () => {
    vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", "https://oauth.example");
    vi.stubEnv("VITE_TASKA_MCP_URL", "");
    draw();
    const guide = await screen.findByRole("region", { name: "Connect an AI app" });
    expect(within(guide).getByText(/You sign in to Taska, choose one company for the app and what to allow/)).toBeVisible();
    expect(within(guide).getByText("The MCP server is not available yet.")).toBeVisible();
    expect(within(guide).queryByRole("group", { name: "App" })).toBeNull();
    expect(within(guide).getByRole("link", { name: "create an access token" })).toHaveAttribute("href", "/settings/tokens");
  });

  it("asks about the row's company, sends it, and takes that row alone out — the app's other company stays (TAS-556)", async () => {
    let finish!: () => void;
    api.revokeConnectedApp.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    draw();
    await screen.findAllByRole("listitem");
    fireEvent.click(screen.getByRole("button", { name: "Disconnect Claude from Northwind" }));
    expect(
      screen.getByText("Disconnect Claude from Northwind? Its access there stops at once, and it will need your permission to connect again."),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    await waitFor(() => expect(api.revokeConnectedApp).toHaveBeenCalledWith(CLAUDE, NORTHWIND));
    expect(names()).toEqual(["ChatGPT Company: Not stated", "Claude Company: Initech"]);
    // No row after the pressed one is left: the last one before it with a stop — Initech's link (§4.56 S11(d)).
    await waitFor(() => expect(screen.getByRole("link", { name: "switch to Initech" })).toHaveFocus());
    apps = { ...apps, items: apps.items.slice(0, 2) };
    finish();
    await waitFor(() => expect(said()).toContain("Claude was disconnected from Northwind."));
  });

  it("a row with no company is sent by …/without-tenant and takes the app's company-less rows out alone — its company rows stay", async () => {
    apps = { available: true, items: [row(CHATGPT, "ChatGPT", null), row(CLAUDE, "Claude", INITECH), row(CLAUDE, "Claude", NORTHWIND), row(CLAUDE, "Claude", null)] };
    let finish!: () => void;
    api.revokeConnectedAppWithoutTenant.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    draw();
    await screen.findAllByRole("listitem");
    fireEvent.click(screen.getByRole("button", { name: "Disconnect Claude’s connection that names no company" }));
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    await waitFor(() => expect(api.revokeConnectedAppWithoutTenant).toHaveBeenCalledWith(CLAUDE));
    expect(api.revokeConnectedApp).not.toHaveBeenCalled();
    expect(names()).toEqual(["ChatGPT Company: Not stated", "Claude Company: Initech", "Claude Company: Northwind"]);
    // No row after it: the last one before it with a stop — Northwind's Disconnect.
    await waitFor(() => expect(screen.getByRole("button", { name: "Disconnect Claude from Northwind" })).toHaveFocus());
    apps = { ...apps, items: apps.items.slice(0, 3) };
    finish();
    await waitFor(() => expect(said()).toContain("Claude’s connection that names no company was disconnected."));
  });

  it("a refusal brings the row back where it was, with the note under it, and reads the list again", async () => {
    let fail!: (reason: Error) => void;
    api.revokeConnectedApp.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    draw();
    await screen.findAllByRole("listitem");
    const reads = api.listConnectedApps.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Disconnect Claude from Northwind" }));
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    await waitFor(() => expect(names()).toEqual(["ChatGPT Company: Not stated", "Claude Company: Initech"]));
    await waitFor(() => expect(api.revokeConnectedApp).toHaveBeenCalledWith(CLAUDE, NORTHWIND));
    fail(Object.assign(new Error("Unavailable"), { status: 503, requestId: "req-503" }));
    expect(
      await screen.findByText("The server could not confirm that Claude was disconnected from Northwind. Refresh the list to check."),
    ).toBeVisible();
    expect(names()).toEqual(["ChatGPT Company: Not stated", "Claude Company: Initech", "Claude Company: Northwind"]);
    const note = screen.getByText(/could not confirm that Claude/).closest("li");
    expect(within(note as HTMLElement).getByText("Company: Northwind")).toBeVisible();
    await waitFor(() => expect(api.listConnectedApps.mock.calls.length).toBeGreaterThan(reads));
    expect(said()).toContain("Could not confirm that Claude was disconnected from Northwind.");
  });

  it("the app's single row with no company keeps TAS-414's question and words, and the last row gone focuses the lead", async () => {
    apps = { available: true, items: [row(CHATGPT, "ChatGPT", null)] };
    api.revokeConnectedAppWithoutTenant.mockResolvedValue(undefined);
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect ChatGPT" }));
    expect(screen.getByText("Disconnect ChatGPT? Its access will stop and it will need your permission to connect again.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    expect(await screen.findByText("No apps are connected yet.")).toBeVisible();
    expect(screen.getByText(/Each app you connect works only/)).toHaveFocus();
    await waitFor(() => expect(said()).toBe("ChatGPT was disconnected."));
    expect(api.revokeConnectedAppWithoutTenant).toHaveBeenCalledWith(CHATGPT);
  });

  it("a refusal brings back both of two identical rows of one app with no company (release-reviewer N3)", async () => {
    apps = { available: true, items: [row(CLAUDE, "Claude", null), row(CHATGPT, "ChatGPT", null), row(CLAUDE, "Claude", null)] };
    let fail!: (reason: Error) => void;
    api.revokeConnectedAppWithoutTenant.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    // The re-read after the refusal hangs: what is drawn is the rollback's alone.
    draw();
    await screen.findAllByRole("listitem");
    api.listConnectedApps.mockImplementation(() => new Promise<ConnectedApps>(() => {}));
    fireEvent.click(screen.getAllByRole("button", { name: "Disconnect Claude" })[1]);
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    await waitFor(() => expect(names()).toEqual(["ChatGPT Company: Not stated"]));
    await waitFor(() => expect(api.revokeConnectedAppWithoutTenant).toHaveBeenCalled());
    fail(Object.assign(new Error("Unavailable"), { status: 503, requestId: "req-503" }));
    expect(await screen.findByText(/could not confirm that Claude was disconnected\./)).toBeVisible();
    expect(names()).toEqual(["Claude Company: Not stated", "ChatGPT Company: Not stated", "Claude Company: Not stated"]);
    // The note is under the pressed row — the second Claude.
    expect(within(within(list()).getAllByRole("listitem")[2]).getByText(/could not confirm/)).toBeVisible();
  });

  it("in a company, a Disconnect voided by the company closing is not sent again — the company's tree goes with it", async () => {
    api.revokeConnectedAppWithoutTenant.mockRejectedValue(new WorkspaceClosedError());
    draw();
    await screen.findAllByRole("listitem");
    fireEvent.click(screen.getByRole("button", { name: "Disconnect ChatGPT" }));
    fireEvent.click(screen.getByRole("button", { name: "Disconnect app" }));
    await waitFor(() => expect(api.revokeConnectedAppWithoutTenant).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.revokeConnectedAppWithoutTenant).toHaveBeenCalledTimes(1);
  });

  it("an app with one row in a company says that company", async () => {
    apps = { available: true, items: [row(CLAUDE, "Claude", NORTHWIND)] };
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect Claude from Northwind" }));
    expect(
      screen.getByText("Disconnect Claude from Northwind? Its access there stops at once, and it will need your permission to connect again."),
    ).toBeVisible();
  });
});
