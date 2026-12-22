import { sharedMockServerStorage } from "../../test/sharedMockServerStorage";
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { TenancyUnavailableError, apiErrorFacts, refusalCode, refusalReasons, refusalViolations } from "../errors";
import type { Export } from "../tenantExports";
import { createLocalLockManager } from "../webSession";
import { MOCK_ACCOUNT_IDS, MockTaskaApi, MockTaskaStore } from "./MockTaskaApi";
import { MOCK_SERVER_KEY, MOCK_TENANT_HOOKS_KEY, MOCK_TENANT_IDS, MockTenantServer, crc32 } from "./MockTenantServer";
import { MOCK_COMPANY_ROUTES, createCompaniesMockApi } from "./mockCompanies";

/*
 * The companies mock's work export (TAS-505, api-contract-guard ruling 9,
 * docs/ai/API-DIVERGENCE.md «TAS-505»): the order of checks, the receipts,
 * the platform's flag, the content gate, the access, the lifecycle clock and
 * the archive itself — and the store staying additive on the shared record
 * (`taska.mockServer.v21` since TAS-592, v20 since TAS-531 joined v18 and v19, v19 since TAS-531, v18 since TAS-564, v17 since TAS-559, v16 since TAS-556, v15 since TAS-516, v14 since TAS-514, v13 since TAS-515, v12 since TAS-513, v11 since TAS-544, v10 since TAS-509, v9 since TAS-503, v8 since TAS-529, v7 since TAS-508; Export bumps nothing).
 */

const NW = MOCK_TENANT_IDS.northwind;
const GX = MOCK_TENANT_IDS.globex;
const IN = MOCK_TENANT_IDS.initech;
const UM = MOCK_TENANT_IDS.umbrella;
const NO_SUCH = "6f1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c";
const DAY = 24 * 60 * 60_000;

const key = () => crypto.randomUUID();
const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: unknown) => error,
  );
const facts = (error: unknown) => ({ status: apiErrorFacts(error).status, code: refusalCode(error), reasons: [...refusalReasons(error)] });
const signal = () => new AbortController().signal;

function browser() {
  const local = new MemoryStorage();
  const locks = createLocalLockManager();
  const open = (session = new MemoryStorage()) =>
    createCompaniesMockApi({ local, session, locks, events: null, latencyMs: 0, ownershipWaitMs: 25 });
  const hooks = (value: Record<string, unknown>) => local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(value));
  return { local, open, hooks };
}

async function inCompany(email: string, tenantId: string, local?: MemoryStorage) {
  const made = browser();
  const shared = local ?? made.local;
  const api = createCompaniesMockApi({ local: sharedMockServerStorage(shared), session: new MemoryStorage(), locks: createLocalLockManager(), events: null, latencyMs: 0, ownershipWaitMs: 25 });
  await api.signIn({ email, password: "x" });
  await api.enterCompany(tenantId);
  const hooks = (value: Record<string, unknown>) => shared.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(value));
  return { api, local: shared, hooks };
}

/** The server's raw routes over the same storage — for the checks the session layer never lets through. */
async function raw(local: MemoryStorage, email: string, tenantId?: string) {
  const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
  const transport = server.transport();
  const account = (await transport.startWebSession({ email, password: "x" }, key())) as { accessToken: string };
  const company = tenantId ? ((await transport.createTenantSession(account.accessToken, tenantId, key())) as { accessToken: string }) : null;
  return { transport, account: account.accessToken, company: company?.accessToken ?? null };
}

/** The stored server state, changed by `change` — the fixtures the routes cannot reach (a company deleted or closed under a session). */
function edit(local: MemoryStorage, change: (state: { tenants: Array<{ id: string; lifecycle: string; restrictions: string[] }> }) => void) {
  const state = JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}");
  change(state);
  local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
}

const storedExports = (local: MemoryStorage) => (JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}").exports ?? []) as unknown[];

