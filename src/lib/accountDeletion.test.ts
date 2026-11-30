import { afterEach, describe, expect, it, vi } from "vitest";
import { DeletionUnconfirmedError, type AccountDeletionOperation } from "../api/accountDeletion";
import { WorkspaceClosedError } from "../api/errors";
import {
  accountDeletionOpen,
  deletionTakesExpiry,
  forgetAccountDeletion,
  heldDeletionOutcome,
  onDeletionOutcome,
  releaseDeletionOutcome,
  sendAccountDeletion,
  showDeletionOutcome,
  signOutAfterDeletion,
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

const api = (answer: () => Promise<AccountDeletionOperation | null>) => ({ deleteAccount: vi.fn(answer) });

afterEach(() => forgetAccountDeletion());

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
    // A 429 and a 500 say nothing about the lost one.
    await expect(sendAccountDeletion(api(async () => Promise.reject(refusal(429, "RATE_LIMITED"))), "c", "12345678", "k")).rejects.toBeTruthy();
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

    const logout = vi.fn(async () => undefined);
    const cleared = vi.fn();
    signOutAfterDeletion(outcome, { logout }, cleared);
    signOutAfterDeletion(outcome, { logout }, cleared);
    await vi.waitFor(() => expect(cleared).toHaveBeenCalledTimes(1));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
