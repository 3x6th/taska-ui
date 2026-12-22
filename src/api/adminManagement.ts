/** Platform management. Accounts/companies are published; flags/plans are blueprint-only. */
export const MANAGEMENT_MOCK_KEY = "taska.mockManagement.v1";
export type ManagementResource = "accounts" | "companies" | "flags" | "plans";
export interface ManagementRow {
  id: string;
  version: string;
  /** Original fields remain visible, including future enum values. */
  fields: Record<string, unknown>;
}
export interface ManagementPage { items: ManagementRow[]; nextCursor: string | null; unavailable?: string }
export interface ManagementQuery { resource: ManagementResource; actor: string; target?: string; cursor?: string }
export interface ManagementCommand {
  resource: ManagementResource;
  action: string;
  actor: string;
  target: string;
  version?: string;
  key: string;
  body: Record<string, unknown>;
  /** Frozen presentation of exactly the data confirmed, never a later selection. */
  review: string[];
}
export interface ManagementResult { row?: ManagementRow; operation?: { id: string; state: string; type: string } }
export const MANAGEMENT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const managementVersion = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
export class ManagementUnavailableError extends Error {
  constructor() { super("This gateway does not publish administrative Flags or Plans commands. Use the mock to preview these workflows."); }
}
export class ManagementAnswerError extends Error {
  constructor() { super("The server returned an unreadable or mismatched answer. The command may have been accepted; retry only the original request."); }
}
const object = (v: unknown): Record<string, unknown> | null => typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null;
export function managementRow(resource: ManagementResource, value: unknown, target?: string): ManagementRow {
  const row = object(value);
  const id = row?.[resource === "accounts" ? "userId" : resource === "flags" ? "key" : "id"];
  if (!row || typeof id !== "string" || !id || (target && id !== target) || typeof row.version !== "string" ||
      !(resource === "accounts" || resource === "companies" ? managementVersion(row.version) : /^(0|[1-9][0-9]{0,18})$/.test(row.version) && BigInt(row.version) <= 9223372036854775807n)) throw new ManagementAnswerError();
  const required = resource === "accounts" ? ["role", "state"] : resource === "companies" ? ["name", "ownerId", "lifecycle", "createdAt", "ownerVersion"] : resource === "flags" ? ["type", "effectiveAt", "owner"] : ["kind", "code", "name", "state", "period"];
  if (required.some(key => typeof row[key] !== "string")) throw new ManagementAnswerError();
  if (resource !== "flags" && !MANAGEMENT_UUID.test(id)) throw new ManagementAnswerError();
  if (resource === "companies" && (!Array.isArray(row.restrictions) || row.restrictions.some(x => typeof x !== "string"))) throw new ManagementAnswerError();
  if (resource === "flags" && (row.type === "BOOLEAN" ? typeof row.booleanValue !== "boolean" || row.integerValue !== undefined : ["INTEGER", "DURATION_SECONDS"].includes(String(row.type)) && (row.booleanValue !== undefined || typeof row.integerValue !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(row.integerValue) || BigInt(row.integerValue) > 9223372036854775807n))) throw new ManagementAnswerError();
  if (resource === "flags" && ["minimumValue", "maximumValue"].some(key => row[key] !== undefined && (typeof row[key] !== "string" || !managementVersion(row[key])))) throw new ManagementAnswerError();
  if (resource === "plans") {
    const price = object(row.price);
    if (!price || typeof price.amountMinor !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(price.amountMinor) || BigInt(price.amountMinor) > 9223372036854775807n || typeof price.currency !== "string" || !price.currency || typeof price.exponent !== "number" || !Number.isInteger(price.exponent) || price.exponent < 0 || price.exponent > 18 || !Array.isArray(row.limits) || !Array.isArray(row.capabilities) || row.capabilities.some(value => typeof value !== "string")) throw new ManagementAnswerError();
    if (row.limits.some(value => { const limit = object(value); return !limit || typeof limit.kind !== "string" || typeof limit.unlimited !== "boolean" || (!limit.unlimited && (typeof limit.limit !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(limit.limit))); })) throw new ManagementAnswerError();
  }
  return { id, version: row.version, fields: row };
}
export function managementPage(query: ManagementQuery, wire: unknown): ManagementPage {
  if (query.target) return { items: [managementRow(query.resource, wire, query.target)], nextCursor: null };
  const page = object(wire);
  if (!page || !Array.isArray(page.items) || (page.nextCursor != null && typeof page.nextCursor !== "string")) throw new ManagementAnswerError();
  const items = page.items.map(v => managementRow(query.resource, v));
  if (new Set(items.map(item => item.id)).size !== items.length || (query.cursor !== undefined && query.cursor === page.nextCursor)) throw new ManagementAnswerError();
  return { items, nextCursor: typeof page.nextCursor === "string" && page.nextCursor ? page.nextCursor : null };
}
export function managementResult(command: ManagementCommand, wire: unknown): ManagementResult {
  if (command.action === "DELETE_ACCOUNT") {
    const op = object(wire);
    if (!op || typeof op.id !== "string" || !MANAGEMENT_UUID.test(op.id) || op.type !== "DELETE_ACCOUNT" || typeof op.state !== "string" || typeof op.createdAt !== "string" || typeof op.updatedAt !== "string") throw new ManagementAnswerError();
    return { operation: { id: op.id, state: op.state, type: op.type } };
  }
  const row = managementRow(command.resource, wire, command.action === "CREATE_PLAN" ? undefined : command.target);
  if (command.resource === "companies" && (row.fields.restrictions as string[]).includes("PLATFORM_BLOCK") !== command.body.enabled) throw new ManagementAnswerError();
  if (command.action === "CREATE_PLAN" && row.fields.state !== "DRAFT") throw new ManagementAnswerError();
  if (command.action === "PUBLISH_PLAN" && row.fields.state !== "PUBLISHED") throw new ManagementAnswerError();
  return { row };
}
export function managementPath(command: ManagementCommand): string {
  const id = encodeURIComponent(command.target);
  if (command.resource === "accounts") return `/admin/accounts/${id}/${command.action === "DELETE_ACCOUNT" ? "deletion" : "actions"}`;
  if (command.resource === "companies") return `/admin/tenants/${id}/platform-block`;
  if (command.resource === "flags") return `/admin/flags/${id}`;
  return `/admin/billing/plan-versions${command.action === "PUBLISH_PLAN" ? `/${id}/publish` : ""}`;
}

