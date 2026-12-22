/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * The product's base path, as Pages serves it (`/` by default). The builds
   * read it at config time; in the browser Taska Admin's entry reads it for its
   * links into the product, and the product for the console's address under
   * it, where its old `/admin` forwards (TAS-526, src/lib/basePaths.ts).
   */
  readonly VITE_BASE_PATH?: string;
  /**
   * Taska Admin's base path, for a host that serves the console somewhere
   * other than `admin/` under `VITE_BASE_PATH`; unset or empty, it is that.
   * Its build reads it at config time, the product in the browser for the
   * forward from `/admin` (TAS-526, src/lib/basePaths.ts). Pages leaves it unset.
   */
  readonly VITE_ADMIN_BASE_PATH?: string;
  /**
   * The landing's base path, for a host that serves it somewhere other than
   * `welcome/` under `VITE_BASE_PATH`; unset or empty, it is that. Read at
   * config time only (TAS-611, vite.welcome.config.ts, src/lib/basePaths.ts).
   */
  readonly VITE_WELCOME_BASE_PATH?: string;
  /**
   * What the product is called, and the address the landing prints in an
   * example link. Build-time and public. Unset or empty: `Ladzu` and
   * `ladzu.app`. Read only by `src/lib/brand.ts`; all three apps use them
   * for their own copy and previews (TAS-613).
   */
  readonly VITE_PRODUCT_NAME?: string;
  readonly VITE_PRODUCT_HOST?: string;
  /**
   * The origin Taska Admin is served on when it is not the page's own —
   * `http://localhost:5174` when `npm run dev:admin` runs alongside
   * `npm run dev`; the e2e suite sets it to that server's. Unset, it is the
   * page's own: the product's dev server serves the console's
   * `admin/index.html` at `/admin/` itself, and Pages has the console beside
   * the product. An origin only, nothing after it; anything else counts as
   * unset, and the path is always `VITE_ADMIN_BASE_PATH`'s, so the console's
   * dev server — which reads the same environment — never takes it for a base.
   * Read only by the product, for the forward from `/admin` and the Members
   * dialog's way to Users (TAS-526, src/lib/taskaAdmin.ts).
   */
  readonly VITE_TASKA_ADMIN_ORIGIN?: string;
  /**
   * The Taska MCP server's address, for the connect snippets in Settings →
   * Access tokens (TAS-412). Build-time and public — it is printed on the page.
   * Unset or empty: the page says the MCP server is not available yet.
   */
  readonly VITE_TASKA_MCP_URL?: string;
  /**
   * `"true"` builds companies and per-tab company sessions on the B2B
   * blueprint (TAS-500); anything else is today's build. Read only by
   * `src/lib/tenancy.ts`.
   */
  readonly VITE_TASKA_TENANTS?: string;
  /**
   * Taska Admin's build only (TAS-510, DESIGN.md §5.8 R8): `true` when the
   * product's companies flag is on, so the console signs in with a web session
   * and a GLOBAL_ADMIN's emailed code. A `define` of `vite.admin.config.ts`,
   * derived from `VITE_TASKA_TENANTS` — never an env variable of its own — and
   * read only by `createAdminApi`; absent anywhere else, which is classic.
   */
  readonly TASKA_ADMIN_WEB_SESSION?: boolean;
  /**
   * The authorization server's origin (oauth-server), for the companies
   * build's «Choose a company» step for an app (TAS-544, DESIGN.md §4.51):
   * where Continue and Cancel send the reader back to. Build-time and public.
   * An `https:` origin with nothing after it (`http:` only for localhost);
   * anything else counts as unset. Set it only for a build whose stand's
   * consent page already hands the reader to `/connect` (TAS-543) — unset, the
   * step and Settings → Connected apps say this version can't connect apps to
   * a company yet. Read only by `src/lib/connectRequest.ts`.
   */
  readonly VITE_TASKA_OAUTH_ORIGIN?: string;
}
