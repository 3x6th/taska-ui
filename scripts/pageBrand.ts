import type { Plugin } from "vite";
import type { Brand } from "../src/lib/brand";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/**
 * Writes the product's name (src/lib/brand.ts) over `%TASKA_PRODUCT_NAME%` in
 * an app's HTML, where no script of the page's can: its title and what a link
 * preview says. Shared by the product, console and landing (TAS-613).
 */
export function pageBrand({ name }: Brand): Plugin {
  // For text and for a double-quoted attribute alike.
  const written = name.replace(/[&<>"]/g, (character) => ESCAPES[character]);
  return {
    name: "taska-page-brand",
    // A function, so a `$&` in a name is text and not a pattern.
    transformIndexHtml: (html) => html.replaceAll("%TASKA_PRODUCT_NAME%", () => written),
  };
}
