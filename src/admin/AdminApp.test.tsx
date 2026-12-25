import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { MockTaskaApi } from "../api/mock/MockTaskaApi";
import { ApiError } from "../api/rest/RestTaskaApi";
import type { TaskaApi } from "../api/TaskaApi";
import type { User } from "../domain/types";
import { ADMIN_MOCK_SESSION_KEY } from "./adminApi";
import { AdminApp } from "./AdminApp";

/**
 * Taska Admin's gate and session (TAS-526), on the real mock behind a spy: the
 * sign-in it opens is the mock's own, and every call the app makes is recorded,
 * so "a non-admin never reaches an admin route" is a statement about requests
 * rather than about what is drawn.
 */

/** The `TaskaApi` methods behind the console's sections — never to be called for a non-admin. */
const ADMIN_READS = [
  "getAdminCatalog",
  "listAdminRows",
  "getAdminRow",
  "getProblematicOutboxSummary",
  "listAuditEntries",
  "blockUser",
  "unblockUser",
  "resetCredentialLockout",
  "inviteUser",
  "updateUserDisplayName",
  "retryOutboxEvent",
];

interface Harness {
  api: TaskaApi;
  calls: string[];
  /** Fires the session-expired signal, as the REST client does after a refresh fails. */
  expire: () => void;
}

/**
 * The mock on the admin's session key, every method recorded, and `profile`
 * standing in for `getCurrentUser` when a test needs an answer the seed has
 * not got — a role left unstated, a failure, an answer that never comes.
 */
function harness(profile?: (mock: MockTaskaApi) => Promise<User>): Harness {
  const mock = new MockTaskaApi(undefined, { sessionKey: ADMIN_MOCK_SESSION_KEY });
  const calls: string[] = [];
  const listeners = new Set<() => void>();
  const api = new Proxy(mock, {
    get(target, property, receiver) {
      if (property === "onSessionExpired") {
        return (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        };
      }
      if (property === "getCurrentUser" && profile) {
        return () => {
          calls.push("getCurrentUser");
          return profile(mock);
        };
      }
      const value = Reflect.get(target, property, receiver) as unknown;
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        calls.push(String(property));
        return (value as (...rest: unknown[]) => unknown).apply(target, args);
      };
    },
  }) as unknown as TaskaApi;
  return { api, calls, expire: () => listeners.forEach((listener) => listener()) };
}

function Where() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname}</span>;
}

function renderApp(api: TaskaApi, at = "/") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[at]}>
        <AdminApp api={api} />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

const where = () => screen.getByTestId("location").textContent;

