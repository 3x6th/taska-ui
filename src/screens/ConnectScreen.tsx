import { useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { taskaApi } from "../api/client";
import { apiErrorFacts } from "../api/errors";
import type { WorkspaceClosedEvent } from "../api/TaskaApi";
import type { Tenant } from "../api/tenants";
import { AuthShell } from "../components/AuthShell";
import { ErrorNote } from "../components/ErrorNote";
import type { LoginRedirectState } from "../components/RequireSession";
import { useCompanies, useDocumentTitle, useRefusedThisVisit } from "../hooks/useCompanies";
import type { Theme } from "../hooks/useTheme";
import { markRefusedThisVisit, orderTenants, refusedThisVisit, tenantGroup, tenantStateLine } from "../lib/companies";
import {
  CONNECT_DOCUMENT_TITLE,
  CONNECT_ROUTE,
  appHostOf,
  asksWrite,
  cancelUrl,
  consentUrl,
  forgetConnectRequest,
  lockedTo,
  oauthOrigin,
  pageNavigation,
  readConnectRequest,
  withKeyFor,
  withoutKeyFor,
  writeConnectRequest,
  type ConnectRequest,
} from "../lib/connectRequest";
import { focusNonControl } from "../lib/inputModality";
import { ME_QUERY_KEY } from "../lib/ownAvatarLink";
import {
  CONNECT_CHOOSE_TEXT,
  CONNECT_INVALID_TEXT,
  CONNECT_INVALID_TITLE,
  CONNECT_LOADING_TEXT,
  CONNECT_NO_COMPANY_TEXT,
  CONNECT_NO_COMPANY_TITLE,
  CONNECT_NO_ORIGIN_TEXT,
  CONNECT_NO_ORIGIN_TITLE,
  CONNECT_NONE_OPEN_TEXT,
  CONNECT_READ_FAILED_TEXT,
  CONNECT_TITLE,
  ROW_CANT_OPEN_TEXT,
  ROW_INACTIVE_TEXT,
  approveRefusal,
  connectChosenText,
  connectLead,
  enterRefusal,
  type ConnectRefusal,
} from "./connectText";

/** What a navigation to `/connect` may carry: from signing in, the heading takes focus (§4.51 «Фокус»). */
export interface ConnectRouteState {
  continuedShell?: boolean;
  afterSignIn?: boolean;
}

const newKey = () =>
  globalThis.crypto?.randomUUID?.() ??
  "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

/**
 * DESIGN.md §4.51 «Выбор компании для приложения» (TAS-544, the companies
 * build only): oauth-server's consent page, in company mode, hands an app's
 * connection here to choose the one company it will work in. Continue enters
 * that company, approves the connection with its session
 * (`approveTenantOAuthGrant`) and goes back to the consent page, where the
 * reader still presses Allow; Cancel sends nothing and goes back to it with
 * no company chosen. The hand-off itself is TAS-543's proposal, not built on
 * the backend — `src/lib/connectRequest.ts`.
 *
 * Checks in this order: the build's authorization-server origin, the captured
 * request, the account session, the list. The first two are about the
 * address, not the account, and are drawn without sending anybody to sign in;
 * without a session the reader signs in and comes back here (§4.33 «Когда»).
 * The request itself is never on the page, in the router or in the console.
 */
export function ConnectScreen({ theme, toggleTheme }: { theme: Theme; toggleTheme: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [origin] = useState(oauthOrigin);
  const [request, setRequest] = useState<ConnectRequest | null>(() => readConnectRequest());
  /** A page restored from the back-forward cache is a new visit: the step is drawn afresh, nothing in flight. */
  const [visit, setVisit] = useState(0);
  const [afterSignIn] = useState(() => (location.state as ConnectRouteState | null)?.afterSignIn === true);
  const signedIn = taskaApi.hasSession();
  const me = useQuery({ queryKey: ME_QUERY_KEY, queryFn: () => taskaApi.getCurrentUser(), enabled: signedIn });

  useDocumentTitle(CONNECT_DOCUMENT_TITLE);

  useEffect(() => {
    // Read once, then out of the entry: router state outlives a reload, and a
    // reload takes no focus. A query under the hash route (`#/connect?…`) is
    // never a request (§4.51) and leaves the address with it.
    if (location.state !== null || location.search !== "") navigate(CONNECT_ROUTE, { replace: true, state: null });
    // On arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      // What storage holds now: a Cancel erased it, a Continue kept it (§4.51).
      setRequest(readConnectRequest({ ignoreAge: true }));
      setVisit((value) => value + 1);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const footer = signedIn ? <ConnectFooter email={me.data?.email ?? null} /> : null;

  let content: ReactNode;
  if (origin === null) {
    content = <DeadEnd footer={footer} text={CONNECT_NO_ORIGIN_TEXT} title={CONNECT_NO_ORIGIN_TITLE} />;
  } else if (request === null) {
    content = <DeadEnd footer={footer} text={CONNECT_INVALID_TEXT} title={CONNECT_INVALID_TITLE} />;
  } else if (!signedIn) {
    // Only `/connect`, never the request (§4.51): the sign-in comes back here.
    return <Navigate replace state={{ from: CONNECT_ROUTE } satisfies LoginRedirectState} to="/login" />;
  } else {
    content = (
      <ConnectStep
        afterSignIn={afterSignIn && visit === 0}
        footer={footer}
        key={visit}
        onRequest={setRequest}
        origin={origin}
        request={request}
        userId={me.data?.id ?? null}
      />
    );
  }

  return (
    <AuthShell entrance="app" theme={theme} toggleTheme={toggleTheme}>
      <div className="connect-card">{content}</div>
    </AuthShell>
  );
}

/** «Origin нет» and «Запрос недействителен»: a heading and a sentence, no buttons (§4.51). */
function DeadEnd({ title, text, footer }: { title: string; text: string; footer: ReactNode }) {
  return (
    <>
      <h1 className="auth-title" tabIndex={-1}>
        {title}
      </h1>
      <p className="connect-text">{text}</p>
      {footer}
    </>
  );
}

/** §4.33's footer line with «Signed in as» only: leaving would lose the request (§4.51 «Действия»). */
function ConnectFooter({ email }: { email: string | null }) {
  return (
    <footer className="companies-footer">
      {/* Its place is kept from the first frame, as the picker keeps it. */}
      <p aria-hidden={email ? undefined : true} className="auth-hint companies-signed-in">
        {email ? `Signed in as ${email}` : " "}
      </p>
    </footer>
  );
}

/** The host, never ellipsised: a break allowed after each dot; a hyphen breaks by itself (§4.51). */
function Host({ value }: { value: string }) {
  const parts = value.split(".");
  return (
    <bdi className="connect-host" translate="no">
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 ? (
            <>
              .<wbr />
            </>
          ) : null}
        </Fragment>
      ))}
    </bdi>
  );
}

