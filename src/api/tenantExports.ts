import { DECIMAL, instant } from "./tenants";

/*
 * A company's work export (TAS-505, DESIGN.md §4.46) on the B2B blueprint
 * (`docs/contract/b2b/b2b-openapi.yaml` at develop `758f8fc6`, identical for
 * these at `a0499412`): `createTenantExport`, `getTenantExport` and
 * `downloadTenantExport`, none of which the stand serves
 * (docs/ai/API-DIVERGENCE.md «TAS-505»). The UI says «export» and «archive»;
 * the code keeps the contract's names so a reader can find each in the yaml.
 *
 * There is **no list operation**: the client knows only the export it started
 * itself, and remembers its id in this browser (the record below, ask A152).
 */

/** `Export.state`, in the blueprint's order. */
export const EXPORT_STATES = ["QUEUED", "RUNNING", "READY", "FAILED", "EXPIRED"] as const;
export type KnownExportState = (typeof EXPORT_STATES)[number];
/** A value this build knows, or the server's own string as it came (TAS-173): never dropped, never a throw. */
export type ExportState = KnownExportState | (string & {});

export const isKnownExportState = (value: unknown): value is KnownExportState =>
  typeof value === "string" && (EXPORT_STATES as readonly string[]).includes(value);

/**
 * One `Export`, as the section reads it (api-contract-guard ruling 8). Kept on
 * purpose, nothing more: **`downloadPath` is not read** — the content's path is
 * built from the ids (ask A159) — so no screen can reach it. `sizeBytes` is the
 * blueprint's decimal string or `null`, never a `Number`; the instants are
 * strings `Date` can read, or `null`. Nothing here says what the archive holds:
 * the scope is not on the wire (ask A156), nor why a FAILED one failed (A155).
 */
export interface Export {
  id: string;
  /** `null` when the answer named none — then it is the requested company's (`ofCompany`). */
  tenantId: string | null;
  state: ExportState;
  createdAt: string | null;
  expiresAt: string | null;
  sizeBytes: string | null;
}

/** `ExportRequest` without its one-valued `format`, which the transport adds (`JSON_ZIP`). */
export interface CreateExportInput {
  includeAttachments: boolean;
}

/** What a download is given by its caller: the reader's own Cancel, and the bytes as they arrive. */
export interface DownloadExportOptions {
  signal?: AbortSignal;
  /** The bytes that have reached the client so far — called as they arrive, when the body can be read in parts. */
  onProgress?: (received: number) => void;
}

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/** A UUID, any case — the blueprint's `Export.id`, and the only export id the record keeps (ruling 3). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isExportId = (value: string) => UUID.test(value);

/**
 * One wire `Export`, or `null` for an answer that holds no export — no usable
 * `id` (none, or not a UUID), or no `state` at all (a field the schema
 * requires, and without which there is nothing to say about it). A state
 * outside the dictionary is kept as its string; a `sizeBytes` that is not the
 * shared decimal and an instant `Date` cannot read are dropped.
 */
export function toExport(wire: unknown): Export | null {
  if (typeof wire !== "object" || wire === null) return null;
  const row = wire as Record<string, unknown>;
  const id = text(row.id);
  const state = text(row.state);
  // An id that is not a UUID could never be remembered: not followed or polled either (api-contract-guard, build review).
  if (id === null || !isExportId(id) || state === null) return null;
  return {
    id,
    tenantId: text(row.tenantId),
    state,
    createdAt: instant(row.createdAt),
    expiresAt: instant(row.expiresAt),
    sizeBytes: typeof row.sizeBytes === "string" && DECIMAL.test(row.sizeBytes) ? row.sizeBytes : null,
  };
}

/**
 * A `getTenantExport` answer about another export than the one asked for
 * (api-contract-guard ruling 7): the read fails — nothing of it is drawn or
 * remembered. The client's own rule, like `ForeignCompanyAnswerError`, so its
 * message is empty and it carries no status, code or request id.
 */
export class ForeignExportAnswerError extends Error {
  constructor() {
    super("");
    this.name = "ForeignExportAnswerError";
  }
}

/** The answer, unless its `id` is not `exportId` (`ForeignExportAnswerError`). */
export function ofExport(answer: Export, exportId: string): Export {
  if (answer.id !== exportId) throw new ForeignExportAnswerError();
  return answer;
}

/* ---------------------------------------- the export this browser remembers */

/*
 * The last export the reader started in this browser, per company (ruling 3,
 * DESIGN.md §4.46 «Память»): `localStorage` `taska.tenantExport.v1:{tenantId}`
 * → `{v: 1, userId, exportId, includeAttachments}`. Written only after a 202
 * for that company whose id is a UUID — also when the section has unmounted
 * meanwhile; read only for the account that wrote it (another's is removed
 * unread); replaced by the next 202; forgotten on a 404 of the export, and
 * every key at once on sign-out, session expiry and another account
 * (`WebSessionClient`, where the company-creation record goes). The
 * `Idempotency-Key` is never kept here (ruling 6). Storage that refuses is
 * never a throw: the export is simply not remembered.
 */

