import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  // .claude/worktrees holds scratch checkouts of this same repository; linting
  // them reports every finding twice. docs/ai/evidence and docs/ai/reviews hold
  // the same thing for a different reason — a review that keeps a source copy
  // of the tree it reviewed — and cost more than a double report: lint fails on
  // another story's snapshot, so `npm run check` cannot run at all in a
  // checkout that has ever hosted a review. All three are git-ignored, which is
  // the repository already saying they are not its source.
  globalIgnores([
    "dist",
    "coverage",
    ".agents",
    ".claude/skills",
    ".claude/worktrees",
    "docs/ai/evidence",
    "docs/ai/reviews",
  ]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2023,
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      // The codebase already marks deliberately-unused parameters with a
      // leading underscore — that is the signal, not an oversight.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // The entry points mount an app; none is a hot-reload boundary and none has
    // anything to export. `prerender.tsx` is the landing's other entry, the
    // build's own, and what it exports is markup (TAS-611).
    files: ["src/main.tsx", "src/admin/main.tsx", "src/welcome/main.tsx", "src/welcome/prerender.tsx"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
  // The boundary between the apps of this repository (TAS-526, TAS-611). Taska Admin
  // (`src/admin`) shares the product's layers — api, components, hooks, lib,
  // domain, styles — but not its screens, and not `api/client`, the product's
  // own client on the product's session: the console builds its own
  // (`src/admin/adminApi.ts`). The product, for its part, does not reach into
  // the console, with no exception since the bridge — the product's own
  // `/admin` — left in TAS-526's second PR. Matched on the specifier, relative
  // ones included, so a `../screens/…` is caught as surely as a deeper path;
  // and walked by `src/admin/importBoundary.test.ts` from every entry, which also
  // sees what a shared module pulls in on an app's behalf, and the dynamic
  // `import()` this rule does not look at.
  //
  // The landing (`src/welcome`, TAS-611) has no server at all: neither the
  // product's client nor the two implementations behind it, and no screen of
  // either app. Neither app imports the landing.
  {
    files: ["src/admin/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)screens(/|$)",
              message: "Taska Admin does not import the product's screens (TAS-526). Move what both need to components, hooks or lib.",
            },
            {
              regex: "(^|/)api/client$",
              message: "Taska Admin runs on its own client (src/admin/adminApi.ts) and gets it from AdminHostContext, not from the product's api/client (TAS-526).",
            },
            {
              regex: "(^|/)welcome(/|$)",
              message: "Taska Admin does not import the landing (src/welcome, TAS-611). Move what both need to components, hooks or lib.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/admin/**", "src/welcome/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)admin(/|$)",
              message: "The product does not import Taska Admin (src/admin, TAS-526). Move what both need to components, hooks or lib.",
            },
            {
              regex: "(^|/)welcome(/|$)",
              message: "The product does not import the landing (src/welcome, TAS-611). Move what both need to components, hooks or lib.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/welcome/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "(^|/)(screens|admin)(/|$)",
              message: "The landing imports no screens, the product's or Taska Admin's (TAS-611). Move what both need to components, hooks or lib.",
            },
            {
              regex: "(^|/)api/(client$|rest(/|$)|mock(/|$))",
              message: "The landing never talks to a server: no api/client, api/rest or api/mock (TAS-611).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["**/*.test.{ts,tsx}", "src/test/**/*.{ts,tsx}"],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
  },
]);
