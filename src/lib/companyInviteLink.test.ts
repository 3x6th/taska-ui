import { afterEach, describe, expect, it, vi } from "vitest";
import type { TenantInvitationPreview } from "../api/tenantInvitations";
import {
  captureCompanyInviteLink,
  forgetCompanyInviteToken,
  heldCompanyInvite,
  holdCompanyInviteToken,
  joinRouteUrl,
  markHeldInviteAccountExists,
  previewHeldInvite,
  recordJoinedCompany,
  resetCompanyInvite,
  retryHeldPreview,
  subscribeCompanyInvite,
} from "./companyInviteLink";
import { heldInviteToken } from "./inviteLink";

/*
 * A company invitation's link (TAS-503, DESIGN.md §4.44): taken out of the
 * address before the router, on `/join` only, into memory only; one preview
 * per arrival; the result kept after the token is spent.
 */

const TOKEN = "mock-join-kai-00000000000000000000000000000";
const answer: TenantInvitationPreview = {
  tenantName: "Northwind",
  invitedEmailMasked: "k•••@example.com",
  expiresAt: "2026-11-27T14:32:00Z",
  requiresAccount: false,
  acceptanceOpen: true,
  acceptanceBlockedReasons: [],
};

function landing(pathname: string, search = "", hash = "") {
  const replaceState = vi.fn();
  return { page: { location: { pathname, search, hash }, history: { replaceState } }, replaceState };
}

afterEach(() => resetCompanyInvite());

describe("the capture", () => {
  it("takes the token on /join, /join/ (Pages' 301) and #/join?token=, and leaves the app's /join route behind", () => {
    for (const [pathname, search, hash, mode, url] of [
      ["/join", `?token=${TOKEN}`, "", "browser", "/join"],
      ["/join/", `?token=${TOKEN}`, "", "hash", "/#/join"],
      ["/", "", `#/join?token=${TOKEN}`, "hash", "/#/join"],
    ] as const) {
      resetCompanyInvite();
      const { page, replaceState } = landing(pathname, search, hash);
      expect(captureCompanyInviteLink(page, "/", mode)).toBe(true);
      expect(heldCompanyInvite().token).toBe(TOKEN);
      expect(replaceState).toHaveBeenCalledWith(null, "", url);
    }
    // Never the platform invitation's holder.
    expect(heldInviteToken()).toBeNull();
  });

  it("rewrites /join with no token too, holding nothing — the screen says to open the email's link", () => {
    const { page, replaceState } = landing("/join/", "");
    expect(captureCompanyInviteLink(page, "/", "hash")).toBe(true);
    expect(heldCompanyInvite().token).toBeNull();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/#/join");
  });

  it("touches nothing anywhere else: the platform's ?token= landing stays the platform capture's", () => {
    for (const [pathname, search, hash] of [
      ["/", `?token=${TOKEN}`, ""],
      ["/invite", `?token=${TOKEN}`, ""],
      ["/joined", `?token=${TOKEN}`, ""],
      ["/", "", `#/invite?token=${TOKEN}`],
      ["/c/x/join", `?token=${TOKEN}`, ""],
    ] as const) {
      const { page, replaceState } = landing(pathname, search, hash);
      expect(captureCompanyInviteLink(page, "/", "browser"), `${pathname}${search}${hash}`).toBe(false);
      expect(replaceState).not.toHaveBeenCalled();
    }
    expect(heldCompanyInvite().token).toBeNull();
  });

  it("joinRouteUrl keeps the base in both schemes", () => {
    expect(joinRouteUrl("/", "browser")).toBe("/join");
    expect(joinRouteUrl("/", "hash")).toBe("/#/join");
    expect(joinRouteUrl("/taska-ui", "hash")).toBe("/taska-ui/#/join");
    expect(joinRouteUrl("/taska-ui/", "browser")).toBe("/taska-ui/join");
  });

  it("answers under a base as well", () => {
    const { page, replaceState } = landing("/taska-ui/join", `?token=${TOKEN}`);
    expect(captureCompanyInviteLink(page, "/taska-ui/", "browser")).toBe(true);
    expect(replaceState).toHaveBeenCalledWith(null, "", "/taska-ui/join");
  });
});

