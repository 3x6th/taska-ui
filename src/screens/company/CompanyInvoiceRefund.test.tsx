import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toInvoice, toRefund, type Refund } from "../../api/billing";
import { AccountClientContext } from "../../lib/companyAddress";
import { billingAccessSnapshot } from "./billingAccess";
import { CompanyInvoiceRefund } from "./CompanyInvoiceRefund";

const api = vi.hoisted(() => ({ listRefunds: vi.fn(), requestFullSubscriptionRefund: vi.fn(), getTenant: vi.fn() }));
vi.mock("../../api/client", () => ({ taskaApi: api }));
const invoice = toInvoice({ id: "invoice", tenantId: "company", number: "INV-1", state: "PAID", total: { amountMinor: "2000", currency: "EUR", exponent: 2 } })!;
const row = (changes: Record<string, unknown> = {}) => toRefund({ id: "refund-1", invoiceId: "invoice", tenantId: "company", kind: "SUBSCRIPTION_FULL", state: "REQUESTED", amount: { amountMinor: "2000", currency: "EUR", exponent: 2 }, sourceMethod: "WIRE", reasonCode: "SERVICE_FAILURE", requestedAt: "2026-12-01T10:00:00Z", ...changes })!;
const denied = (status: number, code: string) => Object.assign(new Error("Server refusal"), { status, code, requestId: "refund-request-id" });
let rows: Refund[];
let client: QueryClient;
let account: QueryClient;
function mount() {
  return render(<AccountClientContext.Provider value={account}><QueryClientProvider client={client}><MemoryRouter><CompanyInvoiceRefund companyId="company" company="Acme" invoice={invoice} meId="owner" /></MemoryRouter></QueryClientProvider></AccountClientContext.Provider>);
}
async function openForm() {
  fireEvent.click(await screen.findByRole("button", { name: "Request full refund" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Submit refund request" })).not.toHaveAttribute("aria-disabled"));
  fireEvent.change(screen.getByLabelText("Reason", { exact: true }), { target: { value: "SERVICE_FAILURE" } });
  fireEvent.change(screen.getByLabelText("Details"), { target: { value: "Private detail held in memory" } });
  fireEvent.click(screen.getByRole("checkbox"));
}
const activate = (element: HTMLElement) => { element.focus(); fireEvent.click(element); };
const submit = () => activate(screen.getByRole("button", { name: "Submit refund request" }));
beforeEach(() => {
  rows = [];
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  account = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.listRefunds.mockReset().mockImplementation(async () => ({ items: rows, nextCursor: null }));
  api.getTenant.mockReset().mockResolvedValue({ id: "company", ownerId: "owner" });
  api.requestFullSubscriptionRefund.mockReset().mockImplementation(async () => { const result = row(); rows = [result]; return result; });
});
afterEach(() => { cleanup(); onlineManager.setOnline(true); client.clear(); account.clear(); vi.restoreAllMocks(); });

describe("full refund form", () => {
  it("requires reason, nonblank details and consent before any command", async () => {
    mount(); fireEvent.click(await screen.findByRole("button", { name: "Request full refund" }));
    const form = screen.getByRole("dialog").querySelector("form")!;
    await waitFor(() => expect(screen.getByRole("button", { name: "Submit refund request" })).not.toHaveAttribute("aria-disabled"));
    fireEvent.submit(form);
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
    expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual(["Choose a reason", "Billing error", "Service problem", "Required refund"]);
    fireEvent.change(screen.getByLabelText("Reason", { exact: true }), { target: { value: "MANDATORY" } });
    fireEvent.change(screen.getByLabelText("Details"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("checkbox")); fireEvent.submit(form);
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Details")).toHaveAttribute("maxLength", "1000");
    expect(screen.queryByLabelText(/amount|payment id/i)).not.toBeInTheDocument();
  });
  it("offers the request only once the history is known; a failed history says so instead, and focus is not lost on its retry", async () => {
    let answer!: () => void;
    api.listRefunds.mockImplementationOnce(() => new Promise((_done, refuse) => { answer = () => refuse(denied(503, "DEPENDENCY_UNAVAILABLE")); }));
    mount();
    await waitFor(() => expect(api.listRefunds).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    await act(async () => { answer(); });
    expect(await screen.findByText("Refunds for this invoice could not be loaded.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Request full refund" })).not.toBeInTheDocument();
    activate(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Request full refund" })).toBeVisible();
    await waitFor(() => expect(screen.getByRole("region", { name: "Subscription refund" })).toHaveFocus());
  });
  it("lines and tabs in Details become single spaces in the command, and a retry sends the same body", async () => {
    api.requestFullSubscriptionRefund.mockRejectedValueOnce(new TypeError("Lost response"));
    mount(); await openForm();
    const typed = "Paid twice.\n\n\tSee both\ninvoices";
    fireEvent.change(screen.getByLabelText("Details"), { target: { value: typed } });
    submit();
    const retry = await screen.findByRole("button", { name: "Retry same request" });
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByLabelText("Details")).toHaveValue(typed);
    activate(retry);
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(2));
    const [first, second] = api.requestFullSubscriptionRefund.mock.calls;
    expect(first![1]).toMatchObject({ reason: "Paid twice. See both invoices" });
    expect(second).toEqual(first);
  });
  it("another control character is named at the field and sends nothing; editing clears it", async () => {
    mount(); await openForm();
    const field = screen.getByLabelText("Details");
    fireEvent.change(field, { target: { value: "Pasted\u0007text" } });
    submit();
    expect(screen.getByRole("alert")).toHaveTextContent("This text has a hidden character that can’t be sent");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveFocus();
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "Pasted text" } });
    expect(field).not.toHaveAttribute("aria-invalid");
    submit();
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(1));
  });
  it("a page that comes back over a cached refusal does not report it again; a new refusal is reported", async () => {
    const first = mount();
    await screen.findByRole("button", { name: "Request full refund" });
    const generation = () => billingAccessSnapshot(account, "company").generation;
    api.listRefunds.mockImplementationOnce(async () => { throw denied(403, "OWNER_REQUIRED"); });
    await act(async () => { await client.invalidateQueries(); });
    await waitFor(() => expect(generation()).toBe(1));
    first.unmount();
    let refuse!: () => void;
    api.listRefunds.mockImplementationOnce(() => new Promise((_done, reject) => { refuse = () => reject(denied(403, "OWNER_REQUIRED")); }));
    mount();
    await waitFor(() => expect(api.listRefunds).toHaveBeenCalledTimes(3));
    expect(generation()).toBe(1);
    await act(async () => { refuse(); });
    await waitFor(() => expect(generation()).toBe(2));
  });
  it("updates from server history, distinguishes review from money returned, and focuses the result", async () => {
    mount(); await openForm(); submit();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.requestFullSubscriptionRefund).toHaveBeenCalledWith("company", { invoiceId: "invoice", reasonCode: "SERVICE_FAILURE", reason: "Private detail held in memory" }, expect.any(String));
    expect(screen.getByText(/A refund request exists/)).toHaveTextContent("This is not approval or confirmation that money has been returned.");
    expect(screen.getByRole("region", { name: /^Refunds/ })).toHaveTextContent("requested");
    expect(screen.queryByRole("button", { name: "Request full refund" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/A refund request exists/)).toHaveFocus());
  });
  it("a failed preflight submits nothing, keeps details editable and says which check failed", async () => {
    mount(); await openForm();
    api.getTenant.mockRejectedValueOnce(denied(503, "DEPENDENCY_UNAVAILABLE"));
    submit();
    expect(await screen.findByText(/Access and existing refund requests could not be checked/)).toHaveTextContent("No new request was submitted.");
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Details")).toHaveValue("Private detail held in memory");
    expect(screen.getByLabelText("Details")).not.toHaveAttribute("readonly");
    expect(screen.getByLabelText("Reason", { exact: true })).not.toBeDisabled();
  });
  it("keeps details on a definitive refusal and requires consent again after Cancel", async () => {
    api.requestFullSubscriptionRefund.mockRejectedValue(denied(409, "INVALID_STATE"));
    mount(); await openForm(); submit();
    expect(await screen.findByText(/A full refund is not available/)).toBeInTheDocument();
    expect(screen.getByLabelText("Details")).toHaveValue("Private detail held in memory");
    expect(screen.getByText("refund-request-id")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Request full refund" }));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByLabelText("Details")).toHaveValue("Private detail held in memory");
  });
  it("a lost answer and unavailable history lock the original body; a retry uses the exact key and does not create twice", async () => {
    let unavailable = false;
    api.listRefunds.mockImplementation(async () => { if (unavailable) throw denied(503, "DEPENDENCY_UNAVAILABLE"); return { items: rows, nextCursor: null }; });
    api.requestFullSubscriptionRefund.mockImplementationOnce(async () => { unavailable = true; throw new TypeError("Failed to fetch"); });
    mount(); await openForm(); submit();
    expect(await screen.findByRole("button", { name: "Retry same request" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry same request" })).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByLabelText("Details")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Reason", { exact: true })).toBeDisabled();
    const first = api.requestFullSubscriptionRefund.mock.calls[0];
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue refund request" }));
    expect(screen.getByLabelText("Details")).toHaveValue("Private detail held in memory");
    api.getTenant.mockRejectedValueOnce(denied(503, "DEPENDENCY_UNAVAILABLE"));
    fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry same request" })).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByLabelText("Details")).toHaveAttribute("readonly");
    expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(1);
    unavailable = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry same request" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(2);
    expect(api.requestFullSubscriptionRefund.mock.calls[1]).toEqual(first);
    expect(rows).toHaveLength(1);
  });
  it("an unreadable or lost command is resolved by fresh history without repeating the POST", async () => {
    api.requestFullSubscriptionRefund.mockImplementation(async () => { rows = [row({ reasonCode: "MANDATORY" })]; throw new TypeError("Lost response"); });
    mount(); await openForm(); submit();
    expect(await screen.findByText(/An existing refund request with a different reason/)).toBeInTheDocument();
    expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("region", { name: /^Refunds/ })).toHaveTextContent("Required refund");
  });
  it.each(["REQUESTED", "CONFIRMED", "FUTURE_STATE"])("does not offer a new request when %s exists on the server", async state => {
    rows = [row({ state })]; mount();
    await screen.findByRole("region", { name: /^Refunds/ });
    expect(screen.queryByRole("button", { name: "Request full refund" })).not.toBeInTheDocument();
  });
  it("checks again immediately before sending, so a concurrent active request prevents another POST", async () => {
    mount(); await openForm(); rows = [row()]; submit();
    expect(await screen.findByText(/already has a refund request/)).toBeInTheDocument();
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
  });
  it("ownership loss before POST latches access closed even if subsequent owner reads fail", async () => {
    mount(); await openForm(); api.getTenant.mockResolvedValueOnce({ id: "company", ownerId: "another" }); submit();
    await waitFor(() => expect(billingAccessSnapshot(account, "company").blocked).toBe(true));
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
  });
  it("OWNER_REQUIRED from POST latches billing access; it does not mark the request successful", async () => {
    api.requestFullSubscriptionRefund.mockRejectedValue(denied(403, "OWNER_REQUIRED"));
    mount(); await openForm(); submit();
    await waitFor(() => expect(billingAccessSnapshot(account, "company")).toMatchObject({ blocked: true, requestId: "refund-request-id" }));
    expect(screen.queryByText(/request received|request was found/i)).not.toBeInTheDocument();
  });
  it("a response after unmount never renders a result or persists details", async () => {
    let resolve: (value: Refund) => void = () => {};
    api.requestFullSubscriptionRefund.mockImplementationOnce(() => new Promise<Refund>(done => { resolve = done; }));
    const { unmount } = mount(); await openForm(); submit();
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(1));
    unmount(); resolve(row());
    expect(document.body).not.toHaveTextContent("Private detail held in memory");
    expect(JSON.stringify({ ...localStorage })).not.toContain("Private detail held in memory");
  });
});


