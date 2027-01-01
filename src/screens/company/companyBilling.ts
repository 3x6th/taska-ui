import { brand } from "../../lib/brand";
import { queryOptions, useQuery, useQueryClient, type UseQueryResult, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { taskaApi } from "../../api/client";
import { readAllDisputes, readAllInvoices, readAllRefunds, type Checkout, type Invoice, type ReturnTarget } from "../../api/billing";
import {
  CHECKOUT_ATTEMPT_PREFIX,
  browserCheckoutLocks,
  checkoutAttemptKey,
  clearCheckoutAttempt,
  markLeft,
  readCheckoutAttempt,
  withCheckoutAttempt,
  type CheckoutAttempt,
} from "../../api/checkoutAttempt";
import { apiErrorFacts, refusalCode, WorkspaceClosedError } from "../../api/errors";
import { ForeignCompanyAnswerError } from "../../api/tenants";
import { automaticCheckDue, billingAccessSnapshot, confirmBillingAccess, denyBillingAccess, denyBillingRead, recheckBillingAccess, subscribeBillingAccess } from "./billingAccess";
import { useCompanies, useCompanyName } from "../../hooks/useCompanies";
import { TENANTS_QUERY_KEY } from "../../lib/companies";
import { ME_QUERY_KEY } from "../../lib/ownAvatarLink";
import { useAccountQueryClient } from "../../lib/companyAddress";
import { POLL_LIMIT_MS, SLOW_SETUP_MS, pollDelay } from "../companySetupText";
import { saveBlob } from "../../lib/browserFiles";
import { closesAttempt, isPayable, payRefusalWords, type PayRefusalWords, type WatchStage } from "./billingText";
import { documentName, downloadRefusalWords, downloadedStatus, downloadingStatus } from "./wireText";
import { COMPANY_SUBSCRIPTION_KEY, companyTenantKey, companyTenantOptions } from "./companyGeneral";
import { retryUnanswered } from "./companyMembersQuery";
import { COMPANY_ENTITLEMENT_KEY } from "./companyPlan";
import { COMPANY_QUOTAS_KEY } from "./companyMembersQuery";

/*
 * Company › Billing (TAS-513) — its reads, the Pay press and the watch of an
 * unresolved payment, on the company session's own query client. Owner only:
 * nothing here is asked for a reader who is not `getTenant().ownerId`
 * (api-contract-guard §7); the server's 403 stays the enforcement.
 */

export const COMPANY_INVOICES_KEY = ["company-invoices"] as const;
export const companyInvoiceKey = (invoiceId: string) => ["company-invoice", invoiceId] as const;
export const companyCheckoutKey = (checkoutId: string) => ["company-checkout", checkoutId] as const;

/*
 * The billing reads as the access latch names them (`billingAccess`). A press
 * refused `OWNER_REQUIRED` goes under the read its page stands on, so that
 * read's next answer settles it.
 */
export const SUBSCRIPTION_READ = "subscription";
export const INVOICES_READ = "invoices";
export const REFUNDS_READ = "refunds";
export const DISPUTES_READ = "disputes";
export const invoiceRead = (invoiceId: string) => `invoice:${invoiceId}`;
export const checkoutRead = (checkoutId: string) => `checkout:${checkoutId}`;
export const invoiceRefundsRead = (invoiceId: string) => `invoice-refunds:${invoiceId}`;

/** Ties a query to the latch: its `OWNER_REQUIRED` hides Billing, its next answer from the server confirms access. */
export function useBillingAccessRead(companyId: string, read: string, query: Pick<UseQueryResult, "error" | "isSuccess" | "isFetchedAfterMount" | "dataUpdatedAt">): void {
  const queryClient = useQueryClient();
  const accountClient = useAccountQueryClient();
  const client = accountClient ?? queryClient;
  const { error, dataUpdatedAt } = query;
  // An answer already in the cache when the page came is no new proof.
  const answered = query.isSuccess && query.isFetchedAfterMount;
  useEffect(() => {
    denyBillingRead(client, companyId, read, error);
  }, [client, companyId, read, error]);
  useEffect(() => {
    if (answered) confirmBillingAccess(client, companyId, read);
  }, [client, companyId, read, answered, dataUpdatedAt]);
}

/** Every invoice, all pages (B3). */
export const companyInvoicesOptions = (companyId: string) =>
  queryOptions({
    queryKey: COMPANY_INVOICES_KEY,
    queryFn: () => readAllInvoices((params) => taskaApi.listInvoices(companyId, params)),
    retry: retryUnanswered,
  });

export const companyInvoiceOptions = (companyId: string, invoiceId: string) =>
  queryOptions({
    queryKey: companyInvoiceKey(invoiceId),
    queryFn: () => taskaApi.getInvoice(companyId, invoiceId),
    retry: retryUnanswered,
  });

/* --------------------------------------------- refunds and durations (TAS-514) */

export const COMPANY_REFUNDS_KEY = ["company-refunds"] as const;
export const COMPANY_DURATIONS_KEY = ["company-durations"] as const;

/** Every refund, all pages (B11) — the owner's. TAS-620 reads scoped invoice history separately. */
export const companyRefundsOptions = (companyId: string) =>
  queryOptions({
    queryKey: COMPANY_REFUNDS_KEY,
    queryFn: () => readAllRefunds((params) => taskaApi.listRefunds(companyId, params)),
    retry: retryUnanswered,
  });

/* ---------------------------------------------------- disputes (TAS-516) */

export const COMPANY_DISPUTES_KEY = ["company-disputes"] as const;

/** Every dispute, all pages (guard B3) — the owner's; never joined to an invoice or to the restrictions (A91). */
export const companyDisputesOptions = (companyId: string) =>
  queryOptions({
    queryKey: COMPANY_DISPUTES_KEY,
    queryFn: () => readAllDisputes((params) => taskaApi.listDisputes(companyId, params)),
    retry: retryUnanswered,
  });

/**
 * The company's durations (Q3, decision 4): read on arrival and on every
 * return to the tab — `private, no-store`, current for 30 s at most — and
 * never on an interval. A failure only drops the number; it is not said.
 */
export const companyDurationsOptions = (companyId: string) =>
  queryOptions({
    queryKey: COMPANY_DURATIONS_KEY,
    queryFn: () => taskaApi.getTenantCapabilities(companyId),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: "always",
  });

/** The largest delay `setTimeout` takes; a due date further away needs no timer this visit. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * Whether the local clock has passed `iso`, re-rendering once when it does,
 * and calling `onPass` then — **wording and one re-read only** (B3, A85): the
 * server, not this, ends an invoice.
 */
export function usePassedAt(iso: string | null, onPass?: () => void): boolean {
  const [now, setNow] = useState(() => Date.now());
  const at = iso === null ? Number.NaN : Date.parse(iso);
  const latest = useRef(onPass);
  useEffect(() => {
    latest.current = onPass;
  });
  useEffect(() => {
    if (Number.isNaN(at)) return;
    const left = at - Date.now();
    if (left <= 0 || left > MAX_TIMER_MS) return;
    const timer = window.setTimeout(() => {
      setNow(Date.now());
      latest.current?.();
    }, left);
    return () => window.clearTimeout(timer);
  }, [at]);
  return !Number.isNaN(at) && at <= now;
}

/** Reads again when the reader comes back to the tab (B3: «re-read on entry, on return to the tab») — no polling. */
export function useReadOnReturn(enabled: boolean, read: () => void): void {
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  useEffect(() => {
    if (!enabled) return;
    let last = 0;
    const onReturn = () => {
      // `visibilitychange` and `focus` arrive together on a return: one read.
      if (document.visibilityState !== "visible" || Date.now() - last < 500) return;
      last = Date.now();
      latest.current();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [enabled]);
}

/** A refusal of «Download PDF», as the page says it: its words, the request id, a key that remounts the note per press (B10). */
export interface DownloadRefusal {
  text: string;
  words: string | null;
  requestId: string | null;
  key: number;
}

/**
 * «Download PDF» (B10, decision 5): one press at a time — presses while one
 * is out send nothing —, an authenticated fetch with the session of the
 * address's company, the bytes handed straight to `saveBlob` and dropped —
 * never cached, stored or opened here. The hidden status says it started and
 * that it is done; a refusal is said with its id, and an `OWNER_REQUIRED` one
 * re-reads who owns the company. Focus is never moved.
 */
export function useInvoiceDownload(companyId: string, company: string | null, accessRead: string) {
  const queryClient = useQueryClient();
  const accountClient = useAccountQueryClient();
  const [pending, setPending] = useState<string | null>(null);
  const busy = useRef(false);
  const [status, setStatus] = useState<{ text: string; seq: number } | null>(null);
  const [refusal, setRefusal] = useState<(DownloadRefusal & { invoiceId: string }) | null>(null);
  const seq = useRef(0);
  const download = useCallback(
    async (invoice: Pick<Invoice, "id" | "number">) => {
      if (busy.current) return;
      busy.current = true;
      seq.current += 1;
      setPending(invoice.id);
      setRefusal(null);
      setStatus({ text: downloadingStatus(invoice.number), seq: seq.current });
      try {
        const document = await taskaApi.getInvoiceDocument(companyId, invoice.id);
        saveBlob(document.blob, documentName(invoice.number, document.fileName));
        seq.current += 1;
        setStatus({ text: downloadedStatus(invoice.number), seq: seq.current });
      } catch (error) {
        seq.current += 1;
        setStatus(null);
        const words = downloadRefusalWords(error, company);
        setRefusal({ ...words, requestId: apiErrorFacts(error).requestId, key: seq.current, invoiceId: invoice.id });
        if (refusalCode(error) === "OWNER_REQUIRED") {
          denyBillingAccess(accountClient ?? queryClient, companyId, accessRead, apiErrorFacts(error).requestId);
          // Who owns it is the re-read company's to say (§4.39's G6).
          void queryClient.invalidateQueries({ queryKey: companyTenantKey(companyId) });
          void accountClient?.invalidateQueries({ queryKey: TENANTS_QUERY_KEY });
        }
      } finally {
        busy.current = false;
        setPending(null);
      }
    },
    [companyId, company, accessRead, queryClient, accountClient],
  );
  return { download, pending, status, refusal };
}

/**
 * The reader and the company, and whether the reader owns it — `getTenant()
 * .ownerId` = the reader, read first (api-contract-guard §7): no billing
 * request goes out before it says so. Only when the company read failed does
 * the reader's list row decide — and it keeps deciding while that read is
 * asked again (`isFetched`: a failed read without data goes back to `pending`),
 * so a return to the tab does not take the page, and a draft on it, away.
 */
export function useBillingReader(companyId: string) {
  const client = useQueryClient();
  const accountClient = useAccountQueryClient();
  const accessClient = accountClient ?? client;
  const subscribe = useCallback((listener: () => void) => subscribeBillingAccess(accessClient, companyId, listener), [accessClient, companyId]);
  const snapshot = useCallback(() => billingAccessSnapshot(accessClient, companyId), [accessClient, companyId]);
  const access = useSyncExternalStore(subscribe, snapshot, snapshot);
  const companies = useCompanies();
  const listedName = useCompanyName(companyId);
  const row = companies.data?.find((tenant) => tenant.id === companyId) ?? null;
  const me = useQuery({ queryKey: ME_QUERY_KEY, queryFn: () => taskaApi.getCurrentUser() });
  const tenantQuery = useQuery(companyTenantOptions(companyId));
  const tenant = tenantQuery.data ?? null;
  const meId = me.data?.id ?? null;
  const ownership = tenant ?? (tenantQuery.isFetched ? row : null);
  const ownerId = ownership?.ownerId ?? null;
  const known = meId !== null && (tenant !== null || tenantQuery.isFetched);
  const checkAccess = useCallback(() => { void recheckBillingAccess(client, accountClient, companyId, meId); }, [client, accountClient, companyId, meId]);
  useEffect(() => { if (automaticCheckDue(access, client)) checkAccess(); }, [access, client, checkAccess]);
  return {
    meId,
    tenant,
    /** The company, or its list row, as `owner` was decided from. */
    ownership,
    tenantQuery,
    company: tenant?.name ?? listedName,
    known,
    owner: !access.blocked && known && ownerId !== null && ownerId === meId,
    accessBlocked: access.blocked,
    accessChecking: access.checking,
    accessRequestId: access.requestId,
    checkAccess,
  };
}

/* ------------------------------------------------- the attempt records */

/** Fired in this tab after it changed a record; other tabs hear `storage`. */
const ATTEMPTS_EVENT = "taska-checkout-attempts";
export const notifyAttempts = () => window.dispatchEvent(new Event(ATTEMPTS_EVENT));

const subscribeAttempts = (listener: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(CHECKOUT_ATTEMPT_PREFIX)) listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(ATTEMPTS_EVENT, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(ATTEMPTS_EVENT, listener);
  };
};

const storageOf = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** Every record of this account in this company, as one string — a stable snapshot for `useSyncExternalStore`. */
function attemptsSnapshot(userId: string | null, tenantId: string): string {
  const storage = storageOf();
  if (storage === null || userId === null) return "";
  const prefix = `${CHECKOUT_ATTEMPT_PREFIX}${userId}.${tenantId}.`;
  const parts: string[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key !== null && key.startsWith(prefix)) parts.push(`${key}=${storage.getItem(key) ?? ""}`);
    }
  } catch {
    return "";
  }
  return parts.sort().join("\n");
}

