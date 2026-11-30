import { describe, expect, it } from "vitest";
import { WorkspaceClosedError } from "../../api/errors";
import { MockProblemError } from "../../api/mock/MockTenantServer";
import { ForeignCompanyAnswerError, type Tenant } from "../../api/tenants";
import {
  TOKEN_DISABLED_TEXT,
  TOKEN_FOREIGN_TEXT,
  TOKEN_INVALID_TEXT,
  TOKEN_NOT_CREATED_TEXT,
  TOKEN_UNAVAILABLE_TEXT,
  TOKEN_UNKNOWN_TEXT,
  TOKEN_UNSHOWABLE_TEXT,
  companyLineText,
  connectionItems,
  disconnectLabel,
  disconnectQuestion,
  disconnectRefusalText,
  disconnectRefusedStatus,
  disconnectedStatus,
  isLoneUnboundApp,
  joinItems,
  rowCompany,
  tenantTokenRefusal,
} from "./integrationText";

/*
 * The companies build's words for tokens and connections (TAS-509,
 * art-director's addendum rulings 2 and 3, DESIGN.md §5.9 «сборка B2B»).
 */

const NORTHWIND = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const INITECH = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b03";
const GONE = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b99";
const tenant = (id: string, name: string | null): Tenant =>
  ({ id, name, ownerId: "o", lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "1" }) as unknown as Tenant;
const tenants = [tenant(NORTHWIND, "Northwind"), tenant(INITECH, "Initech")];

const app = (tenantId: string | null) => ({
  appId: "4c7dd987-4192-4b58-a16c-55bb07c01a28",
  name: "Claude",
  host: "claude.ai",
  metadataUrl: null,
  scopes: ["read"],
  connectedAt: null,
  lastUsedAt: null,
  expiresAt: null,
  tenantId,
});

describe("the company line (addendum ruling 2)", () => {
  it("has four states, never blank and never all companies", () => {
    expect(companyLineText(rowCompany(NORTHWIND, tenants))).toBe("Company: Northwind");
    expect(companyLineText(rowCompany(NORTHWIND.toUpperCase(), tenants))).toBe("Company: Northwind");
    expect(companyLineText(rowCompany(GONE, tenants))).toBe("Company: One you can’t open");
    expect(companyLineText(rowCompany(NORTHWIND, null))).toBe("Company: Name not loaded");
    expect(companyLineText(rowCompany(null, tenants))).toBe("Company: Not stated");
    expect(companyLineText(rowCompany(null, null))).toBe("Company: Not stated");
    // A listed company without a name: the picker's stand-in.
    expect(companyLineText(rowCompany(NORTHWIND, [tenant(NORTHWIND, null)]))).toBe("Company: Unnamed company");
  });
});

