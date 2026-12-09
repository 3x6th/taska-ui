import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { apiProxy, assertApiMode, worktreeWatchIgnore } from "./vite.config";

/*
 * Taska Admin's build (TAS-526): the same repository and the same `src`, a
 * second entry (`admin/index.html` → `src/admin/main.tsx`), and an output of
 * its own — `dist/admin/`, built after the product's `dist/` and never
 * emptying or overwriting it. On Pages the one `dist` is uploaded, so the
 * console is served at `/admin/` beside the product.
 *
 * Shared with the product's config by import, not by copy: the API-mode check,
 * the `/api` dev proxy and the worktree watch-ignore (vite.config.ts). Not
 * shared: the provider-callback landings and the og transform, which are the
 * product's pages.
 */

const repoRoot = fileURLToPath(new URL(".", import.meta.url));

/** The icons `admin/index.html` links, and nothing else of `public/`. */
const ADMIN_PUBLIC_FILES = ["favicon.svg", "favicon-32x32.png", "apple-touch-icon.png"];

function adminPublicFiles(): Plugin {
  return {
    name: "taska-admin-public-files",
    apply: "build",
    generateBundle() {
      for (const fileName of ADMIN_PUBLIC_FILES) {
        this.emitFile({ type: "asset", fileName, source: readFileSync(`${repoRoot}public/${fileName}`) });
      }
    },
  };
}

function withTrailingSlash(value: string) {
  return value.endsWith("/") ? value : `${value}/`;
}

export default defineConfig(({ mode }) => {
  // The product's `.env` files and variables, read from the repository root
  // rather than from this build's root (`admin/`).
  const env = loadEnv(mode, repoRoot, "");
  assertApiMode(env.VITE_TASKA_API_MODE);
  const base = withTrailingSlash(env.VITE_ADMIN_BASE_PATH || "/admin/");

  return {
    root: `${repoRoot}admin`,
    base,
    envDir: repoRoot,
    // Served in dev, so the icons answer at `{base}favicon.svg`; the build
    // copies only the three it links (`adminPublicFiles`).
    publicDir: `${repoRoot}public`,
    // Its own optimizer cache, so this dev server and the product's — four of
    // them under the e2e suite — never re-optimise each other's dependencies.
    cacheDir: `${repoRoot}node_modules/.vite-admin`,
    // `admin/index.html` loads `/src/admin/main.tsx`: the repository's `src`,
    // in dev (where a relative `../src` would be joined to the base and leave
    // it) and in the build alike.
    resolve: { alias: [{ find: /^\/src\//, replacement: `${repoRoot}src/` }] },
    // Pinned whatever the environment says. The console is a platform tool,
    // not a company's, so the companies build never applies to it; and a
    // static host serves one `index.html` per directory, so only the hash
    // reaches every console address. A `define` on `import.meta.env.*` wins
    // over the env in both dev and build.
    define: {
      "import.meta.env.VITE_TASKA_TENANTS": JSON.stringify("false"),
      "import.meta.env.VITE_ROUTER_MODE": JSON.stringify("hash"),
    },
    plugins: [react(), adminPublicFiles()],
    build: {
      outDir: `${repoRoot}dist/admin`,
      // Outside this build's root, so Vite would only warn: stated, and only
      // `dist/admin/` — the product's `dist/` is built first and stays.
      emptyOutDir: true,
      copyPublicDir: false,
    },
    server: {
      port: 5174,
      watch: { ignored: [worktreeWatchIgnore] },
      proxy: apiProxy(env.VITE_TASKA_API_PROXY_TARGET),
    },
  };
});
