import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceClosedError } from "../../api/errors";
import { ForeignCompanyAnswerError } from "../../api/tenants";
import type { AccessToken, AccessTokenList, IssuedAccessToken } from "../../domain/types";
import { companiesHarness } from "../../test/companiesHarness";
import { SettingsTokensSection } from "./SettingsTokensSection";

/*
 * Settings → Access tokens in the companies build (TAS-509; DESIGN.md §5.9
 * «Access tokens — сборка B2B», art-director's ruling 1 and addendum ruling 3,
 * api-contract-guard ruling 1): Create token always offered for the tab's
 * company, the company stated as a fact, the key kept for a retry of an
 * answer that never came, every row naming its company — and the secret's
 * TAS-412 rules unchanged.
 */

const NORTHWIND = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const GLOBEX = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b02";
const GONE = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b99";
const SECRET = "tsk_pat_Zq8RkW2mNcY4pLx7Hs1Jd9Vt6Bf3Ga0Ek-u_Pw4";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY = 24 * 60 * 60 * 1000;
const iso = (offset: number) => new Date(Date.now() + offset).toISOString();

const { api } = vi.hoisted(() => ({
  api: {
    getCurrentUser: vi.fn(),
    listAccessTokens: vi.fn(),
    createAccessToken: vi.fn(),
    createTenantAccessToken: vi.fn(),
    revokeAccessToken: vi.fn(),
    listTenants: vi.fn(),
    currentWorkspace: vi.fn(() => null),
    onWorkspaceChange: vi.fn(() => () => {}),
  },
}));
vi.mock("../../api/client", () => ({ taskaApi: api }));

const token = (id: string, name: string, tenantId: string | null): AccessToken => ({
  id,
  name,
  tokenPrefix: "tsk_pat_3fA9",
  scopes: ["read"],
  createdAt: iso(-2 * DAY),
  expiresAt: iso(28 * DAY),
  lastUsedAt: null,
  tenantId,
});
const tenantRow = (id: string, name: string) => ({ id, name, ownerId: "anna", lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "1" });

let list: AccessTokenList;
const issued = (tenantId = NORTHWIND): IssuedAccessToken => ({
  token: { id: "new-token", name: "CI runner", tokenPrefix: "", scopes: ["read", "write"], createdAt: iso(0), expiresAt: iso(30 * DAY), lastUsedAt: null, tenantId },
  secret: SECRET,
});
const problem = (status: number | undefined, code: string, message = "tenant words") =>
  Object.assign(new Error(message), { ...(status === undefined ? {} : { status }), code, requestId: `rid-${code}`, reasons: [] });

function draw() {
  const harness = companiesHarness({ companyId: NORTHWIND, path: "/settings/tokens" });
  render(<SettingsTokensSection />, { wrapper: harness.wrapper });
  return harness;
}

async function openDialog() {
  fireEvent.click(await screen.findByRole("button", { name: "Create token" }));
  return screen.getByRole("dialog", { name: "New access token" });
}