/**
 * This account's open records in this company, by invoice — following other
 * tabs (`storage`) and this one (`notifyAttempts`).
 */
export function useCheckoutAttempts(userId: string | null, tenantId: string): ReadonlyMap<string, CheckoutAttempt> {
  const snapshot = useSyncExternalStore(subscribeAttempts, () => attemptsSnapshot(userId, tenantId));
  return useMemo(() => {
    const records = new Map<string, CheckoutAttempt>();
    const storage = storageOf();
    if (storage === null || userId === null || snapshot === "") return records;
    for (const line of snapshot.split("\n")) {
      const key = line.slice(0, line.indexOf("="));
      const invoiceId = key.slice(`${CHECKOUT_ATTEMPT_PREFIX}${userId}.${tenantId}.`.length);
      const record = readCheckoutAttempt(storage, userId, tenantId, invoiceId);
      if (record !== null && checkoutAttemptKey(userId, tenantId, invoiceId) === key) records.set(invoiceId, record);
    }
    return records;
  }, [snapshot, userId, tenantId]);
}

/** An attempt is unresolved once the server has answered it with a checkout: Pay waits for it (B4, B6). */
export const unresolved = (record: CheckoutAttempt | undefined | null): record is CheckoutAttempt & { checkoutId: string } =>
  record !== undefined && record !== null && record.checkoutId !== undefined;

