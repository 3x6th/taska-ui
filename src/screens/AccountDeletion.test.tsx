import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MalformedAnswerError } from "../api/accountCredentials";
import { DeletionUnconfirmedError } from "../api/accountDeletion";
import type { TaskaApi } from "../api/TaskaApi";
import { accountDeletionLost, forgetAccountDeletion, heldDeletionOutcome } from "../lib/accountDeletion";
import { WorkspaceClosedError } from "../api/errors";
import { companiesHarness } from "../test/companiesHarness";
import { AccountDeletion, type AccountDeletionVariant } from "./AccountDeletion";
import { LAST_ADMIN_GROUP_TEXT, OWNED_GROUP_TEXT } from "./accountText";

/*
 * The deletion's one body (TAS-508, art-director R2–R13, R17 and the
 * addendum; api-contract-guard B1–B7, N1): every state, the refusal map, the
 * keys, the focus path — in the Settings panel, and where the page differs.
 */

type Answer = () => Promise<unknown>;

const { fakeApi, state } = vi.hoisted(() => {
  const state = {
    calls: [] as string[],
    keys: [] as string[],
    bodies: [] as Array<{ challengeId: string; code: string; key: string }>,
    tenants: [] as Array<{ id: string; name: string | null }>,
    tenantsFail: false,
    queue: {} as Record<string, Array<() => Promise<unknown>>>,
  };
  const next = (name: string, fallback: () => Promise<unknown>) => {
    state.calls.push(name);
    const answer = state.queue[name]?.shift();
    return answer ? answer() : fallback();
  };
  const api = {
    getCurrentUser: () => Promise.resolve({ id: "anna", email: "anna@example.com", displayName: "Anna", status: "ACTIVE" }),
    currentAccountId: () => "anna",
    onWorkspaceChange: () => () => {},
    listTenants: async () => {
      if (state.tenantsFail) throw Object.assign(new Error("down"), { status: 503, code: "DEPENDENCY_UNAVAILABLE", requestId: "rid-t" });
      return {
        items: state.tenants.map((tenant) => ({ ...tenant, ownerId: "x", lifecycle: "ACTIVE", restrictions: [], createdAt: null, version: "1" })),
        nextCursor: null,
      };
    },
    getAccountDeletionPrerequisites: () =>
      next("read", () =>
        Promise.resolve({
          allowed: true,
          ownedTenantIds: [],
          lastAdminTenantIds: [],
          policyReady: true,
          ownedTenantCount: "0",
          lastAdminTenantCount: "0",
          hasMore: false,
        }),
      ),
    createAccountDeletionChallenge: (key: string) => {
      state.keys.push(key);
      return next("send", () =>
        Promise.resolve({ challengeId: "d-1", expiresAt: null, delivery: "EMAIL", maskedDestination: "a•••@example.com" }),
      );
    },
    deleteAccount: (challengeId: string, code: string, key: string) => {
      state.bodies.push({ challengeId, code, key });
      return next("delete", () =>
        Promise.resolve({ id: "op-1", type: "deleteAccount", state: "PENDING", createdAt: "x", updatedAt: "x", tenantId: null, resourceId: null, failureCode: null }),
      );
    },
  };
  return { fakeApi: api as unknown as TaskaApi, state };
});

vi.mock("../api/client", () => ({ taskaApi: fakeApi }));

const refusal = (status: number | null, code: string | null, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(status === null ? "Failed to fetch" : "the server's words"), {
    status,
    code,
    requestId: status === null ? undefined : "rid-1",
    details: null,
    ...extra,
  });

const queue = (name: "read" | "send" | "delete", ...answers: Answer[]) => {
  state.queue[name] = [...(state.queue[name] ?? []), ...answers];
};
const reject = (error: unknown): Answer => () => Promise.reject(error);
const resolve = (value: unknown): Answer => () => Promise.resolve(value);
const held = (): Answer => () => new Promise(() => {});

