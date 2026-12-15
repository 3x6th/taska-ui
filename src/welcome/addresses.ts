import { productRouteUrl } from "../lib/basePaths";

/**
 * Where the landing's two actions lead, as the build's router writes it: the
 * sign-in card, and its Create account tab (DESIGN.md §4.31) for somebody who
 * has no account yet. One place, because the page the build prints and the one
 * the browser hydrates have to agree on them.
 */
export const addresses = (env: ImportMetaEnv) => ({
  signInUrl: productRouteUrl("/login", env),
  startUrl: productRouteUrl("/login?tab=signup", env),
});