/**
 * Closes the record of `key` — and only while the record still holds that key
 * (release-reviewer N2): what is closed is the attempt the server answered
 * about, never another tab's live one written since.
 */
export function closeAttempt(userId: string, tenantId: string, invoiceId: string, key: string): void {
  const storage = storageOf();
  if (storage === null) return;
  clearCheckoutAttempt(storage, userId, tenantId, invoiceId, key);
  notifyAttempts();
}

/** This document was loaded by Back or Forward — the provider's page left without the back/forward cache. */
function loadedByHistory(): boolean {
  try {
    const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    return entry?.type === "back_forward";
  } catch {
    return false;
  }
}

/** The attempts this document has already marked as left on its load — once each. */
const leftOnLoad = new Set<string>();

/**
 * Back from the provider is the cancel address's hint too (the orchestrator's
 * N3): an attempt that has a checkout and no `leftAt` gets one — whether the
 * page came back from the back/forward cache (`pageshow` persisted) or was
 * loaded afresh by Back. A wording hint only: a SUCCEEDED or PAID still wins.
 * Answers whether it marked anything.
 */
function markLeftOnBack(record: CheckoutAttempt | null): boolean {
  const storage = storageOf();
  if (storage === null || !unresolved(record) || record.leftAt !== undefined) return false;
  markLeft(storage, record);
  notifyAttempts();
  return true;
}

