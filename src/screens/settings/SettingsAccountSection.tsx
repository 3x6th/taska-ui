import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Link } from "react-router-dom";
import { MalformedAnswerError, type EmailChangeChallenge } from "../../api/accountCredentials";
import { apiErrorFacts, reportable } from "../../api/errors";
import { taskaApi } from "../../api/client";
import type { User } from "../../domain/types";
import { ErrorNote } from "../../components/ErrorNote";
import { useMutation } from "../../hooks/useMutation";
import { usePressKeys } from "../../hooks/usePressKeys";
import { ME_QUERY_KEY } from "../../lib/ownAvatarLink";
import { FORGOT_PASSWORD_ROUTE } from "../../lib/recoveryLink";
import { AccountDeletion } from "../AccountDeletion";
import {
  CODE_MISSING_HINT,
  CODE_NOT_RIGHT_TEXT,
  CODE_RESEND_LOST_TEXT,
  DEAD_CODE_TEXT,
  DELETION_ZONE_TEXT,
  EMAIL_CHANGED_TEXT,
  EMAIL_CONFIRMED_TEXT,
  EMAIL_CHANGE_LOST_TEXT,
  EMAIL_IN_USE_TEXT,
  EMAIL_TAKEN_TEXT,
  NEW_PASSWORD_HINT,
  NO_PASSWORD_EMAIL_LEAD,
  OPERATOR_REQUIRED_TEXT,
  PASSWORD_CHANGED_TEXT,
  REAUTHENTICATION_TEXT,
  RESEND_EXHAUSTED_TEXT,
  RESEND_FAILED_TEXT,
  RESEND_LABEL,
  RESEND_READY_HINT,
  RESEND_TOO_MANY_LEAD,
  RESEND_UNREADABLE_TEXT,
  RESEND_WAIT_LEAD,
  codeResentStatus,
  codeResentText,
  codeSentText,
  isDeadCode,
  isEmailInUse,
  isOperatorRequired,
  isReauthenticationRequired,
  isResendLimit,
  isTooMany,
  normalizeCode,
  tooManyWaitSeconds,
  isWholeCode,
  resendOutcomeUnknown,
  violatedFields,
  type FormField,
} from "../accountText";
import { formatCountdown, tooManyAttemptsText } from "../authText";
import { CredentialRefusal, PasswordField } from "../credentialFields";
import type { ForgotPasswordState } from "../ForgotPasswordScreen";

/** The open form — one at a time (B10); since TAS-508 the deletion panel too (art-director R2). */
type Form = "email" | "password" | "delete";

/** Where focus goes once a form has given way to its trigger again (art-director B13). */
interface Refocus {
  target: Form;
  /** After a 204 the ring is drawn whatever pressed the button (`focusVisible: true`); after Cancel and Esc, not. */
  visible: boolean;
}

const EMAIL_FIELDS: readonly FormField[] = [
  { name: "newEmail", label: "New email" },
  { name: "currentPassword", label: "Current password" },
];
/** Step 1 of an account with no password (§4.55 R5): New email alone. */
const NO_PASSWORD_EMAIL_FIELDS: readonly FormField[] = [{ name: "newEmail", label: "New email" }];
const CODE_FIELDS: readonly FormField[] = [{ name: "code", label: "Code" }];
const PASSWORD_FIELDS: readonly FormField[] = [
  { name: "currentPassword", label: "Current password" },
  { name: "newPassword", label: "New password" },
];

/**
 * Settings › Account (TAS-527, art-director B1, B6–B13, B16): the email and
 * the password that sign the reader in to every company — a personal section
 * of the companies build, for every role, gated by nothing the company says.
 *
 * Two rows, one form open at a time (B10). The email changes in two steps, by
 * the 8-digit code the server mails to the new address (the contract's, not
 * the story's link — orchestrator decision 1); the current password is
 * cleared from memory on the 201 and the challenge is held in memory only
 * (B9). **Nothing is optimistic** (B11): the address shown is always
 * `GET /users/me`'s, read again on the 204 in this tab and every other of the
 * account (`onAccountChanged`, wired at the shell). The password change is one
 * step. Both commands go with the account session, from inside the company.
 *
 * No request of its own on first paint: the account is `["me"]`, which the
 * Settings shell has already asked for.
 *
 * Since TAS-508 the section ends in a danger zone (art-director R1, R2): a
 * sentence and «Delete account», which opens the deletion panel in the zone's
 * place — the body `/delete-account` draws too (`AccountDeletion`). Gated by
 * nothing the company says (D249); its first read is made when it opens.
 */
