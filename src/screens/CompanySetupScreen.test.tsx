import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi } from "../api/TaskaApi";
import type { Tenant } from "../api/tenants";
import { TENANT_CREATION_KEY } from "../api/tenantCreation";
import { TENANTS_QUERY_KEY } from "../lib/companies";
import { checkoutAttemptKey } from "../api/checkoutAttempt";
import { POLL_LIMIT_MS } from "./companySetupText";
import { companiesHarness } from "../test/companiesHarness";
import { CompanySetupScreen } from "./CompanySetupScreen";

/*
 * DESIGN.md §4.37 «Компания до открытия» (TAS-501) against a fake API: the
 * words of each state, the owner's Cancel creation behind its question, the
 * provisioning read that hands the address to the shell, and the closed
 * creation's new attempt.
 */

const ID = "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

const { fakeApi, state } = vi.hoisted(() => {
  const state = {
    tenant: null as unknown,
    operation: null as unknown,
    reads: [] as string[],
    cancel: null as null | (() => Promise<unknown>),
    cancels: [] as unknown[][],
    me: "tom",
    workspace: { tenantId: "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f", tenantSessionId: "ts-setup" } as { tenantId: string; tenantSessionId: string } | null,
    invoices: [] as unknown[],
    checkout: null as null | (() => Promise<unknown>),
    listHangs: false,
  };
  const api = {
    getCurrentUser: async () => ({ id: state.me, email: `${state.me}@example.com`, displayName: state.me, status: "ACTIVE" }),
    listTenants: async () => {
      state.reads.push("list");
      return { items: state.tenant ? [state.tenant] : [], nextCursor: null };
    },
    getTenant: async () => {
      state.reads.push("tenant");
      return state.tenant;
    },
    getTenantOperation: async () => {
      state.reads.push("operation");
      return state.operation;
    },
    cancelTenantCreation: (...args: unknown[]) => {
      state.cancels.push(args);
      return state.cancel ? state.cancel() : new Promise(() => {});
    },
    listBillingPlans: async () => ({ items: [], nextCursor: null }),
    // TAS-513: the owner's payment slot.
    listInvoices: () => {
      state.reads.push("invoices");
      return state.listHangs ? new Promise(() => {}) : Promise.resolve({ items: state.invoices, nextCursor: null });
    },
    getInvoice: async (_tenantId: string, invoiceId: string) => {
      state.reads.push("invoice");
      return (state.invoices as Array<{ id: string }>).find((invoice) => invoice.id === invoiceId);
    },
    createCheckout: () => (state.checkout ? state.checkout() : new Promise(() => {})),
    getCheckout: async () => {
      state.reads.push("checkout");
      return { id: "co", invoiceId: "inv-1", state: "PENDING", expiresAt: null, redirect: null };
    },
    currentWorkspace: () => state.workspace,
    accountContextVersion: () => 0,
    onWorkspaceChange: () => () => {},
  };
  return { fakeApi: api as unknown as TaskaApi, state };
});

vi.mock("../api/client", () => ({ taskaApi: fakeApi }));

const tenant = (overrides: Partial<Tenant> = {}): Tenant => ({
  id: ID,
  name: "Stark Industries",
  ownerId: "tom",
  lifecycle: "AWAITING_PAYMENT",
  restrictions: ["PENDING_FIRST_PAYMENT"],
  createdAt: "2026-10-15T09:00:00Z",
  creationDeadline: "2099-12-04T14:32:00Z",
  version: "3",
  creationOperationId: null,
  ...overrides,
});

const refusal = (status: number, code: string) =>
  Object.assign(new Error("server words"), { status, code, requestId: `rid-${code}`, details: null, reasons: [] });

const INITIAL = {
  id: "inv-1",
  tenantId: ID,
  number: "TSK-2026-01006",
  purpose: "INITIAL",
  state: "OPEN",
  planVersionId: "p",
  total: { amountMinor: "2000", currency: "EUR", exponent: 2 },
  allocated: { amountMinor: "0", currency: "EUR", exponent: 2 },
  remaining: { amountMinor: "2000", currency: "EUR", exponent: 2 },
  matchedUnallocated: null,
  issuedAt: "2026-10-15T09:00:00Z",
  dueAt: "2099-12-04T14:32:00Z",
  paymentMethod: "PSP",
  version: "1",
  replacesInvoiceId: null,
};

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  state.invoices = [INITIAL];
  state.checkout = null;
  state.listHangs = false;
  state.tenant = tenant();
  state.operation = null;
  state.reads = [];
  state.cancel = null;
  state.cancels = [];
  state.me = "tom";
  state.workspace = { tenantId: ID, tenantSessionId: "ts-setup" };
});

