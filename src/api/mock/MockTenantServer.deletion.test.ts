import { sharedMockServerStorage } from "../../test/sharedMockServerStorage";
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { isAccountDeleting } from "../accountDeletion";
import { WorkspaceClosedError, apiErrorFacts, refusalCode, refusalViolations } from "../errors";
import type { TaskaApi } from "../TaskaApi";
import { WebSessionClient, createLocalLockManager } from "../webSession";
import { MOCK_ACCOUNT_IDS } from "./MockTaskaApi";
import {
  MOCK_ACCOUNTS_KEY,
  MOCK_COMPANIES_ACCOUNTS,
  MOCK_MAILBOX_KEY,
  MOCK_SERVER_KEY,
  MOCK_TENANT_HOOKS_KEY,
  MOCK_TENANT_IDS,
  MOCK_TENANT_PROJECT_IDS,
  MockTenantServer,
  type MockMailboxEntry,
} from "./MockTenantServer";
import { MOCK_COMPANY_ROUTES, createCompaniesMockApi } from "./mockCompanies";
import { MockTaskaStore } from "./MockTaskaApi";

/*
 * The companies mock's account deletion (TAS-508, api-contract-guard §4, B5,
 * N3; TAS-559 guard 3.8 at develop `270ac16d`): who is blocked and how they
 * get out, the channels, the purpose-bound code, the checks in their order,
 * the replay keyed on the bearer, and what the 202 takes — every one of them
 * the mock's answer where the gateway is not run (docs/ai/API-DIVERGENCE.md
 * «TAS-508», «TAS-559»).
 */

const DANA = MOCK_COMPANIES_ACCOUNTS.dana;
const PIED = MOCK_TENANT_IDS.piedPiper;
const ids = MOCK_TENANT_IDS;

function browser() {
  const local = new MemoryStorage();
  const locks = createLocalLockManager();
  const open = () => createCompaniesMockApi({ local: sharedMockServerStorage(local), session: new MemoryStorage(), locks, events: null, latencyMs: 0, ownershipWaitMs: 25 });
  return { local, open };
}

const mailbox = (local: MemoryStorage): MockMailboxEntry[] => JSON.parse(local.getItem(MOCK_MAILBOX_KEY) ?? "[]") as MockMailboxEntry[];
const lastCode = (local: MemoryStorage, kind: MockMailboxEntry["kind"]) => mailbox(local).filter((entry) => entry.kind === kind).at(-1);
const hooks = (local: MemoryStorage, value: Record<string, unknown>) => local.setItem(MOCK_TENANT_HOOKS_KEY, JSON.stringify(value));
const key = () => crypto.randomUUID();

const caught = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: unknown) => error,
  );

const facts = (error: unknown) => ({ status: apiErrorFacts(error).status, code: refusalCode(error) });

async function signedIn(api: TaskaApi, email: string) {
  await api.signIn({ email, password: "mock-accepts-anything" });
  return api;
}

/** A minute and a second on the lifecycle clock, so another challenge is not 429 (TAS-559). */
let ahead = 0;
const minuteLater = (local: MemoryStorage) => {
  ahead += 61_000;
  hooks(local, { clockOffsetMs: ahead });
};

/** Dana's code, sent and read from the stand-in inbox. */
async function deletionCode(api: TaskaApi, local: MemoryStorage, channel: "EMAIL" | "TELEGRAM" = "EMAIL") {
  const challenge = await api.createAccountDeletionChallenge(channel, key());
  const mail = lastCode(local, "ACCOUNT_DELETION_CODE");
  return { challenge, code: mail?.code ?? "" };
}

describe("the three routes", () => {
  it("are the session layer's, and the server's record is v21 — v7 re-seeded for Pied Piper (TAS-508, main's v6 + 1), v8 for the deleted account (TAS-529), v9 for TAS-503's invitations, v10 for TAS-509's tokens and connections, v11 for TAS-544's approvals of apps' connections, v12 for TAS-513's invoices and checkouts, v13 for TAS-515's subscription commands' receipts, v14 for TAS-514's bank receipts and refunds, v15 for TAS-516's payment facts, paid periods and disputes, v16 for TAS-556's announced terms and two-field approvals, v17 for TAS-559's sessions' assurance, v18 for TAS-564's invitations (lastSentAt, names on grants, the resend cooldown), v19 for TAS-531's project deletions, v20 joining v18 and v19, v21 for TAS-592 (no new store)", () => {
    for (const name of ["getAccountDeletionPrerequisites", "createAccountDeletionChallenge", "deleteAccount"] as const) {
      expect(MOCK_COMPANY_ROUTES[name], name).toBe("session");
    }
    expect(MOCK_SERVER_KEY).toBe("taska.mockServer.v21");
    expect(MOCK_ACCOUNTS_KEY).toBe("taska.mockAccounts.v1");
  });
});

