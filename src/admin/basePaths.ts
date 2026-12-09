/**
 * Where the two apps live (TAS-526), from one place: Taska Admin's build
 * (`vite.admin.config.ts`) takes its base from here, and its entry
 * (`src/admin/main.tsx`) the product's address its links lead to. Nothing in
 * this module touches the environment itself; both callers hand it their own.
 *
 * On Pages the one `dist` is uploaded with Taska Admin's build in
 * `dist/admin/`, so the console sits under the product's base whatever that is
 * — `/admin/` beside a product at `/`, `/taska-ui/admin/` beside one at
 * `/taska-ui/`.
 */

function withTrailingSlash(value: string): string {
  return value.endsWith("/") ? value : `${value}/`;
}

/** The product's base, `VITE_BASE_PATH` — `/` when unset or empty — with its trailing slash. */
export function productBase(basePath: string | undefined): string {
  return withTrailingSlash(basePath || "/");
}

/**
 * Taska Admin's base: `VITE_ADMIN_BASE_PATH` when it is set, for a host that
 * serves the console somewhere else; otherwise `admin/` under the product's
 * base, where `dist/admin/` lands.
 */
export function adminBase(env: { VITE_BASE_PATH?: string; VITE_ADMIN_BASE_PATH?: string }): string {
  return withTrailingSlash(env.VITE_ADMIN_BASE_PATH || `${productBase(env.VITE_BASE_PATH)}admin/`);
}