export function SettingsAccountSection() {
  const meQuery = useQuery({ queryKey: ME_QUERY_KEY, queryFn: () => taskaApi.getCurrentUser() });
  const user = meQuery.data;
  const [open, setOpen] = useState<Form | null>(null);
  /** A form's write is out: the other trigger refuses too, so nothing is dropped mid-flight. */
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<{ key: number; text: string } | null>(null);
  const [refocus, setRefocus] = useState<Refocus | null>(null);
  const emailTrigger = useRef<HTMLButtonElement>(null);
  const passwordTrigger = useRef<HTMLButtonElement>(null);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const deleteHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (refocus === null) return;
    const trigger =
      refocus.target === "email" ? emailTrigger.current : refocus.target === "password" ? passwordTrigger.current : deleteTrigger.current;
    if (!trigger) return;
    if (!refocus.visible) {
      trigger.focus();
      return;
    }
    try {
      trigger.focus({ focusVisible: true });
    } catch {
      trigger.focus();
    }
  }, [refocus]);

  /** A trigger: the line a success left goes (B11), and the other form with what was typed in it (B10). */
  const openForm = (form: Form) => {
    if (busy) return;
    setSuccess(null);
    setRefocus(null);
    setOpen(form);
  };
  const closeForm = (form: Form, visible: boolean) => {
    setOpen(null);
    setRefocus({ target: form, visible });
  };
  const finished = (form: Form, text: string) => {
    setSuccess((last) => ({ key: (last?.key ?? 0) + 1, text }));
    closeForm(form, true);
  };
  // No password yet (§4.42 «Пароля нет», TAS-556, art-director B1): `false`
  // only — `null` or absent reads as a password set, and nothing changes.
  const noPassword = user?.passwordSet === false;

  return (
    <div className="settings-plane">
      <div className="settings-column settings-account">
        <p className="settings-lead">
          {noPassword
            ? "This email signs you in to every company you belong to."
            : "This email and password sign you in to every company you belong to."}
        </p>
        <ul className="settings-rows">
          <li className="settings-row">
            <AccountEmail
              busy={busy}
              loadFailed={meQuery.isError}
              onCancel={() => closeForm("email", false)}
              onDone={(text) => finished("email", text)}
              onOpen={() => openForm("email")}
              onPending={setBusy}
              open={open === "email"}
              placement="settings"
              triggerRef={emailTrigger}
              user={user}
            />
          </li>
          {user && noPassword ? (
            // No password yet (§4.42 «Пароля нет», TAS-556): the change needs
            // the current one, so there is no form — the recovery link sets
            // the first password. `null` or absent reads as a password set.
            <li className="settings-row">
              <div className="settings-row-text">
                <h2 className="settings-row-title">Password</h2>
                <p className="settings-row-description">
                  This account has no password yet. You can set one with a link sent to {user.email}.
                </p>
              </div>
              <Link
                aria-disabled={busy || undefined}
                className="secondary-button compact-button settings-account-trigger"
                onClick={(event) => {
                  // A write of the other form in flight: this trigger refuses too (§4.1).
                  if (busy) event.preventDefault();
                }}
                state={{ email: user.email } satisfies ForgotPasswordState}
                to={FORGOT_PASSWORD_ROUTE}
              >
                Set a password
              </Link>
            </li>
          ) : (
            <li className="settings-row">
              <div className="settings-row-text">
                <h2 className="settings-row-title">Password</h2>
                <p className="settings-row-description">Changing it needs your current password.</p>
              </div>
              {open !== "password" ? (
                <button
                  aria-disabled={busy || undefined}
                  className="secondary-button compact-button settings-account-trigger"
                  onClick={() => openForm("password")}
                  ref={passwordTrigger}
                  type="button"
                >
                  Change password
                </button>
              ) : (
                <PasswordChangeForm
                  email={user?.email ?? null}
                  onCancel={() => closeForm("password", false)}
                  onDone={() => finished("password", PASSWORD_CHANGED_TEXT)}
                  onPending={setBusy}
                />
              )}
            </li>
          )}
        </ul>
        {/* Mounted with the section and never re-mounted, so a success is a
            change to announce; keyed inside, so the same line twice is said
            twice. Empty, it is out of the flow (B11). */}
        <p className="settings-account-success" role="status">
          {success ? <span key={success.key}>{success.text}</span> : null}
        </p>
        {/* The danger zone after the rows and their status (R1). */}
        <div className="settings-account-zone">
          {open !== "delete" ? (
            <div className="company-leave-row">
              <p className="company-leave-text">{DELETION_ZONE_TEXT}</p>
              <button
                aria-disabled={busy || undefined}
                className="secondary-button compact-button settings-account-trigger"
                onClick={() => openForm("delete")}
                ref={deleteTrigger}
                type="button"
              >
                Delete account
              </button>
            </div>
          ) : (
            <section aria-labelledby="settings-account-delete-title" className="deletion-panel">
              <h2 className="settings-row-title deletion-title" id="settings-account-delete-title" ref={deleteHeading} tabIndex={-1}>
                Delete account
              </h2>
              <AccountDeletion anchor={deleteHeading} onCancel={() => closeForm("delete", false)} onPending={setBusy} variant="panel" />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The Email row (§4.55; TAS-592, DESIGN.md §4.59 R8): the address
 * `GET /users/me` answered, «Change email», and the two-step form in the
 * trigger's place — one component in two places. In Settings › Account
 * (`placement="settings"`) it is the first of the section's rows; on
 * `/account` (`placement="account"`) it is the first section, under a heading
 * in the page's section recipe that «Confirm email» focuses. The caller holds
 * which form is open, the write in flight, where focus goes when the form
 * gives way, and the success line («Email changed.» / «Email confirmed.»);
 * the commands go with the account session in both places.
 */
export function AccountEmail({
  placement,
  user,
  loadFailed,
  open,
  busy,
  onOpen,
  onCancel,
  onDone,
  onPending,
  triggerRef,
  headingRef,
  hint,
}: {
  placement: "settings" | "account";
  /** `GET /users/me`'s answer, while there is one. */
  user: User | undefined;
  /** The account could not be read and nothing is cached. */
  loadFailed: boolean;
  open: boolean;
  /** A write of this or another form is out: the trigger refuses (§4.1). */
  busy: boolean;
  onOpen: () => void;
  onCancel: () => void;
  /** The success line to show: the address changed, or the own address confirmed (§4.59 R8). */
  onDone: (text: string) => void;
  onPending: (pending: boolean) => void;
  triggerRef: Ref<HTMLButtonElement>;
  /** `/account`: the heading «Confirm email» focuses (`tabIndex=-1`). */
  headingRef?: Ref<HTMLHeadingElement>;
  /** `/account` from «Confirm email»: how to confirm the address, under it, the form open or not (§4.59 R8). */
  hint?: string;
}) {
  // No password yet (§4.42 «Пароля нет»): `false` only.
  const noPassword = user?.passwordSet === false;
  return (
    <>
      <div className="settings-row-text">
        <h2
          className={placement === "account" ? "account-section-title" : "settings-row-title"}
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
        >
          Email
        </h2>
        {user ? (
          <>
            <p className="settings-row-description settings-account-email">{user.email}</p>
            {hint ? <p className="settings-row-description">{hint}</p> : null}
          </>
        ) : loadFailed ? (
          // A state found on arrival, not an answer to a press: not live.
          <p className="settings-account-unloaded">Your email could not be loaded.</p>
        ) : (
          <p aria-busy="true" className="settings-row-description">
            <span aria-hidden="true" className="value-skeleton settings-account-skeleton" />
            <span className="visually-hidden">Loading your email</span>
          </p>
        )}
      </div>
      {/* An account with no password changes it too, within 5 minutes of a sign-in (§4.55 R5). */}
      {user && !open ? (
        <button
          aria-disabled={busy || undefined}
          className="secondary-button compact-button settings-account-trigger"
          onClick={() => {
            if (!busy) onOpen();
          }}
          ref={triggerRef}
          type="button"
        >
          Change email
        </button>
      ) : null}
      {user && open ? (
        <EmailChangeForm
          email={user.email}
          noPassword={noPassword}
          onCancel={onCancel}
          onDone={(own) => onDone(own ? EMAIL_CONFIRMED_TEXT : EMAIL_CHANGED_TEXT)}
          onPending={onPending}
        />
      ) : null}
    </>
  );
}

/** Enter submits — never while an IME composes — and Esc is Cancel, while nothing is in flight (B13). */
function formKeys(pending: boolean, cancel: () => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) {
      if (event.key === "Enter") event.preventDefault();
      return;
    }
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (!pending) cancel();
  };
}

/** The ids a form's refusal lines and reasons carry, per field. */
function useFieldIds() {
  const base = useId();
  return {
    field: (name: string) => `${base}-${name}`,
    reason: (name: string) => `${base}-${name}-reason`,
    line: (name: string) => `${base}-${name}-line`,
  };
}

/** `aria-describedby` from the parts that are on screen, in order. */
const describedBy = (...ids: Array<string | null | false>) => ids.filter(Boolean).join(" ") || undefined;

function ForgotCurrentPassword({ email }: { email: string | null }) {
  return (
    <Link
      className="admin-note-link settings-account-forgot"
      state={(email ? { email } : {}) satisfies ForgotPasswordState}
      to={FORGOT_PASSWORD_ROUTE}
    >
      Forgot your current password?
    </Link>
  );
}

/**
 * Change email (B9, DESIGN.md §4.55 A): step 1 — New email, Current password
 * (none for an account with no password, R5) — then the code step, with the
 * sentence of where the code went, Code, «Send a new code» under it (R1),
 * Change email, Start over and Cancel. A dead code (422
 * `CONFIRMATION_EXPIRED`, 404) and an address another account took meanwhile
 * (409 `EMAIL_IN_USE`, R2) take the code step's field and buttons for «Start
 * over» and «Cancel». The account's own address is sent as typed (TAS-592,
 * §4.59 R8): the server confirms it when it is not yet confirmed for a free
 * company, else refuses it 409 `EMAIL_IN_USE` like any taken address.
 */
function EmailChangeForm({
  email,
  noPassword,
  onCancel,
  onDone,
  onPending,
}: {
  email: string;
  /** `passwordSet === false` (§4.55 R5): no Current password. */
  noPassword: boolean;
  onCancel: () => void;
  /** `own` — the confirmed address was the account's own (§4.59 R8): confirmed, not changed. */
  onDone: (own: boolean) => void;
  onPending: (pending: boolean) => void;
}) {
  const [step, setStep] = useState<"start" | "code" | "dead" | "taken">("start");
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [code, setCode] = useState("");
  /** In memory only (B9): what the code confirms, and the sentence drawn from it when it came — static. */
  const [challenge, setChallenge] = useState<{ value: EmailChangeChallenge; sentence: string } | null>(null);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [focus, setFocus] = useState<{ target: "newEmail" | "newEmail-select" | "currentPassword" | "code" | "dead" } | null>({
    target: "newEmail",
  });
  /** The refusal that ended the code step — its request id is the dead or taken block's. */
  const [ended, setEnded] = useState<unknown>(null);
  /** R1's countdown: when a new code may be asked for, and the clock it is drawn against (§4.31's timer). */
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(0);
  /** The wait was an early 429's (§4.56 S1): the hint says «Too many attempts.» before it. */
  const [tooMany, setTooMany] = useState(false);
  /**
   * §4.56 S1 «исчерпано»: no more new codes for this change — a 429
   * `RESEND_LIMIT`, or a 201 with `resendsRemaining: 0`. Only Start over, the
   * dead or taken block, and Cancel end it.
   */
  const [exhausted, setExhausted] = useState(false);
  /**
   * §4.56 S4 (N-1, art-director NB1): Change email got no answer, a 408 or a
   * 5xx — the change may have landed. Code keeps what was typed and is
   * read-only until an answer says one way or the other; the next press goes
   * with the same key and body.
   */
  const [confirmLost, setConfirmLost] = useState(false);
  const [announcement, setAnnouncement] = useState<{ key: number; text: string } | null>(null);
  const newEmailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const deadRef = useRef<HTMLDivElement>(null);
  const ids = useFieldIds();
  const sentId = useId();
  const leadId = useId();
  const startKeys = usePressKeys();
  const confirmKeys = usePressKeys();
  const resendKeys = usePressKeys();

  /** The wait from an answer: none, 0 or not a whole 0–60 — ready at once; the server says a wait with a 429 (§4.55 R1). */
  const startCountdown = (seconds: number | null) => {
    const wait = countdownFrom(seconds);
    setNow(wait.now);
    setResendAt(wait.until);
  };
  /**
   * A new challenge (§4.56 S1): with `resendsRemaining: 0` it is the last one
   * at once, and its `retryAfterSeconds` is not waited for; else its wait.
   */
  const takeChallenge = (answer: EmailChangeChallenge) => {
    setTooMany(false);
    if (answer.resendsRemaining === 0) {
      setExhausted(true);
      startCountdown(null);
      return;
    }
    setExhausted(false);
    startCountdown(answer.retryAfterSeconds);
  };
  const counting = step === "code" && !exhausted && now < resendAt;

  // Once a second while the wait runs, on the second's edge (§4.31's countdown, ForgotPasswordScreen's timer).
  useEffect(() => {
    if (!counting) return;
    let timer = 0;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      const left = resendAt - current;
      if (left > 0) timer = window.setTimeout(tick, left % 1000 || 1000);
    };
    timer = window.setTimeout(tick, (resendAt - Date.now()) % 1000 || 1000);
    return () => window.clearTimeout(timer);
  }, [counting, resendAt]);

  const announce = (text: string) => setAnnouncement((last) => ({ key: (last?.key ?? 0) + 1, text }));

  /** The code step gives way to a block that only Start over and Cancel leave (B12, R2). */
  const endCodeStep = (next: "dead" | "taken", error: unknown) => {
    setEnded(error);
    setCode("");
    setMissing(new Set());
    setExhausted(false);
    setConfirmLost(false);
    setStep(next);
    setFocus({ target: "dead" });
  };

  const start = useMutation({
    mutationFn: (input: { newEmail: string; currentPassword: string | null; key: string }) =>
      taskaApi.requestAccountEmailChange(input.newEmail, input.currentPassword, input.key),
    // The current password is in the mutation's `variables`: gone from the
    // cache once nothing observes it, and dropped from this one below.
    gcTime: 0,
    onSuccess: (answer) => {
      startKeys.answered();
      // The challenge is in hand: nothing of the press — the password — stays
      // in the mutation's state through the code step (release-reviewer 5).
      start.reset();
      // The password is gone from memory with the 201: the code step never holds it (B9).
      setPassword("");
      setShown(false);
      setCode("");
      setMissing(new Set());
      setChallenge({ value: answer, sentence: codeSentText(answer) });
      setConfirmLost(false);
      setAnnouncement(null);
      takeChallenge(answer);
      setStep("code");
      setFocus({ target: "code" });
    },
    onError: (error) => {
      startKeys.answered(error);
      // The address is taken, and Enter was pressed in New email: it stays, selected, to retype at once (R2).
      if (isEmailInUse(error) && document.activeElement === newEmailRef.current) newEmailRef.current?.select();
    },
  });

  const confirm = useMutation({
    mutationFn: (input: { challengeId: string; code: string; key: string }) =>
      taskaApi.confirmAccountEmailChange(input.challengeId, input.code, input.key),
    gcTime: 0,
    onSuccess: () => {
      confirmKeys.answered();
      setCode("");
      setChallenge(null);
      onDone(newEmail.trim().toLowerCase() === email.trim().toLowerCase());
    },
    onError: (error) => {
      // §4.56 S4: no answer, a 408 or a 5xx (the gateway's deadline is 504) —
      // the change may have landed: Code is held as typed, and the next press
      // goes with the same key and body. Anything else is an answer.
      const lost = resendOutcomeUnknown(error);
      if (!lost) confirmKeys.answered(error);
      setConfirmLost(lost);
      if (isDeadCode(error)) {
        endCodeStep("dead", error);
        return;
      }
      if (isEmailInUse(error)) {
        endCodeStep("taken", error);
        return;
      }
      // A refused code from Enter in Code: the code stays, selected, to retype at once (Q4).
      if (violatedFields(error, CODE_FIELDS).has("code") && document.activeElement === codeRef.current) codeRef.current?.select();
    },
  });

  const resend = useMutation({
    mutationFn: (input: { challengeId: string; key: string }) => taskaApi.resendAccountEmailChange(input.challengeId, input.key),
    gcTime: 0,
    retry: false,
    onSuccess: (answer) => {
      resendKeys.answered();
      resend.reset();
      // The new code replaces the old: Code empty, its key new, the form's
      // refusal gone (R1). The old challenge was alive to be resent, so no
      // earlier Change email landed: Code is editable again (S4).
      setChallenge({ value: answer, sentence: codeResentText(answer) });
      setCode("");
      setMissing(new Set());
      confirm.reset();
      confirmKeys.drop();
      setConfirmLost(false);
      takeChallenge(answer);
      announce(codeResentStatus(answer));
    },
    onError: (error) => {
      // No status, a 408 or a 5xx: a code may have gone — the same key on the next press (R1, N1).
      if (!resendOutcomeUnknown(error)) resendKeys.answered(error);
      if (isResendLimit(error)) {
        // §4.56 S1: read first, and no countdown — no note, no id; the status says it.
        setTooMany(false);
        setExhausted(true);
        startCountdown(null);
        announce(RESEND_EXHAUSTED_TEXT);
        return;
      }
      if (isTooMany(error)) {
        // The wait again, from the server's; the status says it, no note (R1, §4.31).
        const seconds = tooManyWaitSeconds(error);
        setTooMany(true);
        startCountdown(seconds);
        announce(tooManyAttemptsText(seconds));
        return;
      }
      if (isDeadCode(error)) {
        endCodeStep("dead", error);
        return;
      }
      if (isEmailInUse(error)) endCodeStep("taken", error);
    },
  });

  const pending = start.isPending || confirm.isPending || resend.isPending;
  useEffect(() => {
    onPending(pending);
    return () => onPending(false);
  }, [pending, onPending]);

  useEffect(() => {
    if (focus === null) return;
    if (focus.target === "dead") deadRef.current?.focus();
    else if (focus.target === "code") codeRef.current?.focus();
    else if (focus.target === "currentPassword") passwordRef.current?.focus();
    else {
      newEmailRef.current?.focus();
      if (focus.target === "newEmail-select") newEmailRef.current?.select();
    }
  }, [focus]);

  const cancel = () => {
    if (pending) return;
    onCancel();
  };

  const sendCode = () => {
    if (pending) return;
    const address = newEmail.trim();
    const empty = new Set<string>();
    if (address === "") empty.add("newEmail");
    if (!noPassword && password === "") empty.add("currentPassword");
    if (empty.size > 0) {
      setMissing(empty);
      setFocus({ target: empty.has("newEmail") ? "newEmail" : "currentPassword" });
      return;
    }
    // No password (R5): the body has no `currentPassword` at all.
    const currentPassword = noPassword ? null : password;
    start.mutate({ newEmail: address, currentPassword, key: startKeys.take({ newEmail: address, currentPassword }) });
  };

  const changeEmail = () => {
    if (pending || challenge === null) return;
    const value = normalizeCode(code);
    if (value === "") {
      setMissing(new Set(["code"]));
      setFocus({ target: "code" });
      return;
    }
    // Not eight digits: refused here, with no request, in R3's words on Code (H1b).
    if (!isWholeCode(value)) {
      setMissing(new Set(["codeFormat"]));
      setFocus({ target: "code" });
      return;
    }
    const { challengeId } = challenge.value;
    resend.reset();
    confirm.mutate({ challengeId, code: value, key: confirmKeys.take({ challengeId, code: value }) });
  };

  /** R1: a new code to the pending address — refused while the wait runs, once none is left (S1), or while anything is out. */
  const sendNewCode = () => {
    if (pending || counting || exhausted || challenge === null) return;
    const { challengeId } = challenge.value;
    confirm.reset();
    resend.mutate({ challengeId, key: resendKeys.take({ challengeId }) });
  };

  /**
   * Step 1 again with the address kept, the password to type again, and a new
   * key on Send code (B9, Q5). From the taken address (R2) the address is
   * selected, to retype; with no password, focus is New email (R5).
   */
  const startOver = () => {
    if (pending) return;
    const from = step;
    setStep("start");
    setChallenge(null);
    setCode("");
    setPassword("");
    setShown(false);
    setMissing(new Set());
    setEnded(null);
    setTooMany(false);
    setExhausted(false);
    setConfirmLost(false);
    setResendAt(0);
    setAnnouncement(null);
    start.reset();
    confirm.reset();
    resend.reset();
    startKeys.drop();
    confirmKeys.drop();
    resendKeys.drop();
    setFocus({ target: from === "taken" ? "newEmail-select" : noPassword ? "newEmail" : "currentPassword" });
  };

  const onKeyDown = formKeys(pending, cancel);

  if (step === "dead" || step === "taken") {
    return (
      <div className="form-stack settings-account-form" onKeyDown={onKeyDown}>
        {/* A state the press led to, which takes focus: not live (B12, R2). */}
        <div className="settings-account-dead" ref={deadRef} tabIndex={-1}>
          <ErrorNote requestId={apiErrorFacts(ended).requestId}>{step === "dead" ? DEAD_CODE_TEXT : EMAIL_TAKEN_TEXT}</ErrorNote>
        </div>
        <div className="settings-account-actions">
          <button className="primary-button compact-button" onClick={startOver} type="button">
            Start over
          </button>
          <button className="secondary-button compact-button" onClick={cancel} type="button">
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (step === "code" && challenge !== null) {
    const refusal = reportable(confirm.error);
    const resendRefusal = reportable(resend.error);
    const marked = refusal === null ? new Set<string>() : violatedFields(refusal, CODE_FIELDS);
    const hintId = ids.reason("code");
    return (
      <form
        className="form-stack settings-account-form"
        noValidate
        onKeyDown={onKeyDown}
        onSubmit={(event) => {
          event.preventDefault();
          changeEmail();
        }}
      >
        <p className="settings-account-sent" id={sentId}>
          {challenge.sentence}
        </p>
        <div className="field">
          <label htmlFor={ids.field("code")}>Code</label>
          <input
            aria-describedby={describedBy(sentId, hintId, marked.has("code") && ids.line("code"))}
            aria-invalid={missing.has("code") || missing.has("codeFormat") || marked.has("code") || undefined}
            autoComplete="one-time-code"
            className="settings-account-code"
            id={ids.field("code")}
            inputMode="numeric"
            onChange={(event) => {
              setCode(event.target.value);
              setMissing(new Set());
              confirmKeys.drop();
            }}
            readOnly={pending || confirmLost}
            ref={codeRef}
            spellCheck={false}
            type="text"
            value={code}
          />
          <p className="auth-field-hint" id={hintId}>
            {missing.has("code") ? (
              CODE_MISSING_HINT
            ) : missing.has("codeFormat") ? (
              CODE_NOT_RIGHT_TEXT
            ) : exhausted ? (
              RESEND_EXHAUSTED_TEXT
            ) : counting ? (
              <>
                {tooMany ? RESEND_TOO_MANY_LEAD : RESEND_WAIT_LEAD} <span className="auth-countdown">{formatCountdown(resendAt - now)}</span>.
              </>
            ) : (
              RESEND_READY_HINT
            )}
          </p>
          {/* §4.1's two kinds of `aria-disabled`: in flight while anything is
              out (no fade), unavailable while the wait runs or once no new
              code is left (S1). Either way it keeps its Tab stop, and the
              handler refuses (R1). */}
          <button
            aria-describedby={hintId}
            aria-disabled={counting || exhausted || pending || undefined}
            className={`admin-note-link settings-account-forgot settings-account-resend${(counting || exhausted) && !pending ? " is-waiting" : ""}`}
            onClick={sendNewCode}
            type="button"
          >
            {RESEND_LABEL}
          </button>
        </div>
        <div className="settings-account-actions">
          <button aria-disabled={pending || undefined} className="primary-button compact-button" type="submit">
            Change email
          </button>
          <button aria-disabled={pending || undefined} className="secondary-button compact-button" onClick={startOver} type="button">
            Start over
          </button>
          <button aria-disabled={pending || undefined} className="secondary-button compact-button" onClick={cancel} type="button">
            Cancel
          </button>
        </div>
        {refusal !== null ? (
          isOperatorRequired(refusal) || isReauthenticationRequired(refusal) || resendOutcomeUnknown(refusal) ? (
            // R4, S3, S4: the client's sentence and the id when the gateway answered, no words, nothing marked.
            <ErrorNote key={confirm.submittedAt} live="alert" requestId={apiErrorFacts(refusal).requestId}>
              {isOperatorRequired(refusal) ? OPERATOR_REQUIRED_TEXT : isReauthenticationRequired(refusal) ? REAUTHENTICATION_TEXT : EMAIL_CHANGE_LOST_TEXT}
            </ErrorNote>
          ) : (
            <CredentialRefusal error={refusal} failed="Your email was not changed." fields={CODE_FIELDS} key={confirm.submittedAt} lineId={ids.line} />
          )
        ) : null}
        {resendRefusal !== null && !isTooMany(resendRefusal) ? <ResendRefusal error={resendRefusal} key={resend.submittedAt} /> : null}
        {/* Mounted with the code step and never re-mounted, so each answer to
            Send a new code is a change to announce; keyed inside, so the same
            line twice is said twice (R1, §4.31). */}
        <p className="visually-hidden" role="status">
          {announcement ? <span key={announcement.key}>{announcement.text}</span> : null}
        </p>
      </form>
    );
  }

  const refusal = reportable(start.error);
  const startFields = noPassword ? NO_PASSWORD_EMAIL_FIELDS : EMAIL_FIELDS;
  // S3: a provider sign-in too old to change the email with — whatever `passwordSet` says.
  const staleSignIn = refusal !== null && isReauthenticationRequired(refusal);
  const marked =
    refusal === null || staleSignIn
      ? new Set<string>()
      : isEmailInUse(refusal)
        ? new Set(["newEmail"])
        : violatedFields(refusal, startFields);
  return (
    <form
      className="form-stack settings-account-form"
      noValidate
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        sendCode();
      }}
    >
      {noPassword ? (
        <p className="settings-account-note" id={leadId}>
          {NO_PASSWORD_EMAIL_LEAD}
        </p>
      ) : null}
      <div className="field">
        <label htmlFor={ids.field("newEmail")}>New email</label>
        <input
          aria-describedby={describedBy(
            noPassword && leadId,
            missing.has("newEmail") && ids.reason("newEmail"),
            marked.has("newEmail") && ids.line("newEmail"),
          )}
          aria-invalid={missing.has("newEmail") || marked.has("newEmail") || undefined}
          autoCapitalize="off"
          autoComplete="email"
          id={ids.field("newEmail")}
          onChange={(event) => {
            setNewEmail(event.target.value);
            setMissing((value) => without(value, "newEmail"));
            startKeys.drop();
          }}
          readOnly={pending}
          ref={newEmailRef}
          spellCheck={false}
          type="email"
          value={newEmail}
        />
        {missing.has("newEmail") ? (
          <p className="auth-field-hint" id={ids.reason("newEmail")}>
            Enter the new email address.
          </p>
        ) : null}
      </div>
      {noPassword ? null : (
        <PasswordField
          after={
            <>
              {missing.has("currentPassword") ? (
                <p className="auth-field-hint" id={ids.reason("currentPassword")}>
                  Enter your current password.
                </p>
              ) : null}
              <ForgotCurrentPassword email={email} />
            </>
          }
          autoComplete="current-password"
          describedBy={describedBy(
            missing.has("currentPassword") && ids.reason("currentPassword"),
            marked.has("currentPassword") && ids.line("currentPassword"),
          )}
          id={ids.field("currentPassword")}
          inputRef={passwordRef}
          invalid={missing.has("currentPassword") || marked.has("currentPassword")}
          label="Current password"
          onChange={(value) => {
            setPassword(value);
            setMissing((current) => without(current, "currentPassword"));
            startKeys.drop();
          }}
          onToggle={() => setShown((value) => !value)}
          readOnly={pending}
          shown={shown}
          value={password}
        />
      )}
      <div className="settings-account-actions">
        <button aria-disabled={pending || undefined} className="primary-button compact-button" type="submit">
          Send code
        </button>
        <button aria-disabled={pending || undefined} className="secondary-button compact-button" onClick={cancel} type="button">
          Cancel
        </button>
      </div>
      {refusal === null ? null : staleSignIn || isOperatorRequired(refusal) ? (
        // S3 and R4: the client’s sentence and the id, no words, nothing marked.
        <ErrorNote key={start.submittedAt} live="alert" requestId={apiErrorFacts(refusal).requestId}>
          {staleSignIn ? REAUTHENTICATION_TEXT : OPERATOR_REQUIRED_TEXT}
        </ErrorNote>
      ) : isEmailInUse(refusal) ? (
        // R2: the sentence names New email, which it describes; no words.
        <ErrorNote key={start.submittedAt} live="alert" requestId={apiErrorFacts(refusal).requestId}>
          <span className="error-note-line" id={ids.line("newEmail")}>
            {EMAIL_IN_USE_TEXT}
          </span>
        </ErrorNote>
      ) : (
        <CredentialRefusal
          error={refusal}
          failed="Your email was not changed."
          fields={startFields}
          key={start.submittedAt}
          lineId={ids.line}
          lost="The server could not be reached, so the code may or may not have been sent. Send it again to make sure."
        />
      )}
    </form>
  );
}

