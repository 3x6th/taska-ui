import { brand } from "../lib/brand";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { taskaApi } from "../api/client";
import type { TenantPage } from "../api/tenants";
import { apiErrorFacts } from "../api/errors";
import { AuthShell } from "../components/AuthShell";
import { AddressLink } from "../components/CompanyRouter";
import { ErrorNote } from "../components/ErrorNote";
import { useDocumentTitle } from "../hooks/useCompanies";
import { usePlatformAccount } from "../hooks/usePlatformAccount";
import { COMPANIES_ROUTE, companyRoute, tenantGroup, tenantStateLine } from "../lib/companies";
import { useAccountQueryClient } from "../lib/companyAddress";
import type { ScreenProps } from "./App";

const PLATFORM_TENANTS_KEY = ["platform-tenants"] as const;
const NONE_REFUSED: ReadonlySet<string> = new Set();

/**
 * Where the reader is put once a read they asked for is drawn (§4.9): the first
 * row of the page it added; else, if the control they pressed went with the
 * answer, the heading. A refused page keeps focus on its button, brought into
 * view under the note that pushed it down.
 */
type AfterRead = { to: "row"; index: number } | { to: "heading" } | { to: "button" };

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
  const continuationFailed = directoryError !== null && directory.isFetchNextPageError;
  const [reading, setReading] = useState(false);
  const sending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && taskaApi.currentAccountId() === account.actor &&
    taskaApi.currentAccountSessionId() === account.session;
  const busy = reading || me.isFetching || directory.isFetching;
  const list = useRef<HTMLUListElement>(null);
  const readButton = useRef<HTMLButtonElement>(null);
  const afterRead = useRef<AfterRead | null>(null);
  const read = async (work: () => Promise<AfterRead | void>) => {
    if (sending.current || busy || !current()) return;
    sending.current = true;
    afterRead.current = null;
    setReading(true);
    try { afterRead.current = (await work()) ?? { to: "heading" }; }
    finally { sending.current = false; if (mounted.current) setReading(false); }
  };
  const facts = apiErrorFacts(profileError ?? directoryError);
  const accessRefusal = directory.data?.pages.find((page) => page.refusal)?.refusal;
  const denied = facts.status === 401 || facts.status === 403 || accessRefusal !== undefined;
  const requestId = accessRefusal?.requestId ?? facts.requestId;
  const rows = directory.data?.pages.flatMap((page) => page.items) ?? [];
  const more = () => read(async () => {
    const drawn = rows.length;
    const answer = await directory.fetchNextPage({ cancelRefetch: false });
    if (answer.isError) return { to: "button" };
    const total = answer.data?.pages.reduce((sum, page) => sum + page.items.length, 0) ?? 0;
    return total > drawn ? { to: "row", index: drawn } : { to: "heading" };
  });
  // After every commit: the answer is drawn some commits after the read settles.
  useLayoutEffect(() => {
    const target = afterRead.current;
    if (target === null || busy) return;
    afterRead.current = null;
    if (target.to === "row") {
      const row = list.current?.children[target.index]?.querySelector<HTMLElement>(".company-row");
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "nearest" });
    } else if (target.to === "button") {
      readButton.current?.scrollIntoView({ block: "nearest" });
    } else if (document.activeElement === null || document.activeElement === document.body) {
      heading.current?.focus();
    }
  });
  useDocumentTitle(`Platform companies — ${brand().name}`);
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
              onClick={() => { void read(async () => { await me.refetch({ cancelRefetch: false }); }); }} type="button">Try again</button>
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
              <ul aria-label="Platform companies" className="company-list" ref={list}>
                {rows.map((tenant) => {
                  const name = tenant.name ?? "Unnamed company";
                  const state = tenantStateLine(tenant, NONE_REFUSED);
                  // The picker's look (§4.33), in the server's order.
                  const look = tenantGroup(tenant, NONE_REFUSED) === 1 ? "company-row" : "company-row is-closed";
                  const text = (
                    <span className="company-row-text">
                      <span className="company-row-name" title={name}>{name}</span>
                      {state ? <span className="company-row-state">{state}</span> : null}
                    </span>
                  );
                  return (
                    <li key={tenant.id}>
                      {tenant.lifecycle === "DELETING" ? (
                        // The server answers its address 404 already: a state to read, nothing to open. Focused by paging only.
                        <div className={`${look} is-static`} tabIndex={-1}>{text}</div>
                      ) : (
                        <AddressLink className={look} path={companyRoute(tenant.id)}>
                          {text}
                          <ChevronRight aria-hidden="true" className="company-row-chevron" size={14} />
                        </AddressLink>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : directory.isPending && !directoryError ? (
              <p className="companies-loading" role="status">Loading platform companies</p>
            ) : !directoryError ? <p className="auth-text companies-empty">No companies were returned.</p> : null}
            {directoryError || directory.hasNextPage ? (
              <div className={directoryError ? "companies-failure" : undefined}>
                {directoryError ? <ErrorNote live="alert" requestId={facts.requestId}>
                  {continuationFailed ? "More companies could not be loaded." : "Platform companies could not be loaded."}
                </ErrorNote> : null}
                <button className={`secondary-button ${directoryError ? "auth-retry" : "platform-companies-more"}`}
                  aria-disabled={busy || undefined}
                  onClick={() => { void (directoryError && !continuationFailed
                    ? read(async () => { await directory.refetch({ cancelRefetch: false }); })
                    : more()); }} ref={readButton} type="button">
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
