import { UnreadableAnswerError } from "./billing";
import { ForeignCompanyAnswerError } from "./tenants";

/** TAS-356 gateway DTOs, deliberately distinct from immutable invoice snapshots. */
export interface BillingBuyer {
  kind: "BUSINESS" | "CONSUMER";
  name: string;
  email: string;
  taxId?: string;
  address: { country: string; postalCode: string; city: string; line1: string; line2?: string };
}
export interface BillingProfile {
  tenantId: string;
  version: string;
  buyer?: BillingBuyer;
  configuredOptions: Array<{ currency: "EUR" | "USD"; paymentMethod: "PSP" | "WIRE" }>;
  policyUnavailable: boolean;
}
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Same ISO-control range rejected by InvoiceStore.text on the server. */
export const hasBillingControlCharacters = (value: string): boolean => Array.from(value).some((char) => { const code = char.charCodeAt(0); return code < 32 || (code >= 127 && code <= 159); });
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= max && !hasBillingControlCharacters(v);
export const billingProfileVersion = (v: unknown): v is string => typeof v === "string" && /^(0|[1-9][0-9]{0,18})$/.test(v);
export function validBillingBuyer(v: unknown): v is BillingBuyer {
  if (!record(v) || !record(v.address)) return false;
  const a = v.address;
  return (v.kind === "BUSINESS" || v.kind === "CONSUMER") && text(v.name, 200) && text(v.email, 254) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)
    && (v.taxId === undefined || text(v.taxId, 80)) && typeof a.country === "string" && /^[A-Z]{2}$/.test(a.country)
    && text(a.postalCode, 32) && text(a.city, 120) && text(a.line1, 200) && (a.line2 === undefined || text(a.line2, 200));
}
/** Copy only contract fields; no invoice, seller, or extra caller properties can reach HTTP. */
export function billingBuyerBody(v: BillingBuyer): BillingBuyer {
  if (!validBillingBuyer(v)) throw new TypeError("Check the billing details.");
  return { kind: v.kind, name: v.name, email: v.email, ...(v.taxId === undefined ? {} : { taxId: v.taxId }), address: {
    country: v.address.country, postalCode: v.address.postalCode, city: v.address.city, line1: v.address.line1,
    ...(v.address.line2 === undefined ? {} : { line2: v.address.line2 }),
  } };
}
export function toBillingProfile(v: unknown, tenantId: string): BillingProfile {
  if (!record(v) || typeof v.tenantId !== "string") throw new UnreadableAnswerError();
  if (v.tenantId !== tenantId) throw new ForeignCompanyAnswerError();
  if (!billingProfileVersion(v.version) || typeof v.policyUnavailable !== "boolean" || !Array.isArray(v.configuredOptions)
    || (v.buyer !== undefined && !validBillingBuyer(v.buyer))) throw new UnreadableAnswerError();
  const options = v.configuredOptions.map((o: unknown) => {
    if (!record(o) || (o.currency !== "EUR" && o.currency !== "USD") || (o.paymentMethod !== "PSP" && o.paymentMethod !== "WIRE")) throw new UnreadableAnswerError();
    return { currency: o.currency, paymentMethod: o.paymentMethod } as BillingProfile["configuredOptions"][number];
  });
  return { tenantId, version: v.version, ...(v.buyer === undefined ? {} : { buyer: billingBuyerBody(v.buyer as BillingBuyer) }), configuredOptions: options, policyUnavailable: v.policyUnavailable };
}
