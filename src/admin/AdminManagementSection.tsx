import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject, type Ref } from "react";
import type { TaskaApi } from "../api/TaskaApi";
import { apiErrorFacts, refusalCode, refusalViolations } from "../api/errors";
import { MANAGEMENT_UUID, managementVersion, type ManagementCommand, type ManagementResource, type ManagementRow, type ManagementResult } from "../api/adminManagement";
import { RESTRICTION_CODES } from "../api/tenants";
import { newIdempotencyKey } from "../api/tenantCreation";
import { Modal } from "../components/Modal";
import { ErrorNote } from "../components/ErrorNote";
import { formatMoney } from "../lib/plans";
import type { Money } from "../api/tenants";
import { ME_QUERY_KEY } from "../lib/ownAvatarLink";
import { useAdminHost } from "./adminHost";
import { keepManagementRefusalVisible } from "./managementRefusalVisibility";
const labels: Record<string, string> = {
  BLOCK: "Block account", UNBLOCK: "Unblock account", SET_USER_ROLE: "Set User role", SET_GLOBAL_ADMIN_ROLE: "Set Global admin role",
  DELETE_ACCOUNT: "Delete account", PLATFORM_BLOCK: "Block company", PLATFORM_UNBLOCK: "Remove platform block",
  UPDATE_FLAG: "Change flag", CREATE_PLAN: "Create draft", PUBLISH_PLAN: "Publish version",
};
const quotaKinds = ["SEAT", "PROJECT", "STORAGE_BYTES", "TASK_LIFETIME"];
/** §4.11, scoped to this dialog's focus, including its footer. */
function useManagementConfirm(heading: RefObject<HTMLHeadingElement | null>, confirm: () => void) {
  const action = useRef(confirm);
  useEffect(() => { action.current = confirm; });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      if (!heading.current?.closest('[role="dialog"]')?.contains(document.activeElement)) return;
      event.preventDefault();
      if (event.repeat || event.isComposing || event.keyCode === 229) return;
      action.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [heading]);
}

const cleanupText = (state: string) => {
  if (state === "SUCCEEDED") return "The server reports cleanup completed (SUCCEEDED).";
  if (state === "FAILED") return "Cleanup failed (FAILED).";
  if (state === "MANUAL_REVIEW") return "Cleanup needs manual review (MANUAL_REVIEW).";
  if (state === "RUNNING" || state === "PENDING") {
    return `Cleanup ${state === "PENDING" ? "pending" : "in progress"} (${state}). Completion is not confirmed.`;
  }
  return `Cleanup state: ${state}. This build cannot classify that state.`;
};
const knownDrafts = new WeakMap<TaskaApi, Map<string, ManagementRow[]>>();
const intents = new WeakMap<TaskaApi, Map<string, ManagementCommand>>();
const remember = (api: TaskaApi, actor: string, command: ManagementCommand | null) => {
  const map = intents.get(api) ?? new Map<string, ManagementCommand>();
  if (command) map.set(actor, command); else map.delete(actor);
  intents.set(api, map);
};
const title = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").replace(/^./, c => c.toUpperCase());
const valueNames = ["USER", "GLOBAL_ADMIN", "ACTIVE", "INVITED", "BLOCKED", "LOCKED", "DELETED", "PROVISIONING", "AWAITING_PAYMENT", "AUTO_CLOSED", "OWNER_CANCELLED", "DELETING", "PLATFORM_BLOCK", "OWNER_PAUSE", "PAYMENT_EXPIRED", "OVER_QUOTA", "PAYMENT_DISPUTE", "PENDING_FIRST_PAYMENT", "BOOLEAN", "INTEGER", "DURATION_SECONDS", "FREE", "PAID", "DRAFT", "PUBLISHED", "RETIRED", "CALENDAR_MONTH", "NONE"];
const valueText = (value: unknown): string => typeof value === "string" && valueNames.includes(value) ? title(value.toLowerCase()) : String(value);
const quotaNames: Record<string, string> = { SEAT: "Seats", PROJECT: "Projects", STORAGE_BYTES: "Storage, bytes", TASK_LIFETIME: "Lifetime tasks" };
/** Labels are shared by the controls and their server error lines. */
const formFieldLabels: Record<string, string> = {
  reason: "Reason", booleanValue: "New boolean value", integerValue: "New duration in seconds",
  kind: "Plan kind", code: "Plan code", name: "Plan name", amountMinor: "Price in EUR minor units",
  capabilities: "Capabilities (comma or newline separated)", unlimited: "Unlimited task lifetime",
  ...Object.fromEntries(quotaKinds.map(kind => [kind, `${quotaNames[kind]} limit`])),
};
/** Only declared wire paths and the existing price alias may identify a control. */
const wireFieldKeys: Record<string, string> = {
  reason: "reason", booleanValue: "booleanValue", integerValue: "integerValue", kind: "kind", code: "code", name: "name",
  amountMinor: "amountMinor", "price.amountMinor": "amountMinor", capabilities: "capabilities",
  "limits[3].unlimited": "unlimited",
  ...Object.fromEntries(quotaKinds.map((kind, index) => [`limits[${index}].limit`, kind])),
};
const MAX_WHOLE = 9223372036854775807n;
/** What is wrong with a whole number in its wire form, or `null` when it can be sent. */
const wholeNumberProblem = (value: string): string | null => {
  if (!/^[0-9]+$/.test(value)) return "enter a whole number, digits only";
  if (/^0[0-9]/.test(value)) return "remove the leading zeros";
  return BigInt(value) > MAX_WHOLE ? `enter ${MAX_WHOLE} or less` : null;
};
/** The first plan field that cannot be sent, in form order, and what to change in it. */
function planProblem(values: Record<string, string>, unlimited: boolean, capabilities: string[]): { key: string; text: string } | null {
  const say = (key: string, text: string) => ({ key, text: `${key === "capabilities" ? "Capabilities" : formFieldLabels[key]}: ${text}.` });
  if (!/^[A-Z][A-Z0-9_]*$/.test(values.code)) return say("code", "use capital letters, digits and underscores, starting with a letter");
  if (values.code.length > 64) return say("code", "use no more than 64 characters");
  if (!values.name.trim()) return say("name", "enter a name");
  if ([...values.name].length > 120) return say("name", "use no more than 120 characters");
  if (values.name.includes("\0")) return say("name", "remove the unsupported character");
  const price = wholeNumberProblem(values.amountMinor)
    ?? (values.kind === "FREE" ? values.amountMinor !== "0" ? "enter 0 for a free plan" : null
      : values.amountMinor === "0" ? "enter more than 0 for a paid plan" : null);
  if (price) return say("amountMinor", price);
  for (const kind of quotaKinds) {
    if (kind === "TASK_LIFETIME" && unlimited) continue;
    const limit = wholeNumberProblem(values[kind]) ?? (["SEAT", "PROJECT"].includes(kind) && values[kind] === "0" ? "enter 1 or more" : null);
    if (limit) return say(kind, limit);
  }
  if (capabilities.length > 100) return say("capabilities", "list no more than 100");
  if (capabilities.some(value => value.length > 80)) return say("capabilities", "use no more than 80 characters in each");
  const malformed = capabilities.find(value => !/^[a-z][a-z0-9_.:-]*$/.test(value));
  if (malformed) return say("capabilities", `change “${malformed}”. Use lowercase letters, digits and _ . : - only, starting with a letter`);
  const repeated = capabilities.find((value, index) => capabilities.indexOf(value) !== index);
  return repeated ? say("capabilities", `remove the repeated “${repeated}”`) : null;
}
const quotaText = (value: unknown) => Array.isArray(value) ? value.map(row => {
  const quota = row as { kind?: string; unlimited?: boolean; limit?: string };
  return `${quotaNames[quota.kind ?? ""] ?? quota.kind ?? "Unknown quota"}: ${quota.unlimited === true ? "Unlimited" : quota.limit ?? "Not supplied"}`;
}).join(" · ") : "Not supplied";
const priceText = (value: unknown) => {
  const price = value as Money | null;
  return price && typeof price.amountMinor === "string" && /^(0|[1-9][0-9]*)$/.test(price.amountMinor) && typeof price.currency === "string" && Number.isInteger(price.exponent) && price.exponent >= 0 && price.exponent <= 18
    ? formatMoney(price) : "Unrecognized price";
};
const showField = (key: string, value: unknown): string => key === "price" ? priceText(value)
  : key === "limits" ? quotaText(value) : Array.isArray(value) ? value.map(valueText).join(", ") || "None" : valueText(value);
