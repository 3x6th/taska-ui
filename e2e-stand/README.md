# Companies switch-over rehearsal (TAS-537)

A headless Playwright run of the companies switch-over window, against a live
gateway and an already-served, flag-on production build of the product and of
Taska Admin. It covers the backend runbook's steps 3 and 4
(`docs/b2b/native-rollout-readiness.md` in the backend repository) and TAS-537's
acceptance: two companies, one project each, two tabs that each see only their
own, a foreign id answered with 404, a removed member losing the company, an
invitation accepted by a new and by an existing account, and a password
recovery by mail.

It is **not** part of `npm run check`: it needs a real backend, real mail and
fresh accounts. The default Playwright config only looks in `e2e/`, and the
scenario's file name (`companies.rehearsal.ts`) is not a `*.spec.ts` or
`*.test.ts`, so neither Playwright's default run nor Vitest picks it up. It is
type-checked and linted with the rest.

## Running it

```sh
# every TASKA_REHEARSAL_* variable below exported first
npm run rehearsal:companies
```

Start it **only once the stand is switched** to companies (after runbook step
3). S0 checks this first: if classic `POST /auth/login` still answers 200, the
run stops there, with S0 as FAIL and no other step run, so no fresh account is
spent. The contract has no classic logout, so the classic pair that S0 got back
stays alive until it expires. It is kept out of every output.

Chromium, headless, one worker, no retries, no web server: the UI must already
be served at `TASKA_REHEARSAL_APP_URL`. Traces, videos and Playwright's failure
screenshots are off, because they would hold passwords, bearers, codes and
links; the scenario takes its own screenshots where no secret is on screen.
Those three settings do not cover the `error-context.md` that Playwright writes
when the test itself fails (a timeout or a worker crash). By default that file
carries an ARIA snapshot of an open page, typed passwords included, so the
config sets `PLAYWRIGHT_NO_COPY_PROMPT=1`, and the file then holds the error
alone.

