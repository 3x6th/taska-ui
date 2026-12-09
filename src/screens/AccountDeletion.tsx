import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Link } from "react-router-dom";
import { MalformedAnswerError } from "../api/accountCredentials";
import {
  DeletionUnconfirmedError,
  deletionVerdict,
  isAccountDeleting,
  isPolicyNotConfigured,
  isUnknownAnswer,
  leavesDeletionUnknown,
  type AccountDeletionChallenge,
  type AccountDeletionOperation,
  type DeletionBlockers,
  type DeletionChannelName,
  type DeletionVerdict,
  type OfferedChannel,
  type OwnedTenant,
} from "../api/accountDeletion";
import { taskaApi } from "../api/client";
import { apiErrorFacts, isWorkspaceClosed } from "../api/errors";
import { AddressLink } from "../components/CompanyRouter";
import { ErrorNote } from "../components/ErrorNote";
import { useMutation } from "../hooks/useMutation";
import { usePressKeys } from "../hooks/usePressKeys";
import { accountDeletionLost, accountDeletionOpen, sendAccountDeletion } from "../lib/accountDeletion";
import { COMPANIES_ROUTE, companyRoute } from "../lib/companies";
import {
  ACCOUNT_CHANGED_TEXT,
  ACCOUNT_DELETION_LOST_TEXT,
  ACCOUNT_NOT_DELETED_TEXT,
  CODE_HINT,
  CODE_NOT_RIGHT_TEXT,
  DEAD_CODE_TEXT,
  DELETION_ACKNOWLEDGEMENT,
  DELETION_ACKNOWLEDGEMENT_MISSING,
  DELETION_ALLOWED_STATUS,
  DELETION_BLOCKED_TEXT,
  DELETION_CHECKING_TEXT,
  DELETION_CODE_CHANGED_TEXT,
  DELETION_CODE_LOST_TEXT,
  DELETION_CODE_NOT_SENT_TEXT,
  DELETION_CODE_UNREADABLE_TEXT,
  DELETION_CHANNEL_LEGEND,
  DELETION_CHANNEL_TITLES,
  DELETION_CONSEQUENCES,
  DELETION_DATA_LINES,
  DELETION_DATA_TITLE,
  DELETION_DELETING_TEXT,
  DELETION_NO_CHANNEL_TEXT,
  DELETION_NOT_ACCEPTED_TEXT,
  DELETION_NOT_READY_TEXT,
  DELETION_READ_FAILED_TEXT,
  DELETION_READ_LOST_TEXT,
  DELETION_REFUSED_TEXT,
  LAST_ADMIN_GROUP_TEXT,
  LAST_ADMIN_GROUP_TITLE,
  OWNED_GROUP_TEXT,
  OWNED_GROUP_TITLE,
  TELEGRAM_CODE_HINT,
  UNNAMED_COMPANY,
  answered,
  codeSentText,
  companiesCountText,
  deletionChannelNotReadyText,
  deletionCodeTargetText,
  failedOperationDetail,
  isDeadCode,
  isInvalidState,
  isMembershipChange,
  isWholeCode,
  isTooMany,
  moreCompaniesText,
  normalizeCode,
  ownedResolution,
  tooManyText,
  violationLines,
  type FormField,
} from "./accountText";

/*
 * Deleting the account (TAS-508) — the one body both doors draw: the Settings
 * › Account panel (art-director R1–R16) and the `/delete-account` page (R17,
 * the addendum). Every state, every word and every refusal is this
 * component's; the two doors differ only where R17 says — the heading that is
 * the focus anchor, the action row (a compact left-aligned row in Settings, one
 * full-width action and the ghosts in the card), Cancel (a ghost link to the
 * companies on the page) and `Esc` (nothing on the page).
 *
 * The flow: one read of the prerequisites on arrival (R3, R4) — the
 * companies' names come in it (DESIGN.md §4.55 R7) → already being deleted,
 * not ready, blocked, refused, no channel, or the consequences, the channel
 * and «Send code» (§4.55 R6, R10) → the code step: the code, the
 * acknowledgement and «Delete account» (R8, R9) → `/account-deleted`, which
 * `App` opens when the outcome is held (R11, R12). Nothing is optimistic;
 * nothing is remembered once the body goes.
 */

export type AccountDeletionVariant = "panel" | "page";

const CODE_FIELDS: readonly FormField[] = [{ name: "code", label: "Code" }];
/** Send code has no fields: a violation it names is printed as the server said it. */
const NO_FIELDS: readonly FormField[] = [];
/** The most company rows a group lists (R5); the rest is «and {n} more». */
const GROUP_ROWS = 10;

type Check =
  | { kind: "loading" }
  | { kind: "failed"; error: unknown }
  | { kind: "answered"; verdict: DeletionVerdict };

