import { brand } from "../lib/brand";
import { Eye, EyeOff } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { AdminMfaChallenge } from "../api/adminMfa";
import { apiErrorFacts } from "../api/errors";
import type { TaskaApi } from "../api/TaskaApi";
import { AdminCodeStep, AdminCodeUnverified } from "../components/AdminCodeStep";
import { AuthShell } from "../components/AuthShell";
import { ErrorNote } from "../components/ErrorNote";
import { RequestId } from "../components/RequestId";
import { useMutation } from "../hooks/useMutation";
import type { Theme } from "../hooks/useTheme";
import { formatLockDeadline } from "../lib/accountLock";
import { isMfaDestinationUnverified } from "../lib/adminCodeText";
import { SIGN_OUT_UNCONFIRMED_TEXT, useSignOutNotice } from "../lib/signOutNotice";
import { signInRefusal, signInRefusalText } from "./signInText";

/**
 * Taska Admin's sign-in (TAS-526): email and password, nothing else — no
 * account creation, no invitation, no provider. The card is the product's
 * (§4.27's `AuthShell`, its fields and its submit), so the two apps look like
 * one product; the session it opens is the admin's own (`adminApi.ts`).
 *
 * It is drawn in place of whatever address was asked for, and the address is
 * left alone: signing in renders that address, so a deep link and a session
 * that expired mid-work both come back to where they were.
 *
 * «Signing in» holds until the role is known (`readRole`, DESIGN.md §5.8 R2),
 * so the card is replaced by what follows it — the console, the refusal or
 * «couldn't check» — with no empty frame between.
 *
 * On a web session (TAS-510, §5.8 R8) a GLOBAL_ADMIN's password is answered
 * with a challenge: «Signing in» holds until it, and the card's contents become
 * the emailed code's step (§4.58), whose «Verifying» holds until the role is
 * known, as «Signing in» does here. The step lives in this card's memory only
 * — gone with Start over, a sign-out or a reload. On today's classic session
 * `signIn` is `login` itself, and the card is the one it was.
 */
