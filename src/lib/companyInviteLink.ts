import type { TenantInvitationAcceptance, TenantInvitationPreview } from "../api/tenantInvitations";
import type { RouterMode } from "./appLinks";

/**
 * A company invitation's link, from the address bar to `/join` (TAS-503,
 * DESIGN.md §4.44) — the companies build only: src/main.tsx calls the capture
 * only when `tenantsEnabled`, so today's build never runs a line of this.
 *
 * The email carries `<origin>/join?token=<t>` (ask A127: the backend's accept
 * URL builder already allows a path in its base and hard-codes `token`). On
 * GitHub Pages `/join` is a copy of the built `index.html` in `dist/join/`
 * (scripts/callbackLanding.ts), which Pages answers with a 301 to
 * `/join/?token=…`, query kept, as measured for `/auth/callback`; the hash
 * build's router would never see that path, so the token is taken out here,
 * **before the router mounts**, and the address becomes the app's own `/join`
 * route (`replaceState`), token-free. A token in the query inside the hash
 * (`#/join?token=…`) is taken the same way; one that arrives after the app is
 * running — a hash change — is the router's, and `App` hands it here.
 *
 * Run after the provider sign-in's capture and **before** the platform
 * invitation's (`captureInviteLink`, src/lib/inviteLink.ts, which is not
 * changed): once this one has rewritten the address, the platform capture
 * finds no token there.
 *
 * The token then lives **in memory only** — not in the URL, the history,
 * router state or any storage — together with the preview's answer, so the
 * two outlive a sign-out's cache clear and the §5.1 expiry path, and
 * `/join` → `/login` → `/join` sends no second preview. A reload loses both,
 * which §4.44 accepts: the preview spends nothing, and the email's link works
 * again. After a 200 the token and the preview are forgotten and the result is
 * kept, so Back to `/join` in this tab shows the success, never the form.
 */

/** The preview of the held token: one per arrival (StrictMode and remounts too), re-sent only by Try again. */
export type HeldPreview =
  | { status: "pending"; tries: number; refusal: unknown }
  | { status: "answered"; tries: number; answer: TenantInvitationPreview }
  | { status: "refused"; tries: number; error: unknown };

/** A 200 `InvitationAcceptance`, with what the screen needs to word it after the token is gone. */
export interface JoinedCompany {
  /** Who accepted: the signed-in account, or a new identity (which holds no session). */
  kind: "existing" | "new";
  tenantName: string | null;
  acceptance: TenantInvitationAcceptance;
}

export interface HeldCompanyInvite {
  token: string | null;
  preview: HeldPreview | null;
  /**
   * The accept's own 401 for a new identity said an account exists for the
   * address (api-contract-guard Q3 R5): from then on the screen offers
   * signing in, not the form — a fact the server stated after the preview,
   * not one the client guessed.
   */
  accountExists: boolean;
  joined: JoinedCompany | null;
}

const EMPTY: HeldCompanyInvite = Object.freeze({ token: null, preview: null, accountExists: false, joined: null });

let held: HeldCompanyInvite = EMPTY;
const listeners = new Set<() => void>();

function set(next: HeldCompanyInvite): void {
  held = Object.freeze(next);
  for (const listener of [...listeners]) listener();
}

/** The snapshot, for `useSyncExternalStore`: a new object on every change, the same one between. */
export function heldCompanyInvite(): HeldCompanyInvite {
  return held;
}

