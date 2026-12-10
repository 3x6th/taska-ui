import type { TaskaApi } from "../api/TaskaApi";
import { MockTaskaApi } from "../api/mock/MockTaskaApi";
import { createAccountSessionMockApi } from "../api/mock/mockCompanies";
import { RestTaskaApi } from "../api/rest/RestTaskaApi";
import type { WebSessionProfile } from "../api/webSession";

/**
 * Taska Admin's own session (TAS-526): its token pair and its mock session
 * under keys the product never reads or writes. The two apps share an origin,
 * and the product's companies build deletes `taska.accessToken` and
 * `taska.refreshToken` at sign-in (B8) — so on the product's keys, signing into
 * one app would sign the other out, and an admin session would ride on whoever
 * last signed into the product in that browser.
 */
export const ADMIN_TOKEN_KEYS = { access: "taska.admin.accessToken", refresh: "taska.admin.refreshToken" } as const;
export const ADMIN_MOCK_SESSION_KEY = "taska.admin.mockSession";

/**
 * Taska Admin's web session (TAS-510, DESIGN.md §5.8 R8): the account record
 * and its renewal's lock under keys of its own, so neither app's sign-in or
 * sign-out touches the other's — and without the companies: no tab record, no
 * company keys, no `taska.lastCompany`, no revision broadcast of the product.
 */
export const ADMIN_WEB_SESSION: WebSessionProfile = Object.freeze({
  accountKey: "taska.admin.webSession",
  refreshLock: "taska.admin.webSessionRefresh",
  companies: false,
});

/**
 * The client Taska Admin runs on, built here rather than taken from
 * `src/api/client.ts`, which is the product's: never the companies build's
 * (the console is a platform tool, not a company's). `VITE_TASKA_API_MODE` and
 * `VITE_TASKA_API_BASE_URL` are the product's variables with the product's
 * defaults — one gateway, two apps.
 *
 * Which session (§5.8 R8): where the product signs in with web sessions — its
 * companies flag on, which this build reads as `TASKA_ADMIN_WEB_SESSION`
 * (vite.admin.config.ts) — the account's web session on `ADMIN_WEB_SESSION`,
 * with a GLOBAL_ADMIN's emailed code; elsewhere today's classic pair on the
 * admin keys, exactly as before. The mock follows: the server's sessions over
 * today's data, or today's mock on the admin's session key.
 */
export function createAdminApi(
  mode: string = import.meta.env.VITE_TASKA_API_MODE || "rest",
  baseUrl: string = import.meta.env.VITE_TASKA_API_BASE_URL || "/api/v1",
  webSession: boolean = import.meta.env.TASKA_ADMIN_WEB_SESSION === true,
): TaskaApi {
  if (mode === "mock") {
    return webSession
      ? createAccountSessionMockApi({ profile: ADMIN_WEB_SESSION })
      : new MockTaskaApi(undefined, { sessionKey: ADMIN_MOCK_SESSION_KEY });
  }
  return webSession
    ? new RestTaskaApi(baseUrl, { tenancy: false, webSession: ADMIN_WEB_SESSION })
    : new RestTaskaApi(baseUrl, { tenancy: false, tokenKeys: ADMIN_TOKEN_KEYS });
}
