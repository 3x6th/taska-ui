import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountDeletionOperation } from "../api/accountDeletion";
import type { TaskaApi } from "../api/TaskaApi";
import { forgetAccountDeletion, heldDeletionOutcome, sendAccountDeletion } from "../lib/accountDeletion";
import { AccountClientContext, CompanyAddressContext, type CompanyAddress } from "../lib/companyAddress";
import { App } from "./App";

/*
 * `/account-deleted` and `/delete-account` in the router (TAS-508,
 * art-director R11, R12 amended, R17; api-contract-guard B3, B4, N2): drawn
 * only from what this tab holds, signed out once on screen, the expiry rule
 * while a deletion is open — and none of it in today's build.
 */

const { fakeApi, state } = vi.hoisted(() => {
  const state = {
    session: true,
    owner: "anna",
    expired: [] as Array<() => void>,
    logouts: 0,
    deletion: null as null | (() => Promise<unknown>),
  };
  const api = {
    hasSession: () => state.session,
    onSessionExpired: (listener: () => void) => {
      state.expired.push(listener);
      return () => {
        state.expired = state.expired.filter((item) => item !== listener);
      };
    },
    onAccountChanged: () => () => {},
    currentAccountId: () => (state.session ? "anna" : null),
    observedAccountId: () => (state.session ? state.owner : null),
    onWorkspaceChange: () => () => {},
    currentWorkspace: () => null,
    getAuthMethods: async () => ({ signupEnabled: false, providers: [] }),
    getMeta: () => new Promise(() => {}),
    getCurrentUser: () => new Promise(() => {}),
    listTenants: () => new Promise(() => {}),
    getAccountDeletionPrerequisites: () => new Promise(() => {}),
    logout: async () => {
      state.logouts += 1;
      state.session = false;
    },
    deleteAccount: () => (state.deletion ? state.deletion() : Promise.reject(new TypeError("Failed to fetch"))),
  };
  return { fakeApi: api as unknown as TaskaApi, state };
});

vi.mock("../api/client", () => ({ taskaApi: fakeApi }));

function Where() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <p data-testid="where">{location.pathname}</p>
      {/* The browser's Back, for the router in the test. */}
      <button data-testid="back" onClick={() => navigate(-1)} type="button" />
    </>
  );
}

function openAt(path: string | string[], { companies = true } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const address: CompanyAddress = { companyId: null, go: vi.fn(), href: (to) => to };
  const entries = typeof path === "string" ? [path] : path;
  const routed = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      {children}
      <Where />
    </MemoryRouter>
  );
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      {companies ? (
        <CompanyAddressContext.Provider value={address}>
          <AccountClientContext.Provider value={client}>{routed({ children })}</AccountClientContext.Provider>
        </CompanyAddressContext.Provider>
      ) : (
        routed({ children })
      )}
    </QueryClientProvider>
  );
  return render(<App />, { wrapper });
}

const operation = (state: string): AccountDeletionOperation => ({
  id: "op-1",
  type: "deleteAccount",
  state,
  createdAt: "2026-11-20T10:00:00Z",
  updatedAt: "2026-11-20T10:00:00Z",
  tenantId: null,
  resourceId: null,
  failureCode: null,
});

/** A deletion answered so, held as the screen's press would hold it. */
async function deleted(answer: () => Promise<unknown>) {
  state.deletion = answer;
  await sendAccountDeletion(fakeApi, "d-1", "12345678", "k").catch(() => undefined);
}

beforeEach(() => {
  state.session = true;
  state.owner = "anna";
  state.expired = [];
  state.logouts = 0;
  state.deletion = null;
  forgetAccountDeletion();
});
afterEach(() => forgetAccountDeletion());

const where = () => screen.getByTestId("where");