describe("TAS-620 review regressions", () => {
  it("201 with another reason identifies the existing request, keeps the draft and focuses the server result", async () => {
    api.requestFullSubscriptionRefund.mockImplementationOnce(async () => { rows = [row({ reasonCode: "MANDATORY" })]; return rows[0]; });
    mount(); await openForm(); submit();
    const notice = await screen.findByText(/An existing refund request with a different reason/);
    expect(notice).toHaveTextContent("Your new request was not confirmed; your details are kept.");
    expect(notice).toHaveFocus();
    expect(screen.queryByText(/^Refund request received/)).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: /^Refunds/ })).toHaveTextContent("Required refund");
    rows = [row({ state: "REJECTED", reasonCode: "MANDATORY" })];
    await act(async () => { await client.invalidateQueries(); });
    fireEvent.click(await screen.findByRole("button", { name: "Request full refund" }));
    expect(screen.getByLabelText("Details")).toHaveValue("Private detail held in memory");
    expect(screen.getByLabelText("Reason", { exact: true })).toHaveValue("SERVICE_FAILURE");
  });
  it("201 with the same reason code only confirms existence and preserves Details that the client cannot compare", async () => {
    // The transport intentionally omits private server text from Refund, including another request's Details.
    rows = [];
    api.requestFullSubscriptionRefund.mockImplementationOnce(async () => { rows = [row({ reason: "Other actor's details" })]; return rows[0]; });
    mount(); await openForm(); submit();
    const notice = await screen.findByText(/^A refund request exists for this invoice/);
    expect(notice).toHaveFocus();
    expect(screen.queryByText(/^Refund request received/)).not.toBeInTheDocument();
    rows = [row({ state: "REJECTED" })];
    await act(async () => { await client.invalidateQueries(); });
    fireEvent.click(await screen.findByRole("button", { name: "Request full refund" }));
    expect(screen.getByLabelText("Details")).toHaveValue("Private detail held in memory");
    expect(screen.getByLabelText("Reason", { exact: true })).toHaveValue("SERVICE_FAILURE");
  });
  it.each(["INVALID_STATE", "IDEMPOTENCY_CONFLICT"])("lost POST then 409 %s and empty history retires the key and requires new consent", async code => {
    api.requestFullSubscriptionRefund.mockRejectedValueOnce(new TypeError("Lost response")).mockRejectedValueOnce(denied(409, code));
    mount(); await openForm(); submit();
    const retry = await screen.findByRole("button", { name: "Retry same request" });
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled"));
    activate(retry);
    await waitFor(() => expect(screen.getByLabelText("Details")).not.toHaveAttribute("readonly"));
    expect(screen.getByLabelText("Details")).toHaveValue("Private detail held in memory");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    // Fast answers can preserve the original primary DOM node. Keep that valid focus;
    // if it was removed during reconciliation, focus returns to Reason instead.
    expect([screen.getByLabelText("Reason", { exact: true }), screen.getByRole("button", { name: "Submit refund request" })]).toContain(document.activeElement);
    const first = api.requestFullSubscriptionRefund.mock.calls[0]!;
    expect(api.requestFullSubscriptionRefund.mock.calls[1]).toEqual(first);
    fireEvent.click(screen.getByRole("checkbox")); submit();
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(3));
    const next = api.requestFullSubscriptionRefund.mock.calls[2]!;
    expect(next[1]).toEqual(first[1]);
    expect(next[2]).not.toBe(first[2]);
  });
  it("a definitive refused retry with unavailable history stays locked for a check, then starts with a new key", async () => {
    let unreadable = false;
    api.listRefunds.mockImplementation(async () => { if (unreadable) throw denied(503, "DEPENDENCY_UNAVAILABLE"); return { items: rows, nextCursor: null }; });
    api.requestFullSubscriptionRefund.mockRejectedValueOnce(new TypeError("Lost response")).mockImplementationOnce(async () => { unreadable = true; throw denied(409, "IDEMPOTENCY_CONFLICT"); });
    mount(); await openForm(); submit();
    const retry = await screen.findByRole("button", { name: "Retry same request" });
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled")); activate(retry);
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Check request status" })).not.toHaveAttribute("aria-disabled"));
    expect(screen.queryByRole("button", { name: "Retry same request" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Details")).toHaveAttribute("readonly");
    unreadable = false; fireEvent.click(screen.getByRole("button", { name: "Check request status" }));
    await waitFor(() => expect(screen.getByLabelText("Details")).not.toHaveAttribute("readonly"));
    const oldKey = api.requestFullSubscriptionRefund.mock.calls[0]![2];
    fireEvent.click(screen.getByRole("checkbox")); submit();
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(3));
    expect(api.requestFullSubscriptionRefund.mock.calls[2]![2]).not.toBe(oldKey);
  });
  it("offline Submit can be cancelled and reconnect never sends a queued command", async () => {
    mount(); await openForm();
    act(() => onlineManager.setOnline(false)); submit();
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).not.toHaveAttribute("aria-disabled"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => { onlineManager.setOnline(true); });
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
  });
  it.each([false, true])("Cancel invalidates a late owner preflight, including offline=%s", async offline => {
    let resolve: (value: { id: string; ownerId: string }) => void = () => {};
    api.getTenant.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    mount(); await openForm(); submit();
    await waitFor(() => expect(api.getTenant).toHaveBeenCalledTimes(1));
    if (offline) act(() => onlineManager.setOnline(false));
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).not.toHaveAttribute("aria-disabled"); fireEvent.click(cancel);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => { onlineManager.setOnline(true); resolve({ id: "company", ownerId: "owner" }); });
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
  });
  it("offline recovery controls after a lost POST remain usable and retain the uncertain body", async () => {
    api.requestFullSubscriptionRefund.mockRejectedValueOnce(new TypeError("Lost response"));
    mount(); await openForm(); submit();
    const retry = await screen.findByRole("button", { name: "Retry same request" });
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled"));
    act(() => onlineManager.setOnline(false));
    fireEvent.click(screen.getByRole("button", { name: "Check request status" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Check request status" })).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByLabelText("Details")).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => { onlineManager.setOnline(true); });
    expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(1);
  });
  it("opening-history reads leave Reason in the keyboard order while submission stays blocked", async () => {
    mount(); await screen.findByRole("button", { name: "Request full refund" });
    let resolve: (value: { items: Refund[]; nextCursor: null }) => void = () => {};
    api.listRefunds.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    fireEvent.click(screen.getByRole("button", { name: "Request full refund" }));
    await waitFor(() => expect(api.listRefunds).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText("Reason", { exact: true })).not.toBeDisabled();
    expect(screen.getByLabelText("Details")).not.toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "Submit refund request" })).toHaveAttribute("aria-disabled", "true");
    await act(async () => { resolve({ items: [], nextCursor: null }); });
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
  });
  it("failed history on open exposes an explanation and a working retry inside the modal", async () => {
    mount();
    await screen.findByRole("button", { name: "Request full refund" });
    api.listRefunds.mockRejectedValueOnce(denied(503, "DEPENDENCY_UNAVAILABLE"));
    fireEvent.click(screen.getByRole("button", { name: "Request full refund" }));
    const dialog = screen.getByRole("dialog");
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(dialog).toContainElement(retry);
    expect(dialog).toHaveTextContent("Refunds for this invoice could not be loaded.");
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled")); activate(retry);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument());
    expect(screen.getByLabelText("Reason", { exact: true })).toHaveFocus();
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
  });
  it("a fresh blocker from opening the dialog ends the form and focuses an accessible server result", async () => {
    mount(); await screen.findByRole("button", { name: "Request full refund" });
    rows = [row()]; fireEvent.click(screen.getByRole("button", { name: "Request full refund" }));
    const notice = await screen.findByText(/This invoice already has a refund request/);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(notice).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
  });
});


