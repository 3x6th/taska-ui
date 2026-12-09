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
  disconnectElsewhere,
  disconnectLabel,
  disconnectQuestion,
  disconnectRefusalText,
  disconnectEnds,
  disconnectRefusedStatus,
  disconnectScope,
  disconnectedStatus,
  offersDisconnect,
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

describe("Disconnect (addendum ruling 2; DESIGN.md §4.56 S11, TAS-562)", () => {
  it("asks today's question when no row of the app names a company, and the company-less rows' own among company rows", () => {
    expect(disconnectQuestion("Claude", { kind: "lone" })).toBe(
      "Disconnect Claude? Its access will stop and it will need your permission to connect again.",
    );
    expect(disconnectQuestion("Claude", { kind: "unbound", plural: false })).toBe(
      "Disconnect Claude’s connection that names no company? Only that connection stops — its connections in companies stay.",
    );
    expect(disconnectQuestion("Claude", { kind: "unbound", plural: true })).toBe(
      "Disconnect Claude’s connections that name no company? Only those stop — its connections in companies stay.",
    );
  });

  it("asks about the row's own company for a row that names one (TAS-556: `?tenantId=`)", () => {
    const rows = [app(NORTHWIND), app(INITECH)];
    expect(disconnectScope(rows[0], rows, rowCompany(NORTHWIND, tenants))).toEqual({ kind: "company", item: "Northwind" });
    expect(disconnectQuestion("Claude", { kind: "company", item: "Northwind" })).toBe(
      "Disconnect Claude from Northwind? Its access there stops at once, and it will need your permission to connect again.",
    );
    expect(disconnectScope(app(GONE), [app(GONE)], rowCompany(GONE, tenants))).toEqual({ kind: "company", item: "a company you can’t open" });
    expect(disconnectScope(app(NORTHWIND), [app(NORTHWIND)], rowCompany(NORTHWIND, null))).toEqual({
      kind: "company",
      item: "a company whose name didn’t load",
    });
  });

  it("is lone when no row of the app names a company, else unbound — plural for two or more company-less rows", () => {
    const none = rowCompany(null, tenants);
    expect(disconnectScope(app(null), [app(null)], none)).toEqual({ kind: "lone" });
    expect(disconnectScope(app(null), [app(null), app(null)], none)).toEqual({ kind: "lone" });
    expect(disconnectScope(app(null), [app(null), app(NORTHWIND)], none)).toEqual({ kind: "unbound", plural: false });
    expect(disconnectScope(app(null), [app(null), app(NORTHWIND), app(null)], none)).toEqual({ kind: "unbound", plural: true });
  });

  it("ends the pressed company's row alone, and only the app's company-less rows otherwise", () => {
    const northwind = app(NORTHWIND);
    const company = { kind: "company", item: "Northwind" } as const;
    expect(disconnectEnds(company, northwind, app(NORTHWIND))).toBe(true);
    expect(disconnectEnds(company, northwind, app(INITECH))).toBe(false);
    expect(disconnectEnds(company, northwind, app(null))).toBe(false);
    for (const scope of [{ kind: "lone" } as const, { kind: "unbound", plural: false } as const]) {
      expect(disconnectEnds(scope, app(null), app(null))).toBe(true);
      expect(disconnectEnds(scope, app(null), app(INITECH))).toBe(false);
      expect(disconnectEnds(scope, app(null), { ...app(null), appId: "another" })).toBe(false);
    }
  });

  it("offers Disconnect on a company-less row everywhere, and on a company's row only in that company's own Settings", () => {
    expect(offersDisconnect(app(null), "settings", NORTHWIND)).toBe(true);
    expect(offersDisconnect(app(null), "account", null)).toBe(true);
    expect(offersDisconnect(app(null), "account", NORTHWIND)).toBe(true);
    expect(offersDisconnect(app(NORTHWIND), "settings", NORTHWIND)).toBe(true);
    // By id, without case.
    expect(offersDisconnect(app(NORTHWIND), "settings", NORTHWIND.toUpperCase())).toBe(true);
    expect(offersDisconnect(app(NORTHWIND), "settings", INITECH)).toBe(false);
    expect(offersDisconnect(app(NORTHWIND), "settings", null)).toBe(false);
    // `/account` never, whatever session the tab holds.
    expect(offersDisconnect(app(NORTHWIND), "account", NORTHWIND)).toBe(false);
    expect(offersDisconnect(app(NORTHWIND), "account", null)).toBe(false);
  });

  it("says where a row this page can't end is ended (S11(b))", () => {
    expect(disconnectElsewhere(rowCompany(NORTHWIND, tenants), "settings")).toEqual({
      before: "To disconnect it, ",
      link: "switch to Northwind",
      after: ".",
    });
    expect(disconnectElsewhere(rowCompany(NORTHWIND, tenants), "account")).toEqual({
      before: "To disconnect it, ",
      link: "open Northwind",
      after: ".",
    });
    expect(disconnectElsewhere(rowCompany(GONE, tenants), "account")).toEqual({
      before: "It can be disconnected only from inside its company, which you can’t open.",
      link: null,
      after: "",
    });
    expect(disconnectElsewhere(rowCompany(NORTHWIND, null), "settings")).toEqual({
      before: "It can be disconnected only from inside its company.",
      link: null,
      after: "",
    });
  });

  it("names the trigger, the status and the refusal by what the request ends", () => {
    const lone = { kind: "lone" } as const;
    const one = { kind: "unbound", plural: false } as const;
    const many = { kind: "unbound", plural: true } as const;
    const company = { kind: "company", item: "Northwind" } as const;
    expect(disconnectLabel("Claude", lone)).toBe("Disconnect Claude");
    expect(disconnectLabel("Claude", one)).toBe("Disconnect Claude’s connection that names no company");
    expect(disconnectLabel("Claude", many)).toBe("Disconnect Claude’s connections that name no company");
    expect(disconnectLabel("Claude", company)).toBe("Disconnect Claude from Northwind");
    expect(disconnectedStatus("Claude", lone)).toBe("Claude was disconnected.");
    expect(disconnectedStatus("Claude", one)).toBe("Claude’s connection that names no company was disconnected.");
    expect(disconnectedStatus("Claude", many)).toBe("Claude’s connections that name no company were disconnected.");
    expect(disconnectedStatus("Claude", company)).toBe("Claude was disconnected from Northwind.");
    expect(disconnectRefusedStatus("Claude", lone)).toBe("Could not confirm that Claude was disconnected.");
    expect(disconnectRefusedStatus("Claude", one)).toBe("Could not confirm that Claude’s connection that names no company was disconnected.");
    expect(disconnectRefusedStatus("Claude", many)).toBe("Could not confirm that Claude’s connections that name no company were disconnected.");
    expect(disconnectRefusedStatus("Claude", company)).toBe("Could not confirm that Claude was disconnected from Northwind.");
    expect(disconnectRefusalText("Claude", one)).toBe(
      "The server could not confirm that Claude’s connection that names no company was disconnected. Refresh the list to check.",
    );
    expect(disconnectRefusalText("Claude", company)).toBe(
      "The server could not confirm that Claude was disconnected from Northwind. Refresh the list to check.",
    );
    expect(disconnectRefusalText("Claude", lone)).toBe("The server could not confirm that Claude was disconnected. Refresh the list to check.");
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