describe("the app-wide Disconnect (addendum ruling 2)", () => {
  it("joins «A, B and C» with no serial comma", () => {
    expect(joinItems([])).toBe("");
    expect(joinItems(["A"])).toBe("A");
    expect(joinItems(["A", "B"])).toBe("A and B");
    expect(joinItems(["A", "B", "C"])).toBe("A, B and C");
  });

  it("names the named companies first in the server's order, then counts the rest by kind", () => {
    const companies = [
      rowCompany(null, tenants),
      rowCompany(INITECH, tenants),
      rowCompany(GONE, tenants),
      rowCompany(NORTHWIND, tenants),
      rowCompany(null, tenants),
    ];
    expect(connectionItems(companies)).toEqual(["Initech", "Northwind", "one in a company you can’t open", "2 that name no company"]);
    expect(connectionItems([rowCompany(NORTHWIND, null), rowCompany(INITECH, null)])).toEqual(["2 in companies whose names didn’t load"]);
    expect(connectionItems([rowCompany(GONE, tenants), rowCompany(GONE, tenants), rowCompany(NORTHWIND, null)])).toEqual([
      "2 in companies you can’t open",
      "one in a company whose name didn’t load",
    ]);
  });

  it("asks today's question only for an app's single row with no company", () => {
    expect(disconnectQuestion("Claude", [rowCompany(null, tenants)])).toBe(
      "Disconnect Claude? Its access will stop and it will need your permission to connect again.",
    );
    expect(disconnectQuestion("Claude", [rowCompany(NORTHWIND, tenants)])).toBe(
      "Disconnect Claude from every company? Its connection to Northwind stops at once, and it will need your permission to connect again.",
    );
    expect(disconnectQuestion("Claude", [rowCompany(GONE, tenants)])).toBe(
      "Disconnect Claude from every company? Its connection to a company you can’t open stops at once, and it will need your permission to connect again.",
    );
    expect(disconnectQuestion("Claude", [rowCompany(NORTHWIND, null)])).toBe(
      "Disconnect Claude from every company? Its connection to a company whose name didn’t load stops at once, and it will need your permission to connect again.",
    );
    expect(disconnectQuestion("Claude", [rowCompany(NORTHWIND, tenants), rowCompany(INITECH, tenants)])).toBe(
      "Disconnect Claude from every company? Taska can’t disconnect it from one company at a time, so both of its connections stop at once: Northwind and Initech. It will need your permission to connect again.",
    );
    expect(disconnectQuestion("Claude", [rowCompany(NORTHWIND, tenants), rowCompany(INITECH, tenants), rowCompany(null, tenants)])).toBe(
      "Disconnect Claude from every company? Taska can’t disconnect it from one company at a time, so all 3 of its connections stop at once: Northwind, Initech and one that names no company. It will need your permission to connect again.",
    );
  });

  it("names the trigger, the status and the refusal by whether the request reaches more than one row", () => {
    expect(isLoneUnboundApp([app(null)])).toBe(true);
    expect(isLoneUnboundApp([app(NORTHWIND)])).toBe(false);
    expect(isLoneUnboundApp([app(null), app(null)])).toBe(false);
    expect(disconnectLabel("Claude", true)).toBe("Disconnect Claude");
    expect(disconnectLabel("Claude", false)).toBe("Disconnect Claude from every company");
    expect(disconnectedStatus("Claude", true)).toBe("Claude was disconnected.");
    expect(disconnectedStatus("Claude", false)).toBe("Claude was disconnected from every company.");
    expect(disconnectRefusedStatus("Claude", true)).toBe("Could not confirm that Claude was disconnected.");
    expect(disconnectRefusedStatus("Claude", false)).toBe("Could not confirm that Claude was disconnected from every company.");
    expect(disconnectRefusalText("Claude", false)).toBe(
      "The server could not confirm that Claude was disconnected from every company. Refresh the list to check.",
    );
    expect(disconnectRefusalText("Claude", true)).toBe("The server could not confirm that Claude was disconnected. Refresh the list to check.");
  });
});

