import { useEffect, useRef } from "react";
import { apiErrorFacts } from "../api/errors";
import { AuthShell } from "../components/AuthShell";
import { ErrorNote } from "../components/ErrorNote";
import type { Theme } from "../hooks/useTheme";

interface CardProps {
  theme: Theme;
  toggleTheme: () => void;
  onSignOut: () => void;
  signingOut: boolean;
}

/**
 * The heading takes focus when the card arrives: it replaces the sign-in form,
 * or the hidden «Loading» status, and the control that had focus has gone with
 * them. Not in the tab order.
 */
function useArrivalFocus() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return heading;
}

/**
 * Signed in, and not a platform administrator — or an account whose role the
 * server never stated, which is not one either (docs/ai/API-DIVERGENCE.md).
 * TAS-526: Taska Admin is an app of its own at its own address, so it says
 * plainly that this account cannot use it rather than pretending the page does
 * not exist (the product's §4.18 answer, which its `/admin` still gives). No
 * section is drawn behind it and no admin route is asked; the server would
 * refuse them anyway (`/readonly/*` and `/admin/*` are `GLOBAL_ADMIN`-only).
 */
export function AdminRefusal({ email, theme, toggleTheme, onSignOut, signingOut, productUrl }: CardProps & { email: string | null; productUrl: string }) {
  const heading = useArrivalFocus();
  return (
    <AuthShell entrance="app" theme={theme} toggleTheme={toggleTheme}>
      <div className="form-stack">
        <h1 className="auth-title" ref={heading} tabIndex={-1}>
          This account can’t open Taska Admin
        </h1>
        <p className="auth-text">
          Taska Admin is for platform administrators.
          {email ? <> You’re signed in as {email}.</> : null}
        </p>
        <button aria-disabled={signingOut || undefined} className="primary-button auth-submit" onClick={onSignOut} type="button">
          {signingOut ? "Signing out" : "Sign out"}
        </button>
        <a className="auth-ghost" href={productUrl}>
          Go to Taska
        </a>
      </div>
    </AuthShell>
  );
}

/**
 * The profile read failed, so nobody knows whether this account may open the
 * console — and the console is not drawn on a guess. «Try again» asks once
 * more; «Sign out» is the way out of a session that keeps failing.
 */
export function AdminCheckFailed({
  error,
  retrying,
  onRetry,
  theme,
  toggleTheme,
  onSignOut,
  signingOut,
}: CardProps & { error: unknown; retrying: boolean; onRetry: () => void }) {
  const heading = useArrivalFocus();
  const { message, requestId } = apiErrorFacts(error);
  return (
    <AuthShell entrance="app" theme={theme} toggleTheme={toggleTheme}>
      <div className="form-stack">
        <h1 className="auth-title" ref={heading} tabIndex={-1}>
          Couldn’t check this account
        </h1>
        <p className="auth-text">
          Taska Admin couldn’t read who is signed in, so it can’t tell whether this account may open it.
        </p>
        <ErrorNote requestId={requestId}>{message ?? "The request failed."}</ErrorNote>
        <button
          aria-disabled={retrying || undefined}
          className="primary-button auth-submit"
          onClick={() => {
            if (!retrying) onRetry();
          }}
          type="button"
        >
          {retrying ? "Checking" : "Try again"}
        </button>
        <button aria-disabled={signingOut || undefined} className="auth-ghost" onClick={onSignOut} type="button">
          {signingOut ? "Signing out" : "Sign out"}
        </button>
      </div>
    </AuthShell>
  );
}