describe("the holder", () => {
  it("previews once per arrival — a second call while one is out, or after it answered, sends nothing", async () => {
    holdCompanyInviteToken(TOKEN);
    let resolve: (value: TenantInvitationPreview) => void = () => {};
    const preview = vi.fn(() => new Promise<TenantInvitationPreview>((done) => (resolve = done)));
    previewHeldInvite(preview);
    previewHeldInvite(preview);
    expect(preview).toHaveBeenCalledTimes(1);
    expect(heldCompanyInvite().preview).toEqual({ status: "pending", tries: 0, refusal: null });
    resolve(answer);
    await Promise.resolve();
    expect(heldCompanyInvite().preview).toEqual({ status: "answered", tries: 0, answer });
    previewHeldInvite(preview);
    expect(preview).toHaveBeenCalledTimes(1);
  });

  it("Try again only after a refusal: the refusal stays in the snapshot while the retry is out", async () => {
    holdCompanyInviteToken(TOKEN);
    const refusal = new Error("down");
    const preview = vi.fn<(token: string) => Promise<TenantInvitationPreview>>().mockRejectedValueOnce(refusal);
    previewHeldInvite(preview);
    await vi.waitFor(() => expect(heldCompanyInvite().preview?.status).toBe("refused"));
    let resolve: (value: TenantInvitationPreview) => void = () => {};
    preview.mockImplementationOnce(() => new Promise((done) => (resolve = done)));
    retryHeldPreview(preview);
    retryHeldPreview(preview);
    expect(preview).toHaveBeenCalledTimes(2);
    expect(heldCompanyInvite().preview).toEqual({ status: "pending", tries: 1, refusal });
    resolve(answer);
    await vi.waitFor(() => expect(heldCompanyInvite().preview).toEqual({ status: "answered", tries: 1, answer }));
  });

  it("a new link replaces everything the last one left; an answer for a token no longer held is dropped", async () => {
    holdCompanyInviteToken(TOKEN);
    let resolve: (value: TenantInvitationPreview) => void = () => {};
    previewHeldInvite(() => new Promise((done) => (resolve = done)));
    holdCompanyInviteToken("another-token-000000000000000000000000000000");
    resolve(answer);
    await Promise.resolve();
    expect(heldCompanyInvite()).toEqual({ token: "another-token-000000000000000000000000000000", preview: null, accountExists: false, joined: null });
  });

  it("a 200 forgets the token and the preview and keeps the result; a definite refusal forgets them and keeps a result", () => {
    const listener = vi.fn();
    const stop = subscribeCompanyInvite(listener);
    holdCompanyInviteToken(TOKEN);
    markHeldInviteAccountExists();
    expect(heldCompanyInvite().accountExists).toBe(true);
    const joined = { kind: "existing" as const, tenantName: "Northwind", acceptance: { membership: null, grantedProjects: [], skippedProjects: [] } };
    recordJoinedCompany(joined);
    expect(heldCompanyInvite()).toEqual({ token: null, preview: null, accountExists: false, joined });
    forgetCompanyInviteToken();
    expect(heldCompanyInvite().joined).toBe(joined);
    expect(listener).toHaveBeenCalled();
    stop();
    holdCompanyInviteToken(TOKEN);
    forgetCompanyInviteToken();
    expect(heldCompanyInvite()).toMatchObject({ token: null, preview: null });
  });

  it("writes nothing to storage", () => {
    const local = Object.keys(window.localStorage);
    const session = Object.keys(window.sessionStorage);
    holdCompanyInviteToken(TOKEN);
    previewHeldInvite(async () => answer);
    expect(Object.keys(window.localStorage)).toEqual(local);
    expect(Object.keys(window.sessionStorage)).toEqual(session);
  });
});
