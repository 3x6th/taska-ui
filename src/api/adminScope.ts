import type { TaskaApi } from "./TaskaApi";

/**
 * `X-Admin-Scope: PLATFORM` — the contract's `AdminReadScope` (TAS-592,
 * DESIGN.md §4.59 R12). Taska Admin on a web session holds a `WEB_GLOBAL`
 * credential, and since develop `38459ba2` the gateway refuses its platform
 * reads without this header: 403 `PERMISSION_DENIED` with `details.code`
 * `ADMIN_SCOPE_DENIED` (`GatewayContextFactory`, measured by the orchestrator
 * on the TAS-537 rehearsal). The header grants nothing on its own; it names
 * the scope the session asks for, and the server still checks the role and the
 * emailed code. Classic Taska Admin never sends it, and a company's
 * administrative session (`WEB_TENANT`) goes without it — not built here.
 */
export const ADMIN_SCOPE_HEADER = "X-Admin-Scope";
export const ADMIN_SCOPE_PLATFORM = "PLATFORM";

/**
 * The console's operations whose routes carry `AdminReadScope` in
 * `docs/contract/openapi.yml` — the client's list, which the mock's session
 * wrapper reads to name the scope as the REST client's header does. The mock
 * server keeps its own list of the routes that demand it, so dropping an
 * operation here is refused there rather than agreed with.
 */
export const PLATFORM_SCOPED_OPERATIONS = [
  "getAdminCatalog",
  "listAdminRows",
  "getAdminRow",
  "listAuditEntries",
  "getProblematicOutboxSummary",
  "retryOutboxEvent",
] as const satisfies readonly (keyof TaskaApi)[];
