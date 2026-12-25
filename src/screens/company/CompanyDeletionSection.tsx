import { useDeletionRevision } from "../../hooks/useDeletionRevision";
import { RestartCompanyDeletion } from "../CompanyDeletionScreen";
import { normalizeCode } from "../../lib/codeText";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { taskaApi } from "../../api/client";
import { apiErrorFacts, isWorkspaceClosed, refusalCode } from "../../api/errors";
import { isUnknownAnswer } from "../../api/accountDeletion";
import { MalformedAnswerError } from "../../api/accountCredentials";
import type { DeletionChannelName } from "../../api/accountDeletion";
import { TenantDeletionContextChangedError, deletionCapabilityExpiry, mayDeleteTenant, type TenantDeletionChallenge } from "../../api/tenantDeletion";
import { newIdempotencyKey } from "../../api/tenantCreation";
import { ErrorNote } from "../../components/ErrorNote";
import { useAccountQueryClient, useCompanyAddress } from "../../lib/companyAddress";
import { COMPANIES_ROUTE, TENANTS_QUERY_KEY } from "../../lib/companies";
import type { Tenant } from "../../api/tenants";
import { ME_QUERY_KEY } from "../../lib/ownAvatarLink";
import { companyDeletionRoute, forgetDeletion, readDeletion, rememberAcceptedDeletion, rememberDeletion, withDeletionLock, type TenantDeletionRecord } from "../../lib/tenantDeletion";
import { companyTenantOptions } from "./companyGeneral";
import { companyDurationsOptions } from "./companyBilling";

const COMPANY_DELETION_CONSEQUENCES = [
  "Everyone loses access to this company immediately. Its projects, issues, attachments, integrations and invitations are permanently removed. There is no trash, restore or cancellation.",
  "Your global account and your other companies stay available.",
  "Active data is cleared within 30 days. Backups expire within 35 days of capture; this does not mean every copy disappears immediately.",
  "Required financial records are kept in a separate archive. Scoped legal holds may retain specific records until the hold ends. Request financial documents through a verified operator case.",
] as const;

export function CompanyDeletionSection() {
  const address = useCompanyAddress();
  return address?.companyId ? <div className="settings-plane"><CompanyDeletion companyId={address.companyId} key={address.companyId} /></div> : null;
}

