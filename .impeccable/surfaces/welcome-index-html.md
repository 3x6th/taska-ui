---
version: 1
slug: "welcome-index-html"
primary_target: "welcome/index.html"
related_targets: ["src/welcome/main.tsx"]
---

# Ladzu landing (`/welcome/`, TAS-611; the product was called Taska when this was written)

Scope: a public one-page site, its own app in this repository. Visitor mode: Persuade.
Audience: someone who runs or joins a software team and is choosing where its issues live. Job: see in a minute what Taska is and everything it does. Action: «Get started», which opens the product's sign-in, where an account can also be created.
Proof: the product's own parts with authored demonstration data (project Harbour, issue HRB-42). No customers, numbers, prices or quotes exist and none are invented.
Build path: code-led (no image generation spent; the design system and its components are the material).

## Direction contract

THESIS: The page is a Taska board. Reading down moves one issue from To Do to Done. Refuses the stack of feature cards under a screenshot.
OWN-WORLD: DESIGN.md's board at poster scale: neutral plane, `--surface-2` lanes, white issue cards, Hanken Grotesk 700 at 92px, meaning-only colour, one full-bleed indigo field.
STORY: Sees a live board, describes HRB-42, works on it, lets an AI app log time and send it to review, sees the rules are the project's, sees who was told. Then gets started.
FIRST VIEWPORT: 52px bar (mark, Sign in, Get started). Headline across three columns, lead and primary action in the fourth, baseline-aligned. Below, four real columns run past the fold; HRB-42 shows its transition.
FORM: workflow as the page's spine, index 3 of 7, seed 26796a7b. Signature: column heads stick and become navigation; the card crosses a lane as you scroll the transition strip.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

- Whether `/welcome/` becomes the home page for signed-out visitors, or gets a domain of its own: the owner's decision.
- Email sign-up needs the backend fix of TAS-601 on the stand (TAS-610).
