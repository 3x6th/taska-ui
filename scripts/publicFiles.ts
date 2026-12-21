import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { brand, type Brand } from "../src/lib/brand";
import { sharePreviewPng } from "./sharePreview";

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
 * The current build's name/host, in dev and production alike. The landing
 * keeps its authored screenshot only for the exact default brand (DESIGN §5.11).
 * No browser, network or system font is needed at build time.
 */
export function shareImage(product: Brand, { defaultImage, devWelcome }: {
  defaultImage?: string;
  devWelcome?: { path: string; defaultImage: string };
} = {}): Plugin {
  let image: Buffer | undefined;
  let welcomeImage: Buffer | undefined;
  let imagePath = "/og-image.png";
  const defaults = brand({});
  const isDefault = product.name === defaults.name && product.host === defaults.host;
  const png = () => image ??= defaultImage && isDefault
    ? readFileSync(defaultImage) : sharePreviewPng(product);
  return {
    name: "taska-share-image",
    configResolved(config) {
      imagePath = `${config.base}og-image.png`;
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = new URL(request.url ?? "/", "http://preview.invalid").pathname;
        if (path !== imagePath && path !== devWelcome?.path) return next();
        response.setHeader("Content-Type", "image/png");
        // The general dev server also serves /welcome/, including its physical screenshot.
        // Intercept it for custom builds, while the default still shows the authored image.
        response.end(path === devWelcome?.path && isDefault
          ? welcomeImage ??= readFileSync(devWelcome.defaultImage) : png());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "og-image.png", source: png() });
    },
  };
}
