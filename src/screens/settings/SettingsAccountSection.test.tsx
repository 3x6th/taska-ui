import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MalformedAnswerError } from "../../api/accountCredentials";
import type { TaskaApi } from "../../api/TaskaApi";
import { companiesHarness } from "../../test/companiesHarness";
import { SettingsAccountSection } from "./SettingsAccountSection";

/*
 * Settings › Account (TAS-527, art-director B1, B6–B13; TAS-559, DESIGN.md
 * §4.55 A): the two rows from `["me"]` and nothing else on first paint; the
 * email change in two steps by code, the password cleared on the 201, Send a
 * new code with its countdown, an address taken, a Taska administrator, an
 * account with no password; the password change; one form at a time; the
 * success line; the focus table.
 */

const CHALLENGE = { challengeId: "c-1", expiresAt: null, delivery: "EMAIL", maskedDestination: "a•••@example.com", retryAfterSeconds: null };

const { fakeApi, state } = vi.hoisted(() => {
  const state = {
    calls: [] as string[],
    meFails: false,
    meHeld: null as Promise<void> | null,
    email: "anna@example.com",
    passwordSet: undefined as boolean | undefined,
    starts: [] as Array<{ newEmail: string; currentPassword: string | null; key: string }>,
    confirms: [] as Array<{ challengeId: string; code: string; key: string }>,
    resends: [] as Array<{ challengeId: string; key: string }>,
    changes: [] as Array<{ currentPassword: string; newPassword: string; key: string }>,
    answers: [] as Array<() => Promise<unknown>>,
  };
  const next = <T,>(fallback: () => Promise<T>) => {
    const answer = state.answers.shift();
    return (answer ? answer() : fallback()) as Promise<T>;
  };
  const api = {
    getCurrentUser: async () => {
      state.calls.push("getCurrentUser");
      if (state.meHeld) await state.meHeld;
      if (state.meFails) throw Object.assign(new Error("down"), { status: 503, code: "DEPENDENCY_UNAVAILABLE", requestId: "rid-me" });
      return {
        id: "anna",
        email: state.email,
        displayName: "Anna",
        status: "ACTIVE",
        ...(state.passwordSet === undefined ? {} : { passwordSet: state.passwordSet }),
      };
    },
    requestAccountEmailChange: (newEmail: string, currentPassword: string | null, key: string) => {
      state.calls.push("requestAccountEmailChange");
      state.starts.push({ newEmail, currentPassword, key });
      return next(() =>
        Promise.resolve({ challengeId: "c-1", expiresAt: null, delivery: "EMAIL", maskedDestination: "a•••@example.com", retryAfterSeconds: null }),
      );
    },
    resendAccountEmailChange: (challengeId: string, key: string) => {
      state.calls.push("resendAccountEmailChange");
      state.resends.push({ challengeId, key });
      return next(() =>
        Promise.resolve({ challengeId, expiresAt: null, delivery: "EMAIL", maskedDestination: "a***@example.com", retryAfterSeconds: 60 }),
      );
    },
    confirmAccountEmailChange: (challengeId: string, code: string, key: string) => {
      state.calls.push("confirmAccountEmailChange");
      state.confirms.push({ challengeId, code, key });
      return next(() => Promise.resolve(undefined));
    },
    changeAccountPassword: (currentPassword: string, newPassword: string, key: string) => {
      state.calls.push("changeAccountPassword");
      state.changes.push({ currentPassword, newPassword, key });
      return next(() => Promise.resolve(undefined));
    },
    // TAS-508: the deletion panel's read and the companies' names.
    listTenants: async () => ({ items: [], nextCursor: null }),
    getAccountDeletionPrerequisites: () => {
      state.calls.push("getAccountDeletionPrerequisites");
      return next(() =>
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
      );
    },
    createAccountDeletionChallenge: () => {
      state.calls.push("createAccountDeletionChallenge");
      return next(() => Promise.resolve({ challengeId: "d-1", expiresAt: null, delivery: "EMAIL", maskedDestination: "a•••@example.com" }));
    },
  };
  return { fakeApi: api as unknown as TaskaApi, state };
});

vi.mock("../../api/client", () => ({ taskaApi: fakeApi }));

const refusal = (status: number | null, code: string | null, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(status === null ? "Failed to fetch" : "the server's words"), {
    status,
    code,
    requestId: status === null ? undefined : "rid-1",
    details: null,
    ...extra,
  });

function Forgot() {
  const location = useLocation();
  return <p data-testid="forgot">{JSON.stringify(location.state)}</p>;
}

function open() {
  const harness = companiesHarness({ companyId: "northwind", path: "/settings/account" });
  render(
    <Routes>
      <Route element={<SettingsAccountSection />} path="/settings/account" />
      <Route element={<Forgot />} path="/forgot-password" />
    </Routes>,
    { wrapper: harness.wrapper },
  );
  return harness;
}

beforeEach(() => {
  state.calls = [];
  state.meFails = false;
  state.meHeld = null;
  state.email = "anna@example.com";
  state.passwordSet = undefined;
  state.starts = [];
  state.confirms = [];
  state.resends = [];
  state.changes = [];
  state.answers = [];
});

