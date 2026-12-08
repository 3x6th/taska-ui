import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceClosedError } from "../api/errors";
import type { WorkspaceClosedEvent } from "../api/TaskaApi";
import {
  CONNECT_REQUEST_KEY,
  MismatchedApprovalError,
  pageNavigation,
  readConnectRequest,
  writeConnectRequest,
  type ConnectRequest,
} from "../lib/connectRequest";
import { companiesHarness } from "../test/companiesHarness";
import { ConnectScreen } from "./ConnectScreen";

/*
 * DESIGN.md §4.51 «Выбор компании для приложения» (TAS-544): the order of
 * checks, every state, the refusal table, the frozen rows (BL1), the tail
 * rule (BL2), the request kept and erased, and focus.
 */

const { api } = vi.hoisted(() => ({
  api: {
    hasSession: vi.fn(() => true),
    getCurrentUser: vi.fn(),
    listTenants: vi.fn(),
    enterCompany: vi.fn(),
    approveTenantOAuthGrant: vi.fn(),
    onWorkspaceClosed: vi.fn(),
    currentWorkspace: vi.fn(() => null),
    onWorkspaceChange: vi.fn(() => () => {}),
  },
}));
vi.mock("../api/client", () => ({ taskaApi: api }));

const ORIGIN = "https://oauth.example";
const STATE = "Kx7~secret-state_0123";
const GRANT = "3f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d";
const NOW = Date.now();

let ids: { initech: string; northwind: string; globex: string };
let closedListeners: Array<(event: WorkspaceClosedEvent) => void>;
let assign: ReturnType<typeof vi.spyOn>;

const tenant = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  ownerId: "someone",
  lifecycle: "ACTIVE",
  restrictions: [],
  createdAt: "2026-05-01T09:00:00Z",
  version: "1",
  ...extra,
});

const request = (overrides: Partial<ConnectRequest> = {}): ConnectRequest => ({
  state: STATE,
  clientId: "https://claude.ai/oauth/client",
  scope: "read write offline_access",
  capturedAt: NOW,
  keys: {},
  lockedTenantId: null,
  ...overrides,
});

const problem = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(`words of ${code}`), { status, code, requestId: `rid-${code}`, details: null, reasons: [], ...extra });

function LoginProbe() {
  const location = useLocation();
  return <p data-testid="login">{JSON.stringify(location.state)}</p>;
}

function draw(state: unknown = null) {
  const harness = companiesHarness({ path: "/connect", state });
  const view = render(
    <Routes>
      <Route element={<ConnectScreen theme="light" toggleTheme={() => {}} />} path="/connect" />
      <Route element={<LoginProbe />} path="/login" />
    </Routes>,
    { wrapper: harness.wrapper },
  );
  return { ...harness, ...view };
}

const continueButton = () => screen.getByRole("button", { name: /^Continu/ });
const radio = (name: RegExp) => screen.getByRole("radio", { name });
const pageText = () => document.documentElement.outerHTML;

beforeEach(() => {
  vi.resetAllMocks();
  window.sessionStorage.clear();
  window.localStorage.clear();
  ids = { initech: crypto.randomUUID(), northwind: crypto.randomUUID(), globex: crypto.randomUUID() };
  closedListeners = [];
  vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", ORIGIN);
  api.hasSession.mockReturnValue(true);
  api.currentWorkspace.mockReturnValue(null);
  api.onWorkspaceChange.mockReturnValue(() => {});
  api.onWorkspaceClosed.mockImplementation((listener: (event: WorkspaceClosedEvent) => void) => {
    closedListeners.push(listener);
    return () => {};
  });
  api.getCurrentUser.mockResolvedValue({ id: "anna", email: "anna@example.com" });
  api.listTenants.mockResolvedValue({
    items: [
      tenant(ids.northwind, "Northwind", { ownerId: "anna" }),
      tenant(ids.globex, "Globex"),
      tenant(ids.initech, "Initech", { restrictions: ["OWNER_PAUSE"] }),
    ],
    nextCursor: null,
  });
  api.enterCompany.mockResolvedValue({});
  api.approveTenantOAuthGrant.mockImplementation(async (tenantId: string) => ({
    grantId: GRANT,
    tenantId,
    redirectPath: `/consent?state=Kx7%7Esecret-state_0123&tenant_grant=${GRANT}`,
  }));
  assign = vi.spyOn(pageNavigation, "assign").mockImplementation(() => {});
  writeConnectRequest(request());
});

