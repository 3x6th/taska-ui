import { refusalCode, refusalRetryAfter, apiErrorFacts, isWorkspaceClosed } from "../../api/errors";
import { ForeignCompanyAnswerError, type Tenant } from "../../api/tenants";
import type { ConnectedApp } from "../../domain/types";

/*
 * The companies build's words for the reader's own integrations (TAS-509,
 * art-director's pre-build ruling and its addendum, which wins where they
 * differ; DESIGN.md §5.9 «Access tokens — сборка B2B» and «Connected apps —
 * сборка B2B», §4.45; §4.56 S11): which company a token or a connection works
 * in, where it can be disconnected and what Disconnect asks, and the create's
 * refusals. Pure, so the
 * words are pinned by unit tests rather than by whichever screen draws them.
 */

/** What a row can say about its company — from the account's company list, read in full (`readAllTenants`), or not read. */
export type RowCompany =
  | { kind: "named"; name: string }
  /** The id is not in a list read in full: suspended, removed, deleted — the list does not say which (guard N2). */
  | { kind: "unopenable" }
  /** The list could not be read: no name is guessed. */
  | { kind: "unloaded" }
  /** The answer named no company — every row on today's gateway (asks K3, K5). */
  | { kind: "none" };

/** The picker's stand-in for a company whose name the list left blank (§4.33). */
const UNNAMED = "Unnamed company";

/** `tenants` is the account's list as read in full, or `null` when it could not be read. */
export function rowCompany(tenantId: string | null, tenants: readonly Tenant[] | null): RowCompany {
  if (tenantId === null) return { kind: "none" };
  if (tenants === null) return { kind: "unloaded" };
  const tenant = tenants.find((item) => item.id.toLowerCase() === tenantId.toLowerCase());
  return tenant ? { kind: "named", name: tenant.name ?? UNNAMED } : { kind: "unopenable" };
}

/**
 * The row's company line (addendum ruling 2): never blank, never «All
 * companies», and the tab's own company is not marked.
 */
export function companyLineText(company: RowCompany): string {
  switch (company.kind) {
    case "named":
      return `Company: ${company.name}`;
    case "unopenable":
      return "Company: One you can’t open";
    case "unloaded":
      return "Company: Name not loaded";
    case "none":
      return "Company: Not stated";
  }
}

/** One row's company inside a sentence: its name, or what stands for one. */
function oneItem(company: RowCompany): string {
  switch (company.kind) {
    case "named":
      return company.name;
    case "unopenable":
      return "a company you can’t open";
    case "unloaded":
      return "a company whose name didn’t load";
    case "none":
      return "no company";
  }
}

/**
 * What one Disconnect ends (TAS-556; DESIGN.md §4.56 S11, TAS-562). A row that
 * names a company is disconnected there alone (`company`, its `item` the row's
 * company as a sentence names it) — sent with `?tenantId=`, which only that
 * company's own session may do. A row that names none goes by
 * `…/without-tenant` (develop `55021b13`), which ends the app's connections
 * that name no company and nothing else: TAS-414's words when no row of the
 * app names a company (`lone`), else `unbound` — «its connections in
 * companies stay» — `plural` when two or more rows of the app name none.
 */
export type DisconnectScope = { kind: "lone" } | { kind: "unbound"; plural: boolean } | { kind: "company"; item: string };

/** The scope of `row`'s Disconnect; `rows` are every row of its app, `company` the row's own. */
export function disconnectScope(row: ConnectedApp, rows: readonly ConnectedApp[], company: RowCompany): DisconnectScope {
  if (row.tenantId !== null) return { kind: "company", item: oneItem(company) };
  if (rows.every((item) => item.tenantId === null)) return { kind: "lone" };
  return { kind: "unbound", plural: rows.filter((item) => item.tenantId === null).length > 1 };
}

/** Whether a row leaves with a Disconnect of `pressed` in `scope`: the pressed company's row alone, else every row of the app that names no company. */
export function disconnectEnds(scope: DisconnectScope, pressed: ConnectedApp, row: ConnectedApp): boolean {
  if (row.appId !== pressed.appId) return false;
  return scope.kind === "company" ? row.tenantId === pressed.tenantId : row.tenantId === null;
}

/**
 * Whether this page may offer Disconnect on `row` (§4.56 S11): a row that
 * names no company everywhere; a company's row only in that company's own
 * Settings — `tabCompanyId`, the tab's company, compared by id without case —
 * since the server ends it only from that company's session; on `/account`
 * none, whatever session the tab holds.
 */
