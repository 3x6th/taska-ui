import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import { DeletionUnconfirmedError } from "../accountDeletion";
import { WorkspaceClosedError, apiErrorFacts, refusalCode, refusalViolations } from "../errors";
import type { TaskaApi } from "../TaskaApi";
import { createLocalLockManager } from "../webSession";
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
 * N3): who is blocked, the purpose-bound code, the checks in their order, and
 * what the 202 takes — every one of them the mock's answer where the
 * blueprint is silent (docs/ai/API-DIVERGENCE.md «TAS-508»).
 */

const DANA = MOCK_COMPANIES_ACCOUNTS.dana;
const PIED = MOCK_TENANT_IDS.piedPiper;
const ids = MOCK_TENANT_IDS;

function browser() {
  const local = new MemoryStorage();
  const locks = createLocalLockManager();
  const open = () => createCompaniesMockApi({ local, session: new MemoryStorage(), locks, events: null, latencyMs: 0, ownershipWaitMs: 25 });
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

/** Dana's code, sent and read from the stand-in inbox. */
async function deletionCode(api: TaskaApi, local: MemoryStorage) {
  const challenge = await api.createAccountDeletionChallenge(key());
  const mail = lastCode(local, "ACCOUNT_DELETION_CODE");
  return { challenge, code: mail?.code ?? "" };
}

describe("the three routes", () => {
  it("are the session layer's, and the server's record is v16 — v7 re-seeded for Pied Piper (TAS-508, main's v6 + 1), v8 for the deleted account (TAS-529), v9 for TAS-503's invitations, v10 for TAS-509's tokens and connections, v11 for TAS-544's approvals of apps' connections, v12 for TAS-513's invoices and checkouts, v13 for TAS-515's subscription commands' receipts, v14 for TAS-514's bank receipts and refunds, v15 for TAS-516's payment facts, paid periods and disputes, v16 for TAS-556's announced terms and two-field approvals", () => {
    for (const name of ["getAccountDeletionPrerequisites", "createAccountDeletionChallenge", "deleteAccount"] as const) {
      expect(MOCK_COMPANY_ROUTES[name], name).toBe("session");
    }
    expect(MOCK_SERVER_KEY).toBe("taska.mockServer.v16");
    expect(MOCK_ACCOUNTS_KEY).toBe("taska.mockAccounts.v1");
  });
});

describe("the prerequisites (§4: owners in any lifecycle but DELETED, the only active admin)", () => {
  it("Anna owns Northwind and is its only active admin — both lists, one company twice; Umbrella's suspension blocks nothing", async () => {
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
    });
  });

  it("Tom: owned in every lifecycle but DELETED (closed and cancelled included); last admin where Priya is not a second", async () => {
    const { open } = browser();
    const api = await signedIn(open(), "tom@example.com");
    const answer = await api.getAccountDeletionPrerequisites();
    // TAS-514's Cyberdyne Systems (created 40 days before the seed) is Tom's too, with Priya its second admin — and so
    // is TAS-516's Soylent Corp (created a day before its previous paid month, so before Cyberdyne), Priya its second admin.
    expect(answer.ownedTenantIds).toEqual([ids.umbrella, ids.massive, ids.soylent, ids.cyberdyne, ids.stark, ids.wayne]);
    expect(answer.lastAdminTenantIds).toEqual([ids.massive, ids.stark, ids.wayne]);
    expect([answer.ownedTenantCount, answer.lastAdminTenantCount, answer.allowed]).toEqual(["6", "3", false]);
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

  it("the hooks: not provisioned — policyReady and allowed false; not allowed — with nothing to name (A157)", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), "nina@example.com");
    hooks(local, { accountDeletionPolicyReady: false });
    expect(await api.getAccountDeletionPrerequisites()).toMatchObject({ allowed: false, policyReady: false, ownedTenantCount: "0" });
    hooks(local, { accountDeletionAllowed: false });
    expect(await api.getAccountDeletionPrerequisites()).toMatchObject({ allowed: false, policyReady: true, ownedTenantCount: "0" });
  });
});

