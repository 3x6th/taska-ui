import { defineConfig } from "@playwright/test";

// A dedicated port so the suite can never attach to a developer's own dev
// server, which usually runs in rest mode against the live gateway. The
// e2e server is always mock-backed and always freshly started.
//
// `TASKA_E2E_PORT` moves it, for a second worktree running the gate while
// another checkout runs its own: with `strictPort` and no server reuse, two
// suites on one port do not share a server, the second one simply fails to
// start. Moving the port keeps both properties. The suite takes **four** ports,
// `TASKA_E2E_PORT` and the three above it (the hash-routed server, the B2B
// server and Taska Admin's server below), so a second run has to sit at least
// four away from the first — 5187 beside the default 5183.
const PORT = Number(process.env.TASKA_E2E_PORT) || 5183;
// A second server one port up, built the way the Pages build routes: by the
// hash. It exists for the specs that are *about* that — the invitation link
// (TAS-208), whose `?token=` the hash router never sees, and the provider
// sign-in's return (TAS-426) — and they address it by absolute URL; every other
// spec stays on the first. At base `/` since TAS-426, production's shape: the
// site is served from the root of taska.ozero.dev, and the backend sends the
// return to the origin-root `/auth/callback` whatever the base, which a server
// under `/taska-ui/` could not host.
const HASH_PORT = PORT + 1;
const HASH_BASE = "/";
// A third server two ports up, the B2B build (TAS-500): `VITE_TASKA_TENANTS`
// on, so sign-in leads to the company step and every route lives under
// `/c/{companyId}`. Only the company specs (`e2e/companies*.spec.ts`) address it,
// by absolute URL like the hash server; every other spec stays on the first
// server and keeps proving the flag-off build the stand runs.
const B2B_PORT = PORT + 2;
// A fourth server three ports up, Taska Admin (TAS-526): its own dev server
// (`vite.admin.config.ts`) at its own base, `/admin/` under the first server's
// `/`, routed by the hash. Only the console's specs address it
// (`e2e/adminApp.ts`). It gets the first server's environment and the
// companies flag on top, so since TAS-510 the console runs on a web session
// (DESIGN.md §5.8 R8): its build derives `TASKA_ADMIN_WEB_SESSION` from the
// flag for `createAdminApi` alone, and Mark signs in with his password and the
// code the mock mails him. Shared modules still read neither the flag nor the
// router mode — the build pins both — and the flag on here is where one that
// started reading it would show.
const ADMIN_PORT = PORT + 3;
// Where the product's servers find it (TAS-526): the console's old `/admin`
// forwards there, and the Members dialog links there. An origin, not a base —
// a variable of its own rather than `VITE_ADMIN_BASE_PATH`, because Taska
// Admin's server inherits the first server's environment and takes
// `adminBase()` for its Vite `base`; a full URL there would move the console
// itself. The path is `adminBase()`'s on both sides, so the two agree.
const ADMIN_ORIGIN = `http://localhost:${ADMIN_PORT}`;

// Every variable the suite depends on is pinned rather than inherited from the
// developer's .env, so the run is hermetic by construction: Playwright passes
// these over process.env, and Vite's loadEnv applies process.env last, above
// every .env file. Empty proxy target means the dev server mounts no /api proxy
// at all — without it the e2e server still forwards to the live gateway, one
// stray request away from the team's real backend.
const HERMETIC_ENV = {
  VITE_TASKA_API_MODE: "mock",
  VITE_TASKA_API_PROXY_TARGET: "",
  VITE_BASE_PATH: "/",
  VITE_ROUTER_MODE: "browser",
  // Any address will do: the suite never calls it, it only checks that
  // Settings → Access tokens puts it into the snippets (TAS-412).
  VITE_TASKA_MCP_URL: "http://localhost:8087/mcp",
  VITE_TASKA_ADMIN_ORIGIN: ADMIN_ORIGIN,
  // The landing's defaults (TAS-611, src/lib/brand.ts): the suite reads the name off the page.
  VITE_PRODUCT_NAME: "",
  VITE_PRODUCT_HOST: "",
};

// CI runs this suite as shards, each on a runner of its own, so a shard takes
// one worker per vCPU ("100%") rather than Playwright's default half. Each
// shard writes a blob, not an HTML report: a per-shard HTML report is a partial
// one nobody downloads, and the merge job turns the blobs into the one report.
// `list` stays so a shard's own log still reads. Locally neither changes.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? "100%" : undefined,
  reporter: process.env.CI ? [["list"], ["blob"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  // The AGENTS.md verification matrix: desktop 16:9, laptop 16:10, phone
  // portrait. All three run in Chromium; engine coverage is not the goal here.
  projects: [
    { name: "desktop", use: { viewport: { width: 1920, height: 1080 } } },
    { name: "laptop", use: { viewport: { width: 1440, height: 900 } } },
    {
      name: "mobile",
      use: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: [
    {
      command: `npm run dev -- --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      env: HERMETIC_ENV,
    },
    {
      command: `npm run dev -- --port ${HASH_PORT} --strictPort`,
      url: `http://localhost:${HASH_PORT}${HASH_BASE}`,
      reuseExistingServer: false,
      env: {
        ...HERMETIC_ENV,
        VITE_TASKA_API_MODE: "mock",
        VITE_TASKA_API_PROXY_TARGET: "",
        VITE_BASE_PATH: HASH_BASE,
        VITE_ROUTER_MODE: "hash",
        VITE_TASKA_MCP_URL: "http://localhost:8087/mcp",
        VITE_TASKA_ADMIN_ORIGIN: ADMIN_ORIGIN,
      },
    },
    {
      command: `npm run dev -- --port ${B2B_PORT} --strictPort`,
      url: `http://localhost:${B2B_PORT}`,
      reuseExistingServer: false,
      env: {
        ...HERMETIC_ENV,
        VITE_TASKA_API_MODE: "mock",
        VITE_TASKA_API_PROXY_TARGET: "",
        VITE_BASE_PATH: "/",
        VITE_ROUTER_MODE: "browser",
        VITE_TASKA_MCP_URL: "http://localhost:8087/mcp",
        VITE_TASKA_ADMIN_ORIGIN: ADMIN_ORIGIN,
        VITE_TASKA_TENANTS: "true",
        // TAS-544: the authorization server's origin, a stub nobody serves —
        // `e2e/companies-connect.spec.ts` intercepts every navigation to it.
        VITE_TASKA_OAUTH_ORIGIN: "http://localhost:8099",
      },
    },
    {
      command: `npm run dev:admin -- --port ${ADMIN_PORT} --strictPort`,
      url: `${ADMIN_ORIGIN}/admin/`,
      reuseExistingServer: false,
      // `VITE_TASKA_ADMIN_ORIGIN` comes along with the rest and is read by
      // nothing on this side: the console's base is `adminBase()`'s.
      env: { ...HERMETIC_ENV, VITE_TASKA_TENANTS: "true" },
    },
  ],
});
