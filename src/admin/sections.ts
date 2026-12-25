import { Database, KeyRound, Landmark, Radio, ScrollText, Users, Shield, Building2, Flag, Layers, type LucideIcon } from "lucide-react";

/**
 * The sections of the administration area (DESIGN.md §5.8). All four are drawn,
 * including any the backend has not built yet: the shape of the area is itself
 * information, and an admin who sees a placeholder knows more than an admin who
 * sees nothing at all. None is a placeholder since TAS-251 built Audit; the
 * mechanism (`stories`, §4.19) stays for the next section that arrives first.
 *
 * One list feeds the rail, the routes and the placeholders, so a section can
 * never exist in the navigation without a route or the other way round.
 *
 * Paths are Taska Admin's (TAS-526), from its own root: `/data`, not
 * `/admin/data`.
 */
export interface AdminSection {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  /**
   * The Jira stories that will replace the placeholder with a real section.
   * Empty for a section that already works — that emptiness is what says
   * "no placeholder here".
   */
  stories: string[];
  /**
   * Whether the section only reads (§5.8). Per section, not per area, because
   * that is how it stops being true one section at a time: Users writes since
   * TAS-186 and Events since TAS-194, and Data still does not. Owning it at the
   * area level would have meant rewriting the shell under whichever story landed
   * first, and would now be false for half the area.
   */
  readOnly: boolean;
}

export const adminSections: AdminSection[] = [
  { id: "data", label: "Data", path: "/data", icon: Database, stories: [], readOnly: true },
  // No longer read-only (TAS-194): the Problems view retries a stuck outbox
  // event through `POST /api/v1/admin/outbox/{service}/{eventId}/retry`, which
  // came with the backend's TAS-106 (backend PR #143, merged 2026-09-03) and is
  // in both the vendored snapshot and the deployed gateway's own generated spec.
  // The marker came off in the same diff as the button, which is the only order
  // in which this flag can be true — it describes what the section does, not
  // what a story intends to add.
  //
  // The Problems view's read answers too: measured 2026-09-08 with a
  // GLOBAL_ADMIN token, `GET /api/v1/readonly/outbox/problematic-summary` is a
  // 200 with `{counts, events, notAllShown}` (backend PR #141, TAS-105, merged
  // 2026-08-27). The section's old "the gateway does not serve this yet" note
  // described a gateway that stopped existing on that date and came out here.
  { id: "events", label: "Events", path: "/events", icon: Radio, stories: [], readOnly: false },
  // No stories, so no placeholder: the section is built (TAS-186). It carries
  // no `read-only` marker because blocking an account, unblocking it and
  // resetting its lockout are its whole point — it was the first section in the
  // area to write, and since TAS-194 above it is no longer the only one. All
  // three routes are on the deployed gateway since backend PR #146 (measured
  // 2026-09-08, TAS-196), so the writes now reach the service instead of
  // falling through to a 404.
  { id: "users", label: "Users", path: "/users", icon: Users, stories: [], readOnly: false },
  // Built in TAS-251 against backend PR #172 (TAS-160), and served since its
  // successor, PR #197, deployed on 2026-10-19. A gateway without the route is
  // still said by the section itself (`AdminAuditSection`) rather than by a
  // placeholder. It only reads, and carries the marker.
  { id: "audit", label: "Audit", path: "/audit", icon: ScrollText, stories: [], readOnly: true },
];

export const managementSections: AdminSection[] = [
  { id: "accounts", label: "Accounts", path: "/accounts", icon: Shield, stories: [], readOnly: false },
  { id: "companies", label: "Companies", path: "/companies", icon: Building2, stories: [], readOnly: false },
  { id: "flags", label: "Flags", path: "/flags", icon: Flag, stories: [], readOnly: false },
  { id: "plans", label: "Plans", path: "/plans", icon: Layers, stories: [], readOnly: false },
];

/** The two areas that write under the account's web session, so only the console's web-session build has them. */
const webSessionSections: AdminSection[] = [
  { id: "finance", label: "Finance", path: "/finance", icon: Landmark, stories: [], readOnly: false },
  { id: "integration-grants", label: "Integration grants", path: "/integration-grants", icon: KeyRound, stories: [], readOnly: false },
];
const webSections = [...adminSections.slice(0, -1), ...webSessionSections, adminSections.at(-1)!];
export const webAdminSections = [...adminSections.slice(0, -1), ...webSessionSections, ...managementSections, adminSections.at(-1)!];
export const availableAdminSections = (webSession = import.meta.env.TASKA_ADMIN_WEB_SESSION === true, management = false): AdminSection[] =>
  webSession ? management ? webAdminSections : webSections : adminSections;

/**
 * The section a path belongs to, or `undefined` for the area's own root and
 * for an address that is no section at all.
 */
export function sectionForPath(
  pathname: string,
  sections: readonly AdminSection[] = adminSections,
): AdminSection | undefined {
  return sections.find((section) => pathname === section.path || pathname.startsWith(`${section.path}/`));
}

/** Where a story key is read. The one external link in the product. */
export function jiraUrl(key: string): string {
  return `https://jira.ozero.dev/browse/${key}`;
}
