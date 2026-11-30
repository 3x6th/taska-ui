import { useSyncExternalStore } from "react";
import { taskaApi } from "../../api/client";
import { isWorkspaceClosed } from "../../api/errors";
import {
  isExportId,
  onTenantExportRecordsForgotten,
  readTenantExportRecord,
  tenantExportKey,
  writeTenantExportRecord,
  type Export,
} from "../../api/tenantExports";
import { saveBlob } from "../../lib/browserFiles";
import { downloadRefusal, isExportGone } from "./companyExportText";

/*
 * What Company › Export does that belongs to the **tab**, not to the section
 * (TAS-505, DESIGN.md §4.46, art-director B4): a start whose answer has not
 * come yet, and a download. Leaving the section neither aborts nor hides
 * either — the 202 is still remembered, the archive still saved — and a return
 * shows the download in flight, or its outcome once. What ends them is the
 * tab's context: leaving the company, signing out, a closed company move the
 * session layer's epoch, which aborts the request (`WorkspaceClosedError`,
 * dropped here without a word); Cancel aborts the download alone. The
 * account's boundary also drops every download and every outcome not yet told
 * (`forgetAccountDownloads`), so the next account in the tab hears none.
 *
 * Module state, as `useCompanies`' «refused this visit» is: one per document,
 * which is what a tab is. Keyed by company, and a download by its export too.
 */

type Listener = () => void;
const listeners = new Set<Listener>();
const notify = () => {
  for (const listener of [...listeners]) listener();
};
const subscribe = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The storage the record lives in — the account session's own (`localStorage`). */
const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/* -------------------------------------------------------------- the start */

const creating = new Set<string>();

/**
 * One press of Start (ruling 6): `createTenantExport` with the press's key and
 * body. A 202 for this company whose id is a UUID is remembered for `userId`
 * here — whether or not the section is still mounted (ruling 3) — replacing
 * the previous record. Anything else is the caller's to read.
 */
export async function startCompanyExport(args: {
  companyId: string;
  userId: string | null;
  includeAttachments: boolean;
  idempotencyKey: string;
}): Promise<Export> {
  const { companyId, userId, includeAttachments, idempotencyKey } = args;
  creating.add(companyId);
  notify();
  try {
    const answer = await taskaApi.createTenantExport(companyId, { includeAttachments }, idempotencyKey);
    const local = storage();
    if (local !== null && userId !== null && isExportId(answer.id)) {
      writeTenantExportRecord(local, companyId, { userId, exportId: answer.id, includeAttachments });
    }
    return answer;
  } finally {
    creating.delete(companyId);
    notify();
  }
}

/** Whether a start of this company is out — a section mounted meanwhile draws its Start in flight. */
export function useCreatingExport(companyId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => creating.has(companyId),
    () => false,
  );
}

/* ------------------------------------------------------------ the download */

/** What a follow-up read after a refused download found (§4.46 «Отказ скачивания»). */
export type FollowUp =
  | { kind: "export"; export: Export }
  | { kind: "gone" }
  | { kind: "failed"; error: unknown };

export type DownloadOutcome =
  | { kind: "saved" }
  | { kind: "cancelled" }
  /** `followUp` is `null` when the refusal needed none (closed content, 429, no answer, the rest). */
  | { kind: "refused"; error: unknown; followUp: FollowUp | null };

/** A download on its way: the bytes the client really has — at most one notification per 250 ms (§4.46). */
export interface DownloadEntry {
  companyId: string;
  exportId: string;
  received: number;
}

/** A download that ended — handed to the company's mounted section once, or kept until one mounts. */
export interface SettledDownload {
  exportId: string;
  /** The account that pressed Download (`["me"]`'s id then): only its section is told (N2, N4). */
  userId: string | null;
  outcome: DownloadOutcome;
}

const downloads = new Map<string, DownloadEntry>();
/** Outcomes no section has been told of yet, by company, oldest first. */
const settled = new Map<string, SettledDownload[]>();
/** The mounted section of each company, told of each outcome once. */
const audiences = new Map<string, (download: SettledDownload) => void>();
const controllers = new Map<string, AbortController>();
const downloadKey = (companyId: string, exportId: string) => `${companyId}:${exportId}`;

/** How often the progress line may change (§4.46): never more than once per 250 ms. */
export const PROGRESS_INTERVAL_MS = 250;

function put(key: string, entry: DownloadEntry | null): void {
  if (entry === null) downloads.delete(key);
  else downloads.set(key, entry);
  notify();
}

/**
 * The company's record forgotten — only while it is still for `exportId`: a
 * start that answered meanwhile has put a newer one there.
 */
export function forgetExportIfCurrent(companyId: string, exportId: string): void {
  const local = storage();
  if (local === null) return;
  try {
    const raw = local.getItem(tenantExportKey(companyId));
    const parsed = raw === null ? null : (JSON.parse(raw) as { exportId?: unknown });
    if (parsed !== null && parsed.exportId === exportId) local.removeItem(tenantExportKey(companyId));
  } catch {
    // Nothing readable was kept.
  }
}

/** The record a section reads on arrival: this account's, or nothing. */
export function rememberedExport(companyId: string, userId: string) {
  const local = storage();
  return local === null ? null : readTenantExportRecord(local, companyId, userId);
}

