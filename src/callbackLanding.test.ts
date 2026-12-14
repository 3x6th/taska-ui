import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  CALLBACK_LANDING_PATH,
  CONNECT_LANDING_PATH,
  JOIN_LANDING_PATH,
  RESET_PASSWORD_LANDING_PATH,
  callbackLanding,
  landingPaths,
  writeCallbackLanding,
  writeJoinLanding,
  writeLanding,
} from "../scripts/callbackLanding";

/**
 * The provider sign-in's landing on Pages (TAS-426): `auth/callback/index.html`
 * is the built `index.html`, byte for byte. The build step asserts it after
 * writing; this pins the step on a directory of its own, with bytes a text
 * round trip would not keep.
 */
describe("the callback landing build step", () => {
  let outDir = "";

  afterEach(() => {
    if (outDir) rmSync(outDir, { recursive: true, force: true });
  });

  it("copies the built index.html to auth/callback/index.html, byte-equal", () => {
    outDir = mkdtempSync(join(tmpdir(), "taska-landing-"));
    const built = Buffer.concat([
      Buffer.from('<!doctype html><script type="module" src="/assets/index-abc.js"></script>\r\n'),
      Buffer.from([0xef, 0xbb, 0xbf, 0xe2, 0x80, 0x94, 0x0a]),
    ]);
    writeFileSync(join(outDir, "index.html"), built);

    const target = writeCallbackLanding(outDir);

    expect(target).toBe(join(outDir, CALLBACK_LANDING_PATH));
    expect(readFileSync(target).equals(built)).toBe(true);
    // A landing file, not a catch-all: an unknown address stays Pages' 404.
    expect(existsSync(join(outDir, "404.html"))).toBe(false);
  });

  it("stops the build when there is no built page to copy", () => {
    outDir = mkdtempSync(join(tmpdir(), "taska-landing-"));
    expect(() => writeCallbackLanding(outDir)).toThrow();
  });

  it("writes /connect's landing, byte-equal, and only the companies build asks for it (TAS-544)", () => {
    outDir = mkdtempSync(join(tmpdir(), "taska-landing-"));
    const built = Buffer.from('<!doctype html><script type="module" src="/assets/index-def.js"></script>\n');
    writeFileSync(join(outDir, "index.html"), built);

    expect(landingPaths({ companies: false })).toEqual([CALLBACK_LANDING_PATH]);
    expect(landingPaths({ companies: true })).toEqual([
      CALLBACK_LANDING_PATH,
      JOIN_LANDING_PATH,
      CONNECT_LANDING_PATH,
      RESET_PASSWORD_LANDING_PATH,
    ]);
    for (const path of landingPaths({ companies: true })) writeLanding(outDir, path);

    expect(readFileSync(join(outDir, "connect/index.html")).equals(built)).toBe(true);
    expect(readFileSync(join(outDir, CALLBACK_LANDING_PATH)).equals(built)).toBe(true);
  });

  // TAS-503: the company invitation's landing, written only by the companies build.
  it("writes join/index.html byte-equal in the companies build, and not in today's", () => {
    outDir = mkdtempSync(join(tmpdir(), "taska-landing-"));
    const built = Buffer.from('<!doctype html><script type="module" src="/assets/index-abc.js"></script>\n');
    writeFileSync(join(outDir, "index.html"), built);
    const run = (plugin: ReturnType<typeof callbackLanding>) => {
      (plugin.configResolved as (config: unknown) => void)({ root: outDir, build: { outDir } });
      (plugin.writeBundle as () => void)();
    };
    run(callbackLanding());
    expect(existsSync(join(outDir, CALLBACK_LANDING_PATH))).toBe(true);
    expect(existsSync(join(outDir, JOIN_LANDING_PATH))).toBe(false);
    expect(existsSync(join(outDir, CONNECT_LANDING_PATH))).toBe(false);
    // TAS-592: the password-recovery email's landing, the companies build only.
    expect(existsSync(join(outDir, RESET_PASSWORD_LANDING_PATH))).toBe(false);
    run(callbackLanding({ companies: true }));
    expect(readFileSync(join(outDir, JOIN_LANDING_PATH)).equals(built)).toBe(true);
    expect(readFileSync(join(outDir, CONNECT_LANDING_PATH)).equals(built)).toBe(true);
    expect(readFileSync(join(outDir, "reset-password/index.html")).equals(built)).toBe(true);
    expect(existsSync(join(outDir, "404.html"))).toBe(false);
    expect(writeJoinLanding(outDir)).toBe(join(outDir, JOIN_LANDING_PATH));
  });
});
