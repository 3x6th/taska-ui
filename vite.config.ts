import { fileURLToPath } from "node:url";
import { loadEnv, type ProxyOptions } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { callbackLanding } from "./scripts/callbackLanding";
import { pageBrand } from "./scripts/pageBrand";
import { shareImage } from "./scripts/publicFiles";
import { brand } from "./src/lib/brand";
import { welcomeBase } from "./src/lib/basePaths";

function withTrailingSlash(value: string) {
  return value.endsWith("/") ? value : `${value}/`;
}

function getGitHubPagesUrl(repository?: string) {
  const [owner, repo] = repository?.split("/") ?? [];
  return owner && repo ? `https://${owner}.github.io/${repo}/` : "";
}

/** The product's address for link previews; the landing's is built on it (vite.welcome.config.ts, TAS-611). */
export function sitePublicUrl(env: Record<string, string>, base: string) {
  return withTrailingSlash(env.VITE_SITE_URL || getGitHubPagesUrl(process.env.GITHUB_REPOSITORY) || base);
}

// The modes src/api/client.ts can build: "" means the default, "rest". Checked
// here, at config time, so that a stale value stops dev, test and build with a
// sentence instead of quietly becoming a different mode at runtime — which is
// what a leftover `hybrid` in a .env or a repository variable would otherwise
// do since TAS-209 removed it.
const API_MODES = ["", "rest", "mock"];

export function assertApiMode(value: string | undefined) {
  if (API_MODES.includes(value ?? "")) return;
  throw new Error(
    `VITE_TASKA_API_MODE=${JSON.stringify(value)} is not a mode this build has. ` +
      `Use "rest" (the default, also when empty) or "mock". ` +
      `"hybrid" was removed in TAS-209; set it to "rest" in .env or in the repository variable.`,
  );
}

// A checkout under .claude/worktrees is another session's copy of this
// repository, not a source of this one. Watched, its first `npm ci` or edit
// reloads this dev server mid-run: five e2e specs failed that way on 2026-09-16
// while a TAS-158 worktree was being set up. Vite appends this to its own
// ignores (.git, node_modules, test-results, cacheDir).
//
// Anchored to this file's directory, because chokidar matches the full path: an
// unanchored `**/.claude/worktrees/**` also matches every file of a dev server
// that itself runs inside a worktree, which then serves stale code after every
// edit (release-reviewer, TAS-158). Shared with Taska Admin's dev server
// (vite.admin.config.ts, TAS-526).
export const worktreeWatchIgnore = `${fileURLToPath(new URL(".claude/worktrees/", import.meta.url))}**`;

// Gateway CORS only allows its own frontend origin, so local dev reaches it
// through a same-origin proxy. The target comes from VITE_TASKA_API_PROXY_TARGET
// (see .env.example); no proxy otherwise. Taska Admin's dev server mounts the
// same one (vite.admin.config.ts, TAS-526).
export function apiProxy(target: string | undefined): Record<string, ProxyOptions> | undefined {
  return target
    ? {
        "/api": {
          target,
          changeOrigin: true,
          configure: (proxy) => {
            // The gateway rejects foreign origins with 403; without the
            // Origin header the proxied request is not a CORS request.
            proxy.on("proxyReq", (proxyReq) => {
              proxyReq.removeHeader("origin");
            });
          },
        },
      }
    : undefined;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  assertApiMode(env.VITE_TASKA_API_MODE);
  const base = env.VITE_BASE_PATH ?? "/";
  const publicUrl = sitePublicUrl(env, base);
  const apiProxyTarget = env.VITE_TASKA_API_PROXY_TARGET;

  return {
    base,
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: "./src/test/setup.ts",
      // e2e/ belongs to Playwright; Vitest must not pick up its specs — it
      // throws outright on a Playwright test(). The globs need a `**/` prefix
      // because Vitest also scans .claude/worktrees, which holds scratch
      // checkouts of this same repository (see eslint.config.js globalIgnores,
      // which ignores them for the same reason).
      //
      // docs/ai/evidence and docs/ai/reviews are the same class of thing and
      // were the same bug: a review that keeps a full source copy of the tree
      // it reviewed leaves .ts files behind, .gitignore excuses them from git
      // but not from Vitest, and the suite silently runs the copies too. On
      // this checkout that was 6068 tests where the repository has 1031 — the
      // surplus being other stories' snapshots, asserting what was true when
      // they were taken.
      exclude: [
        ...configDefaults.exclude,
        "**/e2e/**",
        "**/.claude/worktrees/**",
        "**/docs/ai/evidence/**",
        "**/docs/ai/reviews/**",
      ],
    },
    plugins: [
      react(),
      {
        name: "taska-public-url",
        transformIndexHtml: (html) => html.replaceAll("%TASKA_PUBLIC_URL%", publicUrl),
      },
      // Brand the product and the landing served at `/welcome/` (TAS-613).
      pageBrand(brand(env)),
      shareImage(brand(env), { devWelcome: {
        path: `${welcomeBase(env)}og-image.png`,
        defaultImage: fileURLToPath(new URL("./welcome/og-image.png", import.meta.url)),
      } }),
      // `dist/auth/callback/index.html`, byte-equal to the built `index.html`:
      // where a provider sign-in lands on Pages (TAS-426, scripts/callbackLanding.ts).
      // The companies build adds `dist/join/index.html`, where a company
      // invitation lands (TAS-503), `dist/connect/index.html` (TAS-544, §4.51) and
      // `dist/reset-password/index.html`, where the password-recovery email lands (TAS-592).
      callbackLanding({ companies: env.VITE_TASKA_TENANTS === "true" }),
    ],
    server: {
      port: 5173,
      watch: { ignored: [worktreeWatchIgnore] },
      proxy: apiProxy(apiProxyTarget),
    },
  };
});
