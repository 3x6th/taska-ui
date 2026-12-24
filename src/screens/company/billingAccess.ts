import type { QueryClient } from "@tanstack/react-query";
import { taskaApi } from "../../api/client";
import { TENANTS_QUERY_KEY, tenantsQueryOptions } from "../../lib/companies";
import { companyTenantKey, companyTenantOptions } from "./companyGeneral";

interface AccessState { blocked: boolean; checking: boolean; attempted: boolean; generation: number; requestId: string | null }
const OPEN: AccessState = { blocked: false, checking: false, attempted: false, generation: 0, requestId: null };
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
export function denyBillingAccess(client: QueryClient, companyId: string, requestId: string | null = null) {
  const target = entry(client, companyId);
  publish(target, { blocked: true, checking: false, attempted: false, generation: target.state.generation + 1, requestId });
}
export async function recheckBillingAccess(client: QueryClient, accountClient: QueryClient | null, companyId: string, readerId: string | null) {
  const target = entry(accountClient ?? client, companyId);
  if (!target.state.blocked || target.state.checking || !readerId || !accountClient) return;
  const generation = target.state.generation;
  publish(target, { ...target.state, checking: true, attempted: true });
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
    const owner = tenant.ownerId === readerId && companies.some((company) => company.id === companyId && company.ownerId === readerId);
    publish(target, { ...target.state, blocked: !owner, checking: false, requestId: owner ? null : target.state.requestId });
  } catch {
    if (target.state.generation === generation) publish(target, { ...target.state, checking: false });
  }
}
