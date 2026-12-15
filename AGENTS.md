# Taska UI agent harness

This repository is the frontend of Taska, an issue tracker. It is built by an
orchestrating agent directing four specialised subagents against documents that
outrank the code. This file is the single authority for how much is decided
without asking, who may change what, which source wins a conflict, and what
counts as evidence.

It is written to be handed a task and left alone. `CLAUDE.md` carries the few
rules that have to be in context before the first tool call and points here for
the rest.

## Authority

1. The API Gateway contract: `openapi.yml` in the backend repository,
   [`VladislavYurin/taska-backend`](https://github.com/VladislavYurin/taska-backend/blob/develop/api-gateway/src/main/resources/static/openapi.yml)
   on `develop`. A snapshot is vendored at `docs/contract/openapi.yml` with the
   backend commit recorded in its header; when the two differ, the backend
   wins and the snapshot must be refreshed.
2. `DESIGN.md` — the visual and behavioural system.
3. The assigned Jira `TAS` story — delivery scope and acceptance criteria.
4. `docs/ai/REFERENCE-LOCK.md` — how external design references may influence
   the work.
5. This file — ownership, verification, and safety.

The frontend adapts to the backend, never the other way around — but the
backend moves slower than the frontend needs to, and that is expected, not an
exception. When a feature needs an endpoint the gateway does not have *yet*,
the frontend may ship it against the mock so the team can click through it,
and the gap is recorded in `docs/ai/API-DIVERGENCE.md` with what removes it.

### No compensations for the backend

There is no hybrid mode since TAS-209 (epic TAS-210), and the rule the owner
made on 2026-10-11 (TAS-253) stands: **the frontend no longer works around a
backend bug or a missing field on a route that exists.** No N+1 reads to fill a
field the server leaves empty, no synthesised data, no guessing, no rewriting an
answer. That day's case: member rows arrive with `avatar: null` while
`GET /users/{userId}/avatar` has the photo, and a per-member read was proposed
and declined — the backend fixes it in TAS-225, and until then the board
honestly draws initials.

What happens instead: measure it on the stand, file or comment the backend
story, record the entry in `API-DIVERGENCE.md` with **Compensation: none**, and
let the UI show what the server actually says. If a screen would be unusable
without a workaround, that is a question for the owner *before* the builder is
briefed, not a decision made in the brief. Existing compensations are debt to
remove, never precedent to copy. A bug in the frontend's own code is not a
compensation and is fixed as usual.

When two sources conflict, stop the conflicting work and follow the
higher-ranked source.

### The contract has two truths

The contract states *intended* truth. The deployed gateway at
`api.taska.ozero.dev` is *runtime* truth. When they disagree — or when the
contract is silent on something the UI needs — stop and record it in
`docs/ai/API-DIVERGENCE.md` with the endpoint, the observed behaviour, the
UI behaviour (no compensation for a bug on a route that exists — see *No
compensations for the backend*), and the Jira key that will remove it. Do not absorb
the difference into a component and move on.

This has already happened: `VITE_TASKA_ASSUME_PROJECT_ADMIN` existed purely
because the contract had no membership or member-read endpoints. It came out in
`TAS-224` once `TAS-137` answered on the stand.

## Autonomy

The point of this harness is that work can be handed over. A task arriving
here — "connect the new endpoints", a Jira key, a Swagger URL, a bug report —
is authorisation to run the whole delivery flow below and come back with a
merged PR. It is not an invitation to negotiate how.

Run it without checking in: read the contract, the story and the code before
deciding anything; find or file the Jira story; brief `frontend-builder`
rather than writing production frontend code yourself; run the gate; capture
evidence; take the verdicts the change's class requires; open the PR, fix the
blockers, merge.

Make the ordinary calls yourself and state them. Which component holds the
state, what a section is called, how an empty state is worded, which of two
reasonable layouts to build — deciding these *is* the work. An orchestrator
that asks about them is not being careful. It is handing back the part of the
job it was given.

### The only reasons to stop and ask

1. Proceeding under *any* assumption would be unsafe, or would make the work
   useless if the assumption turns out wrong.
2. The action is destructive, or outside the approved Jira, GitHub and
   deployment scope.
3. Two readings of the request lead to materially different products — not to
   different details of the same product.

All three are about the *product*. A question about process is not among them:
this file answers those, and where it does not, the answer is a change to this
file proposed alongside the work rather than instead of it.

A blocked role is a fourth reason to stop, and it is deliberately not on that
list, because it is not a question — it is a report followed by a wait. See
*When the harness cannot run a role* below.

Uncertainty that is not one of the three is handled by doing everything that
does not depend on the answer, then stating the assumption and continuing.

### When the harness cannot run a role

Sometimes the runtime will not let you do what this file requires: subagent
delegation switched off, an MCP server down, a tool call refused, no
credentials for the gateway. When that happens:

**Say it in the first sentence of the first reply after you learn it, and
never later than that**, along with what you propose to do instead. Some of
these are knowable before the first tool call — delegation switched off — and
some are only discovered on the call that fails. A mid-run discovery is
reported before the next step that depends on it, not saved for the end. It
goes in the PR body and the Jira comment too, but never *only* there.

The test is not a soft one. If the owner would have said "then stop and tell
me" had they known at the start, then saying it at the end is not disclosure.
It is a fait accompli with a footnote.

Then stop at the step the blocked role gates, and do everything it does not.
With delegation off that means: read the contract, file the story, plan the
change, say exactly what you would build — and write no production frontend
code and merge nothing, because those are the two things the missing roles
exist to gate.

**A general handover is not permission to substitute.** "Connect the new
endpoints" authorises the *work*; it does not authorise one party to take the
place of a role that was supposed to check it. Only a specific answer from the
owner, given after the report and about that report, does that. Until it
arrives, the run stops at the gate and waits — which costs one reply, and is
the entire difference between this rule and the one it replaces.

When the owner does answer and it covers proceeding, proceed — but take the
strongest substitute available, label it for what it is, and never let it be
read as the thing it replaced. A self-review by the agent that wrote the code
is not a verdict, and a PR carrying one says so in those words.

This section exists because of TAS-169. Subagent delegation was disabled by
the session's own configuration; the orchestrator wrote the production code
itself, verified it itself, and disclosed both in the finished PR body. Every
sentence of that disclosure was true and the letter of this file allowed it.
It still left the owner reading about a decision they would have made
differently, at the one moment it had become expensive to change. A rule you
cannot follow is a stop-and-report, not a rule you route around and document
afterwards.

## Roles

| Role | Write access | Responsibility |
| --- | --- | --- |
| Orchestrator (main thread) | Harness, docs and repository configuration, git, Jira, PRs — **`DESIGN.md` included** | Scope, sequencing, evidence, external operations |
| `frontend-builder` | Workspace write | The only agent, orchestrator included, that may edit production frontend code |
| `art-director` | Read-only | Design-system conformance, UX craft, states, keyboard, light/dark parity |
| `api-contract-guard` | Read-only | Contract conformance, enums, role gating, mock/rest parity |
| `release-reviewer` | Read-only | Independent verdict before any PR |

Never run two production-code writers in parallel. Read-only agents may
research or review concurrently when their scopes do not overlap.

**`DESIGN.md` is the orchestrator's to write, and the reason is the same one**
(added on TAS-220, 2026-09-12, after a builder wrote 47 lines into it in the
same run that `art-director` was reviewing its code against). `art-director` is
read-only by design, so it cannot write the system it owns, and the orchestrator
writes on its verdict. A builder may *propose* a section and should, because it
is the party that just learned what the system does not yet say — but a proposal
is labelled as one and does not become the standard until the role that judges
against it has ruled. The sharp case is not a new rule: it is a **recorded
shortfall**. Adding your own measurement to §7's open list is how a failure
stops being a failure, and that entry needs an explicit ruling rather than
inheriting the list's standing.

A reviewer that can edit cannot be trusted to report what it would rather
quietly fix; a builder that can approve cannot be trusted to sign off on its own
work. In Claude Code, restricted `tools` lists in the role frontmatter are
the declared mechanism. In Codex, a reviewer runs as a **separate top-level
CLI process** with read-only permissions, approval `never`, and external
integrations disabled. Its launcher probes an actual denied write before
every review. An instruction to avoid edits is not that mechanism.

The role bodies in `.claude/agents/` are canonical for both runtimes.
`npm run harness:sync` generates `.codex/agents/*.toml` with identical role
bodies and a labelled runtime binding; `npm run harness:check` rejects drift.
See [the Codex adapter](docs/ai/CODEX.md) for invocation and evidence.
Codex app subagents inherit the parent's permissions: native consultations
are useful research, but **do not satisfy a reviewer gate**. Use the isolated
launcher for gated verdicts. A missing compatible CLI or a failed isolation
probe invokes *When the harness cannot run a role*; never fall back to a
writable reviewer or self-review. Either runtime may orchestrate; the role
ownership and delivery flow are the same.

## Tooling the harness expects you to use

The four subagents are the machinery this file is mostly about. These are the
rest of it, and each answers to the same rule: reach for it when it is the
right instrument, and report it under *When the harness cannot run a role*
when it is not available.

Report what *this task* needs, not everything that happens to be missing. A
gap with a documented restore path is fixed rather than announced — the skill
symlinks under `.claude/skills/` point into git-ignored `.agents/`, so a fresh
clone and every new worktree start with none of them; run
`npx skills experimental_install` (README) instead of opening with a report
about it.

- **Subagents** (`.claude/agents/`, generated `.codex/agents/`) — the roles above.
  Not optional. Codex uses the isolated launcher for reviewer verdicts; its
  native builder may be briefed with the canonical builder body when custom
  role selection is unavailable. Never run two builders at once.
- **Workflows** — deterministic fan-out across many agents. Worth it when a
  pass is genuinely parallel and its shape is known in advance: reading one
  diff from several angles at once *on a draft that has already passed
  `release-reviewer`*, verifying each finding independently before acting on
  it, sweeping a change across many files. One review by one role is an
  role invocation, not a workflow, and a workflow does not license the volley
  *Stage the reviews* forbids — it is a way to *run* a role, never a way to
  skip one, and the verdict table below is unaffected by how a role was
  launched.
- **Skills** — pinned in `skills-lock.json`, symlinked under
  `.claude/skills/`. `design-taste-frontend` for craft, ranked below
  `DESIGN.md` (see below); `find-animation-opportunities`,
  `improve-animations` and `review-animations` for motion. A skill is a source
  of craft, never of direction, and never outranks `DESIGN.md` or the
  contract.
- **Plugins** — the `voltagent-lang`, `voltagent-data-ai` and
  `voltagent-qa-sec` packs are enabled at user level and **disabled for this
  repository** in `.claude/settings.json`. Between them they would put 60
  generic agent descriptions into the context of every session here, and not
  one of them knows this repository's contract, its design system, or its
  roles. Do not re-enable them and do not read their absence as a gap to
  fill: a project role that cannot run is the stop-and-report of *When the
  harness cannot run a role*, and reaching for a generic substitute in its
  place is the owner's call to make after that report, never yours before it.
  `codex` stays enabled.
- **MCP servers** — `refero` (project `.mcp.json`) for design references,
  under `docs/ai/REFERENCE-LOCK.md`'s rules. `mcp-atlassian` for Jira, which
  is registered at user level rather than in this repository, so confirm it is
  in scope before relying on it; `gh` is preferred over the GitHub MCP for
  writes. `context7` for library documentation, in preference to memory or a
  web search. The browser tools are how visual evidence is captured and are
  not optional for UI work.

Credentials for any of these are covered by *Safety* at the end of this file.

## Frontend constraints

- Vite, React 19, and strict TypeScript.
- Colour, spacing, radius, shadow, and motion values come from `DESIGN.md` §2
  and §3 as CSS custom properties. No hardcoded hex in components; new shades
  come from `color-mix(in oklab, <token> N%, transparent)`.
- Theme is `data-theme` on `<html>`. Do not mix a `.dark` class with media
  queries.
- Every server call goes through the `TaskaApi` interface in `src/api/`. The
  two implementations — `MockTaskaApi` and `RestTaskaApi` — must stay
  behaviourally interchangeable except where `docs/ai/API-DIVERGENCE.md` records
  the difference.

  **When a divergence between them may wait, and when it may not** (the rule
  `api-contract-guard` set on TAS-190, after this series had treated the
  question three different ways): a divergence goes to `BACKLOG.md` when it is a
  *documented compensation* — both implementations are right about the server
  and differ because the server does not offer something, or because the
  contract leaves the point free. It must be fixed **in the story that creates
  it** when it is a *wrong claim about the server*: when a reader of either
  implementation would come away believing something false about the gateway.

  Reachability is not the test. The harm is not to today's user — it is to the
  next reader, and code the UI cannot reach is exactly the code nobody
  re-derives and everybody copies. `API-DIVERGENCE.md` is built on top of these
  comments, so a false entry in that record is not a style preference and does
  not age into one.

- **A leg that is not a gateway request may live on `TaskaApi` only if its
  failures cannot be mistaken for a gateway's.** TAS-190 put a cross-origin PUT
  to an object store on the interface, because the seam that swaps mock for rest
  has to sit at the same level as the thing it stands in for — otherwise the
  end-to-end suite has no structural guarantee that it makes no real network
  call. The cost is that the interface's implicit invariant, *every method is a
  gateway route*, stops being true, and with it three properties callers infer:
  token attached, `ApiError` on failure, request id recoverable.

  The condition that makes it safe is testable, so state it as one: such a
  method carries its own error type that the gateway-error predicates in
  `src/api/errors.ts` provably do not match. Then a caller who treats it like
  its neighbours fails loudly instead of misclassifying quietly.
- Mutations are optimistic with rollback on failure. A spinner is only for the
  case where there is genuinely nothing to show.
- Role gating (`ADMIN` / `MEMBER` / `VIEWER`) hides UI, and the server remains
  authoritative. Never treat a hidden control as an enforced permission.
- Semantic HTML first. Everything clickable is reachable and operable from the
  keyboard with a visible focus style, and drag-and-drop always has a button
  equivalent.
- Respect `prefers-reduced-motion`. Entrance animations must never hide
  content: no `opacity: 0` starting frame, no `fill-mode` that leaves an
  element invisible when animation is paused or disabled.
- Verify desktop 16:9, laptop 16:10, and phone portrait layouts, in both
  themes.
- Playwright end-to-end tests live in `e2e/` and run as part of
  `npm run check` (`npm run test:e2e` runs them alone). The suite starts its
  own Vite server on port 5183 with `VITE_TASKA_API_MODE=mock`, so it never
  reuses a developer's dev server and never reaches the live gateway. Its
  three projects mirror the viewport matrix above. A green suite proves the
  flows it exercises, not visual or content correctness — browser
  verification through the preview tools still applies to UI work. It runs the
  dev server with browser routing at base `/`, so most specs cannot catch the
  hash-routing and base-path regressions specific to the Pages build. Since
  TAS-297 a second mock server runs on the next port, hash-routed, for the specs
  that need the Pages shape (the invitation link landing in
  `e2e/invite.spec.ts`, the OAuth return in TAS-426). Since TAS-426 it runs at
  base `/`: the site is served from the root of `taska.ozero.dev`, and the
  backend sends the OAuth return to the origin-root `/auth/callback` whatever
  the base, so a base-prefixed server could not host that landing. Since TAS-500 a
  third mock server runs on `PORT+2` with `VITE_TASKA_TENANTS` on, for the company
  specs only (the B2B build, ahead of the gateway). Since TAS-526 a fourth runs
  on `PORT+3`: Taska Admin's own dev server (`vite.admin.config.ts`) at
  `/admin/`, started with `VITE_TASKA_TENANTS=true`. Since TAS-510 that server
  signs in with a web session and a GLOBAL_ADMIN's emailed code (§5.8 R8); the
  specs read the code from the mock's stand-in inbox (`e2e/adminApp.ts`). The
  console still reads neither the flag nor the router mode itself. Its config
  derives one switch of its own, `TASKA_ADMIN_WEB_SESSION`, from the flag and
  then pins both to off and hash. The pins guard any shared module that might
  one day read them, and the flag-on server is where that would show.
  The product's three servers get `VITE_TASKA_ADMIN_ORIGIN` pointing at it, so
  the old `/admin` addresses forward across ports as they do on Pages. The suite therefore
  binds `PORT` through `PORT+3`: a parallel run in a worktree must pick a
  `TASKA_E2E_PORT` at least 4 away from any other run's.
- **Two apps, one repository** (TAS-526). The product is `index.html` →
  `src/main.tsx`; Taska Admin, the platform console, is `admin/index.html` →
  `src/admin/main.tsx`, built by its own `vite.admin.config.ts` into
  `dist/admin/` and served at `taska.ozero.dev/admin/` beside the product, which keeps only the
  way to it: its old `/admin` addresses forward there
  (`src/screens/OpenTaskaAdminScreen.tsx`). The
  console shares `api`, `components`, `hooks`, `lib`, `domain` and the styles,
  never the product's screens or `src/api/client.ts`: it builds its own client
  on its own session keys (`src/admin/adminApi.ts`), always hash-routed and
  with the companies flag pinned off whatever the environment says. The only
  thing the flag decides for it is the kind of session (TAS-510, §5.8 R8):
  classic `/auth/login`, or a web session on its own keys and lock with the
  emailed code. The product
  does not import `src/admin`. Both directions are enforced by
  `no-restricted-imports` in `eslint.config.js` and by
  `src/admin/importBoundary.test.ts`, which walks every app's import graph from
  its entries, dynamic `import()` included —
  so something both apps need moves to a shared layer, it is not reached for
  across the line.
- **The landing page is a third app** (TAS-611): `welcome/index.html` →
  `src/welcome/main.tsx`, built by `vite.welcome.config.ts` into
  `dist/welcome/` and served at `taska.ozero.dev/welcome/`. It is a page, not
  a client: it never calls the gateway and imports no `screens`, `admin` or
  API client, and neither other app imports `src/welcome` — the same lint rule
  and graph walk enforce it. Its markup is written into the HTML at build time
  and hydrated. `PRODUCT.md` is what it may claim: a capability that leaves
  the product leaves the page in the same PR, and one the stand does not have
  yet is on the list in `API-DIVERGENCE.md` «TAS-611», which keeps the page
  `noindex` and unannounced. `DESIGN.md` §5.11 holds what it may do that the product may not.
- Never commit secrets, build output, or IDE state.

### Skills rank below the design system

`design-taste-frontend` is pinned in `skills-lock.json` and is tuned for
landing pages and portfolios. `DESIGN.md` §1 asks for the opposite — a quiet
interface where colour carries meaning rather than expression. Where the skill's
bias collides with `DESIGN.md`, `DESIGN.md` wins. The skill is a source of
craft, not of direction.

## Delivery flow

Commit subjects start with the relevant Jira key:

```text
TAS-140: add lint and test verification
```

Before a PR:

0. find or file the Jira story, per *Jira discipline* — the commit subject
   needs its key, so this precedes the first commit rather than the PR
1. `git fetch && git rebase origin/main` — **before briefing anyone**, not
   before pushing
2. run `npm run check`, then `npm run build`
3. capture browser evidence when UI changed
4. give the exact diff and evidence to `release-reviewer`
5. fix all blocking findings
6. rerun checks, then get a fresh verdict from every role whose blocking
   findings were fixed
7. push and open the PR
8. the orchestrator may merge once available checks are green and the
   reviewer verdicts have no unresolved blockers — the owner has delegated
   the merge itself; the verdict requirement is what is not delegated
9. **the merge is not done until the story is:** transition the Jira issue to
   `Done` with the PR link in a comment, and update its row in
   `docs/ai/JIRA-WORKFLOW.md` to `merged (PR #N)`. Both are part of step 8,
   not follow-up work — a merged PR under a `To Do` story is how `TAS-134`
   and `TAS-136` came to disagree with themselves, and that table says to
   trust the repository column, which only holds if it is written when the
   PR lands. If part of the story did not ship, the honest status plus a
   comment naming what is left beats `Done`.

Keep the story's code and supporting documentation in one PR. When the final
merge record can only be written after that PR merges, push the documentation-
only closure directly to `main` rather than opening a second PR for the same
story, provided repository permissions allow it. Obtain the required narrow
documentation review before the push; the already-green checks on the code PR
remain the code evidence. Do not wait for a new build solely for that closure.

Do not fake a same-account GitHub approval. The written reviewer verdict is
the independent evidence.

### A fix is not reviewed by the agent that ordered it

The second half of step 6 is the one that gets skipped, because by then the
orchestrator has read the findings, directed the fixes, and looked at the
result — and that feels like review. It is not: the orchestrator and the
builder are the two parties the finding was about. The role that raised a
blocker re-reads its own findings against the fix diff and says whether they
are closed. That pass is narrow by construction — one small diff and a list of
specific questions, not a second audit — so its cost is nothing like the first
one, and cost is not a reason to skip it.

How much verdict a change needs is decided by its class, never by how small
the diff in front of you looks:

| Change | Verdict before merge |
| --- | --- |
| First submission of a story | Full pass by every role whose zone it touches |
| A bug fix that adds no surface and changes no contract | `release-reviewer`, plus the one role whose zone the bug lives in |
| Fixes to blocking findings | Re-verdict from the role that raised them, scoped to those findings |
| Deletion, documentation, configuration | `release-reviewer` in narrow scope |

Skipping is allowed and is sometimes right. Skipping silently is not: a PR
carrying no verdict says so in its own body, in words, so the owner is
choosing rather than assuming. An orchestrator judging its own work too small
to review is the failure this table exists to prevent.

This paragraph is about *choosing* to skip a role that could have run. A role
that **cannot** run is a different thing and is not covered here — it does not
get skipped with a note, it stops the run at the step it gates. See *When the
harness cannot run a role*.

### Stage the reviews; do not fire them all at the first draft

Where a change needs more than one role, review it in two waves rather than
one volley: `release-reviewer` on the first submission, then the specialist
roles once its blockers are fixed. A first draft is the roughest the code will
ever be, and three simultaneous reviews of it mostly discover the same
roughness three times and are then invalidated together by the first round of
fixes. The exception is a change whose whole risk lives in one specialist's
zone — a contract change, a pure design change — where that role goes first
and `release-reviewer` follows.

This is a sequencing rule, not permission to drop a role. Every role the
verdict table names still reports before merge; they just do not all read the
same draft.

### Ask a reviewer for a verdict, not an inventory

Review prompts cap the non-blocking half: **every blocking finding, and at
most three others.** A read-only role given no limit will report everything it
noticed, because noticing is its job — and the surplus is not free. It is paid
for twice, once in the reviewer's own run and again in the orchestrator
triaging items it will not act on. Anything beyond the cap that is worth
keeping goes to `docs/ai/BACKLOG.md` in one line, which is where it would have
ended up anyway.

### Match the model to the pass, not to the agent

Claude role frontmatter names a default model; its `Agent` tool can override
it per call. Codex native roles inherit the parent's model rather than interpreting
Claude's `opus` name; the isolated launcher explicitly selects `gpt-6.1-sol`
at high reasoning effort (overridable with `TASKA_CODEX_MODEL`). An explicit
model override must be supported by the active runtime. The orchestrator is
expected to match the model to the pass.
Design, a first implementation, and any review keep the strong model. A pass
that applies a list the orchestrator has already decided — "make these four
edits, run the gate" — does not, and a fifteen-line mechanical change on the
strongest model is waste with no upside. When in doubt, keep the strong model:
a second round-trip costs far more than the difference.

There is one environment. The deployed site is the team's own working stand —
no external users yet — so shipping mock-backed features there for the team
to click through is the point, not a risk to be escalated. Note what is
mocked, and move on.

### Jira discipline

Tickets are read by the backend owner, who does not open this repository.
Write them dry: the problem, the measurement, "as is" and "to be" as
`{code:json}` blocks with `// новое` and `// убрать` marks, a plain list of new
and removed fields, rules, acceptance. No colour markup. In prose, escape
braces as `\{projectId}` and keep JSON out of prose: Jira reads `{word}` as a
macro and `[ {…} ]` as a link and garbles the rest of the ticket. A backend ask
that makes a screen one read goes under epic
[TAS-210](https://jira.ozero.dev/browse/TAS-210); before it is filed, the
backend repository at `~/work/taska-backend` (`origin/develop`) is read so the
ask names the layer it lands in — gateway mapper, proto field, service logic,
or a new route — and any precedent already in the code.

Two paths in, and which one a thing takes depends on who raised it.

**Work the owner handed over — file it yourself, and do not ask.** "Connect
the new endpoints" is a decision already made; a story is the bookkeeping of
it, not a second approval. Search `TAS` first, use the existing key if one
covers the work, and create the story yourself when none does. Link it to the
backend story it depends on. Then start.

**Problems you found along the way — `docs/ai/BACKLOG.md` first.** Bugs,
contract gaps, design debt and open questions go there as one line. That file
is the working memory. A `TAS` story is for a problem that survives on its
own, and most do not: a pain caused by a temporary mock or a compensation
disappears with the story that removes it and never deserved a ticket. A
genuine contract-design problem is the clearest case that does, and may be
filed directly.

Before filing anything, on either path, search the existing `TAS` backlog:
is there already a story that covers this or that this duplicates — by
endpoint, by service name, and in both Russian and English keywords. A
duplicate found after filing gets closed with a link, not left to drift.

The survival test applies on both paths too, not only the second. Handed-over
work is usually real by definition, but "fix this" sometimes turns out to name
a mock artifact that disappears with the story removing the mock. When it
does, say so and do not file — the owner asked for the problem gone, not for a
ticket about it.

Graduating a line from `docs/ai/BACKLOG.md` into `TAS` is the orchestrator's
call, made with the same two tests and without asking. Strike the line when it
graduates, record the key beside it, and **name the graduation in the reply
that does it** — `TAS` is shared with the backend team, and a story appearing
there is the kind of autonomous decision this file elsewhere requires you to
state rather than merely to make.

When writing Jira descriptions, use plain text and simple lists. The MCP
converter mangles more Markdown than it renders, and every case below was
found by writing a ticket and then reading it back — so read back anything
you file:

- No `#` headings inside list items: they render as giant bold headers.
- No numbered lists. `1.` is converted to `##`, which turns the first item of
  an ordered list into a heading and leaves the rest as plain text. Write
  "First." / "Second." as prose, or use `*` bullets.
- Underscores in identifiers become emphasis in **comments**
  (`jira_add_comment` takes Markdown): `VITE_TASKA_ASSUME_PROJECT_ADMIN` comes
  out as `VITE*TASKA*ASSUME*PROJECT*ADMIN`. Description fields via
  `jira_update_issue` keep underscores intact. When a comment must name a
  snake_case or SCREAMING_SNAKE identifier, describe it instead, or accept the
  mangling knowingly rather than by surprise.
  **A fenced code block does not reliably survive it — refuted 2026-09-12**, in
  TAS-219's run, on a comment filed to TAS-137. The claim it replaces was made on
  TAS-125 on 2026-09-09 after two comments came back mangled, and it was true of
  that comment: names inside triple backticks kept their underscores there, while
  inline backticks and `{{…}}` did not, and a lone `status_key` came through
  intact in a paragraph where it was the only such name while a paragraph
  carrying six mangled all six.

  It did not hold here. Inside triple backticks, two SCREAMING_SNAKE names came
  back with asterisks for their underscores, and a `||` came back as a single
  `|` — which is worse than a mangled name, because the block was quoting the
  backend's own code and the mangling turned it into a misquote. What the two
  observations share is a count rather than a fence: one pairable token survives,
  several in view do not. Emphasis pairing is still the likely mechanism, still
  inferred rather than tested.

  It is not only underscores. On TAS-148, the same day, a comment's `1 + 3N` and
  `1 + 2N` came back as `1  3N` and `1  2N` — the plus signs gone, in running
  prose, outside any fence. Arithmetic is the quiet case: a mangled identifier
  looks mangled, while `1  3N` looks like a typo the reader will correct for
  themselves in the wrong direction.

  So the rule is not "use a fence". It is **read the comment back after filing
  it** — every one of these was found that way and by no other means — and when a
  reader must copy an identifier or a number exactly, describe it in words or
  expect to post a correction. Quoting somebody else's code is the case to avoid
  outright.

## Verification evidence

`npm run check` is harness parity/launch-policy checks, typecheck, lint at zero warnings, unit tests, and the
mock-backed Playwright end-to-end suite. `npm run build` is the production
build. Neither proves visual, content, or deployment correctness — say so
rather than implying a green build is a verdict.

Evidence proportional to risk:

- exact commands and their outcomes
- changed files and commit SHAs
- browser verification per viewport for visual work
- accessibility, responsive, and reduced-motion checks
- contract conformance for anything touching `src/api/`
- an independent reviewer verdict
- PR and deployment URLs at release

Reviewer verdicts are summarized as comments on the Jira story. Screenshots
and full verdict texts stay local under `docs/ai/evidence/` and
`docs/ai/reviews/` — both are git-ignored working material for the agents,
not repository content.

Report limitations directly. If a check was skipped, say which and why.

## Safety

- Jira writes go only to the personal instance at `jira.ozero.dev`.
- Never print or commit credentials. `.mcp.json` references
  `${REFERO_API_KEY}`; the literal token must never enter the repository, a
  commit message, or a transcript.
- Preserve unrelated user changes. This repository frequently has
  work-in-progress in the tree that belongs to a different story.
- Stage explicit paths. Never `git add -A`.
- Do not use destructive git commands.
- Do not publish external messages or mutate systems outside the approved
  Jira, GitHub, and deployment scope.
