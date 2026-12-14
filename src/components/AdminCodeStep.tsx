import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { AdminMfaChallenge } from "../api/adminMfa";
import { AdminMfaUnconfirmedError } from "../api/adminMfa";
import { apiErrorFacts } from "../api/errors";
import {
  ADMIN_CODE_BACK_LABEL,
  ADMIN_CODE_EMPTY_TEXT,
  ADMIN_CODE_FORMAT_TEXT,
  ADMIN_CODE_MAILBOX_HINT,
  ADMIN_CODE_NO_MORE_CODES_TEXT,
  ADMIN_CODE_RESEND_DEAD_TEXT,
  ADMIN_CODE_START_OVER_LABEL,
  ADMIN_CODE_TITLE,
  ADMIN_CODE_UNVERIFIED_TEXT,
  ADMIN_CODE_UNVERIFIED_TITLE,
  ADMIN_CODE_VERIFY_LABEL,
  ADMIN_CODE_VERIFYING_LABEL,
  adminCodeResendsLeft,
  adminCodeResentStatus,
  adminCodeSentText,
  adminResendRefusal,
  adminResendWaitSeconds,
  adminVerifyRefusal,
  adminVerifyRefusalText,
  type AdminResendRefusal,
  type AdminVerifyRefusal,
} from "../lib/adminCodeText";
import {
  CODE_RESEND_LOST_TEXT,
  RESEND_FAILED_TEXT,
  RESEND_LABEL,
  RESEND_READY_HINT,
  RESEND_TOO_MANY_LEAD,
  RESEND_WAIT_LEAD,
  isWholeCode,
  normalizeCode,
} from "../lib/codeText";
import { focusNonControl } from "../lib/inputModality";
import { formatCountdown, tooManyAttemptsText } from "../lib/waitText";
import { ErrorNote } from "./ErrorNote";
import { RequestId } from "./RequestId";

/**
 * A platform administrator's emailed sign-in code (TAS-510, DESIGN.md §4.58),
 * in the sign-in card it replaces the form of: the product's companies build
 * (§4.33) and Taska Admin on a web session (§5.8 R8) draw this one step.
 *
 * What it holds, and where: the code only in Code's state and in the verify's
 * body — never in a URL, storage, router state, a query key, an error or the
 * console; the challenge, its mask and its deadline only in this step's
 * memory, gone with it (Start over, sign-out, a reload). The keys are the
 * session layer's (B-1). Nothing here reads the local clock against
 * `expiresAt`: the deadline is printed, never acted on; the resend's wait is
 * the answer's `retryAfterSeconds`, counted from its arrival.
 *
 * `verify` and `resend` are the two calls (`TaskaApi.verifyAdminMfa`,
 * `resendAdminMfa`); `onVerified` is what follows a session — «Verifying»
 * holds until it settles, so the card is replaced by what comes next with no
 * empty frame. `onStartOver` takes the reader back to the password, the
 * address kept; a 403 `MFA_DESTINATION_UNVERIFIED` turns the card into
 * `AdminCodeUnverified`, whose «Back to sign in» is the same way back.
 */
