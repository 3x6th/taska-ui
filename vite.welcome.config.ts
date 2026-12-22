import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { pageBrand } from "./scripts/pageBrand";
import { prerenderRoot } from "./scripts/prerenderRoot";
import { pageIcons, shareImage } from "./scripts/publicFiles";
import { productBase, welcomeBase, welcomePublicUrl } from "./src/lib/basePaths";
import { brand } from "./src/lib/brand";
import { sitePublicUrl, worktreeWatchIgnore } from "./vite.config";

/*
 * The landing's build (TAS-611, DESIGN.md §5.11): the third app of this
 * repository, `welcome/index.html` → `src/welcome/main.tsx` → `dist/welcome/`,
 * built after the product's `dist/` and Taska Admin's `dist/admin/` and emptying
 * neither. On Pages the one `dist` is uploaded, so the page is served at
 * `/welcome/` beside the product.
 *
 * It never talks to the gateway — no API mode, no `/api` proxy — and its
 * markup is written into the page at build time (scripts/prerenderRoot.ts).
 */

const repoRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig(({ mode }) => {
  // The repository's `.env` files and variables, as the other two builds read them.
  const env = loadEnv(mode, repoRoot, "");
  const pageUrl = welcomePublicUrl(sitePublicUrl(env, productBase(env.VITE_BASE_PATH)), env);

  return {
    root: `${repoRoot}welcome`,
    base: welcomeBase(env),
    envDir: repoRoot,
    publicDir: `${repoRoot}public`,
    cacheDir: `${repoRoot}node_modules/.vite-welcome`,
    // `welcome/index.html` loads `/src/welcome/main.tsx`: the repository's `src`, as in vite.admin.config.ts.
    resolve: { alias: [{ find: /^\/src\//, replacement: `${repoRoot}src/` }] },
    plugins: [
      react(),
      pageIcons(`${repoRoot}public/`),
      shareImage(brand(env), { defaultImage: `${repoRoot}welcome/og-image.png` }),
      pageBrand(brand(env)),
      {
        name: "taska-welcome-public-url",
        transformIndexHtml: (html) => html.replaceAll("%TASKA_WELCOME_URL%", pageUrl),
      },
      prerenderRoot({ repoRoot, entry: "/src/welcome/prerender.tsx" }),
    ],
    build: {
      outDir: `${repoRoot}dist/welcome`,
      // Outside this build's root, and only `dist/welcome/`.
      emptyOutDir: true,
      copyPublicDir: false,
    },
    server: {
      port: 5175,
      watch: { ignored: [worktreeWatchIgnore] },
    },
  };
});
