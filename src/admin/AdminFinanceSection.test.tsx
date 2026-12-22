import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi } from "../api/TaskaApi";
import { FINANCE_IDS as ids, MockAdminFinance } from "../api/mock/MockAdminFinance";
import type { FinanceCommand, FinanceQuery, FinanceCollection, FinancePage, FinanceRows } from "../api/adminFinance";
import { AdminFinanceSection } from "./AdminFinanceSection";
import { AdminHostContext } from "./adminHost";
const actor = "51700000-0000-4000-8000-000000000088";
let who: string;
let family: string;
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
  family = "original-family";
  listeners = new Set();
  finance = new MockAdminFinance(() => [{ id: ids.company, name: "Northwind", lifecycle: "ACTIVE", restrictions: [] }], () => ({ id: who, globalRole: "GLOBAL_ADMIN" }));
  execute = vi.fn(async (c: FinanceCommand) => finance.execute(c));
  invoice = vi.fn(async (tenantId: string, invoiceId: string) => finance.invoice(tenantId, invoiceId));
  api = { currentAccountId: () => who, currentAccountSessionId: () => family, onWorkspaceChange: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); }, listAdminFinance: vi.fn(async (q: FinanceQuery) => finance.list(q)), getAdminFinanceInvoice: invoice, executeAdminFinance: execute } as unknown as TaskaApi;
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
    execute.mockRejectedValueOnce(Object.assign(new Error("denied"), { status: 403, code: "SCOPE_DENIED", requestId: "finance-rid" }));
    setup();
    await open("Partial 12 of 20");
    await verify();
    fireEvent.click(await reviewAndConfirm());
    await screen.findByText(/SCOPE_DENIED/);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resume original request" })).not.toBeInTheDocument();
    expect(screen.getByText("finance-rid")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Financial record" })).not.toBeInTheDocument();
    const alert = screen.getByRole("alert");
    expect(alert).not.toHaveTextContent("finance-rid");
    expect(document.activeElement).toContainElement(alert);
  });
  it("another administrator's claim refuses the command and keeps the workspace", async () => {
    execute.mockRejectedValueOnce(Object.assign(new Error("denied"), { status: 403, code: "ASSIGNEE_REQUIRED", requestId: "claimed-rid" }));
    setup();
    await open("Partial 12 of 20");
    await verify();
    fireEvent.click(await reviewAndConfirm());
    await screen.findByText(/another administrator has claimed this excess return/);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("claimed-rid")).toBeVisible();
    expect(within(dialog).getByRole("button", { name: "Reconcile receipt" })).toBeDisabled();
    expect(screen.queryByText(/fully signed-in platform administrator/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Resume original request" })).not.toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "Financial record" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Record receipt" })).toBeEnabled();
  });
  it("reconciling warns that an overdue partial receipt is reserved for return", async () => {
    setup();
    await open("Partial 12 of 20");
    await verify();
    await reviewAndConfirm();
    expect(screen.getByRole("dialog")).toHaveTextContent("the server reserves the whole unallocated amount for return. First check that no top-up arrived in time.");
  });
  it("shows a refused bank identifier at its own field before review", async () => {
    setup();
    await open("Record receipt");
    field("Bank reference", "new/bank");
    field("Provider account ID", "ES12 3456");
    fireEvent.click(screen.getByRole("button", { name: "Review action" }));
    const input = screen.getByLabelText("Provider account ID");
    field("Amount in EUR minor units", "20");
    expect(screen.getByLabelText("Amount in EUR minor units")).toHaveAccessibleDescription("= €0.20");
    field("Amount in EUR minor units", "9007199254740993");
    expect(screen.getByLabelText("Amount in EUR minor units")).toHaveAccessibleDescription("= €90,071,992,547,409.93");
    field("Amount in EUR minor units", "2.5");
    expect(screen.getByLabelText("Amount in EUR minor units")).not.toHaveAccessibleDescription();
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(/without spaces/);
    expect(screen.getByLabelText("Bank reference")).not.toHaveAttribute("aria-invalid");
    field("Provider account ID", "ES123456");
    fireEvent.click(screen.getByRole("button", { name: "Review action" }));
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(execute).not.toHaveBeenCalled();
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
    expect(dialog).not.toHaveTextContent("The server may record a partial payment");
    expect(within(dialog.querySelector<HTMLElement>(".modal-footer")!).getByRole("checkbox")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await open("Record receipt");
    field("Bank reference", "new/bank");
    field("Amount in EUR minor units", "700");
    field("Provider account ID", "bank/provider");
    field("Verified payer reference", "payer");
    field("Verified evidence reference", "mock/evidence");
    field("Verified exact time (ISO with timezone)", new Date().toISOString());
    fireEvent.click(screen.getByRole("button", { name: "Review action" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("€7");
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
  it("opening and refreshing a resolved partial loss never computes or reads independent coverage", async () => {
    finance.disputes[0].state = "LOST";
    finance.disputes[0].finalOutcome = "LOST_PARTIAL_COVERAGE_REVOKED";
    finance.periods[0].state = "REVOKED";
    finance.periods.push({ ...finance.periods[0], id: crypto.randomUUID(), invoiceId: ids.invoice, state: "GRANTED", startsAt: new Date(Date.now() - 60000).toISOString(), endsAt: new Date(Date.now() + 86400000).toISOString() });
    setup(`/finance?company=${ids.company}&view=disputes&row=${ids.dispute}`);
    expect(await screen.findByText(/The server has not confirmed whether this company has independent coverage/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Refresh records" }));
    await waitFor(() => expect(api.listAdminFinance).toHaveBeenCalledTimes(4));
    expect(api.listAdminFinance).not.toHaveBeenCalledWith(expect.objectContaining({ collection: "periods" }));
    expect(screen.queryByText(/A new full payment is needed\./)).not.toBeInTheDocument();
  });
  it("discarding an unknown replay requires explicit acknowledgement", async () => {
    execute.mockImplementationOnce(async (c) => { finance.execute(c); throw new TypeError("lost"); });
    setup();
    await open("Partial 12 of 20");
    await verify();
    fireEvent.click(await reviewAndConfirm());
    await screen.findByRole("button", { name: "Retry same request" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Forget this request" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Forget this request" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Forget this request" }));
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

describe("focus after financial refresh", () => {
  async function approve() {
    await open("Decide refund");
    field("Reason", "Verified");
    field("Verified evidence reference", "mock/bank");
    fireEvent.click(screen.getByRole("button", { name: "Review action" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(ids.company);
    expect(within(screen.getByRole("dialog")).getByText("Company UUID")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Decide refund" }));
  }
  it("waits for the updated row commit, focuses the next action once, and ends at the receipt", async () => {
    setup(`/finance?company=${ids.company}&view=refunds&row=${ids.refund}`);
    await screen.findByRole("region", { name: "Financial record" });
    let release!: () => void;
    let held = false;
    function read<K extends FinanceCollection>(q: FinanceQuery & { collection: K }): Promise<FinancePage<FinanceRows[K]>> {
      if (held && q.collection === "refunds") return new Promise(resolve => { release = () => resolve(finance.list(q)); });
      return Promise.resolve(finance.list(q));
    }
    vi.mocked(api.listAdminFinance).mockImplementation(read);
    execute.mockImplementationOnce(async command => { const result = finance.execute(command); held = true; return result; });
    await approve();
    await waitFor(() => expect(release).toBeTypeOf("function"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Server response" })).not.toHaveFocus();
    await act(async () => { held = false; release(); });
    const submit = await screen.findByRole("button", { name: "Record refund submission" });
    await waitFor(() => expect(submit).toHaveFocus());
    const refresh = screen.getByRole("button", { name: "Refresh records" });
    refresh.focus();
    fireEvent.click(refresh);
    await waitFor(() => expect(api.listAdminFinance).toHaveBeenCalledTimes(6));
    expect(refresh).toHaveFocus();
    await open("Record refund submission");
    field("Verified external reference", "bank/send");
    field("Verified evidence reference", "bank/instruction");
    fireEvent.click(screen.getByRole("button", { name: "Review action" }));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Record refund submission" }));
    const confirm = await screen.findByRole("button", { name: "Confirm refund movement" });
    await waitFor(() => expect(confirm).toHaveFocus());
    await open("Confirm refund movement");
    field("Verified external reference", "bank/send");
    field("Verified evidence reference", "bank/movement");
    field("Confirmed money movement time (ISO with timezone)", new Date().toISOString());
    fireEvent.click(screen.getByRole("button", { name: "Review action" }));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm refund movement" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Server response" })).toHaveFocus());
  });
  it("does not steal focus after the operator switches queues while an accepted read is pending", async () => {
    setup(`/finance?company=${ids.company}&view=refunds&row=${ids.refund}`);
    await screen.findByRole("region", { name: "Financial record" });
    let release!: () => void;
    let held = false;
    function read<K extends FinanceCollection>(q: FinanceQuery & { collection: K }): Promise<FinancePage<FinanceRows[K]>> {
      if (held && q.collection === "refunds") return new Promise(resolve => { release = () => resolve(finance.list(q)); });
      return Promise.resolve(finance.list(q));
    }
    vi.mocked(api.listAdminFinance).mockImplementation(read);
    execute.mockImplementationOnce(async command => { const result = finance.execute(command); held = true; return result; });
    await approve();
    await waitFor(() => expect(release).toBeTypeOf("function"));
    const queue = screen.getByRole("button", { name: "Disputes" });
    queue.focus();
    fireEvent.click(queue);
    await act(async () => { held = false; release(); });
    expect(queue).toHaveFocus();
    expect(screen.queryByRole("region", { name: "Financial action result" })).not.toBeInTheDocument();
  });
});

it("shows already received unmatched evidence and assignment facts without per-row reads", async () => {
  finance.unmatched[0].assignedTenantId = ids.company;
  setup(`/finance?company=${ids.company}&view=unmatched&row=${ids.unmatched}`);
  const facts = await screen.findByRole("region", { name: "Financial record" });
  expect(facts).toHaveTextContent("Evidence Reference");
  expect(facts).toHaveTextContent("mock/evidence");
  expect(facts).toHaveTextContent("a".repeat(64));
  expect(facts).toHaveTextContent("Assigned Tenant Id");
  expect(facts).toHaveTextContent(ids.company);
  expect(api.listAdminFinance).toHaveBeenCalledTimes(2);
  expect(invoice).not.toHaveBeenCalled();
});

it.each(["missing", "read-error"])("focuses the receipt after approval when the refreshed row is %s", async mode => {
  setup(`/finance?company=${ids.company}&view=refunds&row=${ids.refund}`);
  await screen.findByRole("region", { name: "Financial record" });
  execute.mockImplementationOnce(async command => {
    const result = finance.execute(command);
    if (mode === "missing") finance.refunds.splice(finance.refunds.findIndex(row => row.id === ids.refund), 1);
    else vi.mocked(api.listAdminFinance).mockRejectedValue(Object.assign(new Error("Read unavailable"), { status: 503 }));
    return result;
  });
  await open("Decide refund");
  field("Reason", "Verified");
  field("Verified evidence reference", "mock/bank");
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Decide refund" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Server response" })).toHaveFocus());
  expect(screen.queryByRole("button", { name: "Record refund submission" })).not.toBeInTheDocument();
});

it.each(["confirm", "unknown"])("replaces the same actor's %s form and cached financial data on a new family event", async phase => {
  if (phase === "unknown") execute.mockRejectedValueOnce(new TypeError("lost"));
  setup();
  await open("Partial 12 of 20");
  await verify();
  const confirm = await reviewAndConfirm();
  if (phase === "unknown") {
    fireEvent.click(confirm);
    await screen.findByRole("button", { name: "Retry same request" });
  }
  const before = execute.mock.calls.length;
  const releases: (() => void)[] = [];
  function read<K extends FinanceCollection>(q: FinanceQuery & { collection: K }): Promise<FinancePage<FinanceRows[K]>> {
    return new Promise(resolve => { releases.push(() => resolve(finance.list(q))); });
  }
  vi.mocked(api.listAdminFinance).mockImplementation(read);
  act(() => { family = "replacement-family"; listeners.forEach(listener => listener()); });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Financial record" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Resume original request" })).not.toBeInTheDocument();
  expect(execute).toHaveBeenCalledTimes(before);
  await act(async () => releases.forEach(release => release()));
});

it("does not reset confirmation when an event only rotates tokens in the same family", async () => {
  setup();
  await open("Partial 12 of 20");
  await verify();
  await reviewAndConfirm();
  const dialog = screen.getByRole("dialog");
  const calls = vi.mocked(api.listAdminFinance).mock.calls.length;
  act(() => listeners.forEach(listener => listener()));
  expect(screen.getByRole("dialog")).toBe(dialog);
  expect(within(dialog).getByRole("checkbox")).toBeChecked();
  expect(api.listAdminFinance).toHaveBeenCalledTimes(calls);
  expect(execute).not.toHaveBeenCalled();
});

it("offers the excess return after DAY refinement without needing an invented raw exact time", async () => {
  const payment = finance.payments.find(row => row.id === ids.day)!;
  payment.amount.amountMinor = "2500";
  payment.unallocated.amountMinor = "2500";
  const refined = finance.execute({ action: "refine", actorId: actor, key: crypto.randomUUID(), id: payment.id,
    body: { occurredPrecision: "EXACT", occurredAt: payment.occurredNotBefore!, payerRef: payment.payerRef!,
      evidenceRef: "mock/exact", digest: "b".repeat(64), confirmed: true } });
  if (!("evidenceId" in refined)) throw new Error("Expected verified refinement");
  finance.execute({ action: "reconcile", actorId: actor, key: crypto.randomUUID(), id: payment.id,
    body: { confirmed: true, evidenceReference: "mock/exact", evidenceId: refined.evidenceId } });
  expect(payment.occurredPrecision).toBe("DAY");
  expect(payment.occurredAt).toBeUndefined();
  setup(`/finance?company=${ids.company}&view=receipts&row=${payment.id}`);
  await screen.findByRole("region", { name: "Financial record" });
  await verify();
  const request = screen.getByRole("button", { name: "Request excess return" });
  expect(request).toBeEnabled();
  fireEvent.click(request);
  fireEvent.click(screen.getByRole("button", { name: "Review action" }));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Request excess return" }));
  const result = await screen.findByRole("region", { name: "Financial action result" });
  expect(result).toHaveTextContent("€5");
  expect(result).toHaveTextContent("Unallocated return");
});

describe("sending an approved refund", () => {
  const at = `/finance?company=${ids.company}&view=refunds&row=${ids.pspRefund}`;
  const send = "Send refund through the payment provider";
  async function review(action: string) {
    await open(action);
    field("Reference for this operation", "ops/1");
    field("Verified evidence reference", "ops/case");
    fireEvent.click(screen.getByRole("button", { name: "Review action" }));
    return screen.getByRole("dialog");
  }
  it("says a card refund is sent by the server, before and after", async () => {
    setup(at);
    await screen.findByRole("button", { name: send });
    expect(screen.queryByRole("button", { name: "Record refund submission" })).not.toBeInTheDocument();
    const dialog = await review(send);
    expect(dialog).toHaveTextContent("The server sends the full amount through the payment provider now. Do not refund it separately in the provider’s dashboard.");
    expect(dialog).not.toHaveTextContent("This records sending");
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: send }));
    const result = await screen.findByRole("region", { name: "Financial action result" });
    expect(result).toHaveTextContent("The payment provider was asked to return the full amount.");
    expect(result).not.toHaveTextContent("CONFIRMED");
    fireEvent.click(await screen.findByRole("button", { name: "Confirm refund movement" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("the payment provider’s refund ID, not the reference entered when the refund was sent");
  });
  it("keeps the card wording when a lost request is resumed", async () => {
    execute.mockRejectedValueOnce(new TypeError("lost"));
    setup(at);
    await screen.findByRole("button", { name: send });
    const dialog = await review(send);
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: send }));
    await screen.findByRole("button", { name: "Retry same request" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Resume original request" }));
    expect(screen.getByRole("dialog", { name: `Confirm · ${send}` })).toHaveTextContent("The server sends the full amount through the payment provider now.");
  });
  it("does not call an unrecognized method a record", async () => {
    finance.refunds.find(row => row.id === ids.pspRefund)!.sourceMethod = "FUTURE";
    setup(at);
    await screen.findByRole("button", { name: "Submit refund" });
    const dialog = await review("Submit refund");
    expect(dialog).toHaveTextContent("(FUTURE) is not recognized. Submitting may send the full amount now.");
    expect(dialog).not.toHaveTextContent("This records sending");
    fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));
    expect(dialog).not.toHaveTextContent("provider’s refund ID");
  });
});

it("keeps focus on the sending button and names one refusal in one alert", async () => {
  let refuse!: (error: unknown) => void;
  execute.mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject; }));
  setup();
  await open("Partial 12 of 20");
  await verify();
  const send = await reviewAndConfirm();
  send.focus();
  fireEvent.click(send);
  await waitFor(() => expect(send).toHaveAttribute("aria-disabled", "true"));
  expect(send).toHaveFocus();
  fireEvent.click(send);
  expect(execute).toHaveBeenCalledTimes(1);
  const scrolls = vi.spyOn(Element.prototype, "scrollIntoView");
  await act(async () => refuse(Object.assign(new Error("Changed"), { status: 409, code: "INVALID_STATE", requestId: "one-rid" })));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getAllByRole("alert")).toHaveLength(1);
  expect(within(dialog).getByRole("alert")).toHaveTextContent("The server refused this command.");
  expect(within(dialog).getByRole("alert")).not.toHaveTextContent("one-rid");
  expect(within(dialog).getByText("one-rid")).toBeVisible();
  expect(scrolls).toHaveBeenCalledWith({ block: "nearest" });
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
  scrolls.mockRestore();
});
