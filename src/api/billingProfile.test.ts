import { describe, expect, it } from "vitest";
import { billingBuyerBody, toBillingProfile, validBillingBuyer } from "./billingProfile";
import { UnreadableAnswerError } from "./billing";
import { ForeignCompanyAnswerError } from "./tenants";
const buyer = { kind: "BUSINESS" as const, name: "Example", email: "billing@example.test", address: { country: "ES", postalCode: "28001", city: "Madrid", line1: "Example 1" } };
describe("billing profile DTOs", () => {
  it("keeps version zero without inventing buyer or market availability", () => {
    expect(toBillingProfile({ tenantId: "t", version: "0", configuredOptions: [], policyUnavailable: false }, "t")).toEqual({ tenantId: "t", version: "0", configuredOptions: [], policyUnavailable: false });
    expect(toBillingProfile({ tenantId: "t", version: "1", buyer, configuredOptions: [], policyUnavailable: true }, "t").buyer).toEqual(buyer);
  });
  it("rejects malformed, incomplete or foreign responses", () => {
    const base = { tenantId: "t", version: "1", buyer, configuredOptions: [], policyUnavailable: false };
    for (const change of [{ version: 1 }, { version: "01" }, { policyUnavailable: null }, { configuredOptions: null }, { buyer: { ...buyer, email: "bad" } }, { configuredOptions: [{ currency: "GBP", paymentMethod: "WIRE" }] }]) expect(() => toBillingProfile({ ...base, ...change }, "t")).toThrow(UnreadableAnswerError);
    expect(() => toBillingProfile(base, "other")).toThrow(ForeignCompanyAnswerError);
  });
  it("matches backend blank, control, length, email and optional-field validation; copies only contract fields", () => {
    for (const change of [{ name: " " }, { name: "a\u007fb" }, { email: "x@y" }, { taxId: "" }, { name: "a".repeat(201) }, { address: { ...buyer.address, country: "es" } }, { address: { ...buyer.address, line2: "" } }]) expect(validBillingBuyer({ ...buyer, ...change })).toBe(false);
    expect(billingBuyerBody({ ...buyer, secret: "drop", address: { ...buyer.address, secret: "drop" } } as typeof buyer)).toEqual(buyer);
  });
});
