import { WorkspaceClosedError } from "./errors";
import { MalformedAnswerError } from "./accountCredentials";
import { capabilityOf, type CompanyDurations } from "./billing";
import type { DeletionChannelName } from "./accountDeletion";
import { toTenantOperation, type Tenant, type TenantOperation } from "./tenants";

/** A stale confirmation is local context loss, not an unknown first submission. */
export class TenantDeletionContextChangedError extends WorkspaceClosedError {
  constructor(readonly requestSent: boolean) {
    super();
    this.name = "TenantDeletionContextChangedError";
  }
}

/** Company deletion has its own purpose and stricter delivery contract. */
export interface TenantDeletionChallenge {
  challengeId: string;
  expiresAt: string;
  delivery: DeletionChannelName;
  maskedDestination: string;
}

/** A refusal after an earlier lost answer cannot prove that nothing was applied. */
export interface DeleteTenantOptions {
  afterUnknown?: boolean;
}

export interface DeleteTenantBody {
  challengeId: string;
  code: string;
  confirmed: true;
  confirmedName: string;
}

export const isDeletionId = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const isDeletionVersion = (value: unknown): value is string => typeof value === "string" && /^[1-9][0-9]{0,18}$/.test(value);

export function tenantDeletionChallenge(wire: unknown, channel: DeletionChannelName): TenantDeletionChallenge {
  const row = typeof wire === "object" && wire !== null ? wire as Record<string, unknown> : {};
  if (!isDeletionId(row.challengeId) || row.purpose !== "DELETE_TENANT" || row.delivery !== channel ||
    typeof row.maskedDestination !== "string" || row.maskedDestination.trim() === "" || row.maskedDestination.length > 254 ||
    typeof row.expiresAt !== "string" || !Number.isFinite(Date.parse(row.expiresAt))) throw new MalformedAnswerError();
  return { challengeId: row.challengeId, expiresAt: row.expiresAt, delivery: channel, maskedDestination: row.maskedDestination };
}

/** Never follow a foreign operation, or mistake losing access for success. */
export function tenantDeletionOperation(wire: unknown, tenantId: string, operationId?: string): TenantOperation {
  const op = toTenantOperation(wire);
  if (op === null || !isDeletionId(op.id) || op.type !== "DELETE_TENANT" || op.tenantId !== tenantId ||
    (operationId !== undefined && op.id !== operationId) || op.state === null) throw new MalformedAnswerError();
  return op;
}

/** Map the server lease onto receipt time once, never onto a render's time. */
export function deletionCapabilityExpiry(capabilities: CompanyDurations, receivedAt: number): number {
  if (!capabilities.evaluatedAt || !capabilities.expiresAt) return 0;
  const lease = Date.parse(capabilities.expiresAt) - Date.parse(capabilities.evaluatedAt);
  return Number.isFinite(lease) && lease > 0 ? receivedAt + Math.min(lease, 30_000) : 0;
}

/** Fail closed on missing, stale, or foreign authority; no GLOBAL_ADMIN inference. */
export function mayDeleteTenant(tenant: Tenant, capabilities: CompanyDurations, userId: string, now = Date.now(), receivedAt = now): boolean {
  return tenant.ownerId === userId && tenant.lifecycle === "ACTIVE" && isDeletionVersion(tenant.version) &&
    capabilities.tenantId === tenant.id && capabilities.actorUserId === userId &&
    deletionCapabilityExpiry(capabilities, receivedAt) > now &&
    capabilityOf(capabilities, "tenant.delete")?.allowed === true;
}