describe("the prerequisites (TAS-559 guard 3.8a: owners in any lifecycle but DELETED and OWNER_CANCELLED, the only active admin)", () => {
  it("Anna owns Northwind and is its only active admin — both lists, one company twice, named, with its ways out and the channel", async () => {
    const { open } = browser();
    const api = await signedIn(open(), "anna@example.com");
    expect(await api.getAccountDeletionPrerequisites()).toEqual({
      allowed: false,
      ownedTenantIds: [ids.northwind],
      lastAdminTenantIds: [ids.northwind],
      policyReady: true,
      ownedTenantCount: "1",
      lastAdminTenantCount: "1",
      hasMore: false,
      reason: "OWNER_MEMBERSHIP_PROTECTED",
      channels: [{ channel: "EMAIL", maskedDestination: "a***@example.com" }],
      ownedTenants: [{ id: ids.northwind, name: "Northwind", lifecycle: "ACTIVE", resolutions: ["TRANSFER", "DELETE"] }],
      lastAdminTenants: [{ id: ids.northwind, name: "Northwind" }],
    });
  });

  it("Tom: owned in id order, Wayne's cancelled creation no longer counted; each company's way out by its lifecycle", async () => {
    const { open } = browser();
    const api = await signedIn(open(), "tom@example.com");
    const answer = await api.getAccountDeletionPrerequisites();
    // TAS-514's Cyberdyne Systems and TAS-516's Soylent Corp are Tom's too, Priya their second admin.
    expect(answer.ownedTenantIds).toEqual([ids.umbrella, ids.massive, ids.stark, ids.cyberdyne, ids.soylent]);
    expect(answer.lastAdminTenantIds).toEqual([ids.massive, ids.stark]);
    expect([answer.ownedTenantCount, answer.lastAdminTenantCount, answer.allowed, answer.reason]).toEqual([
      "5",
      "2",
      false,
      "OWNER_MEMBERSHIP_PROTECTED",
    ]);
    expect(answer.ownedTenants.map((tenant) => tenant.id)).toEqual(answer.ownedTenantIds);
    for (const tenant of answer.ownedTenants) {
      const expected =
        tenant.lifecycle === "DELETING"
          ? ["WAIT_FOR_DELETION"]
          : tenant.lifecycle === "PROVISIONING" || tenant.lifecycle === "AWAITING_PAYMENT" || tenant.lifecycle === "AUTO_CLOSED"
            ? ["CANCEL_CREATION"]
            : ["TRANSFER", "DELETE"];
      expect(tenant.resolutions, `${tenant.name} ${tenant.lifecycle}`).toEqual(expected);
    }
    // Stark awaits its first payment: its creation is what is cancelled.
    expect(answer.ownedTenants.find((tenant) => tenant.id === ids.stark)?.resolutions).toEqual(["CANCEL_CREATION"]);
  });

  it("Sofia's deleted Vandelay does not count; Nina, in no company, and Dana, a plain member, may delete", async () => {
    const { open } = browser();
    const sofia = await signedIn(open(), "sofia@example.com");
    expect((await sofia.getAccountDeletionPrerequisites()).ownedTenantIds).toEqual([ids.initech]);
    for (const email of ["nina@example.com", DANA.email]) {
      const api = await signedIn(open(), email);
      expect(await api.getAccountDeletionPrerequisites()).toMatchObject({ allowed: true, policyReady: true, ownedTenantCount: "0", lastAdminTenantCount: "0" });
    }
  });

  it("the hooks: not provisioned — policyReady and allowed false; already being deleted — ACCOUNT_DELETING, nothing counted", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), "nina@example.com");
    hooks(local, { accountDeletionPolicyReady: false });
    // develop 55021b13: an account that could have been deleted says why it can't.
    expect(await api.getAccountDeletionPrerequisites()).toMatchObject({
      allowed: false,
      policyReady: false,
      ownedTenantCount: "0",
      reason: "POLICY_NOT_CONFIGURED",
    });
    // Configured, but no offered channel ready: not ready either (`policyReady` is any channel ready).
    hooks(local, { accountDeletionChannelsNotReady: ["EMAIL"] });
    expect(await api.getAccountDeletionPrerequisites()).toMatchObject({ allowed: false, policyReady: false, reason: "POLICY_NOT_CONFIGURED" });
    hooks(local, { accountDeletionChannels: ["EMAIL", "TELEGRAM"], accountDeletionChannelsNotReady: ["EMAIL"] });
    expect(await api.getAccountDeletionPrerequisites()).toMatchObject({ allowed: true, policyReady: true, reason: null });
    hooks(local, { accountDeletionAllowed: false });
    expect(await api.getAccountDeletionPrerequisites()).toMatchObject({
      allowed: false,
      policyReady: true,
      ownedTenantCount: "0",
      reason: "ACCOUNT_DELETING",
    });
    // An owner under way: nothing counted, nothing named.
    const anna = await signedIn(open(), "anna@example.com");
    expect(await anna.getAccountDeletionPrerequisites()).toMatchObject({
      ownedTenantCount: "0",
      lastAdminTenantCount: "0",
      ownedTenantIds: [],
      ownedTenants: [],
      lastAdminTenants: [],
      reason: "ACCOUNT_DELETING",
    });
    hooks(local, { accountDeletionAllowed: false, accountDeletionReason: "INVALID_STATE" });
    expect(await api.getAccountDeletionPrerequisites()).toMatchObject({ allowed: false, reason: "INVALID_STATE" });
  });

  it("the channels: EMAIL by default; TELEGRAM with no mask under the hook (develop 55021b13); none ready — not ready (13e240d2, TAS-564 B10)", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), "nina@example.com");
    expect((await api.getAccountDeletionPrerequisites()).channels).toEqual([{ channel: "EMAIL", maskedDestination: "n***@example.com" }]);
    hooks(local, { accountDeletionChannels: ["TELEGRAM", "EMAIL"] });
    expect((await api.getAccountDeletionPrerequisites()).channels).toEqual([
      { channel: "EMAIL", maskedDestination: "n***@example.com" },
      { channel: "TELEGRAM", maskedDestination: null },
    ]);
    // Only ready channels are listed; none listed is `policyReady: false`, never «allowed, no channel».
    hooks(local, { accountDeletionChannels: ["TELEGRAM", "EMAIL"], accountDeletionChannelsNotReady: ["EMAIL"] });
    expect((await api.getAccountDeletionPrerequisites()).channels).toEqual([{ channel: "TELEGRAM", maskedDestination: null }]);
    hooks(local, { accountDeletionChannels: [] });
    expect(await api.getAccountDeletionPrerequisites()).toMatchObject({ allowed: false, policyReady: false, channels: [], reason: "POLICY_NOT_CONFIGURED" });
  });
});

