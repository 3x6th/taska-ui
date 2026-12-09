import { taskaAdminUrl } from "./basePaths";

/*
 * The product's side of Taska Admin's address (TAS-526). The console left the
 * product for an app of its own; what the product keeps is the way to it — the
 * old `/admin` addresses, which forward, and the Members dialog's way to invite
 * somebody (§4.22). The address itself is computed where Taska Admin's build
 * computes its base (`src/lib/basePaths.ts`), so the two cannot disagree.
 */

/** The console's old address in the product: `/admin` and everything under it now forwards to Taska Admin. */
export const LEGACY_ADMIN_ROUTE = "/admin";

/**
 * The Taska Admin route an old product address stood for — `/admin/data/auth/users`
 * is `/data/auth/users`, `/admin` and `/admin/` are its root, `/` — or `null`
 * for a path that is not under `/admin`. The path only; the caller keeps its query.
 */
export function legacyAdminRoute(pathname: string): string | null {
  if (pathname !== LEGACY_ADMIN_ROUTE && !pathname.startsWith(`${LEGACY_ADMIN_ROUTE}/`)) return null;
  return pathname.slice(LEGACY_ADMIN_ROUTE.length) || "/";
}

/**
 * Taska Admin's address for one of its routes (`/users`, `/data/auth/users?page=2`),
 * as this build is configured: under `VITE_BASE_PATH` — or `VITE_ADMIN_BASE_PATH`
 * — on `VITE_TASKA_ADMIN_ORIGIN` when it is set, and on this page's own origin
 * otherwise. Read at call time, so a test can set them per case.
 */
export function taskaAdminHref(route: string): string {
  return taskaAdminUrl(route, {
    VITE_BASE_PATH: import.meta.env.VITE_BASE_PATH,
    VITE_ADMIN_BASE_PATH: import.meta.env.VITE_ADMIN_BASE_PATH,
    VITE_TASKA_ADMIN_ORIGIN: import.meta.env.VITE_TASKA_ADMIN_ORIGIN,
  });
}

/** The one way the forward leaves the page — wrapped so a test can observe it. */
export const taskaAdminNavigation = {
  replace(url: string): void {
    window.location.replace(url);
  },
};
