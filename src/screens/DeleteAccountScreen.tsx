import { useRef } from "react";
import { AuthShell } from "../components/AuthShell";
import { AccountDeletion } from "./AccountDeletion";
import { DELETE_ACCOUNT_PAGE_TITLE } from "./accountText";
import type { ScreenProps } from "./App";

/**
 * `/delete-account` (TAS-508, art-director R17; api-contract-guard B2): the
 * account-scope door to deleting the account, reached from `/companies`'
 * footer — so a reader with no company, or none they can open, has one. In
 * the sign-in card's frame, outside every company, behind the account session
 * (`RequireSession`, not `RedirectSignedIn`). Only the card's content changes
 * from `/companies`; a direct load enters on the token (§3).
 *
 * The body is Settings › Account's (`AccountDeletion`): every state, word and
 * refusal the same, and only R17's differences — this `h1` is the focus
 * anchor, one full-width action per state, «Back to companies» in Cancel's
 * place, and `Esc` does nothing. After the 202 the same card shows
 * `/account-deleted`.
 */
export function DeleteAccountScreen({ theme, toggleTheme }: Pick<ScreenProps, "theme" | "toggleTheme">) {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <AuthShell entrance="app" theme={theme} toggleTheme={toggleTheme}>
      <div className="form-stack deletion-page">
        <h1 className="auth-title" ref={heading} tabIndex={-1}>
          {DELETE_ACCOUNT_PAGE_TITLE}
        </h1>
        <AccountDeletion anchor={heading} variant="page" />
      </div>
    </AuthShell>
  );
}