describe("the routes", () => {
  it("all three are the session layer's, as for the REST leg", () => {
    for (const name of ["createTenantExport", "getTenantExport", "downloadTenantExport"] as const) expect(MOCK_COMPANY_ROUTES[name], name).toBe("session");
  });

  it("today's build's mock refuses all three without a request", async () => {
    const api = new MockTaskaApi();
    await expect(api.createTenantExport(NW, { includeAttachments: false }, key())).rejects.toBeInstanceOf(TenancyUnavailableError);
    await expect(api.getTenantExport(NW, NO_SUCH)).rejects.toBeInstanceOf(TenancyUnavailableError);
    await expect(api.downloadTenantExport(NW, NO_SUCH)).rejects.toBeInstanceOf(TenancyUnavailableError);
  });

  it("stays additive on taska.mockServer.v21: a record without the exports reads them as none, and takes one", async () => {
    expect(MOCK_SERVER_KEY).toBe("taska.mockServer.v21");
    const { api, local } = await inCompany("anna@example.com", NW);
    edit(local, (state) => {
      delete (state as Record<string, unknown>).exports;
      delete (state as Record<string, unknown>).exportReceipts;
    });
    const made = await api.createTenantExport(NW, { includeAttachments: false }, key());
    expect(made).toMatchObject({ tenantId: NW, state: "QUEUED" });
    expect(storedExports(local)).toHaveLength(1);
    expect(JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}").v).toBe(20);
  });

  it("a v20 record another branch's build wrote — tenants, but a required store missing or misshapen — is read as absent and reseeded", async () => {
    const cases: ReadonlyArray<readonly [string | null, unknown]> = [
      [null, undefined],
      ["activity", undefined],
      ["activity", {}],
      ["memberships", undefined],
      ["access", []],
      ["lifetimeApplied", null],
    ];
    for (const [store, value] of cases) {
      const { local } = browser();
      await raw(local, "anna@example.com");
      // A record in every other respect this version's — marked by a renamed company and a stray export — so only `store` decides; the control (`null`) changes none and is kept.
      edit(local, (state) => {
        const record = state as unknown as Record<string, unknown> & { tenants: Array<{ id: string; name: string }> };
        record.tenants.find((tenant) => tenant.id === NW)!.name = "Foreign";
        record.exports = [{ id: "foreign-export" }];
        if (store === null) return;
        if (value === undefined) delete record[store];
        else record[store] = value;
      });
      const label = store ?? "control";
      await raw(local, "anna@example.com");
      const saved = JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}");
      const name = (saved.tenants as Array<{ id: string; name: string }>).find((tenant) => tenant.id === NW)?.name;
      if (store === null) {
        expect(name, label).toBe("Foreign");
        expect(saved.exports, label).toEqual([{ id: "foreign-export" }]);
        continue;
      }
      expect(name, label).not.toBe("Foreign");
      expect(Array.isArray(saved.activity) && saved.activity.length > 0, label).toBe(true);
      expect(saved.exports, label).toEqual([]);
    }
  });

  it("TAS-503's three stores arrived with the v9 bump, TAS-509's two with v10 and TAS-544's one with v11, TAS-513's four with v12, TAS-515's one with v13, TAS-514's two with v14 and TAS-516's three with v15 (v16, v17 and v18 added none) and TAS-531's one with v19 (v20 joined v18 and v19 and added none): a v20 record lacking or misshaping any of them is another build's, and is reseeded", async () => {
    const cases: ReadonlyArray<readonly [string, unknown]> = [
      ["accounts", undefined],
      ["accounts", {}],
      ["granted", undefined],
      ["granted", {}],
      ["inviteReceipts", undefined],
      ["inviteReceipts", []],
      ["personalTokens", undefined],
      ["personalTokens", {}],
      ["connections", undefined],
      ["connections", {}],
      ["oauthGrants", undefined],
      ["oauthGrants", {}],
      ["invoices", undefined],
      ["invoices", {}],
      ["invoiceSeq", undefined],
      ["invoiceSeq", "1009"],
      ["checkouts", undefined],
      ["checkouts", {}],
      ["checkoutReceipts", undefined],
      ["checkoutReceipts", []],
      ["billingReceipts", undefined],
      ["billingReceipts", []],
      ["wireReceipts", undefined],
      ["wireReceipts", {}],
      ["refunds", undefined],
      ["refunds", {}],
      ["paymentFacts", undefined],
      ["paymentFacts", {}],
      ["periods", undefined],
      ["periods", {}],
      ["disputes", undefined],
      ["disputes", {}],
      ["projectDeletions", undefined],
      ["projectDeletions", {}],
    ];
    for (const [store, value] of cases) {
      const { local } = browser();
      await raw(local, "anna@example.com");
      edit(local, (state) => {
        const record = state as unknown as Record<string, unknown> & { tenants: Array<{ id: string; name: string }> };
        record.tenants.find((tenant) => tenant.id === NW)!.name = "Foreign";
        if (value === undefined) delete record[store];
        else record[store] = value;
      });
      const label = `${store}: ${JSON.stringify(value ?? "missing")}`;
      await raw(local, "anna@example.com");
      const saved = JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}");
      expect((saved.tenants as Array<{ id: string; name: string }>).find((tenant) => tenant.id === NW)?.name, label).not.toBe("Foreign");
      expect([saved.accounts, saved.granted, saved.inviteReceipts, saved.oauthGrants], label).toEqual([[], [], {}, []]);
      // TAS-509's seed again: Anna's four tokens and three connections.
      expect([saved.personalTokens?.length, saved.connections?.length], label).toEqual([4, 3]);
      // TAS-513's seed again: the fixture invoices, their sequence, and no checkout yet.
      expect(Array.isArray(saved.invoices) && saved.invoices.length > 0, label).toBe(true);
      expect([typeof saved.invoiceSeq, saved.checkouts, saved.checkoutReceipts], label).toEqual(["number", [], {}]);
      // TAS-515's store, empty again.
      expect(saved.billingReceipts, label).toEqual({});
      // TAS-514's seed again: Cyberdyne's two receipts and its one refund — and TAS-516's declined full refund of Soylent's.
      expect([saved.wireReceipts?.length, saved.refunds?.length], label).toEqual([2, 2]);
      // TAS-516's seed again: the three payment facts and their periods (Cyberdyne's one, Soylent's two), Soylent's two disputes.
      expect([saved.paymentFacts?.length, saved.periods?.length, saved.disputes?.length], label).toEqual([3, 3, 2]);
      // TAS-531's store, empty again.
      expect(saved.projectDeletions, label).toEqual([]);
    }
  });
});

