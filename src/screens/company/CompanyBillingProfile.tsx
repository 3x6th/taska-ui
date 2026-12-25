import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { taskaApi } from "../../api/client";
import { billingBuyerBody, hasBillingControlCharacters, validBillingBuyer, type BillingBuyer, type BillingProfile } from "../../api/billingProfile";
import { apiErrorFacts, isWorkspaceClosed, refusalCode } from "../../api/errors";
import { ErrorNote } from "../../components/ErrorNote";
import { companyTenantKey } from "./companyGeneral";
import { useAccountQueryClient } from "../../lib/companyAddress";
import { confirmBillingAccess, denyBillingAccess } from "./billingAccess";
import { COUNTRY_CODES, COUNTRY_OPTIONS } from "./countries";
import { countryName } from "./wireText";

/** This group's name in the Billing access latch. */
const BILLING_PROFILE_READ = "profile";
const OWNER_CHANGING = "The company's owner is changing. Reopen Billing after the transfer finishes.";
/** The form's own copy: a new profile starts with no buyer type chosen. */
type Draft = Omit<BillingBuyer, "kind"> & { kind: BillingBuyer["kind"] | "" };
const empty = (): Draft => ({ kind: "", name: "", email: "", address: { country: "", postalCode: "", city: "", line1: "" } });
type Intent = { buyer: BillingBuyer; version: string; key: string };
/** The fields in the order the form shows them. */
const FIELD_ORDER = ["kind", "name", "email", "taxId", "country", "postalCode", "city", "line1", "line2"] as const;
type FieldKey = (typeof FIELD_ORDER)[number];
const FIELD_MAX: Partial<Record<FieldKey, number>> = { name: 200, email: 254, taxId: 80, postalCode: 32, city: 120, line1: 200, line2: 200 };

