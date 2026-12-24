import { MalformedAnswerError } from "./accountCredentials";
import { apiErrorFacts, refusalCode } from "./errors";

export type GrantKind = "PAT" | "OAUTH";
export type GrantLevel = "READ" | "MODIFY";
export type GrantScope = { kind: "TENANT_SET"; tenantIds: string[] } | { kind: "PLATFORM" };
export interface AdminGrantRequest {
  kind: GrantKind;
  name: string;
  scope: GrantScope;
  level: GrantLevel;
  manageGlobalAccounts: boolean;
  expiresInDays: number;
  oauthClientId?: string;
}
export interface AdminGrant {
  id: string;
  actorUserId: string;
  kind: string;
  name: string;
  scope: { kind: string; tenantIds: string[] };
  level: string;
  manageGlobalAccounts: boolean;
  version: string;
  expiresAt: string;
  revoked: boolean;
}
export interface AdminGrantPage { items: AdminGrant[]; nextCursor: string | null }
export interface AdminGrantCreated { grant: AdminGrant; secret: string | null }
export interface AdminCursorPage { cursor?: string; limit?: number }
export const grantUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
/** Writes require a positive If-Match (backend a5afe23b, AdminIntegrationGrantsController.mutation); reads may carry zero. */
export const grantVersion = (value: unknown): value is string => typeof value === "string" && /^[1-9][0-9]{0,18}$/.test(value);
const object = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new MalformedAnswerError();
  return value as Record<string, unknown>;
};
const text = (value: unknown): value is string => typeof value === "string" && value !== "";

/** Unknown scope/level stay visible; they never become inferred full access. */
export function toAdminGrant(value: unknown): AdminGrant {
  const row = object(value), scope = object(row.scope);
  const tenants = scope.tenantIds === undefined ? [] : scope.tenantIds;
  if (!grantUuid(row.id) || !grantUuid(row.actorUserId) || !text(row.kind) || !text(row.name) ||
      !text(scope.kind) || !Array.isArray(tenants) || !tenants.every(grantUuid) ||
      !text(row.level) || typeof row.manageGlobalAccounts !== "boolean" || typeof row.version !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(row.version) ||
      (scope.kind === "PLATFORM" && tenants.length > 0) || (scope.kind === "TENANT_SET" && tenants.length === 0) ||
      (row.manageGlobalAccounts && (scope.kind !== "PLATFORM" || row.level !== "MODIFY")) ||
      !text(row.expiresAt) || !Number.isFinite(Date.parse(row.expiresAt)) || typeof row.revoked !== "boolean") {
    throw new MalformedAnswerError();
  }
  return {
    id: row.id, actorUserId: row.actorUserId, kind: row.kind, name: row.name,
    scope: { kind: scope.kind, tenantIds: [...tenants] }, level: row.level,
    manageGlobalAccounts: row.manageGlobalAccounts, version: row.version, expiresAt: row.expiresAt, revoked: row.revoked,
  };
}
export function toAdminGrantPage(value: unknown): AdminGrantPage {
  const row = object(value);
  if (!Array.isArray(row.items) || (row.nextCursor != null && !text(row.nextCursor))) throw new MalformedAnswerError();
  return { items: row.items.map(toAdminGrant), nextCursor: typeof row.nextCursor === "string" ? row.nextCursor : null };
}
export function toAdminGrantCreated(value: unknown): AdminGrantCreated {
  const row = object(value);
  const grant = toAdminGrant(row.grant);
  // An accepted create with no usable secret is still a created grant.
  const secret = typeof row.secret === "string" && row.secret.length >= 32 && row.secret.length <= 512 ? row.secret : null;
  return { grant, secret: grant.kind === "PAT" ? secret : null };
}

/** Build exact wire fields; PLATFORM never carries even an empty tenantIds. */
export function adminGrantBody(input: AdminGrantRequest): AdminGrantRequest {
  return {
    kind: input.kind, name: input.name,
    scope: input.scope.kind === "PLATFORM" ? { kind: "PLATFORM" } : { kind: "TENANT_SET", tenantIds: [...input.scope.tenantIds] },
    level: input.level, manageGlobalAccounts: input.manageGlobalAccounts, expiresInDays: input.expiresInDays,
    ...(input.kind === "OAUTH" ? { oauthClientId: input.oauthClientId } : {}),
  };
}
export const canEditGrant = (grant: AdminGrant, now = Date.now()) =>
  !grant.revoked && grantVersion(grant.version) && Date.parse(grant.expiresAt) > now && ["PAT", "OAUTH"].includes(grant.kind) &&
  ["TENANT_SET", "PLATFORM"].includes(grant.scope.kind) && ["READ", "MODIFY"].includes(grant.level);
export const grantConflict = (error: unknown) => [412, 428].includes(apiErrorFacts(error).status ?? 0) || refusalCode(error) === "VERSION_CONFLICT";
export const grantUnknown = (error: unknown) => {
  const status = apiErrorFacts(error).status;
  return error instanceof MalformedAnswerError || status === null || status === 408 || status >= 500;
};