const blocked = (overrides: Record<string, unknown> = {}) => ({
  allowed: false,
  ownedTenantIds: ["nw"],
  lastAdminTenantIds: ["nw"],
  policyReady: true,
  ownedTenantCount: "1",
  lastAdminTenantCount: "1",
  hasMore: false,
  ...overrides,
});

function Host({ variant, onCancel, onPending }: { variant: AccountDeletionVariant; onCancel?: () => void; onPending?: (pending: boolean) => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <section>
      <h2 ref={heading} tabIndex={-1}>
        Delete account
      </h2>
      <AccountDeletion anchor={heading} onCancel={onCancel} onPending={onPending} variant={variant} />
    </section>
  );
}

function open(variant: AccountDeletionVariant = "panel") {
  const onCancel = vi.fn();
  const onPending = vi.fn();
  const harness = companiesHarness({ companyId: variant === "panel" ? "northwind" : null, path: "/" });
  render(<Host onCancel={variant === "panel" ? onCancel : undefined} onPending={onPending} variant={variant} />, { wrapper: harness.wrapper });
  return { onCancel, onPending, harness };
}

/** Text on screen, not the status region's echo of it. */
const SHOWN = { ignore: "script, style, .visually-hidden *" };
const status = () => document.querySelector('.deletion-body > [role="status"]') as HTMLElement;
/** The body's buttons, not the request id's copy button. */
const buttonNames = () => screen.getAllByRole("button").filter((button) => !button.classList.contains("request-id")).map((button) => button.textContent);
const heading = () => screen.getByRole("heading", { name: "Delete account" });

async function toCodeStep() {
  fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
  return screen.findByLabelText("Code");
}

async function pressDelete(code = "12345678", tick = true) {
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: code } });
  const box = screen.getByRole("checkbox");
  if (tick && !(box as HTMLInputElement).checked) fireEvent.click(box);
  fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
}

beforeEach(() => {
  state.calls = [];
  state.keys = [];
  state.bodies = [];
  state.tenants = [{ id: "nw", name: "Northwind" }];
  state.tenantsFail = false;
  state.queue = {};
  forgetAccountDeletion();
});

describe("the read (R3, R4, B7)", () => {
  it("on arrival: the heading focused, three bars and «Checking your companies», no button; then the consequences and Send code", async () => {
    queue("read", held());
    open();
    expect(heading()).toHaveFocus();
    expect(document.querySelectorAll(".deletion-skeleton .value-skeleton")).toHaveLength(3);
    expect(status()).toHaveTextContent("Checking your companies");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("allowed: R6's six lines, the account's address, Send code · Cancel, and the status says so — one read", async () => {
    open();
    expect(await screen.findByText("We’ll send a code to anna@example.com.", SHOWN)).toBeInTheDocument();
    expect(screen.getByText(/^You’re signed out of Taska everywhere at once/, SHOWN)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "What happens to your data" })).toBeInTheDocument();
    expect(screen.getByText(/^Backups|Backups that still contain it/, SHOWN)).toBeInTheDocument();
    expect(screen.getByText("Anything under a legal hold is also kept separately, until the hold ends.", SHOWN)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send code" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(status()).toHaveTextContent("Your account can be deleted.");
    expect(state.calls.filter((call) => call === "read")).toHaveLength(1);
    // Email only (B1): no channel to choose.
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("not ready wins over the blockers: one sentence and Cancel only", async () => {
    queue("read", resolve(blocked({ policyReady: false })));
    open();
    expect(await screen.findByText("Taska can’t delete accounts yet.", SHOWN)).toBeInTheDocument();
    expect(screen.queryByText("Companies you own", SHOWN)).toBeNull();
    expect(buttonNames()).toEqual(["Cancel"]);
  });

  it("allowed false with nothing to name: the generic sentence and Check again", async () => {
    queue("read", resolve(blocked({ ownedTenantIds: [], lastAdminTenantIds: [], ownedTenantCount: "0", lastAdminTenantCount: "0" })));
    open();
    expect(await screen.findByText("Your account can’t be deleted right now.", SHOWN)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check again" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send code" })).toBeNull();
  });

  it("refused: the generic sentence with the server's words and id; no status: unreachable; 429: the wait; a 200 that does not narrow: no words", async () => {
    queue("read", reject(refusal(503, "DEPENDENCY_UNAVAILABLE")));
    open();
    expect(await screen.findByText("Taska couldn’t check whether your account can be deleted.", SHOWN)).toBeInTheDocument();
    expect(screen.getByText("the server's words", SHOWN)).toBeInTheDocument();
    expect(screen.getByText("rid-1", SHOWN)).toBeInTheDocument();
    // Not live: the status says it.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(status()).toHaveTextContent("Taska couldn’t check whether your account can be deleted.");

    queue("read", reject(refusal(null, null)));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server could not be reached, so Taska couldn’t check your companies.", SHOWN)).toBeInTheDocument();
    // Focus moves in a passive effect after the commit that draws the answer — under load `findBy*` can land in between.
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus());

    queue("read", reject(refusal(429, "RATE_LIMITED", { retryAfterSeconds: 42 })));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/^Too many attempts\. Try again in/, SHOWN)).toBeInTheDocument();

    queue("read", reject(new MalformedAnswerError()));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/^Too many attempts/, SHOWN)).toBeNull());
    expect(screen.getByText("Taska couldn’t check whether your account can be deleted.", SHOWN)).toBeInTheDocument();
    expect(screen.queryByText("rid-1", SHOWN)).toBeNull();

    // A read that lands the state somewhere else: focus to the heading.
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Send code" })).toBeInTheDocument();
    await waitFor(() => expect(heading()).toHaveFocus());
  });
});

