import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockProblemError } from "../api/mock/MockTenantServer";
import type { TaskaApi } from "../api/TaskaApi";
import { AuthShellFrame } from "../components/AuthShell";
import { heldCompanyInvite, holdCompanyInviteToken, resetCompanyInvite } from "../lib/companyInviteLink";
import { companiesHarness } from "../test/companiesHarness";
import { JoinCompanyScreen } from "./JoinCompanyScreen";

/*
 * DESIGN.md §4.44 (TAS-503) on a fake `TaskaApi`: the held first entrance and
 * its 600 ms, one preview per arrival, each working state, the refusals that
 * keep the form and those that end it, the key kept only while no answer was
 * definite, and where focus goes after each.
 */

const { fakeApi, state } = vi.hoisted(() => {
  const state = {
    signedIn: false,
    requiresAccount: true,
    acceptanceOpen: true as boolean | null,
    previews: 0,
    preview: null as null | (() => Promise<unknown>),
    accepts: [] as Array<{ input: { kind: string; token: string; displayName?: string; password?: string }; key: string }>,
    accept: (() => Promise.reject(new Error("unset"))) as () => Promise<unknown>,
    logouts: 0,
  };
  const api = {
    hasSession: () => state.signedIn,
    getCurrentUser: async () => ({ id: "anna", email: "anna@example.com", displayName: "Anna", status: "ACTIVE" }),
    previewTenantInvitation: () => {
      state.previews += 1;
      return state.preview
        ? state.preview()
        : Promise.resolve({
            tenantName: "Northwind",
            invitedEmailMasked: "k•••@example.com",
            expiresAt: "2026-11-27T14:32:00Z",
            requiresAccount: state.requiresAccount,
            acceptanceOpen: state.acceptanceOpen,
          });
    },
    acceptTenantInvitation: (input: { kind: string; token: string }, key: string) => {
      state.accepts.push({ input, key });
      return state.accept();
    },
    logout: async () => {
      state.logouts += 1;
      state.signedIn = false;
      return { unconfirmed: null };
    },
  };
  return { fakeApi: api as unknown as TaskaApi, state };
});

vi.mock("../api/client", () => ({ taskaApi: fakeApi }));

const TOKEN = "mock-join-kai-00000000000000000000000000000";
const props = { theme: "light" as const, toggleTheme: () => {}, onLogout: () => {}, logoutPending: false };
const acceptance = (extra: Record<string, unknown> = {}) => ({
  membership: { id: "m", tenantId: "n", userId: "u", role: "MEMBER", state: "ACTIVE", isOwner: false, displayName: "Kai", email: "kai@example.com", avatarPath: null, version: "1" },
  grantedProjects: [{ projectId: "w", projectName: null, role: "MEMBER" }],
  skippedProjects: [],
  ...extra,
});

function Elsewhere() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <div>
      <span data-testid="where">{location.pathname}</span>
      <span data-testid="state">{JSON.stringify(location.state)}</span>
      <button onClick={() => navigate("/join")} type="button">
        Back to the invitation
      </button>
    </div>
  );
}

function renderJoin(options: { state?: unknown; strict?: boolean } = {}) {
  const harness = companiesHarness({ path: "/join", state: options.state });
  const tree = (
    <Routes>
      <Route element={<AuthShellFrame theme="light" toggleTheme={() => {}} />}>
        <Route path="/join" element={<JoinCompanyScreen {...props} />} />
        <Route path="/login" element={<Elsewhere />} />
        <Route path="/companies" element={<Elsewhere />} />
      </Route>
    </Routes>
  );
  render(options.strict ? <StrictMode>{tree}</StrictMode> : tree, { wrapper: harness.wrapper });
  return harness;
}

const heading = () => screen.getByRole("heading", { level: 1 });
const wrap = () => document.querySelector(".auth-card-wrap") as HTMLElement;
const press = (name: string | RegExp) => {
  const button = screen.getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
  return button;
};

