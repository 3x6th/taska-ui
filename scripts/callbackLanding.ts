import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Plugin } from "vite";

/**
 * Where an address at the root of the UI's origin lands on GitHub Pages.
 *
 * - **The provider sign-in's return** (TAS-426, DESIGN.md §4.31): the backend
 *   sends the browser back to `/auth/callback?code=…` at the root of the UI's
 *   origin, whatever the build's base.
 * - **An app's connection choosing a company** (TAS-544, DESIGN.md §4.51; the
 *   companies build only): oauth-server's consent page sends the reader to
 *   `{base}connect?state=…` — TAS-543's proposal, not built there yet.
 *
 * Pages serves files, not routes: without a file there the arrival is Pages'
 * 404. `<path>/index.html` is that file — Pages answers `/auth/callback?code=…`
 * with a 301 to `/auth/callback/?code=…`, query kept (measured on another Pages
 * site, 2026-10-27), then 200 with this copy — and src/main.tsx takes the query
 * out of the address before the router mounts. No `404.html`: an unknown
 * address stays a 404.
 *
 * A copy of the **built** `index.html`, byte for byte, made after the bundle is
 * written — never of the source page, whose script tag points at `src/` — and
 * read back to prove it. It works only with `VITE_BASE_PATH=/`: the built page
 * loads its assets from `${base}assets/…`, which from a directory below the
 * root must be absolute at the root.
 *
 * Since TAS-503 the companies build (`VITE_TASKA_TENANTS=true`) gets a second
 * copy, `join/index.html`, the same way and for the same reason: a company
 * invitation's email links to `/join?token=…` (ask A127), and src/main.tsx
 * takes the token out before the router mounts (src/lib/companyInviteLink.ts).
 * TAS-544 adds a third, `connect/index.html`, also the companies build only.
 * TAS-592 adds a fourth, `reset-password/index.html`, the companies build
 * only: auth-service emails the password-recovery link as
 * `https://taska.ozero.dev/reset-password?token=…` (develop `38459ba2`,
 * `RecoveryConfiguration` — never a `#/` address, which `RecoverySecrets`
 * forbids), and src/main.tsx takes the token out before the router mounts
 * (src/lib/recoveryLink.ts), at `/reset-password/` too. Today's build writes
 * none of the three.
 */
export const CALLBACK_LANDING_PATH = "auth/callback/index.html";

/** The company invitation's landing (TAS-503) — the companies build only. */
export const JOIN_LANDING_PATH = "join/index.html";

/** `/connect` (TAS-544): written only by the companies build (`VITE_TASKA_TENANTS=true`). */
export const CONNECT_LANDING_PATH = "connect/index.html";

/** The password-recovery link's landing (TAS-592) — the companies build only. */
export const RESET_PASSWORD_LANDING_PATH = "reset-password/index.html";

/** Copies `<outDir>/index.html` to `<outDir>/<path>` and throws unless the two are byte-equal. */
export function writeLanding(outDir: string, path: string): string {
  const source = join(outDir, "index.html");
  const target = join(outDir, path);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  if (!readFileSync(source).equals(readFileSync(target))) {
    throw new Error(`${path} is not byte-equal to the built index.html`);
  }
  return target;
}

/** The provider sign-in's landing. */
export function writeCallbackLanding(outDir: string): string {
  return writeLanding(outDir, CALLBACK_LANDING_PATH);
}

/** The same for `/join` (TAS-503). */
export function writeJoinLanding(outDir: string): string {
  return writeLanding(outDir, JOIN_LANDING_PATH);
}

/**
 * The landings a build writes: the callback always; `/join` (TAS-503),
 * `/connect` (TAS-544) and `/reset-password` (TAS-592) only in the companies
 * build.
 */
export function landingPaths(options: { companies: boolean }): string[] {
  return options.companies
    ? [CALLBACK_LANDING_PATH, JOIN_LANDING_PATH, CONNECT_LANDING_PATH, RESET_PASSWORD_LANDING_PATH]
    : [CALLBACK_LANDING_PATH];
}

/**
 * The build step: after every file is written, the landing copies. Build only
 * — the dev server serves the page itself. `companies` is the build flag
 * (`VITE_TASKA_TENANTS === "true"`): without it there is no `/join`,
 * `/connect` or `/reset-password` at all, not even a file (api-contract-guard B6).
 */
export function callbackLanding(options: { companies: boolean } = { companies: false }): Plugin {
  let outDir = "dist";
  return {
    name: "taska-oauth-callback-landing",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      for (const path of landingPaths(options)) writeLanding(outDir, path);
    },
  };
}
