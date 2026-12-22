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
 * addendum; api-contract-guard B1–B7, N1; TAS-559, DESIGN.md §4.55 B): every
 * state, the refusal map, the keys, the focus path — in the Settings panel,
 * and where the page differs.
 */

type Answer = () => Promise<unknown>;

const { fakeApi, state } = vi.hoisted(() => {
  const state = {
    calls: [] as string[],
    keys: [] as string[],
    channels: [] as string[],
    bodies: [] as Array<{ challengeId: string; code: string; key: string }>,
    /** What the screen told the session layer of each press: whether an unknown answer came before. */
    afterUnknown: [] as boolean[],
    queue: {} as Record<string, Array<() => Promise<unknown>>>,
  };
  const next = (name: string, fallback: () => Promise<unknown>) => {
    state.calls.push(name);
    const answer = state.queue[name]?.shift();
    return answer ? answer() : fallback();
  };
  const api = {
    getCurrentUser: () => {
      state.calls.push("me");
      return Promise.resolve({ id: "anna", email: "anna@example.com", displayName: "Anna", status: "ACTIVE" });
    },
    currentAccountId: () => "anna",
    onWorkspaceChange: () => () => {},
    listTenants: async () => {
      state.calls.push("listTenants");
      return { items: [], nextCursor: null };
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
          reason: null,
          channels: [{ channel: "EMAIL", maskedDestination: "a***@example.com" }],
          ownedTenants: [],
          lastAdminTenants: [],
        }),
      ),
    createAccountDeletionChallenge: (channel: string, key: string) => {
      state.channels.push(channel);
      state.keys.push(key);
      return next("send", () =>
        Promise.resolve({ challengeId: "d-1", expiresAt: null, delivery: "EMAIL", maskedDestination: "a•••@example.com" }),
      );
    },
    deleteAccount: (challengeId: string, code: string, key: string, options?: { afterUnknown?: boolean }) => {
      state.bodies.push({ challengeId, code, key });
      state.afterUnknown.push(options?.afterUnknown === true);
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

const prerequisites = (overrides: Record<string, unknown> = {}) => ({
  allowed: true,
  ownedTenantIds: [],
  lastAdminTenantIds: [],
  policyReady: true,
  ownedTenantCount: "0",
  lastAdminTenantCount: "0",
  hasMore: false,
  reason: null,
  channels: [{ channel: "EMAIL", maskedDestination: "a***@example.com" }],
  ownedTenants: [],
  lastAdminTenants: [],
  ...overrides,
});

const blocked = (overrides: Record<string, unknown> = {}) =>
  prerequisites({
    allowed: false,
    ownedTenantIds: ["nw"],
    lastAdminTenantIds: ["nw"],
    ownedTenantCount: "1",
    lastAdminTenantCount: "1",
    reason: "OWNER_MEMBERSHIP_PROTECTED",
    ownedTenants: [{ id: "nw", name: "Northwind", lifecycle: "ACTIVE", resolutions: ["TRANSFER", "DELETE"] }],
    lastAdminTenants: [{ id: "nw", name: "Northwind" }],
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
  state.channels = [];
  state.bodies = [];
  state.afterUnknown = [];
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

  it("allowed: R6's six lines, the mask from the read, Send code · Cancel, and the status says so — one read and no other (§4.55 R7, R10)", async () => {
    open();
    expect(await screen.findByText("We’ll send a code to a***@example.com.", SHOWN)).toBeInTheDocument();
    expect(screen.getByText(/^You’re signed out of Taska everywhere at once/, SHOWN)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "What happens to your data" })).toBeInTheDocument();
    expect(screen.getByText(/^Backups|Backups that still contain it/, SHOWN)).toBeInTheDocument();
    expect(screen.getByText("Anything under a legal hold is also kept separately, until the hold ends.", SHOWN)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send code" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(status()).toHaveTextContent("Your account can be deleted.");
    expect(state.calls).toEqual(["read"]);
    // One channel: nothing to choose.
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
    expect(state.channels).toEqual(["EMAIL"]);
  });

  it("already being deleted wins over everything (§4.55 R6): one sentence, the status the same, Cancel only — no Check again", async () => {
    queue("read", resolve(blocked({ reason: "ACCOUNT_DELETING", policyReady: false })));
    open();
    expect(await screen.findByText("Your account is already being deleted.", SHOWN)).toBeInTheDocument();
    expect(status()).toHaveTextContent("Your account is already being deleted.");
    expect(screen.queryByText("Companies you own", SHOWN)).toBeNull();
    expect(screen.queryByText(/^You’re signed out of Taska everywhere/, SHOWN)).toBeNull();
    expect(buttonNames()).toEqual(["Cancel"]);
  });

  it("no channel listed with policyReady true reads as not ready, failing closed (§4.57 R13); the reason never printed", async () => {
    queue("read", resolve(prerequisites({ channels: [], reason: "SOMETHING" })));
    open();
    expect(await screen.findByText("Taska can’t delete accounts yet.", SHOWN)).toBeInTheDocument();
    expect(screen.queryByText(/no verified email or connected Telegram/, SHOWN)).toBeNull();
    expect(document.body.textContent).not.toContain("SOMETHING");
  });

  it("not ready wins over the blockers: one sentence and Cancel only", async () => {
    queue("read", resolve(blocked({ policyReady: false })));
    open();
    expect(await screen.findByText("Taska can’t delete accounts yet.", SHOWN)).toBeInTheDocument();
    expect(screen.queryByText("Companies you own", SHOWN)).toBeNull();
    expect(buttonNames()).toEqual(["Cancel"]);
  });

  it("allowed false with nothing to name: the generic sentence and Check again — the reason never printed", async () => {
    queue(
      "read",
      resolve(
        blocked({
          ownedTenantIds: [],
          lastAdminTenantIds: [],
          ownedTenantCount: "0",
          lastAdminTenantCount: "0",
          ownedTenants: [],
          lastAdminTenants: [],
          reason: "INVALID_STATE",
        }),
      ),
    );
    open();
    expect(await screen.findByText("Your account can’t be deleted right now.", SHOWN)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check again" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send code" })).toBeNull();
    expect(document.body.textContent).not.toContain("INVALID_STATE");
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

describe("blocked (R5; §4.55 R7–R9)", () => {
  it("names from the read, sorted, ten at most, «and N more» from the count; each owned row by its first known resolution", async () => {
    const owned = [
      { id: "t-1", name: "Umbrella", lifecycle: "ACTIVE", resolutions: ["TRANSFER", "DELETE"] },
      { id: "t-2", name: "", lifecycle: "SUSPENDED", resolutions: ["DELETE"] },
      { id: "t-3", name: "Acme", lifecycle: "AWAITING_PAYMENT", resolutions: ["CANCEL_CREATION"] },
      { id: "t-4", name: "Bolt", lifecycle: "DELETING", resolutions: ["WAIT_FOR_DELETION"] },
      { id: "t-5", name: "Cobalt", lifecycle: "ACTIVE", resolutions: ["SOMETHING_NEW"] },
    ];
    queue(
      "read",
      resolve(
        blocked({
          ownedTenantIds: owned.map((tenant) => tenant.id),
          ownedTenants: owned,
          ownedTenantCount: "8",
          lastAdminTenantIds: ["t-1"],
          lastAdminTenants: [{ id: "t-1", name: "Umbrella" }],
          lastAdminTenantCount: "1",
        }),
      ),
    );
    open();
    expect(await screen.findByText("Your account can’t be deleted yet.", SHOWN)).toBeInTheDocument();
    expect(status()).toHaveTextContent("Your account can’t be deleted yet.");
    // No second read for the names (§4.55 R7).
    expect(state.calls).toEqual(["read"]);
    const group = screen.getByRole("heading", { level: 3, name: "Companies you own 8" }).closest("section") as HTMLElement;
    expect(within(group).getByText("You can’t leave a company you own.")).toBeInTheDocument();
    expect(within(group).queryByText(/^Only a paid company/)).toBeNull();
    const rows = within(group).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector(".deletion-owned-name")?.textContent ?? row.textContent)).toEqual([
      "Acme",
      "Bolt",
      "Cobalt",
      "Umbrella",
      "Unnamed company",
      "and 3 more",
    ]);
    const row = (name: string) => rows.find((item) => item.querySelector(".deletion-owned-name")?.textContent === name) as HTMLElement;
    // CANCEL_CREATION: the whole row a link to the company's projects.
    expect(within(row("Acme")).getByRole("link")).toHaveAttribute("href", "/c/t-3/projects");
    expect(row("Acme")).toHaveTextContent("Cancel its creation — it hasn’t opened yet.");
    // WAIT_FOR_DELETION has no link; DELETE opens its owner-only section.
    expect(within(row("Bolt")).queryByRole("link")).toBeNull();
    expect(row("Bolt")).toHaveTextContent("It’s being deleted. Check again once it’s gone.");
    expect(within(row("Unnamed company")).getByRole("link")).toHaveAttribute("href", "/c/t-2/company/delete");
    expect(row("Unnamed company").querySelector(".deletion-owned-guidance")?.textContent).toBe("Delete it in Company\u00a0›\u00a0Delete company.");
    // An unknown resolution: the name alone, a link to Company › General.
    expect(within(row("Cobalt")).getByRole("link")).toHaveAttribute("href", "/c/t-5/company/general");
    expect(row("Cobalt").querySelector(".deletion-owned-guidance")).toBeNull();
    // TRANSFER: Company › General, never through `/settings`.
    const umbrella = within(row("Umbrella")).getByRole("link");
    expect(umbrella).toHaveAttribute("href", "/c/t-1/company/general");
    expect(umbrella.querySelector(".deletion-owned-guidance")?.textContent).toBe("Transfer ownership in Company\u00a0›\u00a0General.");
    expect(row("Umbrella").querySelector(".deletion-owned-name")).toHaveAttribute("title", "Umbrella");
    // The last admin's group: Company › Members, with its no-break spaces (§4.55 R9).
    const lastAdmin = screen.getByRole("heading", { level: 3, name: "Companies where you’re the only active admin 1" }).closest("section") as HTMLElement;
    expect(within(lastAdmin).getByRole("link", { name: "Umbrella" })).toHaveAttribute("href", "/c/t-1/company/members");
    expect(LAST_ADMIN_GROUP_TEXT).toContain("Company\u00a0›\u00a0Members");
    expect(OWNED_GROUP_TEXT).toBe("You can’t leave a company you own.");
    expect(screen.queryByRole("button", { name: "Send code" })).toBeNull();
  });

  it("a count with nobody named: «{n} companies», not a link; one company — «1 company»", async () => {
    queue(
      "read",
      resolve(
        blocked({
          ownedTenantCount: "3",
          ownedTenantIds: [],
          ownedTenants: [],
          lastAdminTenantCount: "1",
          lastAdminTenantIds: [],
          lastAdminTenants: [],
        }),
      ),
    );
    open();
    expect(await screen.findByText("3 companies", SHOWN)).toBeInTheDocument();
    expect(screen.getByText("1 company", SHOWN)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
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

describe("the channel (§4.55 R10, R11)", () => {
  const both = () =>
    prerequisites({
      channels: [
        { channel: "TELEGRAM", maskedDestination: "Telegram (привязан)" },
        { channel: "EMAIL", maskedDestination: "a***@example.com" },
      ],
    });

  it("two: a radio group, Email first and chosen with its mask, Telegram with none — the server's mask never printed", async () => {
    queue("read", resolve(both()));
    open();
    const group = await screen.findByRole("group", { name: "Send the code to" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((radio) => radio.getAttribute("value"))).toEqual(["EMAIL", "TELEGRAM"]);
    expect(within(group).getByRole("radio", { name: "Email" })).toBeChecked();
    expect(within(group).getByRole("radio", { name: "Email" })).toHaveAccessibleDescription("a***@example.com");
    expect(within(group).getByRole("radio", { name: "Telegram" })).not.toHaveAccessibleDescription();
    expect(document.body.textContent).not.toContain("привязан");
    // Tab order: the group, then Send code, then Cancel.
    const send = screen.getByRole("button", { name: "Send code" });
    expect(radios[1].compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("Telegram chosen: its channel in the body, a new key for the new choice; the code step says Telegram and its own hint", async () => {
    queue("read", resolve(both()));
    queue("send", reject(refusal(null, null)), resolve({ challengeId: "d-1", expiresAt: null, delivery: "TELEGRAM", maskedDestination: "Telegram (привязан)" }));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("radio", { name: "Telegram" }));
    expect(screen.getByRole("radio", { name: "Telegram" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    const code = await screen.findByLabelText("Code");
    expect(state.channels).toEqual(["EMAIL", "TELEGRAM"]);
    expect(state.keys[1]).not.toBe(state.keys[0]);
    expect(screen.getByText("We sent a code to your Telegram.", SHOWN)).toBeInTheDocument();
    expect(code).toHaveAccessibleDescription(/Didn’t get it\? Start over to send a new code\.$/);
    expect(document.body.textContent).not.toContain("привязан");
    // Start over keeps the choice.
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(await screen.findByRole("radio", { name: "Telegram" })).toBeChecked();
  });

  it("in flight the radios refuse a click and keep their place, not dimmed", async () => {
    queue("read", resolve(both()));
    queue("send", held());
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    const telegram = screen.getByRole("radio", { name: "Telegram" });
    await waitFor(() => expect(telegram).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(telegram);
    expect(screen.getByRole("radio", { name: "Email" })).toBeChecked();
    expect(telegram).not.toBeDisabled();
  });

  it("one channel, Telegram: the lead names it alone", async () => {
    queue("read", resolve(prerequisites({ channels: [{ channel: "TELEGRAM", maskedDestination: "Telegram (привязан)" }] })));
    open();
    expect(await screen.findByText("We’ll send a code to your Telegram.", SHOWN)).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
    expect(state.channels).toEqual(["TELEGRAM"]);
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
    // The code step's hint for an emailed code (§4.55 R11).
    expect(screen.getByLabelText("Code")).toHaveAccessibleDescription(/Check your spam folder, or start over to send a new code\./);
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

  it("a 400 on `channel`: «The code was not sent.» alone — never an empty alert, never «Invalid value» (§4.55 R3)", async () => {
    queue(
      "send",
      reject(refusal(400, "VALIDATION_FAILED", { violations: [{ field: "channel", code: "INVALID_VALUE", message: "Invalid value" }] })),
    );
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^The code was not sent\.$/);
    expect(document.body.textContent).not.toContain("Invalid value");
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

  it("503 POLICY_NOT_CONFIGURED (§4.56 S6): the note names the channel, and the read again decides — nothing ready is the not-ready state", async () => {
    const notApplied = { details: { code: "POLICY_NOT_CONFIGURED", outcome: "NOT_APPLIED" } };
    queue("read", resolve(prerequisites()), resolve(prerequisites({ allowed: false, policyReady: false, reason: "POLICY_NOT_CONFIGURED" })));
    queue("send", reject(refusal(503, "POLICY_NOT_CONFIGURED", notApplied)));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    expect(await screen.findByText("Taska can’t delete accounts yet.", SHOWN)).toBeInTheDocument();
    const note = screen.getByText("The code was not sent: Taska can’t send codes by email right now.", SHOWN).closest(".deletion-note");
    expect(note).toHaveFocus();
    expect(within(note as HTMLElement).getByText("rid-1")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("the server's words");
    expect(buttonNames()).toEqual(["Cancel"]);
  });

  it("503 POLICY_NOT_CONFIGURED on one channel of two: the choice moves to the other, a new key, whatever the re-read still lists (§4.56 S6)", async () => {
    const both = prerequisites({ channels: [{ channel: "EMAIL", maskedDestination: "a***@example.com" }, { channel: "TELEGRAM", maskedDestination: null }] });
    queue("read", resolve(both), resolve(both));
    queue("send", reject(refusal(503, "POLICY_NOT_CONFIGURED")), resolve({ challengeId: "d-1", expiresAt: null, delivery: "TELEGRAM" }));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    const note = await screen.findByText("The code was not sent: Taska can’t send codes by email right now.", SHOWN);
    await waitFor(() => expect(state.calls.filter((call) => call === "read")).toHaveLength(2));
    expect(note.closest(".deletion-note")).toHaveFocus();
    expect(await screen.findByRole("radio", { name: "Telegram" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Email" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
    expect(state.channels).toEqual(["EMAIL", "TELEGRAM"]);
    expect(state.keys[1]).not.toBe(state.keys[0]);
  });

  it("409 ACCOUNT_DELETING on Send code (§4.56 S5): «The code was not sent.» with the id, and the read again says the deletion is under way", async () => {
    queue("read", resolve(prerequisites()), resolve(prerequisites({ allowed: false, reason: "ACCOUNT_DELETING" })));
    queue("send", reject(refusal(409, "ACCOUNT_DELETING")));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    expect(await screen.findByText("Your account is already being deleted.", SHOWN)).toBeInTheDocument();
    const note = screen.getByText("The code was not sent.", SHOWN).closest(".deletion-note");
    expect(note).toHaveFocus();
    expect(within(note as HTMLElement).getByText("rid-1")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("the server's words");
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
      reject(refusal(400, "VALIDATION_FAILED", { violations: [{ field: "code", code: "INVALID_VALUE", message: "Invalid value" }] })),
    );
    open();
    await toCodeStep();
    await pressDelete("00000000");
    expect(await screen.findByRole("alert")).toHaveTextContent("That code isn’t right.");
    expect(document.body.textContent).not.toContain("Invalid value");
    expect(screen.getByLabelText("Code")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Code")).toHaveAccessibleDescription(/That code isn’t right\./);
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  });

  it("a violation of a field the step has none of: the sentence alone — never an empty alert, never «Invalid value» (§4.55 R3)", async () => {
    queue(
      "delete",
      reject(refusal(400, "VALIDATION_FAILED", { violations: [{ field: "confirmed", code: "INVALID_VALUE", message: "Invalid value" }] })),
    );
    open();
    await toCodeStep();
    await pressDelete();
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Your account was not deleted\.$/);
    expect(document.body.textContent).not.toContain("Invalid value");
    expect(screen.getByLabelText("Code")).not.toHaveAttribute("aria-invalid");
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

  it("503 POLICY_NOT_CONFIGURED (§4.56 S6): «Your account was not deleted.» with the id, then the read again decides", async () => {
    queue("delete", reject(refusal(503, "POLICY_NOT_CONFIGURED", { details: { code: "POLICY_NOT_CONFIGURED", outcome: "NOT_APPLIED" } })));
    open();
    await toCodeStep();
    await pressDelete();
    const note = (await screen.findByText("Your account was not deleted.", SHOWN)).closest(".deletion-note");
    expect(note).toHaveFocus();
    expect(within(note as HTMLElement).getByText("rid-1")).toBeInTheDocument();
    await waitFor(() => expect(state.calls.filter((call) => call === "read")).toHaveLength(2));
    expect(screen.queryByText(/can’t delete accounts yet/, SHOWN)).toBeNull();
    expect(document.body.textContent).not.toContain("the server's words");
  });

  it("409 ACCOUNT_DELETING on Delete account (§4.56 S5) is the deletion accepted: held as started with no operation, in flight until the page changes", async () => {
    queue("delete", reject(refusal(409, "ACCOUNT_DELETING")));
    open();
    await toCodeStep();
    await pressDelete();
    await waitFor(() => expect(heldDeletionOutcome()).toEqual({ kind: "started", operation: null }));
    expect(screen.getByRole("button", { name: "Delete account" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/not deleted/, SHOWN)).toBeNull();
    expect(accountDeletionLost()).toBe(false);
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

  it("after a lost answer a code that is not eight digits is refused here — no request, still unknown — and the next press goes as after an unknown one (H1b)", async () => {
    queue("delete", reject(refusal(null, null)));
    open();
    await toCodeStep();
    await pressDelete();
    expect(await screen.findByRole("alert")).toHaveTextContent(/may or may not have been deleted/);
    const code = screen.getByLabelText("Code");
    for (const typed of ["1234567", "123456789", "1234 567x"]) {
      fireEvent.change(code, { target: { value: typed } });
      fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
      expect(code, typed).toHaveFocus();
      expect(code, typed).toHaveAttribute("aria-invalid", "true");
      expect(code, typed).toHaveAccessibleDescription(/That code isn’t right\./);
      expect(state.bodies, typed).toHaveLength(1);
      expect(accountDeletionLost(), typed).toBe(true);
    }
    // The outcome is still unknown, and the note says so.
    expect(screen.getByRole("alert")).toHaveTextContent(/may or may not have been deleted/);
    fireEvent.change(code, { target: { value: "1234-5678" } });
    expect(code).not.toHaveAccessibleDescription(/That code isn’t right\./);
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(state.bodies).toHaveLength(2));
    expect(state.bodies[1]).toMatchObject({ challengeId: "d-1", code: "12345678" });
    expect(state.afterUnknown).toEqual([false, true]);
    await waitFor(() => expect(heldDeletionOutcome()?.kind).toBe("started"));
  });

  it("before any press, too: a code that is not eight digits is R3's sentence on Code, before the tick is asked for", async () => {
    open();
    await toCodeStep();
    await pressDelete("1234567", false);
    const code = screen.getByLabelText("Code");
    expect(code).toHaveFocus();
    expect(code).toHaveAccessibleDescription(/That code isn’t right\./);
    expect(screen.getByRole("checkbox")).not.toHaveAttribute("aria-invalid");
    expect(state.bodies).toEqual([]);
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

  it("503 POLICY_NOT_CONFIGURED with no details.outcome stays definite: «not deleted», nothing lost (§4.56 S6, N-2)", async () => {
    queue("delete", reject(refusal(503, "POLICY_NOT_CONFIGURED")));
    open();
    await toCodeStep();
    await pressDelete();
    expect(await screen.findByText("Your account was not deleted.", SHOWN)).toBeInTheDocument();
    expect(accountDeletionLost()).toBe(false);
  });

  it("a 503 whose details.outcome is UNKNOWN is «may or may not», whatever its code (N-2)", async () => {
    queue(
      "delete",
      reject(refusal(503, "POLICY_NOT_CONFIGURED", { details: { code: "POLICY_NOT_CONFIGURED", outcome: "UNKNOWN" } })),
    );
    open();
    await toCodeStep();
    await pressDelete();
    expect(await screen.findByRole("alert")).toHaveTextContent(/your account may or may not have been deleted/);
    expect(accountDeletionLost()).toBe(true);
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
