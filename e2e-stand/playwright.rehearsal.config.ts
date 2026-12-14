import path from "node:path";
import { defineConfig } from "@playwright/test";

// Before anything else: on a test-level failure (a timeout, a worker crash)
// Playwright writes `error-context.md` even with trace, video and screenshot
// off, and by default it carries an ARIA snapshot of the first open page —
// typed password values included. This variable drops that snapshot; the file
// then holds the error alone. Set here, it reaches the worker too.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";

// The companies switch-over rehearsal (TAS-537): a headless run against a live
// gateway and an already-served flag-on build — never part of `npm run check`.
// The default config's `testDir` is `./e2e`, and the scenario's file name ends
// in `.rehearsal.ts`, which neither Playwright's default `testMatch` nor
// Vitest's `*.{test,spec}` picks up. See e2e-stand/README.md.
//
// Refused outright without the product's address: there is no default host,
// so a run can never land on the stand, or anywhere else, by omission.
if (!process.env.TASKA_REHEARSAL_APP_URL?.trim()) {
  throw new Error("TASKA_REHEARSAL_APP_URL is not set — the rehearsal has no default host. See e2e-stand/README.md.");
}

// The run's tag and output directory are settled once, here, in the runner,
// and reach the worker through its inherited environment — so a run without
// `TASKA_REHEARSAL_RUN_TAG` gets one timestamp tag, not one per process.
if (!process.env.TASKA_REHEARSAL_RUN_TAG?.trim()) {
  process.env.TASKA_REHEARSAL_RUN_TAG = new Date().toISOString().replace(/\D/g, "").slice(2, 12);
}
const TAG = process.env.TASKA_REHEARSAL_RUN_TAG.replace(/[^A-Za-z0-9-]/g, "");
// Not under test-results/, which every default `npm run test:e2e` or
// `npm run check` wipes; rehearsal-results/ is git-ignored.
const OUT = path.resolve(process.env.TASKA_REHEARSAL_OUT?.trim() || path.join("rehearsal-results", TAG));
process.env.TASKA_REHEARSAL_OUT = OUT;

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.rehearsal\.ts$/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  // The scenario sets its own two hours: the operator's gates wait up to ten minutes each.
  timeout: 2 * 60 * 60 * 1000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  // Playwright's own working files, beside the run's results. Resolved from
  // the working directory (`npm run` runs at the repository root), as the
  // scenario resolves OUT; a relative `outputDir` would be read from this
  // file's directory instead.
  outputDir: path.resolve(OUT, "playwright"),
  use: {
    browserName: "chromium",
    headless: true,
    viewport: { width: 1440, height: 900 },
    locale: "en-US",
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
    // Off on purpose: a trace, a video or a failure screenshot would hold the
    // run's passwords, bearers, codes and links. The scenario takes its own
    // screenshots at points where no secret is on screen. These three do not
    // cover `error-context.md`; PLAYWRIGHT_NO_COPY_PROMPT above does.
    trace: "off",
    video: "off",
    screenshot: "off",
  },
});
