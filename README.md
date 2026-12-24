# Taska UI

MVP frontend for Taska, a lightweight issue tracker with project list, kanban board, issue slide-over, create issue flow, notifications, dark/light theme, and mock-backed interactions.

## Stack

- React 19 + TypeScript
- Vite 8
- React Router
- TanStack Query
- dnd-kit for board drag-and-drop
- lucide-react icons
- CSS custom properties for the design tokens from `DESIGN.md`

## Run

```bash
npm install
npm run dev
```

Taska Admin, the platform console (TAS-526), is a second app in the same repository with its own dev server, on port 5174 at `/admin/`:

```bash
npm run dev:admin
```

Build and typecheck:

```bash
npm run typecheck
npm run build
```

`npm run build` builds the product into `dist/` and then Taska Admin into `dist/admin/`, which Pages serves at `admin/` under the product's base: `/admin/` beside a product at `/`, `/taska-ui/admin/` beside one built with `VITE_BASE_PATH=/taska-ui/`. The console's links back to the product use `VITE_BASE_PATH` too. `VITE_ADMIN_BASE_PATH` overrides the console's base for a host that serves `dist/admin/` somewhere else (`src/lib/basePaths.ts`).

The product has no console of its own: its old `/admin` addresses forward to Taska Admin's matching hash route, query kept (`/#/admin/data/auth/users?filter=x` → `/admin/#/data/auth/users?filter=x`). On Pages the two are same-origin and nothing is set. In dev, plain `npm run dev` serves Taska Admin at `/admin/` itself, so the forward works with nothing set (under the product's Vite config, without the admin config's pins). When you run `npm run dev:admin` alongside, set `VITE_TASKA_ADMIN_ORIGIN=http://localhost:5174` (commented out in `.env.example`) so the old address and the Members dialog's «Taska Admin › Users» go to that server; it is an origin only, and Pages leaves it unset.

How Taska Admin signs in follows the product's companies flag (TAS-510, `DESIGN.md` §5.8 R8). With `VITE_TASKA_TENANTS` unset or `false` it uses the classic `/auth/login`, as before. With `VITE_TASKA_TENANTS=true` it uses a web session: after the password, a GLOBAL_ADMIN enters an 8-digit code sent to their confirmed email. The product's companies build asks for the same code when a GLOBAL_ADMIN signs in. The admin config derives this at build time (`vite.admin.config.ts`); no separate variable sets it. On the mock the code is never shown on screen. It lands in the stand-in inbox in `localStorage` under `taska.mockMailbox.v1` as kind `ADMIN_LOGIN_CODE`. To see the block for an unconfirmed address, set `localStorage["taska.mockTenantHooks"] = '{"mfaDestinationUnverified":true}'` before you sign in. Plain `npm run dev` serves `/admin/` under the product's config, which does not set that switch, so it always signs in the classic way there.

The landing (TAS-611, `DESIGN.md` §5.11) is a third app: one public page that never talks to the gateway. Its dev server is on port 5175 at `/welcome/`:

```bash
npm run dev:welcome
```

`npm run build` builds it last, into `dist/welcome/`, and writes the page's markup into its HTML (`scripts/prerenderRoot.ts`), so it reads without JavaScript. `VITE_WELCOME_BASE_PATH` moves it from `welcome/` under the product's base. Its canonical link and `og:url` are built on `VITE_SITE_URL`. To see the built page, run `npx vite preview --config vite.welcome.config.ts`.

### Product name and link previews

The product, admin console and landing use [the same brand settings](src/lib/brand.ts). `VITE_PRODUCT_NAME` defaults to `Ladzu` and `VITE_PRODUCT_HOST` to `ladzu.app`. Empty values use the same defaults. Set them in the build environment or as Pages repository variables. To try another name locally, run

```sh
VITE_PRODUCT_NAME="North Wind" VITE_PRODUCT_HOST="northwind.example" npm run build
```

The display host is text only. `VITE_SITE_URL` controls the public links in metadata. Changing the brand preserves API destinations, callback URLs and existing session keys.

The build renders the product's 1200 × 630 PNG from the brand settings. The landing keeps its own capture for the default brand and uses the generated preview for a custom name or host. Run `npm run og:welcome` when the default landing design changes. The admin console remains unindexed.

## API Mode

The default mode is `rest`: every call goes to API Gateway, and every reader gets the role the gateway reports.