function renderCard(
  options: { row?: Tenant | null; session?: "open" | "entering" | "none"; routeState?: unknown; mayOpen?: boolean } = {},
) {
  const harness = companiesHarness({ companyId: ID, path: "/projects", state: options.routeState });
  const onOpened = vi.fn();
  const view = render(
    <CompanySetupScreen
      companyId={ID}
      mayOpen={options.mayOpen}
      onOpened={onOpened}
      pending={null}
      row={options.row === undefined ? tenant() : options.row}
      session={options.session ?? "open"}
      theme="light"
      toggleTheme={() => {}}
    />,
    { wrapper: harness.wrapper },
  );
  return { ...harness, onOpened, unmount: view.unmount };
}

const RECORD = { v: 1, userId: "tom", key: "k", name: "Acme", planVersionId: "p", sentAt: "x", tenantId: ID, operationId: "op-1" };

describe("awaiting the first payment", () => {
  it("reads the company on arrival, dates the deadline as sent, and opens nothing", async () => {
    renderCard();
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Stark IndustriesAwaiting first payment");
    // The first screen of a tab takes no focus.
    expect(heading).not.toHaveFocus();
    await waitFor(() => expect(state.reads).toContain("tenant"));
    const time = document.querySelector("time");
    expect(time).toHaveAttribute("datetime", "2099-12-04T14:32:00Z");
    expect(time?.parentElement?.textContent).toMatch(/^Its projects and invitations open once the first payment is confirmed\. If it isn’t paid by Dec 4, 2099, \d\d:32, it closes automatically\.$/);
    // TAS-513 (B2b): the owner's slot — the invoice the server issued, and Pay, the card's one accent.
    expect(await screen.findByRole("button", { name: "Pay €20.00" })).toHaveClass("primary-button");
    expect(screen.getByText("Invoice TSK-2026-01006 · €20.00")).toBeInTheDocument();
    expect(screen.queryByText("This version of Ladzu can’t take payments yet.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New project" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All companies" })).toHaveAttribute("href", "/companies");
  });

  it("TAS-513: before Ladzu issues the first invoice, the owner is told so — and nobody else is asked for one", async () => {
    state.invoices = [];
    const first = renderCard();
    expect(await screen.findByText("There’s no invoice to pay yet. It appears here once Ladzu issues it.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Pay/ })).not.toBeInTheDocument();
    first.unmount();
    state.reads = [];
    state.me = "sofia";
    renderCard();
    await waitFor(() => expect(state.reads).toContain("tenant"));
    expect(state.reads).not.toContain("invoices");
    expect(screen.queryByText(/invoice/i)).not.toBeInTheDocument();
  });

  it("TAS-513 (N1): the first invoice read PAID while the company still awaits payment — «Confirming», and the company is read again until it opens", async () => {
    state.invoices = [{ ...INITIAL, state: "PAID", allocated: INITIAL.total, remaining: { ...INITIAL.total, amountMinor: "0" } }];
    renderCard();
    await waitFor(() => expect(document.querySelector(".company-payment-state")).toHaveTextContent("Confirming the payment."));
    expect(screen.queryByRole("button", { name: /^Pay/ })).not.toBeInTheDocument();
    // On arrival, on the slot's word, then at the cadence (1 s, 2 s…).
    await waitFor(() => expect(state.reads.filter((read) => read === "tenant").length).toBeGreaterThanOrEqual(4), { timeout: 6000 });
  }, 10_000);

  it("TAS-513 (L3): five minutes after the paid invoice the card stops reading the company and offers «Check again», which reads it again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      state.invoices = [{ ...INITIAL, state: "PAID", allocated: INITIAL.total, remaining: { ...INITIAL.total, amountMinor: "0" } }];
      renderCard();
      await waitFor(() => expect(document.querySelector(".company-payment-state")).toHaveTextContent("Confirming the payment."));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(POLL_LIMIT_MS + 1000);
      });
      await waitFor(() =>
        expect(document.querySelector(".company-payment-state")).toHaveTextContent(
          "Confirming the payment. Ladzu hasn’t heard back yet. Check again in a few minutes. Don’t pay again.",
        ),
      );
      const stopped = state.reads.filter((read) => read === "tenant").length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(state.reads.filter((read) => read === "tenant").length).toBe(stopped);
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500);
      });
      expect(state.reads.filter((read) => read === "tenant").length).toBeGreaterThanOrEqual(stopped + 2);
      expect(screen.queryByRole("button", { name: "Check again" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  }, 20_000);

  it("TAS-513 (F4): without a payment out the invoice is the list's row — no getInvoice; with one, its record starts the watch before the list answers", async () => {
    const first = renderCard();
    await screen.findByRole("button", { name: "Pay €20.00" });
    expect(state.reads).not.toContain("invoice");
    first.unmount();
    state.reads = [];
    state.listHangs = true;
    window.localStorage.setItem(
      checkoutAttemptKey("tom", ID, "inv-1"),
      JSON.stringify({ v: 1, userId: "tom", tenantId: ID, invoiceId: "inv-1", key: "k", returnTarget: "CREATION", startedAt: "2026-11-11T09:00:00Z", checkoutId: "co" }),
    );
    renderCard();
    await waitFor(() => expect(state.reads).toEqual(expect.arrayContaining(["invoice", "checkout"])));
    await waitFor(() => expect(document.querySelector(".company-payment-state")).toHaveTextContent("Confirming the payment."));
  });

  it("TAS-513 (F7): the slot waits for the company's own answer — a list row naming the reader is not enough", async () => {
    state.tenant = tenant({ ownerId: "sofia" });
    renderCard({ row: tenant({ ownerId: "tom" }) });
    await waitFor(() => expect(state.reads).toContain("tenant"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(state.reads).not.toContain("invoices");
    expect(screen.queryByRole("button", { name: /^Pay/ })).not.toBeInTheDocument();
  });

  it("TAS-513: a payment the server will not take says so under Pay, with the reservation's end, and keeps focus on Pay", async () => {
    state.checkout = () =>
      Promise.reject(Object.assign(new Error("not configured"), { status: 503, code: "POLICY_NOT_CONFIGURED", requestId: "rid-p", details: null, reasons: [] }));
    renderCard();
    const pay = await screen.findByRole("button", { name: "Pay €20.00" });
    pay.focus();
    fireEvent.click(pay);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(
      /^Online payment isn’t available for this company yet, so the payment page wasn’t opened and nothing was charged\. The company stays reserved until Dec 4, 2099, \d\d:32\.$/,
    );
    expect(screen.getByRole("button", { name: "Pay €20.00" })).toHaveFocus();
  });

  it("the owner cancels behind §4.22's strip — «Keep it» first, Esc closes it — and the card follows the answer", async () => {
    state.cancel = () => Promise.resolve(tenant({ lifecycle: "OWNER_CANCELLED", version: "4" }));
    const { client } = renderCard({ routeState: { continuedShell: true } });
    const heading = screen.getByRole("heading", { level: 1 });
    // Arrived from inside the app: the heading takes focus.
    expect(heading).toHaveFocus();
    const trigger = await screen.findByRole("button", { name: "Cancel creation" });
    expect(screen.getByText("Cancelling closes this company before it opens.")).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("This company will be cancelled and can’t be reopened.")).toBeInTheDocument();
    const keep = screen.getByRole("button", { name: "Keep it" });
    expect(keep).toHaveFocus();
    fireEvent.keyDown(keep, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Keep it" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);
    const strip = document.querySelector(".company-cancel-confirm") as HTMLElement;
    fireEvent.click(within(strip).getByRole("button", { name: "Cancel creation" }));
    await waitFor(() => expect(heading).toHaveTextContent("Stark IndustriesCancelled"));
    expect(state.cancels).toHaveLength(1);
    const [id, version, key] = state.cancels[0] as string[];
    expect([id, version]).toEqual([ID, "3"]);
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(heading).toHaveFocus();
    expect(screen.getByText("It was cancelled before its first payment, so it never opened.")).toBeInTheDocument();
    expect(client.getQueryData<Tenant[]>(TENANTS_QUERY_KEY)?.[0]).toMatchObject({ lifecycle: "OWNER_CANCELLED" });
    // The new attempt starts from here, and comes back here on Cancel.
    expect(screen.getByRole("link", { name: "Create a company" })).toHaveAttribute("href", "/companies/new");
  });

  it("a refused cancel closes the strip onto its trigger, says why, and reads the company again", async () => {
    state.cancel = () => Promise.reject(refusal(412, "VERSION_CONFLICT"));
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel creation" }));
    const reads = state.reads.length;
    fireEvent.click(within(document.querySelector(".company-cancel-confirm") as HTMLElement).getByRole("button", { name: "Cancel creation" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This company changed while you were deciding, so it was not cancelled. Check it and try again.",
    );
    expect(screen.getByText("rid-VERSION_CONFLICT")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Keep it" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel creation" })).toHaveFocus();
    await waitFor(() => expect(state.reads.length).toBeGreaterThan(reads));
  });

  it("offers Cancel creation only with the company's session — without it the request would be refused (release-reviewer N1)", async () => {
    renderCard({ session: "none" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Stark IndustriesAwaiting first payment");
    await waitFor(() => expect(state.reads).toContain("list"));
    expect(screen.queryByRole("button", { name: "Cancel creation" })).not.toBeInTheDocument();
    expect(state.reads).not.toContain("tenant");
  });

  it("an unknown cancel outcome keeps the request: the next press repeats its key and version; a definitive one ends it", async () => {
    let answers = [() => Promise.reject(new TypeError("Failed to fetch")), () => Promise.reject(refusal(409, "PAYMENT_PENDING"))];
    state.cancel = () => (answers.shift() ?? (() => new Promise(() => {})))();
    renderCard();
    const press = async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Cancel creation" }));
      fireEvent.click(within(document.querySelector(".company-cancel-confirm") as HTMLElement).getByRole("button", { name: "Cancel creation" }));
    };
    await press();
    expect(await screen.findByRole("alert")).toHaveTextContent("This company was not cancelled.");
    // Meanwhile the company moved on a version; the repeat is the request first sent.
    state.tenant = tenant({ version: "4" });
    await waitFor(() => expect(state.reads.filter((read) => read === "tenant").length).toBeGreaterThan(1));
    await press();
    expect(await screen.findByRole("alert")).toHaveTextContent("This company can’t be cancelled while a payment is being processed.");
    await press();
    await waitFor(() => expect(state.cancels).toHaveLength(3));
    const [first, second, third] = state.cancels as string[][];
    expect(second).toEqual(first);
    expect(first[1]).toBe("3");
    expect(third[2]).not.toBe(first[2]);
    expect(third[1]).toBe("4");
    answers = [];
  });

  it("is the owner's alone: a member sees no Cancel creation", async () => {
    state.me = "sofia";
    renderCard();
    await waitFor(() => expect(state.reads).toContain("tenant"));
    expect(screen.queryByRole("button", { name: "Cancel creation" })).not.toBeInTheDocument();
  });
});

describe("being set up", () => {
  it("polls the creation's operation from 1 s on, reads the company at its end, and hands the address to the shell", async () => {
    window.sessionStorage.setItem(
      TENANT_CREATION_KEY,
      JSON.stringify({ v: 1, userId: "tom", key: "k", name: "Acme", planVersionId: "p", sentAt: "x", tenantId: ID, operationId: "op-1" }),
    );
    const provisioning = tenant({ name: "Acme", lifecycle: "PROVISIONING", restrictions: [], creationDeadline: null });
    state.tenant = provisioning;
    state.operation = { id: "op-1", type: "TENANT_PROVISION", state: "SUCCEEDED", createdAt: "x", updatedAt: "y", tenantId: ID };
    const { onOpened } = renderCard({ row: provisioning });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("AcmeBeing set up");
    expect(screen.getByRole("status")).toHaveTextContent("Ladzu is setting it up. This page opens it when it’s ready.");
    // Not before the first tick.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(state.reads.filter((read) => read === "operation")).toHaveLength(0);
    state.tenant = tenant({ name: "Acme", lifecycle: "ACTIVE", restrictions: [], creationDeadline: null });
    await waitFor(() => expect(onOpened).toHaveBeenCalled(), { timeout: 3000 });
    expect(state.reads.filter((read) => read === "operation")).toHaveLength(1);
    expect(window.sessionStorage.getItem(TENANT_CREATION_KEY)).toBeNull();
  });

  it("a failed setup says so with the failure code and the operation's id — never a working company", async () => {
    window.sessionStorage.setItem(
      TENANT_CREATION_KEY,
      JSON.stringify({ v: 1, userId: "tom", key: "k", name: "Acme", planVersionId: "p", sentAt: "x", tenantId: ID, operationId: "op-1" }),
    );
    const provisioning = tenant({ name: "Acme", lifecycle: "PROVISIONING", restrictions: [], creationDeadline: null });
    state.tenant = provisioning;
    state.operation = { id: "op-1", type: "TENANT_PROVISION", state: "FAILED", createdAt: "x", updatedAt: "y", failureCode: "DEPENDENCY_UNAVAILABLE" };
    const { onOpened } = renderCard({ row: provisioning });
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("AcmeSetup failed"), { timeout: 3000 });
    expect(screen.getByText("Ladzu couldn’t set up this company.")).toBeInTheDocument();
    expect(screen.getByText("DEPENDENCY_UNAVAILABLE · operation op-1")).toBeInTheDocument();
    expect(onOpened).not.toHaveBeenCalled();
  });

  it("a failed setup is not forgotten: the record stays while it is PROVISIONING, and a reload reads the operation again (release-reviewer N2)", async () => {
    window.sessionStorage.setItem(TENANT_CREATION_KEY, JSON.stringify(RECORD));
    const provisioning = tenant({ name: "Acme", lifecycle: "PROVISIONING", restrictions: [], creationDeadline: null });
    state.tenant = provisioning;
    state.operation = { id: "op-1", type: "TENANT_PROVISION", state: "FAILED", createdAt: "x", updatedAt: "y", failureCode: "DEPENDENCY_UNAVAILABLE" };
    const first = renderCard({ row: provisioning });
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("AcmeSetup failed"), { timeout: 3000 });
    // The company was read again after the end of the operation, and is still PROVISIONING.
    await waitFor(() => expect(state.reads.filter((read) => read === "tenant").length).toBeGreaterThan(1));
    expect(JSON.parse(window.sessionStorage.getItem(TENANT_CREATION_KEY) as string)).toMatchObject({ operationId: "op-1" });
    first.unmount();
    // A reload: the operation is read again, and the card says what it said.
    state.reads = [];
    renderCard({ row: provisioning });
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("AcmeSetup failed"), { timeout: 3000 });
    expect(state.reads).toContain("operation");
  });
});

describe("after a hand-over that bounced", () => {
  it("never prints a raw state such as «ACTIVE» on the card (release-reviewer)", async () => {
    state.tenant = tenant({ lifecycle: "ACTIVE", restrictions: [], creationDeadline: null });
    const { onOpened } = renderCard({ mayOpen: false });
    await waitFor(() => expect(state.reads).toContain("tenant"));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Stark Industries$/));
    expect(onOpened).not.toHaveBeenCalled();
  });
});

