import { Eye, EyeOff } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { apiErrorFacts } from "../api/errors";
import type { TaskaApi } from "../api/TaskaApi";
import { AuthShell } from "../components/AuthShell";
import { ErrorNote } from "../components/ErrorNote";
import { useMutation } from "../hooks/useMutation";
import type { Theme } from "../hooks/useTheme";
import { formatLockDeadline } from "../lib/accountLock";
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
   */
  readRole: () => Promise<void>;
  theme: Theme;
  toggleTheme: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const passwordId = useId();
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // The expiry announces itself the way the product's does: focus on the
  // sentence, which is why it alone is focusable.
  useEffect(() => {
    if (expired) noticeRef.current?.focus();
  }, [expired]);

  const submit = useMutation({
    mutationFn: async () => {
      await api.login({ email, password });
      await readRole();
    },
    onSuccess: () => onSignedIn(),
  });

  return (
    <AuthShell theme={theme} toggleTheme={toggleTheme}>
      {expired ? (
        <p className="auth-notice" ref={noticeRef} tabIndex={-1}>
          Your session expired. Sign in to continue.
        </p>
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
        <h1 className="auth-title">Sign in to Taska Admin</h1>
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
        {submit.isError ? <SignInFailure error={submit.error} key={submit.submittedAt} /> : null}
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
