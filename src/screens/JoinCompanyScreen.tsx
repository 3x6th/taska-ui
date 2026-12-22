import { brand } from "../lib/brand";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { taskaApi } from "../api/client";
import { apiErrorFacts } from "../api/errors";
import { newIdempotencyKey } from "../api/tenantCreation";
import {
  JOIN_DISPLAY_NAME_MAX,
  JOIN_PASSWORD_MAX,
  JOIN_PASSWORD_MIN,
  type AcceptTenantInvitationInput,
} from "../api/tenantInvitations";
import { AuthShell } from "../components/AuthShell";
import { useShellEntranceHold } from "../components/shellEntrance";
import { ErrorNote } from "../components/ErrorNote";
import type { LoginRedirectState } from "../components/RequireSession";
import { useDocumentTitle } from "../hooks/useCompanies";
import { COMPANIES_ROUTE, JOIN_COMPANY_ROUTE, TENANTS_QUERY_KEY, companyRoute, forgetFreeUsed } from "../lib/companies";
import { useCompanyAddress } from "../lib/companyAddress";
import {
  forgetCompanyInviteToken,
  heldCompanyInvite,
  markHeldInviteAccountExists,
  previewHeldInvite,
  recordJoinedCompany,
  retryHeldPreview,
  subscribeCompanyInvite,
  type JoinedCompany,
} from "../lib/companyInviteLink";
import { displayNameProblem } from "../lib/displayName";
import { holdSignOutOutcome } from "../lib/signOutNotice";
import type { ScreenProps } from "./App";
import { NAME_HINT } from "./authText";
import { formatDeadline } from "./companySetupText";
import {
  CHECKING_TEXT,
  CLOSED_TAIL_BEFORE_DATE,
  INVITATION_DOCUMENT_TITLE,
  JOIN_HINT,
  JOIN_PASSWORD_HINT,
  TERMS_LABEL,
  TERMS_REQUIRED_TEXT,
  UNUSABLE_PREVIEW_CARD,
  acceptOutcomeOf,
  acceptRefusalText,
  accountReadyText,
  closedLead,
  closedTail,
  codePoints,
  finalRefusalCard,
  grantedByName,
  grantedMoreText,
  grantedLineText,
  inactiveJoinText,
  inactiveJoinTitle,
  invitedTitle,
  isRetryablePreviewRefusal,
  joinedActive,
  joinedRoleText,
  joinedTitle,
  keepsAttempt,
  mismatchText,
  noTokenCard,
  notAllowedText,
  previewClosedText,
  previewRefusalCard,
  previewRefusalKind,
  refusalServerWords,
  refusalShowsRequestId,
  sessionLineText,
  skippedLinesText,
  usablePreview,
  type AcceptOutcome,
  type FinalRefusal,
  type RefusalCard,
} from "./joinCompanyText";

/** What a navigation to `/join` may carry (§4.44): the reader has just signed in, so focus goes to the heading. */
export interface JoinRouteState {
  afterSignIn?: boolean;
}

/** One press's attempt (§4.44 «Повтор и ключ»): the key with the exact input it was sent with, kept while no answer was definite. */
interface Attempt {
  key: string;
  input: AcceptTenantInvitationInput;
}

type FocusTarget = "heading" | "primary" | "name" | "password" | "terms";

/** How long the card's first entrance waits for the answers before it enters with «Checking your invitation» (§4.44). */
export const JOIN_ENTRANCE_WAIT_MS = 600;

const subscribe = (listener: () => void) => subscribeCompanyInvite(listener);
const preview = (token: string) => taskaApi.previewTenantInvitation(token);

/**
 * DESIGN.md §4.44 «Приглашение в компанию» (TAS-503, the companies build
 * only): `/join` in the sign-in card's shell, under neither guard. The link's
 * token and the preview's answer are held in memory (src/lib/companyInviteLink.ts),
 * so `/join` → `/login` → `/join` sends no second preview and a sign-out's
 * cache clear keeps them. By `requiresAccount` (TAS-336 A128, answered at
 * `13e240d2`): an account exists —
 * Join with the account session, or sign in first; none does — the new
 * account's form, sent with no credential, which neither carries nor signs out
 * a session already on the browser. Success only from a 200, with the granted
 * projects named (§4.57 R7) and the skipped ones counted by reason; every
 * refusal is the server's, worded by its code (api-contract-guard Q3), never a
 * success.
 */