/**
 * Send a new code's refusal under the row (§4.55 R1), an alert remounted per
 * press, for the answers that keep the code step: an unreadable 201 — no
 * words, no id; no status, a 408 or a 5xx — «may or may not», the same key
 * next time (N1); a Taska administrator (R4); a provider sign-in too old
 * (§4.56 S3); any other 4xx «A new code was not sent.» with the server's words
 * and id. A 429 — early or the last (S1) — is the hint and the status, not a
 * note; a dead code and a taken address end the step.
 */
function ResendRefusal({ error }: { error: unknown }) {
  const { message, requestId } = apiErrorFacts(error);
  if (error instanceof MalformedAnswerError) {
    return <ErrorNote live="alert">{RESEND_UNREADABLE_TEXT}</ErrorNote>;
  }
  if (resendOutcomeUnknown(error)) {
    // No status, a 408 or a 5xx (R1, release-reviewer N1): «may or may not», with the id when it answered.
    return (
      <ErrorNote live="alert" requestId={requestId}>
        {CODE_RESEND_LOST_TEXT}
      </ErrorNote>
    );
  }
  if (isOperatorRequired(error) || isReauthenticationRequired(error)) {
    return (
      <ErrorNote live="alert" requestId={requestId}>
        {isOperatorRequired(error) ? OPERATOR_REQUIRED_TEXT : REAUTHENTICATION_TEXT}
      </ErrorNote>
    );
  }
  return (
    <ErrorNote live="alert" requestId={requestId} serverWords={message}>
      {RESEND_FAILED_TEXT}
    </ErrorNote>
  );
}