/**
 * Downloads the archive (ruling 4): only on a press, never through the query
 * cache, one at a time per export — a second press while one is out does
 * nothing. Read whole into memory (ask A158b), then saved by the browser under
 * `fileName` (`saveBlob`). A refusal that is a 403 naming no closed content,
 * or a 404, is followed by one `getTenantExport` that decides what it was; a
 * 404 there forgets the record. The outcome carries `userId`, the account that
 * pressed: a section of another account is never told it.
 */
export function startExportDownload(companyId: string, exportId: string, fileName: string, userId: string | null): void {
  const key = downloadKey(companyId, exportId);
  if (downloads.has(key)) return;
  const controller = new AbortController();
  controllers.set(key, controller);
  put(key, { companyId, exportId, received: 0 });

  let received = 0;
  let shownAt = 0;
  let timer: number | undefined;
  /** This run is still the tab's — not dropped with the account (`forgetAccountDownloads`). */
  const current = () => controllers.get(key) === controller;
  const show = () => {
    timer = undefined;
    shownAt = Date.now();
    const entry = downloads.get(key);
    if (current() && entry && entry.received !== received) put(key, { ...entry, received });
  };
  const onProgress = (bytes: number) => {
    received = bytes;
    if (timer !== undefined) return;
    const wait = PROGRESS_INTERVAL_MS - (Date.now() - shownAt);
    if (wait <= 0) show();
    else timer = window.setTimeout(show, wait);
  };
  const settle = (outcome: DownloadOutcome | null) => {
    window.clearTimeout(timer);
    // Dropped with the account: its end is nobody's to hear, and a later run of the same export is not this one.
    if (!current()) return;
    controllers.delete(key);
    if (!downloads.has(key)) return;
    // A moved context: the company is not the tab's any more, and nothing is said here.
    if (outcome !== null) tell(companyId, { exportId, userId, outcome });
    put(key, null);
  };

  void taskaApi.downloadTenantExport(companyId, exportId, { signal: controller.signal, onProgress }).then(
    (blob) => {
      saveBlob(blob, fileName);
      settle({ kind: "saved" });
    },
    async (error: unknown) => {
      if (isWorkspaceClosed(error)) return settle(null);
      if (controller.signal.aborted) return settle({ kind: "cancelled" });
      // The company name only words the sentence; what decides is the kind.
      if (downloadRefusal(error, null).kind !== "decide") return settle({ kind: "refused", error, followUp: null });
      let followUp: FollowUp;
      try {
        followUp = { kind: "export", export: await taskaApi.getTenantExport(companyId, exportId) };
      } catch (readError) {
        if (isWorkspaceClosed(readError)) return settle(null);
        if (isExportGone(readError)) {
          forgetExportIfCurrent(companyId, exportId);
          followUp = { kind: "gone" };
        } else {
          followUp = { kind: "failed", error: readError };
        }
      }
      settle({ kind: "refused", error, followUp });
    },
  );
}

/** Cancel (§4.46): the download is aborted; its outcome is «cancelled». */
export function cancelExportDownload(companyId: string, exportId: string): void {
  controllers.get(downloadKey(companyId, exportId))?.abort();
}

/** An outcome to the company's mounted section, or kept for the next one to mount. */
function tell(companyId: string, download: SettledDownload): void {
  const audience = audiences.get(companyId);
  if (audience !== undefined) {
    audience(download);
    return;
  }
  settled.set(companyId, [...(settled.get(companyId) ?? []), download]);
}

/**
 * The company's section hears each download's outcome once (§4.46: a return
 * shows the download in flight, or its outcome once) — those that ended while
 * no section was mounted on its first task after subscribing, the rest as they
 * end. One audience per company: the mounted section.
 */
export function onExportDownloadSettled(companyId: string, listener: (download: SettledDownload) => void): () => void {
  audiences.set(companyId, listener);
  let live = true;
  queueMicrotask(() => {
    if (!live || audiences.get(companyId) !== listener) return;
    const waiting = settled.get(companyId) ?? [];
    settled.delete(companyId);
    for (const download of waiting) listener(download);
  });
  return () => {
    live = false;
    if (audiences.get(companyId) === listener) audiences.delete(companyId);
  };
}

/** The download of this export while it is on its way, as the section draws it; `null` otherwise. */
export function useExportDownload(companyId: string, exportId: string | null): DownloadEntry | null {
  return useSyncExternalStore(
    subscribe,
    () => (exportId === null ? null : (downloads.get(downloadKey(companyId, exportId)) ?? null)),
    () => null,
  );
}

/**
 * The account's downloads go with its records (N2): where `WebSessionClient`
 * forgets every `taska.tenantExport.v1:` key — sign-out, an expired session,
 * another account in a sibling tab — every download is dropped, then aborted,
 * so its end says nothing; and every outcome no section was told of is
 * forgotten, so the next account in this tab never hears the last one's.
 */
function forgetAccountDownloads(): void {
  const aborting = [...controllers.values()];
  controllers.clear();
  downloads.clear();
  settled.clear();
  for (const controller of aborting) controller.abort();
  notify();
}
onTenantExportRecordsForgotten(forgetAccountDownloads);

/** For tests: every start and download forgotten, every download aborted. */
export function resetExportTab(): void {
  for (const controller of controllers.values()) controller.abort();
  controllers.clear();
  downloads.clear();
  settled.clear();
  audiences.clear();
  creating.clear();
  notify();
}