export function offersDisconnect(row: ConnectedApp, placement: "settings" | "account", tabCompanyId: string | null): boolean {
  if (row.tenantId === null) return true;
  return placement === "settings" && tabCompanyId !== null && row.tenantId.toLowerCase() === tabCompanyId.toLowerCase();
}

/**
 * The row's last line where this page cannot end it (§4.56 S11(b)): where to
 * go instead — `link` the words that link to the company's Connected apps,
 * between `before` and `after` — or, with no company to open, why not.
 */
export interface DisconnectElsewhere {
  before: string;
  link: string | null;
  after: string;
}

export function disconnectElsewhere(company: RowCompany, placement: "settings" | "account"): DisconnectElsewhere {
  switch (company.kind) {
    case "named":
      return { before: "To disconnect it, ", link: `${placement === "account" ? "open" : "switch to"} ${company.name}`, after: "." };
    case "unopenable":
      return { before: "It can be disconnected only from inside its company, which you can’t open.", link: null, after: "" };
    case "unloaded":
    case "none":
      return { before: "It can be disconnected only from inside its company.", link: null, after: "" };
  }
}

/** «{App}’s connection that names no company» — or, plural, «connections that name». */
const unboundRows = (app: string, plural: boolean) =>
  plural ? `${app}’s connections that name no company` : `${app}’s connection that names no company`;

/** The question Disconnect asks (addendum ruling 2(a); TAS-556 for one company; §4.56 S11 for `unbound`). */
export function disconnectQuestion(app: string, scope: DisconnectScope): string {
  if (scope.kind === "lone") {
    return `Disconnect ${app}? Its access will stop and it will need your permission to connect again.`;
  }
  if (scope.kind === "company") {
    return `Disconnect ${app} from ${scope.item}? Its access there stops at once, and it will need your permission to connect again.`;
  }
  return scope.plural
    ? `Disconnect ${unboundRows(app, true)}? Only those stop — its connections in companies stay.`
    : `Disconnect ${unboundRows(app, false)}? Only that connection stops — its connections in companies stay.`;
}

/** Disconnect's accessible name (addendum 2(b), §4.56 S11); the visible label stays «Disconnect». */
export function disconnectLabel(app: string, scope: DisconnectScope): string {
  if (scope.kind === "unbound") return `Disconnect ${unboundRows(app, scope.plural)}`;
  return scope.kind === "company" ? `Disconnect ${app} from ${scope.item}` : `Disconnect ${app}`;
}

/** What was disconnected, as the status and the note say it. */
function disconnected(app: string, scope: DisconnectScope): string {
  if (scope.kind === "unbound") return `${unboundRows(app, scope.plural)} ${scope.plural ? "were" : "was"} disconnected`;
  return scope.kind === "company" ? `${app} was disconnected from ${scope.item}` : `${app} was disconnected`;
}

/** The hidden status once the server answered (addendum 2(c)). */
export function disconnectedStatus(app: string, scope: DisconnectScope): string {
  return `${disconnected(app, scope)}.`;
}

/** The hidden status of a refused Disconnect (addendum 2(c)). */
export function disconnectRefusedStatus(app: string, scope: DisconnectScope): string {
  return `Could not confirm that ${disconnected(app, scope)}.`;
}

/** The note under the pressed row after a refusal (addendum 2(b)). */
export function disconnectRefusalText(app: string, scope: DisconnectScope): string {
  return `The server could not confirm that ${disconnected(app, scope)}. Refresh the list to check.`;
}

/* ------------------------------------------------ creating a company's token */

/** The page lead (first ruling 1, addendum 3): three sentences, the last always shown. */
export function companyTokensLead(company: string | null): string {
  return (
    "Tokens let an AI agent or a script work as you in one company. A token never has more access than you have " +
    `there. Tokens you create here work only in ${company ?? "this company"}.`
  );
}

/** The dialog's company fact note (first ruling 1). */
export function companyFactNote(company: string | null): string {
  return `The token works only in ${company ?? "this company"}. For another company, switch to it first.`;
}

export const TOKEN_LIMITS_NOTE =
  "Whatever its access, a token can’t change your profile or password, delete your account or create other tokens.";

export const TOKEN_NOT_CREATED_TEXT = "The token was not created.";
export const TOKEN_UNKNOWN_TEXT =
  "Taska couldn’t confirm the token was created. Press Create token again — it won’t create a second one.";