describe("the order of checks (ruling 9)", () => {
  it("session, TENANT_REQUIRED, the hook, the ids, the company, its lifecycle, the caller — in that order, for all three", async () => {
    const { local } = browser();
    const { transport, account, company } = await raw(local, "anna@example.com", NW);
    const routes = {
      createTenantExport: (bearer: string | null, tenantId: string) => transport.createTenantExport(bearer, tenantId, { includeAttachments: false }, key()),
      getTenantExport: (bearer: string | null, tenantId: string, exportId = NO_SUCH) => transport.getTenantExport(bearer, tenantId, exportId, signal()),
      downloadTenantExport: (bearer: string | null, tenantId: string, exportId = NO_SUCH) => transport.downloadTenantExport(bearer, tenantId, exportId, signal()),
    };
    for (const [name, route] of Object.entries(routes)) {
      expect(facts(await caught(route(null, NW))), name).toMatchObject({ status: 401, code: "AUTHENTICATION_REQUIRED" });
      expect(facts(await caught(route("not-a-token", NW))), name).toMatchObject({ status: 401 });
      expect(facts(await caught(route(account, NW))), name).toMatchObject({ status: 400, code: "TENANT_REQUIRED" });
      local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ refuseNext: { [name]: { status: 503, code: "DEPENDENCY_UNAVAILABLE" } } }));
      expect(facts(await caught(route(company, "not-a-uuid"))), name).toMatchObject({ status: 503, code: "DEPENDENCY_UNAVAILABLE" });
      expect(facts(await caught(route(company, "not-a-uuid"))), name).toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
      expect(facts(await caught(route(company, GX))), name).toMatchObject({ status: 403, code: "TENANT_MISMATCH" });
    }
    expect(facts(await caught(routes.getTenantExport(company, NW, "export-1")))).toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
    expect(facts(await caught(routes.downloadTenantExport(company, NW, "export-1")))).toMatchObject({ status: 400, code: "VALIDATION_FAILED" });

    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ suspend: [{ tenantId: NW, userId: MOCK_ACCOUNT_IDS.anna }] }));
    for (const [name, route] of Object.entries(routes)) {
      expect(facts(await caught(route(company, NW))), name).toMatchObject({ status: 403, code: "MEMBERSHIP_INACTIVE" });
    }
    local.removeItem(MOCK_TENANT_HOOKS_KEY);
    edit(local, (state) => {
      const northwind = state.tenants.find((item) => item.id === NW);
      if (northwind) northwind.lifecycle = "AUTO_CLOSED";
    });
    for (const [name, route] of Object.entries(routes)) {
      expect(facts(await caught(route(company, NW))), name).toMatchObject({ status: 409, code: "INVALID_STATE" });
    }
    edit(local, (state) => {
      const northwind = state.tenants.find((item) => item.id === NW);
      if (northwind) northwind.lifecycle = "DELETED";
    });
    for (const [name, route] of Object.entries(routes)) {
      expect(facts(await caught(route(company, NW))), name).toMatchObject({ status: 404, code: "TENANT_NOT_FOUND" });
    }
  });

  it("the read and the download find only the caller's own export: another's is the same 404 as none", async () => {
    const anna = await inCompany("anna@example.com", NW);
    const made = await anna.api.createTenantExport(NW, { includeAttachments: false }, key());
    const tom = await inCompany("tom@example.com", NW, anna.local);
    expect(facts(await caught(tom.api.getTenantExport(NW, made.id)))).toMatchObject({ status: 404, code: "RESOURCE_NOT_FOUND" });
    expect(facts(await caught(tom.api.downloadTenantExport(NW, made.id)))).toMatchObject({ status: 404, code: "RESOURCE_NOT_FOUND" });
    expect(facts(await caught(anna.api.getTenantExport(NW, NO_SUCH)))).toMatchObject({ status: 404, code: "RESOURCE_NOT_FOUND" });
  });
});