afterEach(() => {
  vi.useRealTimers();
});

const emailRow = () => screen.getByRole("heading", { name: "Email" }).closest("li") as HTMLElement;
const passwordRow = () => screen.getByRole("heading", { name: "Password" }).closest("li") as HTMLElement;

async function toCodeStep() {
  fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
  fireEvent.change(screen.getByLabelText("New email"), { target: { value: " anna.new@example.com " } });
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "hunter2" } });
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  return screen.findByLabelText("Code");
}

describe("Settings › Account at rest", () => {
  it("draws both rows from the account alone — one read, which the shell shares", async () => {
    open();
    expect(screen.getByText("This email and password sign you in to every company you belong to.")).toBeInTheDocument();
    expect(await within(emailRow()).findByText("anna@example.com")).toBeInTheDocument();
    expect(within(passwordRow()).getByText("Changing it needs your current password.")).toBeInTheDocument();
    expect(state.calls).toEqual(["getCurrentUser"]);
  });

  it("while the account is read: the address's bar and no Change email; the password row whole", () => {
    state.meHeld = new Promise(() => {});
    open();
    expect(emailRow().querySelector(".value-skeleton")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Change email" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change password" })).toBeInTheDocument();
  });

  it("an account that could not be read: one sentence, no Change email, and the password row still works", async () => {
    state.meFails = true;
    open();
    expect(await screen.findByText("Your email could not be loaded.", undefined, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change email" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByLabelText("Current password")).toHaveFocus();
  });
});

