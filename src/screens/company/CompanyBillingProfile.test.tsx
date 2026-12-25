import { MemoryRouter, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingProfile } from "../../api/billingProfile";
import { CompanyBillingProfile } from "./CompanyBillingProfile";
const api = vi.hoisted(() => ({ getBillingProfile: vi.fn(), putBillingProfile: vi.fn() }));
vi.mock("../../api/client", () => ({ taskaApi: api }));
const buyer = { kind: "BUSINESS" as const, name: "Example", email: "billing@example.test", address: { country: "ES", postalCode: "28001", city: "Madrid", line1: "Example 1" } };
const saved: BillingProfile = { tenantId: "t", version: "1", buyer, configuredOptions: [{ currency: "EUR", paymentMethod: "PSP" }], policyUnavailable: false };
const absent: BillingProfile = { tenantId: "t", version: "0", configuredOptions: [], policyUnavailable: false };
const problem = (status: number, code: string) => Object.assign(new Error("Request refused"), { status, code, requestId: "example-request" });
function mount(key = "t") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={queryClient}><CompanyBillingProfile companyId={key} key={key} /></QueryClientProvider>);
  return { ...view, queryClient, changeCompany: (id: string) => view.rerender(<QueryClientProvider client={queryClient}><CompanyBillingProfile companyId={id} key={id} /></QueryClientProvider>) };
}
async function open(edit = true) {
  fireEvent.click(screen.getByRole("button", { name: "View billing details" }));
  const button = await screen.findByRole("button", { name: /^(Edit|Add) billing details$/ });
  if (edit) fireEvent.click(button);
}
beforeEach(() => { vi.resetAllMocks(); api.getBillingProfile.mockImplementation(async () => ({ ...saved, version: api.putBillingProfile.mock.calls.length > 0 ? "2" : "1" })); api.putBillingProfile.mockResolvedValue({ ...saved, version: "2" }); });
describe("private billing details group", () => {
  it("does not read until opened, focuses type, validates actual server email rules and preserves cancelled data", async () => {
    mount(); expect(api.getBillingProfile).not.toHaveBeenCalled(); await open();
    expect(screen.getByLabelText("Buyer type")).toHaveFocus();
    fireEvent.change(screen.getByLabelText("Billing email"), { target: { value: "x@y" } }); fireEvent.blur(screen.getByLabelText("Billing email"));
    expect(screen.getByLabelText("Billing email")).toHaveAttribute("aria-invalid", "true");
    fireEvent.submit(screen.getByRole("form")); expect(api.putBillingProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("billing@example.test", { exact: true })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Billing details" })).toHaveFocus();
  });
  it("sends first-write zero and re-reads current data even if an old receipt was returned", async () => {
    api.getBillingProfile.mockResolvedValueOnce(absent).mockResolvedValueOnce({ ...saved, version: "3", buyer: { ...buyer, name: "Other tab" } });
    api.putBillingProfile.mockResolvedValueOnce(saved);
    mount(); await open();
    const values: Record<string, string> = { "Buyer type": "BUSINESS", Name: "Example", "Billing email": buyer.email, Country: "ES", "Postal code": "28001", City: "Madrid", "Address line 1": "Example 1" };
    for (const [label, value] of Object.entries(values)) fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
    fireEvent.submit(screen.getByRole("form"));
    expect(await screen.findByText("Other tab", { exact: true })).toBeVisible();
    expect(api.putBillingProfile).toHaveBeenCalledWith("t", buyer, "0", expect.any(String));
    expect(api.getBillingProfile).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Example", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByText("These billing details were changed again after your save. The current details are shown.")).toBeVisible();
  });
  it("keeps exact original intent across network loss and another refusal; permits explicit current read", async () => {
    api.putBillingProfile.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockRejectedValueOnce(problem(400, "VALIDATION_FAILED")).mockResolvedValueOnce({ ...saved, version: "2" });
    mount(); await open(); fireEvent.submit(screen.getByRole("form"));
    await screen.findByRole("button", { name: "Retry this save" });
    expect(screen.getByLabelText("Name", { exact: true })).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", { name: "Retry this save" }));
    await waitFor(() => expect(api.putBillingProfile).toHaveBeenCalledTimes(2));
    await screen.findByText(/original save is still unconfirmed/);
    fireEvent.click(screen.getByRole("button", { name: "Retry this save" }));
    await screen.findByText("Billing details saved for future invoices.");
    expect(api.putBillingProfile.mock.calls[0]).toEqual(api.putBillingProfile.mock.calls[1]);
    expect(api.putBillingProfile.mock.calls[0]).toEqual(api.putBillingProfile.mock.calls[2]);
  });
  it("keeps draft on conflict and never automatically overwrites; reload explicitly discards it", async () => {
    api.putBillingProfile.mockRejectedValueOnce(problem(412, "VERSION_CONFLICT"));
    mount(); await open(); fireEvent.change(screen.getByLabelText("Name", { exact: true }), { target: { value: "Draft name" } }); fireEvent.submit(screen.getByRole("form"));
    await screen.findByRole("button", { name: "Reload current details" });
    expect(screen.getByLabelText("Name", { exact: true })).toHaveValue("Draft name");
    fireEvent.submit(screen.getByRole("form")); expect(api.putBillingProfile).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Reload current details" }));
    expect(await screen.findByText("Example", { exact: true })).toBeVisible();
  });
  it("clears private data on forbidden save without showing the draft or edit controls", async () => {
    api.putBillingProfile.mockRejectedValueOnce(problem(403, "OWNER_REQUIRED"));
    mount(); await open(); fireEvent.submit(screen.getByRole("form"));
    await screen.findByText(/no longer available/);
    expect(screen.queryByRole("form")).not.toBeInTheDocument(); expect(screen.queryByText(buyer.email)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit billing details" })).not.toBeInTheDocument();
  });
  it("keeps market unavailability independent of saved profile and allows recovering from an unavailable PUT", async () => {
    api.getBillingProfile.mockResolvedValue({ ...saved, policyUnavailable: true, configuredOptions: [] });
    api.putBillingProfile.mockRejectedValueOnce(problem(503, "DEPENDENCY_UNAVAILABLE"));
    mount(); await open(); expect(screen.getByText(/current market rules could not be loaded/)).toBeVisible();
    fireEvent.submit(screen.getByRole("form")); await screen.findByRole("button", { name: "Retry this save" });
    fireEvent.click(screen.getByRole("button", { name: "Reload current details" }));
    expect(await screen.findByRole("button", { name: "Edit billing details" })).toBeVisible();
  });
  it("discards drafts and late successful reads/writes when a different company replaces the group", async () => {
    let resolve!: (p: BillingProfile) => void;
    api.putBillingProfile.mockImplementationOnce(() => new Promise<BillingProfile>((done) => { resolve = done; }));
    const view = mount(); await open(); fireEvent.submit(screen.getByRole("form"));
    view.changeCompany("new");
    await act(async () => resolve({ ...saved, version: "2" }));
    expect(screen.getByRole("button", { name: "View billing details" })).toBeVisible();
    expect(screen.queryByText(buyer.email)).not.toBeInTheDocument(); expect(screen.queryByText(/saved for future invoices/)).not.toBeInTheDocument();
    expect(view.queryClient.getQueryCache().getAll()).toHaveLength(0);
  });
  for (const [label, stale] of [
    ["lower version", { ...saved, version: "1" }],
    ["contradictory equal version", { ...saved, version: "2", buyer: { ...buyer, name: "Contradictory" } }],
  ] as const) it(`rejects a ${label} after PUT and on a subsequent retry, then recovers with verified data`, async () => {
    api.getBillingProfile.mockReset().mockResolvedValueOnce(saved).mockResolvedValueOnce(stale).mockResolvedValueOnce(stale).mockResolvedValue({ ...saved, version: "2" });
    mount(); await open(); fireEvent.submit(screen.getByRole("form"));
    await screen.findByText("The saved billing details could not be verified. Reload the current details to try again.");
    expect(screen.queryByRole("button", { name: "Edit billing details" })).not.toBeInTheDocument();
    expect(screen.queryByText("Billing details saved for future invoices.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try loading again" }));
    await waitFor(() => expect(api.getBillingProfile).toHaveBeenCalledTimes(3));
    expect(screen.queryByRole("button", { name: "Edit billing details" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try loading again" }));
    await screen.findByRole("button", { name: "Edit billing details" });
    fireEvent.click(screen.getByRole("button", { name: "Edit billing details" }));
    fireEvent.submit(screen.getByRole("form"));
    await waitFor(() => expect(api.putBillingProfile).toHaveBeenCalledTimes(2));
    expect(api.putBillingProfile.mock.calls[1]?.[2]).toBe("2");
  });

  it("ignores a PUT resolving after navigation inside the same live SPA document", async () => {
    let release!: (value: BillingProfile) => void;
    api.putBillingProfile.mockImplementationOnce(() => new Promise<BillingProfile>((resolve) => { release = resolve; }));
    const client = new QueryClient();
    function RoutedProfile() {
      const { companyId = "t" } = useParams();
      const navigate = useNavigate();
      return <><button onClick={() => navigate("/company/next")} type="button">Switch company in SPA</button><CompanyBillingProfile key={companyId} companyId={companyId} /></>;
    }
    const sameDocument = document.documentElement;
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/company/t"]}><Routes><Route path="/company/:companyId" element={<RoutedProfile />} /></Routes></MemoryRouter></QueryClientProvider>);
    await open(); fireEvent.submit(screen.getByRole("form"));
    await waitFor(() => expect(release).toBeTypeOf("function"));
    fireEvent.click(screen.getByRole("button", { name: "Switch company in SPA" }));
    expect(screen.getByRole("button", { name: "View billing details" })).toBeVisible();
    await act(async () => release({ ...saved, version: "2" }));
    expect(document.documentElement).toBe(sameDocument);
    expect(screen.queryByText(buyer.email)).not.toBeInTheDocument();
    expect(screen.queryByText("Billing details saved for future invoices.")).not.toBeInTheDocument();
    expect(api.getBillingProfile).toHaveBeenCalledTimes(1);
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    client.clear();
  });

  for (const [label, failure, applied] of [
    ["503", problem(503, "DEPENDENCY_UNAVAILABLE"), false],
    ["412", problem(412, "VERSION_CONFLICT"), false],
    ["lost reply before persistence", new TypeError("Failed to fetch"), false],
    ["lost reply after persistence", new TypeError("Failed to fetch"), true],
  ] as const) it(`never treats the previous success as confirmation of the next command after ${label} and reload`, async () => {
    const first = { ...saved, version: "2" };
    const second = { ...saved, version: "3", buyer: { ...buyer, name: "Second buyer" } };
    api.getBillingProfile.mockReset().mockResolvedValueOnce(saved).mockResolvedValueOnce(first).mockResolvedValue(applied ? second : first);
    api.putBillingProfile.mockReset().mockResolvedValueOnce(first).mockRejectedValueOnce(failure);
    mount(); await open(); fireEvent.submit(screen.getByRole("form"));
    await screen.findByText("Billing details saved for future invoices.");
    fireEvent.click(screen.getByRole("button", { name: "Edit billing details" }));
    fireEvent.change(screen.getByLabelText("Name", { exact: true }), { target: { value: "Second buyer" } });
    fireEvent.submit(screen.getByRole("form"));
    await screen.findByRole("button", { name: "Reload current details" });
    expect(screen.queryByText("Billing details saved for future invoices.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload current details" }));
    await screen.findByRole("button", { name: "Edit billing details" });
    expect(screen.getByText(applied ? "Second buyer" : "Example", { exact: true })).toBeVisible();
    expect(screen.queryByText("Billing details saved for future invoices.")).not.toBeInTheDocument();
    expect(screen.queryByText("These billing details were changed again after your save. The current details are shown.")).not.toBeInTheDocument();
    expect(api.putBillingProfile).toHaveBeenCalledTimes(2);
  });
  it("retains the verified version floor when a second command fails and repeated reloads are stale", async () => {
    const first = { ...saved, version: "2" };
    api.getBillingProfile.mockReset().mockResolvedValueOnce(saved).mockResolvedValueOnce(first).mockResolvedValueOnce(saved).mockResolvedValueOnce(saved).mockResolvedValue(first);
    api.putBillingProfile.mockReset().mockResolvedValueOnce(first).mockRejectedValueOnce(problem(503, "DEPENDENCY_UNAVAILABLE"));
    mount(); await open(); fireEvent.submit(screen.getByRole("form"));
    await screen.findByText("Billing details saved for future invoices.");
    fireEvent.click(screen.getByRole("button", { name: "Edit billing details" }));
    fireEvent.change(screen.getByLabelText("Name", { exact: true }), { target: { value: "Unconfirmed buyer" } });
    fireEvent.submit(screen.getByRole("form"));
    fireEvent.click(await screen.findByRole("button", { name: "Reload current details" }));
    await screen.findByText("Billing details could not be loaded.");
    expect(screen.queryByRole("button", { name: "Edit billing details" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try loading again" }));
    await waitFor(() => expect(api.getBillingProfile).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(screen.getByRole("button", { name: "Try loading again" })).not.toHaveAttribute("aria-disabled"));
    expect(screen.queryByRole("button", { name: "Edit billing details" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try loading again" }));
    await screen.findByRole("button", { name: "Edit billing details" });
    expect(screen.getByText("Example", { exact: true })).toBeVisible();
    expect(screen.queryByText("Billing details saved for future invoices.")).not.toBeInTheDocument();
  });

  it("a new profile starts with nothing chosen; Save is never dimmed, names every reason and focuses the first invalid field", async () => {
    api.getBillingProfile.mockReset().mockResolvedValue(absent);
    mount(); await open();
    const kind = screen.getByLabelText("Buyer type");
    expect(kind).toHaveValue(""); expect(kind).toHaveDisplayValue("Choose a buyer type");
    expect(screen.getByRole("option", { name: "Choose a buyer type" })).toBeDisabled();
    expect(screen.getByLabelText("Country")).toHaveDisplayValue("Choose a country");
    expect(screen.getByRole("option", { name: "Choose a country" })).toBeDisabled();
    const save = screen.getByRole("button", { name: "Save billing details" });
    expect(save).not.toHaveAttribute("aria-disabled"); expect(save).not.toHaveClass("is-unavailable"); expect(save).toHaveClass("secondary-button");
    save.focus(); fireEvent.click(save);
    expect(kind).toHaveFocus(); expect(kind).toHaveAccessibleDescription("Choose a buyer type.");
    expect(screen.getByLabelText("Country")).toHaveAccessibleDescription("Choose a country.");
    expect(screen.getByLabelText("Name", { exact: true })).toHaveAccessibleDescription("Enter name.");
    fireEvent.change(kind, { target: { value: "CONSUMER" } });
    fireEvent.change(screen.getByLabelText("Name", { exact: true }), { target: { value: "Example" } });
    fireEvent.change(screen.getByLabelText("Billing email"), { target: { value: buyer.email } });
    fireEvent.click(save);
    expect(screen.getByLabelText("Country")).toHaveFocus();
    expect(api.putBillingProfile).not.toHaveBeenCalled();
  });
  it("Country lists names, never an alias; the view prints the name", async () => {
    mount(); await open(false);
    expect(screen.getByText("Example 1, 28001, Madrid, Spain")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit billing details" }));
    expect(screen.getByLabelText("Buyer type")).toHaveValue("BUSINESS");
    expect(screen.getByLabelText("Country")).toHaveDisplayValue("Spain");
    expect(screen.getByRole("option", { name: "United Kingdom" })).toHaveValue("GB");
    expect(screen.queryByRole("option", { name: "UK" })).not.toBeInTheDocument();
  });
  it("a saved code outside the list stays as its own option, also after another choice", async () => {
    api.getBillingProfile.mockReset().mockResolvedValue({ ...saved, buyer: { ...buyer, address: { ...buyer.address, country: "XQ" } } });
    mount(); await open();
    expect(screen.getByLabelText("Country")).toHaveDisplayValue("XQ");
    fireEvent.change(screen.getByLabelText("Country"), { target: { value: "ES" } });
    expect(screen.getByRole("option", { name: "XQ" })).toBeEnabled();
  });
  it("503 POLICY_NOT_CONFIGURED is a definite refusal: the draft stays editable and the next save is a new command", async () => {
    api.putBillingProfile.mockRejectedValueOnce(problem(503, "POLICY_NOT_CONFIGURED"));
    mount(); await open();
    fireEvent.change(screen.getByLabelText("Name", { exact: true }), { target: { value: "Draft name" } });
    fireEvent.submit(screen.getByRole("form"));
    await screen.findByText("Billing details can't be saved for this company yet. Nothing was changed.");
    expect(screen.queryByRole("button", { name: "Retry this save" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reload current details" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Name", { exact: true })).toHaveValue("Draft name");
    expect(screen.getByLabelText("Name", { exact: true })).not.toHaveAttribute("readonly");
    fireEvent.change(screen.getByLabelText("Name", { exact: true }), { target: { value: "Second draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save billing details" }));
    await waitFor(() => expect(api.putBillingProfile).toHaveBeenCalledTimes(2));
    const [first, second] = api.putBillingProfile.mock.calls;
    expect(second?.[1]).toMatchObject({ name: "Second draft" }); expect(second?.[3]).not.toBe(first?.[3]);
    await screen.findByText("Billing details saved for future invoices.");
  });
  it("503 POLICY_NOT_CONFIGURED on the retry of a lost save leaves the original unconfirmed", async () => {
    api.putBillingProfile.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockRejectedValueOnce(problem(503, "POLICY_NOT_CONFIGURED"));
    mount(); await open(); fireEvent.submit(screen.getByRole("form"));
    fireEvent.click(await screen.findByRole("button", { name: "Retry this save" }));
    await screen.findByText(/original save is still unconfirmed/);
    expect(screen.getByRole("button", { name: "Retry this save" })).toBeVisible();
    expect(screen.queryByText(/Nothing was changed/)).not.toBeInTheDocument();
  });
  it("a read refused while ownership moves says so; opening keeps focus in the group", async () => {
    let refuse!: (error: unknown) => void;
    api.getBillingProfile.mockReset().mockImplementationOnce(() => new Promise((_resolve, reject) => { refuse = reject; }));
    mount();
    const view = screen.getByRole("button", { name: "View billing details" });
    view.focus(); fireEvent.click(view);
    expect(screen.getByRole("heading", { name: "Billing details" })).toHaveFocus();
    await act(async () => refuse(problem(409, "OWNERSHIP_TRANSFER_PENDING")));
    expect(screen.getByText("The company's owner is changing. Reopen Billing after the transfer finishes.")).toBeVisible();
    expect(screen.queryByText("Billing details could not be loaded.")).not.toBeInTheDocument();
  });
});