export function JoinCompanyScreen({ theme, toggleTheme }: ScreenProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const address = useCompanyAddress();
  const queryClient = useQueryClient();
  const held = useSyncExternalStore(subscribe, heldCompanyInvite, heldCompanyInvite);
  const shell = useShellEntranceHold();
  const signedIn = taskaApi.hasSession();
  const me = useQuery({ queryKey: ["me"], queryFn: () => taskaApi.getCurrentUser(), enabled: signedIn, retry: false });
  const email = signedIn ? (me.data?.email ?? null) : null;

  const formId = useId();
  const nameId = `${formId}-name`;
  const nameHintId = `${formId}-name-hint`;
  const passwordId = `${formId}-password`;
  const passwordHintId = `${formId}-password-hint`;
  const termsErrorId = `${formId}-terms`;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);

  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<{ result: AcceptOutcome; error: unknown; seq: number; kind: "existing" | "new" } | null>(null);
  const [finalRefusal, setFinalRefusal] = useState<{ refusal: FinalRefusal; company: string } | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [late, setLate] = useState(false);
  const [focusRequest, setFocusRequest] = useState<{ target: FocusTarget; seq: number } | null>(() =>
    (location.state as JoinRouteState | null)?.afterSignIn === true ? { target: "heading", seq: 0 } : null,
  );
  const focused = useRef(-1);
  const requestFocus = (target: FocusTarget) => setFocusRequest((previous) => ({ target, seq: (previous?.seq ?? 0) + 1 }));

  // The new account's form (§4.44 «Аккаунта нет — новый»).
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [terms, setTerms] = useState(false);
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // One preview per arrival: the holder refuses a second while one is out or answered.
  useEffect(() => {
    previewHeldInvite(preview);
  }, [held.token]);

  const answer = held.preview?.status === "answered" ? held.preview.answer : null;
  const retryingFirst = held.preview === null || (held.preview.status === "pending" && held.preview.tries === 0);
  const waiting = held.token !== null && held.joined === null && finalRefusal === null && (retryingFirst || (signedIn && me.isPending));

  // The first entrance (§4.44 «Preview в полёте»): held until both answers are in, or 600 ms.
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setLate(true), JOIN_ENTRANCE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  const { held: shellHeld, release } = shell;
  // Before paint, so a card with nothing to wait for is never drawn held. Leaving `/join` before
  // the release lets the card enter wherever the reader went (the frame holds `/join` only).
  useLayoutEffect(() => {
    if (shellHeld && (!waiting || late)) release();
  }, [shellHeld, waiting, late, release]);

  // A Try again's answer: the heading, unless it is a refusal Try again can answer again — then focus stays on it.
  const previousPreview = useRef(held.preview);
  useEffect(() => {
    const before = previousPreview.current;
    previousPreview.current = held.preview;
    const now = held.preview;
    if (before?.status !== "pending" || before.tries === 0 || now === null || now.status === "pending") return;
    if (now.status === "answered" || !isRetryablePreviewRefusal(previewRefusalKind(now.error))) headingRef.current?.focus();
  }, [held.preview]);

  const company = answer?.tenantName ?? held.joined?.tenantName ?? finalRefusal?.company ?? null;
  useDocumentTitle(company !== null ? `${company} — ${brand().name}` : INVITATION_DOCUMENT_TITLE);

  const view = held.joined
    ? "joined"
    : finalRefusal
      ? "final"
      : held.token === null
        ? "no-token"
        : waiting
          ? "waiting"
          : answer === null
            ? "refused"
            : !usablePreview(answer)
              ? "unusable"
              : answer.acceptanceOpen === false
                ? "closed"
                : "working";

  useEffect(() => {
    if (focusRequest === null || focused.current === focusRequest.seq) return;
    const node = {
      heading: headingRef,
      primary: primaryRef,
      name: nameRef,
      password: passwordRef,
      terms: termsRef,
    }[focusRequest.target].current;
    if (node === null) return;
    focused.current = focusRequest.seq;
    node.focus(focusRequest.target === "primary" ? ({ focusVisible: true } as FocusOptions) : undefined);
  }, [focusRequest, view]);

  /* ---------------------------------------------------------- the actions */

  const signOutHere = async () => {
    // The sign-in card this leads to says what the server could not confirm (TAS-592, §4.59 R2).
    holdSignOutOutcome(await taskaApi.logout());
    // Everything the session read goes; the token and the preview are the holder's, and stay (§4.44).
    queryClient.clear();
    forgetFreeUsed();
  };

  /** «Sign in to join»: `/login` with a way back to `/join` — a push, so Back returns here with the token (§4.44). */
  const signInToJoin = async () => {
    if (loggingOut) return;
    if (taskaApi.hasSession()) {
      setLoggingOut(true);
      await signOutHere();
    }
    navigate("/login", { state: { from: JOIN_COMPANY_ROUTE } satisfies LoginRedirectState });
  };

  /** «Log out and switch account»: out of this account — the cache with it — and to `/login`, to come back here. */
  const switchAccount = async () => {
    if (loggingOut || sending) return;
    setLoggingOut(true);
    await signOutHere();
    navigate("/login", { state: { from: JOIN_COMPANY_ROUTE } satisfies LoginRedirectState });
  };

  const send = (current: Attempt, tenantName: string) => {
    setSending(true);
    taskaApi.acceptTenantInvitation(current.input, current.key).then(
      (acceptance) => {
        // The tab's, whether or not this screen is still up: the list read again, the result kept.
        if (current.input.kind === "existing") void queryClient.invalidateQueries({ queryKey: TENANTS_QUERY_KEY });
        recordJoinedCompany({ kind: current.input.kind, tenantName, acceptance });
        if (!mounted.current) return;
        setSending(false);
        setAttempt(null);
        setOutcome(null);
        requestFocus("heading");
      },
      (error: unknown) => {
        const result = acceptOutcomeOf(error, current.input.kind);
        if (result.kind === "final") forgetCompanyInviteToken();
        if (result.kind === "account-exists") markHeldInviteAccountExists();
        if (!mounted.current) return;
        setSending(false);
        if (!keepsAttempt(result)) setAttempt(null);
        if (result.kind === "final") {
          setOutcome(null);
          setFinalRefusal({ refusal: result.refusal, company: tenantName });
          requestFocus("heading");
          return;
        }
        setOutcome((previous) => ({ result, error, seq: (previous?.seq ?? 0) + 1, kind: current.input.kind }));
        if (result.kind === "mismatch" || result.kind === "not-allowed" || result.kind === "account-exists" || result.kind === "account-changed") {
          requestFocus("primary");
        } else if (result.kind === "name") {
          requestFocus("name");
        } else if (result.kind === "password") {
          requestFocus("password");
        }
        // Anything else leaves focus on the button that was pressed.
      },
    );
  };

  const join = (token: string, tenantName: string) => {
    if (sending || loggingOut) return;
    const next = attempt ?? { key: newIdempotencyKey(), input: { kind: "existing" as const, token } };
    setAttempt(next);
    send(next, tenantName);
  };

  const createAccount = (token: string, tenantName: string) => {
    if (sending || loggingOut) return;
    if (attempt !== null) {
      // An answer that was not one: the same key and body, whatever is on screen — the fields are read-only.
      send(attempt, tenantName);
      return;
    }
    setPressed(true);
    setNameTouched(true);
    const failing: FocusTarget | null =
      displayNameProblem(name) !== null ? "name" : codePoints(password) < JOIN_PASSWORD_MIN ? "password" : !terms ? "terms" : null;
    if (failing !== null) {
      requestFocus(failing);
      return;
    }
    const next: Attempt = { key: newIdempotencyKey(), input: { kind: "new", token, displayName: name, password } };
    setOutcome(null);
    setAttempt(next);
    send(next, tenantName);
  };

  /* ----------------------------------------------------------- the views */

  const ghostOut = (
    <button className="auth-ghost" onClick={() => navigate(signedIn ? COMPANIES_ROUTE : "/login")} type="button">
      {signedIn ? "All companies" : "Sign in"}
    </button>
  );

  const refusalView = (card: RefusalCard, options: { live?: boolean; noteKey?: number; retry?: ReactNode } = {}) => (
    <div className="form-stack join-company">
      <h1 className="auth-title" ref={headingRef} tabIndex={-1}>
        {card.title}
      </h1>
      {card.text ? <p className="auth-text">{card.text}</p> : null}
      {card.note ? (
        <ErrorNote
          key={options.noteKey ?? 0}
          live={options.live ? "alert" : undefined}
          requestId={card.note.requestId}
          serverWords={card.note.serverWords}
        >
          {card.note.text}
        </ErrorNote>
      ) : null}
      {options.retry ?? null}
      {ghostOut}
    </div>
  );

  /**
   * A new account's «Sign in» (§4.44): a session on this browser is somebody
   * else's, so it is signed out first («Logging out»); then `/login` with a
   * replace, the address prefilled from the answer's `membership.email` (never
   * from the mask) and the company's address to go to once signed in.
   */
  const signInToNewAccount = async (joined: JoinedCompany) => {
    if (loggingOut) return;
    const tenantId = joined.acceptance.membership?.tenantId ?? null;
    if (taskaApi.hasSession()) {
      setLoggingOut(true);
      await signOutHere();
    }
    navigate("/login", {
      replace: true,
      state: {
        ...(tenantId !== null ? { from: companyRoute(tenantId) } : {}),
        accountReady: { company: joined.tenantName, email: joined.acceptance.membership?.email ?? null },
      } satisfies LoginRedirectState,
    });
  };

  let body: ReactNode = null;
  if (view === "joined" && held.joined) {
    body = (
      <JoinedView
        headingRef={headingRef}
        joined={held.joined}
        loggingOut={loggingOut}
        onAllCompanies={() => navigate(COMPANIES_ROUTE)}
        onOpen={(tenantId) => address?.go(companyRoute(tenantId), { replace: true, state: { continuedShell: true } })}
        onSignIn={(joined) => void signInToNewAccount(joined)}
        exit={ghostOut}
      />
    );
  } else if (view === "final" && finalRefusal) {
    body = refusalView(finalRefusalCard(finalRefusal.refusal, finalRefusal.company, signedIn));
  } else if (view === "no-token") {
    body = refusalView(noTokenCard(signedIn));
  } else if (view === "waiting") {
    body = shellHeld ? (
      <p className="visually-hidden join-held-status" role="status">
        {CHECKING_TEXT}
      </p>
    ) : (
      <p className="companies-loading join-loading" role="status">
        {CHECKING_TEXT}
      </p>
    );
  } else if (view === "refused") {
    const current = held.preview;
    const retrying = current?.status === "pending";
    const error = current?.status === "refused" ? current.error : current?.status === "pending" ? current.refusal : null;
    const card = previewRefusalCard(error, signedIn);
    const tries = current?.tries ?? 0;
    body = refusalView(card, {
      live: tries > 0,
      noteKey: tries,
      retry: card.retry ? (
        <button
          aria-disabled={retrying || undefined}
          className="secondary-button auth-retry"
          onClick={() => {
            if (!retrying) retryHeldPreview(preview);
          }}
          type="button"
        >
          {retrying ? "Checking" : "Try again"}
        </button>
      ) : null,
    });
  } else if (view === "unusable") {
    body = refusalView(UNUSABLE_PREVIEW_CARD);
  } else if (view === "closed" && answer !== null && usablePreview(answer)) {
    // `acceptanceOpen: false` (TAS-564 B3, §4.57 R6; its reasons §4.59 R7): a pause, a block, a dispute or a deletion, said before the form — Join
    // would be refused. An answer, not a failure: no session line, no form, no note, no id. The token
    // and the preview stay held, so Back and forward draw the same card; nothing is sent.
    body = (
      <div className="form-stack join-company">
        <h1 className="auth-title" ref={headingRef} tabIndex={-1}>
          {invitedTitle(answer.tenantName)}
        </h1>
        <Facts expiresAt={answer.expiresAt} masked={answer.invitedEmailMasked} />
        <p className="auth-text">{previewClosedText(answer.tenantName, answer.acceptanceBlockedReasons)}</p>
        {ghostOut}
      </div>
    );
  } else if (answer !== null && usablePreview(answer) && held.token !== null) {
    const token = held.token;
    const tenantName = answer.tenantName;
    const result = outcome?.result ?? null;
    const existing = answer.requiresAccount || held.accountExists;
    const swapped = result?.kind === "mismatch" || result?.kind === "not-allowed";
    const locked = attempt !== null;
    const nameProblem = nameTouched ? displayNameProblem(name) : null;
    const passwordShort = pressed && codePoints(password) < JOIN_PASSWORD_MIN;
    const termsMissing = pressed && !terms;
    const facts = <Facts expiresAt={answer.expiresAt} masked={answer.invitedEmailMasked} />;
    const note =
      outcome !== null && !swapped ? (
        <ErrorNote
          key={outcome.seq}
          live="alert"
          requestId={refusalShowsRequestId(outcome.result) ? apiErrorFacts(outcome.error).requestId : null}
          serverWords={refusalServerWords(outcome.result, outcome.error)}
        >
          {outcome.result.kind === "closed" ? (
            closedTail(outcome.result.reasons) ? (
              <>
                {closedLead(outcome.result.reasons, tenantName)} {CLOSED_TAIL_BEFORE_DATE} <ExpiryTime expiresAt={answer.expiresAt} />.
              </>
            ) : (
              closedLead(outcome.result.reasons, tenantName)
            )
          ) : (
            acceptRefusalText(outcome.result, tenantName, outcome.kind)
          )}
        </ErrorNote>
      ) : null;
    // R11 takes the primary's slot (§4.44).
    const replacedPrimary =
      result?.kind === "account-changed" ? (
        <button
          className="primary-button auth-submit"
          onClick={() => (signedIn ? navigate(COMPANIES_ROUTE) : void signInToJoin())}
          ref={primaryRef}
          type="button"
        >
          {signedIn ? "All companies" : "Sign in"}
        </button>
      ) : null;

    if (result?.kind === "account-exists") {
      // A new identity's 401 (§4.44 «401 на запрос нового аккаунта», art-director B2): an account has the
      // address, so the new account's fields leave and the card is «Аккаунт есть, входа нет» with the
      // refusal under the primary. A session on this browser is somebody else's: the control says it logs
      // out — the press does that, never the answer — and either way `/login` follows, to come back here.
      body = (
        <div className="form-stack join-company">
          <h1 className="auth-title" ref={headingRef} tabIndex={-1}>
            {invitedTitle(tenantName)}
          </h1>
          {facts}
          {signedIn ? <p className="join-session">{sessionLineText("existing", email)}</p> : null}
          <button
            aria-disabled={loggingOut || undefined}
            className="primary-button auth-submit"
            onClick={() => void signInToJoin()}
            ref={primaryRef}
            type="button"
          >
            {loggingOut ? "Logging out" : signedIn ? "Log out and switch account" : "Sign in to join"}
          </button>
          {note}
          <p className="auth-hint">{JOIN_HINT}</p>
        </div>
      );
    } else if (existing && signedIn) {
      body = (
        <form
          className="form-stack join-company"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!swapped && replacedPrimary === null) join(token, tenantName);
          }}
        >
          <h1 className="auth-title" ref={headingRef} tabIndex={-1}>
            {invitedTitle(tenantName)}
          </h1>
          {facts}
          {swapped && outcome ? (
            <ErrorNote key={outcome.seq} live="alert" requestId={apiErrorFacts(outcome.error).requestId}>
              {outcome.result.kind === "mismatch" ? mismatchText(email, tenantName) : notAllowedText(tenantName)}
            </ErrorNote>
          ) : (
            <p className="join-session">{sessionLineText("existing", email)}</p>
          )}
          {swapped ? (
            <button
              aria-disabled={loggingOut || undefined}
              className="primary-button auth-submit"
              onClick={() => void switchAccount()}
              ref={primaryRef}
              type="button"
            >
              {loggingOut ? "Logging out" : "Log out and switch account"}
            </button>
          ) : (
            (replacedPrimary ?? (
              <button aria-disabled={sending || loggingOut || undefined} className="primary-button auth-submit" ref={primaryRef} type="submit">
                {sending ? "Joining" : "Join company"}
              </button>
            ))
          )}
          {note}
          {swapped ? (
            <button className="auth-ghost" onClick={() => navigate(COMPANIES_ROUTE)} type="button">
              All companies
            </button>
          ) : replacedPrimary === null ? (
            <button
              aria-disabled={sending || loggingOut || undefined}
              className="auth-ghost"
              onClick={() => void switchAccount()}
              type="button"
            >
              {loggingOut ? "Logging out" : "Log out and switch account"}
            </button>
          ) : null}
          <p className="auth-hint">{JOIN_HINT}</p>
        </form>
      );
    } else if (existing) {
      body = (
        <div className="form-stack join-company">
          <h1 className="auth-title" ref={headingRef} tabIndex={-1}>
            {invitedTitle(tenantName)}
          </h1>
          {facts}
          <button className="primary-button auth-submit" onClick={() => void signInToJoin()} ref={primaryRef} type="button">
            Sign in to join
          </button>
          <p className="auth-hint">{JOIN_HINT}</p>
        </div>
      );
    } else {
      const nameRefused = result?.kind === "name";
      const passwordRefused = result?.kind === "password";
      body = (
        <form
          className="form-stack join-company"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (replacedPrimary === null) createAccount(token, tenantName);
          }}
        >
          <h1 className="auth-title" ref={headingRef} tabIndex={-1}>
            {invitedTitle(tenantName)}
          </h1>
          {facts}
          {signedIn ? <p className="join-session">{sessionLineText("new", email)}</p> : null}
          <div className="field">
            <label htmlFor={nameId}>Name</label>
            <input
              aria-describedby={nameHintId}
              aria-invalid={nameProblem !== null || nameRefused || undefined}
              autoComplete="name"
              id={nameId}
              maxLength={JOIN_DISPLAY_NAME_MAX}
              onChange={(event) => {
                if (locked) return;
                setName(event.target.value);
                setNameTouched(true);
                if (nameRefused) setOutcome(null);
              }}
              readOnly={locked}
              ref={nameRef}
              spellCheck={false}
              value={name}
            />
            <p className="auth-field-hint" id={nameHintId}>
              {nameProblem ?? NAME_HINT}
            </p>
          </div>
          <div className="field">
            <label htmlFor={passwordId}>New password</label>
            <div className="password-field">
              <input
                aria-describedby={passwordHintId}
                aria-invalid={passwordShort || passwordRefused || undefined}
                autoComplete="new-password"
                id={passwordId}
                maxLength={JOIN_PASSWORD_MAX}
                onChange={(event) => {
                  if (locked) return;
                  setPassword(event.target.value);
                  if (passwordRefused) setOutcome(null);
                }}
                readOnly={locked}
                ref={passwordRef}
                type={showPassword ? "text" : "password"}
                value={password}
              />
              <button
                aria-label="Show password"
                aria-pressed={showPassword}
                className="icon-button password-toggle"
                onClick={() => setShowPassword((shown) => !shown)}
                type="button"
              >
                {showPassword ? <EyeOff aria-hidden="true" size={14} /> : <Eye aria-hidden="true" size={14} />}
              </button>
            </div>
            <p className="auth-field-hint" id={passwordHintId}>
              {JOIN_PASSWORD_HINT}
            </p>
          </div>
          <label className="join-terms">
            <input
              aria-describedby={termsMissing ? termsErrorId : undefined}
              aria-invalid={termsMissing || undefined}
              checked={terms}
              disabled={locked}
              onChange={(event) => setTerms(event.target.checked)}
              ref={termsRef}
              type="checkbox"
            />
            <span>{TERMS_LABEL}</span>
          </label>
          {termsMissing ? (
            <p className="auth-field-hint join-terms-required" id={termsErrorId}>
              {TERMS_REQUIRED_TEXT}
            </p>
          ) : null}
          {replacedPrimary ?? (
            <button aria-disabled={sending || undefined} className="primary-button auth-submit" ref={primaryRef} type="submit">
              {sending ? "Creating account" : "Create account and join"}
            </button>
          )}
          {note}
          <p className="auth-hint">{JOIN_HINT}</p>
        </form>
      );
    }
  }

  return (
    <AuthShell entrance="app" theme={theme} toggleTheme={toggleTheme}>
      {body}
    </AuthShell>
  );
}