export class ManagementInputError extends Error {
  readonly status = 400;
  readonly code = "VALIDATION_FAILED";
  constructor() { super("Check the actor, target, request key and expected version before sending."); }
}
export function validateManagementQuery(query: ManagementQuery) {
  if (!MANAGEMENT_UUID.test(query.actor) || (query.target !== undefined && !MANAGEMENT_UUID.test(query.target)) ||
      (query.resource === "accounts" && !query.target) || (query.cursor !== undefined && (!query.cursor || query.cursor.length > 2048))) throw new ManagementInputError();
}
export function validateManagementCommand(command: ManagementCommand) {
  const actions: Record<ManagementResource, string[]> = {
    accounts: ["BLOCK", "UNBLOCK", "SET_USER_ROLE", "SET_GLOBAL_ADMIN_ROLE", "DELETE_ACCOUNT"],
    companies: ["PLATFORM_BLOCK", "PLATFORM_UNBLOCK"], flags: ["UPDATE_FLAG"], plans: ["CREATE_PLAN", "PUBLISH_PLAN"],
  };
  const body = object(command.body);
  if (!MANAGEMENT_UUID.test(command.actor) || !MANAGEMENT_UUID.test(command.key) || !actions[command.resource]?.includes(command.action) || !body ||
      (command.action === "CREATE_PLAN" ? command.version !== undefined || !/^[A-Z][A-Z0-9_]{0,63}$/.test(command.target)
        : !managementVersion(command.version) || (command.resource === "flags" ? !command.target || command.target.length > 100 : !MANAGEMENT_UUID.test(command.target)))) throw new ManagementInputError();
  if ((command.resource === "accounts" || command.resource === "companies") && (body.confirmed !== true || typeof body.reason !== "string" || !body.reason.trim() || body.reason.includes("\0") || body.reason.length > (command.resource === "accounts" ? 1000 : 2000))) throw new ManagementInputError();
  if (command.resource === "accounts" && (command.action === "DELETE_ACCOUNT" ? body.expectedAccountVersion !== command.version : body.action !== command.action)) throw new ManagementInputError();
  if (command.resource === "companies" && body.enabled !== (command.action === "PLATFORM_BLOCK")) throw new ManagementInputError();
}
