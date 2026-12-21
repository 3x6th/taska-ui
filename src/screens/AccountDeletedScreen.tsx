import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { taskaApi } from "../api/client";
import { AuthShell } from "../components/AuthShell";
import {
  deletionOutcomeBelongsTo,
  heldDeletionOutcome,
  releaseDeletionOutcome,
  showDeletionOutcome,
  signOutAfterDeletion,
} from "../lib/accountDeletion";
import { forgetFreeUsed } from "../lib/companies";
import { DeletionDataLines } from "./AccountDeletion";
import {
  ACCOUNT_DELETED_TEXT,
  ACCOUNT_DELETED_TITLE,
  ACCOUNT_DELETION_REVIEW_TEXT,
  ACCOUNT_DELETION_UNCONFIRMED_TEXT,
  ACCOUNT_DELETION_UNCONFIRMED_TITLE,
  deletionReferenceText,
} from "./accountText";
import type { ScreenProps } from "./App";

/**
 * `/account-deleted` (TAS-508, art-director R11 and R12 as the addendum
 * amends them; api-contract-guard B3, B4, N2): public, outside every company,
 * in the sign-in card's frame without tabs — drawn from the outcome held in
 * memory (`src/lib/accountDeletion.ts`), never from the address or router
 * state. With nothing held — a reload, a direct visit — it is `/login`, with no
 * notice.
 *
 * - **Started** — any 202 but FAILED: «Your account is being deleted», never
 *   «deleted» (A153); the MANUAL_REVIEW line only when the state says so; the
 *   reference when the 202 narrowed, and nothing in its place when it did not;
 *   lines 4–6 of R6. `createdAt` is not drawn.
 * - **Unconfirmed** — after the send, a 401 the session could not repair, a
 *   refused renewal, a moved epoch, or a lost answer and then any of those: the
 *   account may or may not be deleted; no retention lines, no reference, no
 *   claim about signing in.
 *
 * The local sign-out is made here, once the page is on screen (the deliberate
 * path: no «Your session expired», no `/login` frame between); other tabs follow
 * to `/login` through the session record.
 */
export function AccountDeletedScreen({ theme, toggleTheme }: Pick<ScreenProps, "theme" | "toggleTheme">) {
  const queryClient = useQueryClient();
  const [outcome] = useState(() => heldDeletionOutcome());
  const heading = useRef<HTMLHeadingElement>(null);
  const belongs = outcome === null || deletionOutcomeBelongsTo(outcome, taskaApi);

  useEffect(() => {
    if (outcome === null) return;
    if (!deletionOutcomeBelongsTo(outcome, taskaApi)) {
      releaseDeletionOutcome(outcome);
      return;
    }
    showDeletionOutcome(outcome);
    signOutAfterDeletion(outcome, taskaApi, () => {
      // The answers belonged to an account this browser no longer holds.
      queryClient.clear();
      forgetFreeUsed();
    });
    return () => releaseDeletionOutcome(outcome);
  }, [outcome, belongs, queryClient]);

  // On arrival (§7 exception 4): the page replaced the one the reader acted on.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  if (!belongs) return <Navigate replace to="/companies" />;
  if (outcome === null) return <Navigate replace to="/login" />;

  const started = outcome.kind === "started";
  const operation = started ? outcome.operation : null;
  return (
    <AuthShell entrance="app" theme={theme} toggleTheme={toggleTheme}>
      <div className="form-stack account-deleted">
        <h1 className="auth-title" ref={heading} tabIndex={-1}>
          {started ? ACCOUNT_DELETED_TITLE : ACCOUNT_DELETION_UNCONFIRMED_TITLE}
        </h1>
        <p className="auth-text">{started ? ACCOUNT_DELETED_TEXT : ACCOUNT_DELETION_UNCONFIRMED_TEXT}</p>
        {started && operation?.state === "MANUAL_REVIEW" ? <p className="account-deleted-review">{ACCOUNT_DELETION_REVIEW_TEXT}</p> : null}
        {started ? <DeletionDataLines titled={false} /> : null}
        {operation !== null ? <p className="account-deleted-reference">{deletionReferenceText(operation.id)}</p> : null}
        <Link className="auth-ghost" to="/login">
          Back to sign in
        </Link>
      </div>
    </AuthShell>
  );
}
