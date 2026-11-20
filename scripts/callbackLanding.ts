import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Plugin } from "vite";

/**
 * Where the provider sign-in lands on GitHub Pages (TAS-426, DESIGN.md §4.31).
 *
 * The backend sends the browser back to `/auth/callback?code=…` at the root of
 * the UI's origin, whatever the build's base. Pages serves files, not routes:
 * without a file there the return is Pages' 404. `auth/callback/index.html`
 * is that file — Pages answers `/auth/callback?code=…` with a 301 to
 * `/auth/callback/?code=…`, query kept (measured on another Pages site,
 * 2026-10-27), then 200 with this copy — and src/main.tsx takes the code out
 * of the address before the router mounts. No `404.html`: an unknown address
 * stays a 404.
 *
 * A copy of the **built** `index.html`, byte for byte, made after the bundle is
 * written — never of the source page, whose script tag points at `src/` — and
 * read back to prove it. It works only with `VITE_BASE_PATH=/`: the built page
 * loads its assets from `${base}assets/…`, which from `/auth/callback/` must be
 * absolute at the root.
 *
 * Since TAS-503 the companies build (`VITE_TASKA_TENANTS=true`) gets a second
 * copy, `join/index.html`, the same way and for the same reason: a company
 * invitation's email links to `/join?token=…` (ask A127), and src/main.tsx
 * takes the token out before the router mounts (src/lib/companyInviteLink.ts).
 * Today's build writes no such file.
 */
export const CALLBACK_LANDING_PATH = "auth/callback/index.html";

/** The company invitation's landing (TAS-503) — the companies build only. */
export const JOIN_LANDING_PATH = "join/index.html";

/** Copies `<outDir>/index.html` to `path` under it and throws unless the two are byte-equal. */
function writeLandingCopy(outDir: string, path: string): string {
  const source = join(outDir, "index.html");
  const target = join(outDir, path);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  if (!readFileSync(source).equals(readFileSync(target))) {
    throw new Error(`${path} is not byte-equal to the built index.html`);
  }
  return target;
}

/** Copies `<outDir>/index.html` to the landing path and throws unless the two are byte-equal. */
export function writeCallbackLanding(outDir: string): string {
  return writeLandingCopy(outDir, CALLBACK_LANDING_PATH);
}

/** The same for `/join` (TAS-503). */
export function writeJoinLanding(outDir: string): string {
  return writeLandingCopy(outDir, JOIN_LANDING_PATH);
}

/**
 * The build step: after every file is written, the landing copies — the
 * callback's always, `/join`'s only when `join` (the companies build). Build
 * only — the dev server serves the page itself.
 */
export function callbackLanding(options: { join?: boolean } = {}): Plugin {
  let outDir = "dist";
  return {
    name: "taska-oauth-callback-landing",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      writeCallbackLanding(outDir);
      if (options.join) writeJoinLanding(outDir);
    },
  };
}