/** Why each field can't be saved, `null` when it can: the rules of `validBillingBuyer`, one field at a time. */
function draftReasons(draft: Draft): Record<FieldKey, string | null> {
  const text = (key: FieldKey, value: string, missing: string) => {
    const max = FIELD_MAX[key] ?? Infinity;
    return !value.trim() ? missing : hasBillingControlCharacters(value) ? "Remove control characters." : value.length > max ? `Use no more than ${max} characters.` : null;
  };
  const optional = (key: FieldKey, value: string | undefined) => (value === undefined ? null : text(key, value, "Enter a value or leave this field empty."));
  const { address } = draft;
  return {
    kind: draft.kind === "" ? "Choose a buyer type." : null,
    name: text("name", draft.name, "Enter name."),
    email: text("email", draft.email, "Enter billing email.") ?? (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email) ? null : "Enter an email address, for example billing@example.com."),
    taxId: optional("taxId", draft.taxId),
    country: /^[A-Z]{2}$/.test(address.country) ? null : "Choose a country.",
    postalCode: text("postalCode", address.postalCode, "Enter postal code."),
    city: text("city", address.city, "Enter city."),
    line1: text("line1", address.line1, "Enter address line 1."),
    line2: optional("line2", address.line2),
  };
}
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
  const [draft, setDraft] = useState<Draft>(empty);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [reading, setReading] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [status, setStatus] = useState("");
  const [touched, setTouched] = useState<Set<FieldKey>>(() => new Set());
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
    // The server looks for a replay, then for the policy, then writes: this 503 is a definite refusal, not a lost answer.
    const notConfigured = http === 503 && code === "POLICY_NOT_CONFIGURED";
    if (code === "OWNER_REQUIRED") denyBillingAccess(accountClient ?? queryClient, companyId, BILLING_PROFILE_READ, apiErrorFacts(error).requestId);
    if (http === 401 || http === 403 || http === 404) {
      setProfile(null); setDraft(empty()); setEditing(false); intent.current = null; confirmed.current = null; latestVerified.current = null;
      setFailure({ error, kind: "denied", text: "Billing details are no longer available to this session. Reopen Billing to check your access." });
      void queryClient.invalidateQueries({ queryKey: companyTenantKey(companyId) });
    } else if (reading) {
      setFailure({ error, kind: "read", text: code === "OWNERSHIP_TRANSFER_PENDING" ? OWNER_CHANGING : confirmed.current ? "The saved billing details could not be verified. Reload the current details to try again." : "Billing details could not be loaded." });
    } else if (code === "VERSION_CONFLICT" || http === 412 || code === "IDEMPOTENCY_CONFLICT" || http === 428) {
      intent.current = null;
      setFailure({ error, kind: "conflict", text: "Billing details changed. Reload the current details before editing again. Reloading discards this draft." });
    } else if (!notConfigured && (http === null || http === undefined || http >= 500 || http === 408 || http === 429)) {
      setFailure({ error, kind: "unknown", text: "The save could not be confirmed. Retry this save to check its result. Your original details will be sent again. Reloading current details discards this draft." });
    } else {
      if (intent.current && failure?.kind === "unknown") {
        setFailure({ error, kind: "unknown", text: "The original save is still unconfirmed. Retry it or reload the current details before editing again." });
        return;
      }
      intent.current = null;
      setFailure({ error, kind: "write", text: notConfigured ? "Billing details can't be saved for this company yet. Nothing was changed." : code === "CAPABILITY_DISABLED" ? "These details have no available billing market. Check the country and buyer type before trying again." : code === "OWNERSHIP_TRANSFER_PENDING" ? OWNER_CHANGING : "Billing details were not saved. Check the fields and try again." });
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
    const command = intent.current ?? (validBillingBuyer(draft) ? { buyer: billingBuyerBody(draft), version: profile.version, key: crypto.randomUUID() } : null);
    if (command === null) return;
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
  const reasons = draftReasons(draft);
  /** A saved code outside the list stays choosable, as it came. */
  const savedCountry = profile?.buyer?.address.country;
  const inputId = (key: FieldKey) => `${id}-${key}`;
  const touch = (key: FieldKey) => setTouched((current) => new Set(current).add(key));
  /** What every field shares: its name, its reason once touched, and the id Save's first invalid field is focused by. */
  const wired = (key: FieldKey) => {
    const error = touched.has(key) && reasons[key] !== null;
    return { id: inputId(key), "aria-labelledby": `${inputId(key)}-label`, "aria-describedby": error ? `${inputId(key)}-error` : undefined, "aria-invalid": error ? true : undefined, className: "settings-name-input", onBlur: () => touch(key) };
  };
  const labelled = (key: FieldKey, label: string, control: ReactNode) => (
    <label className="billing-profile-field"><span id={`${inputId(key)}-label`}>{label}</span>{control}{touched.has(key) && reasons[key] !== null ? <span className="billing-profile-hint" id={`${inputId(key)}-error`}>{reasons[key]}</span> : null}</label>
  );
  const field = (key: FieldKey, label: string, value: string, change: (value: string) => void, optional = false, type = "text") =>
    labelled(key, optional ? `${label} (optional)` : label, <input {...wired(key)} autoComplete="off" maxLength={FIELD_MAX[key]} onChange={(event) => change(event.target.value)} readOnly={locked} required={!optional} type={type} value={value} />);
  const submit = () => {
    // A retry sends the original command, whatever the fields hold.
    const firstInvalid = intent.current ? undefined : FIELD_ORDER.find((key) => reasons[key] !== null);
    if (firstInvalid === undefined) { void save(); return; }
    if (busy.current || locked) return;
    setTouched(new Set(FIELD_ORDER));
    document.getElementById(inputId(firstInvalid))?.focus();
  };
  const address = (key: keyof BillingBuyer["address"], value: string) => setDraft((current) => ({ ...current, address: { ...current.address, [key]: value } }));
  return (
    <section aria-labelledby={`${id}-title`} className="company-group company-billing-group billing-profile">
      <h2 className="company-group-title" id={`${id}-title`} ref={title} tabIndex={-1}>Billing details</h2>
      <p className="company-billing-empty">Used for future invoices. Issued invoices and their documents stay unchanged.</p>
      {!opened ? <button className="secondary-button compact-button" onClick={() => { title.current?.focus(); setOpened(true); void read(); }} type="button">View billing details</button> : <>
        {pending && !profile && !failure ? <p className="company-billing-empty" role="status">Loading billing details…</p> : null}
        {profile ? <>
          {profile.policyUnavailable ? <p className="company-billing-empty" role="status">Your billing details are available, but current market rules could not be loaded. Availability will be checked when saving or issuing an invoice.</p> : profile.buyer && profile.configuredOptions.length === 0 ? <p className="company-billing-empty">No billing market is currently available for these details.</p> : null}
          {editing ? <form aria-label="Billing details" autoComplete="off" className="billing-profile-form" noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
            {labelled("kind", "Buyer type", <select {...wired("kind")} disabled={locked} onChange={(event) => setDraft({ ...draft, kind: event.target.value as BillingBuyer["kind"] })} ref={first} required value={draft.kind}><option disabled value="">Choose a buyer type</option><option value="BUSINESS">Business</option><option value="CONSUMER">Individual</option></select>)}
            {field("name", "Name", draft.name, (name) => setDraft({ ...draft, name }))}
            {field("email", "Billing email", draft.email, (email) => setDraft({ ...draft, email }), false, "email")}
            {field("taxId", "Tax ID", draft.taxId ?? "", (taxId) => setDraft(({ taxId: _old, ...current }) => taxId === "" ? current : { ...current, taxId }), true)}
            {labelled("country", "Country", <select {...wired("country")} autoComplete="off" disabled={locked} onChange={(event) => address("country", event.target.value)} required value={draft.address.country}><option disabled value="">Choose a country</option>{savedCountry !== undefined && !COUNTRY_CODES.includes(savedCountry) ? <option value={savedCountry}>{savedCountry}</option> : null}{COUNTRY_OPTIONS.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}</select>)}
            {field("postalCode", "Postal code", draft.address.postalCode, (value) => address("postalCode", value))}
            {field("city", "City", draft.address.city, (value) => address("city", value))}
            {field("line1", "Address line 1", draft.address.line1, (value) => address("line1", value))}
            {field("line2", "Address line 2", draft.address.line2 ?? "", (line2) => setDraft((current) => { const { line2: _old, ...rest } = current.address; return { ...current, address: line2 === "" ? rest : { ...rest, line2 } }; }), true)}
            {/* The press keeps focus in the field: its blur would add a reason above, move the button and lose the click. */}
            <div className="settings-name-actions" onMouseDown={(event) => event.preventDefault()}><button aria-disabled={pending || failure?.kind === "conflict" || undefined} className={`secondary-button compact-button${!pending && failure?.kind === "conflict" ? " is-unavailable" : ""}`} type="submit">{failure?.kind === "unknown" ? "Retry this save" : "Save billing details"}</button><button aria-disabled={locked || undefined} className={`secondary-button compact-button${locked && !pending ? " is-unavailable" : ""}`} onClick={() => { if (locked) return; setEditing(false); setFailure(null); setDraft(profile.buyer ? billingBuyerBody(profile.buyer) : empty()); title.current?.focus(); }} type="button">Cancel</button></div>
          </form> : <>
            {profile.buyer ? <dl className="settings-details billing-profile-facts"><div><dt>Buyer</dt><dd>{profile.buyer.name}</dd></div><div><dt>Type</dt><dd>{profile.buyer.kind === "BUSINESS" ? "Business" : "Individual"}</dd></div><div><dt>Billing email</dt><dd>{profile.buyer.email}</dd></div>{profile.buyer.taxId ? <div><dt>Tax ID</dt><dd>{profile.buyer.taxId}</dd></div> : null}<div><dt>Address</dt><dd>{[profile.buyer.address.line1, profile.buyer.address.line2, profile.buyer.address.postalCode, profile.buyer.address.city, countryName(profile.buyer.address.country)].filter(Boolean).join(", ")}</dd></div></dl> : <p className="company-billing-empty">No billing details saved yet.</p>}
            <button className="secondary-button compact-button" onClick={() => { confirmed.current = null; setEditing(true); setTouched(new Set()); setStatus(""); }} type="button">{profile.buyer ? "Edit billing details" : "Add billing details"}</button>
          </>}
        </> : null}
        {failure ? <div className="company-plan-failure" ref={errorNote} tabIndex={-1}><ErrorNote live="alert" requestId={apiErrorFacts(failure.error).requestId}>{failure.text}</ErrorNote>{failure.kind === "read" || failure.kind === "conflict" || failure.kind === "unknown" ? <button aria-disabled={pending || undefined} className="secondary-button compact-button" onClick={() => void read()} type="button">{failure.kind === "conflict" || failure.kind === "unknown" ? "Reload current details" : "Try loading again"}</button> : null}</div> : null}
      </>}
      <p className="company-billing-empty" role="status">{pending && profile ? (reading ? "Loading billing details…" : "Saving billing details…") : status}</p>
    </section>
  );
}