beforeEach(() => {
  resetCompanyInvite();
  holdCompanyInviteToken(TOKEN);
  state.signedIn = false;
  state.requiresAccount = true;
  state.acceptanceOpen = true;
  state.previews = 0;
  state.preview = null;
  state.accepts = [];
  state.logouts = 0;
  document.title = "Ladzu";
});
afterEach(() => resetCompanyInvite());

describe("arriving", () => {
  it("holds the card until the answers are in, then enters once in its final state, focus unmoved", async () => {
    let resolve: (value: unknown) => void = () => {};
    state.preview = () => new Promise((done) => (resolve = done));
    renderJoin();
    expect(wrap()).toHaveClass("is-held", "is-app-entrance");
    expect(screen.getByRole("status")).toHaveTextContent("Checking your invitation");
    expect(document.title).toBe("Company invitation — Ladzu");
    await act(async () => resolve({ tenantName: "Northwind", invitedEmailMasked: "k•••@example.com", expiresAt: "2026-11-27T14:32:00Z", requiresAccount: true }));
    expect(wrap()).not.toHaveClass("is-held");
    expect(heading()).toHaveTextContent("You’re invited to join Northwind");
    expect(screen.getByText(/This invitation is for k•••@example\.com and expires/)).toBeInTheDocument();
    expect(document.querySelector("time")).toHaveAttribute("dateTime", "2026-11-27T14:32:00Z");
    expect(document.activeElement).toBe(document.body);
    expect(document.title).toBe("Northwind — Ladzu");
  });

  it("after 600 ms the card enters with «Checking your invitation», replaced in place by the answer", async () => {
    let resolve: (value: unknown) => void = () => {};
    state.preview = () => new Promise((done) => (resolve = done));
    renderJoin();
    await act(async () => new Promise((done) => setTimeout(done, 650)));
    expect(wrap()).not.toHaveClass("is-held");
    expect(document.querySelector(".companies-loading")).toHaveTextContent("Checking your invitation");
    await act(async () => resolve({ tenantName: "Northwind", invitedEmailMasked: "k•••@example.com", expiresAt: "2026-11-27T14:32:00Z", requiresAccount: true }));
    expect(heading()).toHaveTextContent("You’re invited to join Northwind");
    expect(document.querySelector(".companies-loading")).toBeNull();
  });

  it("sends one preview per arrival under StrictMode, and none again on /join → /login → /join", async () => {
    renderJoin({ strict: true });
    await screen.findByRole("button", { name: "Sign in to join" });
    expect(state.previews).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Sign in to join" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/login"));
    expect(screen.getByTestId("state")).toHaveTextContent('{"from":"/join"}');
    fireEvent.click(screen.getByRole("button", { name: "Back to the invitation" }));
    await screen.findByRole("button", { name: "Sign in to join" });
    expect(state.previews).toBe(1);
  });

  it("back from signing in: focus on the heading, not on Join", async () => {
    state.signedIn = true;
    renderJoin({ state: { afterSignIn: true } });
    await waitFor(() => expect(heading()).toHaveFocus());
    expect(screen.getByText("You’re signed in as anna@example.com.")).toBeInTheDocument();
  });

  it("with no token: «Open your invitation link», and no preview", () => {
    resetCompanyInvite();
    renderJoin();
    expect(heading()).toHaveTextContent("Open your invitation link");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(state.previews).toBe(0);
    expect(wrap()).not.toHaveClass("is-held");
  });
});

