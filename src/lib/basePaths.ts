/**
 * Where the three apps live (TAS-526, TAS-611), from one place: Taska Admin's
 * build (`vite.admin.config.ts`) takes its base from here, its entry
 * (`src/admin/main.tsx`) the product's address its links lead to, and the
 * product (`src/lib/taskaAdmin.ts`) the console's address its old `/admin`
 * forwards to; the landing's build (`vite.welcome.config.ts`) its own base and
 * public address, and the landing the product's routes it links. Nothing in
 * this module touches the environment itself; every caller hands it its own.
 *
 * On Pages the one `dist` is uploaded with Taska Admin's build in
 * `dist/admin/`, so the console sits under the product's base whatever that is
 * — `/admin/` beside a product at `/`, `/taska-ui/admin/` beside one at
 * `/taska-ui/`. The landing is the same, in `dist/welcome/`.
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

/** What `taskaAdminUrl` reads: the two bases, and where the console is served when it is not the page's own origin. */
export interface TaskaAdminAddressEnv {
  VITE_BASE_PATH?: string;
  VITE_ADMIN_BASE_PATH?: string;
  VITE_TASKA_ADMIN_ORIGIN?: string;
}

/**
 * `VITE_TASKA_ADMIN_ORIGIN` as an origin — `http:` or `https:`, scheme, host
 * and port with nothing after them but an optional `/` — or `null` for unset,
 * empty, or anything else. Never a base: the path is always `adminBase`'s, so
 * the console's dev server, which reads the same environment, takes no part of
 * this as its own base.
 */
export function adminOrigin(value: string | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.origin === (value.endsWith("/") ? value.slice(0, -1) : value) ? url.origin : null;
}

/**
 * Taska Admin's address for one of its routes — `/`, `/users`,
 * `/data/auth/users?filter=x` — after the hash it routes by, under its base
 * (`adminBase`). On `VITE_TASKA_ADMIN_ORIGIN` when that is set: in dev and e2e
 * the console's dev server is on a port of its own. Otherwise without an
 * origin, so the page's own — Pages, where `dist/admin/` sits beside the
 * product and needs no variable at all.
 */
export function taskaAdminUrl(route: string, env: TaskaAdminAddressEnv): string {
  const path = route.startsWith("/") ? route : `/${route}`;
  return `${adminOrigin(env.VITE_TASKA_ADMIN_ORIGIN) ?? ""}${adminBase(env)}#${path}`;
}

/**
 * The landing's base (TAS-611): `VITE_WELCOME_BASE_PATH` when it is set, for a
 * host that serves it somewhere else; otherwise `welcome/` under the product's
 * base, where `dist/welcome/` lands.
 */
export function welcomeBase(env: { VITE_BASE_PATH?: string; VITE_WELCOME_BASE_PATH?: string }): string {
  return withTrailingSlash(env.VITE_WELCOME_BASE_PATH || `${productBase(env.VITE_BASE_PATH)}welcome/`);
}

/**
 * The landing's public address, for its canonical link and `og:url`: its base
 * on the site the product's `siteUrl` names. `siteUrl` already ends in the
 * product's base (`https://owner.github.io/taska-ui/`), so a landing under that
 * base is appended to it and one set elsewhere replaces the whole path. A
 * `siteUrl` that is only a path — a local build — gives a path back.
 */
export function welcomePublicUrl(
  siteUrl: string,
  env: { VITE_BASE_PATH?: string; VITE_WELCOME_BASE_PATH?: string },
): string {
  const base = welcomeBase(env);
  const product = productBase(env.VITE_BASE_PATH);
  if (!/^https?:\/\//.test(siteUrl)) return base;
  if (!env.VITE_WELCOME_BASE_PATH && base.startsWith(product)) {
    return `${withTrailingSlash(siteUrl)}${base.slice(product.length)}`;
  }
  return new URL(base, siteUrl).href;
}

/**
 * One of the product's routes — `/login` — as a link from outside the product:
 * under its base, after a `#` in the build that routes by hash (Pages,
 * `VITE_ROUTER_MODE`) and as a plain path otherwise. The same two schemes as
 * `absoluteAppUrl` (appLinks.ts), without an origin: the landing is served
 * beside the product.
 */
export function productRouteUrl(route: string, env: { VITE_BASE_PATH?: string; VITE_ROUTER_MODE?: string }): string {
  const base = productBase(env.VITE_BASE_PATH);
  const path = route.startsWith("/") ? route : `/${route}`;
  return env.VITE_ROUTER_MODE === "hash" ? `${base}#${path}` : `${base.slice(0, -1)}${path}`;
}
