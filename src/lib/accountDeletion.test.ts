import { afterEach, describe, expect, it, vi } from "vitest";
import { DeletionUnconfirmedError, type AccountDeletionOperation } from "../api/accountDeletion";
import { WorkspaceClosedError } from "../api/errors";
import { SIGNED_OUT } from "../api/TaskaApi";
import {
  accountDeletionOpen,
  deletionTakesExpiry,
  forgetAccountDeletion,
  heldDeletionOutcome,
  onDeletionOutcome,
  onExpiryHandedBack,
  accountDeletionLost,
  releaseDeletionOutcome,
  sendAccountDeletion,
  showDeletionOutcome,
  signOutAfterDeletion,
  subscribeAccountDeletion,
  type DeletionOutcome,
} from "./accountDeletion";

/*
 * Where a deletion stands in this document (TAS-508, api-contract-guard B3,
 * B4, N2): the holder `/account-deleted` is drawn from, and the rule the
 * session expiry asks first.
 */

const operation = (state: string, extra: Partial<AccountDeletionOperation> = {}): AccountDeletionOperation => ({
  id: "op-1",
  type: "deleteAccount",
  state,
  createdAt: "2026-11-20T10:00:00Z",
  updatedAt: "2026-11-20T10:00:00Z",
  tenantId: null,
  resourceId: null,
  failureCode: null,
  ...extra,
});

const refusal = (status: number, code: string) => Object.assign(new Error(code), { status, code, requestId: "rid" });
const lost = () => new TypeError("Failed to fetch");

/** The tab's account, and who is told when it may have changed (`onWorkspaceChange`). */
const tab = { account: "anna" as string | null, listeners: new Set<() => void>() };
const accountBecomes = (account: string | null) => {
  tab.account = account;
  for (const listener of [...tab.listeners]) listener();
};

const api = (answer: () => Promise<AccountDeletionOperation | null>) => ({
  deleteAccount: vi.fn((_challengeId: string, _code: string, _key: string, _options?: { afterUnknown?: boolean }) => answer()),
  currentAccountId: () => tab.account,
  onWorkspaceChange: (listener: () => void) => {
    tab.listeners.add(listener);
    return () => {
      tab.listeners.delete(listener);
    };
  },
});

afterEach(() => {
  forgetAccountDeletion();
  tab.account = "anna";
  tab.listeners.clear();
});