afterEach(() => {
  vi.unstubAllEnvs();
  assign.mockRestore();
});

describe("the order of checks: origin, request, session, list", () => {
  it("no origin: the dead end, no buttons, the footer with a session — and nothing asked", async () => {
    vi.stubEnv("VITE_TASKA_OAUTH_ORIGIN", "https://oauth.example/consent");
    draw();
    expect(screen.getByRole("heading", { level: 1, name: "Apps can’t be connected here yet" })).toBeVisible();
    expect(screen.getByText("This version of Taska can’t connect apps to a company yet. Go back to the app.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Continue|Cancel/ })).toBeNull();
    expect(await screen.findByText("Signed in as anna@example.com")).toBeVisible();
    expect(api.listTenants).not.toHaveBeenCalled();
    expect(api.enterCompany).not.toHaveBeenCalled();
    expect(document.title).toBe("Connect an app — Taska");
  });

  it("no valid request: «isn't valid», drawn without a session and without sending anybody to sign in", () => {
    window.sessionStorage.clear();
    api.hasSession.mockReturnValue(false);
    draw();
    expect(screen.getByRole("heading", { level: 1, name: "This connection request isn’t valid" })).toBeVisible();
    expect(screen.getByText("Go back to the app and start connecting again.")).toBeVisible();
    expect(screen.queryByTestId("login")).toBeNull();
    expect(screen.queryByText(/Signed in as/)).toBeNull();
    expect(api.getCurrentUser).not.toHaveBeenCalled();
  });

  it("a stored request older than ten minutes is dropped silently", () => {
    writeConnectRequest(request({ capturedAt: NOW - 11 * 60 * 1000 }));
    draw();
    expect(screen.getByRole("heading", { level: 1, name: "This connection request isn’t valid" })).toBeVisible();
    expect(window.sessionStorage.getItem(CONNECT_REQUEST_KEY)).toBeNull();
  });

  it("no session: to sign in remembering only /connect", () => {
    api.hasSession.mockReturnValue(false);
    draw();
    expect(screen.getByTestId("login").textContent).toBe(JSON.stringify({ from: "/connect" }));
    expect(pageText()).not.toContain(STATE);
  });
});

describe("the step", () => {
  it("leads with the app's host and the access asked for; two companies or more — nothing chosen; first group only, §4.33 order", async () => {
    api.listTenants.mockResolvedValue({
      items: [
        tenant(ids.northwind, "Northwind", { ownerId: "anna" }),
        tenant(ids.globex, "Globex"),
        tenant(ids.initech, "Initech", { lifecycle: "AUTO_CLOSED" }),
      ],
      nextCursor: null,
    });
    draw();
    expect(screen.getByText("Loading your companies")).toHaveAttribute("role", "status");
    await screen.findByRole("radio", { name: /Globex/ });
    const lead = document.querySelector(".connect-lead");
    expect(lead?.textContent).toBe(
      "The app at claude.ai is asking for read and write access to Taska. Choose the one company it will work in. You’ll confirm on the next page.",
    );
    expect(lead?.querySelector("bdi[translate=no]")?.textContent).toBe("claude.ai");
    expect(screen.getAllByRole("radio").map((item) => item.closest("label")?.querySelector(".company-row-name")?.textContent)).toEqual([
      "Globex",
      "Northwind",
    ]);
    expect(within(radio(/Northwind/).closest("label") as HTMLElement).getByText("Owner")).toBeVisible();
    expect(screen.getAllByRole("radio").every((item) => !(item as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByRole("group", { name: "Company" })).toBeVisible();
    expect(continueButton()).toHaveAttribute("aria-disabled", "true");
    expect(continueButton()).toHaveClass("is-unavailable");
    fireEvent.click(continueButton());
    expect(radio(/Globex/)).toHaveFocus();
    expect(api.enterCompany).not.toHaveBeenCalled();
    expect(pageText()).not.toContain(STATE);
  });

  it("one company is chosen already, and the step is still shown; read only and an app that is not a URL", async () => {
    writeConnectRequest(request({ clientId: "claude-desktop", scope: "read offline_access" }));
    api.listTenants.mockResolvedValue({ items: [tenant(ids.initech, "Initech")], nextCursor: null });
    draw();
    expect(await screen.findByRole("radio", { name: /Initech/ })).toBeChecked();
    expect(document.querySelector(".connect-lead")?.textContent).toMatch(/^An app is asking for read access to Taska\. /);
    expect(continueButton()).not.toHaveAttribute("aria-disabled");
  });

  it("no companies, and none open: their own words and only Cancel", async () => {
    api.listTenants.mockResolvedValue({ items: [], nextCursor: null });
    const first = draw();
    expect(await screen.findByRole("heading", { level: 1, name: "You’re not in a company yet" })).toBeVisible();
    expect(screen.getByText(/An app can work in Taska only inside a company\./)).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    first.unmount();

    api.listTenants.mockResolvedValue({ items: [tenant(ids.initech, "Initech", { lifecycle: "AUTO_CLOSED" })], nextCursor: null });
    draw();
    expect(await screen.findByText("None of your companies is open, so the app can’t be connected to one.")).toBeVisible();
    expect(screen.getByRole("heading", { level: 1, name: "Choose a company" })).toBeVisible();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
  });

  it("a failed read: the note, Try again and Cancel; a Try again that brings the list focuses the heading", async () => {
    api.listTenants.mockRejectedValueOnce(problem(503, "DEPENDENCY_UNAVAILABLE"));
    draw();
    expect(await screen.findByText("Your companies could not be loaded.")).toBeVisible();
    expect(screen.getByText("Your companies could not be loaded.")).not.toHaveAttribute("role");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("radio", { name: /Globex/ });
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Choose a company" })).toHaveFocus());
  });

  it("after signing in, the heading takes focus; the arrival's state leaves the entry", async () => {
    draw({ continuedShell: true, afterSignIn: true });
    await screen.findByRole("radio", { name: /Globex/ });
    expect(screen.getByRole("heading", { level: 1, name: "Choose a company" })).toHaveFocus();
  });

  it("the first screen of a tab takes no focus", async () => {
    draw();
    await screen.findByRole("radio", { name: /Globex/ });
    expect(document.body).toHaveFocus();
  });
});

describe("Continue", () => {
  it("enters the company, approves with one stored key and the lock, and goes to the origin plus the answer's path", async () => {
    let release!: () => void;
    api.enterCompany.mockImplementation(() => new Promise<void>((done) => (release = done)));
    draw();
    fireEvent.click(await screen.findByRole("radio", { name: /Initech/ }));
    fireEvent.click(continueButton());
    expect(continueButton()).toHaveTextContent("Continuing");
    expect(continueButton()).toHaveAttribute("aria-disabled", "true");
    expect(continueButton()).not.toHaveClass("is-unavailable");
    expect(radio(/Globex/)).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveAttribute("aria-disabled", "true");
    // In flight a click on another row does nothing.
    fireEvent.click(radio(/Globex/));
    expect(radio(/Initech/)).toBeChecked();
    const key = readConnectRequest()?.keys[ids.initech];
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    await act(async () => release());
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(api.enterCompany).toHaveBeenCalledWith(ids.initech);
    expect(api.approveTenantOAuthGrant).toHaveBeenCalledWith(
      ids.initech,
      { authorizationRequestId: STATE },
      key,
    );
    expect(assign).toHaveBeenCalledWith(`${ORIGIN}/consent?state=Kx7%7Esecret-state_0123&tenant_grant=${GRANT}`);
    // Kept through the hand-off, locked to the company.
    expect(readConnectRequest()).toMatchObject({ lockedTenantId: ids.initech, keys: { [ids.initech]: key } });
    expect(continueButton()).toHaveTextContent("Continuing");
    expect(pageText()).not.toContain(STATE);
  });

  it("entering refused MEMBERSHIP_INACTIVE: the row stays in place, disabled, the tail while another remains, focus on Continue (BL1)", async () => {
    api.enterCompany.mockRejectedValueOnce(problem(403, "MEMBERSHIP_INACTIVE"));
    draw();
    fireEvent.click(await screen.findByRole("radio", { name: /Globex/ }));
    continueButton().focus();
    fireEvent.click(continueButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("You no longer have access to Globex, so the app can’t work in it. Choose another company.");
    expect(screen.getByText("rid-MEMBERSHIP_INACTIVE")).toBeVisible();
    expect(radio(/Globex/)).toBeDisabled();
    expect(radio(/Globex/)).not.toBeChecked();
    expect(radio(/Globex/).closest("label")).toHaveTextContent("You no longer have access");
    expect(screen.getAllByRole("radio").map((item) => item.closest("label")?.querySelector(".company-row-name")?.textContent)).toEqual([
      "Globex",
      "Initech",
      "Northwind",
    ]);
    expect(continueButton()).toHaveFocus();
    expect(api.approveTenantOAuthGrant).not.toHaveBeenCalled();
    // Nothing was approved: no lock.
    expect(readConnectRequest()?.lockedTenantId).toBeNull();
  });

  it("the last row refused: no tail, Continue steadily unavailable and pressing it does nothing (BL2)", async () => {
    api.listTenants.mockResolvedValue({ items: [tenant(ids.initech, "Initech")], nextCursor: null });
    api.enterCompany.mockRejectedValueOnce(problem(409, "INVALID_STATE"));
    draw();
    await screen.findByRole("radio", { name: /Initech/ });
    fireEvent.click(continueButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Initech can’t be opened, so the app can’t work in it\.$/);
    expect(radio(/Initech/).closest("label")).toHaveTextContent("Can’t be opened");
    expect(continueButton()).toHaveAttribute("aria-disabled", "true");
    expect(continueButton()).toHaveClass("is-unavailable");
    fireEvent.click(continueButton());
    expect(api.enterCompany).toHaveBeenCalledTimes(1);
  });

  it("the approval refused on the free plan: the tail, the row stays choosable, the lock released", async () => {
    api.approveTenantOAuthGrant.mockRejectedValueOnce(problem(403, "CAPABILITY_DISABLED", { details: { disabledFlags: "FREE_MCP" } }));
    draw();
    fireEvent.click(await screen.findByRole("radio", { name: /Northwind/ }));
    fireEvent.click(continueButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Apps can’t be connected to Northwind on its free plan. Choose another company.");
    expect(radio(/Northwind/)).toBeEnabled();
    expect(readConnectRequest()?.lockedTenantId).toBeNull();
    fireEvent.click(radio(/Globex/));
    expect(radio(/Globex/)).toBeChecked();
  });

  it("403 ACCOUNT_MISMATCH: another account's request — nothing locked or switched off, the request kept, the next press a new key (TAS-556)", async () => {
    api.approveTenantOAuthGrant.mockRejectedValueOnce(problem(403, "PERMISSION_DENIED", { details: { code: "ACCOUNT_MISMATCH" } }));
    draw();
    fireEvent.click(await screen.findByRole("radio", { name: /Initech/ }));
    fireEvent.click(continueButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You’re signed in to Taska as a different account than the one connecting this app. Sign in as that account, then start connecting again from the app.",
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent("Choose another company.");
    const first = api.approveTenantOAuthGrant.mock.calls[0][2];
    expect(readConnectRequest()).toMatchObject({ state: STATE, lockedTenantId: null });
    expect(readConnectRequest()?.keys[ids.initech]).toBeUndefined();
    expect(radio(/Initech/)).toBeEnabled();
    expect(radio(/Initech/)).not.toHaveAttribute("aria-disabled");
    expect(continueButton()).not.toHaveClass("is-unavailable");
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(continueButton());
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    const second = api.approveTenantOAuthGrant.mock.calls[1][2];
    expect(second).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
  });

  it("MEMBERSHIP_INACTIVE from the approval comes from the closure the session layer announced", async () => {
    api.approveTenantOAuthGrant.mockImplementationOnce(async (tenantId: string) => {
      for (const listener of closedListeners) {
        listener({ reason: "MEMBERSHIP_INACTIVE", tenantId, tenantName: "Initech", requestId: "rid-closed", reasons: [], message: null });
      }
      throw new WorkspaceClosedError();
    });
    draw();
    fireEvent.click(await screen.findByRole("radio", { name: /Initech/ }));
    fireEvent.click(continueButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("You no longer have access to Initech, so the app can’t work in it. Choose another company.");
    expect(screen.getByText("rid-closed")).toBeVisible();
    expect(radio(/Initech/)).toBeDisabled();
    // The page stays: no navigation anywhere.
    expect(assign).not.toHaveBeenCalled();
  });

  it("409 INVALID_STATE: the request is erased and Continue steadily unavailable", async () => {
    api.approveTenantOAuthGrant.mockRejectedValueOnce(problem(409, "INVALID_STATE"));
    draw();
    fireEvent.click(await screen.findByRole("radio", { name: /Initech/ }));
    fireEvent.click(continueButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This connection request can’t take a company any more: it expired, or a company was already chosen for it. Start connecting again from the app.",
    );
    expect(window.sessionStorage.getItem(CONNECT_REQUEST_KEY)).toBeNull();
    expect(continueButton()).toHaveClass("is-unavailable");
    fireEvent.click(continueButton());
    expect(api.approveTenantOAuthGrant).toHaveBeenCalledTimes(1);
    // The choice is locked: no radio takes a change, the fieldset is not-allowed.
    expect(document.querySelector(".connect-companies")).toHaveClass("is-locked");
    expect(radio(/Globex/)).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(radio(/Globex/));
    expect(radio(/Initech/)).toBeChecked();
  });

  it("a definite refusal of the retry after an unknown outcome keeps the lock and the stored company", async () => {
    api.approveTenantOAuthGrant.mockRejectedValueOnce(problem(503, "DEPENDENCY_UNAVAILABLE")).mockRejectedValueOnce(problem(400, "VALIDATION_FAILED"));
    draw();
    fireEvent.click(await screen.findByRole("radio", { name: /Initech/ }));
    fireEvent.click(continueButton());
    await screen.findByText("words of DEPENDENCY_UNAVAILABLE");
    expect(readConnectRequest()?.lockedTenantId).toBe(ids.initech);
    fireEvent.click(continueButton());
    await waitFor(() => expect(api.approveTenantOAuthGrant).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/^The app was not connected to Initech\.$/));
    expect(readConnectRequest()?.lockedTenantId).toBe(ids.initech);
    expect(document.querySelector(".connect-companies")).toHaveClass("is-locked");
    expect(radio(/Globex/)).toHaveAttribute("aria-disabled", "true");
  });

  it("an unknown outcome locks the choice, says the server's words, and the retry sends the same key and body", async () => {
    api.approveTenantOAuthGrant.mockRejectedValueOnce(problem(503, "DEPENDENCY_UNAVAILABLE"));
    draw();
    fireEvent.click(await screen.findByRole("radio", { name: /Initech/ }));
    fireEvent.click(continueButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Taska couldn’t confirm the company was chosen. Press Continue again — it won’t be chosen twice.",
    );
    expect(screen.getByText("words of DEPENDENCY_UNAVAILABLE")).toBeVisible();
    expect(radio(/Globex/)).toHaveAttribute("aria-disabled", "true");
    expect(radio(/Globex/)).toBeEnabled();
    expect(document.querySelector(".connect-companies")).toHaveClass("is-locked");
    fireEvent.click(radio(/Globex/));
    expect(radio(/Initech/)).toBeChecked();
    expect(screen.getByRole("button", { name: "Cancel" })).not.toHaveAttribute("aria-disabled");
    expect(readConnectRequest()?.lockedTenantId).toBe(ids.initech);

    fireEvent.click(continueButton());
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    const [first, second] = api.approveTenantOAuthGrant.mock.calls;
    expect(second).toEqual(first);
  });

  it("a 201 that failed the check: no navigation, the choice locked, Continue steadily unavailable, focus on Continue", async () => {
    api.approveTenantOAuthGrant.mockRejectedValueOnce(new MismatchedApprovalError("rid-201"));
    draw();
    fireEvent.click(await screen.findByRole("radio", { name: /Initech/ }));
    continueButton().focus();
    fireEvent.click(continueButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Taska’s answer didn’t match this connection request, so the app was not connected to Initech. Start connecting again from the app.",
    );
    expect(screen.getByText("rid-201")).toBeVisible();
    expect(assign).not.toHaveBeenCalled();
    expect(continueButton()).toHaveClass("is-unavailable");
    expect(continueButton()).toHaveFocus();
    expect(radio(/Globex/)).toHaveAttribute("aria-disabled", "true");
  });

  it("«Other» refusals say the company, no server words, no tail; each attempt's note is mounted anew", async () => {
    api.approveTenantOAuthGrant.mockRejectedValueOnce(problem(403, "SCOPE_DENIED")).mockRejectedValueOnce(problem(403, "SCOPE_DENIED"));
    draw();
    fireEvent.click(await screen.findByRole("radio", { name: /Initech/ }));
    fireEvent.click(continueButton());
    const first = await screen.findByRole("alert");
    expect(first).toHaveTextContent(/^The app was not connected to Initech\.$/);
    expect(screen.queryByText("words of SCOPE_DENIED")).toBeNull();
    fireEvent.click(continueButton());
    await waitFor(() => expect(api.approveTenantOAuthGrant).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("alert")).not.toBe(first));
  });
});

describe("Cancel, the return and the back-forward cache", () => {
  it("Cancel erases the request before it goes to the consent page with tenant_choice=cancelled, and sends nothing", async () => {
    draw();
    await screen.findByRole("radio", { name: /Globex/ });
    assign.mockImplementation(() => {
      expect(window.sessionStorage.getItem(CONNECT_REQUEST_KEY)).toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(assign).toHaveBeenCalledWith(`${ORIGIN}/consent?state=Kx7~secret-state_0123&tenant_choice=cancelled`);
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveAttribute("aria-disabled", "true");
    expect(continueButton()).toHaveTextContent(/^Continue$/);
    expect(api.enterCompany).not.toHaveBeenCalled();
  });

  it("came back after approving: that company chosen, the others disabled, the lead says so, Continue replays the same key", async () => {
    const key = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
    writeConnectRequest(request({ keys: { [ids.initech]: key }, lockedTenantId: ids.initech }));
    draw();
    expect(await screen.findByRole("radio", { name: /Initech/ })).toBeChecked();
    expect(radio(/Globex/)).toBeDisabled();
    expect(radio(/Northwind/)).toBeDisabled();
    expect(document.querySelector(".connect-lead")?.textContent).toContain(
      "You chose Initech for it. Continue to confirm on the next page; to use another company, start connecting again from the app.",
    );
    expect(continueButton()).not.toHaveAttribute("aria-disabled");
    fireEvent.click(continueButton());
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(api.approveTenantOAuthGrant.mock.calls[0][2]).toBe(key);
  });

  it("a page restored from the back-forward cache is out of flight", async () => {
    draw();
    fireEvent.click(await screen.findByRole("radio", { name: /Initech/ }));
    fireEvent.click(continueButton());
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(continueButton()).toHaveTextContent("Continuing");
    act(() => {
      window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    });
    expect(continueButton()).toHaveTextContent(/^Continue$/);
    expect(continueButton()).not.toHaveAttribute("aria-disabled");
    expect(radio(/Initech/)).toBeChecked();
    expect(radio(/Globex/)).toBeDisabled();
    expect(document.body).toHaveFocus();
  });
});