const supportedPlan = (row: ManagementRow) => {
  const fields = row.fields;
  const price = fields.price as Money;
  const limits = fields.limits as { kind: string; unlimited: boolean; limit?: string }[];
  return ["FREE", "PAID"].includes(String(fields.kind)) && ["NONE", "CALENDAR_MONTH"].includes(String(fields.period)) &&
    price.currency === "EUR" && price.exponent === 2 && limits.length === 4 && new Set(limits.map(limit => limit.kind)).size === 4 &&
    limits.every(limit => quotaKinds.includes(limit.kind) && (limit.unlimited === true ? fields.kind === "PAID" && limit.kind === "TASK_LIFETIME" : typeof limit.limit === "string" && /^(0|[1-9][0-9]{0,18})$/.test(limit.limit)));
};
function Facts({ fields }: { fields: Record<string, unknown> }) {
  const known = ["userId", "role", "state", "id", "name", "ownerId", "lifecycle", "restrictions", "createdAt", "version", "ownerVersion", "key", "type", "booleanValue", "integerValue", "defaultBooleanValue", "defaultIntegerValue", "minimumValue", "maximumValue", "owner", "effectiveAt", "kind", "code", "price", "period", "limits", "capabilities", "publishedAt"];
  return <dl className="management-facts">{known.filter(key => fields[key] !== undefined).map(key => <div key={key}>
    <dt>{title(key)}</dt><dd>{showField(key, fields[key])}</dd>
  </div>)}</dl>;
}
/** A version refusal describes this attempt; an earlier lost answer may still be unresolved. */
const isVersionConflict = (error: unknown) => refusalCode(error) === "VERSION_CONFLICT" || [412, 428].includes(apiErrorFacts(error).status ?? 0);
function Failure({ error, resource, unconfirmed = false, ref, violationId, fieldLabel, violations = refusalViolations(error) }: { error: unknown; resource?: ManagementResource; unconfirmed?: boolean; ref?: Ref<HTMLDivElement>; violationId?: (index: number) => string; fieldLabel?: (field: string) => string; violations?: ReturnType<typeof refusalViolations> }) {
  const facts = apiErrorFacts(error);
  const diagnosticCode = refusalCode(error) ?? (isVersionConflict(error) && ["PRECONDITION_FAILED", "PRECONDITION_REQUIRED"].includes(facts.code ?? "") ? facts.code : null);
  const explanations: Record<string, string> = {
    RESOURCE_NOT_FOUND: resource === "accounts" ? "No account with this UUID." : resource === "companies" ? "No company with this UUID." : "This record could not be found.",
    OWNER_MEMBERSHIP_PROTECTED: "This account still owns a company. Transfer ownership before deleting it.",
    LAST_ADMIN: "Another active administrator must remain for the affected company or the platform.",
    ACCOUNT_DELETING: "This account is already being deleted. Do not start a duplicate request.",
    INVALID_STATE: "The current state does not allow this action.",
    IDEMPOTENCY_CONFLICT: "This request reference belongs to a different action. Check the original outcome before starting again.",
  };
  const explanation = isVersionConflict(error)
    ? unconfirmed
      ? "This retry has a version conflict. We still can’t confirm the original result. Retry the same request or Cancel and refresh the original record. New actions stay blocked."
      : `This record changed since you opened it. Close, check the new values, then try again.${resource === "plans" ? " This draft must be checked again before publication." : ""}`
    : violations.length ? "Check the details below." : explanations[refusalCode(error) ?? ""] ?? facts.message ?? "The request could not be completed.";
  return <ErrorNote live="alert" ref={ref} requestId={facts.requestId} serverWords={[facts.message !== explanation ? facts.message : null, diagnosticCode !== facts.message ? diagnosticCode : null].filter(Boolean).join(" · ") || undefined}>
    {explanation}{violations.map((violation, index) => <span className="management-error-field" id={violationId?.(index)} key={`${violation.field}:${index}`}>
      {violations.length > 1 ? `${fieldLabel?.(violation.field) ?? "Other field"}: ` : ""}{violation.message}
    </span>)}
  </ErrorNote>;
}
const rowHeading = (row: ManagementRow) => String(row.fields.name ?? row.fields.key ?? row.fields.userId ?? row.id);
function rowSummary(resource: ManagementResource, row: ManagementRow): string {
  const fields = row.fields;
  if (resource === "accounts") return `${valueText(fields.state)} · ${valueText(fields.role)}`;
  if (resource === "companies") return [valueText(fields.lifecycle), ...(fields.restrictions as string[]).map(valueText)].join(" · ");
  if (resource === "flags") return `${fields.type === "BOOLEAN" ? String(fields.booleanValue) : fields.integerValue === undefined ? valueText(fields.type) : `${String(fields.integerValue)}${fields.type === "DURATION_SECONDS" ? " seconds" : ""}`} · version ${row.version}`;
  return `${valueText(fields.state)} · ${priceText(fields.price)} · version ${row.version}`;
}
export function AdminManagementSection({ resource }: { resource: ManagementResource }) {
  const host = useAdminHost();
  const identity = useSyncExternalStore(listener => host.api.onWorkspaceChange(listener), () => `${host.api.currentAccountId() ?? ""}:${host.api.currentAccountSessionId() ?? ""}`);
  const actor = host.api.currentAccountId();
  return <Workspace actor={actor} key={`${resource}:${identity}`} resource={resource} />;
}
function Workspace({ actor, resource }: { actor: string | null; resource: ManagementResource }) {
  const host = useAdminHost();
  const api = host.api;
  const client = useQueryClient();
  const [targetInput, setTargetInput] = useState("");
  const [target, setTarget] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const [selectedId, setSelectedId] = useState<string>();
  const [drafts, setDrafts] = useState<ManagementRow[]>(() => actor ? knownDrafts.get(api)?.get(actor) ?? [] : []);
  const saveDrafts = (rows: ManagementRow[]) => {
    if (!actor) return;
    const byActor = knownDrafts.get(api) ?? new Map<string, ManagementRow[]>();
    byActor.set(actor, rows); knownDrafts.set(api, byActor); setDrafts(rows);
  };
  const [denied, setDenied] = useState<unknown>(null);
  const [result, setResult] = useState<ManagementResult | null>(null);
  const [resultTarget, setResultTarget] = useState<string>();
  const listId = useId();
  const [discarded, setDiscarded] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [blockedDrafts, setBlockedDrafts] = useState<string[]>([]);
  const [focusReady, setFocusReady] = useState<string | null>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const refusedHeading = useRef<HTMLHeadingElement>(null);
  const resumeButton = useRef<HTMLButtonElement>(null);
  const focusResume = useRef(false);
  const focusTicket = useRef<{ key: string; context: string } | null>(null);
  const [pending, setPending] = useState(() => actor ? intents.get(api)?.get(actor) ?? null : null);
  const [dialog, setDialog] = useState<{ action: string; row?: ManagementRow; command?: ManagementCommand } | null>(null);
  const [discard, setDiscard] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const query = useQuery({ queryKey: ["admin-management", actor, resource, target, cursor],
    queryFn: () => api.readAdminManagement({ actor: actor!, resource, target, cursor }),
    enabled: actor !== null && !denied && (resource !== "accounts" || target !== undefined), retry: false });
  const accessDenied = [401, 403].includes(apiErrorFacts(query.error).status ?? 0);
  useLayoutEffect(() => {
    if ((denied || accessDenied) && refusedHeading.current?.isConnected) refusedHeading.current.focus();
  }, [denied, accessDenied]);
  const rows = [...(query.data?.items ?? []), ...(resource === "plans" ? drafts.filter(draft => !query.data?.items.some(row => row.id === draft.id)) : [])];
  const selected = rows.find(row => row.id === selectedId);
  const context = `${target ?? ""}:${cursor ?? ""}:${selectedId ?? ""}`;
  const contextRef = useRef(context);
  useLayoutEffect(() => { contextRef.current = context; }, [context]);
  useLayoutEffect(() => {
    const ticket = focusTicket.current;
    if (ticket && ticket.key === focusReady && ticket.context === context && !query.isFetching && !dialog && (result || discarded) && resultHeading.current?.isConnected) {
      focusTicket.current = null;
      resultHeading.current.focus();
    }
    if (focusResume.current && !dialog && pending && resumeButton.current?.isConnected) {
      focusResume.current = false;
      resumeButton.current.focus();
    }
  }, [context, focusReady, query.isFetching, dialog, pending, result, discarded]);
  const valid = () => actor !== null && api.currentAccountId() === actor && !denied && !accessDenied;
  const refuse = (error: unknown) => {
    setDenied(error); setDialog(null); setResult(null);
    client.removeQueries({ queryKey: ["admin-management", actor] });
    void client.invalidateQueries({ queryKey: ME_QUERY_KEY });
  };
  const changePending = (command: ManagementCommand | null) => {
    if (!actor) return;
    remember(api, actor, command); setPending(command);
  };
  const accepted = (command: ManagementCommand, answer: ManagementResult) => {
    if (!valid()) return;
    changePending(null); setDialog(null); setResult(answer); setResultTarget(answer.row?.id ?? command.target); setDiscarded(false);
    const nextCursor = command.resource === "flags" ? undefined : cursor;
    const nextSelection = command.action === "CREATE_PLAN" ? answer.row?.id : selectedId;
    focusTicket.current = { key: command.key, context: `${target ?? ""}:${nextCursor ?? ""}:${nextSelection ?? ""}` };
    if (command.resource === "flags") setCursor(undefined);
    if (command.action === "CREATE_PLAN" && answer.row) {
      saveDrafts([...drafts.filter(row => row.id !== answer.row!.id), answer.row]); setSelectedId(answer.row.id);
    } else if (command.action === "PUBLISH_PLAN") saveDrafts(drafts.filter(row => row.id !== command.target));
    const refreshed = command.action === "CREATE_PLAN" ? Promise.resolve()
      : client.invalidateQueries({ queryKey: ["admin-management", actor], ...(command.resource === "flags" && cursor ? { refetchType: "none" as const } : {}) });
    void refreshed.then(() => { if (valid()) setFocusReady(command.key); }, () => { if (valid()) setFocusReady(command.key); });
    const selfEnds = command.resource === "accounts" && command.target === actor &&
      (command.action === "DELETE_ACCOUNT" || (answer.row && (answer.row.fields.role !== "GLOBAL_ADMIN" || answer.row.fields.state !== "ACTIVE")));
    if (selfEnds) host.onManagementAccessEnded?.(actor!, answer.operation
      ? `Deletion request accepted. Account access closed. Operation ${answer.operation.id}. ${cleanupText(answer.operation.state)}`
      : "Your administrative access ended after the confirmed account action.");
  };
  const discardHeading = useRef<HTMLHeadingElement>(null);
  const discarding = useRef(false);
  const discardReplay = () => {
    if (!discard || !acknowledged || discarding.current || !valid()) return;
    discarding.current = true;
    const key = pending?.key ?? "discard";
    changePending(null); setDiscard(false); setResult(null); setDiscarded(true);
    focusTicket.current = { key, context: contextRef.current };
    void query.refetch().then(() => setFocusReady(key), () => setFocusReady(key));
  };
  useManagementConfirm(discardHeading, discardReplay);
  if (!actor) return <p className="admin-note">A full administrative web session is required.</p>;
  if (denied || accessDenied) return <div className="admin-management"><h2 tabIndex={-1} ref={refusedHeading}>Administrative access refused</h2><p>Platform data is hidden because the server refused administrative access.</p><Failure error={denied ?? query.error} resource={resource} /></div>;
  const unavailable = query.data?.unavailable;
  const canWrite = !pending && !needsRefresh && !unavailable && !query.isFetching && !query.error;
  const action = (name: string, row?: ManagementRow) => <button className={`secondary-button${name === "DELETE_ACCOUNT" ? " management-delete-button" : ""}`} disabled={!canWrite} key={name}
    onClick={() => { focusTicket.current = null; setDialog({ action: name, row }); }} type="button">{labels[name]}</button>;
  const selectedCard = selected ? <section className="management-card" aria-label="Selected record" id={`${listId}-${selected.id}`}><Facts fields={selected.fields} />
      {!managementVersion(selected.version) ? <p>This version is readable but cannot be sent by this build.</p> : <div className="management-actions">
        {resource === "accounts" && ["USER", "GLOBAL_ADMIN"].includes(String(selected.fields.role)) && ["ACTIVE", "INVITED", "BLOCKED", "LOCKED"].includes(String(selected.fields.state)) ? <>
          {["ACTIVE", "INVITED"].includes(String(selected.fields.state)) ? action("BLOCK", selected) : null}
          {selected.fields.state === "BLOCKED" ? action("UNBLOCK", selected) : null}
          {selected.fields.state === "ACTIVE" ? action(selected.fields.role === "GLOBAL_ADMIN" ? "SET_USER_ROLE" : "SET_GLOBAL_ADMIN_ROLE", selected) : null}
          {action("DELETE_ACCOUNT", selected)}
        </> : null}
        {resource === "companies" && (selected.fields.restrictions as string[]).every(value => (RESTRICTION_CODES as readonly string[]).includes(value)) && ["PROVISIONING", "AWAITING_PAYMENT", "ACTIVE", "AUTO_CLOSED", "OWNER_CANCELLED"].includes(String(selected.fields.lifecycle)) ? action((selected.fields.restrictions as string[]).includes("PLATFORM_BLOCK") ? "PLATFORM_UNBLOCK" : "PLATFORM_BLOCK", selected) : null}
        {resource === "flags" && ["BOOLEAN", "DURATION_SECONDS"].includes(String(selected.fields.type)) ? action("UPDATE_FLAG", selected) : null}
        {resource === "plans" && !blockedDrafts.includes(selected.id) && selected.fields.state === "DRAFT" && supportedPlan(selected) ? action("PUBLISH_PLAN", selected) : null}
      </div>}
    </section> : null;
  const resultCard = result || discarded ? <section className="management-card" aria-label="Administrative action result"><h2 tabIndex={-1} ref={resultHeading}>{discarded ? "Original replay discarded" : "Server response"}</h2><div role="status">
      {discarded ? <p>The retry was forgotten. This did not undo any server action. Check the server record before making a new decision.</p> : result?.operation ? <>
        <p>Deletion request accepted. Account access closed.</p>
        <p>{cleanupText(result.operation.state)}</p>
        <p>Operation UUID: {result.operation.id}.</p></> : result?.row ? <><p>Done. The values below are from the server’s answer.</p><Facts fields={result.row.fields} /></> : null}
    </div></section> : null;
  return <section className="admin-management">
    {(resource !== "plans" && resource !== "flags") || (query.data && !unavailable) ? <p>{resource === "accounts" ? "Look up an account by its UUID to manage its role and access."
      : resource === "companies" ? "A platform block closes company access. Removing it keeps the owner’s pause and other restrictions."
      : resource === "flags" ? "Changes apply as soon as they’re saved. Durations are in seconds."
      : "Create a draft, then publish it. Subscribers get notice before new terms apply."}</p> : null}
    {resource === "accounts" || resource === "companies" ? <form className="management-lookup" onSubmit={event => {
      event.preventDefault(); if (!MANAGEMENT_UUID.test(targetInput)) return;
      if (target === targetInput) void query.refetch();
      setTarget(targetInput); setCursor(undefined); setSelectedId(targetInput); setResult(null); setDiscarded(false); setNeedsRefresh(false); focusTicket.current = null;
    }}>
      <label className="field">{resource === "accounts" ? "Account UUID" : "Company UUID"}<input autoComplete="off" onChange={event => setTargetInput(event.target.value)} value={targetInput} /></label>
      <button className="secondary-button" disabled={!MANAGEMENT_UUID.test(targetInput)} type="submit">Look up {resource === "accounts" ? "account" : "company"}</button>
      {resource === "companies" && target ? <button className="secondary-button" onClick={() => { setTarget(undefined); setSelectedId(undefined); }} type="button">Back to companies</button> : null}
    </form> : null}
    <div className="management-toolbar">
      <button className="secondary-button" disabled={query.isFetching || (resource === "accounts" && !target)} onClick={() => { void query.refetch().then(answer => { if (!answer.error && valid()) setNeedsRefresh(false); }); }} type="button">Refresh</button>
      {resource === "plans" && !unavailable ? action("CREATE_PLAN") : null}
    </div>
    {unavailable ? <p className="admin-note" role="status">{unavailable}</p> : null}
    {query.isFetching ? <p role="status">Loading {resource}…</p> : null}
    {query.error ? <><Failure error={query.error} resource={resource} /><button className="secondary-button" onClick={() => void query.refetch()} type="button">Try again</button></> : null}
    {pending ? <div className="admin-note"><p>We couldn’t confirm whether the previous {labels[pending.action] ?? pending.action} request went through. Resume it to retry safely. Keep this tab open until you’ve checked the result.</p>
      <button className="secondary-button" onClick={() => { focusTicket.current = null; setDialog({ action: pending.action, command: pending }); }} ref={resumeButton} type="button">Resume original request</button>
      <button className="secondary-button" onClick={() => { focusTicket.current = null; discarding.current = false; setDiscard(true); setAcknowledged(false); }} type="button">Discard replay</button>
    </div> : null}
    {rows.length ? <ul className="management-list" aria-label={`${title(resource)} records`}>{rows.map(row => <li key={row.id}>
      <button className="management-row" aria-expanded={selectedId === row.id} aria-controls={selectedId === row.id ? `${listId}-${row.id}` : undefined} onClick={() => { setSelectedId(selectedId === row.id ? undefined : row.id); setResult(null); setDiscarded(false); focusTicket.current = null; }} type="button">
        <strong>{rowHeading(row)}</strong>
        <span>{rowSummary(resource, row)}</span>{row.id !== rowHeading(row) ? <code>{row.id}</code> : null}
      </button>
      {selectedId === row.id ? selectedCard : null}
      {resultTarget === row.id ? resultCard : null}
    </li>)}</ul> : null}
    {(discarded || (result && !rows.some(row => row.id === resultTarget))) ? resultCard : null}
    {query.data && !unavailable && !rows.length ? <p>No {resource} on this page.</p> : null}
    {query.data?.nextCursor ? <button className="secondary-button" onClick={() => { setCursor(query.data!.nextCursor!); setSelectedId(undefined); }} type="button">Next page</button> : null}
    {cursor ? <button className="secondary-button" onClick={() => setCursor(undefined)} type="button">First page</button> : null}
    {needsRefresh ? <p role="status">Fresh server data is required before another command. Use Refresh if the read failed.</p> : null}
    {selected && blockedDrafts.includes(selected.id) ? <p>This draft changed and could not be checked. Close it and check the current draft before publishing.</p> : null}
    {dialog ? <ManagementDialog api={api} actor={actor} resource={resource} row={dialog.row} action={dialog.action} initial={dialog.command}
      onClose={() => { if (pending) focusResume.current = true; setDialog(null); }} onUnknown={changePending} onAccepted={accepted} onDenied={refuse} onConflict={command => {
        if (command.action === "PUBLISH_PLAN") {
          setBlockedDrafts(old => [...new Set([...old, command.target])]);
          saveDrafts(drafts.filter(row => row.id !== command.target));
        }
        else {
          setNeedsRefresh(true);
          void query.refetch().then(answer => { if (!answer.error && valid()) setNeedsRefresh(false); });
        }
      }} isCurrent={valid} /> : null}
    {discard ? <Modal className="management-dialog" title="Discard the original replay?" titleRef={discardHeading} onClose={() => setDiscard(false)} footer={<>
      <button autoFocus className="secondary-button" onClick={() => setDiscard(false)} type="button">Cancel</button>
      <button className="primary-button" disabled={!acknowledged} onClick={discardReplay} type="button">Discard replay</button>
    </>}><label className="management-confirm"><input checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} type="checkbox" />I checked the server and understand the action may already have taken effect. Discarding does not undo it.</label></Modal> : null}
  </section>;
}
interface DialogProps {
  api: TaskaApi; actor: string; resource: ManagementResource; action: string; row?: ManagementRow; initial?: ManagementCommand;
  onClose: () => void; onUnknown: (command: ManagementCommand | null) => void; onAccepted: (command: ManagementCommand, result: ManagementResult) => void;
  onDenied: (error: unknown) => void; onConflict: (command: ManagementCommand) => void; isCurrent: () => boolean;
}
function ManagementDialog(p: DialogProps) {
  const [values, setValues] = useState<Record<string, string>>({ reason: "", booleanValue: String(p.row?.fields.booleanValue ?? false), integerValue: String(p.row?.fields.integerValue ?? ""),
    kind: "FREE", code: "", name: "", amountMinor: "0", SEAT: "5", PROJECT: "1", STORAGE_BYTES: "100000000", TASK_LIFETIME: "50", capabilities: "" });
  const [initialValues] = useState(values);
  const [unlimited, setUnlimited] = useState(false);
  const [command, setCommand] = useState<ManagementCommand | null>(p.initial ?? null);
  const [unknown, setUnknown] = useState(!!p.initial);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [problem, setProblem] = useState("");
  const [problemField, setProblemField] = useState<string | null>(null);
  // A repeated refusal can leave every other state equal; each attempt still has to place focus and the note.
  const [attempt, setAttempt] = useState(0);
  const errorNote = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  const alive = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const review = useRef<HTMLButtonElement>(null);
  const focus = useRef<"cancel" | "review" | "error" | null>(p.initial ? "cancel" : null);
  const id = useId();
  const fieldOrder = p.resource === "accounts" || p.resource === "companies" ? ["reason"]
    : p.resource === "flags" ? [p.row?.fields.type === "BOOLEAN" ? "booleanValue" : "integerValue"]
    : p.action === "CREATE_PLAN" ? ["kind", "code", "name", "amountMinor", ...quotaKinds.filter(kind => kind !== "TASK_LIFETIME" || !unlimited), ...(values.kind === "PAID" ? ["unlimited"] : []), "capabilities"] : [];
  const fieldKey = (name: string): string | null => {
    const key = wireFieldKeys[name];
    return typeof key === "string" && fieldOrder.includes(key) ? key : null;
  };
  const fieldRank = (key: string | null) => key === null ? fieldOrder.length : fieldOrder.indexOf(key);
  const violations = refusalViolations(error).map((violation, sourceIndex) => ({ ...violation, sourceIndex, inputKey: fieldKey(violation.field) }))
    .sort((left, right) => fieldRank(left.inputKey) - fieldRank(right.inputKey) || left.sourceIndex - right.sourceIndex);
  // The original row index makes IDs independent of raw field paths and aliases.
  const violationId = (index: number) => `${id}-violation-${violations[index].sourceIndex}`;
  const fieldLabel = (name: string) => {
    const key = wireFieldKeys[name];
    return typeof key === "string" ? formFieldLabels[key] : "Other field";
  };
  const fieldProps = (key: string) => {
    const first = violations.findIndex(violation => violation.inputKey === key);
    return {
      "aria-invalid": problemField === key || first >= 0 || undefined,
      "aria-describedby": problemField === key ? `${id}-problem` : first >= 0 ? violationId(first) : key === "amountMinor" ? `${id}-price-preview` : undefined,
    };
  };
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useLayoutEffect(() => {
    const target = focus.current; focus.current = null;
    if (target === "cancel") {
      const body = heading.current?.closest(".modal")?.querySelector(".modal-body");
      if (body) body.scrollTop = 0;
      cancel.current?.focus();
    }
    if (target === "review") review.current?.focus();
    if (target === "error") {
      const first = violations.map(v => v.inputKey === null ? null : document.getElementById(`${id}-${v.inputKey}`)).find(element =>
        (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) && !element.disabled);
      (first ?? (problemField ? document.getElementById(`${id}-${problemField}`) : null) ?? heading.current)?.focus({ preventScroll: true });
    }
  }, [attempt, command, error, problem, problemField, id, violations]);
  useLayoutEffect(() => {
    if ((!error && !problem) || !errorNote.current) return;
    const active = document.activeElement;
    const field = active instanceof HTMLInputElement || active instanceof HTMLSelectElement || active instanceof HTMLTextAreaElement ? active : undefined;
    return keepManagementRefusalVisible(errorNote.current, field);
  }, [attempt, error, problem]);
  const labelled = (key: string, control: ReactNode) => <div className="field" key={key}>
    <label htmlFor={`${id}-${key}`}>{formFieldLabels[key]}</label>
    {control}
  </div>;
  const field = (key: string, required = true) => labelled(key, key === "capabilities" ? <textarea id={`${id}-${key}`} value={values[key] ?? ""} {...fieldProps(key)} onChange={event => setValues(old => ({ ...old, [key]: event.target.value }))} />
      : <input id={`${id}-${key}`} autoComplete="off" inputMode={key === "integerValue" || key === "amountMinor" || quotaKinds.includes(key) ? "numeric" : undefined} value={values[key] ?? ""} required={required} {...fieldProps(key)}
        onChange={event => setValues(old => ({ ...old, [key]: event.target.value }))} />);
  const prepare = () => {
    focus.current = "error";
    setAttempt(old => old + 1);
    setError(null); setProblem(""); setProblemField(null);
    let body: Record<string, unknown>;
    if (p.resource === "accounts" || p.resource === "companies") {
      const max = p.resource === "accounts" ? 1000 : 2000;
      if (!values.reason.trim() || values.reason.includes("\0") || values.reason.length > max) { setProblemField("reason"); setProblem(`Enter a reason of 1–${max} characters.`); return; }
      body = { reason: values.reason, confirmed: true, ...(p.resource === "companies" ? { enabled: p.action === "PLATFORM_BLOCK" }
        : p.action === "DELETE_ACCOUNT" ? { expectedAccountVersion: p.row!.version } : { action: p.action }) };
    } else if (p.resource === "flags") {
      if (p.row?.fields.type === "BOOLEAN") body = { booleanValue: values.booleanValue === "true" };
      else {
        const min = BigInt(String(p.row?.fields.minimumValue ?? 0));
        const max = BigInt(String(p.row?.fields.maximumValue ?? MAX_WHOLE));
        if (wholeNumberProblem(values.integerValue) || BigInt(values.integerValue) < min || BigInt(values.integerValue) > max) {
          setProblemField("integerValue"); setProblem(`Enter whole seconds from ${min} to ${max}.`);
          return;
        }
        body = { integerValue: values.integerValue };
      }
    } else if (p.action === "PUBLISH_PLAN") body = { confirmed: true };
    else {
      const capabilities = values.capabilities.split(/[\n,]/).map(value => value.trim()).filter(Boolean);
      const limits = quotaKinds.map(kind => ({
        kind,
        unlimited: kind === "TASK_LIFETIME" && unlimited,
        ...((kind === "TASK_LIFETIME" && unlimited) ? {} : { limit: values[kind] }),
      }));
      const invalid = planProblem(values, unlimited, capabilities);
      if (invalid) { setProblemField(invalid.key); setProblem(invalid.text); return; }
      body = {
        kind: values.kind, code: values.code, name: values.name,
        price: { amountMinor: values.amountMinor, currency: "EUR", exponent: 2 },
        period: values.kind === "FREE" ? "NONE" : "CALENDAR_MONTH", limits, capabilities,
      };
    }
    setProblem(""); setError(null); setConfirmed(false); focus.current = "cancel";
    const before = p.row?.fields;
    const identifier = p.row?.id ?? values.code;
    const displayName = String(before?.name ?? before?.key ?? values.name);
    const summary = [...(displayName && displayName !== identifier ? [`Target: ${displayName}`, `Identifier: ${identifier}`] : [`Target: ${identifier}`]), ...(p.row ? [`Expected version: ${p.row.version}`] : [])];
    if (p.resource === "accounts") {
      summary.push(`Role: ${valueText(before?.role)} → ${p.action === "SET_USER_ROLE" ? "User" : p.action === "SET_GLOBAL_ADMIN_ROLE" ? "Global admin" : "unchanged"}`);
      summary.push(`State: ${valueText(before?.state)} → ${p.action === "BLOCK" ? "Blocked" : p.action === "UNBLOCK" ? "the previous account state, confirmed by the server" : p.action === "DELETE_ACCOUNT" ? "Deleted" : "unchanged"}`);
    } else if (p.resource === "companies") {
      summary.push(`Platform block: ${(before?.restrictions as string[]).includes("PLATFORM_BLOCK") ? "Present" : "Absent"} → ${body.enabled ? "Present" : "Removed"}`);
      summary.push(`Other restrictions remain: ${(before?.restrictions as string[]).filter(code => code !== "PLATFORM_BLOCK").map(valueText).join(", ") || "None"}`);
    } else if (p.resource === "flags") {
      summary.push(`Type: ${valueText(before?.type)}`);
      summary.push(`Value: ${String(before?.type === "BOOLEAN" ? before.booleanValue : before?.integerValue)} → ${String(body.booleanValue ?? body.integerValue)}${before?.type === "DURATION_SECONDS" ? " seconds" : ""}`);
    } else {
      const terms = p.action === "CREATE_PLAN" ? body : before!;
      summary.push(`Kind: ${valueText(terms.kind)}`, `Price: ${priceText(terms.price)}`, `Period: ${valueText(terms.period)}`);
      for (const limit of (terms.limits as { kind: string; unlimited: boolean; limit?: string }[])) summary.push(`${quotaNames[limit.kind] ?? limit.kind}: ${limit.unlimited ? "Unlimited" : limit.limit}`);
      summary.push(`Capabilities: ${(terms.capabilities as string[]).join(", ") || "None"}`);
    }
    if (typeof body.reason === "string") summary.push(`Reason: ${body.reason}`);
    setCommand({ resource: p.resource, action: p.action, actor: p.actor, target: p.row?.id ?? values.code, key: newIdempotencyKey(), ...(p.row ? { version: p.row.version } : {}), body, review: summary });
  };
  const current = () => alive.current && p.isCurrent() && p.api.currentAccountId() === p.actor;
  async function send() {
    if (!command || !confirmed || sending.current || blocked || !current()) return;
    sending.current = true; setBusy(true); setError(null);
    p.onUnknown(command);
    try {
      const answer = await p.api.executeAdminManagement(command);
      if (current()) p.onAccepted(command, answer);
    } catch (caught) {
      if (!current()) return;
      setError(caught);
      focus.current = "error";
      const status = apiErrorFacts(caught).status;
      if (status === 401 || status === 403) { if (!unknown) p.onUnknown(null); p.onDenied(caught); }
      else if (unknown || status === null || status === 408 || status >= 500) setUnknown(true);
      else if (status === 400 && refusalViolations(caught).length && command.action !== "PUBLISH_PLAN") {
        p.onUnknown(null);
        setCommand(null);
        setConfirmed(false);
        focus.current = "error";
      } else {
        const conflict = isVersionConflict(caught);
        p.onUnknown(null);
        if (conflict || command.action === "PUBLISH_PLAN") p.onConflict(command);
        setBlocked(true);
        focus.current = "error";
        // A conflict's own sentence is the refusal's (`Failure`), so it needs no second line.
        if (!conflict) setProblem("The server refused this command. Close and check the target before a new action.");
      }
    } finally { sending.current = false; if (current()) setBusy(false); }
  }
  useManagementConfirm(heading, () => {
    if (sending.current || busy || blocked || !current()) return;
    if (command) void send(); else prepare();
  });
  return <Modal className="management-dialog" title={command ? `Confirm · ${labels[p.action]}` : labels[p.action]} titleRef={heading} busy={busy} focusableBody={command !== null}
    onClose={() => { if (!sending.current) p.onClose(); }} footer={<>
      {command ? <label className="management-confirm"><input checked={confirmed} onChange={event => setConfirmed(event.target.checked)} type="checkbox" />I checked the target, version and consequences and explicitly confirm.</label> : null}
      <button className="secondary-button" disabled={busy} onClick={p.onClose} ref={cancel} type="button">Cancel</button>
      {command ? <><button className="secondary-button" disabled={busy || unknown || blocked} onClick={() => { setCommand(null); setConfirmed(false); focus.current = "review"; }} type="button">Back</button>
        <button className={p.action === "DELETE_ACCOUNT" ? "secondary-button management-delete-button" : "primary-button"} disabled={!confirmed || busy || blocked} onClick={() => void send()} type="button">{unknown ? "Retry same request" : labels[p.action]}</button></>
        : <button className="primary-button" onClick={prepare} ref={review} type="button">Review action</button>}
    </>}><div className={command ? "management-form management-review" : "management-form"} data-unsaved-text={(unlimited || Object.keys(values).some(key => values[key] !== initialValues[key])) && !unknown ? "true" : undefined}>
    {command ? <>
      {command.review.map((line, i) => <p key={i}>{line}</p>)}
      <p>Acting account UUID: {command.actor}.</p>
      <p>{command.action === "DELETE_ACCOUNT" ? "This can’t be undone. Access closes now; cleanup continues afterwards."
        : command.resource === "companies" ? "Only platform block changes. Owner pause and all payment or dispute restrictions remain."
        : command.action === "PUBLISH_PLAN" ? "The version is published now. Subscribers receive notice at least 30 full UTC days before new terms apply. Free companies change after the notice period; paid companies change at their next monthly boundary after it."
        : command.action === "CREATE_PLAN" ? "This saves a draft. Publish it separately when it is ready."
        : command.resource === "flags" ? `The value changes as soon as it’s saved.${command.body.integerValue !== undefined ? " Duration is measured in seconds." : ""}`
        : "Role and state changes can end sessions and administrative access. No company membership is created."}</p>
      {command.target === p.actor && command.resource === "accounts" ? <p>This is your own account. A downgrade, block or deletion ends access to this console.</p> : null}
      {unknown && !isVersionConflict(error) ? <p role="status">We couldn’t confirm whether this went through. Retrying repeats the same request, so it won’t be applied twice.</p> : null}

    </> : <>
      {p.resource === "accounts" || p.resource === "companies" ? field("reason") : null}
      {p.resource === "flags" ? p.row?.fields.type === "BOOLEAN" ? labelled("booleanValue", <select id={`${id}-booleanValue`} {...fieldProps("booleanValue")} value={values.booleanValue} onChange={event => setValues(old => ({ ...old, booleanValue: event.target.value }))}><option value="true">true</option><option value="false">false</option></select>)
        : <>{field("integerValue")}<p>Minimum: {String(p.row?.fields.minimumValue ?? "not supplied")}. Maximum: {String(p.row?.fields.maximumValue ?? "not supplied")}.</p></> : null}
      {p.action === "CREATE_PLAN" ? <>
        {labelled("kind", <select id={`${id}-kind`} {...fieldProps("kind")} value={values.kind} onChange={event => { setValues(old => ({ ...old, kind: event.target.value, amountMinor: event.target.value === "FREE" ? "0" : "" })); setUnlimited(false); }}><option value="FREE">Free</option><option value="PAID">Paid</option></select>)}
        {field("code")}{field("name")}{field("amountMinor")}
        <p className="management-hint" id={`${id}-price-preview`}>{/^(0|[1-9][0-9]{0,18})$/.test(values.amountMinor) ? `${values.amountMinor} = ${priceText({ amountMinor: values.amountMinor, currency: "EUR", exponent: 2 })}` : "100 cents = €1"}. {values.kind === "FREE" ? "No recurring charge." : "Charged monthly."}</p>
        {quotaKinds.map(kind => kind === "TASK_LIFETIME" && unlimited ? null : field(kind))}
        {values.kind === "PAID" ? <label className="management-confirm"><input id={`${id}-unlimited`} {...fieldProps("unlimited")} checked={unlimited} onChange={event => setUnlimited(event.target.checked)} type="checkbox" />{formFieldLabels.unlimited}</label> : null}
        {field("capabilities", false)}
      </> : null}
      {p.action === "PUBLISH_PLAN" ? <p>Publish this draft after reviewing its price and limits. Subscribers will receive notice before new terms apply.</p> : null}
    </>}
    {problem && !error ? <ErrorNote id={`${id}-problem`} live="alert" ref={errorNote}>{problem}</ErrorNote> : null}
    {error ? <><Failure error={error} unconfirmed={unknown} violations={violations} violationId={violationId} fieldLabel={fieldLabel} resource={p.resource} ref={errorNote} />{problem ? <p className="management-hint">{problem}</p> : null}</> : null}
  </div></Modal>;
}
