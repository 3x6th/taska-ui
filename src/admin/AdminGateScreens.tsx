import { brand } from "../lib/brand";
import { useEffect, useRef } from "react";
import { apiErrorFacts } from "../api/errors";
import { AuthShell, type AuthShellEntrance } from "../components/AuthShell";
import { ErrorNote } from "../components/ErrorNote";
import type { Theme } from "../hooks/useTheme";

interface CardProps {
  theme: Theme;
  toggleTheme: () => void;
  onSignOut: () => void;
  signingOut: boolean;
  /**
   * `tk-pop` after the hidden «Loading» status; none when the card replaces a
   * card — the sign-in card, or the other of these two — which it continues
   * rather than enters a second time (§3, DESIGN.md §5.8 R3).
   */
  entrance: AuthShellEntrance;
}

/**
 * The heading takes focus when the card arrives: it replaces the sign-in form,
 * or the hidden «Loading» status, and the control that had focus has gone with
 * them. Not in the tab order. Once, on arrival: a card that stays on screen
 * through «Try again» leaves focus where the reader put it.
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
 * not exist (the product's §4.18 answer, which its own `/admin` gave until it
 * became a forward to this app in TAS-526's second PR). No
 * section is drawn behind it and no admin route is asked; the server would
 * refuse them anyway (`/readonly/*` and `/admin/*` are `GLOBAL_ADMIN`-only).
 */
export function AdminRefusal({
  email,
  theme,
  toggleTheme,
  onSignOut,
  signingOut,
  entrance,
  productUrl,
}: CardProps & { email: string | null; productUrl: string }) {
  const heading = useArrivalFocus();
  return (
    <AuthShell entrance={entrance} theme={theme} toggleTheme={toggleTheme}>
      <div className="form-stack">
        <h1 className="auth-title" ref={heading} tabIndex={-1}>
          This account can’t open {brand().name} Admin
        </h1>
        <p className="auth-text">
          {brand().name} Admin is for platform administrators.
          {email ? <> You’re signed in as {email}.</> : null}
        </p>
        {/* `aria-disabled` does not enforce by itself: a second press while
            the first is out sends nothing, as in the bar. */}
        <button
          aria-disabled={signingOut || undefined}
          className="primary-button auth-submit"
          onClick={() => {
            if (!signingOut) onSignOut();
          }}
          type="button"
        >
          {signingOut ? "Signing out" : "Sign out"}
        </button>
        <a className="auth-ghost" href={productUrl}>
          Go to {brand().name}
        </a>
      </div>
    </AuthShell>
  );
}

/**
 * The profile read failed, so nobody knows whether this account may open the
 * console — and the console is not drawn on a guess. «Try again» asks once
 * more; «Sign out» is the way out of a session that keeps failing.
 *
 * The card stays on screen through «Try again» (DESIGN.md §5.8 R3 (c)): the
 * button says «Checking» and refuses a second press while the read is out,
 * focus stays on it, and the last failure's words stay under the sentence. A
 * repeated failure is said by its refusal, remounted per failed attempt
 * (`attempt`) so `role="alert"` announces it — the way §4.27's preview «Try
 * again» says its own.
 */
export function AdminCheckFailed({
  error,
  attempt,
  retrying,
  onRetry,
  theme,
  toggleTheme,
  onSignOut,
  signingOut,
  entrance,
}: CardProps & {
  error: unknown;
  /** How many reads have failed — the refusal's key, so each failure is a new announcement. */
  attempt: number;
  retrying: boolean;
  onRetry: () => void;
}) {
  const heading = useArrivalFocus();
  const { message, requestId } = apiErrorFacts(error);
  return (
    <AuthShell entrance={entrance} theme={theme} toggleTheme={toggleTheme}>
      <div className="form-stack">
        <h1 className="auth-title" ref={heading} tabIndex={-1}>
          Couldn’t check this account
        </h1>
        <p className="auth-text">
          {brand().name} Admin couldn’t read who is signed in, so it can’t tell whether this account may open it.
        </p>
        <ErrorNote key={attempt} live="alert" requestId={requestId}>
          {message ?? "The request failed."}
        </ErrorNote>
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
        <button
          aria-disabled={signingOut || undefined}
          className="auth-ghost"
          onClick={() => {
            if (!signingOut) onSignOut();
          }}
          type="button"
        >
          {signingOut ? "Signing out" : "Sign out"}
        </button>
      </div>
    </AuthShell>
  );
}
