import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi } from "../api/TaskaApi";
import { taskaAdminNavigation } from "../lib/taskaAdmin";
import { companiesHarness } from "../test/companiesHarness";
import { App } from "./App";

/**
 * The console's old address in the product (TAS-526, DESIGN.md §5.8): `/admin`
 * and everything under it is replaced by the same place in Taska Admin, query
 * kept — in today's build and in the companies build, signed in or not, with
 * no request made first. The page load itself is the browser's; here the one
 * way out (`taskaAdminNavigation.replace`) is observed instead.
 */

const { fakeApi, calls, reset } = vi.hoisted(() => {
  const calls: string[] = [];
  const session = { signedIn: true };
  // Every method the app asks for is recorded, so «nothing is asked before
  // forwarding» is a statement about calls rather than about what is drawn.
  // The listeners are subscriptions, not requests, and answer at once.
  const api = new Proxy(
    {},
    {
      get(_target, property) {
        if (typeof property !== "string" || property === "then") return undefined;
        if (property === "hasSession") return () => session.signedIn;
        if (property === "accountContextVersion") return () => 0;
        if (property.startsWith("on")) return () => () => {};
        return () => {
          calls.push(property);
          return new Promise(() => {});
        };
      },
    },
  );
  return {
    fakeApi: api as unknown as TaskaApi,
    calls,
    reset: (signedIn: boolean) => {
      calls.length = 0;
      session.signedIn = signedIn;
    },
  };
});

vi.mock("../api/client", () => ({ taskaApi: fakeApi }));

let replaced: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  reset(true);
  window.localStorage.clear();
  // The address as Pages builds it: the console beside the product, on its origin.
  vi.stubEnv("VITE_BASE_PATH", "/");
  vi.stubEnv("VITE_ADMIN_BASE_PATH", "");
  vi.stubEnv("VITE_TASKA_ADMIN_ORIGIN", "");
  replaced = vi.spyOn(taskaAdminNavigation, "replace").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function renderToday(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return render(<App />, { wrapper });
}

describe("the console's old address (today's build)", () => {
  it("replaces the page with the same table in Ladzu Admin, its query kept", async () => {
    renderToday("/admin/data/auth/users?filter=email%3Acontains%3Aanna&page=2");

    await waitFor(() => expect(replaced).toHaveBeenCalled());
    expect(replaced).toHaveBeenLastCalledWith("/admin/#/data/auth/users?filter=email%3Acontains%3Aanna&page=2");
  });

  it("sends the old area's own address to Ladzu Admin's root, with or without its slash", async () => {
    const { unmount } = renderToday("/admin");
    await waitFor(() => expect(replaced).toHaveBeenLastCalledWith("/admin/#/"));
    unmount();

    renderToday("/admin/");
    await waitFor(() => expect(replaced).toHaveBeenLastCalledWith("/admin/#/"));
  });

  it("draws only a hidden status while the page is replaced, and asks nothing first", async () => {
    renderToday("/admin/users");
    await waitFor(() => expect(replaced).toHaveBeenCalledWith("/admin/#/users"));

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Opening Ladzu Admin");
    expect(status).toHaveClass("visually-hidden");
    // The plane and nothing on it: no bar, no heading, no link, no button.
    expect(screen.queryByRole("banner")).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(calls).toEqual([]);
  });

  it("forwards a signed-out visitor too, rather than asking them to sign in to the product", async () => {
    reset(false);
    renderToday("/admin/audit?filter=action%3Aequals%3AUSER_BLOCKED");

    await waitFor(() => expect(replaced).toHaveBeenCalledWith("/admin/#/audit?filter=action%3Aequals%3AUSER_BLOCKED"));
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(calls).toEqual([]);
  });

  it("leaves a path that only starts with the same letters to the not-found screen", async () => {
    renderToday("/administration");

    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeVisible();
    expect(replaced).not.toHaveBeenCalled();
  });
});

describe("the console's old address (the companies build)", () => {
  it("outside every company: forwards, its query kept, with nothing asked first", async () => {
    const harness = companiesHarness({ companyId: null, path: "/admin/events/outbox/auth?filter=status%3Aequals%3AFAILED" });
    render(<App />, { wrapper: harness.wrapper });

    await waitFor(() => expect(replaced).toHaveBeenCalledWith("/admin/#/events/outbox/auth?filter=status%3Aequals%3AFAILED"));
    expect(screen.getByRole("status")).toHaveTextContent("Opening Ladzu Admin");
    expect(calls).toEqual([]);
  });

  it("under a company's prefix: leaves the company first, as every route outside the companies does", async () => {
    const harness = companiesHarness({ companyId: "n", path: "/admin/users?page=2" });
    render(<App />, { wrapper: harness.wrapper });

    // `LeaveCompanyPrefix` moves the entry out of `/c/n`; the router outside
    // then forwards it (the case above).
    await waitFor(() => expect(harness.go).toHaveBeenCalledWith("/admin/users?page=2", { replace: true, state: null }));
    expect(replaced).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });
});