describe("/account-deleted (R11, R12)", () => {
  it("with nothing held — a reload, a direct visit — it is /login, with no notice", async () => {
    state.session = false;
    openAt("/account-deleted");
    await waitFor(() => expect(where()).toHaveTextContent("/login"));
    expect(screen.queryByText(/Your session expired/)).toBeNull();
  });

  it("started: being deleted — never «deleted» — the data lines, the reference, the heading focused; signed out once", async () => {
    await deleted(async () => operation("PENDING"));
    openAt("/account-deleted");
    const title = await screen.findByRole("heading", { level: 1, name: "Your account is being deleted" });
    expect(title).toHaveFocus();
    expect(
      screen.getByText(
        "You’re signed out. Ladzu is signing you out everywhere else, turning off your access tokens and connected apps, and removing you from every company.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Your profile is removed from Ladzu’s active systems within 30 days\./)).toBeInTheDocument();
    expect(screen.getByText("Anything under a legal hold is also kept separately, until the hold ends.")).toBeInTheDocument();
    expect(screen.getByText("Reference op-1")).toBeInTheDocument();
    expect(screen.queryByText(/needs to check this deletion/)).toBeNull();
    expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/login");
    expect(document.body).not.toHaveTextContent(/2026-11-20/);
    await waitFor(() => expect(state.logouts).toBe(1));
    expect(where()).toHaveTextContent("/account-deleted");
  });

  it("MANUAL_REVIEW adds its line; an unreadable 202 has the same page with no reference and nothing in its place", async () => {
    await deleted(async () => operation("MANUAL_REVIEW"));
    const first = openAt("/account-deleted");
    expect(await screen.findByText("Ladzu needs to check this deletion first, which can take a while.")).toBeInTheDocument();
    first.unmount();

    await deleted(async () => null);
    openAt("/account-deleted");
    expect(await screen.findByRole("heading", { level: 1, name: "Your account is being deleted" })).toBeInTheDocument();
    expect(screen.queryByText(/^Reference/)).toBeNull();
    expect(screen.queryByText(/needs to check/)).toBeNull();
  });

  it("unconfirmed: «couldn't confirm», signed out in this browser, no retention lines, no reference, no sign-in claim", async () => {
    const { DeletionUnconfirmedError } = await import("../api/accountDeletion");
    await deleted(() => Promise.reject(new DeletionUnconfirmedError()));
    openAt("/account-deleted");
    expect(await screen.findByRole("heading", { level: 1, name: "Ladzu couldn’t confirm whether your account was deleted" })).toHaveFocus();
    expect(screen.getByText("You’re signed out in this browser. Your account may or may not have been deleted.")).toBeInTheDocument();
    expect(screen.queryByText(/active systems within 30 days/)).toBeNull();
    expect(screen.queryByText(/^Reference/)).toBeNull();
    await waitFor(() => expect(state.logouts).toBe(1));
  });
});

describe("the expiry while a deletion is open (B4, R12 amended)", () => {
  it("a lost deletion and then a session that dies: the unconfirmed variant, not «Your session expired»", async () => {
    await deleted(() => Promise.reject(new TypeError("Failed to fetch")));
    openAt("/companies/new");
    act(() => {
      for (const listener of state.expired) listener();
    });
    await waitFor(() => expect(where()).toHaveTextContent("/account-deleted"));
    expect(await screen.findByRole("heading", { level: 1, name: "Ladzu couldn’t confirm whether your account was deleted" })).toBeInTheDocument();
  });

  it("with no deletion open, the expiry is the session's as ever", async () => {
    openAt("/companies/new");
    state.session = false;
    act(() => {
      for (const listener of state.expired) listener();
    });
    await waitFor(() => expect(where()).toHaveTextContent("/login"));
  });

  it("an outcome held while the app is on another page opens /account-deleted, replacing it", async () => {
    openAt("/companies/new");
    await act(async () => {
      await deleted(async () => operation("PENDING"));
    });
    await waitFor(() => expect(where()).toHaveTextContent("/account-deleted"));
  });
});

describe("Back from /account-deleted (release-reviewer B1)", () => {
  for (const before of ["/companies", "/delete-account"]) {
    it(`back to ${before}: the guard draws again once the page lets go — /login, never a blank card`, async () => {
      await deleted(async () => operation("PENDING"));
      openAt([before, "/account-deleted"]);
      await screen.findByRole("heading", { level: 1, name: "Your account is being deleted" });
      await waitFor(() => expect(state.logouts).toBe(1));
      act(() => screen.getByTestId("back").click());
      await waitFor(() => expect(where()).toHaveTextContent("/login"));
      expect(heldDeletionOutcome()).toBeNull();
      expect(await screen.findByLabelText("Email")).toBeInTheDocument();
    });
  }
});

describe("an expiry the deletion took, then no outcome (release-reviewer N1a)", () => {
  async function expiredWhileOut(answer: () => Promise<unknown>) {
    openAt("/companies/new");
    let finish!: { resolve: (value: unknown) => void; reject: (error: unknown) => void };
    state.deletion = () => new Promise((resolve, reject) => (finish = { resolve, reject }));
    let pending!: Promise<unknown>;
    act(() => {
      pending = sendAccountDeletion(fakeApi, "d-1", "12345678", "k").catch(() => undefined);
    });
    // The session dies while the deletion is out — a sibling's sign-out, or a refused renewal.
    state.session = false;
    act(() => {
      for (const listener of state.expired) listener();
    });
    // Taken: nothing moves while the answer is out.
    expect(where()).toHaveTextContent("/companies/new");
    await act(async () => {
      await answer().then(finish.resolve, finish.reject);
      await pending;
    });
  }

  it("a 202 FAILED: the expiry is handed back — /login with «Your session expired», no deletion page", async () => {
    await expiredWhileOut(async () => operation("FAILED"));
    await waitFor(() => expect(where()).toHaveTextContent("/login"));
    expect(await screen.findByText("Your session expired. Sign in to continue.")).toBeInTheDocument();
    expect(heldDeletionOutcome()).toBeNull();
  });

  it("nothing sent (WorkspaceClosedError): handed back the same way", async () => {
    const { WorkspaceClosedError } = await import("../api/errors");
    await expiredWhileOut(() => Promise.reject(new WorkspaceClosedError()));
    await waitFor(() => expect(where()).toHaveTextContent("/login"));
  });

  it("a 202 that is not FAILED: the deletion's page, as ever — the expiry is not replayed over it", async () => {
    await expiredWhileOut(async () => operation("PENDING"));
    await waitFor(() => expect(where()).toHaveTextContent("/account-deleted"));
    expect(screen.queryByText("Your session expired. Sign in to continue.")).toBeNull();
  });
});

describe("/delete-account (R17)", () => {
  it("behind the account session: signed out, it is /login", async () => {
    state.session = false;
    openAt("/delete-account");
    await waitFor(() => expect(where()).toHaveTextContent("/login"));
  });

  it("signed in: «Delete your account», focused, and the check starts", async () => {
    openAt("/delete-account");
    expect(await screen.findByRole("heading", { level: 1, name: "Delete your account" })).toHaveFocus();
    expect(document.querySelectorAll(".deletion-skeleton .value-skeleton")).toHaveLength(3);
  });
});

describe("today's build (no VITE_TASKA_TENANTS)", () => {
  it("neither route exists: both are Page not found", async () => {
    for (const path of ["/delete-account", "/account-deleted"]) {
      const view = openAt(path, { companies: false });
      expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
      view.unmount();
    }
  });
});


it.each(["started", "unconfirmed", "already deleting"] as const)("does not show or sign out a different stored account for %s", async (kind) => {
  const { DeletionUnconfirmedError } = await import("../api/accountDeletion");
  await deleted(async () => {
    if (kind === "unconfirmed") throw new DeletionUnconfirmedError();
    if (kind === "already deleting") throw Object.assign(new Error("deleting"), { status: 409, code: "ACCOUNT_DELETING" });
    return operation("PENDING");
  });
  expect(heldDeletionOutcome()).not.toBeNull();
  state.owner = "sofia"; // Storage changed before the notification updates the tab's account.
  openAt("/account-deleted");
  await waitFor(() => expect(where()).toHaveTextContent("/companies"));
  expect(screen.queryByRole("heading", { name: /Your account is being deleted|couldn.t confirm/ })).not.toBeInTheDocument();
  expect(state.logouts).toBe(0);
  expect(state.session).toBe(true);
  expect(heldDeletionOutcome()).toBeNull();
});