/** The first group of the list, in §4.33's order — the rows of this visit, fixed once read (BL1). */
function firstGroup(list: readonly Tenant[]): Tenant[] {
  const refused = refusedThisVisit();
  return orderTenants(list, refused).filter((tenant) => tenantGroup(tenant, refused) === 1);
}

type Phase = "idle" | "continuing" | "cancelling";
/** A choice locked during this visit: an outcome nobody knows, or an answer that did not match. */
type Lock = "none" | "unknown" | "mismatch";

function ConnectStep({
  origin,
  request,
  onRequest,
  afterSignIn,
  footer,
  userId,
}: {
  origin: string;
  request: ConnectRequest;
  onRequest: (request: ConnectRequest) => void;
  afterSignIn: boolean;
  footer: ReactNode;
  userId: string | null;
}) {
  const companies = useCompanies();
  const refused = useRefusedThisVisit();
  const formId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const groupRef = useRef<HTMLFieldSetElement>(null);
  const mounted = useRef(true);
  /** The last closure the session layer announced, numbered — how an approval learns which code closed its company. */
  const closures = useRef<{ seq: number; event: WorkspaceClosedEvent | null }>({ seq: 0, event: null });
  const [frozen, setFrozen] = useState<readonly Tenant[] | null>(() => (companies.data ? firstGroup(companies.data) : null));
  const [selected, setSelected] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<ReadonlyMap<string, "inactive" | "cant-open">>(() => new Map());
  const [phase, setPhase] = useState<Phase>("idle");
  const [lock, setLock] = useState<Lock>("none");
  const [spent, setSpent] = useState(false);
  const [refusal, setRefusal] = useState<{ value: ConnectRefusal; key: number } | null>(null);
  const [retries, setRetries] = useState(0);
  const [retried, setRetried] = useState(false);
  /** An approval may already exist for this company: the visit opened with the lock (§4.51 «Возврат после одобрения»). */
  const [cameBackTo] = useState(request.lockedTenantId);

  // The rows are fixed by the first list this visit reads (BL1).
  if (frozen === null && companies.data) setFrozen(firstGroup(companies.data));

  useEffect(() => {
    mounted.current = true;
    // After signing in, the heading — the ring only after the keyboard (§7).
    if (afterSignIn) focusNonControl(heading.current);
    return () => {
      mounted.current = false;
    };
    // On arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () =>
      taskaApi.onWorkspaceClosed((event) => {
        closures.current = { seq: closures.current.seq + 1, event };
      }),
    [],
  );

  // A Try again that brought the list: the heading, as after signing in.
  useEffect(() => {
    if (!retried || !companies.data) return;
    focusNonControl(heading.current);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the focus is given once per retry.
    setRetried(false);
  }, [retried, companies.data]);

  const latest = new Map((companies.data ?? []).map((tenant) => [tenant.id, tenant] as const));
  const rows = frozen?.map((tenant) => latest.get(tenant.id) ?? tenant) ?? null;
  const nameOf = (tenantId: string | null) =>
    tenantId === null ? null : (rows?.find((row) => row.id === tenantId)?.name ?? latest.get(tenantId)?.name ?? null);
  const isDisabled = (tenantId: string) => blocked.has(tenantId) || (cameBackTo !== null && tenantId !== cameBackTo);
  const available = rows?.filter((row) => !isDisabled(row.id)) ?? [];
  const preselected = selected ?? cameBackTo ?? (rows?.length === 1 ? rows[0].id : null);
  const chosenId = preselected !== null && available.some((row) => row.id === preselected) ? preselected : null;

  const inFlight = phase !== "idle";
  const locked = lock !== "none" || spent;
  /**
   * Continue steadily unavailable: the request is used up, an approval did not
   * match, no row is left (BL2) — or the one company an approval may exist for
   * can no longer be chosen.
   */
  const stuck = spent || lock === "mismatch" || available.length === 0 || ((locked || cameBackTo !== null) && chosenId === null);
  const continueUnavailable = !inFlight && (stuck || chosenId === null);

  const say = (value: ConnectRefusal) => setRefusal((previous) => ({ value, key: (previous?.key ?? 0) + 1 }));

  const focusGroup = () => {
    const group = groupRef.current;
    const target =
      group?.querySelector<HTMLInputElement>("input[type=radio]:checked:not(:disabled)") ??
      group?.querySelector<HTMLInputElement>("input[type=radio]:not(:disabled)");
    target?.focus();
  };

  const remember = (next: ConnectRequest) => {
    writeConnectRequest(next);
    onRequest(next);
  };

  const attempt = async (tenantId: string) => {
    const company = nameOf(tenantId);
    // The tail «Choose another company.» only while another row can be chosen (BL2).
    const another = !locked && cameBackTo === null && available.some((row) => row.id !== tenantId);
    // An approval may exist already: whatever this answer says, the choice stays where it is.
    const uncertain = locked || cameBackTo !== null;
    setPhase("continuing");

    // One key per request and company, stored before anything leaves.
    let current = withKeyFor(request, tenantId, newKey());
    if (current !== request) remember(current);
    const key = current.keys[tenantId];

    try {
      await taskaApi.enterCompany(tenantId);
    } catch (error) {
      const answer = enterRefusal(error, company, another);
      if (answer.effect === "inactive") markRefusedThisVisit(tenantId);
      if (answer.effect === "inactive" || answer.effect === "cant-open") {
        setBlocked((previous) => new Map(previous).set(tenantId, answer.effect as "inactive" | "cant-open"));
      }
      say(answer);
      setPhase("idle");
      return;
    }

    // The lock before the approval leaves: a reload from here on offers only this company.
    current = lockedTo(current, tenantId);
    remember(current);
    const seen = closures.current.seq;
    try {
      // TAS-556: the request's `state` only — the server reads the client and
      // the scopes from the authorization request it holds.
      const grant = await taskaApi.approveTenantOAuthGrant(tenantId, { authorizationRequestId: current.state }, key);
      if (!mounted.current) return;
      setPhase("continuing");
      setRefusal(null);
      // The request stays stored: Back from the consent page replays the same key (§4.51).
      pageNavigation.assign(consentUrl(origin, grant.redirectPath));
    } catch (error) {
      const closing = closures.current;
      const closed = closing.seq !== seen && closing.event?.tenantId === tenantId ? closing.event : null;
      const answer = approveRefusal(error, closed, company, another);
      switch (answer.effect) {
        case "inactive":
          markRefusedThisVisit(tenantId);
          setBlocked((previous) => new Map(previous).set(tenantId, "inactive"));
          break;
        case "spent":
          forgetConnectRequest();
          setSpent(true);
          break;
        case "unknown":
        case "mismatch":
          setLock(answer.effect);
          break;
        case "rekey":
          // Nothing was spent (TAS-556): the next press goes with a new key.
          current = withoutKeyFor(current, tenantId);
          remember(current);
          break;
        default:
          break;
      }
      // A definite refusal of a first approval: nothing was approved, the lock goes.
      if (!uncertain && (answer.effect === "none" || answer.effect === "inactive" || answer.effect === "rekey")) remember(lockedTo(current, null));
      say(answer);
      setPhase("idle");
    }
  };

  const onContinue = () => {
    if (inFlight || stuck) return;
    if (chosenId === null) {
      focusGroup();
      return;
    }
    void attempt(chosenId);
  };

  const onCancel = () => {
    if (inFlight) return;
    // Before navigating (§4.51): Back to this page then finds no request.
    forgetConnectRequest();
    setPhase("cancelling");
    pageNavigation.assign(cancelUrl(origin, request.state));
  };

  const onGroupKeyDown = (event: KeyboardEvent<HTMLFieldSetElement>) => {
    // A native radio with `aria-disabled` would still switch on an arrow.
    if ((inFlight || locked) && event.key.startsWith("Arrow")) event.preventDefault();
  };

  const lead = connectLead(appHostOf(request.clientId), asksWrite(request.scope));
  const leadNode = (
    <p className="connect-lead">
      {lead.before}
      {lead.host !== null ? <Host value={lead.host} /> : null}
      {lead.after} {cameBackTo !== null ? connectChosenText(nameOf(cameBackTo)) : CONNECT_CHOOSE_TEXT}
    </p>
  );
  const cancelButton = (
    <button aria-disabled={inFlight || undefined} className="auth-ghost connect-cancel" onClick={onCancel} type="button">
      Cancel
    </button>
  );
  const failed = companies.isError && !companies.data && frozen === null;

  if (companies.data && companies.data.length === 0 && (frozen === null || frozen.length === 0)) {
    return (
      <>
        <h1 className="auth-title" ref={heading} tabIndex={-1}>
          {CONNECT_NO_COMPANY_TITLE}
        </h1>
        <p className="connect-text">{CONNECT_NO_COMPANY_TEXT}</p>
        <div className="connect-actions">{cancelButton}</div>
        {footer}
      </>
    );
  }

  return (
    <>
      <h1 className="auth-title" ref={heading} tabIndex={-1}>
        {CONNECT_TITLE}
      </h1>
      {leadNode}
      {failed ? (
        <div className="companies-failure">
          <ErrorNote
            key={retries}
            live={retries > 0 || afterSignIn ? "alert" : undefined}
            requestId={apiErrorFacts(companies.error).requestId}
            serverWords={apiErrorFacts(companies.error).message}
          >
            {CONNECT_READ_FAILED_TEXT}
          </ErrorNote>
          <button
            aria-disabled={companies.isFetching || undefined}
            className="secondary-button auth-retry"
            onClick={() => {
              if (companies.isFetching) return;
              setRetries((count) => count + 1);
              setRetried(true);
              void companies.refetch();
            }}
            type="button"
          >
            Try again
          </button>
          {cancelButton}
        </div>
      ) : rows === null ? (
        <p className="companies-loading" role="status">
          {CONNECT_LOADING_TEXT}
        </p>
      ) : rows.length === 0 ? (
        <>
          <p className="connect-empty">{CONNECT_NONE_OPEN_TEXT}</p>
          <div className="connect-actions">{cancelButton}</div>
        </>
      ) : (
        <form
          className="connect-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onContinue();
          }}
        >
          <fieldset
            className={`connect-companies${inFlight ? " is-busy" : locked ? " is-locked" : ""}`}
            onKeyDown={onGroupKeyDown}
            ref={groupRef}
          >
            <legend className="visually-hidden">Company</legend>
            <div className="connect-rows">
              {rows.map((tenant) => {
                const disabled = isDisabled(tenant.id);
                const marked = blocked.get(tenant.id);
                const line = marked === "inactive" ? ROW_INACTIVE_TEXT : marked === "cant-open" ? ROW_CANT_OPEN_TEXT : tenantStateLine(tenant, refused);
                const name = tenant.name ?? "Unnamed company";
                return (
                  <label className={disabled ? "connect-row is-disabled" : "connect-row"} key={tenant.id}>
                    <input
                      aria-disabled={!disabled && (inFlight || locked) ? true : undefined}
                      checked={chosenId === tenant.id}
                      disabled={disabled}
                      name={`${formId}-company`}
                      onChange={() => {
                        if (inFlight || locked) return;
                        setSelected(tenant.id);
                      }}
                      type="radio"
                      value={tenant.id}
                    />
                    <span className="company-row-text">
                      <span className="company-row-name" title={name}>
                        {name}
                      </span>
                      {line ? <span className="company-row-state">{line}</span> : null}
                    </span>
                    {userId !== null && tenant.ownerId === userId ? <span className="company-row-owner">Owner</span> : null}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div className="connect-actions">
            <button
              aria-disabled={inFlight || continueUnavailable || undefined}
              className={`primary-button auth-submit${continueUnavailable ? " is-unavailable" : ""}`}
              type="submit"
            >
              {phase === "continuing" ? "Continuing" : "Continue"}
            </button>
            {refusal ? (
              <ErrorNote
                key={refusal.key}
                live="alert"
                requestId={refusal.value.requestId}
                serverWords={refusal.value.serverWords}
              >
                {refusal.value.text}
              </ErrorNote>
            ) : null}
            {cancelButton}
          </div>
        </form>
      )}
      {footer}
    </>
  );
}