describe("a company not taking members (TAS-564 B3, §4.57 R6)", () => {
  it("acceptanceOpen false: the title and facts, the closed sentence, one exit — no form, no note; the token kept, nothing sent, focus unmoved", async () => {
    state.signedIn = true;
    state.acceptanceOpen = false;
    renderJoin();
    await waitFor(() => expect(heading()).toHaveTextContent("You’re invited to join Northwind"));
    expect(heading()).not.toHaveFocus();
    const texts = [...document.querySelectorAll(".join-company .auth-text")].map((node) => node.textContent);
    expect(texts[0]).toMatch(/^This invitation is for k•••@example\.com and expires .+\.$/);
    expect(texts[1]).toBe("Northwind can’t take new members right now. Your invitation isn’t used up — open it again from your email later.");
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["All companies", expect.any(String)]);
    expect(document.querySelector(".join-company .auth-ghost")).toHaveTextContent("All companies");
    expect(document.querySelector(".join-session, .auth-hint, .error-note, [role=alert]")).toBeNull();
    expect(heldCompanyInvite().token).toBe(TOKEN);
    expect(state.accepts).toEqual([]);
  });

  it("checked before requiresAccount: a new account's form is not drawn either, and the exit is Sign in without a session", async () => {
    state.requiresAccount = false;
    state.acceptanceOpen = false;
    renderJoin();
    await waitFor(() => expect(heading()).toHaveTextContent("You’re invited to join Northwind"));
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
    expect(document.querySelector(".join-company .auth-ghost")).toHaveTextContent("Sign in");
  });

  it("acceptanceOpen not a boolean: the form, as before the field", async () => {
    state.signedIn = true;
    state.acceptanceOpen = null;
    renderJoin();
    expect(await screen.findByRole("button", { name: "Join company" })).toBeInTheDocument();
  });
});

describe("a preview that could not be checked", () => {
  it("Try again with the same token: a failure is announced again and keeps focus; an answer takes it to the heading", async () => {
    const answers: Array<() => Promise<unknown>> = [
      () => Promise.reject(new MockProblemError(503, "DEPENDENCY_UNAVAILABLE", "Down")),
      () => Promise.reject(new MockProblemError(503, "DEPENDENCY_UNAVAILABLE", "Down")),
    ];
    state.preview = () => (answers.shift() ?? (() => Promise.resolve({ tenantName: "Northwind", invitedEmailMasked: "k•••@example.com", expiresAt: "2026-11-27T14:32:00Z", requiresAccount: true })))();
    renderJoin();
    expect(await screen.findByText("This invitation could not be checked.")).not.toHaveAttribute("role");
    expect(heading()).toHaveTextContent("Company invitation");
    const retry = press("Try again");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("This invitation could not be checked."));
    expect(retry).toHaveFocus();
    press("Try again");
    await waitFor(() => expect(heading()).toHaveTextContent("You’re invited to join Northwind"));
    expect(heading()).toHaveFocus();
    expect(state.previews).toBe(3);
  });
});

