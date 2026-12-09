import type { TaskaApi } from "../api/TaskaApi";
import { MockTaskaApi } from "../api/mock/MockTaskaApi";
import { RestTaskaApi } from "../api/rest/RestTaskaApi";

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
 * The client Taska Admin runs on, built here rather than taken from
 * `src/api/client.ts`, which is the product's: today's REST client on the
 * admin keys, never the companies build's (the console is a platform tool, not
 * a company's), or the mock on the admin's session key when the build is a
 * mock one. `VITE_TASKA_API_MODE` and `VITE_TASKA_API_BASE_URL` are the
 * product's variables with the product's defaults — one gateway, two apps.
 */
export function createAdminApi(
  mode: string = import.meta.env.VITE_TASKA_API_MODE || "rest",
  baseUrl: string = import.meta.env.VITE_TASKA_API_BASE_URL || "/api/v1",
): TaskaApi {
  if (mode === "mock") return new MockTaskaApi(undefined, { sessionKey: ADMIN_MOCK_SESSION_KEY });
  return new RestTaskaApi(baseUrl, { tenancy: false, tokenKeys: ADMIN_TOKEN_KEYS });
}