describe("blocked (R5, N1)", () => {
  it("both groups with the server's counts, names from the companies list sorted, links to where each is fixed, the rest as «and N more»", async () => {
    state.tenants = [
      { id: "um", name: "Umbrella" },
      { id: "ac", name: null },
      { id: "nw", name: "Northwind" },
    ];
    queue("read", resolve(blocked({ ownedTenantIds: ["um", "nw", "ac", "gone"], ownedTenantCount: "6", lastAdminTenantIds: ["nw"], lastAdminTenantCount: "1" })));
    open();
    expect(await screen.findByText("Your account can’t be deleted yet.", SHOWN)).toBeInTheDocument();
    expect(status()).toHaveTextContent("Your account can’t be deleted yet.");
    const owned = screen.getByRole("heading", { level: 3, name: "Companies you own 6" }).closest("section") as HTMLElement;
    const links = within(owned).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["Northwind", "Umbrella", "Unnamed company"]);
    expect(links[0]).toHaveAttribute("href", "/c/nw/settings/company");
    expect(links[0]).toHaveAccessibleDescription(OWNED_GROUP_TEXT);
    // «Settings › General» never breaks at the «›» (art-director build note 2).
    expect(OWNED_GROUP_TEXT).toContain("Settings\u00a0›\u00a0General");
    expect(LAST_ADMIN_GROUP_TEXT).toContain("Settings\u00a0›\u00a0Members");
    expect(within(owned).getByText("and 3 more")).toBeInTheDocument();
    expect(within(owned).getByText(/^Only a paid company with a current paid period can be transferred\./)).toBeInTheDocument();
    const lastAdmin = screen.getByRole("heading", { level: 3, name: "Companies where you’re the only active admin 1" }).closest("section") as HTMLElement;
    // The same company in both groups: the client does not dedupe.
    expect(within(lastAdmin).getByRole("link", { name: "Northwind" })).toHaveAttribute("href", "/c/nw/settings/members");
    expect(screen.queryByRole("button", { name: "Send code" })).toBeNull();
  });

  it("the list failed: «{n} companies — their names couldn't be loaded.»", async () => {
    state.tenantsFail = true;
    queue("read", resolve(blocked({ ownedTenantCount: "3", ownedTenantIds: ["a", "b", "c"], lastAdminTenantCount: "0", lastAdminTenantIds: [] })));
    open();
    expect(await screen.findByText("3 companies — their names couldn’t be loaded.", SHOWN)).toBeInTheDocument();
  });

  it("Check again: content stays while it is out; still blocked keeps focus on it; allowed moves it to the heading", async () => {
    queue("read", resolve(blocked()));
    open();
    const again = await screen.findByRole("button", { name: "Check again" });
    let finish!: (value: unknown) => void;
    queue("read", () => new Promise((done) => (finish = done)));
    again.focus();
    fireEvent.click(again);
    expect(again).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Your account can’t be deleted yet.", SHOWN)).toBeInTheDocument();
    await act(async () => finish(blocked()));
    expect(screen.getByRole("button", { name: "Check again" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByRole("button", { name: "Send code" })).toBeInTheDocument();
    await waitFor(() => expect(heading()).toHaveFocus());
  });
});

describe("Send code (R7, R7 amended, R10 amended, B5b)", () => {
  it("one key per press; a press nothing answered sends the same key; the 201 opens the code step with focus on Code", async () => {
    queue("send", reject(refusal(null, null)));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The server could not be reached, so the code may or may not have been sent. Send it again to make sure.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    expect(await screen.findByLabelText("Code")).toHaveFocus();
    expect(state.keys[0]).toBe(state.keys[1]);
    expect(screen.getByText("We sent a code to a•••@example.com.", SHOWN)).toBeInTheDocument();
    // The consequences stay above (R8).
    expect(screen.getByText("Anything under a legal hold is also kept separately, until the hold ends.", SHOWN)).toBeInTheDocument();
  });

  it("a 201 for another purpose: the unreadable sentence, no id; the next press a new key", async () => {
    queue("send", reject(new MalformedAnswerError()));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Taska’s answer couldn’t be read, so no code it may have sent can be used here. Send code again to get a new one.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
    expect(state.keys[0]).not.toBe(state.keys[1]);
  });

  for (const [status, code] of [
    [503, "DEPENDENCY_UNAVAILABLE"],
    [504, "INTERNAL"],
    [500, "INTERNAL"],
  ] as const) {
    it(`Send code answered ${status} ${code}: «may or may not have been sent» with the words and id, the same key next (build NB1)`, async () => {
      queue("send", reject(refusal(status, code)));
      open();
      fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The server could not be reached, so the code may or may not have been sent. Send it again to make sure.",
      );
      expect(screen.getByText("the server's words", SHOWN)).toBeInTheDocument();
      expect(screen.getByText("rid-1", SHOWN)).toBeInTheDocument();
      expect(screen.queryByText("The code was not sent.", SHOWN)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Send code" }));
      await screen.findByLabelText("Code");
      expect(state.keys[1]).toBe(state.keys[0]);
    });
  }

  it("anything else: «The code was not sent.» with the server's words and id", async () => {
    queue("send", reject(refusal(403, "SCOPE_DENIED")));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The code was not sent.");
    expect(screen.getByText("the server's words", SHOWN)).toBeInTheDocument();
  });

  it("409 LAST_ADMIN: the note at the top, focused, and a fresh read under it; 409 INVALID_STATE: neutral, the title, a read", async () => {
    queue("send", reject(refusal(409, "LAST_ADMIN")));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    queue("read", resolve(blocked()));
    const note = (await screen.findByText("No code was sent: something changed since Taska checked your companies.", SHOWN)).closest(".deletion-note");
    expect(note).toHaveFocus();
    expect(await screen.findByText("Your account can’t be deleted yet.", SHOWN)).toBeInTheDocument();
    expect(state.calls.filter((call) => call === "read")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    queue("send", reject(refusal(409, "INVALID_STATE")));
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    expect(await screen.findByText("The code was not sent.", SHOWN)).toBeInTheDocument();
    expect(screen.getByText("the server's words", SHOWN)).toBeInTheDocument();
    expect(screen.queryByText(/something changed/, SHOWN)).toBeNull();
    expect(state.calls.filter((call) => call === "read")).toHaveLength(4);
  });

  it("503 POLICY_NOT_CONFIGURED: the not-ready state with the note above it", async () => {
    queue("send", reject(refusal(503, "POLICY_NOT_CONFIGURED")));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    expect(await screen.findByText("Taska can’t delete accounts yet.", SHOWN)).toBeInTheDocument();
    expect(screen.getByText("The code was not sent.", SHOWN).closest(".deletion-note")).toHaveFocus();
    expect(buttonNames()).toEqual(["Cancel"]);
  });
});

describe("the code step (R8, R9)", () => {
  it("nothing is sent without a code, then without the tick — each with its reason and focus", async () => {
    open();
    await toCodeStep();
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    expect(screen.getByLabelText("Code")).toHaveFocus();
    expect(screen.getByLabelText("Code")).toHaveAccessibleDescription(/Enter the code\./);
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "1234 5678" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    const box = screen.getByRole("checkbox");
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(box).toHaveAccessibleDescription("Tick this box to delete your account.");
    expect(state.bodies).toEqual([]);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(state.bodies).toEqual([{ challengeId: "d-1", code: "12345678", key: expect.any(String) }]));
  });

  it("the 202: held as started, and the body stays in flight — the box inert, the buttons refusing — until the page changes", async () => {
    const { onPending } = open();
    await toCodeStep();
    await pressDelete();
    await waitFor(() => expect(heldDeletionOutcome()).toEqual({ kind: "started", operation: expect.objectContaining({ id: "op-1" }) }));
    expect(screen.getByRole("button", { name: "Delete account" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByLabelText("Code")).toHaveAttribute("readonly");
    const box = screen.getByRole("checkbox") as HTMLInputElement;
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    expect(onPending).toHaveBeenLastCalledWith(true);
  });

  it("a wrong code: the server's words, Code marked, the box still ticked, the step live", async () => {
    queue(
      "delete",
      reject(refusal(400, "VALIDATION_FAILED", { violations: [{ field: "code", code: "MISMATCH", message: "The code is not correct." }] })),
    );
    open();
    await toCodeStep();
    await pressDelete("00000000");
    expect(await screen.findByRole("alert")).toHaveTextContent("The code is not correct.");
    expect(screen.getByLabelText("Code")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Code")).toHaveAccessibleDescription(/The code is not correct\./);
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  });

  it("422 CONFIRMATION_EXPIRED: the dead code, focused; Start over is the allowed step with no read, a new key, focus on Send code", async () => {
    queue("delete", reject(refusal(422, "CONFIRMATION_EXPIRED")));
    open();
    await toCodeStep();
    await pressDelete();
    const dead = (await screen.findByText("This code can’t be used any more. Start over to get a new one.", SHOWN)).closest(".settings-account-dead");
    expect(dead).toHaveFocus();
    expect(screen.queryByLabelText("Code")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(screen.getByRole("button", { name: "Send code" })).toHaveFocus();
    expect(state.calls.filter((call) => call === "read")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
    expect(state.keys[0]).not.toBe(state.keys[1]);
  });

  it("422 CONFIRMATION_REQUIRED and IDEMPOTENCY_CONFLICT keep the step live: «Your account was not deleted.» with the words, a new key", async () => {
    queue("delete", reject(refusal(422, "CONFIRMATION_REQUIRED")), reject(refusal(409, "IDEMPOTENCY_CONFLICT")));
    open();
    await toCodeStep();
    await pressDelete();
    expect(await screen.findByRole("alert")).toHaveTextContent("Your account was not deleted.");
    expect(screen.getByLabelText("Code")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(state.bodies).toHaveLength(2));
    expect(state.bodies[0].key).not.toBe(state.bodies[1].key);
    expect(await screen.findByRole("alert")).toHaveTextContent("Your account was not deleted.");
  });

  it("409 OWNER_MEMBERSHIP_PROTECTED: «something changed» on top, the code step gone, a fresh read; INVALID_STATE: «Taska didn't accept this request.»", async () => {
    queue("delete", reject(refusal(409, "OWNER_MEMBERSHIP_PROTECTED")));
    open();
    await toCodeStep();
    queue("read", resolve(blocked()));
    await pressDelete();
    const note = (await screen.findByText("Your account was not deleted: something changed since Taska checked your companies.", SHOWN)).closest(".deletion-note");
    expect(note).toHaveFocus();
    expect(screen.queryByLabelText("Code")).toBeNull();
    expect(await screen.findByText("Your account can’t be deleted yet.", SHOWN)).toBeInTheDocument();

    forgetAccountDeletion();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await toCodeStep();
    queue("delete", reject(refusal(409, "INVALID_STATE")));
    await pressDelete();
    expect(await screen.findByText("Taska didn’t accept this request.", SHOWN)).toBeInTheDocument();
    expect(screen.queryByText(/not deleted/, SHOWN)).toBeNull();
  });

  it("503 POLICY_NOT_CONFIGURED: «not deleted, can't delete accounts yet» and Cancel only", async () => {
    queue("delete", reject(refusal(503, "POLICY_NOT_CONFIGURED")));
    open();
    await toCodeStep();
    await pressDelete();
    expect(await screen.findByText("Your account was not deleted. Taska can’t delete accounts yet.", SHOWN)).toBeInTheDocument();
    expect(screen.queryByText("Taska can’t delete accounts yet.", SHOWN)).toBeNull();
    expect(buttonNames()).toEqual(["Cancel"]);
  });

  it("a 202 that says FAILED: «not deleted» with the failure and the operation, no outcome held, and a fresh read", async () => {
    queue("delete", resolve({ id: "op-9", type: "x", state: "FAILED", createdAt: "x", updatedAt: "x", tenantId: null, resourceId: null, failureCode: "DEPENDENCY_UNAVAILABLE" }));
    open();
    await toCodeStep();
    await pressDelete();
    expect(await screen.findByText("DEPENDENCY_UNAVAILABLE · operation op-9", SHOWN)).toBeInTheDocument();
    expect(screen.getByText("Your account was not deleted.", SHOWN).closest(".deletion-note")).toHaveFocus();
    expect(heldDeletionOutcome()).toBeNull();
    await waitFor(() => expect(state.calls.filter((call) => call === "read")).toHaveLength(2));
  });

  it("a lost answer: «may or may not», the same key and body again; then a 403 is not «not deleted» either; then the 202", async () => {
    queue("delete", reject(refusal(null, null)), reject(refusal(403, "SCOPE_DENIED")));
    open();
    await toCodeStep();
    await pressDelete();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The server could not be reached, so your account may or may not have been deleted. Press Delete account again to make sure.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(state.bodies).toHaveLength(2));
    expect(state.bodies[1]).toEqual(state.bodies[0]);
    // Not definite after an unknown press: still «may or may not», now with the server's words and id (build NB1).
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The server could not be reached, so your account may or may not have been deleted. Press Delete account again to make sure.",
    );
    expect(screen.getByText("the server's words", SHOWN)).toBeInTheDocument();
    expect(screen.getByText("rid-1", SHOWN)).toBeInTheDocument();
    expect(screen.queryByText(/not deleted|didn’t accept/, SHOWN)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(state.bodies).toHaveLength(3));
    expect(state.bodies[2]).toEqual(state.bodies[0]);
    await waitFor(() => expect(heldDeletionOutcome()?.kind).toBe("started"));
  });

  for (const [status, code] of [
    [503, "DEPENDENCY_UNAVAILABLE"],
    [504, "INTERNAL"],
    [500, "INTERNAL"],
  ] as const) {
    it(`a first press answered ${status} ${code} is unknown: «may or may not» with the words and id, still lost, the same key next (build NB1)`, async () => {
      queue("delete", reject(refusal(status, code)), held());
      open();
      await toCodeStep();
      await pressDelete();
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(
        "The server could not be reached, so your account may or may not have been deleted. Press Delete account again to make sure.",
      );
      expect(screen.getByText("the server's words", SHOWN)).toBeInTheDocument();
      expect(screen.getByText("rid-1", SHOWN)).toBeInTheDocument();
      expect(screen.queryByText(/not deleted/, SHOWN)).toBeNull();
      expect(accountDeletionLost()).toBe(true);
      expect(screen.getByLabelText("Code")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
      await waitFor(() => expect(state.bodies).toHaveLength(2));
      expect(state.bodies[1]).toEqual(state.bodies[0]);
    });
  }

  it("503 POLICY_NOT_CONFIGURED stays definite: «not deleted, can't delete accounts yet», nothing lost", async () => {
    queue("delete", reject(refusal(503, "POLICY_NOT_CONFIGURED")));
    open();
    await toCodeStep();
    await pressDelete();
    expect(await screen.findByText("Your account was not deleted. Taska can’t delete accounts yet.", SHOWN)).toBeInTheDocument();
    expect(accountDeletionLost()).toBe(false);
  });

  it("a delete that never left (WorkspaceClosedError): no alert, no «may or may not», no «not deleted» (release-reviewer note 1)", async () => {
    queue("delete", reject(new WorkspaceClosedError()));
    open();
    await toCodeStep();
    await pressDelete();
    await waitFor(() => expect(state.bodies).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete account" })).not.toHaveAttribute("aria-disabled"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/may or may not|not deleted/, SHOWN)).toBeNull();
  });

  it("an outcome this tab cannot confirm is held as unconfirmed, in flight until the page changes", async () => {
    queue("delete", reject(new DeletionUnconfirmedError()));
    open();
    await toCodeStep();
    await pressDelete();
    await waitFor(() => expect(heldDeletionOutcome()).toEqual({ kind: "unconfirmed" }));
    expect(screen.getByRole("button", { name: "Delete account" })).toHaveAttribute("aria-disabled", "true");
  });
});

describe("keyboard (R13, R17)", () => {
  it("Esc is Cancel in Settings while nothing is out, and nothing while Send code is", async () => {
    const { onCancel } = open();
    const send = await screen.findByRole("button", { name: "Send code" });
    queue("send", held());
    fireEvent.click(send);
    await waitFor(() => expect(send).toHaveAttribute("aria-disabled", "true"));
    fireEvent.keyDown(send, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("Esc is Cancel on the read and the allowed step", async () => {
    const { onCancel } = open();
    fireEvent.keyDown(await screen.findByRole("button", { name: "Send code" }), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("the page's differences (R17)", () => {
  it("one full-width action per state and «Back to companies» last; on the code step Start over over it; Esc does nothing", async () => {
    open("page");
    const send = await screen.findByRole("button", { name: "Send code" });
    expect(send).toHaveClass("auth-retry");
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    const back = screen.getByRole("link", { name: "Back to companies" });
    expect(back).toHaveAttribute("href", "/companies");
    fireEvent.keyDown(send, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Send code" })).toBeInTheDocument();
    await toCodeStep();
    const ghosts = document.querySelector(".auth-ghosts") as HTMLElement;
    expect(within(ghosts).getByRole("button", { name: "Start over" })).toBeInTheDocument();
    expect(within(ghosts).getByRole("link", { name: "Back to companies" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete account" })).toHaveClass("auth-retry", "member-confirm-accept");
  });

  it("in flight the ghosts refuse", async () => {
    queue("delete", held());
    open("page");
    await toCodeStep();
    await pressDelete();
    const back = screen.getByRole("link", { name: "Back to companies" });
    await waitFor(() => expect(back).toHaveAttribute("aria-disabled", "true"));
    expect(screen.getByRole("button", { name: "Start over" })).toHaveAttribute("aria-disabled", "true");
  });
});
