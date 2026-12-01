import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi } from "../api/TaskaApi";
import { heldCompanyInvite, resetCompanyInvite } from "../lib/companyInviteLink";
import { AccountClientContext, CompanyAddressContext, type CompanyAddress } from "../lib/companyAddress";
import { forgetInviteToken, heldInviteToken } from "../lib/inviteLink";
import { App } from "./App";

/*
 * `/join` in the router (TAS-503, DESIGN.md §4.44, §5.1): the companies build
 * routes it and takes a routed `?token=` on it for the company invitation;
 * today's build has no such route, and a `?token=` on `/join` is still the
 * platform invitation's, exactly as before.
 */

const { fakeApi, calls } = vi.hoisted(() => {
  const calls = { previews: 0 };
  const api = {
    hasSession: () => false,
    onSessionExpired: () => () => {},
    // TAS-527: App listens for the account's own changes.
    onAccountChanged: () => () => {},
    getAuthMethods: async () => ({ signupEnabled: false, providers: [] }),
    previewInvitation: () => new Promise(() => {}),
    previewTenantInvitation: () => {
      calls.previews += 1;
      return new Promise(() => {});
    },
    onWorkspaceChange: () => () => {},
    currentWorkspace: () => null,
  };
  return { fakeApi: api as unknown as TaskaApi, calls };
});

vi.mock("../api/client", () => ({ taskaApi: fakeApi }));

const TOKEN = "mock-join-kai-00000000000000000000000000000";

function Where() {
  const location = useLocation();
  return <span data-testid="where">{`${location.pathname}${location.search}`}</span>;
}

function renderAt(path: string, companies?: { companyId: string | null; go?: CompanyAddress["go"] }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const routed = (
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Where />
    </MemoryRouter>
  );
  const withCompanies = (children: ReactNode) =>
    companies ? (
      <CompanyAddressContext.Provider value={{ companyId: companies.companyId, go: companies.go ?? vi.fn(), href: (to) => to }}>
        <AccountClientContext.Provider value={client}>{children}</AccountClientContext.Provider>
      </CompanyAddressContext.Provider>
    ) : (
      children
    );
  return render(<QueryClientProvider client={client}>{withCompanies(routed)}</QueryClientProvider>);
}

beforeEach(() => {
  resetCompanyInvite();
  forgetInviteToken();
  calls.previews = 0;
});
afterEach(() => {
  resetCompanyInvite();
  forgetInviteToken();
});

describe("today's build", () => {
  it("has no /join: it is the not-found answer, and asks nothing", async () => {
    renderAt("/join");
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(calls.previews).toBe(0);
  });

  it("takes a ?token= on /join — with its trailing slash too — as the platform invitation's, as it always has", async () => {
    for (const path of ["/join", "/join/"]) {
      resetCompanyInvite();
      forgetInviteToken();
      const { unmount } = renderAt(`${path}?token=${TOKEN}`);
      await waitFor(() => expect(screen.getByTestId("where"), path).toHaveTextContent(/^\/invite$/));
      expect(heldInviteToken(), path).toBe(TOKEN);
      expect(heldCompanyInvite().token, path).toBeNull();
      expect(calls.previews, path).toBe(0);
      unmount();
    }
  });
});

describe("the companies build", () => {
  it("routes /join under neither guard, and takes a routed ?token= on it for the company invitation", async () => {
    renderAt(`/join?token=${TOKEN}`, { companyId: null });
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/join$/));
    expect(heldCompanyInvite().token).toBe(TOKEN);
    expect(heldInviteToken()).toBeNull();
    await waitFor(() => expect(calls.previews).toBe(1));
  });

  it("takes a routed ?token= on /join/ — the trailing slash the router matches to the same page — for the company invitation too", async () => {
    renderAt(`/join/?token=${TOKEN}`, { companyId: null });
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/join$/));
    expect(heldCompanyInvite().token).toBe(TOKEN);
    expect(heldInviteToken()).toBeNull();
    await waitFor(() => expect(calls.previews).toBe(1));
  });

  it("keeps a ?token= anywhere else the platform's", async () => {
    renderAt(`/invite?token=${TOKEN}`, { companyId: null });
    await waitFor(() => expect(heldInviteToken()).toBe(TOKEN));
    expect(heldCompanyInvite().token).toBeNull();
  });

  it("inside a company, /join leaves the prefix with its query, and the router outside takes the token", async () => {
    const go = vi.fn<CompanyAddress["go"]>();
    renderAt(`/join?token=${TOKEN}`, { companyId: "n", go });
    await waitFor(() => expect(go).toHaveBeenCalledWith(`/join?token=${TOKEN}`, { replace: true, state: null }));
    expect(heldCompanyInvite().token).toBeNull();
    expect(heldInviteToken()).toBeNull();
  });
});