describe("creating (D168/D169, D101)", () => {
  it("every ACTIVE member may — an admin's and a member's alike, nothing of the scope on the wire", async () => {
    const { api, local } = await inCompany("sofia@example.com", NW);
    const made = await api.createTenantExport(NW, { includeAttachments: true }, key());
    expect(Object.keys(made).sort()).toEqual(["createdAt", "expiresAt", "id", "sizeBytes", "state", "tenantId"]);
    expect(made).toMatchObject({ tenantId: NW, state: "QUEUED", expiresAt: null, sizeBytes: null });
    expect(made.createdAt).toMatch(/Z$/);
    const stored = storedExports(local) as Array<{ scope: string; includeAttachments: boolean; actorId: string }>;
    expect(stored).toEqual([expect.objectContaining({ scope: "PERMITTED_PROJECTS", includeAttachments: true, actorId: MOCK_ACCOUNT_IDS.sofia })]);
    const anna = await inCompany("anna@example.com", NW, local);
    await anna.api.createTenantExport(NW, { includeAttachments: false }, key());
    expect((storedExports(local) as Array<{ scope: string }>).map((item) => item.scope)).toEqual(["PERMITTED_PROJECTS", "COMPANY"]);
  });

  it("the same key and body replay the export as it now is; another body is 409; a key that is no UUID is 400", async () => {
    const { api, local, hooks } = await inCompany("anna@example.com", NW);
    hooks({ exportStepMs: 1000 });
    const sent = key();
    const first = await api.createTenantExport(NW, { includeAttachments: false }, sent);
    hooks({ exportStepMs: 1000, clockOffsetMs: 1500 });
    const again = await api.createTenantExport(NW, { includeAttachments: false }, sent);
    expect(again).toMatchObject({ id: first.id, state: "RUNNING" });
    expect(storedExports(local)).toHaveLength(1);
    expect(facts(await caught(api.createTenantExport(NW, { includeAttachments: true }, sent)))).toMatchObject({ status: 409, code: "IDEMPOTENCY_CONFLICT" });
    expect(facts(await caught(api.createTenantExport(NW, { includeAttachments: false }, "not-a-key")))).toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
  });

  it("the flag off refuses a new one 403 CAPABILITY_DISABLED without reasons — after the receipt, so an accepted one still answers", async () => {
    const { api, hooks } = await inCompany("anna@example.com", NW);
    const accepted = key();
    const first = await api.createTenantExport(NW, { includeAttachments: false }, accepted);
    hooks({ exportEnabled: false });
    expect(facts(await caught(api.createTenantExport(NW, { includeAttachments: false }, key())))).toEqual({
      status: 403,
      code: "CAPABILITY_DISABLED",
      reasons: [],
    });
    await expect(api.createTenantExport(NW, { includeAttachments: false }, accepted)).resolves.toMatchObject({ id: first.id });
    // Reads ignore it.
    await expect(api.getTenantExport(NW, first.id)).resolves.toMatchObject({ id: first.id });
  });

  it("a body that is not the blueprint's is 400 with a violation", async () => {
    const { local } = browser();
    const { transport, company } = await raw(local, "anna@example.com", NW);
    const error = await caught(transport.createTenantExport(company, NW, { includeAttachments: "yes" } as never, key()));
    expect(facts(error)).toMatchObject({ status: 400, code: "VALIDATION_FAILED" });
    expect(refusalViolations(error)).toEqual([expect.objectContaining({ field: "includeAttachments" })]);
  });

  it("a lost create is committed, and the same key replays it", async () => {
    const { api, local, hooks } = await inCompany("anna@example.com", NW);
    hooks({ loseAnswer: ["createTenantExport"] });
    const sent = key();
    expect(apiErrorFacts(await caught(api.createTenantExport(NW, { includeAttachments: false }, sent))).status).toBeNull();
    expect(storedExports(local)).toHaveLength(1);
    const replayed = await api.createTenantExport(NW, { includeAttachments: false }, sent);
    expect(storedExports(local)).toHaveLength(1);
    expect((storedExports(local)[0] as { id: string }).id).toBe(replayed.id);
  });
});

