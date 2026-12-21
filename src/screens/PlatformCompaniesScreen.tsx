import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { taskaApi } from "../api/client";
import type { TenantPage } from "../api/tenants";
import { apiErrorFacts } from "../api/errors";
import { AuthShell } from "../components/AuthShell";
import { AddressLink } from "../components/CompanyRouter";
import { ErrorNote } from "../components/ErrorNote";
import { useDocumentTitle } from "../hooks/useCompanies";
import { usePlatformAccount } from "../hooks/usePlatformAccount";
import { COMPANIES_ROUTE, companyRoute, tenantStateLine } from "../lib/companies";
import { useAccountQueryClient } from "../lib/companyAddress";
import type { ScreenProps } from "./App";

const PLATFORM_TENANTS_KEY = ["platform-tenants"] as const;

/** Separate, explicitly paged platform directory. No row enters the membership cache. */
export function PlatformCompaniesScreen({ theme, toggleTheme }: ScreenProps) {
  const client = useAccountQueryClient();
  const location = useLocation();
  const heading = useRef<HTMLHeadingElement>(null);
  const me = useQuery({ queryKey: ["me"], queryFn: () => taskaApi.getCurrentUser(), staleTime: 0 }, client ?? undefined);
  const account = usePlatformAccount(me.data);
  const directory = useInfiniteQuery({
    queryKey: [...PLATFORM_TENANTS_KEY, account.actor, account.session],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }): Promise<TenantPage & { refusal?: { status: number; requestId: string | null } }> => {
      try {
        return await taskaApi.listAdministrativeTenants({ limit: 50, ...(pageParam ? { cursor: pageParam } : {}) });
      } catch (error) {
        const facts = apiErrorFacts(error);
        if (facts.status === 401 || facts.status === 403) {
          // Keep the refusal with the cached pages: a later transport failure cannot resurrect their authority.
          return { items: [], nextCursor: null, refusal: { status: facts.status, requestId: facts.requestId } };
        }
        throw error;
      }
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: account.allowed && !me.isError,
    retry: false,
    staleTime: 0,
  }, client ?? undefined);
  const facts = apiErrorFacts(directory.error ?? me.error);
  const accessRefusal = directory.data?.pages.find((page) => page.refusal)?.refusal;
  const denied = facts.status === 401 || facts.status === 403 || accessRefusal !== undefined;
  const requestId = accessRefusal?.requestId ?? facts.requestId;
  const rows = directory.data?.pages.flatMap((page) => page.items) ?? [];
  useDocumentTitle("Platform companies — Taska");
  useEffect(() => {
    if ((location.state as { focusHeading?: boolean } | null)?.focusHeading) heading.current?.focus();
  }, [location.state]);

  return (
    <AuthShell theme={theme} toggleTheme={toggleTheme}>
      <div className="companies-card platform-companies-card">
        <h1 className="auth-title" ref={heading} tabIndex={-1}>Platform companies</h1>
        <p className="companies-subtitle">Open a company with platform access. This does not add you as a member.</p>
        {me.isPending ? (
          <p className="companies-loading" role="status">Checking platform access</p>
        ) : me.isError && !denied ? (
          <div className="companies-failure">
            <ErrorNote requestId={facts.requestId}>Your platform access could not be checked.</ErrorNote>
            <button className="secondary-button auth-retry" disabled={me.isFetching}
              onClick={() => { void me.refetch(); }} type="button">Try again</button>
          </div>
        ) : !account.allowed || denied ? (
          <div className="companies-failure">
            <ErrorNote requestId={requestId}>Platform access is not available for this session. Sign in again if your access has changed.</ErrorNote>
            {account.allowed ? (
              <button className="secondary-button auth-retry" disabled={me.isFetching || directory.isFetching}
                onClick={async () => {
                  const checked = await me.refetch();
                  if (checked.isSuccess && checked.data.globalRole === "GLOBAL_ADMIN" && taskaApi.accountMfaVerified()) {
                    await directory.refetch();
                  }
                }} type="button">Check again</button>
            ) : null}
          </div>
        ) : (
          <>
            {rows.length ? (
              <ul aria-label="Platform companies" className="company-list">
                {rows.map((tenant) => {
                  const name = tenant.name ?? "Unnamed company";
                  const state = tenantStateLine(tenant, new Set());
                  return (
                    <li key={tenant.id}>
                      <AddressLink className="company-row" path={companyRoute(tenant.id)}>
                        <span className="company-row-text">
                          <span className="company-row-name" title={name}>{name}</span>
                          {state ? <span className="company-row-state">{state}</span> : null}
                        </span>
                        <ChevronRight aria-hidden="true" className="company-row-chevron" size={14} />
                      </AddressLink>
                    </li>
                  );
                })}
              </ul>
            ) : directory.isPending ? (
              <p className="companies-loading" role="status">Loading platform companies</p>
            ) : !directory.isError ? <p className="auth-text companies-empty">No companies were returned.</p> : null}
            {directory.isError ? (
              <div className="companies-failure">
                <ErrorNote live="alert" requestId={facts.requestId}>Platform companies could not be loaded.</ErrorNote>
                <button className="secondary-button auth-retry" disabled={directory.isFetching}
                  onClick={() => { void (directory.isFetchNextPageError ? directory.fetchNextPage() : directory.refetch()); }} type="button">
                  Try again
                </button>
              </div>
            ) : directory.hasNextPage ? (
              <button className="secondary-button platform-companies-more" disabled={directory.isFetching}
                onClick={() => { void directory.fetchNextPage(); }} type="button">
                {directory.isFetchingNextPage ? "Loading…" : "Load more companies"}
              </button>
            ) : null}
          </>
        )}
        <footer className="companies-footer">
          <AddressLink className="auth-ghost" path={COMPANIES_ROUTE} state={{ focusHeading: true }}>Choose a company</AddressLink>
        </footer>
      </div>
    </AuthShell>
  );
}