/* ------------------------------------------------------------ the press */

export interface PayRefusal {
  invoiceId: string;
  words: PayRefusalWords;
  requestId: string | null;
  /** Remounts the `ErrorNote` per attempt (B8), so each refusal is announced. */
  key: number;
}

/**
 * The Pay press (art-director B4, B8; api-contract-guard §2): one per invoice
 * at a time — a second press while one is out sends nothing, whether it is
 * the same click twice or another tab (the record's lock) —, the attempt's
 * key read or created before anything leaves, and the payment page opened in
 * this tab with `location.assign`. In flight from the press until the page
 * unloads. Back from the provider makes it idle again and re-reads; when the
 * attempt had a checkout it is marked as left (N3) and `returnFocusRequest`
 * moves — the page puts focus on «Return to payment» — otherwise focus goes
 * back on the button pressed. `checkBackOnLoad` is the same for a page that
 * Back loaded afresh (no back/forward cache).
 */
export function usePayInvoice(options: {
  companyId: string;
  userId: string | null;
  returnTarget: ReturnTarget;
  company: string | null;
  creationDeadline?: string | null;
  /** The read a refused press is latched under. */
  accessRead: string;
}) {
  const { companyId, userId, returnTarget, company, creationDeadline, accessRead } = options;
  const queryClient = useQueryClient();
  const accountClient = useAccountQueryClient();
  const [pending, setPending] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const [refusal, setRefusal] = useState<PayRefusal | null>(null);
  const refusals = useRef(0);
  const [inProgress, setInProgress] = useState<string | null>(null);
  const pressed = useRef<HTMLElement | null>(null);
  const pressedInvoice = useRef<string | null>(null);
  /** Moves when Back from the provider left an attempt with a checkout: the page focuses «Return to payment». */
  const [returnFocusRequest, setReturnFocusRequest] = useState(0);
  const [returnFocusInvoice, setReturnFocusInvoice] = useState<string | null>(null);

  const reread = useCallback(
    (invoiceId: string) => {
      void queryClient.invalidateQueries({ queryKey: COMPANY_INVOICES_KEY });
      void queryClient.invalidateQueries({ queryKey: companyInvoiceKey(invoiceId) });
    },
    [queryClient],
  );

  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      pendingRef.current = false;
      setPending(null);
      void queryClient.invalidateQueries({ queryKey: COMPANY_INVOICES_KEY });
      void queryClient.invalidateQueries({ queryKey: ["company-invoice"] });
      const storage = storageOf();
      const invoiceId = pressedInvoice.current;
      const record = storage !== null && userId !== null && invoiceId !== null ? readCheckoutAttempt(storage, userId, companyId, invoiceId) : null;
      // Marked now, or already (a second Back after «Return to payment»): either way it reads as left.
      if (invoiceId !== null && unresolved(record)) {
        markLeftOnBack(record);
        setReturnFocusInvoice(invoiceId);
        setReturnFocusRequest((value) => value + 1);
        return;
      }
      pressed.current?.focus();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [queryClient, userId, companyId]);

  /** Back loaded this page afresh (no back/forward cache): the same hint, once per attempt and document. */
  const checkBackOnLoad = useCallback((record: CheckoutAttempt | null) => {
    if (!unresolved(record) || !loadedByHistory()) return;
    const id = `${record.tenantId}:${record.invoiceId}:${record.checkoutId}`;
    if (leftOnLoad.has(id)) return;
    leftOnLoad.add(id);
    markLeftOnBack(record);
    setReturnFocusInvoice(record.invoiceId);
    setReturnFocusRequest((value) => value + 1);
  }, []);

  const pay = async (invoice: Invoice, trigger: HTMLElement | null) => {
    const storage = storageOf();
    if (pendingRef.current || userId === null || storage === null) return;
    pendingRef.current = true;
    pressed.current = trigger;
    pressedInvoice.current = invoice.id;
    setPending(invoice.id);
    setRefusal(null);
    setInProgress(null);
    let checkout: Checkout;
    /** The key this press sent: a refusal closes its record only while the record still holds it (N2). */
    let sentKey: string | null = null;
    try {
      checkout = await withCheckoutAttempt(
        { storage, locks: browserCheckoutLocks(), userId, tenantId: companyId, invoiceId: invoice.id, returnTarget },
        (key, target) => {
          sentKey = key;
          return taskaApi.createCheckout(companyId, invoice.id, target, key);
        },
      );
    } catch (error) {
      pendingRef.current = false;
      setPending(null);
      if (closesAttempt(error) && sentKey !== null) closeAttempt(userId, companyId, invoice.id, sentKey);
      else notifyAttempts();
      reread(invoice.id);
      const code = refusalCode(error);
      if (code === "OWNER_REQUIRED") {
        denyBillingAccess(accountClient ?? queryClient, companyId, accessRead, apiErrorFacts(error).requestId);
        // Who owns it is the re-read company's to say (§4.39's G6).
        void queryClient.invalidateQueries({ queryKey: companyTenantKey(companyId) });
        void accountClient?.invalidateQueries({ queryKey: TENANTS_QUERY_KEY });
      }
      if (code === "INVALID_STATE" || code === "IDEMPOTENCY_CONFLICT") {
        // Re-read, and follow it: still payable means another attempt is active (A57). The key's
        // conflict is followed the same way (api-contract-guard F1): the record pins its body, so
        // develop's IDEMPOTENCY_CONFLICT for another active key is that answer.
        let fresh: Invoice | null;
        try {
          fresh = await queryClient.fetchQuery({ ...companyInvoiceOptions(companyId, invoice.id), staleTime: 0 });
        } catch {
          fresh = null;
        }
        if (fresh !== null && isPayable(fresh)) setInProgress(invoice.id);
        return;
      }
      const words = payRefusalWords(error, company, { creationDeadline });
      if (words === null) return;
      refusals.current += 1;
      setRefusal({ invoiceId: invoice.id, words, requestId: apiErrorFacts(error).requestId, key: refusals.current });
      return;
    }
    notifyAttempts();
    if (checkout.redirect !== null && (checkout.state === "CREATED" || checkout.state === "PENDING")) {
      // The page goes; until it does, the button stays in flight.
      checkout.redirect.go();
      return;
    }
    // Answered without a page to open — a replay of an attempt that has moved
    // on: the watch reads where it is.
    pendingRef.current = false;
    setPending(null);
    reread(invoice.id);
    if (checkout.redirect === null && (checkout.state === "CREATED" || checkout.state === "PENDING")) {
      refusals.current += 1;
      setRefusal({ invoiceId: invoice.id, words: { text: `${brand().name} couldn’t open the payment page.`, words: null }, requestId: null, key: refusals.current });
    }
  };

  /** «Return to payment» is leaving for the provider too: Back from there is handled as Back from a Pay. */
  const noteLeaving = useCallback((invoiceId: string, trigger: HTMLElement | null) => {
    pressedInvoice.current = invoiceId;
    pressed.current = trigger;
  }, []);

  return { pay, pending, refusal, inProgress, returnFocusRequest, returnFocusInvoice, checkBackOnLoad, noteLeaving };
}

