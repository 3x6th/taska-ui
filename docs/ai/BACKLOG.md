# Backlog — working memory

Things worth remembering that are not yet agreed work. Per `AGENTS.md`, this
is where a problem the agents *found* lands first — work the owner hands over
gets its story filed directly instead. A line graduates to Jira when it
survives the two tests there (it is not a mock artifact, and it duplicates
nothing already filed); that call is the orchestrator's and needs no asking.
Items graduate and get struck from here with their key beside them; items that
stop mattering get deleted with a line of why.

Sources: the three first-run review verdicts (2026-08-03) unless noted.

## Left by the review of #185 (TAS-530, 2026-12-25)

- Taska Admin: a row at the bottom edge opens its card below the fold (320×700: row ends at 686, card starts at 702).
- Taska Admin: UUIDs inside a card use the UI font, and its dates are raw ISO.
- ~~Taska Admin: when a retry of an unconfirmed request meets a version conflict, the dialog says both "Close, check the
  new values" and that the outcome is unknown. New actions stay disabled, so it is safe, but the advice misleads.~~ Filed as [TAS-626](https://jira.ozero.dev/browse/TAS-626) on 2026-12-25.
- The mock's last-company-admin check ignores another admin whose own deletion is under way; the backend discounts them.

## Publishing administrative operations (TAS-530, 2026-12-21)

- Verify the flag read and update routes from TAS-462 and the version creation and publication routes from TAS-313 and TAS-483 when the gateway publishes them. See [contract notes](API-DIVERGENCE.md).
- A shared date for applying new terms cannot be derived from publication time. Check any future subscriber-specific effective dates against the server's notification calendar.
- The accepted account deletion has an operation ID and a state. A later authoritative completion check needs a supported read for that administrative operation.

## Evidence gaps in administrative finance (TAS-517, 2026-12-21)

- For D251, the final dispute outcome does not establish whether independent paid coverage remains. A definitive answer needs a server result at a known time.
- For D246, a late return reference may have no corresponding list entry. Preserve the reference. Expose the settlement state before promising a tracking link.
- Bank receipts can lack invoice and company links. No single history endpoint returns all administrative decisions. See [the finance contract notes](API-DIVERGENCE.md).

## Left by the review of #182 and #183 (TAS-511, TAS-517, 2026-12-22)

- Grants: the focus ring is clipped at the edge of `.admin-grant-list` (`margin-inline: -4px; padding-inline: 4px`).
- Grants: `denied()` in `AdminGrantsSection.tsx` says "Nothing was changed" even when the refused request was a retry of one whose outcome is unknown.
- Finance: after a lost response the dialog says the same thing twice, in the paragraph and in the note.
- Finance: the record card shows raw field names and times; loading is text and the empty queue says so twice.

## Left by the review of #184 (TAS-521, 2026-12-22)

- On phones the platform-access mode shows only on the board, in the profile menu and in the title. Projects and the company pages need the marker too (§4.34).
- Plan and Notifications in a non-member company offer "Try again" for a refusal that a retry cannot change. Waits for TAS-618.
- Browser Back from a company to the directory returns to the top; every return re-reads all loaded pages, each one an audit row (`staleTime: 0`).
- A retry after a failed first read leaves focus on "Load more companies" below the rows: give the two buttons different `key`s.
- A late page takes focus back from a reader who has moved on. The house rule in §4.9, so change it for every pager together or not at all.
- The mock lets an administrator read the activity of a company that is not `ACTIVE`; the backend answers `INVALID_STATE`.

## Left by the review of #187 (TAS-620, 2026-12-25)

- Refund request: if the connection drops while the history of a refused request is being checked, the offline text still
  says "retry the same request", though only the check is offered.
- Backend ask, contract only: `RefundRequestDto.reason` does not say that control characters, line breaks included, are
  refused.
- The never-opened company card still reads every refund page (`CreationPaySlot.tsx`); `listRefunds` now takes
  `?invoiceId=`, so that compensation (TAS-514) can go.
- `getCheckout` refused with `OWNER_REQUIRED` does not hide Billing by itself; the invoice read polled beside it does.

## Left by the review of #186 (TAS-619, 2026-12-25)

- The mock hook `billingProfileNotConfigured` affects only PUT; on the server GET then answers `policyUnavailable: true`.

- Backend ask, contract only: `OWNERSHIP_TRANSFER_PENDING` is missing from `ErrorCodeDto` and from the 409 of GET and
  PUT `/billing/profile`.
- The mock issues an invoice with a made-up buyer when the company has no saved one (`buyerOf(tenant)`); the server
  answers `BILLING_PROFILE_REQUIRED`.
- A saved country code `UK` reads as "United Kingdom" in the view: `Intl.DisplayNames` resolves the alias.
- If the one-recheck rule of `billingAccess.ts` is ever removed, its tests hang instead of failing.

## Left by the review of #181 (TAS-506, 2026-12-25)

- `/company/delete` opened for a company that is already `DELETING` says deletion is not allowed by the current
  permissions. It should say the company is being deleted.
- After a 409 conflict, a second press of "Delete company" stops at the permission check and replaces the conflict
  text with "Company deletion was not accepted". Nothing is sent.

## Conscious decisions to revisit

- ~~Native signup accepted three requests without delivering activation mail during TAS-537.~~ Filed as [TAS-601](https://jira.ozero.dev/browse/TAS-601) on 2026-12-14. See API-DIVERGENCE.md.

- ~~**Existing TAS-145 pending pin is stale (observed during TAS-387, 2026-10-23)**~~ —
  **closed by TAS-149** the same day: #155 merged (`ed064ade`) and the extract was deleted.

- ~~**`VITE_TASKA_ASSUME_PROJECT_ADMIN=true` is a deploy variable.** Every
  signed-in user gets the ADMIN surface of the UI. Accepted by the owner while
  the stand has no external users; falls away with TAS-137. Until then, no
  passing permission check proves role gating works.~~ **Fell away 2026-09-16
  in [TAS-224](https://jira.ozero.dev/browse/TAS-224).** TAS-137 deployed, and
  the flag was removed from the code, the workflow, `.env.example`, the README
  and the repository variable. Each reader now gets the role the gateway
  reports.
- **The single stand is dev and prod at once.** Mock-backed features deploy so
  the team can click them; that is the point of the stand, not a risk.

## Frontend, needs a story when its turn comes

- ~~**The live `og:url` and `og:image` point at `https://3x6th.github.io/taska-ui/…`**~~ — fixed in TAS-611:
  `deploy-pages.yml` passes `VITE_SITE_URL`, `https://taska.ozero.dev/` unless the repository variable says otherwise,
  and the README says what the workflow sets.
- **Seven `TaskaApi` reads have no screen caller since TAS-202:** `getMembership`,
  `getProject`, `listProjectLabels`, `listIssues`, `listIssueLinks`,
  `listIssueLabels`, `listIssueWatchers` — delete together (about 140 test call
  sites: 112 in `MockTaskaApi.test.ts`, 22 in `RestTaskaApi.test.ts`, 6 in `members.test.ts`;
  `api.listIssues(` alone is 51). The first three were
  kept after TAS-251 so that the switch to `/context` (backend #169, deployed
  2026-10-12) stayed reversible (`release-reviewer`, 2026-10-10; the board's
  confirming read on a context 403/404 was removed as a compensation). A
  fourth, `getWorkflow`, went earlier:
  [TAS-263](https://jira.ozero.dev/browse/TAS-263) (`aac71ed`) deleted it from
  `TaskaApi`, the mock and rest.
- **`AdminSectionPlaceholder` and its generic route are unused** since TAS-251
  replaced the Audit stand-in. Delete, or keep for the next section — a call
  for whoever adds one.
- **The audit table lacks the scroll fade Users and Events have** (TAS-251,
  builder's own note).
- ~~**`pr-155-TAS-145.yml` is stale**~~ — **closed by TAS-149** on 2026-10-23: #155 merged
  (`ed064ade`), the extract was deleted and the dialog re-read against the merged Java.
- ~~**Backend ask, not filed yet: issue-service creates an issue of a type the
  project does not allow.**~~ — **graduated to
  [TAS-386](https://jira.ozero.dev/browse/TAS-386)** on 2026-10-22 (the issue type
  becomes an open key checked against the project's type registry, TAS-385). `IssueServiceImpl.createIssue` (develop `fa90b51`,
  with backend #169 merged) checks only the role and saves any `issueType`; nothing in
  issue-service reads `allowedIssueTypes`, which only project-service uses, for
  the context. The result is an issue with no workflow. Service change: read the
  project's allowed types over a project-service rpc beside
  `getProjectKeyInternal` and answer `INVALID_ARGUMENT`. The UI never offers such
  a type; the mock refuses it as the intended rule (`api-contract-guard`,
  TAS-251, 2026-10-10). File under TAS-210 when TAS-212 lands.
- ~~**Backend, latent: the workflow list and create ignore `allowedIssueTypes`
  too**~~ — **graduated to [TAS-386](https://jira.ozero.dev/browse/TAS-386)** on
  2026-10-22 (ListProjectWorkflows and CreateWorkflow take the project's types from
  the registry). (#208 at `9a04e99`, `ProjectWorkflowListService.java:52`). The list
  iterates TASK, BUG, STORY whatever the project allows, and create binds any of
  them. Latent because nothing writes `allowedIssueTypes` today. The Workflow
  surface (TAS-382) shows the list as sent and does not intersect it with the
  context. Preferred fix (`api-contract-guard`): workflow-service's existing
  `CheckProjectMemberRole` call also returns the allowed types. Same filing
  moment as the line above; noted on TAS-381 on 2026-10-21.
- **No dictionary for workflow status categories.** The Workflow surface
  (TAS-382) offers the categories found in the list's own statuses rather than a
  literal union. Ask: `/meta` gains `statusCategories`, gateway-only, beside the
  existing pairs (`MetaServiceImpl.java:38-44`), TAS-217's line.
- **Comment Edit/Delete links are under the 28×28 clickable minimum** (§1, §7):
  `.comment-actions .link-button` measures about 32×19 in the Comments section.
  Found by `art-director` on TAS-251, where the Work log copy of it was fixed;
  the Comments one predates the story.
- **Work log polish left after `art-director` approved TAS-251** (2026-10-10):
  Edit measures 27.9×28 — add `min-width: 28px` to
  `.issue-worklogs .comment-actions .link-button`; "Log work" carries
  `aria-disabled` with no visual state — `opacity: .58` as the members "Add"
  (cursor unchanged, the click shows the validation); the actions are 28 tall
  on phone where §7 asks 44 for touch, the gap DESIGN.md already records.
- **The build warns about a chunk over 500 kB** — present on TAS-251's builds,
  not attributed to it or to anything earlier yet.
- ~~**Worklogs and time tracking exist in issue-service and nowhere a browser can
  reach**~~ — built mock-first in TAS-251 against backend PR #178. (found 2026-09-28 on TAS-243's sweep of backend `1cfe4d7..5a8d805`).
  Backend TAS-117 (`ff91a10`, PR #158) added worklogs as gRPC only; the gateway
  route is [TAS-118](https://jira.ozero.dev/browse/TAS-118), `To Do`, and the
  contract has no worklog path. Probed without a token: `GET
  /api/v1/issues/not-a-uuid/worklogs` → `404 "No static resource"`, not the
  `400` a mapped route gives. Nothing to connect yet; a mock-first UI is a new
  feature rather than a switch-over, so it waits for its own story. The same
  merge adds `WORKLOG_ADDED/UPDATED/DELETED` events, which notification-service
  does not turn into notifications yet.
- **`refused` and `rejected` open as near-synonyms in the admin write dialog**
  (`art-director`, 2026-09-08, TAS-196 verdict). "The server refused this."
  against "The gateway would not accept this request." — both resolve on their
  second clause, so a reader gets there, but the first four words do no work.
  Proposed wording for `rejected`, which names the stage rather than repeating
  the verdict: "The gateway read this request and would not take it." Declined
  inside TAS-196 on purpose — that story removes a sentence, and rewriting a
  neighbouring one in the same diff makes the removal harder to review, not
  easier. `refused` itself needs no change; TAS-196 did fix its *subject*, which
  named the account being blocked where it meant the reader.
- **A refetch can still remove a row from under a focused control, with no write
  involved** (`art-director` / `release-reviewer`, 2026-09-08, TAS-194). The
  retry half of this is **done**: a rescue now restores focus to the list when a
  late answer's refetch removes the trigger focus was sitting on, and only then,
  so it cannot steal from an operator who moved. What is left is the wider case,
  which no write reaches. **Updated 2026-10-24 (TAS-202):** focus return now
  re-reads only failed queries (`createQueryClient()` in `src/lib/queryClient.ts`),
  measured in `src/screens/ScreenRequests.test.tsx` — 0 requests on the happy path.
  What remains: a failed read's refetch on return, and write invalidations, can
  still drop a row under a focused control. **The configuration half graduated to
  [TAS-202](https://jira.ozero.dev/browse/TAS-202) on 2026-09-09** — that story
  turns the refetch off globally, because the same line multiplies a
  twenty-seven-request fan-out on the projects screen. This entry stays open for
  the residue: turning the refetch off makes the focus loss rarer without making
  it wrong, and any write's own invalidation can still do it, so TAS-202 owes a
  re-measurement here rather than a closure. The sentence this replaces said the
  fix "belongs to the section"; it is global, which is why it left.

  **Why no e2e pins the retry half, stated as the measurement rather than as an
  impossibility.** `MockTaskaApi`'s `wait(value, 140)` is a hard-coded literal
  with no latency knob, so a spec must win a 140ms race. It is not unwinnable —
  the art director won it six times out of six, two themes, two viewports — it is
  unwinnable *reliably on shared CI*, and a spec that gets skipped in three
  months is worse than none because it looks like coverage. The enabling change
  is a latency knob on `wait`, not the spec. **Seven mutants dying in jsdom against six
  tests, six of them to a test of their own**, is the coverage that exists — the
  count grew twice while this entry was being written, which is its own small
  argument for quoting a sweep rather than a memory. That it is jsdom is the
  honest limit, and jsdom does exercise the one thing at issue: the ordering
  between React's commit and query-core's notification.

  An earlier version of this entry said the case was "not reproducible on the
  mock". It is: `MockTaskaStore.retryOutboxEvent` mutates synchronously and the
  answer lands 140ms later. Saying "we cannot test this" in a durable document is
  how a filed item becomes a closed door — and this file spent the same week
  criticising `API-DIVERGENCE.md` for a claim of exactly that shape.
- **Six icon buttons name themselves with `title` alone** (`art-director`,
  2026-09-08, TAS-194 — widened from one site to the set it found). TAS-194 fixed
  the pattern inside `Modal`; `title` is the weakest source in the
  accessible-name order and DESIGN.md §7 states the rule outright — «Иконки-кнопки
  без текста — обязателен `aria-label`». The rest:
  `BoardScreen.tsx:435` "Back to projects", `:542` "Manage labels", `:799`
  "Create issue", `:1121` "Delete", `:1124` "Close", and
  ~~`NotificationsBell.tsx:109` "Notifications" — which §7 additionally wants
  carrying the unread count in its label, already an open item in that section's
  recorded gaps.~~ The bell is done: TAS-243 gave it an `aria-label` carrying
  the server's unread count ("Notifications, 3 unread"). Five remain. Fix them as a set: an entry naming only `:1124` would authorise
  a change that leaves the button three pixels away from it still broken.
  `ThemeToggle.tsx:8` already ships the `aria-label` + matching `title` pair, so
  this is an in-repo precedent rather than a reading of the spec.
- **§4.1 documents a disabled recipe the product does not use**
  (`art-director`, 2026-09-09, TAS-193 verdict). §4.1 says `opacity: .5` and
  `pointer-events: none`; `styles.css:108` ships `opacity: .58` and
  `cursor: not-allowed`, and every disabled control in the product follows the
  code. TAS-193's new rule copies the code and its comment calls that
  "`button:disabled`'s own recipe" — correctly, but the document outranks the
  code, so it is the document that is wrong. One line in §4.1 rather than a
  product-wide restyle.
- **The read-error slot in the watchers section has no live region, deliberately**
  (`art-director`, 2026-09-09, TAS-193). Giving it one would be a *second*
  region in the block and would mount with its content — the shape §7's TAS-179
  entry already records as a defect. So a read failure is visible and not
  announced. Recorded rather than fixed, because fixing it properly means giving
  the panel one region for all its sections, which is a bigger change than any
  one section should make.
- **Optimistic removal reflows a list under the cursor, in four panel sections**
  (`release-reviewer`, 2026-09-08, TAS-193 verdict). `onMutate` filters the row
  out, the list closes the gap within a frame, and the next row's control arrives
  under the pointer before the second click of an ordinary double-click.
  Measured on watchers before the fix: **three watchers to one** at 120, 200 and
  350ms between clicks — two real `DELETE`s, no confirmation, no undo, nothing
  said. Labels, links and attachments share the shape (`removeLabel` at
  `BoardScreen.tsx:1860` is the same code).

  TAS-193 narrowed it for watchers by keeping the row mounted, `is-pending`, and
  deferring the filter to `onSuccess`: 120ms now costs one row. **200 and 350ms
  still cost two**, and that residual is the server's own latency — once the
  `DELETE` answers, the list reflows honestly and a later press lands on the
  neighbour legitimately. Closing it needs undo, a confirmation, or holding the
  layout until the pointer leaves, which is a product decision rather than a
  component one, and it should be taken for all four sections at once rather
  than four times.
- **`watcherFailureText`'s fallback cannot render against any implementation**
  (`frontend-builder`, 2026-09-09, TAS-193). It returns the server's message
  whenever there is one, and no client ships an error without one:
  `RestTaskaApi` falls back to `Request failed with {status}`, and
  `MockApiError`'s constructor requires a string across fifty call sites, none
  of them empty. So two of the three watcher sentences, and the "only a project
  admin" 403 sentence beside them, can only render for a message-less error
  nothing constructs — only the `removed: false` notice, which bypasses the
  helper, reaches a browser. This is the mirror of the `gatewayWords` dead
  branch already documented in `WatcherNoteDetail`, and it is one question, not
  two: what a notice helper should do when the server's words are the whole
  message. A design call about the helper rather than a wording fix in one
  section.
- **A third word for one state, just outside the watchers section**
  (`frontend-builder`, 2026-09-09, TAS-193). TAS-193 unified "Unnamed member"
  and "Unknown" inside its own section; the assignee chip says **"User"** for a
  member with no user summary — same condition, third word, one panel. Worth
  doing when the panel's naming is next opened, and worth doing as a set: per
  the contract note in `API-DIVERGENCE.md`, this state is the DTO's default
  rather than an edge, so whichever word wins will be the one most readers see
  if the member read ever ships as written.

  **And the word is only half of it** (`art-director`, 2026-09-09). The same
  surfaces announce "Unassigned" beside whatever word they print, because they
  pass no `label` to `Avatar`: `AssigneeChip` computes as "Unassigned User" and
  the None chip as "Unassigned None", while the reporter line and the comment
  byline sit beside "Unknown" with the same silent dashed circle. That is the
  defect TAS-193 closed in the watcher row, three more times over. One `label`
  prop each. Fix the word and the announcement together, or the next pass mends
  the visible half and leaves the audible one.
- **The mock states a watcher count and imposes an order the contract does not
  promise** (`api-contract-guard`, 2026-09-09, TAS-193 verdict).
  `totalCount: watchers.length` means the mock always answers with a count, so
  the `null` branch the UI carefully protects is reachable only in `rest` mode
  and in unit tests — worth knowing when reading an e2e run as evidence. And
  `.sort(byCreatedAt)` gives an ascending order the gateway does not guarantee,
  the same shape already recorded for attachment lists after TAS-190. Nothing in
  the UI depends on the order, so this is a note rather than work.
  **Out of date since TAS-246** (`api-contract-guard`, TAS-246 pass 1). Both
  server routes now order watchers `created_at DESC` (read at develop
  `60d62ee`), so the mock's ascending sort now disagrees with an order the
  server does impose, though the contract still promises none. On the details
  read the client
  now answers `totalCount: null` in both modes (pass 2), so the count half no
  longer applies there.
- **The watcher writes are asymmetric: `removed` exists, `added` does not**
  (`frontend-builder`, 2026-09-08, TAS-193). `UnwatchIssueResponseDto` carries
  `removed: boolean`, so an unwatch that found nothing can be reported honestly.
  `WatchIssueResponseDto` has no counterpart, so a second watch is
  indistinguishable from a first and the mock is idempotent on that reading. A
  contract asymmetry rather than ours; worth raising with the backend when
  something else on that surface moves.
- **The watcher picker outweighs the control the section exists for**
  (`art-director`, 2026-09-08, TAS-193 verdict). The heaviest object in a block
  whose stated point is that watching is what *any* reader can do is a
  full-width `--surface-2` slab only a project ADMIN can use, sitting between
  the toggle and the list — 63px of the block's 259. On the stand, where
  `VITE_TASKA_ASSUME_PROJECT_ADMIN` showed it to everyone, every reader paid it;
  since TAS-224 only a project ADMIN does.
  Collapsing it behind a compact "Add a watcher" button that reveals the select
  would recover the space and demote an ADMIN control below the reader's.
  Explicitly taste, not a defect; the section order matches labels and links and
  is not what is being questioned.
- **"Am I watching" is derived from the list, because the contract has no
  per-user read** (`frontend-builder`, 2026-09-08, TAS-193). There is no
  `GET .../watchers/me`, so the toggle's state comes from finding yourself in
  the list — correct exactly as long as the list is complete. And it has no
  paging parameter at all, so if the server ever truncated it, the truncation
  would be both undetectable and unpageable, and the toggle would quietly read
  "not watching" for someone who is. Not observed; recorded because the
  mechanism has no way to notice.
- **Watching produces no journal entry and no notification this build can name**
  (`frontend-builder`, 2026-09-08, TAS-193). `IssueEventType` and
  `NotificationType` in `src/domain/types.ts` have no watcher member, so the
  watch writes deliberately do **not** invalidate the issue query — doing so
  would assert the server journalled something it never mentions — and no copy
  promises a notification. The backend's TAS-123 is the story that would make
  watchers mean something; until it lands, watching is a list membership and
  nothing else, which the UI should keep not over-promising.
- **The two watcher notice tones have no browser evidence and cannot get any
  from the mock UI** (`frontend-builder`, 2026-09-08, TAS-193). The
  `removed: false` info line and the ADMIN 403 line are proven in jsdom only:
  the UI keeps the toggle in sync with the list, so an unwatch never finds
  nothing to remove, and the mock's Anna is ADMIN, so the ADMIN routes never
  refuse her. Reachable against a real gateway with a second client, or by
  adding a mock trigger of the `MOCK_ATTACHMENT_TRIGGERS` kind — which TAS-193
  did not build, because the story did not ask for it.

  **One correction to how this was first written** (`art-director`, 2026-09-09):
  it said real evidence needs "a gateway that refuses". That is stronger than
  this repository's own record. `DESIGN.md` §4.21 states that the stand runs
  `VITE_TASKA_ASSUME_PROJECT_ADMIN`, which shows the ADMIN controls to everyone
  **precisely so that a 403 is reachable by ordinary clicking** — so what is
  missing is a run against the stand, not a special gateway. **No longer true
  since TAS-224:** the flag is gone, the controls follow the real role, and a
  403 on the stand now needs a role that changed between the read and the click. The screenshots
  that exist for these tones are the stylesheet drawn onto the live document
  (the `admin-console.spec.ts` technique, labelled as such in the script and the
  spec), which covers the colour and type of a line whose recipe is shared by
  selector with one the admin console renders for real. A thin, correctly
  labelled gap — and thinner than the first version of this line implied.
- **The Users section announces a name, and two accounts can share one**
  (`art-director`, 2026-09-08, TAS-194 verdict). `AdminUsersSection.tsx:341`
  announces `${personLabel(user)} is now ${status}.`, and `personLabel` prefers
  `displayName` — so two accounts with the same display name, ordinary in any
  real directory, produce a byte-identical confirmation, and a `role="status"`
  whose text does not change is not re-announced. **Exactly the defect TAS-194
  fixed in Events, one heading away and already shipped.** The row already
  carries the unique email (the `@login` this line first named left with
  TAS-389), so the fix is the same shape: put the distinguishing token in the
  sentence. Out of TAS-194's scope; filed so the
  lesson does not stay local to Events.
- **Neither live region is ever cleared, so two identical announcements are
  heard once** (`art-director`, 2026-09-08). This is the residue TAS-194's fix
  does not reach: naming the event makes *different* events distinguishable, and
  a genuine repeat — retry a row, the server answers with a status that keeps it
  retryable, retry the same row again — still produces the same string and the
  same silence. `AdminScreen.test.tsx` pins that state as supported. Related and
  worth amending together: the existing entry saying `role="status"` never being
  cleared is "harmless to a screen reader, which announces the *change*" — TAS-194
  falsified the comfortable half of that sentence, and it should say so.
- **A comment gives the wrong reason for a right decision** (`art-director`,
  2026-09-08, TAS-194 verdict). `PrimaryKeyCell` justifies its single template
  string by "the accessible name is assembled from the nodes" — but the button
  carries an explicit `aria-label={`Copy ${value}`}`, so the content plays no
  part in the name. The concatenation is right; the stated reason is not.
- **A pagination test races its own clamp** (`frontend-builder`, 2026-09-08,
  seen once in five full runs during TAS-194). `AdminScreen.test.tsx`'s "lands on
  the last page when the address names one past the end" asserts
  `lastRowsQuery()?.page` as soon as the heading appears, without waiting for the
  clamp's follow-up request — `expected 999 to be 2`. In the Data section's
  pagination, untouched by TAS-194, and it passed on the clean tree and in three
  consecutive runs after. A flake in the test, not in the product, but a flake
  that will be blamed on whatever diff is open when it next fires.
- **The mock checks the retry reason before the uuid; the gateway does the
  opposite** (`frontend-builder`, 2026-09-08, TAS-194). Measured on the deployed
  gateway: a malformed uuid is refused **before** auth (`400 "Invalid request
  parameters"`), a blank reason **after** it (`401`) — path arguments bind before
  the handler's `Mono<…RequestDto>` is subscribed inside the security executor.
  The mock refuses the reason first. Reachable only by a call malformed in both
  ways at once, which no UI path can produce, and the comment now states the
  real order instead of hiding it behind a false mechanism. Two other mock sites
  carry the same shape; change all three together or none.
- **The overflow fade is painted behind the table, so an opaque row covers it**
  (`frontend-builder`, 2026-09-08, TAS-194). Inherited from the Users recipe and
  not new — but the Problems list flashes a row on every successful write, so
  the affordance is hidden on exactly the row that just changed, for the two
  seconds someone is most likely to be looking at it. Hover does the same.
  Whoever revisits the recipe should decide whether the band belongs above the
  rows rather than beneath them.
- **One e2e assertion is the only thing keeping the board and the server in
  agreement after a retry** (`release-reviewer`, 2026-09-08, TAS-194). Removing
  `queryClient.invalidateQueries` survived the entire unit suite — 74 of 74
  passed — and was killed only by `e2e/admin-events.spec.ts`'s
  `toHaveCount(before - 1)`. **Superseded inside the same story**: the dismissal
  tests added for the focus guard count summary reads directly, so the mutant now
  dies in the unit suite too. Kept because the lesson outlived its instance — a
  write's agreement with the server can rest on one assertion in the slowest
  suite, and nothing announces when it does.
- **The audit-after-commit ordering has no watcher** (`release-reviewer`,
  2026-09-08, TAS-194). The retry dialog's most important sentences — which arms
  may report a write that actually landed — are derived from the order of
  operations in `completeRetry` on a moving `develop`, and the contract states
  none of it. TAS-200 covers the threshold half of that exposure; this half is
  covered by nothing. A backend change to that ordering would silently make the
  dialog's wording wrong, and nothing here would notice. **Still open after
  TAS-263:** backend PR #195 (TAS-200) delivers the threshold half — a required
  `retryable` on each problem row and the rule stated on the retry route — and
  says nothing about the ordering. It merged as `447a7ed` and deployed
  2026-10-19; the problematic summary carries `retryable` on every event
  (probed, `c28ef6d3-83df-48fb-a4af-821cdc731ea9`). The ordering half is
  unchanged.
- **`userWriteFailure` now serves two sections and is named for one**
  (`frontend-builder`, 2026-09-08, TAS-194). The outbox retry dialog imports it
  from `src/admin/users.ts` rather than copying it, which is right — its
  ordering reasoning (`isConflict` before the 4xx arm, because
  `FAILED_PRECONDITION` arrives on a 400) is the exact subtlety the retry's most
  common refusal depends on, and two copies would be two chances to drift. But
  the name now under-describes it, and so does its home. Renaming and moving it
  under an Events story would be widening that story at merge time; it wants its
  own small pass.
- ~~**The Retry column is off the right edge on a phone with no fade
  affordance.**~~ **Withdrawn the same day it was written — the art director
  blocked on it and was right.** This line argued the Problems table was already
  wide enough to scroll and already had an off-screen chevron, so the affordance
  could wait. §5.8 pre-empts that argument in the same paragraph that states the
  recipe: «там за краем список, а не контрол, и цена ошибки другая». This story
  put the section's **only write** behind that edge, so the class of the problem
  changed. And it is not a phone issue: measured at **1440**, one of the three
  verified viewports, the table now overflows its container by 28px where it fit
  exactly before, and what falls off is the chevron that opens the row. Fixed
  inside TAS-194 by scoping the Users `max-width` and sharing the existing
  three-layer background with the Events plane — one recipe, two callers.
- **`main.page-shell` overflows with `overflow: hidden` at short viewports, so
  content goes off with no way back** (`frontend-builder`, 2026-09-08, TAS-194 —
  found while refusing to write a docblock note whose premises measured false).
  At **844×390** — a phone in landscape, and outside the three viewports the gate
  checks — the admin plane overflows `main.page-shell` by 47px. That box is
  `overflow: hidden`, and the document's `scrollHeight` equals its `clientHeight`
  at every viewport, so the shell never scrolls for a user: no scrollbar, no
  wheel path, and the section header stays off screen until a resize or a route
  change. The Problems list is squeezed to its **2px** floor there and sits
  entirely below the fold.

  Two things this makes concrete for whoever takes it. The box is
  programmatically scrollable while being user-unscrollable, which is why
  `focus()` can move it and a person cannot move it back — so any "just add
  `preventScroll`" fix is wrong here: it would park focus somewhere unreachable
  instead of somewhere merely surprising. And the growth path is not the counts
  matrix: `.admin-events-list` is `flex: 0 1 auto` and absorbs rows into its own
  overflow — measured clean at +10 rows — the shell only takes it once that
  block hits its floor. **Two separate numbers, and an earlier version of this
  line ran them together:** the floor is reached at +20 rows at 1440×900 (shell
  delta 93), +30 at 1920×1080, +20 at 390×844 — while +40 is merely where the
  693px figure was measured, not where the floor is. Measured clean at 1440×760,
  1440×700, 1280×620, 1024×560 and 390×500; failing at 844×390 with the ordinary
  seed.

  **The docblock note added in TAS-194 is a mitigation, not a fix.** It points
  the next reader at the layout rather than at `preventScroll`, which is worth
  having, and does nothing at all for an operator who meets this.
- **The shared `Modal` cannot scroll, so a tall failure arm can put its primary
  button below the viewport** (`art-director`, 2026-09-08, TAS-194). Measured on
  a `PROCESSING` row at 390×844 with the `server` arm's prose: modal 781px tall,
  top 93, primary button bottom at **857** against an `innerHeight` of 844.
  `.modal-layer` is `position: fixed` with `overflow: visible` and no
  `padding-bottom`, `.modal` is `overflow: hidden`, and nothing on the page
  scrolls. Nobody is trapped — Cancel, the header ✕ and the backdrop are all
  reachable, and `⌘/Ctrl+Enter` submits. **Two corrections to an earlier version
  of this line, one in each direction.** It said the pointer route does not
  exist; measured again at 390×844 the primary button's bottom is 852.7 against
  844, so 25 of its 34px are visible and hit-testable — clipped, not absent. And
  it understated the real case: a phone's *visual* viewport is 60–100px shorter
  than the emulated 844 while the dialog's `padding-top: 11vh` is measured
  against the large viewport, so on a real device the button does go away. Two
  facts worth carrying: the Users dialog with its longest arm ends at 703 and
  does not overflow, so the shared component's missing `overflow-y` is reachable
  **only** through this dialog today; and shortening the `PROCESSING` warning
  bought 37px, which is what turned "unreachable" into "clipped".
  **And the fix is smaller than "pre-existing" suggests** (`frontend-builder`,
  2026-09-08): `.modal` is `overflow: hidden` with `width: 480px` and **no
  `max-height` at all** (`styles.css:4970`), inside a fixed `.modal-layer` with
  `padding-top: 11vh`. A `max-height` plus `overflow-y: auto` on the body is a
  contained change to a box we own — not the layout redesign the neighbouring
  `main.page-shell` item needs. The builder argued for taking it inside TAS-194
  on the grounds that this story's own dialog is what reaches it; deferred
  anyway, because it touches a component three other dialogs use and the art
  director scoped it out on purpose. That is a sequencing call, not a
  disagreement about the defect.
  Pre-existing in the shared component;
  TAS-194 is simply the story that built the tallest dialog in the product and
  so made the arm reachable. `overflow-y: auto` plus `padding-bottom: 11vh` on
  `.modal-layer` is the fix, and it belongs to whoever owns `Modal` rather than
  to an Events story.
- **`--fg-3` measures 2.54 / 2.60 on a flashed row**, for the `—` null mark
  (`frontend-builder`, 2026-09-08, TAS-194). Pre-existing and not caused by the
  flash: it is already 3.14 / 3.05 on plain `--surface`, under §7's floor, and
  the Users table has flashed the same dash since TAS-186. Belongs to the
  `--fg-3` pass this file already asks for rather than to a spot fix.
- **`RestIssue` tells the truth about seven fields and lies about the rest**
  (`api-contract-guard`, 2026-09-08, TAS-195 re-verdict). It is
  `Omit<Issue, seven fields> & { those seven restated optional }`, so the type
  already promises the other thirteen are guaranteed while the deployed spec
  types every one of them `["string","null"]` with no `required` block. TAS-195
  added `description` to the restated block, which makes the type wrong about
  twelve instead of thirteen. Making it systematically partial — so `toIssue`
  has to justify every field it passes through — is the change that would have
  caught the render-path hazard in [TAS-173](https://jira.ozero.dev/browse/TAS-173)
  at compile time instead of leaving it to a reviewer. Its own story, not a line
  in someone else's.
- ~~**Nothing in `src` is an error boundary, and the gateway declares every issue
  field nullable**~~ **Built in [TAS-173](https://jira.ozero.dev/browse/TAS-173)
  (2026-10-19):** error boundaries on the app, the issue panel and every card and
  search hit (DESIGN.md §5.6); an issue whose status matches no column is drawn
  in the "Other statuses" group, so "X of Y" counts what is drawn (§4.9, §5.4).
  The history below stays as written. (`release-reviewer`, 2026-09-08, TAS-195 verdict). The
  deployed gateway's own generated spec — `https://api.taska.ozero.dev/v3/api-docs`,
  public, no token — types every property of `IssueResponseDto` as
  `["string","null"]` with no `required` block. `status` is the one that matters
  and the one TAS-195 deliberately did **not** default: a card given an invented
  status would be placed in a column it does not belong to, which is worse than
  a card that does not appear. Today a `null` status makes the card vanish from
  its column while still being counted, so the board reads "10 of 10" and draws
  nine. The honest fix is a visible one — count what is drawn, or surface the
  row as unplaceable — and it is a product decision, not a mapper default.
  Separately: `grep` finds no `ErrorBoundary`, `componentDidCatch` or
  `getDerivedStateFromError` anywhere in `src`, so any render-time throw blanks
  the whole application rather than one panel. That is what sets the scale of
  [TAS-173](https://jira.ozero.dev/browse/TAS-173), where an unrecognised
  `issueType` or `priority` throws on the first paint of every card. **That
  story stood in `Done` with none of its acceptance criteria met** — no helper,
  no error boundary, no tests, and the unguarded lookups still in place at seven
  sites rather than the six it lists. Found 2026-09-08 while filing a duplicate
  for the same defect; the duplicate was closed and TAS-173 returned to `To Do`.
  Worth knowing as a class: a story can be `Done` in Jira and absent from the
  code, and neither the ledger nor a green gate will say so — `git log --grep`
  on the key is the cheap check.

  Note what this line first claimed and got wrong, because the correction is the
  useful part: the `null` description TAS-195 defaulted at the mapper is **not**
  the app-blanking case. The board's filter reads `summary` before `description`,
  and `summary` is undefined on the same bare row — so a row that could reach
  that filter without a description would already have thrown one field earlier.
  The default is right for a duller reason the release reviewer supplied:
  `PUT /issues/{issueId}` is a full replace and `UpdateIssueRequestDto` requires
  `description`, so an undefined one would go out as a missing required key.
  Since TAS-246 the client writes through `PATCH` and that reason is gone. The
  default stays because `""` is how the UI spells an empty description.
- **Two ways to prove a rest-mode claim without a credential**
  (`release-reviewer`, 2026-09-08, TAS-195 verdict). TAS-195 could not produce
  the evidence that would have settled it best — a network trace showing one
  list request and no detail burst — because the dev server needs a sign-in and
  the agent may not enter a password. Two routes around that, neither taken:
  (a) a component test rendering `BoardScreen` against a real `RestTaskaApi`
  over a stubbed `fetch` seeded with a list body, asserting cards land in
  columns with chips **and** that no stubbed URL matches `/issues/{id}` —
  `BoardScreen.test.tsx` already renders the board against a stub API, so this
  is a small delta and proves the one link nothing currently proves, that a list
  *response body* draws a board; (b) a second Playwright project with
  `VITE_TASKA_API_MODE: "rest"` and `page.route` fixtures for login and list,
  which needs a second `webServer` entry in `playwright.config.ts` and produces
  exactly the trace. (b) is worth a story — it unblocks every future rest-mode
  claim, not just this one.
- **`UserProfileMenu.tsx` calls `.toLowerCase()` on a contract-optional field**
  (`api-contract-guard`, 2026-09-08, TAS-196 re-verdict). `user.status` builds a
  class name at `src/components/UserProfileMenu.tsx:108`, but
  `ValidateAccessTokenResponseDto` has no `required` block, so `status` is
  optional by contract and an absent one throws in the render. `statusLabel`
  beside it is properly defensive; the class name is not. `?? ""` is the whole
  fix. Confidence that the gateway always sends it is high — it builds
  `GatewayUserContext` with a proto zero sink — which is why this is a line here
  and not a story. Pre-existing, outside TAS-196's diff.
- **`AdminError.tsx:31` carries the same clause the write dialog just had fixed**
  (`frontend-builder`, 2026-09-08, TAS-196). "Either this account is not a global
  admin as far as the gateway is concerned, or the table is not one it will
  serve." There the subject is unambiguous — a table read, the reader's own
  account, no third party named on screen — so the defect TAS-196 fixed in
  `AdminUserActionModal` does not apply. Worth one pass if the two sentences
  should read alike; not a correctness item.
- **Do not make the server's verbatim line conditional** in
  `AdminUserActionModal` (`art-director`, 2026-09-08). It renders unconditionally
  today, and it is the safety net that would contradict "or that user is no
  longer there" if a static-resource 404 ever came back from a rollback. Not
  work — a note for whoever tidies that component next.

- **The UI font stack is not a token** (`art-director`, 2026-08-25, TAS-167
  re-verdict): `--font-mono` is tokenised, the UI stack is a literal on
  `body`, so nothing like `--font-ui` exists for a rule that needs to name it
  — the TAS-167 heading fix had to use `font-family: inherit`. Tokenising it
  is a `:root` + DESIGN.md §2 change with product-wide reach; older than
  TAS-167.

- **The Events plane head stacks into three chrome rows at ≤1280**
  (`art-director`, 2026-08-25, TAS-167 review): two identically styled §4.2
  segmented controls (view, then service) sit flush-left one above the other,
  told apart only by order, and a few applied filters make the chip band
  louder than the one-row table under it — §1 wants pale chrome over
  contrasty content, and here it inverts. The cheapest differentiator is
  weight, not another label. A §5.8 spec-block question, not a patch.

- **The journal's first screen shows no diagnostic column**
  (`art-director`, 2026-08-25): the `payload` cell runs ~670px, pushing
  `status`/`attempts`/`last_error_message` past the plane's right edge, so
  the reader scrolls to learn whether anything failed. Inherited Data
  rendering, first conspicuous here; the in-repo recipe is the capped span
  plus full value in `title` already used for the summary's error column.
  Belongs to a Data-table width-policy pass (jsonb cells capped), which
  changes Data's observable behaviour and was out of TAS-167's scope by its
  own constraint.

- **`payload` is sortable in the outbox journal while unfilterable by
  design** (`release-reviewer`, 2026-08-25, TAS-167 review): the sortable set
  falls back to every column because the gateway states none
  (`masking.ts` `statedColumns`), so the one conspicuous jsonb column draws a
  sort button the filter popover deliberately refuses. Harmless — Postgres
  does order jsonb — and pre-existing Data behaviour, first visible here.
  Belongs to the `sortableColumns`/`filterableColumns` backend ask, not to a
  client special-case.

- **Record leftovers from the TAS-161 review** (`api-contract-guard`,
  2026-08-18), all in `docs/ai/API-DIVERGENCE.md` and all the same shape — a
  claim pinned to a state the 2026-08-18 stand session moved past:
  - the page-basis entry still says the response echo "could not be observed"
    and that no request has ever returned a `pagination` object, which a
    different entry answers 100 lines earlier;
  - the empty `sortableColumns`/`filterableColumns` entry is pinned to
    "Still true at `b22a2e020574`" while the snapshot moved to `7fb303b53ba6`
    and that session had `meta` in hand.
- **`AdminRowsTable` takes columns from `rows.meta.columns` and `sensitive` from
  the catalog**, so a column in `meta` and absent from the catalog is drawn with
  no lock. Not a plaintext leak while the server masks — it would print `"***"`
  as data. The mock cannot reproduce it: it derives `meta.columns` from the
  catalog. Fail-closed already holds at table granularity, not at column
  granularity.
- ~~**`IssuePriority` and `UserStatus` are closed unions over contract-open
  strings**, with no narrowing at the mapper and no divergence entry.~~
  Graduated to [TAS-173](https://jira.ozero.dev/browse/TAS-173), which had
  already been filed for the same defect from the crash side and asks for the
  helper, the missing error boundary, and tests per enum. Two corrections this
  line got wrong, both from `api-contract-guard` on 2026-08-23: it omits
  `IssueType`, which is the one the search path newly reads, and it understates
  the failure — an unrecognised value is not a missing colour, it is a throw out
  of `typeMeta[value].label` with no error boundary anywhere in `src/` to catch
  it. Since TAS-179 that throw reaches the shared top bar, so it takes every
  screen rather than the board, on data from a project the reader never opened.
  Recorded on TAS-173 rather than re-filed. **Built in TAS-173 (2026-10-19):**
  the fields carry open codes, every read goes through one label helper, and
  an unknown type, priority or status renders neutrally (DESIGN.md §2.2, §6).
- **The mock filters and sorts already-masked values** where the gateway
  operates on the underlying column. Unreachable from the console, since
  sensitive columns are stripped from both sort and filter — but the mock is the
  reference implementation.
- **`title="masked column"` sits on a `role=generic` span** that already carries
  the visually-hidden `", masked column"`. Name-from-author is prohibited on
  generic, and the header computes correctly with no doubling in Chrome — but
  some AT surfaces `title` as a description, so this wants a manual AT pass.
  Same family as the `aria-label` note on `.admin-hidden-cell`.
- **No screen-level test pins 403 to the Not-found screen.** `errors.test.ts`
  pins the collapse in `isMissingOrForbidden`, and `BoardScreen.test.tsx` uses a
  404 — so the path that is now the *production* answer for "not yours"
  (observed 2026-08-18) is covered only by the helper beneath it. Deferred out
  of the docs-only branch that found it, on purpose: adding a test there would
  have pulled a second reviewer role onto a documentation change.
- **Contrast leftovers from the TAS-161 review** (`art-director`, 2026-08-18):
  `.admin-hidden-cell` at `--fg-3` on a hovered row (`--surface-3`) measures
  2.60:1 light / 2.82:1 dark, under §7's 3:1 floor. Pre-existing, but the hover
  rule and that token pair now meet on every row of a `HIDE` column.
- **`.logo-text` declares no `color`** while §1 forbids implicit text colour; the
  only rule that sets it is a `:hover`.
- **A `HIDE` column stacks a header lock over an identical lock in every row**
  (12 visible at 390 on `auth.sessions`). Worth suppressing the cell glyph when
  the whole column is withheld — the word `hidden` already carries the cell.
- **On `/projects` the logo links to `/projects`.** Either `aria-current="page"`
  or no link on the current route.
- **`/admin/data/auth/<unknown-table>` sits on "Loading rows…" forever** — no
  terminal error, no empty state. Pre-existing, outside the TAS-161 diff.
- **Masking leftovers from the TAS-161 review** (release-reviewer, 2026-08-18),
  all in the admin console and none blocking:
  - `isWithheld` tests `value.includes("*")`. A shape test —
    `v === "***" || /^.\*+.$/.test(v)` — would fail *closed* if the backend ever
    changes `maskPartial`, where the substring test fails open. It would also
    close the one false positive: a legitimate value containing `*` on a flagged
    column, reachable in principle for the free-form `auth.credentials.meta`.
  - `isWithheld(true, null)` returns `false`, so a sensitive null draws the `—`
    dash. From backend source a correct server can never send it — all three
    treatments write a string or drop the key — so reaching that branch *means*
    masking did not run, and the dash then leaks set-versus-unset. Treating it as
    withheld is a two-word change.
  - `aria-label` on the `.admin-hidden-cell` span is name-prohibited on
    `role=generic` in ARIA 1.2. Chrome honours it, NVDA may not. Pre-existing,
    and it wants a `role="img"` or a visually-hidden span instead.

- **Toast component** (`DESIGN.md` §5.6 is the contract). Unlocks two things
  at once: optimistic rollbacks stop failing silently, and `requestId` gets a
  place to appear once the gateway exposes it over CORS (TAS-141).
- ~~**Invite flow:**~~ — **closed (stale), found by TAS-426** (2026-10-27, api-contract-guard): a foreign session is signed out before accept; on success the link is forgotten and the screen goes to `/login` with the activated line, no `getCurrentUser` (`LoginScreen.tsx:278-306`). after a successful accept (204, no tokens) the screen calls
  `getCurrentUser` unauthenticated and reports failure — or, with stale tokens
  in localStorage, logs in as the previous user. Fix: on success, switch to
  sign-in mode with a "account is active" message.
- **`RestTaskaApi` has no tests** — the adapter carrying every compensation is
  the one implementation without a stubbed-fetch test file.
- **Shared error type:** `TaskaApi` does not name an error type; mock throws
  `MockApiError` (no `status`), rest throws `ApiError`. First screen that
  branches on `error.status` behaves differently per mode.
- **`getMembership` disagreement:** mock returns `projectExists: false`
  shapes, rest propagates 404 (hybrid, which hardcoded healthy, was deleted in
  TAS-209) — pick one contract, or delete the read with the others that no
  screen calls (top of this file).
- ~~**Mock seed lacks a project where the viewer is a *member* with a read-only
  role.**~~ **Closed by [TAS-226](https://jira.ozero.dev/browse/TAS-226) and
  [TAS-251](https://jira.ozero.dev/browse/TAS-251)** (re-checked 2026-10-17 on
  TAS-263). The seed makes Tom a `VIEWER` member of Taska Platform (TAS-226)
  and of Mobile (TAS-251) (`MockTaskaApi.ts` seed, ~1379-1411), so "a member who
  may not write" now exists. The read-only board is reached by signing in as
  `tom@example.com` (`board-drag.spec.ts`, `attachments.spec.ts`,
  `issue-links.spec.ts`). The old route through Anna is gone. She is not in
  `MOB`'s member list, and the board reads its frame from `/context`, which
  refuses a non-member with 403 as the gateway does. Her Mobile board is
  therefore the not-found screen, not a viewer board. `getMembership` still
  floors a non-member to `VIEWER`; *Left by TAS-263* records that looseness.
  Was: `canEdit === false` was reached only through that floor, and no member
  was ever seeded `VIEWER`.
  > **This one stopped being hypothetical on 2026-08-12.** `canEdit === false`
  > reached the deployed stand — not through a role, but through a failed
  > membership read (TAS-162) — and took drag-and-drop with it on every project,
  > silently. Nobody had ever seen that state, in the mock or in a test, so
  > nothing caught it. The gap that mattered was not the missing role: it was
  > that the only path to `canEdit === false` was unobserved, so the *silence*
  > was never noticed either. Seeding the roles is still right, and TAS-163 adds
  > the coverage for the failure path.
- ~~**`markAllNotificationsRead` loop needs an iteration cap** (unbounded if the
  gateway ever ignores `unreadOnly`).~~ **Graduated to
  [TAS-202](https://jira.ozero.dev/browse/TAS-202), 2026-09-09**, and widened
  there: the cap is the smaller half. The measured cost is one `PATCH` per unread
  item at concurrency 6 with `offset` pinned at 0, so forty unread notifications
  are forty-one requests, and the loop terminates only because the page it just
  marked comes back shorter. The gateway has no read-all route, so the fan-out
  itself stays until [TAS-141](https://jira.ozero.dev/browse/TAS-141).
- **Graduated to [TAS-202](https://jira.ozero.dev/browse/TAS-202), 2026-09-09.**
  Kept in full because the story's second section is this entry.
  **The board's 100-issue page is now a functional ceiling, not just a paging
  detail** (from TAS-157). `BoardScreen` asks for `pageSize: 100` and the links
  section resolves its targets out of that one page: past 100 issues, a target
  cannot be offered in the picker at all, and an existing link to an issue
  outside the page renders as a raw UUID instead of a key and summary. It
  degrades honestly rather than breaking, but the fix is real paging or a
  server-side issue lookup, not a bigger number.
- **Comment row polish:** caret lands at position 0 when entering edit;
  a shared `isPending` disables Save/Delete on every row at once.
- ~~**`getWorkflow` silently defaults `issueType` to `TASK`**~~ — moot:
  [TAS-263](https://jira.ozero.dev/browse/TAS-263) (`aac71ed`) deleted
  `getWorkflow`. `listNotifications` returns a `Page` without `totalCount`.
  Minor contract-silence item.
- **Union members the contract does not back** (found by `api-contract-guard`,
  2026-08-05). ~~`NotificationType` in `src/domain/types.ts` declares
  `MEMBER_ROLE_CHANGED`, which `NotificationTypeDto` does not have; nothing
  constructs it, so nothing renders it today.~~ Gone in TAS-243: the list is now
  what notification-service emits, and `Notification.notificationType` accepts
  any string. More broadly `IssuePriority`,
  `IssueStatus` and `UserStatus` are unions the contract types as bare
  `string`. `UserStatus` is the one with teeth: the gateway emits
  `"UNSPECIFIED"` as its zero value, and `RestTaskaApi` asserts the union
  rather than narrowing it, so that value would render an empty status pill
  with a class no stylesheet has a rule for. Fix at the mapper, the way
  TAS-151 did for `globalRole`.
  **Deferred again in TAS-246 (2026-10-07):** narrow `/users/me`'s `status` in
  `toUser` to the four values or `null`. TAS-197 made `LOCKED` reachable on that
  route, and `UNSPECIFIED` is still possible, so the union assertion is still
  the live case. Comments only in that pass.
- **BoardScreen.tsx split** (~1200 lines) — recorded as debt in `DESIGN.md` §8;
  do it with the next large board change.
- **A horizontally scrolling table is not keyboard-scrollable in Safari and
  Firefox** (found by `release-reviewer`, 2026-08-05). `.admin-table-scroll` has
  focusable children, so Chrome declines to make the container focusable
  itself; the other two engines never do. A table whose columns all happen to
  be non-sortable therefore cannot be scrolled sideways from the keyboard at
  all. `tabindex="0"` plus an accessible name on the scroll container is the
  usual fix, and it applies to any future wide table, not just this one.
- **Nothing moves focus on a route change** (found by `release-reviewer`,
  2026-08-05). Every in-app `<Link>` that swaps a route — "Go to projects",
  "Back to projects", the new Administration entry — leaves
  `document.activeElement` on `<body>`, so a keyboard user re-tabs from the top
  of the document on every navigation. It is consistent rather than a
  regression, which is exactly why it needs fixing in one place (focus the new
  screen's `<h1>`, or a skip-target) instead of per link. Note the trap this
  hid: a unit test asserting focus return passes because the component is never
  unmounted in the test, while the real app destroys the trigger a tick later.
- **The e2e suite flakes under CPU contention.** Observed 2026-08-05 at 45
  tests: a run with other dev servers alive took 2m and failed all three
  `[mobile] smoke` specs; the same specs passed in 4.4s alone, and the whole
  suite passed in 13.4s once the machine was quiet. Nothing was wrong with the
  code. Playwright's default is `workers: 7` here with three viewport projects
  starting their own Vite server, so CI on a small runner is one slow box away
  from a red build nobody can reproduce. Worth an explicit `workers` cap or
  per-test timeout rather than leaving it to luck. **TAS-247 went the other
  way on CI, knowingly**: each of four shards now runs `workers: "100%"` (4 on
  a 4-vCPU runner, beside its own Vite server), because the one flake the old
  2-worker runs kept producing was a test defect, not load. First sharded run
  (37684446678): one flaky test of 535, `notifications.spec.ts:66` — see
  *Left by TAS-247*. If flakes per run climb above the old 2–3, the cap is
  `workers: 3` under CI, not fewer shards.
- ~~**The mock seed has no test of its own** (found by `release-reviewer`,
  2026-08-05). The only assertion that Mark is `GLOBAL_ADMIN` and Anna is
  `USER` lives in `HybridTaskaApi.test.ts` — a file about a different class, so
  a future seed change fails somewhere that does not explain itself. Related:
  two assertions there compare `toEqual` against a value the mock returns *by
  reference*, so both sides are the same object and only the neighbouring
  `toMatchObject` lines actually pin anything.~~ **Closed by
  [TAS-209](https://jira.ozero.dev/browse/TAS-209), 2026-10-24.** The class and
  its test file are deleted. In the mock's own test only Anna's `USER` is asserted
  (`MockTaskaApi.test.ts:385-396`); Mark's `GLOBAL_ADMIN` is pinned only indirectly by the
  mock-backed admin e2e specs — one `toMatchObject({ globalRole: "GLOBAL_ADMIN" })` after
  Mark's login there would pin it directly (`api-contract-guard`, TAS-209 post-build).
- ~~**Duplicate accessible name on the login screen**~~ — **closed by TAS-426** (2026-10-27, `e08eb4a`): the mode switch is a tablist, so the tab and the submit differ by role; `e2e/smoke.spec.ts` uses a role locator. — the segmented mode toggle
  and the submit button are both named "Sign in", so a role locator matches two
  elements. `e2e/smoke.spec.ts` works around it with a CSS locator; the fix
  belongs in `LoginScreen.tsx`.
- **e2e cannot see deploy-shaped regressions** — the suite runs the dev server
  with browser routing at base `/`, while Pages serves a hash-routed,
  base-prefixed build. Running one project against `vite preview` with the
  Pages env would close the gap.
- **`.primary-button` has no `:hover` or `:active` anywhere in the product**,
  though `DESIGN.md` §4.1 specifies `brightness(1.06)` / `brightness(.96)` for
  it. Found reviewing TAS-144, which fixed it only for its own CTA
  (`.notfound-action`) rather than changing every primary button in a PR about
  a 404 screen. Two lines on `.primary-button` closes it product-wide; the
  local override then goes away.
- **Issue-panel errors print the gateway's wording verbatim**
  (`BoardScreen.tsx` — the panel's "Issue not found" and the board error
  strip). TAS-144 made the *project* case deliberately indistinguishable
  between "missing" and "forbidden"; the issue case right next to it still
  leaks whichever phrasing the gateway chose. Same treatment, one screen over.
- **Pages serves its own 404 for a non-hash URL.** The `*` route only covers
  unknown *hash* routes; `https://…/taska-ui/nope` is answered by GitHub
  before the app loads. A `public/404.html` that redirects into the hash
  router would close it.
- **TAS-142 execution** — the a11y/contrast/gap list already agreed and filed.

### Left open by TAS-159 (from `art-director` and `release-reviewer`, 2026-08-10)

Non-blocking findings from the two verdicts on the admin area. The blocking
ones were fixed in the branch; these were not, and each says why.

- **`--fg-3` is 2.76:1 on `--surface-2` and 2.91:1 on `--bg` in light** —
  under the 3:1 floor §7 sets even for non-critical meta. It lands on the
  pager readout, the row count and other statements, not just decoration.
  Dark measures 3.2–3.3:1 and is fine. The token pair is product-wide and
  older than TAS-159, so changing it belongs with TAS-142 rather than inside
  an admin story; TAS-159 moved the `read-only` marker to `--fg-2` locally.
- **`.secondary-button` has no `:focus-visible` rule** — Apply, Try again and
  the pager fall back to Chrome's `auto 1px` instead of §7's `2px --accent`.
  Product-wide, now on the admin keyboard path.
- **Lucide icons ship at `stroke-width: 2`** against §8's 1.2–1.7. Only
  `ThemeToggle` sets it today; TAS-159 added ten more usages. One prop in one
  place if the icons are ever wrapped.
- **The admin area is desktop-first and now says so** (§5.8), but the phone
  layout it still renders has 26–29px targets against §7's 44. The real fix
  `art-director` proposed: below 720 make the catalog a disclosure whose
  trigger is the table name already in the plane head, so the rows get the
  whole screen. The fade mask on the list's bottom edge is a patch and goes
  away with it.
- **A paused react-query never renders "could not be reached"** — offline, the
  Data section sits on "Loading rows…" indefinitely. §5.8 promises the
  unreachable case as one of three distinguishable answers, and `fetchStatus:
  "paused"` is that case.
- **`/admin/data/:service` alone silently redirects to the first table of the
  first service**, discarding the service that was asked for.
- **Long values in ordinary columns are not clamped.** TAS-159 shortened the
  frozen primary key because its width is a permanent tax; an ordinary column
  can still print a 425px `actor_id`. `max-width` + ellipsis + `title` is the
  same treatment without the copy affordance.
- **No test anywhere renders `sortableColumns: []` / `filterableColumns: []`**,
  which is what the live gateway always sends (`API-DIVERGENCE.md`). The
  `stated()` fallback in `AdminDataSection` is the single thing keeping sorting
  and filtering alive against a real gateway, and if it regressed all 135 unit
  tests and 93 Playwright runs would stay green while every real table lost
  both. One screen test with both lists empty covers it. Found by
  `release-reviewer` and the more valuable half of the same lesson as the two
  bugs below: the fake agreeing with the mock is not the same as agreeing with
  the contract.
- **The page clamp has two narrow holes left** (`AdminDataSection`). An empty
  table plus a stale page is not clamped at all, because `totalPages >= 1` is a
  precondition rather than a floor — against a gateway that echoes
  `currentPage` the footer would read "Page 5 of 1". And `switchingTable`
  catches only a *table* mismatch, so a same-table transition where the filter
  changed can still compare against the previous filter's pagination;
  unreachable from the UI today because every filter change resets the page,
  reachable through history after the cache entry is gc'd. `!rowsQuery.isPlaceholderData`
  subsumes both.
- **`RestTaskaApi.listAdminRows` defaults the `pagination` object but not its
  fields**, all of which are optional in `PaginationInfoDto`. A present-but-
  partial object renders "Page 1 of NaN". Pre-existing and untested.
- **`.notfound-mascot`'s comment reasons about a 26px gap** that the 3:2 inset
  frame turned into a measured ~92px. Re-tune the spacing or drop the
  reasoning; do not leave the number that no longer describes anything.
- **The channel PNGs are stored as full RGB** (`docs/design/mascot-channels/`,
  2.7 MB). They are single-channel maps; a greyscale pass would remove most of
  that with no loss of source fidelity.

### Found while reviewing TAS-163/164 (2026-08-12), pre-existing

None of these were caused by that branch; they were seen while two reviewers
had the board open, and are recorded so they are not re-discovered a third
time.

- ~~**`.form-error` fails §7 wherever it appears, not just on the board.**~~ Closed by TAS-192 (`185ed8a`, PR #90): `.form-error` is deleted, every site uses `ErrorNote`.
  `--danger` on its own 12% danger tint measures **2.96:1 light** / 4.92:1
  dark — under every floor in §7 — and the same class sets the login form's
  errors on `--surface` at 3.17:1. TAS-163 fixes the board's use of it by
  setting the sentence to `--fg` and carrying the error colour in an accent
  bar, which is what §5.6 actually asks for. The other call sites still
  inherit the failing combination, and the fix is the same one.
- **dnd-kit announces a keyboard drag that does not exist.** Every card
  carries `aria-describedby` → "To pick up a draggable item, press the space
  bar…", while the sensor list has no `KeyboardSensor`. The instruction is
  false for every user, not only a viewer. The button path required by §5.3
  does work, so this is a wrong instruction rather than a dead end — but it is
  worse than silence. Either register a `KeyboardSensor` or supply
  `screenReaderInstructions` that describe the transition buttons instead.
- ~~**A `VIEWER`'s summary and description are `disabled`, not `readOnly`**~~ Closed by TAS-299: `readOnly`, 17.88 / 15.73.
  (`art-director`, re-measured 2026-10-19 in the TAS-236 re-verdict). §5.7 now
  records `disabled` as what ships, so the doc and code agree; the defect is the
  choice itself. `textarea:disabled { opacity: .58 }` puts the summary at
  4.38:1 light (5.92 dark) and the description at 4.07:1 light (6.06 dark),
  under §7's 4.5:1 for content, and the text cannot be selected or copied. The
  fix is `readOnly` for a VIEWER — its own story with a §5.7 change.
- ~~**The filter bar's "X of Y" counter clips at 390px** — measured 10.2px wide
  by 50px tall inside a 46px bar.~~ **Graduated 2026-08-23**, handed over by the
  owner from an iPhone 17 Pro Max, and fixed on
  `claude/mobile-projects-tasks-layout-nq01aa`. The cause was `.counter` taking
  the default `flex-shrink: 1` in an overflowing bar and collapsing to the
  min-content width of the word "of". **Filed as
  [TAS-177](https://jira.ozero.dev/browse/TAS-177)** after the fact, from a
  later session that had Jira; the environment line at the foot of this section
  says why the fixing session could not. **Confirmed on the device the same
  day**: the owner re-checked the same iPhone 17 Pro Max once PR #34 was in —
  the counter reads on one line and the projects list reaches its last card.
  That confirmation is the one thing no test in this repository could give,
  because headless Chromium has no toolbars to retract.
- **`--font-mono` is specified in §2.3 and never declared in `styles.css`.**
  TAS-163 defines it and converts the copies it found; check for others.
- ~~**`listIssues` is still all-or-nothing internally.**~~ **Gone with the
  hydration (TAS-195, 2026-09-08.)** It used `Promise.all` over a per-row
  `getIssue`, so one unreadable issue zeroed its own project's count. There are
  no per-row reads left to fail. Note which prediction was wrong: this line said
  TAS-124/125 is what removes it. The board API never did — what did was the
  list DTO growing whole issues, measured rather than read off the contract.
- ~~No test proves a real `VIEWER` cannot drag.~~ **Withdrawn the same day it
  was written.** It rested on "the mock seeds no VIEWER project", which is
  false: Anna is not a member of `MOB`, and a non-member gets `VIEWER`. TAS-163
  covers that board in e2e. The narrower gap that *is* real is recorded on the
  seed item above — a member who may not write has still never been seen.
  **It has since TAS-226 and TAS-251:** the drag test signs in as Tom, a seeded
  `VIEWER` member of Mobile (`board-drag.spec.ts` ~333-397). Anna's MOB board
  is now the not-found screen.
- **`MouseSensor` accepts a middle-click press** where `PointerSensor`
  required button 0. Harmless in practice; noted so it is a known trade.

### Added after the re-verdicts (2026-08-12)

- **The editable board still announces a drag gesture it cannot perform.**
  TAS-163 retired the false `aria-roledescription="draggable"` and the
  "press the space bar" instruction for *viewers* only, by withholding
  dnd-kit's attributes. `MEMBER` and `ADMIN` cards still carry both, and there
  is still no `KeyboardSensor` — so the instruction remains false for exactly
  the people who can actually move a card. The panel's transition buttons are
  the real keyboard path (§5.3), so this is a wrong instruction rather than a
  dead end, but it is now inconsistent as well as wrong.
- **28×28 controls on a touch plane.** The new dismiss and request-id buttons
  meet §7's dense-toolbar floor and not its 44×44 touch floor. Same gap §7
  already records for the 22px column `+`, so this is a doc-alignment question
  — decide the rule in §7 rather than patching the two newest buttons.
- **The projects screen now stacks a danger tint over the accent radial.**
  `.projects-page`'s gradient is already a recorded §1 violation awaiting
  TAS-142; the new failure notice composites on top of it, which is two tinted
  planes and slightly strengthens the case for removing the gradient rather
  than working around it.

### Left open by TAS-169 (from `art-director` and `release-reviewer`, 2026-08-21)

- **A card silently drops its third row of labels, including the one the board
  was filtered on.** The two-row cap works and §4.8 sanctions it — verified by
  injecting nine chips, it clamps to 46px against a 98px scrollHeight and cuts
  between rows without severing a chip. What it does not do is say more exist.
  On an unfiltered board that is the right trade; with a label filter on, every
  card matches that label and a heavily labelled card may not show the one it
  was matched by, so the board looks like it filtered wrongly. Cheapest honest
  fix with no new tokens: a trailing `+N` chip styled as §4.5's count pill.
  Needs a measurement pass the card does not currently do, which is why it is
  here and not in TAS-169.
- ~~**The 390px filter bar's horizontal overflow more than doubled.** Measured at
  390x844: `scrollWidth` 741 against `clientWidth` 390. The two label controls
  are ~201px of that, so the pre-existing ~150px is now well over twice as
  much, and because the pair sits before the spacer, the label picker, the
  manage button, Clear and the counter are all off-screen behind a scroll
  strip on the first screenful. It does scroll and everything is reachable, so
  it is not a defect — but below 820px the bar probably wants to wrap to two
  rows rather than scroll, or the label picker wants to sit ahead of the
  assignee row.~~ **Graduated 2026-08-23** with the counter line above, and its
  own recommendation is what shipped: the bar wraps instead of scrolling, at
  every width rather than only below 820 — confining the wrap to a phone
  breakpoint would have run the tail off the edge on an ordinary laptop
  instead. Re-measured after the spacer came out, the bar holds one row from
  ~791px and, with `Clear` showing, from ~883px (Taska Platform, 4 members,
  ADMIN); above 820 only the filtered bar wraps at all, in the band 821–882.
  Same story, TAS-177.
- **Graduated to [TAS-202](https://jira.ozero.dev/browse/TAS-202), 2026-09-09**,
  where it is the panel-side half of the `staleTime` question rather than a
  `refetchOnMount` on one observer — deciding the two apart is how one observer
  gets the flag and nothing else does.
  **Opening an issue panel can now drive a full re-read of the issue page.**
  `IssueLinksSection`'s own observer on `["issues", projectId, "ALL"]` refetches
  on mount when the entry is stale (`staleTime` 20_000), where before the panel
  added no observer at all. Against the real gateway that is not one call:
  `RestTaskaApi.listIssues` hydrated every item with a per-issue `getIssue` at
  concurrency 6 until TAS-195 removed it, so whatever load this line was about
  is now one request per page. Nothing required — if it shows as load, the smallest change is
  `refetchOnMount: false` on that one observer, which consumes the cached page
  without ever driving a fetch of it.
- **Pressing "Add" by keyboard drops focus to `<body>`,** because the button
  disables itself in the same commit that submits. Costs a keyboard user their
  place in the panel. Present wherever a submit button gates on emptied state,
  so it wants a focus-management decision rather than a per-button patch.
- **One component, two vertical rhythms:** panel chip rows wrap at `row-gap: 8`
  (the hit targets need it), board card chip rows at 6. Both are inside §2.4's
  5-8 band and the card's 46px two-row arithmetic depends on 6, so the
  divergence is defensible — but neither comment mentions the other, and the
  next reader will trip over it.
- **The board card truncates its label row with no indicator** while the panel
  heading counts them all — a card can read "5 chips" beside a panel saying
  "Labels 7". Same family as the `+N` item above; recorded separately because
  the mismatch between the two surfaces is the part a user notices.
- **The "Manage labels" icon button takes its accessible name from `title`,
  not `aria-label`,** which §7 makes mandatory for text-free icon buttons.
  Pre-existing pattern, shared with other icon buttons on the board. Found
  again on the TAS-299 follow-up, where the panel's Close got its `aria-label`.
- **The three `onError` restores TAS-169 added are themselves late writes, and
  none is pinned.** Each is guarded (`current === ""`, so it can only ever
  write into a field the user has left empty) and each is there for a good
  reason — a refused create should not also cost the name that was typed. But
  the guard is the only thing between them and the hazard the story spent four
  rounds closing, and no test holds it: the mock has no failure injection for
  `addIssueLabel`, `createIssueLink` or `createProjectLabel`, so pinning them
  means building one. That injection is the actual work item here; the three
  tests are cheap once it exists.
- **The links picker's half of the same fix has no in-flight test.** Three of
  the four late-write paths are pinned; `IssueLinksSection`'s reset is covered
  only by typecheck, lint and the existing `issue-links.spec.ts`. The
  one-task interleaving pattern the label tests use transfers directly.
- **Only three components were audited for the late-write pattern.**
  `ProjectLabelsModal`, `IssueLabelsSection` and `IssueLinksSection` were read
  for it and are clean beyond the four found. `IssuePanel` and the board carry
  their own mutations that were not read for it — `updateIssue`, `assignIssue`,
  `transitionIssue`, the comment mutations. The shape to look for: anything
  written in `onSuccess` or `onSettled` that a user could have changed during
  the round trip.
- **A paused fetch is a third state the board does not model, and it looks
  exactly like an empty project.** Seen on the deployed stand (2026-08-21) on
  the project TAS-172 broke: the issues query sat at
  `status: "pending", fetchStatus: "paused", fetchFailureCount: 1,
  errorUpdateCount: 0` indefinitely. `useUnanswered` keys on
  `errorUpdateCount > 0`, so with the retry paused rather than failed it never
  reports, and the board drew "0" in every column head with "Drop issues here"
  under it — the claim §5.6 exists to prevent, made by a read that never
  answered.
  - **Not confirmed as a product defect, and it should not be written up as
    one without more evidence.** react-query pauses a retry when its
  `onlineManager` says offline. `navigator.onLine` read `true` at the time and
    a healthy project's board had loaded in the same pane minutes earlier, so
    something flipped that manager and did not flip it back — plausibly the
    502 seen in the console, plausibly the automation browser. Dispatching an
    `online` event did not resume it.
  - What *is* established: the error path itself works. The projects screen in
    the same session showed the same backend failure correctly — its own
    notice, the gateway's message, and a request id — so this is about the
    paused state specifically, not about the board's failure presentation.
  - Worth reproducing deliberately: throttle to offline mid-retry in a normal
    browser and see whether a real user can reach the same permanent
    "loading". If they can, the fix is to treat `fetchStatus === "paused"` as
    its own state and say so, rather than to touch `useUnanswered`.
- **Chromium resolves a point hit test as a 1x1 rect, so at any shared edge the
  lower of two boxes wins from ~0.95px before its own top edge.** Found while
  measuring the label chips' remove controls (TAS-169), then reproduced on two
  bare absolutely-positioned divs with no gap and no pseudo-elements — it is an
  engine constant, not this component's doing, and it appears at DPR 1 and 3
  and at integer and fractional layout origins alike. The only way to remove it
  is a >=1px dead strip between hit boxes. Recorded because the next person to
  measure a hit target will find the same 1px and think they have a bug. It is
  also Chromium-only as measured: whether Safari and Firefox resolve a shared
  edge the same way is unknown.
- **`--danger` as bare text is 3.68:1 on light `--surface`, product-wide.**
  `.form-error` is the same recipe on a 12% tint. Pre-existing, but a second
  class (`.filter-error`, TAS-169) now uses it, so it is worth a row in the
  §7 recorded-gap list rather than staying folded into one component.
- **§2.4's spacing scale has no 24, and the panel's section rhythm is 24** in
  four places (`.issue-labels`, `.issue-links`, `.comments`, `.activity`).
  TAS-169 joining that family was right; the doc/code divergence predates it
  and belongs to §2.4, not to a component.
- **The board's assignee filter cannot distinguish loading from empty**, the
  way the label picker now can after TAS-169. Same pattern, same fix.
- **The create-label input's placeholder is `backend`**, which is also the
  name of a seeded label — at a glance in dark it reads as a pre-filled value
  rather than a hint.
- **`.compact-button` is radius 8 where §2.5 gives buttons 9.** Repo-wide and
  shared with the Links section's button, so the Labels "Add" matches its
  sibling; fixing one without the other would be worse.
- **`src/components/Modal.tsx` still handles neither `Esc` nor
  `Cmd/Ctrl+Enter`.** DESIGN.md §4.11 specifies both for every modal, and the
  shared component implements neither — closing is by the backdrop or the Close
  button. Pre-existing and not TAS-169's doing; noticed by `frontend-builder`
  while driving the new manage-labels dialog, which was simply the newest modal
  to inherit the gap. **Half-answered by TAS-186**, whose confirmation dialog
  binds both itself rather than changing the shared component under a story
  that is not about the board's two modals — so there is now a working
  implementation to lift into `Modal`, and two callers still without it.
  Belongs to no story yet.
- **The board's transition mutation options are defined inline, so the
  rollback key cannot be unit-tested.** TAS-169 fixed a real key-drift bug
  there with no test: the mutation is reachable only through dnd-kit's
  `onDragEnd`, and jsdom gives every element a zero-size rect so no drag
  completes. Extracting the options into a pure factory taking
  `(queryClient, issuesKey)` would let a test call `onMutate`, change the key,
  call `onError` and assert which entry was restored — no dnd-kit involved. Do
  it the next time that mutation is edited, not before.

### Found while fixing the TAS-169 review blocker (2026-08-21)

- **Taken into [TAS-202](https://jira.ozero.dev/browse/TAS-202), 2026-09-09**, not
  because it is waste but because it is the landmine directly under that story:
  paging the board's `listIssues` call changes what this shared cache entry holds,
  silently, unless both call sites move in one diff.
  **Two call sites now produce the query key `["issues", projectId, "ALL"]`
  with `queryFn` bodies that differ cosmetically.** The board passes
  `labelId: undefined` explicitly; `IssueLinksSection` omits the key entirely.
  Identical across mock and rest, and deliberately the same cache
  entry so an unfiltered board costs the panel nothing. The hazard is later:
  add a parameter to the board's `listIssues` call without adding it here and
  the two observers disagree, silently, about what one cache entry holds. A
  shared options helper would remove the class. Not filed — it is a latent
  coupling with no user-visible symptom yet, and it disappears if either call
  site stops needing the page.
- ~~**The links section still resolves link targets from a page**
  (`pageSize: 100`)…~~ **Deleted 2026-09-09 as a duplicate** of the board-ceiling
  entry above, which says the same thing first and does not defer it to "a project
  that large". Both are [TAS-202](https://jira.ozero.dev/browse/TAS-202).

### Left open by TAS-171 (from all three roles, 2026-08-21)

- **`.project-card` has no `:focus-visible` rule**, so a focused card draws
  Chrome's default `rgb(229,151,0) auto 1px` instead of §7's `2px var(--accent)`.
  `.topbar-home` has the correct ring, which means §7's own preamble — "focus-visible
  реализован только в меню профиля" — is stale as well. Found by `art-director`
  while checking the keyboard path around the key badge. Candidate for TAS-142.
- **Filed as [TAS-174](https://jira.ozero.dev/browse/TAS-174): the four assignee
  filter buttons have no accessible name at all.** `Avatar` puts `aria-label` on
  a bare `<span>`, where ARIA forbids it and browsers drop it, and the button
  contains nothing else — so §4.4's "всегда `title`/`aria-label`" currently
  holds only through `title`, which a touch screen never shows. Raised
  independently by `art-director` and `release-reviewer`; it predates TAS-171
  and survives on its own, which is why it got a key rather than a bullet.
- **`labelColorChoices` is now shared between a user-chosen value and a computed
  one.** Adding a ninth colour for labels silently reshuffles every project's
  badge colour, because the index is `hash % length` and a project's colour is
  meant to be stable. Nothing schedules a ninth colour; if one is ever added,
  give the badge its own frozen copy of the list in the same change.
- **`.avatar { background: var(--accent) }` is now unreachable** — every
  instance either sets its own inline fill or carries `avatar-empty` /
  `avatar-loading`. Keeping it as defence is fine; the comment TAS-171 added
  describes the case as though it occurs. **`.key-badge` is the opposite** and
  must not be swept up with it: since the glyph moved out of the inline style,
  `color: var(--fg-2)` there is the *only* source of the badge's letter colour
  on every screen, and its `background` is reached exactly on the empty-key
  path. Deleting either would repaint or unpaint every badge in the product.
- **The two colour branches have different safety properties**, which matters
  only if `User.color` ever becomes real. The computed branch draws from a
  palette measured against white initials; the stated branch returns any hex
  that passes `isLabelColor`, with no contrast floor behind it. The badge is
  immune — its colour lives only in the tint now — but an avatar colour chosen
  by a user would need its own floor.
- **`Project.color` and `User.color` remain in `src/domain/types.ts` for fields
  the contract does not have.** They are a forward hook for TAS-148 and the
  mock's own seed, and they are annotated as such — but if TAS-148 ever ships
  without a colour, deleting both fields is the honest end state, and the
  divergence entry becomes "computed, permanently".
- ~~**"1 members"** on a freshly created project card — plural not handled.~~
  **Overtaken by [TAS-202](https://jira.ozero.dev/browse/TAS-202), 2026-09-09.**
  It was not a plural bug on new projects: `hybrid` synthesised the member list
  from the reader alone, so **every** card printed `1 members` whatever the truth,
  and eighteen of that screen's twenty-seven requests existed to produce it. The
  story removes the count until [TAS-137](https://jira.ozero.dev/browse/TAS-137)
  lands rather than making it cheaper or fixing its grammar.
  **TAS-137 landed, and since TAS-224 the count is real.** So `1 members` now
  shows only on a project with one member, and it is a plain plural bug again:
  one line at `ProjectsScreen.tsx:307`. The request cost is still TAS-202's
  problem.

### Left open by TAS-175 (from `art-director`, 2026-08-22)

- **The mock shows four of the five palette values.** Sofia computes to
  `#10b981` but states `#ec4899`, so emerald never renders — and it is the one
  worth looking at next to the green STORY chip (`--type-story`). Fixable by
  stating `#10b981` for Mark instead of `#0ea5e9`, at the cost of sky, which has
  no token neighbour on screen. Not taken during TAS-175: the owner was already
  looking at the current arrangement, and changing the picture underneath a
  review for the sake of the demo is the wrong trade.
- **`.avatar-loading` is `--surface-3`, which is 1.62:1 against the top bar in
  the dark theme** — a skeleton almost nobody can see. Pre-existing.
- **`.assignee-chip` disables at `opacity: .58` where §4.1 says `.5`.**
  Cosmetic drift, one value.
- **`.avatar-filter` and `.assignee-chip` have no `:focus-visible` rule** — the
  same §7 gap TAS-142 already holds for the rest of the app, now visible in one
  more row.
- **Disabled avatars fall below every contrast floor by construction:** under
  the chip's `opacity`, the glyph/fill pair composites to 2.08–2.82:1 light and
  2.44–3.56:1 dark. This is what `opacity` does to any pair — the darkened
  TAS-171 palette measured 2.39–2.50 / 3.39–3.48 in the same place — so it is
  the disabled recipe that would need fixing, not the palette.

### Left open by the phone-portrait fixes (from `art-director`, 2026-08-23)

- **The assignee group breaks across the wrap.** At 390 and 440 the label
  «Assignee» and its `All` button end row 1 while the four avatars open row 2,
  where the next thing after them is a divider and «Label» — so a reader
  scanning row 2 meets four faces under no heading. The row-2 divider closes
  the group correctly; the group's label is simply on the previous line. The
  fix is a wrapper element around label + `All` + `.assignee-row` so the group
  wraps as a unit, which is a DOM change to `BoardScreen.tsx` and belongs in
  its own story rather than in a CSS bug fix.
- **The login screen's card settles ~7px after first paint**, so any Playwright
  assertion about its pixel geometry is a race unless it waits. Two causes
  stacked: `.auth-card-wrap`'s `tk-pop` entrance (`translateY(7px)` over 500ms)
  and the Hanken Grotesk swap. Both land in the same place, so no user is
  affected — but a naive `goto` + `waitFor(button)` samples mid-flight, and it
  cost a measurement pass on 2026-08-23 before it was spotted. The reliable
  recipe, if a spec ever needs that screen's box tree: emulate
  `reducedMotion: "reduce"` (the stylesheet already collapses that animation
  under `prefers-reduced-motion`) and poll until the wrapper's height stops
  changing across frames.
- **The filtered filter bar gets *taller* as the viewport gets wider, across the
  820 step.** Measured: 817–820 → 72.67px, 821–828 → 84px, 829–882 → 72.67px.
  Crossing out of the media query swaps the bar's padding from `6 12` to `6 18`
  and so costs 12px of row width exactly where the bar is already one row short.
  Nobody hits it deliberately and it is not a defect. Smallest correction if it
  ever bothers anyone: carry `6px 12px` up to the filtered wrap point (~890)
  rather than to 820, so the narrower inset only ever applies to a bar that is
  already wrapping.
- **At 390 the counter takes a 35px row of its own for an ADMIN** — the bar
  measures 110px against 80px for a MEMBER, the difference being the label-manage
  button. The phone filter bar is carrying one control too many, and the manage
  button is the one with a home elsewhere.
- **A 12-member project strands the assignee row's trailing divider** at a row
  edge once `.assignee-row` wraps within itself: a hairline at x=417 of a 440px
  bar, or leading a row at x=12 at 390. The seed has four members, so this needs
  a wider mock to see. Same case since TAS-532: at 820 (iPad Air portrait) the
  divider before the Done window ends row 1 at x=693 and the group opens row 2
  (art-director, 2026-11-17) — fix bar-wide, not per divider.
- **`.board-topbar` at ≤820 uses `padding: 10px 12px`**, and `10` is not on
  §2.4's scale. One value, pre-existing, unrelated to this change beyond having
  been measured next to it.
- **`:focus-visible` in the filter bar is still the UA default ring** —
  measured `outline: 1px rgb(229,151,0)` on every button in the bar, with
  `2px var(--accent)` reaching only the native `<select>`. The same §7 gap
  TAS-142 already holds for the rest of the app, now visible in one more row.

### Session environment, found 2026-08-23 fixing the phone-portrait bugs

These three are about the harness rather than the product, and each will bite
the next session in this image exactly as it bit this one.

- **The runtime has no Jira MCP.** `mcp-atlassian` is not registered, so the
  `TAS` backlog could not be searched, the story for the phone-portrait fixes
  could not be filed, and nothing could be transitioned. **Closed the same day**
  from a session that had Jira: the backlog was searched — "mobile", "мобильн",
  "counter", "100vh", "filter bar" — nothing already covered the two bugs,
  [TAS-177](https://jira.ozero.dev/browse/TAS-177) was filed, both commits were
  rewritten to carry the key, and the story was transitioned on merge. The line
  stays because the next session in that image meets the same gap. The browser MCP tools (`mcp__Claude_Browser__*`) and
  `refero` are absent in the same session — the two read-only roles fell back
  to driving Playwright over `Bash`, which works and is not the same thing.
- **The pinned Playwright and the image's browsers are a version apart.**
  `@playwright/test@1.62.1` in the lockfile wants Chromium revision 1234
  (Chrome 151); `/opt/pw-browsers` carries revision 1194 (Chrome 141),
  provisioned for the globally installed `playwright@1.56.1`. `npm run
  test:e2e` cannot launch a browser at all without a `PLAYWRIGHT_BROWSERS_PATH`
  shim, and every local e2e result is therefore Chrome 141 driven by the 1.62
  driver. CI is unaffected — `frontend.yml` runs `npx playwright install
  --with-deps --only-shell chromium` and gets the right one — so this is provisioning, not
  a repository defect, and the repository is the wrong place to fix it.
- **`npm run check` cannot pass in this image at the suite's default timeout.**
  Eighteen admin-console tests (six specs across three viewport projects) fail
  on `Test timeout of 30000ms exceeded` at their *third* `page.goto`; every
  test with two navigations passes at 26.7–28.2s against the same 30s budget.
  Navigation costs ~13s here under software rendering. Verified pre-existing by
  running `admin-console --project=desktop` against the unmodified tree: the
  same six fail, at the same line numbers. With `--timeout=120000` the whole
  suite is 165 passed, 15 skipped, 0 failed. Raising the repository's timeout
  to suit one slow sandbox would blunt hang detection everywhere else, so it
  has not been raised — but a `check` that cannot be run locally is worth a
  decision rather than a workaround repeated per session.
- **`.board-notices { max-height: 34vh }` still measures the large viewport**
  now that the shell around it is `dvh`. On iOS the cap can exceed 34% of the
  shell's real height while the toolbars show. Cosmetic, and out of scope of
  the change that made it visible.

### Left over from TAS-186 (2026-08-25)

- ~~**`UserStatusResponseDto.updatedAt` arrives as the 1970 epoch.**~~ Struck
  twice over, and the second strike is the interesting one. It does not arrive
  as the epoch — that came from PR #134's stale *Известные проблемы* — and the
  field is not called `updatedAt` either: at backend PR #146's head `01a5af4`
  it is **`changedAt`**, renamed by [TAS-188](https://jira.ozero.dev/browse/TAS-188)
  through the domain type, both implementations and every fixture. The reason
  given here for not drawing it was also wrong: `auth-service` builds
  `.changedAt(savedUser.getUpdatedAt())` on a `@LastModifiedDate` column, so the
  response timestamp *is* the row's `updated_at` rather than a second clock
  beside it. It stays undrawn because the section has one source of values — the
  refetched list. Three revisions of one line, and every wrong one was read out
  of a PR body or a superseded branch head.
- **The profile menu's status pill has no `LOCKED` arm, and cannot get one
  honestly yet** (`frontend-builder`, TAS-188). §4.5's `.user-status` tints
  `ACTIVE`, `BLOCKED` and `INVITED`; a `LOCKED` account falls back to the quiet
  base pill even though the domain now models the value. Deliberately left:
  `GET /users/me` cannot report `LOCKED` at all — the gateway's own
  `GatewayUserStatus` sends it through `UNSPECIFIED` (see the line above and
  `API-DIVERGENCE.md`) — so an arm added today would be unreachable code
  justified by a value that never arrives. It also sits on hardcoded hex
  (`#22c55e`, `#f59e0b`), which no agent here may extend, so the arm and the
  tokenisation are one job. Wants the gateway fixed first, then both together.
  **No longer blocked (2026-10-07):** TAS-197 is deployed, so `/users/me` can
  report `LOCKED` (`API-DIVERGENCE.md`, closed in place). Still owed, together:
  a `.user-status.is-locked` rule, the hardcoded hexes replaced with tokens, and
  an `art-director` verdict. Not done in TAS-246, which changed only the
  comments.
- **The admin user dialog never scrolls, so at a short viewport its buttons are
  unreachable by pointer** (`art-director`, TAS-188). Measured: at 500px tall,
  the reset dialog carrying a failure sentence is 579px starting at 11vh, so
  Cancel and submit sit below the fold with no scroll. `Esc` and the close
  control still work, so it is not a trap. Pre-existing — the block-an-`INVITED`
  dialog overflows at 561 — and it belongs to `Modal` rather than to any one
  dialog, which is why TAS-188 did not take it.
- **`BLOCKED` on the 22px scroll wash is below §7's contrast floor**
  (`art-director`, TAS-188 re-verdict — an upgrade from the first pass, which
  estimated "about 3.0"). Re-measured: **3.36:1** light at rest on that band and
  **2.82:1** with the row flash over it. 2.82 is under the 3:1 floor, which
  makes this an accessibility defect rather than a tight margin, and it is the
  tightest place in the whole Users table — tighter than anything the new
  `LOCKED` rule does, which bottoms out at 3.21 in the same worst case.

  Older than TAS-188 and not made worse by it: the wash, the row flash and the
  `BLOCKED` recipe all predate this story, which only measured the stack for the
  first time. Worth a pass over **the wash itself** rather than over each pill
  that crosses it — the band is a scroll affordance drawn over content, and any
  status pill in the table meets it at some scroll position. Reachable only
  where the table overflows, so phone portrait; at laptop and desktop the band
  is never drawn.
- **The reason counter measures the trimmed value while the textarea caps the
  raw one** (`api-contract-guard`, TAS-188 re-verdict).
  `AdminUserActionModal.tsx:182` sets `maxLength` from the raw length and `:195`
  counts from `trimmed.length`, so leading or trailing whitespace makes the hint
  report room the field will not accept. The direction is safe — nothing
  over-long can reach the wire — so it is cosmetic, and fixing it means deciding
  whether the cap should trim too, which is a question about the field rather
  than about the counter.
- **`errors.ts:53` says "The three do not share a status" where two of the three
  do** (`api-contract-guard`, TAS-188 re-verdict): the last-active-admin and
  not-in-`LOCKED` refusals are both 400. The enumeration directly below it is
  unambiguous and the sentence is wording rather than a contract claim, which is
  why it was left rather than opening another builder pass for one word.
- ~~**`BoardScreen.test.tsx`'s `makeIssue` fixture omits the five planning fields**
  (`release-reviewer`, TAS-189). The fake API is cast `as unknown as TaskaApi`,
  so every issue that suite sees has `undefined` where the type says
  `number | null`, and nothing can tell you: the cast defeats the typecheck by
  construction. `??` treats the two alike but `=== null`, `in`, `typeof` and
  `Object.entries` do not. Five `null` lines; do it with the UI half, which is
  the code that will read them.~~ Done in TAS-189's UI half (2026-09-11).
- **Two refusal-set edges where the client and the server differ harmlessly**
  (`release-reviewer`, TAS-189): the estimate rules test `Number.isInteger`
  before `< 0`, so `-1.5` is reported as "not a whole number" rather than "cannot
  be negative"; and `isDateOnly` refuses ISO expanded years (`+10000-01-01`) that
  `LocalDate.parse` accepts. Both refuse the same inputs the server refuses, in a
  different order or for a different stated reason.
- **`createIssue` orders its refusals differently in the two implementations**
  (`release-reviewer`, TAS-189): REST refuses a bad planning value before the
  project is checked, the mock throws `NOT_FOUND` for an inaccessible project
  first. Only observable on the pair "bad value on a project you cannot see".
- ~~**`GlobalSearch.test.tsx`'s `hit()` fixture omits `storyPoints`**
  (`api-contract-guard`, TAS-189) — same class as the `BoardScreen.test.tsx`
  line below, hidden by the same `as unknown as TaskaApi` cast. Fix both with
  the UI half.~~ Done in TAS-189's UI half (2026-09-11): both fixtures and a
  third one in `BoardScreen.test.tsx` carry the five fields now.
- ~~**`RestTaskaApi.updateIssue` does not bump `version` while the mock does**
  (`api-contract-guard`, TAS-189): the update response DTO carries no `version`,
  so REST cannot. Pre-existing parity drift, now over eight fields instead of
  three.~~ **Closed by [TAS-246](https://jira.ozero.dev/browse/TAS-246)
  (2026-10-07).** Both implementations write through `PATCH` with `If-Match`
  and return the server's answer, version included. The panel merges that
  version into its cache, and nothing on the client invents one.
- **A `NaN` estimate is refused as "not a whole number of minutes"** rather than
  as "not a number" (`api-contract-guard`, TAS-189): `storyPoints` gets an
  explicit finite check and the estimates get one only as a side effect of
  `Number.isInteger`.
- **`isDateOnly` accepts `0000-01-01`**, which `LocalDate.parse` accepts and the
  Postgres `date` type does not (`api-contract-guard`, TAS-189).
- **Which server layer refuses a negative estimate is unsettled**
  (`frontend-builder`, TAS-189). The pending contract gives both estimates
  `minimum: 0` and the gateway's generator runs with `useValidation=true`, so a
  generated `@Min(0)` on a `@Valid` body would refuse it in bean validation and
  it would never reach the gRPC validator the divergence entry credits. Cannot
  be settled without the generated sources. It does not change what this client
  refuses, only which layer the record names.
- **Three planning-field claims want one probe each — reachable since
  2026-09-11, when backend PR #148 merged and the deployed gateway's
  `/v3/api-docs` started declaring the five** (`api-contract-guard`, TAS-189;
  still unprobed on the UI half, which was mock-backed): what status a story-points value at
  or above 1000 actually produces (the record says 500 as a *code read* and has
  guessed wrong twice already), what the gateway does with a fractional estimate
  under Jackson 3, and which message a REST caller sees for a malformed date.
  All three were unreachable while the fields were unserved, all three are
  written up as unobserved, and all three are one request each against a
  throwaway issue now. Nothing else tracks them. **For `PATCH`, the second is
  answered from code** (TAS-246, read at develop `60d62ee`): the gateway refuses
  a fractional estimate with 400 "… must be an integer number of minutes"
  (`API-DIVERGENCE.md`). It is still open for create. The first is candidate
  ask C3 under "Left by TAS-246".
- **`docs/contract/pending/pr-147-TAS-131.yml` is pinned at `f53dca384486`
  while backend PR #147's head is `deeedbf3fff8`** (`api-contract-guard`,
  2026-09-11, from `npm run contract:pins` during TAS-189). Backend drift, not
  ours; diff the two heads before anything else is written against TAS-190's
  extract, and re-pin or say the contract half did not move.
- **`TaskaApi.ts:106` calls a code read "measured"** (`frontend-builder`,
  TAS-189). It describes reading two backend services' source at PR #146's head,
  not a probe. It was not wrong when TAS-188 wrote it — the word was not
  reserved then. TAS-189 narrowed "measured" to mean observation and left every
  other use of it honest, so this is the one straggler, and it is one word.
  (`TaskaApi.ts:62`, `:542` and `:561` also say "measured" and are correct:
  those are live probes against the deployed gateway.)
- **`RestTaskaApi.ts:438`'s comment carries the same staleness TAS-191 corrected
  in the documents** (`release-reviewer`, TAS-191): it justifies the per-issue
  hydration by saying the list DTO omits fields the board needs, and on the
  vendored contract `ListIssuesResponseDto.items` is now `IssueResponseDto`,
  which carries them. **Both halves closed by TAS-195**: the measurement was
  taken on 2026-09-08, the gateway agreed with its own contract, and the
  hydration came out with the comment that justified it.
- **A third intermittent test signature, on `AdminScreen.test.tsx`**
  (`release-reviewer`, TAS-190): "lands on the last page when the address names
  one past the end" failed once in four `npm run check` runs with
  `expected 999 to be 2`, and was green in the other three and in isolation.
  Unrelated to attachments by subject; TAS-190 adds roughly 1.9k lines of tests
  to the same parallel run and can only have raised contention rather than
  caused it. Recorded beside the two Playwright flakes already here — three
  signatures is the point at which the run's parallelism is worth looking at
  rather than each test.
- **A failed list read can turn a failed confirm into a false reassurance**
  (`release-reviewer`, TAS-190). `BoardScreen` counts same-named attachments
  from `queryClient.getQueryData`, which is `undefined` when the list read
  failed. A failed read plus a failed confirm plus a pre-existing file of the
  same name yields "it was attached after all" when it was not.
- **Two attachment states ship having been rendered only under jsdom**
  (`release-reviewer`, TAS-190): `.attachment-note`, the info tone, has no mock
  trigger because the confirm-fails path throws before recording one; and a
  successful upload announces nothing — the live region stays empty and only the
  row appears.
- **`IssueEventType` carries `PRIORITY`, which the backend enum does not have**
  (`api-contract-guard`, TAS-190). A priority change is `UPDATED` on the server.
  The mock emits `PRIORITY` and `historyText` gives it its own sentence, so that
  sentence exists only in mock mode. Belongs with the four-missing-members line
  below — and that line says "nine members", which was true when it was written
  and is eleven now.
- **`CreateAttachmentUploadUrlInput`'s comment says the gateway forwards
  `fileName`** (`api-contract-guard`, TAS-190). It does not:
  `GrpcIssueAttachmentServiceClient.createAttachmentUploadUrl` builds the body
  from `contentType`, `sizeBytes`, `actorUserId` and `issueId`, and the field
  dies at the gRPC boundary. The comment's conclusion — that it decides nothing
  at leg one — is unaffected, only its reason.
- **Every attachment failure surface drops the request id**
  (`api-contract-guard`, TAS-190): the read error and the notice both print the
  message alone, where `ApiNotice` and `AdminError` render `RequestId`. Matches
  the comments, links and labels sections beside it, so it is panel-wide and
  pre-existing rather than this story's — and it is the half of the toast gap
  already recorded above that is actually cheap to close.
- **`attachmentEmptyRefusalMessage` is called the server's own words and is not**
  (`api-contract-guard`, TAS-190). For this route the gateway's `@Min(1)` answers
  `"Invalid request parameters"` and `validateFileParams`'s
  `"File size must be positive, got: N"` is unreachable. Message-only, and the
  panel writes its own sentence anyway — but the comment claims a provenance it
  does not have, which is the class this story spent a round correcting.
- ~~**`.form-error` measures 3.17:1 in light, and every caller but one still
  uses it.**~~ Graduated to
  [TAS-192](https://jira.ozero.dev/browse/TAS-192) on 2026-09-06, on
  `art-director`'s recommendation that it should not wait: it is a §7 contrast
  failure in **ten** callers — eight in `BoardScreen`, plus login and projects,
  and **five of the ten inside the issue panel alone** — which survives entirely
  on its own and disappears with no mock or compensation, which is this
  repository's test for a story over a line here. TAS-190 gave the attachments
  section the §5.6 recipe and measured it at 17.88:1 light and 15.73:1 dark, so
  the follow-up is mostly deletion. The reason not to wait is that two recipes
  now coexist in one panel, and the longer they do the likelier the next feature
  copies the wrong one.
- **`RestTaskaApi` and the mock disagree on the code for an over-size file**
  (`frontend-builder`, TAS-190): `refuseAttachment` throws `INVALID_ARGUMENT`
  for all three arms while the mock throws `OUT_OF_RANGE` for the ceiling. Both
  are 400 and the picker refuses before either is reached, so nothing observable
  depends on it — but it is the parity class this series has treated as
  blocking everywhere else, and one of the two is wrong against the server.
- **Four issue history event types the backend already emits fall into
  `historyText`'s catch-all** (`frontend-builder`, TAS-190). Our
  `IssueEventType` is nine members; the backend enum is fourteen.
  `LINK_CREATED`, `LINK_DELETED`, `LABEL_ADDED` and `LABEL_REMOVED` are emitted
  today and every one of them renders as "updated this issue" in the activity
  feed. TAS-190 added only the two attachment members it needed. This is a
  feed-accuracy gap that predates it and wants doing as one pass over the union
  and `historyText` together.
- **Three attachment controls sit below §7's 44px touch target**
  (`frontend-builder`, TAS-190): "Attach a file" at 109×29 and each delete at
  32×32, at 390. They match their shipped neighbours exactly — `Link` is 47.9×29
  and "Remove link" is 32×32 — so this is three more instances of a gap §7
  already records rather than a new one, and fixing them alone would put a 44
  control immediately above a 32 one, which is the paired mismatch §7 warns
  about. Wants a pass over the panel's small controls together.
- **A presigned download opens a tab rather than saving a file**
  (`frontend-builder`, TAS-190). MinIO's presigned GET carries no
  `Content-Disposition` and the `download` attribute is ignored cross-origin, so
  images and PDFs render inline. `window.open` returning `null` is caught and the
  row then offers the link directly, but that fallback has been exercised only
  against a stub, never against a real popup blocker.
- ~~**A no-op update bumps `version` and `updatedAt` in the mock and not on the
  server** (`frontend-builder`, TAS-189). `IssueServiceImpl.updateIssue` returns
  early without saving when the computed payload is empty; the mock always
  writes. Pre-existing and identical for summary-only edits before this story,
  so not introduced here — but it is a real mock/server divergence and the
  interchangeability rule says it should either be closed or written up. This is
  the writing-up.~~ **Closed by [TAS-246](https://jira.ozero.dev/browse/TAS-246)
  (2026-10-07).** The mock's `PATCH` returns the issue unchanged on a no-op, with
  no version bump, no `updatedAt` change and no history, which is what the
  server's `PATCH` does.
- **A planning edit writes the mock's generic history event, not the server's
  per-field payload** (`frontend-builder`, TAS-189). Wants doing with the UI
  half, where the activity feed will actually show one. **Still true after
  TAS-246's `PATCH`**, and with one more mismatch beside it: the mock writes
  `PRIORITY` for a priority change where the server writes `UPDATED` (the
  `IssueEventType` line above). Kept deliberately in TAS-246.
- **`JSON.stringify({x: NaN})` emits `null`, and `null` means "clear the field"**
  (`frontend-builder`, TAS-189). `Number("")` from an emptied numeric input
  would therefore erase a value rather than fail. Guarded with `Number.isFinite`
  in the API layer and tested on both implementations — the line is here because
  the UI half will build the inputs that can produce it, and the guard must not
  be read as belt-and-braces.
- **A `LOCKED` account keeps full product access on a token minted before the
  lock** (`api-contract-guard`, TAS-188). Broader than the profile-menu line
  below it: `AuthServiceImpl.validateUserStatus` rejects `BLOCKED` and
  `INVITED` and does not reject `LOCKED`, and `AuthServiceImpl.refresh` does
  not call it at all — so a locked account is stopped at the sign-in form and
  nowhere else. A backend ask, and one for after PR #146 merges rather than a
  change to it. **Filed 2026-09-08 as
  [TAS-198](https://jira.ozero.dev/browse/TAS-198)** — the branch stopped moving
  when PR #146 merged on 2026-09-07.
- **`reset-lockout` declares no `default` response in its openapi block**
  (`api-contract-guard`, TAS-188), so the 500 the status round trip currently
  produces is an undeclared status on that route. Minor beside the 500 itself,
  which is on TAS-107 and TAS-108.
- ~~**The gateway disagrees with itself about the user status vocabulary**
  (found on the TAS-188 contract read, 2026-09-05). At backend PR #146's head
  `UserStatusDto` has four values including `LOCKED`, while the same service's
  `GatewayUserStatus` — the enum behind `GET /users/me` — has only three plus
  `UNSPECIFIED`, so `AuthMapper.toGatewayUserStatus` sends a locked account
  through `default -> UNSPECIFIED`. A pre-lock token still works
  (`validateUserStatus` rejects `BLOCKED` and `INVITED`, not `LOCKED`), so the
  profile menu can be opened by an account whose status the gateway will not
  name. The frontend guards the render; it cannot fix a value it is not sent.
  A backend ask, and one for after PR #146 merges rather than a change to it —
  filing it against an open PR would land on a moving branch. **Filed 2026-09-08
  as [TAS-197](https://jira.ozero.dev/browse/TAS-197)**, with the vocabulary
  re-read off the deployed gateway rather than off the PR head: its
  `UserStatusResponseDto` carries all four values and its `GatewayUserContext.status`
  still carries three plus `UNSPECIFIED`, so the merge made the disagreement
  permanent instead of resolving it.~~ **Closed by
  [TAS-197](https://jira.ozero.dev/browse/TAS-197)** (`04546f1` through
  `c7ff2a3`, on the stand with the `60d62ee` deploy of 2026-10-07; Done in
  Jira). `GatewayUserStatus` has `LOCKED` now. What it left behind, an unknown
  status answering 500, is a candidate ask under "Left by TAS-246".
- **Two status pills now exist for one enum.** The profile menu's
  `.user-status` (§4.16) colours `ACTIVE` green and `INVITED` amber from four
  literal hexes that are in no §2 palette; the admin Users pill keeps colour
  for `BLOCKED` alone, per §1. The admin one is the reading DESIGN.md supports
  and the profile one predates it, so this is not a defect introduced by
  TAS-186 — but one enum wearing two visual languages in one product is worth
  one pass, together with getting those four hexes out of `styles.css`.
- **`Modal`'s `footer` prop has no caller and `.modal-footer` has no §4.11
  fill.** §4.11 puts a modal's buttons in a footer on `--surface-2` with a top
  border; every modal in the product instead ends its form with
  `.modal-actions`, and TAS-186's dialog follows them rather than being the one
  modal that looks different. Either implement the footer everywhere or write
  the actual pattern into §4.11 — the current state is a spec no caller obeys.
- **Answered during the TAS-186 review, kept because the answer is worth
  keeping:** the admin user writes do **not** share one status.
  `Cannot block/unblock user with current status: X` is `ABORTED` → 409, and
  `Cannot block the last active global admin` is `FAILED_PRECONDITION` → **400**
  (`RestErrorMapper.mapGrpcCodeToHttpStatus`, `GatewayErrorHandler`,
  `DomainStatus` on `feature/TAS-107`, read by `release-reviewer`). The body
  carries the gRPC code's own name, so `isConflict` reads both codes and the
  status, and the code arms are load-bearing rather than a mock accommodation.
  What is left is one probe on the day TAS-107 deploys, to confirm the table
  against the running gateway rather than against the branch's source.
- **`role="status"` on the Users section's announcement is never cleared.**
  After a change is announced, the sentence stays in the accessibility tree for
  as long as the section is mounted — harmless to a screen reader, which
  announces the *change*, but it means a reader browsing the page later meets a
  stale statement about an account. The fix is a timer like the copy
  confirmation's, or clearing it when the list catches up; neither is obviously
  right, which is why it is here rather than in the change.
- **The 550-character ceiling is enforced in the mock and not in REST.** It is
  the one place the three modes are not interchangeable, and it is deliberate:
  the field carries `maxLength`, so the UI cannot produce an over-long reason,
  and a second client-side length check would be a weaker copy of a rule the
  server states. The mock has it because the mock is the reference
  implementation and a hand-made call has to hit the same wall. Recorded so the
  asymmetry reads as a decision rather than an oversight.
- **The section holds one status override at a time.** A second write started
  while a failed refetch is still holding the first drops the first: the state
  is a single slot keyed by the last write. Bounded — the next successful list
  read makes both moot — and it degrades to ordinary staleness rather than to a
  contradiction, since what is dropped is a *correction* to a stale row, not a
  claim of its own. A map keyed by user id would close it; not worth the second
  data structure until somebody is blocking accounts two at a time through a
  broken connection. (`release-reviewer`)
- **The mock writes neither the audit row nor the outbox row a block does.**
  The backend writes an `admin.audit_log` row and an `auth.outbox_events` row
  (`USER_BLOCKED` / `USER_UNBLOCKED`) in the same transaction as the status
  change; `MockTaskaStore.changeUserStatus` writes only the status. So after a
  write in mock mode the Events journal and the future Audit section show
  nothing, and against the gateway they will show two rows — the one place this
  feature's mock is thinner than the server rather than merely different. It
  costs nothing today because neither section is read after a write, and it will
  cost something the moment Audit exists. (`api-contract-guard`)
- **`TAS-108` is no longer recorded anywhere.** It was one of the two stories
  the Users placeholder advertised; TAS-186 removed the placeholder and with it
  the `stories: ["TAS-107", "TAS-108"]` line in `sections.ts`, and nothing in
  this repository now says what TAS-108 was going to add to the section. Read
  the story and either fold what it covers into a note here or let it speak for
  itself in Jira — but the current state is a dropped reference, not a closed
  one. (`api-contract-guard`)
- **`.modal-layer` is `position: fixed` with no `overflow: auto`.** A modal
  taller than roughly 89vh (the layer's `padding-top: 11vh` plus its own height)
  has no scroll path at all and its footer is simply unreachable. Not triggered
  today — the Users confirmation measures 559px at 1440 and 579px at 390 — but
  it is now the tallest confirmation in the product, and the thing that would
  push it over is a long gateway message in the failure block, which is the one
  state where the buttons matter most. The fix is `overflow: auto` on the layer
  plus `align-items: safe center` reasoning from §5.1's login card, and it is a
  change to the shared component. (`art-director`)
- ~~**There is no global `.secondary-button:focus-visible`, so most of them have
  no focus style at all.**~~ Closed by TAS-299: one global `:where(...)` ring (DESIGN §7), Tab walk in `e2e/focus-ring.spec.ts`. The only two rules are scoped to `.issue-link-form`
  and `.issue-label-form`; every other secondary button in the product falls
  back to Chrome's `outline: auto` — the ring §7 already rejects by name for
  `.icon-button`, because Chrome derives it from the reader's *system* accent
  colour and it is therefore not a §2 value at all. Sharpest in the admin Users
  section, where the pager's Previous/Next sit eight pixels below a control that
  does draw `2px var(--accent)`: two buttons in one plane differing in exactly
  one thing, and it is that one of them cannot be seen to have focus. TAS-186
  kept a local rule on `.admin-user-action` for precisely this reason. Belongs
  on §7's TAS-142 list as a named line rather than an implied one, together with
  the `.segmented button` entry in the TAS-185 block below — the same gap in a
  different control, and worth closing in one pass rather than two.
  (`art-director`)
- **The profile menu colours all three statuses; the admin section colours
  one.** §4.16's `.user-status` gives `ACTIVE` a green pill and `INVITED` an
  amber one from four literal hexes that are in no §2 palette, while §5.8's
  Users pill keeps colour for `BLOCKED` alone per §1. One enum, two policies,
  and the §5.8 one is the reading DESIGN.md supports. Deliberately out of
  TAS-186's scope — it is §4.16 debt and predates the section — but it is now
  visible in two places at once. Fold it in with getting those four hexes out of
  `styles.css`. (`art-director`, raised again on the TAS-186 review)
- **The Playwright suite times out under CPU contention, and it is not
  understood.** Two occurrences, same signature, on `e2e/admin-console.spec.ts`
  — the Data section's own pre-existing tests, untouched by TAS-186. First:
  `frontend-builder`'s `npm run check` came back with 9 failures in a run that
  took 2.9m against the usual 1.5m. Second: the orchestrator's post-fix run came
  back with 6 failures, all on the `laptop` project, all 30-second timeouts on
  `page.goto` / `click` / `fill`, in a 2.3m run — while other agents were
  driving browsers. The file then passed 17/17 in isolation on both `laptop` and
  `mobile`, and full re-runs were green each time. `release-reviewer` ruled out
  the new seed as the cause: the orchestrator's own green pre-fix run already
  contained both new accounts and the new spec. What is *not* established is
  whether this is Playwright's own worker contention, the dev server the suite
  starts, or the machine. Recorded as unexplained rather than as "flaky,
  ignore", because the two runs that failed are the only evidence anyone has and
  discarding them is how a real timing bug survives. Worth one deliberate
  experiment — the same commit run with `--workers=1` under load — before
  anybody adds a retry.

- **The Users table's action column sits past the right edge at 390.** Same
  shape as the Data table's open-row link, which §5.8 already accepts, and it
  is reachable by scrolling the labelled, focusable region. Worth revisiting
  with the rest of the area's phone story rather than on its own — §5.8 names
  the real fix there (a collapsible catalog, and by extension a narrower
  layout), and a one-off sticky column here would be a second pattern.

### Left over from the TAS-185 reviews (2026-08-24)

- **`.issue-link-form .segmented button:focus-visible` loses 3.56px of its ring**
  to `.issue-panel-body`'s clip at 390 — measured by `release-reviewer` by real
  keyboard traversal, not by reading. Same shape as the notification-row defect
  TAS-185 fixed, and the same `-2px` answer applies. Pre-existing since TAS-179
  and deliberately left out of that story, which covered only the controls it
  touched. Two other positive cuts turned up in the same sweep and are also
  pre-existing: `issue-card` (0.73) and `panel-backdrop` (1.0).
- **`.segmented button` still has no focus style at all** — TAS-185 closed the
  `.icon-button` half of §7's entry and left this one open. Recorded so the
  half-closed register is not read as a closed one.
- ~~**The empty and loading inbox is a bare 45.8px strip**, with "Mark all read"
  enabled over nothing (§5.6 wants four distinguishable states; §4.1 has a
  `disabled` recipe). Unchanged by TAS-185, but its exposure changed in kind
  rather than degree: on a board an empty inbox was something you reached after
  opening a project, and on `/projects` it is what a new account meets on its
  first screen. (`art-director`)~~ Done in TAS-608: each state has its words
  (DESIGN.md §4.12), and the button is drawn only over rows.
- **The bell is 32×32 at every width** against §7's 44 touch floor, ~~and its
  accessible name still carries no unread count~~ (the name half closed in
  TAS-243). Pre-existing, and now on three screens rather than one. The touch half folds into the pseudo-element
  remedy §7 already commits to for the primary button and the search field —
  worth doing as one pass over all of them rather than four entries.
- **At 320 and 340 the search placeholder is still clipped** (needs 75.05, gets
  54 and 74). Knowingly exempted from the spec's placeholder assertion below
  375, and accepted by both reviewers: the defect TAS-185 fixed was "cannot see
  your own query", which is gone. Recorded because the exemption is a decision,
  not an oversight.

### Left over from the TAS-183 reviews (2026-08-24)

- **`.primary-button` has no `:hover`, `:active` or `:focus-visible` rule
  anywhere**, so §4.1's interaction recipe is missing entirely — and the focus
  half fails light/dark parity rather than merely being weak: Chromium's UA ring
  is `#005FCC` on `--accent #4f46e5`, **1.04:1 and invisible**, while dark gets
  `#99C8FF` and reads fine. Sharpest on `/projects` now that the field beside it
  matches in height, radius and centre line and shows a proper
  `2px var(--accent)` outline on focus: two adjacent controls differing in
  exactly one thing, and it is that the primary one is the one you cannot see
  focus on. TAS-183 did not make it worse — identical ring at 34 — it removed
  the last excuse for the pair looking different. (`art-director`)
- ~~**`markRead.mutate` fires before the notification's target resolves**, so a
  notification whose issue read then fails is marked read and drops out of the
  unread filter: the one thing the reader could not act on becomes the one they
  cannot find again. Left as is on purpose — deferring mark-read until after the
  navigation would make every successful click feel slower to protect a rare
  failure — but the trade is real and worth revisiting if the read gets slower.
  (`api-contract-guard`)~~ Moot since TAS-243: there is no read between the
  press and the route any more.
- **A notification row's timestamp measures 2.76:1 on hover, in light only.**
  At rest it is 3.14 light / 3.05 dark and clears §7's 3:1 meta floor; on
  `--surface-2` the light value drops under it, and hover is exactly the state a
  reader is in while deciding whether to press. TAS-183 promoted the *inert*
  row's line to `--fg-2` (6.38 / 7.03) because that node became the only signal
  an inert row carries — the ordinary rows were left as they were, which is why
  this stays open rather than closed. Dark hover measures 3.18 and is fine, so
  this is a single-theme gap. (`art-director` found it, `frontend-builder`
  reproduced the figures independently.)
- **Probe `GET /api/v1/issues/{issueId}` with a non-member token.** One curl
  settles whether the mock's new membership predicate is fidelity or fiction:
  the gateway's siblings (`GET /projects/{id}`, `…/issues`) answer `403` to a
  non-member, the contract declares only `200` and `default` here, and nobody
  has ever asked this route. If it answers `200`, the mock is now the *stricter*
  of the two and the divergence runs the other way. Recorded because
  `API-DIVERGENCE.md` files it with "Removal: none" — which leaves the
  assumption permanent by default rather than pending. Any session holding two
  tokens closes it in thirty seconds. (`api-contract-guard`)
- **The body-UUID fallback takes the *first* UUID in the body**, so a body that
  led with a user or project id would 404 rather than resolve. Degrades to the
  `ApiNotice`, never to a wrong destination, and no current wire data does it.
  (`release-reviewer`)

### The webfont is a measurement hazard, not just a load-time one (TAS-181, 2026-08-24)

Graduated to [TAS-182](https://jira.ozero.dev/browse/TAS-182) the moment it was
understood; recorded here because the *method* outlives the fix.

A green local gate and a red CI on the same commit were both honest. The suite
runs against `localhost`, but the **product** links Hanken Grotesk from
`fonts.googleapis.com` with `display=swap`, so a run without that request
measures the fallback stack — a different product. Blocking the request
reproduced the CI failure verbatim, first try.

Two things fell out that are worth more than the fix:

- **A test can pass on 1.5px of slack and read as robust.** The rewrap staging
  had 100.52px of row for text that measures 99.03 with the webfont and 104.24
  without. Six pixels of font decided it. The staging is now built to leave
  ~91px, and every height in that test is measured from the page rather than
  written as a constant.
- **`document.fonts.check("13px 'Hanken Grotesk'")` returns `true` with the
  stylesheet blocked.** It answers "can this text be rendered", and a family
  nothing ever defined renders fine in the fallback — so the first gate written
  against it passed while the assertion it guarded failed. The honest detector
  asks the font set: `[...document.fonts].some(f => f.family.includes(…) &&
  f.status === "loaded")`, which is false for absent *and* for still-loading and
  therefore covers the block and the race with one poll.

### Found while fixing the panels' presentation (TAS-181, 2026-08-24)

- **The last `.notification-item` has no focus style of its own**, so it takes
  Chromium's `auto` ring — and its bottom edge is exactly the panel's clip
  boundary (measured 320.39 = 320.39, radius 13, `overflow: hidden`), so that
  ring is cut off at the bottom and squared at the corners. Two defects in one
  row, and the second is the same family as the one TAS-181 just fixed on the
  search panel: a square-cornered child sitting on a rounded clip. Left out
  deliberately — the story was about the two the owner reported, and the
  notifications rows want their own focus recipe rather than a corner patch.
- **A notification body breaks an issue key across lines at its hyphen** — at 390
  the narrowed panel splits `TAS-` from `103`. The width floor does not reach it
  (at 375 the same string wraps cleanly, so it is not a width problem), and it
  wants a non-breaking span around the key rather than more room.
- **`scroll-padding-top` biases keyboard scrolling, not pointer scrolling.** A
  wheel-scrolled list that stops at an exact row boundary, with the pointer then
  hovering that top row, still puts a square ring corner in the panel's arc.
  Unreachable from the keyboard path, and not fixable in CSS without giving up
  full-bleed rows.
- ~~**The trigger's position is republished on `window.resize` only.** … Fonts
  load long before the first click, so a `ResizeObserver` on the bar was judged
  not worth the wiring.~~ **The judgement was wrong and the reasoning names the
  wrong cause.** `art-director` measured it: the board bar grows **97 → 141** at
  390 when the project data lands, which fires no resize event, so the published
  `--trigger-bottom` stays at 42 while the bell moves to 86 — the clamp then
  overstates the room by 44px and a full inbox runs 32px past the fold at
  390×560. Not a webfont, and not hypothetical: it is the ordinary board-load
  path. It was also a regression, because the CSS percentage it replaced
  self-corrected on rewrap. Fixed inside TAS-181 with a `ResizeObserver` on the
  bar and on `documentElement`. Kept struck through rather than deleted, because
  the interesting part is not the defect but that a risk was recorded with a
  plausible cause, and the plausible cause was the wrong one — which is what made
  the judgement look safe.

### Found while clamping the panels (TAS-179, 2026-08-23)

- **The notifications popover overflows a short desktop viewport.** At
  **1440×420** with a full inbox it runs 13.3px past the bottom. Untouched by
  TAS-179 — the vertical clamp added there is scoped to ≤820, and above the
  breakpoint the popover keeps its original bell-relative top of 47.5 — so this
  is a pre-existing defect of the desktop anchor rather than one that story
  created. Measured while sweeping the same question the story fixed below the
  breakpoint; recorded rather than widened into the diff.
- **On a phone the popover's list stops halfway down the page and cuts its last
  row against the card beneath** (`art-director`, TAS-243, 390×844 both
  themes). Not paint-through: the panel is opaque. §4.12's 340px list cap cuts
  a row mid-glyph, the card below starts one pixel under the panel's edge, and
  both planes are `--surface` with only an 8%-white border between them in
  dark. Predates TAS-243 — it shows on the mock now because the seed grew from
  three rows to five; with the gateway's twenty it always has. Proposed fix,
  which needs §4.12 amended first: inside the existing ≤820 block, which
  already clamps the panel to `100vh - var(--trigger-bottom) - 18px`, let the
  list fill it (`max-height: none; flex: 1 1 auto; min-height: 0`), so it ends
  18px above the viewport edge.

### Left over from the TAS-179 design pass (`art-director`, 2026-08-23)

Past the report's cap. Its four blocking findings were fixed in the story; these
were not.

- **The global search shows a 420×46 `--shadow-pop` panel to say "Type at least
  three characters"** on keystrokes 1 and 2 of every single search. A popover
  with the weight of a result list, carrying an instruction the reader is one
  keystroke from not needing.
- **`role="status"` regions in `GlobalSearch` are mounted and unmounted rather
  than updated in place.** Screen readers announce it today, measured, but the
  robust pattern is one persistent region whose text changes — a region that
  appears at the same moment its text does is at the mercy of the reader's
  timing.
- **`SearchHitsGroup`'s head is a `<strong>`,** so the group cannot be reached
  by heading navigation. It is a landmark in everything but markup.
- **A last keystroke that kills every local match moves cards out of the columns
  and into the hits band for about 200ms** before the debounce catches up. The
  cards are never wrong, but they travel.
- **The `aria-disabled` unopenable row carries none of §4.1's disabled recipe** —
  it is visually identical to a live row apart from a 10.5px `--fg-3` note.
  Unreachable against the mock, where search is already scoped to visible
  projects, so it was reviewed from code only.

Two states in this change could not be exercised at runtime at all, and that is
worth keeping: **the mock has no failing path for `searchIssues`**, so the error
branch of both new reads is reviewed from source; and `VIEWER` is unreachable
while `VITE_TASKA_ASSUME_PROJECT_ADMIN` is set (it was, then; the flag went in
TAS-224). Neither is a defect. Both are
places where "verified" would be the wrong word.

### Left over from the TAS-179 contract pass (`api-contract-guard`, 2026-08-23)

Measured against the deployed gateway without a token, which is what made the
first two visible at all. Past the report's cap, so recorded rather than
triaged.

- **Graduated to [TAS-202](https://jira.ozero.dev/browse/TAS-202), 2026-09-09**:
  its own reason for being a note — "the callers pass fixed sizes" — is what that
  story stops being true the moment the board sends a computed page.
  **The gateway edge rejects `page < 0` and `pageSize` outside `1..100`
  pre-auth; the mock validates neither**, and `page: -1` there silently yields
  an empty slice. Unreachable today — the callers pass fixed sizes — but it is
  the reference implementation being laxer than the thing it models, same class
  as the membership scoping bug the same pass found and fixed.
- **The mock trims a query before measuring its length; the gateway counts raw
  characters.** Verified: `?query=%20%20` passes the edge. So `"ab "` is
  refused locally and would be accepted-and-empty remotely. Deliberate, and in
  a code comment, but not in `API-DIVERGENCE.md`.
- **`BoardScreen.tsx:616` falls back from the server total to `issues.length`.**
  Both implementations always set `totalCount`, so the branch is unreachable —
  and if it were ever reached it would print a page size where a project total
  belongs, which is the exact lie the story was written to remove. Worth
  deleting rather than documenting.
- The locally reproduced too-short message is the *service's* wording. For an
  empty or one-character query the edge answers `"Invalid request parameters"`
  instead, so `SEARCH_QUERY_TOO_SHORT_MESSAGE` is verbatim for one of the three
  lengths it covers. Only a developer reading a thrown error sees it.

### Left over from the TAS-179 review (`release-reviewer`, 2026-08-23)

Beyond the report's three-item cap, so recorded rather than triaged. None of
them blocks the story.

- **`GlobalSearch` sets `aria-expanded` from `listboxOpen` alone**, so it reads
  `false` while the too-short, searching and no-match panels are on screen.
  Deliberate and documented in the component — those panels are not a listbox —
  but a strict ARIA 1.2 reading wants either a popup role on the panel or the
  expanded state to follow the panel rather than the list.
- ~~**An unlinkable hit can be arrowed onto and does nothing when opened.** A hit
  whose `issueKey` prefix matches no known project is `aria-disabled`, which is
  right, but Enter on it is silent — no message, no reason. Rare by
  construction; loud enough to be confusing when it happens.~~ **Gone with
  [TAS-246](https://jira.ozero.dev/browse/TAS-246) (2026-10-07).** No hit is
  unlinkable now: every hit opens `/browse/{issueKey}`, which the server
  resolves through by-key, and a key the reader cannot open draws §4.18.
- **Two search fields with different scopes now share `/projects`** — "Search
  issues" in the bar searches every project's issues, "Filter projects" in the
  heading narrows the cards. Both are correct and they are not the same
  question. Whether that reads as two fields or as one confusing one is
  `art-director`'s call, not a defect.
- ~~**Case-colliding project keys would collapse in `projectIdByKey`** and route a
  hit to the wrong project. Unreachable in the mock seed; the gateway has never
  been asked whether it treats `TAS` and `tas` as one key. Worth a probe before
  it is worth a fix.~~ **Gone with [TAS-246](https://jira.ozero.dev/browse/TAS-246)
  (2026-10-07).** The client no longer derives a project from a key prefix;
  by-key resolves the issue on the server. by-key matches the issue key
  case-insensitively (read at develop `60d62ee`), so if two project keys ever
  differ only in case, that is the server's collision to settle, not a client
  guess.
- **Graduated to [TAS-202](https://jira.ozero.dev/browse/TAS-202), 2026-09-09** —
  four lines under the block that story rewrites.
  **`summaryByProject`'s memo never memoises.** It depends on the `useQueries`
  result array, whose identity changes every render. Harmless — the body is
  cheap — but the memo is decoration, and a reader will assume it is doing
  something.
- **The admin Events focus tests race the refetch they assert against**
  (diagnosed 2026-09-09 while gating TAS-191, and the diagnosis is the value
  here). `settle()` is one `setTimeout(…, 0)` registered synchronously after the
  read is released; the refetch's commit reaches React on query-core's *own*
  `setTimeout(…, 0)`, registered later, in the microtask drain where the released
  read resolves. Same timers phase on an idle machine, a different one on a
  loaded run, and then `act` returns before the commit and the assertion reads
  the row as it was. Three tests in `AdminScreen.test.tsx` had it; TAS-191 fixed
  all three by awaiting the commit rather than assuming it. **What is not fixed
  is the pattern** — any future test in that file that asserts synchronously
  after `settle()` inherits the race, and the file has no helper that makes the
  right shape the easy one. A `settleAndCommit()` beside `settle()` would.
- **One more of the same family, seen only under artificial load**: with eight
  concurrent instances of `AdminScreen.test.tsx`, "lands on the last page when
  the address names one past the end" failed `expected 999 to be 2` — the
  assertion on `lastRowsQuery()?.page` runs after the heading resolves but before
  the clamp's second rows request goes out. Not reachable in the real suite as it
  stands; noted so the next person to see it does not re-diagnose it.
- **The board's rest error path has no test** (`api-contract-guard`, 2026-09-09,
  TAS-191 verdict, below its reporting cap). Nothing covers what `getBoard` does
  with the gateway's `500 INTERNAL_SERVER_ERROR`, nor that `requestId` survives on
  it; the describe's `answer` helper hardcodes a header getter that returns null,
  so it needs a `requestId` parameter and one case. Cheap, and worth doing with
  the first screen that calls the route rather than before it.
- **The mock serves one workflow for every issue type** (same verdict). The
  gateway fetches a workflow per `issueType`, so a project with per-type
  workflows would get different boards from mock and rest. `MockTaskaStore` holds
  a single `workflow` field, so closing it is a store-shape change rather than a
  comment — and no seeded project has per-type workflows, so nothing is wrong
  today.
- ~~**A notification whose body happens to contain a uuid is routed as an issue**~~
  **Moot since TAS-243**, which stopped reading the body for ids altogether; the
  record below is kept as it stood.
  (found 2026-09-09, reading the notification path against backend PR #151).
  `notificationTarget` falls back to the first uuid anywhere in
  `notification.body` and opens it as an issue id. Backend PR #151 adds
  `USER_BLOCKED` and `USER_UNBLOCKED` to the notification types, and those are
  about a *user*: if notification-service writes the blocked account's uuid into
  the body, clicking the row will read `getIssueById` on a user id and land on
  "This issue doesn't exist, or you don't have access to it." instead of doing
  nothing. **Probed 2026-09-10, and it does not reproduce for these two types.**
  They are no longer hypothetical: a plain user's inbox already holds eight
  `USER_BLOCKED` and eight `USER_UNBLOCKED`, days after backend PR #151 landed
  them. Their bodies read "Your account has been blocked. Reason: …" and carry
  **no uuid at all**, so the first-uuid fallback cannot fire on them. The same
  read found something worse for a different reason: `link` was empty on all
  twenty rows across five types, so that fallback is the only path any row in
  that inbox has. The guard is still worth having, and it is now about
  `ISSUE_ASSIGNED`, whose body **does** carry one — measured in the same read,
  which counted uuids per type: one of one for `ISSUE_ASSIGNED`, one of one for
  `MEMBER_ADDED`, two of two for `MEMBER_UPDATED`, zero of sixteen for the two
  new types. The types themselves
  need no frontend change: `notificationType` is inert in the render path, and the
  gateway already sends `LABEL_ADDED` outside the union without trouble.
- **An expired access token drew "Page not found" on the deployed stand**
  (observed 2026-09-09 on `taska.ozero.dev`, signed in as `admin`). The stored
  `taska.accessToken` had expired ~15 minutes earlier; `GET /users/me` and every
  other call answered `401 UNAUTHENTICATED "JWT token expired"`, and opening a
  project board rendered the not-found screen rather than refreshing the session
  or returning to `/login`. `RestTaskaApi` does have the machinery — a 401 retries
  through `tryRefresh` and, failing that, `SessionExpiredSignal` sends the user to
  the login form — so **what was not established is which half failed**: a refresh
  token that had also expired, a refresh answer that is itself a 401 mapped as
  not-found, or a deployed build older than the machinery. Reproduce with a fresh
  session and a short-lived token before filing; the observation is worth keeping
  because the screen it ends on tells the user the wrong thing either way.

- **`.modal-actions` scrolls with the modal body, where §4.11 wants a fixed
  footer plane** (`art-director`, 2026-09-11, TAS-189). TAS-189 made `.modal-body`
  scroll so a tall form's primary action is reachable on a phone; the finish is
  moving `.modal-actions` out of the body into a `--surface-2` footer with a top
  border, which needs a footer slot on `components/Modal.tsx` and `form=` on the
  submit buttons of all four consumers. Declined inside TAS-189 because it
  touches every modal for a phone shorter than 844px.

## Frontend stories already filed

Filed 2026-08-04 from the owner's own list, not from a review verdict. Each
frontend story is blocked by its backend half and ships mock-first meanwhile.

- [TAS-148](https://jira.ozero.dev/browse/TAS-148) — edit a project (name,
  description, **colour**) with the key shown read-only. Blocked by TAS-145.
  Takes over the Description-textarea item that used to sit above: the field
  stops being a silent no-op once the backend has somewhere to put it, and the
  same pass makes the create form send it. **Widened 2026-08-21** (owner's
  call, in Jira) to include a chosen project colour and a colour swatch in both
  the edit dialog and the create form; TAS-171 already draws every badge from a
  colour computed off `projectKey`, so what this story adds is the deliberate
  override on top, not the colour itself.
- [TAS-149](https://jira.ozero.dev/browse/TAS-149) — archive a project from
  the UI, plus the read-only board state for an archived one. Blocked by
  TAS-146.
  **Backend PR #159, which implements TAS-146, would not give it that board**
  (read at head `eda5169`, open and unreviewed, 2026-09-16). issue-service's
  `ProjectAccessChecker` refuses an archived project on every access check,
  including the reads: get, list, board and search each answer 400
  (`FAILED_PRECONDITION`). Meanwhile `listMyProjects` still returns the project.
  The project would show on the projects screen and its board would not open.
  Raised on TAS-146 before its review. Do not build TAS-149 against #159 until
  that comment is answered.
  **2026-10-20:** still unanswered at head `97464fe`, raised again.
  **Answered 2026-10-23 by the merge itself:** #159 merged at `919c1d6d` with
  reads open, the project left out of `GET /projects` and writes refused with
  `details.reason` `PROJECT_ARCHIVED`; TAS-149 was reworked onto that and ships
  the read-only board (API-DIVERGENCE, the #159 entry).
- [TAS-150](https://jira.ozero.dev/browse/TAS-150) — filed as a bug: no route
  guard exists, so a signed-out deep link lands on an empty projects screen
  with no way back to `/login`. Carries the auth-lifecycle item that used to
  sit above (`onAuthLost` from `RestTaskaApi` wired in `client.ts`) — the dead
  session ends in the same dead end.
- [TAS-151](https://jira.ozero.dev/browse/TAS-151) — show the global role in
  the profile menu. Blocked by TAS-147. Also wants a mock seed with both a
  plain user and a `GLOBAL_ADMIN`, which is the global-role twin of the
  VIEWER/MEMBER seed gap listed above.
- [TAS-152](https://jira.ozero.dev/browse/TAS-152) — admin entry in the
  profile menu for `GLOBAL_ADMIN` plus the `/admin` screen. Blocked by
  TAS-151. Filed when the console had nothing to show; the contract refresh
  below gave it content, so the screen it delivers is the shell TAS-155 fills
  rather than a permanent placeholder.
- [TAS-155](https://jira.ozero.dev/browse/TAS-155) — the read-only admin
  console itself, over the two `/readonly` endpoints the 2026-08-05 contract
  refresh brought in. Blocked by TAS-152 (the way in) and TAS-103 (the gateway
  half), so it shipped mock-first. TAS-103 landed on 2026-08-11 and moved the
  contract under it — [TAS-161](https://jira.ozero.dev/browse/TAS-161) followed
  it there and added the row card. Still mock-first, now because of
  [TAS-156](https://jira.ozero.dev/browse/TAS-156) and the null `primaryKey`.

## New contract surface not yet claimed by a story

The 2026-08-05 refresh of `docs/contract/openapi.yml` (backend develop
`25d0cf7000e5`) added three things, and all three are now spoken for —
`globalRole` by TAS-151, the `/readonly` endpoints by TAS-155, issue links by
TAS-157.

The 2026-10-23 refresh (TAS-387, develop `9a735db`) brought two surfaces no frontend
story has claimed yet: `GET /api/v1/project-stats` (TAS-211, backend #209) — the read
that removes the projects screen's 1 + 2N, TAS-202's to adopt — and the project
issue-type registry under `/api/v1/projects/{projectId}/issue-types` with
`ProjectContextDto.issueTypes` now required (TAS-385, backend #212). TAS-387's own five
routes are delivered by TAS-387.

- ~~**Issue links.** `GET`/`POST /issues/{issueId}/links` and
  `DELETE /issues/{issueId}/links/{linkId}`.~~ Delivered by
  [TAS-157](https://jira.ozero.dev/browse/TAS-157). The `viewLinkType` /
  `linkType` asymmetry this item flagged was not treated as a typo: it is
  modelled as an open string and written up in `docs/ai/API-DIVERGENCE.md`. The
  half this item asked for that is **still outstanding** is the check against
  the running gateway — no request has yet reached these endpoints.

The 2026-08-11 refresh (backend `b22a2e020574`, TAS-103) moved the `/readonly`
surface under the admin area and added the row-by-id endpoint;
[TAS-161](https://jira.ozero.dev/browse/TAS-161) followed it. Two asks it
raised and did not close:

- **The row card cannot tell `null` from "the server did not return this
  column".** It renders the catalog's columns and reads each one out of the
  row payload, so a column the response omitted shows the same `—` as a column
  that is genuinely empty. In a raw-data console those are different facts, and
  one of them is a bug report about the gateway. This needs a contract answer
  before a visual one: `ReadOnlySingleRowResponseDto` states nothing about
  which columns a row is guaranteed to carry. File against the contract, not
  against the console.
- **`primaryKey` is null on every real table**, so no row is clickable against
  the deployed gateway and the row card is mock-only. Recorded in
  `API-DIVERGENCE.md`; worth a backend story of its own, since the card is
  finished frontend work that nothing but this can switch on.

The 2026-08-23 refresh (backend `4241be2ec144`) brought two changes. The
search endpoint is claimed; the other is not:

- ~~**Issue search.** `GET /api/v1/issues/search`, the gateway half of
  TAS-110.~~ Claimed by [TAS-179](https://jira.ozero.dev/browse/TAS-179), with
  its runtime divergences filed as
  [TAS-180](https://jira.ozero.dev/browse/TAS-180) and written up in
  `API-DIVERGENCE.md`.
- **`notificationType` stopped being an enum.** The same refresh deleted
  `NotificationTypeDto` — a closed list of eleven values — and replaced the
  field with a bare `type: string` carrying `example: ISSUE_ASSIGNED,
  MEMBER_REMOVED etc.`. `src/domain/types.ts` still models `NotificationType`
  as a closed union of twelve, so the UI is now narrower than the contract, and
  a type the gateway invents next lands in a union that does not admit it.
  Exactly the family of the "status keys are open" entry in
  `API-DIVERGENCE.md` (closed by TAS-173), and it wants the same answer: narrow at the
  mapper rather than at the type. Found on 2026-08-23 while refreshing the
  snapshot for TAS-179; deliberately not fixed there, because a notification
  type has nothing to do with issue search and widening a story at snapshot
  time is how a reviewable diff stops being one. Note the twelfth value —
  `MEMBER_ROLE_CHANGED` was never in the enum the contract just deleted, so the
  union and the contract already disagreed before this.
  **Claimed 2026-09-11:** the source of truth is
  [TAS-217](https://jira.ozero.dev/browse/TAS-217) (`GET /meta`), the mapper
  defence is [TAS-173](https://jira.ozero.dev/browse/TAS-173), the `$ref` in
  the contract is [TAS-206](https://jira.ozero.dev/browse/TAS-206).
  **The UI half is done in TAS-243**: `Notification.notificationType` accepts
  any string, `NotificationType` is kept only as the list of names
  notification-service can emit (its 22-value enum plus the gateway's
  `UNKNOWN`, read at backend `5a8d805a3ac3`; `ISSUE_COMMENT_UPDATED` and
  `_DELETED` have no case in `NotificationFactory.create` and are never
  produced), and `MEMBER_ROLE_CHANGED` is gone. The contract half is
  unchanged: `NotificationTypeDto` still lists eleven and is `$ref`'d by
  nothing, while the stand already sends `LABEL_*` and `ISSUE_LINK_*`
  (measured 2026-09-28). The gateway mapper names thirteen kinds and sends the
  other nine through its `default` branch with a WARN per row
  (`api-contract-guard`, TAS-243) — the mapper cases and the `$ref` were added
  to TAS-206 as a comment. **Correction, 2026-10-19:** "`$ref`'d by nothing" is
  no longer true — #196 (TAS-217) `$ref`s `NotificationTypeDto` from
  `NotificationTypeMetaPairDto`, so `GET /meta` now publishes the eleven while
  the wire sends twenty-two. PR #200 (TAS-206, `7cdcf28`) fixed both halves —
  merged and deployed with develop `398285c` on 2026-10-19, `/meta` probed
  with twenty-three the same day; `API-DIVERGENCE.md`, "`GET /meta` lists eleven notification types".

The 2026-09-05 refresh (backend `8b8b3c5aca21`) brought seven endpoints and one
schema change. None was on the four open PRs this refresh was done for — they
landed on `develop` while this repository was looking elsewhere. **Three of the
five items below were claimed on 2026-09-08**, after the snapshot was refreshed
again to `96408229c1e4` and the deployed gateway was measured directly:

- ~~**Issue watchers, five routes.**~~ Claimed by
  [TAS-193](https://jira.ozero.dev/browse/TAS-193), which builds the `me` pair
  and the list and defers the two project-`ADMIN` routes: a watcher row carries
  only `userId`, and with no member read (TAS-137) there is nobody to name in a
  picker. Measured 2026-09-08 — `GET .../watchers` answers `200`
  `{totalCount, watchers[]}`, so the route is real and the array key is
  `watchers`, not `items`. `GET`/`POST
  /projects/{projectId}/issues/{issueId}/watchers`, `PUT`/`DELETE` on
  `.../watchers/me`, and `DELETE .../watchers/{userId}`. The `me` pair takes the
  user from the JWT and needs no body; the other two are project-`ADMIN` only.
  This is a real feature with a real UI (a watch toggle on the issue panel and a
  watcher list beside the assignee), not a mapping job, so it wants its own
  story rather than a corner of someone else's.
- ~~**`POST /admin/outbox/{service}/{eventId}/retry`.**~~ Claimed by
  [TAS-194](https://jira.ozero.dev/browse/TAS-194); the backend half merged
  2026-09-03 (PR #143) and the route is in the deployed gateway's own spec. The
  narrowing this item worried about is carried into the story rather than left
  here. The write half of TAS-106,
  which the Events section has never had. `service` is a closed enum of `auth`,
  `project`, `issue` — narrower than the service list the catalog returns, which
  is itself worth noticing before a retry button is drawn next to a row the
  endpoint cannot accept.
- **`GET /readonly/outbox/problematic-summary` is real now — and the
  measurement has been taken.** `TaskaApi.ts` documents it as existing "only in
  the TAS-105 branch", and the Problems view reads
  `OUTBOX_SUMMARY_UNSERVED_MESSAGE` off the deployed gateway to say so. **Probed
  2026-09-08** with a `GLOBAL_ADMIN` token: `200`, `{counts, events,
  notAllShown}`, two real `FAILED` events on `project` with
  `lastErrorMessage: "Failed to construct kafka producer"` and `attempts: 5`.
  The compensation is now describing a gateway that answers, so it can come out
  — worth folding into [TAS-194](https://jira.ozero.dev/browse/TAS-194), which
  opens that view anyway, rather than a story of its own.

  One thing that probe settles for TAS-194: `counts` names exactly `project`,
  `issue` and `auth` — the same three the retry route's `service` enum accepts.
  The Events section can therefore only ever draw a row whose service the retry
  endpoint takes, so the "narrower than the catalog" worry above is about the
  Data section's service list, not this one.
- ~~**`ListIssuesResponseDto.items` changed from `IssueShortResponseDto` to
  `IssueResponseDto`.**~~ **Measured 2026-09-08, and the answer is yes.** Against
  the deployed gateway with a `GLOBAL_ADMIN` token,
  `GET /projects/{id}/issues?page=0&pageSize=3` returns items carrying `status`
  (`"IN_PROGRESS"`), `description`, `createdAt` and a **populated** `labels`
  array — 1, 2 and 1 label across the three rows. Claimed by
  [TAS-195](https://jira.ozero.dev/browse/TAS-195). The same probe read the
  detail endpoint and got a non-empty `labels` back, which is the bug
  [TAS-178](https://jira.ozero.dev/browse/TAS-178) is about; that wants its own
  confirmation before the Jira story is closed.
  `RestTaskaApi.listIssues` hydrated every row from the detail endpoint because
  the short DTO carried no labels. The measurement was taken on 2026-09-08, the
  gateway agreed with its own contract, and the N+1 came out — a story of its
  own rather than a question in TAS-189's margin.
- **`NotificationTypeDto` is back in the vendored contract, and nothing
  references it.** It reappeared as a definition on two then-open PRs (#146,
  #118); #146 merged 2026-09-07, so the schema is now on `develop` and in the
  snapshot at `docs/contract/openapi.yml` — eleven values, `$ref`'d by nothing. The `notificationType` field is still a
  bare `type: string` with an `example`, so the entry above about the closed
  union stands unchanged; the schema coming back is not the enum coming back.

### `--fg-3` on `--bg` is below the contrast floor, in two places TAS-161 did not touch

Found while fixing the same defect on the admin error block (art-director,
2026-08-11). `--fg-3` measures **2.91:1** on `--bg` and **3.10:1** on
`--surface`, so most of the product clears §7's 3:1 meta floor and anything
sitting on the page plane does not:

- `.admin-copied` — the "Copied" / "Couldn't copy" confirmation at 11px. It is
  the visible half of an action's result, not meta at all; `role="status"`
  covers a screen reader and nothing covers a sighted reader.
- `.admin-count` — the "27 rows" caption in the plane head.

Both are one-token changes to `--fg-2`. Left out of TAS-161 deliberately: both
predate it, neither is in its diff, and widening a story at merge time to sweep
adjacent instances is how a reviewable diff stops being one. Worth doing as a
pass over every `--fg-3` on `--bg` rather than two spot fixes, since the pattern
is what recurs.

## Backend asks already filed

- [TAS-139](https://jira.ozero.dev/browse/TAS-139) — 500 on commented issues;
  the one item that breaks the deployed board today.
- [TAS-137](https://jira.ozero.dev/browse/TAS-137) — membership/member reads.
  **Done:** merged as backend PR #152 and deployed 2026-09-16. The synthesis and
  the admin flag came out in TAS-224; `HybridTaskaApi` itself was deleted in
  TAS-209.
- [TAS-141](https://jira.ozero.dev/browse/TAS-141) — contract gaps: read-all,
  nullable assignee, comment ordering, CORS-exposed `X-Request-Id`,
  404-on-empty-projects bug. **Closed in Jira 2026-09-04 with three clauses
  open; re-filed 2026-09-11:** read-all is TAS-216, the nullable assignee is
  TAS-215, comment ordering is TAS-206, the empty list is TAS-207 (and TAS-211
  restates it for the enriched list). Nothing points at this key any more.
  **The nullable assignee is done:** TAS-215 deployed 2026-10-02, and the
  frontend unassigns through `PATCH` since
  [TAS-246](https://jira.ozero.dev/browse/TAS-246). Read-all was done earlier
  (TAS-216, TAS-243). (The board-capable list DTO was dropped from it
  as a duplicate of TAS-124/125 — which turned out not to cover it either;
  see the struck line below.)
- ~~[TAS-124](https://jira.ozero.dev/browse/TAS-124) /
  [TAS-125](https://jira.ozero.dev/browse/TAS-125) — Board API; removes the
  N+1 hydration.~~ **Withdrawn (TAS-191)** — it does not remove it. See
  `API-DIVERGENCE.md`, "The board hydration outlived its contract reason".
  The third place this promise was written and the last to be struck; the
  other two are that entry and `JIRA-WORKFLOW.md`'s dependency table.
- [TAS-145](https://jira.ozero.dev/browse/TAS-145) — `PATCH /projects/{id}`;
  `UpdateProject` does not exist and `taska.projects` has no `description`
  column, so the field the create form shows has nowhere to land yet. The
  project key stays immutable — it is part of every `issueKey`.
  **Widened 2026-08-21** (owner's call, in Jira): a nullable `color` column and
  DTO field, `description` accepted on create, and `{name?, description?,
  color?}` on the PATCH. No backfill and no server-side default — TAS-171
  computes the colour on the client, so `color` stays null until somebody
  chooses one. This is what makes the project half of the colour compensation
  in `API-DIVERGENCE.md` removable.
- [TAS-146](https://jira.ozero.dev/browse/TAS-146) — archive a project
  (`DELETE /projects/{id}` as a soft delete) and refuse writes to an archived
  one. **Merged 2026-10-23** as #159 (`fcbbaac8`): `DELETE` sets `archived_at`, the
  project leaves `GET /projects` and `/project-stats`, reads stay open, writes answer 400
  `PROJECT_ARCHIVED` (API-DIVERGENCE, the #159 entry). Restore is deliberately out of scope.
- [TAS-147](https://jira.ozero.dev/browse/TAS-147) — **Done.** `globalRole` is
  on `GET /users/me` in the 2026-08-05 contract, as
  `enum [GLOBAL_ADMIN, USER, UNSPECIFIED]`, which unblocked TAS-151. This is
  the *global* role, not the per-project role of TAS-137. The login response
  deliberately stays tokens-only. Contract-level only so far: the field has not
  been observed on the deployed gateway, which is why the frontend treats its
  absence as "not stated" rather than as an error.
- ~~[TAS-201](https://jira.ozero.dev/browse/TAS-201)~~ — **closed 2026-09-11 as a
  duplicate of TAS-213**, epic TAS-210, with every ask below carried over,
  including the `story_points`-not-in-proto and `displayName`-null facts. Was:
  filed 2026-09-09 from
  TAS-191, and filed directly rather than parked here because it is a
  contract-design problem that survives on its own: `BoardIssueDto` drops
  `issueType`, `status_key` and `priority`, which `IssueBoardResponse` already
  hands the gateway, so three of the reasons the board screen cannot move onto
  the board route are a mapper and three schema lines. The same ask carries the
  three smaller ones — `storyPoints` declared in REST with no `story_points` in
  the proto to fill it, `labels` sending ids under a name that reads as names,
  and `assignee.displayName` null for every assigned issue measured.
- [TAS-210](https://jira.ozero.dev/browse/TAS-210) — **the epic, 2026-09-11.**
  Filed 2026-09-10 as one dictionary ask, rewritten the same day into the
  system-level ask the owner wanted ("one request per screen"), and made an
  epic on 2026-09-11 with eight children, one per route:
  [TAS-211](https://jira.ozero.dev/browse/TAS-211) `GET /projects` with counts,
  members and role; [TAS-212](https://jira.ozero.dev/browse/TAS-212) the
  project context with members, labels and all workflows;
  [TAS-213](https://jira.ozero.dev/browse/TAS-213) the board as one read;
  [TAS-214](https://jira.ozero.dev/browse/TAS-214) the issue panel as one read
  plus lookup by key; [TAS-215](https://jira.ozero.dev/browse/TAS-215) `PATCH`
  with `version`; [TAS-216](https://jira.ozero.dev/browse/TAS-216) read-all
  and `unreadCount`; [TAS-217](https://jira.ozero.dev/browse/TAS-217) `GET
  /meta`; [TAS-218](https://jira.ozero.dev/browse/TAS-218) search hits with
  `projectId` and `statusKey`, empty list on an unknown filter. Each child
  carries "as is" and "to be" JSON in `{code}` blocks and a plain list of new
  and removed fields. TAS-203 and TAS-205 were closed into it the same day as
  duplicates; the owner set the epic to `Highest`. The direction it serves —
  off hybrid, in this order — is written up in `JIRA-WORKFLOW.md` under the
  MVP cut.
- [TAS-180](https://jira.ozero.dev/browse/TAS-180) — **stays `Done`, by the
  owner's decision of 2026-09-11.** The three-character minimum is deliberate
  and configurable, so the contract moves to it (TAS-206); the ignored enum
  becomes an empty result rather than a `400` (TAS-218). Recorded as a comment
  on the ticket, so the next re-probe does not reopen it by reflex.
- **Backend PR #153 (TAS-168) is contract hygiene, and it is half of what
  TAS-206 asked for** — read 2026-09-12 at head `15196c123`. It lifts the
  inline enums into named DTOs: `GlobalRoleTypeDto`, `ProjectMemberRoleDto`,
  `OutboxServiceTypeDto`, `SortOrderDto`. Compared value by value against the
  snapshot, the sets come out identical — nothing added, nothing removed,
  `statusKey` untouched — so there is no frontend work in it, and no pending
  extract was made for it, deliberately: `docs/contract/pending/` is for a PR
  the frontend writes against, not for every open PR. What it does need on the
  day it merges is a snapshot refresh, because it rewrites a great deal of the
  document's text for no change of meaning, and a note on
  [TAS-206](https://jira.ozero.dev/browse/TAS-206) that its `$ref`-the-enums
  clause is delivered while `minLength: 3`, the dropped `default`, and the two
  documents that disagree are not. The PR was CONFLICTING against develop at
  that reading, so the merge is not imminent.
- **The board spends two identical `GET /projects/{id}` per paint, and the
  obvious fix is a trap until PR #152 deploys** — raised by
  `api-contract-guard` on TAS-219, 2026-09-12. `BoardScreen` runs
  `["project", id]` and `["membership", id]` as separate queries and
  `RestTaskaApi.getMembership` now derives from the project read, so `rest`
  asks the same route twice on first paint and twice again on every focus
  return. The screen reads only `role` off the membership result; nothing in
  `src/` reads `isMember` or `projectExists` at all. So deleting
  `membershipQuery` and taking `projectQuery.data?.currentUserRole` removes a
  read and sharpens the TAS-163 banner to what it now means.
  **It must not be done yet.** On the stand the gateway sent no
  `currentUserRole`, while `HybridTaskaApi.getMembership` short-circuited to
  ADMIN through `VITE_TASKA_ASSUME_PROJECT_ADMIN`; making the swap then would
  have floored every user on the stand to VIEWER and taken write access off the
  board. It becomes correct the day PR #152 deploys, and it belongs to
  [TAS-202](https://jira.ozero.dev/browse/TAS-202) when it does.
  **That day was 2026-09-16.** PR #152 is deployed, and TAS-224 removed the
  flag and made hybrid delegate, so the precondition holds. Hybrid then asked for
  the project twice per paint too (the class was deleted in TAS-209). The swap
  is still TAS-202's.
- ~~**Two backend asks out of PR #152, raised on TAS-137 while the PR is open**
  (2026-09-12, found by `api-contract-guard`, both verified in the PR's Java).~~
  **Both fixed before the merge** — true at `1ad6ffa`, fixed in `7fa04ba`, and
  re-read at develop `1cfe4d7` by `api-contract-guard` on TAS-224:
  `toRestProjectRole` returns `null` for a role it cannot name instead of
  throwing, and `getUserDetailsByIds` drops a missing id while
  `buildProjectMemberDetailsDto` null-checks the user, so such a row arrives
  nameless rather than failing the read. Kept below as it was written.
  First: `ProjectMapper.toRestProjectRole` throws a 500 for a role it cannot
  name, and after this PR *every* item of `GET /projects` passes through it, so
  one bad membership row blanks the whole projects screen rather than one card
  — the read path should omit the field instead, which the client already
  floors. Second: `ProfileServiceImpl.getUserDetailsByIds` errors `NOT_FOUND`
  when any requested id is missing, so a single dangling member id makes
  `GET /projects/{id}/members` answer 404 for a project that has members;
  behind it `buildProjectMemberDetailsDto` dereferences the user with no null
  check, so fixing either half alone turns the 404 into a 500. Both are
  hardening rather than reproductions: a CHECK constraint blocks the first
  today and nothing has orphaned a member yet.
- **`RestTaskaApi.getProject` interpolates the id raw** while its neighbours use
  `this.segment(...)` — noticed on TAS-219, pre-existing, harmless for the uuids
  the app actually passes. One line, and worth taking the next time that class
  is open.
- **Two record nits from TAS-219's release review**, both one clause and neither
  worth a commit of its own. `RestTaskaApi.getMembership` hardcodes `isMember`
  and `projectExists` exactly as the hybrid synthesis did (there is no synthesis
  since TAS-224). It is grounded in the 403-on-a-non-member behaviour and read
  by nothing, but the divergence record attributed the hardcoding to hybrid
  alone (and TAS-209 cut those bullets to a paragraph that still does), so it is
  a wording fix for the next time that entry is open. And `MockTaskaStore.createProject`
  returns the stored row without passing it through `withCurrentUserRole`, so a
  freshly created project is the one row in the mock's `listProjects` that
  states no role. The create *response* without a role is in parity: the
  gateway's `POST /projects` maps through the overload that sets none (read at
  `1cfe4d7` on TAS-224).
- **Five from TAS-148's release review**, all small and none worth its own
  commit. `.project-card` also matches the loading skeleton, so the eighteen new
  end-to-end locators are safe only because every one of them passes `hasText`
  — while `global-search.spec.ts` already counts `.project-card` without it.
  ~~The New project form still ships pre-filled with "API" and "API Gateway"~~
  Closed by the TAS-299 follow-up: both open empty, since Key now takes focus
  and the caret at the end of "API" turned "WEB" into "APIWEB". The edit dialog's key badge
  draws the project's saved colour, so picking a colour gives no preview of the
  colour being picked. The "cannot be set back to automatic" note is wired
  through `aria-describedby` on a `role="group"` whose swatch is `disabled` and
  therefore unfocusable, so the sentence is reliably reachable only in browse
  mode. And the checked-state ring on a swatch is `var(--fg)`, which on
  `#0052cc` reads as a dark disc rather than a ring — a TAS-169 recipe that this
  story made more visible without changing.
- **Two comments still say the undeployed-route predicate cannot see a 405.**
  TAS-148 widened it, and the `listMembers` comments in `TaskaApi.ts` and
  `RestTaskaApi.ts` (a third, in `HybridTaskaApi.ts`, went with the class in
  TAS-209) describe backend PR #152's own 405 as unrecognisable. They are
  imprecise rather than wrong — the predicate would match that signature, it is
  simply never called there — and they belong to a different story's feature,
  which is why TAS-148 left them alone. Worth a pass the next time that file is
  open for its own reasons.
- **Seven from TAS-148's second wave**, all recorded rather than taken, and none
  of them changes behaviour. `MockTaskaStore.updateProject`'s comment justifies
  checking existence before permission by §4.18's "must not tell apart", when
  checking it first is exactly what *does* tell them apart — the behaviour
  matches the gateway and only the stated reason is backwards. `ProjectCard`
  compares the raw wire value of `currentUserRole`, because neither
  `listProjects` nor `getProject` narrows it through `toProjectRole` while
  `getMembership` does, so a role the backend enum grows would land in a field
  typed as a closed union; it fails closed, which is why this is a line.
  `EditProjectModal` seeds its fields once and never re-seeds, so after a 409 the
  form still holds the reader's text over a project that has moved — last writer
  wins, which matches a route carrying no precondition. The mock trims `name`
  and `description` on write where the service stores them untrimmed,
  unreachable today because both callers trim first. One test in
  `RestTaskaApi.test.ts` asserts Jackson's `ALWAYS` inclusion against a field no
  deployed gateway has — inert, but it is a derivation in a test's voice. The
  colour swatches keep the label picker's 28×28 target on a 390 viewport where
  §7 asks 44, now on a second surface, and the pseudo-element fix §7 already
  names for `.search-box` is the same one. And a stored project colour outside
  the eight choices draws the picker with nothing checked *and* the lock note,
  leaving the current colour readable only from the key badge's tint.
- ~~**TAS-148 made [TAS-192](https://jira.ozero.dev/browse/TAS-192) an eleventh
  site.**~~ Closed by TAS-192 (`185ed8a`): the edit dialog uses `ErrorNote`. `.form-error`'s own sentence is `--danger` at 3.17:1 in light, and the
  edit dialog now uses it. The request id beside it deliberately does not
  inherit that tone — it is `--fg-2` mono at 6.25:1, because a reader has to
  transcribe it and `.attachment-note` had already recorded 3.17 as the reason
  the tone was dropped there.
- **Five from TAS-220's release review**, recorded rather than taken. Three
  remain open:
  - ~~The always-mounted empty live region still consumes the photo band's 7px
    flex gap when there is no notice.~~ Closed by TAS-380 (`art-director` post-build r1, 2026-10-21): the region is out of flow on Settings → My profile.
  - Neither avatars nor attachments enforce the contract's 255-character
    `fileName` before asking for an upload URL.
  - The "15 minutes" in both expired-link sentences is a literal, not derived
    from the TTL constant — which is itself only an environment default.

  Two were closed in TAS-220's second pass on 2026-09-14. Both concerned the
  menu's separate avatar read, which no longer refetched on focus or on a mount
  within 10 minutes of the last good read, and asked an undeployed signature
  once per page load. That read is gone since
  [TAS-263](https://jira.ozero.dev/browse/TAS-263) (`aac71ed`). The face now
  rides on `GET /users/me`, and `keepSignedAvatarLink` holds its link across
  re-reads. The three open items are unchanged by TAS-263: the always-mounted
  region still sits in the 7px column gap (`styles.css` ~1291-1297), nothing
  checks `fileName` length, and the "15 minutes" is still a literal
  (`UserProfileMenu.tsx` ~687). `API-DIVERGENCE.md` now says the failed-image
  fallback is covered end to end.
- **TAS-220's cache write has three edges `frontend-builder` named rather than
  closed** (2026-09-14).
  - **The face flip-flops wherever member rows carry no avatar.** In hybrid, once
    PR #150 deployed, the write put the reader's face on hybrid's synthesised
    member row, and the next members refetch took it off again. The menu kept
    the photo while the board showed initials until hybrid's `listMembers`
    delegated. The same happens in rest against PR #152's head until its
    missing avatar id is fixed (TAS-137). **Since TAS-224 hybrid delegated, and
    the flip-flop was unchanged** (TAS-209 then deleted the class), because
    PR #152 merged without the avatar id.
    It lasts until auth-service selects `a.id AS avatar_id`
    ([TAS-225](https://jira.ozero.dev/browse/TAS-225)).
  - **Shape coupling:** the menu types the project-summary cache by shape alone.
    Renaming `ProjectSummary.members` would silently stop the write, and only the
    e2e card assertion would notice.
  - **An avatar write drops refreshes already in flight — accepted for TAS-220's
    merge at the owner's call for speed, and the first thing to fix after it**
    (`release-reviewer`, 2026-09-14, reproduced).
    - **What happens:** `UserProfileMenu.tsx` around 688 and 693-695 cancels
      *every* member or summary read already holding data, including lists the
      write does not change. Their answers are thrown away and never re-run, and
      the lists it writes are then marked fresh.
    - **Reproduced:** a Remove 233 ms into an arrival refresh left the Taska
      Platform card at 9 issues when the server said 10, still 9 five seconds
      later. The control run without a write showed 11 of 11.
    - **Stale until:** a mount more than 20 s later, a tab switch, or a
      reconnect.
    - **Fix:** cancel only the lists `withOwnFace` will change, and remember
      which of them were fetching. Once the write has landed (after
      `writeOwnFace` on upload, in `onSettled` on removal), run
      `invalidateQueries({ queryKey, exact: true })` on just those keys. That is
      at most one read per list that was already mid-read.
- ~~**The avatar photo buttons and the watchers block answer the same Chromium
  behaviour two different ways.**~~ Closed by TAS-380 (`art-director` post-build r1, 2026-10-21): the photo buttons use the §4.1 in-flight `aria-disabled` recipe. DESIGN.md §4.21 records that a real `disabled`
  attribute blurs a focused element, and watchers answer it with `aria-disabled`
  plus a guard in the handler so focus never leaves; TAS-220's photo controls
  keep the real `disabled` and refocus once the write settles. Both work. Picking
  one is a design ruling and a wider change than TAS-220 was, so it is here
  rather than done. **Ruled by `art-director` on 2026-09-14: the photo band
  follows §4.21.** Focus sits on `<body>` for the whole write, and the disabled
  button is the only progress signal. Not taken in TAS-220's second pass, which
  was already the blockers plus six notes.
- **The avatars bucket's cross-origin leg is configured nowhere in the backend
  repository** (`api-contract-guard`, 2026-09-14, TAS-220). auth-service's
  `storage.public-url` defaults to `http://127.0.0.1:9000`, and no CORS rule for
  `taska-avatars` exists anywhere. The presigner also sets no path-style option,
  so the URL shape the stand hands out is unverified. The attachments half is
  already raised on TAS-131. Whether the stand's environment overrides any of it
  is unknown, and the first upload from taska.ozero.dev after the deploy is the
  measurement, not another reading.
- ~~**An avatar confirm can fail after it has committed**~~ (`api-contract-guard`,
  2026-09-14) — **graduated by TAS-507** (2026-11-30): the client half (one re-read,
  DESIGN.md §5.9 «Confirm отказал») ships with it; the backend half is A165 on TAS-366
  (comment 15609), tracked in API-DIVERGENCE «TAS-507».
- **The PUT-leg tests never assert that `isUndeployedRoute` is false against an
  `ObjectStoreError`** (`RestTaskaApi.test.ts` around 3157 and 3409), and the
  avatar block has no blocked-preflight case of its own (`api-contract-guard`,
  2026-09-14). The condition AGENTS.md sets for a leg that is not a gateway
  request holds by construction, but no test holds it.
- **Four from TAS-220's `art-director` verdict, recorded rather than taken**
  (2026-09-14).
  - ~~The trigger and menu header show initials for one avatar read on every cold
    load: 148–164 ms on the mock. Drawing the bare fill while the read is pending
    would avoid it; widening `loading` instead would disable the trigger and Log
    out with it.~~ **Gone with [TAS-263](https://jira.ozero.dev/browse/TAS-263)**:
    there is no separate read any more. The face arrives in the same
    `/users/me` answer as the name, so the trigger goes from its loading circle
    straight to the photo. It shows initials only when there is no photo or
    when the server reports `avatarUnavailable`.
  - The store-unreachable and expired-link sentences, shared with attachments,
    ~~run to four lines in a 276px menu~~ (width half closed by TAS-380: the controls moved to a 560 column, notes capped at 440) and explain infrastructure — the copy half stays open. One sentence
    plus "choose the photo again" would do (§1, §5.4).
  - The board's "New" is `disabled` rather than hidden for a VIEWER
    (`BoardScreen.tsx:509`), against §5.7. This predates TAS-220.
  - `.compact-button:hover` (`styles.css:4573`) sticks after a tap on touch,
    which is a product-wide `@media (hover: hover)` question.
  - Beside those: the undeployed-route state *can* be driven in Playwright
    against the dev server in `rest` mode (this was written against `hybrid`,
    deleted in TAS-209), with every `/api` request answered inside the
    page and every external request aborted. The e2e suite is mock-only by
    design, so that would be a new kind of spec rather than one more case.
    Since TAS-263 that state is only the write refusal ("Profile photos are not
    on this gateway yet, so nothing was saved."). The band a reader met on load
    is gone with the read.
- **Member reads re-sign every face on each refetch** (`api-contract-guard`,
  2026-09-14, TAS-220 re-verdict). Past the 20-second stale time, every refetch of
  a member list downloads every full-size face again. The menu's own face is
  fixed: since TAS-263 it rides on `GET /users/me`, and `keepSignedAvatarLink`
  holds the link while the avatar id is unchanged. Member rows are not. TAS-202's interim focus-off shrinks it, and
  removing it needs a backend ask nobody has filed: stable links or a thumbnail.
- **A missing avatar object would put auth-service's raw S3 SDK text in the
  menu**, because `S3ExceptionHandler` passes `e.getMessage()` through and the
  photo sentence quotes the server's message (`api-contract-guard`, 2026-09-14).
  The exact text is not verified. **The read half is gone with
  [TAS-263](https://jira.ozero.dev/browse/TAS-263)**: the separate avatar read
  and its quoting "Your photo could not be loaded. {message}" were deleted.
  A degraded `/users/me` carries no message, and the menu's line is fixed text.
  The write sentences (`writeFailureText`) still quote the server, so this
  stays open for a confirm that meets a missing object.
- **`MockTaskaApi.ts` around 2640 says the over-5 MB check comes "before anything
  else"**, but the gateway checks the token first, while the mock checks the size
  before `currentUser()`. The UI cannot reach the difference
  (`api-contract-guard`, 2026-09-14). **Since TAS-246 it is the over-2 MB check**
  (TAS-222 put 2097152 in the schema), and the mock's `createAvatarUploadUrl`
  now judges size before type. The nuance is unchanged: the gateway checks the
  token first and the mock does not.
- ~~**Escape inside the profile menu — and the notifications popover — sends
  focus to `<body>`**~~ Closed by TAS-380 (`art-director` post-build r1, 2026-10-21): `useDismissOnOutside` returns focus to the trigger on Esc. (`art-director`, 2026-09-14; the popover measured by
  `art-director` on TAS-243 at 1440 and 390, both themes, where the next Tab
  starts again at the logo). Both dismiss through
  `src/hooks/useDismissOnOutside.ts:51`, so the fix belongs in the hook and
  covers both. The next Tab lands on "Filter projects". This predates TAS-220 —
  the handler is identical on `main` — but both photo writes now hand focus back
  to the upload button, so Escape is the usual way out. The same component
  already returns focus to the trigger when Administration is chosen. The fix is
  one line: on Escape, if focus was inside the popover, focus the trigger after
  closing.
- **"Remove photo" on hover is `--danger` on `--surface-2`: 3.24:1 light, 5.19:1
  dark** (re-measured on the Settings page 2026-10-21: 3.24 / 5.19, unchanged — the button paints its own `--surface-2`; stays with TAS-142) (`art-director`, 2026-09-14, from its own recipe). It is the same gap as
  Log out's resting `--danger` at 3.68:1 (§4.16, TAS-142 note), so the two should
  be decided together.
- ~~**A failed re-read can leave a stale photo beside "could not be loaded"**
  (`art-director`, 2026-09-14, from code, not reproduced). When the read past the
  10-minute stale time fails while an older link is still cached, the header
  keeps drawing that photo next to "Upload a photo" and "Your photo could not be
  loaded." (`UserProfileMenu.tsx` around 219, 239 and 540).~~ **Closed by
  [TAS-263](https://jira.ozero.dev/browse/TAS-263)**:
  - The line now appears only when `GET /users/me` says `avatarUnavailable:
    true`, and that answer's avatar is `null`.
  - `keepSignedAvatarLink` drops a held link when the avatar id changes, and a
    degraded answer's id is `null`, so no photo can stand beside the line.
  - A `/users/me` read that fails outright keeps the last good profile and
    draws no line.
- ~~**`refetchQueries({ type: 'all' })` or `invalidateQueries({ refetchType: 'all' })`
  would bypass the `enabled` guard** on an avatar query nobody is observing
  (`release-reviewer`, 2026-09-14). Nothing calls either today.~~ Moot since
  [TAS-263](https://jira.ozero.dev/browse/TAS-263) (`aac71ed`): the avatar query
  and its `enabled` guard are gone.
- ~~**If the undeployed avatar read lands while keyboard focus is on "Upload a
  photo", focus drops to `<body>`**, because the band removes the button
  (`release-reviewer`, 2026-09-14). This is moot for any page loaded after the
  routes deployed.~~ Moot since [TAS-263](https://jira.ozero.dev/browse/TAS-263)
  (`aac71ed`): there is no avatar read and no band left to remove the button.

### Left by TAS-224 (members and role from the gateway, 2026-09-16)

- **A blocked or invited account with a still-valid token meets "not found"
  rather than a sign-out.** Read by `api-contract-guard` at develop `1cfe4d7`:
  `AuthServiceImpl.java:202-209` answers **403** on every protected route for a
  `BLOCKED` or `INVITED` user whose JWT has not expired, and
  `isMissingOrForbidden` draws the not-found screen for a 403. The reader sees
  their projects vanish rather than being told the account was blocked, until
  the token expires. Not measured; a client-side answer would need a code to
  key on, which the 403 does not carry distinctly today.
- **Three attachment defects lost their owner when TAS-131 closed `Done`.**
  `DELETE …/attachments/{id}` answers 204 for a missing attachment and skips the
  role check. `listAttachments` returns rows in HEAD-completion order, and one
  missing object fails the whole list with 404. The list read mints a presigned
  URL per row and the gateway throws it away. All three are in
  `API-DIVERGENCE.md` with lines at `1cfe4d7`. They belong in a story near
  TAS-214 (the issue panel as one read), and nobody has filed it.
  **Worse since TAS-214 (develop `60d62ee`):** the presign now also runs on
  every `GET /issues/{issueId}`, which embeds the attachments, and `url` is
  still dropped. Since TAS-246 that read is the panel's only one, so every open
  pays a `headObject` and a presign per attachment, and one missing object
  turns the whole part into "No attachments yet". This is ask A4 below.
- **The watcher picker's empty state could say "the whole project" now.**
  TAS-193 narrowed it to "those the client can see", because the synthesised
  member list could not tell one member from all of them. Since TAS-224 the
  list is the gateway's in every mode but `mock`. The narrow sentence is still true, so
  this is a wording decision for `art-director`, not a defect (`DESIGN.md`
  §4.21).
- **A stale comment in `src/styles.css` (~l.3312-3316)** still describes the
  Events "not deployed" note, which went away in TAS-194. It is unrelated to
  TAS-224; `frontend-builder` noticed it and left it alone.
- ~~**A read that answers 200 with no role silently floors to VIEWER**~~
  **Graduated 2026-09-16 into [TAS-226](https://jira.ozero.dev/browse/TAS-226).**
  (`release-reviewer`, TAS-224). `RestTaskaApi.getMembership` maps a missing or
  `null` `currentUserRole` to `VIEWER`, and TAS-163's banner shows only when the
  read *fails*. So a project-service older than the gateway would make every
  board read-only for everyone, ADMINs included, and nothing would say why. The
  flag used to hide this. At `1cfe4d7` a 200 always carries the role, and
  backend `deploy-stage` run 35092655215 deployed the whole stack at that commit
  (12:00 UTC 2026-09-16), so it is not reachable today. The fix is to treat a 200
  with no role as unknown and show the banner, as the board already does for a
  failed read.
- ~~**A VIEWER is offered Watch, and the server refuses it**~~ **Graduated
  2026-09-16 into [TAS-226](https://jira.ozero.dev/browse/TAS-226).** (`release-reviewer`,
  TAS-224, pre-existing). issue-service sets `watch-issue-roles: ADMIN,MEMBER`
  (`application.yml:59`) and applies it to watching yourself
  (`IssueWatcherServiceImpl.java:175-177`). The toggle is ungated
  (`BoardScreen.tsx` ~2107), and the mock lets a VIEWER watch, which a test pins.
  The write is optimistic with rollback, so nothing is lost: the reader sees the
  refusal. The contract says nothing about it. The fix is to gate the toggle on
  `canEdit`, align the mock, and record it in `API-DIVERGENCE.md` if it stays.
- ~~**The assignee chips offer VIEWER members, and the server refuses them as
  assignees**~~ **Graduated 2026-09-16 into [TAS-226](https://jira.ozero.dev/browse/TAS-226).** (`release-reviewer`, TAS-224). issue-service checks the assignee's
  role against `assign-issue-roles: ADMIN,MEMBER` (`IssueServiceImpl.java:182-184`),
  while `BoardScreen.tsx` ~1402-1426 draws a chip for every member. It became
  reachable in TAS-224, because the chips used to list only the reader. Nothing
  is written, since assign is not optimistic, and the refusal shows in the alert
  line. The mock seeds no VIEWER, so no test reaches it. The fix is to draw
  chips for ADMIN and MEMBER rows only, keeping the current assignee visible.
- **The assignee filter row wraps with no limit** (`src/styles.css` ~4018), so on
  a large project it pushes the board down at 390px. Pre-existing, and
  reachable on the stand since TAS-224 named every member. `art-director`'s call.
- **Four code comments tell the attachments-500 history slightly wrong**
  (`api-contract-guard`, TAS-224): `TaskaApi.ts` ~864, `RestTaskaApi.ts` ~2390,
  `MockTaskaApi.ts` ~2399, `RestTaskaApi.test.ts` ~3099. They say the 2026-09-12
  re-pin "missed the Java half". It missed the client's reading of the YAML half
  too: the `maximum` alone decides the `upload-url` refusal. `API-DIVERGENCE.md`
  tells it correctly. Left for the next pass through those files, at the owner's
  preference for speed over another builder round.

### Left by TAS-226 (role gating on the issue panel, 2026-09-17)

- **A disabled button still takes its hover styling** (`builder`,
  `release-reviewer`). Three rules apply it with no `:not(:disabled)`:
  `.secondary-button:hover` (`src/styles.css` ~919), `.compact-button:hover`
  (~4641, which turns the border and the text accent), and
  `.watch-toggle.is-watching:hover` (~5359, which deepens the tint). That was
  already true of the disabled transition buttons and the label form's Add.
  TAS-226's disabled watch toggle makes it visible on a pressed "Watching". A fix
  on the first rule alone leaves the other two. The fade and the `not-allowed`
  cursor still apply. `art-director` ruled it non-blocking (TAS-226) and gave the
  fix: `.secondary-button:where(:not(:disabled)):hover` and the same for the
  other selectors in that grouped rule and in the two later rules. `:where()`
  keeps the specificity, while a bare `:not(:disabled)` adds (0,1,0) and would
  beat hover rules further down. The same change should settle a mismatch:
  §4.1 (`DESIGN.md` ~358) says `opacity:.5; pointer-events:none`, and the
  shipped `button:disabled` (`src/styles.css` ~108) uses `.58` and `not-allowed`.
- **An unknown role leaves the issue panel's disabled controls without a reason
  inside the panel** (`builder`, `release-reviewer`). The panel covers the board's
  role banner. That applies to TAS-163's failed read and to TAS-226's role-less
  200, and no deployed 200 produces the second today. If a reason is wanted, the
  workflow note inside the panel (`BoardScreen.tsx` ~1418) is the pattern.
- **"Active" on a chip is only border and tint, and no screen reader hears it**
  (`art-director`, TAS-226, pre-existing). `AssigneeChip` (`BoardScreen.tsx`
  ~3796) and the Priority segmented buttons (~1487-1497) expose no
  `aria-pressed`. TAS-226's demoted assignee is one of those chips, kept active so
  the issue does not read as unassigned. The Relation control (~2963) already
  does it right. §7: colour is never the only signal.
- ~~**The mock refuses a MEMBER who adds or removes themselves through the ADMIN
  watcher routes, and issue-service allows it** (`release-reviewer`, TAS-226).
  `checkMutationRole` applies `watch-issue-roles` whenever the target is the
  caller, while the contract calls both routes ADMIN-only, so the mock follows
  the contract. The UI never makes that call. Recorded in the TAS-226 entry of
  `API-DIVERGENCE.md`. **Waits on [TAS-228](https://jira.ozero.dev/browse/TAS-228)**:
  if the backend describes what its code does, `requireWatcherAdmin` starts
  checking the target; if it changes the code, the mock is already right.~~
  **Closed by [TAS-263](https://jira.ozero.dev/browse/TAS-263) (`aac71ed`):**
  `requireWatcherRoleFor` follows `checkMutationRole`, so the mock lets a MEMBER
  act on themselves as issue-service does. The backend chose to describe its
  code: backend PR #194 (TAS-228) merged as `95b1f35` on 2026-10-19, and the
  snapshot refreshed to develop `7d4f7395565c` says the same — a caller's own
  `userId` is checked against `watch-issue-roles`, another's against
  `manage-watchers-roles`. Contract text only, so there is nothing to probe.
- **The mock checks no caller role on create, update, transition, delete,
  links, comments, or the actor half of assign** (`builder`, `release-reviewer`,
  TAS-226). It does check attachment uploads (`requireUploadRole`) and watcher
  writes, and since TAS-226 the assignee half of `assign-issue-roles`. The UI
  gates the unchecked writes on `canEdit`, so no mock-backed screen reaches the
  gap. On `PATCH` that means a VIEWER's write reaches the mock's version compare
  (409 or 200), where issue-service answers 403 first
  (`IssuePatchServiceImpl.java:48-51` runs before the `If-Match` compare at
  :54). **Two more `PATCH` gaps, both unreachable from the UI**
  (`api-contract-guard`, TAS-263, read at backend develop `4277199`): the mock
  refuses an assignee with the store's own sentence where the server sends
  "Access denied" for a non-member and "Not allowed role" for a VIEWER
  (`ProjectRoleChecker.java:66-83` via `IssuePatchServiceImpl.java:96-98`); and
  an unknown assignee id is 404 in the mock but 403 "Access denied" on the
  server.
- ~~**A git worktree inside the repository can reload the e2e dev server mid-run**
  (`builder`, TAS-226). At 23:43 on 2026-09-16 another session checked out
  `.claude/worktrees/tas-158-members/` and five desktop specs failed seconds
  later with pages navigating mid-wait. They passed alone and on two later full
  runs. Candidate fix: `server.watch.ignored` for `.claude/worktrees/**` in the
  Vite config.~~ **Fixed in TAS-158**, which was that worktree:
  `server.watch.ignored` now carries `**/.claude/worktrees/**`, appended to Vite's
  own ignores. It protects a checkout's dev server only once that checkout has
  the change.
- **The watchers section's 403 fallback sentence names the wrong rule for the
  `…/me` pair** (`api-contract-guard`, TAS-226). `watcherFailureText`
  (`BoardScreen.tsx` ~2602-2604) says only a project admin may change who else
  watches, and it also serves watch and unwatch, where the rule is ADMIN or
  MEMBER acting on themselves. It is unreachable: the gateway always sends a
  `message` (`GatewayErrorHandler.java:36`), and so does the mock.
- **The client hard-codes three of issue-service's role lists** (`api-contract-guard`,
  TAS-226), and they can differ per deployment. An ask was priced and is not
  filed. [TAS-214](https://jira.ozero.dev/browse/TAS-214) shipped `watchers` and
  `isWatching` on the issue read (develop `60d62ee`, deployed 2026-10-07), so
  `watchedByMe` is answered. What remains:
  - The watcher count. The details read states none, and the client no longer
    counts the list (pass 2 of TAS-246). That is ask A3 below, which replaces
    the `watchersCount` half of this line.
  - `canWatch` on the issue read: proto, service and mapper.
  - The role policy in [TAS-217](https://jira.ozero.dev/browse/TAS-217)'s
    `GET /meta`: a cross-service rpc. #196 shipped without one (2026-10-19), so
    this would be a new ask.

  Worth filing when TAS-214's follow-ups or TAS-217 are next discussed, not
  before.

### Left by TAS-158 (project members dialog, 2026-09-17)

- ~~**Nobody can see their own user ID anywhere in the product** (`builder`,
  TAS-158). Adding a member takes an exact ID until TAS-204 brings search, and
  today only a `GLOBAL_ADMIN` can find an ID (Administration → Data →
  auth → users). A project ADMIN who is not a global admin has to be handed the
  ID by somebody. Cheap fix: "User ID" with a copy button in the profile menu
  (§4.16). It is outside TAS-158's scope, and it matters for exactly as long as
  the ID field does.~~ Closed by TAS-297 (2026-10-19): the members dialog adds
  people by searching name or email (`GET /users`); there is no ID field.
- **Removing a member leaves their assignments and watcher subscriptions**
  (`builder`, `api-contract-guard`, TAS-158). project-service writes
  `MemberRemoved`, and only notification-service consumes it. The board then
  draws that assignee as somebody the member list cannot name. This is a
  product question for the backend: should removal unassign, or should the
  board say "no longer on this project"? It is not filed.
- **Member writes do not name the person, so every add re-reads the list**
  (`api-contract-guard`, TAS-158). The ask is priced, not filed:
  - proto: `AddProjectMemberResponse` and `ChangeProjectMemberRoleResponse` gain
    the fields of the proto message `ProjectMemberDetailsResponse`;
  - service: the lookup TAS-227 adds, for add only. A role change needs its own
    `getUserDetailsByIds` call, modelled on the member read
    (`ProjectMemberServiceImpl` ~174-207);
  - gateway mapper: `toRestAdd…` and `toRestChange…`;
  - contract: `ProjectMemberResponseDto`.

  It depends on [TAS-227](https://jira.ozero.dev/browse/TAS-227) and sits next
  to [TAS-212](https://jira.ozero.dev/browse/TAS-212). It must not copy
  TAS-225's avatar lookup, where one unreadable avatar fails the whole answer.
  Worth filing when TAS-212 is next discussed.
- **An admin who cannot sign in still counts as cover** (`api-contract-guard`,
  TAS-158). A BLOCKED admin, or one INVITED who never activated, comes back
  named, so the dialog lets the only admin who can sign in step down beside one.
  Member rows carry no `status`, so the client cannot tell. A real fix touches:
  - auth-service: `findUsersWithAvatars`, `UserDetails` and `ProfileMapper`;
  - project-service: `buildProjectMemberDetailsDto` and
    `ProjectMemberDetailsResponse`;
  - the gateway's `ProjectMapper`;
  - the contract: `ProjectMemberDetailsDto.status`.

  It is recorded in `API-DIVERGENCE.md` beside the no-account rule.
- **Two admins in separate sessions can step down at the same moment**
  (`release-reviewer`, TAS-158). If a no-account admin row is the only other
  ADMIN, the project is left with no admin who can sign in. No client can
  prevent it; TAS-227 plus a cleanup of existing rows removes the precondition.
- **The role select applies on change** (`builder`, TAS-158). On Windows, arrow
  keys on a closed `<select>` send one PATCH per press. Presses during a write
  are ignored, so it cannot race itself, but each step is a real write. Not
  seen on macOS, where arrows open the list.
- **A pending add row can vanish a beat early** (`builder`, TAS-158). A role
  change cancels an in-flight member refetch, and an add waiting on that refetch
  loses its pending row before the real row arrives.
- **The member read's retry rule exists twice** (`builder`, TAS-158). The dialog
  holds a copy of the board's rule, because a screen file cannot export it, and
  the two must stay identical.
- **One extra member GET after removing yourself** (`release-reviewer`,
  TAS-158). React Router 7 navigates at low priority, so the dialog can re-render
  first and re-create an empty members query. On the gateway it answers 403, and
  no data survives.
- **Layering and test placement** (`builder`, TAS-158):
  - `ProjectMembersModal` imports `shortKey` from `screens/admin/columns.ts`, so
    a component depends on a screen module.
  - The member write tests live in `src/api/members.test.ts` rather than the
    Mock and Rest test files, to stay clear of TAS-226, which was open in
    another session. Fold them in when either file is next touched.
- **A notice that scrolls into view can take the focus ring off screen**
  (`release-reviewer`, TAS-158). After a refused removal near the bottom of a
  long list, focus has already moved to a neighbour's remove button, and the
  scroll to the notice then moves `.modal-body` away from it: 340px at 390×844
  with 14 rows. The live region still announces, and the next Tab brings focus
  back into view, so it is not a WCAG failure. The fix is to scroll the notice
  only when focus is not already visible, or to bring focus to the notice.
  That is `art-director`'s call.
- **An ambiguously failed demotion counts as cover again for one round trip**
  (`release-reviewer`, TAS-158). Say the server applies a demotion but the
  client sees a 5xx or a network error. `onError` rolls the row back to ADMIN,
  and `onSettled` clears the in-flight entry before the re-read lands. Until it
  lands, the only real admin could step down beside a no-account admin. That
  takes two presses inside one round trip, right after an error notice.
  Accepted without a fix. The smallest fix is to clear the entry after
  `await refresh(...)`, which keeps the select busy one round trip longer.
- **A notice scrolled into view lands against the list's top edge**
  (`art-director`, TAS-158). It stops 0.2px under the top of `.modal-body`'s
  scroll area, and at 390 it sits −0.3px, which clips its rounded corners. The
  fix is `.members-panel .member-note { scroll-margin-top: 16px; }`, where 16 is
  `.modal-body`'s padding and on the §2.4 scale. Once it ships, §4.22 gains
  "и `scroll-margin-top:16`".
- **A contrast comment in `styles.css` carries pass-1 numbers**
  (`art-director`, TAS-158). The comment on `.member-confirm` (~6325) says
  "1.20 / 1.22". The border paints over the strip's own fill, so the measured
  numbers are 1.37 light / 1.15 dark against the modal and 1.20 / 1.19 against
  the fill. Fix it with the next edit to that block.

### Left open by TAS-233 and TAS-231 (from `api-contract-guard` and `release-reviewer`, 2026-09-22)

- **`RestTaskaApi.test.ts` has no comment case at all**
  (`api-contract-guard`, TAS-233). The mock side of the `updatedAt` invariant
  now has three tests; the rest side has none, so `toComment`'s `?? null` is
  the only thing between a gateway that omits `updatedAt` and the screen, and
  nothing fails if someone folds it into a plain spread. The asymmetry now
  looks deliberate, which is worse than when it was merely absent. The fix is
  one test driving `listComments` over the two shapes the gateway can send —
  `updatedAt` equal to `createdAt`, and `updatedAt` absent — asserting
  `commentWasEdited` is false for both and true for a later stamp. Not filed as
  a story: it is client-side parity coverage, not a defect anyone can see.
- **`version` is a lock counter, not an edit counter, and nothing says so
  outside this line** (`api-contract-guard`, TAS-233). The soft delete at
  `issue-service/.../IssueCommentRepository.java:34` does
  `SET deleted_at = NOW(), version = version + 1` and leaves `updated_at`
  alone, so `version` counts deletes as well as edits. Harmless today — nothing
  in the client reads `version` for meaning, and TAS-233 deliberately kept it
  out of the badge's predicate — and recorded here so that the next story
  reaching for it as "how many times was this edited" finds the trap instead of
  the assumption. Not in `API-DIVERGENCE.md` on purpose: it compensates for
  nothing, so it is not a divergence.
- **Vitest's test discovery is a growing list of exclusions rather than a
  positive scope** (`release-reviewer`, TAS-233). `vite.config.ts` now excludes
  three scratch directories, each added after it broke a run. A positive
  `include: ["src/**/*.test.{ts,tsx}"]` would have made all three unnecessary
  and would survive the fourth. Verified complete as it stands — the three
  globs are exactly where stray specs live, 26 + 120 + 0 files, and `.agents/`,
  `test-results/` and `dist/` hold none — so this is not urgent. Declined
  inside TAS-233 on purpose: rewriting what the suite considers a test, inside
  a bug fix about a badge, puts the whole suite's membership on the line for a
  story that has nothing to do with it.
- **The gateway logs no request body, so "did the field reach the gateway?" is
  unanswerable from logs** (`api-contract-guard`, TAS-231). `GrpcIssueServiceClient.java:162`
  logs only `"[{}] Calling createIssue"`, while `GrpcIssueService.java:140-143`
  logs all five planning fields — so the only log naming them sits *downstream*
  of the gateway hop, and TAS-231 turned on precisely which side of that hop a
  value was lost. It cost that investigation a browser session and a backend
  source read to answer what one log line would have. Backend ask, priced:
  service (gateway), one debug line naming which fields were present on the
  bound DTO, keyed by the same `requestId`. No proto, no mapper, no contract.
  Worth a story if a second investigation pays the same cost.
- **The app does not show its own build SHA anywhere** (`api-contract-guard`,
  TAS-231). Stage's `deploy-stage.yml` sets `GIT_COMMIT` from the *backend*
  repository, so a UI bug filed from the stand cites a SHA that says nothing
  about the UI — which is why "was the stand running a build that had this
  code?" took a Pages deployment history and a string search through the
  shipped bundle to answer. Ours to fix, cheaply: surface the build SHA in the
  app so a tester can quote it. Not folded into TAS-231, whose diff is about
  two date boxes.

### Left open by TAS-231 (from `frontend-builder` and `art-director`, 2026-09-22)

- **Two failed writes, and the panel shows the older one** (`frontend-builder`,
  TAS-231). `panelNotice` coalesces with `updateIssue.error ?? assignIssue.error
  ?? transitionIssue.error ?? deleteIssue.error`, which keeps the first of a
  fixed order rather than the newest — so with an update refusal standing, a
  later transition refusal goes unsaid. A write error also survives a later
  *successful* unrelated write. This is the same class as TAS-231's own blocker
  ("a refused write goes unsaid"), one step further in: TAS-231 fixed the
  collision between the local date refusal and the write errors, and this is
  the collision *among* the write errors, which predates it. Deliberately not
  widened into: fixing it means changing how the panel feeds that slot, and
  doing that inside a story about two date boxes would put every refusal
  message on the line for a change that started with `badInput`. Needs a story
  when its turn comes — the fix is a single newest-wins notice with its own
  sequence, not four mutation error fields read in order.
- **A sub-pixel assertion in `topbar-popovers.spec.ts` flakes under parallel
  load** (`frontend-builder`, TAS-231). "a full page of results is never
  clipped by the list's own cap" failed once at `clippedBy
  0.00000762939453125px`, then passed alone and in two full runs after. That is
  float noise, not a layout fault, and the spec is unrelated to TAS-231's diff.
  The fix is an epsilon on that comparison rather than a retry: a test that
  fails at the eighth decimal is measuring the floating-point unit, not the
  cap.
- ~~**`e2e/labels.spec.ts:242` fails in roughly one run in five on desktop and
  laptop** (`frontend-builder`, TAS-243). `--repeat-each 5` on the three
  projects: 2 of 15 failed on the TAS-243 tree and 3 of 15 on a `git archive`
  of untouched `HEAD`, so it predates that story. It turned one full `npm run
  check` red there; the rerun was green.~~ **Fixed in
  [TAS-247](https://jira.ozero.dev/browse/TAS-247), 2026-10-08.** The sweep is
  an `elementFromPoint` hit test and the chip row was below the fold: a first
  Add press landing in the panel's entrance slide is "not stable", and
  Playwright's retry scrolls with `block: "end"`. Mobile shared the cause. The
  spec now scrolls the row into view and asserts the band is on screen before
  anything else; 8/40 → 0/40 on laptop, 0/120 across all three projects at 20
  workers, reproduced independently by `release-reviewer`.
- **The popover's `scroll-padding-bottom` covers Tab, not a mouse scroll**
  (`art-director`, TAS-243). A focused row that is then wheeled or dragged flush
  to the panel's rounded bottom edge still loses its ring's corners. It takes
  deliberate mixed input and clears itself on the next Tab; the keyboard path,
  which is the one that matters, is fixed.
- ~~**The notifications popover shows an empty list, and no error, when the
  inbox read fails** (`frontend-builder`, TAS-243). Pre-existing: the bell reads
  `notificationsQuery.data?.items ?? []` and never looks at `isError`, so a
  `5xx` and an empty inbox look identical. TAS-243 added notices for the two
  writes and left the read as it was.~~ Graduated to
  [TAS-608](https://jira.ozero.dev/browse/TAS-608) on 2026-12-15, after the
  stand refused the read on every screen (the refusal itself is TAS-607).
- **Focus drops to `<body>` when the popover's failure heals on return to the
  tab** (`art-director`, TAS-608). The reader copies the request id, goes to
  another window and comes back; the focus return re-reads failed queries, the
  read answers, and the notice unmounts with the focused copy button. `Esc`
  still closes the panel and hands focus to the bell.
- **«Copied» beside a request id can wrap to its own line, so the notice grows
  about 16px for two seconds** (`frontend-builder`, TAS-608). Measured in the
  notifications panel at 1440. Harmless there, where only the panel's bottom
  edge moves; above content, as on the board's banner, it would shift what is
  below. Shared `RequestId`: the answer should not change the box's height.
- **No test pins the bell's two rollbacks** (`release-reviewer`, TAS-608).
  Deleting either `onError` body in `NotificationsBell.tsx` leaves the unit
  tests green: the two refusal tests in `BoardScreen.test.tsx` pass because the
  re-read that follows restores the rows. Make the inbox read fail too in both.
  With it, the open handler's comment: reopening is not the notice's only
  retry, a return to the tab re-reads a refused inbox as well.
- **The mock's notifications are not the gateway's recipients**
  (`frontend-builder`, TAS-243). Every notification the mock raises goes to the
  acting user rather than to the assignee or watchers, the inbox is shared by
  whoever signs in, and `deleteIssue` raises no `ISSUE_DELETED`. The `/admin`
  e2e case leans on the shared inbox. Seed text on TAS-109 still says `PATCH
  /notifications/read-all`; the route is `POST`.
- **`App.test.tsx`'s session-expiry case flakes** (`release-reviewer`, TAS-231).
  `src/screens/App.test.tsx:132` — `queryClient.getQueryCache().getAll()` is
  expected to be empty after a session expires, and failed once in three runs,
  green in the other two and in both of the builder's later runs. Untouched by
  TAS-231 and not plausibly caused by it. Recorded because of what it means
  rather than what it is: `npm run check` is the gate this repository verifies
  against, and a gate that is green on most runs is not a green gate. Worth
  finding the actual race — most likely an unawaited invalidation racing the
  clear — rather than a retry, which would hide it.
- **Cancel's first press is still swallowed on the create form**
  (`art-director`, TAS-231). Half-type a date, then press "Cancel" with the
  pointer straight from the box: measured `down|645.9`, `up|692.3` at 1440 —
  the blur that `mousedown` fires puts the refusal line up, the row drops
  46.4px between the press and the release, no `click` reaches the button, the
  modal stays open, and what the reader gets for abandoning the form is a red
  sentence about a date they were abandoning. This one is lost on the line's
  *raise*, not on its withdraw, so neither TAS-231's blur asymmetry nor its
  `relaxDates` reaches it.

  **It is introduced by this story's line, not inherited**, and the first
  draft of this entry said the opposite. At `115aaea` the create form carried
  no `noValidate`, no `dateNotice` and no date line at all, and Cancel is
  `type="button"`, so nothing validated and nothing moved. Recorded plainly
  because the wrong version would have sent the next triager looking for legacy
  debt that does not exist.

  The cure is structural rather than another rule about when the slot may
  change: stop `.modal-actions` participating in the body's flow the way
  `.modal-footer` does. Two corrections to what that means, so the implementer
  does not take it as a drop-in. It is not a CSS difference — `.modal-actions`
  and `.modal-footer` share one identical rule (`styles.css:5712-5718`); the
  difference is DOM position, `Modal.tsx:33` making the footer a sibling of the
  scrolling `.modal-body` rather than a descendant. And the immunity is
  conditional: `.modal` is `max-height: 100%` with `.modal-body`
  `overflow-y: auto`, so a footer stops moving only once the body is at max
  height — below that the modal grows and the footer travels with it.
- **The issue panel has a latent instance of the same class**
  (`release-reviewer`, TAS-231). The panel still clears its date notice on the
  way through a date commit (`BoardScreen.tsx:1517`), and measured, the
  `.description-field textarea` below that slot moves up 33.39px between
  `mousedown` and `mouseup`. No press is lost there today only because the
  textarea is taller than the shift; a 34px control in that position would
  swallow one exactly as the create form's action row did. Untouched by
  TAS-231, which fixed the surface where the loss was reachable and left the
  panel's slot alone.

### Left open by TAS-237 (from `frontend-builder`, 2026-09-22)

- ~~**No sign-in refusal is announced at all**~~ — **closed by TAS-426** (2026-10-27, `e08eb4a`): the sign-in refusal is `live="alert"` and remounts per attempt. (`frontend-builder`, TAS-237).
  The login form's `.form-error` carries no `role="alert"` and sits in no live
  region, so a reader who cannot see it is told nothing when a sign-in is
  refused — the new locked-account message included, but equally the plain
  wrong-password one that predates it. Pre-existing and outside TAS-237's
  boundary, which is why it was not widened into: the story is about what the
  message *says*, and this is about whether it is heard. The panel and the
  create modal both got their live region in TAS-231, so the pattern and the
  precedent already exist; this is the one refusal surface left without it.
- ~~**The login refusal sits in a tone this stylesheet has already judged too
  weak to be read accurately**~~ — **closed (stale), found by TAS-426** (2026-10-27, art-director): `.form-error` is gone; `ErrorNote` puts `--fg` on `--surface` (17.88 / 15.73) since TAS-192 / TAS-397. (`art-director`, TAS-237). Measured by
  compositing the painted pixels: `--danger` on its 12% tint is 3.17:1 light,
  4.43:1 dark, against §7's 4.5:1 for a string that must be read rather than
  felt. `styles.css` records that exact number six rows above `.auth-lock`, in
  the comment that pulls `.form-error .request-id-line` onto `--fg-2` (6.25:1 /
  5.95:1) for this very reason — so the precedent and the recipe are already in
  the same block. TAS-237 is what made the argument apply to the sentence as
  well as to the id: the deadline is now a value the reader must transcribe to
  their own clock. `art-director` explicitly declined to change `.form-error`'s
  recipe inside a bug fix, and was right — ten other messages share it. This
  belongs with [TAS-192](https://jira.ozero.dev/browse/TAS-192), which already
  owns the 3.17:1 across the forms.
- ~~**The sign-in refusal is the last thing in the card, below the hint**~~ — **closed (stale), found by TAS-426** (2026-10-27): measured order at 390 is submit, error note, hint.
  (`art-director`, TAS-237). `.auth-hint` ("Forgot password? Contact your
  project admin.") renders between the submit button and `.form-error`
  (`LoginScreen.tsx:119` against `:148`). Pre-existing placement, untouched —
  but TAS-237 made this the first message on that screen carrying a value the
  reader has to act on, and at 320 with a soft keyboard up it is the first
  thing off-screen. A JSX reorder, no CSS.
- **`RestTaskaApi.listProjects` still turns every 404 into "no projects"**
  (2026-09-23, TAS-210 loading analysis). The empty-list `NOT_FOUND` it was
  written for is gone on `develop` since TAS-154 (see `API-DIVERGENCE.md`,
  read, not probed), so the catch now only hides real 404s. The one that
  matters next is the "No static resource" 404 of an undeployed route: any
  switch onto a new read under TAS-202 would render as an empty projects
  screen instead of an error. Delete the catch, or narrow it to the error code,
  before that switch.
- **Mock mode: reloading on an issue deep link leaves the panel loading
  forever** (2026-09-23, found by `art-director` during TAS-242, reproduced
  by the orchestrator on `main` 3db144f and on the branch — identical, so not
  introduced there). The mock seed regenerates issue ids on every page load
  (TAS-102 was `2e4450e9…` in one load and `21417ba1…` in the next; the
  project id is stable), so the URL names an issue that no longer exists.
  `MockTaskaStore.findIssue` throws `NOT_FOUND`, yet the panel never leaves
  its loading state — no error line after 6 s. Cause not traced. Worth
  tracing because the same path may hang on the gateway for a deleted issue
  opened from a stale link or notification.
- ~~**The issue panel has no `Esc`, no focus trap, and no Close while loading
  or failed**~~ Closed by TAS-380 (`art-director` post-build r1, 2026-10-21): one `IssuePanelFrame`, Close in every state, Modal's trap, Esc order §4.10. (2026-09-23, `art-director` on TAS-242, non-blocking,
  pre-existing on `main`). DESIGN.md §4.10 says close by scrim, Close or `Esc`,
  focus into the panel and back to the opener on close. A grep of `src` finds
  no close handler on `Esc` in any panel state; during loading a real `Esc`
  left the panel open with focus on `body`, and at 390 the only exit is a
  31 px strip of backdrop. Smallest first step: render the real Close button
  in the skeleton and error headers (it does not need the issue) and focus it
  on mount; then the `Esc` handler and the trap.
- **The comments read still retries once on a 403/404, and the contract gives
  it and the links read only `default`** (2026-09-23, `api-contract-guard` on
  TAS-242, non-blocking). `issueCommentsOptions` carries no `retry`, so it
  takes the client's `retry: 1` where the four sibling reads use
  `retryUnlessMissing`; TAS-242 kept it that way on purpose ("retry carried
  exactly as each section had it"). Client fix: `retry: retryUnlessMissing` on
  the comments factory. Contract side: `GET …/comments` (openapi.yml:1256) and
  `GET /issues/{i}/links` (:613) declare only `default`, while watchers and
  labels list 403/404 — a candidate for TAS-206, which already edits the
  comments operation; unpriced. Also: the comment above the links predicate
  in `BoardScreen.tsx` justifies it with the empty-list NOT_FOUND that TAS-154
  removed; reword it when that divergence entry closes.

### Left by TAS-246 (the issue panel in one read, and issue writes through `PATCH`, 2026-10-07)

Frontend, recorded rather than taken:

- **Candidate backend ask: issue answers carry `assigneeId: ""` for an unassigned
  issue** (measured live 2026-10-07 on API-5 for `PATCH` 200 and 409; by code,
  every route through the gateway's `toRestIssueResponse` /
  `toIssueShortResponseDto` — list, by-key, create, `PUT`, transition, search).
  Conforms to the contract, which types the field as a required plain `string`
  and cannot say "nobody". Layer: contract plus gateway mapper, no proto change —
  drop it from `required`, add `nullable` and `format: uuid`, copy the mapper's
  existing `isBlank()` guard (`IssueMapper.java:210`). The client compensates
  with `|| null`. Not filed; belongs with the TAS-215 follow-ups on the TAS-214
  comment.
- **Unwatch always says "You were not watching this issue"** — reproduced live on
  2026-10-07 after an auto-watch; already
  [TAS-234](https://jira.ozero.dev/browse/TAS-234), where the cause (no
  `@Modifying` on the `DELETE`) and the missing `ISSUE_UNWATCHED` event were added
  as a comment the same night. The panel's neutral notice is therefore wrong on
  every real unwatch until TAS-234 lands; no client compensation, by design.
  **Fixed by backend PR #188 (TAS-234): merged as `0330028` and deployed
  2026-10-19; read in code, not probed** (the probe is a real unwatch, which
  changes state, and the 2026-10-19 pass sent only reads). The fix, read at
  head `8fe3478`: `@Modifying` on `deleteByIssueIdAndUserId`, `removed=true` on
  a real unwatch, and the `ISSUE_UNWATCHED` outbox event is written
  (notification-service ignores it). No frontend change: the panel draws the
  sentence only on `removed: false` (`BoardScreen.tsx` ~2789). Strike this line
  once one real unwatch on the stand no longer draws "You were not watching
  this issue".
- **Deleting an issue leaves stale link rows elsewhere for up to `staleTime`**
  (found fixing the double re-read, 2026-10-08, pre-existing): `deleteIssue`
  skips the project-wide `["issue", projectId]` invalidation so the closing
  panel does not 404, so other issues' cached reads keep a row to the deleted
  issue for ~20 s. Fix: invalidate the prefix with a predicate excluding the
  deleted issue.
- **Cancelled refetches still reach the server**: `getIssue` (and the other
  reads) ignore react-query's `AbortSignal`, so a refetch cancelled by a newer
  one is still sent. The double re-read after a write was one symptom (fixed);
  passing `signal` through `TaskaApi` reads would stop the class.
- **TAS-248: the short-link field hides the issue key on the Pages host**
  (`art-director` r1 N1): at 390 `https://taska.ozero.dev/#/browse/TAS-248`
  shows "https://taska.ozero.dev/#/browse/…"; at 1440 from four-digit numbers.
  Copy and `title` carry the whole link (DESIGN.md §4.23 «Известное»). Smallest
  fix, tried on a standalone page: `direction: rtl; text-align: left` on the
  short field only (`IssueShare.tsx:192` / `styles.css:4741`).
- **TAS-248: Share costs the panel head 41px, so long project keys wrap it at
  320** (`art-director` r1 N2): a 13-character key wraps inside the 52px head; a
  20-character one pushes Close 29.7px off a 320 screen. The contract sets no
  `maxLength` on `projectKey`. Decide with the §7 hit-target row for the head's
  three icon buttons.
- **TAS-248: the popover's bottom edge jumps on every copy** (`art-director` r1
  N3): 142.3 → 169 and back after 2 s when the "… copied" line clears; and
  `padding-top: 10` is off the §2.4 scale. Fix: revert only the check icon after
  2 s, keep the line until the next press or close, padding 11; then update the
  matching sentence in §4.23.
- ~~**One Esc must not close both an overlay and the panel**~~ Closed by TAS-380 (`art-director` post-build r1, 2026-10-21): inner layers `preventDefault`, the panel listens on `window` and skips handled events. (`release-reviewer`
  TAS-248 r1, a risk for later): `useDismissOnOutside` handles Escape on
  `document` without `preventDefault`. The panel has no Esc today (§7 gap); when
  it gets one, the hook should mark the event and the panel skip marked events.
- **Opening a search hit blanks the app for one round trip** (`art-director`
  N1 on TAS-246, measured on mock: `/projects` → `/browse/TAS-104` → no topbar
  and an `aria-busy` plane from ~4 to ~156 ms; ≥ 1 s on a 5xx). A regression
  against the old direct route. Fix: `GlobalSearch` resolves the key itself
  with `queryClient.fetchQuery(["issue-by-key", key])` (the key
  `IssueKeyScreen` uses), keeps the row `aria-busy`, navigates straight to the
  issue, and on failure to `/browse/{key}`, which reads the cached error.
- **The §4.18 screen hides its only control on a landscape phone**
  (`art-director` N2 on TAS-246, pre-existing): at 667×375 "Go to projects"
  ends at y=414.7 under `body{overflow:hidden}`. `/browse` links now reach this
  screen more often. Candidate: mascot `max-height: 40vh` under
  `(max-height: 480px)`.
- **"Try again" vs "Go to projects" emphasis on the by-key failure screen**
  (`art-director` N3, taste): the action that serves the reader is the
  secondary one. If swapped, §4.18's wording changes with it.
- **A failed panel read leaves no way out of the panel** (`art-director` r2 N1
  on TAS-246, pre-existing): the `ApiNotice` sits alone with no header, Close or
  "Try again"; Esc does nothing (§7 already records it), and on 390 the only
  exit is the 32px scrim strip. Fix: render the header's Close `.icon-button`
  above the notice and the §4.18 action row with a secondary "Try again" calling
  `issueQuery.refetch()`.
- ~~**The panel's write slot carries the conflict sentence in `.form-error`**~~ Closed by TAS-192 (`185ed8a`): `ErrorNote`, 20/20.
  (`art-director` r2 N2): 3.17:1 light, the TAS-192 gap. Move the slot to the
  `.api-notice` recipe together with TAS-192, not alone.
- **No in-flight state on an assignee chip or priority segment** (`art-director`
  r2 N3): the row looks dead for one round trip until the `PATCH` answers. Draw
  `updateIssue.variables.assigneeId` / `.priority` as active while pending; the
  answer or a 409 replaces it.
- **A refusal of another kind can let a re-read overwrite unsaved conflict text**
  (`art-director` r3 N1 on TAS-246, measured on mock): summary conflict → a
  date-order refusal takes the slot → the reseed guard (`unsaved =
  conflict?.fields`, `BoardScreen.tsx:1640`) clears with it → a later re-read
  replaces the reader's summary with a third party's. Contradicts §5.5 «он
  остаётся в поле»; rarer than before f26e2eb. Fix: keep unsaved free-text fields
  in their own state, cleared only when that field is re-sent or put back.
- **The panel's re-read guard for unsaved conflict text has no test**
  (`release-reviewer` r3 N2 on TAS-246): replacing `conflict?.fields ?? []` with
  `[]` (`BoardScreen.tsx:1640–1645`) leaves every BoardScreen test green. Add one:
  summary conflict, the other writer changes the summary, a re-read lands — the
  box keeps the reader's text and the line stays. Same fix area as the line above.
- **The conflict epoch does not survive a panel remount** (`release-reviewer` r3
  residual risk): the epoch is per mount, the write scope per issue, so close +
  reopen + edit within one request's latency can still send at a version a
  conflict merged. Candidate: keep the epoch beside the scope, keyed by issue.
- **The multi-field conflict sentence lists fields out of panel order**
  (`art-director` r3 N2): `issueFieldNames` (`BoardScreen.tsx:5538`) puts
  priority before assignee and dates before estimates, while its doc comment
  claims panel order. Reorder to summary, description, assigneeId, priority,
  storyPoints, originalEstimateMinutes, remainingEstimateMinutes, startDate,
  dueDate.
- **A blank `displayName` on a member-map row still prints blank**
  (`art-director` ruling 1 on TAS-246): `src/lib/people.ts:44`,
  `BoardScreen.tsx:5090`. The chain treats a blank server summary as unnamed
  but not a blank member row — asymmetric.
- **Worklog writes bump `issue.version`** (TAS-246 brief, read at develop
  `60d62ee`). Nothing in the UI writes a worklog yet (see the worklog line at
  the top of this file). When something does, it has to merge the version from
  its answer or re-read the issue, or the panel's next `PATCH` will conflict
  with the reader's own earlier write.
- ~~**`DESIGN.md` §5.5 says inline edits save as "`PATCH` с debounce 600ms", and
  the panel saves on blur.**~~ Closed in TAS-246: `art-director` ruled "on blur"
  and §5.5 was rewritten for `PATCH` with `If-Match`. Since TAS-246 the `PATCH` half is true; the
  debounce half never was. The panel saves a text field on blur and a picker on
  pick. Either §5.5 changes to say so or the panel grows a debounce, and
  `DESIGN.md` outranks the code, so that is `art-director`'s ruling to make.
  Pre-existing; TAS-246 did not change when the panel saves.
- **No mock trigger for a version conflict, so no e2e covers one.** The 409 path
  is covered by component tests in `BoardScreen.test.tsx` only. An e2e would
  need a trigger of the `MOCK_ATTACHMENT_TRIGGERS` kind that makes the mock's
  next `PATCH` see a newer version. Left out of TAS-246 to fit its time box.

**Candidate backend asks, not filed.** One line each. A1–A5 are from
`docs/ai/reviews/TAS-246-contract-r1.md`, and the orchestrator means to put
them on [TAS-214](https://jira.ozero.dev/browse/TAS-214) (In Review) as one
comment. C1–C16 are from the TAS-246 brief's section (C). Each is read at
develop `60d62ee` and none is measured. Each is recorded in `API-DIVERGENCE.md`
where it has an entry.

- **A1 (= C6): a details part that failed to load arrives as `[]`.** Gateway
  mapper and contract: mark `labels`, `watchers`, `links` and `attachments`
  `nullable: true` and set one to `null` when the proto lacks it; the proto
  already carries presence. Do not flip `containerDefaultToNull` for the whole
  generator. Entry: "GET /issues/{issueId}: a failed part arrives as [] and an
  unnamed person as a blank or absent displayName".
- **A2 (= C7, first half): "not named" has three spellings** — `""` on a
  summary, no `displayName` on a watcher row, no `author` on a comment. Make
  `UserSummaryResponse.display_name` `optional` in the proto, have
  `resolveUser` set it only for a profile it found, copy it with `setIfPresent`
  in the gateway, and make `displayName` nullable and not required in the
  contract. C7's second half belongs on the same comment: set `author` on the
  comment add and update answers, which carry none today. Same entry as A1.
- **A3: `watchersCount` on `IssueDetailsResponseDto`.** Either the gateway
  copies the nested `total_count` issue-service already fills (free), or the
  service counts beside `comment_count` in the core query (survives a failed
  watchers source). Replaces the `watchersCount` half of the role-lists line
  under "Left by TAS-226". Same entry as A1.
- **A4 (= C10): every details read presigns every attachment and drops the
  URL.** Map `AttachmentResponse.url` to a `downloadUrl` in the gateway and
  the contract, or stop presigning on list paths in the service. In either
  case, one missing object must not fail the whole part. Entry: "`listAttachments`
  mints a presigned download URL per row".
- **A5 (= C9): by-key answers `labels: []` always.** Populate them, or answer
  the details shape so `/browse/{issueKey}` costs one read, or at least
  document that the field is not filled. Service only. Entry: "`PATCH
  /issues/{issueId}` answers `labels: []` on 200 and on 409".
- **C1: `PATCH` answers `labels: []` on 200 and 409** (a TAS-215 follow-up; the
  service only). Use the existing `toIssueProto(Issue, List<ProjectLabels>)`
  overload (`IssueMapper.java:195`) in `toPatchIssueResponseProto`, or answer
  with the details shape. Same entry as A5.
- **C2: remove the deprecated `PUT /issues/{issueId}` and `PUT …/assignee`**
  from the gateway, the proto and the service, once TAS-246 is deployed. The
  contract step of TAS-210's expand-contract rule.
- **C3: `storyPoints` above 999.99 answers 500 `INTERNAL`**, because the
  `numeric(5,2)` overflow falls through `GrpcExceptionHandler`'s database
  branch. Refuse it as `INVALID_ARGUMENT` on create, `PUT` and `PATCH`. The
  status itself is still the unmeasured probe in the planning-field line under
  "Left over from TAS-186"; the client refuses the value first either way.
- **C4: `viewLinkType` carries the protobuf prefix.** The gateway should map
  the enum with a switch, as `toRestIssueEventType` does, and omit the field
  for `UNSPECIFIED` and for an unrecognised number. Then the contract declares
  the enum (TAS-206 / TAS-217). Entry: "`viewLinkType` arrives with the
  protobuf prefix".
- **C5: an unknown `UserStatus` or `GlobalRole` answers 500 on every
  authenticated request.** `AuthMapper` throws `DomainException`, which
  `GatewayErrorHandler` sends to its catch-all. Map the value to `UNSPECIFIED`
  and log a warning. This is the server half of
  [TAS-173](https://jira.ozero.dev/browse/TAS-173). Entry: the closed TAS-197
  `/users/me` entry.
- **C8: issue-service's profile call to auth-service has no deadline**, so a
  hung auth-service answers 504 for the whole panel read and for comments. Add
  a deadline of about one second; the read already survives a missing name.
- **C11: the embedded links omit links to soft-deleted issues, while
  `GET …/links` lists them, and neither is ordered.** Pick one rule for both
  and add `ORDER BY created_at`. Low.
- ~~**C12: extend [TAS-228](https://jira.ozero.dev/browse/TAS-228) to `PATCH`.**~~
  **Now an ask of its own, ready to file** (`api-contract-guard`, TAS-263):
  TAS-228 was not extended, and backend PR #194 (merged as `95b1f35` on
  2026-10-19) documents the four watcher routes, `PUT …/assignee` and `PUT
  /issues/{issueId}` but not `PATCH` — the only issue write the client sends
  (`RestTaskaApi.ts` ~1292). Title: "openapi: state the roles on `PATCH
  /api/v1/issues/{issueId}`".
  - As-is: the description (`openapi.yml` ~817-827 at `a33ed5d`; ~830-840 in
    the snapshot at develop `7d4f7395565c`) names no role.
    The service (`IssuePatchServiceImpl.java:48-51, 54-58, 87-101`, unchanged at
    develop `4277199`) checks `update-issue-roles` for the caller on every
    `PATCH` before the `If-Match` compare, so 403 comes before 409; when
    `assigneeId` changes it also checks `assign-issue-roles` for the caller and
    for the new assignee, unless the new value is `null` or the caller.
  - To-be: the description says those three things, with the two 403 texts —
    "Access denied" (not a member) and "Not allowed role".
  - Layer: openapi, doc only. Precedent: #194's `assignIssue` text.
  - Dependency: none. It was held until #194 merged, so the two would not
    conflict in one file; #194 has merged, so it can be filed.
  - Epic child: none — new, or reopen TAS-228's scope.
  - Removes: the missing `PATCH` removal key in the TAS-226 watcher/assignee
    entry of `API-DIVERGENCE.md`, so the compensation on the assignee chips
    gets a key that names the route the client calls.
- ~~**Extend TAS-228, documentation only: the contract does not say that `PATCH`
  and assign subscribe the new assignee as a watcher, or that create subscribes
  the reporter** (TAS-246 critique).~~ **Now an ask of its own, ready to file**
  (`api-contract-guard`, TAS-263): #194 did not cover it. Title: "openapi: state
  auto-watch on create, `PUT …/assignee` and `PATCH`".
  - As-is: silent on all three routes. Create subscribes the reporter
    (`IssueServiceImpl.java:153`, flag `ISSUE_AUTO_WATCH_ON_CREATE_REPORTER`),
    and every real assignee change subscribes the new assignee (`PUT
    …/assignee` at :221-222, `PATCH` at `IssuePatchExecutor.java:149`, flag
    `ISSUE_AUTO_WATCH_ON_ASSIGN_ASSIGNEE`), both on by default (issue-service
    `application.yml:41-42`). Neither path checks `watch-issue-roles`
    (`IssueAutoWatchService.java:31-88`): the default role lists coincide, but a
    stand that widens `ISSUE_CREATE_ROLES` or `ISSUE_ASSIGN_ROLES` beyond
    `ISSUE_WATCH_ROLES` subscribes people who cannot unwatch themselves.
  - To-be: one sentence per route naming the subscription and its flag.
    Optional service half: check `watch-issue-roles` in `autoWatchIfEnabled`.
  - Layer: openapi, doc only; the optional half is issue-service.
  - Dependency: none. Epic child: none — new.
  - Removes: the auto-watch entry of `API-DIVERGENCE.md` ("Assigning an issue
    subscribes the assignee …").
- ~~**C13: extend [TAS-206](https://jira.ozero.dev/browse/TAS-206):
  `ValidateAccessTokenResponseDto.status` should `$ref` an enum that includes
  `UNSPECIFIED`.** It is a bare `string` today.~~ Closed by backend PR #200
  (develop `398285c`, 2026-10-19): it `$ref`s `UserStatusDto`, which now carries
  `UNSPECIFIED`; in the snapshot since TAS-265.
- **C14 (optional): a `PATCH` without `If-Match` gets the generic 400 "Invalid
  request parameters".** A 428 naming the header would be clearer. The client
  always sends it, so this is for other callers.
- ~~**C15 (deploy note): `.env.docker.example` carries a commented
  `GATEWAY_CORS_ALLOWED_HEADERS` without `if-match`.** A deploy that sets it from
  the example breaks every `PATCH` from the browser. The preflight allowed
  `if-match` on 2026-10-07, so the stand is not set that way today.~~ Closed by
  backend PR #196 (`f453171`, 2026-10-19): `.env.docker.example` lists
  `If-Match,If-None-Match` and exposes `ETag`.
- **C16 (watch, not an ask): the Liquibase changeset `taska:0008` was edited in
  `04546f1`** (TAS-197). If issue routes answer 503 after a deploy, check this
  first.

### Left by TAS-247 (CI in four shards behind one `check` gate, 2026-10-08)

From `release-reviewer`'s narrow-scope verdict, recorded rather than taken:

- **`notifications.spec.ts:66` flaked on the first sharded run**
  ([desktop], shard 1/4, run 37684446678, job 113008586177):
  `.notification-item.is-inert` `toHaveCount(4)` received 0 at the 5s
  timeout, passed on retry #1. One run, four workers per 4-vCPU box — count it
  over the next runs before reading anything into it (see the CPU-contention
  entry above). **Counted: it came back** on [laptop] in TAS-249's run
  37752757673 attempt 2 (job 113253458242) — `.notification-item.is-inert`
  filtered by "TAS-100 was deleted" not found in 5s — so twice in ten sharded
  runs, under apt and under the image alike. A test defect or a slow mock
  path, not the runner; worth a `frontend-builder` look with `--repeat-each`.
- **A shard that hits `timeout-minutes` uploads no blob.** A job timeout is a
  cancellation, so `if: !cancelled()` skips the upload, and Playwright writes
  the blob only when its run ends anyway. The hung shard is the one whose
  report matters most. Fix: `globalTimeout` ~12 min under CI in
  `playwright.config.ts`, so the run ends itself inside the job's 15.
- **The `check`-string assertion has two blind spots**: a `precheck` /
  `postcheck` npm hook runs locally and never in CI, and a `test:e2e` that
  became `playwright test && x` would hand `--shard` to `x`. Fix: also assert
  `test:e2e` is exactly `playwright test` and no `pre`/`postcheck` exists.
- **The docs-only classifier treats `*.md` anywhere as documentation**,
  `src/` and `e2e/` included. True today — nothing reads `docs/` or Markdown at
  runtime (imports, `?raw`, `import.meta.glob`, fs reads all checked) — and
  the pattern needs narrowing the day a Markdown fixture appears.
- **Housekeeping for the next CI touch**: `persist-credentials: false` on the
  checkouts (the token is read-only, the setting costs nothing), and
  `checkout`/`setup-node` v7 majors exist since July 2026 — this story pinned
  v6 to match `deploy-pages.yml`; move both files together.

Found after the merge:

- ~~**apt, not the suite, decides how long CI takes now.** On the merged head
  (run 37686501951) the shards' tests took 1.8–2.3 min each, but
  `playwright install --with-deps` spent 18s / 35s / 1m48s / 3m44s fetching
  ~21 MB of font packages from the Azure Ubuntu mirror (24 MB/s down to
  104 kB/s); the browser itself downloads in 4s. `check` landed at 6m03s
  against 3m24s on the run before. Very likely the same step that held the
  old-shape run 37680443742 for 45+ minutes; `timeout-minutes: 15` now caps
  it, nothing makes it fast. Candidate: run the e2e shards in
  `mcr.microsoft.com/playwright:v1.62.1-noble` (deps and browsers baked in, no
  apt), with a step that fails if the image tag and `@playwright/test` in
  `package-lock.json` drift apart. Measure the image pull before deciding.~~
  **Graduated to [TAS-249](https://jira.ozero.dev/browse/TAS-249) on
  2026-10-08**, at the owner's word. Built without the drift check it
  proposed: the image tag is read from the lockfile, so there is nothing to
  drift. Measurements in `JIRA-WORKFLOW.md`'s TAS-249 section.

### Left by TAS-249 (the e2e shards in Playwright's image, 2026-10-08)

From `release-reviewer`'s narrow-scope verdict, recorded rather than taken:

- **Steps inside the container run under `sh -e`, not bash.** Harmless for
  `npm ci` and `npm run test:e2e`; any bash-only syntax added to the e2e job
  needs `shell: bash`.
- **The image is pinned by tag, not digest**, so MCR can re-push
  `v1.62.1-noble` with different OS or font layers. The accepted price of
  reading the tag from the lockfile; the first run pulled
  `sha256:dcc5531e…7580e`.
- **A broken lockfile fails the version step through `set -e`**, not through
  its own `::error::`, and `check` then blames "Classifying the change". Red
  either way; only the wording is off.
- **The container gets its own npm cache entry** (`/github/home/.npm`, not the
  host's path): all four shards missed on the first run. Confirmed since:
  every shard of the four later runs restored it.
- **`admin-users.spec.ts:31` flaked once** ([mobile], run 37752757673
  attempt 3, job 113255034540): the `Users` heading was not visible 5s after
  clicking the Administration nav link; passed on retry. First sighting in ten
  sharded runs.

### Left by TAS-253 (attachments: Open, Download, drop to attach, 2026-10-11)

- **A file dropped outside the issue panel navigates the tab to the file** (the
  board, the backdrop). The panel swallows drops; nothing above it does. Was
  true before TAS-253. From `release-reviewer` r1.
- **Not measured outside Chromium:** Safari's popup rule for Download's
  fallback tab (opened after two requests; the Open link covers a refusal),
  Firefox with the object URL, and a real OS drag from Finder.
- **A queue keeps uploading after the panel closes**, with no visible status.
  Each file still lands on its own issue.
- **A failed `download-url` drops the gateway's request id** in both the Open
  and the Download notice (was so on main for Open). Show it with the
  `RequestId` pattern. From `api-contract-guard`.
- **Download reads the whole file into memory** because the presigned GET
  carries no `Content-Disposition`. Candidate backend ask, not filed: an
  optional `disposition=attachment` on `…/download-url` that signs
  `response-content-disposition` from the row's `file_name` (storage-lib one
  builder call, proto optional field, gateway pass-through); RustFS honouring
  the override on 1.0.0-rc.6 is unprobed. Then Download is a plain link and
  `getAttachmentBytes` goes. From `api-contract-guard`.
- **The vendored contract is behind `develop`**: `IssueShortResponseDto` gained
  `statusKey` (required), `projectId`, `projectKey` (TAS-218). Refresh the
  snapshot. From `api-contract-guard`.
- **The `*-focus.png` evidence shows no focus ring** (shot after
  `element.focus()`, not a Tab press). `art-director` confirmed the rings live.

### Left by TAS-257 (collapsible Activity, 2026-10-12)

- ~~**Comment Delete has no confirmation.** The thread's `.link-button` Delete
  calls `deleteComment.mutate` on one click, unlike the work log's Delete,
  which has the §4.22 strip. Collapsing Activity at the bottom of the scroll
  can put it under the pointer (the heading moves 156 at 1440 when the panel
  clamps `scrollTop`), so a second click in the same spot deletes a comment.~~
  Graduated to [TAS-259](https://jira.ozero.dev/browse/TAS-259) on 2026-10-12
  at `release-reviewer`'s N1: a data-loss bug that stands on its own.
  Pre-existing; the fix is the strip, not a compensation in Activity.
- **lucide icons in the panel draw at the default stroke 2**; §8 asks 1.2–1.7
  and nothing in `BoardScreen.tsx` sets `strokeWidth`. Pre-existing. From
  `art-director` r1.
- **The count-pill's text is 2.76:1 in light** (`--fg-3` on `--surface-2`;
  3.18 in dark), below §7's 3:1 for meta; the same recipe sits on every panel
  heading and board column. Recorded in DESIGN.md §7's open list under
  TAS-257. From `art-director` r1.

### Left by TAS-262 (a workflow sent without statuses, 2026-10-15)

- **`.transition-note` sits beside or under the pill by length, not by rule**
  (`art-director`): the row wraps, so the TAS-251 note sits beside a short pill
  while the TAS-262 note drops underneath only because it is about as wide as
  the row. `flex-basis: 100%` on `.transition-note` (src/styles.css ~4960)
  puts all three refusals under the pill at every width; it moves the
  siblings, so it was not done inside TAS-262.
- **One apostrophe for displayed text — the curly ’** (`art-director`): §4.23
  already prescribes "Couldn’t" / "It’s" and JSX needs an entity anyway; today
  the drop says "project's" and the panel "project’s" for the same phrase.
  One sweep across `src` plus the exact-string assertions in unit and e2e.
- **The pre-existing "no workflow for this type" drop test matches
  `/was not moved/`** (`release-reviewer`, e2e/board-drag.spec.ts ~224), which
  the TAS-262 refusal also matches; pin the exact sentence ("was not moved:
  this project has no workflow for task issues."). The panel test beside it
  already pins its own.

### Left by TAS-263 (the frontend for backend PRs #184–#195, 2026-10-17)

From `api-contract-guard`'s verdicts on the PR heads — the first pass on
2026-10-16, then #186, #193 and #194 re-read at their new heads with the
skeptics' and the critic's corrections taken, at backend develop `4277199`.
Everything below was read from code at those heads. All of #184–#195 merged on
2026-10-19, each at the head read here (#189's moved to `29d8a49`, a merge of
develop, infra only), and the stand deployed develop `7d4f7395565c` the same
day. An entry says what has since been probed, with the request id; whatever
does not say so was not probed.

From the role verdicts on the branch (2026-10-17), not taken in this PR:

- **A refused Data filter replaces the whole plane, hiding the chip that
  caused it** (`art-director`, AD-6, pre-existing). A typo in a UUID filter
  value answers 400 and the refusal takes the table's place; the chip with the
  bad value is not visible beside the sentence that names it.
- **Retry refusal re-read can still drop focus to `<body>`** (`frontend-builder`,
  third pass). On the not-eligible refusal the Problems list is re-read; if the
  operator dismisses before that read lands and the read removes the row's
  Retry button, focus falls to `<body>`. `focusTrigger` falls back to the list
  region only when the button is already gone at dismissal; the
  `rescueFrom`/`armedAt` mechanism is armed on the success path only.
- **The mock's admin filter validation skips two gateway passes**
  (`frontend-builder`, third pass). It does not model `FilterParser`'s blank
  refusal ("Filter value must not be empty for key"), so a whitespace-only
  value filters to an empty result where the gateway answers 400, and it does
  not model `validateColumn` for an unknown column. Both are reachable only by
  a hand-edited URL.
- **Backend ask, ready to file: the avatar link states its lifetime, or the
  link is stable** (`api-contract-guard`, F2, re-priced on `6fe81ac`). As-is:
  `downloadUrl` with no expiry on both `AvatarResponse` protos —
  `auth-service/profile.proto` `AvatarResponse` (:227 @`3bd33ca`, behind
  `/users/me` through #193's `UserServiceImpl` and user details) and
  `project-service.proto` `AvatarResponse` (:341, behind member and context
  rows) — and both gateway `AvatarDto` mappers (the `AuthMapper`/`UserServiceImpl`
  path, `ProjectMapper.toAvatarDto:141`). The TTL is `STORAGE_PRESIGNED_URL_TTL`
  (15m default, overridable); every read re-signs. Precedent already on the
  wire: `CreateAvatarUploadUrlResponse.expires_in` (profile.proto:150) →
  `CreateAvatarUploadUrlResponseDto.expiresIn`. To-be: an absolute
  `downloadUrlExpiresAt` (suits a link the client keeps across refetches — no
  receipt time needed) or `downloadUrlExpiresIn` after the precedent; or a stable
  redirecting link with a cache validator. Layer: two protos, auth-service and
  project-service, two gateway mappers, openapi. Removes the `API-DIVERGENCE.md`
  entry "The avatar link's lifetime is not on the wire". Epic: TAS-210 or new.
- **Backend ask, ready to file: the read-only catalog states each column's
  filter operators** (`api-contract-guard`, F4, re-priced on `6fe81ac`). As-is:
  proto `ColumnMetadata` (admin-service.proto:118 @`bac0080`) is
  `{name, type, primary_key, sensitive}` and `ColumnMetadataDto` is
  `{name, type, sensitive}`, so nothing on the wire carries a class or an
  operator list; the client and the mock copy `DbColumnType.PG_TYPE_MAP`
  (TAS-263 added `UUID` to the copy). To-be: `repeated string filter_operators`
  on `ColumnMetadata`, surfaced as `filterOperators` on `ColumnMetadataDto`,
  computed by admin-service's `MetadataService` from
  `DbColumnType.fromPgType(...).supportsContains()/supportsRange()` plus
  `equals`, mapped in `AdminDataMapper.toRestColumnMetadataDto:107`. An operator
  list, not a `columnClass` enum the client would have to narrow; per column, not
  `TableCapabilitiesDto`, because the catalog is already the one read. Layer:
  proto, admin-service, gateway mapper, openapi. Removes the copied map
  (`src/lib/adminColumnTypes.ts`) and is the removal of the classifier entry in
  `API-DIVERGENCE.md`.
- **Filter chip halves draw rectangular focus rings on a pill, and the ×
  half's ring touches the label's last glyph** (`art-director`, AD-7 re-verdict,
  meets §7, not blocking). Fix: `.admin-filter-chip-open { padding: 0 6px 0 11px;
  border-radius: 20px; }` and `.admin-filter-chip-remove { border-radius: 50%; }`
  (the `+ Filter` and `.label-chip-remove` precedents; the UUID chip grows 263 →
  265 and still fits 292 at 320); then extend the §5.8 sentence to «…и повторяет
  форму половины: пилюля у подписи, круг у «×»…».
- **A Data head with no filter can wrap its zero-width spacer onto a 10px
  empty line** (`release-reviewer`, AD-7 re-verdict). The Data per-plane wrap
  fallback always wraps; measured at 320 on a table outside the mock catalog
  (head 27.84 → 37.84, its heading already overflowed by 6px). Possible fix: drop
  the spacer where the filter's `margin-left: auto` already does its job. Take
  it if it shows on the live catalog.
- **Every `<select>` renders in Arial, not Hanken Grotesk** (`art-director`,
  2026-10-17, pre-existing, app-wide: 15 select sites across BoardScreen,
  AdminFilterControl, AdminNamedFilterControl and ProjectMembersModal). The
  global `button, input, textarea { … font: inherit; letter-spacing: inherit }`
  (`src/styles.css` ~77-87) omits `select`. Fix as a separate rule,
  `select { font: inherit; letter-spacing: inherit; }` — not by adding `select`
  to that group, which also sets `border: 0; margin: 0; color: inherit` — then
  re-measure `.filter-select select { max-width: 148px }` truncation and the
  29px role selects.
- ~~**A write refusal in the profile menu survives closing and reopening, and
  then hides "Your photo could not be loaded."**~~ Closed by TAS-380 (`art-director` post-build r1, 2026-10-21): the notice lives in a route component and resets on unmount. (`art-director`, 2026-10-17,
  pre-existing since TAS-220). Under §4.16's yield rule the stale refusal
  suppresses a line that describes the menu on opening. Fix: `setNotice(null)`
  wherever the popover closes (outside click, Esc, item choice) unless an upload
  is in flight; the region stays mounted, so nothing is announced on reopen.

Frontend, recorded rather than taken:

- **The mock's sibling project reads still answer a non-member, while the
  server answers 403.** `MockTaskaStore.getProject`, `listMembers`, `listIssues`
  and `listProjectLabels` check only that the project exists, and
  `getMembership` answers `VIEWER`. The server refuses a non-member on all of
  them (`ProjectServiceImpl.java:114-116`, `ProjectRoleChecker.java:66-74`,
  `ProjectMemberServiceImpl.java:142-146`). Only `getProjectContext` refuses the
  way the server does. This is documented in `API-DIVERGENCE.md`'s mock-parity
  bullets. Under "the mock follows the server" these reads should refuse the
  way the context does, and no screen calls four of them (`getMembership`,
  `getProject`, `listProjectLabels`, `listIssues`; see the top of this file).
  From the #186 skeptic.
- **A degraded `/users/me` 200 carries its request id only in `X-Request-Id`,
  and the client reads that header only on errors** (#193). #193 merged as
  `b88150f` and deployed 2026-10-19; a healthy read carries `avatar` and
  `avatarUnavailable: false` (probed,
  `0f9c038b-d0d5-458f-98b0-adb3af15d13f`), and a degraded one has not been seen
  on the wire. When it comes,
  `avatarUnavailable: true` arrives on a 200 whose id is in the exposed header
  (`GatewayRequestExecutor.java:44`, `application.yml:74`). `RestTaskaApi.request`
  (~2581) ignores the header on a success, so the only way to match "Your photo
  could not be loaded." to the gateway WARN at `UserServiceImpl.java:44` is
  devtools. Accepted for now on the §5.6 TAS-246 precedent: a part that a read
  did not bring shows no id.
- **Comments still say that one unreadable avatar fails the whole member read,
  and the code no longer does that** (#186 verdict). Since backend #181
  (TAS-225, merged as `aef3b68`), a row whose presign fails gets no avatar
  (`ProfileServiceImpl.java:174-184`, `onErrorResume → withoutAvatar`). One
  missing object therefore no longer fails the members read or the context.
  Re-probe on stage, then sweep the comments, which changes no behaviour:
  `BoardScreen.tsx` ~488-493 and ~3144, `BoardScreen.test.tsx` ~2108-2113,
  `TaskaApi.ts` ~686-687 and ~742-750, `RestTaskaApi.ts` ~1013-1022,
  `MockTaskaApi.ts` ~4985, `ProjectsScreen.tsx` ~39, `API-DIVERGENCE.md` ~383
  and its "one unreadable avatar" bullets, and the member-writes ask under
  *Left by TAS-158* above. `/users/me` has no such fallback; #193's
  `avatarUnavailable` is its answer there.

Backend, no ask:

- **One refusal has three wordings** (low, #186). A non-member reads one of
  three messages:
  - "You don't have access to this project" from the context and
    `GET /projects/{id}` (`ProjectServiceImpl.java:148`);
  - "User has no access to project" from the members leg and `/members`
    (`ProjectMemberServiceImpl.java:145`);
  - "Access denied" from issue-service: the labels leg, `/issues`, `/board` and
    `/labels` (`ProjectRoleChecker.java:72`).

  For a member removed mid-read, the wording the context sends depends on which
  `Mono.zip` leg fails first. The code and the status do not change, and the UI
  keys only on `code` (`errors.ts:88-91`), so the user sees nothing different.
  No story.

**Candidate backend asks, not filed.**

- **A database outage on the context is 500 `INTERNAL`, not 503** (low,
  `grpc-common-lib`). `GrpcExceptionHandler.java:36` maps only `R2dbcException`
  and `TransactionException` to `UNAVAILABLE`. Spring's `DatabaseClient` has
  already wrapped the driver error as a `DataAccessException` (read in the
  spring-r2dbc 7.0.5 bytecode), so on the non-transactional legs (project-service's
  own reads and issue-service's labels) an outage reaches the client as 500
  "Internal error". The exception is a connection-acquisition failure in the
  workflows leg. workflow-service's `getWorkflow` is `@Transactional(readOnly =
  true)`, so that failure raises `CannotCreateTransactionException`, a
  `TransactionException`, and the client gets 503. That is the critic's reading;
  medium confidence, and the bytecode was not read for it.
  - To-be: also map `DataAccessResourceFailureException` and
    `TransientDataAccessException` to `UNAVAILABLE` "Database unavailable", or
    any `DataAccessException` whose root cause is an `R2dbcException`. The
    branch at :36 is the precedent.
  - Layer: shared library; no proto or gateway change. Dependency: none. Epic
    child: none.
  - The board does not change: it shows the same banner for 500 and 503. A
    client that retries on 503 does not retry a 500.
- **`/users/me` will wait on a serial `GetUserProfile` hop** (#193; a plausible
  latency risk, not measured). The enrichment (`UserServiceImpl.java:37-48`)
  has no timeout of its own and is bounded only by `AUTH_GRPC_DEADLINE`, 3000 ms
  by default (`application.yml:42`). A slow auth-service could delay every
  screen's profile by up to 3 s before the degraded 200 arrives.
  - To-be: a `.timeout(...)` well under that deadline on the enrichment `Mono`,
    placed before the existing `onErrorResume` (:43), so that slowness degrades
    to `avatarUnavailable: true` instead of delaying first paint.
  - Layer: gateway service. Dependency: #193, merged as `b88150f` and deployed
    2026-10-19. Epic child: a TAS-223 follow-up, or new under TAS-210.
  - Measure before filing. #193 is deployed now; the 2026-10-19 probe checked
    the fields, not the latency.
- **The orphan-avatar state logs a stack trace on every `/users/me`** (low;
  log volume, not correctness). For a user in the
  [TAS-221](https://jira.ozero.dev/browse/TAS-221) state (an avatar row whose
  object is gone), every read logs:
  - a gateway WARN with the full stack trace (`UserServiceImpl.java:44`);
  - a WARN from auth-service `ProfileGrpcService`;
  - a WARN from `S3ExceptionHandler`.

  The UI refetches `["me"]` on window focus once 20 s have passed, and no metric
  counts degraded answers. This is a comment on TAS-221, not a story, because
  TAS-221 removes the cause. **TAS-221 merged and deployed 2026-10-19** (backend
  PR #198): no new orphan can be made through confirm any more, but rows already
  orphaned on the stand keep logging until their owner uploads a new photo or
  removes the old one. Not probed.
- ~~**The context reads a workflow `NOT_FOUND` as a missing project**~~ —
  **graduated to [TAS-383](https://jira.ozero.dev/browse/TAS-383)** on 2026-10-22
  (with the validator minimums and the sortOrder race from #208). Kept below as
  the reading that led to it. (medium
  confidence; #186 keeps it but did not cause it). workflow-service can answer
  `NOT_FOUND` for an allowed type ("Default Workflow not found", "No active
  statuses …", "No visible transitions …", `WorkflowServiceImpl.java:34-47`).
  When it does, all of `/context` is 404, the status of a missing project, and
  every member of an existing project sees NotFoundScreen.
  - To-be, either of:
    - workflow-service returns an empty `transitions` list instead of
      `switchIfEmpty → NOT_FOUND`;
    - project-service maps a workflow-leg `NOT_FOUND` to `INTERNAL` (500). Not
      to `FAILED_PRECONDITION`, which `RestErrorMapper.java:17` sends as 400.

    Then a 404 on `/context` means only that the project is missing.
  - Separately, a missing `project_settings` row gives `workflows: []` with
    only a log warning.
  - Layer: service. Dependency: none. Epic child: new, or a TAS-261 follow-up.
    No client compensation.
  - Nobody has yet shown a real workflow reaching zero visible transitions.
- **An assignee-side role refusal looks the same as the caller's own** (#194;
  pre-existing). Both are 403 `PERMISSION_DENIED` with "Access denied" or "Not
  allowed role" (`IssueServiceImpl.java:187-192`,
  `IssuePatchServiceImpl.java:96-98`). An ADMIN who assigns someone demoted to
  VIEWER since the member list was read is told "Not allowed role", as if the
  ADMIN lacked the right.
  - To-be: an `onErrorMap` on the assignee check, answering 400
    `INVALID_ARGUMENT` with "Assignee is not a project member" or "Assignee role
    is not allowed". (`FAILED_PRECONDITION` would also reach the client as
    400.) Medium confidence that the backend wants a 400 here.
  - Layer: issue-service only; no proto or mapper change. Dependency: none.
    Epic child: none, new.
  - Until then, the UI prints the server's sentence and must not parse it.
- **Who gets 403 on project reads is written only in code, not in the
  contract** (doc-only; high confidence that the text is absent; #186).
  - As-is: `/context` lists 403 and 404 with no description (`openapi.yml:297-300`
    at `cc03c0d`). `/projects/{projectId}` (:259-270) and `/workflow` list
    only `default`.
  - To-be: "403: не участник проекта, независимо от глобальной роли" on all
    three routes, plus an explicit "404: проект не найден". The precedent is
    `openapi.yml:465`, "Доступ запрещен (требуется роль GLOBAL_ADMIN)".
  - Layer: openapi, doc only.
  - Dependency: none left. It waited on #186 for `/context` and
    `/projects/{id}` and on #190 for `/workflow`; #186 merged as `055d01b` and
    #190 as `f34e504` on 2026-10-19, both deployed, and the three texts are
    unchanged in the snapshot at develop `7d4f7395565c`. The non-member 403
    itself is read in code, not probed (the probing account is a member of all
    12 projects); `/workflow` on an unknown project answers 404 `NOT_FOUND`
    "Project not found" (probed, `a4f42dc3-9166-4a09-a3b0-31d5f105bfa7`).
  - Epic child: a TAS-212 follow-up.

**Contract-text comments on #184, #193, #194 and #195.** These are doc only,
and none needs a story. All four PRs merged on 2026-10-19 with these texts as
read here; each is unchanged in the snapshot at develop `7d4f7395565c`.

- **#184 (TAS-232):** the column filter's description says nothing about the
  uuid rule. A uuid column takes only equals, and a value outside the canonical
  8-4-4-4-12 form (matched case-insensitively) is 400 `INVALID_ARGUMENT`
  "Invalid UUID value for column '<c>': expected UUID in 8-4-4-4-12 format".
  The rule is on the wire as read, in the mock's exact sentences (probed
  2026-10-19: an uppercase id matches, `aa900e4a-a05e-4ab3-b758-fda74f99625e`;
  a malformed one is refused, `9d5d2fea-a176-42d9-b528-865612de2b82`;
  `contains` on the column is refused, `3bff2518-2679-44ee-a105-f69be4b34a63`).
  Low; a comment on TAS-232.
- **#193 (TAS-223):**
  - `openapi.yml:2792` calls the profile "временно недоступен". The TAS-221
    orphan state is not temporary: it lasts until an upload or
    `DELETE /users/me/avatar` replaces the row. Suggested wording: "не удалось
    прочитать".
  - No test pins the wire JSON. A WebTestClient test on `GET /api/v1/users/me`
    that asserts `"avatar": null` and the presence of `avatarUnavailable` would
    lock in what today rests on Jackson 3's default inclusion. The stand
    already shows `ALWAYS` (`API-DIVERGENCE.md` ~2767).
- **#194 (TAS-228):** `assignIssue`'s text (:917) reads as if the non-member
  gets the 403. On that route the caller gets "Access denied" when the assignee
  is not a member, and "Not allowed role" when the assignee is a VIEWER. The
  caller is checked first. Suggested: «Если вызывающий или назначаемый не
  участник проекта — 403 «Access denied»; если роль одного из них не входит в
  список — 403 «Not allowed role». Сначала проверяется вызывающий.»
  Non-blocking.
- **#195 (TAS-200):** the retry route's inline `'400'` drops the `X-Request-Id`
  header declaration that `components.responses.ErrorResponse` carries. Low; a
  comment on #195.

### Left by TAS-173 (unknown enum values and `GET /meta`, 2026-10-19)

- **Candidate ask: a `projectRoles` dictionary in `GET /meta`**
  (`api-contract-guard`). Gateway only, `ProjectRoleDto.values()`. The role
  select in `ProjectMembersModal.tsx` hard-codes three roles. Not filed; worth
  folding into the next `/meta` ask after TAS-264.
- **The gateway answers 500 for a whole list when one row holds an
  unmappable proto issue type or priority** (`api-contract-guard`, read at
  develop `7d4f739`, `IssueMapper.java` `toRestIssueType` /
  `toRestIssuePriority`). So the client's unknown-value defence covers the
  frontend lagging a backend release, not a value the gateway itself does not
  know. Read, not verified. Not filed.
- ~~**The issue panel's read-failure state (§4.10) has no header and no Close
  at 390**~~ Closed by TAS-380 (`art-director` post-build r1, 2026-10-21): the read error keeps the frame's head with Close. (`art-director`, 2026-10-19). On touch the only way out is the 31px
  scrim strip. Older than TAS-173; the panel's render-failure fallback added
  there does carry Close.
- **A failed `GET /meta` surfaces nowhere, its request id included**
  (`api-contract-guard`, TAS-173 verdict F7). By design (DESIGN.md §5.6: the
  fallbacks are the honest state), but a support question "why is Epic not
  offered" has no id to quote. Worth a line in a diagnostics panel if one is
  ever built; not a story.
- **Admin status sentences and the status-change type**
  (`api-contract-guard`, TAS-173 verdict F8). `UserStatusChange` is the last
  closed union read off the wire (admin block, unblock, reset); runtime-safe,
  because the readers print through `userStatusLabel`. Open it when the admin
  write routes are next touched.
- **The same status reads differently on the board and in global search**
  (`art-director`, TAS-173 verdict N4). Under DESIGN.md §6 a status takes its
  workflow name, and a cross-project search hit carries no workflow, so WEB-15
  reads "In Review" on the board and `IN_REVIEW` in the search dropdown; a
  project that renames `TODO` to "Backlog" would show "Backlog" and "To Do".
  Candidate fixes: the hit carries the status name (gateway, search DTO), or
  search resolves it from a cached project context when one is present
  (client, no request). Recorded in DESIGN.md §4.20.
- ~~**The board's one read cannot express "Other statuses"**~~ — **closed by backend #205**
  (`unplacedIssues`), used by TAS-202 on 2026-10-24.
  (`api-contract-guard`, TAS-173 verdict, ask A2). `BoardServiceImpl` answers
  500 for any issue whose status the workflow does not list (develop
  `398285c`). When TAS-213's board replaces client composition it needs an
  explicit trailing bucket (e.g. `unplacedIssues: BoardIssueDto[]`) to keep the
  X-of-Y invariant; added to TAS-213 as a comment.

### Left by TAS-265 (the frontend for merged backend #197–#200, 2026-10-19)

- ~~**The mock's attachment confirm still answers "Object not found in storage"**
  (`frontend-builder`).~~ It matches: `AttachmentServiceImpl.checkObjectExistsInStorage`
  raises `NOT_FOUND "Object not found in storage"` at develop `398285c`
  (`api-contract-guard`, `release-reviewer`, TAS-265 verdicts).
- **The lock refusal's `details.lockedUntil` has never been seen on the wire.**
  The client reads it first and keeps the sentence parse as a fallback
  (`API-DIVERGENCE.md`, the lock-deadline entry). Probing needs a throwaway
  account, because the probe locks the account it uses; until then the fallback
  stays.
- **The mock's audit actions are not the server's** (`frontend-builder`). The
  seed uses `BLOCK_USER`, `UNBLOCK_USER`, `CREATE_INVITATION`,
  `REVOKE_SESSIONS`; admin-service writes `USER_BLOCKED`, `USER_UNBLOCKED`,
  `RESET_CREDENTIAL_LOCKOUT` and `RETRY_OUTBOX_EVENT` (its `AuditAction` plus the
  outbox retry), and the contract's own example says `USER_BLOCKED`; the stand
  shows exactly those (`04613bb7-a862-4115-b0b7-0d8118f3bf9f`). Fixing it moves the
  audit seed, its unit tests and the e2e filters together.
- **A composite-key table links by its first key column** (`frontend-builder`,
  read, not probed). `project.project_members` has a composite primary key; the
  gateway's `AdminDataMapper` names the first flagged column (`project_id`) as the
  table's key, so the console would link member rows by project, and a by-id read
  would match the project rather than the member. A backend question first.
- ~~**`admin_audit_log` through the Data section is not masked by the audit
  route's rules** — a backend question.~~ Answered by `api-contract-guard` from
  the write path and filed as [TAS-296](https://jira.ozero.dev/browse/TAS-296)
  (High): an outbox retry writes the event snapshot with its payload, so a
  retried `USER_INVITED` puts `rawInviteToken` and the email into the log, and
  Data returns them in clear. Not on the stand yet (no such row, probe
  `940a576d-2d14-483d-9377-7e1b71fbf5ad`). TAS-296 also carries the two shapes
  of `actor_roles` (a string for user operations, an array for outbox retry).
- **`topbar-popovers` › "a full page of results is never clipped" is flaky**
  (`frontend-builder`, measured 3 of 12 on main's order, 1 of 12 after TAS-265):
  the last option overshoots by `1.5e-5` px against an exact `<= 0`. Older than
  TAS-265. **Fixed in TAS-265:** both float comparisons in that test take a
  layout-unit (1/64 px) tolerance; 40 of 40 with `--repeat-each=40`.
- **"1 issues" on a project card** (`art-director`, TAS-265 verdict AD-3, older
  than TAS-265): the count is not pluralised (`ProjectsScreen.tsx`). One-line
  copy fix; take it with the next projects-screen story.
- **The mock's comment, link and attachment lists carry no `id` tiebreak**
  (`api-contract-guard`, TAS-265 F3). The contract now declares one for each;
  the mock's ids are random, so a tiebreak would sort equal timestamps
  randomly, and insertion order stands in. Harmless while seeds never share a
  timestamp.

### Left by TAS-236, TAS-259, TAS-192 (VIEWER controls, comment delete, error contrast, 2026-10-19)

- ~~**The issue panel's Delete still deletes the issue on one click**~~ Closed by TAS-299: the §4.22 strip (owner: «полоса везде»).
  (`frontend-builder`). The same hazard TAS-259 fixed for comments, worse in
  scope; a candidate story: the §4.22 strip on the panel's Delete.
- ~~**`.filter-error` is still `--danger` text, 3.68:1 light**~~ Closed by TAS-299: `--fg-2` 11.5/400 (7.26 / 6.75). (4.99 dark): the
  filter bar's "Labels could not be loaded". Not a `.form-error` site, so
  TAS-192 left it; other `--danger`-as-text selectors (`.user-status.is-blocked`,
  `.admin-key.is-failed`) are not audited either. A design call for art-director.
- **Comment writes are not optimistic**: after confirming a delete the row stays
  until the thread is re-read.
- **A VIEWER sees a disabled New while the role is read** (`art-director` N1):
  the role answers with the context, so on the gateway New can stand disabled
  over the skeleton and disappear when the role lands. Recorded in DESIGN.md §5.7;
  confirm the read order on the stand before changing anything.
- **Pressing Delete (or Edit) on another comment discards an open edit**
  (`release-reviewer` F3): the row remounts and the draft is gone, the same rule
  the work log copies. Small loss of typed text with no warning; covers both.
- **`AdminScreen.test.tsx` › "lands on the last page when the address names one
  past the end" flaked once** (expected 2, got 999) in a full `npm run check`
  during TAS-236/259/192, with nothing under `src/screens/admin` or `src/api`
  changed; 3 of 3 alone. Watch for a repeat before chasing it.

### Left by TAS-297 and TAS-208 (people search, invitations, the invitation link, 2026-10-19)

Candidate backend asks recorded as "not filed" in `API-DIVERGENCE.md` (the #204
entry), kept here so they are not lost (`api-contract-guard` F6):
- **Password refusals with a field pointer and a policy readable without a
  session** — `details {field, rule, min, max}` on the accept 400s with blank
  judged by `PasswordValidator`, and the policy behind a PUBLIC route or an
  invitation preview `GET /auth/invitations/{token}` (not `/meta`: it needs a
  session the invitee does not have); removes the prose-keyed `aria-invalid`
  and the hard-coded hint.
- ~~**`Retry-After` readable by the browser** — expose it in CORS, or name
  `details.retryAfterSeconds` in the contract.~~ Closed: the gateway exposes it (`access-control-expose-headers:
  X-Request-Id, ETag, Retry-After`, measured by api-contract-guard on 2026-11-04; default at `application.yml:79`).
- **One check for the `/users` query** — the edge (raw) and auth-service
  (trimmed code points) answer a short query with two different sentences.
- **The directory row's avatar shape** — `AvatarDto` or an unavailable flag
  instead of a flat nullable `avatarUrl`.
- **The invitation token in a fragment** — keeps it out of the static host's
  logs; the gateway refuses a fragment in the accept URL today.
- **A password reset** — the owner's call; tokens and the mail queue exist.
- **A 409 on invite that names the account's status** (`details.status`) — the
  client words it neutrally meanwhile (`api-contract-guard` F2).

Frontend notes:
- ~~**The sign-in tab's submit is `disabled`, not `aria-disabled`, and its
  password field has no show-password toggle**~~ Closed by TAS-299. (`art-director` N4, pre-build
  note) — focus drops to `<body>` while signing in. Outside TAS-208; take with
  the next sign-in change.
- **The mock draws one person in two avatar colours** in the members dialog
  (search row vs member row) (`art-director` N2) — mock seed only.
- ~~**A blank New password reaches the wire, and the mock answers it differently**~~ Closed by TAS-299: the mock answers with the transport's words; `isPasswordRefusal` matches `body.newPassword`.
  (`api-contract-guard` re-verdict N1). The stand's gRPC transport refuses it
  as "body.newPassword must not be blank" (no `aria-invalid`, since the marker
  keys on "Password"); the mock says the service's "Password is required" and
  marks the field. Fix: mock uses the transport's words for blank token and
  password, `isPasswordRefusal` also matches `body.newPassword`, and the
  LoginScreen comment's count ("the policy's four … the token's two") is
  corrected — or the form refuses a blank password before sending.
- ~~**System focus rings on modal footers and the auth card**~~ Closed by TAS-299 (global ring). (`art-director`
  TAS-297 re-verdict R2-N1): Tab onto Cancel / Send invitation / Send new link,
  the Block confirmation, the Sign in / Accept invite tabs and both auth
  submits draws the browser's `outline: auto` (system blue) instead of `2px
  solid var(--accent)`. Same gap as the "no global `.secondary-button:focus-visible`"
  line above; one rule fixes every modal footer: `.modal-actions
  .primary-button:focus-visible, .modal-actions .secondary-button:focus-visible
  { outline: 2px solid var(--accent); outline-offset: 2px; }`, plus the same for
  `.auth-submit` and the auth card's segmented tabs.
- ~~**The modal backdrop is a Tab stop with a system ring around the viewport**~~ Closed by TAS-299: backdrops `tabIndex={-1}`, focus trap in `Modal.tsx`.
  (R2-N2): Shift+Tab from a dialog's Close lands on `button.modal-backdrop`
  ("Close modal", `Modal.tsx`), drawn as a 1px system-blue frame, then focus
  leaves the dialog. `tabIndex={-1}` on it; Close and Esc stay the keyboard
  routes. Next to the missing focus trap in §7.
- ~~**Resend 409 wording and the action left after it**~~ Closed by TAS-299: new sentence, «Send new link» steady `aria-disabled`. (R2-N3, taste): "{name} can
  no longer be invited — the account is no longer waiting for activation." says
  "no longer" twice and answers "invite" in a resend dialog; proposed "{name}'s
  account is no longer waiting for activation, so there is nothing to resend."
  (mirror in §5.8), and "Send new link" can only 409 again after that —
  `aria-disabled` it or leave only Cancel.
- ~~**Pressing the people-search box's own sentence moves focus to the box**~~ Closed by TAS-299: mousedown guard.
  (R2-N4, optional): `onMouseDown` on the box with `preventDefault()` unless the
  target is inside an `<a>` keeps focus in the field.

### Left by TAS-299 (one focus ring, issue delete asks first, 2026-10-20)

- **The mock's `deleteIssue` checks no role** (`frontend-builder`), like every
  issue write in the store (`MockTaskaApi.ts` ~3762-3764), while issue-service
  refuses a non-member ("Access denied") and a VIEWER ("Not allowed role") with 403
  before deleting anything since backend PR #206 (TAS-300). The panel's refusal
  path is unit-tested only, because the board never offers Delete to a reader the
  mock would refuse. If built: `findIssue` first (the server's 404 precedes the
  role check), then the existing `requireWorklogRole(projectId, ["ADMIN","MEMBER"])`.
- **The panel's head Delete ignores presses in flight but is not marked
  `aria-disabled`** (only the strip's two buttons are). Low.
- **The planning hints appear when an ADMIN's role lands after the issue**, so
  the estimate row grows by the hint line once. Low; same family as New while
  the role is read (§5.7).
- **Steady `aria-disabled` at `.58` dims its own focus ring below 3:1**
  (`art-director` TAS-299 N2): "Send new link" after a 409 keeps focus, and
  element `opacity` dims the §7 ring with it. Proposed §4.1 amendment: the steady
  recipe dims fill, border and label with `color-mix(in oklab, <token> 58%,
  var(--surface))` instead of `opacity`, so the ring stays at full `--accent`;
  apply to all four steady `aria-disabled` controls at once.
- **`Esc` closes only some modals** (`frontend-builder`, TAS-299 follow-up):
  `Modal` has no Esc handler, so New project, New issue, Manage labels and Edit
  project ignore it (§7's open item); Members and the admin dialogs bind it
  themselves. A shared Esc in `Modal` needs an opt-out for Members' layered Esc
  (confirmation, then the open list, then the dialog).
- **Resend shows the §7 ring after a pointer Cancel** (`art-director` TAS-299
  follow-up N3, older than it): its Cancel has `autoFocus`
  (`AdminInviteModals.tsx:310`), so the ring is already on when the pointer
  closes the dialog. The other four admin dialogs return focus without it.
- ~~**After New issue → Create, focus lands on the board's New (or the column +)
  behind the slide-over**~~ Closed by TAS-380 (`art-director` post-build r1, 2026-10-21): the new panel focuses its Close. (`release-reviewer` TAS-299 follow-up): `onCreated`
  closes the dialog and opens the panel, and the panel takes no focus on open.
  Before the follow-up it fell to `<body>`, so not worse; the slide-over's first
  focus (§7's open item) closes it. Untested: the e2e closes New issue by Cancel.
- **`Modal` records its opener at first render** (`release-reviewer`, theoretical):
  a dialog swapped for another, or re-keyed, in one commit would record a
  control inside the old one, and on close focus would fall to `<body>`. No
  caller does this today.
- **New project's Automatic swatch is pink before any key is typed**
  (`art-director` TAS-299 follow-up re-verdict, taste): it hashes `""`, a colour
  no project will get, and matches the pink swatch in the same row (§1: colour
  carries meaning). Smallest fix: draw Automatic as its dashed ring with no fill
  while `projectKey.trim()` is empty. The duplicate is not new — "API" gave the
  row's indigo.
- **New project's Key opens empty with no hint of its format**
  (`release-reviewer` TAS-299 follow-up): nothing says 2–6 characters —
  `maxLength={6}` stops the seventh silently, and below two Create is disabled
  without saying why. A design call for `art-director`, not a safety one.

## Left by TAS-380

- Settings → Appearance: a second open tab keeps the old issue-details / board-columns / theme choice until it reloads; a `storage` listener for the three keys would carry it over (art-director pre-build note 1, 2026-10-21). Not a defect of the story — the choice is per browser and applies on the next load.
- The admin rail strip at 390 now scrolls 67px (scrollWidth 457) after TAS-380's `white-space:nowrap`, and "Back to projects" is cut off at the right edge with no sign that the strip scrolls (`art-director` post-build note 2, 2026-10-21). The area is desktop-first and the logo also leads out; a fade or an overflow cue would say there is more.
- Panel e2e specs find the issue dialog by its name, which since TAS-380 is set while the issue is still loading; a spec that asserts absence right after `toBeVisible()` passes against the skeleton. TAS-380 fixed the ones release-reviewer found by waiting for `aria-busy` to clear; a shared `openPanel` helper that always waits would stop the pattern coming back (`release-reviewer` TAS-380 r1, note 3).
- `e2e/notifications.spec.ts:59` (laptop) failed once under full-suite load during TAS-380: `getByText("TAS-107", { exact: true })` hit strict mode because the board card and the loaded panel head both show the key. 24/24 with `--repeat-each=8`; scope the lookup to the panel. Not touched by TAS-380.

### Left by TAS-382 (the Workflows dialog, frontend for backend #208, 2026-10-21)

- **A write refused after the Workflows dialog was closed is never shown.** Close
  and the scrim stay usable while a write is in flight (§4.28, art-director), and
  closing cancels neither the write nor the re-read, so a refusal arriving after
  the dialog is gone has nowhere to land. Same missing toast as §5.6 records
  (TAS-140); nothing to build for it here.
- **The Members dialog carries the latent half of TAS-382's clipped-header bug.**
  `.modal` is `position: relative`, so an absolutely positioned
  `.visually-hidden` inside the scrolling body takes `.modal` as its containing
  block, escapes the body's clip and gives the `overflow: hidden` box scrollable
  overflow that a focus move can scroll. TAS-382 fixed it for Workflows
  (`.workflows-panel` is the containing block); Members' results status line is
  the same pattern, measured at 0 px overflow today because it sits near the top
  (`frontend-builder`, 2026-10-21). Admin dialogs not measured. The general fix
  is `position: relative` on `.modal-body`, checked against every `Modal` user.
- **The client blocks submit on the status-key regex** (`ProjectWorkflowsModal.tsx`
  ~869-874). The contract states the format, but on the server it is
  `workflow.validation.*` configuration; a config change would leave the client
  out of step. Kept on purpose (§4.28 lists the reason); revisit if the server
  ever serves the pattern (release-reviewer, TAS-382).
- **The mock's `makeId` falls back to non-UUID ids without `crypto.randomUUID`**
  (`MockTaskaApi.ts` ~640-645: plain http on a LAN). Its add routes would then
  refuse a workflow just created with "Invalid request parameters".
- **`e2e/unknown-values.spec.ts:62` looks up "Close" without `exact: true`** — a
  latent clash if WEB-15's workflow ever gains a transition named Close.
- **Possibly: Esc with a modal over the open issue panel closes the panel
  first** — `IssuePanelFrame`'s listener registers before the modal's. Not seen
  in a browser; Members has the same shape (release-reviewer, TAS-382).
- **The mock's 409 binding message lists types in request order**, the server in
  database order. Cosmetic.
- **Post-build notes on TAS-382, all approved non-blocking** (owner: after clean
  verdicts the non-blocking goes here, not into another round; #208 merged on
  2026-10-22 without this pass):
  - The code lags §4.28 in four places art-director ruled on 2026-10-21:
    opening a form does not clear the 2 s highlight
    (`ProjectWorkflowsModal.tsx` `openForm` ~259-264 → `setHighlight(null)`);
    the read-only body-scroller's ring is clipped at the modal's two bottom
    corners (`.modal-body.is-scroller { border-radius: 0 0 14px 14px }`,
    `styles.css` ~8152); fewer than two statuses opens Add transition with empty
    selects instead of disabling the trigger with "A transition joins two
    statuses, so add a status first." (~600-607); fields stay editable in flight
    instead of `readOnly` (typing during a write is dropped on success).
  - The key-format reason should say A–Z — the server's pattern is ASCII and
    §4.28 expects Cyrillic names (`ProjectWorkflowsModal.tsx` ~872); plus a unit
    test that the pinned yml's `statusKey` description contains
    `STATUS_KEY_PATTERN.source` (`src/lib/workflows.ts:37`), so a re-pin that
    changes the format fails loudly (api-contract-guard N2).
  - The mock's context returns statuses and transitions in storage order; the
    server sorts both by `sort_order`. Visible only for WEB's EPIC panel order
    (Stop Progress before Send to review). Sort in `getProjectContext` as
    `workflowView("all")` does (`MockTaskaApi.ts` ~3270-3276, guard N1).
  - A write refused with 403 (admin demoted while the dialog is open) or a
    create's 409 binding should also invalidate the project context
    (`ProjectWorkflowsModal.tsx` ~220-223, guard N3).
  - The mock create comment says its context reproduces neither effect; the
    Other-statuses one it does reproduce, since `createIssue` starts in `TODO`
    (`MockTaskaApi.ts` ~3344, release-reviewer re-verdict).
  - No request-budget test pins the dialog's counts (open 1; write 1+2;
    404/409 1+1), in the `IssuePanelRequests` style.
  - The `"TODO"` literal (`ProjectWorkflowsModal.tsx` ~460, ~867;
    `lib/workflows.ts` ~213) is issue-service's `INIT_STATUS`; it goes when
    TAS-381's "require TODO" validator rule lands.
  - The mock lets WEB's EPIC workflow be edited by id through the API
    (`editableWorkflow` searches every override); the server could never bind
    EPIC. Unreachable from the UI.
  - With one workflow, the read-only body is a Tab stop though nothing scrolls —
    accepted (a stop that comes and goes would be worse); the light-theme card
    tint after create is ~490 px of lavender for 2 s — loud, as ruled.
- **Backend asks for later, not filed** (api-contract-guard, TAS-382): `/meta`
  gains `statusCategories` beside the existing pairs (after #208, which brings
  `WorkflowStatusCategoryDto`; TAS-217's line); optionally, the status-key
  format and name length served machine-readably (`/meta workflowLimits`), so
  the client stops mirroring server configuration.
- **Diagram notes from art-director's post-build review** (TAS-382, approved
  non-blocking): describe the nodes through `hidden` spans rather than
  `.visually-hidden` (`WorkflowDiagram.tsx` ~207) — `aria-describedby` still reads
  them and browse mode stops reading every description twice; a complete graph at
  1440 (24 verticals) is honest but busy — fall back past 8 lanes a side if real
  workflows ever get there; every node's `title` repeats its visible name; a hover
  highlight can stay on a node a form's layout shift moved out from under a still
  mouse until the mouse moves.
- **Diagram notes from release-reviewer** (TAS-382, approved non-blocking, on
  `3582d9d`): the shared-card e2e check counts `button:not(.workflow-diagram-node)`
  where `getByRole("button")` toHaveCount(3) would keep the old strength
  (`e2e/workflows.spec.ts` ~126); a ResizeObserver flip is possible in theory when
  a card sits within a scrollbar's width of a fit threshold and the body's height
  is at its limit — art-director ruled `scrollbar-gutter: stable` out because the
  Transitions list keeps the scrollbar up whenever a fallback is reachable; revisit
  only if "ResizeObserver loop" ever shows in the console; no test asserts the
  observer disconnects on unmount; a status named "Close" gives the dialog a second
  Close button (told apart only by `aria-pressed`); a hidden and a visible edge
  sharing a port share one solid arrowhead; jsdom renders every in-dialog diagram
  as the fallback, so only e2e exercises a drawn one; `hovered` can go stale across
  a drawn → fallback → drawn flip.
- **Merge-day notes on #206/#207/#208** (api-contract-guard, 2026-10-22): the
  mock's delete writes history `UPDATED {field:"deleted"}` where the server writes
  `DELETED` (unseen — a deleted issue cannot be read); a 403 on delete to someone
  who was shown Delete means a stale role — invalidating the project context with
  the list would hide Delete (same shape as guard N3 on the workflow writes);
  `NotificationMapper.safeBody` now forces the Russian "Новый комментарий к задаче
  {KEY}" on every comment notification it serves, so any English-texts ask
  (TAS-301's line) must change `safeBody` too; a soft-deleted comment keeps its
  `body` in `issue.issue_comments`, readable by GLOBAL_ADMIN in the Data console
  (`allow: []` serves every table, no sensitive-column entry) — whether that is
  inside TAS-298's promise is the owner's call, the ask is ready (clear `body` on
  soft delete, or `issue_comments.body: HIDE`); the contract declares only 204 and
  the default error for `DELETE /issues/{issueId}` — an ask to declare its 403
  ("Access denied" / "Not allowed role") and 404, contract text only.

### Left by TAS-209 (hybrid removed, the TAS-396/397 tails, 2026-10-24)

- **Admin refusal blocks announce the request id**: `role="alert"` is on the whole box in
  `AdminError.tsx:28`, `AdminUserActionModal.tsx:233`, `AdminOutboxRetryModal.tsx:321` — put it
  on a wrapper around the sentence and the server's words, with the id line outside (§5.6,
  `art-director`, TAS-209 post-build). `AdminError` deliberately keeps the server's words in the
  alert, so this is a restructure.
- **Panel Esc from a non-text control drops an unsent comment or work-log draft** — §4.10 holds
  only the focused field; align with §4.11's dialog-wide hold (`art-director`, TAS-209
  post-build; pre-existing since TAS-380).
- **Nothing guards `src/main.tsx`'s `useTransitions={false}`** (`api-contract-guard`): the
  rail-race regression test sets the flag on its own router. A two-line assertion in the style
  of `src/styles.test.ts` would.
- **Pre-existing, seen in the TAS-209 review** (`release-reviewer`): opening the Labels rename
  editor leaves focus on `<body>`; in New issue a `<label>` wraps the Priority buttons, so «Low»'s
  accessible name is «Priority Medium High URGENT».
- **The kept read-only comment composer and the comment editor still draw the editable recipe**
  (`art-director`, TAS-209 round 2): fill, `--border-strong`, resize, text cursor, accent border
  on focus with no §7 ring — and B2 now makes this box a focus target. Apply §4.3's read-only
  recipe: narrow the focus rule to `:not(:read-only)`, add `background: transparent;
  border-color: var(--border); resize: none; cursor: default` for `:read-only`.
- ~~**The MVP two-account stand run**~~ — **passed 2026-10-24** (TAS-209 Done; request ids in
  API-DIVERGENCE). **The archive smoke passed too**, the same day on `MVPRUN` (TAS-397 Done;
  request ids in API-DIVERGENCE, the #159 entry).

### Left by TAS-202 (projects from /project-stats, board from /board, 2026-10-24)

- ~~**The board's types are a constant, the context's come from the registry**~~ — **closed by TAS-417** (2026-10-26): backend #226 builds the unfiltered board from the registry (read in `BoardServiceImpl.java:100-118`); the stand probe is part of TAS-417's run. — **graduated to [TAS-393](https://jira.ozero.dev/browse/TAS-393)** (2026-10-24)
  (`api-contract-guard`, A4): `BoardServiceImpl.java:48` iterates TASK, BUG, STORY while the
  context reads the project's type registry (TAS-385). Latent until custom types can hold issues
  (TAS-386); then an issue of a type outside the three is on no column and not in «Outside their workflow»
  — it is not on the board at all (the mock shows it: an Epic filter gives "0 of 4", a created
  Epic vanishes once its panel closes, the skeleton predicts EPIC's columns and jumps). Backend ask when TAS-386 lands.
- **A project card counts issues the board does not draw** — **graduated to [TAS-393](https://jira.ozero.dev/browse/TAS-393)** (2026-10-24) (`frontend-builder`, TAS-202):
  `issueCount` counts every type, while the board reads only TASK, BUG and STORY (A4), so in
  the mock the Web App card says "5 issues" and its board "4 of 4" (WEB-15 is an EPIC). The
  stand cannot hold such an issue until TAS-386; same backend ask as A4.
- **The project card's footer has no fixed height** — **graduated to [TAS-397](https://jira.ozero.dev/browse/TAS-397)** (2026-10-24) (`art-director`, TAS-202 post-build N1):
  without faces it is 16.7 tall, with faces 24, so every card grows 142 → 145 when stats
  arrive and a faceless card's title sits ~2px off its neighbours; «— members» keeps a 12px
  indent with no stack. Fix: `.project-card-foot { min-height: 24px }` and
  `.avatar-stack > .member-count:first-child { margin-left: 0 }`, plus the §4.8 line «Подвал
  держит `min-height:24`…».
- **An admin rail click during the catalog load can be undone** — **graduated to [TAS-396](https://jira.ozero.dev/browse/TAS-396)** (2026-10-24) (`frontend-builder`, TAS-202 CI
  diagnosis): `/admin` redirects to `/admin/data`, then into the first table once the catalog
  answers (`<Navigate replace>`); a click that pushed `/admin/users` before React Router commits
  it is replaced by that second redirect. A few ms in production; reproduced deterministically.
  Fix: guard the Data section's redirect, or `useTransitions={false}` on the router. The four
  admin e2e helpers now wait for the settled address.
- **Labels' Add label is natively `disabled` while its write is in flight** — **graduated to [TAS-397](https://jira.ozero.dev/browse/TAS-397)** (2026-10-24) (`art-director`,
  TAS-202 narrow check): `disabled={!trimmed || createLabel.isPending}`, so after a mouse press
  or Enter on the button focus sits on `<body>` for about one round trip. Harmless in Chromium
  (a Tab lands inside the dialog), but §4.1 wants the in-flight case `aria-disabled` without
  dimming and `cursor:progress`: keep `disabled={!trimmed}`, add
  `aria-disabled={createLabel.isPending || undefined}`, refuse in the submit handler.
- **The lost-focus check lives in three places** — **graduated to [TAS-397](https://jira.ozero.dev/browse/TAS-397)** (2026-10-24) (board archive effect, `EditProjectModal`,
  `ProjectLabelsModal`); a shared helper could replace them.
- ~~**Label chip order on a card is not stated**~~ — **closed by TAS-417** (2026-10-26): backend TAS-392 orders card labels by binding time, then `labelId`, and the mock follows (the details read stays by name — TAS-431). **TAS-438 (2026-10-27):** backend TAS-431 orders card labels by name, then id, like the details read; the mock follows. — **graduated to [TAS-392](https://jira.ozero.dev/browse/TAS-392)** (2026-10-24): `findLabelIdsByIssueIds`
  (`IssueRepositoryImpl.java:338`) has no ORDER BY.

### Left by TAS-149 (archive and the read-only archived board, frontend for backend #155/#159, 2026-10-23)

- ~~**The last-admin refusal carries no reason**~~ — **closed by TAS-417** (2026-10-26): backend TAS-394 sends `details.reason = LAST_ADMIN`; the members dialog keys on it. — **graduated to [TAS-394](https://jira.ozero.dev/browse/TAS-394)** (2026-10-24) (`api-contract-guard`): 400
  `FAILED_PRECONDITION` "Can't modify last admin: …" without `details`, so the Members
  dialog tells it apart only as "FAILED_PRECONDITION and not `PROJECT_ARCHIVED`" — a set that
  can grow. Backend ask: `details.reason: "LAST_ADMIN"` (ProjectMemberValidatorImpl:107,
  precedent `ProjectArchived.error()`), and `RestErrorResponse.details` documenting its
  `reason` values. Not filed.
- **Several write surfaces show a refusal without its request id** — **graduated to [TAS-397](https://jira.ozero.dev/browse/TAS-397)** (2026-10-24) — comments, labels,
  links, attachment toasts, the create-issue form (`api-contract-guard`); predates TAS-149,
  but archived and rollout 503 refusals now land there too.
- **Typing at the end of an issue's summary scrolls `.issue-panel-body` by 44–81px**
  (`art-director`, TAS-149 pass; measured 44px on main too, so not from TAS-149).
- **A half-typed panel date (`badInput`) survives the archive** — **graduated to [TAS-397](https://jira.ozero.dev/browse/TAS-397)** (2026-10-24) (`frontend-builder`,
  TAS-149 round 2): the planning reset puts story points and estimates back to the stored
  values, but a date box holding partial segments keeps them visible, read-only, until the
  panel closes — clearing it needs the DOM value written directly, as `commitDate` does.
- **Read-only dialogs can only be left by Cancel or ✕** — **graduated to [TAS-397](https://jira.ozero.dev/browse/TAS-397)** (2026-10-24) (`art-director`, TAS-149 round 3):
  `Modal` has no Esc handler at all — the TAS-142 gap DESIGN.md already lists; the archived
  read-only state of Edit project, New issue and Labels makes it more visible.
- **Nothing has been archived on the stand.** — **graduated to [TAS-397](https://jira.ozero.dev/browse/TAS-397)** (2026-10-24) The DELETE answer and the refusal shape are
  read from the Java; the first smoke (archive a throwaway project, one write → 400 with
  `details.reason` and a request id) needs the owner's word.

### Left by TAS-389 (the user's login removed, frontend for backend #219, 2026-10-23)

- **"Only this actor" beside the audit detail's actor id** — **graduated to [TAS-396](https://jira.ozero.dev/browse/TAS-396)** (2026-10-24) (`art-director`, pre-build N1).
  One person shows as `mark` in historical rows and `Mark Lee` in new ones; a link applying
  `?actorUserId=` through the existing "Actor id is" filter is the real identification task.
- **At 375 the Users person column scrolls fully out of view when a row's action has focus** — **graduated to [TAS-396](https://jira.ozero.dev/browse/TAS-396)** (2026-10-24)
  (`art-director`, post-build N3): the container scrolls 127 against a 120-wide person
  column, so only the row tint marks the row (the dialog still names the account). Candidate:
  the Data table's frozen-column recipe (`.admin-cell-frozen`) for the person cell at narrow
  widths — a §5.8 change that needs its own ruling.
- **No e2e covers the audit actor column or the email line under the profile name** — **graduated to [TAS-396](https://jira.ozero.dev/browse/TAS-396)** (2026-10-24)
  (`release-reviewer`): row height 30, the 180 cap and the 390 wrap rest on screenshots.
- ~~**Emails in the Data view are masked inconsistently**~~ — **closed by TAS-417** (2026-10-26): backend TAS-395 shows emails in full in every Data table. — **graduated to [TAS-395](https://jira.ozero.dev/browse/TAS-395)** (2026-10-24) (`api-contract-guard`):
  `auth.users.email` and `admin_audit_log.actor_email` are plain, while
  `notification_preferences.email`, `invitation_email_deliveries.email` and
  `email_delivery_attempts.to_email` are `MASK_PARTIAL` (admin-service
  `sensitive-columns`). One policy for all — the owner's call; not filed.

### Left by TAS-387 (notification channels, frontend for backend #215, 2026-10-23)

The code came from the backend developer's Codex run (PR #101); this repository's three
roles reviewed it from scratch on 2026-10-23 and `frontend-builder` made the fixes.
TAS-387 moved to `Done` on 2026-10-26 after the owner's smoke on the stand.

- ~~**A compensation outlived its cause**~~ — **closed by TAS-417** (2026-10-26): the guard and the refetch fallback are gone; the link answer's `preferences` go straight into the cache. (orchestrator, 2026-10-26).
  `SettingsNotificationsSection.tsx` shows the `telegramError` sentence only while
  `telegramAvailable`, because before backend #218 a disabled integration reported every
  binding as `BOT_CHANGED`. #218 (develop `3a2644f7`) reports `BOT_CHANGED` only with the
  integration on. The guard was never recorded in `API-DIVERGENCE.md`. Remove it, and drop the
  refetch fallback for a link answer without `preferences`, which #222 (TAS-391) made required.
- **Connect Telegram costs two requests where #218 made it one** — **graduated to [TAS-391](https://jira.ozero.dev/browse/TAS-391)** (2026-10-24) (`api-contract-guard`,
  TAS-389 pass, 2026-10-23). Backend #218 (develop `3a2644f7`) returns an optional
  `preferences` snapshot on `POST /users/me/telegram/link`; `TelegramLink`
  (`src/domain/types.ts`) has no such field and `RestTaskaApi` drops it, so the section
  refetches preferences after every link. Map it through `toNotificationPreferences`,
  `setQueryData` when present, invalidate only when absent (the contract calls it optional
  during rolling upgrades, so that is not a compensation); the mock returns it too.
  `telegramStatus` `UNKNOWN` and the open `telegramError` set from the same PR are already
  handled (`toTelegramStatus` → `null`, generic "unavailable" text).
- **"Open Telegram bot" could be the primary action in PENDING** — it is the one step the
  user must take (art-director). §5.9 keeps it secondary for now.
- **`.settings-telegram-disconnect` duplicates `.settings-photo-remove`** with different
  values (32 / radius 9 against 29 / radius 8); one ghost-destructive class (art-director).
- **The switch has no hover look of its own**; decide in §4.29 (art-director).
- **The loading skeleton is two bars** while the loaded section is ~130px taller; nothing
  sits below it, so nothing shifts (art-director).
- **Copy:** lead "Notifications in Taska are always kept" → "Your Taska inbox always gets
  every notification."; "Your email choice is unchanged" → "Telegram connected." /
  "Telegram disconnected." (art-director).
- **Sticky hover after a tap on touch** on secondary and ghost buttons — product-wide.
- **The mock never reaches a confirmed binding by clicking**: `/start` and `/stop` exist
  only as fixture methods, and the e2e spec replaces all five methods with its own fixture,
  which has drifted from `MockNotificationPreferences` (no linkId check, no 409 on enabling
  an unbound channel); the store's `receiveStart`/`stop` are used only by unit tests
  (release-reviewer, api-contract-guard).
- **One mock error shape:** export and reuse `MockApiError` instead of
  `Object.assign(new Error(), { code })` in `MockNotificationPreferences.ts`; renders the
  same today (api-contract-guard).
- **No test asserts exactly one `/auth/refresh` for N concurrent same-account 401s**; the
  existing test counts expiries (release-reviewer).
- **Dimmed focus ring on a steadily unavailable control.** `opacity: .58` on a switch with
  `data-unavailable` dims its focus ring too (≈2.6:1 light, 2.2:1 dark); §4.1's "Send new link"
  does the same. WCAG 1.4.11 exempts inactive controls; if it is ever fixed, it is a §7 rule
  for all such controls, e.g. opacity on track and thumb instead of the button (art-director).
- **An empty 200/204 on a preferences route would surface a raw TypeError.**
  `toNotificationPreferences` reads `wire.telegramStatus` unguarded, so a body-less answer
  shows "Cannot read properties of undefined…" through `apiErrorFacts`. Only if the server
  breaks the contract; before TAS-387's fix the same case silently drew "not connected"
  (release-reviewer).
- **Three e2e flakes on retry in CI run 39953655781, none in this diff:**
  `admin-users.spec.ts:90` [desktop] (the "Users" heading not visible within 5 s after sign-in),
  `admin-users.spec.ts:57` [mobile], `admin-console.spec.ts:555` [laptop] — the CPU-contention
  class recorded above under "The e2e suite flakes under CPU contention" (release-reviewer).
- ~~**Stale after the 2026-10-23 snapshot refresh, no false behaviour**~~ — **closed by TAS-417** (2026-10-26): the snapshot is at `be5085e5`, `issueTypes` is read, and the board order follows the contract. (api-contract-guard):
  `API-DIVERGENCE.md` still gives `ProjectContextResponseDto` as project, members, labels,
  workflows — the snapshot now requires `issueTypes`, and since #212 `workflows` comes from the
  registry filtered to the three known types; `JIRA-WORKFLOW.md` still has TAS-211 in progress
  (#209 merged) and TAS-385 waiting for its backend PR (#212 merged). The board's type order
  ignores the registry's `sortOrder` and default — TAS-385's frontend story.
- **Backend asks raised on TAS-387** (api-contract-guard, verified at `34589adf`): `GET
  /users/me` waits on `GetPreferences` (`UserServiceImpl`, deadline 3 s) — the identity read
  behind every first paint; an unknown `telegram_status` is a 500 (throwing `fromValue`);
  the refusals and the `telegramError` set are not in `openapi.yml`; the preferences `GET`
  writes the row on every read while the UI polls it every 3 s; the link answer carries no
  preferences, so Connect costs two requests; with the integration off and the bot username
  empty, every bound user is reported `BOT_CHANGED` (one-line `isEnabled()` guard).

### Left by TAS-412 (Settings → Access tokens and the channel mark, ahead of the gateway, 2026-10-24)

- ~~**`toAccessToken` draws a non-string `lastUsedAt` as "Never used"**~~ — **closed by TAS-417** (2026-10-26): the contract makes `lastUsedAt` nullable and the mapper follows it., a claim the server did
  not make. Revisit when TAS-402 puts the token on the contract (release-reviewer).
- **The Claude Code snippet puts the token on the command line**, so it lands in shell
  history. An env-var form (`Bearer $TASKA_TOKEN`) only moves the secret into the `export`
  line; decide with TAS-409's README rather than here (release-reviewer).
- **On the stand the undeployed token list re-reads on every window focus** — one harmless
  static-resource 404 per focus, as the other undeployed reads do (release-reviewer).
- ~~**TAS-414 is not started:**~~ — **answered** (2026-10-28): ADR TAS-400 puts consent on oauth-server's own origin; the sign-in and consent pages were built as static files and attached to [TAS-445](https://jira.ozero.dev/browse/TAS-445) (DESIGN.md §4.32); TAS-446 is Done; Settings → Connected apps is implemented under TAS-414, with authenticated stand verification still outstanding. It waited for ADR TAS-400 to say who serves the OAuth consent
  screen. GitHub Pages cannot send `frame-ancestors` / `X-Frame-Options`, so "consent cannot
  be framed" is unmeetable from this repository as hosted (comment on TAS-414, 2026-10-24).
- ~~**`isAccessTokenGone` reads every revoke 404 but the static-resource one as "already
  gone".**~~ — **closed by TAS-417** (2026-10-26): revoke is always 204 on the server; `isAccessTokenGone` and the «already gone» branch are removed. Re-check it against TAS-402's real refusal codes when the routes deploy
  (release-reviewer, round 2).
- **At 390 the Claude Code snippet breaks inside `--header`** ("--" / "header"): `pre-wrap` breaks
  after a hyphen. Copy is exact, so only the reading suffers (art-director).
- **The Revoke label sits 6.6px below the token name's centre**: a 32 box top-aligned to an 18.8
  line (art-director).
- **Contract tails from api-contract-guard (TAS-412):** `isInsufficientScope` reads only `code` —
  read `details.reason` if TAS-402 takes the `PERMISSION_DENIED` proposal; `actionViaText` draws
  nothing for an unknown channel (a UI change, while unknown scopes print as they came) — decide when
  TAS-411 is mapped; `toAccessToken` turns a missing `id` into `""` (a revoke would hit the bare
  collection path, rows would share a key); the mock allows duplicate names and has no cap — follow
  TAS-400/401; the "already gone" status drops the 404's request id; `ScreenRequests.test.tsx` does
  not pin Settings → Access tokens' request count; ~~the vendored `openapi.yml` is at `562d84de`, develop
  at `92a00dbc` — refresh~~ — refreshed to `6ba4ed6` by TAS-416.
  **TAS-417 (2026-10-26):** `insufficient_scope`, the missing id, duplicate names, the cap and the «already gone» request id are done; `actionViaText` (TAS-411) and the unpinned request count stay.
  **TAS-425 (2026-10-27):** `actionViaText` closed — `channel` is mapped, and an unknown channel draws nothing by DESIGN.md §4.15 (art-director's ruling on TAS-425); only the unpinned request count stays.
- **Three notes from release-reviewer's last pass on `2cad7f2`** (non-blocking, left for speed):
  the `if (revoking) return;` guard that keeps the unseen line through a refused revoke has no test
  that can fail (`mockRejectedValueOnce` rejects before the optimistic removal renders — use a
  deferred revoke); a manual Ctrl/⌘+C after a refused clipboard does not release the Esc hold (mark
  the value taken on a `copy` event from the field or the snippet `<pre>`); `SectionArea`'s
  `scrollIntoView({block:"nearest"})` could scroll the page vertically when the current link is out
  of view on a short window — scroll only the strip via `scrollLeft` if §5.8 allows. Also:
  `e2e/access-tokens.spec.ts` focuses the field before its final Esc.
- **The «Access tokens are not on this gateway yet» branch can go** (TAS-412 stand check, 2026-10-27): the token routes are
  deployed and the three PAT probes pass, so `SettingsTokensSection`'s static-resource-404 branch and its test describe a
  gateway that no longer exists. A small `frontend-builder` change with the next Settings pass.
- **«via MCP» has not been seen on the stand**: the Pages build has no `VITE_TASKA_MCP_URL` (the repo variables hold only
  the base path, the API URL and the mode), so «Connect an AI agent» says the server is unavailable and no MCP write was
  made. Set the variable once the MCP server is on the stand, then write one comment through it.

### Left by TAS-416 (edit and delete in the Workflows dialog, frontend for backend #225, 2026-10-26)

- **No route changes the issue types of an existing workflow.** `PatchWorkflowRequestDto` takes only
  `name` (and `version`); moving a type onto or off an own workflow is delete-and-create today, which
  loses the statuses and transitions. Not a story yet: nobody has asked for it, and TAS-386 (issue type
  as an open key) changes what a binding is. File it under TAS-384's successor when the owner asks.
- **Editing from the diagram** (drag-to-connect, §4.28 "Редактирование потом") stays out: the rows and
  forms carry every operation. A story when the owner asks for the graph editor.
- **An issue panel open during a migration keeps the old status** until it refetches: a status or
  workflow delete with a move invalidates only the context, the board and the list
  (frontend-builder, TAS-416).
- **«… is not a status of {workflow}, so its issues cannot be moved from here» names no way out**:
  issues of the workflow's types that already sit outside it block every status delete
  (issue-service counts keys not in the remaining statuses). The way out exists — Add status with
  the named key takes those issues out of the count, and the delete then goes through
  (api-contract-guard r2) — but the strip does not point to it; art-director's call whether it
  should. Asked on TAS-427 whether the counting is intended (art-director N3, api-contract-guard A7).
  **TAS-417 (2026-10-26):** closed for status delete (backend TAS-427 migrates only the deleted status); it stays for workflow delete — [TAS-429](https://jira.ozero.dev/browse/TAS-429). The «asked on TAS-427» clause is answered.
  **Closed by TAS-438 (2026-10-27):** workflow delete migrates only the workflow's own statuses plus the mapped keys (`WorkflowMutationService.deleteWorkflow`, `findForWorkflowMigrationBySourceStatuses` at `cbd3f0af`, confirmed by api-contract-guard), so the branch could never show and is removed.
- **The mock cannot produce a true «shares no status»** (an own copy always shares `TODO`), so that
  variant was reviewed by its copy only (art-director N3).
- **Optional backend ask, not filed:** create and delete-workflow could answer the whole
  `ProjectWorkflowsResponseDto`, saving the list re-read after them (api-contract-guard A5).
- **Pre-existing since TAS-382:** the Category options come from the list's open set while the
  request enum is closed, so a gateway `UNKNOWN` category could be offered and refused 400
  (api-contract-guard).
- **At develop `3e5fbf0`** the workflow-delete fallback is always TASK's default and «Issue types
  have different default workflows» is gone; the mock comment above `deleteProjectWorkflow` still
  names it — adjust in the TAS-385/386 snapshot refresh (api-contract-guard).
- **A strip that grows into a move or mapping step is not revealed again:** `useRevealOnOpen` runs
  once when the strip mounts; near the bottom edge only focusing the select scrolls, so the answer
  below it could sit off-screen. Not reproduced (131px to spare in art-director's run); re-run the
  reveal when the step first appears (art-director, TAS-416 r2).


### Left by TAS-417 (issue-type registry and the rest of develop `be5085e5`, 2026-10-26)

Reviews on `1c75409`: api-contract-guard, art-director and release-reviewer APPROVE WITH NOTES (docs/ai/reviews/tas417-verdicts-r1.md, local). Backend asks from this pass: [TAS-428](https://jira.ozero.dev/browse/TAS-428) (status on create), [TAS-429](https://jira.ozero.dev/browse/TAS-429) (stale reorder as conflict, `issueCount` in the yml, workflow delete of its own statuses), [TAS-430](https://jira.ozero.dev/browse/TAS-430) (continue a board column), [TAS-431](https://jira.ozero.dev/browse/TAS-431) (time spent, transition on one read, people in ASSIGNED, one label order, worklog snapshot, unfiltered total).

- **The PAT lead promise is unmeasured** (api-contract-guard, high): Settings → Access tokens says a token «cannot open the admin console» (`SettingsTokensSection.tsx` ~110) and keeps the not-deployed branch (~214, `accessTokensQuery.ts`) though the routes are measured as deployed. Run the three probes from API-DIVERGENCE «TAS-412» with the owner, then remove the branch (and the clause if a probe fails).
- **Tests that pass without the behaviour** (release-reviewer, break-and-restore): the rollback of a failed move across every board cache entry (`BoardScreen.tsx` ~664), the version stamped on a card after a successful move (~676), the panel guard that drops a transition clicked before a conflict (~2576). One test each.
- **A drag of the open panel's issue during a panel edit sends the old version** (release-reviewer): board moves queue per project, panel writes per issue; the result is a 409 «changed elsewhere» about the reader's own edit. No data loss (If-Match).
- **`placeCreated` races an in-flight list read** (release-reviewer, `SettingsTokensSection.tsx` ~556): `cancelQueries` before `setQueryData`.
- **e2e flake risks** (release-reviewer): `members.spec.ts` «last-admin refusal of a stale list» depends on the 20 s members cache (`src/lib/queryClient.ts:8`); `column-create.spec.ts:29` measures heads without `document.fonts.ready`.
- **Reason checks without the code** (api-contract-guard): `STATUS_NOT_IN_TARGET_WORKFLOW` (`BoardScreen.tsx` ~2510), `LAST_ISSUE_TYPE` / `ISSUE_TYPE_IN_USE` (`ProjectIssueTypesModal.tsx` ~298, `src/lib/issueTypes.ts` ~85, ~95) — use `hasRefusalReason(error, "FAILED_PRECONDITION", …)`.
- **A type delete answered 404 reads as «already deleted»** even when the 404 is «Project not found» (`ProjectIssueTypesModal.tsx` ~247).
- **The mock lets anyone transition an issue** (api-contract-guard, medium, pre-existing): `transitionIssue` has no membership or role check (`MockTaskaApi.ts` ~4808).
- **Small:** `toNullableUserSummary` yields `id: ""` when both ids are missing; a board filtered by a type whose workflow is not found gets the server's 404 as a board read failure (untested); the move mutation awaits the board re-read, so a second drag waits for it (latency only); Settings → Access tokens is not pinned in `ScreenRequests.test.tsx`.
- **Design review notes** (art-director, APPROVE WITH NOTES on `1c75409`): at 375 on OPS the Members trigger wraps alone onto the second filter row, away from its people chips — group the chips and the trigger in one `flex:none` group like `.filter-type-group` (§4.13); below 820 the Issue types icon buttons are 28 and the swatches 20 (`::after` 28) — add `::before{inset:-8px 0}` to `[role=group][aria-label=Icon] button` in the next touch pass; the TAS-107 mock seed pushes the Jun 15 `WORKLOG_ADDED` after Jun 16/17 (`MockTaskaApi.ts` ~2681); MOB's INCIDENT statuses sort Triage before To Do, so the unfiltered mock board opens on an INCIDENT-only column (seed choice); not seen in the browser yet — the VIEWER static Type row, the Issue types empty / single-type / read-failure / skeleton states, the «+» form with every type disabled, the LAST_ADMIN refusal (code matches §5.5 and §4.30).
- **Can wait (art-director):** drag to reorder types; per-type usage counts and pre-disabling Delete; a warning before a type change takes an issue out of its workflow; roving tabindex in the types list; a hint when two types share colour and icon; activity wording for a type change; the project settings page at the next settings surface (§4.28); a search-backed link picker; align «Load older comments» with the §4.9 foot; «New» with a type whose workflow lacks `TODO` lands in «Outside their workflow» with no moves; Done shows its oldest issues under the cap (TAS-430's option).

### Left by TAS-434 (the 14 px type chip: shape or icon, 2026-10-27)

Reviews on `9eb3c42`: art-director and release-reviewer APPROVE WITH NOTES; backend PR #256 (TAS-432) reviewed by api-contract-guard, APPROVE WITH NOTES, fixes in `1c747de7`.

- **Merge order:** the frontend needs backend #256 deployed — against today's gateway every «Add type» is 400 (`shape` is an unknown key, `icon` required); after the deploy, main draws built-ins as empty coloured tiles until TAS-434 lands. Probe on the stand: one create with no icon, one `PATCH {icon:null}`.
- **Stale comments** (release-reviewer, art-director): `GlobalSearch.tsx` ~348 names only colour and icon; «tile» in `BoardScreen.tsx` ~2385, ~3267, ~7247; `styles.css` ~10015 says «264 in 269» (it is 279).
- **`e2e/issue-types.spec.ts` ~295** compares `left: 8` and `width: 14` exactly while the rest uses `toBeCloseTo`.
- **An icon this build does not know cannot be removed** in the edit form (it reads as `null`, «No icon» shows pressed). Matters only if the backend adds icons.
- **The 2 s new-row highlight** has no horizontal padding, so the diamond's left tip touches its edge (art-director: taste; `padding-inline:6px; margin-inline:-6px` in a separate story).
- **Focus ring on an `aria-disabled` .58 control fades with it** — weak in dark mode (Shape buttons, the edge Move buttons); a §4.1/§7 question: apply `.58` to the content, not the button.
- **Backend follow-ups (TAS-432):** the contract phase — stop writing `legacy_icon` and reserve proto field 4 once no pre-TAS-432 reader is left; the gateway maps an unknown shape/colour/icon with `fromValue` and 500s the whole registry read (a server-side TAS-173 fallback to square would be cheaper); `SearchIssuesIT` is not in CI's explicit IT step.
- **Two types with the same colour and shape and no icon** are told apart only by name (replaces «a hint when two types share colour and icon»).

### Left by TAS-438 (the four compensations removed after backend `cbd3f0af`, 2026-10-27)

Reviews on `32daa9c`: api-contract-guard, art-director and release-reviewer REQUEST CHANGES; blockers fixed in `830f006` (kept cards re-read through the column page, the mock's `BAD_REQUEST` cursor, the «Show more» ring and refusal in view); round 2 on `830f006`: all three APPROVE WITH NOTES (docs/ai/reviews/tas438-*.md, local).

- **Develop moved past this pass:** TAS-433 (backend #258, `f82a8163`) adds create refusals (`ISSUE_TYPE_DELETION_PENDING`, `ISSUE_TYPE_CHANGED`, `UNAVAILABLE`), a read-only `generation` on issue types and `moveIssuesTo` on type delete; the create form shows the new refusals generically. The next pass, on the owner's word.
- **Nothing probed on the stage:** the column page, `statusKey` on create, `timeSpentMinutes`, `participants` and the 409 were read from backend code at `cbd3f0af`.
- **A «Show more» page that lands while a re-read's tail reads are out is lost** — the re-read's result overwrites it, the column shows the earlier depth and the foot; the next press reads that page again (frontend-builder, fix round) Fix: hold «Show more» in flight while the board query is fetching, as `awaitingFilter` does (api-contract-guard r2).
- **Tail depth is inferred from counts** (cache's drawn cards minus fresh's first page): an optimistic move into a capped, unexpanded column that sorts inside its first page leaves 201 drawn and costs one tail read of 1 on the next re-read. Fix: record the expansion in `withColumnPage` and take the depth from it (api-contract-guard r2).
- **The mock's column page checks only an unparsable type filter for the early empty page**; the gateway's `EnumFilterUtils.hasUnknownFilter` also covers priority, which the UI never sends on this route.
- **The focus hand-off to «Show more» also fires after the reader's own drag** into a capped column when the card sorts past the drawn end and unmounts: focus jumps to the source column's «Show more» and scrolls it (release-reviewer r2, reasoned, not reproduced — the mock has one capped column). Fix: skip the moving issue, keyboard focus only, or `preventScroll`.
- **`e2e/board-capped.spec.ts` ~140 waits a fixed 600 ms** for the re-read before the second drag — wait for OPS-1202's priority label to change instead (release-reviewer r2).
- **Tail reads are not aborted by `cancelQueries`** (no signal passed, like `getBoard`) — extra requests only.
- **A failed board move restores its onMutate snapshot**, dropping a «Show more» page that landed while the move was out; the foot comes back (release-reviewer, low).
- **An issue created by «+» on a capped column** sorts last (`createdAt` asc), past the drawn page, and shows only after «Show more» (api-contract-guard residual; art-director's call whether §4.9 says so).
- **«Create issue» is `disabled` while pending** and drops focus to `<body>`, staying there after a refusal — since before TAS-438, but every column's «+» can now meet `STATUS_NOT_IN_WORKFLOW` (art-director N2; §4.1's recipe is `aria-disabled` + `cursor:progress`).
- **The «+» is 22×22 with no touch extension below 820**, now on every column (art-director N3; the §7 gap, for the touch pass).
- **VIEWER and archived «Show more»** not seen in a browser — no seeded VIEWER opens a capped project; a unit assertion would close it (art-director N4).
- **Optional backend ask, not filed (api-contract-guard r2):** the board read to a requested depth per column (say `columnPageSize=DONE:405`, capped by the server), so one read restores an expanded board instead of a board read plus a column page per expanded column — a follow-up to TAS-430.
- **Optional backend ask (api-contract-guard A1):** the gateway's own input checks answer `BAD_REQUEST` (half a cursor, a blank `statusKey`, a malformed type key) while bean validation answers `INVALID_ARGUMENT`; one code for every client input error. Not filed.
- **The mock's CREATED history payload** does not carry the created status (the backend's does); no UI reads it.
- ~~**`channel` on history and comments** (UI / API_TOKEN / MCP) is in the contract now; the REST client still sets `via: null` — the TAS-412 entry.~~ — **closed by [TAS-425](https://jira.ozero.dev/browse/TAS-425)** (2026-10-27): mapped in `getIssue` and `toComment`, no token name.

### Left by TAS-437 (Workflows and Issue types after backend TAS-436/TAS-433, develop `78019ece`, 2026-10-27)

Pre-build ruling: art-director, applied to DESIGN.md §4.28, §4.30, §5.5 first.
Review round 1 (e969dbd): api-contract-guard, art-director and release-reviewer — APPROVE WITH NOTES, no blockers; the notes below were left for a later pass on the owner's speed rule.

- ~~**`POST /issue-types` on an empty registry always answers 400 «Project has no default issue type»**~~ — **closed by backend TAS-440 and TAS-464** (2026-11-02): with `workflowId` the create succeeds; without one it is 400 `FAILED_PRECONDITION` `ISSUE_TYPE_WORKFLOW_REQUIRED`, and New type on an empty registry offers no «Same as …» and always sends a workflow (the shared default chosen). Was: even with `workflowId` (`IssueTypeCreationTransactions` at `78019ece`), so §4.30's empty state «Add type» always fails. A backend bug; empty registries are rare (the last type cannot be deleted). Filed as TAS-440.
- **Reasons the yml does not document** — **mostly closed by backend TAS-440** (yml at develop `af7ab57e`, TAS-464 2026-11-02): `ISSUE_TYPE_OPERATION_PENDING`, `ISSUE_TYPES_CHANGED`, both status-mapping reasons, `REQUEST_ID_REUSED`, `ISSUE_TYPE_DELETION_PENDING` and `ISSUE_TYPE_WORKFLOW_REQUIRED` are in the yml; `PROJECT_TYPE_OPERATION_PENDING` and `WORKFLOW_OPERATION_REQUEST_REUSED` no longer exist in the Java (one pending reason, one replay reason); `ISSUE_TYPES_CHANGED` is 409 `ABORTED` on create and binding writes — **not on a delete with a move**: the yml says 409, but `IssueTypeDeletionCoordinator.REJECTED` lacks `ABORTED`, so it becomes a 503 `ISSUE_TYPE_DELETION_PENDING` that never settles (API-DIVERGENCE, backend ask [TAS-465](https://jira.ozero.dev/browse/TAS-465)); the shared default is always listed and the list names `mainWorkflowId`. **Still not in the yml:** `ISSUE_TYPE_TARGET_INVALID` (`IssueTypeDeletionTransactions`) and `WORKFLOW_ISSUE_TYPE_NOT_IN_PROJECT` (`WorkflowBindingTransactions`); the `[]` reason, the bodyless-delete repeat 404 and its 3 s deadline were not re-checked. Was (read from the Java by art-director): `ISSUE_TYPE_OPERATION_PENDING` (409 `ABORTED`, also on `GET /workflows` and the project context while a type move is pending), `ISSUE_TYPES_CHANGED` on binding changes, `WORKFLOW_STATUS_MAPPING_INVALID` / `ISSUE_TYPE_STATUS_MAPPING_INVALID` (400), `ISSUE_TYPE_TARGET_INVALID`, `WORKFLOW_ISSUE_TYPE_NOT_IN_PROJECT`, the two request-reused reasons; on issue create `ISSUE_TYPE_DELETION_PENDING` is 400 `FAILED_PRECONDITION`, on DELETE 503. Filed as TAS-440, with the rest of api-contract-guard's asks: `ISSUE_TYPES_CHANGED` comes as 409 `ABORTED` on binding changes, 400 `INVALID_ARGUMENT` on type create, 400 `FAILED_PRECONDITION` on delete-with-move; `ISSUE_TYPE_OPERATION_PENDING` and `PROJECT_TYPE_OPERATION_PENDING` mean the same; another admin's pending deletion is answered 503 with that operation's id; POST /workflows with `[]` has no reason although the yml promises `WORKFLOW_ISSUE_TYPES_EMPTY`; a repeat of a completed bodyless delete is 404; the bodyless DELETE rides the 3 s deadline; the shared default is listed only while a type runs on it.
- **The project context read fails for a few seconds while a type move is pending** (`ISSUE_TYPE_OPERATION_PENDING`) — the board says it as a read refusal; outside TAS-437's ruling.
- **A command whose first answer is lost has no id to repeat with** (api-contract-guard F1, release-reviewer 5). The repeat uses the 503's `X-Request-Id`; the stand allows and exposes it (preflight from taska.ozero.dev, 2026-10-27: `access-control-allow-headers: authorization, content-type, x-request-id`, `expose-headers: X-Request-Id, ETag, Retry-After`). With no answer at all (504, network drop) a resend of New workflow is a new command and can leave the first as a donor. Fix: a client id (`crypto.randomUUID()`) on the first send of every recoverable command, reused on the repeat, a new one for a step resend; and ~~«code taken» on `ALREADY_EXISTS` only after checking `details.reason`~~ (closed by TAS-464: `isIssueTypeCodeTaken` requires no `REQUEST_ID_REUSED`) (`REQUEST_ID_REUSED` is `ALREADY_EXISTS` too).
- **Reads left stale after a type write.** Closing Workflows over a pending command does not invalidate `projectWorkflowsKey` (`ProjectWorkflowsModal.tsx` unmount cleanup; Issue types does); a write with `statusMappings` and a settled pending move do not invalidate `["issue", projectId]` (the same gap as TAS-416/438's delete mappings); ~~`WORKFLOW_NOT_IN_PROJECT` on New type does not re-read the list, so the select keeps a deleted workflow~~ (closed by TAS-464: the list is re-read and the select falls back to the main workflow); a type create re-reads `GET /workflows` only because the New type observer is mounted (`refetchType: "none"`).
- **Reasons said generically that have a ruling.** `ISSUE_TYPES_CHANGED` in Issue types is branched only as 409 (treat the reason with any code as «registry changed» — moot since backend TAS-440 on create and binding writes, where it is 409 `ABORTED` (checked by TAS-464); on a delete with a move the Java answers a non-settling 503 instead, see API-DIVERGENCE «A delete with a move that meets a changed registry» and [TAS-465](https://jira.ozero.dev/browse/TAS-465)); ~~`PROJECT_TYPE_OPERATION_PENDING` on a binding PATCH falls into «changed elsewhere»~~ (moot: the reason no longer exists, TAS-464 removed it from the client). Art-director's sentences: §4.30 form «Another change to this project’s types is still being applied, so this was not saved. Try again in a few seconds.» (form stays, focus submit); reorder in the slot «…so the new order was not saved. The list now shows the saved order.»; delete first press in the slot «…so {Name} was not deleted. Try again in a few seconds.»; move step as `ErrorNote`, choices kept, focus the answer. §5.5 `WORKFLOW_BINDINGS_PENDING`: «This project’s workflows are being changed right now, so {the issue was not created / your change to the type was not saved}. Try again in a few seconds.» + words + id, typed text stays. `WORKFLOW_STATUS_MAPPING_INVALID` / `ISSUE_TYPE_STATUS_MAPPING_INVALID` do not rebuild the step's options. The list-read 409 sentence drops the request id.
- **Wording and focus ruled by art-director, not built.** Mapping step for one issue: «1 issue would be left in a status its new workflow does not have. Choose where it goes.» (now «…their new workflow… each status’s issues go.»). The type select label «Move it to» when the count is 1. New workflow on `ISSUE_TYPES_CHANGED`: «Issue types changed elsewhere, so the workflow was not created. The list now shows the current types.» / with a failed re-read «…was not created, and this list could not be read again. Reopen Workflows to see it.» Focus on a step with no answer (over the limit, no shared status) — Cancel, not the unavailable submit. The Workflow select: when no listed workflow holds the first type, «Same as {First}» first and selected. Outside TAS-437, the workflow-delete step for one issue: «1 issue would be left in a status {shared} does not have. Choose where it goes.»
- **Small visual notes (art-director).** `openForm` should clear the 2 s highlight (a form opened on a just-saved card sits on the accent tint); a donor shows the no-TODO «Create issues with + …» sentence though it has no columns; deleting a donor highlights the shared card though nothing moved; the locked type row keeps a pointer cursor (`.workflow-type-choice:has(input[aria-disabled="true"]) { cursor: not-allowed; }`); the type strip now scrolls into view on open — add `scroll-margin-block: 8px` to `.member-confirm.issue-type-confirm`.
- **Mock parity** (api-contract-guard F6). ~~Workflow replays answer `REQUEST_ID_REUSED` (backend: `WORKFLOW_OPERATION_REQUEST_REUSED`)~~ (moot since backend TAS-440: the backend answers `REQUEST_ID_REUSED` too, `WorkflowBindingTransactions`); the delete replay is keyed by request id (backend matches the one pending deletion by body); the mock never 409s the list or context while a command is pending, so that path has unit coverage only.
- **A pending form can be blocked by a re-read under it** (release-reviewer 6): if the context re-reads during the pending window, New type's «already a type» reason can block the repeat; Cancel recovers.

### Left by TAS-425 (display-name editing and the channel mark, develop `78019ece`, 2026-10-27)
- **Focus beats the danger edge on the profile name field** (art-director N1): `.settings-name-input:focus:not(:read-only)` outweighs `[aria-invalid]`, so while typing only the reason line shows the problem and the red edge appears on blur; the work log does the opposite (`styles.css` ~7749, danger wins). Pick one rule for the product.
- **The rename prints «Failed to fetch» as server words** through the shared Users failure note (`AdminUserActionModal`), as block and unblock did before TAS-425 (art-director ruling 2e). Fix for all of them: show server words only when there is a status or a code.
- **In-flight frames (Save, Rename, Checking) are not in the evidence** (art-director N2); the preview skeleton was seen live and is right.
- **Not on the mock:** the profile name after a reload (the store is rebuilt per page load — the e2e follows it across navigation), and a server refusal of either rename (unit tests only; the client check equals the server's rule, so the UI never sends a refused name). Stand check: rename yourself, rename as admin, activate an invitation with a changed name.
- **Backend tails** filed as [TAS-443](https://jira.ozero.dev/browse/TAS-443), backend Done. **Name-only FORMAT gap addressed by TAS-458:** shared client/mock validation rejects names containing only server spaces and `Cf`; accepted FORMAT characters remain intact. Current backend/contract `d886b031` already supplies this rule. Other original tails (preview `kind` and `/meta` channel dictionary) are separate frontend follow-through; this story does not claim to consume them. **Consumed by TAS-464** (2026-11-02): the mark is named from `/meta` `actionChannels`, and the preview `kind` is read as the account's origin.
- **A lost answer re-reads only `["me"]`** (art-director r2): if the PATCH landed, members, board and work log keep the old name until their next read. Call `invalidatePeopleNames(queryClient)` beside the `["me"]` invalidation in `ProfileName`'s no-answer branch.
- ~~**Focus falls to `<body>` when a Try again comes back dead or rejected**~~ — **closed by TAS-426** (2026-10-27, `e08eb4a`): the rescue effect also runs on `retryRefusals` and focuses `.invite-preview-refusal`. (art-director r2; rare: a 5xx, then 401/400): Try again leaves the DOM. Run `LoginScreen`'s focus-rescue effect on `retryRefusals` too and move focus to `.invite-preview-refusal` (`tabIndex=-1`), the §4.27 rule for the removed form.
- **Admin rows used during a page load lose keyboard focus** (release-reviewer, narrow review of `403a4d4`): all four admin sections keep the previous page as `placeholderData`; a row opened or focused in that window unmounts when the next page lands and focus falls to `<body>`. No rule like §5.4's «no drag while the previous answer is drawn». One request's latency; the e2e race that made CI fail on PR #114 was this window.
- ~~**`contract:pins` is STALE**~~ — **closed by TAS-426** (2026-10-27): header at `9fcf0253`, body unchanged. (release-reviewer): develop moved to `9fcf0253` (outbox retry and audit masking; `openapi.yml` unchanged). Refresh with the next contract pass.

### Left by TAS-426 (sign-up and provider sign-in, develop `9fcf0253`, 2026-10-28)

Round 1 on `e08eb4a`: release-reviewer REQUEST CHANGES (docs only), api-contract-guard REQUEST CHANGES (two mock blockers), art-director REQUEST CHANGES (Apple button, the SIGNUP_DISABLED sentence); fixes in round 2. Backend asks: [TAS-444](https://jira.ozero.dev/browse/TAS-444), the enum 500 as a comment on [TAS-443](https://jira.ozero.dev/browse/TAS-443).

- **A malformed exchange 200 shows FAILED without a request id** (api-contract-guard ruling 2). The gateway sets `X-Request-Id` on every answer: return it from the private `exchange()` and throw an error `apiErrorFacts` reads the id from, with `status` and `code` null so no pair predicate matches. Matters more once TAS-443's open status lands.
- **The expired name step says «expired after 15 minutes» for a used token too** (api-contract-guard N2): 401 `STATE_INVALID` on `/auth/oauth/signup` also means already used — reachable when the form stays after a reasonless 5xx that came after the claim and the reader resubmits. Needs an art-director wording.
- **The card entrance plays twice after an exchange refusal** (art-director N2): `/auth/callback` pops, then `/login` remounts the shell and pops again. Readable throughout; `AuthShell` `entrance={false}` when the route state carries `providerRefusal`, or one shell across the three auth routes.
- **The mock's provider address is computed at render, not at click** (api-contract-guard N3): `ProviderChoices` reads the identity knob on every render; only matters when a knob changes from the console between render and click.
- **Back from the board after a provider sign-in can restore `/login` from bfcache** (release-reviewer): the form shows while signed in; Playwright disables bfcache, so e2e cannot see it. Low.
- ~~**Stand checks owed after deploy:**~~ — **done 2026-10-28** after `160e6fc` deployed: 301 to `/auth/callback/` with the query, then 200 and the same bundle; a session-less browser at 390 showed the blocked sentence focused on `/#/login` with a clean address; a 43×`A` code got exchange 401 `UNAUTHENTICATED` `STATE_INVALID` with `X-Request-Id` `6be2ba47-cec0-4e8f-9a35-f4e193478530`, drawn with that id (comment on TAS-426). Still owed: a real provider round trip and a real sign-up email. Was: `curl https://taska.ozero.dev/auth/callback?error=ACCOUNT_BLOCKED` → 301 then 200; in a browser the blocked sentence with a clean address; `?code=` + 43×`A` → exchange 401 `STATE_INVALID` with an `X-Request-Id`. A real provider round trip and a real sign-up email need the owner to switch sign-up on and give provider keys.
- **The mock's people search lists unconfirmed sign-up accounts** (api-contract-guard, TAS-426 round 2): `MockTaskaStore.searchUsers` filters only on `DIRECTORY_STATUSES`; the server also hides `INVITED` accounts made by sign-up (`UserRepository.searchDirectory`, and the profiles-by-id read). On the mock the members dialog finds Sam Ortiz and can add him. Fix: `!(user.status === "INVITED" && user.createdVia === "SIGNUP")` in the search and the by-id read; recorded in API-DIVERGENCE.
- **The mock's Data view `auth.users` rows lack `created_via`** (api-contract-guard): add it to the row map (`MockTaskaApi.ts` ~8450); the live viewer reads columns from metadata and should show it (not probed).
- **Resend refused with `SIGNUP_DISABLED` loses its sentence** (art-director ruling, TAS-426 round 2; rare: sign-up switched off between the 202 and Resend). Ruled: the same sentence word for word (`SIGNUP_CLOSED_TEXT`, «Taska isn’t open for new accounts right now. Ask a Taska admin to invite you.») as the in-panel alert with id instead of «Resending did not go through.»; when the re-read removes the tab, it moves to `.auth-notice` by the Create account rule. Build: `ResendFailure` gets an `isSignupDisabled` branch (`SignupPanel.tsx`); `closedBySignup` in `LoginScreen.tsx` also on `signup.resend`. §4.31 «Check your email» gains: «403 `SIGNUP_DISABLED` на Resend — та же фраза, что у Create account, alert над подсказкой с id; если перечитанные способы уносят таб — переезжает в `.auth-notice` по правилу Create account.» Rejected wording: «so no new link was sent».

- **Admin invitation creation still has separate old name validation** (api-contract-guard, TAS-458 preflight; backend TAS-443 Done): `MockTaskaApi.inviteUser` and `AdminInviteModals` do not use the shared display-name path. A supplied FORMAT-only optional name may be accepted by mock while gateway `DirectoryInput`/`DisplayNames` refuses it; canonical reason/sentence differ too. Align optional-name semantics and validation order with existing backend, without form redesign. Compensation: none. Not included in TAS-458, which covers profile/admin rename, invitation acceptance, signup and OAuth completion.

- **TAS-414 Connected apps refusal:** offer a direct “Refresh list” action beside the uncertainty message; art-director noted that the current text asks for a refresh without providing a control.

### Left by TAS-414 Connect an AI app (PR #126, 2026-11-02)

- **The lead promises more choice than consent gives** (release-reviewer, low): «You sign in to Taska and choose what to allow» (`McpConnect.tsx:118`, DESIGN.md Connect an AI app) — the consent page (§4.32) is Allow / Deny, no scope choice. Reword to «You sign in to Taska and allow access, and the app then appears in this list.» in both places with the next Settings pass.
- **No test for the guide under a failed refresh with an earlier list** (release-reviewer, low): `SettingsConnectedAppsSection.tsx:88/105` draw both the «could not be refreshed» notice and the guide; one `it()` that seeds the list, rejects the refetch and asserts both.
- **The steps fail on the stand until the backend accepts real clients** — not a frontend defect, the intended flow per «No compensations»: Claude's automatic registration and ChatGPT's CIMD are refused ([TAS-466](https://jira.ozero.dev/browse/TAS-466) and its comment); Cursor's DCR with its two documented redirects answers 201 (probe, client «Cursor») but no real Cursor run yet; `cursor://` would be refused. Today claude.ai is connected through a manually registered public client. Re-run all three from the guide once TAS-466 lands.
- **«via MCP» on the stand** (was under *Left by TAS-412*): `VITE_TASKA_MCP_URL` is set (2026-11-02) and claude.ai's MCP `whoami` answers with `token_kind: OAUTH`; the claude.ai grant is `read`, so no MCP write has been made yet — the mark still needs one write through a write-scoped client.

### Left by TAS-414 touch focus (focus without the ring after a pointer, 2026-11-20)

- **Other programmatic `h1` focus sites are not on the §7 «Программный фокус после указателя» rule yet** (art-director, not measured): the `.notfound-title` fallback, `.auth-title`, and the in-place outcomes of §4.37 and §4.38 still call `focus()` without `focusVisible`, so WebKit probably rings them after a tap or a mouse press the way `SectionArea` did before TAS-414. Measure in WebKit, then pass `focusVisible: false` after a pointer where it rings.
- **A history move with no input into the page follows the page's last input** (art-director r2, not blocking): the toolbar Back/Forward, or Safari's Cmd+[ if it sends no `keydown` (not verified in real Safari), leave `SectionArea`'s pointer/key tracker as it was, so after an earlier tap the heading takes focus without the ring even for a keyboard reader. Focus still moves and the next Tab rings the next control; there is no signal to do better.
- **No suite run can see the WebKit ring** (release-reviewer, low): every Playwright project is Chromium, which never rang after a press, so `e2e/settings.spec.ts` «hands focus to the new heading after a tap on the rail, without the ring» cannot fail on the defect it describes; the WebKit fix is guarded only by the jsdom spy on `focus({ focusVisible })` (mutation-checked). A refactor that keeps the argument but breaks what WebKit draws (e.g. CSS on `.area-section-title:focus`) would pass CI. A WebKit Playwright project is its own decision; until then `docs/ai/evidence/TAS-414-touch-focus/repro.mjs` is the WebKit proof.
- **No automated pointer press on a rail group link** (release-reviewer, low): `openPlan` (`e2e/companies-plan.spec.ts`) uses focus + Enter, so the «Company» group's links are pressed with a pointer only in the reviewers' probes. One unit case with pointerDown + click on a group link in the B2B render would close it.
- **The keyboard half through the profile menu has no test** (art-director r3, optional): after a pointer press in the area, menu → «Settings» by keyboard must ask for the ring (`[[{ focusVisible: true }]]`); it failed before `1fa4c6b` and is measured only in art-director's probe (`docs/ai/reviews/TAS-414/art-director-touch-focus-r3.md`, S3/A2).

### Left by TAS-464 (the frontend for backend TAS-440, TAS-443 and TAS-444, develop `af7ab57e`, 2026-11-02)

- **Two reasons are still only in the Java** (yml at `af7ab57e`): `ISSUE_TYPE_TARGET_INVALID` (400, `IssueTypeDeletionTransactions`) and `WORKFLOW_ISSUE_TYPE_NOT_IN_PROJECT` (400, `WorkflowBindingTransactions`). The client branches on both — `isIssueTypeTargetInvalid` re-reads the registry and restarts the step, `WORKFLOW_ISSUE_TYPE_NOT_IN_PROJECT_REASON` in Workflows — so it depends on reasons the contract does not state (API-DIVERGENCE «contract silent»); in the backend ask [TAS-465](https://jira.ozero.dev/browse/TAS-465), with the `/users` 503 and the create's binding reasons.
- **A gateway older than TAS-440 loses New workflow** where no type runs on the shared default: no shared item and no `mainWorkflowId` leave no copy source. New type there falls back to «Same as …», which is safe. Only matters if the stand rolls back.
- **The mock checks a replayed request id before the role**; the server checks the role first, so a replay from a caller without the role is refused differently.
- **The mock's `/start` for a provider the methods knob does not list** lands on `/auth/callback?error=PROVIDER_UNAVAILABLE` without a `requestId`; the gateway adds one.
- **Unit coverage only:** the empty registry's failed list read («No workflow loaded»), the `ISSUE_TYPE_WORKFLOW_REQUIRED` race, `WORKFLOW_NOT_IN_PROJECT` on New type, and an unknown channel that `/meta` names.
- **Stand check owed after deploy:** an API-token change reads «via API» on the comment head and the Activity line (was «via API token», API-DIVERGENCE TAS-412).
- **«Choose a workflow» leaves the select once a choice is made** (art-director N3, taste): ConfirmStrip keeps «Choose a type» as a disabled first option (`ConfirmStrip.tsx` ~89). For parity, keep the disabled placeholder whenever the list has no shared default.

### Left by TAS-500 pre-build (companies and per-tab workspaces, B2B blueprint `758f8fc6`, 2026-11-04)

From the api-contract-guard design and the art-director ruling before the build
(`docs/ai/reviews/TAS-500/`). The backend asks A1–A8 went to Jira as comments on their owner stories.

- **Flag-off multi-tab refresh bug** (guard): the legacy refresh rotates (`RefreshTokenServiceImpl.validateAndRotate`
  answers 401 on a spent token) and `RestTaskaApi` caches both tokens in fields read once, so a second tab's refresh
  signs that tab out and `clearTokens()` wipes the shared pair. Same fix as TAS-500's B1 (cross-tab single-flight
  under a Web Lock, re-read storage inside it); not done there because TAS-500 leaves the flag-off build untouched.
- **HTTP cache across companies** (guard): tenant reads share URLs across companies and the gateway sets no
  `Cache-Control` on data reads. Ask TAS-334/TAS-359 for `no-store` or a tenant-bound ETag with `Vary` before any
  ETag reaches a tenant read.
- **Telegram answers embed tenant-scoped preferences** (guard): link/confirm/disconnect return preferences that
  become per company (TAS-325); ask TAS-325 to state which company's.
- **New client enums narrowed in code** (guard): TenantLifecycle (7), RestrictionCode (6), the B2B ErrorCode set,
  membership role and state. Ask for them in `/meta` (the TAS-217 pattern) so the labels are not hard-coded.
- **All tabs drop to sign-in at once** (guard): `AccessSession` carries no refresh-family expiry and a tenant
  session expires with its parent (PR #288). Word the expiry message for that when the backend lands.
- **PR #288 review points** (guard): 401 vs 404 on revoking an unknown session id; WEB_GLOBAL scopes narrower than
  contracts §2. Posted on TAS-315 with the asks.
- **↑/↓ row navigation** (art-director): the company switcher, the profile menu and the picker together, through one
  shared hook. Not now.
- **Links generated by the backend must carry the company** (art-director): notification emails and any other
  backend-built link, once the address names the company (DESIGN.md §5.1).
- ~~**Settings sections that become per company** (art-director): Access tokens and Connected apps — each owner story
  (TAS-509) decides whether its route stays under `/c/:companyId` with the rest of Settings.~~ Decided by TAS-509:
  both stay under `/c/:companyId/settings` in the personal group (they list every company; only Create binds to the
  tab's company), and list + revoke are also at `/account` outside a company (DESIGN.md §4.45).
- **Per-screen document titles** beyond the company name (art-director): later.

### Left by TAS-500 review (release-reviewer wave 1 on `27e75e9`, 2026-11-04)

- **The B2B e2e server is browser-routed only.** The Pages build is hash-routed; with the flag on, hash routing at
  base `/` was checked by hand (builder, release-reviewer), never by a spec. The PR that turns the flag on adds a
  hash-routed B2B spec or switches the third server to hash.
- **`refusedThisVisit`** (`src/lib/companies.ts`) survives a sign-out or an account change within the same page.
- **`rotateAccount` writes the rotated record without a final re-read** (`src/api/webSession.ts`): a sign-out or
  sign-in in another tab during a rotation could be overwritten. Inferred, not reproduced.
- **Flag-off error parsing now prefers a non-gateway body's `title`** (Spring's 404 on an undeployed route) over
  "Request failed with N". Only undeployed routes are affected.
- **The mock's per-page stores and random ids** make cold-tab issue-URL tests impossible; stable seed ids would let
  the cold-tab case of TAS-500's H1 be pinned.
- **The ErrorNotes that print a mutation's message** (`ProjectsScreen.tsx`, `BoardScreen.tsx`) go through
  `reportable()` since `8b5c35f`, so a `WorkspaceClosedError` prints nothing; no test pins that at those sites.
- **The §4.35 row fallback can misattribute a refusal whose code is outside the table** (release-reviewer, wave 2):
  a paused company closed for `TENANT_MISMATCH` reads «X is paused». It is what DESIGN.md says; revisit when ask A2
  names the entry codes.
- **A suspended company reads «This company» on a later visit** (builder): the list omits it, so its name is gone.
  Falls away with ask A1 (membership in the list) if the backend lists inactive memberships.
- **From the build reviews (api-contract-guard, art-director, 2026-11-04):**
  - A "session" call with no owned company session falls back to WEB_GLOBAL in the re-select window
    (`webSession.ts`) or after a close before unmount, and the server answers 400 `TENANT_REQUIRED`; make the rule
    structural (refuse while renewing or closed).
  - A revoke hitting backend PR #288's 401 rotates the shared account family every time; goes away when PR #288
    answers 404 for an unknown session id.
  - The company list is not invalidated after a company closes; the picker shows the old list for up to 20 s.
  - A duplicated tab always waits the full 1.5 s ownership wait before its first paint.
  - The mock's `MockApiError` has no `status` (old); `isTransportFailure` would misread one if it ever reached a
    transport catch.
  - Pre-existing, both builds: the Projects subtitle reads «1 projects», and «0 projects» while it loads.
  - Reloading `/companies` after arriving from inside the app focuses its heading again (the router state survives).
  - An unknown route under the company prefix (`/c/{id}/nope`) gets the title «Taska» and only «Choose a company»,
    not «Go to projects» in that company.
  - The last §4.35 row prints the server's words as they come, so a `TENANT_MISMATCH` would put «Tenant mismatch» on
    screen — the word §4.33 keeps off it (art-director re-verdict). A fault state where the request id matters more.
  - From api-contract-guard's re-verdict: no REST test that a GET refused `CAPABILITY_DISABLED` with reasons closes
    the company while a POST does not (REST's `read: method === "GET"` mutant survives); no CompanyGate test that a
    mid-work `TENANT_MISMATCH` shows the server's words and a copyable request id; narrow the read closure to the
    content-blocking reasons when ask A2c answers; a `TENANT_MISMATCH` in a company whose list row is paused reads
    «is paused» with no id (the §4.35 row fallback).
  - From release-reviewer's narrow pass: a `VALIDATION_FAILED` on entering a company is always read as the address
    id, so a malformed request of the client's own (a bad `Idempotency-Key`) would also show «Page not found».

### Left by TAS-501 pre-build (company creation, B2B blueprint `758f8fc6`, 2026-11-04)

From the api-contract-guard design and the art-director ruling (`docs/ai/reviews/TAS-501/`, git-ignored). Backend
asks A9–A16 went to Jira as comments on their owner stories.

- **Tenant has no `closedAt` / `cancelledAt`**, so the never-opened card cannot date a closure or a cancel.
- **FREE for an unverified email**: the blueprint is silent.
- **Who issues the INITIAL invoice**: L02's provisioning step «billing invoice» against `CreateInvoiceRequest`
  needing buyer, currency and method from the owner (TAS-337/475/513).
- **A new FREE company on the mock does not enforce the one-project limit** (TAS-512's quotas) — answered in TAS-512:
  the first project is made, the second refused 422 (`MockTenantServer.plan.test`). Left: PROJECT usage counts the
  page's in-memory store, so after a reload a new company accepts one more «first» project (release-reviewer D2).
- **The Massive Dynamic fixture** is AUTO_CLOSED with a non-owner member, impossible under the invitation denial;
  harmless.
- **A lost createTenant answer followed by a new tab** (not a reload) can create a second paid company: the key is
  per tab. The company still appears in the list.
- **The catalogue does not say whether a price includes VAT** (art-director); TAS-513.
- **The never-opened card names no plan or price** until a subscription or invoice read exists (TAS-513).
- **The second `.projects-page` glow** (the §1 known violation) is now the first thing a new owner sees.
- **The picker's state line could carry the deadline**, later.
- **From release-reviewer's wave 1 on TAS-501:** the first-screen list gate holds ACTIVE companies too, adding a step
  on a cold tab (`CompanyGate.tsx`); the AC2 e2e pins «paid spends no FREE» only through the client's memory — create
  FREE after the paid company to pin the ledger end to end; on a cold reload the restored creation form shows in
  flight with an empty name for one account round trip before it adopts the record.
- **From api-contract-guard's build review of TAS-501 (2026-11-04):** a SUCCEEDED operation while the company still
  reads PROVISIONING leaves the §4.37 card with no polling and no «Check again» (addition to ask A12: the operation's
  terminal state and the lifecycle change in one transaction); a new creation attempt overwrites a failed company's
  record, so that company's card falls back to polling getTenant; the name field's `maxLength` counts UTF-16 units, so
  names with astral characters are capped below 120 code points; no request-count test covers the companies-build
  screens (`ScreenRequests.test.tsx` untouched).

### Left by TAS-501 review (company creation, three roles approve `1077658`, 2026-11-04)

Non-blocking notes the roles raised on clean verdicts — kept here instead of another round (the owner's rule on
speed after clean verdicts).

- **A refused operation read is hidden and polled anyway** (api-contract-guard N1, medium, measured): after a 404/403
  on getTenantOperation the §4.37 card keeps «Taska is setting it up…» for 5 minutes (~33 refusals) with no request id
  (`CompanySetupScreen.tsx` poll interval ignores errors; only the company read's failure is drawn). Fix: on a
  definitive 4xx (not 408/429) stop polling and show the setup-read refusal with the request id; transient errors
  keep the cadence.
- **Weak pins** (api-contract-guard N2): the «no Cancel creation without the company session» test asserts before the
  account read answers (removing `canRead` survives); the screen-level polling wiring (cadence, terminal stop,
  hidden-tab pause, 5-minute stop) survives mutation — only the pure `pollDelay` / `isTerminalOperation` are tested.
  Fix: wait for the account in that test; one fake-timer test counting reads over 0–40 s with the FAILED stop and the
  hidden-tab pause.
- **A restored in-flight form shows the wrong plan for one account round trip** (art-director N1, observed): Free
  checked while the replayed attempt is Team. Fix: no radio checked while the restored attempt is unverified.
- **After an answer that isn't final (lost answer, 5xx, 429, 503) the locked name and plan silently ignore input**
  (art-director N2): `cursor:default` on the read-only name (§4.3 «Только чтение») and on the unchosen plan rows, and
  the hint replaced by «Taska is still checking this attempt, so its name and plan can’t change.» — a DESIGN.md §4.36
  change with it.
- **Setup failed: the operation id wraps mid-UUID and cannot be copied** (art-director N3): render it with the
  ErrorNote Request ID row recipe, labelled «Operation ID:», copy button; `{failureCode}` stays as the detail line.
- In the Setup failed card the persistent empty `role=status` takes a flex gap (h1 → ErrorNote 19 px, not 13).
- In a brand-new mock company the bell shows «1 unread»: the mock's notifications are account-wide.
- Not observed by any role: the non-owner view of an awaiting card (no fixture), the «deadline has passed» sentence
  (the mock clock moves server and client together), «No plans are available right now.», 404 on a replay.
- `companies.spec.ts:146` sub-pixel flake on desktop (43.999996 < 44) seen once by api-contract-guard; passed 3/3.
- `SettingsConnectedAppsSection.test.tsx` «selects the text … when the clipboard refuses» (TAS-414) flaked once under
  load in the orchestrator's gate on `b85e869`; 5/5 alone, and green in every later run.

### Left by TAS-502 pre-build (company members and invitations, B2B blueprint `758f8fc6`, 2026-11-05)

From the api-contract-guard design and the art-director ruling (`docs/ai/reviews/TAS-502/`, git-ignored). Backend asks
A17–A25 went to Jira as comments on their owner stories.

- **TAS-501's mock answers a malformed `If-Match` 428 `VALIDATION_FAILED`**; contracts §6 says malformed → 400
  `VALIDATION_FAILED`, missing → 428 `VERSION_CONFLICT`.
- **New B2B enums** (membership role and state, invitation state, quota kind) belong in `/meta` (the TAS-217 pattern).
- **A cursor invalidated by a concurrent change** is the same 400 as a forged one.
- **A deleted account's name is a Russian placeholder** (contracts §10); ask for a flag and draw English words. — **answered by TAS-529**: the UI reads a proposed marker; asks A120, A121 on TAS-496.
- **Membership carries no `joinedAt` / `suspendedAt`** on the wire (the columns exist) — no «Member since» / «Suspended on».
- **The mock's quota snapshot has only the SEAT row** (TAS-512 adds PROJECT and STORAGE) — answered in TAS-512.
- **Members beyond 50 seats** need a filter; inviting several emails at once; the invitation row naming its projects;
  §4.36 «5 members» vs §4.38 «seats» wording — aligned in TAS-512 («5 seats»); ~150 Tab stops at 50 rows (roving focus if heavy);
  My profile «Role · User» → «Taska role» in the B2B build (as the menu).
- **Discoverability:** Members is reachable only through Settings (and the project Members dialog's empty search); a
  «Members» row in the switcher footer is the fallback if the owner finds it too deep.

### Left by TAS-502 review (company members and invitations, build review of `a0fcfec`, 2026-11-05)

Non-blocking notes from the three roles (`docs/ai/reviews/TAS-502/`, git-ignored), left out of the fix round. Backend
asks A26 (TAS-338) and A27 (TAS-315) went to Jira; A28 (the B2B dictionaries in `/meta`) is the pre-build line above.

- **A write whose follow-up re-read fails** shows the old row while the hidden status already said the new state; the
  «could not be refreshed» notice offers no retry. A compact «Try again» (29; 44 at ≤820) 8 px under it (art-director N-b).
- **`.company-member-ghost` re-declares §4.1's ghost** instead of reusing it; the values match today (N-e).
- **The heading hand-over after one's own demotion** is a module-level flag and depends on effect vs `setTimeout(0)`
  order (release-reviewer L3).
- **A background re-read that drops a row mid-removal** unmounts it and stops the polling, so the seat line can lag
  until the next read; real backend only (L4).
- **The Leave zone shows when the reader's own row is missing**, on the company list's `ownerId` (art-director approved
  the fallback; the server decides) (L5).
- **B2B deep links (`/c/{id}/…`) show a blank `--bg` plane before first paint** — not TAS-502 (N-f).
- **`refusalViolations`** is exported and tested but unused, since DESIGN chose one sentence per refusal (guard N6).
- **The admin list jumps ~97 px on load**: «Pending invitations» arrives ~100 ms after Members and inserts above it,
  because the invitations read waits for the reader's role (art-director; A26 would remove the wait). Option: for
  admins, draw the groups once invitations answer or fail.
- **The 2-minute removal stop lands on the first poll after 120 s**, up to ~10 s late (art-director: fine).
- **A first Leave after being suspended or removed by someone else loops on «Press Leave company again»** (release-reviewer
  R3-1, from round 3's 401-as-unanswered rule): the 401 → refused refresh → MEMBERSHIP_INACTIVE re-selection is suppressed
  by the leaving flag, there is no lost-leave record, and the screen neither re-reads nor closes; only navigating away
  shows §4.35. Fix before the flag goes on: count a 401 as unanswered only on a retry (`leaveIntent.current?.open`), in
  the screen and in `leaveRefusalWords`. Flag-on only; taken to BACKLOG on the owner's speed rule after clean verdicts.
- **No test pins that MANUAL_REVIEW keeps focus on «Check again»** (dropping its guard leaves the screen tests green).
- **The full gate on `a0fcfec` failed 43 unrelated mobile specs** while a reviewer ran mutations in place in the
  worktree; `--last-failed` on the clean tree passed 43/43. Briefs now ask for mutations in a `git archive` copy.

### Left by TAS-504 pre-build (company name, owner and pause, B2B blueprint `758f8fc6`, 2026-11-05)

From the api-contract-guard design and the art-director ruling (`docs/ai/reviews/TAS-504/`, git-ignored). Backend asks
A30–A41 went to Jira as comments on their owner stories.

- **The TAS-501 mock answers an account session 403 `TENANT_MISMATCH`** on its routes where the member routes answer
  400 `TENANT_REQUIRED`, and cancel answers a malformed `If-Match` 428 (guard N4; the latter is already in «Left by
  TAS-502 pre-build»). TAS-504's routes use the TAS-502 form.
- **With the read flag false, members cannot reach Leave**: DIRECTORY is refused, so Members does not render (guard
  N5); a §4.38 sentence for that refusal instead of the server's words comes with ask A35 (art-director N6).
- **Resume after the paid period ended leaves `PAYMENT_EXPIRED`**, and this build cannot take a payment (TAS-513) — a
  recorded dead end (guard N6).
- **`autopayState`** belongs with the B2B dictionaries in `/meta` (guard N7, with A28).
- **Members get no sign of a pause until a write fails** (read flag on): a word marker in the switcher trigger on the
  platform-access marker recipe (§4.34) — TAS-512's (art-director N4). Answered in TAS-512 (the state marker).
- **§4.35's restricted form could live inside the app shell**, since the session is kept — revisit only if the owner's
  «Back to projects» loop reads like being thrown out (art-director N5).

### Left by TAS-504 review (company page, build review of `8f7e58f`, 2026-11-05)

Non-blocking notes from the three roles (`docs/ai/reviews/TAS-504/`, git-ignored), left out of the fix round. Ask A42
(DIRECTORY and INBOX under a content-closing restriction) and the amendments to A30, A32, A33, A37 went to TAS-480.

- **The owner's cold load of General is depth 2**: `Workspace` carries no `userId`, though the session record has it
  (guard L2).
- **Answers are not checked against the requested company** (`tenantAnswer`, `getTenant`, `toSubscription` don't
  compare `Tenant.id` / `Subscription.tenantId` with the path) — defence in depth; the request side is checked (L4).
  Partly answered in TAS-512: getTenant, getSubscription, getTenantQuotas and getEntitlement are checked; the four
  commands' `tenantAnswer` (`webSession.ts:1121`) and `cancelTenantCreation` (`:840`) still are not (guard N5).
- **A definite getSubscription failure** (404 "No static resource" while TAS-314 is absent) re-reads on every focus
  return under `refetchFailedOnFocus` — decide in the flag-on PR (L5).
- **§4.37's `creationDeadline` keeps any string** — an unparseable value would crash `formatDeadline` the way
  `paidThrough` did before its fix (guard M2's class).
- **Focus after «Open company settings»** lands on `<body>`, as every arrival in Settings today; give Settings the
  `focusHeading` route state «Choose a company» passes (art-director).
- **The blocked-search notice is in the danger tint** though it is an answer, not a failure — not taken in TAS-512;
  revisit with the next B2B story that touches search (release-reviewer D3).
- **§4.35's owner variant draws a blank plane until the account `/users/me`** on a cold load (~145 ms on the mock):
  fill the account `["me"]` from the company client's (art-director).
- **§4.11 describes a footer on `--surface-2` that no modal draws**: buttons are `.modal-actions` in the body —
  bring the text and the product together in one decision.
- **The mock's notifications stay readable under a flag-off pause or block**, contrary to the blueprint's INBOX
  (older than TAS-504; ask A42).
- **The mock seeds Hooli's autopay `SUSPENDED`** (the guard would prefer `CONSENTED`: a block stops attempts, not the
  state) and turns the old owner's autopay off in the same write as a transfer (state-machines.md:38 does it through an
  outbox).
- **No test pins that a financial restriction alone, with the read flag off, leaves the mock's directory readable**
  (guard R2: "any restriction + flag off" survived) — one line for `listTenantMembers` in the "ended period alone"
  test.
- **At ≤559 the focus ring of «See Members» cuts ~7 px into «Owner»** above it — `margin:0 0 -10px;
  align-items:flex-start` in that range keeps the row and the 44 target (art-director re-check 1).
- **A one-frame «See Members» flash before the recipient's name after a transfer** (3 of 11 runs): the name is set in
  a `useEffect` after paint — `useLayoutEffect`, or derive it from the hand-over while rendering (2).
- **The failed-re-read notice after a transfer loses `role="alert"` 8 ms after mounting** (its `continued` comes from
  route state cleared in the same step) — key it on a local flag, so a screen reader announces it (3).
- **The failed-re-read path after a transfer drops the status** although the 200 confirmed it — keep «{Name} now owns
  {Company}. You’re still an admin.» and drop only the Owner name, as the failed re-entry path does (4).
- **✕ during the transfer shows no inactive sign** (`aria-disabled` absent, pointer cursor) — make it «в полёте» §4.1
  (5; the behaviour itself is in §4.39).
- **The unconfirmed transfer prints the server's words after a 403** (`companyGeneralText.ts:229-231`) — on the mock
  «Only the owner can change the tenant», with «tenant» (§4.33) and against «couldn’t confirm»; show words only for a
  lost answer (release-reviewer 2).
- **A transfer lost twice whose re-read names a third owner** ends with no alert, status or re-entry, and the sentence
  table says «still yours» when the re-read is not the reader's — follow G6 for any other non-null owner, «still
  yours» only when it is the reader's (release-reviewer 3; needs a concurrent transfer and two lost answers).
- **`e2e/companies.spec.ts:146` («All companies» is 44 high) flaked once at 43.99999** on desktop in the TAS-504 gate
  (`03beade`); 10/10 on a re-run. Compare with a sub-pixel tolerance (`toBeGreaterThanOrEqual(43.5)` or round first),
  like the other layout measures in the suite.

### Left by TAS-512 pre-build (company plan and usage, B2B blueprint `758f8fc6`, 2026-11-05)

From the api-contract-guard design and the art-director ruling (`docs/ai/reviews/TAS-512/`, git-ignored). Backend asks
A43–A52 went to Jira as comments on TAS-319, TAS-359, TAS-460, TAS-480 and TAS-483.

- **«Paid until» is on both General and Plan** — later keep it only on Plan (touches TAS-504 tests) (art-director 1).
- **Payments and invoices (TAS-513–516)**: owner-only rows on Plan, or a separate owner-only «Billing» item — decide then
  (art-director 3).
- **The price line is the catalogue's base price**; tax and FX belong to invoices (TAS-514) (guard N7).
- **A definite failure of the new plan reads re-reads on every focus return** (guard N5; the L5 note of TAS-504).
- **The «3 used · 1 allowed» projects line on Northwind and Globex** is the mock's platform-bypass fixture, not a UI
  state; revisit when A46 says whether a bypass always sets OVER_QUOTA.

### Left by TAS-532 build (the Done window, backend TAS-525 at develop `e35e143e`, 2026-11-17)

- **Backend: getBoard's 400 for an out-of-range `doneSince` names the wrong
  parameter** — "pageSizePerColumn must be between 1 and 200" (gateway
  `BoardServiceImpl`, read by frontend-builder). The mock repeats the gateway's
  words (`BOARD_READ_REFUSAL_MESSAGE`); the UI never sends such a date. Asked as
  A2 in a comment on TAS-525 (2026-11-17), not a story.
- **Under «2 weeks» a writer's open panel re-reads up to three boards per
  write** (the filtered and unfiltered windowed records and the picker's `all`),
  against two before (release-reviewer). Bounded by the panel being open. A
  server-side link search for the picker would drop the `all` read altogether.
- **Viewer link rows with no `target`** show the raw id when no `all` record is
  cached; they could fall back to the board's windowed records. Needs the server
  to omit `target` first, so it is theoretical (release-reviewer).
- **Every empty-column line is `--fg-3` on `--surface-2` (2.76:1 light)** — now
  also the windowed «No issues updated in the last 2 weeks», the first empty
  line that states a fact. Fix all at once with `.empty-column { color:
  var(--fg-2) }` (6.38 / 7.03); «Not loaded» stays apart by its solid border and
  words. Never colour the one line alone (art-director, §7 TAS-257 entry).
- **`.segmented button.is-active` uses the elevation `--shadow`**, not §4.2's
  tight segment shadow; in dark it reaches the filter bar's bottom border under
  the Done window (38 → 33). Product-wide: Priority, Appearance, Done window;
  §2.6/§4.2 first needs a dark value for the tight shadow (art-director).
- **No test pins «no picker re-read just because `staleTime` passed»** —
  `refetchOnMount: true` passes all 341 board/panel tests. A BoardScreen test
  that moves `Date.now` 21 s and expects 0 full-board reads (release-reviewer).
- **A failed background re-read also sets `isInvalidated`**, so while the board
  read fails each panel mount re-reads the `all` record once (plus the retry).
  Accepted; §5.4's wording could add «or its last read failed» (release-reviewer).
- ~~**«This project has no workflow for {type} issues»** (panel) and the drop
  refusal are false when the context dropped the type because its workflow read
  failed (backend TAS-383; API-DIVERGENCE «The project context drops a type…»).
  A wording true in both cases, e.g. «This project sent no workflow for …», is
  art-director's call; the real fix is backend [TAS-533](https://jira.ozero.dev/browse/TAS-533) (A1, api-contract-guard).~~
  **Closed by TAS-540** (2026-11-20): TAS-533 merged (`d6eb264`) — a failed read fails the
  context, so the wording is true and stays.
- **The link picker could read `GET /issues/search?projectId=…`** instead of a
  whole unwindowed board: the route exists, `query` is optional, results come
  `createdAt` desc up to 100 with the type's look and `statusKey`. Drops the
  extra `all` read under «2 weeks». A DESIGN change for a later story; «no query
  typed» is read in the docs only (api-contract-guard N1).
- **`Y` costs a second board read whenever a filter is on** — up to 200 cards a
  column for one number. Backend shape if wanted: `unfilteredTotalCount` on the
  board answer under the same `includeDone`/`doneSince`, counted in the same
  statement as issue-service's `totals` CTE (api-contract-guard A3; not filed).
- **Focus after a dropped «Show more» page can still reach `<body>`** (low): the
  fallback runs when the page lands, not when the button leaves; between the
  re-read's render and the page, and in a few-ms race where TanStack notifies
  React after the page lands, focus sits on `<body>`. Fix: the focused-card
  hand-off also remembers a focused `.list-more-button` and its column and moves
  to the last card when the button is gone (release-reviewer L1, jsdom probe only).
- **DESIGN §4.9 «Перечитывание» does not describe the dropped page** — proposal
  for art-director: a «Show more» page cut under an earlier `doneSince` is not
  added, the column stays as the re-read sent it, the button can be pressed
  again, and focus that lost the button goes to the column's last card
  (release-reviewer N1).

### Left by TAS-540 (catch-up to backend develop `a0499412`, 2026-11-20)

- **Restore an archived project** — `POST /projects/{id}/restore` (TAS-341) works only in the native
  tenant profile; the stand is classic and would answer 501. When the stand runs native (TAS-537):
  a Restore action for ADMIN on the archived board's line, the Edit dialog's «Taska cannot restore
  it.» reworded, `Project.version` typed with the mock seeding `"0"` and bumping it on `PATCH` and
  archive, and archive sending `If-Match` + `Idempotency-Key` (required there, 428 without) and
  keeping `version` from its answer (API-DIVERGENCE «Project restore and the archive preconditions
  exist only in the native tenant profile»; api-contract-guard). On classic the board's reads —
  `GET /projects/{id}` and the context's `project` — carry no `version` (only create, `PATCH` and
  archive answers do), so a restore cannot take its `If-Match` from them there; what native's reads
  send is to be read in `TenantProjectApi` first (release-reviewer B1).
- ~~**`SettingsCompanySection.test.tsx` flakes at :585**~~ — fixed in TAS-537 (the `routeState` assertion now waits: `reenterCompany` bumps `reentered` before the navigation's effect writes the state). («transfer … the 200 keeps the modal in
  flight…», `routeState` null): pre-existing — release-reviewer reproduced it on a `git archive` of
  `d90f12e`, 5 of 8 isolated runs under load; 1 of 5 here. Likely an unawaited `routeState`
  assertion right after a `waitFor` on `reentered`. Companies code — the companies session's line.
  In the same gate `e2e/topbar-popovers.spec.ts:94` [laptop] timed out once at 30 s at load average
  ~30 (suite 17.9 min against 9.6) and passed alone with `--last-failed`.
- **Token probe for the classic restore answer** — `POST /projects/{random uuid}/restore` with
  `If-Match: "0"` and a UUID `Idempotency-Key`: classic 501, native 404. Read in Java only.
- ~~**`ApiError.reasons` comment is false**~~ — fixed in TAS-537. (`RestTaskaApi.ts` ~1027-1030, «empty for every answer the
  stand serves»): since TAS-316 classic fills `reasons` from `details.reason`
  (`GatewayErrorHandler`). Every reader is behind `VITE_TASKA_TENANTS` — the companies session's
  line (api-contract-guard, non-blocking 1).

### Left by TAS-548 (catch-up to backend develop `d2d9a55d`, 2026-11-30)

What the native profile changes on routes the live build already calls; nothing here bites while the stand is classic
(api-contract-guard pre-build, `docs/ai/reviews/TAS-548/`). The companies build (TAS-537) reconciles them.

- **Native `download-url` is a relative gateway path** (`/api/v1/projects/…/attachments/{id}/content`), not a presigned
  URL. `isUsableDownloadUrl` (`objectStore.ts` ~116-123) refuses it, so every Open and Download would say «No link came
  back». It needs resolving against the gateway origin and a Bearer token, which a new tab cannot carry — a fetch to a
  blob, or a short-lived link from the backend.
- **Native `/content` answers `Content-Disposition: attachment`** and supports Range / 416, so TAS-253's «no
  Content-Disposition, Open displays inline» becomes classic-only.
- **Native `upload-url` replays on `Idempotency-Key`** (else on `X-Request-Id`); the live client sends neither, so a retry
  after a 503 is a new reservation. One key per chosen file, replayed with the body unchanged.
- **Trusted-mode `upload-url` answers 503 `DEPENDENCY_UNAVAILABLE`** (problem+json) where legacy answers 504, and «timeout
  не подтверждает отсутствие reservation» — offer a retry with the same key.
- ~~**`refusalCode` (`errors.ts` ~545-550) must read `details.code` before `details.reason`**~~ — **closed by TAS-556** (`code`, then `details.code`, then `details.reason`) on native (TAS-541).
- **Storage quota details use dotted keys** (`quota.kind`, `quota.used`, `quota.reserved`, `quota.limit`) while
  TASK_LIFETIME uses `quotaKind` plus a top-level `quota` object (`GatewayErrorHandler.java` ~111-125). Do not assume one shape.
- **The native attachment limit is the plan's `max_attachment_bytes`**: `ATTACHMENT_MAX_SIZE_BYTES` and «Up to 2 MB» are
  classic-only. Native delete really cleans S3, so `TaskaApi.ts` ~2482-2488 («the object is left in the bucket») is
  classic-only too.
- ~~**Native PUT window ≤ 300 s**~~ — **closed by TAS-556** (the expired-link sentence reads `expiresInSeconds`; the companies mock answers 300) (`AttachmentUploadStore.java:91`): `ATTACHMENT_PRESIGNED_TTL_MS`, the mock's expiry and
  the «fifteen-minute clock» (`TaskaApi.ts` ~2354, `attachments.ts` ~110-129) are classic-only. Removed by
  `expiresInSeconds` on `upload-url` (TAS-549). The allowlist and the byte-identical `Content-Type` do apply on native.
- **«No env override» on the 2 MB ceiling is too strong** (`attachments.ts` ~41-44, API-DIVERGENCE limits entry):
  `StorageProperties` is `@ConfigurationProperties(prefix = "storage")`, so relaxed binding lets an env var
  `STORAGE_MAXFILESIZEBYTES` override the literal; no deploy file in the backend sets it. Reword next time either is touched.
  In the same pass: `TaskaApi.ts` ~2371 and `attachments.ts` ~60 date the gateway's `@Max` «from backend PR #147 to
  `d2d9a55d`» — it ran until TAS-365 `e7b85fe0` (last pinned at `a0499412`). Cosmetic (release-reviewer, TAS-548).
- **`npm run contract:pins` exits 1 on `docs/contract/b2b/b2b-openapi.yaml`** (pinned `a0499412` on main since #145 merged 2026-12-01, `758f8fc6` before; develop's copy at
  `d2d9a55d` is +154/−17 from that pin, +23/−3 from `a0499412` — TAS-542's `b06d16ed`, `58c7440a`, `d7859a29`). Not in `check` or CI; the companies blueprint re-pin is TAS-537's (#145 moves it to
  `a0499412`, `d2d9a55d` is the next step). release-reviewer, TAS-548.
- ~~**Connected apps on native: one row per (app, company).**~~ — **closed by TAS-556** (revoke sends the row's `tenantId`) `SettingsConnectedAppsSection.tsx` ~54-100 keys rows by
  `appId` and Disconnect revokes in every company; key by `(appId, tenantId)` and send `?tenantId=` on revoke. The native
  PAT list includes company-bound tokens with `tenantId`, shown today without a company label (TAS-509's line).
- **`exchange()` sends `Accept: application/json` only** (`RestTaskaApi.ts` ~4058) while native answers its named
  refusals as problem+json; parsing works either way — name both once the stand is native. Low.
- **Token probes, not run** (need the owner's token): `POST upload-url` with `sizeBytes` 2097153 on an uploadable issue →
  expect 400 `OUT_OF_RANGE` with the service's sentence; `GET …/download-url` → an absolute presigned URL (proves
  issue-service is legacy — a native issue-service behind a classic gateway would break attachments outright).
- **`MockTaskaApi.test.ts` «archiving a project › keeps every read open, to every member» sits on the 5 s limit**:
  ~36 sequential mock calls at `wait()`'s 140 ms default latency (`MockTaskaApi.ts` ~977); 5079–5265 ms on an untouched
  `f9980a2` copy, so it times out under load regardless of change. Zero the latency in that test or raise its timeout
  (frontend-builder, TAS-548).

### Left by TAS-512 review (company plan and usage, build review of `994ec25`, 2026-11-05)

Non-blocking notes of the three roles (`docs/ai/reviews/TAS-512/`, git-ignored); the blockers and the cheap notes went
into the fix round.

- **develop moved past the pin** (`cb9a028c`: TAS-313 catalogue and TAS-314 subscriptions merged). Its
  `ListBillingPlans` lists only the latest published version of each code, so a company on an older version reads
  «This plan isn't in Taska's plan list.» and its owner sees no price — ask A43 is now required for the flag-on PR. Its
  `PlanVersion.kind` FREE | PAID answers A16: ~~`toPlanVersion` reads `kind`, the eligibility `isFreePlan` in
  `CreateCompanyScreen.tsx:128-131` (TAS-501) switches to it, the mock catalogue sends `kind`~~ — done in TAS-537; the
  mock catalogue still lists RETIRED rows (guard N1).
- **The quota and restriction sentences** on New issue, New project and attachments are not gated on a company: inert
  on the stand (`openapi.yml` has no `QUOTA_EXCEEDED`, `READ_ONLY` or `CAPABILITY_DISABLED`), but a legacy task limit
  (TAS-460) would speak of «its plan's limit» (guard N4, art-director 8).
- **`ForeignCompanyAnswerError` leaves no trace for a developer** — a `console.warn` with the requested and answered ids
  (guard N6). TAS-528's `TaskQuotaAnswerError` has the same gap, and a malformed 200 also loses its `X-Request-Id`.
- **A failed `/users/me` on Plan** (and General) shows the owner the non-owner page and lead with no ErrorNote (guard N7,
  release-reviewer L-6; TAS-504's pattern).
- ~~**The mock's TASK_LIFETIME breach counts archived projects' counters**~~ — answered by develop (archived projects are
  live: `retired_at IS NULL`), and the mock now checks archived before the counter (TAS-528).
- **A rename moves `Tenant.version`**, so the owner's subscription is re-read on General — by B4; asks A31 / A49 remove it
  (guard N9).
- **`.company-marker` duplicates `.admin-readonly`** (§5.8) with identical tokens — one shared class (art-director 6).
- **«From Dec 20, 12:23: Team · version 2, €20 a month»** puts two colons together — reword when §4.40 is next opened
  (art-director 7).
- **Without A49** a plan change on the server shows only after a Tenant re-read, a refused write, a boundary or a reload
  (release-reviewer residual).
- **`e2e/companies-tabs.spec.ts:272` flaked once** in the fix round's first gate (desktop: a modifier click in the
  switcher popover opened no new page within 30 s; 30/30 alone). Not the popover animation (Playwright waits for the
  element to settle; the link doesn't move): more likely a slow `inCompany` under full-gate load eating the 30 s budget;
  50/50 on head and base (release-reviewer wave 2). The fix round's gate also timed out once each in
  `issue-types.spec.ts:580` and `notification-preferences.spec.ts:259` while a reviewer's Playwright ran in parallel —
  90/90 alone.
- **A focus-return or invalidation re-read of a failed Plan read** still unmounts its note and «Try again» and drops focus
  to `<body>` (the freeze covers only Try again's own re-read, `SettingsPlanSection.tsx` `drawn()`): draw a read's last
  failure while it re-reads without data, or refocus when its box returns (release-reviewer wave 2, low 1).
- **Scroll-to-submit ignores where focus is**: Enter in Summary at a refusal scrolls the focused field out of the modal
  body (scrollTop 65 at 1440×810, 381 at 320×568) — §4.40 says only when focus stays on the submit; scroll only when
  the submit has focus (release-reviewer wave 2, low 2).

### Left by TAS-522 pre-build (the company admin zone, 2026-11-05)

From the art-director ruling (`docs/ai/reviews/TAS-522/`, git-ignored).

- ~~**Phones have no menu path into the Company zone**~~ — **closed 2026-11-05**: the owner chose «Да, добавить»; «Manage company» is the profile menu's second row below 768 (`9a7f6a3`, DESIGN.md §4.16, §5.10). Was (B7, N3): below 768 the switcher is not drawn and the story
  forbids a profile-menu entry, so a member who is neither admin nor owner reaches Members only by address — before
  TAS-522 it was Settings › Company. Put to the owner: keep «no profile-menu entry» on phones, or «Manage company» in
  the profile menu below 768 only, where the switcher is missing (the reason «Switch company» lives there).
- **Two hover fills in the switcher popover**: company rows `--surface-3`, footer rows `--surface-2` (1.14:1 light /
  1.04:1 dark on `--surface`); §4.13 makes `-3` the hover on a `--surface` plane — fix in the shared
  `.user-profile-link` with §4.16 and §4.34 together (art-director N1).
- **«Back to projects» is clipped in the Company strip** (18 at 390, 88 at 320) — accepted under §5.8; the fix is the
  strip scroll indication already listed for every strip (art-director N2).

### Left by TAS-522 review (the company admin zone, build review of `ce82362`, 2026-11-05)

Non-blocking notes (`docs/ai/reviews/TAS-522/`, git-ignored).

- **Unprefixed addresses lose their hash**: `CompanyGate.tsx` `ResolveCompanyAddress` builds the path from pathname and
  search only, so `/settings/plan?y=2#h` lands on `/c/…/company/plan?y=2` (also `/settings/*` before TAS-522); prefixed
  old addresses keep it. Add `${location.hash}` and one unit case (release-reviewer 1, builder).
- **`focusHeading` stays in the history entry**: a reload or Back/Forward into the «Manage company» entry focuses the
  zone's h1 again; harmless (CompaniesScreen does the same) — consume the flag on arrival if it ever matters
  (release-reviewer 2).
- **A lost leave answer, then «Back to projects» within 20 s** draws the left company's projects from cache (Projects
  inside `STALE_TIME_MS` reads nothing, so «no longer a member» is not met until the next read). Predates TAS-522; the
  switcher path made it reachable in e2e (builder, release-reviewer).
- **Profile-menu rows are 32.7 on touch widths** (§4.16, §7): Switch company, Manage company (below 768), Settings, Log
  out — 258 × 32.7 at 390 and 820, while the switcher's rows and footer are 44 at ≤820. One rule for every row of
  `.user-profile-actions` at ≤820 (`min-height:44`, as `.company-switcher-footer .user-profile-link`), never one row
  alone; menu 314.1 → 359.4 at 390 (bottom 408.9, fits 320×568), 279.4 → 313.4 at 768–820. Changes the 768–820 menu the
  owner froze — needs the owner's word (art-director, TAS-522 phone-row build review, ruling a).
- **The cold load of the bare `/c/{id}/company` has no e2e** since the phone helper moved to the profile menu (the index
  redirect is unit-tested at `CompanyScreen.test.tsx:103`): one `goto(companyPath(COMPANY.northwind, "/company"))` with URL
  and heading assertions in the AC3 test of `e2e/companies-zone.spec.ts` (release-reviewer, phone-row review 3).
- **The comment beside the 768 rule in `styles.css`** («at any width one of the two is there») is false on the board at
  ≥768, where neither the switcher nor the menu row draws — say «in the shared bar» (release-reviewer, phone-row
  review 2).

### Left by TAS-524 pre-build (the company Activity section, a contract proposed on TAS-523, 2026-11-05)

From the api-contract-guard design and the art-director ruling (`docs/ai/reviews/TAS-524/`, git-ignored). The wire
shape went to TAS-523 as a comment («Предложение фронта, версия 2»).

- **A non-owner admin sees no «Activity» in the rail** until Members has been opened in the tab (the role comes only
  from the cached members list or `Tenant.ownerId`); the address works. No probe read — ask A26 (TAS-338) removes it
  (art-director N2, guard residual).
- **Keyset paging can miss a record committed late with an earlier `createdAt`**; «Start again from the newest» shows it.
  The backend narrows it by stamping at the last statement (guard N2).
- **Activity kinds and their English labels belong in ask A28** (B2B dictionaries in `/meta`), so a new kind gets a
  label and a filter option without a frontend release (guard N3).
- **A demoted admin's next Activity read could close the company** instead of drawing 403 while develop's
  stale-membership-generation refusals stand (asks A17/A18) (guard residual).
- **Seconds on hover**: a `title` on the record's `<time>` with the full local time to the second would separate two
  actions in the same minute for pointer users (art-director N3, optional).

### Left by TAS-524 review (the company Activity section, build review of `9974691`, 2026-11-05)

Non-blocking notes of the three roles (`docs/ai/reviews/TAS-524/`, git-ignored); the blockers and the cheap notes went
into the fix round.

- **An empty appended page loses focus**: a «Show more» answered `{items: [], nextCursor: null}` replaces the focused
  button with «No older activity.», focus falls to `<body>` and nothing is spoken (`CompanyActivitySection.tsx`); the
  mock never hands out such a cursor, a backend that returns one for every full page would. Announce the end sentence
  and focus the h1 (release-reviewer N3).
- **Two ring shapes in one filter row**: the shared §5.8 `.admin-filter-chip-open` has no radius, so the kind chip's
  open half rings square beside the author label's round ring — `.admin-filter-chip-open { border-radius: 20px 0 0
  20px }`, `.admin-filter-chip-remove { border-radius: 0 20px 20px 0 }`, on Audit and Activity at once (art-director N2).
- **«By Someone» / «By A Taska administrator» chips name nobody**: two nameless authors give identical chips; when the
  {A} chain ends in a fallback word, show `shortKey` of the id in mono (art-director N3).
- **Two scrollers at 320×568 in the Company zone** (and Settings): the document scrolls (659 on Activity, 611 General,
  1139 Members) on top of the inner `.settings-plane` scroller (404). Pre-existing on the area recipe, found on TAS-524
  (art-director).
- **The mapper reads only `createdAt`**: if the backend ships the draft's `occurredAt`, every row reads «Time unknown» —
  check the shape when TAS-523 is picked up (guard N3).
- **A re-read that overlaps «Show more» still drops the appended pages** (R-1a): «Show more» in flight while a heal or
  re-entry's own re-read is out (or pressed while it is) — 100 → 50, focus to body, silent; the window is one request's
  latency. Fix: `hasPagesRef` also true while a continuation is busy, and «Show more» inert (aria-disabled + data-busy)
  while the first page is fetching — the second half needs art-director and a §4.41 sentence (api-contract-guard
  re-verdict 2).
- **The Activity section's §6 focus heal is unpinned**: no test fails when the heal is narrowed to «no rows» or the
  focus re-read is turned off; add the guard's P1 (cached rows, failed refresh, tab return → 1 read, notice gone) and P3
  (failed first page, tab return → 1 read) as tests; the test named «re-reads a failed first page» checks only success
  (api-contract-guard re-verdict 2).
- **`companyActivityOptions`' `refetchOnReconnect` / `refetchOnWindowFocus` are dead for the section** (its useQuery
  overrides both); say so in the comment or drop them (api-contract-guard re-verdict 2).

### Left by TAS-527 build (account password, email and recovery, 2026-11-11)

Rulings in `docs/ai/reviews/TAS-527-*.md` (git-ignored); divergence in `API-DIVERGENCE.md` «TAS-527».

- **«Wrong current password» and «address in use» sentences** — not delivered until the contract names a code (A98, A100).
- **B2B `/invite` hint** follows the legacy accept route's policy (8 + uppercase, digit, symbol) while TAS-527's forms say 12;
  unify under A102, and switch when `acceptTenantInvitation` is built (guard Q8).
- **Referrer** — the recovery and invitation links' tokens are in the address while `index.html` loads its assets, so they
  go out as `Referer` to the Pages host; add `<meta name="referrer" content="strict-origin">` (guard F8).
- **Pages landing `reset-password/`** — needed only for the flag-on deploy (precedent `scripts/callbackLanding.ts`; guard F9).
- **An account whose companies are all closed** can't reach Settings › Account; recovery from sign-in is its only route
  (art-director N4).
- **`/reset-password` can't give a password manager the account name** (no preview route; art-director N5).
- **§5.9 Name form Cancel hit area is 42, not 44** — the same `::before` inset issue TAS-527 fixed with −8.5 for its own
  compact buttons.
- **`/invite`'s «Forgot your password?» ghost** is not covered by e2e.
- **The hash-mode recovery link and capture** are unit-tested only (no hash-mode B2B e2e server).
- **A lost-answer reset retried with the same key** may meet a spent token on a real server and say the link no longer works
  after the reset took (backend A108; optional copy for that case).
- **`/login` flashes «Sign in | Accept invite»** until `GET /auth/methods` answers (166 ms on a cold load), and again after a
  reset because `queryClient.removeQueries()` clears the cached methods — TAS-426's tabs (art-director, TAS-527 re-review).

### Left by TAS-513 pre-build and build (hosted checkout, B2B blueprint `43d6c89d`, 2026-11-11)

Rulings in `docs/ai/reviews/TAS-513-*.md` (git-ignored); the divergence entries are in `API-DIVERGENCE.md` «TAS-513».

- **Re-vendor the gateway `openapi.yml`**: develop gained ~275 lines since `758f8fc6`, among them a real
  `GET /tenants/{t}/capabilities` (TAS-497, `billing.pay`). A contract pass of its own, not TAS-513
  (api-contract-guard §0).
- **No billing-profile endpoint** (TAS-356): the buyer's details for an invoice have no read or write in the
  blueprint. TAS-514 (documents and the buyer form) needs it or ask A53's answer.
- **TAS-514 wires invoice lines, buyer, seller and documents** into the invoice page: the mapper drops them today, so
  the page has no «Items». Ruled at build review 2026-11-11: both roles keep them out until TAS-514; then read
  `lines[]` (maxItems 100) every field optional.
- **The invoice period is not on the wire**: `period_starts_at` / `period_ends_at` exist in billing-service
  (`0003-invoices.sql:21`) but not in the blueprint or the proto, so neither the list nor the invoice says which period
  an invoice pays for (TAS-514, backend ask).
- **RENEWAL and PLAN_CHANGE creation by the owner**: the UI pays only invoices the server issued; who issues a
  plan change, and whether the owner ever calls `createInvoice`, waits for A53 and TAS-514.
- **Stripe and the `#` fragment**: whether `success_url` keeps `#/billing/return` is unverified — one sandbox probe
  before the flag-on PR; if it drops it, A54 (per-checkout return URL) becomes blocking.
- **A payment returned on another device** has no attempt record to route by; Billing shows its state, the return
  screen says «We can't find a payment started in this browser». Accepted; removal is A54.
- **A `getCheckout` failure other than not-found never surfaces its request id** (`companyBilling.ts:418-448`): the
  block keeps «Confirming» and the reads go on. Needs a ruled `ErrorNote` under the block (api-contract-guard F8).
- **Records that reached the provider accumulate until sign-out** when their invoices are never read again: the
  return screen's «several» list grows, and `/billing/cancel` marks only the newest. They close on an invoice read as
  PAID/EXPIRED/VOID and on the company opening; A54 removes the guesswork (api-contract-guard).
- **Voice in two §4.52 lines** (Billing — §4.41 on its branch; art-director, optional): «We’re confirming this payment with the bank.» →
  «Taska is confirming…», «We can’t find a payment…» → «Taska can’t find…». Kept as built in TAS-513.
- **The list does not re-read while a row reads `confirming`**: only the invoice page polls; the row updates on the
  next visit or reload (release-reviewer, by design until A57 + A58 give the list one read).
- **bfcache restore of the invoice page has component tests only**: Playwright's Chromium gives a fresh `back_forward`
  load even with the cache allowed; check once in Safari / iOS when the flag goes on (release-reviewer).
- **Three TAS-513 fixes have tests that cannot fail** (api-contract-guard re-verdict, each fix reverted alone): F1
  (`IDEMPOTENCY_CONFLICT` re-reads) has no screen test — the guard's P3 probe has the shape; F5's test
  (`CompanyBillingSection.test.tsx:334`) passes through the watch's own poll — also assert the redirect's `go` was never
  called; F7's (`CompanySetupScreen.test.tsx:232`) never opens the race — answer `me` before `getTenant`.
- **`BillingRequests.test.tsx` does not pin the watch tick** (2 reads per tick) **or the card with a record**
  (`getInvoice ∥ getCheckout`, not waiting for the list) (api-contract-guard).
- **Focus falls to `<body>` when Pay disappears for «already in progress»** (409 `INVALID_STATE` or
  `IDEMPOTENCY_CONFLICT`): the state is announced, but the keyboard user loses their place — focus the state block or
  the `h1` when it appears (release-reviewer N-a, pre-existing on the first build).
- **The Back check is per document** (`loadedByHistory()`, `companyBilling.ts`): in a page loaded by Back, the first
  click into an invoice marks it left; the list's word after Back is `confirming` on a fresh load and `unpaid` on a
  bfcache restore. Wording only (release-reviewer L1).
- **Flaky in CI: `SettingsConnectedAppsSection.test.tsx` «selects the text and says how to copy it when the clipboard
  refuses Claude's»** (TAS-414): on PR #134's first run `window.getSelection()?.toString()` read `''` instead of the MCP
  URL (`:285`); green on the rerun of the same commit and in every local gate. jsdom selection after a stubbed
  `navigator` — make the assertion wait (`await waitFor`) or assert the select call instead (found 2026-11-11).

### Left by TAS-515 build (plan change, renewal, autopay off, 2026-11-11)

Rulings in `docs/ai/reviews/TAS-515-*.md` (git-ignored); divergence in `API-DIVERGENCE.md` «TAS-515».

- ~~**«Turn on» automatic payments**~~ — [TAS-621](https://jira.ozero.dev/browse/TAS-621) tracks verification of
  the payment method and terms version source before implementing explicit consent (A67, TAS-355).
- **An AFTER_PAYMENT change is invisible after a reload** (A63): Plan shows no Pending change, and a new selection can
  supersede it unnoticed.
- ~~The renewal row is hidden when renewal is on but the paid period has ended~~ — **ruled at build review**: keep it
  hidden; Plan reads no invoices, and the §4.39 block already says it with «See Billing».
- **No request-budget pin for opening «Change plan»** (+1 `getSubscription`) in `BillingRequests.test.tsx`.
- **Pending changes and open intents are module-level, keyed by the company session**: re-entering the company drops
  them (a lost answer then needs a fresh press with a new key).
- **The mock's renewal calendar issues a RENEWAL for Initech at clock offsets of 25–32 days**: future specs using those
  offsets will see an extra invoice.
- **A paid NEXT_PERIOD change superseded by a later AFTER_PAYMENT selection** is forfeited without a refund on develop
  (`window()` supersedes every GRANTED period on settlement); the UI can't warn — whether a schedule is paid isn't on
  the wire (A76, A63).
- **An in-session pending AFTER_PAYMENT change can't be withdrawn** from the dialog (develop allows it by choosing the
  current plan, SPC 167, 221): pass the pending change into `planChoices` (api-contract-guard L-7).
- **The vendored gateway `openapi.yml` is one route behind** develop (`GET /tenants/{tenantId}/capabilities`) — fold into
  the re-vendor line above.
- **Withdrawal copy refinements** (art-director re-verdict, non-blocking): pre-confirm «The change to {scheduled} from
  {date} is dropped, and {Company} stays on {current}. If that change is already paid for, it can't be dropped: it still
  starts on that date.»; without a date, no second sentence; after a paid withdrawal, for the rest of the session the
  Scheduled row's third line «It's already paid for, so it starts on that date.» (after a reload unknowable, A76).
- **Re-buy Pending row copy** (art-director): on a re-buy of the current plan under PAYMENT_EXPIRED, «Starts a new month
  once invoice {number} is paid. Until then, {Company} stays read-only.» instead of «…stays on {current}» naming the
  same plan.

### Left by TAS-514 pre-build (wire invoices, documents, refunds, 2026-11-11)

Rulings in `docs/ai/reviews/TAS-514-*.md` (git-ignored); divergence in `API-DIVERGENCE.md` «TAS-514».

- ~~**Billing details editor** (A77)~~ — [TAS-619](https://jira.ozero.dev/browse/TAS-619). TAS-356 supplies the buyer
  profile. The editor opens within Billing so the invoice route and the issued snapshot remain independent.
- **«Pay by bank transfer instead»** on a PSP invoice — not offered (A78); the art-director's B13 page and the §4.40
  «Pay by» choice wait for it.
- **Re-vendor the gateway `openapi.yml`** — now needed: TAS-514 calls `GET …/tenants/{tenantId}/capabilities`, which the
  vendored snapshot (`758f8fc6`) lacks (api-contract-guard F7); fold into the re-vendor line above.
- **Duplicate payments between arrival and an admin's record** — the owner sees nothing until a platform admin records
  the bank statement, so payers may send twice (ends as a DUPLICATE_PAYMENT return) until A80.

### Left by TAS-514 build (2026-11-11)

Build reviews in `docs/ai/reviews/TAS-514-*-build.md`, `TAS-514-release-reviewer-wave1.md`, fix-round decisions in
`TAS-514-fix-round-decisions.md` (git-ignored).

- **A closed or cancelled creation's refund is invisible** — its session is refused (A2+), so D216's return and any other
  money returned for a creation that never opened is not shown to anyone in the UI.
- **A bank-paid month's start date** is not shown (A82): D247's «new month from the confirmation» shows only through
  Plan's Paid until.
- **Clipboard failure selects the spaced IBAN** — the selection is the print form with spaces while Copy copies the
  electronic form; a bank form with `maxlength=34` may reject a pasted selection (release-reviewer N1, art-director N2).
- **The card's refunds read** — a failed `listRefunds` on the never-opened card is silent, and a return to the tab
  re-reads the invoices but not the refunds (release-reviewer N5).
- **Silent failures lose their request id** — the capabilities read (`companyBilling.ts` durations) and the card's
  refunds read drop the `requestId` when they fail quietly by design (api-contract-guard).
- **Layout, accepted** — at 320 the card's «Invoice {number} · {amount} · Bank transfer» wraps mid-phrase; the Refunds
  amount column sits ~6 px off the Invoices column at 1440 (separate lists).
- **No automated guard for mock strings in the REST bundle** — checked by hand per story; a `npm run check` step that
  builds REST and greps the fixtures would make it permanent (api-contract-guard G5).
- **INITIAL's «Taska issues a new invoice»** doesn't carry «only until {Company} closes»; the next sentence about closing
  mostly covers it (api-contract-guard N3, accepted).
- **The matched card's lead** — §4.37's fixed «If it isn’t paid by {deadline}, it closes automatically.» sits right above
  «Your bank transfer has been matched.» (shared with TAS-513's PSP card; art-director).
- ~~**Dead class** `company-bank-reference`~~ — removed in TAS-516 (`018f3f3`).
- **The open wire state with `remaining` = 0** has never been drawn in a browser (the mock can't produce it; unit tests
  only) — one look on the stand if the backend serves it.
- ~~**The mock returns a timely full payment confirmed after expiry**~~ — fixed in TAS-516 (`f58b228`), with the 12 + 8
  case tested.

### Left by TAS-516 pre-build (owner refund requests, disputes, 2026-11-11)

**TAS-620 update.** The owner request below was deferred at the time of TAS-516. The gateway now supports
a full subscription refund request by invoice, including invoices settled across several payments.
See DESIGN §4.52 and the TAS-620 contract notes for the implementation.

Rulings in `docs/ai/reviews/TAS-516-*.md` (git-ignored); divergence in `API-DIVERGENCE.md` «TAS-516».

- ~~**The owner's refund request**~~ — [TAS-620](https://jira.ozero.dev/browse/TAS-620) tracks full subscription
  refunds. TAS-358 now accepts an invoice ID or a payment ID (A83, A89, A90). Delivered by
  PR #187.
- **Dispute rows name no invoice or amount** (A91); when `Dispute.invoiceId` / `amount` land, line 1 becomes «Invoice
  {number}» as a link and the grid gains an amount column (art-director N4).
- **A WIRE refund waiting for bank details** says nothing yet (no owner state, A87; art-director N2).
- **The mock ignores an already-paid future period on revocation** — an early renewal's period never starts later on the
  mock (simplification).
- **The card's late-payment line** silently drops when its refunds read fails (unchanged since TAS-514).
- **« · » after an undated segment** sits inside it («Bank transfer ·»), so in principle the dot could open a new line; it
  can't today (the method opens the line and fits 233 px at 320). A no-break space before «·» would make it hold for any
  text (art-director, optional).
- **`MOCK_SERVER_KEY` is copied into `e2e/companiesFixtures.ts`** — a future v10 bump that misses the copy would make
  helpers read `{}` and «0 checkouts» assertions pass for the wrong reason; pin the two with one assertion
  (release-reviewer).

### Left by TAS-467 (the way from Create account to the invitation token form, 2026-11-20)

- **Back from /invite lands on /login's Sign in tab, not Create account**, focus on `<body>`, the 500 ms
  entrance replays: tabs are not in the address (existing for every tab). Later: write the tab into /login's
  history entry before the push and treat a history return as a continuation of the card (art-director N1).
- **At ≤390 the §7 ring of «enter your invitation token» crosses the first line's descenders** and touches
  «or» and the full stop — a 2px ring at offset 2 on an inline 11.5/1.45 link. Accepted; no §7 ring exception;
  decide together with «create an access token» if ever fixed (art-director N2).
- **The token field's hint says «Open the link in your invitation email — it fills this in.»** — the wrong
  instruction for someone who came from Create account because the link would not open; the field already
  takes a whole pasted link (§4.27). A §4.27 copy change, e.g. «Paste the link from your invitation email, or
  just its token.» (art-director N3).
- **Comments still say the stand has sign-up off**: `src/screens/LoginScreen.tsx` (doc comment «the stand
  today»), `src/screens/LoginScreen.test.tsx` header («the stand's answer»), `src/api/TaskaApi.ts` (dated
  2026-10-27, true as history). The stand answered `{"signupEnabled":true,"providers":[]}` on 2026-11-20
  (`7dad4ba6-a978-44e8-a339-6671b997ddb8`); TAS-467 fixed only the e2e and mock-fixture comments it touched
  (frontend-builder).
- ~~**`SettingsCompanySection.test.tsx` «the 200 keeps the modal in flight…» flaked once under load**~~ — the same flake as the struck line above, fixed in TAS-537 (now `src/screens/company/CompanyGeneralSection.test.tsx:585`); in the
  TAS-467 gate (2026-11-20, an art-director run beside it): `routeState` was `null` at line 585. 36/36 three
  times alone, 3192/3192 in the full unit re-run. Watch for a repeat.
- **Three TAS-467 paths no test pins** (release-reviewer N2): the held-link guard in LoginScreen's in-place
  `enterToken` arrival branch (runs only in the unit harness — both route trees mount the screen fresh on
  /invite; removing it fails nothing), the link on the companies (B2B) e2e server (checked by hand), and
  `.auth-hint-link`'s `nowrap`. One unit case (held link + arrival without remount → New password) and one
  companies case close the first two.
- **The hint link drops `from`** (release-reviewer N3): sent to /login by an expired session → «enter your
  invitation token» → Sign in on /invite lands on `/projects`, not the remembered page. Unlikely; activation
  drops `from` the same way. Fix: pass `from` into `SignupPanel` and carry it in the Link's state.
- **Name and Email typed on Create account are lost when the link is taken** — the screen remounts on /invite
  and Back remounts /login (release-reviewer residual). Same root as «Back lands on Sign in» above.

### Left by TAS-537's merge of main into this branch (TAS-414's focus ring meets the company zone, 2026-11-20)

- **«Manage company» focuses the zone's heading with a plain `focus()`** (the browser's own ring heuristic), while a
  section change inside the area uses TAS-414's `focus({ focusVisible: !lastInputWasPointer })`. Using TAS-414's form for
  the arrival too would ring after a click: its tracker lives in the area and attaches after mount, so a press made
  before the area existed (Projects → «Manage company», the phone profile menu, the paused screen's link) is never seen
  and reads as a key (measured in jsdom by frontend-builder). A module-scope tracker fixes both and was prototyped; it
  changes how TAS-414's tracker works, so it is art-director's call. Pin the chosen form with a test asserting no ring
  after a pointer press on «Manage company» from Projects; WebKit's ring needs a browser check (every Playwright
  project is Chromium). The same plain `focus()` also serves in-zone arrivals the tracker *does* see —
  on the stacked billing branches, Billing → invoice and invoice → replacement invoice stay in one section, so a tap
  there rings the heading in WebKit (release-reviewer, TAS-537 round 2); a «seen a press since mount» ref, or the
  module-scope tracker, covers those too.

### Left by TAS-537 (companies build against develop `a0499412`, blueprint re-pinned, 2026-11-20)

The pre-build pass and the asks reconciliation (`docs/ai/reviews/TAS-537/`, git-ignored; the asks in
`docs/ai/B2B-ASKS.md`). Each line waits for the switch-on pass unless it says otherwise.

- **`Tenant.membership` is not read.** listTenants and a member's getTenant carry it (A1, A26 answered), but rename,
  pause, resume, cancel and transfer answer without it, and `applyTenant` (`src/screens/company/CompanyGeneralSection.tsx`) and
  `learnTenant` (`webSession.ts`) replace the cached company wholesale — reading it first needs a merge rule that keeps
  the row's membership. Then General and Plan can gate on `membership.isOwner` instead of `/users/me`, which removes
  «A failed `/users/me` on Plan» above; drawing the role in the picker is art-director's call (guard C, N2).
- **Trusted-mode `message` is often the code itself** (`UNAVAILABLE`, `POLICY_NOT_CONFIGURED`): it is printed as the
  server's words under «couldn't confirm», and a 503 `POLICY_NOT_CONFIGURED` — a definite refusal — reads as a lost
  answer worth retrying (guard N1).
- **Every 200 `Tenant` on General also re-reads `listTenants`**, though the answer is already upserted (guard N2).
- **A content read under a pause or block with the read flag off** answers 403 `READ_ONLY` with the reason on develop
  (`tenant-service/RESTRICTIONS.md`, A2c «answered differently»), while the «content closed» mark keys on
  `CAPABILITY_DISABLED`. Unreachable while `READ_WHILE_RESTRICTED` keeps its default `true`; decide in the switch-on PR.
- **The mock, where develop differs and nothing reaches it yet:** an `AWAITING_PAYMENT` company's commands answer 409
  `INVALID_STATE` where `requireWorking` answers 409 `PAYMENT_PENDING` with `PENDING_FIRST_PAYMENT`; rename's 400 still
  carries `violations`; credential refusals answer `TENANT_MISMATCH` / `MEMBERSHIP_INACTIVE` where trusted-mode develop
  answers 403 `SCOPE_DENIED` (A127); pause's 422 `CONFIRMATION_REQUIRED`, 401 `TOKEN_REVOKED` and 503
  `POLICY_NOT_CONFIGURED` are not modelled. `src/screens/company/CompanyGeneralSection.test.tsx` still drives resume-under-block with the
  blueprint's `READ_ONLY` shape (develop's shape is covered in `companyGeneralText.test.ts`).
- **Ask numbering:** two different asks carry «A17» (TAS-310 comment 14150, creation rate limit; TAS-312 comment 14154,
  the one the record means); A28 and A105 exist only in branch docs (TAS-524, TAS-527), never in Jira; A117–A119 were
  never used. `docs/ai/B2B-ASKS.md` lists them; new asks continue from A133.
- ~~**When the B2B PRs reach main**~~ — done in the 2026-12-01 merge train: the stale rows were dropped and Billing became §4.52 (release-reviewer, merge review): the TAS-513 stack carries stale «To Do» ledger rows
  for TAS-527/528/529/530 that #138–#140 carry newer versions of elsewhere in the table — git may keep both; DESIGN.md
  §4.41 is used by both TAS-513 (Billing) and TAS-524 (Activity), and §4.42 by TAS-527 — renumber on the meeting.
- ~~**DESIGN.md §4.39's table names only `READ_ONLY` for the block and dispute sentences**~~ — aligned in TAS-537 under
  the rule above the table (`READ_ONLY` or `CAPABILITY_DISABLED` with non-empty reasons → the reason's phrase); art-director
  to confirm at its next pass over §4.39. A132 would remove the branch.
- **If the catalogue's REST (TAS-536) ships without `PlanVersion.kind`, no plan is free** — no default, every plan with
  the paid note: the switch-on probe checks `kind` on the wire (api-contract-guard build review).
- **Companies mock: an upload over 2 MB gets classic's fixed `OUT_OF_RANGE` ceiling** (TAS-548's store rule, reached after
  `MockTenantServer.meetQuota`), while on the native profile the limit is the plan's `max_attachment_bytes` (`TaskaApi.ts`
  ~2391). Nobody reaches it today — the panel refuses an over-size file in its own words first. Settle in the switch-on
  pass (TAS-537). release-reviewer N3 on the #145 merge, 2026-12-01.
- **The flag-off bundle carries the companies screens.** `App.tsx` imports the Company zone's sections (General, Members,
  Plan, Activity, and each later companies screen) statically, and `tenantsEnabled` is read at runtime
  (`companies !== null`), so the stand's build ships code and CSS no route reaches. Nothing a user sees changes; only the
  main chunk grows. A lazy import of the companies route tree (or a build-time `if (import.meta.env…)` around it) removes
  it. release-reviewer N1 on the #133 merge, 2026-12-01 (merge train).

### Left by TAS-505 pre-build (the company work export, 2026-11-20)

Non-blocking notes from the pre-build verdicts (`docs/ai/reviews/TAS-505/`, git-ignored) and the residuals the build
accepts on purpose. Backend asks A180–A189 are on [TAS-372](https://jira.ozero.dev/browse/TAS-372) (comment 15121), A181
also on [TAS-497](https://jira.ozero.dev/browse/TAS-497) (15122); API-DIVERGENCE «TAS-505».

- **The strip does not show that it scrolls, now with up to six sections** (Company after the sibling merges: 652 wide;
  a seventh, TAS-506, 784): the current item lands flush against the strip's edge and reads as the last one. Smallest
  fix `scroll-padding-inline:12px` on `.area-rail` in strip mode, so `scrollIntoView` leaves a peek of the next item —
  a shared §5.8 change for Admin, Settings and Company, with the existing strip-scroll entries above (art-director N1).
- **The archive is held whole in memory** (the download is a bearer-header fetch): an export with attachments can reach
  gigabytes and kill the tab; the UI's only answer is «The archive didn't finish downloading.» Removal: ask A188(b), a
  single-use download ticket so the browser streams to disk (art-director N2, api-contract-guard N1).
- **The §4.37 poll window (5 minutes) may be short for a large company** — «Check again» covers it; the numbers may be
  tuned without a design change (art-director N3).
- **A lost 202 followed by a reload leaves an invisible export**, and the next press makes a second one: the
  Idempotency-Key is deliberately not persisted (a duplicate is a wasted build, not a second company). Removal: ask A182
  (api-contract-guard N2).
- **Develop's content-closed refusal is `READ_ONLY` + one reason**, which the session layer does not take as the
  «content closed» mark (A2c / A35, TAS-537's to reconcile); the export section's own lines classify it by reasons and
  are right either way.
- **From release-reviewer wave 1 on `b4acfdc`** (2026-11-30, `docs/ai/reviews/TAS-505/`), not taken into the fix round:
  - `eitherSignal` leaves one listener per download on the epoch signal until the epoch moves.
  - Cancel pressed during the follow-up read after a refused download is ignored: the outcome is «refused», not
    «cancelled».
  - The «server words» on an unanswered start or download are client strings («Failed to fetch», «The answer held no
    export.»).
  - «Check again» silently does nothing while another read is out.
  - Company names with combining marks (NFD) become «-» in the archive's file name (`\p{M}` is not allowed).
- **From the build verdicts on `d5cffa1`** (2026-11-30, `docs/ai/reviews/TAS-505/`), not taken into fix round 2:
  - A download in flight when the export expires loses its Cancel and progress line (READY's row unmounts); it carries on
    and «The archive was downloaded.» is said once, but there is no visible trace or way to cancel meanwhile
    (art-director).
  - The «Check again» ghost label sits 11 right of the column edge at rest — the shared ghost recipe (art-director).
  - The Request ID breaks across two lines at 292 inside ErrorNote and ApiNotice — the shared §5.6 row (art-director).
  - Focus moved to the status line plus the hidden status saying the same outcome may be spoken twice — revisit if
    screen-reader testing shows one interrupting the other (art-director).
  - The 404 that forgets the record shows no request id; undeployed routes also answer 404 `NOT_FOUND`, so the id is the
    only trace — beside «No longer available.», placement for art-director (api-contract-guard).
  - A new in-progress state from the backend stops polling and offers Start; no dictionary carries `ExportState` — fold
    into A182's answer (api-contract-guard).
  - The mock's id check accepts lowercase UUIDs only (`MockTenantServer.ts:587`), the client any case — harmless while
    the mock issues lowercase (api-contract-guard).
  - §4.1's `.58` recipe (opacity on the whole button) also dims the focus ring on focusable `aria-disabled` controls —
    §4.27, §5.8 «Send new link», §4.46 (ring to `--bg` 2.60 light / 2.42 dark at .58); a colour-fade alternative that keeps the
    ring full would change all of them at once (art-director, re-verdict on `58acf7c`).
  - While a picked-up start is being read the attachments checkbox was changeable — fixed in the B2 round; the guard's
    note is kept here only as the record (api-contract-guard follow-up on `58acf7c`).
  - Focus on a copy-id inside a closed or denied slot notice (under the status line) is still lost when a return-to-tab
    read answers and clears the slot: the slot changes through `setSlot`, not `setPhase`, so the round-3 focus rule does not
    see it (frontend-builder, fix round 3).
  - On «Try again» success the status line and then the h1 may both take focus in one commit (the `setPhase` bump and the
    heading bump); it ends on the h1 as §4.46 says, a screen reader may briefly start on the status line (frontend-builder,
    fix round 3); confirmed by art-director (`focusin`: status line, then h1). Smallest fix: `retry()` sets a ref while its
    read is out and `setPhase` skips the read-refusal clause while it is set.
- **The company strip's current pill stops flush at the viewport edge** when scrolled into view (Activity at 390 and 320,
  Export at 320), its rounded corner touching the screen edge — as §5.10 already accepted for Activity alone.
  `scroll-padding-inline: 12px` on the strip (its own inner padding) would leave a 12px gap. Optional (art-director note 1
  on the #150 merge, 2026-12-01). With Billing the strip reaches 652 at 320.

### Left by TAS-508 build (account deletion, B2B blueprint `758f8fc6` = develop `d2d9a55d` for these routes, 2026-11-30)

Rulings in `docs/ai/reviews/TAS-508/*.md` (git-ignored); divergence in `API-DIVERGENCE.md` «TAS-508»; design §4.47.

- **Sibling tabs after a deletion** land on `/login` with «Your session expired. Sign in to continue.» — say «signed out
  because your account is being deleted» there needs a data-carrying signal beside `taska.webSession` (art-director N2).
- **TAS-527's email and password rows have no door outside a company**, the gap `/delete-account` closes for deletion
  (api-contract-guard B2, art-director N5).
- **The code step's acknowledgement row** is 44 at ≤820 in CSS but no e2e probes it; only the blocked state's targets are probed.
- **A lost deletion stays open for the life of the document** (any later unrepairable 401 lands on «couldn't confirm»);
  revisit when A153 or A154 is answered.
- **Telegram for the code** waits for A152 (a channels read); **the financial-documents contact** for A158.
- **The «couldn't confirm» page carries no request id** — the deletion's last answered request id is what support would need
  (api-contract-guard build note 1); add it as the page's reference line.
- **No mock hook applies a deletion and then answers 5xx** — the «unknown but landed» branch is covered by unit tests only
  (api-contract-guard NB1, optional part).
- **«The server could not be reached» heads answered 408/5xx too** — the cause is wrong when the gateway did answer (its words
  and id sit under it); art-director's call on «Taska couldn't confirm the result, so…» for the answered case (guard re-verdict
  note 1).
- **A sibling tab signing in as another account mid-deletion** — `/account-deleted` signs out the shared record, which is then the
  other account's; sign out only if `currentAccountId()` still names the sender (guard re-verdict note 3, rare).
- **TAS-527's email and password commands draw a 5xx as «not changed»** — the same deadline → 503 mapping (A160) makes that
  unknown; reversible, so lower stakes (guard re-verdict note 2).
- **Account deletion leaves no Activity entry.** The mock's deletion removes the person's memberships through
  `removeMembership` and writes nothing to the company's activity log; the contract proposed on TAS-523 has no kind for an
  account deleted or a member removed by it. Settle with TAS-523 / the backend (frontend-builder, TAS-508 merge, 2026-12-01).
- **A deleted account's exports stay in the companies mock's `state.exports`** — unreachable (every route needs that
  person's session) but never removed. Mock only (frontend-builder, TAS-508 merge).
- **`CompanyExportSection.test.tsx` «a content refusal: §4.35's turn with the id…» flaked once in CI** (PR #139's run
  46621148456 on 56e6b7f: `toHaveTextContent` on `null`, the test at 1038 ms — a 1 s `waitFor` under load); green in the
  local gate on the same code and in main's run on fc150bd (same tree). Watch for a repeat; widen the wait if it recurs.

### Left by TAS-528 pre-build (project issue counter, 2026-11-11)

Rulings in `docs/ai/reviews/TAS-528-*.md` (git-ignored); divergence in `API-DIVERGENCE.md` «TAS-528».

- **Permanent project deletion** — split to TAS-531, blocked by TAS-459 (asks A112, A113). The guard's rules for the later
  build are in its ruling §2.
- **The counter on the project's own reads** (A115 / A45) would remove the +1 read per dialog open.
- **Modal padding drift** — the code's modal padding 16 and header 12 14 vs «18» and «15 18» in §2.4 / §4.11; `.modal-actions`
  sits inside the body without §4.11's `--surface-2` footer (art-director N5, pre-existing).
- **Unit tests for two e2e-only regressions** — the counter rendering in today's build and a stale cached number after the
  reader's own create are caught only by Playwright; a BoardScreen unit test for each (release-reviewer 1).
- **A lost create answer, then Cancel** leaves the cached counter; reopening within 20 s shows the pre-create number —
  optionally re-read once in place after an indefinite failure (release-reviewer 4; the guard made it optional).
- **The mock checks restrictions before a create's key receipt** — develop replays a succeeded key first, so a same-key
  retry after a lost answer under a newly READ_ONLY company answers 201 on develop and 403 on the mock (guard N3, TAS-528).
- **`TaskQuotaAnswerError` and `ForeignCompanyAnswerError` lose the request id** — see TAS-512's N6 line (guard N4, TAS-528).
- **`AccountDeletion.test.tsx` «refused: the generic sentence…» flaked once under full-suite load** (focus on `<body>`
  instead of the «Delete account» h2; merge-train gate on 21f42ea, 2026-12-01, while a reviewer ran vitest in parallel);
  5/5 alone. Watch for a repeat.
- **`e2e/companies-project-counter.spec.ts` E10 still opens `/settings/plan`** and reaches Plan only through the zone's
  `MovedTo` redirect (`src/screens/company/sections.ts`). Point it at `/company/plan` like `companies-plan.spec.ts`
  (release-reviewer, #138 merge).
- **The stand's replay of `createIssue` by `Idempotency-Key` is unprobed.** Since #138 (2026-12-01) a retry of an
  unchanged draft resends the same key in both builds; the contract requires the header. Probe it only on a disposable
  project (no data-creating probes on the stand without the owner).

### Left by TAS-529 (deleted author, 2026-11-11)

Rulings in `docs/ai/reviews/TAS-529-*.md` (git-ignored); divergence in `API-DIVERGENCE.md` «TAS-529».

- **Company Activity** — delivered by TAS-524 (PR #133) after rebasing onto the TAS-529 rule (Jira TAS-524 14541; A126).
- **Reads made before a deletion** show the former name until re-read (20 s on remount; until leaving for
  `refetchOnMount: false` reads; Transfer ownership until a re-read — its `staleTime: Infinity` lengthens the window, guard N7).
- **«assigned someone»** — the unnamed-participant fallback contradicts §4.26's one-word rule (art-director N3).
- **§2.7 avatar sizes** — the art-director measured the component at 24/28/34/64 against the documented row; check and correct.
- **The vendored `openapi.yml` lags develop** (`RestErrorResponse` gains `requestId`, `reasons`, `status`, `title`; capabilities;
  board DONE ordering, `doneSince`) — the «`requestId` lives only in a response header» divergence entry's Contract line is
  stale (guard N6; a refresh task under the scope freeze).
- **The mock's `deletedAccounts` header** should say that removing an entry unmarks the account only as a test
  convenience the contract lacks, seen after the board remounts (guard re-verdict 2, note 3).
- **Marks are remembered from board reads only** — a card drawn before any read marks the person stays named until the
  board is read again (builder, fix round 2).
- **Assignee filter chips** have no `aria-pressed`, and the kept «Deleted user» chip is named only by its avatar's label
  (release-reviewer re-verdict 2, Low; predates TAS-529).
- **An issue read's mark is not kept for the screen** — with context and board read before the deletion, opening an issue
  that marks the person leaves their card face named, and a later panel whose read never mentions them still offers their
  chip; fold `markedDeleted` into the board's screen-life set (an effect callback from `IssuePanel`, not a parent setState
  during render) and make §4.4 say «любого чтения» again. Only in the window before cleanup (art-director re-verdict 4).
- **Three sources of `deletedIdsInIssue` untested** — watchers, uploaders, history actors/participants
  (`BoardScreen.tsx` ~7948-7953); one unit test: a stale named member who is a marked watcher isn't offered as a chip
  (release-reviewer re-verdict note 1).
- **The deleted company row renders an empty `<p class="company-member-line">`** (height 0) — return `null` (art-director, optional).
- **`MockTaskaApi.ts` `tombstoneAccount` (~4425–4433) still says the mock «asserts nothing» about drawing a deleted
  author** — since the #140 merge the companies mock draws an account deleted through TAS-508 as deleted
  (`deletedAccountIds()`). Comment only (release-reviewer, #140 merge, 2026-12-01).
- **The company activity log names a deleted account as it was when each record was written.** Whether it should say
  «Deleted user» there is a product question tied to ask A125 (frontend-builder, #140 merge).

### Left by TAS-503 pre-build (accepting a company invitation, B2B blueprint `758f8fc6`, 2026-11-20)

From the api-contract-guard design and the art-director ruling (`docs/ai/reviews/TAS-503/`, git-ignored). Backend asks
A127–A136 went to Jira as one comment on TAS-336 (comment 15107).

- **«Invited by your team?» on the companies build's `/login`** — the Create account hint says «team», which §4.33 bans
  in that build; suggested «Invited to a company? Use the link in your invitation email instead.» Ride with the next
  pass on that card (TAS-467 is on it) (art-director note 3).
- **No terms document** — the new-account checkbox agrees to plain text with no link (A136); add the link when a URL
  exists; a release blocker for the flag, not for the build (art-director note 1).
- **The new password is saved without a username** — the preview carries only the mask; the prefilled email on `/login`
  after success softens it. Whether the preview may give the full address to the mailbox's owner is the backend's call
  (art-director note 2, with A128).
- **The sign-in prefill after a new account is empty against the real backend** until `Membership.email` is filled
  (TAS-321, ask A19) (guard note 3).

### Left by TAS-503 review (accepting a company invitation, build review of `565028f`, 2026-11-20)

Non-blocking notes of the three roles (`docs/ai/reviews/TAS-503/`, git-ignored); the blockers and the cheap notes went
into the fix round.

- **No test pins the request id on an accept's unusable 200** (`webSession.ts` ~1223): dropping it leaves every test
  green. In the N1 case of `webSession.test.ts`, answer the accept with `{status: 200, body: "x", requestId: "rid-bad"}`
  and assert `apiErrorFacts(error).requestId` (api-contract-guard re-verdict, mutation M7).
- **A flag-on build ahead of deployment shows the generic «could not be opened» card** on the static 404; `isUndeployedRoute`
  (`src/api/errors.ts`) could say «not available yet» instead. Moot once the flag waits for the routes, as it must
  (api-contract-guard N3).
- **`AuthShell.tsx` (~123, ~126) holds the entrance only on an exact `/join`** — `/join/` skips the hold (the token itself
  routes right since `isJoinPath`, #146 merge). Entrance animation only; use `isJoinPath` there too (frontend-builder,
  2026-12-01).

### Left by TAS-509 pre-build (tokens and app connections of one company, B2B blueprint `a0499412`, 2026-11-20)

- ~~**The OAuth consent company step is TAS-544**, blocked by the oauth-server handoff and the approval route
  (TAS-543); the design (art-director's ruling, verbatim) is in TAS-544's description. Until then Connect an AI
  app in the companies build is one «can’t connect apps to a company yet» line (DESIGN.md §5.9).~~ Built in TAS-544
  (DESIGN.md §4.51, API-DIVERGENCE «TAS-544»); the line stays only while the build has no oauth-server origin.
- **FREE companies refuse Create token by default** (Northwind and Globex on the mock): the reader fills in the
  form to find out. Accepted until `pat.create` is in the company's capabilities (K7, TAS-542). Do not remember the
  refusal on the client: the platform flag can change (art-director N1).
- **«Access: offline_access, read, write»** on Connected apps is protocol vocabulary; consider «Read» / «Read and
  write» when TAS-414 is reopened (art-director N2).
- **The §4.35 «You no longer have access to {Company}» screen could link straight to `/account`**, one step
  shorter for the reader who just lost a company; the picker footer covers it today (art-director N3).
- **On REST a token placed from the create answer names its company, then names none after a re-read** — the list
  DTO has no `tenantId` until K3 (TAS-542). Mock unaffected (api-contract-guard residual).
- **Old unbound tokens will not work in company mode** (A130 / TAS-541) and the list cannot say so; every REST row
  reads «Company: Not stated» until K3 (api-contract-guard residual).
- **A reload of `/account` or `/companies` reached from inside the app focuses the `h1`**: the router-state flag
  `focusHeading` survives a reload, while §4.33 / §4.45 say the first screen of a tab moves no focus. Replace the
  history state once the flag is consumed, in both screens together (release-reviewer TAS-509 N2).

### Left by TAS-509 review (build review of `696d89d`, rebased onto `67f58e6`, 2026-11-30)

- **`/account` should send the account session, always — before the flag goes on** (api-contract-guard N1, medium).
  Today its reads and `DELETE`s follow the session layer's ordinary rule, so a tab still holding company A sends A's
  session; if the reader's A membership is suspended, the gateway at `d2d9a55d` answers a message-only 403 (until
  A127), nothing closes A, nothing is resent, and every revoke rolls back «was not revoked». Fix: a credential option
  on `WebSessionClient.call` for `/account`'s four calls (removes the resend too), or at least `refusalCode` reading
  `details.code` (trusted mode writes B2B codes there on legacy routes). Recorded in API-DIVERGENCE «TAS-509».
- **The dates line breaks mid-fact** («Never / used», «Last used Nov / 29») in the 340 `/account` card and in Settings at
  390: join each fact with non-breaking spaces so the line wraps only at « · » (art-director build N1). Touches the
  flag-off Settings rows too, so not in TAS-509.
- **`/account`'s h2 counts are list lengths**, right only while both lists are complete and unpaginated; if either list
  ever paginates, the count must come from the server (api-contract-guard).
- **Adopting TAS-542** (per-company Disconnect, `pat.create` from capabilities, `details.limit`, `tokenPrefix` /
  `lastUsedAt` from the create answer) is a frontend story of its own; what changes is listed in API-DIVERGENCE
  «TAS-509» («TAS-542 merged … not taken in it»).
- **Outside-company account surface: two doors.** `/companies` has «Tokens and apps» (`/account`, TAS-509) and «Delete
  account» (`/delete-account`, TAS-508). art-director 2026-12-01 (#148 merge): keep both for now; fold `/delete-account`
  into `/account` as an «Account» hub (Tokens and apps rows + the §4.47 zone, recipe 1), footer back to two ghosts
  «Account» · «Log out», when a third account-scope item (e.g. email/password outside a company) appears.
- **`MockTenantServer.listTenants` never calls `takeRefusal`**, so `/companies`' read failure is reachable only in unit
  tests. Honour `refuseNext` / `loseAnswer` there so the browser and e2e reach it (art-director, #148 merge).
- **Stale `tenantId` comments:** `RestTaskaApi.ts` ~1395 and the `AccessToken.tenantId` doc in `src/domain/types.ts`
  ~2178 say neither DTO declares `tenantId`; the vendored `openapi.yml` (d2d9a55d) declares a nullable `tenantId` on
  `ConnectedAppDto` and `PersonalAccessTokenDto` and `?tenantId` on DELETE (TAS-542, not taken; release-reviewer, #148).
- **Connected apps: a non-array `items` with `available: true` reads as a confident «No apps are connected yet.»** The
  contract requires `items`; acceptable, noted (release-reviewer, #148 merge).
- **Legacy connected-apps list keys:** if the d2d9a55d gateway sends one row per (app, company) to a flag-off build, the
  list has duplicate React keys — as on main before #148 (release-reviewer).

### Left by TAS-544 (the `/connect` company step, pre-build and build review of `f918aa4`, 2026-12-01)

- **The stored lock is not tied to an account** (release-reviewer N3, api-contract-guard N3, art-director: BACKLOG).
  Session death or another tab's sign-out, then a different account signing in to this tab, shows the previous
  account's «You chose {Company} for it» with every row disabled — a dead end left by Cancel or a restart from the app;
  the server is safe (keys are per user; the claim needs the same principal). Fix: store `userId` beside
  `lockedTenantId` and ignore another account's lock (`connectRequest.ts`, `ConnectScreen.tsx`).
- **Cancel after an unknown outcome can dead-end** (release-reviewer N2): Cancel erases the request → the consent page's
  «Choose a company» re-captures the same `state` with new keys and no lock → 409 «spent», while an unclaimed grant
  waits ten minutes. Nothing misconnects. Decide with TAS-543's hand-off ADR: keep keys and lock on a re-capture of the
  same `state`, and have Deny on the consent page cancel the unclaimed grant (art-director).
- **Tenant ids are never lowercased** in the stored request (`toTenant`; api-contract-guard N2): an uppercase id would
  store a key the next read rejects, so a reload would say «isn’t valid». Unreachable (Java `UUID.toString()`);
  lowercase in one place when touching it.
- **A login hint for the account mismatch** (art-director pre-build N1): when oauth-server's session and the app's are
  different accounts, the reader learns it only as `access_denied` after Continue; «Signed in as» is the only hint. Ask
  TAS-543 to pass the account to `/connect` — together with the pending-request check filed there (comment 15611).
- **`admitOAuth` checks only the plan and the MCP flags** (api-contract-guard pre-build 10c, low): a paused, blocked or
  not-yet-paid company still gets a grant that every MCP operation then refuses. Ask, not filed yet: approval refuses
  `CAPABILITY_DISABLED` with `reasons` OWNER_PAUSE, PLATFORM_BLOCK, PENDING_FIRST_PAYMENT; §4.51's entering row already
  has words for a reason clause.
- ~~**`deploy-pages.yml` passes no `VITE_TASKA_OAUTH_ORIGIN`** — like `VITE_TASKA_TENANTS`, it is wired when the B2B
  build ships, and only once TAS-543 is deployed (release-reviewer residual).~~ **Closed by TAS-537** on 2026-12-09
  (`3dfd83c`): both come from repository variables; the workflow says to set the origin only once TAS-543 is deployed.
- **`/connect` can be framed on Pages** (no `frame-ancestors` header there; release-reviewer residual): bounded — Allow
  lives on oauth-server, the claim needs the same principal, storage is partitioned in a frame. Revisit with hosting.

### Left by TAS-507 pre-build (one account profile across companies, develop `d2d9a55d`, 2026-11-30)
- **One person, two fills on the mock** (art-director N1): the mock-only `color` rides on project member and
  stats rows but not on the board assignee or tenant member rows, so Sofia is pink on project cards and green on
  the board and company Members (§4.38 «один человек — один цвет»). Mock only — the server sends no colour.
- **A successful photo upload is silent for screen readers** (art-director N2): «Uploading…» is not live and
  success has no status line, unlike «Your name is now {name}.». A hidden `role="status"` «Your photo is saved.»
  on a 200 from confirm would close it. Predates TAS-507.
- **The parked half of TAS-507** — the 2,000,000 bound, the upload-flag capability and the named avatar refusals
  (A162–A164 on TAS-366) — comes back as the rest of TAS-507 once TAS-366 puts them in the contract.

### Left by TAS-507 review (build `39b09b8`, wave 1–2, 2026-12-01)
- **A snapshot after a case-4 outcome can mislead the next failed confirm** (release-reviewer 3): case 4 keeps the
  old face while the server may hold the new one; the next refused-before-write confirm then compares against it and
  reads «saved». Narrowed by the case-4 fix (an answer with the avatar field is now cached); goes with A165.
- **A 401 on confirm still costs a re-read that cannot succeed** (api-contract-guard 2): the gateway authenticates
  before the RPC, so a 401 is always before the write. Skip `afterFailedConfirm` on 401 and use `writeFailureText`.
- **The mock's pre-write `confirm-fails` sentence is not develop's** (api-contract-guard 3): «The avatar could not
  be recorded. Please try again.» vs develop's «Storage service unavailable»; case 2 prints it. Predates TAS-507.
- **`presign-fails` + `object-lost` refuses 503 where develop's HEAD answers 404 `NOT_FOUND`** (api-contract-guard);
  no UI effect, the case is decided from the re-read.
- **Most mock refusals carry no request id while every REST refusal does** (api-contract-guard). Predates TAS-507.
- **At 282px the request-id line splits the uuid over two rows and overflows by ≈4px** (art-director 3): the
  existing `RequestId` recipe; case 2 now shows it on the mock too.
- **No test covers «deleting a company keeps the profile»** (release-reviewer); true by construction on the mock.
- **S1 shares by reference** (api-contract-guard residual): a later `this.users = …`, `this.avatars = …` or
  `this.avatarObjects = …` in either store silently forks the profile again; the S1 unit test only covers rename
  and photo. Keep in mind on TAS-503/508/509 rebases.
- **`e2e/companies-profile.spec.ts` hard-codes Northwind's «201.6 KB used · 100 MB allowed»**: a branch that changes
  Northwind's seeded attachments or the Free limit must update it.
- **The row rewrite after a refused confirm checks `["me"]`'s id, not the uploader's** (release-reviewer re-verdict 1):
  A signs out and B signs in while A's confirm is out; the re-read answers B, the outcome reads «saved» against A's
  snapshot, and B's face goes onto A's rows in B's cache until the next read. Add `profile.id === user?.id` beside
  `written` in `useOwnPhoto.ts`. Practically unreachable; was worse before TAS-507's row gate.
- **Stale comments after the #151 merge:** `MockTaskaApi.ts` above `overrideAccountStatus` (~4501) and `addCompaniesAccount`
  (~4524) read as if each company store calls them; only the `MockTenantServer` constructor does since TAS-507 shares
  one profile. The `adoptAccount` / `overrideAccountEmail` / `tombstoneAccount` loops in `tenantStore()` are idempotent on
  shared rows and could go (release-reviewer N2, frontend-builder).
- **Companies mock: an admin's status change in one company changes the shared row in every company** (`MockTaskaApi.ts`
  ~8663) since TAS-507's one profile. Mock only (release-reviewer N3, #151 merge).
- **Billing's empty list says it twice:** «Invoices 0» above «No invoices yet.» — drop the count at zero (only the heading,
  as in the loading state). Taste note, §4.52 does not exclude zero (art-director, #134 merge, 2026-12-01).
- **The six-link company strip is 652 wide** (owner with Billing, Export, Activity — measured 2026-12-01, §5.10); at 320
  a current Activity pushes General off the left edge. Accepted by §5.8's strip rule; revisit if a seventh section
  (TAS-506) lands.
- **Three sign-out paths from main forget `forgetFreeUsed()` but not TAS-515's subscription intents:**
  `AccountDeletedScreen.tsx` ~51, `JoinCompanyScreen.tsx` ~222 (`signOutHere`), `ResetPasswordScreen.tsx` ~83. The intents
  are in memory, keyed by account and filtered by session, so nothing leaks — they live until a reload. Call
  `forgetSubscriptionIntents()` beside `forgetFreeUsed()` there (release-reviewer N1, #135 merge, 2026-12-01).
- **Two near-twin binary readers in `RestTaskaApi`:** `transmitDocument` (TAS-514 invoice PDF, no-store) and
  `transmitBinary` (TAS-505 export zip, progress). Different purposes; a possible consolidation (release-reviewer N1, #136
  merge, 2026-12-01). Cyberdyne's mock ids were changed in that merge (they collided with Pied Piper and Globex ARC).
- **`e2e/companies-export.spec.ts` ~28 hard-codes `taska.mockServer.v15`** instead of importing `MOCK_SERVER_KEY` as the
  billing / plan-change / wire specs now do; the next key bump breaks it (loudly). release-reviewer N1, #137 merge, 2026-12-01.

### Left by TAS-556 (catch-up to backend develop `51aeb232`, 2026-12-08)

From api-contract-guard's pre-build pass (BA1–BA7 are backend asks: BA2 comment 16117 on TAS-536, the rest TAS-558). Nothing here bites while
the stand is classic.

- **Tenant refusals reach the board as 403 `PERMISSION_DENIED`**: `watcherFailureText` (`BoardScreen.tsx` ~4884) and
  `IssueKeyScreen.tsx` ~148 key on 403, and `rereadContextAfterRefusal` adds one project-context read. The reason phrase
  now wins where words are shown; the extra read is harmless. Revisit when BA4 gives one shape. *At `55021b13`
  (TAS-562): BA4 answered for issue create only (422 / 403 Problem); every other content write still answers 403.*
- **The mock's `TASK_LIFETIME` check is per project**; the gateway's over-limit `READ_ONLY` branch uses the company-wide
  maximum of `lifetime_created` (`LifetimeTaskQuota.java` ~116-130).
- **`AVATAR_UPLOAD` off is policy only** (TAS-366): the UI still offers the upload and says the refusal at confirm
  (DESIGN §4.54); nothing reads the capability ahead of time.
- **`tenantMembers.ts`'s `deleted` marker (TAS-529)** is not in the gateway's `TenantMemberDto`.
- **Unverified:** classic ignoring `If-Match` on comments was read from the services' summary, not line by line; whether a
  company inbox row's `tenantId` can differ from the tab's company (TENANT-INBOX.md says it should not — the route
  follows `tenantId` either way).

From api-contract-guard's post-build pass (APPROVE WITH NOTES, no blockers; B1–B3 closed):

- ~~**A comment or work-log refusal in trusted mode shows a raw machine code** (N1): `RESOURCE_NOT_FOUND` /
  `RESOURCE_AUTHOR_REQUIRED` arrive as the legacy envelope's `message` with no `details.code`
  (`TenantIssueSubresourceStore.java:214-219, :228, :450-452`), and `BoardScreen.tsx` ~6377 and
  `IssueWorklogSection.tsx` ~196 print it; a second comment delete (404) leaves the stale row. Client fix when the flag
  nears: 404 on a comment or work-log delete is gone + re-read (as `linkAlreadyGone`), 404 on an edit its own sentence.
  Backend ask BA8, comment 16123 on TAS-558.~~ Closed in TAS-562: at `55021b13` the refusals carry `details.code`; a 404 on a delete drops the
  row and re-reads, a 404 on an edit and `RESOURCE_AUTHOR_REQUIRED` have their own sentences (DESIGN §4.56 S9). The
  Russian `message` is never printed; English messages are asked in TAS-563 (NEW-3).
- **`linkAlreadyThere` and `commentChangedElsewhere` match any 409** (N3, `BoardScreen.tsx` ~5107, ~6246): trusted mode
  can also answer a link create 409 `ABORTED` and a comment write 409 `ALREADY_EXISTS` (key reuse). Neither is reachable
  today; match on the code alone when this is next touched. *At `55021b13` (TAS-562) these 409s carry `details.code`
  (`VERSION_CONFLICT`, `ISSUE_LINK_EXISTS`, `IDEMPOTENCY_KEY_REUSED`): match on it, with the status as classic's
  fallback (`BoardScreen.tsx` ~5107-5116, ~6246-6249).*

From art-director's verdict (BLOCK on B1–B3, fixed in this story; these were non-blocking):

- **`/connect` footer goes blank on fast keyboard input** (TAS-544, predates TAS-556): Continue pressed while `["me"]` is
  still loading leaves «Signed in as {email}» empty for the rest of the visit and drops Northwind's «Owner» tag. Read
  `["me"]` and the company list through `useAccountQueryClient`, or re-read them after the company entry. Probes in the
  art-director's scratch `ad556/bin/probe-connect3.mjs`.
- **§4.40 «New terms» third line** reads «They apply on their own from that date.»; proposed «They take effect
  automatically on that date.» (and «…once the date is set.»). Copy only.

From release-reviewer's verdict (BLOCK on the DESIGN/code gaps, fixed in this story; non-blocking):

- **The bell's jump into a company has no test**: making `NotificationsBell.tsx` ~148 (`address.go(companyRoute(...))`)
  a no-op passes every unit test, and no companies e2e opens a bell row. Checked by hand (Umbrella's billing notice →
  `/company/billing`, plan-terms → `/company/plan`). One e2e or harness test on the resulting URL.

From the builder's fix round:

- **A misplaced doc comment** in `MockTenantServer.ts` ~3163: «The account routes this server answers from its shared
  state (TAS-509)…» now sits above `SUBRESOURCE_WRITES` instead of `SHARED_ACCOUNT_OPERATIONS`.
- **Does the gateway's `PATCH /users/me` answer carry `passwordSet`?** If not (the field is nullable), a rename brings
  «Change password» back for a passwordless account until `["me"]` is read again. Check on a native stand.

From art-director's re-verdict (APPROVE; not caused by the fix):

- **A comment's successful Save or Cancel drops focus to `<body>`** (predates TAS-556): return it to that comment's
  «Edit» button, with the same `pendingEditorFocus` approach the conflict path now uses.
- **The Account lead flips while `["me"]` loads**: a passwordless account sees «This email and password sign you in…»
  for under a second before the passwordless lead.

From frontend-builder's build report:

- **The backend's notice titles are Russian** (billing, plan terms, password changed); the product language is English.
  A backend ask, with BA1–BA7 when TAS-558 is next read. *Filed in TAS-563 (NEW-3, with the subresource refusals),
  TAS-562.*
- **Members' `avatarPath` is not drawn** in the companies member list.
- **The companies mock still refuses createProject and attachment quotas as Problem 422**, not the trusted profile's
  400 legacy envelope (the task quota moved).
- **The mock inbox is per user only for the seeded notices**; other mock notifications are shared.
- **The avatar's "15 minutes" is hard-coded**; it does not read `expiresInSeconds` as attachments now do.
- **The mock checks only the 8–128 password length**, not the character classes or the 72-byte cap.
- **The issue-link picker hides every already-linked issue** — stricter than the backend, which allows a second link of
  another type.
- **`passwordSet` is not re-read right after a password is set**; it stays stale until `["me"]` is read again.
- ~~**`e2e/companies-wire.spec.ts` dates** (lines ~69, ~123, the first date on ~342) break from about Dec 25, when the  7-day due date falls in the next year; TAS-556 made only the 30-day one year-tolerant.~~ Closed in TAS-556's fix round: every date there tolerates a year.
- **`CompanyExportSection.test.tsx`'s heading-focus check** failed once under full-suite load; it now waits (TAS-505's file).
- **A `node_modules/node_modules` self-link in a worktree** loads two copies of React and breaks e2e (memory: parallel
  session and worktree).


### Left by TAS-559 (catch-up to backend develop `270ac16d`, 2026-12-08)

Backend asks B1–B9 are [TAS-560](https://jira.ozero.dev/browse/TAS-560). Nothing here bites while the stand is classic.

From art-director's pre-build ruling (non-blocking):

- **«Forgot your current password?» 44 px target overlaps the row targets by 2.5–3.5 px at ≤ 820** (N1): give it the same
  `margin-bottom: 4px` as «Send a new code» (§4.55 R1).
- **The gateway's English violation words printed in other forms** (N2, reworded at `55021b13` by TAS-562): every
  company route's `VALIDATION_FAILED` violation now carries a code — `REQUIRED` «This field is required», `FORMAT`
  «Invalid format», `MISMATCH` «The value does not match», `REAUTH_REQUIRED` «Sign in again to continue», else
  `INVALID_VALUE` «Invalid value» (`GatewayErrorHandler.java:131-140`) — and the admin, project and TAS-502/509/527
  forms that print `violations[].message` show those words. Own sentences per field and code, as §4.56 S2 does for the
  account forms.
- **No countdown before a new deletion code** (N4): `AccountDeletionChallenge` has no `retryAfterSeconds`, and a second
  challenge within 60 s is 429. Ask with TAS-560 when it is next read.

From api-contract-guard's pre-build pass (non-blocking):

- **«Server words» beside a generic sentence show a raw code** (4.2): on the Problem path the top-level `message` is the
  code string, so «A new code was not sent.» + words reads `RATE_LIMITED`. Key on `violations[].field` and the code only.
- **Company writes refuse while an involved account is being deleted**, and `LAST_ADMIN` excludes admins under deletion
  (§6). At `55021b13` (TAS-562) the code is 409 `ACCOUNT_DELETING` (`AccountAdmission.java:28-30`), now in
  `B2B_ERROR_CODES`; the generic refusal shows it with the id. Own sentence when a company write screen is next touched.

From api-contract-guard's post-build pass (APPROVE WITH NOTES):

- **The mock's password change and recovery still send several violations in their own words**
  (`MockTenantServer.ts` ~6737, ~6769, ~7356, ~7377, ~7381); the gateway sends one `{field, INVALID_VALUE, "Invalid
  value"}`. The UI no longer prints the words, so the only difference is a possible second line on the mock (L3).
- **A 429 on «Send a new code» shows no request id** (L4): the hint and the status say the wait, by the R1 ruling.

From frontend-builder's build report:

- ~~**Changing the code after a lost Delete press releases the pinned bearer**: if the first press did delete, the server
  may then answer a definite 404 and the screen says «not deleted».~~ Closed in TAS-559's fix round (api-contract-guard H1,
  release-reviewer H1a/H1b): any 404 on the challenge while the outcome is unknown is «couldn't confirm», and a code that is
  not eight digits is refused with no request. Keeping the pin per challenge could not have worked — the server's proof
  binds the code too.
- ~~**CANCEL_CREATION for a PROVISIONING company may end in a 409** on the `/projects` card (guard 3.9, B7 in TAS-560).~~
  Closed at `55021b13` (TAS-562): a PROVISIONING company has no resolutions (DESIGN §4.56 S7).
- **`page.clock` does not drive the companies mock**, which captures `Date.now` when it is created: a time-gated server
  step in e2e needs `clockOffsetMs` moved with the page clock (the R1 spec does both).
- **The mock stands a passwordless account in for a SOCIAL session** (`passwordUnset` hook) and reaches
  `OPERATOR_REQUIRED` only through `refuseNext`: the companies mock has no provider sign-in and its GLOBAL_ADMIN always
  stops at MFA.

From release-reviewer's verdict (REQUEST CHANGES on H1/H1a, fixed in this story; non-blocking):

- **The 404-after-unknown rule lives in memory only** (builder, fix round): after a reload the lost press is forgotten, and
  a 404 on another code reads as a dead code again. Accepted: nothing of a deletion survives a reload. *At `55021b13`
  (TAS-562) B9 is answered in part: the same bearer with another code, or another live session, gets 409
  `ACCOUNT_DELETING`; an unverifiable bearer or a press after 24 h still gets 404 by design, so the rule stays for those.*

- **The lost-resend note opens «The server could not be reached…»** but now also shows, with an id, after a 408 or 5xx
  when the gateway did answer (release-reviewer re-verdict L1). A neutral lead — «Taska couldn’t confirm a new code was
  sent…» — is art-director's call.
- ~~**A 5xx on the email-change confirm says «Your email was not changed.»** (N5, predates TAS-559, TAS-527): the confirm may
  have landed; read it like the resend now does — «may or may not», the same key.~~ Closed in TAS-562: a confirm with no answer, a 408 or any 5xx says «may or may not», the same key
  (DESIGN §4.56 S4).

From art-director's post-build verdict (APPROVE WITH NOTES; 1–4 and the copy nit fixed in this story):

- **The `.58` opacity of an unavailable button fades its focus ring to about 2.6:1 on the light page** (§4.1's shared rule;
  «Send a new code» while waiting and §4.31's Resend link alike). Keep the ring at full strength on `aria-disabled`.

### Left by TAS-526 (Taska Admin, the console as its own app at `/admin/`, 2026-12-09)

Taska Admin was classic-session only until TAS-510; since then its build with the companies flag on signs in with a web
session and the emailed code (DESIGN §5.8 R8, API-DIVERGENCE «TAS-510»).

From api-contract-guard's post-build verdict (APPROVE WITH NOTES on `b941910`):

- **`login` and `refresh` store whatever a 200 carries** (`RestTaskaApi.ts` ~1219–1229, ~1327–1335): an answer without
  string tokens puts `"undefined"` in the keys and every next sign-in ends in «Your session expired». No answer can do it
  today (classic proto has no challenge; #362 refuses with a 403). If done: narrow as `completeOAuthSignup` does
  (`toSessionTokens`) and throw an `ApiError` carrying the 200's `X-Request-Id`, not a plain `Error` — `signInRefusal`
  reads anything without a status as «Couldn't reach Taska». Shared with the product's sign-in, so not in TAS-526's scope.
- **A GLOBAL_ADMIN who signs in only through a provider cannot use Taska Admin** — email and password only, the story's
  choice. Revisit with TAS-510.
- **Classic multi-tab refresh race** (unchanged from the product, likelier with operators in several tabs): a tab whose
  refresh fails clears the pair another tab just stored; classic sign-out revokes nothing server-side (no route).

From release-reviewer's verdict (APPROVE WITH NON-BLOCKING NOTES on `b941910`):

- ~~**A product file can still reach `src/admin` through a dynamic `import()`**~~ — done in TAS-526's second PR:
  `importBoundary.test.ts` walks `src/main.tsx` too — dynamic `import()` with quotes, backticks or a leading comment,
  root-relative `/src/…` and `import.meta.glob` — each proved by a mutation (release-reviewer L1). Still not followed: a
  template with a variable, ``import(`../admin/${name}`)``, which Vite's dynamic-import-vars turns into a glob.

From art-director's re-verdict (APPROVE WITH NON-BLOCKING NOTES on `af094fe`):

- **«Go to Data» on Taska Admin's not-found drops focus to `<body>`** (`src/admin/AdminShell.tsx` ~133), reachable only by
  a mistyped address. Fix: the link's `onClick` arms a one-shot ref in `AdminShell` (context) and an effect on
  `location.pathname` focuses the area `h1`.
- **A deliberate sign-out leaves focus on `<body>` over the sign-in card** (`src/admin/AdminApp.tsx` ~68–74;
  `AdminSignIn.tsx` ~55 moves focus only for an expired session). B2 in reverse; the product's sign-out does the same.
  Fix: focus «Sign in to Taska Admin» (`tabIndex=-1`, the `.auth-title` ring exists), not Email — no touch keyboard.
- **The ghost «Sign out» on «Couldn't check» keeps `cursor:pointer` in flight** (`AdminGateScreens.tsx` ~138; `.auth-ghost`
  has an in-flight rule only under `.deletion-body`). One tick in REST. Fix:
  `.auth-card-wrap .auth-ghost[aria-disabled="true"] { cursor: progress; }` (§4.1).
- **One focus-ring rule written three times**: `.area-section-title`, `.issue-key-failure .notfound-title`,
  `.admin-notfound .notfound-title` — one selector list. Hygiene.
- **Product-wide, pre-existing: `.auth-title:focus-visible` draws a square ring** (`src/styles.css` ~1426) while the area
  and not-found `h1` rings have radius 6. Touches §4.27's cards, so not here.

### Left by TAS-562 (catch-up to backend develop `55021b13`, 2026-12-09)

Backend asks NEW-1…NEW-5 are [TAS-563](https://jira.ozero.dev/browse/TAS-563); BA2 (comment 16117 on TAS-536) and A158
(TAS-482) stay open. Nothing here bites while the stand is classic.

From api-contract-guard's pre-build pass (beyond its cap):

- **Sentences for `REQUIRED` and `FORMAT` per field** beyond the §4.56 S2 table; the company forms still print the
  gateway's English words (see N2 in «Left by TAS-559»).
- **The mock's cancel-creation refuses a PAID `AUTO_CLOSED` company** (`MockTenantServer.ts` ~4294); the server accepts it
  (`TenantCreationLifecycle.java:163-174`). The §4.37 card of a PAID `AUTO_CLOSED` company has no Cancel creation —
  unreachable in the free-only MVP.
- **B3's optional re-authentication deadline** on `/users/me` was never built by the backend; not re-asked.
- ~~**The R6 order hides blockers when the policy is not ready.**~~ Decided by art-director (NB3): the order stays.

From frontend-builder's build report:

- **The companies mock's password change** answers a wrong current password with «The current password is not
  correct.»; check its violation against develop `55021b13` (`MISMATCH`, «The value does not match»).
- **The classic mock returns `version` on work-log entries and comments**, which the classic stand does not send — a
  mock/stand parity gap, harmless while classic ignores `If-Match`.
- **`REAUTH_REQUIRED` arriving partway through an email change** is not modelled in the companies mock; unit fakes only.
- **After a comment's 403 `RESOURCE_AUTHOR_REQUIRED`** the client keeps «not the author» in memory (`notAuthorOf`) until
  the panel remounts.

From release-reviewer's verdict (APPROVE WITH NOTES on `8b1b198`):

- **The work-log update intent's signature includes the version**, and no test pins it (the one surviving mutation).
- **Comment 403 / 404 states are unit-tested only**: `refuseNext` does not cover comment writes and the mock UI offers Edit
  and Delete only on one's own comments. A mock trigger like «[entry changed meanwhile]» would let e2e reach them.
- **Classic work-log writes after a stand deploy past `55021b13`**: if classic rows then carry `version`, the classic build
  sends `If-Match` on PUT and DELETE, which classic ignores (unmeasured; CORS for `If-Match` is exercised by comments).
  Probe after the next deploy.

From art-director's post-build verdict (REQUEST CHANGES on B1, fixed in this story; non-blocking):

- **The S11(b) row links («switch to {Company}», «open {Company}») are 62–82×15 at 390**, below §1's floor; recorded in
  DESIGN §7 beside TAS-467's «create an access token», fixed with the same downward `::before` zone, no `nowrap`.
- **`.is-waiting` paints the exhausted state too**: rename to an unavailable-style class when the resend is next touched.
- **No mock hooks for comment 403 / 404 or for the S5 Send-code `ACCOUNT_DELETING`**: those states are unit-only.
- **A PROVISIONING company in R9's «only active admin» group** still links to Company › Members, where nothing can be done
  until it is set up.
- **At 390 the work-log conflict note can sit several rows above the reopened editor** (taste).

From api-contract-guard's post-build verdict (APPROVE WITH NOTES on `8b1b198`):

- **An unopenable company's connection row says «It can be disconnected only from inside its company, which you can’t
  open.»** — true of the narrow revoke, but the server also lets any session of the owner end the app in every company,
  consent included, by omitting `tenantId`. Whether that row should offer the app-wide ending is art-director's call;
  NEW-1 in TAS-563 asks for the narrow revoke from any session.
- **The companies mock** never returns the Problem's top-level `quota` object (the client does not read it); tombstones
  every session on the 202, so «another live session → 409 `ACCOUNT_DELETING`» cannot happen there; checks the key receipt
  before the author (the server checks the author first). At `55021b13` `upload-url` `QUOTA_EXCEEDED` is a Problem, so
  half of the «companies mock still refuses createProject and attachment quotas as Problem 422» line in «Left by TAS-556»
  is stale.
- **The 403 on another company's narrow revoke carries no `details.code`** (part of NEW-1's fallback).

From art-director's re-verdict (APPROVE WITH NOTES on `ed9d83b`; B1 and note 1 closed):

- **The work-log Save release rests on TanStack Query's cache events** (`manual` on a write's own update, a cancelled read
  rolled back through `setState`): a TanStack Query upgrade must keep «brings the refused version itself» and «another
  write's own cache update is not the read» in `IssueWorklogSection.test.tsx` green — do not relax them.
- **The mock cannot show two S9 work-log states**: the conflict sentence has no request id there, and there is no
  work-log author-403 hook (add it with the comment 403 / 404 hooks above), so the focus-to-heading path is checked in jsdom
  only.

### Left by TAS-564 (catch-up to backend develop `13e240d2`: invitations on the gateway, the TAS-563 answers, 2026-12-10)

Backend asks C-1…C-13 are [TAS-567](https://jira.ozero.dev/browse/TAS-567) (C-6 is TAS-566 B6, filed by TAS-510); A127,
A136 (TAS-336 series), A158 and BA2 stay open. Nothing here bites while the stand is classic. The admin MFA screen,
`verifyAdminMfa` / `resendAdminMfa`, the four MFA codes in `B2B_ERROR_CODES` and `isAccountLocked` on a 403 with
`details.lockedUntil` (guard N1, N2) belong to TAS-510.

From api-contract-guard's pre-build pass:

- **Two series share the numbers A127–A136.** The TAS-336 asks closed in `B2B-ASKS.md` «Update at develop `13e240d2`»
  are qualified as «TAS-336 A1xx»; the table rows A127–A132 are a different series (TAS-536 and others). Renumber one of
  them when the table is next rewritten.

From art-director's pre-build ruling:

- **§4.44's examples show «n•••@…»; the server masks with ASCII «***».** §4.57 says how to read them; rewrite the examples
  when §4.44 is next touched.

From frontend-builder's build report:

- ~~**`maskEmail` in `MockTenantServer.ts` is unused**~~ — TAS-510 uses it for the admin challenge's mask; the
  `eslint-disable-next-line` went with its rebase.
- **R4's EXPIRED 204 on revoke has no e2e.** The backend's expiry worker bumps the version
  (`PendingInvitations.java:9-32`) only when it runs; the mock bumps it at the clock instant. A version read while PENDING
  and sent after expiry is 204 on the server until the worker runs and 412 on the mock; a version from a list read in
  between is the reverse (guard re-verdict N2). A mock hook for that window would let e2e reach R4's EXPIRED status. The
  worker's cadence is unknown.
- **The mock's deliberate simplifications** are listed in API-DIVERGENCE «TAS-564» (no password verification on a replay,
  no `resumePendingAccount`, create authorizing before the body, `lastSentAt` set right after the answer). Check each
  against the stand once it runs trusted.
- **A current member's accept returning 200 with the existing membership** is not reachable in the mock (create refuses a
  member); the screen side is unit-tested.

From api-contract-guard's post-build verdict (CHANGES REQUIRED on `54aebb7`; P1–P4 fixed in round 2, P5 in the docs):

- **`worklogDayCap` reads only the first page's `latestWorkDate`.** With `maxFutureDays: 0` a tab left open over the
  server's midnight keeps yesterday's cap until a re-read; the default of 1 hides it, and refetch on focus plus the
  refusal's re-read cover it.
- **The server's zone behind `latestWorkDate`** is unknown; with `maxFutureDays: 0`, MSK readers between 00:00 and 03:00
  would meet the R14 sentence.

From frontend-builder's round-2 report:

- **Bare ask numbers still collide with the B2B-ASKS table:** A129 at `joinCompanyText.ts:20` and `TaskaApi.ts:2055`,
  A127 at `companyInviteLink.ts:9`, A136 at `tenantInvitations.ts:125`. Qualify them as «TAS-336 A1xx» when those files are
  next touched.
- **`accountViolation` in the companies mock** now also builds the invitation create's gateway violations; its name and doc
  still speak of the account routes. Rename when the mock is next split.
- **`acceptedViaRegistration` was added inside `taska.mockServer.v18`**: absent reads as «no», which every seeded acceptance
  is, so no bump.

From art-director's build review (REQUEST CHANGES on `54aebb7`; B1, B2 fixed in round 3):

- **Connected apps rows split a label from its date** («Token last issued» / «Dec 10») at 320 and 390, in company Settings
  and on `/account` — the older §5.9 recipe, not TAS-564. Apply `.company-member-seg` there.
- **States the mock cannot reach**, unit-tested only: R11 (a 200 whose membership is not ACTIVE), R4's EXPIRED 204, R14's
  server-cap sentence, R2's field-bound `INVITATION_PROJECT_UNAVAILABLE` (`refuseNext` has no `field`), R7's cap above 5
  projects. Hooks: a membership state on accept, a `worklogMaxFutureDays` that accepts −1, `field` on `refuseNext`.

From art-director's re-check (APPROVE WITH NOTES on `55483d3`):

- **A pending row's line can start with « · »** (two ~7 px width windows between 140 and 460 px), and «1 project» can split
  into «· 1» / «project». Fix without a non-breaking space: each separator as `<span className="company-member-sep"> ·</span>`
  plus a plain space, `.company-member-sep { white-space: nowrap }`, and the «{n} projects» segment inside
  `.company-member-seg`; `textContent` stays the same. Not one nowrap span around « · » — Chrome then drops the break.
- **A DELETING company's `/join` link** shows R6's «open it again from your email later»: the wire cannot tell deletion from a
  pause (TAS-567 C-2). When a reason lands, R6 gets «{Company} is being deleted, so it can’t take new members.», and the
  `JoinCompanyScreen.tsx` comment «a pause or a block» names deletion too.

From api-contract-guard's round-4 verdict (APPROVE WITH NOTES on `864a54e`):

- **Revoke's refusals carry less detail on the mock than on the gateway** (unreachable; the UI reads codes): the stale 412
  has no [`VERSION_CONFLICT`] (`TenantInvitations.java:201`); the key and `If-Match` 400s have no violation on
  `Idempotency-Key` / `If-Match` (FORMAT, `TenantRestInput.java:98-111, 127-131`); a 19-digit `If-Match` above
  `Long.MAX_VALUE` passes the mock's regex where the gateway answers 400.
- **A DELETED company's revoke with no `If-Match`** is 404 on the mock; the gateway answers 428 before `SeatQuotaStore.lock`
  unless its credential resolution refuses a deleted company's session first (unverified). Name it in the revoke docstring's
  simplification when `MockTenantServer.ts` is next touched.

From release-reviewer's round-4 verdict (APPROVE WITH NOTES on `864a54e`):

- **Mock orderings with no test**, none reachable from the typed client: accept's body 400 before the no-credential 401
  (a 401 moved before the body survives); create's body check before the receipt and its key before the body; resend's
  404 before its gates. One transport-level test each when `MockTenantServer.ts` is next touched.

From release-reviewer's verdict (REQUEST CHANGES on `54aebb7`; B-1, B-2 fixed in round 2; N1–N3 too).

### Left by TAS-510 (the administrator's emailed code, develop `13e240d2`, 2026-12-10)

Backend asks are [TAS-566](https://jira.ozero.dev/browse/TAS-566) B1–B7; the unconfirmed address of every GLOBAL_ADMIN is
[TAS-481](https://jira.ozero.dev/browse/TAS-481). Everything below is mock-backed until TAS-561, TAS-537 and TAS-481.

- **Provider sign-in's `MFA_REQUIRED`.** The companies build withholds `exchangeOAuthCode` (A8), so the exchange's
  `status: MFA_REQUIRED` + `mfaChallenge` has no UI path. When A8 lands, `/auth/callback` sends it to the same step
  (DESIGN §4.58 «Когда»). The classic `toOAuthExchange` (`RestTaskaApi.ts` ~5481) throws a plain `Error` on that status;
  classic issues no challenge, so it is unreachable today.
- **Taska Admin's flag-off path has no browser coverage** (release-reviewer 1): the admin e2e server runs with the flag on;
  classic is held by unit tests and a head-vs-base probe only. A second admin server would cost a port per run.
- **The product dev server's `/admin/` always signs in classic**: plain `npm run dev` serves `admin/index.html` under the
  product's config, without the admin-only switch. Only `npm run dev:admin` and the build follow the flag.
- **Taska Admin's bundle grew 183 kB (+50 kB gzip)**: `MockTenantServer` is imported statically, also in rest builds (the
  product does the same). A dynamic import of the mock would remove it from both.
- **The waiting resend link's focus ring dims with the link** (art-director N3): opacity .58 takes the accent ring to
  2.68:1 light / 2.40:1 dark, below 3:1, and §4.58 leaves focus there for up to 60 s after a resend. Settings' §4.55 R1 link
  has the same. Shared fix: `.settings-account-resend.is-waiting:focus-visible { opacity: 1; }`.
- **A GLOBAL_ADMIN signs in twice**: the product and Taska Admin hold separate sessions, so each needs its own code. Within
  60 s the second start returns the same challenge; once one is verified, the other ends in 401 and then 429 (guard).
- **A lost verify that succeeded leaves a session alive** until it expires: no receipt (B4), no route to end it (B5).
- **A start answer Taska Admin cannot parse reads «Couldn't reach Taska»**: `MalformedAnswerError` has no status (guard).
- **`AdminCodeStep.tsx` ~359 cites «§7 exception 4»** for `focusNonControl`; the rule is §7 «Программный фокус после
  указателя» (exception 4 is only the ring's offset). Fix the comment when the file is next touched (art-director, round 2).
- **The product's `backToPassword` still clears the password** that the code step's arrival already cleared, so a mutation
  dropping the arrival clear goes unnoticed there (Taska Admin's was made testable in round 2).
- **Billing e2e flakes under load**: `companies-billing.spec.ts` :273/:287, `companies-deleted-user.spec.ts:271`,
  `companies-plan-change.spec.ts:105` expect the short-lived «Confirming the payment.» and see «paid» when the machine is
  busy (mock `settlementDelayMs` 1500 / 4000); seen in TAS-510's gate, passed on `--last-failed`, untouched by the story.

- **A 403 `MFA_REQUIRED` from a company route never says «sign in again» in the product** (release-reviewer, TAS-531's
  rebase onto TAS-510): `MFA_REQUIRED` is not one of the product's closing codes (`webSession.ts` `CLOSING_CODES`), so a
  write shows its generic refusal with the code as the server's words and a read shows its own failure; the session
  drops only at the next renewal (401). Reachable only for a GLOBAL_ADMIN raised under a live session. Either close the
  session on it in the product transport too, or give it its own sentence.

### Left by TAS-531 (permanent project deletion, companies build, develop `13e240d2`, 2026-12-10)

- **Lost 202, then a list re-read** (release-reviewer N2, guard): the server hides the project from the 202, so the
  row leaves `["projects"]`; the step turns into the «unlisted» edit view with the art-director's sentence, and after
  closing there is no deletion line — the open intent stays in the tab's memory with nothing on screen. Closes with
  A192 (`deletions[]` with `operationId`, TAS-565). Fallback if A192 slips past flag-on: a «couldn't confirm» line on
  `/projects` from the tab's record whose button re-sends the frozen intent (same key, `If-Match`, body).
- **Mock replay order** (guard note 3): the mock compares the idempotency receipt before re-checking role and
  restriction; develop re-checks first while the project exists (`ProjectDeletions.java:84-95`). Differs only for a
  mismatched replay by an actor who lost the role (mock 409, develop 403).
- **Mock storage key**: TAS-564 merged first with `taska.mockServer.v18`, TAS-531 had v19 — on the rebase the key and
  the record moved to **v20**, joining both (TAS-564 added fields, TAS-531 the `projectDeletions` store).
- **FAILED is not producible on the mock**, and develop never sends it (A194); the line's FAILED state is covered by
  the store's unit tests only.
- **Each poll costs develop a wasted tenant-service hop** (`TenantOperationController.java:55-59`); with several
  deletions running it is one read per deletion per tick — A192 would fold it into the list read.
- **The stand's malformed-UUID 400 carries `requestId: null` in the body** (the header has it); classic answers a raw
  `UNAVAILABLE` (moot after TAS-561).
- **No list of archived projects** (A193): the archived board is the only door to deleting an archived project.
- **The archive line without the door** (today's build, pre-existing): the bottom of its focus ring is still clipped
  by `.columns-area`'s background; the door row got `position:relative; z-index:1`, the lone line did not.
- **«Taska can't restore it» in the archive strip vs native restore** (TAS-540) — the wording predates restore.
- **Flaky under load** (seen in the builder's first gate, green on rerun and in the orchestrator's gate):
  `e2e/focus-ring.spec.ts:394`, `e2e/members.spec.ts:102`, `e2e/watchers.spec.ts:143`.
- **Flag-on is blocked** by TAS-565 A190 (a deletion progresses only for companies in
  `taska.projects.deletion-tenants`, empty by default) and TAS-537; not measured on the gateway yet.
- **The deletion store keeps polling after the company closes** (guard re-verdict note 1): `CompanyGate.tsx:253`
  attaches the record above the `closed` return (`:318`), so after closure a poll takes the account path and gets 404
  `OPERATION_NOT_FOUND` — the line goes «unreadable» until «Check again». The comment at `projectDeletions.ts:262-264`
  claims closure detaches; it doesn't. Fix: attach only while `entry.status === "open"`, plus a gate-level test that a
  closure stops `getTenantOperation`.
- **`isComposing` before the Enter-repeat guard** in the step's `onKeyDown` (art-director nit): no practical
  difference today; R8 says composition is ignored for Enter.
- **The unlisted lost-202 sentence has no browser frame**: the mock never re-reads the list while the step is open,
  so it is pinned by `ProjectDeletionStep.test.tsx` only.
- **No mock-level test for `MFA_REQUIRED` on the deletion routes** (release-reviewer, rebase onto TAS-510): the text
  mapping is pinned (`projectDeletionText.test.ts`), but nothing drives `deleteProjectIrreversibly` or the deletion
  branch of `getTenantOperation` with `adminSessionsUncoded: true` — a reorder of the route's checks would pass. One case
  in `MockTenantServer.projectDeletion.test.ts`: GLOBAL_ADMIN plus the hook → 403, no deletion stored.

### Left by TAS-590 and TAS-591 (UI-01: the classic session and the companies audit, 2026-12-14)

- **The login and refresh schemas mark no field `required`** (frontend-builder, release-reviewer 3): at develop
  `38459ba2` `LoginResponseDto` and `RefreshResponseDto` list `accessToken`, `refreshToken`, `expiresIn` with no
  `required`. The client now refuses an answer without both tokens (TAS-590). A backend ask for
  `required: [accessToken, refreshToken]` is worth one line on the next contract story; classic retires with TAS-561, so
  no ticket of its own.
- **Three sign-in answers still throw a plain `Error` with a client sentence** (release-reviewer 3): `toOAuthExchange`,
  `completeOAuthSignup` and the company `createSession`. The token pair is already checked before anything is stored, so
  nothing half-written is possible; only the wording differs from «Sign-in failed.». Route them through
  `MalformedAnswerError`.
- **A malformed 2xx company session is dropped without a revoke** (frontend-builder): it dies with its parent account
  session. Revoke it best-effort like `revokeQuietly` does.
- **The web account family detects «rotated elsewhere» by comparing access-token strings** in the shared record
  (frontend-builder): if the server ever returned the same string on rotation, one extra rotation would follow, bounded.
  The classic client uses a generation counter since TAS-591; the record has no field for one.
- **A late request's direct retry may be the first to meet a refused renewed pair** (release-reviewer 2, within
  TAS-591's spec): then the session ends without a refresh attempt; which of a wave's requests sees the refusal first
  decides between a refresh and an expiry. Measured on develop `38459ba2` (api-contract-guard): a freshly minted classic
  access token is refused only on a `password_version` mismatch or a missing user (`AuthServiceImpl.java:326-339`), and
  the only writer of `password_version` revokes the whole refresh chain (`PasswordRecoveryStore.java:417,443`) — a
  refresh would have failed too. Revisit only if the backend ever refuses a fresh access token for another reason.
- **`MalformedAnswerError` drops the request id** (api-contract-guard 2): the gateway sets `X-Request-Id` on every
  answer, 200s included (`GatewayRequestExecutor.java:52`, exposed by CORS), but an unreadable sign-in or refresh answer
  reaches `ErrorNote` with none. Read the header onto the error where it is built. Pre-existing pattern; unreachable on
  develop.
- **No test pins «logout while a sign-in is out stores nothing»** (release-reviewer round 2, note 1): if `logout()`
  stopped moving `signInVersion`, all 32 classic-session tests would still pass. The code is right (probed); one short
  case in `RestTaskaApi.classicSession.test.ts`.

### Left by TAS-537 (the companies switch-over rehearsal, `e2e-stand/`, backend develop `38459ba2`, 2026-12-14)

- **S13 exercises only the Data catalog** (api-contract-guard N3): after TAS-592 sends `X-Admin-Scope: PLATFORM`, the
  rehearsal still does not touch the other five platform routes (rows, a row, audit entries, outbox summary, outbox
  retry). One more read in S13 once TAS-592 lands.
- **S11(b) message names a top-level code it does not pin** (api-contract-guard L1, `companies.rehearsal.ts` ~880):
  it checks `details.code` MEMBERSHIP_INACTIVE only, which is the discriminant; pin `PERMISSION_DENIED` or reword.
- **S11(b) is pinned to today's backend** (api-contract-guard residual): at `38459ba2` removing a member revokes no
  company session, so a live bearer answers 403 MEMBERSHIP_INACTIVE. If the backend starts revoking on removal, the
  step will FAIL with 401 while the backend is right — update the expectation then.
- **No classic logout for S0's abort**: if the stand is still classic, S0 stops the run but the classic pair it minted
  stays alive until expiry — the contract has no classic logout route. Start the run only after the switch (README).
- **`file` mailbox mode never ran end to end**: only `harness` mode ran (r4–r7). The window is its first real run.
- **A failure can put a test account's e-mail into `results.md`** (release-reviewer round 2): locators named after an
  address (S11's revoke button, the `.filter({ hasText: email })` rows) surface it through Playwright's error text,
  while README says addresses never reach the results. Test accounts only, no credentials; redact them or soften README.
- **Results do not record the commit that produced them** (release-reviewer round 2): add `git rev-parse HEAD` (or a
  `TASKA_REHEARSAL_FRONTEND_SHA`) to the results header.

### Left by TAS-592 (catch-up to backend develop `38459ba2`, sign-out through the gateway, 2026-12-15)

Backend asks are [TAS-609](https://jira.ozero.dev/browse/TAS-609) (export refusals without a reason, the yml's gaps on
invitations and the password, the invitations filter by two states). The paid operations left out are listed in
`API-DIVERGENCE.md` «TAS-592».

- **On the stand only the CORS preflights and, after the deploy, the `/reset-password/` landing were measured.** Sign-out on the server, its cascade, Taska Admin's reads with
  `X-Admin-Scope` and the two-company run belong to the TAS-537 probe, which needs the owner's sign-in.
- **The export page names no cause for a paused or blocked company** until TAS-609 E-1: the element carries no
  restriction, and the page does not borrow one.
- **Members reads the invitations twice** (PENDING, then EXPIRED) until TAS-609 E-4: the filter takes one state.
- **Capabilities are not read again after a refused export start** (frontend-builder): the note says why, and the next
  return to the tab reads them.
- **The mock's INVITATIONS hook covers create and resend only**; accept and preview do not consult it.
- **«Marked projects» in the invite dialog is covered by `CompanyMembersSection.test.tsx` only**: the mock's project
  store lives in page memory, so a browser cannot reach the state.
- **The billing screens' shapes were not compared with the gateway's published schemas** (they were built on the
  blueprint). Do it with the first paid story.
- **Taska Admin's avatar upload** (`uploadUserAvatar` for another account) has no story.
- **Taska Admin's Data and Events show only auth-service on a web session**: project, issue and the rest need the
  administrative company session, TAS-521.
- **The sign-out `DELETE` has no `keepalive`** (release-reviewer, untested idea): a page closed in flight drops its own
  record on `pagehide`, but the request may die with it, and the server session then lives until it expires. It is a
  cross-origin call with a preflight; measure `keepalive` in all three engines before adding it.
- **Behind a company switch that hangs for 8 seconds the sign-out `DELETE` is never sent** (api-contract-guard,
  `webSession.ts` `signOut`): the reader is signed out here and told it was not confirmed, the server session lives until
  it expires. Send the `DELETE` at the press instead of after the switch: the server locks the account for both.
  The next sign-in waits behind that switch too, with no bound (release-reviewer, `signIn`); a reload clears it.
- **`companies-tabs.spec.ts:53` can miss its skeletons under load** (release-reviewer): the mock holds the projects for 2 s
  after a reload. Hold them until the skeleton has been seen, then release; from TAS-500, not this story.
- **The activation card's unconfirmed sign-out is not in Email's description** (art-director): focus lands on Email, which is
  described by «Password set…» only. Give the line an id and describe Email by both when both are shown
  (`LoginScreen.tsx`); R2's «Email по-прежнему описан второй строкой» changes with it.
- **`/account`: «choose Change email and enter it again» stays at the code step** (art-director), where «Change email» is the
  submit button. Hide it once the code is sent, bring it back on «Start over».
- **`AdminApp.test.tsx` «refuses a USER…» can fail on a slow runner** (orchestrator; CI of PR #174, green on the rerun): it
  asks for focus the moment the heading appears, and the card focuses it in an effect that runs a little later. Under load
  4 late of 450 runs on main and 4 of 450 on TAS-592, never missing. Wrap the focus check in `waitFor`.
- **Taska Admin's mock offers a Retry the server never lists** (frontend-builder, api-contract-guard): its Events show every
  service, and the stuck `issue.assigned` row is refused 403. Narrow the mock's lists to `auth` on a web session.
- **A tab restored from the page cache after another tab signed out** gets no `storage` event and learns of it on its next
  request (frontend-builder, from the code).

### Left by TAS-611 (the landing at `/welcome/`, 2026-12-15)

Backend ask: [TAS-612](https://jira.ozero.dev/browse/TAS-612) (no issue or project notifications in native). What has to hold
on the stand before the page is announced, linked or indexed is in `API-DIVERGENCE.md` «TAS-611»; the owner opened it by
link on 2026-12-15.

- **The landing's feature list does not fold on a phone held sideways** (art-director, PR #177): from 640 px wide it is all open,
  6.4 screens at 844×390 and 7.0 at 667×375. The owner asked about the upright phone.
- **The landing's bar is taller at 320 px until the web font arrives** (release-reviewer, PR #177): it wraps in the fallback
  font, 78 px instead of 52; layout shift 0.133 with fonts delayed by 700 ms, 0.0015 at 390. A tighter gap below 360 px
  should do; not tried.
- **The landing's folding rows have not been seen on a real phone** (art-director, PR #177): on a small iPhone Safari's bars may
  carry the window across the 576 px limit while scrolling, so the pinned stack could come and go.
- **ChatGPT cannot be connected yet** (api-contract-guard): `OAuthClients.java:115-116` refuses `jwks_uri` and any client
  authentication but `none`, and ChatGPT sends both; Cursor has had no real run. The landing names Claude only. Settings
  still shows the steps for all three.
- **Seen in Chromium only.** Safari, Firefox, a real phone and a screen reader have not opened the page.
- **The product's dark primary button is 3.85:1** (§4.1). The landing darkens its own; the product's recipe is unchanged.
- **The `github-pages` environment still allows deploys from `feature/TAS-136`** (api-contract-guard), an old branch. Remove
  the rule in the repository's settings; the owner's to do.
- **A failure in the landing's prerender stops the product's deploy too** (release-reviewer): the three builds are one chain.
  PR CI runs the same build, so it would be red there first. Accepted.
