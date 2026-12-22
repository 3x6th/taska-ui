import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
  const [lastProfileError, setLastProfileError] = useState<Error | null>(null);
  if (me.error && me.error !== lastProfileError) setLastProfileError(me.error);
  else if (me.isSuccess && !me.isFetching && lastProfileError) setLastProfileError(null);
  const profileError = me.error ?? lastProfileError;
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
    enabled: account.allowed && profileError === null,
    retry: false,
    staleTime: 0,
  }, client ?? undefined);
  const [lastDirectoryError, setLastDirectoryError] = useState<Error | null>(null);
  if (directory.error && directory.error !== lastDirectoryError) setLastDirectoryError(directory.error);
  else if (directory.isSuccess && !directory.isFetching && lastDirectoryError) setLastDirectoryError(null);
  const directoryError = directory.error ?? lastDirectoryError;
  const [reading, setReading] = useState(false);
  const sending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && taskaApi.currentAccountId() === account.actor &&
    taskaApi.currentAccountSessionId() === account.session;
  const busy = reading || me.isFetching || directory.isFetching;
  const read = async (work: () => Promise<unknown>) => {
    if (sending.current || busy || !current()) return;
    sending.current = true;
    setReading(true);
    try { await work(); }
    finally { sending.current = false; if (mounted.current) setReading(false); }
  };
  const facts = apiErrorFacts(profileError ?? directoryError);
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
        {me.isPending && !profileError ? (
          <p className="companies-loading" role="status">Checking platform access</p>
        ) : profileError && !denied ? (
          <div className="companies-failure">
            <ErrorNote requestId={facts.requestId}>Your platform access could not be checked.</ErrorNote>
            <button className="secondary-button auth-retry" aria-disabled={busy || undefined}
              onClick={() => { void read(() => me.refetch({ cancelRefetch: false })); }} type="button">Try again</button>
          </div>
        ) : !account.allowed || denied ? (
          <div className="companies-failure">
            <ErrorNote requestId={requestId}>Platform access is not available for this session. Sign in again if your access has changed.</ErrorNote>
            {account.allowed ? (
              <button className="secondary-button auth-retry" aria-disabled={busy || undefined}
                onClick={() => { void read(async () => {
                  const checked = await me.refetch({ cancelRefetch: false });
                  if (current() && checked.isSuccess && checked.data.id === account.actor &&
                      checked.data.globalRole === "GLOBAL_ADMIN" && taskaApi.accountMfaVerified()) {
                    await directory.refetch({ cancelRefetch: false });
                  }
                }); }} type="button">Check again</button>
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
            ) : directory.isPending && !directoryError ? (
              <p className="companies-loading" role="status">Loading platform companies</p>
            ) : !directoryError ? <p className="auth-text companies-empty">No companies were returned.</p> : null}
            {directoryError || directory.hasNextPage ? (
              <div className={directoryError ? "companies-failure" : undefined}>
                {directoryError ? <ErrorNote live="alert" requestId={facts.requestId}>Platform companies could not be loaded.</ErrorNote> : null}
                <button className={`secondary-button ${directoryError ? "auth-retry" : "platform-companies-more"}`}
                  aria-disabled={busy || undefined}
                  onClick={() => { void read(() => directoryError
                    ? directory.isFetchNextPageError ? directory.fetchNextPage({ cancelRefetch: false }) : directory.refetch({ cancelRefetch: false })
                    : directory.fetchNextPage({ cancelRefetch: false })); }} type="button">
                  {directoryError ? "Try again" : "Load more companies"}
                </button>
              </div>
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
