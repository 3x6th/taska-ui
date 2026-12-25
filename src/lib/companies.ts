import { COMPANY_DELETION_ROUTE } from "./tenantDeletion";
import { brand } from "./brand";
import type { QueryClient } from "@tanstack/react-query";
import { refusalCode, refusalReasons } from "../api/errors";
import type { TaskaApi } from "../api/TaskaApi";
import { isKnownTenantLifecycle, readAllTenants, type Tenant } from "../api/tenants";
import { ACCOUNT_DELETED_ROUTE, DELETE_ACCOUNT_ROUTE } from "./accountDeletion";
import { CONNECT_ROUTE } from "./connectRequest";
import { FORGOT_PASSWORD_ROUTE, RESET_PASSWORD_ROUTE } from "./recoveryLink";
import { LEGACY_ADMIN_ROUTE } from "./taskaAdmin";

/*
 * The companies build's address and list rules (TAS-500, DESIGN.md §4.33,
 * §4.34, §4.35, §5.1) as pure functions, so the order a tab is routed by and
 * the words a company is described with are pinned by unit tests rather than
 * by whichever screen happens to draw them.
 */

/** The picker (§4.33). Outside every company. */
export const COMPANIES_ROUTE = "/companies";
export const PLATFORM_COMPANIES_ROUTE = "/companies/platform";

/** «Create a company» (§4.36, TAS-501). Outside every company, under the picker's path. */
export const CREATE_COMPANY_ROUTE = "/companies/new";

/** A company invitation's landing (§4.44, TAS-503). Outside every company; the link's token never stays in the address. */
export const JOIN_COMPANY_ROUTE = "/join";

/**
 * Whether a router path is the company invitation's landing — with its
 * trailing slash too, which react-router matches to the same route, as
 * `isResetPasswordPath` does (release-reviewer N2, merge train).
 */
export const isJoinPath = (pathname: string) => pathname === JOIN_COMPANY_ROUTE || pathname === `${JOIN_COMPANY_ROUTE}/`;

/**
 * «Account» (§4.45, TAS-509; §4.59 R8, TAS-592): the reader's email, and their
 * tokens and connected apps outside every company — revoke and disconnect with
 * the account session, so a reader who lost their last company can still end
 * them, and one with none yet can confirm their address for a free company.
 */
export const ACCOUNT_ROUTE = "/account";

/** `/account`'s document title (§4.34, §4.45). */
export const ACCOUNT_DOCUMENT_TITLE = `Account — ${brand().name}`;

/**
 * Router state of a move from one card of the sign-in shell to another across
 * the company prefix (TAS-501, §3): the form's 202 to the company's address,
 * the never-opened card to the picker or the form, a picker row to a company.
 * The prefix remounts the router; the card it lands on does not enter again,
 * and takes focus on its heading — the move came from inside the app (§7
 * exception 4).
 */
export interface ContinuedShellState {
  continuedShell?: boolean;
}

export const isContinuedShell = (state: unknown): boolean =>
  typeof state === "object" && state !== null && (state as ContinuedShellState).continuedShell === true;

/**
 * The routes that live outside `/c/{companyId}` (§5.1). Everything else in the
 * app lives inside it. Since TAS-527 the two pages of a password reset too —
 * public, with no company to be in, and reached from Settings inside one —
 * since TAS-508 the account's deletion page and the page after it, since
 * TAS-503 a company invitation's `/join` (§4.44), since TAS-509 the
 * tokens and apps of every company, `/account` (§4.45), since TAS-544
 * `/connect` (§4.51): choosing one company for an app's connection — the step
 * itself enters the company — and since TAS-526 `/admin`, the console's old
 * address, which only forwards to Taska Admin (§5.8).
 */
export const OUTSIDE_COMPANY_ROUTES: readonly string[] = [
  "/login",
  "/invite",
  "/auth/callback",
  COMPANIES_ROUTE,
  COMPANY_DELETION_ROUTE,
  FORGOT_PASSWORD_ROUTE,
  RESET_PASSWORD_ROUTE,
  DELETE_ACCOUNT_ROUTE,
  ACCOUNT_DELETED_ROUTE,
  JOIN_COMPANY_ROUTE,
  ACCOUNT_ROUTE,
  CONNECT_ROUTE,
  LEGACY_ADMIN_ROUTE,
];

