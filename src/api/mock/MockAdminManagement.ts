import { sha256Hex } from "./digest";
import {
  MANAGEMENT_MOCK_KEY, MANAGEMENT_UUID, managementPage, managementResult, managementVersion, validateManagementCommand, validateManagementQuery, managementPath,
  type ManagementCommand, type ManagementQuery, type ManagementPage, type ManagementResult,
} from "../adminManagement";
import { MockProblemError } from "./MockTenantServer";
import type { MockTaskaStore } from "./MockTaskaApi";
type Row = Record<string, unknown>;
interface State {
  accounts: Record<string, Row>;
  blockedFrom: Record<string, string>;
  deletions: Record<string, Row>;
  flags: Row[];
  plans: Row[];
  receipts: Record<string, { fingerprint: string; result: ManagementResult }>;
}
const refuse = (code: string, status = 409): never => { throw new MockProblemError(status, code, code); };
const initial = (): State => ({ accounts: {}, blockedFrom: {}, deletions: {}, plans: [], receipts: {}, flags: [
  { key: "OWNER_PAUSE", type: "BOOLEAN", booleanValue: true, defaultBooleanValue: true },
  { key: "EXPORT", type: "BOOLEAN", booleanValue: true, defaultBooleanValue: true },
  { key: "UNPAID_CREATION_WINDOW_SECONDS", type: "DURATION_SECONDS", integerValue: "2592000", defaultIntegerValue: "2592000", minimumValue: "1", maximumValue: "31536000" },
  { key: "WIRE_RECONCILIATION_TARGET_SECONDS", type: "DURATION_SECONDS", integerValue: "86400", defaultIntegerValue: "86400", minimumValue: "1", maximumValue: "31536000" },
  { key: "INVITATION_TTL_SECONDS", type: "DURATION_SECONDS", integerValue: "604800", defaultIntegerValue: "604800", minimumValue: "60", maximumValue: "2592000" },
].map(flag => ({ ...flag, version: "1", effectiveAt: new Date().toISOString(), owner: flag.key === "EXPORT" ? "issue-service" : flag.key === "WIRE_RECONCILIATION_TARGET_SECONDS" ? "billing-service" : "tenant-service" })) });
/** A shared mock backend; no request, reason or receipt is persisted by the UI. */
export class MockAdminManagement {
  constructor(private storage: Storage, private store: MockTaskaStore,
    private companies: () => Row[], private published: () => Row[], private block: (id: string, enabled: boolean) => Row, private revoke: (id: string) => void = () => {}) {}
  private state(): State {
    const raw = this.storage.getItem(MANAGEMENT_MOCK_KEY);
    const state = raw ? JSON.parse(raw) as State : { ...initial(), plans: this.published() };
    state.blockedFrom ??= {};
    for (const [id, row] of Object.entries(state.accounts)) this.store.applyManagementAccount(id, row as { role: string; state: string; version: string }, state.blockedFrom[id]);
    return state;
  }
  private save(state: State) { this.storage.setItem(MANAGEMENT_MOCK_KEY, JSON.stringify(state)); }
  /** Existing Users writes share the same backend snapshot, including before the first management command. */
  initialize(): void {
    if (this.storage.getItem(MANAGEMENT_MOCK_KEY) === null) this.save(this.state());
  }
  private authorize(actor: string, state: State) {
    const current = this.store.currentUser();
    const snapshot = state.accounts[actor];
    if (current.id !== actor || (snapshot?.role ?? current.globalRole) !== "GLOBAL_ADMIN" || (snapshot?.state ?? current.status) !== "ACTIVE") refuse("SCOPE_DENIED", 403);
  }
  read(query: ManagementQuery): ManagementPage {
    validateManagementQuery(query);
    const state = this.state();
    this.authorize(query.actor, state);
    if (query.resource === "accounts") {
      const target = query.target ?? "";
      return managementPage(query, this.account(state, target));
    }
    let rows = query.resource === "companies" ? this.companies().filter(row => row.lifecycle !== "DELETED").sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.id).localeCompare(String(b.id)))
      : query.resource === "flags" ? state.flags : state.plans.filter(row => row.state === "PUBLISHED");
    if (query.resource === "plans") {
      const latest = new Map<string, Row>();
      for (const row of rows) {
        const previous = latest.get(String(row.code));
        if (!previous || BigInt(String(row.version)) > BigInt(String(previous.version))) latest.set(String(row.code), row);
      }
      rows = [...latest.values()].sort((a, b) => String(a.code).localeCompare(String(b.code)));
    }
    if (query.target) return managementPage(query, rows.find(row => row.id === query.target) ?? refuse("RESOURCE_NOT_FOUND", 404));
    const fingerprint = query.resource === "flags" ? state.flags.map(row => `${row.key}:${row.version}`).join("|") : "";
    const bound = `${query.actor}:${query.resource}:${fingerprint}:`;
    const offset = query.cursor ? query.cursor.startsWith(bound) ? Number(query.cursor.slice(bound.length)) : refuse("INVALID_CURSOR", 400) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) refuse("INVALID_CURSOR", 400);
    rows = rows.slice(offset);
    return managementPage(query, { items: rows.slice(0, 50), ...(rows.length > 50 ? { nextCursor: `${bound}${offset + 50}` } : {}) });
  }
  private account(state: State, id: string): Row {
    if (!MANAGEMENT_UUID.test(id)) refuse("VALIDATION_FAILED", 400);
    const account = this.store.globalAccount(id) ?? refuse("RESOURCE_NOT_FOUND", 404);
    const snapshot = state.accounts[id];
    return snapshot && BigInt(String(snapshot.version)) >= BigInt(account.version) ? snapshot : account;
  }
  execute(command: ManagementCommand): ManagementResult {
    validateManagementCommand(command);
    const wire = JSON.stringify({ path: managementPath(command), version: command.version, body: command.body });
    const fingerprint = sha256Hex(wire);
    const state = this.state();
    this.authorize(command.actor, state);
    if (!MANAGEMENT_UUID.test(command.key) || (command.action !== "CREATE_PLAN" && !managementVersion(command.version))) refuse("VALIDATION_FAILED", 400);
    const receiptKey = `${command.actor}:${command.key}`;
    const receipt = state.receipts[receiptKey];
    if (receipt) {
      if (receipt.fingerprint !== fingerprint) refuse("IDEMPOTENCY_CONFLICT");
      if (command.action === "DELETE_ACCOUNT") return managementResult(command, state.deletions[command.target]);
      return structuredClone(receipt.result);
    }
    const before = command.resource === "accounts" ? this.account(state, command.target) : null;
    const answer = this.change(state, command);
    const result = managementResult(command, answer);
    state.receipts[receiptKey] = { fingerprint, result: structuredClone(result) };
    this.save(state);
    if (command.resource === "accounts" && (command.action === "DELETE_ACCOUNT" || result.row?.version !== before?.version)) this.revoke(command.target);
    return result;
  }
  private change(state: State, c: ManagementCommand): Row {
    const body = c.body;
    const now = new Date().toISOString();
    const version = (row: Row) => { if (row.version !== c.version) refuse("VERSION_CONFLICT", 412); };
    if (c.resource === "accounts") {
      const before = this.account(state, c.target);
      if (body.confirmed !== true || typeof body.reason !== "string" || !body.reason.trim() || body.reason.includes("\0") || body.reason.length > 1000) refuse("VALIDATION_FAILED", 400);
      version(before);
      if (state.deletions[c.target]) refuse(c.action === "DELETE_ACCOUNT" ? "ACCOUNT_DELETING" : "INVALID_STATE");
      if (c.action === "DELETE_ACCOUNT") {
        if (body.expectedAccountVersion !== c.version) refuse("VALIDATION_FAILED", 400);
        if (this.companies().some(row => row.ownerId === c.target && !["DELETED", "OWNER_CANCELLED"].includes(String(row.lifecycle)))) refuse("OWNER_MEMBERSHIP_PROTECTED");
        if (before.state === "DELETED") refuse("INVALID_STATE");
        if (before.role === "GLOBAL_ADMIN" && before.state === "ACTIVE" && this.store.managementAdminCount() <= 1) refuse("LAST_ADMIN");
        const operation = { id: crypto.randomUUID(), type: "DELETE_ACCOUNT", state: "RUNNING", createdAt: now, updatedAt: now };
        state.accounts[c.target] = { ...before, state: "DELETED", version: String(BigInt(String(before.version)) + 1n) };
        this.store.applyManagementAccount(c.target, state.accounts[c.target] as { role: string; state: string; version: string });
        state.deletions[c.target] = operation;
        return operation;
      }
      if (body.action !== c.action) refuse("VALIDATION_FAILED", 400);
      const error = c.action === "BLOCK" || c.action === "UNBLOCK" ? this.store.changeGlobalAccountState(c.target, c.action)
        : c.action === "SET_USER_ROLE" || c.action === "SET_GLOBAL_ADMIN_ROLE" ? this.store.changeManagementRole(c.target, c.action === "SET_USER_ROLE" ? "USER" : "GLOBAL_ADMIN") : "VALIDATION_FAILED";
      if (error) refuse(error, error === "VALIDATION_FAILED" ? 400 : 409);
      if (c.action === "BLOCK") state.blockedFrom[c.target] = String(before.state);
      if (c.action === "UNBLOCK") delete state.blockedFrom[c.target];
      const after = this.store.globalAccount(c.target)!;
      state.accounts[c.target] = after;
      return after;
    }
    if (c.resource === "companies") {
      if (body.confirmed !== true || typeof body.enabled !== "boolean" || typeof body.reason !== "string" || !body.reason.trim() || body.reason.length > 2000 || body.reason.includes("\0")) refuse("VALIDATION_FAILED", 400);
      const before = this.companies().find(row => row.id === c.target) ?? refuse("TENANT_NOT_FOUND", 404);
      version(before);
      return this.block(c.target, body.enabled as boolean);
    }
    if (c.resource === "flags") {
      const row = state.flags.find(row => row.key === c.target) ?? refuse("RESOURCE_NOT_FOUND", 404);
      version(row);
      if (row.type === "BOOLEAN") {
        if (Object.keys(body).join() !== "booleanValue" || typeof body.booleanValue !== "boolean") refuse("VALIDATION_FAILED", 400);
      } else if (row.type === "DURATION_SECONDS") {
        if (Object.keys(body).join() !== "integerValue" || typeof body.integerValue !== "string" || !/^[1-9][0-9]*$/.test(body.integerValue) || BigInt(body.integerValue) < BigInt(String(row.minimumValue)) || BigInt(body.integerValue) > BigInt(String(row.maximumValue))) refuse("VALIDATION_FAILED", 400);
      } else refuse("INVALID_STATE");
      Object.assign(row, body, { version: String(BigInt(String(row.version)) + 1n), effectiveAt: now });
      return row;
    }
    if (c.action === "PUBLISH_PLAN") {
      const row = state.plans.find(row => row.id === c.target) ?? refuse("RESOURCE_NOT_FOUND", 404);
      version(row);
      if (body.confirmed !== true || Object.keys(body).length !== 1 || row.state !== "DRAFT") refuse("INVALID_STATE");
      row.state = "PUBLISHED";
      row.publishedAt = now;
      return row;
    }
    const price = body.price as Record<string, unknown> | undefined;
    const limits = body.limits as Record<string, unknown>[] | undefined;
    const capabilities = body.capabilities;
    if (Object.keys(body).sort().join() !== "capabilities,code,kind,limits,name,period,price" || !["FREE", "PAID"].includes(String(body.kind)) || typeof body.code !== "string" || !/^[A-Z][A-Z0-9_]{0,63}$/.test(body.code) || typeof body.name !== "string" || !body.name.trim() || [...body.name].length > 120 || !price || price.currency !== "EUR" || price.exponent !== 2 || typeof price.amountMinor !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(price.amountMinor) || BigInt(price.amountMinor) > 9223372036854775807n) refuse("VALIDATION_FAILED", 400);
    if (body.kind === "FREE" ? price!.amountMinor !== "0" || body.period !== "NONE" : BigInt(price!.amountMinor as string) <= 0n || body.period !== "CALENDAR_MONTH") refuse("VALIDATION_FAILED", 400);
    if (!Array.isArray(limits) || limits.length !== 4 || new Set(limits.map(row => row.kind)).size !== 4 || limits.some(row => !["SEAT", "PROJECT", "STORAGE_BYTES", "TASK_LIFETIME"].includes(String(row.kind)) || (row.unlimited === true ? body.kind !== "PAID" || row.kind !== "TASK_LIFETIME" || row.limit !== undefined : row.unlimited !== false || typeof row.limit !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(row.limit) || BigInt(row.limit) > 9223372036854775807n || (["SEAT", "PROJECT"].includes(String(row.kind)) && row.limit === "0")))) refuse("VALIDATION_FAILED", 400);
    if (!Array.isArray(capabilities) || capabilities.length > 100 || new Set(capabilities).size !== capabilities.length || capabilities.some(value => typeof value !== "string" || !/^[a-z][a-z0-9_.:-]{0,79}$/.test(value))) refuse("VALIDATION_FAILED", 400);
    const previous = state.plans.filter(row => row.code === body.code);
    if (previous.some(row => row.kind !== body.kind)) refuse("INVALID_STATE");
    const nextVersion = previous.reduce((max, row) => BigInt(String(row.version)) > max ? BigInt(String(row.version)) : max, 0n) + 1n;
    const row = { ...structuredClone(body), id: crypto.randomUUID(), version: String(nextVersion), state: "DRAFT" };
    state.plans.push(row);
    return row;
  }
}
