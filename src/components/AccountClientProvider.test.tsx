import { useQueryClient, useQuery, QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useLocation, useNavigate } from "react-router-dom";
import { StrictMode } from "react";
import { expect, it, vi } from "vitest";
import { AccountClientProvider, AccountSessionBoundary, CompanyRouter, AddressLink } from "./CompanyRouter";

const { state } = vi.hoisted(() => ({ state: { family: "a", version: 0, listeners: new Set<() => void>() } }));
vi.mock("../api/client", () => ({ taskaApi: {
  currentAccountSessionId: () => state.family,
  accountContextVersion: () => state.version,
  onWorkspaceChange: (listener: () => void) => { state.listeners.add(listener); return () => state.listeners.delete(listener); },
} }));

it("retains the current family cache through a token rotation and clears it before showing another family", () => {
  const initial = new QueryClient();
  initial.setQueryData(["tenants"], ["private company A"]);
  function Read() {
    const client = useQueryClient();
    return <span>{JSON.stringify(client.getQueryData(["tenants"]) ?? [])}</span>;
  }
  render(<StrictMode><AccountClientProvider client={initial}><Read /></AccountClientProvider></StrictMode>);
  expect(screen.getByText('["private company A"]')).toBeVisible();
  act(() => state.listeners.forEach((listener) => listener()));
  expect(screen.getByText('["private company A"]')).toBeVisible();
  state.family = "b";
  state.version += 1;
  act(() => state.listeners.forEach((listener) => listener()));
  expect(screen.getByText("[]")).toBeVisible();
  expect(screen.queryByText('["private company A"]')).not.toBeInTheDocument();
});

it("keeps the account cache across company prefixes and the live router across an account replacement", async () => {
  state.version = 0;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  let resolve!: (value: string[]) => void;
  const pending = new Promise<string[]>((done) => { resolve = done; });
  const load = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(["company B"]);
  let oldNavigate: (path: string) => void = () => { throw new Error("Router was not mounted"); };
  function Read() {
    const rows = useQuery({ queryKey: ["tenants"], queryFn: load });
    const location = useLocation();
    const navigate = useNavigate();
    oldNavigate = navigate;
    return <><span>{location.pathname}</span><span>{JSON.stringify(rows.data ?? [])}</span>
      <AddressLink path="/c/n/projects">Open company</AddressLink><AddressLink path="/companies">Picker</AddressLink></>;
  }
  window.history.replaceState(null, "", "/companies");
  render(<AccountClientProvider client={client}><CompanyRouter><AccountSessionBoundary><Read /></AccountSessionBoundary></CompanyRouter></AccountClientProvider>);
  fireEvent.click(screen.getByRole("link", { name: "Open company" }));
  await act(async () => { resolve(["company A"]); });
  expect(await screen.findByText('["company A"]')).toBeVisible();
  fireEvent.click(screen.getByRole("link", { name: "Picker" }));
  expect(await screen.findByText("/companies")).toBeVisible();
  expect(load).toHaveBeenCalledTimes(1);
  expect(client.getQueryData(["tenants"])).toEqual(["company A"]);
  const sameRouterNavigate = oldNavigate;
  state.version += 1;
  act(() => state.listeners.forEach((listener) => listener()));
  expect(await screen.findByText('["company B"]')).toBeVisible();
  expect(screen.queryByText('["company A"]')).not.toBeInTheDocument();
  act(() => { sameRouterNavigate!("/projects"); });
  expect(await screen.findByText("/projects")).toBeVisible();
  expect(window.location.pathname).toBe("/projects");
});