/**
 * Change password: Current password, New password (B5's hint only, no
 * strength meter, no confirm field), Change password and Cancel. A hidden
 * `autocomplete="username"` input carries the account's address for a
 * password manager, outside the tab order and the accessibility tree (N1).
 */
function PasswordChangeForm({
  email,
  onCancel,
  onDone,
  onPending,
}: {
  email: string | null;
  onCancel: () => void;
  onDone: () => void;
  onPending: (pending: boolean) => void;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [shownCurrent, setShownCurrent] = useState(false);
  const [shownNext, setShownNext] = useState(false);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const currentRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLInputElement>(null);
  const ids = useFieldIds();
  const keys = usePressKeys();

  const change = useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string; key: string }) =>
      taskaApi.changeAccountPassword(input.currentPassword, input.newPassword, input.key),
    // Both passwords are in `variables`: the form closes on the 204, and the
    // mutation goes from the cache with it (release-reviewer 5).
    gcTime: 0,
    onSuccess: () => {
      keys.answered();
      setCurrent("");
      setNext("");
      onDone();
    },
    onError: (error) => keys.answered(error),
  });
  const pending = change.isPending;
  useEffect(() => {
    onPending(pending);
    return () => onPending(false);
  }, [pending, onPending]);

  useEffect(() => {
    currentRef.current?.focus();
  }, []);

  const cancel = () => {
    if (pending) return;
    onCancel();
  };

  const submit = () => {
    if (pending) return;
    const empty = new Set<string>();
    if (current === "") empty.add("currentPassword");
    if (next === "") empty.add("newPassword");
    if (empty.size > 0) {
      setMissing(empty);
      (empty.has("currentPassword") ? currentRef : nextRef).current?.focus();
      return;
    }
    change.mutate({ currentPassword: current, newPassword: next, key: keys.take({ currentPassword: current, newPassword: next }) });
  };

  const refusal = reportable(change.error);
  const marked = refusal === null ? new Set<string>() : violatedFields(refusal, PASSWORD_FIELDS);
  return (
    <form
      className="form-stack settings-account-form"
      noValidate
      onKeyDown={formKeys(pending, cancel)}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {email !== null ? <input autoComplete="username" hidden readOnly type="email" value={email} /> : null}
      <PasswordField
        after={
          <>
            {missing.has("currentPassword") ? (
              <p className="auth-field-hint" id={ids.reason("currentPassword")}>
                Enter your current password.
              </p>
            ) : null}
            <ForgotCurrentPassword email={email} />
          </>
        }
        autoComplete="current-password"
        describedBy={describedBy(
          missing.has("currentPassword") && ids.reason("currentPassword"),
          marked.has("currentPassword") && ids.line("currentPassword"),
        )}
        id={ids.field("currentPassword")}
        inputRef={currentRef}
        invalid={missing.has("currentPassword") || marked.has("currentPassword")}
        label="Current password"
        onChange={(value) => {
          setCurrent(value);
          setMissing((value_) => without(value_, "currentPassword"));
          keys.drop();
        }}
        onToggle={() => setShownCurrent((value) => !value)}
        readOnly={pending}
        shown={shownCurrent}
        value={current}
      />
      <PasswordField
        after={
          <p className="auth-field-hint" id={ids.reason("newPassword")}>
            {missing.has("newPassword") ? "Enter a new password." : NEW_PASSWORD_HINT}
          </p>
        }
        autoComplete="new-password"
        describedBy={describedBy(ids.reason("newPassword"), marked.has("newPassword") && ids.line("newPassword"))}
        id={ids.field("newPassword")}
        inputRef={nextRef}
        invalid={missing.has("newPassword") || marked.has("newPassword")}
        label="New password"
        onChange={(value) => {
          setNext(value);
          setMissing((value_) => without(value_, "newPassword"));
          keys.drop();
        }}
        onToggle={() => setShownNext((value) => !value)}
        readOnly={pending}
        shown={shownNext}
        value={next}
      />
      <div className="settings-account-actions">
        <button aria-disabled={pending || undefined} className="primary-button compact-button" type="submit">
          Change password
        </button>
        <button aria-disabled={pending || undefined} className="secondary-button compact-button" onClick={cancel} type="button">
          Cancel
        </button>
      </div>
      {refusal !== null ? (
        <CredentialRefusal
          error={refusal}
          failed="Your password was not changed."
          fields={PASSWORD_FIELDS}
          key={change.submittedAt}
          lineId={ids.line}
          lost="The server could not be reached, so your password may or may not have changed. Press Change password again to make sure."
        />
      ) : null}
    </form>
  );
}

/** A countdown started now, from an answer's or a refusal's wait — only ever from a handler, never in render. */
function countdownFrom(seconds: number | null): { now: number; until: number } {
  const now = Date.now();
  return { now, until: seconds !== null && seconds > 0 ? now + seconds * 1000 : 0 };
}

const without = (set: ReadonlySet<string>, name: string): ReadonlySet<string> => {
  if (!set.has(name)) return set;
  const next = new Set(set);
  next.delete(name);
  return next;
};