export function AdminCodeStep({
  challenge: first,
  arrivedAt,
  verify,
  onVerified,
  resend,
  onStartOver,
}: {
  challenge: AdminMfaChallenge;
  /** When the challenge arrived (`Date.now()` in the handler that took it): its wait counts from here. */
  arrivedAt: number;
  verify: (challengeId: string, code: string) => Promise<unknown>;
  onVerified: () => Promise<void> | void;
  resend: (challengeId: string) => Promise<AdminMfaChallenge>;
  onStartOver: () => void;
}) {
  /** The latest challenge, and the sentence drawn from it when it came — static. */
  const [current, setCurrent] = useState(() => ({ challenge: first, sentence: adminCodeSentText(first, false) }));
  const [code, setCode] = useState("");
  /** The client's own refusal of Code, with no request: empty, or not eight digits (also the server's 400 on its form). */
  const [missing, setMissing] = useState<"empty" | "format" | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  /** The refusal under Verify — of Verify or of Send a new code, whichever came last — remounted per attempt. */
  const [note, setNote] = useState<{ attempt: number; error: unknown; verify: AdminVerifyRefusal | null; resend: AdminResendRefusal | null } | null>(null);
  const [unverified, setUnverified] = useState<{ requestId: string | null } | null>(null);
  /** When a new code may be asked for, and the clock it is drawn against (§4.31's timer). */
  const [resendAt, setResendAt] = useState(() => (first.retryAfterSeconds > 0 ? arrivedAt + first.retryAfterSeconds * 1000 : 0));
  const [now, setNow] = useState(arrivedAt);
  /** The wait was an early 429's (§4.56 S1): the hint says «Too many attempts.» before it. */
  const [tooMany, setTooMany] = useState(false);
  /** A resend's 429 `RESEND_LIMIT` (TAS-592, §4.59 R6): no more codes, whatever the last answer counted. */
  const [limitReached, setLimitReached] = useState(false);
  const [announcement, setAnnouncement] = useState<{ key: number; text: string } | null>(null);
  const [focus, setFocus] = useState<{ target: "code" | "code-select" } | null>({ target: "code" });
  const attempts = useRef(0);
  /** Set at once on a press, before React renders the in-flight state: a second Enter sends nothing. */
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const codeRef = useRef<HTMLInputElement>(null);
  const codeId = useId();
  const sentId = useId();
  const hintId = useId();
  const lineId = useId();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (focus === null) return;
    codeRef.current?.focus();
    if (focus.target === "code-select") codeRef.current?.select();
  }, [focus]);

  /** `resendsRemaining` of the latest answer (§4.59 R6): at 0, Send a new code is gone and a sentence stands in its place. */
  const resendsLeft = limitReached ? 0 : current.challenge.resendsRemaining;
  const counting = now < resendAt;
  // Once a second while the wait runs, on the second's edge (§4.31's countdown, ForgotPasswordScreen's timer).
  useEffect(() => {
    if (!counting) return;
    let timer = 0;
    const tick = () => {
      const at = Date.now();
      setNow(at);
      const left = resendAt - at;
      if (left > 0) timer = window.setTimeout(tick, left % 1000 || 1000);
    };
    timer = window.setTimeout(tick, (resendAt - Date.now()) % 1000 || 1000);
    return () => window.clearTimeout(timer);
  }, [counting, resendAt]);

  /** A countdown from an answer's or a refusal's wait — only ever from a handler. */
  const startCountdown = (seconds: number) => {
    const at = Date.now();
    setNow(at);
    setResendAt(seconds > 0 ? at + seconds * 1000 : 0);
  };
  const announce = (text: string) => setAnnouncement((last) => ({ key: (last?.key ?? 0) + 1, text }));
  const busy = verifying || resending;

  const submit = async () => {
    if (busyRef.current) return;
    const value = normalizeCode(code);
    if (value === "" || !isWholeCode(value)) {
      setMissing(value === "" ? "empty" : "format");
      setNote(null);
      setFocus({ target: "code" });
      return;
    }
    busyRef.current = true;
    setVerifying(true);
    setNote(null);
    try {
      await verify(current.challenge.challengeId, value);
    } catch (error) {
      busyRef.current = false;
      if (!mounted.current) return;
      setVerifying(false);
      const kind = adminVerifyRefusal(error);
      if (kind === "unverified") {
        setUnverified({ requestId: apiErrorFacts(error).requestId });
        return;
      }
      if (kind === "format") {
        setMissing("format");
        setFocus({ target: "code" });
        return;
      }
      attempts.current += 1;
      setNote({ attempt: attempts.current, error, verify: kind, resend: null });
      // A wrong code stays, selected, to retype at once (§4.59 R6).
      if (kind === "mismatch") setFocus({ target: "code-select" });
      return;
    }
    try {
      await onVerified();
    } finally {
      busyRef.current = false;
      if (mounted.current) setVerifying(false);
    }
  };

  const sendNewCode = async () => {
    if (busyRef.current || counting) return;
    busyRef.current = true;
    setResending(true);
    setNote(null);
    try {
      const next = await resend(current.challenge.challengeId);
      if (!mounted.current) return;
      // The new code replaces the old: Code empty, the form's refusal gone, the wait again.
      setCurrent({ challenge: next, sentence: adminCodeSentText(next, true) });
      setCode("");
      setMissing(null);
      setTooMany(false);
      startCountdown(next.retryAfterSeconds);
      announce(adminCodeResentStatus(next.maskedDestination));
      // The last code this sign-in may send: the button under focus goes, so Code — where the new code is typed — takes it.
      if (next.resendsRemaining === 0) setFocus({ target: "code" });
    } catch (error) {
      if (!mounted.current) return;
      const kind = adminResendRefusal(error);
      if (kind === "unverified") {
        setUnverified({ requestId: apiErrorFacts(error).requestId });
        return;
      }
      if (kind === "limit") {
        // The server's count, not ours: the button goes, the sentence stands in its place and is said once.
        setLimitReached(true);
        announce(ADMIN_CODE_NO_MORE_CODES_TEXT);
        setFocus({ target: "code" });
        return;
      }
      if (kind === "tooMany") {
        // The wait again — any 429's, else the minute; the status says it, no note.
        const seconds = adminResendWaitSeconds(error);
        setTooMany(true);
        startCountdown(seconds);
        announce(tooManyAttemptsText(seconds));
        return;
      }
      attempts.current += 1;
      setNote({ attempt: attempts.current, error, verify: null, resend: kind });
    } finally {
      busyRef.current = false;
      if (mounted.current) setResending(false);
    }
  };

  const startOver = () => {
    if (busyRef.current) return;
    onStartOver();
  };

  if (unverified !== null) return <AdminCodeUnverified onBack={onStartOver} requestId={unverified.requestId} />;

  // §4.59 R6: of the server's refusals only a wrong code (`CODE_MISMATCH`) marks Code.
  const mismatch = note?.verify === "mismatch";
  const marked = missing !== null || mismatch;
  const hint =
    missing === "empty" ? (
      ADMIN_CODE_EMPTY_TEXT
    ) : missing === "format" ? (
      ADMIN_CODE_FORMAT_TEXT
    ) : resendsLeft === 0 ? (
      ADMIN_CODE_NO_MORE_CODES_TEXT
    ) : counting ? (
      <>
        {tooMany ? RESEND_TOO_MANY_LEAD : RESEND_WAIT_LEAD} <span className="auth-countdown">{formatCountdown(resendAt - now)}</span>.
      </>
    ) : (
      RESEND_READY_HINT
    );

  return (
    <form
      className="form-stack auth-code-step"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h1 className="auth-title">{ADMIN_CODE_TITLE}</h1>
      <p className="auth-text" id={sentId}>
        {current.sentence}
      </p>
      <div className="field">
        <label htmlFor={codeId}>Code</label>
        <input
          aria-describedby={[sentId, hintId, mismatch ? lineId : null].filter(Boolean).join(" ")}
          aria-invalid={marked || undefined}
          autoComplete="one-time-code"
          className="settings-account-code"
          id={codeId}
          inputMode="numeric"
          onChange={(event) => {
            setCode(event.target.value);
            setMissing(null);
          }}
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
            // An IME's Enter ends the composition; it sends nothing.
            if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
          }}
          readOnly={busy}
          ref={codeRef}
          spellCheck={false}
          type="text"
          value={code}
        />
        <p className="auth-field-hint" id={hintId}>
          {hint}
        </p>
        {/* §4.1's two kinds of `aria-disabled`: in flight while anything is
            out (no fade), unavailable while the wait runs. Either way it keeps
            its Tab stop, and the handler refuses (§4.56 S1). With none left
            (§4.59 R6) there is no button — the hint above says so. */}
        {resendsLeft > 0 ? (
          <button
            aria-describedby={hintId}
            aria-disabled={counting || busy || undefined}
            className={`admin-note-link settings-account-forgot settings-account-resend${counting && !busy ? " is-waiting" : ""}`}
            onClick={() => void sendNewCode()}
            type="button"
          >
            {RESEND_LABEL}
            {counting ? null : ` ${adminCodeResendsLeft(resendsLeft)}`}
          </button>
        ) : null}
      </div>
      {/* `aria-disabled`, not `disabled` (§4.21): a submit that disabled itself would drop focus to <body>. */}
      <button aria-disabled={busy || undefined} className="primary-button auth-submit" type="submit">
        {verifying ? ADMIN_CODE_VERIFYING_LABEL : ADMIN_CODE_VERIFY_LABEL}
      </button>
      {note !== null ? <AdminCodeNote id={lineId} key={note.attempt} note={note} /> : null}
      <button aria-disabled={busy || undefined} className="auth-ghost" onClick={startOver} type="button">
        {ADMIN_CODE_START_OVER_LABEL}
      </button>
      <p className="auth-hint">{ADMIN_CODE_MAILBOX_HINT}</p>
      {/* Mounted with the step and never re-mounted, so each answer to Send a
          new code is a change to announce; keyed inside, so the same line
          twice is said twice (§4.31). */}
      <p className="visually-hidden" role="status">
        {announcement ? <span key={announcement.key}>{announcement.text}</span> : null}
      </p>
    </form>
  );
}