/** Calls `onRestore` when the page comes back from the back/forward cache — a control left in flight becomes idle again. */
export function useRestoredFromCache(onRestore: () => void): void {
  const latest = useRef(onRestore);
  useEffect(() => {
    latest.current = onRestore;
  });
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) latest.current();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
}

/** Captured when a request executes, never from a render or a cached answer. */
function checkoutReadContext(companyId: string, accessClient?: QueryClient, sessionId = taskaApi.currentWorkspace()?.tenantSessionId) {
  const accountVersion = taskaApi.accountContextVersion();
  const generation = accessClient ? billingAccessSnapshot(accessClient, companyId).generation : null;
  const sameSession = () => {
    const current = taskaApi.currentWorkspace();
    return sessionId !== undefined && current?.tenantId === companyId && current.tenantSessionId === sessionId && taskaApi.accountContextVersion() === accountVersion;
  };
  const canContinue = () => {
    if (!sameSession()) return false;
    if (!accessClient) return true;
    const access = billingAccessSnapshot(accessClient, companyId);
    return !access.blocked && access.generation === generation;
  };
  return { sameSession, canContinue };
}

/** Complete the access bookkeeping even if the checkout observer has left or changed keys. */
async function readBillingCheckout(companyId: string, checkoutId: string, accessClient?: QueryClient, context = checkoutReadContext(companyId, accessClient)) {
  if (!context.canContinue()) throw new WorkspaceClosedError();
  try {
    const checkout = await taskaApi.getCheckout(companyId, checkoutId);
    if (!context.sameSession()) throw new WorkspaceClosedError();
    // A pre-refusal promise reused on re-enable is not a new successful read.
    if (accessClient && context.canContinue()) confirmBillingAccess(accessClient, companyId, checkoutRead(checkoutId));
    return checkout;
  } catch (error) {
    if (!context.sameSession()) throw new WorkspaceClosedError();
    if (accessClient) denyBillingRead(accessClient, companyId, checkoutRead(checkoutId), error);
    throw error;
  }
}