describe("an account with no password yet (§4.42 «Пароля нет», TAS-556)", () => {
  it("says so in the row, with no Change password: Set a password goes to /forgot-password with the address", async () => {
    state.passwordSet = false;
    open();
    expect(
      await within(passwordRow()).findByText("This account has no password yet. You can set one with a link sent to anna@example.com."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change password" })).not.toBeInTheDocument();
    expect(within(passwordRow()).queryByText("Changing it needs your current password.")).not.toBeInTheDocument();
    fireEvent.click(within(passwordRow()).getByRole("link", { name: "Set a password" }));
    expect(screen.getByTestId("forgot")).toHaveTextContent('{"email":"anna@example.com"}');
  });

  it("the lead says the email alone signs in (art-director B1)", async () => {
    state.passwordSet = false;
    open();
    expect(await screen.findByText("This email signs you in to every company you belong to.")).toBeInTheDocument();
    expect(screen.queryByText("This email and password sign you in to every company you belong to.")).not.toBeInTheDocument();
  });

  it("the Email row keeps Change email, with no second line (§4.55 R5: a fresh sign-in stands in for the password)", async () => {
    state.passwordSet = false;
    open();
    expect(await within(emailRow()).findByText("anna@example.com")).toBeInTheDocument();
    expect(within(emailRow()).getByRole("button", { name: "Change email" })).toBeInTheDocument();
    expect(within(emailRow()).queryByText("Set a password first to change your email.")).not.toBeInTheDocument();
    expect(within(emailRow()).getAllByText(/./, { selector: "p" })).toHaveLength(1);
  });

  it("step 1: the lead first, New email described by it and focused, no Current password, no Forgot link; the body has no password", async () => {
    state.passwordSet = false;
    open();
    fireEvent.click(await within(emailRow()).findByRole("button", { name: "Change email" }));
    const lead = screen.getByText("Your account has no password, so you can change your email only within 5 minutes of signing in.");
    const newEmail = screen.getByLabelText("New email");
    expect(newEmail).toHaveFocus();
    expect(newEmail).toHaveAccessibleDescription(lead.textContent ?? "");
    expect(lead.compareDocumentPosition(newEmail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByLabelText("Current password")).toBeNull();
    expect(screen.queryByRole("link", { name: "Forgot your current password?" })).toBeNull();
    fireEvent.change(newEmail, { target: { value: "anna.new@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
    expect(state.starts).toEqual([{ newEmail: "anna.new@example.com", currentPassword: null, key: expect.any(String) }]);
    // Start over from here: New email, not a password field.
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(screen.getByLabelText("New email")).toHaveFocus();
  });

  it("a 403 REAUTHENTICATION_REQUIRED is a sign-in too old (§4.56 S3): the client's sentence and the id, nothing marked, no server words", async () => {
    state.passwordSet = false;
    state.answers.push(() => Promise.reject(refusal(403, "REAUTHENTICATION_REQUIRED")));
    open();
    fireEvent.click(await within(emailRow()).findByRole("button", { name: "Change email" }));
    fireEvent.change(screen.getByLabelText("New email"), { target: { value: "anna.new@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "It’s been more than 5 minutes since you signed in. Sign out and sign in again, then change your email right away.",
    );
    expect(screen.getByText("rid-1")).toBeInTheDocument();
    expect(screen.getByLabelText("New email")).not.toHaveAttribute("aria-invalid");
    expect(document.body.textContent).not.toContain("Invalid value");
    expect(document.body.textContent).not.toContain("the server's words");
  });

  it("true, or the flag absent, keeps the change", async () => {
    for (const passwordSet of [true, undefined]) {
      state.passwordSet = passwordSet;
      open();
      expect(await within(emailRow()).findByText("anna@example.com")).toBeInTheDocument();
      expect(screen.getByText("This email and password sign you in to every company you belong to.")).toBeInTheDocument();
      expect(within(emailRow()).getByRole("button", { name: "Change email" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Change password" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Set a password" })).not.toBeInTheDocument();
      cleanup();
    }
  });

  it("refuses while a write of the deletion panel is out", async () => {
    state.passwordSet = false;
    open();
    await within(emailRow()).findByText("anna@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
    const send = await screen.findByRole("button", { name: "Send code" });
    state.answers.push(() => new Promise(() => {}));
    fireEvent.click(send);
    const link = within(passwordRow()).getByRole("link", { name: "Set a password" });
    await waitFor(() => expect(link).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(link);
    expect(screen.queryByTestId("forgot")).toBeNull();
  });
});

describe("the email change", () => {
  it("step 1: New email focused; empty fields send nothing, the first empty focused, each with its reason", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    expect(screen.getByLabelText("New email")).toHaveFocus();
    expect(screen.getByLabelText("New email")).toHaveAttribute("autocomplete", "email");
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    expect(state.starts).toEqual([]);
    expect(screen.getByLabelText("New email")).toHaveAccessibleDescription("Enter the new email address.");
    expect(screen.getByLabelText("Current password")).toHaveAccessibleDescription("Enter your current password.");
    expect(screen.getByLabelText("New email")).toHaveFocus();
  });

  it("the 201: the code step, the password gone from the form, the sentence describing the code", async () => {
    open();
    const code = await toCodeStep();
    expect(state.starts).toEqual([{ newEmail: "anna.new@example.com", currentPassword: "hunter2", key: expect.any(String) }]);
    expect(code).toHaveFocus();
    expect(code).toHaveAttribute("inputmode", "numeric");
    expect(code).toHaveAttribute("autocomplete", "one-time-code");
    expect(code).not.toHaveAttribute("maxlength");
    // No wait in the 201: a new code can be asked for at once (§4.55 R1).
    expect(code).toHaveAccessibleDescription("We sent a code to a•••@example.com. Didn’t get it? Check your spam folder, or send a new code.");
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(document.body.innerHTML).not.toContain("hunter2");
  });

  it("the 201 leaves nothing of the password in the mutation cache (release-reviewer 5)", async () => {
    const { client } = open();
    await toCodeStep();
    await waitFor(() =>
      expect(JSON.stringify(client.getMutationCache().getAll().map((mutation) => mutation.state.variables))).not.toContain("hunter2"),
    );
  });

  it("a malformed 201 is answered: the form's own sentence, no «could not be reached», and the next press a new key (guard 4)", async () => {
    state.answers.push(() => Promise.reject(new MalformedAnswerError()));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    fireEvent.change(screen.getByLabelText("New email"), { target: { value: "anna.new@example.com" } });
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Your email was not changed.");
    expect(alert).not.toHaveTextContent(/could not be reached/);
    expect(alert.closest(".error-note")?.querySelector(".error-note-detail")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
    expect(state.starts[1].key).not.toBe(state.starts[0].key);
  });

  it("the account's own address goes as typed — no refusal here — and its 204 says it is confirmed, not changed (TAS-592, §4.59 R8)", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    fireEvent.change(screen.getByLabelText("New email"), { target: { value: " Anna@Example.com " } });
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    const code = await screen.findByLabelText("Code");
    expect(state.starts).toHaveLength(1);
    fireEvent.change(code, { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Email confirmed."));
    expect(screen.queryByText(/Sign in with the new address/)).not.toBeInTheDocument();
  });

  it("the 204: the code sent stripped, the form closed, the line said, focus on Change email with the ring", async () => {
    open();
    const code = await toCodeStep();
    fireEvent.change(code, { target: { value: " 1234-5678 " } });
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    await screen.findByText("Email changed. Sign in with the new address from now on.");
    expect(state.confirms).toEqual([{ challengeId: "c-1", code: "12345678", key: expect.any(String) }]);
    expect(screen.getByRole("status")).toHaveTextContent("Email changed. Sign in with the new address from now on.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Change email" })).toHaveFocus());
    // Nothing optimistic: the row still shows what the account said.
    expect(within(emailRow()).getByText("anna@example.com")).toBeInTheDocument();
    // The next trigger press clears the line.
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  it("a wrong code: the client's sentence, Code marked, no «Invalid value»; a dead code: one sentence focused, Start over and Cancel", async () => {
    state.answers.push(
      () => Promise.resolve(CHALLENGE),
      () => Promise.reject(refusal(400, "VALIDATION_FAILED", { violations: [{ field: "code", code: "INVALID_VALUE", message: "Invalid value" }] })),
      () => Promise.reject(refusal(422, "CONFIRMATION_EXPIRED")),
    );
    open();
    const code = await toCodeStep();
    fireEvent.change(code, { target: { value: "00000000" } });
    fireEvent.submit(code.closest("form") as HTMLFormElement);
    expect(await screen.findByRole("alert")).toHaveTextContent("That code isn’t right.");
    expect(document.body.textContent).not.toContain("Invalid value");
    expect(code).toHaveAttribute("aria-invalid", "true");
    expect(code).toHaveValue("00000000");

    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    const dead = await screen.findByText("This code can’t be used any more. Start over to get a new one.");
    expect(dead.closest(".settings-account-dead")).toHaveFocus();
    expect(screen.queryByLabelText("Code")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start over" })).toHaveClass("primary-button");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a code that is not eight digits is refused here, with no request: R3's sentence on Code, marked and focused (H1b)", async () => {
    open();
    const code = await toCodeStep();
    for (const typed of ["1234567", "123456789", "1234 567a"]) {
      fireEvent.change(code, { target: { value: typed } });
      screen.getByRole("button", { name: "Cancel" }).focus();
      fireEvent.click(screen.getByRole("button", { name: "Change email" }));
      expect(code, typed).toHaveFocus();
      expect(code, typed).toHaveAttribute("aria-invalid", "true");
      expect(code, typed).toHaveAccessibleDescription(/That code isn’t right\./);
      expect(state.confirms, typed).toEqual([]);
    }
    // Typing clears it; eight digits, spaced, go.
    fireEvent.change(code, { target: { value: "1234 5678" } });
    expect(code).not.toHaveAttribute("aria-invalid");
    expect(code).not.toHaveAccessibleDescription(/That code isn’t right\./);
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    await screen.findByText("Email changed. Sign in with the new address from now on.");
    expect(state.confirms).toEqual([{ challengeId: "c-1", code: "12345678", key: expect.any(String) }]);
  });

  it("Start over: step 1 with the address kept, the password to type again, focus there, and a new key", async () => {
    open();
    await toCodeStep();
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(screen.getByLabelText("New email")).toHaveValue("anna.new@example.com");
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    expect(screen.getByLabelText("Current password")).toHaveFocus();
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
    expect(state.starts).toHaveLength(2);
    expect(state.starts[1].key).not.toBe(state.starts[0].key);
    expect(state.starts[1]).toMatchObject({ newEmail: "anna.new@example.com", currentPassword: "hunter2" });
  });

  it("a lost answer: «may or may not», and the next press sends the same key and body", async () => {
    state.answers.push(() => Promise.reject(new TypeError("Failed to fetch")));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    fireEvent.change(screen.getByLabelText("New email"), { target: { value: "anna.new@example.com" } });
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The server could not be reached, so the code may or may not have been sent. Send it again to make sure.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
    expect(state.starts[1]).toEqual(state.starts[0]);
  });

  it("a confirmation with no answer or a 504 (§4.56 S4): «may or may not», Code read-only as typed, and the next press the same key and body", async () => {
    open();
    const code = await toCodeStep();
    state.answers.push(
      () => Promise.reject(refusal(504, "INTERNAL", { message: "Gateway Timeout" })),
      () => Promise.resolve(undefined),
    );
    fireEvent.change(code, { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The server could not be reached, so your email may or may not have changed. Press Change email again to make sure.");
    expect(screen.getByText("rid-1")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("the server's words");
    expect(code).toHaveAttribute("readonly");
    expect(code).toHaveValue("12345678");
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    await screen.findByText("Email changed. Sign in with the new address from now on.");
    expect(state.confirms).toHaveLength(2);
    expect(state.confirms[1]).toEqual(state.confirms[0]);
  });

  it("a 403 REAUTHENTICATION_REQUIRED at the code says the sentence too, with the id (§4.56 S3)", async () => {
    open();
    const code = await toCodeStep();
    state.answers.push(() => Promise.reject(refusal(403, "REAUTHENTICATION_REQUIRED")));
    fireEvent.change(code, { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "It’s been more than 5 minutes since you signed in. Sign out and sign in again, then change your email right away.",
    );
    expect(code).not.toHaveAttribute("aria-invalid");
    expect(code).not.toHaveAttribute("readonly");
  });

  it("a REAUTH_REQUIRED violation is the form's own line, nothing marked, the password kept (§4.56 S2)", async () => {
    state.answers.push(() =>
      Promise.reject(
        refusal(400, "VALIDATION_FAILED", { violations: [{ field: "currentPassword", code: "REAUTH_REQUIRED", message: "Sign in again to continue" }] }),
      ),
    );
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    fireEvent.change(screen.getByLabelText("New email"), { target: { value: "anna.new@example.com" } });
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your sign-in changed while Ladzu was checking this. Sign out and sign in again, then try once more.",
    );
    expect(screen.getByLabelText("Current password")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByLabelText("Current password")).toHaveValue("hunter2");
    expect(document.body.textContent).not.toContain("Sign in again to continue");
  });

  it("an address in use (§4.55 R2): the client's sentence and the id, New email marked and described by it, the password kept", async () => {
    state.answers.push(() => Promise.reject(refusal(409, "EMAIL_IN_USE")));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    const newEmail = screen.getByLabelText("New email");
    fireEvent.change(newEmail, { target: { value: "sofia@example.com" } });
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "hunter2" } });
    fireEvent.submit(newEmail.closest("form") as HTMLFormElement);
    expect(await screen.findByRole("alert")).toHaveTextContent("That email already belongs to a Ladzu account.");
    expect(screen.getByText("rid-1")).toBeInTheDocument();
    expect(screen.queryByText("the server's words")).toBeNull();
    expect(newEmail).toHaveAttribute("aria-invalid", "true");
    expect(newEmail).toHaveAccessibleDescription("That email already belongs to a Ladzu account.");
    expect(screen.getByLabelText("Current password")).toHaveValue("hunter2");
  });

  it("another refusal of the start: the form's sentence, the server's words and the id", async () => {
    state.answers.push(() => Promise.reject(refusal(409, "INVALID_STATE")));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    fireEvent.change(screen.getByLabelText("New email"), { target: { value: "sofia@example.com" } });
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your email was not changed.");
    expect(screen.getByText("the server's words")).toBeInTheDocument();
    expect(screen.getByText("rid-1")).toBeInTheDocument();
  });

  it("a Ladzu administrator (§4.55 R4): the client's sentence and the id, no words, nothing marked — at the start and at the code", async () => {
    state.answers.push(
      () => Promise.reject(refusal(403, "OPERATOR_REQUIRED")),
      () => Promise.resolve(CHALLENGE),
      () => Promise.reject(refusal(403, "OPERATOR_REQUIRED")),
    );
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    fireEvent.change(screen.getByLabelText("New email"), { target: { value: "anna.new@example.com" } });
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    const sentence = "Your email was not changed. As a Ladzu administrator, your email can be changed only by Ladzu’s operators.";
    expect(await screen.findByRole("alert")).toHaveTextContent(sentence);
    expect(screen.queryByText("the server's words")).toBeNull();
    expect(screen.getByLabelText("New email")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByLabelText("Current password")).not.toHaveAttribute("aria-invalid");
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    const code = await screen.findByLabelText("Code");
    fireEvent.change(code, { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(sentence);
    expect(code).not.toHaveAttribute("aria-invalid");
  });

  it("an address taken before the code (§4.55 R2): the block in the code step's place; Start over selects the address", async () => {
    state.answers.push(() => Promise.resolve(CHALLENGE), () => Promise.reject(refusal(409, "EMAIL_IN_USE")));
    open();
    const code = await toCodeStep();
    fireEvent.change(code, { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    const taken = await screen.findByText("Another Ladzu account took that email before you confirmed. Start over with a different email.");
    expect(taken.closest(".settings-account-dead")).toHaveFocus();
    expect(screen.getByText("rid-1")).toBeInTheDocument();
    expect(screen.queryByLabelText("Code")).toBeNull();
    expect(screen.queryByRole("button", { name: "Send a new code" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    const newEmail = screen.getByLabelText("New email") as HTMLInputElement;
    expect(newEmail).toHaveFocus();
    expect(newEmail).toHaveValue("anna.new@example.com");
    expect(newEmail).not.toHaveAttribute("aria-invalid");
  });

  it("Esc is Cancel: the form closes with what was typed, and focus is on its trigger", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    fireEvent.change(screen.getByLabelText("New email"), { target: { value: "x@example.com" } });
    fireEvent.keyDown(screen.getByLabelText("New email"), { key: "Escape" });
    expect(screen.queryByLabelText("New email")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Change email" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    expect(screen.getByLabelText("New email")).toHaveValue("");
  });

  it("«Forgot your current password?» goes to /forgot-password with the account's address in router state", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change email" }));
    fireEvent.click(screen.getByRole("link", { name: "Forgot your current password?" }));
    expect(screen.getByTestId("forgot")).toHaveTextContent('{"email":"anna@example.com"}');
  });
});

describe("Send a new code (§4.55 R1)", () => {
  const resend = () => screen.getByRole("button", { name: "Send a new code" });
  const hint = () => document.getElementById(resend().getAttribute("aria-describedby") ?? "") as HTMLElement;

  it("under Code's hint, in Tab order Code → Send a new code → Change email → Start over → Cancel; ready when the 201 names no wait", async () => {
    open();
    const code = await toCodeStep();
    const order = [code, resend(), ...["Change email", "Start over", "Cancel"].map((name) => screen.getByRole("button", { name }))];
    for (let index = 1; index < order.length; index += 1) {
      expect(order[index - 1].compareDocumentPosition(order[index]) & Node.DOCUMENT_POSITION_FOLLOWING, String(index)).toBeTruthy();
    }
    expect(resend()).toHaveAttribute("type", "button");
    expect(resend()).not.toHaveAttribute("aria-disabled");
    expect(hint()).toHaveTextContent("Didn’t get it? Check your spam folder, or send a new code.");
    expect(code.getAttribute("aria-describedby")).toContain(hint().id);
  });

  it("a wait from the 201: unavailable while it runs, the countdown ticking to ready; the press refused meanwhile", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "Date"] });
    state.answers.push(() => Promise.resolve({ ...CHALLENGE, retryAfterSeconds: 2 }));
    open();
    await toCodeStep();
    expect(hint()).toHaveTextContent("You can send a new code in 0:02.");
    expect(hint().querySelector(".auth-countdown")).toHaveTextContent("0:02");
    expect(resend()).toHaveAttribute("aria-disabled", "true");
    expect(resend()).toHaveClass("is-waiting");
    fireEvent.click(resend());
    expect(state.resends).toEqual([]);
    await act(async () => {
      vi.advanceTimersByTime(2100);
    });
    expect(hint()).toHaveTextContent("Didn’t get it? Check your spam folder, or send a new code.");
    expect(resend()).not.toHaveAttribute("aria-disabled");
  });

  it("the 201: Code cleared, the sentence new, the status said, the countdown from its wait, focus kept; the code then confirms the latest", async () => {
    open();
    const code = await toCodeStep();
    fireEvent.change(code, { target: { value: "1111" } });
    resend().focus();
    fireEvent.click(resend());
    await waitFor(() => expect(state.resends).toHaveLength(1));
    expect(state.resends[0]).toEqual({ challengeId: "c-1", key: expect.any(String) });
    expect(await screen.findByText("We sent a new code to a***@example.com.", { selector: "p.settings-account-sent" })).toBeInTheDocument();
    expect(code).toHaveValue("");
    expect(within(document.querySelector('[role="status"].visually-hidden') as HTMLElement).getByText("We sent a new code to a***@example.com.")).toBeInTheDocument();
    expect(hint()).toHaveTextContent(/^You can send a new code in (1:00|0:59)\.$/);
    expect(resend()).toHaveFocus();
    fireEvent.change(code, { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    await screen.findByText("Email changed. Sign in with the new address from now on.");
    expect(state.confirms).toEqual([{ challengeId: "c-1", code: "12345678", key: expect.any(String) }]);
  });

  it("a 429: the wait again from Retry-After, the hint without Start over (§4.56 S1), the status says it — no note", async () => {
    state.answers.push(() => Promise.resolve(CHALLENGE), () => Promise.reject(refusal(429, "RATE_LIMITED", { retryAfterSeconds: 42 })));
    open();
    await toCodeStep();
    fireEvent.click(resend());
    await waitFor(() => expect(hint()).toHaveTextContent(/^Too many attempts\. You can send a new code in 0:4[12]\.$/));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(within(document.querySelector('[role="status"].visually-hidden') as HTMLElement).getByText("Too many attempts. Try again in 42 seconds.")).toBeInTheDocument();
    expect(resend()).toHaveAttribute("aria-disabled", "true");
  });

  it("a 429 RESEND_LIMIT is exhausted (§4.56 S1): the hint says so, the button stays in Tab aria-disabled and refuses, the status says it — no note, no id, no countdown", async () => {
    state.answers.push(
      () => Promise.resolve(CHALLENGE),
      () => Promise.reject(refusal(429, "RATE_LIMITED", { details: { code: "RATE_LIMITED", reason: "RESEND_LIMIT" } })),
    );
    open();
    await toCodeStep();
    resend().focus();
    fireEvent.click(resend());
    await waitFor(() => expect(hint()).toHaveTextContent("No more new codes for this change. Start over to get a new one."));
    expect(resend()).toHaveAttribute("aria-disabled", "true");
    expect(resend()).toHaveClass("is-waiting");
    expect(resend()).toHaveFocus();
    expect(hint().querySelector(".auth-countdown")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("rid-1")).toBeNull();
    expect(
      within(document.querySelector('[role="status"].visually-hidden') as HTMLElement).getByText("No more new codes for this change. Start over to get a new one."),
    ).toBeInTheDocument();
    fireEvent.click(resend());
    expect(state.resends).toHaveLength(1);
    // Start over ends it.
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    await screen.findByLabelText("Code");
    expect(resend()).not.toHaveAttribute("aria-disabled");
  });

  it("a 201 with no resends left is exhausted at once, its wait not counted, and the status says it is the last one (§4.56 S1)", async () => {
    state.answers.push(
      () => Promise.resolve({ ...CHALLENGE, resendsRemaining: 1 }),
      () => Promise.resolve({ ...CHALLENGE, maskedDestination: "a***@example.com", retryAfterSeconds: 60, resendsRemaining: 0 }),
    );
    open();
    await toCodeStep();
    fireEvent.click(resend());
    await waitFor(() => expect(hint()).toHaveTextContent("No more new codes for this change. Start over to get a new one."));
    expect(hint().querySelector(".auth-countdown")).toBeNull();
    expect(resend()).toHaveAttribute("aria-disabled", "true");
    expect(
      within(document.querySelector('[role="status"].visually-hidden') as HTMLElement).getByText(
        "We sent a new code to a***@example.com. It’s the last one for this change.",
      ),
    ).toBeInTheDocument();
  });

  it("no answer: «may or may not», the button ready, and the next press the same key; an unreadable 201: its sentence, a new key", async () => {
    state.answers.push(
      () => Promise.resolve(CHALLENGE),
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => Promise.reject(new MalformedAnswerError()),
      () => Promise.resolve({ ...CHALLENGE, maskedDestination: "a***@example.com", retryAfterSeconds: 0 }),
    );
    open();
    await toCodeStep();
    fireEvent.click(resend());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The server could not be reached, so a new code may or may not have been sent. Press Send a new code again to make sure.",
    );
    expect(resend()).not.toHaveAttribute("aria-disabled");
    fireEvent.click(resend());
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Ladzu’s answer couldn’t be read, so any new code it sent can’t be used here. Start over to get a new one.",
      ),
    );
    expect(state.resends[1].key).toBe(state.resends[0].key);
    expect(screen.getByRole("alert").closest(".error-note")?.querySelector(".error-note-detail")).toBeNull();
    // The challenge stays: the next press is a new intent with a new key.
    fireEvent.click(resend());
    await screen.findByText("We sent a new code to a***@example.com.", { selector: "p.settings-account-sent" });
    expect(state.resends[2].key).not.toBe(state.resends[1].key);
  });

  it("a dead code at the resend is the dead block; an address taken meanwhile the taken block", async () => {
    state.answers.push(() => Promise.resolve(CHALLENGE), () => Promise.reject(refusal(404, "RESOURCE_NOT_FOUND")));
    open();
    await toCodeStep();
    fireEvent.click(resend());
    expect(await screen.findByText("This code can’t be used any more. Start over to get a new one.")).toBeInTheDocument();
    cleanup();
    state.answers.push(() => Promise.resolve(CHALLENGE), () => Promise.reject(refusal(409, "EMAIL_IN_USE")));
    open();
    await toCodeStep();
    fireEvent.click(resend());
    expect(
      await screen.findByText("Another Ladzu account took that email before you confirmed. Start over with a different email."),
    ).toBeInTheDocument();
  });

  for (const [status, code] of [
    [408, "TIMEOUT"],
    [500, "INTERNAL"],
    [503, "DEPENDENCY_UNAVAILABLE"],
    [504, "INTERNAL"],
  ] as const) {
    it(`answered ${status} ${code}: «may or may not» with the id and no words, the button ready, the same key next (N1)`, async () => {
      state.answers.push(() => Promise.resolve(CHALLENGE), () => Promise.reject(refusal(status, code)));
      open();
      await toCodeStep();
      fireEvent.click(resend());
      expect(await screen.findByRole("alert")).toHaveTextContent(
        /^The server could not be reached, so a new code may or may not have been sent\. Press Send a new code again to make sure\.$/,
      );
      expect(screen.getByText("rid-1")).toBeInTheDocument();
      expect(screen.queryByText("the server's words")).toBeNull();
      expect(screen.queryByText("A new code was not sent.")).toBeNull();
      expect(resend()).not.toHaveAttribute("aria-disabled");
      fireEvent.click(resend());
      await screen.findByText("We sent a new code to a***@example.com.", { selector: "p.settings-account-sent" });
      expect(state.resends[1].key).toBe(state.resends[0].key);
    });
  }

  it("any other 4xx: «A new code was not sent.» with the server's words and the id, and the next press a new key", async () => {
    state.answers.push(() => Promise.resolve(CHALLENGE), () => Promise.reject(refusal(409, "IDEMPOTENCY_CONFLICT")));
    open();
    await toCodeStep();
    fireEvent.click(resend());
    expect(await screen.findByRole("alert")).toHaveTextContent("A new code was not sent.");
    expect(screen.getByText("the server's words")).toBeInTheDocument();
    expect(screen.getByText("rid-1")).toBeInTheDocument();
    fireEvent.click(resend());
    await screen.findByText("We sent a new code to a***@example.com.", { selector: "p.settings-account-sent" });
    expect(state.resends[1].key).not.toBe(state.resends[0].key);
  });

  it("while it is out: Code read-only, the row in flight, Esc nothing; while Change email is out the button in flight too", async () => {
    open();
    const code = await toCodeStep();
    state.answers.push(() => new Promise(() => {}));
    fireEvent.click(resend());
    await waitFor(() => expect(code).toHaveAttribute("readonly"));
    expect(resend()).toHaveAttribute("aria-disabled", "true");
    expect(resend()).not.toHaveClass("is-waiting");
    for (const name of ["Change email", "Start over", "Cancel"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
    }
    fireEvent.keyDown(code, { key: "Escape" });
    expect(screen.getByLabelText("Code")).toBeInTheDocument();
  });
});

describe("the password change", () => {
  it("Current password focused, a hidden username for the password manager, the new one's bound only", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change password" }));
    expect(screen.getByLabelText("Current password")).toHaveFocus();
    const username = document.querySelector('input[autocomplete="username"]') as HTMLInputElement;
    expect(username).toHaveValue("anna@example.com");
    expect(username.hidden).toBe(true);
    expect(screen.getByLabelText("New password")).toHaveAccessibleDescription("At least 8 characters, with an uppercase letter, a digit and a symbol.");
    expect(screen.getAllByRole("button", { name: "Show password" })).toHaveLength(2);
  });

  it("violations on both fields: two lines, each with its label, both fields marked", async () => {
    state.answers.push(() =>
      Promise.reject(
        refusal(400, "VALIDATION_FAILED", {
          violations: [
            { field: "newPassword", code: "INVALID", message: "Too short." },
            { field: "currentPassword", code: "MISMATCH", message: "The current password is not correct." },
          ],
        }),
      ),
    );
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change password" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "wrong" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("That password isn’t right.That password doesn’t meet the rule under New password.");
    expect(screen.getByLabelText("Current password")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("New password")).toHaveAccessibleDescription(
      "At least 8 characters, with an uppercase letter, a digit and a symbol. That password doesn’t meet the rule under New password.",
    );
  });

  it("two violations of one field: one line, one id (N5, §4.55 R3)", async () => {
    state.answers.push(() =>
      Promise.reject(
        refusal(400, "VALIDATION_FAILED", {
          violations: [
            { field: "newPassword", code: "TOO_SHORT", message: "Too short." },
            { field: "newPassword", code: "WEAK", message: "Too weak." },
          ],
        }),
      ),
    );
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change password" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "old" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    const alert = await screen.findByRole("alert");
    const lines = alert.querySelectorAll(".error-note-line");
    expect([...lines].map((line) => line.textContent)).toEqual(["That password doesn’t meet the rule under New password."]);
    expect(lines[0].id).not.toBe("");
    expect(document.querySelectorAll(`[id="${lines[0].id}"]`)).toHaveLength(1);
    expect(screen.getByLabelText("New password")).toHaveAccessibleDescription(
      "At least 8 characters, with an uppercase letter, a digit and a symbol. That password doesn’t meet the rule under New password.",
    );
  });

  it("the 204: fields cleared, form closed, «Password changed.», focus on its trigger", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change password" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "old one" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "a long new password" } });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    await screen.findByText("Password changed.");
    expect(state.changes).toEqual([{ currentPassword: "old one", newPassword: "a long new password", key: expect.any(String) }]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Change password" })).toHaveFocus());
    expect(document.body.innerHTML).not.toContain("a long new password");
  });

  it("one form at a time: the other trigger closes the open one and drops what was typed", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Change password" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "typed" } });
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    expect(screen.getByLabelText("New email")).toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByLabelText("Current password")).toHaveValue("");
  });
});

describe("the danger zone (TAS-508, art-director R1, R2, R13)", () => {
  const zone = () => document.querySelector(".settings-account-zone") as HTMLElement;

  it("after the rows and their status: the sentence and «Delete account», with no read until it is pressed", async () => {
    open();
    await within(emailRow()).findByText("anna@example.com");
    expect(within(zone()).getByText("Deleting your account removes you from every company you belong to and signs you out everywhere.")).toBeInTheDocument();
    const status = document.querySelector(".settings-account-success") as HTMLElement;
    // The status stays under the rows it reports on; the zone after it.
    expect(status.compareDocumentPosition(zone()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(zone()).getByRole("button", { name: "Delete account" })).toBeInTheDocument();
    expect(state.calls).toEqual(["getCurrentUser"]);
  });

  it("the panel replaces the zone's row, its h2 focused; Cancel gives focus back to the trigger; the other forms close it", async () => {
    open();
    await within(emailRow()).findByText("anna@example.com");
    fireEvent.click(within(zone()).getByRole("button", { name: "Delete account" }));
    const title = within(zone()).getByRole("heading", { level: 2, name: "Delete account" });
    expect(title).toHaveFocus();
    expect(within(zone()).queryByText(/^Deleting your account removes you/)).toBeNull();
    expect(await within(zone()).findByRole("button", { name: "Send code" })).toBeInTheDocument();
    expect(state.calls).toContain("getAccountDeletionPrerequisites");
    fireEvent.click(within(zone()).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(within(zone()).getByRole("button", { name: "Delete account" })).toHaveFocus());

    // One form at a time: Change email closes the panel, and the panel closes Change email.
    fireEvent.click(within(zone()).getByRole("button", { name: "Delete account" }));
    fireEvent.click(screen.getByRole("button", { name: "Change email" }));
    expect(within(zone()).queryByRole("heading", { level: 2, name: "Delete account" })).toBeNull();
    expect(screen.getByLabelText("New email")).toBeInTheDocument();
    fireEvent.click(within(zone()).getByRole("button", { name: "Delete account" }));
    expect(screen.queryByLabelText("New email")).toBeNull();
  });

  it("while Send code is out, the other triggers refuse — aria-disabled, nothing closes", async () => {
    state.answers = [];
    open();
    await within(emailRow()).findByText("anna@example.com");
    fireEvent.click(within(zone()).getByRole("button", { name: "Delete account" }));
    const send = await within(zone()).findByRole("button", { name: "Send code" });
    state.answers.push(() => new Promise(() => {}));
    fireEvent.click(send);
    const change = screen.getByRole("button", { name: "Change email" });
    await waitFor(() => expect(change).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(change);
    expect(screen.queryByLabelText("New email")).toBeNull();
    expect(within(zone()).getByRole("heading", { level: 2, name: "Delete account" })).toBeInTheDocument();
  });
});
