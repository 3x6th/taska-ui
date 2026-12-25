import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { taskaApi } from "../../api/client";
import { billingBuyerBody, hasBillingControlCharacters, validBillingBuyer, type BillingBuyer, type BillingProfile } from "../../api/billingProfile";
import { apiErrorFacts, isWorkspaceClosed, refusalCode } from "../../api/errors";
import { ErrorNote } from "../../components/ErrorNote";
import { companyTenantKey } from "./companyGeneral";
import { useAccountQueryClient } from "../../lib/companyAddress";
import { confirmBillingAccess, denyBillingAccess } from "./billingAccess";

/** This group's name in the Billing access latch. */
const BILLING_PROFILE_READ = "profile";
const empty = (): BillingBuyer => ({ kind: "BUSINESS", name: "", email: "", address: { country: "", postalCode: "", city: "", line1: "" } });
type Intent = { buyer: BillingBuyer; version: string; key: string };
type Failure = { text: string; error: unknown; kind: "read" | "write" | "unknown" | "conflict" | "denied" };

/** Private memory only. The parent keys this boundary by company, owner version, reader and session. */
export function CompanyBillingProfile({ companyId }: { companyId: string }) {
  const queryClient = useQueryClient();
  const accountClient = useAccountQueryClient();
  const confirmed = useRef<BillingProfile | null>(null);
  const latestVerified = useRef<BillingProfile | null>(null);
  const id = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const errorNote = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLSelectElement>(null);
  const alive = useRef(true);
  const serial = useRef(0);
  const busy = useRef(false);
  const intent = useRef<Intent | null>(null);
  const [opened, setOpened] = useState(false);
  const [profile, setProfile] = useState<BillingProfile | null>(null);
  const [draft, setDraft] = useState<BillingBuyer>(empty);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [reading, setReading] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [status, setStatus] = useState("");
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; intent.current = null; confirmed.current = null; latestVerified.current = null; };
  }, []);
  useEffect(() => { if (editing) first.current?.focus(); }, [editing]);
  useEffect(() => { if (failure) errorNote.current?.focus(); }, [failure]);
  const read = async () => {
    if (busy.current) return;
    busy.current = true;
    setReading(true);
    setStatus("");
    setPending(true);
    const request = ++serial.current;
    try {
      const answer = await taskaApi.getBillingProfile(companyId);
      if (!alive.current || request !== serial.current) return;
      const newer = verifyCurrent(answer);
      setProfile(answer);
      setDraft(answer.buyer ? billingBuyerBody(answer.buyer) : empty());
      setEditing(false);
      setTouched(new Set());
      setFailure(null);
      intent.current = null;
      setStatus(newer ? "These billing details were changed again after your save. The current details are shown." : confirmed.current ? "Billing details saved for future invoices." : "");
      title.current?.focus();
    } catch (error) {
      if (!alive.current || request !== serial.current || isWorkspaceClosed(error)) return;
      setProfile(null);
      setDraft(empty());
      setEditing(false);
      handleFailure(error, true);
    } finally {
      if (alive.current && request === serial.current) { busy.current = false; setPending(false); }
    }
  };
  function handleFailure(error: unknown, reading: boolean) {
    const code = refusalCode(error);
    const http = apiErrorFacts(error).status;
    if (code === "OWNER_REQUIRED") denyBillingAccess(accountClient ?? queryClient, companyId, BILLING_PROFILE_READ, apiErrorFacts(error).requestId);
    if (http === 401 || http === 403 || http === 404) {
      setProfile(null); setDraft(empty()); setEditing(false); intent.current = null; confirmed.current = null; latestVerified.current = null;
      setFailure({ error, kind: "denied", text: "Billing details are no longer available to this session. Reopen Billing to check your access." });
      void queryClient.invalidateQueries({ queryKey: companyTenantKey(companyId) });
    } else if (reading) {
      setFailure({ error, kind: "read", text: confirmed.current ? "The saved billing details could not be verified. Reload the current details to try again." : "Billing details could not be loaded." });
    } else if (code === "VERSION_CONFLICT" || http === 412 || code === "IDEMPOTENCY_CONFLICT" || http === 428) {
      intent.current = null;
      setFailure({ error, kind: "conflict", text: "Billing details changed. Reload the current details before editing again. Reloading discards this draft." });
    } else if (http === null || http === undefined || http >= 500 || http === 408 || http === 429) {
      setFailure({ error, kind: "unknown", text: "The save could not be confirmed. Retry this save to check its result. Your original details will be sent again. Reloading current details discards this draft." });
    } else {
      if (intent.current && failure?.kind === "unknown") {
        setFailure({ error, kind: "unknown", text: "The original save is still unconfirmed. Retry it or reload the current details before editing again." });
        return;
      }
      intent.current = null;
      setFailure({ error, kind: "write", text: code === "CAPABILITY_DISABLED" ? "These details have no available billing market. Check the country and buyer type before trying again." : code === "OWNERSHIP_TRANSFER_PENDING" ? "The company's owner is changing. Reopen Billing after the transfer finishes." : "Billing details were not saved. Check the fields and try again." });
    }
  }
  function verifyCurrent(current: BillingProfile): boolean {
    confirmBillingAccess(accountClient ?? queryClient, companyId, BILLING_PROFILE_READ);
    const saved = confirmed.current;
    const previous = latestVerified.current;
    const floor = previous && (!saved || BigInt(previous.version) > BigInt(saved.version)) ? previous : saved;
    if (floor && (BigInt(current.version) < BigInt(floor.version) || (current.version === floor.version && JSON.stringify(current.buyer) !== JSON.stringify(floor.buyer)))) {
      throw new Error("The current billing details could not be verified.");
    }
    latestVerified.current = current;
    return saved !== null && BigInt(current.version) > BigInt(saved.version);
  }
  const save = async () => {
    if (busy.current || !profile || failure?.kind === "conflict" || failure?.kind === "denied") return;
    if (!intent.current && !validBillingBuyer(draft)) return;
    const command = intent.current ?? { buyer: billingBuyerBody(draft), version: profile.version, key: crypto.randomUUID() };
    intent.current = command;
    setReading(false);
    busy.current = true;
    setPending(true);
    setFailure(null);
    const request = ++serial.current;
    try {
      const saved = await taskaApi.putBillingProfile(companyId, command.buyer, command.version, command.key);
      if (!alive.current || request !== serial.current) return;
      confirmed.current = saved;
      intent.current = null;
      setEditing(false);
      setProfile(null);
      setDraft(empty());
      try {
        const current = await taskaApi.getBillingProfile(companyId);
        if (!alive.current || request !== serial.current) return;
        const newer = verifyCurrent(current);
        setProfile(current);
        setDraft(current.buyer ? billingBuyerBody(current.buyer) : empty());
        setStatus(newer ? "These billing details were changed again after your save. The current details are shown." : "Billing details saved for future invoices.");
      } catch (error) {
        if (!alive.current || request !== serial.current || isWorkspaceClosed(error)) return;
        handleFailure(error, true);
      }
      title.current?.focus();
    } catch (error) {
      if (!alive.current || request !== serial.current || isWorkspaceClosed(error)) return;
      handleFailure(error, false);
    } finally {
      if (alive.current && request === serial.current) { busy.current = false; setPending(false); }
    }
  };
  const locked = pending || failure?.kind === "unknown" || failure?.kind === "conflict";
  const field = (label: string, value: string, maxLength: number, change: (value: string) => void, optional = false, type = "text") => {
    const reason = !optional && !value.trim() ? `Enter ${label.toLowerCase()}.` : hasBillingControlCharacters(value) ? "Remove control characters." : value.length > maxLength ? `Use no more than ${maxLength} characters.` : type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? "Enter an email address, for example billing@example.com." : optional && value !== "" && !value.trim() ? "Enter a value or leave this field empty." : null;
    const error = touched.has(label) ? reason : null;
    const fieldId = `${id}-${label.replaceAll(" ", "-")}`;
    return <label className="billing-profile-field"><span id={`${fieldId}-label`}>{label}{optional ? " (optional)" : ""}</span><input aria-labelledby={`${fieldId}-label`} aria-describedby={error ? `${fieldId}-error` : undefined} aria-invalid={error ? true : undefined} autoComplete="off" className="settings-name-input" maxLength={maxLength} onBlur={() => setTouched((current) => new Set(current).add(label))} onChange={(event) => change(event.target.value)} readOnly={locked} required={!optional} type={type} value={value} />{error ? <span className="billing-profile-hint" id={`${fieldId}-error`}>{error}</span> : null}</label>;
  };
  const address = (key: keyof BillingBuyer["address"], value: string) => setDraft((current) => ({ ...current, address: { ...current.address, [key]: value } }));
  return (
    <section aria-labelledby={`${id}-title`} className="company-group company-billing-group billing-profile">
      <h2 className="company-group-title" id={`${id}-title`} ref={title} tabIndex={-1}>Billing details</h2>
      <p className="company-billing-empty">Used for future invoices. Issued invoices and their documents stay unchanged.</p>
      {!opened ? <button className="secondary-button compact-button" onClick={() => { setOpened(true); void read(); }} type="button">View billing details</button> : <>
        {pending && !profile && !failure ? <p className="company-billing-empty" role="status">Loading billing details…</p> : null}
        {profile ? <>
          {profile.policyUnavailable ? <p className="company-billing-empty" role="status">Your billing details are available, but current market rules could not be loaded. Availability will be checked when saving or issuing an invoice.</p> : profile.buyer && profile.configuredOptions.length === 0 ? <p className="company-billing-empty">No billing market is currently available for these details.</p> : null}
          {editing ? <form aria-label="Billing details" autoComplete="off" className="billing-profile-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <label className="billing-profile-field"><span>Buyer type</span><select className="settings-name-input" disabled={locked} onChange={(event) => setDraft({ ...draft, kind: event.target.value as BillingBuyer["kind"] })} ref={first} value={draft.kind}><option value="BUSINESS">Business</option><option value="CONSUMER">Individual</option></select></label>
            {field("Name", draft.name, 200, (name) => setDraft({ ...draft, name }))}
            {field("Billing email", draft.email, 254, (email) => setDraft({ ...draft, email }), false, "email")}
            {field("Tax ID", draft.taxId ?? "", 80, (taxId) => setDraft(({ taxId: _old, ...current }) => taxId === "" ? current : { ...current, taxId }), true)}
            <label className="billing-profile-field"><span id={`${id}-country-label`}>Country code</span><input aria-labelledby={`${id}-country-label`} aria-invalid={touched.has("country") && !/^[A-Z]{2}$/.test(draft.address.country) ? true : undefined} onBlur={() => setTouched((current) => new Set(current).add("country"))} autoComplete="off" aria-describedby={`${id}-country`} className="settings-name-input" maxLength={2} onChange={(event) => address("country", event.target.value.toUpperCase())} pattern="[A-Z]{2}" readOnly={locked} required value={draft.address.country} /><span className="billing-profile-hint" id={`${id}-country`}>Two letters, for example ES.</span></label>
            {field("Postal code", draft.address.postalCode, 32, (value) => address("postalCode", value))}
            {field("City", draft.address.city, 120, (value) => address("city", value))}
            {field("Address line 1", draft.address.line1, 200, (value) => address("line1", value))}
            {field("Address line 2", draft.address.line2 ?? "", 200, (line2) => setDraft((current) => { const { line2: _old, ...rest } = current.address; return { ...current, address: line2 === "" ? rest : { ...rest, line2 } }; }), true)}
            {!validBillingBuyer(draft) ? <p className="billing-profile-hint">Complete the required fields. Use a valid email address and avoid blank values or control characters.</p> : null}
            <div className="settings-name-actions"><button aria-disabled={pending || !validBillingBuyer(draft) || failure?.kind === "conflict" || undefined} className={`primary-button compact-button${!pending && (!validBillingBuyer(draft) || failure?.kind === "conflict") ? " is-unavailable" : ""}`} type="submit">{failure?.kind === "unknown" ? "Retry this save" : "Save billing details"}</button><button aria-disabled={locked || undefined} className={`secondary-button compact-button${locked && !pending ? " is-unavailable" : ""}`} onClick={() => { if (locked) return; setEditing(false); setFailure(null); setDraft(profile.buyer ? billingBuyerBody(profile.buyer) : empty()); title.current?.focus(); }} type="button">Cancel</button></div>
          </form> : <>
            {profile.buyer ? <dl className="settings-details billing-profile-facts"><div><dt>Buyer</dt><dd>{profile.buyer.name}</dd></div><div><dt>Type</dt><dd>{profile.buyer.kind === "BUSINESS" ? "Business" : "Individual"}</dd></div><div><dt>Billing email</dt><dd>{profile.buyer.email}</dd></div>{profile.buyer.taxId ? <div><dt>Tax ID</dt><dd>{profile.buyer.taxId}</dd></div> : null}<div><dt>Address</dt><dd>{[profile.buyer.address.line1, profile.buyer.address.line2, profile.buyer.address.postalCode, profile.buyer.address.city, profile.buyer.address.country].filter(Boolean).join(", ")}</dd></div></dl> : <p className="company-billing-empty">No billing details saved yet.</p>}
            <button className="secondary-button compact-button" onClick={() => { confirmed.current = null; setEditing(true); setTouched(new Set()); setStatus(""); }} type="button">{profile.buyer ? "Edit billing details" : "Add billing details"}</button>
          </>}
        </> : null}
        {failure ? <div className="company-plan-failure" ref={errorNote} tabIndex={-1}><ErrorNote live="alert" requestId={apiErrorFacts(failure.error).requestId}>{failure.text}</ErrorNote>{failure.kind === "read" || failure.kind === "conflict" || failure.kind === "unknown" ? <button aria-disabled={pending || undefined} className="secondary-button compact-button" onClick={() => void read()} type="button">{failure.kind === "conflict" || failure.kind === "unknown" ? "Reload current details" : "Try loading again"}</button> : null}</div> : null}
      </>}
      <p className="company-billing-empty" role="status">{pending && profile ? (reading ? "Loading billing details…" : "Saving billing details…") : status}</p>
    </section>
  );
}
