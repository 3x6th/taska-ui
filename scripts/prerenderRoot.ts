import react from "@vitejs/plugin-react";
import { createServer, type Plugin } from "vite";

/**
 * Writes a page's own markup into its empty `#root` at build time (TAS-611), so
 * the page is whole before its script runs and without it. `entry` is a
 * module under the repository's `src` whose `render()` returns the markup of
 * the same React tree the browser hydrates.
 *
 * The tree is loaded by a Vite server that listens on nothing and watches
 * nothing, reading the same mode and `.env` files as the build around it: both
 * renders see one `import.meta.env`, which is what hydration compares.
 */
export function prerenderRoot({ repoRoot, entry }: { repoRoot: string; entry: string }): Plugin {
  let mode = "production";
  return {
    name: "taska-prerender-root",
    apply: "build",
    configResolved(config) {
      mode = config.mode;
    },
    transformIndexHtml: {
      order: "post",
      async handler(html) {
        const empty = '<div id="root"></div>';
        if (!html.includes(empty)) throw new Error("The page has no empty #root to prerender into.");
        const server = await createServer({
          configFile: false,
          root: repoRoot,
          envDir: repoRoot,
          mode,
          appType: "custom",
          cacheDir: `${repoRoot}node_modules/.vite-prerender`,
          logLevel: "warn",
          optimizeDeps: { noDiscovery: true, include: [] },
          plugins: [react()],
          server: { middlewareMode: true, hmr: false, ws: false, watch: null },
        });
        try {
          const { render } = (await server.ssrLoadModule(entry)) as { render: () => string };
          const markup = render();
          // A function, so a `$&` in the copy is text and not a pattern.
          return html.replace(empty, () => `<div id="root">${markup}</div>`);
        } finally {
          await server.close();
        }
      },
    },
  };
}