async function signIn(email: string, password = "anything") {
  fireEvent.change(await screen.findByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

/** Signs `email` in on the mock directly, as a session already in storage at load. */
async function withSession(api: TaskaApi, email: string) {
  await api.login({ email, password: "anything" });
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/**
 * Whether the gate's empty plane (`main[aria-busy]`) is drawn at any moment
 * from now on — inserted nodes, so a plane that comes and goes between two
 * assertions is still seen.
 */
function watchForPlane() {
  const plane = 'main[aria-busy="true"]';
  let seen = document.querySelector(plane) !== null;
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof Element && (node.matches(plane) || node.querySelector(plane) !== null)) seen = true;
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    for (const record of observer.takeRecords()) {
      for (const node of record.addedNodes) {
        if (node instanceof Element && (node.matches(plane) || node.querySelector(plane) !== null)) seen = true;
      }
    }
    observer.disconnect();
    return seen;
  };
}

/** Holds `logout` until `release`, counting the calls that reach it. */
function slowLogout(api: TaskaApi) {
  const out = deferred<void>();
  const logout = api.logout.bind(api);
  let calls = 0;
  api.logout = () => {
    calls += 1;
    return out.promise.then(() => logout());
  };
  return { calls: () => calls, release: () => out.resolve() };
}

const cardWrap = () => document.querySelector(".auth-card-wrap");

/** The heading once it has focus: the card is drawn one step before the effect that hands focus to its heading. */
async function headingWithFocus(name: string) {
  const heading = await screen.findByRole("heading", { name });
  await waitFor(() => expect(heading).toHaveFocus());
}

beforeEach(() => {
  window.localStorage.clear();
});

describe("Ladzu Admin's gate", () => {
  it("draws the sign-in form, and nothing of the console, without a session", async () => {
    const { api, calls } = harness();
    renderApp(api, "/users");

    expect(await screen.findByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Administration" })).toBeNull();
    // The address asked for is kept, to be rendered once signed in.
    expect(where()).toBe("/users");
    expect(calls.filter((call) => call !== "hasSession")).toEqual(["currentAccountId", "currentAccountSessionId", "onWorkspaceChange"]);
  });

  it("lets a GLOBAL_ADMIN in, at the address they asked for", async () => {
    const { api } = harness();
    renderApp(api, "/users");
    await signIn("mark@example.com");

    expect(await screen.findByRole("heading", { level: 1, name: /Users$/ })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Administration" })).toBeInTheDocument();
    expect(where()).toBe("/users");
    expect(window.localStorage.getItem(ADMIN_MOCK_SESSION_KEY)).not.toBeNull();
    expect(window.localStorage.getItem("taska.mockSession")).toBeNull();
  });

  it("sends the app's root into Data", async () => {
    const { api } = harness();
    await withSession(api, "mark@example.com");
    renderApp(api, "/");
    await waitFor(() => expect(where()).toMatch(/^\/data\//));
    expect(screen.getByRole("heading", { level: 1, name: /Data$/ })).toBeInTheDocument();
    // No way out of the area in the rail: this app has no projects to go back to.
    expect(screen.queryByRole("link", { name: "Back to projects" })).toBeNull();
  });

  it("answers an unknown address with its own not-found, under its own bar", async () => {
    const { api } = harness();
    await withSession(api, "mark@example.com");
    renderApp(api, "/nowhere");
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByText("Ladzu Admin has no page at this address.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Data" })).toHaveAttribute("href", "/data");
    // The bar is the app's own: the product's projects are nowhere on it.
    expect(screen.queryByRole("link", { name: /projects/i })).toBeNull();
  });

  it("refuses a USER, draws no section and asks no admin route", async () => {
    const { api, calls } = harness();
    renderApp(api, "/users");
    await signIn("anna@example.com");

    await headingWithFocus("This account can’t open Ladzu Admin");
    expect(screen.getByText(/You’re signed in as anna@example.com\./)).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Administration" })).toBeNull();
    expect(calls.filter((call) => ADMIN_READS.includes(call))).toEqual([]);
  });

  it("refuses an account whose role the server did not state", async () => {
    const { api, calls } = harness(async (mock) => {
      const user = await mock.getCurrentUser();
      return { ...user, globalRole: undefined };
    });
    await withSession(api, "mark@example.com");
    renderApp(api, "/data");

    expect(await screen.findByRole("heading", { name: "This account can’t open Ladzu Admin" })).toBeInTheDocument();
    expect(calls.filter((call) => ADMIN_READS.includes(call))).toEqual([]);
  });

  it("says it couldn't check the account when the profile read fails, and tries again on request", async () => {
    let fail = true;
    const { api, calls } = harness(async (mock) => {
      if (fail) throw new ApiError("Service unavailable", "UNAVAILABLE", 503, "req-1");
      return mock.getCurrentUser();
    });
    await withSession(api, "mark@example.com");
    renderApp(api, "/users");

    await headingWithFocus("Couldn’t check this account");
    expect(screen.getByText("Service unavailable")).toBeInTheDocument();
    expect(calls.filter((call) => ADMIN_READS.includes(call))).toEqual([]);

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    const heading = await screen.findByRole("heading", { level: 1, name: /Users$/ });
    // The button that had focus went with the card: the console's heading
    // takes it, as on an arrival from the sign-in card.
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it("keeps «Couldn’t check» on screen through «Try again», focus on the button, and announces a repeat failure", async () => {
    let attempts = 0;
    const second = deferred<User>();
    const { api, calls } = harness(() => {
      attempts += 1;
      return attempts === 1 ? Promise.reject(new ApiError("Service unavailable", "UNAVAILABLE", 503, "req-1")) : second.promise;
    });
    await withSession(api, "mark@example.com");
    renderApp(api, "/users");

    const heading = await screen.findByRole("heading", { name: "Couldn’t check this account" });
    // After the hidden status, the card enters (R3).
    expect(cardWrap()).toHaveClass("is-app-entrance");
    const firstAlert = screen.getByRole("alert");
    expect(firstAlert).toHaveTextContent("Service unavailable");
    const planeSeen = watchForPlane();

    const retry = screen.getByRole("button", { name: "Try again" });
    retry.focus();
    fireEvent.click(retry);

    // In flight: the same card and the same button, still focused, with the
    // last failure's words and id under the sentence.
    await waitFor(() => expect(retry).toHaveTextContent("Checking"));
    expect(retry).toHaveAttribute("aria-disabled", "true");
    expect(retry).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Couldn’t check this account" })).toBe(heading);
    expect(screen.getByRole("alert")).toBe(firstAlert);
    expect(screen.getByText("req-1")).toBeInTheDocument();
    // A second press while the read is out sends nothing.
    fireEvent.click(retry);
    expect(calls.filter((call) => call === "getCurrentUser")).toHaveLength(2);

    second.reject(new ApiError("Still unavailable", "UNAVAILABLE", 503, "req-2"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Still unavailable"));
    // A new refusal, mounted for this failure, so `role="alert"` says it.
    expect(screen.getByRole("alert")).not.toBe(firstAlert);
    expect(screen.getByText("req-2")).toBeInTheDocument();
    expect(retry).toHaveTextContent("Try again");
    expect(retry).not.toHaveAttribute("aria-disabled");
    expect(retry).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Couldn’t check this account" })).toBe(heading);
    expect(planeSeen()).toBe(false);
  });

  it("shows only a status while the profile is on its way", async () => {
    const { api, calls } = harness(() => new Promise<User>(() => {}));
    await withSession(api, "mark@example.com");
    renderApp(api, "/users");

    expect(await screen.findByRole("status")).toHaveTextContent("Loading");
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("banner")).toBeNull();
    expect(calls.filter((call) => ADMIN_READS.includes(call))).toEqual([]);
  });
});

describe("Ladzu Admin's hand-over from the sign-in card", () => {
  it("holds «Signing in» until the role is known, then replaces the card with no empty frame and no second entrance", async () => {
    const answer = deferred<void>();
    const { api, calls } = harness((mock) => answer.promise.then(() => mock.getCurrentUser()));
    renderApp(api, "/users");
    const planeSeen = watchForPlane();
    await signIn("anna@example.com");

    await waitFor(() => expect(calls).toContain("getCurrentUser"));
    const button = screen.getByRole("button", { name: "Signing in" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("status")).toBeNull();

    answer.resolve();
    await headingWithFocus("This account can’t open Ladzu Admin");
    expect(cardWrap()).toHaveClass("is-continued");
    expect(planeSeen()).toBe(false);
  });

  it("draws a failed profile read after signing in as «Couldn’t check», without an entrance, and asks only once", async () => {
    const { api, calls } = harness(() => Promise.reject(new ApiError("Service unavailable", "UNAVAILABLE", 503, "req-1")));
    renderApp(api, "/users");
    const planeSeen = watchForPlane();
    await signIn("mark@example.com");

    await headingWithFocus("Couldn’t check this account");
    expect(cardWrap()).toHaveClass("is-continued");
    expect(screen.getByRole("alert")).toHaveTextContent("Service unavailable");
    // The sign-in's read is the answer; arriving does not ask again.
    expect(calls.filter((call) => call === "getCurrentUser")).toHaveLength(1);
    expect(planeSeen()).toBe(false);
  });

  it("puts focus on the area's heading on arrival from the sign-in card", async () => {
    const { api } = harness();
    renderApp(api, "/users");
    await signIn("mark@example.com");

    const heading = await screen.findByRole("heading", { level: 1, name: /Users$/ });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it("puts focus on the area's heading through the redirects from the app's root", async () => {
    const { api } = harness();
    renderApp(api, "/");
    await signIn("mark@example.com");

    await waitFor(() => expect(where()).toMatch(/^\/data\/[^/]+\/[^/]+$/));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: /Data$/ })).toHaveFocus());
  });

  it("leaves focus alone on a load with a stored session", async () => {
    const { api } = harness();
    await withSession(api, "mark@example.com");
    renderApp(api, "/users");

    const heading = await screen.findByRole("heading", { level: 1, name: /Users$/ });
    expect(heading).not.toHaveFocus();
    expect(document.activeElement).toBe(document.body);
  });

  it("focuses once: the not-found's heading on arrival, and nothing on the next move", async () => {
    const { api } = harness();
    renderApp(api, "/nowhere");
    await signIn("mark@example.com");

    const notFound = await screen.findByRole("heading", { name: "Page not found" });
    await waitFor(() => expect(notFound).toHaveFocus());

    fireEvent.click(screen.getByRole("link", { name: "Go to Data" }));
    await waitFor(() => expect(where()).toMatch(/^\/data\/[^/]+\/[^/]+$/));
    // The frame stayed mounted; the arrival was spent on the not-found.
    expect(screen.getByRole("heading", { level: 1, name: /Data$/ })).not.toHaveFocus();
  });
});

describe("Ladzu Admin's session", () => {
  it("signs out to the form, from the first section next time, with the cache cleared", async () => {
    const { api } = harness();
    await withSession(api, "mark@example.com");
    const queryClient = renderApp(api, "/users");
    await screen.findByRole("heading", { level: 1, name: /Users$/ });
    // The bar is a `<header>` inside the page's `<main>`, as the product's is,
    // so it is no landmark of its own to find it by.
    const bar = document.querySelector<HTMLElement>(".topbar")!;
    expect(within(bar).getByText("Mark Lee")).toHaveAttribute("title", "mark@example.com");
    expect(within(bar).getByRole("link", { name: "Ladzu" })).toHaveAttribute("href", "/");

    fireEvent.click(within(bar).getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeInTheDocument();
    expect(where()).toBe("/");
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(window.localStorage.getItem(ADMIN_MOCK_SESSION_KEY)).toBeNull();
  });

  it("keeps «Sign out» in the bar while it is out, and sends one sign-out for two presses", async () => {
    const { api } = harness();
    await withSession(api, "mark@example.com");
    const logout = slowLogout(api);
    renderApp(api, "/users");
    await screen.findByRole("heading", { level: 1, name: /Users$/ });
    const bar = document.querySelector<HTMLElement>(".topbar")!;
    const button = within(bar).getByRole("button", { name: "Sign out" });

    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    // The label does not change in flight: a wider one would slide the bar.
    expect(button).toHaveTextContent(/^Sign out$/);
    fireEvent.click(button);
    expect(logout.calls()).toBe(1);

    logout.release();
    expect(await screen.findByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeInTheDocument();
  });

  it("sends one sign-out for two presses on the refusal", async () => {
    const { api } = harness();
    await withSession(api, "anna@example.com");
    const logout = slowLogout(api);
    renderApp(api, "/data");

    const button = await screen.findByRole("button", { name: "Sign out" });
    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(button);
    expect(logout.calls()).toBe(1);

    logout.release();
    expect(await screen.findByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeInTheDocument();
  });

  it("sends one sign-out for two presses on «Couldn’t check»", async () => {
    const { api } = harness(() => Promise.reject(new ApiError("Service unavailable", "UNAVAILABLE", 503, "req-1")));
    await withSession(api, "mark@example.com");
    const logout = slowLogout(api);
    renderApp(api, "/data");

    const button = await screen.findByRole("button", { name: "Sign out" });
    fireEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(button);
    expect(logout.calls()).toBe(1);

    logout.release();
    expect(await screen.findByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeInTheDocument();
  });

  it("signs a refused account out from the refusal", async () => {
    const { api } = harness();
    await withSession(api, "anna@example.com");
    renderApp(api, "/data");
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeInTheDocument();
    expect(api.hasSession()).toBe(false);
  });

  it("returns to the form when the session expires mid-work, says so, and comes back to the same address", async () => {
    const { api, expire } = harness();
    await withSession(api, "mark@example.com");
    const queryClient = renderApp(api, "/audit");
    expect(await screen.findByRole("heading", { level: 1, name: /Audit$/ })).toBeInTheDocument();

    expire();
    const notice = await screen.findByText("Your session expired. Sign in to continue.");
    await waitFor(() => expect(notice).toHaveFocus());
    expect(where()).toBe("/audit");
    expect(queryClient.getQueryCache().find({ queryKey: ["me"] })).toBeUndefined();

    await signIn("mark@example.com");
    expect(await screen.findByRole("heading", { level: 1, name: /Audit$/ })).toBeInTheDocument();
    expect(where()).toBe("/audit");
    expect(screen.queryByText("Your session expired. Sign in to continue.")).toBeNull();
  });
});

describe("Ladzu Admin's sign-in refusals", () => {
  it("draws a locked account's deadline, as the product's form does", async () => {
    const { api } = harness();
    renderApp(api);
    await signIn("omar@example.com");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/^Account is locked until .+Try again later\.$/);
    expect(within(alert).getByText((_, element) => element?.tagName === "TIME")).toHaveAttribute("dateTime");
  });

  it("prints the server's words for a wrong password and stays on the form", async () => {
    const { api } = harness();
    renderApp(api);
    await signIn("nobody@example.com");

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid credentials");
    expect(screen.getByRole("heading", { name: "Sign in to Ladzu Admin" })).toBeInTheDocument();
    expect(api.hasSession()).toBe(false);
  });

  it("states the 429's wait from its details", async () => {
    const { api } = harness();
    const login = api.login.bind(api);
    let refusal: Error | null = new ApiError("Too many requests", "RESOURCE_EXHAUSTED", 429, "req-429", undefined, {
      retryAfterSeconds: "42",
    });
    api.login = (input) => (refusal ? Promise.reject(refusal) : login(input));
    renderApp(api);
    await signIn("mark@example.com");
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many sign-in attempts. Try again in 42 seconds.");
    expect(screen.getByText("req-429")).toBeInTheDocument();

    refusal = new TypeError("Failed to fetch");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t reach Ladzu. Check your connection and try again."),
    );
  });
});
