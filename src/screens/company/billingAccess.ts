import type { QueryClient } from "@tanstack/react-query";
import { taskaApi } from "../../api/client";
import { apiErrorFacts, refusalCode } from "../../api/errors";
import { TENANTS_QUERY_KEY, tenantsQueryOptions } from "../../lib/companies";
import { companyTenantKey, companyTenantOptions } from "./companyGeneral";

/**
 * One automatic recheck per situation; after it, only «Check access» rechecks.
 * `checkedBy` is the company client whose recheck ran last: a new company
 * session has a new client, so it gets an automatic recheck of its own.
 * `refused` names the billing reads refused since each last answered: once
 * every one of them has really answered (`confirmBillingAccess`), a later
 * refusal is a new situation too. The company reads alone never are — they are
 * what keeps naming the reader while billing keeps refusing.
 */
interface AccessState {
  blocked: boolean;
  checking: boolean;
  checkedBy: QueryClient | null;
  refused: ReadonlySet<string>;
  generation: number;
  requestId: string | null;
}
const OPEN: AccessState = { blocked: false, checking: false, checkedBy: null, refused: new Set(), generation: 0, requestId: null };
interface Entry { state: AccessState; listeners: Set<() => void> }
// Account-client lifetime survives a Billing remount and company-client replacement,
// but ends with the account context. Only an access latch is retained, never financial data.
const accounts = new WeakMap<QueryClient, Map<string, Entry>>();
function entry(client: QueryClient, companyId: string): Entry {
  let companies = accounts.get(client);
  if (!companies) { companies = new Map(); accounts.set(client, companies); }
  let current = companies.get(companyId);
  if (!current) { current = { state: OPEN, listeners: new Set() }; companies.set(companyId, current); }
  return current;
}
function publish(target: Entry, state: AccessState) { target.state = state; for (const listener of target.listeners) listener(); }
export const billingAccessSnapshot = (client: QueryClient, companyId: string) => entry(client, companyId).state;
export function subscribeBillingAccess(client: QueryClient, companyId: string, listener: () => void) {
  const target = entry(client, companyId); target.listeners.add(listener);
  return () => { target.listeners.delete(listener); };
}
/** Whether a refusal seen from this company client still has its automatic recheck. */
export const automaticCheckDue = (state: AccessState, client: QueryClient) => state.blocked && !state.checking && state.checkedBy !== client;
/** `read` names the billing read or write refused `OWNER_REQUIRED`; the same name goes to `confirmBillingAccess`. */
export function denyBillingAccess(client: QueryClient, companyId: string, read: string, requestId: string | null) {
  const target = entry(client, companyId);
  const { checking, checkedBy, refused, generation } = target.state;
  // Refused while a recheck is out: a read sent before Billing was hidden. It voids that proof, so the recheck
  // is due again — bounded, since nothing is sent while hidden.
  publish(target, { blocked: true, checking: false, checkedBy: checking ? null : checkedBy, refused: new Set(refused).add(read), generation: generation + 1, requestId });
}
/** The refusals already reported: a cached one, seen again by a page that comes back, is not a new one. */
const reported = new WeakSet<object>();
/** Hides Billing for a read's `OWNER_REQUIRED`, once per refusal. Any other error is not about access. */
export function denyBillingRead(client: QueryClient, companyId: string, read: string, error: unknown) {
  if (refusalCode(error) !== "OWNER_REQUIRED" || typeof error !== "object" || error === null || reported.has(error)) return;
  reported.add(error);
  denyBillingAccess(client, companyId, read, apiErrorFacts(error).requestId);
}
/** A refused read has answered for real. Ignored while hidden: that answer is older than the refusal. */
export function confirmBillingAccess(client: QueryClient, companyId: string, read: string) {
  const target = entry(client, companyId);
  if (target.state.blocked || !target.state.refused.has(read)) return;
  const refused = new Set(target.state.refused);
  refused.delete(read);
  publish(target, { ...target.state, refused, checkedBy: refused.size === 0 ? null : target.state.checkedBy });
}
export async function recheckBillingAccess(client: QueryClient, accountClient: QueryClient | null, companyId: string, readerId: string | null) {
  const target = entry(accountClient ?? client, companyId);
  if (!target.state.blocked || target.state.checking || !readerId || !accountClient) return;
  const generation = target.state.generation;
  publish(target, { ...target.state, checking: true, checkedBy: client });
  try {
    // An in-flight read started before OWNER_REQUIRED cannot serve as new proof.
    await Promise.all([
      client.cancelQueries({ queryKey: companyTenantKey(companyId), exact: true }),
      accountClient.cancelQueries({ queryKey: TENANTS_QUERY_KEY, exact: true }),
    ]);
    await Promise.all([
      client.invalidateQueries({ queryKey: companyTenantKey(companyId), exact: true, refetchType: "none" }),
      accountClient.invalidateQueries({ queryKey: TENANTS_QUERY_KEY, exact: true, refetchType: "none" }),
    ]);
    const [tenant, companies] = await Promise.all([
      client.fetchQuery({ ...companyTenantOptions(companyId), staleTime: 0, retry: false }),
      accountClient.fetchQuery({ ...tenantsQueryOptions(taskaApi), staleTime: 0, retry: false }),
    ]);
    if (target.state.generation !== generation) return;
    // Both fresh reads have to name the same owner. The reader: Billing opens. Somebody else: the latch has
    // nothing left to ask, and the company as just read keeps Billing closed with the owner-only line.
    const listedOwner = companies.find((company) => company.id === companyId)?.ownerId ?? null;
    const agreed = tenant.ownerId !== null && tenant.ownerId === listedOwner;
    publish(target, { ...target.state, blocked: !agreed, checking: false, requestId: agreed ? null : target.state.requestId });
  } catch {
    if (target.state.generation === generation) publish(target, { ...target.state, checking: false });
  }
}
