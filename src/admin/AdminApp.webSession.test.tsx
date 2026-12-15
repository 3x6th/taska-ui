import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { createAccountSessionMockApi } from "../api/mock/mockCompanies";
import { MOCK_MAILBOX_KEY, MOCK_TENANT_HOOKS_KEY, type MockMailboxEntry } from "../api/mock/MockTenantServer";
import type { TaskaApi } from "../api/TaskaApi";
import { WEB_SESSION_KEY, createLocalLockManager } from "../api/webSession";
import { MemoryStorage } from "../test/memoryStorage";
import { ADMIN_WEB_SESSION } from "./adminApi";
import { AdminApp } from "./AdminApp";

/**
 * Taska Admin on a web session (TAS-510, DESIGN.md §5.8 R8), on the mock the
 * build runs with the companies flag on: `MockTenantServer`'s sessions under
 * the admin's own record, today's data. Mark's password is answered with the
 * emailed code's step (§4.58), read here from the mock's stand-in inbox.
 */

let local: MemoryStorage;

function mockApi(): TaskaApi {
  return createAccountSessionMockApi({
    profile: ADMIN_WEB_SESSION,
    local,
    session: new MemoryStorage(),
    locks: createLocalLockManager(),
    events: null,
    latencyMs: 0,
    ownershipWaitMs: 25,
  });
}

/** The api with `getCurrentUser` answered by `profile` when one is given — the gate's read and nothing else. */
function withProfile(api: TaskaApi, profile: () => Promise<unknown>): TaskaApi {
  return new Proxy(api, {
    get: (target, property, receiver) => (property === "getCurrentUser" ? profile : Reflect.get(target, property, receiver)),
  });
}

function renderApp(api: TaskaApi, at = "/users") {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[at]}>
        <AdminApp api={api} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const latestCode = () =>
  (JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[]).filter((mail) => mail.kind === "ADMIN_LOGIN_CODE").at(-1)?.code ?? "";

async function password(email: string) {
  fireEvent.change(await screen.findByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "anything" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

/** The step's Code, once it is drawn — and the mail is in — then Verify; the latest code unless told otherwise. */
async function code(value?: (latest: string) => string) {
  const field = await screen.findByLabelText("Code");
  const latest = latestCode();
  fireEvent.change(field, { target: { value: value ? value(latest) : latest } });
  fireEvent.click(screen.getByRole("button", { name: "Verify" }));
}

beforeEach(() => {
  local = new MemoryStorage();
  window.localStorage.clear();
});

describe("Taska Admin on a web session (§5.8 R8)", () => {
  it("asks Mark for the emailed code on the same card, and opens the console only after it", async () => {
    const api = mockApi();
    renderApp(api);
    await password("mark@example.com");

    expect(await screen.findByRole("heading", { name: "Enter your sign-in code" })).toBeInTheDocument();
    expect(screen.getByLabelText("Code")).toHaveFocus();
    expect(screen.queryByRole("heading", { name: "Sign in to Taska Admin" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Administration" })).toBeNull();
    expect(api.hasSession()).toBe(false);

    await code();
    expect(await screen.findByRole("heading", { level: 1, name: /Users$/ })).toBeInTheDocument();
    expect(api.hasSession()).toBe(true);
    // Its own record, and nothing of the product's.
    expect(local.getItem(ADMIN_WEB_SESSION.accountKey)).not.toBeNull();
    expect(local.getItem(WEB_SESSION_KEY)).toBeNull();
  });

  it("does not open the console on a wrong code", async () => {
    const api = mockApi();
    renderApp(api);
    await password("mark@example.com");
    await code((latest) => (latest === "00000000" ? "11111111" : "00000000"));
    expect(await screen.findByRole("alert")).toHaveTextContent("That code isn’t right. 4 attempts left.");
    expect(screen.queryByRole("navigation", { name: "Administration" })).toBeNull();
    expect(api.hasSession()).toBe(false);
  });

  it("holds «Verifying» until the role is read", async () => {
    let answer!: (user: unknown) => void;
    const base = mockApi();
    const api = withProfile(base, () => new Promise((resolve) => (answer = resolve)));
    renderApp(api);
    await password("mark@example.com");
    await code();
    await waitFor(() => expect(base.hasSession()).toBe(true));
    expect(screen.getByRole("button", { name: "Verifying" })).toBeInTheDocument();
    answer(await base.getCurrentUser());
    expect(await screen.findByRole("heading", { level: 1, name: /Users$/ })).toBeInTheDocument();
  });

  it("gives an account without GLOBAL_ADMIN no code, and its refusal card", async () => {
    renderApp(mockApi());
    await password("anna@example.com");
    expect(await screen.findByRole("heading", { name: "This account can’t open Taska Admin" })).toBeInTheDocument();
    expect(latestCode()).toBe("");
  });

  it("Start over goes back to the password, the address kept — the password gone since the step arrived", async () => {
    renderApp(mockApi());
    await password("mark@example.com");
    // Start over itself keeps whatever Password holds (§4.58): an empty field here is the arrival's doing.
    fireEvent.click(await screen.findByRole("button", { name: "Start over" }));
    expect(screen.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("mark@example.com");
    expect(screen.getByLabelText("Password")).toHaveValue("");
    await waitFor(() => expect(screen.getByLabelText("Password")).toHaveFocus());
  });

  it("an unconfirmed address is the block, not a sentence", async () => {
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ mfaDestinationUnverified: true }));
    renderApp(mockApi());
    await password("mark@example.com");
    expect(await screen.findByRole("heading", { name: "This account can’t get a sign-in code" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByLabelText("Email")).toHaveValue("mark@example.com");
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });

  it("drops a session the role read refuses with MFA_REQUIRED during the sign-in, and never opens the gate for it", async () => {
    // The mock's legacy envelope on `GET /users/me`: 403 PERMISSION_DENIED, `details.code` MFA_REQUIRED.
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ adminSessionsUncoded: true }));
    const api = mockApi();
    const gate: Element[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches('main[aria-busy="true"]') || node.querySelector('main[aria-busy="true"]'))) gate.push(node);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    renderApp(api);
    await password("mark@example.com");
    await code();
    expect(await screen.findByText("Your session expired. Sign in to continue.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeInTheDocument();
    await waitFor(() => expect(api.hasSession()).toBe(false));
    observer.disconnect();
    expect(gate).toEqual([]);
  });

  it("drops a session without the code when the role read says so, and asks for the sign-in again", async () => {
    const base = mockApi();
    await base.signIn({ email: "anna@example.com", password: "anything" });
    const uncoded = Object.assign(new Error("mfa required"), { status: 403, code: "MFA_REQUIRED", requestId: "rid-1", details: null });
    renderApp(withProfile(base, () => Promise.reject(uncoded)));
    expect(await screen.findByText("Your session expired. Sign in to continue.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sign in to Taska Admin" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Couldn’t check this account" })).toBeNull();
    await waitFor(() => expect(base.hasSession()).toBe(false));
  });

  it("signs out locally, leaving the product's records alone", async () => {
    local.setItem(WEB_SESSION_KEY, "product-account");
    const api = mockApi();
    renderApp(api);
    await password("mark@example.com");
    await code();
    await screen.findByRole("heading", { level: 1, name: /Users$/ });
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in to Taska Admin" })).toBeInTheDocument();
    expect(local.getItem(ADMIN_WEB_SESSION.accountKey)).toBeNull();
    expect(local.getItem(WEB_SESSION_KEY)).toBe("product-account");
  });
});
