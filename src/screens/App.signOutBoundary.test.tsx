import { onlineManager, QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLayoutEffect } from "react";
import { MemoryRouter } from "react-router-dom";
import type { ScreenProps } from "./App";
import { AccountClientProvider, CompanyRouter } from "../components/CompanyRouter";
import { App } from "./App";

const { state, api } = vi.hoisted(() => {
  const state = { user: "A" as string | null, version: 0, familyMissing: false, listeners: new Set<() => void>(),
    release: (_result: { unconfirmed: null }) => {} };
  const api = {
    hasSession: () => state.user !== null,
    currentAccountId: () => state.user,
    currentAccountSessionId: () => state.user === null || state.familyMissing ? null : `family-${state.version}`,
    currentWorkspace: () => null,
    settleWorkspace: async () => null,
    lastCompanyHint: () => null,
    accountContextVersion: () => state.version,
    onWorkspaceChange: (listener: () => void) => { state.listeners.add(listener); return () => state.listeners.delete(listener); },
    onSessionExpired: () => () => {},
    onAccountChanged: () => () => {},
    listTenants: async () => ({ items: [], nextCursor: null }),
    getMeta: async () => ({}),
    getAuthMethods: async () => ({ signupEnabled: false, providers: [] }),
    logout: vi.fn(() => new Promise<{ unconfirmed: null }>(resolve => { state.release = resolve; })),
  };
  return { state, api };
});
vi.mock("../api/client", () => ({ taskaApi: api }));
vi.mock("./CompaniesScreen", () => ({ CompaniesScreen: ({ onLogout, logoutPending }: ScreenProps) => <>
  <h1>Companies for {state.user}</h1>
  <button aria-disabled={logoutPending || undefined} onClick={() => { if (!logoutPending) onLogout(); }} type="button">
    {logoutPending ? "Logging out…" : "Log out"}
  </button>
</> }));

let currentClient: QueryClient;
function CacheProbe() {
  const client = useQueryClient();
  useLayoutEffect(() => { currentClient = client; }, [client]);
  return null;
}
function start(onMutate?: () => Promise<void>) {
  const initial = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { onMutate } } });
  initial.setQueryData(["private"], "A");
  window.history.replaceState(null, "", "/companies");
  render(<AccountClientProvider client={initial}><CompanyRouter><App /><CacheProbe /></CompanyRouter></AccountClientProvider>);
  return initial;
}
beforeEach(() => {
  state.user = "A";
  state.version = 0;
  state.familyMissing = false;
  api.logout.mockClear();
});

afterEach(() => onlineManager.setOnline(true));

it("keeps the original focused logout control while the account generation is unchanged", async () => {
  start();
  const button = screen.getByRole("button", { name: "Log out" });
  button.focus();
  fireEvent.click(button);
  expect(await screen.findByRole("button", { name: "Logging out…" })).toBe(button);
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute("aria-disabled", "true");
  act(() => state.listeners.forEach(listener => listener()));
  expect(screen.getByRole("heading", { name: "Companies for A" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Logging out…" })).toBe(button);
  await act(async () => {
    state.user = null;
    state.version += 1;
    state.listeners.forEach(listener => listener());
    state.release({ unconfirmed: null });
  });
  expect(await screen.findByLabelText("Email")).toBeVisible();
  expect(api.logout).toHaveBeenCalledTimes(1);
});

it.each(["B", "A"])("keeps logout alive after a new family of %s replaces A and does not clear the new cache", async user => {
  const initial = start();
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  await screen.findByRole("button", { name: "Logging out…" });
  act(() => {
    state.user = user;
    state.version += 1;
    state.listeners.forEach(listener => listener());
  });
  const pending = screen.getByRole("button", { name: "Logging out…" });
  expect(pending).toHaveAttribute("aria-disabled", "true");
  expect(pending).toHaveFocus();
  expect(screen.queryByRole("heading", { name: /Companies for/ })).not.toBeInTheDocument();
  expect(currentClient).not.toBe(initial);
  expect(currentClient.getQueryData(["private"])).toBeUndefined();
  act(() => currentClient.setQueryData(["new family"], "belongs to replacement"));
  const replacementClient = currentClient;
  const clearReplacement = vi.spyOn(replacementClient, "clear");
  fireEvent.click(pending);
  expect(api.logout).toHaveBeenCalledTimes(1);
  await act(async () => state.release({ unconfirmed: null }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Logging out…" })).not.toBeInTheDocument());
  expect(await screen.findByRole("heading", { name: `Companies for ${user}` })).toBeVisible();
  expect(state.user).toBe(user);
  expect(replacementClient.getQueryData(["new family"])).toBe("belongs to replacement");
  expect(clearReplacement).not.toHaveBeenCalled();
});

it.each(["A", "B"])("does not start logout under %s's new family when the mutation was still waiting", async user => {
  let begin!: () => void;
  const wait = new Promise<void>(resolve => { begin = resolve; });
  start(() => wait);
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  await screen.findByRole("button", { name: "Logging out…" });
  expect(api.logout).not.toHaveBeenCalled();
  act(() => {
    state.user = user;
    state.version += 1;
    state.listeners.forEach(listener => listener());
  });
  await act(async () => begin());
  expect(await screen.findByRole("heading", { name: `Companies for ${user}` })).toBeVisible();
  expect(api.logout).not.toHaveBeenCalled();
  expect(state.user).toBe(user);
});


it("does not queue logout when a replacement family is stored before the click and its event arrives during delayed start", async () => {
  let begin!: () => void;
  const wait = new Promise<void>(resolve => { begin = resolve; });
  const onMutate = vi.fn(() => wait);
  const initial = start(onMutate);
  state.familyMissing = true;
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  await act(async () => {});
  expect(onMutate).not.toHaveBeenCalled();
  expect(initial.getMutationCache().getAll()).toHaveLength(0);
  expect(screen.queryByRole("button", { name: "Logging out…" })).not.toBeInTheDocument();
  act(() => {
    state.familyMissing = false;
    state.version += 1;
    state.listeners.forEach(listener => listener());
  });
  await act(async () => begin());
  expect(api.logout).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Companies for A" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Log out" })).toBeEnabled();
});

it("starts local logout while offline instead of leaving a paused mutation behind the account boundary", async () => {
  const initial = start();
  onlineManager.setOnline(false);
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  await waitFor(() => expect(api.logout).toHaveBeenCalledExactlyOnceWith("A"));
  expect(initial.getMutationCache().getAll()[0].state.isPaused).toBe(false);
  await act(async () => {
    state.user = null;
    state.version += 1;
    state.listeners.forEach(listener => listener());
    state.release({ unconfirmed: null });
  });
  await waitFor(() => expect(screen.queryByRole("button", { name: "Logging out…" })).not.toBeInTheDocument());
  expect(state.user).toBeNull();
});

vi.mock("./ProjectsScreen", () => ({ ProjectsScreen: ({ onLogout, logoutPending }: ScreenProps) => <>
  <h1>Classic projects</h1>
  <button onClick={onLogout} aria-disabled={logoutPending || undefined} type="button">Log out</button>
</> }));

it("keeps classic logout independent of account-family metadata and calls its original no-argument API", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  state.familyMissing = true;
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/projects"]}><App /></MemoryRouter></QueryClientProvider>);
  expect(screen.getByRole("heading", { name: "Classic projects" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  await waitFor(() => expect(api.logout).toHaveBeenCalledExactlyOnceWith());
  await act(async () => { state.user = null; state.release({ unconfirmed: null }); });
  expect(await screen.findByLabelText("Email")).toBeVisible();
});