/** A stale answer may neither navigate nor restart reads, even after access has reopened. */
export type ReturnOutcome = "went" | "unavailable" | "lost" | "stale";

/** «Return to payment»: the same checkout, guarded immediately before any navigation or follow-up read. */
export async function returnToPayment(companyId: string, checkoutId: string, invoiceId: string, options: { accessClient?: QueryClient; onUnavailable: () => void }): Promise<ReturnOutcome> {
  const context = checkoutReadContext(companyId, options.accessClient);
  const checkout = await readBillingCheckout(companyId, checkoutId, options.accessClient, context);
  if (!context.canContinue()) return "stale";
  // Bound to the record's invoice (api-contract-guard F5): another's is a lost checkout, never opened.
  if (checkout.invoiceId !== null && checkout.invoiceId !== invoiceId) return "lost";
  if (checkout.redirect === null || (checkout.state !== "CREATED" && checkout.state !== "PENDING")) {
    if (context.canContinue()) options.onUnavailable();
    return "unavailable";
  }
  if (!context.canContinue()) return "stale";
  checkout.redirect.go();
  return "went";
}

/* ------------------------------------------------------------ the watch */

const INVOICE_ENDED: ReadonlySet<string> = new Set(["PAID", "EXPIRED", "VOID"]);
const CHECKOUT_ENDED: ReadonlySet<string> = new Set(["FAILED", "EXPIRED"]);

