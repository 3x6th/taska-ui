/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * The product's base path, as Pages serves it (`/` by default). Read in the
   * browser only by Taska Admin's entry, for its links into the product
   * (TAS-526, src/admin/basePaths.ts); the builds read it at config time.
   */
  readonly VITE_BASE_PATH?: string;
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
