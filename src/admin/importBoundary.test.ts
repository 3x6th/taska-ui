import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The boundary between the two apps (TAS-526), walked rather than linted, in
 * both directions: every module reachable from an entry through relative
 * imports — static, re-exports, side-effect and dynamic `import()`.
 *
 * From the console's entry, none may be one of the product's screens or the
 * product's `api/client`. ESLint's `no-restricted-imports` (eslint.config.js)
 * catches a console file importing one; this catches a *shared* module doing
 * it on the console's behalf, which no rule on `src/admin/**` can see —
 * `useMeta` and `peopleNames` both did, through `api/client`, until this story.
 *
 * From the product's entry, none may be the console's (`src/admin`) — with no
 * exception since the product's own `/admin` left in TAS-526's second PR. The
 * lint rule cannot say this alone: it does not look at a dynamic `import()`,
 * nor at what a shared module imports on the product's behalf.
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ENTRY = "src/admin/main.tsx";
const PRODUCT_ENTRY = "src/main.tsx";

const SPECIFIERS = [
  /\b(?:import|export)\s[^"'`;]*?\sfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
];
const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

function resolveSpecifier(from: string, specifier: string): string | null {
  const base = resolve(dirname(from), specifier);
  for (const extension of EXTENSIONS) {
    const candidate = `${base}${extension}`;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** Every module reachable from `entry`, each with the module that first reached it. */
function walk(entry: string): Map<string, string | null> {
  const reachedFrom = new Map<string, string | null>([[entry, null]]);
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (!/\.tsx?$/.test(file)) continue;
    const source = readFileSync(file, "utf8");
    for (const pattern of SPECIFIERS) {
      for (const match of source.matchAll(pattern)) {
        const specifier = match[1];
        if (!specifier.startsWith(".")) continue;
        const target = resolveSpecifier(file, specifier);
        if (target === null) throw new Error(`${relative(repoRoot, file)} imports ${specifier}, which resolves to no file.`);
        if (!reachedFrom.has(target)) {
          reachedFrom.set(target, file);
          queue.push(target);
        }
      }
    }
  }
  return reachedFrom;
}

function chain(reachedFrom: Map<string, string | null>, file: string): string {
  const links: string[] = [];
  for (let at: string | null | undefined = file; at; at = reachedFrom.get(at)) links.unshift(relative(repoRoot, at));
  return links.join(" → ");
}

const isForbidden = (file: string) => {
  const path = relative(repoRoot, file);
  return path.startsWith("src/screens/") || path === "src/api/client.ts";
};

const isConsole = (file: string) => relative(repoRoot, file).startsWith("src/admin/");

describe("Taska Admin's import graph", () => {
  const reachedFrom = walk(resolve(repoRoot, ENTRY));

  it("reaches the console and the shared layers from its entry", () => {
    const reached = [...reachedFrom.keys()].map((file) => relative(repoRoot, file));
    // A walker that silently stopped at the first file would pass the test
    // below for nothing; these are a few of the modules it has to get to.
    expect(reached).toEqual(
      expect.arrayContaining([
        "src/admin/AdminApp.tsx",
        "src/admin/AdminUsersSection.tsx",
        "src/api/rest/RestTaskaApi.ts",
        "src/api/mock/MockTaskaApi.ts",
        "src/components/SectionArea.tsx",
        "src/lib/peopleNames.ts",
        "src/lib/metaQuery.ts",
        "src/styles.css",
      ]),
    );
  });

  it("reaches none of the product's screens and not the product's api/client", () => {
    const offenders = [...reachedFrom.keys()].filter(isForbidden).map((file) => chain(reachedFrom, file));
    expect(offenders).toEqual([]);
  });
});

describe("the product's import graph", () => {
  const reachedFrom = walk(resolve(repoRoot, PRODUCT_ENTRY));

  it("reaches the product's screens, its shared layers and its lazy chunks from its entry", () => {
    const reached = [...reachedFrom.keys()].map((file) => relative(repoRoot, file));
    // As above: a walker that stopped early would pass the test below for
    // nothing. The mock's payment page is reached only through a dynamic
    // `import()` (App.tsx), which is the kind ESLint does not see.
    expect(reached).toEqual(
      expect.arrayContaining([
        "src/screens/App.tsx",
        "src/screens/OpenTaskaAdminScreen.tsx",
        "src/screens/MockCheckoutScreen.tsx",
        "src/api/client.ts",
        "src/components/SectionArea.tsx",
        "src/lib/basePaths.ts",
        "src/styles.css",
      ]),
    );
  });

  it("reaches nothing of Taska Admin's", () => {
    const offenders = [...reachedFrom.keys()].filter(isConsole).map((file) => chain(reachedFrom, file));
    expect(offenders).toEqual([]);
  });
});
