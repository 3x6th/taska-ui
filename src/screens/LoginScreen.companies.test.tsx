import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi } from "../api/TaskaApi";
import { holdCompanyInviteToken, previewHeldInvite, resetCompanyInvite } from "../lib/companyInviteLink";
import { companiesHarness } from "../test/companiesHarness";
import { SIGN_OUT_UNCONFIRMED_TEXT, forgetSignOutNotice, holdSignOutOutcome, signOutNotice } from "../lib/signOutNotice";
import { LoginScreen } from "./LoginScreen";

/*
 * The sign-in card in the companies build (TAS-500): after the password, the
 * account and the company list are read side by side (api-contract-guard N3),
 * then the reader goes where §4.33 «Когда» says; a GLOBAL_ADMIN meets the
 * emailed code's step (TAS-510, §4.58) and goes on the same way after it.
 */

const { fakeApi, state } = vi.hoisted(() => {
  const state = {
    calls: [] as string[],
    release: [] as (() => void)[],
    admin: false,
    listFails: false,
    hint: null as string | null,
    signInError: null as unknown,
    verifyError: null as unknown,
    codes: [] as string[],
  };
  const held = <T,>(name: string, value: T) => {
    state.calls.push(name);
    return new Promise<T>((resolve) => state.release.push(() => resolve(value)));
  };
  const api = {
    getAuthMethods: async () => ({ signupEnabled: false, providers: ["GOOGLE"] }),
    hasSession: () => false,
    lastCompanyHint: () => state.hint,
    oauthStartUrl: () => "https://api.example/start",
    signIn: async () => {
      state.calls.push("signIn");
      if (state.signInError !== null) throw state.signInError;
      return state.admin
        ? {
            status: "ADMIN_MFA_REQUIRED" as const,
            challenge: {
              challengeId: "c-1",
              purpose: "ADMIN_LOGIN",
              delivery: "EMAIL",
              expiresAt: "2026-12-10T10:10:00Z",
              maskedDestination: "m•••@example.com",
              retryAfterSeconds: 60,
              resendsRemaining: 3,
            },
          }
        : { status: "SIGNED_IN" as const, userId: "anna" };
    },
    verifyAdminMfa: async (_challengeId: string, code: string) => {
      state.calls.push("verifyAdminMfa");
      state.codes.push(code);
      if (state.verifyError !== null) throw state.verifyError;
      return { status: "SIGNED_IN" as const, userId: "mark" };
    },
    getCurrentUser: () => held("getCurrentUser", { id: "anna", email: "anna@example.com", displayName: "Anna", status: "ACTIVE" }),
    listTenants: () =>
      state.listFails
        ? Promise.reject(Object.assign(new Error("down"), { status: 503, code: "DEPENDENCY_UNAVAILABLE" }))
        : held("listTenants", {
        items: [{ id: "n", name: "Northwind", ownerId: "anna", lifecycle: "ACTIVE", restrictions: [], createdAt: "2026-05-01T09:00:00Z", version: "1" }],
        nextCursor: null,
      }),
  };
  return { fakeApi: api as unknown as TaskaApi, state };
});

vi.mock("../api/client", () => ({ taskaApi: fakeApi }));

const props = { theme: "light" as const, toggleTheme: () => {}, onLogout: () => {}, logoutPending: false };

beforeEach(() => {
  state.calls = [];
  state.release = [];
  state.admin = false;
  state.listFails = false;
  state.hint = null;
  state.signInError = null;
  state.verifyError = null;
  state.codes = [];
});

const refusal = (status: number, code: string, details: Record<string, string> | null = null) =>
  Object.assign(new Error(code.toLowerCase()), { status, code, requestId: `rid-${code}`, details });