describe("TAS-620 r2 focus and command-error regressions", () => {
  it.each([false, true])("keeps focus and Tab/Shift+Tab inside the live dialog after 409 → 503, retry=%s", async retrying => {
    let historyFails = false;
    api.listRefunds.mockImplementation(async () => { if (historyFails) throw denied(503, "DEPENDENCY_UNAVAILABLE"); return { items: rows, nextCursor: null }; });
    if (retrying) api.requestFullSubscriptionRefund.mockRejectedValueOnce(new TypeError("Lost response"));
    api.requestFullSubscriptionRefund.mockImplementationOnce(async () => { historyFails = true; throw denied(409, "INVALID_STATE"); });
    mount(); await openForm(); submit();
    if (retrying) {
      const retry = await screen.findByRole("button", { name: "Retry same request" });
      await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled")); activate(retry);
    }
    const check = await screen.findByRole("button", { name: "Check request status" });
    await waitFor(() => expect(check).not.toHaveAttribute("aria-disabled"));
    expect(check).toHaveFocus();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    fireEvent.keyDown(check, { key: "Tab" });
    const close = screen.getByRole("button", { name: "Close", hidden: false });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(check).toHaveFocus();
    expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(retrying ? 2 : 1);
  });
  it.each([false, true])("does not steal focus already moved to Cancel before 409 → 503, retry=%s", async retrying => {
    let historyFails = false;
    let rejectPost: (error: unknown) => void = () => {};
    api.listRefunds.mockImplementation(async () => { if (historyFails) throw denied(503, "DEPENDENCY_UNAVAILABLE"); return { items: rows, nextCursor: null }; });
    if (retrying) api.requestFullSubscriptionRefund.mockRejectedValueOnce(new TypeError("Lost response"));
    api.requestFullSubscriptionRefund.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectPost = reject; }));
    mount(); await openForm(); submit();
    if (retrying) {
      const retry = await screen.findByRole("button", { name: "Retry same request" });
      await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled")); activate(retry);
    }
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(retrying ? 2 : 1));
    const cancel = screen.getByRole("button", { name: "Cancel" }); cancel.focus();
    await act(async () => { historyFails = true; rejectPost(denied(409, "INVALID_STATE")); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Check request status" })).not.toHaveAttribute("aria-disabled"));
    expect(cancel).toHaveFocus();
  });
  it.each([false, true])("a late blocking GET after Cancel restores only lost trigger focus, moved=%s", async moved => {
    let resolve: (value: { items: Refund[]; nextCursor: null }) => void = () => {};
    const view = mount();
    await screen.findByRole("button", { name: "Request full refund" });
    api.listRefunds.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const trigger = screen.getByRole("button", { name: "Request full refund" }); activate(trigger);
    await waitFor(() => expect(api.listRefunds).toHaveBeenCalledTimes(2));
    activate(screen.getByRole("button", { name: "Cancel" }));
    expect(trigger).toHaveFocus();
    const pdf = document.createElement("button"); pdf.textContent = "Download PDF"; view.container.append(pdf);
    if (moved) pdf.focus();
    await act(async () => { resolve({ items: [row()], nextCursor: null }); });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Request full refund" })).not.toBeInTheDocument());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    if (moved) expect(pdf).toHaveFocus();
    else expect(screen.getByRole("region", { name: "Subscription refund" })).toHaveFocus();
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
  });
  it("retains the financial POST request id through empty history and a later explicit status check", async () => {
    const postError = Object.assign(denied(503, "DEPENDENCY_UNAVAILABLE"), { requestId: "post-503-support-id" });
    api.requestFullSubscriptionRefund.mockRejectedValueOnce(postError);
    mount(); await openForm(); submit();
    const check = await screen.findByRole("button", { name: "Check request status" });
    await waitFor(() => expect(check).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByText(/No matching result has been confirmed/)).toBeInTheDocument();
    expect(screen.getByText("post-503-support-id")).toBeInTheDocument();
    activate(check);
    await waitFor(() => expect(check).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByText("post-503-support-id")).toBeInTheDocument();
    expect(screen.getByLabelText("Details")).toHaveAttribute("readonly");
    expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(1);
  });
});


