import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Submit refund request" }));
beforeEach(() => {
  rows = [];
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  account = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.listRefunds.mockReset().mockImplementation(async () => ({ items: rows, nextCursor: null }));
  api.getTenant.mockReset().mockResolvedValue({ id: "company", ownerId: "owner" });
  api.requestFullSubscriptionRefund.mockReset().mockImplementation(async () => { const result = row(); rows = [result]; return result; });
});
afterEach(() => { cleanup(); client.clear(); account.clear(); vi.restoreAllMocks(); });

describe("full refund form", () => {
  it("requires reason, nonblank details and consent before any command", async () => {
    mount(); fireEvent.click(await screen.findByRole("button", { name: "Request full refund" }));
    const form = screen.getByRole("dialog").querySelector("form")!;
    await waitFor(() => expect(screen.getByRole("button", { name: "Submit refund request" })).not.toHaveAttribute("aria-disabled"));
    fireEvent.submit(form);
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
    expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual(["Choose a reason", "Billing error", "Service failure", "Mandatory refund"]);
    fireEvent.change(screen.getByLabelText("Reason", { exact: true }), { target: { value: "MANDATORY" } });
    fireEvent.change(screen.getByLabelText("Details"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("checkbox")); fireEvent.submit(form);
    expect(api.requestFullSubscriptionRefund).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Details")).toHaveAttribute("maxLength", "1000");
    expect(screen.queryByLabelText(/amount|payment id/i)).not.toBeInTheDocument();
  });
  it("updates from server history, distinguishes review from money returned, and focuses the result", async () => {
    mount(); await openForm(); submit();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.requestFullSubscriptionRefund).toHaveBeenCalledWith("company", { invoiceId: "invoice", reasonCode: "SERVICE_FAILURE", reason: "Private detail held in memory" }, expect.any(String));
    expect(screen.getByText(/Refund request received/)).toHaveTextContent("This is not approval or confirmation that money has been returned.");
    expect(screen.getByRole("region", { name: /^Refunds/ })).toHaveTextContent("requested");
    expect(screen.queryByRole("button", { name: "Request full refund" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Refund request received/)).toHaveFocus());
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
    expect(await screen.findByText(/A refund request was found/)).toBeInTheDocument();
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