describe("the challenge (B5b; TAS-559 guard 3.8b)", () => {
  it("a DELETE_ACCOUNT challenge to the account's own address; the code in the inbox, only its digest in the record", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), DANA.email);
    const { challenge, code } = await deletionCode(api, local);
    expect(challenge).toMatchObject({ delivery: "EMAIL", maskedDestination: "d***@example.com" });
    expect(lastCode(local, "ACCOUNT_DELETION_CODE")).toMatchObject({ to: DANA.email, challengeId: challenge.challengeId });
    expect(code).toMatch(/^[0-9]{8}$/);
    expect(local.getItem(MOCK_ACCOUNTS_KEY)).not.toContain(code);
  });

  it("an owner is 409 OWNER_MEMBERSHIP_PROTECTED first, a last admin 409 LAST_ADMIN, the unprovisioned 503 POLICY_NOT_CONFIGURED, one under way 409 ACCOUNT_DELETING", async () => {
    const { local, open } = browser();
    const anna = await signedIn(open(), "anna@example.com");
    expect(facts(await caught(anna.createAccountDeletionChallenge("EMAIL", key())))).toEqual({ status: 409, code: "OWNER_MEMBERSHIP_PROTECTED" });
    const nina = await signedIn(open(), "nina@example.com");
    hooks(local, { accountDeletionPolicyReady: false });
    const unprovisioned = await caught(nina.createAccountDeletionChallenge("EMAIL", key()));
    expect(facts(unprovisioned)).toEqual({ status: 503, code: "POLICY_NOT_CONFIGURED" });
    expect(apiErrorFacts(unprovisioned).details).toMatchObject({ code: "POLICY_NOT_CONFIGURED", outcome: "NOT_APPLIED" });
    hooks(local, { accountDeletionAllowed: false });
    expect(facts(await caught(nina.createAccountDeletionChallenge("EMAIL", key())))).toEqual({ status: 409, code: "ACCOUNT_DELETING" });
    hooks(local, { accountDeletionAllowed: false, accountDeletionReason: "INVALID_STATE" });
    expect(facts(await caught(nina.createAccountDeletionChallenge("EMAIL", key())))).toEqual({ status: 409, code: "INVALID_STATE" });
    expect(mailbox(local)).toEqual([]);
  });

  it("a channel not ready is 503 POLICY_NOT_CONFIGURED, NOT_APPLIED, for that channel alone (§4.56 S6)", async () => {
    const { local, open } = browser();
    const dana = await signedIn(open(), DANA.email);
    hooks(local, { accountDeletionChannels: ["EMAIL", "TELEGRAM"], accountDeletionChannelsNotReady: ["TELEGRAM"] });
    const refused = await caught(dana.createAccountDeletionChallenge("TELEGRAM", key()));
    expect(facts(refused)).toEqual({ status: 503, code: "POLICY_NOT_CONFIGURED" });
    expect(apiErrorFacts(refused).details).toMatchObject({ outcome: "NOT_APPLIED" });
    await expect(dana.createAccountDeletionChallenge("EMAIL", key())).resolves.toMatchObject({ delivery: "EMAIL" });
  });

  it("TELEGRAM when linked: its own delivery, no mask, the code in the inbox marked as Telegram's", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), DANA.email);
    hooks(local, { accountDeletionChannels: ["EMAIL", "TELEGRAM"] });
    const { challenge, code } = await deletionCode(api, local, "TELEGRAM");
    expect(challenge).toMatchObject({ delivery: "TELEGRAM", maskedDestination: null });
    expect(lastCode(local, "ACCOUNT_DELETION_CODE")).toMatchObject({ channel: "TELEGRAM", challengeId: challenge.challengeId });
    await expect(api.deleteAccount(challenge.challengeId, code, key())).resolves.toMatchObject({ state: "RUNNING" });
  });

  it("another within 60 s of the last is 429 with the wait; the same key for another channel is 409 IDEMPOTENCY_CONFLICT", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), DANA.email);
    hooks(local, { accountDeletionChannels: ["EMAIL", "TELEGRAM"] });
    const press = key();
    const first = await api.createAccountDeletionChallenge("EMAIL", press);
    // The same press again is its answer, not a second challenge.
    await expect(api.createAccountDeletionChallenge("EMAIL", press)).resolves.toEqual(first);
    expect(facts(await caught(api.createAccountDeletionChallenge("TELEGRAM", press)))).toEqual({ status: 409, code: "IDEMPOTENCY_CONFLICT" });
    const early = await caught(api.createAccountDeletionChallenge("EMAIL", key()));
    expect(facts(early)).toEqual({ status: 429, code: "RATE_LIMITED" });
    expect(apiErrorFacts(early).details).toEqual({ retryAfterSeconds: "60" });
    hooks(local, { accountDeletionChannels: ["EMAIL", "TELEGRAM"], clockOffsetMs: 61_000 });
    await expect(api.createAccountDeletionChallenge("EMAIL", key())).resolves.toMatchObject({ delivery: "EMAIL" });
    expect(mailbox(local).filter((entry) => entry.kind === "ACCOUNT_DELETION_CODE")).toHaveLength(2);
  });

  it("TELEGRAM is 409 INVALID_STATE always; a channel outside the enum is a violation on `channel`", async () => {
    const local = new MemoryStorage();
    const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    const transport = server.transport();
    const session = (await transport.startWebSession({ email: "nina@example.com", password: "x" }, key())) as { accessToken: string };
    expect(facts(await caught(transport.createAccountDeletionChallenge(session.accessToken, { channel: "TELEGRAM" }, key())))).toEqual({
      status: 409,
      code: "INVALID_STATE",
    });
    const odd = await caught(transport.createAccountDeletionChallenge(session.accessToken, { channel: "PIGEON" as "EMAIL" }, key()));
    expect(refusalViolations(odd).map((violation) => violation.field)).toEqual(["channel"]);
  });
});