function CompanyDeletion({ companyId }: { companyId: string }) {
  const deletionRevision = useDeletionRevision();
  const address = useCompanyAddress();
  const accountClient = useAccountQueryClient();
  const [formContext] = useState(() => taskaApi.accountContextVersion());
  const me = useQuery({ queryKey: ME_QUERY_KEY, queryFn: () => taskaApi.getCurrentUser() });
  const tenant = useQuery(companyTenantOptions(companyId));
  const caps = useQuery(companyDurationsOptions(companyId));
  const { refetch: refetchCapabilities } = caps;
  const [name, setName] = useState("");
  const [ack, setAck] = useState(false);
  const [channel, setChannel] = useState<DeletionChannelName>("EMAIL");
  const [challenge, setChallenge] = useState<TenantDeletionChallenge | null>(null);
  const [frozen, setFrozen] = useState<{ name: string; version: string } | null>(null);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [sessionChanged, setSessionChanged] = useState(false);
  const reloadRef = useRef<HTMLButtonElement>(null);
  const [note, setNote] = useState<{ text: string; error?: unknown; checkCompanies?: boolean } | null>(null);
  const [intent, setIntent] = useState<TenantDeletionRecord | null>(null);
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const challengePress = useRef<{ channel: DeletionChannelName; key: string } | null>(null);
  const mounted = useRef(true);
  const sending = useRef(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const focusAfterCommit = useRef<"cancel" | "name" | null>(null);
  useLayoutEffect(() => {
    const target = focusAfterCommit.current;
    if (target === null) return;
    focusAfterCommit.current = null;
    if (target === "cancel") cancelRef.current?.focus();
    else nameRef.current?.focus();
  }, [challenge, deletionRevision]);
  const ids = useId();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!caps.data || caps.isError) return;
    const remaining = deletionCapabilityExpiry(caps.data, caps.dataUpdatedAt) - Date.now();
    const timer = window.setTimeout(() => { setNow(Date.now()); void refetchCapabilities(); }, Math.max(5000, remaining + 1));
    return () => clearTimeout(timer);
  }, [caps.data, caps.dataUpdatedAt, caps.isError, refetchCapabilities]);

  const userId = me.data?.id;
  const current = tenant.data;
  const allowed = !!userId && !tenant.isError && !caps.isError && !!current && !!caps.data && mayDeleteTenant(current, caps.data, userId, now, caps.dataUpdatedAt);
  const saved = userId ? readDeletion(localStorage, userId, companyId) : null;
  const invalidated = !!intent && (!saved || saved.key !== intent.key || saved.operationId !== null);
  useLayoutEffect(() => { if (sessionChanged || invalidated) reloadRef.current?.focus(); }, [sessionChanged, invalidated]);
  const canConfirm = !invalidated && (allowed || !!intent) && name === (frozen?.name ?? current?.name) && ack;

  function lockChangedSession() {
    setSessionChanged(true);
    setChallenge(null); setFrozen(null); setCode(""); setName(""); setAck(false);
    setIntent(null); setUnknownCode(null); setNote(null);
    challengePress.current = null;
  }

  function reset() {
    if (pending || intent) return;
    focusAfterCommit.current = "name";
    setChallenge(null); setFrozen(null); setCode(""); setAck(false); setName(""); setNote(null);
    challengePress.current = null;
  }

  async function fresh() {
    taskaApi.assertTenantDeletionContext();
    const [company, authority] = await Promise.all([tenant.refetch(), caps.refetch()]);
    if (taskaApi.accountContextVersion() !== formContext || taskaApi.currentAccountId() !== userId) throw new TenantDeletionContextChangedError(false);
    if (company.isError) throw company.error;
    if (authority.isError) throw authority.error;
    if (!company.data || !authority.data || !userId ||
      taskaApi.currentAccountId() !== userId || !mayDeleteTenant(company.data, authority.data, userId, Date.now(), authority.dataUpdatedAt)) {
      throw new Error("authority");
    }
    return company.data;
  }

  async function sendCode() {
    if (sending.current || !canConfirm || !current || saved || taskaApi.currentWorkspace()?.administrative) return;
    sending.current = true; setPending(true); setNote(null);
    try {
      const company = await fresh();
      if (company.name !== name || company.version !== current.version) {
        setNote({ text: "The company changed. Review its current name and confirm again." }); return;
      }
      const press = challengePress.current?.channel === channel ? challengePress.current : { channel, key: newIdempotencyKey() };
      challengePress.current = press;
      const answer = await taskaApi.createTenantDeletionChallenge(companyId, channel, press.key);
      if (!mounted.current) return;
      focusAfterCommit.current = "cancel";
      setChallenge(answer); setFrozen({ name: company.name, version: company.version! }); setCode("");
      challengePress.current = null;
    } catch (error) {
      if (error instanceof TenantDeletionContextChangedError) {
        if (mounted.current) lockChangedSession();
        return;
      }
      if (!isUnknownAnswer(error)) challengePress.current = null;
      if (mounted.current) setNote({ text: apiErrorFacts(error).status === 429
        ? "Too many code requests. Wait before requesting another code."
        : ["INVALID_STATE", "POLICY_NOT_CONFIGURED", "TELEGRAM_DELIVERY_UNAVAILABLE", "EMAIL_DELIVERY_UNAVAILABLE"].includes(refusalCode(error) ?? "")
          ? "This channel can’t deliver a deletion code right now. Choose another channel or try again later."
          : "A deletion code couldn’t be confirmed. Check your chosen channel and try again.", error });
    } finally { sending.current = false; if (mounted.current) setPending(false); }
  }

  async function deleteCompany() {
    if (sending.current || !canConfirm || !challenge || !frozen || !userId || taskaApi.currentWorkspace()?.administrative) return;
    if (!/^[0-9]{8}$/.test(code)) { setNote({ text: "Enter the eight-digit code." }); codeRef.current?.focus(); return; }
    if (intent && unknownCode !== code) { setNote({ text: "The previous request’s outcome is unknown. Retry with the same code, or check its saved status." }); return; }
    sending.current = true; setPending(true); setNote(null);
    let press: TenantDeletionRecord | null = intent;
    let sent = false;
    const workspace = taskaApi.currentWorkspace();
    const isCurrent = () => mounted.current && taskaApi.currentAccountId() === userId && taskaApi.currentWorkspace()?.tenantSessionId === workspace?.tenantSessionId;

    try {
      await withDeletionLock(userId, companyId, async () => {
        if (!isCurrent()) return;
        const existing = readDeletion(localStorage, userId, companyId);
        if (intent && (!existing || existing.key !== intent.key || existing.operationId !== null)) {
          lockChangedSession(); return;
        }
        if (!intent && existing) {
          if (isCurrent()) address?.go(companyDeletionRoute(companyId), { replace: true });
          return;
        }
        // A retry after an unknown response repeats the frozen request. Its
        // acceptance may already have removed the right to read the company.
        if (!intent) {
          const company = await fresh();
          if (!isCurrent()) return;
          if (company.name !== frozen.name || company.version !== frozen.version || name !== frozen.name) {
            setChallenge(null); setFrozen(null); setCode(""); setAck(false);
            setNote({ text: "The company changed. Review its current name and confirm again." }); return;
          }
        }
        press = intent ?? { v: 1, userId, tenantId: companyId, version: frozen.version, challengeId: challenge.challengeId, key: newIdempotencyKey(), operationId: null };
        rememberDeletion(localStorage, press);
        setIntent(press);
        sent = true;
        const op = await taskaApi.deleteTenant(companyId, { challengeId: press.challengeId, code, confirmed: true, confirmedName: frozen.name }, press.version, press.key, { afterUnknown: intent !== null });
        rememberAcceptedDeletion(localStorage, { ...press, operationId: op.id });
        if (taskaApi.currentAccountId() === userId) {
          accountClient?.setQueryData<Tenant[]>(TENANTS_QUERY_KEY, rows => rows?.filter(row => row.id !== companyId));
          void accountClient?.invalidateQueries({ queryKey: TENANTS_QUERY_KEY });
        }
        // The API releases precisely the accepted source session. A late A
        // response must never move a tab which has already entered B.
        const active = taskaApi.currentWorkspace();
        if (mounted.current && taskaApi.currentAccountId() === userId && (active === null || active.tenantSessionId === workspace?.tenantSessionId)) {
          address?.go(companyDeletionRoute(companyId), { replace: true });
        }
      });
    } catch (error) {
      if (error instanceof TenantDeletionContextChangedError) {
        if (!error.requestSent && !intent && press) {
          try { forgetDeletion(localStorage, press); } catch { /* The original request was never sent. */ }
        }
        if (mounted.current) lockChangedSession();
        return;
      }
      const unknown = intent !== null || (sent && (isUnknownAnswer(error) || isWorkspaceClosed(error) || error instanceof MalformedAnswerError));
      if (press && !unknown) {
        try { forgetDeletion(localStorage, press); } catch { /* No command was accepted. */ }
        setIntent(null); setUnknownCode(null);
      }
      if (unknown && press) setUnknownCode(code);
      if (mounted.current) {
        const codeRefused = ["CONFIRMATION_EXPIRED", "RESOURCE_NOT_FOUND"].includes(refusalCode(error) ?? "");
        // Another command got there first, such as an earlier one that landed
        // after a restart. The list says "Being deleted"; this address would
        // only say that deletion is not allowed.
        const conflict = !unknown && refusalCode(error) === "IDEMPOTENCY_CONFLICT";
        setNote({ checkCompanies: conflict, text: unknown ? "The request’s outcome is unknown. Retry the same request; reloading only opens its saved status and never starts another deletion."
          : conflict ? "This company may already be being deleted. Check its status in your companies."
          : codeRefused ? "The code was not accepted. Check it and try again. It may be incorrect, expired or no longer available; if needed, cancel and request a new code."
          : [412, 428].includes(apiErrorFacts(error).status ?? 0) ? "The company changed. Cancel and review it before trying again."
          : "Company deletion was not accepted. Check the code and your current permission, then try again.", error });
      }
    } finally { sending.current = false; if (mounted.current) setPending(false); }
  }

  if (sessionChanged || invalidated) return <div className="deletion-body">
    <ErrorNote live="alert">Your sign-in or company changed, or this deletion request was restarted. Reload this company before requesting or confirming deletion with a new code. Saved requests are kept.</ErrorNote>
    <button className="secondary-button compact-button company-deletion-action" ref={reloadRef}
      onClick={() => window.location.reload()} type="button">Reload company</button>
  </div>;

  if (taskaApi.currentWorkspace()?.administrative === true) {
    return <p className="deletion-lead">Company deletion is unavailable in a platform administration session.</p>;
  }
  if (!intent && (me.isPending || tenant.isPending || caps.isPending)) {
    return <p className="deletion-lead" role="status">Checking company deletion…</p>;
  }
  if (!intent && (me.isError || tenant.isError || caps.isError)) {
    return (
      <div className="deletion-body">
        <ErrorNote requestId={apiErrorFacts(me.error ?? tenant.error ?? caps.error).requestId}>Company deletion couldn’t be checked.</ErrorNote>
        <button className="secondary-button compact-button company-deletion-action" onClick={() => {
          void me.refetch();
          void tenant.refetch();
          void caps.refetch();
        }}>Check again</button>
      </div>
    );
  }
  if (!intent && (!userId || current?.ownerId !== userId)) {
    return <p className="deletion-lead">Only the company’s owner can delete it.</p>;
  }
  function acquireRecovery() {
    if (sending.current) return false;
    sending.current = true; setRecovering(true); setPending(true); return true;
  }
  function releaseRecovery() { sending.current = false; if (mounted.current) { setPending(false); setRecovering(false); } }
  function restarted() {
    setIntent(null); setUnknownCode(null); setChallenge(null); setFrozen(null); setCode(""); setAck(false); setName(""); setNote(null);
    challengePress.current = null;
    focusAfterCommit.current = "name";
  }

  if (saved && !intent) {
    return (
      <div className="deletion-body">
        <p className="deletion-lead">A deletion request is already saved for this company.</p>
        {!saved.operationId ? <RestartCompanyDeletion record={saved} onRestart={restarted} acquireAction={acquireRecovery} releaseAction={releaseRecovery} busy={pending} showCompanyLink={false} /> : null}
        <a className="company-deletion-recovery-link" href={address?.href(companyDeletionRoute(companyId))}>Check deletion status</a>
      </div>
    );
  }
  return (
    <section className="company-deletion deletion-body deletion-step" aria-label="Delete company">
      <div className="deletion-consequences">
        <div className="deletion-lines">
          {COMPANY_DELETION_CONSEQUENCES.map(text => <p key={text}>{text}</p>)}
        </div>
      </div>
      {!allowed && !intent ? (
        <p className="deletion-lead" role="status">
          {caps.isFetching || !caps.data || deletionCapabilityExpiry(caps.data, caps.dataUpdatedAt) <= now
            ? "Current deletion permission is being checked."
            : "Deletion is not allowed by the company’s current permissions. A platform block, payment dispute or pending first payment must be resolved first."}
        </p>
      ) : null}
      <div className="field">
        <label htmlFor={`${ids}-name`}>Company name</label>
        <p id={`${ids}-name-hint`} className="auth-field-hint">Type {current?.name} exactly to confirm.</p>
        <input
          id={`${ids}-name`}
          aria-describedby={`${ids}-name-hint`}
          ref={nameRef}
          value={name}
          onChange={event => setName(event.target.value)}
          disabled={pending || !!challenge}
          autoComplete="off"
        />
      </div>
      <label className="deletion-ack">
        <input type="checkbox" checked={ack} onChange={event => setAck(event.target.checked)} disabled={pending || !!intent} />
        I understand that this permanently deletes the company and cannot be undone.
      </label>
      {!challenge ? (
        <>
          <fieldset className="company-deletion-channels deletion-channels" disabled={pending || !allowed}>
            <legend>Request a code</legend>
            {(["EMAIL", "TELEGRAM"] as const).map(value => (
              <label className="token-access-option" key={value}>
                <input
                  type="radio"
                  name={`${ids}-channel`}
                  checked={channel === value}
                  onChange={() => { setChannel(value); challengePress.current = null; }}
                  aria-describedby={`${ids}-channel-hint`}
                />
                {value === "EMAIL" ? "Verified email" : "Linked Telegram"}
              </label>
            ))}
          </fieldset>
          <p className="auth-field-hint" id={`${ids}-channel-hint`}>
            The server checks whether your chosen channel is verified and available.
            No recipient address can be entered here.
          </p>
          <button
            className="secondary-button compact-button company-deletion-action"
            disabled={!canConfirm}
            aria-disabled={pending || undefined}
            onClick={() => void sendCode()}
          >
            {pending ? "Sending code…" : "Send code"}
          </button>
        </>
      ) : (
        <>
          <p className="deletion-lead" id={`${ids}-code-hint`}>
            {challenge.delivery === "TELEGRAM"
              ? "A deletion code was sent to your linked Telegram account."
              : `A deletion code was sent to ${challenge.maskedDestination}.`}
            {` It expires at ${new Date(challenge.expiresAt).toLocaleTimeString()}.`}
          </p>
          <div className="field">
            <label htmlFor={`${ids}-code`}>Code</label>
            <input
              id={`${ids}-code`}
              className="settings-account-code"
              ref={codeRef}
              value={code}
              onChange={event => setCode(normalizeCode(event.target.value))}
              inputMode="numeric"
              autoComplete="one-time-code"
              disabled={pending}
              aria-describedby={`${ids}-code-hint${note ? ` ${ids}-error` : ""}`}
            />
          </div>
          <div className="settings-account-actions">
            <button
              className="secondary-button compact-button company-deletion-action"
              ref={cancelRef}
              onClick={reset}
              disabled={!!intent}
              aria-disabled={pending || undefined}
            >Cancel</button>
            <button
              className="secondary-button compact-button company-deletion-action member-confirm-accept deletion-submit"
              onClick={() => void deleteCompany()}
              disabled={!canConfirm}
              aria-disabled={pending || undefined}
            >
              {pending && !recovering ? "Deleting company…" : intent ? "Retry same request" : "Delete company"}
            </button>
          </div>
        </>
      )}
      {intent && !intent.operationId ? <RestartCompanyDeletion record={intent} onRestart={restarted} acquireAction={acquireRecovery} releaseAction={releaseRecovery} busy={pending} showCompanyLink={false} /> : null}
      {note ? (
        <ErrorNote id={`${ids}-error`} live="alert" requestId={apiErrorFacts(note.error).requestId}>
          {note.text}
        </ErrorNote>
      ) : null}
      {note?.checkCompanies ? (
        <a className="company-deletion-recovery-link" href={address?.href(COMPANIES_ROUTE)}>Open your companies</a>
      ) : null}
    </section>
  );
}
