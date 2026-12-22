import type { Plugin } from "vite";
import { brand, type Brand } from "../src/lib/brand";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/**
 * Whether the landing ships its authored screenshot, which shows the default
 * name and host, rather than the generated card (`shareImage`, publicFiles.ts).
 */
export function isDefaultBrand(product: Brand): boolean {
  const defaults = brand({});
  return product.name === defaults.name && product.host === defaults.host;
}

/**
 * Writes the product's name (src/lib/brand.ts) over `%TASKA_PRODUCT_NAME%` in
 * an app's HTML, where no script of the page's can: its title and what a link
 * preview says. Shared by the product, console and landing (TAS-613).
 * `%TASKA_WELCOME_IMAGE_ALT%` is filled here too, because the product's dev
 * server serves the landing's page as well.
 */
export function pageBrand(product: Brand): Plugin {
  // For text and for a double-quoted attribute alike.
  const written = product.name.replace(/[&<>"]/g, (character) => ESCAPES[character]);
  const imageAlt = isDefaultBrand(product)
    ? `${written}: the headline “Track work with less noise” over a board of issues`
    : `${written}: issue tracker preview`;
  return {
    name: "taska-page-brand",
    // A function, so a `$&` in a name is text and not a pattern.
    transformIndexHtml: (html) =>
      html.replaceAll("%TASKA_PRODUCT_NAME%", () => written).replaceAll("%TASKA_WELCOME_IMAGE_ALT%", () => imageAlt),
  };
}
