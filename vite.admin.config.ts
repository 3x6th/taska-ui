import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { adminBase } from "./src/lib/basePaths";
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

export default defineConfig(({ mode }) => {
  // The product's `.env` files and variables, read from the repository root
  // rather than from this build's root (`admin/`).
  const env = loadEnv(mode, repoRoot, "");
  assertApiMode(env.VITE_TASKA_API_MODE);
  // Under the product's base, where `dist/admin/` lands on Pages — or
  // `VITE_ADMIN_BASE_PATH` when set (src/lib/basePaths.ts).
  const base = adminBase(env);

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
    // The first two are a guard, not a switch. Nothing the console's entry
    // reaches reads either flag: its client is its own (`adminApi.ts`), and it
    // mounts the hash router itself (`main.tsx`). The defines are for a shared
    // module that may one day read one of them —
    // the companies build never applies to a platform tool, and only the hash
    // reaches every address on a static host. A `define` on
    // `import.meta.env.*` wins over the env in both dev and build; the e2e
    // server runs with the companies flag on, which is where a module that
    // started reading it would show.
    define: {
      "import.meta.env.VITE_TASKA_TENANTS": JSON.stringify("false"),
      "import.meta.env.VITE_ROUTER_MODE": JSON.stringify("hash"),
      // The one switch the console does read (TAS-510, DESIGN.md §5.8 R8):
      // where the product signs in with web sessions — its companies flag on —
      // the console does too, with a GLOBAL_ADMIN's emailed code. Derived here
      // from the product's flag, and read only by `createAdminApi`; not a
      // `VITE_` name, so no env file can set it apart from that flag.
      "import.meta.env.TASKA_ADMIN_WEB_SESSION": JSON.stringify(env.VITE_TASKA_TENANTS === "true"),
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
