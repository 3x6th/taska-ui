import { productRouteUrl } from "../lib/basePaths";

/**
 * Where the landing's two actions lead, as the build's router writes it: the
 * sign-in card, and its Create account tab (DESIGN.md §4.31) for somebody who
 * has no account yet. One place, because the page the build prints and the one
 * the browser hydrates have to agree on them.
 *
 * The environment is read by name, as everywhere on this page: handed over
 * whole, `import.meta.env` is written into the public bundle with every `VITE_`
 * variable the build had (src/admin/importBoundary.test.ts holds the rule).
 */
export function addresses(): { signInUrl: string; startUrl: string } {
  const env = {
    VITE_BASE_PATH: import.meta.env.VITE_BASE_PATH,
    VITE_ROUTER_MODE: import.meta.env.VITE_ROUTER_MODE,
  };
  return { signInUrl: productRouteUrl("/login", env), startUrl: productRouteUrl("/login?tab=signup", env) };
}
