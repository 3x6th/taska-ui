import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useLayoutEffect } from "react";
import type { ScreenProps } from "./App";
import { AccountClientProvider, CompanyRouter } from "../components/CompanyRouter";
import { App } from "./App";

const { state, api } = vi.hoisted(() => {
  const state = { user: "A" as string | null, version: 0, listeners: new Set<() => void>(),
    release: (_result: { unconfirmed: null }) => {} };
  const api = {
    hasSession: () => state.user !== null,
    currentAccountId: () => state.user,
    currentAccountSessionId: () => state.user === null ? null : `family-${state.version}`,
    currentWorkspace: () => null,
    settleWorkspace: async () => null,
    lastCompanyHint: () => null,
    accountContextVersion: () => state.version,
    onWorkspaceChange: (listener: () => void) => { state.listeners.add(listener); return () => state.listeners.delete(listener); },
    onSessionExpired: () => () => {},
    onAccountChanged: () => () => {},
    listTenants: async () => ({ items: [], nextCursor: null }),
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
  api.logout.mockClear();
});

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