Each run needs **fresh accounts**. FREE is granted once per owner, so the owners
of one run cannot create a FREE company in the next. S14 also leaves MEMBER's
password changed (the new one exists only in the run's memory), so MEMBER's
configured password no longer signs in after a run that reached S14.

The run writes `results.json`, `results.md` (step → result → evidence) and the
screenshots to `TASKA_REHEARSAL_OUT`. The default is `rehearsal-results/<tag>/`,
git-ignored. It is deliberately not under `test-results/`, which every default
`npm run test:e2e` or `npm run check` wipes. The rows are rewritten after every
step, so an interrupted run still leaves its table. The command exits non-zero
when any step is FAIL; SKIP alone does not fail it.

No output carries a password, bearer, code, cookie or a link with its token.
Request ids (`X-Request-Id`) are the evidence. In `results.json` and
`results.md`, addresses are named by role (`OWNER_A`, `MEMBER`, …). The
**screenshots do show addresses**: sign-in forms, member lists and the
invitation dialog have them on screen. Share the screenshots only with people
who may see the run's accounts.

## Environment

| Variable | Meaning |
| --- | --- |
| `TASKA_REHEARSAL_APP_URL` | The product's origin, e.g. `https://taska.ozero.dev`. Required — there is no default host. The build routes by the hash at base `/`. |
| `TASKA_REHEARSAL_ADMIN_URL` | Taska Admin, e.g. `https://taska.ozero.dev/admin/`. Without it S13 is SKIP. |
| `TASKA_REHEARSAL_API_URL` | The gateway base **the UI build calls**, `/api/v1` included, e.g. `https://api.taska.ozero.dev/api/v1`. The run reads the UI's own requests by this origin and path. |
| `TASKA_REHEARSAL_OWNER_A_EMAIL` / `_PASSWORD` | A confirmed account with its FREE allowance unused. |
| `TASKA_REHEARSAL_OWNER_B_EMAIL` / `_PASSWORD` | A second such account. |
| `TASKA_REHEARSAL_MEMBER_EMAIL` / `_PASSWORD` | An existing confirmed account in no company, to be invited to both. Its password is reset in S14 (the new one is kept in memory only). |
| `TASKA_REHEARSAL_INVITEE_EMAIL` / `_PASSWORD` | An address with **no** account; it registers through the invitation with this password. |
| `TASKA_REHEARSAL_ADMIN_EMAIL` / `_PASSWORD` | A GLOBAL_ADMIN whose address is enrolled for the emailed code. Without them S13 is SKIP. |
| `TASKA_REHEARSAL_RUN_TAG` | Suffix for company and project names and the issues' markers. Default: a timestamp. |
| `TASKA_REHEARSAL_MAILBOX` | `harness` or `file`, below. |
| `TASKA_REHEARSAL_ALLOWLIST_REQUEST` | Optional. Where the run writes `{"tenants":[idA,idB]}` once both companies exist. |
| `TASKA_REHEARSAL_ALLOWLIST_GATE` | Optional. The run waits (10 min at most) until this file exists and its JSON `tenants` lists both ids. With neither allowlist variable set it does not wait. |
| `TASKA_REHEARSAL_OUT` | Output directory. Default: `rehearsal-results/<tag>/`. |

### Mail

- `harness` — an owned test mailbox: `GET ${TASKA_REHEARSAL_MAILBOX_URL}/messages`
  with `X-Owned-Mailbox-Key: ${TASKA_REHEARSAL_MAILBOX_KEY}` answers
  `[{messageId, to, subject, body}]`. The run polls it for each mail (3 min at
  most) and reads every message for S12.
- `file` — the window, where a person reads the real mailboxes. When the run
  needs a mail it prints what it needs, for whom, and a file path
  `${TASKA_REHEARSAL_MAILBOX_DIR}/<tag>-<label>.txt`, and waits up to 10 min for
  that file. Paste **the whole link** for invitations and the reset (not just
  the token), and the 8-digit code for the admin sign-in. Labels:
  `invite-member-a`, `invite-member-b`, `invite-invitee-b`, `invite-invitee-a`,
  `admin-code`, `recovery-member`. S12 is SKIP in this mode.

Every mailed link's own origin is recorded and checked against
`TASKA_REHEARSAL_APP_URL`'s origin (S7, S8, S11 (a), S14). On the stand they
must be the same: a wrong `TASKA_NATIVE_JOIN_URL` or recovery `reset-url` host
fails the step. Only against a loopback gateway is a difference `LOCAL-LIMIT`,
because a local backend accepts only HTTPS link bases and mails a placeholder
origin. In either case the link is then opened exactly as mailed, its path and
query kept, on the app's origin. The run never builds a hash route by hand, so
a link whose page the host does not serve fails the step.

## Steps

| Step | What it proves |
| --- | --- |
| S0 | Classic `POST /auth/login` (with real credentials) and `POST /auth/refresh` are refused: 403 `SESSION_REQUIRED`, no `accessToken`. A 200 means the stand is still classic: the whole run stops here. |
| S1 | Owner A signs in on the web; the companies build answers with the company step. |
| S2 | Owner A creates a FREE company in the UI and lands in its Projects. The UI's own `POST /tenants` is captured — its body, `Idempotency-Key` and bearer, in memory. |
| S3 | The same request replayed — same key, same bytes — answers 202 with the same company and operation; the account still lists one company. The same body under a new key answers 409 `FREE_ELIGIBILITY_USED`. So does the UI's own second attempt, which shows its refusal (screenshot). |
| S4 | Owner B, in a separate browser, signs in and creates a FREE company. |
| S5 | Each owner creates one project and one issue whose summary carries a marker unique to the run and the company. |
| S6 | Operator gate: invitation mail goes only to allowlisted companies. |
| S7 | A invites MEMBER (an existing account) with A's project from Company › Members; the mail reaches MEMBER, its link on the app's origin; MEMBER, signed in, accepts by the link and opens company A. |
| S8 | B invites MEMBER too, who accepts in a second tab and now has two companies. B invites INVITEE (no account), who registers through the link and lands in company B. |
| S9 | MEMBER's two tabs: tab 1 holds A, tab 2 holds B, each showing only its own project and issue; the switcher moves tab 2 to A and back without touching tab 1. |
| S10 | Foreign reads, in both tabs, through the UI (project list, the «N project · Company» counter, issue search, and the other company's project id, issue id and issue key in the address) and at the API with the bearer each tab actually uses, taken from a `GET /projects` that succeeded (list, by id, context, issues, board, task-quota counter, search, issue by id and by key → 404, and the other company itself → 403 `TENANT_MISMATCH`). Each 404 sits beside the same read of the tab's own project, issue or key, which must answer 200, so the 404 is a difference the company makes. There is a check that no answer or page carries the other company's names, ids, key or marker. The same API reads with each owner's session. |
| S11 | (a) A invites INVITEE and revokes it; INVITEE's link for A is then refused in the UI. (b) A removes MEMBER from A. MEMBER's company-A bearer was captured from a `GET /projects` that succeeded and read before the removal. Still unexpired, it is now refused with 403 `PERMISSION_DENIED`, `details.code` `MEMBERSHIP_INACTIVE`: the gateway reads membership live, and removal does not revoke sessions. A 401 or another code fails. If the bearer's `exp` has passed, the row is an inconclusive FAIL ("bearer expired, rerun"), never a PASS. MEMBER's browser is cut off from the gateway from the capture until these API checks end, so the UI cannot revoke its own session first. A new company-A session is refused with 403 `MEMBERSHIP_INACTIVE`, and `GET /tenants` no longer lists A. Once the browser is reconnected, MEMBER's tab A shows the refusal on its next read, and tab B keeps working. A bearer that was not captured is a FAIL, not a SKIP; the same holds for S10's API half. |
| S12 | Harness only: every mail of the run went to one of its accounts; each invitation went to its invitee and names only its company; no mail about one company names the other's name, ids, key or marker. |
| S13 | Taska Admin: the GLOBAL_ADMIN signs in with password and the emailed code, and the console's shell is drawn. MEMBER is refused there and is mailed no code. Whether the Data section loads is recorded with every failed call: against a loopback gateway (a local stack without admin-service or trust edges to it), a failure made only of 404, 503 and bare 403 `PERMISSION_DENIED` answers is `LOCAL-LIMIT`; a refusal the gateway explains in `details.code` (such as `ADMIN_SCOPE_DENIED`), and any failure on the stand, is `FAIL`. |
| S14 | MEMBER's password recovery from the sign-in card: the mailed link (its origin checked as above), opened as mailed, sets a new password; the old one is refused and the new one signs in. A link whose page is not served (HTTP 4xx) or shows no form fails the step loudly. MEMBER keeps the new password, which only the run knew. |
| S99a, S99b | SKIP rows for the operator's own steps: re-issuing restricted PATs and reconnecting the OAuth client. |

A failing step records what it saw and the run goes on; a step whose
prerequisite failed is SKIP with the reason.

## In the window

1. Only after runbook step 3, with the flag-on app and console deployed, export the
   variables with `TASKA_REHEARSAL_MAILBOX=file` and a directory for the mail
   files, and with fresh accounts.
2. Run `npm run rehearsal:companies` and keep its output in view: it stops at
   S6 for the allowlist (add both printed company ids to
   `TASKA_NATIVE_DELIVERY_TENANTS`, and once notification-service runs with
   them write `{"tenants":["<idA>","<idB>"]}` to the gate file) and at every mail.
3. PAT re-issue and the OAuth reconnect are not driven by the script.
4. Attach `results.md` and the screenshots to the switch-over record.