export function subscribeCompanyInvite(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A link's token: a new link replaces whatever the last one left — its preview, its result. */
export function holdCompanyInviteToken(token: string): void {
  if (held.token === token) return;
  set({ token, preview: null, accountExists: false, joined: null });
}

/**
 * The held token's preview, asked for once: a second call while it is out or
 * after it answered does nothing — StrictMode's second effect, a remount,
 * `/join` again after `/login`.
 */
export function previewHeldInvite(preview: (token: string) => Promise<TenantInvitationPreview>): void {
  const { token } = held;
  if (token === null || held.preview !== null) return;
  send(token, preview, 0, null);
}

/**
 * «Try again» on a preview that could not be checked: the same token, a new
 * request (the session layer gives it a fresh key). The refusal being answered
 * stays in the snapshot while the retry is out, so the card keeps it with
 * «Checking» under it. Nothing while one is out.
 */
export function retryHeldPreview(preview: (token: string) => Promise<TenantInvitationPreview>): void {
  const { token } = held;
  const current = held.preview;
  if (token === null || current === null || current.status !== "refused") return;
  send(token, preview, current.tries + 1, current.error);
}

function send(token: string, preview: (token: string) => Promise<TenantInvitationPreview>, tries: number, refusal: unknown): void {
  set({ ...held, preview: { status: "pending", tries, refusal } });
  preview(token).then(
    (answer) => {
      if (held.token === token) set({ ...held, preview: { status: "answered", tries, answer } });
    },
    (error: unknown) => {
      if (held.token === token) set({ ...held, preview: { status: "refused", tries, error } });
    },
  );
}

/** The accept's 401 for a new identity: an account exists for the address now (see `accountExists`). */
export function markHeldInviteAccountExists(): void {
  if (held.token === null || held.accountExists) return;
  set({ ...held, accountExists: true });
}

/** A definite refusal of the link on accept (expired, accepted, unknown): what it carried is no use to anybody now. */
export function forgetCompanyInviteToken(): void {
  if (held.token === null && held.preview === null) return;
  set({ ...held, token: null, preview: null, accountExists: false });
}

/** A 200: the token and the preview go, the result stays for this tab's Back and forward. */
export function recordJoinedCompany(joined: JoinedCompany): void {
  set({ token: null, preview: null, accountExists: false, joined });
}

/** Everything — for the tests, which share one module between cases. */
export function resetCompanyInvite(): void {
  set(EMPTY);
}

/* ------------------------------------------------------------- the capture */

/** The app's own route for the landing. */
export const JOIN_ROUTE = "/join";

const tokenOf = (query: string): string | null => {
  const token = new URLSearchParams(query).get("token")?.trim();
  return token ? token : null;
};

/** The route of a hash, and its query: `#/join?token=x` → `["/join", "?token=x"]`. */
function hashRoute(hash: string): [string, string] {
  const route = hash.replace(/^#/, "");
  const at = route.indexOf("?");
  const path = at < 0 ? route : route.slice(0, at);
  return [path.replace(/\/+$/, "") || "/", at < 0 ? "" : route.slice(at)];
}

/**
 * The address once the token is out of it: the app's `/join` under the
 * build's scheme and base, and nothing else. Pure, so both schemes are
 * testable without building the app twice.
 */
export function joinRouteUrl(base: string, mode: RouterMode): string {
  const root = base.endsWith("/") ? base : `${base}/`;
  return mode === "hash" ? `${root}#${JOIN_ROUTE}` : `${root}join`;
}

/** The browser objects `captureCompanyInviteLink` touches, so a test can stand in for them. */
export interface JoinLandingWindow {
  location: Pick<Location, "pathname" | "search" | "hash">;
  history: Pick<History, "replaceState">;
}

/**
 * Called once, before the router mounts, in the companies build only. On the
 * landing path — `/join` and `/join/` at the origin's root or under the base,
 * or the hash route `#/join` — whatever the query holds, the address becomes
 * the in-app route, with the token held when one came (none: the screen says
 * to open the email's link). Anywhere else nothing is touched. Answers
 * whether the page landed here.
 */
export function captureCompanyInviteLink(page: JoinLandingWindow, base: string, mode: RouterMode): boolean {
  const root = base.endsWith("/") ? base : `${base}/`;
  const pathname = page.location.pathname.replace(/\/+$/, "");
  const onPath = pathname === JOIN_ROUTE || pathname === `${root}join`;
  const [hashPath, hashQuery] = hashRoute(page.location.hash);
  const onHash = !onPath && hashPath === JOIN_ROUTE;
  if (!onPath && !onHash) return false;
  const token = tokenOf(onPath ? page.location.search : hashQuery) ?? (onPath ? tokenOf(hashQuery) : null);
  if (token !== null) holdCompanyInviteToken(token);
  page.history.replaceState(null, "", joinRouteUrl(base, mode));
  return true;
}