/** Where a company's address opens when nothing more specific was asked for. */
export const COMPANY_HOME = "/projects";

const pathnameOf = (path: string) => path.split(/[?#]/, 1)[0] || "/";

/** `/c/{companyId}` — the prefix every in-company route sits under. */
export function companyPrefix(companyId: string): string {
  return `/c/${encodeURIComponent(companyId)}`;
}

/** `/c/{companyId}{rest}` for an in-company route `rest` (`/projects`, `/browse/WEB-12?x=1`). */
export function companyRoute(companyId: string, rest: string = COMPANY_HOME): string {
  const tail = rest === "" || rest === "/" ? "" : rest.startsWith("/") ? rest : `/${rest}`;
  return `${companyPrefix(companyId)}${tail}`;
}

/**
 * The company an app path names and the route inside it, or `null` for a path
 * outside every company. `/c/{id}` alone is the company's root, `/`.
 */
export function splitCompanyRoute(path: string): { companyId: string; rest: string } | null {
  const match = /^\/c\/([^/?#]+)(.*)$/.exec(path);
  if (!match) return null;
  let companyId: string;
  try {
    companyId = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (companyId === "") return null;
  const rest = match[2] === "" ? "/" : match[2].startsWith("/") ? match[2] : `/${match[2]}`;
  return { companyId, rest };
}

/** Whether an app path is one of those that live outside the companies (§5.1). */
export function isOutsideCompanies(path: string): boolean {
  const pathname = pathnameOf(path);
  return OUTSIDE_COMPANY_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

/**
 * The path an address without a company would open inside one (§5.1:
 * «Адрес без префикса — замена на тот же путь в компании вкладки»), or `null`
 * for one that is not an in-company page: the outside routes — `/admin`
 * among them, which forwards to Taska Admin (TAS-526) — and anything unknown
 * answer for themselves.
 */
export function inCompanyRest(path: string): string | null {
  const pathname = pathnameOf(path);
  if (pathname === "/") return COMPANY_HOME;
  // `/company` is the Company zone (TAS-522, §5.10) — never `/companies`, the picker outside every company.
  const inside = ["/projects", "/browse/", "/settings", "/company"];
  return inside.some((root) => pathname === root || pathname.startsWith(root.endsWith("/") ? root : `${root}/`))
    ? path
    : null;
}

/* ---------------------------------------------------------------- the list */

/**
 * The first group is the companies that are working, whatever stops them
 * writing; the second, those that are not — refused this visit, closed, being
 * set up or deleted (§4.33 «Строка состояния»). **A group is an order and a
 * colour, never admission**: every row is a link, and the server answers the
 * entry (api-contract-guard B4).
 */
export function tenantGroup(tenant: Tenant, refusedThisVisit: ReadonlySet<string>): 1 | 2 {
  if (refusedThisVisit.has(tenant.id)) return 2;
  switch (tenant.lifecycle) {
    case "DELETED":
    case "DELETING":
    case "AUTO_CLOSED":
    case "OWNER_CANCELLED":
    case "PROVISIONING":
      return 2;
    default:
      return 1;
  }
}

/** The row's second line (§4.33), the first that applies — or `null` for an active company. */
export function tenantStateLine(tenant: Tenant, refusedThisVisit: ReadonlySet<string>): string | null {
  if (refusedThisVisit.has(tenant.id)) return "You no longer have access";
  if (tenant.lifecycle === "DELETED") return "Deleted";
  if (tenant.lifecycle === "DELETING") return "Being deleted";
  if (tenant.lifecycle === "OWNER_CANCELLED") return "Cancelled";
  if (tenant.lifecycle === "AUTO_CLOSED") return "Closed";
  if (tenant.lifecycle === "PROVISIONING") return "Being set up";
  if (tenant.restrictions.includes("PLATFORM_BLOCK")) return `Blocked by ${brand().name}`;
  if (tenant.restrictions.includes("OWNER_PAUSE")) return "Paused by its owner";
  // TAS-512: the three financial ones, «Read-only» first — the fact alone does
  // not say that nothing in the company can be changed (§4.33).
  if (tenant.restrictions.includes("PAYMENT_DISPUTE")) return "Read-only · payment disputed";
  if (tenant.restrictions.includes("PAYMENT_EXPIRED")) return "Read-only · paid period ended";
  if (tenant.restrictions.includes("OVER_QUOTA")) return "Read-only · over plan limits";
  if (tenant.lifecycle === "AWAITING_PAYMENT") return "Awaiting first payment";
  if (tenant.lifecycle === null || tenant.lifecycle === "ACTIVE") return null;
  // A lifecycle this build does not know: the code as it came (§6, TAS-173).
  return isKnownTenantLifecycle(tenant.lifecycle) ? null : tenant.lifecycle;
}

/** The switcher row's one right slot (§4.34): «Blocked», «Paused», «Read-only» (any financial one, TAS-512), «Awaiting payment», or nothing. */
export function switcherStateLabel(tenant: Tenant): string | null {
  if (tenant.restrictions.includes("PLATFORM_BLOCK")) return "Blocked";
  if (tenant.restrictions.includes("OWNER_PAUSE")) return "Paused";
  if (["PAYMENT_DISPUTE", "PAYMENT_EXPIRED", "OVER_QUOTA"].some((code) => tenant.restrictions.includes(code))) return "Read-only";
  if (tenant.lifecycle === "AWAITING_PAYMENT") return "Awaiting payment";
  return null;
}

const byName = (a: Tenant, b: Tenant) =>
  (a.name ?? "").localeCompare(b.name ?? "", undefined, { sensitivity: "base" }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The first group, then the second; by name within each (`sensitivity: 'base'`), then by id. Never by use. */
export function orderTenants(tenants: readonly Tenant[], refusedThisVisit: ReadonlySet<string>): Tenant[] {
  return [...tenants].sort(
    (a, b) => tenantGroup(a, refusedThisVisit) - tenantGroup(b, refusedThisVisit) || byName(a, b),
  );
}

/**
 * Where a tab goes once the reader is signed in, or once it meets an address
 * without a company (§4.33 «Когда», §5.1), the first that applies:
 *
 * 0. the remembered address is `/connect` (§4.51, TAS-544) — there, before
 *    every other rule: the step chooses the company itself, and neither
 *    `taska.lastCompany` nor a single working company passes it by;
 * 1. the remembered address names a company — there;
 * 2. the `taska.lastCompany` hint names a company in the list — there;
 * 3. exactly one company in the first group — there, even with others in the
 *    second;
 * 4. otherwise the picker, still holding the remembered in-company path.
 *
 * In 2 and 3 a remembered address without a company opens inside the chosen
 * one; with none, the company's Projects.
 */
export function chooseCompanyRoute(input: {
  remembered: string | null;
  hint: string | null;
  tenants: readonly Tenant[];
  refusedThisVisit: ReadonlySet<string>;
}): { route: string } | { picker: true; from: string | null } {
  const { remembered, hint, tenants, refusedThisVisit } = input;
  if (remembered !== null && pathnameOf(remembered).replace(/\/$/, "") === PLATFORM_COMPANIES_ROUTE) return { route: PLATFORM_COMPANIES_ROUTE };
  if (remembered === CONNECT_ROUTE) return { route: CONNECT_ROUTE };
  if (remembered !== null && splitCompanyRoute(remembered) !== null) return { route: remembered };
  const rest = remembered === null ? null : inCompanyRest(remembered);
  if (hint !== null && tenants.some((tenant) => tenant.id === hint)) return { route: companyRoute(hint, rest ?? COMPANY_HOME) };
  const first = tenants.filter((tenant) => tenantGroup(tenant, refusedThisVisit) === 1);
  if (first.length === 1) return { route: companyRoute(first[0].id, rest ?? COMPANY_HOME) };
  return { picker: true, from: rest };
}

/* ----------------------------------------------------- the closed company */

export interface ClosedWords {
  title: string;
  /** `null` — print the server's words in its place (a code outside the table). */
  text: string | null;
}

/** A pause before a block in no list: with both, the block's line — resuming would not open it (§4.35). */
const blockFirst = (codes: readonly string[]) =>
  codes.includes("PLATFORM_BLOCK") && codes.includes("OWNER_PAUSE")
    ? ["PLATFORM_BLOCK", ...codes.filter((code) => code !== "PLATFORM_BLOCK")]
    : [...codes];

/**
 * §4.35's table (TAS-500; TAS-501 moved the never-opened rows to §4.37's
 * card — `isNeverOpened`): the reason from the refusal — its code, then its reasons; a
 * code outside the table, or no refusal, takes it from the list row's
 * lifecycle, then its restrictions (a closed company may be answered with a
 * plain `INVALID_STATE` — the contract names no code, ask A2); no row either,
 * the table's last row, the server's words in place of the sentence. `name` is
 * the company's from the reader's list, else «This company».
 *
 * `owner` (TAS-504): the reader owns the company — the list row's `ownerId` —
 * and the pause's and the block's rows say so in their own words; with both,
 * the block's (§4.35).
 */
export function closedCompanyWords(
  name: string | null,
  refusal: { code: string | null; reasons: readonly string[] } | null,
  tenant: Tenant | null,
  owner = false,
): ClosedWords {
  // «This company» at the start of a sentence, «this company» inside one (§4.35).
  const company = name ?? "This company";
  const companyInside = name ?? "this company";
  const by = (key: string | null): ClosedWords | null => {
    switch (key) {
      case "MEMBERSHIP_INACTIVE":
        return {
          title: `You no longer have access to ${companyInside}`,
          text: "Your membership was suspended or removed. If that’s a mistake, ask one of the company’s admins.",
        };
      case "PLATFORM_BLOCK":
        return {
          title: `${company} is blocked`,
          text: owner
            ? `${brand().name} has blocked this company, so its projects can’t be opened right now. Only ${brand().name} can lift the block.`
            : `${brand().name} has blocked this company, so its projects can’t be opened right now.`,
        };
      case "OWNER_PAUSE":
        return {
          title: `${company} is paused`,
          text: owner
            ? "Its projects can’t be opened while it’s paused. You can resume it in Company › General."
            : "Its owner has paused it, so its projects can’t be opened right now.",
        };
      // PROVISIONING, AUTO_CLOSED and OWNER_CANCELLED are not this screen's
      // (TAS-501): a company that has never opened draws §4.37's card.
      case "DELETING":
        return { title: `${company} is being deleted`, text: "Its projects can no longer be opened." };
      case "DELETED":
        return { title: `${company} has been deleted`, text: "Its projects can no longer be opened." };
      default:
        return null;
    }
  };
  const key = closedCompanyReason(refusal, tenant);
  return (key === null ? null : by(key)) ?? { title: `${company} could not be opened`, text: null };
}

/** The reasons §4.35's table has a row for. */
const CLOSED_REASONS: ReadonlySet<string> = new Set(["MEMBERSHIP_INACTIVE", "PLATFORM_BLOCK", "OWNER_PAUSE", "DELETING", "DELETED"]);

/**
 * The row of §4.35's table `closedCompanyWords` says: the refusal's code, then
 * its reasons, then the list row's lifecycle and restrictions — the block
 * before the pause in either list — or `null` for the table's last row. The
 * owner's row of buttons belongs to the pause's and the block's (TAS-504).
 */
export function closedCompanyReason(refusal: { code: string | null; reasons: readonly string[] } | null, tenant: Tenant | null): string | null {
  const first = (keys: readonly (string | null)[]) => keys.find((key): key is string => key !== null && CLOSED_REASONS.has(key)) ?? null;
  return first([refusal?.code ?? null, ...blockFirst(refusal?.reasons ?? [])]) ?? first([tenant?.lifecycle ?? null, ...blockFirst(tenant?.restrictions ?? [])]);
}

/**
 * A search refused because the tab's company is paused or blocked (TAS-504,
 * DESIGN.md §4.35): said in the search's own panel, with the request id and
 * without the server's words — the page stays as it is. The block's line when
 * both. `null` for any other failure.
 */
export function restrictedSearchText(error: unknown, company: string | null): string | null {
  if (refusalCode(error) !== "CAPABILITY_DISABLED") return null;
  const reasons = refusalReasons(error);
  const name = company ?? "This company";
  if (reasons.includes("PLATFORM_BLOCK")) return `${name} is blocked, so its issues can’t be searched right now.`;
  if (reasons.includes("OWNER_PAUSE")) return `${name} is paused, so its issues can’t be searched right now.`;
  return null;
}

/**
 * The document title (§4.34): «{Company} — Taska» under a company, «Choose a
 * company — Taska» on the picker, else «Taska» — which is also what a company
 * the reader's list does not name gets: a title never names a company the
 * screen would call «This company».
 */
export function documentTitleFor(path: { companyName: string | null; inCompany: boolean; picker: boolean; administrative?: boolean }): string {
  if (path.inCompany) return path.companyName === null ? brand().name : `${path.companyName}${path.administrative ? " (platform access)" : ""} — ${brand().name}`;
  if (path.picker) return `Choose a company — ${brand().name}`;
  return brand().name;
}

/* ------------------------------------------- a company that never opened */

/**
 * The lifecycles of a company that has never opened (TAS-501, DESIGN.md
 * §4.37): being set up, awaiting its first payment, and the two ends of a
 * creation without one. Its address draws the never-opened card — never the
 * app shell and never §4.35 — on any path under the prefix.
 */
export const NEVER_OPENED_LIFECYCLES: ReadonlySet<string> = new Set([
  "PROVISIONING",
  "AWAITING_PAYMENT",
  "OWNER_CANCELLED",
  "AUTO_CLOSED",
]);

export const isNeverOpened = (lifecycle: string | null | undefined): boolean =>
  lifecycle !== null && lifecycle !== undefined && NEVER_OPENED_LIFECYCLES.has(lifecycle);

/** The list with `tenant` in it — replacing the row of the same id, or added at the end. */
export function upsertTenant(list: readonly Tenant[] | undefined, tenant: Tenant, allowInsert = true): Tenant[] {
  const rows = list ?? [];
  return rows.some((row) => row.id === tenant.id) ? rows.map((row) => (row.id === tenant.id ? tenant : row)) : allowInsert ? [...rows, tenant] : [...rows];
}

/** A server-confirmed Free usage hint, held only until sign-out and isolated by account. */
const freeUsage = new Map<string, { boundTenantId: string | null; deniedTenants: Set<string> }>();

export function markFreeUsed(userId: string, outcome?: { boundTenantId: string } | { deniedTenantId: string }): void {
  const known = freeUsage.get(userId) ?? { boundTenantId: null, deniedTenants: new Set<string>() };
  if (outcome && "boundTenantId" in outcome) {
    known.boundTenantId = outcome.boundTenantId;
    known.deniedTenants.delete(outcome.boundTenantId);
  } else if (outcome && "deniedTenantId" in outcome) known.deniedTenants.add(outcome.deniedTenantId);
  freeUsage.set(userId, known);
}

/** Creation remains blocked; only a known successful binding permits another plan in that same company. */
export function freeUsedKnown(userId: string | null, tenantId?: string): boolean {
  const known = userId === null ? undefined : freeUsage.get(userId);
  if (!known) return false;
  return tenantId === undefined || (known.boundTenantId !== null && known.boundTenantId !== tenantId) || known.deniedTenants.has(tenantId);
}

export function forgetFreeUsed(): void {
  freeUsage.clear();
}

/* ------------------------------------------------- the account-level list */

/** The reader's companies, on the account's query client (they outlive every company session). */
export const TENANTS_QUERY_KEY = ["tenants"] as const;

export const tenantsQueryOptions = (api: Pick<TaskaApi, "listTenants">) => ({
  queryKey: TENANTS_QUERY_KEY,
  queryFn: () => readAllTenants((params) => api.listTenants(params)),
});

/** The company's name from the list the account client holds, or `null`. */
export function cachedTenantName(client: QueryClient, tenantId: string): string | null {
  return client.getQueryData<Tenant[]>(TENANTS_QUERY_KEY)?.find((tenant) => tenant.id === tenantId)?.name ?? null;
}

/**
 * The companies whose entry was refused `MEMBERSHIP_INACTIVE` in this visit
 * (§4.33's first state line) — a page's memory, not the server's, so it is
 * lost on reload, which asks again.
 */
const refused = new Set<string>();
const refusedListeners = new Set<() => void>();
let refusedSnapshot: ReadonlySet<string> = new Set();

export function markRefusedThisVisit(tenantId: string): void {
  if (refused.has(tenantId)) return;
  refused.add(tenantId);
  refusedSnapshot = new Set(refused);
  for (const listener of [...refusedListeners]) listener();
}

export function refusedThisVisit(): ReadonlySet<string> {
  return refusedSnapshot;
}

export function onRefusedThisVisit(listener: () => void): () => void {
  refusedListeners.add(listener);
  return () => {
    refusedListeners.delete(listener);
  };
}