/** The note at the top of the content area (R10 amended): focused, not live — focus speaks it. */
interface TopNote {
  key: number;
  text: string;
  /** The server's title, or the FAILED operation's detail line. */
  detail: string | null;
  requestId: string | null;
}

type FocusTarget = "anchor" | "anchor-ring" | "code" | "ack" | "dead" | "note" | "send" | "again" | "retry";

export function AccountDeletion({
  variant,
  anchor,
  onCancel,
  onPending,
}: {
  variant: AccountDeletionVariant;
  /** The panel's h2 or the page's h1: where focus goes on arrival and after a re-read that changes the state. */
  anchor: RefObject<HTMLHeadingElement | null>;
  /** The panel's Cancel and `Esc`; the page has a link instead. */
  onCancel?: () => void;
  /** A write is out (Send code, Delete account): the section's other triggers refuse meanwhile (R2). */
  onPending?: (pending: boolean) => void;
}) {
  const page = variant === "page";
  const [check, setCheck] = useState<Check>({ kind: "loading" });
  /** «Check again» / «Try again» is out: the content stays and the button is in flight (R4e, R5). */
  const [rereading, setRereading] = useState<"again" | "retry" | null>(null);
  /** A re-read under the top note: the skeleton in the content area only (R10). */
  const [underNote, setUnderNote] = useState(false);
  const [readKey, setReadKey] = useState(0);
  const [step, setStep] = useState<"check" | "code" | "dead">("check");
  /** The code's challenge, the sentence drawn from it, and the channel it went by (§4.55 R11). */
  const [challenge, setChallenge] = useState<{ value: AccountDeletionChallenge; sentence: string; channel: DeletionChannelName } | null>(
    null,
  );
  /** The channel chosen (§4.55 R10): Email first; kept by Start over and by a re-read that still offers it. */
  const [channel, setChannel] = useState<DeletionChannelName>("EMAIL");
  const [code, setCode] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  /** What the press found missing: no code, a code that is not eight digits (H1b), or no tick. */
  const [missing, setMissing] = useState<"code" | "codeFormat" | "ack" | null>(null);
  const [note, setNote] = useState<TopNote | null>(null);
  /** After a 202, or an outcome this tab cannot confirm: in flight until `App` navigates (R9). */
  const [finishing, setFinishing] = useState(false);
  // On arrival: the panel's h2 with its ring (R3); the page's h1 as every auth page's heading is focused (§7 exception 4).
  const [focus, setFocus] = useState<{ target: FocusTarget; n: number } | null>({ target: page ? "anchor" : "anchor-ring", n: 0 });
  const attempts = useRef(0);
  const codeRef = useRef<HTMLInputElement>(null);
  const ackRef = useRef<HTMLInputElement>(null);
  const deadRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const sendKeys = usePressKeys();
  const deleteKeys = usePressKeys();
  const ids = {
    status: useId(),
    sent: useId(),
    code: useId(),
    codeHint: useId(),
    codeLine: useId(),
    ack: useId(),
    ackReason: useId(),
    owned: useId(),
    lastAdmin: useId(),
  };
  const moveFocus = (target: FocusTarget) => setFocus((last) => ({ target, n: (last?.n ?? 0) + 1 }));

  /** One read; a later one wins. Its answer is set from the promise, never in the frame that asked. */
  const fetchCheck = (mode: "first" | "again" | "retry" | "under-note", before: Check) => {
    const attempt = ++attempts.current;
    taskaApi.getAccountDeletionPrerequisites().then(
      (prerequisites) => {
        if (attempt !== attempts.current) return;
        const verdict = deletionVerdict(prerequisites);
        setCheck({ kind: "answered", verdict });
        setReadKey((value) => value + 1);
        setRereading(null);
        setUnderNote(false);
        // Still blocked after «Check again»: focus stays on it; any other change, the heading with its ring (R5).
        if (mode === "again" && before.kind === "answered" && before.verdict.kind === verdict.kind && verdict.kind !== "allowed") return;
        if (mode === "again" || mode === "retry") moveFocus("anchor-ring");
      },
      (error: unknown) => {
        if (attempt !== attempts.current) return;
        setRereading(null);
        setUnderNote(false);
        // The shell answers a closed context; nothing of it is drawn here.
        if (isWorkspaceClosed(error)) return;
        setCheck({ kind: "failed", error });
        setReadKey((value) => value + 1);
        if (mode === "retry") moveFocus("retry");
        else if (mode === "again") moveFocus("anchor-ring");
      },
    );
  };

  /** A read asked by a press: the content stays, or the skeleton comes under the top note (R4e, R5, R10). */
  const read = (mode: "again" | "retry" | "under-note") => {
    if (mode === "under-note") setUnderNote(true);
    else setRereading(mode);
    fetchCheck(mode, check);
  };

  // On arrival, once per opening (R2, api-contract-guard N2) — once under
  // StrictMode's second mount too, which keeps the first's ref and its answer.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    fetchCheck("first", { kind: "loading" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (focus === null) return;
    const ring = (element: HTMLElement | null) => {
      if (!element) return;
      try {
        element.focus({ focusVisible: true });
      } catch {
        element.focus();
      }
    };
    switch (focus.target) {
      case "anchor":
        anchor.current?.focus();
        break;
      case "anchor-ring":
        ring(anchor.current);
        break;
      case "code":
        codeRef.current?.focus();
        codeRef.current?.scrollIntoView({ block: "nearest" });
        break;
      case "ack":
        ackRef.current?.focus();
        break;
      case "dead":
        deadRef.current?.focus();
        break;
      case "note":
        noteRef.current?.focus();
        noteRef.current?.scrollIntoView({ block: "nearest" });
        break;
      case "send":
        sendRef.current?.focus();
        break;
      case "again":
        againRef.current?.focus();
        break;
      case "retry":
        retryRef.current?.focus();
        break;
    }
  }, [focus, anchor]);

  /** The top note, then a fresh read under it (R10, B3a, B5). */
  const noteAndReread = (next: Omit<TopNote, "key">) => {
    setNote((last) => ({ ...next, key: (last?.key ?? 0) + 1 }));
    setStep("check");
    setChallenge(null);
    setCode("");
    setAcknowledged(false);
    setMissing(null);
    moveFocus("note");
    read("under-note");
  };

  const send = useMutation({
    mutationFn: (input: { channel: DeletionChannelName; key: string }) => taskaApi.createAccountDeletionChallenge(input.channel, input.key),
    gcTime: 0,
    retry: false,
    onSuccess: (answer, input) => {
      sendKeys.answered();
      send.reset();
      // The channel asked for stands in for a `delivery` the answer left out — so a TELEGRAM mask, should one ever come, is never printed (§4.56 S8).
      const delivered = { ...answer, delivery: answer.delivery ?? input.channel };
      setChallenge({ value: answer, sentence: codeSentText(delivered), channel: input.channel });
      setCode("");
      setAcknowledged(false);
      setMissing(null);
      setStep("code");
      moveFocus("code");
    },
    onError: (error, input) => {
      // An answer that leaves it unknown whether a code went (none, 408, a 5xx
      // that did not say it did nothing) keeps the key: Send code again is the
      // same press (build NB1). `usePressKeys`' own rule — TAS-527's — is unchanged.
      if (!isUnknownAnswer(error)) sendKeys.answered(error);
      const { message, requestId } = apiErrorFacts(error);
      if (isMembershipChange(error)) {
        send.reset();
        noteAndReread({ text: DELETION_CODE_CHANGED_TEXT, detail: null, requestId });
        return;
      }
      if (isAccountDeleting(error)) {
        // §4.56 S5: a deletion is already under way — the read under the note says so (R6's first case); the note no reason.
        send.reset();
        noteAndReread({ text: DELETION_CODE_NOT_SENT_TEXT, detail: null, requestId });
        return;
      }
      if (isInvalidState(error)) {
        send.reset();
        noteAndReread({ text: DELETION_CODE_NOT_SENT_TEXT, detail: message, requestId });
        return;
      }
      if (isPolicyNotConfigured(error)) {
        // §4.56 S6: the channel pressed cannot carry a code yet. The note names
        // it; the choice moves to the first other channel offered — a new
        // intent, a new key — and one read decides the rest (R6): nothing
        // ready is «not ready», else the choice again. The refused channel
        // stays while the server offers it; nothing else is remembered.
        send.reset();
        const other = offered.find((item) => item.channel !== input.channel);
        if (other !== undefined) setChannel(other.channel);
        sendKeys.drop();
        noteAndReread({ text: deletionChannelNotReadyText(input.channel), detail: null, requestId });
      }
    },
  });

  const remove = useMutation({
    mutationFn: (input: { challengeId: string; code: string; key: string; afterLost: boolean }) =>
      sendAccountDeletion(taskaApi, input.challengeId, input.code, input.key),
    gcTime: 0,
    retry: false,
    onSuccess: (failed) => {
      deleteKeys.answered();
      if (failed === null) {
        // Held as started: `App` goes to `/account-deleted`, and nothing here moves until it does (R9).
        setFinishing(true);
        return;
      }
      remove.reset();
      noteAndReread({ text: ACCOUNT_NOT_DELETED_TEXT, detail: failedOperationDetail(failed), requestId: null });
    },
    onError: (error) => {
      if (error instanceof DeletionUnconfirmedError) {
        setFinishing(true);
        return;
      }
      // The outcome is still unknown (build NB1, B4): the step stays, drawn by
      // `DeleteRefusal` as «may or may not», and Delete account again is the
      // same press — the same key and body. Anything definite, a new key.
      if (accountDeletionLost()) return;
      deleteKeys.answered(error);
      const { message, requestId } = apiErrorFacts(error);
      if (isDeadCode(error)) {
        // The refusal stays in the mutation: its request id is the dead block's (§4.42).
        setCode("");
        setAcknowledged(false);
        setMissing(null);
        setStep("dead");
        moveFocus("dead");
        return;
      }
      if (isMembershipChange(error)) {
        remove.reset();
        noteAndReread({ text: ACCOUNT_CHANGED_TEXT, detail: null, requestId });
        return;
      }
      if (isInvalidState(error)) {
        remove.reset();
        noteAndReread({ text: DELETION_NOT_ACCEPTED_TEXT, detail: message, requestId });
        return;
      }
      if (isPolicyNotConfigured(error)) {
        // §4.56 S6: nothing was done; the read under the note says whether anything is ready.
        remove.reset();
        noteAndReread({ text: ACCOUNT_NOT_DELETED_TEXT, detail: null, requestId });
        return;
      }
      // A refused code from Enter in Code: the code stays, selected, to retype at once (R10).
      if (violationLines(error, CODE_FIELDS).some((line) => line.field === "code") && document.activeElement === codeRef.current) {
        codeRef.current?.select();
      }
    },
  });

  const pending = send.isPending || remove.isPending || finishing;
  useEffect(() => {
    onPending?.(pending);
  }, [pending, onPending]);
  useEffect(() => () => onPending?.(false), [onPending]);

  const cancel = () => {
    if (pending) return;
    onCancel?.();
  };

  const verdict = check.kind === "answered" ? check.verdict : null;
  const offered: readonly OfferedChannel[] = verdict?.kind === "allowed" ? verdict.channels : [];
  /** The chosen channel among those the read offers — the first when it no longer offers the one chosen. */
  const chosen = offered.find((item) => item.channel === channel) ?? offered[0] ?? null;

  const sendCode = () => {
    if (pending || chosen === null) return;
    setNote(null);
    send.mutate({ channel: chosen.channel, key: sendKeys.take({ channel: chosen.channel }) });
  };

  /** Another channel: a new intent, so a new key (§4.55 R10). Refused while a write is out. */
  const choose = (next: DeletionChannelName) => {
    if (pending || next === channel) return;
    setChannel(next);
    sendKeys.drop();
  };

  const deleteAccount = () => {
    if (pending || challenge === null) return;
    const value = normalizeCode(code);
    if (value === "") {
      setMissing("code");
      moveFocus("code");
      return;
    }
    // Not eight digits: refused here, with no request (§4.55 R3, H1b) — the
    // server's 400 on the form would end a lost press's unknown outcome.
    if (!isWholeCode(value)) {
      setMissing("codeFormat");
      moveFocus("code");
      return;
    }
    if (!acknowledged) {
      setMissing("ack");
      moveFocus("ack");
      return;
    }
    const { challengeId } = challenge.value;
    remove.mutate({ challengeId, code: value, key: deleteKeys.take({ challengeId, code: value }), afterLost: accountDeletionOpen() });
  };

  /** Back to the allowed step with no read, the key new; focus on Send code (R8). */
  const startOver = () => {
    if (pending) return;
    setStep("check");
    setChallenge(null);
    setCode("");
    setAcknowledged(false);
    setMissing(null);
    setNote(null);
    send.reset();
    remove.reset();
    sendKeys.drop();
    deleteKeys.drop();
    moveFocus("send");
  };

  const checkAgain = (mode: "again" | "retry") => {
    if (rereading !== null) return;
    setNote(null);
    read(mode);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) {
      if (event.key === "Enter") event.preventDefault();
      return;
    }
    // `Esc` is Cancel in Settings while nothing is in flight; on the page it is nothing (R13, R17).
    if (event.key !== "Escape" || page) return;
    event.preventDefault();
    cancel();
  };

  /* ---------------------------------------------------------------- parts */

  const loading = check.kind === "loading" || underNote;

  const statusText = loading
    ? DELETION_CHECKING_TEXT
    : check.kind === "failed"
      ? readFailedText(check.error)
      : verdict === null
        ? ""
        : verdictStatus(verdict);

  const back = page ? (
    <BackToCompanies pending={pending} />
  ) : null;

  const cancelButton = page ? null : (
    <button aria-disabled={pending || undefined} className="secondary-button compact-button" onClick={cancel} type="button">
      Cancel
    </button>
  );

  /**
   * One action per state on the page, full width, its refusal 8 under it and
   * the ghost last in the card; a compact row with Cancel in Settings, the
   * refusal 8 under the row (R7, R10, R17).
   */
  const actions = (primary: ReactNode, refusal: ReactNode = null) =>
    page ? (
      <>
        {primary}
        {refusal}
        {back}
      </>
    ) : (
      <>
        <div className="settings-account-actions">
          {primary}
          {cancelButton}
        </div>
        {refusal}
      </>
    );

  const actionClass = page ? "secondary-button auth-retry" : "secondary-button compact-button";

  const topNote =
    note !== null ? (
      <div className="deletion-note" key={note.key} ref={noteRef} tabIndex={-1}>
        <ErrorNote requestId={note.requestId} serverWords={note.detail}>
          {note.text}
        </ErrorNote>
      </div>
    ) : null;

  let content: ReactNode;
  if (loading) {
    content = (
      <>
        <div aria-hidden="true" className="deletion-skeleton">
          <span className="value-skeleton" />
          <span className="value-skeleton" />
          <span className="value-skeleton" />
        </div>
        {page ? back : null}
      </>
    );
  } else if (check.kind === "failed") {
    content = (
      <>
        {/* A state found on arrival: not live — the status says it (R4e). */}
        <ErrorNote
          key={readKey}
          requestId={apiErrorFacts(check.error).requestId}
          serverWords={answered(check.error) && !isTooMany(check.error) ? apiErrorFacts(check.error).message : null}
        >
          {readFailedText(check.error)}
        </ErrorNote>
        {actions(
          <button
            aria-disabled={rereading !== null || undefined}
            className={actionClass}
            onClick={() => checkAgain("retry")}
            ref={retryRef}
            type="button"
          >
            Try again
          </button>,
        )}
      </>
    );
  } else if (verdict === null) {
    content = null;
  } else if (verdict.kind === "deleting" || verdict.kind === "no-channel") {
    // §4.55 R6 (1), R10: nothing to do here — the panel's Cancel, the page's way back.
    content = (
      <>
        <p className="deletion-lead">{verdict.kind === "deleting" ? DELETION_DELETING_TEXT : DELETION_NO_CHANNEL_TEXT}</p>
        {page ? back : <div className="settings-account-actions">{cancelButton}</div>}
      </>
    );
  } else if (verdict.kind === "not-ready") {
    content = (
      <>
        <p className="deletion-lead">{DELETION_NOT_READY_TEXT}</p>
        {page ? back : <div className="settings-account-actions">{cancelButton}</div>}
      </>
    );
  } else if (verdict.kind === "blocked" || verdict.kind === "refused") {
    content = (
      <>
        {verdict.kind === "blocked" ? (
          <>
            <p className="deletion-lead">{DELETION_BLOCKED_TEXT}</p>
            {verdict.owned.count !== "0" ? (
              <BlockerGroup group={verdict.owned} text={OWNED_GROUP_TEXT} textId={ids.owned} title={OWNED_GROUP_TITLE}>
                {(company) => <OwnedRow company={company} key={company.id} />}
              </BlockerGroup>
            ) : null}
            {verdict.lastAdmin.count !== "0" ? (
              <BlockerGroup group={verdict.lastAdmin} text={LAST_ADMIN_GROUP_TEXT} textId={ids.lastAdmin} title={LAST_ADMIN_GROUP_TITLE}>
                {(company) => (
                  <li key={company.id}>
                    <AddressLink
                      aria-describedby={ids.lastAdmin}
                      className="admin-note-link deletion-company-link"
                      path={companyRoute(company.id, "/company/members")}
                      title={companyName(company)}
                    >
                      {companyName(company)}
                    </AddressLink>
                  </li>
                )}
              </BlockerGroup>
            ) : null}
          </>
        ) : (
          <p className="deletion-lead">{DELETION_REFUSED_TEXT}</p>
        )}
        {actions(
          <button
            aria-disabled={rereading !== null || undefined}
            className={actionClass}
            onClick={() => checkAgain("again")}
            ref={againRef}
            type="button"
          >
            Check again
          </button>,
        )}
      </>
    );
  } else {
    const consequences = <Consequences />;
    if (step === "dead") {
      content = (
        <>
          {consequences}
          {/* A state the press led to, which takes focus: not live (R10). */}
          <div className="settings-account-dead" ref={deadRef} tabIndex={-1}>
            <ErrorNote requestId={apiErrorFacts(remove.error).requestId}>{DEAD_CODE_TEXT}</ErrorNote>
          </div>
          {actions(
            <button className={actionClass} onClick={startOver} type="button">
              Start over
            </button>,
          )}
        </>
      );
    } else if (step === "code" && challenge !== null) {
      // Not the client's own pre-send `WorkspaceClosedError`: nothing left, so
      // «may or may not have been deleted» would be false (release-reviewer N1b).
      const refusal =
        remove.error && !(remove.error instanceof DeletionUnconfirmedError) && !isWorkspaceClosed(remove.error) ? remove.error : null;
      const marked = refusal !== null && violationLines(refusal, CODE_FIELDS).some((line) => line.field === "code");
      const deleteButton = (
        <button
          aria-disabled={pending || undefined}
          className={`${actionClass} member-confirm-accept deletion-submit`}
          type="submit"
        >
          Delete account
        </button>
      );
      content = (
        <form
          className="form-stack deletion-step"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            deleteAccount();
          }}
        >
          {consequences}
          <p className="settings-account-sent" id={ids.sent}>
            {challenge.sentence}
          </p>
          <div className="field">
            <label htmlFor={ids.code}>Code</label>
            <input
              aria-describedby={[ids.sent, ids.codeHint, marked ? ids.codeLine : null].filter(Boolean).join(" ")}
              aria-invalid={missing === "code" || missing === "codeFormat" || marked || undefined}
              autoComplete="one-time-code"
              className="settings-account-code"
              id={ids.code}
              inputMode="numeric"
              onChange={(event) => {
                setCode(event.target.value);
                if (missing === "code" || missing === "codeFormat") setMissing(null);
                deleteKeys.drop();
              }}
              readOnly={pending}
              ref={codeRef}
              spellCheck={false}
              type="text"
              value={code}
            />
            <p className="auth-field-hint" id={ids.codeHint}>
              {missing === "code"
                ? "Enter the code."
                : missing === "codeFormat"
                  ? CODE_NOT_RIGHT_TEXT
                  : (challenge.value.delivery ?? challenge.channel) === "TELEGRAM"
                  ? TELEGRAM_CODE_HINT
                  : CODE_HINT}
            </p>
          </div>
          <div className="deletion-ack-field">
            <label className="deletion-ack" htmlFor={ids.ack}>
              <input
                aria-describedby={missing === "ack" ? ids.ackReason : undefined}
                aria-invalid={missing === "ack" || undefined}
                checked={acknowledged}
                id={ids.ack}
                onChange={(event) => {
                  if (pending) return;
                  setAcknowledged(event.target.checked);
                  if (event.target.checked && missing === "ack") setMissing(null);
                }}
                onKeyDown={(event) => {
                  // In flight the box is inert — a click is undone by the controlled value, Space swallowed — not dimmed, and keeps its Tab stop (R9).
                  if (pending && event.key === " ") event.preventDefault();
                }}
                ref={ackRef}
                type="checkbox"
              />
              <span>{DELETION_ACKNOWLEDGEMENT}</span>
            </label>
            {missing === "ack" ? (
              <p className="deletion-ack-reason" id={ids.ackReason}>
                {DELETION_ACKNOWLEDGEMENT_MISSING}
              </p>
            ) : null}
          </div>
          {page ? deleteButton : (
            <div className="settings-account-actions">
              {deleteButton}
              <button aria-disabled={pending || undefined} className="secondary-button compact-button" onClick={startOver} type="button">
                Start over
              </button>
              {cancelButton}
            </div>
          )}
          {refusal !== null ? (
            <DeleteRefusal
              error={refusal}
              key={remove.submittedAt}
              lineId={ids.codeLine}
              unknown={leavesDeletionUnknown(refusal, remove.variables?.afterLost === true)}
            />
          ) : null}
          {page ? (
            <div className="auth-ghosts">
              <button
                aria-disabled={pending || undefined}
                className="auth-ghost"
                onClick={startOver}
                type="button"
              >
                Start over
              </button>
              {back}
            </div>
          ) : null}
        </form>
      );
    } else {
      const refusal = send.error ?? null;
      content = (
        <>
          {consequences}
          {offered.length > 1 && chosen !== null ? (
            <ChannelChoice chosen={chosen.channel} offered={offered} onChoose={choose} pending={pending} />
          ) : chosen !== null ? (
            <p className="deletion-lead">{deletionCodeTargetText(chosen)}</p>
          ) : null}
          {actions(
            <button aria-disabled={pending || undefined} className={actionClass} onClick={sendCode} ref={sendRef} type="button">
              Send code
            </button>,
            refusal !== null && !isWorkspaceClosed(refusal) ? <SendRefusal error={refusal} key={send.submittedAt} /> : null,
          )}
        </>
      );
    }
  }

  return (
    <div className={page ? "deletion-body is-page" : "deletion-body form-stack"} onKeyDown={onKeyDown}>
      {topNote}
      {content}
      {/* Mounted with the body and never re-mounted, so each answer is a change to announce; keyed, so the same line twice is said twice (R2). */}
      <p className="visually-hidden" id={ids.status} role="status">
        <span key={`${readKey}-${loading ? "l" : "a"}`}>{statusText}</span>
      </p>
    </div>
  );
}