describe("purpose isolation (B5e: «чужой purpose код не удаляет аккаунт»)", () => {
  it("an email-change code never deletes, a deletion code never changes the email, and each supersedes only its own", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), DANA.email);
    const deletion = await deletionCode(api, local);
    const change = await api.requestAccountEmailChange("dana.new@example.com", "mock-accepts-anything", key());
    const changeCode = lastCode(local, "EMAIL_CHANGE_CODE")?.code ?? "";

    // The other purpose's challenge is unknown to each confirm.
    expect(facts(await caught(api.deleteAccount(change.challengeId, changeCode, key())))).toEqual({ status: 404, code: "RESOURCE_NOT_FOUND" });
    expect(facts(await caught(api.confirmAccountEmailChange(deletion.challenge.challengeId, deletion.code, key())))).toEqual({
      status: 404,
      code: "RESOURCE_NOT_FOUND",
    });
    // The email change did not close the deletion's challenge; a new deletion challenge closes the old one, not the email's.
    minuteLater(local);
    const second = await deletionCode(api, local);
    expect(facts(await caught(api.deleteAccount(deletion.challenge.challengeId, deletion.code, key())))).toEqual({
      status: 404,
      code: "RESOURCE_NOT_FOUND",
    });
    await api.confirmAccountEmailChange(change.challengeId, changeCode, key());
    await expect(api.getCurrentUser()).resolves.toMatchObject({ email: "dana.new@example.com" });
    await expect(api.deleteAccount(second.challenge.challengeId, second.code, key())).resolves.toMatchObject({ state: "RUNNING" });
  });

  it("a challenge stored before TAS-508 carries no purpose and is an email change's", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), DANA.email);
    await api.requestAccountEmailChange("dana.old@example.com", "mock-accepts-anything", key());
    const change = lastCode(local, "EMAIL_CHANGE_CODE");
    const record = JSON.parse(local.getItem(MOCK_ACCOUNTS_KEY) ?? "{}") as { challenges: Record<string, { purpose?: string }> };
    delete record.challenges[change?.challengeId ?? ""].purpose;
    local.setItem(MOCK_ACCOUNTS_KEY, JSON.stringify(record));
    expect(facts(await caught(api.deleteAccount(change?.challengeId ?? "", change?.code ?? "", key())))).toEqual({
      status: 404,
      code: "RESOURCE_NOT_FOUND",
    });
    await expect(api.confirmAccountEmailChange(change?.challengeId ?? "", change?.code ?? "", key())).resolves.toBeUndefined();
  });
});

