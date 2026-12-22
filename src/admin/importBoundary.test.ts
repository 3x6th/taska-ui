import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The boundary between the apps (TAS-526, TAS-611), walked rather than linted,
 * in every direction: every module reachable from an entry — static imports,
 * re-exports, side-effect imports, dynamic `import()` (with a quoted or a
 * plain backtick specifier, after any `/* … *\/` such as `@vite-ignore`), and
 * `import.meta.glob`, which reaches every file it matches. Relative
 * specifiers resolve from the importing file, Vite's root-relative `/src/…`
 * from the repository; a package is not followed.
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
 *
 * From the landing's entries, no screen of either app and no server: not the
 * product's client, not the REST and mock implementations behind it. The
 * types and constants of `api/TaskaApi` are shared, as everywhere. And neither
 * app reaches the landing.
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ENTRY = "src/admin/main.tsx";
const PRODUCT_ENTRY = "src/main.tsx";
/** The landing's two: the browser's, and the one the build prints the page from. */
const WELCOME_ENTRIES = ["src/welcome/main.tsx", "src/welcome/prerender.tsx"];

const SPECIFIERS = [
  /\b(?:import|export)\s[^"'`;]*?\sfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  // A template literal only without `${}`: one with a variable names no file.
  /\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)*["'`]([^"'`$]+)["'`]/g,
];
/** `import.meta.glob(pattern | [patterns], options?)`: the pattern argument, a literal or an array of them. */
const GLOBS = /\bimport\.meta\.glob\s*(?:<[^>]*>)?\s*\(\s*(\[[\s\S]*?\]|(["'`])[^"'`]*\2)/g;
const LITERALS = /["'`]([^"'`]*)["'`]/g;
const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

/**
 * Where a specifier points before extensions: from the importing file's
 * folder for `./` and `../`, from the repository for Vite's root-relative
 * `/src/…` (the root both configs serve from), and nowhere for a package.
 */
function pathOf(from: string, specifier: string): string | null {
  if (specifier.startsWith(".")) return resolve(dirname(from), specifier);
  if (specifier.startsWith("/")) return resolve(repoRoot, `.${specifier}`);
  return null;
}

function resolveSpecifier(from: string, specifier: string): string | null {
  const base = pathOf(from, specifier);
  if (base === null) return null;
  for (const extension of EXTENSIONS) {
    const candidate = `${base}${extension}`;
    if (isFile(candidate)) return candidate;
  }
  throw new Error(`${relative(repoRoot, from)} imports ${specifier}, which resolves to no file.`);
}

/**
 * Every file an `import.meta.glob` matches — Vite bundles each of them, so
 * each is reached. Its patterns read as Vite reads them: relative to the file
 * or to the root, `!` excluding.
 */
function globTargets(from: string, patterns: string[]): string[] {
  const included = new Set<string>();
  const excluded = new Set<string>();
  for (const raw of patterns) {
    const negative = raw.startsWith("!");
    const pattern = negative ? raw.slice(1) : raw;
    if (!pattern.startsWith(".") && !pattern.startsWith("/")) {
      throw new Error(`${relative(repoRoot, from)} globs ${raw}, which this walk cannot follow.`);
    }
    const cwd = pattern.startsWith("/") ? repoRoot : dirname(from);
    for (const match of globSync(pattern.startsWith("/") ? `.${pattern}` : pattern, { cwd })) {
      const file = resolve(cwd, match);
      if (isFile(file)) (negative ? excluded : included).add(file);
    }
  }
  return [...included].filter((file) => !excluded.has(file));
}

/** Every module reachable from `entry`, each with the module that first reached it. */
function walk(entry: string): Map<string, string | null> {
  const reachedFrom = new Map<string, string | null>([[entry, null]]);
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (!/\.tsx?$/.test(file)) continue;
    const source = readFileSync(file, "utf8");
    const targets: string[] = [];
    for (const pattern of SPECIFIERS) {
      for (const match of source.matchAll(pattern)) {
        const target = resolveSpecifier(file, match[1]);
        if (target !== null) targets.push(target);
      }
    }
    for (const match of source.matchAll(GLOBS)) {
      targets.push(...globTargets(file, [...match[1].matchAll(LITERALS)].map((literal) => literal[1])));
    }
    for (const target of targets) {
      if (!reachedFrom.has(target)) {
        reachedFrom.set(target, file);
        queue.push(target);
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

const isLanding = (file: string) => relative(repoRoot, file).startsWith("src/welcome/");

const isServerOrScreen = (file: string) =>
  /^src\/(screens\/|admin\/|api\/client\.ts$|api\/rest\/|api\/mock\/)/.test(relative(repoRoot, file));

describe("Ladzu Admin's import graph", () => {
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

  it("reaches nothing of the landing's", () => {
    const offenders = [...reachedFrom.keys()].filter(isLanding).map((file) => chain(reachedFrom, file));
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

  it("reaches nothing of Ladzu Admin's", () => {
    const offenders = [...reachedFrom.keys()].filter(isConsole).map((file) => chain(reachedFrom, file));
    expect(offenders).toEqual([]);
  });

  it("reaches nothing of the landing's", () => {
    const offenders = [...reachedFrom.keys()].filter(isLanding).map((file) => chain(reachedFrom, file));
    expect(offenders).toEqual([]);
  });
});

describe.each(WELCOME_ENTRIES)("the landing's import graph from %s", (entry) => {
  const reachedFrom = walk(resolve(repoRoot, entry));

  it("reaches the page and the product's pieces it is drawn with", () => {
    const reached = [...reachedFrom.keys()].map((file) => relative(repoRoot, file));
    expect(reached).toEqual(
      expect.arrayContaining([
        "src/welcome/WelcomePage.tsx",
        "src/welcome/LiveBoard.tsx",
        "src/components/IssueChips.tsx",
        "src/components/WorkflowDiagram.tsx",
        "src/lib/workflows.ts",
      ]),
    );
  });

  // Vite replaces `import.meta.env.NAME` with that one value, and anything else
  // — the object passed on, destructured or indexed — with the whole object,
  // every `VITE_` variable of the build in it, on a public page.
  it("reads the environment by name, one variable at a time", () => {
    const offenders = [...reachedFrom.keys()]
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => {
        const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
        return /\bimport\.meta\b(?!\.env\.[A-Z])/.test(code);
      })
      .map((file) => chain(reachedFrom, file));
    expect(offenders).toEqual([]);
  });

  it("reaches no screen, nothing of Ladzu Admin's, no client and no server implementation", () => {
    const offenders = [...reachedFrom.keys()].filter(isServerOrScreen).map((file) => chain(reachedFrom, file));
    expect(offenders).toEqual([]);
  });
});