export const TOKEN_UNAVAILABLE_TEXT = "Taska can’t create tokens right now. Try again later.";
export const TOKEN_DISABLED_TEXT = "Creating access tokens isn’t available right now. You can still revoke the tokens you have.";
export const TOKEN_INVALID_TEXT = "Taska didn’t accept this token’s name or lifetime.";
export const TOKEN_UNSHOWABLE_TEXT =
  "This token was created, but Taska can’t show its value again. Revoke it in the list and create another.";
export const TOKEN_FOREIGN_TEXT =
  "Taska’s answer named a different company, so the token’s value isn’t shown. Find it in the list, revoke it and create another.";

/** The codes that close the tab's company (§4.35): the session layer says it, the dialog does not. */
const CLOSING: ReadonlySet<string> = new Set(["MEMBERSHIP_INACTIVE", "TENANT_MISMATCH", "TENANT_REQUIRED", "TENANT_NOT_FOUND"]);

const PRE_REPLAY: ReadonlySet<string> = new Set(["SESSION_REQUIRED", "SCOPE_DENIED", "MFA_REQUIRED"]);

export interface TenantTokenRefusal {
  text: string;
  /** The server's words — only after a 5xx or a 408 (§4.38 precedent: a B2B title may say «tenant»). */
  serverWords: string | null;
  /** The attempt stays open: the next press sends the same key and body, and the fields stay locked. */
  open: boolean;
}

/**
 * Why a token for the tab's company was not shown (addendum ruling 3), or
 * `null` when the dialog says nothing — the company closed (§4.35 takes the
 * tab) or the answer belongs to a context the tab has left. `retry`: the send
 * reused the key of an attempt whose answer never came, so a 409
 * `INVALID_STATE` means that attempt made the token. `maxActiveTokens` is the
 * list's policy — the Problem carries no number.
 */
export function tenantTokenRefusal(
  error: unknown,
  context: { retry: boolean; maxActiveTokens: number | null },
): TenantTokenRefusal | null {
  if (error instanceof ForeignCompanyAnswerError) return { text: TOKEN_FOREIGN_TEXT, serverWords: null, open: false };
  if (isWorkspaceClosed(error)) return null;
  const { status, message } = apiErrorFacts(error);
  const code = refusalCode(error);
  if (code !== null && CLOSING.has(code)) return null;
  if (status === 429 || code === "RATE_LIMITED") {
    const seconds = refusalRetryAfter(error);
    const minutes = seconds === null ? null : Math.max(1, Math.ceil(seconds / 60));
    const wait = minutes === null ? "Try again later." : `Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
    return { text: `Too many tokens were created recently. ${wait}`, serverWords: null, open: true };
  }
  if (status === 503 || code === "DEPENDENCY_UNAVAILABLE" || code === "POLICY_NOT_CONFIGURED") {
    return { text: TOKEN_UNAVAILABLE_TEXT, serverWords: null, open: true };
  }
  if (status === null || status === 408 || status >= 500) {
    return { text: TOKEN_UNKNOWN_TEXT, serverWords: status === null ? null : message, open: true };
  }
  const closed = (text: string): TenantTokenRefusal => ({ text, serverWords: null, open: false });
  if (code === "CAPABILITY_DISABLED") return closed(TOKEN_DISABLED_TEXT);
  if (code === "QUOTA_EXCEEDED") {
    const limit = context.maxActiveTokens;
    return closed(
      limit === null
        ? "Your account has reached its limit of active tokens — every token you have counts, whatever its company. Revoke any one to create another."
        : `Your account has reached its limit of ${limit} active tokens — every token you have counts, whatever its company. Revoke any one to create another.`,
    );
  }
  // A retry follows an attempt whose answer never came: the refusals the server
  // checks before its replay cannot say that attempt made nothing.
  if (context.retry && ((code !== null && PRE_REPLAY.has(code)) || status === 401)) {
    return { text: TOKEN_UNKNOWN_TEXT, serverWords: null, open: true };
  }
  if (code === "INVALID_STATE") return closed(context.retry ? TOKEN_UNSHOWABLE_TEXT : TOKEN_NOT_CREATED_TEXT);
  if (code === "VALIDATION_FAILED") return closed(TOKEN_INVALID_TEXT);
  return closed(TOKEN_NOT_CREATED_TEXT);
}