/** The read's failure (R4e): 429 — the wait; no status — unreachable; else the generic sentence (+ the server's words). */
function readFailedText(error: unknown): string {
  if (isTooMany(error)) return tooManyText(error);
  if (!answered(error)) return DELETION_READ_LOST_TEXT;
  return DELETION_READ_FAILED_TEXT;
}

/** R6: what deleting does, then what happens to the data — lines 4–6 shared with `/account-deleted`. */
function Consequences() {
  return (
    <div className="deletion-consequences">
      <div className="deletion-lines">
        {DELETION_CONSEQUENCES.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <DeletionDataLines />
    </div>
  );
}

/** «What happens to your data» and its three lines (R6 4–6, the addendum's 5 and 6). */
export function DeletionDataLines({ titled = true }: { titled?: boolean }) {
  return (
    <div className="deletion-lines is-quiet">
      {titled ? <h3 className="deletion-group-title">{DELETION_DATA_TITLE}</h3> : null}
      {DELETION_DATA_LINES.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

/** The read's state as the status region says it (R2; §4.55 R6). */
function verdictStatus(verdict: DeletionVerdict): string {
  switch (verdict.kind) {
    case "deleting":
      return DELETION_DELETING_TEXT;
    case "not-ready":
      return DELETION_NOT_READY_TEXT;
    case "blocked":
      return DELETION_BLOCKED_TEXT;
    case "refused":
      return DELETION_REFUSED_TEXT;
    case "no-channel":
      return DELETION_NO_CHANNEL_TEXT;
    case "allowed":
      return DELETION_ALLOWED_STATUS;
  }
}

/** A company's name as a row draws it: the server's, or «Unnamed company» for `''`. */
const companyName = (company: { name: string }) => (company.name.trim() === "" ? UNNAMED_COMPANY : company.name);

/**
 * One blocked group (R5; §4.55 R7): its title and the server's count, the
 * instruction, the companies the read named — sorted by name, then id, at
 * most ten, each drawn by `children` — and the rest as «and {n} more». A count
 * above zero with nobody named is one row that is not a link: «{n} companies».
 */
function BlockerGroup<Row extends { id: string; name: string }>({
  title,
  text,
  textId,
  group,
  children,
}: {
  title: string;
  text: string;
  textId: string;
  group: DeletionBlockers<Row>;
  children: (company: Row) => ReactNode;
}) {
  const named = [...group.rows].sort(
    (a, b) => companyName(a).localeCompare(companyName(b)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const shown = named.slice(0, GROUP_ROWS);
  const rest = BigInt(group.count) - BigInt(shown.length);
  return (
    <section className="deletion-group">
      <h3 className="deletion-group-title">
        {title} <span className="company-group-count">{group.count}</span>
      </h3>
      <p className="deletion-group-text" id={textId}>
        {text}
      </p>
      <ul className="deletion-companies">
        {shown.length === 0 ? (
          <li className="deletion-more">{companiesCountText(group.count)}</li>
        ) : (
          <>
            {shown.map((company) => children(company))}
            {rest > 0n ? <li className="deletion-more">{moreCompaniesText(rest.toString())}</li> : null}
          </>
        )}
      </ul>
    </section>
  );
}

/**
 * A company the account owns (§4.55 R8): its name, and on a second line the
 * way out its first known resolution names — or, with none known, that it is
 * still being set up when it is `PROVISIONING` (§4.56 S7). With a place to do
 * it the whole row is one link — to Company › General, or to the company's
 * projects where its creation is cancelled; without one it is plain text.
 */
function OwnedRow({ company }: { company: OwnedTenant }) {
  const { text, to } = ownedResolution(company.resolutions, company.lifecycle);
  const name = companyName(company);
  const lines = (
    <>
      <span className="deletion-owned-name" title={name}>
        {name}
      </span>
      {text !== null ? <span className="deletion-owned-guidance">{text}</span> : null}
    </>
  );
  return (
    <li className="deletion-owned">
      {to !== null ? (
        <AddressLink className="deletion-owned-link" path={companyRoute(company.id, to)}>
          {lines}
        </AddressLink>
      ) : (
        lines
      )}
    </li>
  );
}

/**
 * Where the code goes, when the read offers two channels (§4.55 R10): a radio
 * group, Email first with its mask, Telegram with none — the server sends
 * none for it (§4.56 S8), and one that ever came would not be printed. In flight the radios refuse a click and the arrows,
 * keep their Tab stop and are not dimmed (§4.51).
 */
function ChannelChoice({
  offered,
  chosen,
  pending,
  onChoose,
}: {
  offered: readonly OfferedChannel[];
  chosen: DeletionChannelName;
  pending: boolean;
  onChoose: (channel: DeletionChannelName) => void;
}) {
  const base = useId();
  return (
    <fieldset className={`token-access deletion-channels${pending ? " is-busy" : ""}`}>
      <legend>{DELETION_CHANNEL_LEGEND}</legend>
      <div className="token-access-options">
        {offered.map((option) => {
          const described = option.channel === "EMAIL" && option.maskedDestination !== null;
          return (
            <label className="token-access-option" key={option.channel}>
              <input
                aria-describedby={described ? `${base}-${option.channel}-description` : undefined}
                aria-disabled={pending || undefined}
                aria-labelledby={`${base}-${option.channel}-title`}
                checked={chosen === option.channel}
                name={`${base}-channel`}
                onChange={() => onChoose(option.channel)}
                type="radio"
                value={option.channel}
              />
              <span className="token-access-text">
                <span className="token-access-title" id={`${base}-${option.channel}-title`}>
                  {DELETION_CHANNEL_TITLES[option.channel]}
                </span>
                {described ? (
                  <span className="token-access-description deletion-channel-mask" id={`${base}-${option.channel}-description`}>
                    {option.maskedDestination}
                  </span>
                ) : null}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** A refusal note scrolls itself into view as it lands (R10: `block: "nearest"`, its own 8px `scroll-margin-block`). */
function useScrolledIn() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return box;
}

/**
 * Send code's refusal under the action (R7, R7 amended, build NB1): an alert,
 * remounted per press — «may or may not have been sent» for no answer, a 408
 * or a 5xx that did not say it did nothing (`isUnknownAnswer`), with the words
 * and id when it answered; any other refusal it keeps, «The code was not
 * sent.» with them.
 */
function SendRefusal({ error }: { error: unknown }) {
  const ref = useScrolledIn();
  const { message, requestId } = apiErrorFacts(error);
  const lines = violationLines(error, NO_FIELDS);
  let sentence: ReactNode;
  let words: string | null = null;
  if (error instanceof MalformedAnswerError) sentence = DELETION_CODE_UNREADABLE_TEXT;
  // A violation of a field Send code has none of (`channel`): the sentence alone, no words (§4.55 R3).
  else if (lines.length > 0) sentence = DELETION_CODE_NOT_SENT_TEXT;
  else if (isTooMany(error)) sentence = tooManyText(error);
  else if (isUnknownAnswer(error)) {
    // None, 408 or 5xx (build NB1): the code may or may not have gone; with an answer, its words and id.
    sentence = DELETION_CODE_LOST_TEXT;
    words = answered(error) ? message : null;
  } else {
    sentence = DELETION_CODE_NOT_SENT_TEXT;
    words = message;
  }
  return (
    <ErrorNote live="alert" ref={ref} requestId={error instanceof MalformedAnswerError ? null : requestId} serverWords={words}>
      {sentence}
    </ErrorNote>
  );
}

/**
 * Delete account's refusal under the action (R10), an alert remounted per
 * press, for the refusals that keep the code step: a 400's violations (the
 * one on `code` carries the id the field is described by), a 429's wait;
 * «may or may not have been deleted» for an unknown outcome — no answer, a
 * 408 or a 5xx that did not say it did nothing (build NB1), or after an unknown press
 * anything not definite (B4) — with the server's words and id when it
 * answered; and «Your account was not deleted.» with the words and id for the
 * rest on a first press — `IDEMPOTENCY_CONFLICT`, `CONFIRMATION_REQUIRED`, a
 * 403, a 401 after a renewal (note 1).
 */
function DeleteRefusal({ error, unknown, lineId }: { error: unknown; unknown: boolean; lineId: string }) {
  const ref = useScrolledIn();
  const { message, requestId } = apiErrorFacts(error);
  const lines = violationLines(error, CODE_FIELDS);
  if (lines.length > 0) {
    // The id on the first line that names `code` only (TAS-527's N5).
    const first = lines.findIndex((line) => line.field === "code");
    return (
      <ErrorNote live="alert" ref={ref} requestId={requestId}>
        {lines.map((line, index) => (
          <span className="error-note-line" id={index === first ? lineId : undefined} key={index}>
            {/* A field outside the step (`confirmed`, `challengeId`): the sentence, no words (§4.55 R3). */}
            {line.text ?? ACCOUNT_NOT_DELETED_TEXT}
          </span>
        ))}
      </ErrorNote>
    );
  }
  // Unknown (build NB1): no answer, a 408 or 5xx — or, after an earlier
  // unknown press, anything not definite. Never «not deleted».
  const sentence = isTooMany(error) ? tooManyText(error) : unknown ? ACCOUNT_DELETION_LOST_TEXT : ACCOUNT_NOT_DELETED_TEXT;
  const words = answered(error) && !isTooMany(error) ? message : null;
  return (
    <ErrorNote live="alert" ref={ref} requestId={requestId} serverWords={words}>
      {sentence}
    </ErrorNote>
  );
}

/** The page's way out (R17): a ghost link to the companies, refusing navigation while a write is out. */
function BackToCompanies({ pending }: { pending: boolean }) {
  return (
    <Link
      aria-disabled={pending || undefined}
      className="auth-ghost"
      onClick={(event) => {
        if (pending) event.preventDefault();
      }}
      to={COMPANIES_ROUTE}
    >
      Back to companies
    </Link>
  );
}

export type { AccountDeletionOperation };