describe("an existing account, signed in", () => {
  beforeEach(() => {
    state.signedIn = true;
  });

  it("the wrong account: the refusal in the session line's place, Log out and switch account focused, then /login", async () => {
    state.accept = () => Promise.reject(new MockProblemError(422, "INVITATION_EMAIL_MISMATCH", "Mismatch"));
    renderJoin();
    await screen.findByText("You’re signed in as anna@example.com.");
    press("Join company");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You’re signed in as anna@example.com, and this invitation is for another address, so you didn’t join Northwind.",
    );
    expect(screen.queryByText("You’re signed in as anna@example.com.")).not.toBeInTheDocument();
    const primary = screen.getByRole("button", { name: "Log out and switch account" });
    await waitFor(() => expect(primary).toHaveFocus());
    expect(screen.getByRole("button", { name: "All companies" })).toBeInTheDocument();
    fireEvent.click(primary);
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/login"));
    expect(state.logouts).toBe(1);
    expect(screen.getByTestId("state")).toHaveTextContent('{"from":"/join"}');
    // The token and the preview outlive the sign-out.
    expect(heldCompanyInvite().token).toBe(TOKEN);
    expect(heldCompanyInvite().preview?.status).toBe("answered");
  });

  it("a paused company: its sentence under Join, focus stays on Join, the invitation's expiry named", async () => {
    state.accept = () => Promise.reject(new MockProblemError(403, "READ_ONLY", "Read-only", ["OWNER_PAUSE"]));
    renderJoin();
    await screen.findByText("You’re signed in as anna@example.com.");
    const join = press("Join company");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /^Northwind is paused, so no one can join it right now\. Your invitation isn’t used up — it still expires .+\.$/,
    );
    expect(join).toHaveFocus();
    expect(screen.getByRole("button", { name: "Join company" })).toBe(join);
  });

  it("keeps the key and the body only while no answer was definite; then a new key", async () => {
    const answers = [
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => Promise.reject(new MockProblemError(429, "RATE_LIMITED", "Slow down", [], 20)),
      () => Promise.reject(new MockProblemError(409, "IDEMPOTENCY_CONFLICT", "Conflict")),
      () => Promise.resolve(acceptance()),
    ];
    state.accept = () => (answers.shift() as () => Promise<unknown>)();
    renderJoin();
    await screen.findByText("You’re signed in as anna@example.com.");
    press("Join company");
    expect(await screen.findByRole("alert")).toHaveTextContent("Ladzu couldn’t confirm that you joined Northwind. Try again — it won’t add you twice.");
    press("Join company");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Too many attempts. Try again in 20 seconds."));
    press("Join company");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("You didn’t join Northwind."));
    press("Join company");
    await waitFor(() => expect(heading()).toHaveTextContent("You joined Northwind"));
    const keys = state.accepts.map((item) => item.key);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[1]).toBe(keys[2]);
    expect(keys[3]).not.toBe(keys[2]);
    expect(state.accepts.every((item) => JSON.stringify(item.input) === JSON.stringify({ kind: "existing", token: TOKEN }))).toBe(true);
  });

  it("a 401 the session layer could not renew is unconfirmed: the server's words, then the same key and body again (guard B1)", async () => {
    const answers = [() => Promise.reject(new MockProblemError(401, "AUTHENTICATION_REQUIRED", "Invalid session")), () => Promise.resolve(acceptance())];
    state.accept = () => (answers.shift() as () => Promise<unknown>)();
    renderJoin();
    await screen.findByText("You’re signed in as anna@example.com.");
    const join = press("Join company");
    expect(await screen.findByRole("alert")).toHaveTextContent("Ladzu couldn’t confirm that you joined Northwind. Try again — it won’t add you twice.");
    expect(screen.getByText("Invalid session")).toBeInTheDocument();
    expect(join).toHaveFocus();
    press("Join company");
    await waitFor(() => expect(heading()).toHaveTextContent("You joined Northwind"));
    expect(state.accepts).toHaveLength(2);
    expect(state.accepts[1].key).toBe(state.accepts[0].key);
    expect(state.accepts[1].input).toEqual(state.accepts[0].input);
  });

  it("success: the heading focused, the counts, and Open company into its address", async () => {
    state.accept = () => Promise.resolve(acceptance({ skippedProjects: [{ projectId: "x", reason: "PROJECT_REMOVED" }] }));
    const { go } = renderJoin();
    await screen.findByText("You’re signed in as anna@example.com.");
    press("Join company");
    await waitFor(() => expect(heading()).toHaveTextContent("You joined Northwind"));
    expect(heading()).toHaveFocus();
    expect(screen.getByText("You were added to 1 project as a Member.")).toBeInTheDocument();
    expect(screen.getByText("1 project from the invitation no longer exists.")).toBeInTheDocument();
    expect(heldCompanyInvite()).toMatchObject({ token: null, preview: null, joined: { kind: "existing", tenantName: "Northwind" } });
    fireEvent.click(screen.getByRole("button", { name: "Open company" }));
    expect(go).toHaveBeenCalledWith("/c/n/projects", { replace: true, state: { continuedShell: true } });
  });

  it("by name when the answer names the projects: the intro, then a list labelled by it (TAS-564 B4, §4.57 R7)", async () => {
    state.accept = () =>
      Promise.resolve(
        acceptance({
          grantedProjects: [
            { projectId: "w", projectName: "Website", role: "MEMBER" },
            { projectId: "m", projectName: "Mobile", role: "VIEWER" },
          ],
        }),
      );
    renderJoin();
    await screen.findByText("You’re signed in as anna@example.com.");
    press("Join company");
    await waitFor(() => expect(heading()).toHaveTextContent("You joined Northwind"));
    const list = screen.getByRole("list", { name: "You were added to 2 projects:" });
    expect([...list.querySelectorAll("li")].map((row) => row.textContent)).toEqual(["Website · Member", "Mobile · Viewer"]);
    expect(within(list).getByText("Website")).toHaveAttribute("title", "Website");
    expect(list).toHaveClass("join-granted");
  });

  it("a 200 with a SUSPENDED membership: its own title and sentence, no role, projects or Open company — the card's one exit (TAS-564 B7, §4.57 R11)", async () => {
    const answer = acceptance();
    state.accept = () => Promise.resolve({ ...answer, membership: { ...answer.membership, state: "SUSPENDED" } });
    renderJoin();
    await screen.findByText("You’re signed in as anna@example.com.");
    press("Join company");
    await waitFor(() => expect(heading()).toHaveTextContent("Your membership in Northwind is suspended"));
    expect(heading()).toHaveFocus();
    expect(
      screen.getByText("This invitation is now used up, and you stay suspended. Only one of the company’s admins can reactivate you."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/You joined|You’re a Member|You were added/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open company" })).not.toBeInTheDocument();
    expect(document.querySelector(".join-company .auth-ghost")).toHaveTextContent("All companies");
    expect(document.querySelector(".join-company .primary-button")).toBeNull();
    expect(heldCompanyInvite()).toMatchObject({ token: null, joined: { kind: "existing" } });
    fireEvent.click(screen.getByRole("button", { name: "All companies" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/companies"));
  });

  it("a 409 is another account's acceptance: the card says so (TAS-564 B7, §4.57 R10)", async () => {
    state.accept = () => Promise.reject(new MockProblemError(409, "INVALID_STATE", "Accepted"));
    renderJoin();
    await screen.findByText("You’re signed in as anna@example.com.");
    press("Join company");
    await waitFor(() => expect(heading()).toHaveTextContent("This invitation was already accepted"));
    expect(
      screen.getByText(
        "You didn’t join Northwind: this invitation was accepted from a different Ladzu account. If that account is yours, sign in with it to open Northwind.",
      ),
    ).toBeInTheDocument();
    expect(heldCompanyInvite().token).toBeNull();
  });

  it("a final refusal: the form goes, the expiry's card with the company, focus on its heading, the token forgotten", async () => {
    state.accept = () => Promise.reject(new MockProblemError(422, "INVITATION_EXPIRED", "Expired"));
    renderJoin();
    await screen.findByText("You’re signed in as anna@example.com.");
    press("Join company");
    await waitFor(() => expect(heading()).toHaveTextContent("This invitation has expired"));
    expect(heading()).toHaveFocus();
    expect(screen.getByText("You didn’t join Northwind. Ask the person who invited you to invite you again.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Join company" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(heldCompanyInvite().token).toBeNull();
  });
});

describe("a new account", () => {
  beforeEach(() => {
    state.requiresAccount = false;
  });

  const fill = (name: string, password: string) => {
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: name } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: password } });
  };

  it("the hint restates the whole password policy (TAS-564 B6)", async () => {
    renderJoin();
    await screen.findByRole("button", { name: "Create account and join" });
    expect(screen.getByLabelText("New password")).toHaveAccessibleDescription(
      "At least 12 characters, with an uppercase letter, a digit and a symbol.",
    );
  });

  it("a PASSWORD_* rule is the password's: the R9 sentence with the id, the field marked and focused, a new key next time (§4.57 R9, §4.59 R7)", async () => {
    const policy = new MockProblemError(
      400,
      "VALIDATION_FAILED",
      "Пароль должен содержать цифру",
      ["PASSWORD_DIGIT_REQUIRED"],
      null,
      [{ field: "password", code: "FORMAT", message: "Invalid format" }],
      { code: "VALIDATION_FAILED", field: "password", reason: "PASSWORD_DIGIT_REQUIRED", violation: "FORMAT" },
    );
    const answers = [() => Promise.reject(policy), () => Promise.resolve(acceptance())];
    state.accept = () => (answers.shift() as () => Promise<unknown>)();
    renderJoin();
    await screen.findByRole("button", { name: "Create account and join" });
    fill("Kai", "a long enough password");
    fireEvent.click(screen.getByLabelText("I agree to Ladzu’s terms of service."));
    press("Create account and join");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("That password doesn’t meet the rule under New password.");
    expect(alert.closest(".error-note")).toHaveTextContent(policy.requestId);
    await waitFor(() => expect(screen.getByLabelText("New password")).toHaveFocus());
    expect(screen.getByLabelText("New password")).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText("Пароль должен содержать цифру")).not.toBeInTheDocument();
    fill("Kai", "A long enough password 1!");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    press("Create account and join");
    await waitFor(() => expect(heading()).toHaveTextContent("You joined Northwind"));
    expect(state.accepts[1].key).not.toBe(state.accepts[0].key);
  });

  it("a fieldless 400 is no longer read as the password: «didn’t accept these details», the field unmarked (§4.59 R7)", async () => {
    state.accept = () => Promise.reject(new MockProblemError(400, "VALIDATION_FAILED", "Некорректный запрос"));
    renderJoin();
    await screen.findByRole("button", { name: "Create account and join" });
    fill("Kai", "a long enough password");
    fireEvent.click(screen.getByLabelText("I agree to Ladzu’s terms of service."));
    press("Create account and join");
    expect(await screen.findByRole("alert")).toHaveTextContent("Ladzu didn’t accept these details.");
    expect(screen.getByLabelText("New password")).not.toHaveAttribute("aria-invalid");
  });

  it("a new account whose membership is not ACTIVE: the other title and sentence, and Sign in to /login with no company to open (TAS-564 B7, §4.57 R11)", async () => {
    const answer = acceptance();
    state.accept = () => Promise.resolve({ ...answer, membership: { ...answer.membership, state: "REMOVED" } });
    renderJoin();
    await screen.findByRole("button", { name: "Create account and join" });
    fill("Kai", "a long enough password");
    fireEvent.click(screen.getByLabelText("I agree to Ladzu’s terms of service."));
    press("Create account and join");
    await waitFor(() => expect(heading()).toHaveTextContent("Your membership in Northwind isn’t active"));
    expect(screen.getByText("This invitation is now used up. Ask one of the company’s admins about your membership.")).toBeInTheDocument();
    expect(screen.queryByText(/Your account is ready/)).not.toBeInTheDocument();
    expect(document.querySelector(".join-company .auth-ghost")).toHaveTextContent("Sign in");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/login"));
    expect(screen.getByTestId("state")).toHaveTextContent("null");
  });

  it("checks Name, then New password, then the terms — focus on the first, nothing sent", async () => {
    renderJoin();
    await screen.findByRole("button", { name: "Create account and join" });
    expect(screen.getByLabelText("Name")).not.toHaveFocus();
    press("Create account and join");
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus());
    expect(screen.getByText("Enter a name.")).toBeInTheDocument();
    fill("Kai", "eleven char");
    press("Create account and join");
    await waitFor(() => expect(screen.getByLabelText("New password")).toHaveFocus());
    expect(screen.getByLabelText("New password")).toHaveAttribute("aria-invalid", "true");
    fill("Kai", "twelve chars");
    press("Create account and join");
    const terms = screen.getByLabelText("I agree to Ladzu’s terms of service.");
    await waitFor(() => expect(terms).toHaveFocus());
    expect(terms).toHaveAttribute("aria-invalid", "true");
    expect(terms).toHaveAccessibleDescription("Agree to the terms to create your account.");
    expect(state.accepts).toEqual([]);
  });

  it("sends the name and the password with no session; read-only while the answer was not definite, the same key again", async () => {
    const answers = [() => Promise.reject(new TypeError("Failed to fetch")), () => Promise.resolve(acceptance())];
    state.accept = () => (answers.shift() as () => Promise<unknown>)();
    renderJoin();
    await screen.findByRole("button", { name: "Create account and join" });
    fill("  Kai Lindqvist ", "a long enough password");
    fireEvent.click(screen.getByLabelText("I agree to Ladzu’s terms of service."));
    press("Create account and join");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ladzu couldn’t confirm your account was created. Try again — it won’t create a second one.",
    );
    expect(screen.getByLabelText("Name")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("I agree to Ladzu’s terms of service.")).toBeDisabled();
    press("Create account and join");
    await waitFor(() => expect(heading()).toHaveTextContent("You joined Northwind"));
    expect(state.accepts.map((item) => item.input)).toEqual([
      { kind: "new", token: TOKEN, displayName: "  Kai Lindqvist ", password: "a long enough password" },
      { kind: "new", token: TOKEN, displayName: "  Kai Lindqvist ", password: "a long enough password" },
    ]);
    expect(state.accepts[0].key).toBe(state.accepts[1].key);
    expect(screen.getByText("Your account is ready. Sign in as kai@example.com to open Northwind.")).toBeInTheDocument();
  });

  it("beside a foreign session: said; Sign in after success logs out first and carries the address and the company", async () => {
    state.signedIn = true;
    state.accept = () => Promise.resolve(acceptance());
    renderJoin();
    expect(
      await screen.findByText("You’re signed in as anna@example.com. The new account will be separate — you’ll sign in to it next."),
    ).toBeInTheDocument();
    fill("Kai", "a long enough password");
    fireEvent.click(screen.getByLabelText("I agree to Ladzu’s terms of service."));
    press("Create account and join");
    await waitFor(() => expect(heading()).toHaveTextContent("You joined Northwind"));
    expect(state.logouts).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/login"));
    expect(state.logouts).toBe(1);
    expect(JSON.parse(screen.getByTestId("state").textContent ?? "null")).toEqual({
      from: "/c/n/projects",
      accountReady: { company: "Northwind", email: "kai@example.com" },
    });
  });

  it("an account already has the address (401): the fields leave, Sign in to join takes focus, and back after signing in it is the account's Join", async () => {
    state.accept = () => Promise.reject(new MockProblemError(401, "AUTHENTICATION_REQUIRED", "Sign in"));
    renderJoin();
    await screen.findByRole("button", { name: "Create account and join" });
    fill("Kai", "a long enough password");
    fireEvent.click(screen.getByLabelText("I agree to Ladzu’s terms of service."));
    press("Create account and join");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A Ladzu account for this address already exists, so no new one was created. Sign in with it to join Northwind.",
    );
    const primary = screen.getByRole("button", { name: "Sign in to join" });
    await waitFor(() => expect(primary).toHaveFocus());
    // «Аккаунт есть, входа нет»: no fields, no session line, the hint stays.
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("I agree to Ladzu’s terms of service.")).not.toBeInTheDocument();
    expect(document.querySelector(".join-session")).toBeNull();
    expect(screen.getByText("Not your email address? Ask the person who invited you to invite the right one.")).toBeInTheDocument();
    expect(heldCompanyInvite().accountExists).toBe(true);
    fireEvent.click(primary);
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/login"));
    expect(screen.getByTestId("state")).toHaveTextContent('{"from":"/join"}');
    expect(state.logouts).toBe(0);
    // Signed in (any account) and back: the address has an account, so it is the signed-in existing state.
    state.signedIn = true;
    fireEvent.click(screen.getByRole("button", { name: "Back to the invitation" }));
    expect(await screen.findByRole("button", { name: "Join company" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  });

  it("an account already has the address, beside a foreign session: the account's session line, Log out and switch account focused, logging out on the press", async () => {
    state.signedIn = true;
    state.accept = () => Promise.reject(new MockProblemError(401, "AUTHENTICATION_REQUIRED", "Sign in"));
    renderJoin();
    await screen.findByRole("button", { name: "Create account and join" });
    fill("Kai", "a long enough password");
    fireEvent.click(screen.getByLabelText("I agree to Ladzu’s terms of service."));
    press("Create account and join");
    await screen.findByRole("alert");
    expect(document.querySelector(".join-session")).toHaveTextContent(/^You’re signed in as anna@example\.com\.$/);
    const primary = screen.getByRole("button", { name: "Log out and switch account" });
    await waitFor(() => expect(primary).toHaveFocus());
    // The answer signed nobody out; the press does.
    expect(state.logouts).toBe(0);
    fireEvent.click(primary);
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/login"));
    expect(state.logouts).toBe(1);
    expect(screen.getByTestId("state")).toHaveTextContent('{"from":"/join"}');
  });
});
