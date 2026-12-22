# Product

<!-- impeccable:product-schema 1 -->

Written on 2026-12-15 for TAS-611 from this repository, the contract and the
stand. The owner was not interviewed: lines marked *(inferred)* are the
orchestrator's reading and the owner may correct them.

## Platform

web

## Users

- Software teams that plan and track their work on a board: the people who
  write, do and review issues. *(inferred from the product's own seed data,
  issue types and roles)*
- A company's owner and administrators, who invite people, give roles and read
  the company's activity.
- People who work through an AI app and want it to read and change issues in
  their name.

## Name

The product is called **Ladzu** and will live at **ladzu.app** (the owner,
2026-12-15). The product, the admin console and the landing all take the name
from `src/lib/brand.ts` (TAS-613). Mail, Telegram, the OAuth pages and the MCP
server's name come from the backend and may still say Taska. This file,
`DESIGN.md` and the code keep the working name.

## Product Purpose

Taska is a lightweight issue tracker: projects, a board per project, issues
that move through the project's workflow, and everything said and done about an
issue kept on the issue. Success is a team that knows what is being worked on
without asking.

## Positioning

A quiet tracker in which each project decides its own issue types and its own
workflow, and in which an AI app works on the same issues, under the same
permissions, as the person who connected it.

## Operating Context

The product is served at `taska.ozero.dev`, the API at `api.taska.ozero.dev`,
the MCP server at `mcp.taska.ozero.dev/mcp`, sign-in for apps at
`oauth.taska.ozero.dev`. There is one environment, the team's working stand;
there are no external customers yet.

## Capabilities and Constraints

- What the product can do is what `DESIGN.md` §4–§5, `docs/contract/openapi.yml`
  and `docs/ai/API-DIVERGENCE.md` say it can do. A capability that is
  mock-backed is not a capability yet. One that is in the backend and the UI but
  not confirmed on the stand may be written on the landing, and the landing is not
  announced, linked from the product or indexed until it is confirmed
  (`docs/ai/API-DIVERGENCE.md` «TAS-611»). The owner opened it by link on
  2026-12-15.
- Roles in a project: `ADMIN`, `MEMBER`, `VIEWER`.
- Priorities are Low, Medium and High. An issue type is the project's own: one
  of 7 colours, and one of 3 shapes or 8 icons. The default workflow is To Do,
  In Progress, Done; every other status is one a project added.
- The MCP server's tools read projects, boards, issues, comments and work logs,
  and, with write access, create, change, move, comment on, label, link and log
  time on issues (`mcp-server` in the backend, read at `a211ac43`).
- Prices, plans and limits are undecided and are not published.
- Not in the product, so never claimed: provider sign-in on the stand (no keys),
  restoring an archived project, keyboard dragging, real-time push, sprints,
  reports, imports, native apps, a public API reference.
- Everything the product says is in English.

## Brand Commitments

- The name «Ladzu», the rounded-square mark (`src/components/TaskaLogo.tsx`,
  `public/favicon.svg`) and the Taska cube mascot (`src/components/TaskaMascot.tsx`).
- The line already used on the link preview: “Track work with less noise.”
- The design system in `DESIGN.md`: indigo accent, Hanken Grotesk, IBM Plex Mono
  for keys and tokens, colour that carries meaning.

## Evidence on Hand

- The product itself, and its mock with authored seed data.
- None of these exist and none may be invented: customers, testimonials,
  ratings, usage numbers, uptime or speed figures, certifications, prices.

## Product Principles

1. Quiet chrome, loud content: colour says type, priority or state.
2. An action shows its result at once; the network catches up.
3. The project decides how it works; the tracker does not decide for it.
4. The interface says what the server says, including “we don’t know”.

## Accessibility & Inclusion

Everything clickable works from the keyboard with a visible focus ring,
dragging always has a button equivalent, reduced motion is respected, and both
themes are first-class (`DESIGN.md` §7).