```bash
VITE_TASKA_API_MODE=rest
VITE_TASKA_API_BASE_URL=/api/v1
```

Use `VITE_TASKA_API_MODE=mock` for the fully in-memory demo; the end-to-end suite always runs on it. An empty value means `rest`. Any other value stops `npm run dev`, `npm run test` and `npm run build` with a message, checked in `vite.config.ts`: `hybrid`, a pass-through to the gateway since TAS-224, was removed in TAS-209. The switch happens in `src/api/client.ts`; the shared UI contract is `src/api/TaskaApi.ts`, mock behavior is in `src/api/mock/MockTaskaApi.ts`, and the gateway adapter is in `src/api/rest/RestTaskaApi.ts`.

## AI harness

This repository is built with an explicit agent harness. [AGENTS.md](AGENTS.md) is
the single authority for roles, source ranking, frontend constraints, evidence, and
safety; [CLAUDE.md](CLAUDE.md) only points at it.

Four role bodies live in `.claude/agents/`, with generated Codex definitions in
`.codex/agents/`. `frontend-builder` is the only production-code writer.
`art-director`, `api-contract-guard`, and `release-reviewer` use Claude's tool
lists or Codex's separate read-only CLI processes. Codex app subagents alone
do not enforce that boundary. [Codex setup and commands](docs/ai/CODEX.md)
include the isolation probe, tool mapping and model policy.

After editing a canonical role, regenerate and verify the Codex definitions:

```bash
npm run harness:sync
npm run harness:check
```

These commands need Python 3.11 or newer. The check runs in the local and CI gate;
it does not contact OpenAI. Running a role uses the installed, authenticated Codex CLI.

Supporting records are in [docs/ai/](docs/ai/) — notably
[API-DIVERGENCE.md](docs/ai/API-DIVERGENCE.md), which tracks every place the UI
compensates for gateway behaviour that differs from the REST draft.

Third-party skills are pinned in `skills-lock.json` and restored on demand:

```bash
npx skills experimental_install
```

They land in `.agents/skills/` (git-ignored, like `node_modules`) and are reachable
through the tracked symlinks in `.claude/skills/`.

`art-director` can use the Refero design-reference MCP declared in `.mcp.json`,
constrained by [docs/ai/REFERENCE-LOCK.md](docs/ai/REFERENCE-LOCK.md). It reads the
token from `REFERO_API_KEY` in your environment — the committed config never contains
the literal value. Without the variable set, that agent just has no reference tools.

## GitHub Pages

The repository includes `.github/workflows/deploy-pages.yml`. It builds the Vite app, uploads `dist`, and deploys it through GitHub Pages.

To enable it in GitHub:

1. Push the repo to GitHub.
2. Open `Settings -> Pages`.
3. Under `Build and deployment`, set `Source` to `GitHub Actions`.
4. Push to `main` or run `Deploy to GitHub Pages` manually from the Actions tab.

The site is served at the root of `https://taska.ozero.dev/`. Unless a repository variable says otherwise, the Pages workflow sets:

```text
VITE_BASE_PATH=/
VITE_ROUTER_MODE=hash
VITE_SITE_URL=https://taska.ozero.dev/
```

`VITE_BASE_PATH` is the path the site is served under: `/taska-ui/` for `https://<username>.github.io/taska-ui/`. `VITE_ROUTER_MODE=hash` avoids GitHub Pages refresh/deep-link 404s for client-side routes. For another domain, set these repository variables in GitHub:

```text
VITE_BASE_PATH=/
VITE_SITE_URL=https://tasks.example.com/
```

`VITE_SITE_URL` is used for Open Graph previews in Telegram and other messengers, and for the landing's canonical link. Keep `VITE_ROUTER_MODE=hash` unless you add a separate SPA fallback strategy. With the default GitHub Pages hosting, hash routing keeps routes reload-safe on both `github.io` and custom domains.

## MVP Plan

1. Project shell and CI: Vite app, TypeScript config, npm scripts, GitHub Actions build.
2. API boundary: shared `TaskaApi` interface, stateful mock classes, REST implementation aligned with the draft.
3. Demo flows: login/invite, projects, kanban board, filters, notifications, create issue, issue slide-over.
4. Backend handoff: keep all server calls behind `TaskaApi` so Gateway contract changes stay isolated.