/** A checkout read that will never answer for this company: not here, or about another invoice. */
export const isLostCheckout = (error: unknown) =>
  error instanceof ForeignCompanyAnswerError || refusalCode(error) === "RESOURCE_NOT_FOUND" || apiErrorFacts(error).status === 404;

/**
 * An invoice, and — while an attempt of it is unresolved — its checkout, read
 * together at the provisioning cadence (art-director B6): 1, 2, 4, 8 s, then
 * every 10 s, paused in a hidden tab, read again on return; the copy changes
 * after 30 s; after 5 minutes the reads stop (UNKNOWN then reads on focus
 * only; the rest offers «Check again»). Stops for good once the invoice is
 * PAID, EXPIRED or VOID or the checkout FAILED or EXPIRED. No spinner, no
 * timer on screen.
 */
export function usePaymentWatch(options: {
  companyId: string;
  invoiceId: string | null;
  record: CheckoutAttempt | null;
  enabled: boolean;
  /** `false`: the invoice is read only while a payment of it is watched — the card has its list row (F4). */
  readUnwatched?: boolean;
  /** The initial-payment card has its own lifecycle, outside the Billing access latch. */
  billingAccess?: boolean;
}) {
  const { companyId, invoiceId, record, enabled, readUnwatched = true, billingAccess = true } = options;
  const queryClient = useQueryClient();
  const accountClient = useAccountQueryClient();
  const accessClient = billingAccess ? (accountClient ?? queryClient) : undefined;
  const sessionId = taskaApi.currentWorkspace()?.tenantSessionId;
  const checkoutId = unresolved(record) ? record.checkoutId : null;
  const watching = enabled && checkoutId !== null && invoiceId !== null;
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [stage, setStage] = useState<WatchStage>("fresh");

  useEffect(() => {
    if (!watching) return;
    const left = (ms: number) => Math.max(0, ms - (Date.now() - startedAt));
    const slow = window.setTimeout(() => setStage((current) => (current === "fresh" ? "slow" : current)), left(SLOW_SETUP_MS));
    const stop = window.setTimeout(() => setStage("stopped"), left(POLL_LIMIT_MS));
    return () => {
      window.clearTimeout(slow);
      window.clearTimeout(stop);
    };
  }, [watching, startedAt]);

  const live = watching && stage !== "stopped";
  const reads = (state: { dataUpdateCount: number; errorUpdateCount: number }) => state.dataUpdateCount + state.errorUpdateCount - 1;

  const invoiceQuery = useQuery({
    ...companyInvoiceOptions(companyId, invoiceId ?? ""),
    enabled: enabled && invoiceId !== null && (readUnwatched || watching),
    ...(watching ? { staleTime: 0, refetchOnWindowFocus: "always" as const } : {}),
    refetchInterval: (query) => {
      if (!live || INVOICE_ENDED.has(query.state.data?.state ?? "")) return false;
      return pollDelay(Math.max(0, reads(query.state)));
    },
  });
  const ended = INVOICE_ENDED.has(invoiceQuery.data?.state ?? "");
  const checkoutQuery = useQuery({
    queryKey: companyCheckoutKey(checkoutId ?? ""),
    queryFn: () => readBillingCheckout(companyId, checkoutId as string, accessClient, checkoutReadContext(companyId, accessClient, sessionId)),
    enabled: watching && !ended,
    retry: retryUnanswered,
    staleTime: 0,
    refetchOnWindowFocus: "always",
    refetchInterval: (query) => {
      if (!live || ended || CHECKOUT_ENDED.has(query.state.data?.state ?? "") || (query.state.error && isLostCheckout(query.state.error))) return false;
      return pollDelay(Math.max(0, reads(query.state)));
    },
  });
  // The checkout must be this invoice's (api-contract-guard §1, binding).
  const foreign = checkoutQuery.data !== undefined && checkoutQuery.data.invoiceId !== null && checkoutQuery.data.invoiceId !== invoiceId;

  const checkAgain = () => {
    setStage("fresh");
    setStartedAt(Date.now());
    void invoiceQuery.refetch();
    void checkoutQuery.refetch();
  };

  return {
    invoiceQuery,
    checkoutQuery,
    checkout: foreign ? null : (checkoutQuery.data ?? null),
    lost: foreign || (checkoutQuery.isError && isLostCheckout(checkoutQuery.error)),
    stage,
    checkAgain,
    watching,
  };
}

/**
 * What a settled payment makes the tab read again, once (the guard's §4): the
 * company, its subscription, its entitlement and — since TAS-515 (F3) — its
 * quota snapshot, whose limits a plan change moves: rights come from them,
 * never from the payment; and the reader's list, whose row says whether it
 * opened.
 */
export function useRereadAfterPaid() {
  const queryClient = useQueryClient();
  const accountClient = useAccountQueryClient();
  return useCallback(
    (companyId: string) => {
      void queryClient.invalidateQueries({ queryKey: companyTenantKey(companyId) });
      void queryClient.invalidateQueries({ queryKey: COMPANY_SUBSCRIPTION_KEY });
      void queryClient.invalidateQueries({ queryKey: COMPANY_ENTITLEMENT_KEY });
      void queryClient.invalidateQueries({ queryKey: COMPANY_QUOTAS_KEY });
      void queryClient.invalidateQueries({ queryKey: COMPANY_INVOICES_KEY });
      void accountClient?.invalidateQueries({ queryKey: TENANTS_QUERY_KEY });
    },
    [queryClient, accountClient],
  );
}

export { INVOICE_ENDED, CHECKOUT_ENDED };
