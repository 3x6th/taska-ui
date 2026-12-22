import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminMfaUnconfirmedError, type AdminMfaChallenge } from "../api/adminMfa";
import { AdminCodeStep } from "./AdminCodeStep";

/*
 * A platform administrator's emailed sign-in code (TAS-510, DESIGN.md §4.58):
 * the step's words, focus, refusals and resend — the two calls handed in, as
 * both apps hand them in.
 */

const CHALLENGE: AdminMfaChallenge = {
  challengeId: "c-1",
  purpose: "ADMIN_LOGIN",
  delivery: "EMAIL",
  expiresAt: "2026-12-10T10:10:00Z",
  maskedDestination: "m•••@example.com",
  retryAfterSeconds: 0,
  resendsRemaining: 3,
};

const refusal = (status: number, code: string, message = code.toLowerCase(), details: Record<string, string> | null = null) =>
  Object.assign(new Error(message), { status, code, requestId: `rid-${code}`, details });

/** Send a new code, whatever count follows it (§4.59 R6). */
const RESEND = /^Send a new code/;

function setup(options: { challenge?: Partial<AdminMfaChallenge>; verify?: () => Promise<unknown>; resend?: () => Promise<AdminMfaChallenge> } = {}) {
  const verify = vi.fn<(challengeId: string, code: string) => Promise<unknown>>(options.verify ?? (async () => ({ status: "SIGNED_IN" })));
  const resend = vi.fn<(challengeId: string) => Promise<AdminMfaChallenge>>(options.resend ?? (async () => ({ ...CHALLENGE, retryAfterSeconds: 60 })));
  const onVerified = vi.fn(async () => undefined);
  const onStartOver = vi.fn();
  render(
    <AdminCodeStep
      arrivedAt={Date.now()}
      challenge={{ ...CHALLENGE, ...options.challenge }}
      onStartOver={onStartOver}
      onVerified={onVerified}
      resend={resend}
      verify={verify}
    />,
  );
  return { verify, resend, onVerified, onStartOver, code: () => screen.getByLabelText("Code") as HTMLInputElement };
}

const press = (code: string) => {
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "Verify" }));
};

afterEach(() => vi.useRealTimers());

describe("the step", () => {
  it("says where the code went — the server's mask — and until when, with focus in Code", () => {
    const { code } = setup();
    expect(screen.getByRole("heading", { level: 1, name: "Enter your sign-in code" })).toBeInTheDocument();
    expect(screen.getByText(/^We sent an 8-digit code to m•••@example\.com\. It works until .+\.$/)).toBeInTheDocument();
    expect(code()).toHaveFocus();
    expect(code()).toHaveAttribute("inputmode", "numeric");
    expect(code()).toHaveAttribute("autocomplete", "one-time-code");
    expect(code()).toHaveAttribute("type", "text");
    expect(code()).not.toHaveAttribute("maxlength");
    expect(screen.getByText("Didn’t get it? Check your spam folder, or send a new code.")).toBeInTheDocument();
    expect(
      screen.getByText("No access to this mailbox? Another platform administrator or Ladzu’s operators can change your email. There’s no way to sign in without the code."),
    ).toBeInTheDocument();
    // No field for an address: the recipient cannot be replaced here.
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
  });

  it("refuses an empty code and one that is not eight digits here, with no request", () => {
    const { verify, code } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(screen.getByText("Enter the code.")).toBeInTheDocument();
    expect(code()).toHaveAttribute("aria-invalid", "true");
    press("1234567");
    expect(screen.getByText("Enter the 8-digit code from the email.")).toBeInTheDocument();
    press("1234567a");
    expect(screen.getByText("Enter the 8-digit code from the email.")).toBeInTheDocument();
    expect(verify).not.toHaveBeenCalled();
  });

  it("sends the code with its spaces and dashes taken out, holds «Verifying» until what follows settles, and sends once", async () => {
    let settle!: () => void;
    const { verify, onVerified, code } = setup();
    onVerified.mockImplementationOnce(() => new Promise<undefined>((resolve) => (settle = () => resolve(undefined))));
    press("1234-5678");
    fireEvent.click(screen.getByRole("button", { name: "Verifying" }));
    fireEvent.submit(code());
    await waitFor(() => expect(onVerified).toHaveBeenCalledTimes(1));
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledWith("c-1", "12345678");
    expect(screen.getByRole("button", { name: "Verifying" })).toHaveAttribute("aria-disabled", "true");
    expect(code()).toHaveAttribute("readonly");
    await act(async () => settle());
    expect(screen.getByRole("button", { name: "Verify" })).toBeInTheDocument();
  });

  it("Start over hands the reader back", () => {
    const { onStartOver } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(onStartOver).toHaveBeenCalledTimes(1);
  });
});

