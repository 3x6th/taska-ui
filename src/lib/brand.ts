/**
 * What the product is called and the address it prints for itself (TAS-611):
 * `VITE_PRODUCT_NAME` and `VITE_PRODUCT_HOST`, Ladzu at ladzu.app when unset
 * or empty. The landing says both from here; the product and Taska Admin still
 * write "Taska" themselves.
 *
 * In the browser nothing is handed over and each variable is read by name, so
 * that a public bundle gets these two and not the whole environment
 * (src/admin/importBoundary.test.ts). A Vite config has no `import.meta.env`
 * and hands over what `loadEnv` read.
 *
 * The host is copy, not an address to call or link to: the site's own is
 * `VITE_SITE_URL`.
 */
export interface Brand {
  name: string;
  host: string;
}

export function brand(
  env: { VITE_PRODUCT_NAME?: string; VITE_PRODUCT_HOST?: string } = {
    VITE_PRODUCT_NAME: import.meta.env.VITE_PRODUCT_NAME,
    VITE_PRODUCT_HOST: import.meta.env.VITE_PRODUCT_HOST,
  },
): Brand {
  return { name: env.VITE_PRODUCT_NAME || "Ladzu", host: env.VITE_PRODUCT_HOST || "ladzu.app" };
}