describe("sendAccountDeletion (B3, B4)", () => {
  it("any 202 but FAILED is held as started — an unreadable one too — and the listener is told", async () => {
    for (const answer of [operation("PENDING"), operation("RUNNING"), operation("SUCCEEDED"), operation("MANUAL_REVIEW"), operation("LATER"), null]) {
      const heard: DeletionOutcome[] = [];
      const off = onDeletionOutcome((outcome) => heard.push(outcome));
      await expect(sendAccountDeletion(api(async () => answer), "c", "12345678", "k")).resolves.toBeNull();
      expect(heard).toEqual([{ kind: "started", operation: answer }]);
      expect(heldDeletionOutcome()).toEqual({ kind: "started", operation: answer });
      off();
      forgetAccountDeletion();
    }
  });

  it("FAILED is no outcome: answered to the screen, nothing held, nothing open", async () => {
    const heard = vi.fn();
    onDeletionOutcome(heard);
    const failed = operation("FAILED", { failureCode: "DEPENDENCY_UNAVAILABLE" });
    await expect(sendAccountDeletion(api(async () => failed), "c", "12345678", "k")).resolves.toBe(failed);
    expect(heard).not.toHaveBeenCalled();
    expect(heldDeletionOutcome()).toBeNull();
    expect(accountDeletionOpen()).toBe(false);
  });

  it("409 ACCOUNT_DELETING is the deletion accepted (§4.56 S5): held as started with no operation, the listener told, a lost one closed", async () => {
    await sendAccountDeletion(api(async () => Promise.reject(lost())), "c", "12345678", "k").catch(() => undefined);
    expect(accountDeletionLost()).toBe(true);
    const heard: DeletionOutcome[] = [];
    const off = onDeletionOutcome((outcome) => heard.push(outcome));
    heard.length = 0;
    await expect(sendAccountDeletion(api(async () => Promise.reject(refusal(409, "ACCOUNT_DELETING"))), "c", "87654321", "k2")).resolves.toBeNull();
    expect(heard).toEqual([{ kind: "started", operation: null }]);
    expect(heldDeletionOutcome()).toEqual({ kind: "started", operation: null });
    expect(accountDeletionLost()).toBe(false);
    off();
  });

  it("an unconfirmed outcome is held, and rejected to the screen as it came", async () => {
    const error = new DeletionUnconfirmedError();
    await expect(sendAccountDeletion(api(async () => Promise.reject(error)), "c", "12345678", "k")).rejects.toBe(error);
    expect(heldDeletionOutcome()).toEqual({ kind: "unconfirmed" });
  });

  it("while out, the expiry is the deletion's; a lost one stays open until something definite comes", async () => {
    let finish!: (value: AccountDeletionOperation | null) => void;
    const out = sendAccountDeletion(api(() => new Promise((resolve) => (finish = resolve))), "c", "12345678", "k");
    expect(accountDeletionOpen()).toBe(true);
    expect(deletionTakesExpiry()).toBe(true);
    expect(heldDeletionOutcome()).toBeNull();
    finish(operation("PENDING"));
    await out;

    forgetAccountDeletion();
    await expect(sendAccountDeletion(api(async () => Promise.reject(lost())), "c", "12345678", "k")).rejects.toThrow("Failed to fetch");
    expect(accountDeletionOpen()).toBe(true);
    // A 429, a 403 and a 500 say nothing about the lost one.
    await expect(sendAccountDeletion(api(async () => Promise.reject(refusal(429, "RATE_LIMITED"))), "c", "12345678", "k")).rejects.toBeTruthy();
    await expect(sendAccountDeletion(api(async () => Promise.reject(refusal(403, "SCOPE_DENIED"))), "c", "12345678", "k")).rejects.toBeTruthy();
    await expect(sendAccountDeletion(api(async () => Promise.reject(refusal(500, "INTERNAL"))), "c", "12345678", "k")).rejects.toBeTruthy();
    expect(accountDeletionOpen()).toBe(true);
    // Nothing was sent: as it was.
    await expect(sendAccountDeletion(api(async () => Promise.reject(new WorkspaceClosedError())), "c", "12345678", "k")).rejects.toBeTruthy();
    expect(accountDeletionOpen()).toBe(true);
    // A definite refusal closes it.
    await expect(sendAccountDeletion(api(async () => Promise.reject(refusal(400, "VALIDATION_FAILED"))), "c", "12345678", "k")).rejects.toBeTruthy();
    expect(accountDeletionOpen()).toBe(false);
  });

  it("an expiry with a lost deletion open is the unconfirmed variant; with none, it is the session's", async () => {
    expect(deletionTakesExpiry()).toBe(false);
    await sendAccountDeletion(api(async () => Promise.reject(lost())), "c", "12345678", "k").catch(() => undefined);
    const heard = vi.fn();
    onDeletionOutcome(heard);
    expect(deletionTakesExpiry()).toBe(true);
    expect(heard).toHaveBeenCalledWith({ kind: "unconfirmed" });
    expect(heldDeletionOutcome()).toEqual({ kind: "unconfirmed" });
    // While the page shows it, an expiry is nothing to answer either.
    expect(deletionTakesExpiry()).toBe(true);
  });
});