describe("the code (A150)", () => {
  it("wrong: 400 on code, MISMATCH «The value does not match» (develop 55021b13); the fifth wrong one 422; expired 422", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), DANA.email);
    const { challenge, code } = await deletionCode(api, local);
    const wrong = code === "00000000" ? "11111111" : "00000000";
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const refused = await caught(api.deleteAccount(challenge.challengeId, wrong, key()));
      expect(facts(refused)).toEqual({ status: 400, code: "VALIDATION_FAILED" });
      expect(refusalViolations(refused)).toEqual([{ field: "code", code: "MISMATCH", message: "The value does not match" }]);
    }
    expect(facts(await caught(api.deleteAccount(challenge.challengeId, wrong, key())))).toEqual({ status: 422, code: "CONFIRMATION_EXPIRED" });
    expect(facts(await caught(api.deleteAccount(challenge.challengeId, code, key())))).toEqual({ status: 422, code: "CONFIRMATION_EXPIRED" });

    minuteLater(local);
    const next = await deletionCode(api, local);
    hooks(local, { clockOffsetMs: ahead + 11 * 60_000 });
    expect(facts(await caught(api.deleteAccount(next.challenge.challengeId, next.code, key())))).toEqual({ status: 422, code: "CONFIRMATION_EXPIRED" });
  });

  it("`confirmed` other than true is a violation on it, through the transport", async () => {
    const local = new MemoryStorage();
    const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    const transport = server.transport();
    const session = (await transport.startWebSession({ email: "nina@example.com", password: "x" }, key())) as { accessToken: string };
    const refused = await caught(
      transport.deleteAccount(session.accessToken, { challengeId: crypto.randomUUID(), code: "12345678", confirmed: false as true }, key()),
    );
    expect(refusalViolations(refused).map((violation) => violation.field)).toEqual(["confirmed"]);
  });

  it("the blockers are checked again at the deletion: a member made admin-of-nothing-else is LAST_ADMIN, and nothing changes", async () => {
    const { local, open } = browser();
    const dana = await signedIn(open(), DANA.email);
    const { challenge, code } = await deletionCode(dana, local);
    // Between the check and the press, Dana becomes Pied Piper's only active admin (Mark leaves the role — the mock's state, set directly).
    const state = JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}") as { memberships: Array<{ tenantId: string; userId: string; role: string }> };
    for (const membership of state.memberships) {
      if (membership.tenantId !== PIED) continue;
      membership.role = membership.userId === DANA.id ? "TENANT_ADMIN" : "MEMBER";
    }
    local.setItem(MOCK_SERVER_KEY, JSON.stringify(state));
    expect(facts(await caught(dana.deleteAccount(challenge.challengeId, code, key())))).toEqual({ status: 409, code: "LAST_ADMIN" });
    expect(dana.hasSession()).toBe(true);
    await expect(dana.getCurrentUser()).resolves.toMatchObject({ email: DANA.email });
  });
});