/** The invitation's facts: the mask as it came, the expiry as sent (§4.44) — never compared, never decided on. */
function Facts({ masked, expiresAt }: { masked: string; expiresAt: string }) {
  return (
    <p className="auth-text">
      This invitation is for {masked} and expires <ExpiryTime expiresAt={expiresAt} />.
    </p>
  );
}

/** «Nov 27, 14:32» in local time (§4.37's format), on one line. */
function ExpiryTime({ expiresAt }: { expiresAt: string }) {
  return (
    <time className="join-date" dateTime={expiresAt}>
      {formatDeadline(expiresAt)}
    </time>
  );
}

/**
 * §4.44 «Успех»: from a 200 only. The role in §4.38's words, the granted
 * projects counted by role, the skipped ones by reason — facts of a success,
 * never `--danger` — and the way on: «Open company» for the account that
 * joined, «Sign in» for a new one, which holds no session yet.
 */
function JoinedView({
  joined,
  headingRef,
  loggingOut,
  onOpen,
  onAllCompanies,
  onSignIn,
  exit,
}: {
  joined: JoinedCompany;
  headingRef: RefObject<HTMLHeadingElement | null>;
  loggingOut: boolean;
  onOpen: (tenantId: string) => void;
  onAllCompanies: () => void;
  onSignIn: (joined: JoinedCompany) => void;
  /** The refusal cards' one way out (`.auth-ghost`), for a membership that is not ACTIVE. */
  exit: ReactNode;
}) {
  const grantedId = useId();
  const { acceptance } = joined;
  const company = joined.tenantName ?? "the company";
  const state = acceptance.membership?.state ?? null;
  // A 200 is not always a company to open (TAS-564 B7, §4.57 R11): a current member's membership comes
  // back as it is. No «You joined», role, projects or Open company — the card's one way out.
  if (!joinedActive(state)) {
    return (
      <div className="form-stack join-company">
        <h1 className="auth-title" ref={headingRef} tabIndex={-1}>
          {inactiveJoinTitle(state, company)}
        </h1>
        <p className="auth-text">{inactiveJoinText(state)}</p>
        {exit}
      </div>
    );
  }
  const role = acceptance.membership?.role ?? null;
  const roleText = joinedRoleText(role);
  const named = grantedByName(role, acceptance.grantedProjects, acceptance.skippedProjects);
  const granted = named === null ? grantedLineText(role, acceptance.grantedProjects, acceptance.skippedProjects) : null;
  const skipped = skippedLinesText(role, acceptance.grantedProjects, acceptance.skippedProjects);
  const tenantId = acceptance.membership?.tenantId ?? null;
  return (
    <div className="form-stack join-company">
      <h1 className="auth-title" ref={headingRef} tabIndex={-1}>
        {joinedTitle(company)}
      </h1>
      {roleText ? <p className="auth-text">{roleText}</p> : null}
      {named ? (
        // §4.57 R7: the intro and its list, one child of the stack.
        <div>
          <p className="join-projects" id={grantedId}>
            {named.intro}
          </p>
          <ul aria-labelledby={grantedId} className="join-granted">
            {named.rows.map((row) => (
              <li key={row.key}>
                <span className="join-granted-name" title={row.name}>
                  {row.name}
                </span>
                {row.role !== null ? <span className="join-granted-role">{` · ${row.role}`}</span> : null}
              </li>
            ))}
            {named.more > 0 ? <li className="join-granted-more">{grantedMoreText(named.more)}</li> : null}
          </ul>
        </div>
      ) : null}
      {granted ? <p className="join-projects">{granted}</p> : null}
      {skipped.length > 0 ? (
        <ul className="join-skipped">
          {skipped.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {joined.kind === "new" ? (
        <>
          <p className="join-session">{accountReadyText(acceptance.membership?.email ?? null, company)}</p>
          <button
            aria-disabled={loggingOut || undefined}
            className="primary-button auth-submit"
            onClick={() => onSignIn(joined)}
            type="button"
          >
            {loggingOut ? "Logging out" : "Sign in"}
          </button>
        </>
      ) : tenantId !== null ? (
        <button className="primary-button auth-submit" onClick={() => onOpen(tenantId)} type="button">
          Open company
        </button>
      ) : (
        <button className="primary-button auth-submit" onClick={onAllCompanies} type="button">
          All companies
        </button>
      )}
    </div>
  );
}