describe("the page's hold and its one sign-out (N2, R11)", () => {
  it("held while shown, let go when left — whatever remounts — and signed out once", async () => {
    const outcome: DeletionOutcome = { kind: "started", operation: null };
    showDeletionOutcome(outcome);
    releaseDeletionOutcome(outcome);
    expect(heldDeletionOutcome()).toBeNull();
    showDeletionOutcome(outcome);
    expect(heldDeletionOutcome()).toBe(outcome);
    // Another outcome's release lets nothing go.
    releaseDeletionOutcome({ kind: "unconfirmed" });
    expect(heldDeletionOutcome()).toBe(outcome);

    const logout = vi.fn(async () => SIGNED_OUT);
    const cleared = vi.fn();
    signOutAfterDeletion(outcome, { logout }, cleared);
    signOutAfterDeletion(outcome, { logout }, cleared);
    await vi.waitFor(() => expect(cleared).toHaveBeenCalledTimes(1));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});

describe("subscribable (release-reviewer B1) and the expiry handed back (N1a)", () => {
  it("every change of the phase and the held outcome is told; nothing is told when nothing changed", async () => {
    const told = vi.fn();
    const off = subscribeAccountDeletion(told);
    let finish!: (value: AccountDeletionOperation | null) => void;
    const out = sendAccountDeletion(api(() => new Promise((resolve) => (finish = resolve))), "c", "12345678", "k");
    expect(told).toHaveBeenCalledTimes(1); // sending
    finish(operation("PENDING"));
    await out;
    expect(told).toHaveBeenCalledTimes(2); // settled, held
    const outcome = heldDeletionOutcome() as DeletionOutcome;
    showDeletionOutcome(outcome);
    expect(told).toHaveBeenCalledTimes(2); // the same outcome: no change
    releaseDeletionOutcome(outcome);
    expect(told).toHaveBeenCalledTimes(3);
    forgetAccountDeletion();
    expect(told).toHaveBeenCalledTimes(3); // nothing open: no change
    await sendAccountDeletion(api(async () => Promise.reject(lost())), "c", "12345678", "k").catch(() => undefined);
    expect(told).toHaveBeenCalledTimes(5); // sending, lost
    forgetAccountDeletion();
    expect(told).toHaveBeenCalledTimes(6);
    off();
  });

  it("an expiry taken while out is handed back when the send ends with no outcome — FAILED, or nothing sent", async () => {
    const handedBack = vi.fn();
    onExpiryHandedBack(handedBack);
    let times = 0;
    for (const answer of [async () => operation("FAILED"), async () => Promise.reject(new WorkspaceClosedError())]) {
      let finish!: () => void;
      const gate = new Promise<void>((resolve) => (finish = resolve));
      const out = sendAccountDeletion(api(async () => (await gate, answer())), "c", "12345678", "k").catch(() => undefined);
      expect(deletionTakesExpiry()).toBe(true);
      expect(handedBack).toHaveBeenCalledTimes(times);
      finish();
      await out;
      times += 1;
      expect(handedBack).toHaveBeenCalledTimes(times);
      expect(accountDeletionOpen()).toBe(false);
    }
    expect(heldDeletionOutcome()).toBeNull();
  });

  it("…but not when there is an outcome, nor when no expiry was taken; a lost one open answers it as unconfirmed", async () => {
    const handedBack = vi.fn();
    onExpiryHandedBack(handedBack);
    await sendAccountDeletion(api(async () => operation("FAILED")), "c", "12345678", "k");
    let finish!: () => void;
    let gate = new Promise<void>((resolve) => (finish = resolve));
    let out = sendAccountDeletion(api(async () => (await gate, operation("PENDING"))), "c", "12345678", "k");
    deletionTakesExpiry();
    finish();
    await out;
    expect(heldDeletionOutcome()?.kind).toBe("started");
    forgetAccountDeletion();

    // A lost one stays open; nothing was sent on its retry, and the expiry taken meanwhile is the unconfirmed variant.
    await sendAccountDeletion(api(async () => Promise.reject(lost())), "c", "12345678", "k").catch(() => undefined);
    gate = new Promise<void>((resolve) => (finish = resolve));
    out = sendAccountDeletion(api(async () => (await gate, Promise.reject(new WorkspaceClosedError()))), "c", "12345678", "k").catch(() => null);
    deletionTakesExpiry();
    finish();
    await out;
    expect(heldDeletionOutcome()).toEqual({ kind: "unconfirmed" });
    expect(handedBack).not.toHaveBeenCalled();
  });
});

describe("unknown answers (api-contract-guard build NB1) and whose deletion it is (notes 1, 2)", () => {
  it("a first press answered 503 DEPENDENCY_UNAVAILABLE, 504, 500 or 408 leaves the deletion lost; 503 POLICY_NOT_CONFIGURED does not", async () => {
    for (const [status, code] of [
      [503, "DEPENDENCY_UNAVAILABLE"],
      [504, "INTERNAL"],
      [500, "INTERNAL"],
      [408, "TIMEOUT"],
    ] as const) {
      await expect(sendAccountDeletion(api(async () => Promise.reject(refusal(status, code))), "c", "12345678", "k")).rejects.toBeTruthy();
      expect(accountDeletionLost(), `${status} ${code}`).toBe(true);
      forgetAccountDeletion();
    }
    await expect(sendAccountDeletion(api(async () => Promise.reject(refusal(503, "POLICY_NOT_CONFIGURED"))), "c", "12345678", "k")).rejects.toBeTruthy();
    expect(accountDeletionLost()).toBe(false);
    // A 403 on a first press is definite enough: nothing was lost before it.
    await expect(sendAccountDeletion(api(async () => Promise.reject(refusal(403, "SCOPE_DENIED"))), "c", "12345678", "k")).rejects.toBeTruthy();
    expect(accountDeletionLost()).toBe(false);
  });

  it("the session layer is told whether an unknown answer came before (note 1)", async () => {
    const first = api(async () => Promise.reject(refusal(504, "INTERNAL")));
    await sendAccountDeletion(first, "c", "12345678", "k").catch(() => undefined);
    expect(first.deleteAccount.mock.calls[0][3]).toEqual({ afterUnknown: false });
    const second = api(async () => operation("PENDING"));
    await sendAccountDeletion(second, "c", "12345678", "k");
    expect(second.deleteAccount.mock.calls[0][3]).toEqual({ afterUnknown: true });
  });

  it("a lost deletion is dropped when the tab's account becomes another — never when it goes, nor on a company switch (note 2)", async () => {
    await sendAccountDeletion(api(async () => Promise.reject(lost())), "c", "12345678", "k").catch(() => undefined);
    expect(accountDeletionLost()).toBe(true);
    accountBecomes("anna");
    expect(accountDeletionLost()).toBe(true);
    accountBecomes("sofia");
    expect(accountDeletionLost()).toBe(false);
    // Account Sofia's own expiry is the session's, not «couldn't confirm».
    expect(deletionTakesExpiry()).toBe(false);
    expect(tab.listeners.size).toBe(0);

    tab.account = "anna";
    await sendAccountDeletion(api(async () => Promise.reject(lost())), "c", "12345678", "k").catch(() => undefined);
    accountBecomes(null);
    expect(accountDeletionLost()).toBe(true);
    expect(deletionTakesExpiry()).toBe(true);
    expect(heldDeletionOutcome()).toEqual({ kind: "unconfirmed" });
    accountBecomes("sofia");
    expect(heldDeletionOutcome()).toBeNull();
    expect(tab.listeners.size).toBe(0);
  });
});

describe("a deletion outcome belongs only to its original account", () => {
  it.each(["202", "unconfirmed", "already deleting"] as const)("does not publish %s from A after B is stored, even before storage notification", async (kind) => {
    let owner = "anna";
    let finish!: () => void;
    const pending = new Promise<AccountDeletionOperation | null>((resolve, reject) => {
      finish = () => {
        if (kind === "202") resolve(operation("PENDING"));
        else reject(kind === "unconfirmed" ? new DeletionUnconfirmedError() : refusal(409, "ACCOUNT_DELETING"));
      };
    });
    const transport = { ...api(() => pending), observedAccountId: () => owner };
    const heard = vi.fn();
    onDeletionOutcome(heard);
    const sent = sendAccountDeletion(transport, "challenge-a", "12345678", "key-a").catch((error: unknown) => error);
    owner = "sofia"; // The browser has not delivered its storage event yet.
    finish();
    expect(await sent).toBeInstanceOf(WorkspaceClosedError);
    expect(heldDeletionOutcome()).toBeNull();
    expect(accountDeletionOpen()).toBe(false);
    expect(heard).not.toHaveBeenCalled();
  });

  it("a held outcome from A cannot sign out B, and an older completion cannot clear B's newer attempt", async () => {
    const transport = api(async () => operation("PENDING"));
    await sendAccountDeletion(transport, "a", "12345678", "key-a");
    const outcome = heldDeletionOutcome()!;
    accountBecomes("sofia");
    expect(heldDeletionOutcome()).toBeNull();
    const logout = vi.fn(async () => SIGNED_OUT);
    const cleared = vi.fn();
    signOutAfterDeletion(outcome, { logout, currentAccountId: () => "sofia" }, cleared);
    expect(logout).not.toHaveBeenCalled();
    expect(cleared).not.toHaveBeenCalled();

    tab.account = "anna";
    let finishA!: (value: AccountDeletionOperation) => void;
    const a = sendAccountDeletion(api(() => new Promise((resolve) => { finishA = resolve; })), "a", "12345678", "key-a").catch((error: unknown) => error);
    accountBecomes("sofia");
    let finishB!: (value: AccountDeletionOperation) => void;
    const b = sendAccountDeletion(api(() => new Promise((resolve) => { finishB = resolve; })), "b", "12345678", "key-b");
    finishA(operation("PENDING"));
    expect(await a).toBeInstanceOf(WorkspaceClosedError);
    expect(accountDeletionOpen()).toBe(true);
    finishB(operation("PENDING", { id: "operation-b" }));
    await b;
    expect(heldDeletionOutcome()).toMatchObject({ operation: { id: "operation-b" } });
  });

  it("pins the sign-out to the outcome owner while keeping B4 valid when A's session has disappeared", async () => {
    await sendAccountDeletion(api(async () => operation("PENDING")), "a", "12345678", "key-a");
    const outcome = heldDeletionOutcome()!;
    accountBecomes(null);
    const logout = vi.fn(async (_expectedAccountId?: string) => SIGNED_OUT);
    const cleared = vi.fn();
    signOutAfterDeletion(outcome, { logout, currentAccountId: () => null }, cleared);
    await vi.waitFor(() => expect(cleared).toHaveBeenCalled());
    expect(logout).toHaveBeenCalledWith("anna");
  });
});

it("does not start a deletion when the browser already stores B but the form still belongs to A", async () => {
  const transport = { ...api(async () => operation("PENDING")), observedAccountId: () => "sofia" };
  const heard = vi.fn();
  onDeletionOutcome(heard);
  await expect(sendAccountDeletion(transport, "challenge-a", "12345678", "key-a")).rejects.toBeInstanceOf(WorkspaceClosedError);
  expect(transport.deleteAccount).not.toHaveBeenCalled();
  expect(heard).not.toHaveBeenCalled();
  expect(accountDeletionOpen()).toBe(false);
});

it("does not run A's cache cleanup after B appears during the bounded sign-out", async () => {
  await sendAccountDeletion(api(async () => operation("PENDING")), "a", "12345678", "key-a");
  const outcome = heldDeletionOutcome()!;
  let owner = "anna";
  let finish!: () => void;
  const logout = vi.fn((_expectedAccountId?: string) => new Promise<typeof SIGNED_OUT>((resolve) => { finish = () => resolve(SIGNED_OUT); }));
  const cleared = vi.fn();
  signOutAfterDeletion(outcome, { logout, observedAccountId: () => owner }, cleared);
  owner = "sofia";
  finish();
  await Promise.resolve();
  await Promise.resolve();
  expect(cleared).not.toHaveBeenCalled();
  expect(logout).toHaveBeenCalledWith("anna");
});