describe("TAS-620 r3 focused recovery and acknowledged retry", () => {
  it.each([false, true].flatMap(retrying => (["kept", "Cancel", "outside"] as const).map(focus => ({ retrying, focus }))))("scrolls the whole button row back when the final error appears, only while focus is in it: %j", async ({ retrying, focus }) => {
    let historyPending = false;
    let rejectHistory: (error: unknown) => void = () => {};
    api.listRefunds.mockImplementation(() => historyPending
      ? new Promise((_resolve, reject) => { rejectHistory = reject; })
      : Promise.resolve({ items: rows, nextCursor: null }));
    if (retrying) api.requestFullSubscriptionRefund.mockRejectedValueOnce(new TypeError("Lost response"));
    api.requestFullSubscriptionRefund.mockImplementationOnce(async () => { historyPending = true; throw denied(409, "INVALID_STATE"); });
    mount(); await openForm(); submit();
    if (retrying) {
      const retry = await screen.findByRole("button", { name: "Retry same request" });
      await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled")); activate(retry);
    }
    await waitFor(() => expect(api.listRefunds).toHaveBeenCalledTimes(retrying ? 5 : 4));
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const outside = screen.getByRole("button", { name: "Close" });
    if (focus !== "kept") (focus === "Cancel" ? cancel : outside).focus();
    const scroll = vi.spyOn(cancel.parentElement!, "scrollIntoView").mockImplementation(() => {});
    await act(async () => { rejectHistory(Object.assign(denied(503, "DEPENDENCY_UNAVAILABLE"), { requestId: "final-history-503-id" })); });
    await screen.findByText("final-history-503-id");
    const check = screen.getByRole("button", { name: "Check request status" });
    await waitFor(() => expect(check).not.toHaveAttribute("aria-disabled"));
    expect(focus === "kept" ? check : focus === "Cancel" ? cancel : outside).toHaveFocus();
    if (focus === "outside") expect(scroll).not.toHaveBeenCalled();
    else expect(scroll).toHaveBeenLastCalledWith({ block: "nearest" });
  });
  it("a valid retry receipt clears the earlier POST error before reconciling empty history", async () => {
    const postError = Object.assign(denied(503, "DEPENDENCY_UNAVAILABLE"), { requestId: "old-post-503-id" });
    api.requestFullSubscriptionRefund.mockRejectedValueOnce(postError).mockResolvedValueOnce(row());
    mount(); await openForm(); submit();
    const retry = await screen.findByRole("button", { name: "Retry same request" });
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByText("old-post-503-id")).toBeInTheDocument();
    const original = api.requestFullSubscriptionRefund.mock.calls[0]!;
    activate(retry);
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText("old-post-503-id")).not.toBeInTheDocument());
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByText(/No matching result has been confirmed/)).toBeInTheDocument();
    expect(screen.queryByText("Server refusal")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Details")).toHaveAttribute("readonly");
    expect(api.requestFullSubscriptionRefund.mock.calls[1]).toEqual(original);
    activate(screen.getByRole("button", { name: "Check request status" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Check request status" })).not.toHaveAttribute("aria-disabled"));
    expect(screen.queryByText("old-post-503-id")).not.toBeInTheDocument();
    expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(2);
  });
});