describe("a closed creation", () => {
  it("without a session the list is read again on arrival; the text never denies reopening; a new attempt starts empty", async () => {
    const closed = tenant({ lifecycle: "AUTO_CLOSED", creationDeadline: "2026-06-05T09:00:00Z" });
    state.tenant = closed;
    const { go } = renderCard({ row: closed, session: "none" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Stark IndustriesClosed");
    expect(document.querySelector("time")).toHaveAttribute("datetime", "2026-06-05T09:00:00Z");
    expect(document.querySelector("time")?.parentElement?.textContent).toMatch(
      /^Its first payment wasn’t confirmed by Jun \d, (2026, )?\d\d:\d\d, so it closed without opening\. If it was paid in time, it reopens once Ladzu confirms the payment\.$/,
    );
    expect(screen.queryByText(/can no longer/)).not.toBeInTheDocument();
    await waitFor(() => expect(state.reads).toContain("list"));
    expect(state.reads).not.toContain("tenant");
    // A return to the tab fires visibilitychange and focus: one read of the list, not two.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    const before = state.reads.filter((read) => read === "list").length;
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(state.reads.filter((read) => read === "list").length).toBe(before + 1);
    const create = screen.getByRole("link", { name: "Create a company" });
    expect(create).toHaveClass("primary-button");
    fireEvent.click(create);
    expect(go).toHaveBeenCalledWith("/companies/new", { state: { from: `/c/${ID}/projects`, continuedShell: true } });
  });
});


it("without a current workspace the native setup card sends no payment reads or actions", async () => {
  state.workspace = null;
  window.localStorage.setItem(checkoutAttemptKey("tom", ID, "inv-1"), JSON.stringify({ v: 1, userId: "tom", tenantId: ID, invoiceId: "inv-1", key: "k", returnTarget: "CREATION", startedAt: "2026-11-11T09:00:00Z", checkoutId: "co" }));
  renderCard({ session: "none" });
  await waitFor(() => expect(state.reads).toContain("list"));
  for (const read of ["invoices", "invoice", "checkout"]) expect(state.reads).not.toContain(read);
  expect(screen.queryByRole("button", { name: /^(Pay|Return to payment)/ })).not.toBeInTheDocument();
});