describe("the create's refusals (addendum ruling 3)", () => {
  const first: { retry: boolean; maxActiveTokens: number | null } = { retry: false, maxActiveTokens: 10 };
  const said = (error: unknown, context = first) => tenantTokenRefusal(error, context);
  const refusal = (status: number, code: string, retryAfter: number | null = null) =>
    new MockProblemError(status, code, `${code} in tenant words`, [], retryAfter);

  it("says nothing where the company closes, or the tab has left the answer's context", () => {
    for (const code of ["MEMBERSHIP_INACTIVE", "TENANT_MISMATCH", "TENANT_REQUIRED"]) expect(said(refusal(403, code))).toBeNull();
    expect(said(refusal(404, "TENANT_NOT_FOUND"))).toBeNull();
    expect(said(new WorkspaceClosedError())).toBeNull();
  });

  it("keeps the attempt open, with the same key, on an answer that never came, a 5xx, a 503 and a 429", () => {
    expect(said(new TypeError("Failed to fetch"))).toEqual({ text: TOKEN_UNKNOWN_TEXT, serverWords: null, open: true });
    expect(said(refusal(500, "INTERNAL"))).toEqual({ text: TOKEN_UNKNOWN_TEXT, serverWords: "INTERNAL in tenant words", open: true });
    expect(said(refusal(408, "TIMEOUT"))).toMatchObject({ text: TOKEN_UNKNOWN_TEXT, open: true });
    expect(said(refusal(503, "DEPENDENCY_UNAVAILABLE"))).toEqual({ text: TOKEN_UNAVAILABLE_TEXT, serverWords: null, open: true });
    expect(said(refusal(503, "POLICY_NOT_CONFIGURED"))).toMatchObject({ text: TOKEN_UNAVAILABLE_TEXT, open: true });
    expect(said(refusal(429, "RATE_LIMITED", 61))).toEqual({
      text: "Too many tokens were created recently. Try again in 2 minutes.",
      serverWords: null,
      open: true,
    });
    expect(said(refusal(429, "RATE_LIMITED", 30))?.text).toBe("Too many tokens were created recently. Try again in 1 minute.");
    expect(said(refusal(429, "RATE_LIMITED"))?.text).toBe("Too many tokens were created recently. Try again later.");
  });

  it("closes the attempt on a definitive refusal, in its own words and never the server's", () => {
    expect(said(refusal(403, "CAPABILITY_DISABLED"))).toEqual({ text: TOKEN_DISABLED_TEXT, serverWords: null, open: false });
    expect(said(refusal(400, "VALIDATION_FAILED"))?.text).toBe(TOKEN_INVALID_TEXT);
    expect(said(refusal(422, "QUOTA_EXCEEDED"))?.text).toBe(
      "Your account has reached its limit of 10 active tokens — every token you have counts, whatever its company. Revoke any one to create another.",
    );
    expect(said(refusal(422, "QUOTA_EXCEEDED"), { retry: false, maxActiveTokens: null })?.text).toBe(
      "Your account has reached its limit of active tokens — every token you have counts, whatever its company. Revoke any one to create another.",
    );
    for (const code of ["SESSION_REQUIRED", "SCOPE_DENIED", "MFA_REQUIRED"]) expect(said(refusal(403, code))?.text).toBe(TOKEN_NOT_CREATED_TEXT);
    expect(said(refusal(409, "IDEMPOTENCY_CONFLICT"))?.text).toBe(TOKEN_NOT_CREATED_TEXT);
    expect(said(refusal(401, "AUTHENTICATION_REQUIRED"))).toEqual({ text: TOKEN_NOT_CREATED_TEXT, serverWords: null, open: false });
  });

  it("does not say «not created» on a retry for the refusals the server checks before its replay", () => {
    const retry = { retry: true, maxActiveTokens: 10 };
    for (const [status, code] of [
      [403, "SESSION_REQUIRED"],
      [403, "SCOPE_DENIED"],
      [403, "MFA_REQUIRED"],
      [401, "AUTHENTICATION_REQUIRED"],
    ] as const) {
      expect(said(refusal(status, code), retry)).toEqual({ text: TOKEN_UNKNOWN_TEXT, serverWords: null, open: true });
      expect(said(refusal(status, code))?.text).toBe(TOKEN_NOT_CREATED_TEXT);
    }
    expect(said(refusal(403, "CAPABILITY_DISABLED"), retry)?.text).toBe(TOKEN_DISABLED_TEXT);
  });

  it("splits 409 INVALID_STATE by whether the send was a retry of an unanswered one", () => {
    expect(said(refusal(409, "INVALID_STATE"))).toEqual({ text: TOKEN_NOT_CREATED_TEXT, serverWords: null, open: false });
    expect(said(refusal(409, "INVALID_STATE"), { retry: true, maxActiveTokens: 10 })).toEqual({
      text: TOKEN_UNSHOWABLE_TEXT,
      serverWords: null,
      open: false,
    });
  });

  it("drops the value of an answer naming another company", () => {
    expect(said(new ForeignCompanyAnswerError())).toEqual({ text: TOKEN_FOREIGN_TEXT, serverWords: null, open: false });
  });
});
