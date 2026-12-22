import { act, render, screen, waitFor } from "@testing-library/react";
import { useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi } from "../api/TaskaApi";
import { companiesHarness } from "../test/companiesHarness";
import { App } from "./App";

/*
 * UI-01, deep links in the companies build: a session that dies inside a
 * company sends the reader to the sign-in with «expired» and the address it
 * died on — company prefix and all — and a company address opened with no
 * session asks for the sign-in with that same address. The router leaves the
 * prefix for `/login` through `LeaveCompanyPrefix`, which is the address
 * bar's `go` here (`companiesHarness`); that the sign-in then lands on the
 * remembered address is `e2e/companies.spec.ts`' «an address remembered by the
 * sign-in names its company, and the reader lands there». The session layer's
 * own half — one expiry over the companies mock once the server ends the
 * session — is `src/api/mock/MockTenantServer.sessionExpiry.test.ts`.
 */

const { fakeApi, session } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { signedIn: true };
  const workspace = { tenantId: "n", tenantName: "Northwind", tenantSessionId: "s-n" };
  const known: Record<string, unknown> = {
    hasSession: () => state.signedIn,
    onSessionExpired: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onAccountChanged: () => () => {},
    enterCompany: async () => workspace,
    settleWorkspace: async () => workspace,
    lastCompanyHint: () => null,
    currentWorkspace: () => workspace,
    onWorkspaceChange: () => () => {},
    accountContextVersion: () => 0,
    onWorkspaceClosed: () => () => {},
    onWorkspaceLeft: () => () => {},
    onWorkspacePending: () => () => {},
    onWorkspaceRestricted: () => () => {},
    listTenants: async () => ({
      items: [{ id: "n", name: "Northwind", ownerId: "priya", lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "1" }],
      nextCursor: null,
    }),
    getCurrentUser: async () => ({
      id: "anna",
      email: "anna@example.com",
      displayName: "Anna Ivanova",
      status: "ACTIVE",
      globalRole: "USER",
      avatarUrl: null,
      avatarUnavailable: false,
    }),
    getMeta: async () => ({ issueTypes: null, priorities: null, linkTypes: null, notificationTypes: null, userStatuses: null }),
    listNotifications: async () => ({ items: [], pageSize: 20, offset: 0, unreadCount: 0 }),
  };
  // Every other read waits forever: the pages stay loading, which is all this file needs of them.
  const api = new Proxy(known, {
    get: (target, key) => {
      if (typeof key !== "string" || key in target) return target[key as string];
      if (key === "then") return undefined;
      return () => new Promise(() => {});
    },
  });
  return {
    fakeApi: api as unknown as TaskaApi,
    session: {
      signIn: () => {
        state.signedIn = true;
      },
      signOut: () => {
        state.signedIn = false;
      },
      // As a real implementation does it: the credentials go before the listeners hear.
      expire: () => {
        state.signedIn = false;
        for (const listener of [...listeners]) listener();
      },
    },
  };
});

vi.mock("../api/client", () => ({ taskaApi: fakeApi }));

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}</p>;
}

const BOARD = "/projects/64d70a2b-72b0-4866-bdbf-4f71a416f9e4/board";

function renderInNorthwind(path: string) {
  const harness = companiesHarness({ companyId: "n", path });
  render(
    <>
      <App />
      <Where />
    </>,
    { wrapper: harness.wrapper },
  );
  return harness;
}

afterEach(() => {
  session.signIn();
  window.localStorage.clear();
});

describe("deep links in the companies build (UI-01)", () => {
  it("a session that dies inside a company goes to the sign-in marked expired, with the address it died on, company and all", async () => {
    const { go, client } = renderInNorthwind(BOARD);
    await waitFor(() => expect(client.getQueryCache().getAll().length).toBeGreaterThan(0));
    const cleared = vi.spyOn(client, "clear");

    act(() => {
      session.expire();
    });

    await waitFor(() => expect(go).toHaveBeenCalledWith("/login", { replace: true, state: { from: `/c/n${BOARD}`, expired: true } }));
    // What the dead session read goes with it (the harness's `go` does not leave the prefix, so the page is still drawn).
    expect(cleared).toHaveBeenCalled();
  });

  it("a company address opened with no session asks for the sign-in with that address, and says nothing about an expiry", async () => {
    session.signOut();
    const { go } = renderInNorthwind(BOARD);

    await waitFor(() => expect(go).toHaveBeenCalledWith("/login", { replace: true, state: { from: `/c/n${BOARD}` } }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/login$/);
  });
});