describe("the 202 and what it takes (A153, A154, N3)", () => {
  it("RUNNING, DELETE_ACCOUNT; every session revoked at once; the same bearer, challenge and code get the same 202 again (guard 3.8d, e)", async () => {
    const { local, open } = browser();
    const dana = await signedIn(open(), DANA.email);
    await dana.enterCompany(PIED);
    const other = await signedIn(open(), DANA.email);
    const { challenge, code } = await deletionCode(dana, local);
    const press = key();
    const operation = await dana.deleteAccount(challenge.challengeId, code, press);
    expect(operation).toMatchObject({ type: "DELETE_ACCOUNT", state: "RUNNING" });
    expect(operation?.createdAt).toBe(operation?.updatedAt);

    // The same press again, as after an unknown answer — the session it went with is revoked, but the receipt is
    // read before the session: the same 202, with any key, for 24 hours.
    await expect(dana.deleteAccount(challenge.challengeId, code, press, { afterUnknown: true })).resolves.toEqual(operation);
    await expect(dana.deleteAccount(challenge.challengeId, code, key(), { afterUnknown: true })).resolves.toEqual(operation);
    // The other tab's session is dead too: its next request signs it out.
    expect(await caught(other.listTenants())).toBeInstanceOf(WorkspaceClosedError);
  });

  it("another bearer on a challenge that made an operation is 404 without a live session of the account, before its session is looked at — why the client pins the first (guard 3.5); the same bearer with another code 409 ACCOUNT_DELETING", async () => {
    const local = new MemoryStorage();
    const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    const transport = server.transport();
    const first = (await transport.startWebSession({ email: "nina@example.com", password: "x" }, key())) as { accessToken: string };
    const second = (await transport.startWebSession({ email: "nina@example.com", password: "x" }, key())) as { accessToken: string };
    const challenge = (await transport.createAccountDeletionChallenge(first.accessToken, { channel: "EMAIL" }, key())) as { challengeId: string };
    const code = lastCode(local, "ACCOUNT_DELETION_CODE")?.code ?? "";
    const body = { challengeId: challenge.challengeId, code, confirmed: true as const };
    const made = await transport.deleteAccount(first.accessToken, body, key());
    expect(made).toMatchObject({ type: "DELETE_ACCOUNT", state: "RUNNING" });
    await expect(transport.deleteAccount(first.accessToken, body, key())).resolves.toEqual(made);
    expect(facts(await caught(transport.deleteAccount(second.accessToken, body, key())))).toEqual({ status: 404, code: "RESOURCE_NOT_FOUND" });
    // develop 55021b13 (`operationProof`): the bearer that made it, with another code — the deletion is under way.
    expect(facts(await caught(transport.deleteAccount(first.accessToken, { ...body, code: code === "00000000" ? "11111111" : "00000000" }, key())))).toEqual({
      status: 409,
      code: "ACCOUNT_DELETING",
    });
  });

  it("a refused attempt is kept for its key: the same press is the same refusal, without spending an attempt; another body 409", async () => {
    const { local, open } = browser();
    const dana = await signedIn(open(), DANA.email);
    const { challenge, code } = await deletionCode(dana, local);
    const wrong = code === "00000000" ? "11111111" : "00000000";
    const press = key();
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      expect(facts(await caught(dana.deleteAccount(challenge.challengeId, wrong, press)))).toEqual({ status: 400, code: "VALIDATION_FAILED" });
    }
    expect(facts(await caught(dana.deleteAccount(challenge.challengeId, code, press)))).toEqual({ status: 409, code: "IDEMPOTENCY_CONFLICT" });
    await expect(dana.deleteAccount(challenge.challengeId, code, key())).resolves.toMatchObject({ state: "RUNNING" });
  });

  it("memberships end, seats free, invitations by and to the account revoked, assignments cleared; companies and issues stay", async () => {
    const { local, open } = browser();
    // Priya invites Dana to Globex before the deletion.
    const priya = await signedIn(open(), "priya@example.com");
    await priya.enterCompany(ids.globex);
    const invitation = await priya.createTenantInvitation(ids.globex, { email: DANA.email, role: "MEMBER", projectGrants: [] }, key());
    // Mark's issue on Pied Piper is assigned to Dana.
    const dana = await signedIn(open(), DANA.email);
    await dana.enterCompany(PIED);
    const before = await dana.listIssues(MOCK_TENANT_PROJECT_IDS.piedPiperCompression);
    expect(before.items.map((issue) => issue.assigneeId)).toEqual([DANA.id]);
    const { challenge, code } = await deletionCode(dana, local);
    await dana.deleteAccount(challenge.challengeId, code, key());

    const state = JSON.parse(local.getItem(MOCK_SERVER_KEY) ?? "{}") as {
      tenants: Array<{ id: string }>;
      memberships: Array<{ tenantId: string; userId: string; state: string }>;
      cleared: Array<{ tenantId: string; userId: string }>;
    };
    expect(state.memberships.find((item) => item.tenantId === PIED && item.userId === DANA.id)?.state).toBe("REMOVED");
    // Her project rows and assignments go as a removal's do — recorded, so every store built later leaves them out.
    expect(state.cleared.some((item) => item.tenantId === PIED && item.userId === DANA.id)).toBe(true);
    // The company stays.
    expect(state.tenants.some((tenant) => tenant.id === PIED)).toBe(true);
    // The invitation addressed to her is revoked; Globex's admin sees it so.
    const page = await priya.listTenantInvitations(ids.globex);
    expect(page.items.find((item) => item.id === invitation.id)?.state).toBe("REVOKED");
  });

  it("the address leaves the account: sign-in is an unknown account's refusal, and the address can be signed up again", async () => {
    const { local, open } = browser();
    const dana = await signedIn(open(), DANA.email);
    const { challenge, code } = await deletionCode(dana, local);
    await dana.deleteAccount(challenge.challengeId, code, key());

    // Another page of the same browser — it learns the tombstone from the shared record.
    const fresh = open();
    expect(facts(await caught(fresh.signIn({ email: DANA.email, password: "mock-accepts-anything" })))).toEqual({
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
    const record = JSON.parse(local.getItem(MOCK_ACCOUNTS_KEY) ?? "{}") as { deleted: Record<string, number> };
    expect(Object.keys(record.deleted)).toEqual([DANA.id]);
    // The recovery's 202 is the same as for anyone, and no mail goes to the address.
    await fresh.requestPasswordRecovery(DANA.email, key());
    expect(mailbox(local).filter((entry) => entry.kind === "PASSWORD_RECOVERY")).toEqual([]);
  });

  it("loseAnswer: applied, then a dropped connection, once", async () => {
    const { local, open } = browser();
    const dana = await signedIn(open(), DANA.email);
    const { challenge, code } = await deletionCode(dana, local);
    hooks(local, { loseAnswer: ["deleteAccount"] });
    const lost = await caught(dana.deleteAccount(challenge.challengeId, code, key()));
    expect(apiErrorFacts(lost).status).toBeNull();
    expect(Object.keys((JSON.parse(local.getItem(MOCK_ACCOUNTS_KEY) ?? "{}") as { deleted: object }).deleted)).toEqual([DANA.id]);
  });

  it("refuseNext and the unprovisioned policy on the deletion itself", async () => {
    const { local, open } = browser();
    const nina = await signedIn(open(), "nina@example.com");
    const { challenge, code } = await deletionCode(nina, local);
    hooks(local, { refuseNext: { deleteAccount: { status: 429, code: "RATE_LIMITED", retryAfterSeconds: 30 } } });
    expect(facts(await caught(nina.deleteAccount(challenge.challengeId, code, key())))).toEqual({ status: 429, code: "RATE_LIMITED" });
    hooks(local, { accountDeletionPolicyReady: false });
    const unprovisioned = await caught(nina.deleteAccount(challenge.challengeId, code, key()));
    expect(facts(unprovisioned)).toEqual({ status: 503, code: "POLICY_NOT_CONFIGURED" });
    expect(apiErrorFacts(unprovisioned).details).toMatchObject({ outcome: "NOT_APPLIED" });
    hooks(local, { accountDeletionAllowed: false });
    expect(facts(await caught(nina.deleteAccount(challenge.challengeId, code, key())))).toEqual({ status: 409, code: "ACCOUNT_DELETING" });
    hooks(local, {});
    await expect(nina.deleteAccount(challenge.challengeId, code, key())).resolves.toMatchObject({ state: "RUNNING" });
    expect(MOCK_ACCOUNT_IDS.nina).toBeTruthy();
  });
});

describe("after an unknown answer on its challenge, through the session layer (DESIGN.md §4.55, guard H1, release-reviewer H1a; §4.56 S5: the same account is 409 ACCOUNT_DELETING since develop 55021b13)", () => {
  /**
   * Nina's browser: the session layer over the mock's own transport, whose
   * `deleteAccount` answers can be dropped one press at a time — sent and
   * applied (or refused) by the server, and then lost on the way back.
   */
  async function nina() {
    const local = new MemoryStorage();
    const server = new MockTenantServer({ storage: local, accountStore: new MockTaskaStore(), latencyMs: 0 });
    const transport = server.transport();
    const lose: boolean[] = [];
    const bearers: string[] = [];
    const web = new WebSessionClient({
      transport: {
        ...transport,
        deleteAccount: async (bearer, body, idempotencyKey) => {
          bearers.push(bearer);
          const answer = transport.deleteAccount(bearer, body, idempotencyKey);
          if (lose.shift() !== true) return answer;
          await answer.catch(() => undefined);
          throw new TypeError("Failed to fetch");
        },
      },
      local,
      session: new MemoryStorage(),
      locks: createLocalLockManager(),
      events: null,
    });
    await web.signIn({ email: "nina@example.com", password: "mock-accepts-anything" });
    const challenge = await web.createAccountDeletionChallenge("EMAIL", key());
    const code = lastCode(local, "ACCOUNT_DELETION_CODE")?.code ?? "";
    const other = code === "00000000" ? "11111111" : "00000000";
    return { web, local, lose, bearers, challengeId: challenge.challengeId, code, other };
  }

  const deleted = (local: MemoryStorage) => Object.keys((JSON.parse(local.getItem(MOCK_ACCOUNTS_KEY) ?? "{}") as { deleted?: object }).deleted ?? {});

  it("(a) X lost — it landed — then Y on the same challenge with the same bearer: 409 ACCOUNT_DELETING, the deletion under way (develop 55021b13)", async () => {
    const { web, local, lose, challengeId, code, other } = await nina();
    lose.push(true);
    expect(await caught(web.deleteAccount(challengeId, code, key()))).toBeInstanceOf(TypeError);
    expect(deleted(local)).toEqual([MOCK_ACCOUNT_IDS.nina]);
    expect(isAccountDeleting(await caught(web.deleteAccount(challengeId, other, key(), { afterUnknown: true })))).toBe(true);
  });

  it("(b) X lost, then Y answered and that answer lost too; Y's retry with the one bearer is 409 ACCOUNT_DELETING", async () => {
    const { web, lose, bearers, challengeId, code, other } = await nina();
    lose.push(true, true);
    expect(await caught(web.deleteAccount(challengeId, code, key()))).toBeInstanceOf(TypeError);
    const pressY = key();
    expect(await caught(web.deleteAccount(challengeId, other, pressY, { afterUnknown: true }))).toBeInstanceOf(TypeError);
    expect(isAccountDeleting(await caught(web.deleteAccount(challengeId, other, pressY, { afterUnknown: true })))).toBe(true);
    // Every press went with the one bearer: the pinned retry renews nothing.
    expect(new Set(bearers).size).toBe(1);
  });

  it("(c) X lost, then X again with the same bearer: the 202 the deletion made", async () => {
    const { web, lose, bearers, challengeId, code } = await nina();
    lose.push(true);
    const press = key();
    expect(await caught(web.deleteAccount(challengeId, code, press))).toBeInstanceOf(TypeError);
    await expect(web.deleteAccount(challengeId, code, press, { afterUnknown: true })).resolves.toMatchObject({
      type: "DELETE_ACCOUNT",
      state: "RUNNING",
    });
    expect(bearers[1]).toBe(bearers[0]);
  });
});