describe("the content gate (ruling 9, D174)", () => {
  it("a pause leaves export open while project reading is; closed, all three are 403 CAPABILITY_DISABLED with only the pause", async () => {
    const { api, hooks } = await inCompany("anna@example.com", IN);
    const made = await api.createTenantExport(IN, { includeAttachments: false }, key());
    hooks({ contentReadUnderRestriction: false });
    const create = await caught(api.createTenantExport(IN, { includeAttachments: false }, key()));
    expect(facts(create)).toEqual({ status: 403, code: "CAPABILITY_DISABLED", reasons: ["OWNER_PAUSE"] });
    expect(facts(await caught(api.getTenantExport(IN, made.id)))).toEqual({ status: 403, code: "CAPABILITY_DISABLED", reasons: ["OWNER_PAUSE"] });
    expect(facts(await caught(api.downloadTenantExport(IN, made.id)))).toEqual({ status: 403, code: "CAPABILITY_DISABLED", reasons: ["OWNER_PAUSE"] });
  });

  it("the denying reasons only — never the financial ones beside them", async () => {
    const { api, local, hooks } = await inCompany("anna@example.com", IN);
    const made = await api.createTenantExport(IN, { includeAttachments: false }, key());
    edit(local, (state) => {
      const initech = state.tenants.find((item) => item.id === IN);
      if (initech) initech.restrictions = ["PLATFORM_BLOCK", "OWNER_PAUSE", "PAYMENT_DISPUTE"];
    });
    hooks({ contentReadUnderRestriction: false });
    expect(refusalReasons(await caught(api.getTenantExport(IN, made.id)))).toEqual(["PLATFORM_BLOCK", "OWNER_PAUSE"]);
  });

  it("before the first payment, never: 403 CAPABILITY_DISABLED with PENDING_FIRST_PAYMENT, whatever the read flag", async () => {
    const { local } = browser();
    const { transport, company } = await raw(local, "tom@example.com", MOCK_TENANT_IDS.stark);
    expect(facts(await caught(transport.createTenantExport(company, MOCK_TENANT_IDS.stark, { includeAttachments: false }, key())))).toEqual({
      status: 403,
      code: "CAPABILITY_DISABLED",
      reasons: ["PENDING_FIRST_PAYMENT"],
    });
  });
});

