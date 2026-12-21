import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi } from "../api/TaskaApi";
import { FINANCE_IDS as ids, MockAdminFinance } from "../api/mock/MockAdminFinance";
import type { FinanceCommand, FinanceQuery } from "../api/adminFinance";
import { AdminFinanceSection } from "./AdminFinanceSection";
import { AdminHostContext } from "./adminHost";
const actor = "51700000-0000-4000-8000-000000000088";
let who: string;
let listeners: Set<() => void>;
let finance: MockAdminFinance;
let api: TaskaApi;
let execute: ReturnType<typeof vi.fn>;
let invoice: ReturnType<typeof vi.fn>;
function setup(at = "/finance?company=" + ids.company) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[at]}>
      <AdminHostContext.Provider value={{ api }}>
        <AdminFinanceSection />
      </AdminHostContext.Provider>
    </MemoryRouter>
  </QueryClientProvider>);
  return client;
}
const open = async (name: string) => fireEvent.click(await screen.findByRole("button", { name: new RegExp(name) }));
const field = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
async function verify() { fireEvent.click(screen.getByRole("button", { name: "Verify invoice" })); await screen.findByRole("heading", { name: /Verified invoice/ }); }
async function reviewAndConfirm(action = "Reconcile receipt") {
  await open(action);
  field("Verified evidence reference", "mock/evidence");
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "I verified the facts and explicitly confirm this action." }));
  return within(screen.getByRole("dialog")).getByRole("button", { name: action });
}
beforeEach(() => {
  who = actor;
  listeners = new Set();
  finance = new MockAdminFinance(() => [{ id: ids.company, name: "Northwind", lifecycle: "ACTIVE", restrictions: [] }], () => ({ id: who, globalRole: "GLOBAL_ADMIN" }));
  execute = vi.fn(async (c: FinanceCommand) => finance.execute(c));
  invoice = vi.fn(async (tenantId: string, invoiceId: string) => finance.invoice(tenantId, invoiceId));
  api = { currentAccountId: () => who, onWorkspaceChange: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); }, listAdminFinance: vi.fn(async (q: FinanceQuery) => finance.list(q)), getAdminFinanceInvoice: invoice, executeAdminFinance: execute } as unknown as TaskaApi;
});
describe("Finance UI", () => {
  it("loads one active queue, verifies linkage and claims only the server outcome", async () => {
    setup();
    await open("Partial 12 of 20");
    expect(screen.getByRole("button", { name: "Reconcile receipt" })).toBeDisabled();
    await verify();
    const action = await reviewAndConfirm();
    fireEvent.click(action);
    expect(await screen.findByText(/Partial payment recorded/)).toBeVisible();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(invoice).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("region", { name: "Financial action result" })).toHaveTextContent("Confirmed");
    const checked = screen.getByRole("heading", { name: /Verified invoice/ }).parentElement!;
    expect(checked).toHaveTextContent("Partially paid");
    expect(checked).toHaveTextContent("€12");
    expect(checked).toHaveTextContent("€8");
    expect(api.listAdminFinance).toHaveBeenCalledWith(expect.objectContaining({ collection: "receipts", limit: 20 }));
    expect(api.listAdminFinance).not.toHaveBeenCalledWith(expect.objectContaining({ collection: "refunds" }));
  });
  it("unknown response retains the original command and blocks every new action", async () => {
    execute.mockImplementationOnce(async (c) => { finance.execute(c); throw new TypeError("lost"); });
    setup();
    await open("Partial 12 of 20");
    await verify();
    fireEvent.click(await reviewAndConfirm());
    await screen.findByRole("button", { name: "Retry same request" });
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Record receipt" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Resume original request" }));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
    await screen.findByText(/Partial payment recorded/);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0][0]).toEqual(execute.mock.calls[1][0]);
  });
  it("a definite denial hides Resume and the dialog and retains the request ID", async () => {
    execute.mockRejectedValueOnce(Object.assign(new Error("denied"), { status: 403, code: "ASSIGNEE_REQUIRED", requestId: "finance-rid" }));
    setup();
    await open("Partial 12 of 20");
    await verify();
    fireEvent.click(await reviewAndConfirm());
    await screen.findByText("ASSIGNEE_REQUIRED");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resume original request" })).not.toBeInTheDocument();
    expect(screen.getByText("finance-rid")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Financial record" })).not.toBeInTheDocument();
  });
  it("does not bind a payment to another verified invoice or restore a stale invoice read", async () => {
    finance.execute({ action: "reconcile", actorId: actor, key: crypto.randomUUID(), id: ids.excess, body: { confirmed: true, evidenceReference: "mock/evidence" } });
    setup();
    await open("First payment 25 of 20");
    const actual = finance.payments.find(p => p.id === ids.excess)!.invoiceId!;
    await verify();
    expect(screen.getByRole("button", { name: "Request excess return" })).toBeEnabled();
    field("Invoice UUID", ids.invoice);
    await verify();
    expect(screen.queryByRole("button", { name: "Request excess return" })).not.toBeInTheDocument();
    let release!: (v: unknown) => void;
    invoice.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    field("Invoice UUID", actual);
    fireEvent.click(screen.getByRole("button", { name: "Verify invoice" }));
    field("Invoice UUID", ids.invoice);
    await act(async () => release(finance.invoice(ids.company, actual)));
    expect(screen.queryByRole("heading", { name: /Verified invoice/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request excess return" })).not.toBeInTheDocument();
  });
  it("excess confirmation names only the unallocated amount; new receipt ignores the old row", async () => {
    finance.execute({ action: "reconcile", actorId: actor, key: crypto.randomUUID(), id: ids.excess, body: { confirmed: true, evidenceReference: "mock/evidence" } });
    setup();
    await open("First payment 25 of 20");
    await verify();
    await open("Request excess return");
    fireEvent.click(screen.getByRole("button", { name: "Review action" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("€5");
    expect(dialog).not.toHaveTextContent("€25");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await open("Record receipt");
    field("Bank reference", "new/bank");
    field("Amount in EUR minor units", "700");
    field("Provider account ID", "bank/provider");
    field("Verified payer reference", "payer");
    field("Verified evidence reference", "mock/evidence");
    field("Verified exact time (ISO with timezone)", new Date().toISOString());
    fireEvent.click(screen.getByRole("button", { name: "Review action" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("700 EUR minor units");
    expect(screen.getByRole("dialog")).not.toHaveTextContent(ids.excess);
  });
  it("account change immediately removes the old record and ignores its late answer", async () => {
    let release!: (v: unknown) => void;
    execute.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    setup();
    await open("Partial 12 of 20");
    await verify();
    fireEvent.click(await reviewAndConfirm());
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    act(() => { who = ids.company; listeners.forEach(l => l()); });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => release({ payment: finance.payments[0], outcome: "PAID" }));
    expect(screen.queryByRole("region", { name: "Financial action result" })).not.toBeInTheDocument();
  });
  it("closing a query on permission loss also closes an open confirmation", async () => {
    const client = setup();
    await open("Partial 12 of 20");
    await verify();
    await open("Reconcile receipt");
    vi.mocked(api.listAdminFinance).mockRejectedValue(Object.assign(new Error(), { status: 403, code: "SCOPE_DENIED", requestId: "lost-role" }));
    await act(async () => { await client.invalidateQueries({ queryKey: ["admin-finance"] }); });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getAllByText(/server refused financial access/).length).toBeGreaterThan(0);
  });
});
describe("Finance context regressions", () => {
  it("replays the original verified invoice even after checking another invoice", async () => {
    execute.mockImplementationOnce(async (c) => { finance.execute(c); throw new TypeError("lost"); });
    setup();
    await open("Partial 12 of 20");
    await verify();
    fireEvent.click(await reviewAndConfirm());
    await screen.findByRole("button", { name: "Retry same request" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    field("Invoice UUID", finance.invoices[1].id);
    await verify();
    fireEvent.click(screen.getByRole("button", { name: "Resume original request" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("WIRE-517-1");
    expect(dialog).not.toHaveTextContent("WIRE-517-2");
    expect(dialog).toHaveTextContent(ids.invoice);
  });
  it("new receipt has no inherited invoice and sends no old record identity", async () => {
    setup();
    await open("Partial 12 of 20");
    await verify();
    await open("Record receipt");
    expect(within(screen.getByRole("dialog")).getByLabelText("Invoice UUID")).toHaveValue("");
    field("Bank reference", "new/bank");
    field("Amount in EUR minor units", "700");
    field("Provider account ID", "bank/provider");
    field("Verified payer reference", "payer");
    field("Verified evidence reference", "mock/evidence");
    field("Verified exact time (ISO with timezone)", new Date().toISOString());
    fireEvent.click(screen.getByRole("button", { name: "Review action" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).not.toHaveTextContent(ids.invoice);
    expect(dialog).toHaveTextContent("Company linkage unverified");
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Record receipt" }));
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    expect(execute.mock.calls[0][0]).not.toHaveProperty("id");
    expect(execute.mock.calls[0][0].body).not.toHaveProperty("invoiceId");
  });
  it("opening an already resolved partial loss checks active independent coverage", async () => {
    finance.disputes[0].state = "LOST";
    finance.disputes[0].finalOutcome = "LOST_PARTIAL_COVERAGE_REVOKED";
    finance.periods[0].state = "REVOKED";
    finance.periods.push({ ...finance.periods[0], id: crypto.randomUUID(), invoiceId: ids.invoice, state: "GRANTED", startsAt: new Date(Date.now() - 60000).toISOString(), endsAt: new Date(Date.now() + 86400000).toISOString() });
    setup(`/finance?company=${ids.company}&view=disputes&row=${ids.dispute}`);
    expect(await screen.findByText(/Independent granted coverage is active now/)).toBeVisible();
    expect(screen.queryByText(/A new full payment is needed/)).not.toBeInTheDocument();
  });
  it("discarding an unknown replay requires explicit acknowledgement", async () => {
    execute.mockImplementationOnce(async (c) => { finance.execute(c); throw new TypeError("lost"); });
    setup();
    await open("Partial 12 of 20");
    await verify();
    fireEvent.click(await reviewAndConfirm());
    await screen.findByRole("button", { name: "Retry same request" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard replay" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Discard replay" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Discard replay" }));
    expect(screen.queryByRole("button", { name: "Resume original request" })).not.toBeInTheDocument();
    expect(execute).toHaveBeenCalledTimes(1);
  });
});


describe("financial validation and keyboard recovery", () => {
  const invalid = (fieldName = "evidenceReference") => Object.assign(new Error("Validation failed"), {
    status: 400, code: "VALIDATION_FAILED", requestId: "finance-validation-rid",
    violations: [{ field: fieldName, code: "INVALID", message: "Use the verified original reference." },
      { field: "futureField[<script>]", code: "INVALID", message: "Server text <b>stays plain</b>." }],
  });
  it("preserves editable values and exposes server field violations after a definite refusal", async () => {
    execute.mockRejectedValueOnce(invalid());
    setup();
    await open("Partial 12 of 20");
    await verify();
    fireEvent.click(await reviewAndConfirm());
    const input = await screen.findByLabelText("Verified evidence reference");
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue("mock/evidence");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Use the verified original reference.");
    expect(screen.getByText("finance-validation-rid")).toBeVisible();
    expect(screen.getByText(/Server text <b>stays plain<\/b>./)).toBeVisible();
    expect(document.querySelector("script")).toBeNull();
    const original = execute.mock.calls[0][0];
    field("Verified evidence reference", "mock/evidence");
    fireEvent.click(screen.getByRole("button", { name: "Review action" }));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reconcile receipt" }));
    await screen.findByText(/Partial payment recorded/);
    expect(execute.mock.calls[1][0].key).not.toBe(original.key);
    expect(execute.mock.calls[1][0].body).toEqual(original.body);
  });
  it("keeps the original request and key after a first HTTP 408", async () => {
    execute.mockRejectedValueOnce(Object.assign(new Error("Request timed out"), { status: 408 }));
    setup();
    await open("Partial 12 of 20");
    await verify();
    fireEvent.click(await reviewAndConfirm());
    const retry = await screen.findByRole("button", { name: "Retry same request" });
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    fireEvent.click(retry);
    await screen.findByText(/Partial payment recorded/);
    expect(execute.mock.calls[0][0]).toEqual(execute.mock.calls[1][0]);
  });
  it("keeps an unknown request immutable when a retry returns field violations", async () => {
    execute.mockRejectedValueOnce(new TypeError("lost")).mockRejectedValueOnce(invalid());
    setup();
    await open("Partial 12 of 20");
    await verify();
    fireEvent.click(await reviewAndConfirm());
    fireEvent.click(await screen.findByRole("button", { name: "Retry same request" }));
    await screen.findByText("finance-validation-rid");
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    expect(screen.queryByLabelText("Verified evidence reference")).not.toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText(/response was lost/)).toBeVisible();
    expect(screen.getByText(/Server text <b>stays plain<\/b>./)).toBeVisible();
    expect(execute.mock.calls[0][0]).toEqual(execute.mock.calls[1][0]);
  });
  it("Back focuses the restored Review action button without stealing later focus", async () => {
    setup();
    await open("Partial 12 of 20");
    await verify();
    await reviewAndConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    const review = screen.getByRole("button", { name: "Review action" });
    expect(review).toHaveFocus();
    const input = screen.getByLabelText("Verified evidence reference");
    input.focus();
    field("Verified evidence reference", "mock/other");
    expect(input).toHaveFocus();
  });
});