describe("the challenge (B5b, A152)", () => {
  it("a DELETE_ACCOUNT challenge to the account's own address; the code in the inbox, only its digest in the record", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), DANA.email);
    const { challenge, code } = await deletionCode(api, local);
    expect(challenge).toMatchObject({ delivery: "EMAIL", maskedDestination: "d•••@example.com" });
    expect(lastCode(local, "ACCOUNT_DELETION_CODE")).toMatchObject({ to: DANA.email, challengeId: challenge.challengeId });
    expect(code).toMatch(/^[0-9]{8}$/);
    expect(local.getItem(MOCK_ACCOUNTS_KEY)).not.toContain(code);
  });

  it("an owner is 409 OWNER_MEMBERSHIP_PROTECTED first, a last admin 409 LAST_ADMIN, the unprovisioned 503 — never INVALID_STATE", async () => {
    const { local, open } = browser();
    const anna = await signedIn(open(), "anna@example.com");
    expect(facts(await caught(anna.createAccountDeletionChallenge(key())))).toEqual({ status: 409, code: "OWNER_MEMBERSHIP_PROTECTED" });
    const nina = await signedIn(open(), "nina@example.com");
    hooks(local, { accountDeletionPolicyReady: false });
    expect(facts(await caught(nina.createAccountDeletionChallenge(key())))).toEqual({ status: 503, code: "POLICY_NOT_CONFIGURED" });
    expect(mailbox(local)).toEqual([]);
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
    const change = await api.requestAccountEmailChange("dana.new@example.com", null, key());
    const changeCode = lastCode(local, "EMAIL_CHANGE_CODE")?.code ?? "";

    // The other purpose's challenge is unknown to each confirm.
    expect(facts(await caught(api.deleteAccount(change.challengeId, changeCode, key())))).toEqual({ status: 404, code: "RESOURCE_NOT_FOUND" });
    expect(facts(await caught(api.confirmAccountEmailChange(deletion.challenge.challengeId, deletion.code, key())))).toEqual({
      status: 404,
      code: "RESOURCE_NOT_FOUND",
    });
    // The email change did not close the deletion's challenge; a new deletion challenge closes the old one, not the email's.
    const second = await deletionCode(api, local);
    expect(facts(await caught(api.deleteAccount(deletion.challenge.challengeId, deletion.code, key())))).toEqual({
      status: 404,
      code: "RESOURCE_NOT_FOUND",
    });
    await api.confirmAccountEmailChange(change.challengeId, changeCode, key());
    await expect(api.getCurrentUser()).resolves.toMatchObject({ email: "dana.new@example.com" });
    await expect(api.deleteAccount(second.challenge.challengeId, second.code, key())).resolves.toMatchObject({ state: "PENDING" });
  });

  it("a challenge stored before TAS-508 carries no purpose and is an email change's", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), DANA.email);
    await api.requestAccountEmailChange("dana.old@example.com", null, key());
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
  it("wrong: 400 violation on code, MISMATCH; the fifth wrong one 422; expired 422; a body without `confirmed: true` is a violation", async () => {
    const { local, open } = browser();
    const api = await signedIn(open(), DANA.email);
    const { challenge, code } = await deletionCode(api, local);
    const wrong = code === "00000000" ? "11111111" : "00000000";
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const refused = await caught(api.deleteAccount(challenge.challengeId, wrong, key()));
      expect(facts(refused)).toEqual({ status: 400, code: "VALIDATION_FAILED" });
      expect(refusalViolations(refused)).toEqual([{ field: "code", code: "MISMATCH", message: "The code is not correct." }]);
    }
    expect(facts(await caught(api.deleteAccount(challenge.challengeId, wrong, key())))).toEqual({ status: 422, code: "CONFIRMATION_EXPIRED" });
    expect(facts(await caught(api.deleteAccount(challenge.challengeId, code, key())))).toEqual({ status: 422, code: "CONFIRMATION_EXPIRED" });

    const next = await deletionCode(api, local);
    hooks(local, { clockOffsetMs: 11 * 60_000 });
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
  it("PENDING; every session revoked at once; a replay of the same key is 401 TOKEN_REVOKED — unconfirmed", async () => {
    const { local, open } = browser();
    const dana = await signedIn(open(), DANA.email);
    await dana.enterCompany(PIED);
    const other = await signedIn(open(), DANA.email);
    const { challenge, code } = await deletionCode(dana, local);
    const press = key();
    const operation = await dana.deleteAccount(challenge.challengeId, code, press);
    expect(operation).toMatchObject({ type: "deleteAccount", state: "PENDING" });
    expect(operation?.createdAt).toBe(operation?.updatedAt);

    // The same key again, as after an unknown answer — the sessions it would go with are revoked, the session
    // checked before the receipt: unconfirmed.
    expect(await caught(dana.deleteAccount(challenge.challengeId, code, press, { afterUnknown: true }))).toBeInstanceOf(DeletionUnconfirmedError);
    // The other tab's session is dead too: its next request signs it out.
    expect(await caught(other.listTenants())).toBeInstanceOf(WorkspaceClosedError);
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
    expect(facts(await caught(nina.deleteAccount(challenge.challengeId, code, key())))).toEqual({ status: 503, code: "POLICY_NOT_CONFIGURED" });
    hooks(local, {});
    await expect(nina.deleteAccount(challenge.challengeId, code, key())).resolves.toMatchObject({ state: "PENDING" });
    expect(MOCK_ACCOUNT_IDS.nina).toBeTruthy();
  });
});