describe("the access (ruling 9, D169)", () => {
  it("`exportAccessLost` refuses the read and the download 403 SCOPE_DENIED", async () => {
    const { api, hooks } = await inCompany("anna@example.com", NW);
    hooks({ exportStepMs: 0 });
    const made = await api.createTenantExport(NW, { includeAttachments: false }, key());
    hooks({ exportStepMs: 0, exportAccessLost: [made.id] });
    expect(facts(await caught(api.getTenantExport(NW, made.id)))).toMatchObject({ status: 403, code: "SCOPE_DENIED" });
    expect(facts(await caught(api.downloadTenantExport(NW, made.id)))).toMatchObject({ status: 403, code: "SCOPE_DENIED" });
  });

  it("a company-wide export of an admin demoted since is 403 SCOPE_DENIED; a member's own is not", async () => {
    const priya = await inCompany("priya@example.com", UM);
    const wide = await priya.api.createTenantExport(UM, { includeAttachments: false }, key());
    await expect(priya.api.getTenantExport(UM, wide.id)).resolves.toMatchObject({ id: wide.id });
    const tom = await inCompany("tom@example.com", UM, priya.local);
    const members = await tom.api.listTenantMembers(UM);
    const row = members.items.find((item) => item.userId === MOCK_ACCOUNT_IDS.priya);
    if (!row?.version) throw new Error("Priya is in Umbrella");
    await tom.api.setTenantMemberRole(UM, MOCK_ACCOUNT_IDS.priya, "MEMBER", row.version, key());
    expect(facts(await caught(priya.api.getTenantExport(UM, wide.id)))).toMatchObject({ status: 403, code: "SCOPE_DENIED" });
    const own = await priya.api.createTenantExport(UM, { includeAttachments: false }, key());
    await expect(priya.api.getTenantExport(UM, own.id)).resolves.toMatchObject({ id: own.id });
  });
});

describe("the clock (D143)", () => {
  it("QUEUED for a step, RUNNING for another, then READY with a fixed expiry; sizeBytes and the path only while READY", async () => {
    const { api, local, hooks } = await inCompany("anna@example.com", NW);
    hooks({ exportStepMs: 1000, exportTtlMs: 60_000 });
    const made = await api.createTenantExport(NW, { includeAttachments: false }, key());
    expect(made.state).toBe("QUEUED");
    hooks({ exportStepMs: 1000, exportTtlMs: 60_000, clockOffsetMs: 1100 });
    expect((await api.getTenantExport(NW, made.id)).state).toBe("RUNNING");
    hooks({ exportStepMs: 1000, exportTtlMs: 60_000, clockOffsetMs: 2100 });
    const ready = await api.getTenantExport(NW, made.id);
    const created = Date.parse(made.createdAt ?? "");
    expect(ready).toMatchObject({ state: "READY", expiresAt: new Date(created + 2000 + 60_000).toISOString() });
    expect(ready.sizeBytes).toMatch(/^[1-9][0-9]*$/);
    const wire = (JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}").exports as Array<{ readyAt: string }>)[0];
    expect(wire.readyAt).toBe(new Date(created + 2000).toISOString());
    // The expiry never moves: not by a read, a download, or a later TTL.
    hooks({ exportStepMs: 1000, exportTtlMs: DAY, clockOffsetMs: 2100 });
    await api.downloadTenantExport(NW, made.id);
    expect((await api.getTenantExport(NW, made.id)).expiresAt).toBe(ready.expiresAt);
    // From `expiresAt` it reads EXPIRED, keeps the date, drops the size; the content is 404.
    hooks({ exportStepMs: 1000, clockOffsetMs: 2000 + 60_000 + 1 });
    const expired = await api.getTenantExport(NW, made.id);
    expect(expired).toMatchObject({ state: "EXPIRED", expiresAt: ready.expiresAt, sizeBytes: null });
    expect(facts(await caught(api.downloadTenantExport(NW, made.id)))).toMatchObject({ status: 404, code: "RESOURCE_NOT_FOUND" });
  });

  it("`exportOutcome: FAILED` ends it FAILED, with no expiry and no size; an unfinished one's content is 404", async () => {
    const { api, hooks } = await inCompany("anna@example.com", NW);
    hooks({ exportStepMs: 1000, exportOutcome: "FAILED" });
    const made = await api.createTenantExport(NW, { includeAttachments: false }, key());
    expect(facts(await caught(api.downloadTenantExport(NW, made.id)))).toMatchObject({ status: 404, code: "RESOURCE_NOT_FOUND" });
    hooks({ exportStepMs: 1000, exportOutcome: "FAILED", clockOffsetMs: 2500 });
    expect(await api.getTenantExport(NW, made.id)).toMatchObject({ state: "FAILED", expiresAt: null, sizeBytes: null });
  });

  it("the raw answer carries `downloadPath` while READY — the client keeps nothing of it", async () => {
    const { local } = browser();
    local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify({ exportStepMs: 0 }));
    const { transport, company } = await raw(local, "anna@example.com", NW);
    const made = (await transport.createTenantExport(company, NW, { includeAttachments: false }, key())) as Record<string, unknown>;
    expect(made).toMatchObject({ state: "READY", downloadPath: `/api/v1/tenants/${NW}/exports/${String(made.id)}/content` });
    expect(made).not.toHaveProperty("scope");
    expect(made).not.toHaveProperty("includeAttachments");
  });
});