beforeEach(() => {
  vi.resetAllMocks();
  api.currentWorkspace.mockReturnValue(null);
  api.onWorkspaceChange.mockReturnValue(() => {});
  api.getCurrentUser.mockResolvedValue({ id: "anna", email: "anna@example.com", displayName: "Anna" });
  list = {
    tokens: [token("t-1", "Northwind bot", NORTHWIND), token("t-2", "Old script", null), token("t-3", "Lost company", GONE)],
    policy: null,
  };
  api.listAccessTokens.mockImplementation(async () => structuredClone(list));
  api.listTenants.mockResolvedValue({ items: [tenantRow(NORTHWIND, "Northwind"), tenantRow(GLOBEX, "Globex")] });
  vi.stubEnv("VITE_TASKA_MCP_URL", "http://localhost:8087/mcp");
});
afterEach(() => {
  vi.unstubAllEnvs();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("the page (first ruling 1, addendum ruling 3)", () => {
  it("says the scope in three sentences, offers Create token, and names each row's company", async () => {
    draw();
    const rows = await screen.findAllByRole("listitem");
    expect(
      screen.getByText(
        "Tokens let an AI agent or a script work as you in one company. A token never has more access than you have there. Tokens you create here work only in Northwind.",
      ),
    ).toBeVisible();
    expect(rows.map((row) => within(row).getByText(/^Company: /).textContent)).toEqual([
      "Company: Northwind",
      "Company: Not stated",
      "Company: One you can’t open",
    ]);
    expect(screen.getByRole("button", { name: "Create token" })).toBeVisible();
    expect(screen.queryByText("This version of Taska can’t create tokens yet.")).toBeNull();
    expect(screen.getByText("Taska’s MCP server lets an agent read and change your issues with one of these tokens, in that token’s company.")).toBeVisible();
  });

  it("waits for the company list, and says a name it could not load", async () => {
    let fail!: (error: Error) => void;
    api.listTenants.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    draw();
    await waitFor(() => expect(api.listAccessTokens).toHaveBeenCalled());
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    expect(screen.getByText("Loading access tokens")).toBeInTheDocument();
    await act(async () => fail(new Error("no list")));
    const rows = await screen.findAllByRole("listitem");
    expect(rows.map((row) => within(row).getByText(/^Company: /).textContent)).toEqual([
      "Company: Name not loaded",
      "Company: Not stated",
      "Company: Name not loaded",
    ]);
  });
});

describe("revoking in a company", () => {
  it("a revoke voided by the company closing is not sent again — the company's tree goes with it (only /account resends)", async () => {
    api.revokeAccessToken.mockRejectedValue(new WorkspaceClosedError());
    draw();
    const rows = await screen.findAllByRole("listitem");
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Revoke Northwind bot" }));
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Revoke token" }));
    await waitFor(() => expect(api.revokeAccessToken).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.revokeAccessToken).toHaveBeenCalledTimes(1);
  });
});

describe("creating a token for the tab's company", () => {
  it("states the company as a fact, the limits under Access, and requires a lifetime: 7, 30 or 90 without a policy", async () => {
    draw();
    const dialog = await openDialog();
    expect(dialog).toHaveAccessibleDescription(/^Company Northwind The token works only in Northwind\. For another company, switch to it first\.$/);
    expect(within(dialog).getByText("Northwind")).toHaveAttribute("title", "Northwind");
    expect(within(dialog).getByRole("group", { name: "Access" })).toHaveAccessibleDescription(
      "Whatever its access, a token can’t change your profile or password, delete your account or create other tokens.",
    );
    const expires = within(dialog).getByRole("group", { name: "Expires" });
    expect(within(expires).getAllByRole("button").map((button) => button.textContent)).toEqual(["7 days", "30 days", "90 days"]);
    expect(within(expires).getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
  });

  it("caps the policy at 90 and sends tenantId's company with the body, a canonical key, and shows the value once with its company", async () => {
    list.policy = { maxLifetimeDays: 365, maxActiveTokens: 10 };
    api.createTenantAccessToken.mockResolvedValue(issued());
    const { client } = draw();
    const dialog = await openDialog();
    expect(within(within(dialog).getByRole("group", { name: "Expires" })).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "7 days",
      "30 days",
      "90 days",
    ]);
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name" }), { target: { value: "  CI runner " } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Read and write" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Create token" }));
    const created = await screen.findByRole("dialog", { name: "Token created" });
    const [companyId, body, key] = api.createTenantAccessToken.mock.calls[0] as [string, unknown, string];
    expect(companyId).toBe(NORTHWIND);
    expect(body).toEqual({ name: "CI runner", scopes: ["read", "write"], expiresInDays: 30 });
    expect(key).toMatch(UUID);
    expect(api.createAccessToken).not.toHaveBeenCalled();
    expect(within(created).getByText(/^Company: Northwind · Read and write · Expires /)).toBeVisible();
    expect(within(created).getByText("Taska’s MCP server lets an agent read and change your issues in Northwind with this token.")).toBeVisible();
    // The row is placed from the answer, with its company, and never the value.
    fireEvent.click(within(created).getByRole("button", { name: "Done" }));
    expect(await screen.findByText("CI runner")).toBeVisible();
    expect(screen.getAllByText("Company: Northwind")).toHaveLength(2);
    expect(document.body.innerHTML).not.toContain(SECRET);
    const cache = JSON.stringify(client.getQueryCache().getAll().map((query) => query.state));
    expect(cache).not.toContain(SECRET);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(SECRET);
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain(SECRET);
    expect(window.location.href).not.toContain(SECRET);
  });

  it("after an answer that never came, locks the fields and sends the same key and body again — the same value comes back", async () => {
    api.createTenantAccessToken.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(issued());
    draw();
    const dialog = await openDialog();
    const name = within(dialog).getByRole("textbox", { name: "Name" });
    fireEvent.change(name, { target: { value: "CI runner" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create token" }));
    expect(
      await within(dialog).findByText("Taska couldn’t confirm the token was created. Press Create token again — it won’t create a second one."),
    ).toBeVisible();
    expect(name).toHaveAttribute("readonly");
    fireEvent.change(name, { target: { value: "Something else" } });
    expect(name).toHaveValue("CI runner");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Read and write" }));
    expect(within(dialog).getByRole("radio", { name: "Read" })).toBeChecked();
    fireEvent.click(within(within(dialog).getByRole("group", { name: "Expires" })).getByRole("button", { name: "7 days" }));
    expect(within(dialog).getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(dialog).getByRole("button", { name: "Create token" }));
    expect(await screen.findByRole("dialog", { name: "Token created" })).toBeVisible();
    const [first, second] = api.createTenantAccessToken.mock.calls as Array<[string, unknown, string]>;
    expect(second[2]).toBe(first[2]);
    expect(second[1]).toEqual(first[1]);
  });

  it("a definitive refusal unlocks the fields, and the next press is a new key", async () => {
    api.createTenantAccessToken
      .mockRejectedValueOnce(problem(503, "DEPENDENCY_UNAVAILABLE"))
      .mockRejectedValueOnce(problem(403, "CAPABILITY_DISABLED"))
      .mockRejectedValueOnce(problem(400, "VALIDATION_FAILED"));
    draw();
    const dialog = await openDialog();
    const name = within(dialog).getByRole("textbox", { name: "Name" });
    fireEvent.change(name, { target: { value: "CI runner" } });
    const press = () => fireEvent.click(within(dialog).getByRole("button", { name: "Create token" }));
    press();
    expect(await within(dialog).findByText("Taska can’t create tokens right now. Try again later.")).toBeVisible();
    expect(name).toHaveAttribute("readonly");
    press();
    expect(
      await within(dialog).findByText("Creating access tokens isn’t available right now. You can still revoke the tokens you have."),
    ).toBeVisible();
    // No server words in the B2B refusal, the request id always.
    expect(within(dialog).queryByText("tenant words")).toBeNull();
    expect(within(dialog).getByText("rid-CAPABILITY_DISABLED")).toBeVisible();
    expect(name).not.toHaveAttribute("readonly");
    press();
    expect(await within(dialog).findByText("Taska didn’t accept this token’s name or lifetime.")).toBeVisible();
    const keys = (api.createTenantAccessToken.mock.calls as Array<[string, unknown, string]>).map((call) => call[2]);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
    // Every refusal re-reads the list: the server's word on what was made.
    expect(api.listAccessTokens.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it("a 409 INVALID_STATE says the token was made only on a retry of an unanswered send", async () => {
    api.createTenantAccessToken
      .mockRejectedValueOnce(problem(409, "INVALID_STATE"))
      .mockRejectedValueOnce(problem(504, "GATEWAY_TIMEOUT"))
      .mockRejectedValueOnce(problem(409, "INVALID_STATE"));
    draw();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name" }), { target: { value: "CI runner" } });
    const press = () => fireEvent.click(within(dialog).getByRole("button", { name: "Create token" }));
    press();
    expect(await within(dialog).findByText("The token was not created.")).toBeVisible();
    press();
    expect(await within(dialog).findByText(/Taska couldn’t confirm the token was created/)).toBeVisible();
    // A 5xx carries the server's words.
    expect(within(dialog).getByText("tenant words")).toBeVisible();
    press();
    expect(
      await within(dialog).findByText("This token was created, but Taska can’t show its value again. Revoke it in the list and create another."),
    ).toBeVisible();
    expect(within(dialog).getByRole("textbox", { name: "Name" })).not.toHaveAttribute("readonly");
  });

  it("an answer naming another company shows no value and says so; a closing refusal says nothing in the dialog", async () => {
    api.createTenantAccessToken.mockRejectedValueOnce(new ForeignCompanyAnswerError()).mockRejectedValueOnce(new WorkspaceClosedError());
    draw();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name" }), { target: { value: "CI runner" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create token" }));
    expect(
      await within(dialog).findByText(
        "Taska’s answer named a different company, so the token’s value isn’t shown. Find it in the list, revoke it and create another.",
      ),
    ).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Create token" }));
    await waitFor(() => expect(api.createTenantAccessToken).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(dialog).queryByText(/named a different company/)).toBeNull());
    expect(dialog.querySelector(".error-note")).toBeNull();
  });

  it("says the account-wide cap with the policy's number", async () => {
    list.policy = { maxLifetimeDays: 90, maxActiveTokens: 10 };
    api.createTenantAccessToken.mockRejectedValueOnce(problem(422, "QUOTA_EXCEEDED"));
    draw();
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name" }), { target: { value: "CI runner" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create token" }));
    expect(
      await within(dialog).findByText(
        "Your account has reached its limit of 10 active tokens — every token you have counts, whatever its company. Revoke any one to create another.",
      ),
    ).toBeVisible();
  });
});