export const TENANT_EXPORT_KEY_PREFIX = "taska.tenantExport.v1:";
export const tenantExportKey = (tenantId: string) => `${TENANT_EXPORT_KEY_PREFIX}${tenantId}`;

export interface TenantExportRecord {
  v: 1;
  /** The account that started it. */
  userId: string;
  exportId: string;
  /** The request's choice — the answer does not carry it (ask A156). */
  includeAttachments: boolean;
}

const ABSENT = Symbol("absent");

/** The stored value: `ABSENT` for none (or a storage that refuses), `undefined` for one that is not JSON. */
function parse(storage: Storage, key: string): unknown {
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return ABSENT;
  }
  if (raw === null) return ABSENT;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** A record this build can read — an `exportId` that is not a UUID is not one: read, it would 400 for ever, never forgotten. */
function toRecord(value: unknown): TenantExportRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const row = value as Record<string, unknown>;
  const userId = text(row.userId);
  const exportId = text(row.exportId);
  if (row.v !== 1 || userId === null || exportId === null || !isExportId(exportId) || typeof row.includeAttachments !== "boolean") return null;
  return { v: 1, userId, exportId, includeAttachments: row.includeAttachments };
}

/**
 * The record for `tenantId` written by `userId`, or `null`. A record of
 * another account — or one this build cannot read — is removed unread.
 */
export function readTenantExportRecord(storage: Storage, tenantId: string, userId: string): TenantExportRecord | null {
  const key = tenantExportKey(tenantId);
  const stored = parse(storage, key);
  if (stored === ABSENT) return null;
  const record = toRecord(stored);
  if (record !== null && record.userId === userId) return record;
  forgetTenantExportRecord(storage, tenantId);
  return null;
}

/** Replaces the company's record — the next 202's. */
export function writeTenantExportRecord(storage: Storage, tenantId: string, record: Omit<TenantExportRecord, "v">): void {
  try {
    storage.setItem(tenantExportKey(tenantId), JSON.stringify({ v: 1, ...record } satisfies TenantExportRecord));
  } catch {
    // Nowhere to keep it: the export is shown while the section is, and not after.
  }
}

/** The company's record gone — a 404 said the export is no longer there. */
export function forgetTenantExportRecord(storage: Storage, tenantId: string): void {
  try {
    storage.removeItem(tenantExportKey(tenantId));
  } catch {
    // Nothing was kept.
  }
}

const forgottenListeners = new Set<() => void>();

/**
 * Fires each time every record is forgotten — the account's boundary (sign-out,
 * an expired session, another account in a sibling tab): what the tab keeps of
 * the account's exports beside the records goes then too (TAS-505 N2, the
 * downloads in `companyExportTab`). Returns an unsubscribe.
 */
export function onTenantExportRecordsForgotten(listener: () => void): () => void {
  forgottenListeners.add(listener);
  return () => {
    forgottenListeners.delete(listener);
  };
}

/** Every company's record gone: sign-out, an expired session, another account. */
export function forgetAllTenantExportRecords(storage: Storage): void {
  try {
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key !== null && key.startsWith(TENANT_EXPORT_KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // A storage that refuses kept nothing.
  }
  // Called inside sign-out, an expired session and another account's arrival:
  // each listener on its own, so one that throws neither stops the others nor
  // leaves the account half signed out (api-contract-guard N1).
  for (const listener of [...forgottenListeners]) {
    try {
      listener();
    } catch {
      // A listener's fault never stops the account boundary.
    }
  }
}

/* ------------------------------------------------------- the download's abort */

/** The reason an aborted download rejects with — `fetch`'s own, so both implementations reject alike. */
export const abortError = () => new DOMException("The download was aborted.", "AbortError");

/**
 * A signal that aborts when either does — the tab's context epoch and the
 * reader's Cancel. By hand rather than `AbortSignal.any`, which not every
 * engine this build runs in has.
 */
export function eitherSignal(first: AbortSignal, second: AbortSignal | undefined): AbortSignal {
  if (second === undefined) return first;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (first.aborted || second.aborted) {
    abort();
    return controller.signal;
  }
  first.addEventListener("abort", abort, { once: true });
  second.addEventListener("abort", abort, { once: true });
  return controller.signal;
}

/** `promise`, or an `AbortError` as soon as `signal` aborts — whichever comes first. */
export function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    // Its own end — the same abort, most likely — is nobody's to hear.
    promise.catch(() => undefined);
    return Promise.reject(abortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}