describe("the archive", () => {
  async function readyExport(setup: Record<string, unknown> = {}) {
    const context = await inCompany("anna@example.com", NW);
    context.hooks({ exportStepMs: 0, ...setup });
    const made: Export = await context.api.createTenantExport(NW, { includeAttachments: true }, key());
    return { ...context, made };
  }

  it("is a valid stored zip holding manifest.json, its CRC right, as long as sizeBytes says", async () => {
    const { api, made } = await readyExport();
    const blob = await api.downloadTenantExport(NW, made.id);
    expect(blob.type).toBe("application/zip");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(String(bytes.length)).toBe(made.sizeBytes);
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0);
    const nameLength = view.getUint16(26, true);
    const size = view.getUint32(18, true);
    const name = new TextDecoder().decode(bytes.subarray(30, 30 + nameLength));
    const data = bytes.subarray(30 + nameLength, 30 + nameLength + size);
    expect(name).toBe("manifest.json");
    expect(view.getUint32(14, true)).toBe(crc32(data));
    expect(JSON.parse(new TextDecoder().decode(data))).toMatchObject({ format: "JSON_ZIP", exportId: made.id, tenantId: NW, includeAttachments: true });
    const end = bytes.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(1);
    expect(view.getUint32(view.getUint32(end + 16, true), true)).toBe(0x02014b50);
  });

  it("CRC-32 is the standard one", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("the flag off does not stop a ready one's download (D101)", async () => {
    const { api, hooks, made } = await readyExport();
    hooks({ exportStepMs: 0, exportEnabled: false });
    await expect(api.downloadTenantExport(NW, made.id)).resolves.toBeInstanceOf(Blob);
  });

  it("`delayMs` is spent sending it — half the bytes half-way — and Cancel stops it with an AbortError", async () => {
    const { api, made } = await readyExport({ delayMs: { downloadTenantExport: 40 } });
    const heard: number[] = [];
    await api.downloadTenantExport(NW, made.id, { onProgress: (received) => heard.push(received) });
    const size = Number(made.sizeBytes);
    expect(heard).toEqual([Math.floor(size / 2), size]);
    const cancel = new AbortController();
    const out = api.downloadTenantExport(NW, made.id, { signal: cancel.signal });
    cancel.abort();
    const error = await caught(out);
    expect(error).toMatchObject({ name: "AbortError" });
    expect(apiErrorFacts(error).status).toBeNull();
  });

  it("`loseAnswer` cuts the body: no status, as no answer has; the next one arrives", async () => {
    const { api, hooks, made } = await readyExport();
    hooks({ exportStepMs: 0, loseAnswer: ["downloadTenantExport"] });
    expect(apiErrorFacts(await caught(api.downloadTenantExport(NW, made.id))).status).toBeNull();
    await expect(api.downloadTenantExport(NW, made.id)).resolves.toBeInstanceOf(Blob);
  });

  it("`loseAnswer` takes the read too", async () => {
    const { api, hooks, made } = await readyExport();
    hooks({ exportStepMs: 0, loseAnswer: ["getTenantExport"] });
    expect(apiErrorFacts(await caught(api.getTenantExport(NW, made.id))).status).toBeNull();
    await expect(api.getTenantExport(NW, made.id)).resolves.toMatchObject({ id: made.id });
  });
});