describe("TAS-620 r4 what a first send says", () => {
  const UNRESOLVED = /earlier result is unresolved/;
  const heldPost = () => {
    const held: { answer: (value: Refund) => void; lose: (error: unknown) => void } = { answer: () => {}, lose: () => {} };
    api.requestFullSubscriptionRefund.mockImplementationOnce(() => new Promise<Refund>((resolve, reject) => { held.answer = resolve; held.lose = reject; }));
    return held;
  };
  const expectSending = () => {
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Sending your refund request…");
    expect(dialog).not.toHaveTextContent(UNRESOLVED);
    expect(screen.getByRole("button", { name: "Submit refund request" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("button", { name: "Check request status" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry same request" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue refund request" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Details")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Reason", { exact: true })).toBeDisabled();
    expect(screen.getByRole("checkbox")).toBeDisabled();
  };
  it("a held POST and the check of its receipt are a send, never an unresolved result", async () => {
    const post = heldPost();
    mount(); await openForm(); submit();
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(1));
    expectSending();
    let list!: () => void;
    api.listRefunds.mockImplementationOnce(() => new Promise(done => { list = () => done({ items: [row()], nextCursor: null }); }));
    await act(async () => { post.answer(row()); });
    await waitFor(() => expect(list).toBeDefined());
    expectSending();
    await act(async () => { list(); });
    expect(await screen.findByText(/^A refund request exists/)).toHaveFocus();
  });
  it("a lost answer is said to be unresolved, and a held retry keeps saying so", async () => {
    const first = heldPost();
    mount(); await openForm(); submit();
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(1));
    await act(async () => { first.lose(new TypeError("Lost response")); });
    const retry = await screen.findByRole("button", { name: "Retry same request" });
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByRole("dialog")).toHaveTextContent(UNRESOLVED);
    expect(screen.getByRole("dialog")).not.toHaveTextContent("Sending your refund request…");
    expect(screen.getByRole("button", { name: "Continue refund request" })).toBeInTheDocument();
    const second = heldPost(); activate(retry);
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("dialog")).toHaveTextContent(UNRESOLVED);
    rows = [row()];
    await act(async () => { second.answer(row()); });
    expect(await screen.findByText(/^A refund request exists/)).toBeInTheDocument();
  });
  it("closing is refused while the POST is held; after a lost answer the same key and body are retried", async () => {
    const post = heldPost();
    mount(); await openForm(); submit();
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(1));
    for (const name of ["Cancel", "Close", "Close modal"]) fireEvent.click(screen.getByRole("button", { name }));
    expectSending();
    await act(async () => { post.lose(new TypeError("Lost response")); });
    const retry = await screen.findByRole("button", { name: "Retry same request" });
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled")); activate(retry);
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(2));
    expect(api.requestFullSubscriptionRefund.mock.calls[1]).toEqual(api.requestFullSubscriptionRefund.mock.calls[0]);
  });
  it("closing during the check of a receipt leaves the same command to continue", async () => {
    mount(); await openForm();
    api.requestFullSubscriptionRefund.mockImplementationOnce(async () => {
      api.listRefunds.mockImplementationOnce(() => new Promise(() => {}));
      return row();
    });
    submit();
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).not.toHaveAttribute("aria-disabled"));
    await waitFor(() => expect(api.listRefunds).toHaveBeenCalledTimes(4));
    expectSending();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue refund request" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(UNRESOLVED);
    expect(screen.getByLabelText("Details")).toHaveValue("Private detail held in memory");
    activate(screen.getByRole("button", { name: "Retry same request" }));
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(2));
    expect(api.requestFullSubscriptionRefund.mock.calls[1]).toEqual(api.requestFullSubscriptionRefund.mock.calls[0]);
  });
  it.each([
    ["INVALID_STATE", "A full refund is not available for this invoice. Your request was refused."],
    ["IDEMPOTENCY_CONFLICT", "Your request was refused, and this invoice has no active refund request."],
    ["CONFIRMATION_REQUIRED", "Your request was refused. Your details are kept"],
  ])("%s is said in the reader's words", async (code, text) => {
    api.requestFullSubscriptionRefund.mockRejectedValueOnce(denied(409, code));
    mount(); await openForm(); submit();
    expect(await screen.findByText(new RegExp(text))).toBeInTheDocument();
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/command|request key/i);
    expect(screen.getByRole("dialog")).not.toHaveTextContent(UNRESOLVED);
  });
  it.each([[429, "RATE_LIMITED"], [503, "POLICY_NOT_CONFIGURED"]])("%s %s refuses a first attempt: the next request has a new key", async (status, code) => {
    api.requestFullSubscriptionRefund.mockRejectedValueOnce(denied(status, code));
    mount(); await openForm(); submit();
    expect(await screen.findByText(/^Your request was refused\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry same request" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Details")).not.toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("checkbox")); submit();
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(2));
    const [first, second] = api.requestFullSubscriptionRefund.mock.calls;
    expect(second![2]).not.toBe(first![2]);
  });
  it.each([[429, "RATE_LIMITED"], [503, "POLICY_NOT_CONFIGURED"]])("%s %s on a retry of a lost answer keeps the key and body and stays unresolved", async (status, code) => {
    api.requestFullSubscriptionRefund.mockRejectedValueOnce(new TypeError("Lost response")).mockRejectedValueOnce(denied(status, code));
    mount(); await openForm(); submit();
    const retry = await screen.findByRole("button", { name: "Retry same request" });
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled")); activate(retry);
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(retry).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByRole("dialog")).toHaveTextContent(UNRESOLVED);
    expect(screen.getByLabelText("Details")).toHaveAttribute("readonly");
    activate(retry);
    await waitFor(() => expect(api.requestFullSubscriptionRefund).toHaveBeenCalledTimes(3));
    const [first, second, third] = api.requestFullSubscriptionRefund.mock.calls;
    expect(second).toEqual(first);
    expect(third).toEqual(first);
  });
});
