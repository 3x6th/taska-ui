import type { BillingBuyer } from "../billingProfile";

/** Explicit invoice-command input for successful tests, never a server default. */
export const TEST_BILLING_BUYER: BillingBuyer = {
  kind: "BUSINESS", name: "Example Buyer", email: "billing@example.test",
  address: { country: "ES", postalCode: "28001", city: "Madrid", line1: "Example Street 1" },
};
