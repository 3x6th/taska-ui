import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

/**
 * The icons Taska Admin's page and the landing's link, emitted into their own
 * output (TAS-526, TAS-611). Both builds serve the whole of `public/` in dev and
 * copy none of it, so `dist/admin/` and `dist/welcome/` carry these three
 * files and nothing else of the product's.
 */
const PAGE_ICONS = ["favicon.svg", "favicon-32x32.png", "apple-touch-icon.png"];

/** `publicDir` with its trailing slash. */
export function pageIcons(publicDir: string): Plugin {
  return {
    name: "taska-page-icons",
    apply: "build",
    generateBundle() {
      for (const fileName of PAGE_ICONS) {
        this.emitFile({ type: "asset", fileName, source: readFileSync(`${publicDir}${fileName}`) });
      }
    },
  };
}

/**
 * The landing's own share image (TAS-611), beside its page under the one name
 * its `og:image` gives: the product's preview in `public/` carries the product's
 * name. `npm run og:welcome` takes it again.
 */
export function shareImage(file: string): Plugin {
  return {
    name: "taska-share-image",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "og-image.png", source: readFileSync(file) });
    },
  };
}