/** The refusal under Verify: the client's sentence, the server's words where §4.58 asks for them, and the request id. */
function AdminCodeNote({
  id,
  note,
}: {
  id: string;
  note: { error: unknown; verify: AdminVerifyRefusal | null; resend: AdminResendRefusal | null };
}) {
  const { status, message } = apiErrorFacts(note.error);
  const requestId = note.error instanceof AdminMfaUnconfirmedError ? note.error.requestId : apiErrorFacts(note.error).requestId;
  // Words only from something that answered: a request that never reached the server has the browser's.
  const words = status !== null ? message : null;
  const sentence =
    note.verify !== null && note.verify !== "unverified" && note.verify !== "format"
      ? adminVerifyRefusalText(note.verify, note.error)
      : note.resend === "dead"
        ? ADMIN_CODE_RESEND_DEAD_TEXT
        : note.resend === "lost"
          ? CODE_RESEND_LOST_TEXT
          : RESEND_FAILED_TEXT;
  const withWords = (note.verify === "failed" || note.resend === "failed") && words !== null;
  return (
    <ErrorNote id={id} live="alert" requestId={requestId} serverWords={withWords ? words : null}>
      {sentence}
    </ErrorNote>
  );
}

/**
 * 403 `MFA_DESTINATION_UNVERIFIED` (§4.58 «Почта не подтверждена», TAS-481):
 * the card's contents change, with no entrance; its heading takes focus. No
 * form, no contact made up, no way around the code (D245) — only the request
 * id and the way back to the password.
 */
export function AdminCodeUnverified({ requestId, onBack }: { requestId: string | null; onBack: () => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // §7 exception 4: the ring only after the keyboard.
    focusNonControl(titleRef.current);
  }, []);
  return (
    <div className="form-stack auth-code-step">
      <h1 className="auth-title" ref={titleRef} tabIndex={-1}>
        {ADMIN_CODE_UNVERIFIED_TITLE}
      </h1>
      <p className="auth-text">{ADMIN_CODE_UNVERIFIED_TEXT}</p>
      {requestId ? (
        <p className="error-note-detail auth-code-request">
          <RequestId value={requestId} />
        </p>
      ) : null}
      <button className="auth-ghost" onClick={onBack} type="button">
        {ADMIN_CODE_BACK_LABEL}
      </button>
    </div>
  );
}
