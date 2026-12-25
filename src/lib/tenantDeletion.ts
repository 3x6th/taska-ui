import { isDeletionId, isDeletionVersion } from "../api/tenantDeletion";

type DeletionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const COMPANY_DELETION_ROUTE = "/companies/deletion";
export const companyDeletionRoute = (tenantId: string) => `${COMPANY_DELETION_ROUTE}?company=${encodeURIComponent(tenantId)}`;
export const TENANT_DELETION_CHANGED = "taska:tenant-deletion-changed";
export const TENANT_DELETION_PREFIX = "taska.tenantDeletion.v1:";

/** Only opaque identifiers and the frozen version. Never a name, OTP or bearer. */
export interface TenantDeletionRecord {
  v: 1;
  userId: string;
  tenantId: string;
  version: string;
  challengeId: string;
  key: string;
  operationId: string | null;
}

const acceptedInMemory = new Map<string, TenantDeletionRecord>();

export const deletionRecordKey = (userId: string, tenantId: string) => `${TENANT_DELETION_PREFIX}${userId}:${tenantId}`;

export function readDeletion(storage: DeletionStorage, userId: string, tenantId: string): TenantDeletionRecord | null {
  const remembered = acceptedInMemory.get(deletionRecordKey(userId, tenantId));
  if (remembered) return remembered;
  try {
    const raw: unknown = JSON.parse(storage.getItem(deletionRecordKey(userId, tenantId)) ?? "null");
    if (typeof raw !== "object" || raw === null) return null;
    const row = raw as Record<string, unknown>;
    if (row.v !== 1 || row.userId !== userId || row.tenantId !== tenantId || !isDeletionId(row.userId) || !isDeletionId(row.tenantId) ||
      !isDeletionVersion(row.version) || !isDeletionId(row.challengeId) || !isDeletionId(row.key) ||
      (row.operationId !== null && !isDeletionId(row.operationId))) return null;
    return { v: 1, userId, tenantId, version: row.version, challengeId: row.challengeId, key: row.key, operationId: row.operationId };
  } catch { return null; }
}

/** Refusing storage must stop the write: otherwise reload could duplicate it. */
export function rememberDeletion(storage: DeletionStorage, record: TenantDeletionRecord): void {
  const { v, userId, tenantId, version, challengeId, key, operationId } = record;
  storage.setItem(deletionRecordKey(userId, tenantId), JSON.stringify({ v, userId, tenantId, version, challengeId, key, operationId }));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TENANT_DELETION_CHANGED));
}

/** A late refusal cannot erase a newer tab's accepted operation. */
export function forgetDeletion(storage: DeletionStorage, record: TenantDeletionRecord): void {
  const current = readDeletion(storage, record.userId, record.tenantId);
  if (current?.key !== record.key || current.operationId !== null) return;
  storage.removeItem(deletionRecordKey(record.userId, record.tenantId));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TENANT_DELETION_CHANGED));
}

export function withDeletionLock<T>(userId: string, tenantId: string, run: () => Promise<T>): Promise<T> {
  if (!navigator.locks) return Promise.reject(new Error("Deletion coordination is unavailable in this browser."));
  return navigator.locks.request(deletionRecordKey(userId, tenantId), {}, run);
}

/** The picker exposes recovery without showing records belonging to another account. */
export function deletionCompanies(storage: Pick<Storage, "length" | "key" | "getItem">, userId: string): string[] {
  const prefix = `${TENANT_DELETION_PREFIX}${userId}:`;
  try { return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key): key is string => key !== null && key.startsWith(prefix)).map(key => key.slice(prefix.length)).filter(isDeletionId); }
  catch { return []; }
}

/** A proven 202 is never turned into another POST because the disk is full. */
export function rememberAcceptedDeletion(storage: DeletionStorage, record: TenantDeletionRecord): void {
  const key = deletionRecordKey(record.userId, record.tenantId);
  try {
    rememberDeletion(storage, record);
    acceptedInMemory.delete(key);
  } catch {
    acceptedInMemory.set(key, { ...record });
    if (typeof window !== "undefined") window.dispatchEvent(new Event(TENANT_DELETION_CHANGED));
  }
}

export const deletionIsMemoryOnly = (userId: string, tenantId: string) => acceptedInMemory.has(deletionRecordKey(userId, tenantId));

/** Only a matching, proven successful operation may clear an accepted receipt. */
export function completeDeletion(storage: DeletionStorage, record: TenantDeletionRecord): void {
  const current = readDeletion(storage, record.userId, record.tenantId);
  if (!record.operationId || current?.key !== record.key || current.operationId !== record.operationId) return;
  storage.removeItem(deletionRecordKey(record.userId, record.tenantId));
  acceptedInMemory.delete(deletionRecordKey(record.userId, record.tenantId));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TENANT_DELETION_CHANGED));
}