describe("Verify's refusals", () => {
  it("a 401 CODE_MISMATCH counts the attempts left, with the id; the code stays, selected, and marked (TAS-592, §4.59 R6)", async () => {
    const { code } = setup({
      verify: () => Promise.reject(refusal(401, "INVALID_MFA_CHALLENGE", "x", { code: "INVALID_MFA_CHALLENGE", reason: "CODE_MISMATCH", attemptsRemaining: "3" })),
    });
    press("12345678");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("That code isn’t right. 3 attempts left.");
    expect(screen.getByText("rid-INVALID_MFA_CHALLENGE")).toBeInTheDocument();
    expect(code()).toHaveValue("12345678");
    expect(code()).toHaveAttribute("aria-invalid", "true");
    expect(code().getAttribute("aria-describedby")).toContain(alert.id);
    expect(code()).toHaveFocus();
    expect([code().selectionStart, code().selectionEnd]).toEqual([0, 8]);
    // The code itself is nowhere but in the field.
    expect(document.body.textContent).not.toContain("12345678");
  });

  it("one attempt left is singular; a CODE_MISMATCH with no readable count keeps §4.58's sentence, still marked", async () => {
    setup({ verify: () => Promise.reject(refusal(401, "INVALID_MFA_CHALLENGE", "x", { reason: "CODE_MISMATCH", attemptsRemaining: "1" })) });
    press("12345678");
    expect(await screen.findByRole("alert")).toHaveTextContent("That code isn’t right. 1 attempt left.");
    document.body.innerHTML = "";
    const { code } = setup({ verify: () => Promise.reject(refusal(401, "INVALID_MFA_CHALLENGE", "x", { reason: "CODE_MISMATCH", attemptsRemaining: "5" })) });
    press("12345678");
    expect(await screen.findByRole("alert")).toHaveTextContent(/^That code didn’t work\./);
    expect(code()).toHaveAttribute("aria-invalid", "true");
  });

  it.each([
    ["ATTEMPTS_EXHAUSTED", "Too many wrong codes. Start over to get a new code."],
    ["EXPIRED", "This code has expired. Start over to get a new code."],
    ["CONSUMED", "This code was already used. Start over to sign in again."],
    [
      "STALE",
      "That code didn’t work. Check it against the latest email and try again. If it still doesn’t, the code may have expired, run out of attempts or already been used — start over.",
    ],
    [
      null,
      "That code didn’t work. Check it against the latest email and try again. If it still doesn’t, the code may have expired, run out of attempts or already been used — start over.",
    ],
  ])("a 401 with reason %s is its sentence and the id; Code is not marked and Verify stays", async (reason, sentence) => {
    const { code } = setup({
      verify: () => Promise.reject(refusal(401, "INVALID_MFA_CHALLENGE", "x", reason === null ? null : { code: "INVALID_MFA_CHALLENGE", reason })),
    });
    press("12345678");
    expect(await screen.findByRole("alert")).toHaveTextContent(sentence);
    expect(screen.getByText("rid-INVALID_MFA_CHALLENGE")).toBeInTheDocument();
    expect(code()).not.toHaveAttribute("aria-invalid");
    expect(screen.getByRole("button", { name: "Verify" })).not.toHaveAttribute("aria-disabled");
    expect(screen.getByRole("button", { name: "Start over" })).toBeInTheDocument();
  });

  it("409 MFA_ALREADY_VERIFIED: confirmed, but the answer never came — start over, with the id", async () => {
    const { code, onVerified } = setup({ verify: () => Promise.reject(refusal(409, "MFA_ALREADY_VERIFIED", "already", { code: "MFA_ALREADY_VERIFIED" })) });
    press("12345678");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This sign-in was already confirmed, but the answer didn’t reach this page. Start over to sign in again.",
    );
    expect(screen.getByText("rid-MFA_ALREADY_VERIFIED")).toBeInTheDocument();
    // Not the server's words, and no session followed.
    expect(screen.queryByText("already")).not.toBeInTheDocument();
    expect(onVerified).not.toHaveBeenCalled();
    expect(code()).not.toHaveAttribute("aria-invalid");
  });

  it("a 401 after an answer that never came is «couldn't confirm», and the field is not marked", async () => {
    const { code } = setup({ verify: () => Promise.reject(new AdminMfaUnconfirmedError("rid-1")) });
    press("12345678");
    expect(await screen.findByRole("alert")).toHaveTextContent("Ladzu couldn’t confirm this sign-in. Start over to get a new code.");
    expect(screen.getByText("rid-1")).toBeInTheDocument();
    expect(code()).not.toHaveAttribute("aria-invalid");
  });

  it("no answer, a 408 or a 5xx: maybe signed in, press Verify again", async () => {
    for (const error of [new TypeError("Failed to fetch"), refusal(504, "GATEWAY_TIMEOUT")]) {
      const { verify } = setup({ verify: () => Promise.reject(error) });
      press("12345678");
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The server could not be reached, so you may or may not be signed in. Press Verify again to make sure.",
      );
      // The browser's words are not the server's.
      expect(screen.queryByText("Failed to fetch")).not.toBeInTheDocument();
      expect(verify).toHaveBeenCalledTimes(1);
      document.body.innerHTML = "";
    }
  });

  it("a 400 on the code's form is the form's own hint, not a note", async () => {
    const { code } = setup({ verify: () => Promise.reject(refusal(400, "INVALID_MFA_CODE")) });
    press("12345678");
    expect(await screen.findByText("Enter the 8-digit code from the email.")).toBeInTheDocument();
    expect(code()).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("anything else: «Sign-in didn't finish.», the server's words and the id", async () => {
    setup({ verify: () => Promise.reject(refusal(409, "CONFLICT", "Something else happened")) });
    press("12345678");
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in didn’t finish.");
    expect(screen.getByText("Something else happened")).toBeInTheDocument();
    expect(screen.getByText("rid-CONFLICT")).toBeInTheDocument();
  });

  it("an unconfirmed address replaces the step with its block; its heading takes focus, and Back to sign in hands back", async () => {
    const { onStartOver } = setup({ verify: () => Promise.reject(refusal(403, "MFA_DESTINATION_UNVERIFIED")) });
    press("12345678");
    const heading = await screen.findByRole("heading", { name: "This account can’t get a sign-in code" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByLabelText("Code")).not.toBeInTheDocument();
    expect(screen.getByText("rid-MFA_DESTINATION_UNVERIFIED")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(onStartOver).toHaveBeenCalledTimes(1);
  });
});

describe("Send a new code", () => {
  it("waits out the answer's own wait, counted from its arrival, and refuses a press meanwhile", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { resend } = setup({ challenge: { retryAfterSeconds: 60 } });
    const button = screen.getByRole("button", { name: RESEND });
    expect(screen.getByText(/You can send a new code in/)).toHaveTextContent("You can send a new code in 1:00.");
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(resend).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.getByText(/You can send a new code in/)).toHaveTextContent("0:59");
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText("Didn’t get it? Check your spam folder, or send a new code.")).toBeInTheDocument();
    expect(button).not.toHaveAttribute("aria-disabled");
  });

  it("a new code: Code emptied, the new sentence, the status said, the wait again, and focus stays on the button", async () => {
    const { resend, code } = setup();
    fireEvent.change(code(), { target: { value: "1234" } });
    const button = screen.getByRole("button", { name: RESEND });
    button.focus();
    fireEvent.click(button);
    await screen.findByText(/^We sent a new code to m•••@example\.com\. It works until /);
    expect(resend).toHaveBeenCalledWith("c-1");
    expect(code()).toHaveValue("");
    expect(screen.getByRole("status")).toHaveTextContent("We sent a new code to m•••@example.com.");
    expect(screen.getByText(/You can send a new code in/)).toHaveTextContent("1:00");
    expect(button).toHaveFocus();
  });

  it("counts what remains after it while it can be pressed, from the latest answer (§4.59 R6)", async () => {
    const { resend } = setup({ challenge: { resendsRemaining: 2 }, resend: async () => ({ ...CHALLENGE, retryAfterSeconds: 0, resendsRemaining: 1 }) });
    expect(screen.getByRole("button", { name: "Send a new code (2 left)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: RESEND }));
    expect(await screen.findByRole("button", { name: "Send a new code (1 left)" })).toBeInTheDocument();
    expect(resend).toHaveBeenCalledTimes(1);
  });

  it("no count while the wait runs", () => {
    setup({ challenge: { retryAfterSeconds: 60, resendsRemaining: 2 } });
    expect(screen.getByRole("button", { name: "Send a new code" })).toHaveAttribute("aria-disabled", "true");
  });

  it("none left: no button, the sentence in its place; the last code sent moves focus to Code", async () => {
    setup({ challenge: { resendsRemaining: 1 }, resend: async () => ({ ...CHALLENGE, retryAfterSeconds: 60, resendsRemaining: 0 }) });
    const button = screen.getByRole("button", { name: RESEND });
    button.focus();
    fireEvent.click(button);
    expect(await screen.findByText("No more codes can be sent for this sign-in. Start over to get a new one.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: RESEND })).not.toBeInTheDocument();
    expect(screen.queryByText(/You can send a new code in/)).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Code")).toHaveFocus());
    document.body.innerHTML = "";
    setup({ challenge: { resendsRemaining: 0 } });
    expect(screen.getByText("No more codes can be sent for this sign-in. Start over to get a new one.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: RESEND })).not.toBeInTheDocument();
  });

  it("a 429 RESEND_LIMIT is the «none left» state, said once, with no note", async () => {
    setup({ resend: () => Promise.reject(refusal(429, "MFA_RETRY_LATER", "x", { code: "MFA_RETRY_LATER", reason: "RESEND_LIMIT" })) });
    fireEvent.click(screen.getByRole("button", { name: RESEND }));
    expect(await screen.findByRole("status")).toHaveTextContent("No more codes can be sent for this sign-in. Start over to get a new one.");
    expect(screen.queryByRole("button", { name: RESEND })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Code")).toHaveFocus();
  });

  it("a 429 naming its wait counts from that number, not the minute", async () => {
    setup({ resend: () => Promise.reject(refusal(429, "MFA_RETRY_LATER", "x", { code: "MFA_RETRY_LATER", retryAfterSeconds: "17" })) });
    fireEvent.click(screen.getByRole("button", { name: RESEND }));
    expect(await screen.findByText(/Too many attempts\. You can send a new code in/)).toHaveTextContent("0:17");
    expect(screen.getByRole("status")).toHaveTextContent("Too many attempts. Try again in 17 seconds.");
  });

  it("a 429 waits the minute — no note — and says it", async () => {
    setup({ resend: () => Promise.reject(refusal(429, "MFA_RETRY_LATER")) });
    fireEvent.click(screen.getByRole("button", { name: RESEND }));
    await screen.findByText(/Too many attempts\. You can send a new code in/);
    expect(screen.getByRole("status")).toHaveTextContent("Too many attempts. Try again in 60 seconds.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    [refusal(401, "INVALID_MFA_CHALLENGE"), "A new code wasn’t sent: this sign-in has expired or run out of attempts. Start over."],
    [refusal(503, "MFA_RETRY_LATER"), "The server could not be reached, so a new code may or may not have been sent. Press Send a new code again to make sure."],
    [refusal(409, "CONFLICT"), "A new code was not sent."],
  ])("a refusal (%s) is its sentence under Verify", async (error, sentence) => {
    setup({ resend: () => Promise.reject(error) });
    fireEvent.click(screen.getByRole("button", { name: RESEND }));
    expect(await screen.findByRole("alert")).toHaveTextContent(sentence);
  });

  it("while it is out, Code is read-only and Verify and Start over send nothing", async () => {
    let answer!: (value: AdminMfaChallenge) => void;
    const { verify, onStartOver, code } = setup({ resend: () => new Promise((resolve) => (answer = resolve)) });
    fireEvent.change(code(), { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: RESEND }));
    expect(code()).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(verify).not.toHaveBeenCalled();
    expect(onStartOver).not.toHaveBeenCalled();
    await act(async () => answer({ ...CHALLENGE, retryAfterSeconds: 60 }));
  });
});