export function AdminSignIn({
  api,
  expired,
  onSignedIn,
  readRole,
  theme,
  toggleTheme,
}: {
  api: TaskaApi;
  /** The session died under the reader, rather than never having been opened. */
  expired: boolean;
  onSignedIn: () => void;
  /**
   * Reads the account once the session is open, and settles either way: a
   * failed read is the gate's to draw (R3 (c)), not a refusal of the sign-in.
   * `false` when the session could not be kept — a 403 `MFA_REQUIRED` (R8):
   * the app has dropped it and draws this card afresh, so nothing follows.
   */
  readRole: () => Promise<boolean>;
  theme: Theme;
  toggleTheme: () => void;
}) {
  const signedOut = useSignOutNotice();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  /** The emailed code's step (§4.58), or its block for an address that is not confirmed. */
  const [step, setStep] = useState<
    { kind: "code"; challenge: AdminMfaChallenge; arrivedAt: number } | { kind: "unverified"; requestId: string | null } | null
  >(null);
  /** Back from the step: focus in Password (§4.58), once the field is drawn again. */
  const [backToPassword, setBackToPassword] = useState<object | null>(null);
  const passwordId = useId();
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  // The expiry announces itself the way the product's does: focus on the
  // sentence, which is why it alone is focusable.
  useEffect(() => {
    if (expired) noticeRef.current?.focus();
  }, [expired]);

  useEffect(() => {
    if (backToPassword !== null) passwordRef.current?.focus();
  }, [backToPassword]);

  const submit = useMutation({
    mutationFn: async (): Promise<{ challenge: AdminMfaChallenge } | { proceed: boolean }> => {
      const signedIn = await api.signIn({ email, password });
      if (signedIn.status === "ADMIN_MFA_REQUIRED") return { challenge: signedIn.challenge };
      return { proceed: await readRole() };
    },
    onSuccess: (outcome) => {
      if ("challenge" in outcome) {
        // The step (§4.58): the password goes now — Start over asks for it again.
        setPassword("");
        setShowPassword(false);
        setStep({ kind: "code", challenge: outcome.challenge, arrivedAt: Date.now() });
        return;
      }
      if (outcome.proceed) onSignedIn();
    },
    onError: (error) => {
      // 403 `MFA_DESTINATION_UNVERIFIED` on the password: the block, not a
      // sentence (§4.58) — and the password goes with the form, as on the step.
      if (isMfaDestinationUnverified(error)) {
        setPassword("");
        setShowPassword(false);
        setStep({ kind: "unverified", requestId: apiErrorFacts(error).requestId });
      }
    },
  });

  /**
   * Start over, Back to sign in (§4.58): the password again, the address kept,
   * focus in Password. The password is already gone — on the step's arrival,
   * not here.
   */
  const startOver = () => {
    setStep(null);
    submit.reset();
    setBackToPassword({});
  };

  if (step !== null) {
    return (
      <AuthShell theme={theme} toggleTheme={toggleTheme}>
        {/* The same card, its contents changed with no second entrance (§4.58). */}
        {step.kind === "code" ? (
          <AdminCodeStep
            arrivedAt={step.arrivedAt}
            challenge={step.challenge}
            key={step.challenge.challengeId}
            onStartOver={startOver}
            onVerified={async () => {
              // «Verifying» holds until the role is known (R8), as «Signing in» does.
              if (await readRole()) onSignedIn();
            }}
            resend={(challengeId) => api.resendAdminMfa(challengeId)}
            verify={(challengeId, code) => api.verifyAdminMfa(challengeId, code)}
          />
        ) : (
          <AdminCodeUnverified onBack={startOver} requestId={step.requestId} />
        )}
      </AuthShell>
    );
  }

  return (
    <AuthShell theme={theme} toggleTheme={toggleTheme}>
      {expired ? (
        <p className="auth-notice" ref={noticeRef} tabIndex={-1}>
          Your session expired. Sign in to continue.
        </p>
      ) : signedOut !== null ? (
        // A sign-out the server did not confirm (TAS-592, §4.59 R2–R3), from memory until the next sign-in.
        <>
          <p className="auth-notice">{SIGN_OUT_UNCONFIRMED_TEXT}</p>
          {/* §5.6's id line on its own row, outside a box as §4.58 has it. */}
          {signedOut.requestId ? (
            <p className="error-note-detail auth-notice-request">
              <RequestId value={signedOut.requestId} />
            </p>
          ) : null}
        </>
      ) : null}
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          // `aria-disabled` does not enforce by itself: Enter in a field while
          // the request is out sends nothing.
          if (submit.isPending) return;
          submit.mutate();
        }}
      >
        <h1 className="auth-title">Sign in to {brand().name} Admin</h1>
        <p className="auth-lead">For platform administrators.</p>
        <label className="field">
          <span>Email</span>
          <input
            autoComplete="email"
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@company.com"
            type="email"
            value={email}
          />
        </label>
        {/* The product's layout: the label is `for` the field and wraps
            nothing, so the toggle does not become part of the field's name. */}
        <div className="field">
          <label htmlFor={passwordId}>Password</label>
          <div className="password-field">
            <input
              autoComplete="current-password"
              id={passwordId}
              onChange={(event) => setPassword(event.target.value)}
              ref={passwordRef}
              placeholder="••••••••••"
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
        </div>
        {/* `aria-disabled`, not `disabled` (§4.21): a submit that disabled
            itself would drop keyboard focus to <body> for the request. */}
        <button aria-disabled={submit.isPending || undefined} className="primary-button auth-submit" type="submit">
          {submit.isPending ? "Signing in" : "Sign in"}
        </button>
        {submit.isError && !isMfaDestinationUnverified(submit.error) ? (
          <SignInFailure error={submit.error} key={submit.submittedAt} />
        ) : null}
      </form>
    </AuthShell>
  );
}

/** The refusal under the submit, with the request id the gateway sent (mock mode never carries one). */
function SignInFailure({ error }: { error: unknown }) {
  const { requestId } = apiErrorFacts(error);
  // Read at render, so a lock that expires while the form is open falls back to
  // the server's sentence on the next attempt rather than promising a moment
  // that has gone.
  const refusal = signInRefusal(error);
  return (
    <ErrorNote live="alert" requestId={requestId}>
      {refusal.kind === "locked" ? (
        <span className="auth-lock">
          <LockDeadline until={refusal.until} />
          <span>Try again later.</span>
        </span>
      ) : (
        signInRefusalText(refusal)
      )}
    </ErrorNote>
  );
}

function LockDeadline({ until }: { until: Date }) {
  const { text, title } = formatLockDeadline(until);
  return (
    <span>
      Account is locked until{" "}
      <time dateTime={until.toISOString()} title={title}>
        {text}
      </time>
    </span>
  );
}