async function submit() {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "anna@example.com" } });
  fireEvent.change(screen.getByLabelText("Password", { selector: "input" }), { target: { value: "x" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("a sign-out the server did not confirm (TAS-592, §4.59 R2)", () => {
  afterEach(() => forgetSignOutNotice());

  it("says so over the sign-in form, with the request id, until the next sign-in", async () => {
    holdSignOutOutcome({ unconfirmed: { requestId: "rid-503" } });
    const { wrapper } = companiesHarness({ path: "/login" });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    const sentence = await screen.findByText(SIGN_OUT_UNCONFIRMED_TEXT);
    expect(sentence).toHaveClass("auth-notice");
    // The id on §5.6's line of its own, right under the sentence, not inside it.
    expect(sentence.textContent).toBe(SIGN_OUT_UNCONFIRMED_TEXT);
    const id = screen.getByRole("button", { name: "Copy request id rid-503" }).closest("p");
    expect(id).toHaveClass("error-note-detail");
    expect(sentence.nextElementSibling).toBe(id);
    await submit();
    await waitFor(() => expect(state.calls).toContain("getCurrentUser"));
    expect(signOutNotice()).toBeNull();
    expect(screen.queryByText(SIGN_OUT_UNCONFIRMED_TEXT)).not.toBeInTheDocument();
  });

  it("arrives on a card already on screen when the answer comes after it, and a confirmed sign-out says nothing", async () => {
    const { wrapper } = companiesHarness({ path: "/login" });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    expect(screen.queryByText(SIGN_OUT_UNCONFIRMED_TEXT)).not.toBeInTheDocument();
    act(() => holdSignOutOutcome({ unconfirmed: { requestId: null } }));
    expect(screen.getByText(SIGN_OUT_UNCONFIRMED_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Copy request id/ })).not.toBeInTheDocument();
    act(() => holdSignOutOutcome({ unconfirmed: null }));
    expect(screen.queryByText(SIGN_OUT_UNCONFIRMED_TEXT)).not.toBeInTheDocument();
  });
});

describe("signing in to the companies build", () => {
  it("reads the account and the list in parallel, then enters the one company", async () => {
    const { wrapper, go } = companiesHarness({ path: "/login" });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    // No provider buttons in this build, whatever the methods say.
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    expect(screen.queryByRole("link", { name: /Google/ })).not.toBeInTheDocument();
    await submit();
    await waitFor(() => expect(state.calls).toEqual(["signIn", "getCurrentUser", "listTenants"]));
    // Both are out before either has answered: depth two after the password.
    expect(state.release).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Signing in" })).toBeInTheDocument();
    for (const release of state.release) release();
    // A company that has never opened would continue in this card (TAS-501): the state says so; the app shell ignores it.
    await waitFor(() => expect(go).toHaveBeenCalledWith("/c/n/projects", { replace: true, state: { continuedShell: true } }));
  });

  it("a GLOBAL_ADMIN gets the code's step on the same card, reads nothing more, and after Verify goes on the same way (TAS-510)", async () => {
    state.admin = true;
    const { wrapper, go } = companiesHarness({ path: "/login" });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    await submit();
    expect(await screen.findByRole("heading", { name: "Enter your sign-in code" })).toBeInTheDocument();
    expect(screen.getByLabelText("Code")).toHaveFocus();
    // The server's mask, never the typed address; no tabs, no reset link.
    expect(screen.getByText(/^We sent an 8-digit code to m•••@example\.com\. It works until /)).toBeInTheDocument();
    expect(screen.queryByText(/anna@example\.com/)).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Forgot your password?" })).not.toBeInTheDocument();
    expect(state.calls).toEqual(["signIn"]);
    expect(go).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "1234 5678" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(state.calls).toEqual(["signIn", "verifyAdminMfa", "getCurrentUser", "listTenants"]));
    expect(state.codes).toEqual(["12345678"]);
    // «Verifying» holds until the continuation has gone.
    expect(screen.getByRole("button", { name: "Verifying" })).toBeInTheDocument();
    for (const release of state.release) release();
    await waitFor(() => expect(go).toHaveBeenCalledWith("/c/n/projects", { replace: true, state: { continuedShell: true } }));
  });

  it("Start over goes back to the password: the address kept, the password gone, focus in Password", async () => {
    state.admin = true;
    const { wrapper } = companiesHarness({ path: "/login" });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    await submit();
    fireEvent.click(await screen.findByRole("button", { name: "Start over" }));
    expect(screen.getByRole("tab", { name: "Sign in" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Email")).toHaveValue("anna@example.com");
    expect(screen.getByLabelText("Password", { selector: "input" })).toHaveValue("");
    await waitFor(() => expect(screen.getByLabelText("Password", { selector: "input" })).toHaveFocus());
  });

  it("a wrong code counts the attempts left, with the code kept and focus back in Code (TAS-592, §4.59 R6)", async () => {
    state.admin = true;
    state.verifyError = refusal(401, "INVALID_MFA_CHALLENGE", { code: "INVALID_MFA_CHALLENGE", reason: "CODE_MISMATCH", attemptsRemaining: "4" });
    const { wrapper, go } = companiesHarness({ path: "/login" });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    await submit();
    fireEvent.change(await screen.findByLabelText("Code"), { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That code isn’t right. 4 attempts left.");
    expect(screen.getByLabelText("Code")).toHaveValue("12345678");
    expect(screen.getByLabelText("Code")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Code")).toHaveFocus();
    expect(go).not.toHaveBeenCalled();
  });

  it.each([
    [refusal(429, "MFA_RETRY_LATER"), "Taska can’t send another sign-in code yet. Wait a few minutes, then sign in again."],
    // TAS-592 (§4.59 R6): the wait the 429 names, §4.31's {wait}.
    [refusal(429, "MFA_RETRY_LATER", { code: "MFA_RETRY_LATER", retryAfterSeconds: "45" }), "Taska can’t send another sign-in code yet. Try again in 45 seconds."],
    [refusal(429, "MFA_RETRY_LATER", { code: "MFA_RETRY_LATER", retryAfterSeconds: "540" }), "Taska can’t send another sign-in code yet. Try again in 9 minutes."],
    [refusal(401, "INVALID_MFA_CHALLENGE"), "Sign-in didn’t finish. Sign in again."],
    [refusal(403, "MFA_REQUIRED"), "Sign-in didn’t finish. Sign in again."],
  ])("words a web sign-in's own refusal of the password (%s)", async (error, sentence) => {
    state.signInError = error;
    const { wrapper } = companiesHarness({ path: "/login" });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(sentence);
    expect(screen.getByText(/rid-/)).toBeInTheDocument();
  });

  it("draws the lock for 403 ACCOUNT_LOCKED and its lockedUntil (TAS-592, §4.59 R6)", async () => {
    state.signInError = refusal(403, "ACCOUNT_LOCKED", { code: "ACCOUNT_LOCKED", lockedUntil: new Date(Date.now() + 10 * 60_000).toISOString() });
    const { wrapper } = companiesHarness({ path: "/login" });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Account is locked until .+Try again later\.$/);
  });

  it("draws the lock at any 403 with details.lockedUntil — the Problem's SCOPE_DENIED", async () => {
    state.signInError = refusal(403, "SCOPE_DENIED", { lockedUntil: new Date(Date.now() + 10 * 60_000).toISOString() });
    const { wrapper } = companiesHarness({ path: "/login" });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Account is locked until .+Try again later\.$/);
  });

  it("an unconfirmed administrator's address replaces the card with its block, and Back to sign in returns to the password", async () => {
    state.signInError = refusal(403, "MFA_DESTINATION_UNVERIFIED");
    const { wrapper } = companiesHarness({ path: "/login" });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    await submit();
    const heading = await screen.findByRole("heading", { name: "This account can’t get a sign-in code" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByLabelText("Email")).toHaveValue("anna@example.com");
    await waitFor(() => expect(screen.getByLabelText("Password", { selector: "input" })).toHaveFocus());
  });

  it("a remembered /connect wins over the hint and the one company, and goes on telling the step it follows a sign-in (TAS-544)", async () => {
    state.hint = "n";
    const { wrapper, go } = companiesHarness({ path: "/login", state: { from: "/connect" } });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    await submit();
    await waitFor(() => expect(state.release).toHaveLength(2));
    for (const release of state.release) release();
    await waitFor(() =>
      expect(go).toHaveBeenCalledWith("/connect", { replace: true, state: { continuedShell: true, afterSignIn: true } }),
    );
  });

  it("goes back to /connect even when the list could not be read — the step says that itself", async () => {
    state.listFails = true;
    const { wrapper, go } = companiesHarness({ path: "/login", state: { from: "/connect" } });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    await submit();
    await waitFor(() => expect(state.release).toHaveLength(1));
    for (const release of state.release) release();
    await waitFor(() =>
      expect(go).toHaveBeenCalledWith("/connect", { replace: true, state: { continuedShell: true, afterSignIn: true } }),
    );
  });
});

describe("the way to a password reset (TAS-527, art-director B2)", () => {
  function Forgot() {
    const location = useLocation();
    return <p data-testid="forgot">{JSON.stringify(location.state)}</p>;
  }

  it("a ghost link in the hint's slot — no request — carrying the typed address in router state, never in the URL", async () => {
    const { wrapper } = companiesHarness({ path: "/login" });
    render(
      <Routes>
        <Route element={<LoginScreen {...props} initialMode="signin" />} path="/login" />
        <Route element={<Forgot />} path="/forgot-password" />
      </Routes>,
      { wrapper },
    );
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    expect(screen.queryByText(/Taska has no password reset yet/)).not.toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Forgot your password?" });
    expect(link).toHaveAttribute("href", "/forgot-password");
    expect(link).toHaveClass("auth-ghost");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: " anna@example.com " } });
    fireEvent.click(screen.getByRole("link", { name: "Forgot your password?" }));
    expect(screen.getByTestId("forgot")).toHaveTextContent('{"email":"anna@example.com"}');
    expect(state.calls).toEqual([]);
  });

  it("after a reset: the notice in the slot, tied to Email, which has focus", async () => {
    const { wrapper } = companiesHarness({ path: "/login", state: { recovered: true } });
    render(<LoginScreen {...props} initialMode="signin" />, { wrapper });
    const email = await screen.findByLabelText("Email");
    expect(screen.getByText("Password reset. Sign in with your email and new password.")).toHaveClass("auth-notice");
    expect(email).toHaveFocus();
    expect(email).toHaveAccessibleDescription("Password reset. Sign in with your email and new password.");
  });
});

/* ------------------------------------------- a company invitation (TAS-503) */

const JOIN_TOKEN = "mock-join-tom-00000000000000000000000000000";
const joinPreview = {
  tenantName: "Globex",
  invitedEmailMasked: "t•••@example.com",
  expiresAt: "2026-11-27T14:32:00Z",
  requiresAccount: true,
  acceptanceOpen: true,
  acceptanceBlockedReasons: [],
};

function Join() {
  const location = useLocation();
  return <span data-testid="join">{JSON.stringify(location.state)}</span>;
}

function renderLogin(state: unknown, companies = true) {
  const routes = (
    <Routes>
      <Route path="/login" element={<LoginScreen {...props} initialMode="signin" />} />
      <Route path="/join" element={<Join />} />
    </Routes>
  );
  if (companies) {
    const harness = companiesHarness({ path: "/login", state });
    render(routes, { wrapper: harness.wrapper });
    return harness;
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[{ pathname: "/login", state }]}>{routes}</MemoryRouter>
    </QueryClientProvider>,
  );
  return null;
}

describe("signing in for a company invitation (TAS-503, §4.44)", () => {
  beforeEach(async () => {
    resetCompanyInvite();
    holdCompanyInviteToken(JOIN_TOKEN);
    previewHeldInvite(async () => joinPreview);
    await waitFor(() => undefined);
  });
  afterEach(() => resetCompanyInvite());

  it("says what the sign-in is for, tied to Email, with focus there — from the invitation held in memory", async () => {
    renderLogin({ from: "/join" });
    const notice = await screen.findByText("Sign in as t•••@example.com to join Globex.");
    expect(notice).toHaveClass("auth-notice");
    await waitFor(() => expect(screen.getByLabelText("Email")).toHaveFocus());
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Sign in as t•••@example.com to join Globex.");
  });

  it("returns to /join with a replace, past the company step: no list read, no company chosen", async () => {
    const harness = renderLogin({ from: "/join" });
    await screen.findByText("Sign in as t•••@example.com to join Globex.");
    await submit();
    await waitFor(() => expect(state.calls).toEqual(["signIn", "getCurrentUser"]));
    for (const release of state.release) release();
    expect(await screen.findByTestId("join")).toHaveTextContent('{"afterSignIn":true}');
    expect(harness?.go).not.toHaveBeenCalled();
  });

  it("after a new account: Email filled from the answer, focus in Password, the notice tied to it", async () => {
    renderLogin({ from: "/c/u/projects", accountReady: { company: "Umbrella", email: "lena@example.com" } });
    expect(await screen.findByText("Your account is ready. Sign in to open Umbrella.")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("lena@example.com");
    const password = screen.getByLabelText("Password", { selector: "input" });
    await waitFor(() => expect(password).toHaveFocus());
    expect(password).toHaveAccessibleDescription("Your account is ready. Sign in to open Umbrella.");
  });

  it("without the address, the notice is tied to Email and focus goes there", async () => {
    renderLogin({ accountReady: { company: "Umbrella", email: null } });
    await screen.findByText("Your account is ready. Sign in to open Umbrella.");
    await waitFor(() => expect(screen.getByLabelText("Email")).toHaveFocus());
    expect(screen.getByLabelText("Email")).toHaveValue("");
  });

  it("today's build reads none of it: no notice, no prefill", async () => {
    renderLogin({ from: "/join", accountReady: { company: "Umbrella", email: "lena@example.com" } }, false);
    await waitFor(() => expect(screen.getByLabelText("Email")).toBeInTheDocument());
    expect(screen.queryByText(/Sign in as t•••@example\.com/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Your account is ready/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("");
    expect(document.querySelector(".auth-notice")).toBeNull();
  });
});
