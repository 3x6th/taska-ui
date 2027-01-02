# Gateway divergence record

`docs/contract/openapi.yml` — vendored from the backend repository — states
what the API Gateway is *meant* to do. `api.taska.ozero.dev` states what it
*does*. This file records every place the frontend compensates for a gap
between the two, and every place the contract is silent on something the UI
needs. The frontend adapts to the backend, never the other way around.

An undocumented workaround is a blocking finding for `api-contract-guard`. The
point of the file is that compensations stay visible and removable instead of
dissolving into component code where nobody can find them again.

> **Re-baselined 2026-08-03.** The first version of this file audited against
> `design_handoff_taska/api-gateway-rest-draft.md`, which predates the
> gateway's existence. Most "divergences" found on that baseline were the
> draft being stale: the deployed issue routes (`/api/v1/issues/{issueId}`),
> full-object `PUT` update, `PUT …/transition/{transitionId}`, the flat
> `{code, message}` error body, and the comment endpoints with their
> `pageSize` cap of 50 **are the contract**, and `RestTaskaApi` conforms to
> it. Withdrawn entries are in `HARNESS.md`'s record, not silently deleted.

## Format

Each entry names the endpoint, the observed behaviour, what the UI does
instead, how the compensation is switched off, and the Jira key that removes
it. Entries are deleted only when the compensating code is deleted.

---

## Runtime differs from the contract

Headings starting with "Closed by" are settled and kept for their history;
everything else here is live. A closed entry may still carry a live sub-fact —
it says so in its own first paragraph when it does, because closing a heading
is cheaper than splitting an entry and the reader has to be told which.


### TAS-602 · Global administrator opening an owned company (TAS-537, 2026-12-14)

- **Observed in Chrome on the native stand.** An active `GLOBAL_ADMIN` appeared
  as Owner in Members. Projects listed one project. Opening its board showed
  “Page not found”. The board uses this screen for both a missing and a
  forbidden `GET /api/v1/projects/{projectId}/context` (§4.18). The exact HTTP
  status was unavailable. The project remained listed.
- **Other reads in that session** (GET under `/api/v1`). The profile showed the
  account name and role. Its `/users/me/notification-preferences` read showed
  “Current company membership required”. Both `/users/me/access-tokens` and
  `/users/me/connected-apps` showed `PERMISSION_DENIED`. The plan read
  (`/tenants/{tenantId}/billing/entitlement`) failed while usage loaded.
  [TAS-602](https://jira.ozero.dev/browse/TAS-602) records the four request IDs.
- **Backend evidence at develop `38459ba2`.** The stand served the same OpenAPI
  file. `POST /auth/tenant-sessions` accepts only `tenantId` in the body.
  After MFA, `WebSessionStore.openTenant` selects an administrative session
  without a membership generation even for an owner. Notifications and
  entitlement call `ManagedDomainReads.actorMembership`, which requires a
  matching generation. With the same simulated active owner record, the real
  method returned “Current company membership required” for the administrative
  session and accepted a member session with the matching version.
- **Local policy check, separate from the live observations.** With a synthetic
  administrative web session for one company, `AuthRpcTrustBackend.validWebAdminTarget`
  allowed the project list, context and workflow reads. It denied
  `readProjectLabels` (required by `TenantProjectApi.context`) and both personal
  lists. The stage configuration at `6080e657` also lists only `WEB_GLOBAL`
  for `ListConnectedApps`. Settings uses the selected company's `WEB_TENANT`.
  The failing RPCs still need confirmation in server traces.
- **Compensation: none.** Retest the existing project and all four reads after
  TAS-602, including after refresh. Check a regular owner separately. This
  observation covers one account and does not complete the two-company probe.

### TAS-511 · Replacing an OAuth grant (2026-12-21)

- **Source check only.** At backend `a5afe23b`, `AdminGrantStore.java:246–249` requires the original
  type and exact OAuth client ID for a replacement. The list exposes neither a client ID nor a secret.
  `AdminGrantRequestDto` carries the ID on input. The output chain omits it in
  `AdminGrantStore.grant`, `tenant-context.proto` (`AdminGrant`), `AdminIntegrationGrantsController.grant`
  and `AdminGrantDto`. The client ID is distinct from a client secret.
- **UI.** Keep the type fixed. Require the original client ID again for OAuth, explain that a successful
  replacement invalidates the connection and let the server check the ID. Never guess or recover it
  from local history. A future prefilled value would require the server to return the client ID.
- **Version zero.** The published DTO allows `"0"`, and the two OpenAPI `If-Match` parameters allow
  quoted digits. At `a5afe23b`, [AdminIntegrationGrantsController.mutation](https://github.com/VladislavYurin/taska-backend/blob/a5afe23b/api-gateway/src/main/java/ru/taska/controller/AdminIntegrationGrantsController.java#L102-L109)
  requires 1–19 decimal digits starting with 1–9 for both replacement and revocation. Read a zero
  version as supplied and withhold these actions. Do not increment it locally. Recheck when the
  gateway and published header schema agree. No zero-valued grant was observed on the stand.
- **Refusals differ from the yml** (source at `a5afe23b`, not measured). `/admin/integration-grants` is missing from
  `RestErrorContract.COMPANY_PATHS`, so it answers in the legacy envelope: a stale version is 409 `ABORTED` with
  `details.code=VERSION_CONFLICT` (yml: 412), a missing `If-Match` is 400 `FAILED_PRECONDITION` (yml: 428), a
  non-admin is 403 `PERMISSION_DENIED`, and `violations` never come, so a wrong client ID marks no field. The
  screen accepts both conflict forms. **Compensation: none.**
- **An «Active» grant may be dead.** `AdminGrantAuthority.java:40` accepts a grant only while its
  `issued_auth_version` equals the user's; a change of the administrator's email, or a block and unblock, raises
  that. The list does not say so. The UI shows what the list says; Replace then gets 403, Revoke still works.
  Removed by TAS-617, with the refusal format above.
  **Compensation: none.**
- **Scope.** This updates the TAS-592 inventory for integration grants in the web-session build of
  Taska Admin. No new runtime measurement or deployment is claimed.

### TAS-611 · Native mode sends no issue or project notifications; what the landing waits for (2026-12-15)

- **Read in code at backend develop `56bf9a9d`, not measured on the stand** (`api-contract-guard`, re-read by the
  orchestrator). notification-service's native profile turns its Kafka listener off
  (`application-tenant-storage.yml`) and `NativeNotificationEvents.handle` refuses broker events. The one way in is the
  signed `NotificationIngressService.PublishTenantEvent`, and neither issue-service nor project-service calls it: the
  only caller is the harness's `NotificationIngressProbe`, for which `notification_inbox_e2e.py` sets up the trust rule. An assignment, a comment or a status
  change reaches nobody in Taska, by email or in Telegram.
- **Texts.** Native email says «New notification in Taska» and names no issue; native Telegram is still Russian and
  shows the company's UUID (`NativeDeliveryWorker.java:242-261`).
- **The UI instead:** nothing. The bell shows what the inbox holds. **Compensation: none.**
- **Removal:** [TAS-612](https://jira.ozero.dev/browse/TAS-612).

**Announcing the landing.** `/welcome/` is on the Pages site only while the repository variable `TASKA_LANDING` is `true`
(GitHub compares without case); a change takes effect with a new run on main. The owner asked for it on 2026-12-15, to
show the page by link before the list below was confirmed. `api-contract-guard` had approved the merge with the page off
the site, not its opening. So nothing in the product links to it and it carries `noindex`. Before the page is announced,
linked or indexed, confirm each line on the stand, or take the sentence off the page; then remove `noindex`:

| The page says | Waits for |
|---|---|
| The product is Ladzu, at ladzu.app | the name in the backend's mail, notifications, Telegram, OAuth and MCP texts, still Taska: TAS-615; the domain (no DNS record on 2026-12-15): Pages, the gateway's CORS, the OAuth return addresses, the links in mail; then `VITE_SITE_URL` |
| Get started | activation mail: TAS-601 deployed (TAS-610) |
| The people on an issue are told, in Ladzu, by email or in Telegram | TAS-612, Telegram's text in English included; TAS-605 (email and Telegram go only to listed companies) |
| Invitations by email | a new company's mail without an operator: TAS-605 |
| Hand it to your AI app; connected apps | Claude connected through OAuth with no operator's help, one write from it in a native free company, then disconnected; `FREE_MCP` defaults to false |
| Access tokens | one created, used and revoked in a native free company; `FREE_PERSONAL_API_TOKENS` defaults to false |
| Change a role, suspend, reactivate, remove, leave; rename or pause the company; activity log; export | the rest of the TAS-537 probe; the rehearsal of 2026-12-14 covered only creating a company, inviting, switching and removing a member |
| Name and photo, recover a password, change an email, delete the account | the same probe, through the UI |
| Files, comments, editing in place, links, watchers, work log, labels, own workflows and types, moving a card, search, archive | one pass in a native company, with a file uploaded from a browser; the rehearsal only created a project and an issue |

### TAS-601 · Email registration on the native stand (TAS-537, 2026-12-14)

- **Endpoints.** `GET /api/v1/auth/methods` advertises `signupEnabled: true`.
  `POST /api/v1/auth/signup` intentionally returns the same 202 for every
  address. The response alone cannot establish that the email was delivered.
- **Observed.** Three fresh test aliases received 202. No activation message
  was found in the receiving mailbox, including spam. Client request IDs are
  recorded in [TAS-601](https://jira.ozero.dev/browse/TAS-601).
- **Backend at 38459ba2.** `EmailSignupTransaction` queues `USER_INVITED`.
  In `tenant-storage` the notification service disables the classic Kafka
  listener and invitation scheduler. `NativeNotificationEvents.account`
  rejects that event. A company invitation is a separate flow.
- **Compensation: none.** The UI keeps the uniform “Check your email” response.
  Resume TAS-537 after private signup delivery works. Confirm the link,
  activation and web sign-in for both owners before testing company isolation.

### TAS-517 · Available bank and refund evidence (2026-12-21)

- **Source check at backend `a5afe23b`.** This qualifies the historical TAS-592 inventory for Taska
  Admin. It does not establish a deployed revision. No live financial operation was attempted.
- **Receipt links.** `PaymentFactDto` has no tenant ID. Its invoice ID is optional. Its source reference
  identifies the financial fact. It cannot fill in an absent evidence reference. Show the links that
  exist, including the assigned tenant on `UnmatchedWireReceiptDto`, without looking up every company.
  The available timestamps, actors, evidence and outcomes give a partial history. There is no single
  payment timeline resource. The audit log is a separate view.
- **Late returns.** `WireExceptions.reserve` records a `LATE` settlement case and can return a refund
  ID. `RefundHistory.get` and the page query in `SubscriptionRefunds` use invoice refund requests and
  `excess_return_details`. That view in `0021-excess-return.sql` is limited to applied initial
  overpayments. A returned reference cannot guarantee a row in either read, a completed transfer
  or a date for the bank to credit the account. Keep the reference and the server's outcome visible.
- **Independent paid coverage (D251).** After a partial loss, the outcome records the revocation
  of the linked period. In `PaymentDisputes`, `affectsCurrentCoverage` applies only to an open dispute.
  It cannot answer whether another paid period is active after a final decision. The separate check
  in `RefundPrincipal` is internal. The UI can state the condition for a new full payment. To state
  a company's actual need for a new payment, the server must return that result with the outcome
  or an authorized summary. Do not scan payment periods or compare them to the browser clock.
- **Excess returns answer in the legacy envelope.** `/admin/billing/unallocated-returns` is missing from
  `RestErrorContract.COMPANY_PATHS`, so the top-level code is the gRPC name and the domain code is in `details.code`,
  without `violations`. The screen reads both forms.
- **Removal:** [TAS-616](https://jira.ozero.dev/browse/TAS-616) for late returns, the coverage flag, the dispute's
  provider references and this envelope. **Compensation: none.**
- **Limits.** No inferred links, proportional coverage, locally computed SLA or made-up fees. Use the
  server's dates, amounts and fee bearer when present. Showing a decision does not certify its audit
  entry. End-to-end audit and settlement still require backend acceptance.

### Closed by TAS-154: `GET /projects/{projectId}` answers 200

- **Endpoint:** `GET /api/v1/projects/{projectId}`
- **Contract:** `200` with `ProjectResponseDto`.
- **Observed 2026-08-12**, signed in as `admin` (`GLOBAL_ADMIN`), against the
  deployed gateway: **500** `{"code":"INTERNAL","message":"Internal error"}` for
  all seven real project ids, without exception. Request ids
  `fe1d39e6-b34c-45d6-9fd3-5c4ddee7dd73` and
  `9a5533b2-7d21-4c8f-bf1b-4c814b021ce7`.
  - `GET /projects` (the list) answers `200` with all seven projects, so the
    data is readable — it is the single-project read that fails.
  - A **nonexistent** id answers a clean `404 NOT_FOUND: "Project not found"`.
    A valid id 500s and an invalid one 404s, which places the fault *after* the
    project row is resolved — in mapping or serialising the found record, not in
    the lookup. Same diagnostic shape used to localise the admin-service 500
    below.
  - `…/issues`, `…/workflow` and `GET /issues/{id}` all answer `200`.
- **Compensation:** none, and none is appropriate — the frontend does not work
  around a server fault.
- **User-visible effect as first observed on 2026-08-12, before the same day's
  fixes.** Kept in the past tense on purpose: this is what the 500 did to the
  shipped build, and it is why TAS-163 exists. What it does *now* is the bullet
  below. This single 500 disabled the product's core gesture. Because the
  contract has no membership endpoint (see TAS-137 below),
  `HybridTaskaApi.getMembership` synthesised the caller's role from
  `getProject` + `getCurrentUser`. The 500 rejected that query,
  `membershipQuery.data` was `undefined`, `canEdit` was `false`, and every
  column was a `useDroppable({disabled: true})` — so **no card could be dragged
  to any status, on desktop or on touch**. Verified in the browser: the card
  lifted and followed the cursor, no column ever reported `is-over`, nothing
  moved, and nothing was said. `VITE_TASKA_ASSUME_PROJECT_ADMIN` did not rescue
  it, because the flag was read *inside* `getMembership`, which rejected earlier
  on its `Promise.all`. On the projects screen the same rejection travelled
  through `listMembers` and collapsed the whole `Promise.all`, so every card
  read "0 issues / 0 members" while the issue lists themselves loaded fine.
- **The frontend half is a real defect of ours, not just fallout:** a failed
  role read must not be indistinguishable from `VIEWER`, and an unknown count
  must not render as `0`. Tracked as
  [TAS-163](https://jira.ozero.dev/browse/TAS-163) and fixed on
  `fix/TAS-163-board-resilience`; this entry stays open until the gateway is
  fixed regardless.
- **Drag came back on 2026-08-12, six days before the 500 did.**
  `getMembership` stopped reading the project when
  `VITE_TASKA_ASSUME_PROJECT_ADMIN` is on (see the membership entry below), so
  this endpoint stopped deciding whether anyone may write. Everything else the
  500 broke it went on breaking until the fix below: no project name, no key,
  no member list, no assignee row. The lesson outlives the bug — a working
  board was never evidence that this endpoint worked.
- **Fixed on the stand, verified 2026-08-18** with a `GLOBAL_ADMIN` token
  against `api.taska.ozero.dev`, on backend `7fb303b53ba6`: **200** with a full
  `ProjectResponseDto` for three ids spanning the range that used to fail —
  `c9594240…` (`API`, created 2026-07-30, one of the seven originally observed),
  `9e6ee639…` (`TEST_154`) and `c2ed3fd0…` (`TAS`). Not one 500. The fix is
  [TAS-154](https://jira.ozero.dev/browse/TAS-154), which added a membership
  check to `project-service`'s read path — the mapping fault this entry
  localised was in the code that check replaced.
- **The non-member case, observed 2026-08-18** with a second token
  (`defaultUser`, `globalRole: USER`, a member of exactly one project):

  | Request | Answer |
  | --- | --- |
  | `GET /projects/{a project they are a member of}` | **200** with the full DTO |
  | `GET /projects/{an existing project they are not in}` | **403** `PERMISSION_DENIED` "You don't have access to this project" |
  | `GET /projects/{a well-formed id that does not exist}` | **404** `NOT_FOUND` "Project not found" |

  So the refusal is a clean 403 with a domain code, not a 500 and not a
  disguised 404. `isMissingOrForbidden` already covers both the code and the
  status, and `BoardScreen` answers with the Not-found screen — verified end to
  end against the real gateway through the dev proxy: the board URL of a project
  this user is not in draws "This page doesn't exist, or you don't have access
  to it." — the screen's own words — and their own board draws normally. No frontend change needed; the
  compensation written for the 500 turns out to be the right shape for the 403.
- **What is still owed here:** only
  [TAS-137](https://jira.ozero.dev/browse/TAS-137), which removes the coupling
  that turned this endpoint into a permissions outage. **Nothing is owed now
  (TAS-224, 2026-09-16).** TAS-137 did not remove the coupling. It made the
  coupling the contract: the role is a field of this read (`currentUserRole`,
  api-gateway `ProjectMapper.java:52-54` at develop `1cfe4d7`). A failed
  project read now means an unknown role, which is TAS-163's state and is
  drawn as such.
  [TAS-162](https://jira.ozero.dev/browse/TAS-162) is answered, and the
  non-member case this entry used to wait on is the bullet directly above.

### TAS-521 · Directory access and session authority (2026-12-21)

- **Source check only.** At gateway `a5afe23b`, `GET /admin/tenants` lists companies without
  assuming membership. Its 200 response description still says “Current active memberships”.
  The operation's detailed description and server implementation define an audited platform
  directory. Its pages cannot be used to populate the member list.
- **Session mode.** `WebSessionStore.openTenant` chooses an administrative tenant session for a
  current GLOBAL_ADMIN with the required assurance, even if a normal membership also exists.
  The request contains only the tenant ID. Use the actual `AccessSessionDto.administrative` flag,
  keep ordinary membership rows from `GET /tenants` and never grant project permissions from a label.
- **Limit.** The TAS-602 observations above describe an earlier deployment. This UI change covers
  opening, isolation and labelling. It cannot certify which project, board or member-only reads
  a particular deployment allows. No client-side substitute for a refused operation.

### Closed by TAS-263: a failed workflow read was silently replaced by the mock's workflow

**Closed on 2026-10-17. The compensation went in three steps, and this entry
outlived all of them.**

- **TAS-163, on 2026-08-12, the day this entry was written** (`6419634`),
  deleted `fallbackTransitions`, the four transition ids copied from the
  mock's seed. That was the fix this entry asked for. Nothing has posted an
  invented transition id since.
- **TAS-251** (`f45dc24`, 2026-10-10) moved the board off this route onto
  `GET /projects/{projectId}/context`, so a failed workflow is a failed
  context, said in the board's one banner (`contextUnread` in `BoardScreen`).
- **TAS-263** (`aac71ed`) deleted `getWorkflow` from `TaskaApi` and from all
  three implementations, so no client code calls the route.

**What is left, checked in `src` on 2026-10-17:** `MockTaskaApi` holds no
workflow fallback (`HybridTaskaApi`, which had none either, was deleted in
TAS-209). The mock's transition id `55555555-…` is its own seed workflow, which it
serves as its answer, not a substitute for a failed one. `BoardScreen` keeps
`fallbackStatuses`: the contract's three status keys with the board's own
labels and order, and no transitions. `mergeWorkflowStatuses` draws them
before the context answers, after it fails, and for a project whose context
carries no statuses (no allowed type, or TAS-261's empty lists). No drop and
no panel move can resolve a transition from them. That is the loading default
this entry called reasonable, not the failure lie it recorded, so nothing is
left to remove.

The entry as it stood:

- **Endpoint:** `GET /api/v1/projects/{projectId}/workflow`
- **Found by `api-contract-guard`, 2026-08-12.** Pre-existing; recorded now
  because it stopped being unreachable on the stand that day.
- **Compensation:** `BoardScreen`'s `fallbackStatuses` / `fallbackTransitions`
  are used whenever `workflowQuery.data` is undefined — including when the read
  *failed*, not only before it has answered. Their transition ids are
  byte-for-byte the mock's seeded UUIDs (`MockTaskaApi`), so a board whose
  workflow could not be read presents three invented columns as this project's
  workflow, with nothing said, and a drop posts
  `transitionId: "55555555-5555-5555-5555-555555555555"` to a gateway that has
  never heard of it.
- **Why it is newly reachable:** until `getMembership` stopped depending on the
  project read (see the membership entry), a gateway sick enough to fail the
  workflow read was also failing the membership read, so `canEdit` was false and
  every droppable disabled — nothing could be dropped and the fabricated
  workflow was inert. With the flag on, `canEdit` is now unconditionally true on
  the stand, so the fabricated workflow is live. **Since TAS-224 the flag is
  gone:** `canEdit` is ADMIN or MEMBER, from the `currentUserRole` that every
  project read answering 200 carries. For readers in those two roles the
  fabricated workflow is still live.
- **The shape of the bug is this file's whole subject:** the fallback is a
  reasonable *loading* default and a lie as a *failure* default, and one
  `undefined` check cannot tell those apart. Note the notice gate on the board
  covers project, role, issues, transition and drag — but not the workflow.
- **Fix:** treat the failure separately from the wait (`useUnanswered`, as the
  other four queries now do), say so, and refuse a drop whose transition came
  from the fallback rather than posting an id the server cannot know.
- **Removal:** the fix above; there is no backend ask here. The endpoint answers
  `200` on the stand today.
- **Since TAS-251 the board no longer calls this route.** Its workflows come
  from `GET /projects/{projectId}/context` (see "Backend PR #169 (TAS-212), merged" below),
  so a failed workflow is a failed context — said in the board's one banner — and
  the fallback columns are also what a project that allows no issue type gets.
  Neither case offers a move.

### TAS-530 · Administrative account deletion after reload (2026-12-24)

- **Source.** In [the gateway contract](../contract/openapi.yml#L6510) at `a5afe23b`,
  `POST /api/v1/admin/accounts/{userId}/deletion` accepts a command and returns an operation.
  There is no administrative read by operation ID to recover its state after reload.
- **Impact.** Show acceptance and the supplied operation details in the current view.
  Losing the view leaves completion unverified. A blocked login or a missing account cannot
  establish that cleanup finished. The self-service deletion endpoint belongs to another actor.
- **Compensation: none.** Do not resubmit a deletion or infer its result. Remove this entry
  when administrators can read the operation and a reload test verifies the final state.

### TAS-530 · Business flags in Taska Admin (2026-12-21)

- **Source check at backend `a5afe23b`.** The published gateway has the account and company
  operations. It omits the list and update routes for platform flags in
  [the B2B contract](../contract/b2b/b2b-openapi.yaml#L3786). The service's gRPC implementation in
  `PlatformFlags.java` handles boolean values and durations in seconds. A gRPC method does not
  provide a browser route.
- **Invitation lifetime.** The seed in `0003-platform-flags.sql` is only the initial registry.
  At `a5afe23b`, `tenant-service/src/main/resources/db/changelog/db.changelog-master.yaml:662`
  includes `0021-tenant-invitations.sql`. Lines 60–62 register `INVITATION_TTL_SECONDS` as a
  duration from 60 to 2592000 seconds, default 604800, with initial version one.
  `tenant-service/src/main/java/ru/taska/tenant/TenantInvitations.java:467–481` reads the
  effective value for new invitations. The mock models that behavior. This does not expose
  flag management through the public gateway.
- **Versions for flags and plan drafts.** The blueprint allows reading a zero version. Both
  `0003-platform-flags.sql` and `0001-catalog.sql` require positive versions. The update in
  `PlatformFlags` rejects a zero precondition. Publication in `BillingCatalog` needs the current
  draft version, starting at one. Show zero as read-only and require a positive server version
  before offering a change. Recheck these preconditions when the REST surface is published.
- **UI.** Exercise the target contract on local mocks. In REST mode explain that the service is
  unavailable and do not send a command. No fallback from a failed REST call. Unknown values
  cannot be changed. Switch to live reads and versioned updates only after gateway publication
  and a contract check against TAS-462.

### TAS-530 · Plan draft and publication (2026-12-21)

- **Source check at the same revision.** The two POSTs in
  [the B2B contract](../contract/b2b/b2b-openapi.yaml#L3062) are absent from gateway OpenAPI.
  The service implements catalog changes in `BillingCatalog.java`. In `PlanTermsCalendar.java`
  existing subscribers receive terms according to notification and their own subscription dates.
  `publishedAt` does not provide a universal effective date.
- **UI.** The REST catalog remains readable through `GET /billing/plans`. Draft and publish
  against the target on mocks only. In REST, explain why writes are unavailable. Never synthesize
  a single date or promise immediate application to current subscriptions. Revisit when TAS-313
  and TAS-483 have public gateway operations and clarify any need for an effective-date input.
  These are source and local UI checks. No platform flag or price has been changed on the stand.
- **Choosing a published FREE plan.** Publishing a different plan code creates a new choice.
  For an explicit switch, `SubscriptionPlanChanges.choose` uses the selected version id.
  A different version of the same code still requires notice. Without a pending change, choosing
  the current FREE version leaves the subscription version unchanged. The bound actor can reuse
  FREE in the same company (`FreeEligibilityLedger.java`). The client remembers this binding
  in memory only after an immediate switch. A refusal alone cannot identify the bound company.
  The server remains authoritative for every selection.

### Closed by TAS-173: the UI's status keys are open too

- **Endpoint:** `GET /api/v1/projects/{projectId}/context`, its
  `workflows[].workflow.statuses`, and every issue's `status`. Until TAS-251
  the board read the statuses from `GET /api/v1/projects/{projectId}/workflow`,
  which no client code calls since TAS-263 deleted `getWorkflow`. Both answer
  the same `WorkflowStatusDto`.
- **Contract:** `statusKey` and `category` are deliberately unconstrained
  strings — the description says the enum is omitted "для расширяемости".
  Backend PR #200 (TAS-206, `7cdcf28`, merged and deployed with develop
  `398285c` on 2026-10-19) keeps that and says so in words: the key is open,
  not bounded by an enum.
- **Was:** both were modelled as the closed `IssueStatus` union, and
  `statusLabels` / `statusColors` (`src/lib/format.ts`) were indexed by the
  wire value. `RestTaskaApi.getProjectContext` passed `statuses` through as
  sent, so nothing narrowed a key between the wire and the union. A fourth
  key's **column** was labelled correctly — the heading prints the server's
  `status.name` — but its dot had no colour, the panel's status pill was
  empty, a refused move read "no transition from undefined to undefined", the
  history read "moved undefined to …", and an issue whose status matched no
  column was **not drawn but still counted** ("10 of 10" over nine cards).
  Since backend #183 (deployed 2026-10-16) the keys arrive: probed with a token
  on 2026-10-19, three statuses for each of TASK, BUG and STORY (request
  `00f7c880-d17a-4b44-82f5-ceeffc1c0216`). An earlier version of this entry
  said the column would have no label; that was wrong.
- **Now (TAS-173):** `statusKey`, `category` and `Issue.status` are open codes
  (`IssueStatusKey = IssueStatus | (string & {})`). Labels go through
  `statusLabel`: the workflow status's own `name` when it has no Cyrillic
  (workflow names are project configuration, and English in workflow-service's
  seed), else the build's English label, else the key verbatim. Colours go by
  key, then by `category` when that is one of the three known, then a neutral
  ring (DESIGN.md §2.2). Columns are built from the workflows the context
  sent, not from the types this build knows, so an unknown type's workflow
  draws its columns. An issue that matches no column is drawn in one trailing,
  non-droppable "Other statuses" group (DESIGN.md §4.9), so the counter equals
  the cards drawn.
- **`GET /meta` is not the source here, and is not meant to be.** It carries
  no status keys: statuses are per-project workflow configuration, so the
  context (TAS-212) is their source.
- **Compensation:** none — this is reading an open field as open.

### Closed by measurement: `GET /meta` named its values in Russian, and the UI is English

- **Endpoint:** `GET /api/v1/meta` (backend TAS-217, PR #196, `f453171`,
  merged and deployed 2026-10-19).
- **Contract:** `*MetaPairDto.name` is "Человекочитаемое название значения";
  no language is stated and `Accept-Language` is not a parameter.
- **Runtime:** every `name` is Russian — probed 2026-10-19 (request
  `66c3e9d7-1a3f-422e-bece-b196cd61b60d`): `TASK` «Задача», `LOW` «Низкий»,
  `BLOCKS` «Блокирует», `LOCKED` «Залочен». They are literals in the five
  `switch`es of `MetaServiceImpl` (develop `7d4f739`). The same probe saw
  `ETag` with `Cache-Control: no-cache, private`, a 304 on a matching
  `If-None-Match` (`8341eb03-e262-4115-b5e6-eb2ccecbd131`) and 401 without a
  token.
- **Compensation:** `enumLabel` (`src/lib/enumLabel.ts`) uses the server's
  `name` for a code this build does not know only when `isEnglishName(name)`
  holds: non-blank and no `\p{Script=Cyrillic}` letter. Otherwise it prints
  the code verbatim. Codes this build knows keep its own English labels
  whatever `/meta` says (owner, 2026-10-19). Today every name fails the check,
  so an unknown code reads as itself (`EPIC`).
- **Closed 2026-10-19 by measurement.** Backend PR #201
  ([TAS-264](https://jira.ozero.dev/browse/TAS-264), merge `9aea7e3`, deployed
  17:47 UTC): every `name` is English, every pair carries `selectable`, and
  `linkViewTypes` lists the inverse directions — probed with a token the same
  day (`b8cc7a79-8bfe-46d1-892d-5e51f098b666`), no Cyrillic anywhere.
- **The check stays** (owner, 2026-10-19: «логику с кириллицей не правь»):
  `isEnglishName` is no longer a compensation but DESIGN.md §6's standing rule
  that the UI stays English — with English names it simply passes them.

### Closed by contract (TAS-297): `GET /meta` lists placeholder values as ordinary rows, and the contract says nothing about which values may be chosen

- **Endpoint:** `GET /api/v1/meta` (`userStatuses`, `notificationTypes`), and
  the `status` field of `GET /api/v1/users/me`.
- **Contract:** at develop `398285c` `UserStatusDto` gains `UNSPECIFIED` and
  `NotificationTypeDto` carries `UNKNOWN`; `*MetaPairDto` has only `code` and
  `name`, so nothing says a value is a placeholder rather than a choice.
- **Runtime:** probed 2026-10-19 after #200 deployed (request
  `f2739711-8300-4418-938c-146716a67cf8`): `userStatuses` lists five rows
  including `UNSPECIFIED` «Не указан», `notificationTypes` twenty-three
  including `UNKNOWN` «Неизвестный тип», as ordinary rows.
- **Compensation:** two, both TAS-173.
  - `selectableCodes` (`src/lib/enumLabel.ts`) never offers `UNSPECIFIED`,
    `UNKNOWN` or `UNRECOGNIZED` in a picker fed by `/meta`
    (`PLACEHOLDER_CODES`). Inert today: the dictionaries that feed pickers,
    priorities and link types, carry no placeholder.
  - `toUserStatus` (`src/api/rest/RestTaskaApi.ts`) maps `UNSPECIFIED` to
    `null`, exactly as `toGlobalRole` does for its zero value, so the profile
    menu reads "—" rather than the code. Same reasoning as the `globalRole`
    entry: a proto zero value means "not stated".
- **Removal:** [TAS-264](https://jira.ozero.dev/browse/TAS-264) / backend PR
  #201 (head `9dc0a4a`, open), which adds `selectable` to every pair. Then
  pickers filter on `selectable === false` instead of the hard-coded list,
  and the `UNSPECIFIED` special case goes, so the served English name prints.
- **Closed in TAS-297 (2026-10-19)**, after #201 merged as `9aea7e3` and was
  probed (`b8cc7a79-8bfe-46d1-892d-5e51f098b666`): every pair carries
  `selectable`, false on `UNKNOWN`, `UNSPECIFIED`,
  `ISSUE_LINK_VIEW_TYPE_UNSPECIFIED` and `UNRECOGNIZED`. `selectableCodes`
  filters on `selectable !== false`; `PLACEHOLDER_CODES` is gone. **The
  `toUserStatus` half stays, reclassified:** mapping `UNSPECIFIED` to `null` is
  not a compensation but the client's reading of a proto zero value as "not
  stated", the same as `toGlobalRole` and `toViewLinkType`; `selectable` is a
  rule about pickers, not about how a value is read (`api-contract-guard`).

### Closed by measurement: `GET /meta` lists eleven notification types; `GET /notifications` sends twenty-two

- **Endpoint:** `GET /api/v1/meta`, `notificationTypes`.
- **Was (develop `7d4f739`, probed 2026-10-19, request
  `66c3e9d7-1a3f-422e-bece-b196cd61b60d`):** eleven codes. `MetaServiceImpl`
  read `NotificationTypeDto.values()` (eleven members), while the gateway's
  `NotificationMapper.toRestNotificationType` mapped thirteen kinds explicitly
  and sent the other nine through `default`; notification-service's own enum
  has twenty-two. That broke TAS-217's own rule.
- **Compensation:** none. The client reads `notificationTypes` into the
  dictionaries and nothing uses it; `Notification.notificationType` stays an
  open string (TAS-243).
- **Removed by:** backend PR #200 (TAS-206, `7cdcf28`, merged as `9f09f31`
  and deployed with develop `398285c` on 2026-10-19): `NotificationTypeDto` is
  twenty-two plus `UNKNOWN`, `$ref`'d from `NotificationResponseDto`, the
  mapper names every case, and `MetaServiceImpl` names every one. **Probed**
  the same day: twenty-three entries (request
  `f2739711-8300-4418-938c-146716a67cf8`). `UNKNOWN` arriving as an ordinary
  row is the entry above.

### Closed by TAS-264 / TAS-297: `GET /meta` named link types in one direction only

- **Endpoint:** `GET /api/v1/meta`, `linkTypes`.
- **Contract:** silent on the inverse direction.
- **Runtime:** `linkTypes` lists the request codes `BLOCKS`, `RELATES_TO`,
  `DUPLICATES`. The links read returns `viewLinkType` for the inverse too
  (`ISSUE_LINK_VIEW_TYPE_IS_BLOCKED_BY`, `…_IS_DUPLICATED_BY`), which has
  neither a code nor a name in `/meta`.
- **Compensation:** `issueLinkTypeLabel` matches the five directional values
  this build knows first, and only then asks `/meta` — by exact code, so an
  inward view code can never borrow an outward request name.
- **Removal:** [TAS-264](https://jira.ozero.dev/browse/TAS-264), its
  `linkViewTypes` item.
- **Closed in TAS-297 (2026-10-19):** #201 added `linkViewTypes` (seven rows,
  prefixed codes, two of them placeholders; probed `b8cc7a79`). `getMeta`
  passes each code through `toViewLinkType` and drops blanks, so stripped
  compares with stripped; link rows label `viewLinkType` from `linkViewTypes`
  and never fall back to `linkTypes`, so "Is blocked by" can never borrow
  "Blocks". The picker keeps `linkTypes`.

### Closed by measurement (TAS-195 pass): `GET /issues/{issueId}` no longer 500s on a commented issue

- **Endpoint:** `GET /api/v1/issues/{issueId}`
- **Contract:** returns the issue with its history (`IssueWithHistoryResponseDto`).
- **Observed:** 500 `"Unknown event type: ISSUE_EVENT_TYPE_COMMENT_CREATED"` —
  the gateway's `IssueMapper.toRestIssueEventType` does not map the comment
  event types that `TAS-109` introduced.
- **Compensation:** none. The frontend does not work around this.
- **User-visible effect (both halves have since changed):** while the N+1
  hydration existed, one commented issue anywhere in a project made the whole
  board fail to load, and the projects screen lost every card's issue count and
  member row with it. TAS-195 removed that multiplier — the board no longer
  reads the detail route — so the blast radius is now the issue panel, rather
  than a board. (The notifications bell's single lookup was the other reader
  until TAS-243 removed it: a notification now carries its own `projectId`.)
  And the fault itself no longer reproduces: **measured 2026-09-08**, three
  issues carrying 1, 1 and 4 comments each answered `200` from
  `GET /issues/{issueId}`, one of them carrying a label as well.

  **A `200` alone would not have closed this, and the reviewer was right to say
  so.** The gateway could have "fixed" the unknown-event `500` by dropping
  events it cannot name, which reads as success and silently empties the
  panel's history. It did not: the returned histories carry `COMMENT_CREATED`,
  and one of them `COMMENT_UPDATED` and `COMMENT_DELETED` as well. `CRM-2`
  settles both families at once — four comments and a label, `LABEL_ADDED` and
  three comment event types in one history, answering `200`.
- **Not observed on 2026-08-12, but that is not an all-clear.** Hydrating every
  issue in all seven projects — 19 `GET /issues/{id}` calls, the exact path that
  used to fail — returned `200` every time. What was *not* established is
  whether any of those 19 issues carries a comment, and without that the run
  says nothing about the failing condition. Treat this as "the bug did not
  appear in a sample of unknown relevance", not as "the bug is fixed". Closing
  it needs a deliberate probe: add a comment to an issue, then read that issue.
- **Removal:** [TAS-139](https://jira.ozero.dev/browse/TAS-139).

### Closed by TAS-263: `GET /projects` reported an empty collection as 404, and the client mapped every 404 to `[]`

**Closed on 2026-10-17 by removing the catch, on a code reading, not a probe.**
On develop `4277199` `ProjectServiceImpl.listMyProjects`
(`ProjectServiceImpl.java:208-215`) streams `findAllByMemberUserId` straight
through, with no `switchIfEmpty`, so an account with no projects gets 200 and
an empty list; the 2026-09-23 reading below still holds.
[TAS-263](https://jira.ozero.dev/browse/TAS-263) (`aac71ed`) deleted the
`try`/`catch` in `RestTaskaApi.listProjects`, so a 404 now reaches the caller
as an error: a misrouted base URL or an undeployed route is said, not drawn as
"you have no projects". Not probed, because a probe needs an account that
owns no projects. If the server ever answers an empty list with 404 again,
the projects screen says "The project list could not be loaded.", which is
what the no-compensation rule asks for.

The entry as it stood:

- **Endpoint:** `GET /api/v1/projects`
- **Contract:** `200` with a project list.
- **Observed:** project-service surfaces "no projects" as `NOT_FOUND`.
- **Compensation:** `RestTaskaApi.listProjects` maps **any** 404 to `[]`, so a
  misrouted base URL or a renamed path after a gateway deploy renders as "you
  have no projects" with no error anywhere.
- **Removal:** [TAS-207](https://jira.ozero.dev/browse/TAS-207), re-filed from
  TAS-141 which closed without it; [TAS-211](https://jira.ozero.dev/browse/TAS-211)
  restates it for the enriched list. Until then
  the catch should at least be narrowed to the specific error `code`.
- **Read again 2026-09-23, not probed:** on `develop` `caf81ee` the path no
  longer produces `NOT_FOUND`. TAS-154 (`0cde8b0`) removed the `switchIfEmpty`,
  and `ProjectServiceImpl.listMyProjects` now streams the repository result
  straight through. A probe needs an account that owns no projects, so this is
  a reading, not a measurement. If it holds, the catch no longer compensates for
  anything and only hides real 404s — including the "No static resource" 404 of
  a route that is not deployed yet, which is exactly what a switch to a new read
  under TAS-202 would meet first. TAS-211 no longer restates the clause: the
  2026-09-23 rewrite keeps `GET /projects` as it is.

### Closed by TAS-147: `globalRole` is on the wire, with both values seen

- **Endpoint:** `GET /api/v1/users/me`
- **Contract:** since backend `25d0cf7000e5` (TAS-147), the response carries
  `globalRole` as `enum [GLOBAL_ADMIN, USER, UNSPECIFIED]`. The DTO has no
  `required` block, so the field is formally optional.
- **Observed 2026-08-18**, on backend `7fb303b53ba6`, with two real tokens:
  `GET /users/me` answers `"globalRole": "GLOBAL_ADMIN"` for `admin` and
  `"globalRole": "USER"` for `defaultUser`. The field is present, spelled as the
  enum spells it, and both live values have now been seen — so what the role
  decides — since TAS-526, Taska Admin's gate and the Members dialog's «Taska Admin › Users»
  link — follows the wire's own answer rather than a default. `UNSPECIFIED` has still never arrived.
- **Compensation:** `RestTaskaApi.getCurrentUser` normalises a missing field,
  `UNSPECIFIED`, and any unrecognised value to `undefined`, and the UI reads
  that as "no role stated". Confirmed against the gateway's own `AuthMapper`,
  where `UNSPECIFIED` is the sink for the proto zero value — so this is a
  faithful reading, not a guess.
- **User-visible effect while the deployment lags:** the Role row is simply
  absent, and — from TAS-152 — the Members dialog names "a global admin" instead of linking Taska
  Admin › Users, and Taska Admin refuses the account. A
  real `GLOBAL_ADMIN` on an older gateway sees the app exactly as a plain user
  does, with nothing anywhere saying why.
- **The part that matters:** "the server said UNSPECIFIED" and "this gateway is
  too old to say" are deliberately indistinguishable in the UI. That is the
  right call for a display-only row and a knowingly lossy one once the value
  decides whether a menu entry exists. Hiding the entry is safe in the
  direction that counts: `/api/v1/readonly/*` is `GLOBAL_ADMIN`-only and
  enumerates `401`/`403`, so the server refuses regardless of what the menu
  shows. Taska Admin's sections must therefore still render a real 403
  rather than treat it as unreachable.
- **What is still owed here:** nothing on the gateway's side — TAS-147 is Done
  at contract level and the runtime was observed on 2026-08-18. The normaliser
  in `RestTaskaApi.getCurrentUser` stays until `UNSPECIFIED` is either seen on
  the wire or dropped from the enum, since it is the only enum member no live
  response has produced.

---

### Closed by TAS-194: `jsonb` values arrived as `JsonByteArrayInput{…}`, and now arrive as JSON

**Closed on the probe this entry insisted on, not on the merge date.** Backend
PR #141 landed 2026-08-27; the entry refused to close on that and asked for one
`issue.outbox_events` row to be read. **Measured 2026-09-08** with a
`GLOBAL_ADMIN` token: twenty rows, every `payload` a clean JSON string, and the
substring `JsonByteArrayInput` absent from the whole response. The first row
reads `{"issueId": "df53f9b1-…", "projectId": "eedc3a5b-…", "actorUserId": …}`.

The mock's malformed seed and the assertion pinning it came out with it. What
did **not** come out is the card's rule — parse as JSON and pretty-print,
otherwise print verbatim — because that was never a compensation: it is
TAS-167's instruction to escalate rather than repair, and it is what makes the
*next* malformed payload visible. The seed was replaced by direct unit tests on
the rule itself, built on values that are simply not JSON rather than on a Java
`toString` this gateway no longer emits. Worth noting why that matters: the old
assertion pinned the *seed*, not the rule, so the rule had no coverage at all
until it was removed and replaced.

The entry as it stood:


- **Endpoints:** `GET /readonly/{service}/{table}` and
  `GET /readonly/{service}/{table}/{id}` — every `jsonb` column,
  `outbox_events.payload` most visibly.
- **Observed:** admin-service's `ListTableRowsMapper.toGrpcValue` has no
  branch for `io.r2dbc.postgresql.codec.Json`, so a jsonb value falls through
  to `value.toString()` and reaches the client as `JsonByteArrayInput{{…}}`.
  Verified twice on 2026-08-25: in the develop source (the fall-through
  branch) and live (a probed `issue.outbox_events` payload begins
  `JsonByteArrayInput{{"issue`). The fix — an `instanceof Json →
  asString()` branch — is in
  [backend PR #141](https://github.com/VladislavYurin/taska-backend/pull/141)
  (TAS-105), **merged 2026-08-27** — the fall-through branch is gone on
  `develop`, replaced by an `instanceof Json → asString()` branch ahead of it.
  **Deployment is established, and the doubt is about the mechanism instead.**
  The summary route out of the same PR answers with real rows, and those rows
  come from admin-service's gRPC rather than from the gateway, so the deployed
  admin-service carries this branch in the same artifact — and so does the
  gateway half of that PR, proven by the same 200. **The residual is smaller
  than it looks, and this entry overstated it once already.** Whether the value
  reaches the mapper as `io.r2dbc.postgresql.codec.Json` is already answered by
  this entry's own 2026-08-25 probe: `JsonByteArrayInput` *is* that class's
  nested `JsonInput` subtype, and the observed prefix is its `toString()`. The
  value that produced `JsonByteArrayInput{{"issue` was an `instanceof Json` by
  construction, so it takes the new branch. What is missing is only that nobody
  has read a payload since the deploy. Probe one `issue.outbox_events` row
  before closing this — as confirmation, not as an open question.
- **The UI instead:** prints it verbatim, never repaired. The card's jsonb
  rule (`src/admin/columns.ts`) is parse-as-JSON → pretty-print,
  anything else → verbatim, so the broken format stays *visible* by design —
  TAS-167's own instruction is to escalate, not to strip the java prefix
  client-side. The mock deliberately seeds one such payload
  (`src/api/mock/MockTaskaApi.ts`), with a test holding the case reachable,
  so the verbatim branch is exercised locally. The fix landed on 2026-08-27; what
  remains here is the seed, which TAS-194 drops.
- **Switch-off:** nothing to switch — the backend fix deployed, and real JSON
  flows into the same rule's pretty-print branch on its own. Note what that does
  *not* switch off: the mock's seed, and the comments naming this a live gap.
  Those are the parts that need a story, which is the difference this whole
  entry is about.
- **Removal:** [TAS-194](https://jira.ozero.dev/browse/TAS-194), same as the
  summary entry below — close the two together. The trigger the old wording
  named, "TAS-105 merging and deploying", happened on 2026-08-27 and closed
  nothing. The reason here is not the summary entry's — this compensation is not
  a quiet note but verbatim text on an event card, and it went unnoticed because
  nobody reads a payload closely and the mock still seeds the broken form
  locally, so the product looks the same either way. Same conclusion by a
  different road: a probe is what closes this, not a merge date. When closing this one, also drop the
  mock's malformed `JsonByteArrayInput` seed and the assertion that pins it
  (`MockTaskaApi.test.ts`): after the fix they model a state the gateway can
  no longer produce.

### A delete with a move that meets a changed registry: the yml says 409 `ISSUE_TYPES_CHANGED`, the Java answers a 503 that never settles

- **Endpoint:** `DELETE /projects/{projectId}/issue-types/{code}` with a move body.
- **Contract** (develop `af7ab57e`): 409 `ABORTED` with `details.reason` `ISSUE_TYPES_CHANGED` when the registry changed under the move.
- **Java** (`d886b031`, read by api-contract-guard on TAS-464, not probed): since TAS-440 the workflow reservation refuses with `ABORTED` `ISSUE_TYPES_CHANGED`, and issue-service with `ISSUE_TYPE_CHANGED` (`IssueTypeMoveService.validateRegistry`). `IssueTypeDeletionCoordinator.REJECTED` does not hold `ABORTED`, so `drive` keeps the operation pending and answers 503 `UNAVAILABLE` `ISSUE_TYPE_DELETION_PENDING`; `recover()` retries it every 5 s and never settles. Until the operation is cleared by hand, the project's type gate stays taken: the context, `GET /workflows` and every type write answer 409 `ISSUE_TYPE_OPERATION_PENDING`. The gate should keep the state from arising, so it is probably rare.
- **What the UI does:** no compensation. The 503 is said as «still being applied» with a repeat, which is true. Since TAS-464 a 409 `ABORTED` `ISSUE_TYPES_CHANGED` re-reads the context and the list on create and on a delete with a move, so the yml's answer is handled the day it arrives.
- **Removal:** [TAS-465](https://jira.ozero.dev/browse/TAS-465) — `ABORTED` in `IssueTypeDeletionCoordinator.REJECTED`, as `IssueTypeCreationCoordinator` and `WorkflowBindingCoordinator` already have it. Then this entry closes; no client change.

---

## The contract is silent or lacks what the UI needs

Same rule as above: "Closed by" is settled, the rest is live.

### Project restore and the archive preconditions exist only in the native tenant profile

- **Found on TAS-540** (develop `a0499412`, backend [TAS-341](https://jira.ozero.dev/browse/TAS-341),
  PR #335); rulings by api-contract-guard.
- **Endpoints:** `POST /api/v1/projects/{projectId}/restore` (new) and
  `DELETE /api/v1/projects/{projectId}` (new optional `If-Match` and `Idempotency-Key`).
- **The yml:** restore is «в native tenant profile» and states 428 for a missing `If-Match`, 412
  for a stale one, 409 `IDEMPOTENCY_CONFLICT`; on archive both headers are «Required in native
  tenant profile». It does not say what the classic profile answers.
- **The stand runs the classic profile.** Measured without a token on 2026-11-20: `X-Request-Id:
  not-a-uuid` on `GET /projects/{uuid}/context` and `GET /project-stats` answers 401
  «Authorization header is missing» echoing `not-a-uuid`; the trusted (native) path of
  `GatewayContextFactory` validates the request id before the token and would answer 400
  «Invalid X-Request-Id». That proves the gateway's flag; project-service's `tenant-storage`
  profile is inferred from the stack deploying as one commit. Restore is deployed: a bad UUID
  400, a good one 401, `/restorex` the static-resource 404.
- **Read in the Java at `a0499412`, not measured:**
  - Restore on classic: `LegacyProjectConfiguration` (`!tenant-storage`) serves
    `GrpcProjectServiceAdapter`, which has no `restoreProject`, so a well-formed request answers
    501 (UNIMPLEMENTED). Without `If-Match` the gateway answers first: 400 `FAILED_PRECONDITION`
    with `details.code` `VERSION_CONFLICT` — not the yml's 428, because classic maps the gRPC code
    (`GatewayErrorHandler`) and the problem statuses apply only when trusted.
  - Archive on classic: with or without the headers the gateway calls the same `archiveProject`
    rpc (`GrpcProjectArchiveClient.archive` is `lifecycle(…, true, null, null)`), the two
    request fields set or not; classic `ProjectArchiveService.archive` never reads `expected_version` or
    `idempotency_key` — a stale `If-Match` archives anyway. A malformed one answers 400.
- **What the UI does:** no restore anywhere, and archive sends neither header — sending `If-Match`
  to a server that does not compare it would be a precondition in name only. The Edit project
  dialog's «Taska cannot restore it.» is true on the classic profile and changes when a restore is
  offered. `ProjectResponseDto.version` is passed through untyped, and on classic it arrives only
  on the answers built from the `Project` entity — `POST /projects`, `PATCH` and `DELETE` — not on
  `GET /projects`, `GET /projects/{id}` or the context's `project`, which are built from
  `ProjectCheckMembershipDto` (no `version`; the gateway sets the field only when the proto has it;
  release-reviewer, read in the Java). It is typed with its first reader, together with the mock
  seeding `"0"` and bumping it on `PATCH` and archive like `@Version` (api-contract-guard).
  **Compensation: none.**
- **Probe that changes nothing,** for a session with a token: `POST /projects/{random uuid}/restore`
  with `If-Match: "0"` and a UUID `Idempotency-Key` — classic 501, native 404.
- **Removal:** the stand switching to the native profile (the companies launch,
  [TAS-537](https://jira.ozero.dev/browse/TAS-537)), which also makes both archive headers
  required for the shared `RestTaskaApi.archiveProject`. Backend ask: a comment on TAS-341
  (2026-11-20) — the yml should state the classic answers, and classic archive should compare
  `expected_version` or refuse the headers.

### Closed by TAS-540 (2026-11-20): The project context drops a type whose workflow read failed, and the UI calls it «no workflow»

- **Closed:** backend [TAS-533](https://jira.ozero.dev/browse/TAS-533) (PR #333, merge
  `d6eb264`, in develop `a0499412` on the stand) took the first option:
  `ProjectServiceImpl.loadProjectWorkflows` leaves a type out only on NOT_FOUND and fails the
  context with the original status on any other workflow read error. Read in the Java, not
  measured — a failed read cannot be produced on the stand on purpose. The «no workflow» wording
  is now true and stays; the comments that said otherwise were corrected in TAS-540. **Live
  sub-fact:** the yml's `getProjectContext` description at `a0499412` still carries the TAS-383
  sentence («Ошибка чтения workflow отдельного типа не отменяет ответ 200…»); the Java wins, and
  the stale text is a comment on TAS-533 (2026-11-20).

- **Found by api-contract-guard on TAS-532** (develop `e35e143e`, backend TAS-383, PR #272).
- **Endpoint:** `GET /api/v1/projects/{projectId}/context`.
- **Read in code, not measured:** `ProjectServiceImpl.getProjectContext` turns every per-type
  workflow read error into an omission — NOT_FOUND and UNAVAILABLE alike — and the yml says so
  («Ошибка чтения workflow отдельного типа не отменяет ответ 200: этот тип отсутствует в
  workflows»). Nothing in the answer tells a missing workflow from a failed read.
- **What the UI does:** the panel says «This project has no workflow for {type} issues, so no
  move is offered.», and a drop is refused with «…this project has no workflow for {type}
  issues.» — true for a missing workflow, false for a failed read, and without a request id.
  **Compensation: none.** A wording true in both cases is a BACKLOG item for art-director.
- **Removal:** [TAS-533](https://jira.ozero.dev/browse/TAS-533) (filed 2026-11-17 from ask A1,
  first a comment on TAS-383): either an omission only on NOT_FOUND and a failed context
  otherwise (project-service only), or a `workflowsUnavailable` list of type codes on the context
  answer (proto, project-service, gateway mapper and DTO) — `BoardServiceImpl.resolveWorkflows`
  already tells the two apart.

### Closed by TAS-532 (2026-11-17): Issue-type and workflow refusals the client branches on that the yml does not name

- **Closed:** the contract snapshot at develop `e35e143e` names them all —
  `ISSUE_TYPE_TARGET_INVALID`, `WORKFLOW_ISSUE_TYPE_NOT_IN_PROJECT`, the four binding reasons of
  the type create, and the `/users` 503 «Project membership service is unavailable». That is
  TAS-465's part two; the branches stay as they were (api-contract-guard, TAS-532).

- **Found by api-contract-guard on TAS-464** (yml at develop `af7ab57e`, Java at `d886b031`).
- `ISSUE_TYPE_TARGET_INVALID` (400, `IssueTypeDeletionTransactions`) on a delete with a move: `isIssueTypeTargetInvalid` re-reads the registry and restarts the step.
- `WORKFLOW_ISSUE_TYPE_NOT_IN_PROJECT` (400, `WorkflowBindingTransactions`) on workflow create and edit: `ProjectWorkflowsModal` branches on `WORKFLOW_ISSUE_TYPE_NOT_IN_PROJECT_REASON`.
- Said generically with the request id, not branched on: the type create's binding refusals, 400 `INVALID_ARGUMENT` with `WORKFLOW_NOT_AVAILABLE`, `ISSUE_TYPE_ALREADY_REGISTERED`, `ISSUE_TYPE_CREATION_NOT_PENDING`, `ISSUE_TYPE_CREATION_NOT_RESERVED` (`WorkflowCreatedTypeBindingService.failed`); and the `/users` 503 «Project membership service is unavailable».
- **Removal:** [TAS-465](https://jira.ozero.dev/browse/TAS-465), part two — the yml names them. The branches stay; only this entry goes.


### Closed by TAS-224 and TAS-209: membership and member reads are deployed, the synthesis came out, and hybrid is gone

- **Closed 2026-09-16** in [TAS-224](https://jira.ozero.dev/browse/TAS-224).
  Backend PR #152 (TAS-137) merged into `develop` as `1cfe4d79f074` and deployed
  the same day. Measured at 12:34 UTC without a token:
  `GET /projects/{uuid}/members` answers **401**, where on 2026-09-12 it answered
  405. `GET /projects/{uuid}/membership` still answers the static-resource 404
  and is not coming, because the role is `currentUserRole` on the project read.
  `GET /users/me` answered 401 as the control. From then on
  `HybridTaskaApi.getMembership` and `listMembers` delegated to `RestTaskaApi`,
  until [TAS-209](https://jira.ozero.dev/browse/TAS-209) deleted the class.
  `VITE_TASKA_ASSUME_PROJECT_ADMIN` was removed from all five places it lived:
  `src/api/client.ts`, `.github/workflows/deploy-pages.yml`, `.env.example`,
  `README.md`, and the GitHub repository variable itself (`gh variable list`).
  Deleting only the first is what makes a removal look finished when it is not.
- **Hybrid is gone, 2026-10-24** ([TAS-209](https://jira.ozero.dev/browse/TAS-209),
  epic TAS-210). TAS-209 deleted `HybridTaskaApi` (`src/api/HybridTaskaApi.ts`).
  `rest` is the default `VITE_TASKA_API_MODE`, `mock` is the in-memory demo and
  e2e mode, and any other value stops the dev server, the tests and the build
  (`vite.config.ts`). The GitHub repository variable `VITE_TASKA_API_MODE` was
  set to `rest` the same day. **The MVP's two-account stand run passed on 2026-10-24**
  (the owner as B = `smash_buster`, the orchestrator as A = `admin`, throwaway project
  `MVPRUN` `e6cdadb9-…`, issue `MVPRUN-1`). **Invitation and activation were not re-run:** the
  invite to B's address answered «This email already belongs to a Taska account»; that leg is
  covered by the owner's earlier activation of the same account, which the owner reports worked.
  What was measured, with request ids (write steps confirmed by a read where noted):
  * A created the project — create request `ffe065ab-72cb-4e25-b733-3fe22cff9bdb` → 201 — and the
    issue — create request `21d3f50b-2457-4870-ac7f-29da266edb05` → 201.
  * A added B as MEMBER through the Members dialog; confirmed by a members read
    `24f82916-b43e-4037-930a-1ed9a816bd7d` (B listed as MEMBER).
  * B moved `MVPRUN-1` on the board; the issue's history, read by A in request
    `337a19e8-b61a-4506-988f-5cb8e60084dc`, records a TRANSITIONED event whose actor is B's user id
    (`ee034438-…`).
  * A changed B to VIEWER with B's board open; confirmed by a members read
    `1aeb2f03-3505-4c8f-9c79-b07cf9dd0e47`.
  * B's next move was refused; the refusal's own request id is
    `e0ae72f5-c27b-47f2-9bab-1dc458267d12`. The owner confirmed the board then re-read the role and
    dropped its write controls (New, «+», …), and a reload opened it read-only.
  * A removed B; confirmed by a members read `fd3bc3f5-a6e6-4a74-b3e2-f125c821bcd8`.
  * As a removed member — a signed-in non-member — B got «Page not found» without being signed
    out, and all nine project-scoped reads the probe made answered **403**: context `1f35e640-…`,
    board `b4411ef1-…`, project `9d95ea1b-…`, `workflow?issueType=TASK` `a04e0c60-…`, workflows
    `826a202f-…`, members `74faa0a3-…`, issue by id `031a834a-…`, by key `50881285-…`, scoped
    search `0ce55cf8-…`. Unscoped search (`37f94928-…`), `/project-stats` (`28c914d8-…`) and
    `/projects` (`db6e4288-…`) answered 200 without `MVPRUN`. The probe ids are truncated as the
    owner's console printed them; labels, comments, watchers and links were not probed.
  The 401 bullet below is answered by it.
- **What the deploy settled, read at `1cfe4d7` by `api-contract-guard`** (read
  in the Java, not probed with a token):
  - **The 401 risk below is answered.** On this route a 401 comes only from the
    token check: a missing header, an expired or invalid JWT, or a user row
    that is gone (`BearerTokenExtractor.java:32-47`, `JwtValidator.java:39-44`,
    `AuthServiceImpl.java:171-175`). A non-member gets **403** "User has no
    access to project" (project-service `ProjectMemberServiceImpl.java:142-147`),
    and `GLOBAL_ADMIN` gets no bypass. A project that does not exist gets
    **404** "Project not found", checked before membership. So a member reading
    somebody else's project is shown the Not-found screen and is not signed out.
  - **`currentUserRole` is never absent and never `null` on a read that answers
    200.** `GET /projects/{id}` refuses a non-member, so every 200 has a
    membership row whose `role` is `NOT NULL` under a CHECK; `GET /projects`
    inner-joins that row. The client's `VIEWER` floor is kept as a defensive
    default that a 200 cannot reach. The only `null` is on the `POST /projects`
    response, which is mapped without a role.
  - **TAS-163's "your role could not be determined" state is reachable on the
    stand again.** The flag made it unreachable there (see the synthesis
    paragraph below), and with the flag gone a failed project read shows it.
  - **The member row's `avatar` is declared and never filled.** That, and one
    unreadable avatar object failing the whole read, are the open entry
    "Member rows never carry an avatar", filed as
    [TAS-225](https://jira.ozero.dev/browse/TAS-225).
- **What `HybridTaskaApi` synthesised until TAS-224, in one paragraph.** The
  detailed record is cut because the code it described is deleted, and the
  Format rule allows that. The contract had no `GET /projects/{id}/membership`
  and no `GET /projects/{id}/members` (only `POST /members` and
  `PATCH/DELETE /members/{userId}`), so `getMembership` and `listMembers` were
  built on the client from `GET /projects/{id}` and `GET /users/me`. The role
  was `ADMIN` when `VITE_TASKA_ASSUME_PROJECT_ADMIN=true` or the caller created
  the project, and `VIEWER` otherwise; `isMember` and `projectExists` were
  hardcoded `true`; the member list had one element, the current user. That both
  over- and under-granted (`api-contract-guard`, 2026-08-03): a non-member or a
  deleted project read as a healthy membership, and with the flag off a real
  `MEMBER` or a co-`ADMIN` who did not create the project was demoted to
  `VIEWER`. With the flag on every caller got the `ADMIN` view, so role gating
  was unverifiable and a passing permission check proved nothing. On
  2026-08-12 (owner's call) the flag stopped `getMembership` reading the project
  at all, so [TAS-162](https://jira.ozero.dev/browse/TAS-162)'s 500 stopped
  revoking write access on the stand; the price was that
  [TAS-163](https://jira.ozero.dev/browse/TAS-163)'s "your role could not be
  determined" state became unreachable there and was proven in `rest` mode and
  in unit tests only. The assignee filter, the chips and the watcher picker could
  offer one person. TAS-193 (2026-09-09) left the lesson that outlives the code:
  **a synthesised read is safe to draw from and unsafe to conclude from.** It
  narrowed the watcher section's "everyone on this project is already watching"
  to what the client can see, because a one-element synthesis and a real
  one-member answer are the same response. The same story forecast that a shipped
  member read would send a nameless row for everyone, reading
  `ProjectMemberResponseDto`; that forecast is refuted below. Removal was
  [TAS-137](https://jira.ozero.dev/browse/TAS-137) with
  [TAS-212](https://jira.ozero.dev/browse/TAS-212) on top of it, carried out by
  TAS-224 (the synthesis and the flag) and TAS-209 (the class, and `rest` as the
  default).
- **A 401 here signs the reader out, and nothing states when a 401 is the right
  answer.** Moved from the project-read entry when that one closed, because this
  risk did not close with it. Since TAS-150 the client treats **every** 401 on a
  bearer route as a dead session: tokens cleared, cache dropped, back to
  `/login`. `isMissingOrForbidden` covers 403/404 only, so the two answers do
  not overlap today — but the contract's `code` is a free-form string with
  nothing else to key on, and `GET /projects/{id}/membership` and
  `GET /projects/{id}/members` have no contract at all. If either ever answers
  401 for "not yours" rather than "not authenticated", a member browsing
  somebody else's project is signed out instead of shown the Not-found screen.
  Re-checked once `rest` became the default (below). Neither was probed for this
  question on 2026-08-18: a `GET` to `…/members` answered **405**, since the
  contract gives that path a `POST` only, and `…/membership` was never
  requested. So the live half of this risk is `…/membership` plus whatever
  TAS-137 adds — a path that answers 405 unconditionally can never answer a 401
  for "not yours".

  **Was open until the MVP stand run** (TAS-209, 2026-10-24). TAS-137
  added the member read and `…/membership` is not coming (first bullet), so
  what is left is the one question: what `GET …/members` and
  `GET /projects/{id}` answer a signed-in non-member. The Java at `1cfe4d7`
  says 403 ("What the deploy settled" above, read in code, not probed). **Answered by the MVP stand run,
  2026-10-24:** a signed-in non-member gets **403**, never 401, from `GET …/members`
  (`74faa0a3-…`), `GET /projects/{id}` (`9d95ea1b-…`) and the seven other project-scoped reads the
  probe made (listed above), and the app shows «Page not found» without signing them out.

- **Refuted, and the read has a shape now** ([TAS-219](https://jira.ozero.dev/browse/TAS-219),
  2026-09-12). The prediction above — that a shipped member read would send a
  nameless row for *everyone* — reads `ProjectMemberResponseDto`, which is the
  response of the two member **writes**. Backend PR #152 answers the read with
  `ProjectMemberDetailsDto` instead, and that one carries `displayName`, `email`
  and an `avatar`. The column of "Unknown" it forecast does not arrive with this
  PR, and the three comments in the board's tests that argued from the write DTO
  were corrected with it. What the read does lack is the opposite: no `addedAt`
  and no `addedBy`, which is why both are optional on `ProjectMember` now.
- **`/membership` is not what lands — `currentUserRole` is** (same story). PR
  #152 adds no membership route, and none is coming: the role arrives as a field
  on `GET /projects/{id}`. `RestTaskaApi.getMembership` derives it from the
  project read and no longer calls a route that has never existed. An absent
  field floors to `VIEWER`, which hides writes the server might allow rather
  than offering writes it would refuse.
- **Two signatures, not one** (same story; probed 2026-09-12 without a token,
  with `GET /users/me` answering 401 in the same run as the control).
  `GET /projects/{id}/members` answers **405**, because only POST is mapped on
  that path, while `GET /projects/{id}/membership` answers the static-resource
  **404**. `isUndeployedRoute` in `src/api/errors.ts` matched the 404 signature
  only when this was written, and **TAS-148 widened it** to take a 405 carrying
  the code `METHOD_NOT_ALLOWED` as a second arm — because `PATCH /projects/{id}`
  on backend PR #155 answers 405 for the same reason, and there a person was
  meeting the gateway's own "Request method 'PATCH' is not supported." in a red
  box. The two arms are different evidence and the predicate says so in its own
  comment: a 404 is a path nobody mapped, a 405 is a path mapped for other
  methods, and only the second can be confused with a genuine client error. The
  members route was not a caller of it then — the deployed mode was `hybrid`,
  which never reached that read — so nothing about this entry's behaviour moved
  with the widening.
- **The project *list* carries the role too** (same story, read at PR head
  `1ad6ffad815d`). This bullet first said the opposite, and it was wrong for the
  few hours between two commits on the same branch; `api-contract-guard` caught
  it and the backend was re-read before the correction. The mistake is worth
  keeping visible because of *how* it was made: project-service's `ProjectMapper`
  has two `toProjectResponse` overloads and only the one taking
  `ProjectCheckMembershipDto` sets `currentUserRole`, which is true — but PR #152
  also rewrote the list path to go through that same overload.
  `ProjectService.listMyProjects` returns `Flux<ProjectCheckMembershipDto>` now,
  `ProjectRepository.findAllByMemberUserId` joins `project_members` to fill
  `role`, and `GrpcProjectService.listMyProjects` maps with
  `projectMapper::toProjectResponse`, for which that argument type selects the
  annotated overload. The join is an inner join on the reader's own membership,
  so every item of `GET /projects` carries the reader's role and none of them can
  be null for a row that came back at all. **Reading a mapper tells you what a
  mapper does, not who calls it**, and the call site is the half that moved.

  What follows for the mock: it serves the field from `listProjects` as well as
  from `getProject`, because the server does. What follows for
  [TAS-211](https://jira.ozero.dev/browse/TAS-211): its role-per-card clause is
  already answered by PR #152, and what is left of it is `issueCount` and the
  members-per-card, which is what makes the projects screen cost 1 + 2N today.
- **"None of this reaches the stand yet" was true on 2026-09-12 and stopped
  being true on 2026-09-16.** The `rest` leg was unreachable in `hybrid`,
  which was the deployed mode, so TAS-219 changed nothing a person could see
  there. TAS-224 (2026-09-16) took the compensation and the flag out of the five
  places (first bullet), and TAS-209 deleted `hybrid` and set the repository
  variable that picks the deployed mode to `rest`, so no deployed mode skips the
  `rest` leg any more.

### Backend PR #169 (TAS-212), merged: the board's frame in one read, and where the Java says more than the yml

- **Endpoint:** `GET /api/v1/projects/{projectId}/context` →
  `ProjectContextResponseDto` `{ project, members, labels, workflows }`, in
  `docs/contract/openapi.yml`. #169 merged unchanged at `a1bfe19` and is in the
  snapshot at develop `fa90b51`; **deployed on stage 2026-10-12**, probed
  without a token (401 without one, 400 for a non-uuid id). Read with a token
  on 2026-10-15 and 2026-10-19 (the TAS-261 bullet below); the second read
  counted one member and two labels on API Gateway and did not check them
  field by field.
- **What the board does with it (TAS-251):** one `getProjectContext` replaces
  seven reads — `GET /projects/{id}`, the same again for the role
  (`getMembership`), `…/members`, `…/workflow` × 3 and `…/labels`. Measured
  against `RestTaskaApi` over a stubbed `fetch`
  (src/screens/IssuePanelRequests.test.tsx): a settled board went from eleven
  requests to five, and since TAS-263 (`aac71ed`) to four — the context, the
  issue page, `GET /users/me` and the notifications. TAS-263 deleted the top
  bar's `GET /users/{userId}/avatar`, because the reader's avatar rides on
  `GET /users/me` since backend PR #193 deployed on 2026-10-19 (see "The
  current user's avatar" below); the same test asserts that path is not
  requested.
  `HybridTaskaApi` passed it through (deleted in TAS-209); the members dialog
  reads `…/members`, and the projects screen moved to `/project-stats` in
  TAS-202.
- **What the Java at the PR head does that the yml does not say** (read by
  `api-contract-guard`; the Java wins), and what each implementation does:
  - All or nothing: any part failing fails the response. The board therefore
    has one banner for it, where it had three (project, role, workflow).
    Workflows included again since backend TAS-533 (develop `d6eb264`, on the
    stand with `a0499412`): a type is left out only when its workflow is
    NOT_FOUND; TAS-383's omission of a failed read is gone (entry «The project
    context drops a type whose workflow read failed», closed by TAS-540).
  - **A non-member of any global role is `403`, and a missing project is
    `404`. This is the designed rule, not an accident of the code**: the owner
    decided it on 2026-10-16 ([TAS-255](https://jira.ozero.dev/browse/TAS-255)),
    and backend PR #186 (head `cc03c0d`) implements it.
    `ProjectServiceImpl.getProjectContext` refuses a reader with no membership
    row `PERMISSION_DENIED` "You don't have access to this project" whatever
    their global role (`ProjectServiceImpl.java:143-148` at `cc03c0d`), before
    any sub-read starts — the same check and sentence as `GET /projects/{id}`.
    The `GLOBAL_ADMIN` bypass and the three `onErrorResume(isPermissionDenied)`
    that turned a refused leg into `[]` are gone, so a sub-read that fails
    fails the whole context with its own status, and the context never answers
    200 with an empty part it could not read. **#186 merged as `055d01b` and
    deployed 2026-10-19; read in code, not probed** (the only token at hand
    belongs to a member of all 12 projects, so no non-member read could be
    made). **On the stand before #186 deployed** (develop `4277199`, read in
    code, not probed): a `USER` non-member already got 403 "You don't have
    access to this project"; a `GLOBAL_ADMIN` non-member got 403 "Access
    denied", because develop's bypass let the read go on, `isPermissionDenied`
    (it matches only `DomainException`) swallowed the members leg's refusal,
    and the labels leg's gRPC denial from issue-service failed the whole read.
    Code and status are the same either way and the UI keys on the code
    (`isMissingOrForbidden`), so nothing a person sees changes. TAS-263
    follows #186: the mock refuses every non-member with #186's sentence.
    **No removal**: this is the rule. Only the "before #186 deployed"
    sentences go, once a non-member probe of `/context` answers 403 with that
    sentence.
  - **Closed, read in code and not probed: one unreadable avatar no longer
    fails the context.** The ask below shipped on 2026-10-12 in two backend
    merges. [TAS-225](https://jira.ozero.dev/browse/TAS-225) (PR #181,
    `3379696`, merged as `aef3b68`) put the avatar id back into
    `findUsersWithAvatars` and gave auth-service's `enrichWithAvatarUrl` a
    per-row fallback: a presign that fails logs a warning and answers that row
    `withoutAvatar` instead of failing the batch (`ProfileServiceImpl.java:174-184`
    at develop `4277199`). [TAS-254](https://jira.ozero.dev/browse/TAS-254)
    (PR #182, `b6f6e17`, merged as `3979d7e`) made the avatar mapping
    null-safe in auth-service's `ProfileMapper` and project-service's
    `ProjectMapper`, so a member without an avatar no longer 500s `…/members`
    and `/context`. The context's members leg goes through that same lookup,
    one `getUserDetailsByIds` call per 100 members
    (`ProjectMemberServiceImpl.java:148-149`, `:174` at `4277199`), so a member
    whose object is missing or refused comes back as a row with no face. The
    one avatar read without that fallback is `getUserProfile` (`:54-61`), which
    only `GET /users/me` uses — see "Avatar confirm trusts any `objectKey`"
    below. Nothing changed in the frontend, as the removal line said. What
    was measured is narrower: on the evening of 2026-10-12 `/context` and
    `…/members` answered 200 on all 12 projects with avatars
    (`JIRA-WORKFLOW.md`, TAS-251 row); a row with a broken object has not been
    read. The same claim survives in code comments, swept after a probe
    (`BACKLOG.md`, "Left by TAS-263").

    The bullet as it stood: **A 404 or 403 can also be one avatar.** The
    members are enriched exactly as `…/members` enriches them
    (`ProjectMemberServiceImpl` at #169): each avatar HEADed and presigned per
    person, no per-row fallback. One missing avatar object fails the whole
    context with 404 and a storage refusal with 403 — the statuses of a missing
    project and of no access. **Compensation: none** (AGENTS.md, "No
    compensations for the backend"; the confirming `getProject` read TAS-251
    first added was removed on 2026-10-12). A context 404/403 goes straight to
    §4.18's not-found screen, as the server says. **What a user sees:** a
    project one of whose members has an unreadable avatar object shows as not
    found, to every member. **Backend ask** (comment on TAS-212): an
    unreadable avatar should come as `avatar: null` on its row, not fail the
    read. Removal: when that ships, this entry closes; nothing in the frontend
    changes.
  - `workflows` covers only the project's allowed issue types — fewer than
    three, or `[]` — in no fixed order, and an unknown type arrives as
    `issueType: null`. `rest` keys the entries by type and drops a `null`; the
    type filter, the "New" and column "+" buttons and the create form offer
    only the listed types; an issue of an unlisted type is refused a move with
    its own sentence; a project with no types keeps the contract's three
    columns and cannot create.
  - Statuses and transitions carry no `createdAt`/`updatedAt` in the context,
    though `WorkflowStatusDto` in the extract still declares them;
    The workflow itself does carry them; `ProjectWorkflow`
    (src/domain/types.ts) leaves them out because nothing reads them.
  - **Closed, probed on 2026-10-19: every workflow in the context carries its
    statuses and transitions.** Backend PR #183
    ([TAS-261](https://jira.ozero.dev/browse/TAS-261)) merged as develop
    `4277199` on 2026-10-16 and deployed the same day; its `@AfterMapping`
    fills both lists (`ProjectMapper.addWorkflowStatusesAndTransitions`,
    `ProjectMapper.java:154-159` at `4277199`). A token read of API Gateway's
    `/context` on 2026-10-19 answered 200 with three statuses and three
    transitions on each of TASK, BUG and STORY (request
    `00f7c880-d17a-4b44-82f5-ceeffc1c0216`). Nothing changed in the frontend,
    as the removal line said. TAS-262's refusal (`sentWithoutStatuses` in
    `BoardScreen`) stays: it is what the board says for any workflow that
    arrives empty, not a stand-in for the missing lists.
  - **TAS-417 (2026-10-26):** closed — the context carries `issueTypes` (backend TAS-385), `workflows` has one entry per registry type, and type keys pass through as open strings (TAS-386).

    The bullet as it stood: **On stage every workflow arrives with
    `statuses: []` and `transitions: []`** (measured 2026-10-15 with a token,
    request id `6c5282d7-03c4-48c3-8f66-285e41a3537f`; the same workflow from
    `…/workflow?issueType=TASK` has three of each). project-service's MapStruct
    `ProjectMapper.toWorkflowDataResponse` never fills the protobuf builder's
    repeated fields, and `unmappedTargetPolicy = IGNORE` hides it — confirmed in
    the generated `ProjectMapperImpl` at develop `3a0a1cb`. With no transition
    to find, the board refuses every drop on the client and the panel offers no
    move, so `PUT …/transition` is never sent; the route itself answers 200.
    **Compensation: none** — no `getWorkflow` read to fill the gap. TAS-262
    makes the panel and the drop say the workflow came without statuses,
    instead of a bare status pill in the panel and "no transition … in this
    workflow" on the drop. The mock keeps sending the lists; only the tests
    empty them in the query cache. Backend:
    [TAS-261](https://jira.ozero.dev/browse/TAS-261), fix in
    [backend PR #183](https://github.com/VladislavYurin/taska-backend/pull/183).
    **#183 merged as develop `4277199` on 2026-10-16 (07:25 UTC) and was
    deployed the same day.** It adds an `@AfterMapping` that fills both lists
    (`ProjectMapper.addWorkflowStatusesAndTransitions`,
    `ProjectMapper.java:154-159` at `4277199`); read in code. **Not yet probed
    with a token**, and a deploy is not a measurement, so the bullet stays
    open. Removal: when a token read of `/context` shows non-empty `statuses`
    and `transitions`, this bullet closes with nothing to change here.
  - Labels carry `id`, `name` and `color` only — not `ProjectLabelResponseDto`
    — and are typed `Label`; the board's optimistic label rows invent no
    `createdAt` either.
  - Members come ordered by `userId`, with `""` names when auth-service lacks
    the user and an optional avatar; `rest` maps them exactly as `…/members`
    (blank name → unnamed row, `compareMembers`), and keeps `addedAt` when it
    is there.
- **Mock parity:** `MockTaskaApi.getProjectContext` applies the same rules:
  `PERMISSION_DENIED` "You don't have access to this project" for a non-member
  of any global role — #186's sentence, pinned in `MockTaskaApi.test.ts` for
  Mark (the seed's `GLOBAL_ADMIN`, not on WEB) and Anna (a `USER`, not on
  MOB) — `NOT_FOUND` "Project not found" for a missing project, and **Infra
  and Ops allows only TASK and BUG**. The mock carries no HTTP status by
  design; the code is what the UI reads. `createIssue`
  refuses a type the project does not allow with `400 INVALID_ARGUMENT` ("Issue
  type STORY is not allowed in project OPS"). **The server does not**: at
  develop `fa90b51` (#169 merged), issue-service `IssueServiceImpl.createIssue` checks only the
  role and saves any issueType (201, an issue with no workflow); nothing in
  issue-service reads `allowedIssueTypes`. The mock models the intended rule,
  the UI never offers such a type, and the backend ask is recorded in
  docs/ai/BACKLOG.md (not filed yet). Its other
  project reads stay looser than the gateway — `getMembership` still answers
  VIEWER for a non-member — so the read-only e2e cases now sign in as Tom, a
  real VIEWER of Taska Platform and, since TAS-251, of Mobile.
- **TAS-417 (2026-10-26):** closed — issue-service checks the type against the project registry on create («Issue type {KEY} is not defined in this project», backend TAS-386); the mock does the same.
- **Removal:** done for the contract — #169 merged, the pending extract is
  deleted and the snapshot refreshed to develop `fa90b51`; the route answers on
  stage (2026-10-12, without a token). The `workflows` part was measured with a
  token on 2026-10-15 (the empty lists above) and again on 2026-10-19, filled
  since #183; members and labels have not been checked field by field.
  `getProject`, `getMembership` and `listProjectLabels` stay on `TaskaApi`
  with no screen calling them (docs/ai/BACKLOG.md); whether they go is a
  separate decision. There were four: TAS-263 (`aac71ed`)
  deleted `getWorkflow` from `TaskaApi` and from all three implementations.

### Backend PR #197 (TAS-160), merged: the audit log is served; what the yml still does not say

- **Endpoint:** `GET /api/v1/readonly/audit-entries?page&pageSize&actorUserId&action&targetService&targetTable&targetId&requestId&createdAtFrom&createdAtTo`
  → `{ entries: AuditEntryDto[], pagination }`, `GLOBAL_ADMIN` only. Backend PR
  #172 closed unmerged and was replaced by #197, which **merged as `398285c`
  (head `3eafb22`) and deployed on 2026-10-19**; in the snapshot since TAS-265
  (the `pr-172` extract is deleted). TAS-251 built the Audit section
  (`src/admin/AdminAuditSection.tsx`) on `listAuditEntries` against
  the #172 extract; the live section rendered the 21 real entries the same
  evening without a change.
- **Probed 2026-10-19:** with a `GLOBAL_ADMIN` token, 200 with an `id` on every
  entry, newest first, honest `pagination` (`04613bb7-a862-4115-b0b7-0d8118f3bf9f`);
  a non-UUID `actorUserId` 400 `INVALID_ARGUMENT` "Invalid request parameters"
  with `details: null` (`44bbae42-95ce-4761-ad12-7755ad8ac9a3`). Without a
  token, `pageSize=101` and `pageSize=0` are refused at the edge before
  authentication with the same 400 (`c2defbe6-470c-4df0-8bc6-54ef5f5ab1b7`,
  `725e0ec8-0480-47bd-9114-69b8aea13806`) and `pageSize=100` gets the 401
  (`ed1bc134-db9e-41f8-b55a-32d9e64b8d01`).
- **Gone with #197:** the 501 at the head of #172 (`isRouteNotServed` is
  deleted; a 501 is now an ordinary error with one retry), ignored paging and
  sort (now `created_at DESC, id DESC`), the 500 on a non-UUID actor (the
  section still validates it before sending), and the missing `id`: rows are
  keyed by `id`, with the content key only for an entry that arrives without
  one (TAS-265). The date rules are in the contract now.
- **Still true and not in the yml:**
  - Undeployed, the route answers the static-resource 404; the section reads
    that through `isUndeployedRoute` and says so rather than drawing an empty
    table.
  - `AuditEntryDto` declares nothing `required` although nine of its fields
    come from `NOT NULL` columns (eight plus `id`); `rest` maps every field
    defensively to `string | null` (review remark on TAS-160, not filed).
  - `oldValue`/`newValue` are JSON text in a string, sensitive values already
    `"***"`; pretty-printed when they parse, shown as sent when they do not.
    Masking turns a document that is not a JSON object into an absent field
    (`AdminReadonlyServiceImpl`, review remark on TAS-160), so an array or
    scalar old/new value arrives as `null`.
  - **The same documents read through Data are not masked at all.** A retry of
    an outbox event writes the whole event snapshot, payload included, into
    `old_value`/`new_value` (`OutboxRetryServiceImpl`, at `398285c`), and the
    `admin` catalog entry declares no sensitive columns or JSON fields, so
    `GET /readonly/admin/admin_audit_log` returns a retried `USER_INVITED`
    event's `rawInviteToken` and email in clear while this route masks them.
    Filed as [TAS-296](https://jira.ozero.dev/browse/TAS-296) (High, 2026-10-19;
    read in code, no such row on the stand yet). The client does not mask and
    will not; **the mock is kinder than the server here** — its Data rows are
    reprinted from already-masked seed documents.
- **The mock** pages newest first with `id` as the tiebreak, refuses a
  non-UUID actor, a bad date and an out-of-range `pageSize` with "Invalid
  request parameters" before the role check (as the edge does), a non-admin
  with "User doesn't have permission", and `from` after `to` with
  "body.createdAtFrom cannot be later than body.createdAtTo".
- **Removal:** nothing client-side is compensating; the entry stays as the
  record of what the contract leaves unsaid until `required` lands.

### Backend PR #178 (TAS-118), merged: the work log, and what the panel makes up for

> **At develop `51aeb232` (TAS-556):** writes carry `Idempotency-Key`; no `If-Match` (no REST version, BA1); `INVALID_WORK_DATE` is shown in the date field («TAS-556»).

> **At develop `55021b13` (TAS-562):** rows carry `version` (when above 0) and the page `maxFutureDays`; edit and delete send `If-Match` for a version ≥ 1, and a 409 `VERSION_CONFLICT` keeps the editor open and re-reads the list (BA1 closed, «TAS-556», DESIGN §4.56 S9). The no-future-dates rule stays (§4.56 S10).

- **TAS-417 (2026-10-26):** rows carry `author` (backend TAS-421), so the member join is gone; the list is paged (100 per page, «Show more»), its order and `id` tie-break are in the contract. The time total is the live entry «The work log total is a client sum» above.

- **Endpoint:** `GET|POST /api/v1/projects/{projectId}/issues/{issueId}/worklogs`,
  `PUT|DELETE …/worklogs/{worklogId}`, in
  `docs/contract/openapi.yml`. **Merged at `405b5fe` (develop `7dd1dcb`),
  deployed 2026-10-12.**
- **What the Java at the PR head does that the yml does not say** (read by
  `api-contract-guard` and again for TAS-251; the Java wins), and what each
  implementation does:
  - Roles (`issue.allowed-roles`): list `ADMIN, MEMBER, VIEWER`; add `ADMIN,
    MEMBER`; update or delete your own `ADMIN, MEMBER`, somebody else's
    `ADMIN`. The section hides the form and the row actions on the same rules;
    the mock refuses on them, a non-member with `"Access denied"` and a wrong
    role with `"Not allowed role"`.
  - A worklog of another issue is `404`, as is a missing one.
  - The list is `ORDER BY work_date DESC, created_at DESC`. The section sorts
    by `workDate`, then `createdAt`, then `id`, all descending
    (`sortWorklogs`, src/lib/worklog.ts); the mock applies the first two.
  - `workDate` may be up to the server's today + 1 (`issue.max-future-days`),
    with no lower bound. The picker and the draft check stop at the reader's
    today.
  - `PUT` is partial: absent = unchanged, `comment: ""` clears to `null`, an
    empty body is `400`. No `If-Match`, so the last write wins. The panel sends
    only changed fields and never sends an empty body. The gateway
    enforces `maxLength: 2000` on the `PUT` comment too (`400
    INVALID_ARGUMENT`); the panel caps both add and edit at 2000
    (`WORKLOG_COMMENT_MAX_LENGTH`), and the mock refuses past 2000 on both.
  - **Every write moves the issue:** `version + 1`, and the remaining estimate
    moves by the minutes added, changed or removed (never below 0, only when
    set). Nothing in the write's answer says so. The section re-reads the issue
    and the board page after every successful write, inside the panel's
    issue-write queue, so the next `PATCH` carries the new version
    (src/screens/IssuePanelRequests.test.tsx pins it). The mock moves both
    fields the same way.
- **Compensations, each removable on its own:**
  - *Author join.* `IssueWorklogResponseDto` carries `authorUserId` only. The
    section names authors from the project context's members (`personFor`);
    an id the members cannot name is drawn as "Unknown", as comments and
    watchers draw it. Removed by a server-named `author` on the DTO (the shape
    comments got in backend TAS-214).
  - *Client total.* "Xh Ym logged" is the sum of the listed entries.
    issue-service keeps `time_spent_minutes` on the issue and the gateway does
    not send it. Removed by `timeSpentMinutes` on the issue read.
  - *Undeployed route.* #178 is deployed (2026-10-12); a gateway
    that predates it answers the list with the static-resource 404. `isUndeployedRoute` turns that into "This gateway does
    not serve work logs yet." with no form, rather than an error or an empty
    list. Removed in the story that probes the route as deployed.
- **The panel's request budget** grows from two reads to three, all started
  together beside the issue read (`usePrefetchQuery`), so it is still one
  round.
- **Removal:** the pending extract is deleted and the snapshot refreshed;
  probe the routes and drop the undeployed branch. The author join
  and the client total stay until the backend sends what they stand in for.

### Backend PR #204 (TAS-204), merged: invitations and the people directory — what the yml does not say

- **Endpoints:** `POST /api/v1/auth/invitations` (GLOBAL_ADMIN), `GET /api/v1/users`
  (any signed-in user while sign-up is off; with it on, a `GLOBAL_ADMIN` or a member of a
  project — see «GET /users refuses a non-admin in no project»), `POST /api/v1/auth/invitations/accept` (public). Merged
  as `0f7a937` and deployed 2026-10-19; `GET /users?query=adm` probed 200
  (`4745a06f-ccad-487f-869f-1976f9656ce7`), tokenless `?query=ab` 400 at the
  edge and `?query=abcd` 401. Built in TAS-297 / TAS-208.
- **The email link is a query, the Pages build routes by fragment.** The link
  is `NOTIFICATION_INVITATION_ACCEPT_URL` + `?token=` (a fragment in the URL is
  refused at startup, `InvitationEmailQueue.java:39`), and the default URL is
  `http://localhost:3001/login`. **Compensation:** the client captures `token`
  from `location.search` on any path the app is served on, and from the query
  inside the hash, before the router mounts, strips it with `replaceState` and
  lands on `/invite` (`src/lib/inviteLink.ts`, DESIGN.md §4.27). **On GitHub
  Pages a path runs the app only where a file is:** the root, and since TAS-426
  `/auth/callback/` (a byte copy of `index.html`, reached from `/auth/callback?…` by a
  301 that keeps the query). Any other path is a static 404 and no client code runs,
  so the accept URL must still be exactly the Pages root (`release-reviewer`, measured). **Removal:** the stand's accept URL set to
  `https://taska.ozero.dev/` (config; comment on TAS-204) —
  the capture stays, since a query link is the contract. A fragment link
  (`#/invite?token=`) would keep the token out of the static host's logs: a
  candidate ask, not filed.
- **`Retry-After` is readable since backend `0b58dadc` (TAS-402); the client reads `details`.**
  CORS exposes `X-Request-Id, ETag, Retry-After` (the default of `GATEWAY_CORS_EXPOSED_HEADERS`;
  probed from https://taska.ozero.dev on 2026-10-27). `GatewayErrorHandler` sets the header only
  from `details.retryAfterSeconds`, and only when that is 1–6 digits, so the details never say
  less than the header. `ApiError` carries no response header but the request id; the client
  reads `details.retryAfterSeconds` (a string) through `retryAfterSeconds()`
  (`src/lib/retryAfter.ts` since TAS-526) and says "Try again in a minute." when it does not parse.
  **Compensation: none.** The candidate ask is withdrawn; stating `details.retryAfterSeconds` on
  every 429 in the yml is part of [TAS-444](https://jira.ozero.dev/browse/TAS-444) (A1).
- **Two sentences for a short query.** The edge refuses a raw query under 3
  characters with "Invalid request parameters" before sign-in; auth-service
  refuses a trimmed one under 3 code points with its own sentence. The client
  trims and never sends fewer than 3 code points, and prints auth-service's
  sentence for its own refusal; the mock answers both in the server's order.
- **A directory row's `avatarUrl` is `null` both for "no avatar" and for
  "storage failed"** (a flat string, unlike `/users/me`'s
  `avatar` + `avatarUnavailable`). The search row draws initials either way.
  Candidate ask: `AvatarDto` or an unavailable flag. Not filed.
- **No password reset, and re-inviting an ACTIVE account is 409** "An account
  with this email already exists" (`AdminInviteUserServiceImpl.java:65`). The
  sign-in hint says so honestly (DESIGN.md §4.27). Candidate ask: a reset link
  over the same tokens and mail queue. Not filed — the owner's call.
- **The six password refusals of accept differ only in their text, and the
  policy is configurable but not served** (`api-contract-guard`, TAS-297 F1).
  All are `400 INVALID_ARGUMENT` with no field pointer (develop `e8a8d316`): five
  policy sentences from `PasswordValidator`, "Invite token is too long", and —
  for a blank token or password — the gRPC transport's own "body.token must not
  be blank" / "body.newPassword must not be blank" (`AuthGrpcService.java:96-105`),
  which runs before the service, so the service's "Token required" and
  "Password is required" never reach the wire; the policy (minimum
  length and character classes) comes from auth-service env with no route that
  serves it. **Compensations, both on the invite form:** `isPasswordRefusal`
  marks New password `aria-invalid` when the message starts with "Password"
  (`PasswordValidator`) **or** "body.newPassword" (the transport's field path,
  `GrpcRequestValidators` via `AuthGrpcService.java:96-105`, since TAS-299) — a
  branch chosen by prose, against this file's own rule, accepted because the
  only thing lost on a reword is the field marker (the sentence itself always
  prints verbatim). Since TAS-299 the mock answers a blank token or password in
  the transport's words, token first ("body.token must not be blank", "body.newPassword
  must not be blank"; its blank test is JS `trim()`, an approximation of Java's
  `isBlank`); and `PASSWORD_HINT` copies auth-service's default policy
  (8 characters, an upper-case letter, a digit, a symbol). **Removal:** candidate
  ask — `PasswordValidator` raises `details {field: "newPassword", rule, min,
  max}` (strings — `details` is a string map; precedent
  `AdminInviteUserServiceImpl.java:77`) — which removes both prefixes from
  `isPasswordRefusal` — through the existing
  `taska-error-details` transport (#199), with blank judged by the validator;
  and the policy readable **without a session** — not `/meta`, which is
  PROTECTED and built once in the gateway, while the invitee has no session:
  a PUBLIC route, or an invitation preview `GET /auth/invitations/{token}` →
  `{email, expiresAt, passwordPolicy}` that would also report a dead link before
  the person types a password (today the password is checked before the
  token). Not filed; in BACKLOG "Left by TAS-297".

### Closed by contract (TAS-297): accepting an invitation does not produce a session

- **Endpoint:** `POST /api/v1/auth/invitations/accept` (`setPasswordByToken`).
- **Contract:** `204 No Content` — no body, no tokens. Nothing anywhere states
  how a user who has just activated their account gets a session, and the
  invite form never collects the email that `POST /auth/login` would need to
  sign them in afterwards.
- **Compensation:** none, deliberately. `MockTaskaApi.acceptInvitation` briefly
  persisted a session of its own during TAS-150; that was removed, because
  `rest` cannot do the same from a 204 and the two modes would have disagreed
  about whether an activated user is signed in. The mock now leaves the visitor
  signed out, so the route guard returns them to `/login` — which says nothing
  at all about what just happened. In `rest` the screen calls `GET /users/me`
  right after the 204, with no bearer token, and the gateway's raw 401 message
  lands in `.form-error`.
- **User-visible effect:** activation appears to fail, or at best to end
  nowhere: in both modes the user is left at a sign-in form with no statement
  that their password was in fact set.
- **Removal:** [TAS-204](https://jira.ozero.dev/browse/TAS-204), re-filed
  2026-09-11 from TAS-141 which closed without it; the frontend half is
  [TAS-208](https://jira.ozero.dev/browse/TAS-208) — either return
  tokens from the accept call, or state in the contract that the client must
  sign in afterwards (in which case the UI should collect the email and do it).
- **Closed by contract:** backend PR #204 (TAS-204, merge `0f7a937`, deployed
  2026-10-19) keeps the 204 and states that the client signs in afterwards
  (`openapi.yml`, the accept route). The UI half is TAS-208, built in TAS-297:
  no profile read after the 204; the form switches to sign-in with "Password
  set. Sign in with your email and new password." and does not collect the
  email (DESIGN.md §4.27).

### The mock has a session flag but no session enforcement

- **Where:** `src/api/mock/MockTaskaApi.ts`.
- **What exists since TAS-150:** `hasSession()` / `login()` / `logout()` keep a
  user id in `localStorage`, which is enough for the route guard and for a
  reload to behave as it does against the gateway.
- **What does not:** `MockTaskaStore`'s data methods still answer without a
  session — the mock doubles as the unit-test fixture and as the seed the UI is
  developed against, so making them throw is a larger change than the guard
  needed. `logout()` clears the flag but leaves `currentUserId` pointing at the
  last user, and `onSessionExpired` is implemented as a no-op subscription: the
  mock has no server, so nothing can ever reject a token.
- **Consequence:** the expiry half of TAS-150 — a 401 the refresh cannot
  repair, the cleared query cache, the redirect to `/login` with "Your session
  expired." — is structurally unreachable from the mock-backed Playwright
  suite, which is the only e2e suite this repository has. It is covered instead
  by `src/api/rest/RestTaskaApi.test.ts` (the announcement) and
  `src/screens/App.test.tsx` (the redirect, the cache clear, the notice and its
  focus) against a fake `TaskaApi`. That closes the behaviour, not the gap: no
  test in this repository drives the real path end to end.
- **Removal:** nothing schedules it. It disappears when `rest` becomes the
  default mode ([TAS-209](https://jira.ozero.dev/browse/TAS-209), now that TAS-137 has deployed) and the
  e2e suite can run against a gateway that rejects tokens.

### Closed by TAS-195: the board hydration outlived its contract reason, and then its runtime one

**The measurement this entry asked for was taken on 2026-09-08 and the answer
was yes.** Against the deployed gateway with a `GLOBAL_ADMIN` token,
`GET /api/v1/projects/{id}/issues?page=0&pageSize=3` returned items carrying
`status` (`"IN_PROGRESS"`), `description`, `createdAt` and a **populated**
`labels` array — 1, 2 and 1 label across the three rows. Re-checked across three
more projects the same day: list label counts matched the detail read on every
row compared. The hydration came out in TAS-195; `listIssues` maps the page
directly and the board load is one request instead of up to 101.

The two response types stopped sharing an interface in the same change, which is
the part worth remembering: `ListIssuesResponseDto.items` is `IssueResponseDto`
and `SearchIssuesResponseDto.items` is still `IssueShortResponseDto`. A comment
in `RestTaskaApi.ts` had warned that one name for two contract schemas would
hide the day either grew a field. That day was this one.

Everything below is the entry as it stood, in the past tense.


- **Endpoint:** `GET /api/v1/projects/{projectId}/issues`
- **Contract:** *this bullet is out of date and the compensation now stands on
  runtime grounds rather than contract ones.* When it was written,
  `ListIssuesResponseDto.items` was `IssueShortResponseDto` — `id`, `issueKey`,
  `summary`, `issueType`, `priority`, `assigneeId`, with no `status`, no dates
  and no description — and a kanban board cannot place a card in a column
  without `status`. On the vendored contract today (`develop 8b8b3c5`) that
  `$ref` is **`IssueResponseDto`**, which carries `status`, `description` and
  `createdAt`; `IssueShortResponseDto` survives only under
  `SearchIssuesResponseDto`. So the contract no longer mandates the hydration.
  What keeps it is that nobody has yet asked the deployed gateway whether it
  agrees with its own contract — see the Removal note below.
- **Compensation (removed by TAS-195):** `RestTaskaApi.listIssues` followed the
  list call with `GET /issues/{issueId}` per item at concurrency 6; the first
  rejection failed the whole page. 4 projects × 100 issues was 400+ requests on
  the projects screen, and this was the multiplier that turned TAS-139 into a
  board-wide failure. That multiplier is gone: the board no longer reads the
  detail route at all, so a detail-route fault can now cost the issue panel and
  not the board.

  The heading used to read "The issue list DTO cannot render a board" — the
  premise this entry now disowns. Renamed under TAS-191, so the most quotable
  string in it is not the half that stopped being true.
- **Removal:** ~~[TAS-124](https://jira.ozero.dev/browse/TAS-124) /
  [TAS-125](https://jira.ozero.dev/browse/TAS-125) (Board API)~~ — **that promise
  was wrong and is withdrawn (TAS-191, 2026-09-06).** The board API does not
  remove this compensation. Its `BoardIssueDto` carries id, issueKey, summary,
  storyPoints, an assignee id and name, and label *names*; the card also draws
  issueType, priority, description and createdAt, and drag-and-drop needs
  `status` and `issueType` as values rather than as a column position. The
  hydration existed because the list DTO had no `status`, no `description` and no
  `createdAt`, and the board DTO is missing two of those three as well — so the
  detail read would still be needed, for the panel and for the lower half of the
  card. Dropped from TAS-141 as a duplicate at the 2026-08-04 dedup pass.

  What **did** remove it is unrelated to the board API and was noted in the
  2026-09-05 backlog entry: `ListIssuesResponseDto.items` changed on `develop`
  from `IssueShortResponseDto` to `IssueResponseDto`, which carries all three.
  That needed one measurement against the deployed gateway rather than a
  contract reading — and this entry is the one place in the repository that said
  so before it was taken. It was right to insist: the measurement is what closed
  this, not the `$ref`.

- **What is still owed here.** The detail read stays for the issue panel and for
  the lower half of the card, exactly as the withdrawn TAS-124/125 promise
  above says. Nothing in TAS-195 touches it.

### Closed by TAS-243: `read-all` for notifications is on the contract and deployed

- **Closed 2026-09-28.** Backend TAS-216 (PR #165, merged 2026-09-27) added
  `POST /api/v1/notifications/read-all` → `{ updatedCount }`, idempotent, and a
  required `unreadCount` on the list. The route answers `401` without a token
  while a sibling path that does not exist answers `404 "No static resource"`,
  so it is deployed; `unreadCount` was read off the live gateway the same day
  (TAS-243's evidence). `RestTaskaApi.markAllNotificationsRead` is now that one
  `POST`, and the loop below is deleted. The call itself was not made against
  the stand: the only session available was the owner's own inbox.
- **The record below is kept as it stood.**

- **Missing:** `PATCH /api/v1/notifications/read-all` (the contract has only
  per-notification `…/{notificationId}/read`).
- **Compensation:** `RestTaskaApi.markAllNotificationsRead` loops pages of
  unread notifications and marks them one by one. The loop is unbounded: it
  terminates only if the gateway honours `unreadOnly` and durably flips
  `readAt` — if either breaks with ≥100 unread, the tab hangs in a request
  storm. Its `updatedCount` counts attempts, not confirmed changes.
- **Removal:** [TAS-216](https://jira.ozero.dev/browse/TAS-216), re-filed
  2026-09-11 from TAS-141 which closed without it. Until then
  the loop should be capped (TAS-202's interim half).

### Closed by TAS-246: an assignee could not be cleared — by contract

- **Closed 2026-10-07.** Backend [TAS-215](https://jira.ozero.dev/browse/TAS-215)
  (PR #166, `f6525ce`, deployed 2026-10-02) added `PATCH /api/v1/issues/{issueId}`,
  whose `PatchIssueRequestDto.assigneeId` is nullable: an explicit `null` clears
  it. On 2026-10-07 the route answered `401` without a token, and the CORS
  preflight from `https://taska.ozero.dev` for `PATCH` with `authorization,
  content-type, if-match` answered `200` and allowed `if-match`.
  [TAS-246](https://jira.ozero.dev/browse/TAS-246) moved every issue write onto
  that route. `assignIssue` was deleted from `TaskaApi` and from all three
  implementations, and with it the `UNSUPPORTED_OPERATION` branch. Assigning and
  unassigning are both `updateIssue({assigneeId})` now. The "None" chip is
  enabled when the reader may edit and the issue has an assignee, and it sends
  `{assigneeId: null}`.
- **Known from code only** (read at develop `60d62ee`). No `PATCH` has been sent
  to the stand with a token yet, so the clearing itself has not been observed.
- **The record as it stood:** the endpoint was
  `PUT /api/v1/issues/{issueId}/assignee`, and `AssignIssueRequestDto.assigneeId`
  was a required, non-nullable string, so unassignment did not exist in the
  API. `RestTaskaApi.assignIssue(null)` threw a client-fabricated
  `UNSUPPORTED_OPERATION` error, and the board rendered the "None" chip
  permanently `disabled`, so an issue assigned by mistake could never be
  unassigned. The mock unassigned happily, so the modes visibly disagreed.
  Re-filed 2026-09-11 from TAS-141 as TAS-215 (a nullable `assigneeId` or an
  explicit unassign route).
- **What is still owed here.** One `PATCH` clearing an assignee on a throwaway
  issue, with a token, to turn the code read into an observation. That needs the
  owner's go-ahead to use their session. Removing the deprecated
  `PUT …/assignee` is a backend step that is not filed (`BACKLOG.md`, "Left by
  TAS-246").

### Five watcher and assignee writes are role-gated by issue-service; since backend PR #194 the contract states the roles on every route but `PATCH`

- **Status, 2026-10-19: the watcher half and the `PUT …/assignee` half are
  closed; the `PATCH` half is open.** Backend PR #194
  ([TAS-228](https://jira.ozero.dev/browse/TAS-228)) changed description text
  only, no Java, and merged at its head `a33ed5d` as `95b1f35` on 2026-10-19.
  The snapshot is refreshed to develop `7d4f7395565c` and the extract
  `pr-194-TAS-228.yml` is deleted. Contract and server now agree on the four
  watcher routes and on the deprecated `PUT …/assignee`, and only
  `PATCH /issues/{issueId}` — the one assignee write the client sends — still
  names no role. Nothing on the wire changed, so there was nothing to probe.
  TAS-263 had already moved the mock (Compensation, below).
- **Endpoints:**
  - `PUT` and `DELETE /api/v1/projects/{projectId}/issues/{issueId}/watchers/me`;
  - `POST /api/v1/projects/{projectId}/issues/{issueId}/watchers` (the
    subscriber's `userId` in the body) and `DELETE …/watchers/{userId}` (in the
    path);
  - the assignee write — `PATCH /api/v1/issues/{issueId}` carrying
    `assigneeId`, since [TAS-246](https://jira.ozero.dev/browse/TAS-246).
    Until then it was `PUT /api/v1/issues/{issueId}/assignee`, which is now
    `deprecated: true` in the contract and no longer called by the client.
- **Contract, in the snapshot since #194:** `POST …/watchers` and
  `DELETE …/watchers/{userId}` describe `checkMutationRole` as it is —
  `manage-watchers-roles` (ADMIN by default) for somebody else's `userId`,
  `watch-issue-roles` (ADMIN or MEMBER) for the caller's own
  (`docs/contract/openapi.yml:2105-2106` and `:2252-2253`) — and no longer say
  "только project ADMIN" in their summaries. The `…/watchers/me` pair names
  `watch-issue-roles` and the 403 a VIEWER gets (`:2160`, `:2206`).
  `PUT …/assignee` names `assign-issue-roles` for both people, and only the
  caller's when assigning themselves (`:928-929`). The deprecated
  `PUT /issues/{issueId}` names `update-issue-roles` (`:769`), a sixth route
  TAS-228 did not name. `PATCH /issues/{issueId}` (`:830-840`) still states
  no role. Each list is described as an environment default the stand can
  override. Before #194 the two `userId` routes said "Доступно только
  пользователю с ролью ADMIN в проекте" with no exception for callers naming
  themselves, and the other three named no role.
- **Runtime** (defaults read in the Java at backend `develop` `1cfe4d7`, and
  re-read at `4277199`; #194 changed no Java; line numbers are at
  `4277199`; not probed with a token): issue-service's `application.yml`
  (lines 45, 59, 61) sets `issue.allowed-roles.assign-issue-roles` to
  `ADMIN,MEMBER`, `watch-issue-roles` to `ADMIN,MEMBER` and
  `manage-watchers-roles` to `ADMIN`. Each is an environment-variable default.
  `IssueWatcherServiceImpl.checkMutationRole` (182-194) reads only the actor's
  role: `watch-issue-roles` when the target is the actor,
  `manage-watchers-roles` when it is somebody else. All four watcher writes go
  through it. The gateway names the target from the path on
  `DELETE …/watchers/{userId}` and from the body on `POST …/watchers`
  (`WatchersController` 80-106, `GrpcIssueWatcherServiceClient` 125-175). The
  `…/me` pair names nobody, so the target
  is the caller. Three things follow:
  - a VIEWER can neither watch nor unwatch themselves;
  - an ADMIN may subscribe a VIEWER;
  - **a MEMBER may add or remove themselves through the two routes the contract
    calls ADMIN-only.**

  The old assign path in `IssueServiceImpl` (181-193) checks
  `assign-issue-roles` for the actor, and for the assignee too unless the actor
  assigns themselves; a `null` assignee never reached it, because
  `AssignIssueRequestDto.assigneeId` is required.
  **Since TAS-246 the client assigns through `PATCH`**, and
  `IssuePatchServiceImpl` (read at develop `60d62ee`, not probed; the `patch`
  package is unchanged at `4277199`) checks in a
  different shape. `update-issue-roles` (`ADMIN,MEMBER` by default) applies to
  the actor on every `PATCH`, whatever it changes. `checkPatchAssigneeRoles`
  then runs only when the assignee actually changes: it returns early when the
  patched `assigneeId` equals the stored one (`Objects.equals`). When it does
  run, `assign-issue-roles` applies to the actor, and to the new assignee
  unless that is `null` (an unassign) or the actor. So unassigning checks the
  actor alone, and re-sending the current assignee checks nothing beyond
  `update-issue-roles`. A watcher subscription follows every assignee change;
  see the next entry.
  Refusals are `403` in `ProjectRoleChecker`'s words: "Access denied" for a
  non-member and "Not allowed role" for a member.
- **Compensation** ([TAS-226](https://jira.ozero.dev/browse/TAS-226)): the UI
  mirrors the defaults.
  - The watch toggle is disabled outside ADMIN and MEMBER, and still shows the
    reader's state.
  - The assignee chips offer only ADMIN and MEMBER rows, and keep a demoted
    current assignee as a disabled active chip. Since TAS-246 the "None" chip
    is live for anyone who may edit, matching the server's unassign, which
    checks only the actor.
  - `MockTaskaStore` refuses the same cases, in its own words. **Since TAS-263
    it follows the server on the self case of `POST …/watchers` and
    `DELETE …/watchers/{userId}` too**: `requireWatcherRoleFor` applies
    `checkMutationRole`'s rule, so a MEMBER may add or remove themselves
    through either route and a VIEWER through neither. Until TAS-263 it
    followed develop's contract there (`requireWatcherAdmin` refused a
    MEMBER). The contract caught up when #194 merged. The UI never makes
    that call, because both controls render only for an ADMIN.

  The UI gates — `canWatch`, `isProjectAdmin`, the ADMIN and MEMBER assignee
  chips — are unchanged by TAS-263. They mirror environment defaults the
  client cannot read, and that is what keeps this a compensation now that
  #194 states the defaults.

  Until TAS-226 the toggle was live for every reader, because a code comment
  took the contract's silence on `…/watchers/me` to mean "no role".
- **Switching off:** there is no flag. The client cannot read
  `issue.allowed-roles`, and the lists are environment variables whose stand
  values live in the deploy environment, not in the repository. A change there
  needs no commit and no contract diff, and the UI keeps offering the old set.
  "Read at `1cfe4d7`" proves the defaults, not the stand's values.
- **Removal:** [TAS-228](https://jira.ozero.dev/browse/TAS-228) asked for the
  roles on all five routes to be stated in the contract, and for the self case
  of the two ADMIN routes to be settled. Backend PR #194 answered both by
  describing what the code does. It merged as `95b1f35` on 2026-10-19 and the
  snapshot is refreshed, so the watcher half and the `PUT …/assignee` half of
  this entry closed under this line, and the Contract bullet on develop went.
  The mock did not move again: TAS-263 had already moved it.

  That leaves the compensation on the assignee chips, and the `PATCH` route
  that carries the assignee, without a removal key. TAS-228 names
  `PUT …/assignee`, which the client no longer calls, and #194 does not touch
  `PATCH`. The key for that half is the ask "openapi: state the roles on
  `PATCH /api/v1/issues/{issueId}`" (`BACKLOG.md`, "Left by TAS-246";
  `update-issue-roles` for the caller before the `If-Match` compare, plus
  `assign-issue-roles` for the caller and the new assignee), not filed yet.
  Even then the gates stay a compensation for as long as the role lists are
  environment variables the client cannot read (Switching off, above).

### Assigning an issue subscribes the assignee, and creating one subscribes the reporter; the contract does not say so, and the mock did neither

- **Endpoints:** `PATCH /api/v1/issues/{issueId}` with `assigneeId`, the
  deprecated `PUT …/assignee`, and `POST /api/v1/projects/{projectId}/issues`.
- **Contract:** silent. None of the three says a watcher row is written.
  Backend PR #194 (merged as `95b1f35` on 2026-10-19) did not add it: the
  ask's optional half, stating the subscription, was left out, and its new
  `PUT …/assignee` text names roles only.
- **Runtime** (read at develop `60d62ee`, re-read at `4277199` with the line
  numbers below; not probed): every assignee change calls
  `issueAutoWatchService.watchAssigneeOnAssign`. The `PATCH` path does it at
  `IssuePatchExecutor.java:149` and the old `PUT` path at
  `IssueServiceImpl.java:221`. Create subscribes the reporter
  (`IssueServiceImpl.java:153`). Both are on by default through environment
  variables in issue-service's `application.yml` (lines 41-42):
  `issue.auto-watch.on-create-reporter`
  (`ISSUE_AUTO_WATCH_ON_CREATE_REPORTER:true`) and `on-assign-assignee`
  (`ISSUE_AUTO_WATCH_ON_ASSIGN_ASSIGNEE:true`). The insert is idempotent
  (`ON CONFLICT DO NOTHING`, `IssueWatcherRepository.java:58`) and writes no
  history row. **Neither subscription checks `watch-issue-roles`**:
  `watchReporterOnCreate` (`IssueAutoWatchService.java:31-41`) and
  `watchAssigneeOnAssign` both go through `autoWatchIfEnabled`, which checks
  only the flag and a non-null user. With the default lists the sets
  coincide (`create-issue-roles`, `assign-issue-roles` and
  `watch-issue-roles` are all ADMIN and MEMBER), but a stand that widens
  `ISSUE_CREATE_ROLES` or `ISSUE_ASSIGN_ROLES` beyond `ISSUE_WATCH_ROLES`
  subscribes people who cannot then unwatch themselves.
- **The mock, at `f35a490`:** `MockTaskaStore.assignIssue` and `createIssue`
  add no watcher. So in mock mode and in e2e, assigning yourself leaves Watch
  off and the watcher list unchanged. Against the gateway the refetch after the
  write shows you watching. Found by the TAS-246 critique on 2026-10-07. It had
  been recorded nowhere until this entry.
- **Mock half closed in TAS-246 (`ae12659`).** Under `AGENTS.md`'s
  interchangeability rule this was a wrong claim about the server, so the mock
  changed: on a change to a non-null assignee it inserts the watcher row if
  absent, with `createdBy` set to the actor and no history entry, and create
  does the same for the reporter (`autoWatch` in `MockTaskaApi.ts`).
- **What is still owed here:** the contract stating the
  subscription on the three routes. It was a candidate extension of
  [TAS-228](https://jira.ozero.dev/browse/TAS-228); TAS-228 was not extended
  and #194 did not do it, so it is now an ask of its own, documentation only
  and not filed: "openapi: state auto-watch on create, `PUT …/assignee` and
  `PATCH`" (`BACKLOG.md`, "Left by TAS-246"), with an optional service half
  that checks `watch-issue-roles` in `autoWatchIfEnabled`. The environment
  variables can switch the subscription off on a stand without a contract
  change, which is one more reason the contract should say it exists.

### `GET /projects/{id}/members` states no order, and the two implementations differ

- **Missing:** an ordering guarantee **in the contract**. The runtime has one
  since PR #152's review fix merged (`7fa04ba`, develop `1cfe4d7`):
  `ProjectMemberRepository.findProjectMembers` ends `ORDER BY pm.user_id ASC`
  (project-service `ProjectMemberRepository.java:40`), and nothing after it
  reorders. `concatMap` keeps batch order, the merge walks the member list
  rather than the auth-service answer, and the gateway maps with `forEach`. So
  the wire order is stable, by `userId`. It was not when this entry was written
  at head `1ad6ffad815d`, which had no `ORDER BY` at all.
- **Compensation:** `RestTaskaApi.listMembers` sorts client-side — `displayName`
  first, rows with no name last, `userId` as the tiebreak so the order is total.
- **The mock does not sort, and that is the half worth recording here** rather
  than leaving in a method comment. `MockTaskaApi.listMembers` answers in seed
  order, so the same project's members can come out in a different order in the
  two modes: on the seeded WEB project the mock gives Anna, Sofia, Priya where
  `rest` would give Anna, Priya, Sofia. The end-to-end suite runs on the mock, so
  **mock-backed evidence no longer predicts the `rest` order for this list** and
  no test in this repository can catch a regression in it.
- **User-visible effect without the compensation:** before `7fa04ba`, the board's
  avatar stack, the assignee filter and the watcher picker would reshuffle between
  refetches. Now they would sit in uuid order, which is stable and means nothing
  to a reader. Since TAS-224 the stand reads this route too, so the client sort
  exists for **name order**, not against reshuffling.
- **Removal:** asked on [TAS-137](https://jira.ozero.dev/browse/TAS-137) on
  2026-09-12, in two shapes. `ORDER BY pm.user_id` in the repository is one line
  and has its precedent in the same interface — `getRequiredMembersInProject`
  already ends that way — but a uuid order is not an order a UI wants, so the
  client sort would stay. Sorting the enriched list by `displayName` in
  `ProjectMemberServiceImpl`, after the user-details join, is what actually
  deletes the compensation. **The first shape shipped and the second did not**
  (`1cfe4d7`), and TAS-137 is `Done`. Nothing owns the name order now. It is
  worth an ask only when TAS-212 puts members into the project read, which is
  where it belongs.

### Adding a member does not check that the person exists

- **Endpoint:** `POST /api/v1/projects/{projectId}/members`
- **Contract:** `AddProjectMemberRequestDto` requires `userId` and `role` and
  says nothing about an id that no account holds. The schema does not even
  declare `format: uuid`.
- **Runtime — read at backend `develop` `1cfe4d7`, not measured.** Measuring it
  means leaving such a row on a project of the shared stand. project-service
  checks the id's shape, that the actor is an ADMIN of the project and that the
  target is not already on it. It never asks auth-service. Any well-formed UUID
  answers `201`. `GET …/members` then returns that row with `displayName: ""`,
  `email: ""` and `avatar: null` beside `userId` and `role`, for three reasons:
  `ProfileServiceImpl.getUserDetailsByIds` drops an id it has no user for without
  a word; `ProjectMemberMapper.toProjectMemberResponse` skips the null name and
  email, so proto3 sends its `""` defaults; and the gateway's
  `ProjectMapper.toProjectMemberDetailsDto` copies them. That lookup does not
  filter by status, so INVITED and BLOCKED accounts come back named. **A member
  row whose name is empty or absent means no account came back for that id.**
  The lookup's own Javadoc says it answers `NOT_FOUND` when any id is missing,
  and the code does not. If the code is ever made to match, one row like this
  fails `GET …/members` for every reader of the project, and the dialog can no
  longer draw the row it would remove.
- **The routes are deployed.** Measured without a token on 2026-09-16 at
  21:37 UTC: `POST …/members`, `PATCH …/members/{userId}` and
  `DELETE …/members/{userId}` each answer `401`; `PUT` on the same path answers
  `405`. The controls: `GET /users/me` answers `401`, and an unmapped
  `…/nonexistent-route/…` answers the static-resource `404`. So a `404` from a
  member write is the service's own answer, not a route that is missing.
- **Compensation:** none that hides it. `ProjectMembersModal` (TAS-158) draws
  such a row as "Unknown", with the full id and "No account came back for this
  ID.", and removal is its only control. `MockTaskaApi` accepts an unknown id
  the same way, so the e2e suite exercises the row the stand can actually
  produce. A mock that refused the id would be a false statement about the
  route.
- **The dialog is stricter than the server about the last admin**, because of
  the row above. The server refuses to demote or remove an ADMIN only when the
  project has at most one ADMIN row, whether or not an account holds it. An
  admin added under an ID nobody holds would therefore let the only real admin
  step down, and nobody could manage the members again: member writes are
  ADMIN-only, and a `GLOBAL_ADMIN` gets no exemption. So `ProjectMembersModal`
  counts only ADMIN rows that have an account before it offers a named admin
  the role select or removal. The note under that row says why. A row with no
  account keeps the server's count, so the real admin can always remove it. An
  open confirmation closes, and a late press is re-checked, under the same
  rule. `MockTaskaApi` and `RestTaskaApi` keep the server's rule, because they
  must not claim a refusal the gateway would not give. Found by
  `release-reviewer` on TAS-158. TAS-227 stops new rows like this from being
  written but removes none that exist. So this rule goes only once TAS-227 is
  deployed **and** the stand holds no ADMIN row without an account. Because
  `project_members` and `users` live in separate databases (`project_db`,
  `auth_db`), that is a check by script, not a migration. The rule covers only
  an id with no account. A BLOCKED admin, or one INVITED who never activated,
  comes back named, so the dialog still lets the only admin who can sign in
  step down beside one. Member rows carry no `status`, so the client cannot
  tell (`api-contract-guard`, TAS-158).
- **Change and remove check the target before the actor, and that discloses
  membership.** On develop (`4277199`), anyone signed in who is not an ADMIN
  of a project and knows its id gets `404` for a `userId` that is not on the
  project and `403` for one that is, on both `PATCH` and `DELETE`
  (`ProjectMemberValidatorImpl.validateBeforeModify`; add checks the actor
  first). The dialog shows that `404` as "nothing changed" and does not re-read
  the reader's role. So a reader who was demoted in another session keeps the
  admin controls until something else re-reads their role. The client does not
  re-read the role on every `404`, because that would add reads to cover a
  server ordering. Filed as
  [TAS-229](https://jira.ozero.dev/browse/TAS-229) (`api-contract-guard`,
  TAS-158). **Backend PR #185 (TAS-229, head `ca1bd3c`) swaps the two
  checks** in `ProjectMemberValidatorImpl.validateBeforeModify`: after the
  project's existence, the actor's ADMIN role comes first — `403`
  `PERMISSION_DENIED` "User with id: … is not an admin of project: …" — and
  only then the target, `404` "Project member with id … was not found in
  project with id …". A non-admin then learns nothing about who is a member.
  **#185 merged as `ace2484` and deployed 2026-10-19; read in code at
  `ca1bd3c`, not probed** (a probe needs a non-admin's token, and the only
  token at hand belongs to a member of all 12 projects, under which a member
  write that is not refused changes a real row). **TAS-263 already follows
  it**: the order in `MockTaskaApi`'s modify check (`memberForModify`), the
  `TaskaApi.ts` doc and the case in `src/api/members.test.ts` moved with it,
  and `ProjectMembersModal`'s comment now expects a reader whom another admin
  removed first to meet the `403` arm, which re-reads their role. Before #185
  deployed, the stand answered in develop's order, so a non-admin naming a
  non-member got `404` there and `403` from the mock. Removal: this bullet
  goes when a non-admin's `PATCH` or `DELETE` on a non-member answers `403`
  on the stand.
- **The client is stricter about the id's spelling than the server.** Both
  implementations refuse anything that is not the canonical 8-4-4-4-12 form
  before sending (`isUserId`, `src/api/members.ts`). Java's `UUID.fromString`
  also accepts short groups like `1-1-1-1-1`. That is a documented narrowing,
  not a divergence to remove: nobody pastes that spelling of a real id.
- **Removal:** [TAS-227](https://jira.ozero.dev/browse/TAS-227). The add should
  refuse an id no account holds before saving, with an answer the client can
  tell apart from this route's existing `404 NOT_FOUND` for a missing project.
  `addFailureText` reads every 404 on add as "This project could not be found".
  So a `404` for the person would show a false sentence until that function
  changes with it. The ticket therefore asks for `400 INVALID_ARGUMENT` naming
  `body.addedMemberId`, which is what the same field's shape refusal already
  is. The dialog shows that truthfully, as "Nobody was added" with the server's
  words beneath it. The "Unknown" rendering stays for rows written before the
  fix.

### Closed by TAS-300 (backend PR #206, merged and deployed 2026-10-22 as `c01e08d`): `DELETE /issues/{issueId}` checked the caller's role after it deleted

- **Endpoint:** `DELETE /api/v1/issues/{issueId}`.
- **Was (read at develop `e8a8d316`):** `IssueServiceImpl.deleteIssue` ran
  `softDeleteAndReturn` first and only then `checkProjectRole`, outside a
  transaction, so any signed-in user who knew an issue id soft-deleted it and still
  received 403, with no history row or outbox event.
- **Now (read at develop `594f637`, api-contract-guard, TAS-382):** the method is
  `@Transactional`, locks the issue with `findActiveByIdForUpdate` (404
  `NOT_FOUND` "Issue with id: …" if missing), checks the role, and only then soft
  deletes and writes history and outbox; `DeleteIssueIntegrationTest` covers a
  VIEWER and a non-member changing nothing, the role service unavailable, a failed
  history/outbox write rolling back, and two concurrent deletes. Refusals: 403
  `PERMISSION_DENIED` "Access denied" (non-member) / "Not allowed role" (VIEWER).
  Deployed with the whole stack at `594f637` on 2026-10-22 (deploy-stage green
  08:04Z; the stack's commit shown by the workflow routes answering 401 and an
  authenticated context read, `185be0ce-f7ab-4da7-b6b7-19600a84d971`). Not probed
  itself — a safe probe needs a VIEWER or non-member token.
- **What the UI does:** after a failed delete the board still re-reads the list and
  the search — now as ordinary policy, not a compensation: a refusal proves nothing
  was deleted, but a timeout, a 5xx or a dropped connection leaves the outcome
  unknown (`BoardScreen.tsx`, the delete mutation's error path; DESIGN.md §4.10).
- **What is still owed here:** the contract declares only 204 and the default error
  for this route; the role set is issue-service configuration (`delete-issue-roles`).
  An ask to declare the 403 and 404 is in BACKLOG.

### Closed by TAS-298 (backend PR #207, merged and deployed 2026-10-22 as `f38839b`): a deleted comment's text stayed in the issue's history payload

- **Endpoint:** `GET /api/v1/issues/{issueId}` (history), and notifications.
- **Was (read at develop `9aea7e3`):** issue-service wrote the comment text into
  every comment event (`body`, `oldBody`/`newBody`), the gateway passed `payload`
  through, and a watcher's `ISSUE_COMMENT_CREATED` notification kept a preview — so
  a deleted comment stayed readable by any project member, a VIEWER included.
- **Now (read at develop `594f637`, api-contract-guard, TAS-382):** comment events
  carry `commentId`, `actorUserId`, `issueId`, `issueKey`, `projectId` (plus
  `watcherIds` on create) and no text; `IssueMapperUtils.historyPayload` strips the
  three text keys from any older row on every read; migration `0009` strips them
  from stored `issue_history` and `outbox_events`; an `ISSUE_COMMENT_CREATED`
  notification body is now «Новый комментарий к задаче {KEY}» with no preview
  (`NotificationMapper.safeBody`, migration `0008`). Deployed with the stack at
  `594f637` (see the TAS-300 entry above for the evidence); not probed itself.
- **What the UI does:** nothing changes — the feed never rendered payload bodies and
  the bell shows `title`/`body` as sent. The mock always wrote `{commentId}` only,
  so mock and REST now agree. TAS-259's «removed from this issue for everyone» is
  now true of the API as well. **Compensation: none, before or after.**
- **Left over (BACKLOG):** a soft-deleted comment keeps its `body` in
  `issue.issue_comments`, readable by GLOBAL_ADMIN in the Data console; and
  `safeBody` forces a Russian sentence any English-texts ask must change too.

### Closed by contract (TAS-265): comment ordering is unspecified

- **Endpoint:** `GET /projects/{id}/issues/{id}/comments`
- **Contract:** defines pagination (`pageSize` ≤ 50) and a required
  `totalCount`, but says nothing about sort order.
- **Compensation:** the UI and the mock assume newest-first; `RestTaskaApi`
  passes the gateway's order through unsorted. If the gateway emits
  oldest-first, the thread renders inverted between modes with nothing
  failing. Unverifiable end-to-end while TAS-139 is open.
- **Half of it is no longer unknown**, which TAS-233's backend read settled in
  passing: `IssueCommentRepository.findActiveByIssueIdOrderByCreatedAtDesc` is
  `ORDER BY created_at DESC` and `CommentServiceImpl.listComments` paginates
  over that order (issue-service at develop `1cfe4d79f074`). So the mock's
  newest-first matches the server, and what stays open is the *contract's*
  silence rather than anyone's ignorance of the behaviour. The compensation
  stands as written: a source read binds no one, and the gateway is free to
  change the order without breaking a contract that never stated it.
- **Removal:** [TAS-206](https://jira.ozero.dev/browse/TAS-206), re-filed
  2026-09-11 from TAS-141, specifies the
  order in the contract; `RestTaskaApi` should sort explicitly meanwhile.
- **Removed by** backend PR #200 (TAS-206, `7cdcf28`, merged and deployed with
  develop `398285c` on 2026-10-19): the comments route now says «Порядок
  элементов — createdAt desc, id desc (новые сверху)», which is what the server
  did, the mock does, and the UI assumed. The snapshot carries it since TAS-265.
  The client never sorted on its own, so nothing comes out of it; the order is
  now a contract term rather than an assumption.

### Closed by contract (TAS-265): `CommentResponseDto.updatedAt` is nullable and is set on every insert, so it cannot mean "was edited"

- **Endpoints:** every route answering `CommentResponseDto` —
  `GET`, `POST` and `PUT /api/v1/projects/{projectId}/issues/{issueId}/comments`.
- **Contract:** `updatedAt` is `format: date-time`, `nullable: true`, described
  as "Дата и время последнего обновления". It states nothing about what a
  comment nobody has edited carries, and the nullability invites the reading
  that such a comment carries `null`.
- **The server never sends that `null`.** Read at develop `1cfe4d7` — the commit
  the stand was running when this was reported:
  - `issue-service/.../domain/IssueComment.java:62-71` audits `createdAt` with
    `@CreatedDate` and `updatedAt` with `@LastModifiedDate`, and
    `config/R2dbcAuditingConfig.java:7` enables auditing, so the **insert**
    writes both stamps in one save. `version` (`IssueComment.java:79-83`,
    "Инкрементируется при каждом изменении") is `1` after it.
  - An edit goes through `IssueCommentRepository.updateWithVersionCheckAndAuthor`
    (`issue-service/.../repository/IssueCommentRepository.java:79-92`):
    `SET body = :body, version = version + 1, updated_at = NOW()`. So an edited
    row carries `updated_at > created_at` **and** `version >= 2`; a fresh one
    carries neither.

    The inequality is two clocks wide, and that is worth knowing before anyone
    quotes it as a server guarantee. `created_at` is the application's own
    `Instant` through Spring auditing; `updated_at` on an edit is Postgres
    `NOW()`, which is *transaction start* and so is taken before the issue lock
    and the role check. `updated_at > created_at` therefore holds only up to
    app-to-database clock skew plus that lead. The failure it permits is
    one-directional — a badge that fails to appear, never one that appears
    falsely — and it needs skew wider than the gap between posting a comment
    and editing it, which is why the badge is still drawn from the stamps.
    `version` is immune to the skew but is **not** an edit counter: the soft
    delete at `IssueCommentRepository.java:34` also does `version = version + 1`
    and leaves `updated_at` alone. Neither field is clean, and the stamps are
    the pair whose dirt cannot produce a wrong badge.
  - `issue-service/.../mapper/CommentMapper.java:27-28` puts both stamps on the
    proto and `api-gateway/.../mapper/CommentRestMapper.java:43-44` maps them
    through. Its `toOffsetDateTime` (`:124-130`) answers `null` only for an
    unset or epoch timestamp, so the date the client reads is the server's own
    and is never invented.
- **Observed on the stand 2026-09-18** (TAS-233, `GIT_COMMIT=1cfe4d79f074`, run
  `E2E-20260918-CODEX02`): a comment posted seconds earlier had
  `created_at = updated_at = 2026-09-18T14:42:35Z`, `version = 1`, no
  `deleted_at`, and the Activity feed carried one `commented` event and no edit.

  **That observation is of the database row, not of the gateway's JSON**, and
  the reporter read it as one. Nobody in this repository has captured the
  comment JSON off the wire: everything above about what the client receives is
  read from backend source at `1cfe4d79f074` and carried by the mapper chain in
  the bullet before this one. One authenticated `POST` then `GET` against the
  stand turns that reading into a measurement, and until someone spends it this
  entry is a code read wearing an observation's clothes at exactly one joint.
- **The UI instead:** `commentWasEdited` in `src/lib/format.ts` draws the
  `edited` badge from `updatedAt` being strictly **later** than `createdAt`,
  compared as parsed instants — never from `updatedAt` being present, which is
  what TAS-233 was. `version` is deliberately not in the predicate: one field
  decides the badge and the tests hold `version` as an independent witness, for
  the same reason the planning inputs state no bounds of their own. `null` keeps
  its natural reading, "never updated", so the client stays right against a
  gateway that ever sends one.
- **The mock is why this was invisible here for so long.**
  `MockTaskaApi`'s comment factory set `updatedAt: null` on insert — a claim
  about the gateway the gateway does not make — so no unit test and no
  end-to-end run in this repository could produce the shape the server sends,
  and only the stand ever showed the defect. Since TAS-233 the factory stamps
  `updatedAt = createdAt` with `version: 1`, and `e2e/comments.spec.ts` fails
  against the old predicate (measured both ways: all nine cases pass with the
  old predicate **and** the old mock, and all nine fail with the old predicate
  against the parity mock).
- **Not a contract violation**, which is why this entry is here rather than
  above: `nullable: true` permits a value on every response, so the server keeps
  its agreement. What is absent is the *meaning* — nothing states that an
  untouched comment carries the insert's stamp, and a reader of the schema alone
  will keep concluding the opposite.
- **Removal:** nothing comes out of the client for this. The entry closes when
  the contract says what the two stamps mean on an untouched comment, which
  belongs with [TAS-206](https://jira.ozero.dev/browse/TAS-206)'s comment-section
  contract work rather than in a story of its own. Asking the backend to stop
  stamping `updatedAt` on insert would be the wrong ask: it is a standard audit
  column and `version` says the same thing a second way.
- **Removed by** backend PR #200 (TAS-206, `7cdcf28`, merged and deployed with
  develop `398285c` on 2026-10-19): `updatedAt` is `nullable: false` and reads
  «Проставляется при создании и равен createdAt, пока комментарий не
  редактировали; после правки строго больше createdAt». That is the meaning the
  client already draws the badge from. One caveat survives, and it is the
  backend's to settle: "strictly greater" rests on two clocks (application
  auditing for `created_at`, Postgres `NOW()` for the edit), as the bullet above
  explains — raised on TAS-206 as review remark R3, not taken, not filed.

### `requestId` lives only in a response header

- **Contract:** `RestErrorResponse` is `{code, message}`; the request id is
  the `X-Request-Id` **header** on every response.
- **Confirmed 2026-09-09, and the answer is the opposite of what this entry
  assumed.** It said the header was readable cross-origin "only if" the gateway
  exposes it, and called that unconfirmed. It does. With
  `Origin: https://taska.ozero.dev`, a simple request and a `PUT` preflight both
  return `access-control-expose-headers: X-Request-Id` alongside a real
  `x-request-id`. So `response.headers.get("X-Request-Id")` works from the
  deployed origin and `ApiError.requestId` is populated in a browser today
  (`api-contract-guard`, TAS-193 verdict).
- **What that changes.** The id was never the thing missing — the surfaces that
  drop it were. `ApiNotice` and `AdminError` render it; several panel sections
  print `error.message` alone and discard it, which was a cheap omission while
  the value was thought unavailable and is a real one now. That is the backlog
  line about the panel's failure surfaces, and it wants re-reading in this
  light rather than staying filed as cosmetic.
- **Removal:** the CORS half of [TAS-141](https://jira.ozero.dev/browse/TAS-141)
  is **done** — narrow that story to whatever else it still carries. The UI half
  is ours and is what the backlog line names.

### TAS-412: personal access tokens and the channel mark ship ahead of the gateway, on shapes nobody has specified

- **TAS-464 (2026-11-02): the mark is named by the server.** Backend TAS-443 added `actionChannels` to `GET /meta` (`MetaServiceImpl.actionChannelName`: `UI` «UI», `API_TOKEN` «API», `MCP` «MCP»; on the stand, measured 2026-11-02). The mark reads «via {name}» from that dictionary, with «via MCP» / «via API» built in when `/meta` has not answered; any non-empty `channel` other than `UI` is kept, and an unknown code with no name draws nothing. So «via API token» below, and on the stand until this build deploys, becomes «via API».
- **TAS-417 (2026-10-26):** the token routes are deployed (401 without a token, rid `76b3a012-99c3-429f-9d31-40a29ef7f543`) and specified at develop `be5085e5`; TAS-417 removed the provisional mapping and follows the real shapes (policy, server order, `ACTIVE_TOKEN_LIMIT`, `SESSION_REQUIRED`, 204 on any revoke). Still open on the token half: the three PAT probes behind the lead's promise, and the kept not-deployed branch they unlock. The channel half stays (TAS-411, backend PR #242 open).
- **TAS-425 (2026-10-27): the channel half is closed.** Develop `78019ece` states `channel` on `IssueHistoryResponseDto` and `CommentResponseDto` (nullable open string, "UI, API_TOKEN or MCP", on a comment the channel of its last write; the token's name and id are never returned). `RestTaskaApi` maps it in `getIssue` and `toComment` through `toActionVia`: `MCP` and `API_TOKEN` become the mark, `UI`, `null`, absent, non-string and unknown values draw nothing. `ActionVia.tokenName` is gone, and so is the request for it on TAS-411. The Channel, `rest` and Removal lines below are history for the token half only.
- **TAS-412 stand check (2026-10-27): the token half is closed.** Probed with two of the owner's tokens, one read-and-write and one read, issued and revoked in Settings → Access tokens on the stand. The token list answers 403 `PERMISSION_DENIED` with `details.reason` `SESSION_REQUIRED` to either token (rid `5bee008c-0f07-4544-b962-3bdd952c3b46`). The GLOBAL_ADMIN read-and-write token gets the same 403 on `GET /readonly/audit-entries` and on `PATCH /admin/users/{absent uuid}` (rids `e405b1a7-d4f0-4fd2-9923-1482112f75be`, `143ee3cf-51ea-4389-b83c-56b52d134567`; 403, not 404, so the scope gate answers before the user lookup). The read token gets 403 `INSUFFICIENT_SCOPE`, `requiredScope: write`, on `POST /projects` and on `POST …/comments` (rids `1413b3a7-5ac1-47d9-95bd-ce73114048e3`, `f3868275-1768-4160-ab9b-ede35caa24f2`). The read-and-write token's issue and comment carry `channel: "API_TOKEN"` on both history events and on the comment (rid `272b70e1-6f69-4004-9dc2-66b8741a10ba`), and the stand UI draws «via API token» on the comment head and on both Activity lines (issue PAT3ALX-1; the probe project is archived). After the revoke both tokens answer 401 `UNAUTHENTICATED` «Invalid or expired access token» (rids `fc75e9c9-cbd6-409f-95ac-61108db19e86`, `a2397d24-0509-452f-9f9f-31e2df5e3c11`). Not measured: `MCP`, because the Pages build has no MCP server address. The kept not-deployed branch can go now (BACKLOG «Left by TAS-412»).

- **Endpoints:** `GET /api/v1/users/me/access-tokens`,
  `POST /api/v1/users/me/access-tokens`,
  `DELETE /api/v1/users/me/access-tokens/{tokenId}` — the paths are backend
  [TAS-402](https://jira.ozero.dev/browse/TAS-402)'s. Plus a channel field on
  `IssueHistoryResponseDto` and `CommentResponseDto` for
  [TAS-411](https://jira.ozero.dev/browse/TAS-411).
- **Observed:** nothing. Backend develop `92a00dbc` has no personal access
  tokens, no token routes and no channel field; `docs/contract/openapi.yml`
  has none of them either. Measured 2026-10-24 without a token (release-reviewer):
  `GET /api/v1/users/me/access-tokens` answers 404 "No static resource
  api/v1/users/me/access-tokens …", request id
  `102d66a8-d783-4402-a10a-77e736e7399f`. `POST` and `DELETE` are inferred, not
  measured: Spring's resource handler looks the path up before the method, and
  `errors.ts` records a `POST` measured that way.
- **What the UI assumes — the frontend's proposal on TAS-402, not the
  contract.** Written once, as a comment over the three methods in
  `RestTaskaApi` (the only place that says so in code):
  - `POST` takes `{name, scopes, expiresInDays}`: `name` trimmed, 1–100
    characters; `scopes` exactly `["read"]` or `["read","write"]`;
    `expiresInDays` one of 7, 30, 90, 365, the form defaulting to 30.
    It answers **201** `{token, secret}`, the secret (`tsk_pat_…`) once.
  - A token is `{id, name, tokenPrefix, scopes, createdAt, expiresAt,
    lastUsedAt|null}`; `tokenPrefix` is the first characters shown, e.g.
    `tsk_pat_3fA9`. The list never carries a secret.
  - `GET` answers **200** `{items: [token]}` — the shape of
    `GET /projects` (`listMyProjects`, the caller's own collection,
    unpaginated), the nearest precedent. Order unspecified; the UI lists
    newest first by `createdAt`.
  - **The list carries no revoked token** — assumed, and the assumption that
    matters most: TAS-401's table keeps revoked rows (`revoked_at`,
    `revoked_reason`) the way `refresh_tokens` does
    (`RefreshTokenRepository.findValidToken … revoked_at IS NULL`). A list that
    returned them unfiltered and without a `revokedAt` would be drawn as live
    tokens with a Revoke button — the user told a dead token still works. Asked
    on TAS-402 (2026-10-25): filter them, or carry `revokedAt`.
  - `DELETE` answers **204**, and a repeated `DELETE` of a revoked token
    answers **204** again (backend
    [TAS-401](https://jira.ozero.dev/browse/TAS-401): «Повторный отзыв
    отозванного токена идемпотентен», a repeated revoke of a revoked token is
    idempotent).
  - Refusals are the gateway's flat `{code, message}`: **403**
    `code: "insufficient_scope"` for a request made with a token (managing
    tokens is JWT-session only — TAS-402 wording; it does not say which code a
    token managing tokens gets, and `GatewayErrorHandler` writes `code` as a
    status name, so `insufficient_scope` would need a branch of its own; asked
    on TAS-402 for `PERMISSION_DENIED` with a `details.reason`), **429** for
    creating too often (read as status 429 or `RESOURCE_EXHAUSTED`, the
    invitation resend's pair; the wait shown is `details.retryAfterSeconds` when
    the server sends one, which the gateway already turns into `Retry-After` —
    readable through CORS since `0b58dadc`; the client reads `details` — see the TAS-204 entry), and
    **404** `NOT_FOUND` on `DELETE` for an id the caller was never issued.
    The section reads that 404 — never the static-resource one — as a token
    already gone: the row stays out, the status says "The token “X” is already
    gone.", and the list is re-read (`isAccessTokenGone`).
  - The settings lead's promise, "A token never has more access than you do
    and cannot open the admin console.", rests on three backend stories and
    on nothing in the contract:
    [TAS-399](https://jira.ozero.dev/browse/TAS-399) — an agent gets the
    user's rights in their projects, cut by the token's scopes, and never
    administrative access;
    [TAS-401](https://jira.ozero.dev/browse/TAS-401) — `GLOBAL_ADMIN` in a
    personal-access-token context grants no admin rights, and a `BLOCKED` or
    `LOCKED` user fails with any token;
    [TAS-402](https://jira.ozero.dev/browse/TAS-402) — `/admin` and
    `/readonly` answer 403 to a personal access token even for `GLOBAL_ADMIN`,
    and a token cannot manage tokens.
  - The expiry list, the 100-character name and the two grants are provisional
    until ADR [TAS-400](https://jira.ozero.dev/browse/TAS-400). The ADR does not
    settle the menu by itself: TAS-401 puts the maximum lifetime and the cap on
    active tokens in auth-service config, so a fixed 7/30/90/365 can drift per
    environment (a "1 year" button against a 90-day maximum is always refused).
    Asked on TAS-402: integer days up to the maximum, and the policy
    (`maxLifetimeDays`, `maxActiveTokens`) in the list answer.
  - **The cap on active tokens has no stated refusal** (TAS-401 names the cap,
    no story names its answer). Shown in the server's words — unless it comes as
    `RESOURCE_EXHAUSTED`, which the UI reads as the rate limit and answers "try
    again", a wait that will not lift a cap. Asked on TAS-401/402 for a refusal
    of its own (`FAILED_PRECONDITION` with `details.reason`, the
    `ProjectArchived` precedent). The mock has no cap.
  - Channel: `via?: {channel: "API_TOKEN" | "MCP", tokenName: string | null} |
    null` on a history event and a comment (`ActionVia`, `src/domain/types.ts`).
    Absent or `null` is a change made in the UI. TAS-411 has been asked for the
    token's name beside the channel (2026-10-24).
- **What the UI does.** `mock`: everything, behaviourally — two seeded tokens
  for Anna, a fresh random secret on create that the store does not keep, a
  revoke that takes the token out and answers a repeat of it as the first
  (TAS-401), `INVALID_ARGUMENT` for a name, scope or lifetime off the list,
  `NOT_FOUND` for an id never issued to the account — codes this build
  assumes, not anything a backend story states. Every answer,
  refusals included, comes after the mock's one delay. Mock-only, and labelled
  so in `MockAccessTokens`: the 429 after five creates in a minute — carrying
  `details.retryAfterSeconds` (a string, the seconds until the window frees,
  1–60), the invitation resend's shape, assumed for TAS-402 — expired
  tokens staying listed until revoked, and the seeded `via` marks on TAS-107
  and TAS-101 (the `insufficient_scope` 403 is unreachable there — the mock
  session is always a signed-in one). `rest`: calls the routes above; on the
  stand the list read gets the static-resource 404 and Settings → Access tokens
  says "Access tokens are not on this gateway yet, so they cannot be shown
  here." with no Create token. `RestTaskaApi` sets `via: null` on every history
  event and comment, whatever a key of that name might carry, so the stand
  draws Activity and comments exactly as before.
- **Compensation: none.** Nothing is synthesised for the stand; the section
  says the routes are not there, and the channel mark is absent.
- **Removal:** when TAS-402 deploys the routes and the contract states their
  shapes — then `RestTaskaApi`'s provisional comment goes, the mapping follows
  the contract wherever it differs from the above, and the "not on this gateway
  yet" branch is deleted by hand (it goes quiet on its own; see
  `UNDEPLOYED_ROUTE_MESSAGE`). When TAS-411 states the channel field, map it in
  `getIssue` and `toComment` in place of `via: null`. The expiry list and the
  name's ceiling follow ADR TAS-400.
  **Before that branch is deleted, probe the promise the lead makes** — the
  section switches itself on the moment `GET` answers 200, and the UI is then
  the party stating the enforcement (api-contract-guard, TAS-412): a
  `GLOBAL_ADMIN`'s token on one `/api/v1/admin/…` read answers 403; a
  read-scope token on one write answers 403 with the agreed refusal; a token on
  `GET /users/me/access-tokens` is refused. Record the request ids, as the
  TAS-397 smoke did. If any of the three fails, the lead's second clause comes
  out until it holds.


### TAS-387: what the notification-channel Java says that the contract does not

- **Endpoints:** `GET`/`PATCH /api/v1/users/me/notification-preferences`,
  `POST /api/v1/users/me/telegram/link`, `POST /api/v1/users/me/telegram/confirm`,
  `DELETE /api/v1/users/me/telegram`. In the contract since backend PR #215 merged as
  develop `9a735db` (2026-10-23); the merged change is the reviewed head `34589adf`
  except for `api-gateway/pom.xml`. Deployed: `deploy-stage` finished 11:50:45Z, and a
  probe without a token at 11:51Z answered **401** "Authorization header is missing" on
  all five UI operations (request id `56df05fe-…` for the `GET`) while a control path
  under `/users/me` answered the static-resource 404.
- **Contract:** each operation states only `200` and `default: ErrorResponse`;
  `telegramError` is a bare string; `telegramStatus` is a closed five-value enum.
- **Java, read at `34589adf` by api-contract-guard (2026-10-23):**
  - Every `GET` upserts the caller's row (`ensure` in `NotificationSettingsService`), so
    the read writes; `email_enabled` defaults to true, `telegram_enabled` to false.
  - `PATCH`: `{}` is 400 `INVALID_ARGUMENT` "Specify a notification channel"; a null,
    non-boolean or unknown key is 400 "Invalid request parameters"; turning Telegram on
    while not `CONNECTED` or while the integration is off is 409 `ABORTED`. Turning a
    channel off is never refused.
  - Link: integration off is 503 `UNAVAILABLE`; a `CONNECTED` or `UNAVAILABLE` binding is
    409 (disconnect first); `PENDING` or `AWAITING_CONFIRMATION` is replaced.
  - Confirm: integration off is 503; not started, expired, replaced or another bot is
    409; a Telegram account bound to another Taska user is 409; a non-UUID id is 400.
  - `DELETE` never refuses and is idempotent.
  - `UNAVAILABLE` means bound, and either the integration is off or the binding carries a
    delivery error. On the wire `telegramError` is only `BOT_CHANGED` or
    `TELEGRAM_DELIVERY_UNAVAILABLE`; the other `TELEGRAM_*` codes are delivery-row errors
    and never reach this DTO.
  - An unknown `telegram_status` is a 500: the proto field is an open string and the
    gateway maps it with a throwing `fromValue`.
  - `GET /users/me` now waits on notification-service's `GetPreferences` before it answers.
- **Compensation: none.** The UI calls these routes as they are, in `rest`,
  and shows a refusal with the server's words and the request id. `rest` narrows
  a `telegramStatus` this build does not know to `null` (TAS-173, the `toUserStatus`
  precedent), which offers only Disconnect; that path is unreachable while the gateway's
  `fromValue` throws, and the mock never produces it. The mock
  reproduces the refusal codes and the states that refuse, but never sets
  `telegramError` and reaches `UNAVAILABLE` only with the integration off; the bot's
  `/start` and `/stop` exist in it only as test fixtures, so mock mode cannot reach a
  confirmed binding by clicking.
- **Removal:** when the backend states the refusals and the `telegramError` set in
  `openapi.yml`, and the status mapping stops failing on an unknown value. Raised on
  [TAS-387](https://jira.ozero.dev/browse/TAS-387) with the review's other backend asks.


### TAS-426: sign-up and provider sign-in — what the Java says that the yml does not

- **TAS-464 (2026-11-02): closed by contract, the Removal below is met.** Develop `d886b031`
  (backend TAS-444, PR #265; unchanged at `af7ab57e`) states in the yml what this entry read from
  the Java: the origin-root landing and the eight `OAuthErrorReason` values (TAS-457 took those),
  the refusal table of the exchange and the name step by status and `details.reason` (401
  `STATE_INVALID`; 403 `ACCOUNT_BLOCKED`, `ACCOUNT_LOCKED`, `SIGNUP_DISABLED`; 503
  `PROVIDER_UNAVAILABLE`; 400 `DISPLAY_NAME_INVALID` before the claim; 429 before the claim),
  `details.retryAfterSeconds` and `Retry-After` as strings, `providers` as the
  `GOOGLE`/`GITHUB`/`APPLE` enum, the preview's `kind` as the account's origin, and
  `details.lockedUntil` on a provider's `ACCOUNT_LOCKED` (`OAuthErrors.java:31`) — the clause
  «has no `lockedUntil`» below is history; the UI already reads it when present
  (`authText.ts`), and since TAS-464 the mock sends it. What stays Java-only and true: the
  sign-up details under «`POST /auth/signup` beyond the uniform 202», the 240-an-hour budget,
  the upper-case segment's 503, and the mock notes. For the enum 500, TAS-443 made `status` and
  `provider` on the exchange answer open (`x-extensible-enum`), which is what the comment asked;
  not probed (the stand has sign-up and providers off).

- **Endpoints:** `GET /api/v1/auth/methods`, `POST /api/v1/auth/signup` (backend TAS-423);
  `GET /api/v1/auth/oauth/{provider}/start`, `GET|POST /api/v1/auth/oauth/{provider}/callback`,
  `POST /api/v1/auth/oauth/exchange`, `POST /api/v1/auth/oauth/signup` (TAS-424). All in the
  vendored contract at develop `9fcf0253`. The stand answered `GET /auth/methods` with
  `{signupEnabled: false, providers: []}` on 2026-10-27 (`0685d758-b210-4241-bbbc-6196c3792d16`),
  so nothing past that read is reachable there yet. Everything below is read from the Java at
  `9fcf0253` (`api-contract-guard`, TAS-426) and built against the mock.
- **Where the return lands.** The callback's 302 goes to `TASKA_OAUTH_UI_BASE_URL` resolved
  against the absolute path `/auth/callback` (`OAuthFlowService.redirect`,
  `OAuthController.errorRedirect`; auth-service and the gateway each read the variable), so any
  base path in it is dropped. It carries `?code=` (43 base64url characters, single use, 60 s) or
  `?error=<reason>`, never both. **Updated by TAS-457:** the snapshot at `d886b031` explicitly
  documents origin-root landing, `requestId` on error redirects and `retryAfter` for `RATE_LIMITED`
  (backend TAS-444). **What the UI does:** the Pages build ships `dist/auth/callback/index.html`,
  a byte copy of the built `index.html` checked at build time (`scripts/callbackLanding.ts`); Pages
  answers `/auth/callback?…` with a 301 to `/auth/callback/?…` keeping the query (measured on
  another Pages site, 2026-10-27). `captureOAuthCallback` (`src/lib/oauthCallback.ts`) takes the
  code or reason and error metadata into memory before the router mounts and replaces the address with the in-app
  `/auth/callback`. Works only with `VITE_BASE_PATH=/` — the repository variable is `/`, and
  `deploy-pages.yml` falls back to `/`. Not a compensation: the landing path is the backend's design.
- **`?error=` values (updated by TAS-457):** contract `d886b031` names eight `OAuthErrorReason`
  values: `PROVIDER_CANCELLED`, `STATE_INVALID` (the browser state cookie: expired, replaced or
  another browser), `EMAIL_NOT_VERIFIED`, `ACCOUNT_BLOCKED`, `ACCOUNT_LOCKED`, `SIGNUP_DISABLED`,
  `PROVIDER_UNAVAILABLE`, `RATE_LIMITED`. The UI maps the last to its existing rate-limit refusal
  and static wait text. Other unknown values receive a generic sentence and are never printed.
  Unrelated provider/infrastructure failures may still share `PROVIDER_UNAVAILABLE`.
- **Provider spellings.** `/auth/methods` lists the configured providers upper-case, always in the
  order GOOGLE, GITHUB, APPLE (`EmailSignupService.providers`); `signup.provider` is upper-case.
  The `{provider}` path segment is the yml's lower-case enum; an upper-case segment is 503
  `PROVIDER_UNAVAILABLE` even for a configured provider (`OAuthFlowService.provider`). `providers`
  is an open `string[]` in the yml; `toAuthMethods` keeps the three this build has a mark and a
  segment for (TAS-173), and `OAUTH_PROVIDER_SEGMENTS` maps them by table.
- **Refusals, by (`code`, `details.reason`).** The yml lists only 200, 429 and `default`. The server
  reserves the shared IP budget first (`OAuthIpLimiter`), then reads the code or token.
  Exchange: 401 `UNAUTHENTICATED` `STATE_INVALID` (code unknown, used, older than 60 s, blank);
  403 `PERMISSION_DENIED` with `ACCOUNT_BLOCKED`, `ACCOUNT_LOCKED` or `SIGNUP_DISABLED`; 503
  `UNAVAILABLE` `PROVIDER_UNAVAILABLE` (provider unconfigured since the callback, or the linked
  user row gone) — these three come after the claim, so the code is spent; 429
  `RESOURCE_EXHAUSTED` comes before it, so the code is not. A 5xx without a reason is auth-service
  or its database down, the 10 s deadline, or a 500 `INTERNAL` when the gateway's generated
  `StatusEnum` / `ProviderEnum.fromValue` meets an unknown value — after the claim (comment on
  TAS-443). Name step: 429, then 400 `INVALID_ARGUMENT` `DISPLAY_NAME_INVALID` — both before the
  token is claimed; 401 `STATE_INVALID` (used or older than 15 minutes); 503
  `PROVIDER_UNAVAILABLE` and the 403s after the claim. If the address gained an account in
  between, the step signs into it, or answers 403 if it is BLOCKED or LOCKED.
- **OAuth 429s carry `details.retryAfterSeconds`** as a string (`OAuthIpLimiter.limited`), and
  `GatewayErrorHandler` sets `Retry-After` from it; the yml names only the header, as an integer.
  The budget is 240 an hour per IP, shared by start, callback, exchange and the name step.
- **A provider's `ACCOUNT_LOCKED` has no `lockedUntil`**, unlike `POST /auth/login`; it is refused
  only while the lock is in the future. The UI shows the two lines without a deadline and uses one
  if it ever arrives.
- **`POST /auth/signup` beyond the uniform 202** (`EmailSignupTransaction`): a new address becomes
  an `INVITED` account created via `SIGNUP`; an `INVITED` account gets a fresh link that revokes
  the older ones and keeps its name — nothing while its latest link is under a minute old
  (`EmailSignupTransaction.java:72-75`) — except a `SIGNUP`-made account whose latest link expired,
  which is deleted and created again under the new name (reachable only in the gap before
  `SignupCleanup`, which every minute deletes `INVITED` sign-up accounts whose links have all
  expired and purges `signup_rate_limits` rows older than two hours); `ACTIVE` and `LOCKED` accounts get an
  «existing account» email (`USER_SIGNUP_EXISTING_ACCOUNT`); `BLOCKED` gets nothing. The preview's
  `kind` is the **account's** origin (`createdVia == SIGNUP`), not the link's: an admin-invited
  account that asks by email still previews `INVITATION`. The yml's `kind` has no description.
- **Compensation: none.** No pre-flight of `/start`, no retry of the exchange (`exchangeOnce`),
  no made-up `lockedUntil`, no re-read of `/auth/methods` per press; refusals print with the
  request id.
- **Mock:** budgets are triggers, not counts; codes and steps never expire; accounts are matched
  by address with no provider-subject binding; a code the mock cannot decode gets 401 where the
  server, over budget, answers 429; the existing-account email is not modelled. Each is stated in
  `src/api/mock/mockAuthFixtures.ts` and on the `MockTaskaStore` methods.
- **Removal:** when the yml states the landing URL, the reason set, the provider enums, the refusal
  table and `details.retryAfterSeconds` ([TAS-444](https://jira.ozero.dev/browse/TAS-444), A1).
  The enum 500 closes with the comment on [TAS-443](https://jira.ozero.dev/browse/TAS-443).

### TAS-426: historical raw-JSON start/callback failures — resolved in backend source/contract by TAS-444

- **Endpoints:** `GET /api/v1/auth/oauth/{provider}/start`, `GET|POST /api/v1/auth/oauth/{provider}/callback`.
- **Update (TAS-457, 2026-10-28):** current source/contract at `d886b031` redirects UI-target
  start/callback failures to origin-root `/auth/callback?error=…&requestId=…`, with `retryAfter`
  for `RATE_LIMITED`. The client consumes that envelope. The observation below is retained as
  dated history. Stand probe 2026-10-28: `/auth/oauth/invalid/start` returned 302 to
  `https://taska.ozero.dev/auth/callback`, `error=PROVIDER_UNAVAILABLE` and a nonempty `requestId`.
  This verifies one start refusal; callback/429 and every other failure were not live-probed.
- **Observed (Java, `9fcf0253`):** `/start` has no error redirect — a spent IP budget (429), a
  provider unknown, upper-case or not configured (503) and auth-service down (5xx) all answer
  `RestErrorResponse` JSON to a top-level navigation on `api.taska.ozero.dev`. The callback turns
  every failure into `?error=` except `RESOURCE_EXHAUSTED`, which it re-throws
  (`OAuthController.callback`). The stand answered `/start` 503 for google and github on 2026-10-27
  (providers not configured). The yml lists the 429s, not where they are drawn.
- **Historical UI limitation (before TAS-457):** nothing — it could not. The press is a page navigation (`oauthStartUrl`
  returns a plain address) and the app is not loaded when the answer arrives; the reader sees raw
  JSON and has Back. No pre-flight `fetch` of `/start`: it would spend the budget and set the
  state cookie a second time.
- **Compensation: none.**
- **Removal:** [TAS-444](https://jira.ozero.dev/browse/TAS-444) (A2: every start and callback
  failure redirects to `/auth/callback?error=…`, a rate limit with its wait).

### TAS-426: missing callback request id — resolved in source by TAS-444, consumed by TAS-457

- **Endpoint:** the callback's redirect to `/auth/callback?error=<reason>`.
- **Update (TAS-457, 2026-10-28):** `d886b031` carries the request ID in the error query;
  the frontend preserves it before URL cleanup and passes it through transient router state to
  the existing login notice and copy control. `RATE_LIMITED` also supplies a validated wait.
  Unknown reasons remain unprinted; cancellation remains silent. No new request or storage.
  This closes the missing-ID source claim, not the remaining `PROVIDER_UNAVAILABLE` catch-all
  observation. The start probe above confirmed an ID in one deployed refusal; no broader
  runtime result is inferred.
- **Observed:** the redirect carries only the reason; the gateway's `X-Request-Id` is on the 302,
  which the browser follows and no script reads. A reason outside the seven, a provider error that
  is not a cancel, and any non-429 failure of the callback rpc (auth-service down, the 25 s
  deadline) all arrive as `PROVIDER_UNAVAILABLE` (`OAuthErrors.reason`,
  `OAuthController.errorRedirect`), indistinguishable from an unconfigured provider.
- **Historical UI behaviour (before TAS-457):** drew the reason's sentence on `/login`, focused, with no request id; an
  unknown value gets a generic sentence and is never printed (`refusalFromCallbackError`,
  `src/screens/authText.ts`). An exchange refusal, by contrast, carries its id to `/login` in
  router state.
- **Compensation: none.**
- **Removal:** [TAS-444](https://jira.ozero.dev/browse/TAS-444) (A3: the request id on the error redirect).

### GET /users refuses a non-admin in no project once sign-up is on (backend TAS-423)

- **TAS-464 (2026-11-02): the 403 half is closed by contract.** Develop `d886b031` (backend
  TAS-444) states the membership rule in the route's description and a `403` with
  `details.reason` `PROJECT_MEMBERSHIP_REQUIRED` (`DirectoryMembershipAccess`); the mock's 403
  carries the same reason since TAS-464. The 503 when project-service is unreachable is in the
  yml since develop `e35e143e` (TAS-532). Still not in the yml: the hidden unconfirmed sign-up
  accounts below («Возвращает ACTIVE, INVITED и
  временно LOCKED» does not say it). The Observed line is history for the 403 and the 503.

- **Endpoint:** `GET /api/v1/users`.
- **Observed (Java, `9fcf0253`):** `UserDirectoryService.search` runs
  `DirectoryMembershipAccess.check` in auth-service, after `DirectoryAccess.requireActor` and before
  the query is measured. With `signup.enabled` and a caller who is not `GLOBAL_ADMIN`,
  project-service's `HasProjectMembershipInternal` (3 s deadline) decides: no membership — 403
  `PERMISSION_DENIED` «Project membership is required» with no `details.reason`; project-service
  unreachable — 503 `UNAVAILABLE` «Project membership service is unavailable». With sign-up off,
  as on the stand, there is no check. The yml states only `200` and `default`.
- **What the UI does:** nothing reaches it today — the one caller is the add form in the members
  dialog, which only a project admin sees, and a project admin is a member. A refusal would print
  the server's words and the request id.
- **Also hidden:** the directory and the profiles-by-id read leave out `INVITED` accounts made by
  sign-up (`UserRepository.searchDirectory`, `findUsersWithAvatars` — `NOT (status='INVITED' AND
  created_via='SIGNUP')`). The yml says neither; part of TAS-444 (A1).
- **Mock:** answers the same 403 while the methods knob has sign-up on (the default); the 503 is
  not modelled. Its search still lists an unconfirmed sign-up account (Sam Ortiz) the server hides —
  BACKLOG «Left by TAS-426».
- **Compensation: none.**
- **Removal:** [TAS-444](https://jira.ozero.dev/browse/TAS-444) (A4: `details.reason`
  `PROJECT_MEMBERSHIP_REQUIRED`, and the rule in the yml).

### TAS-458: shared display-name FORMAT-only acceptance aligned with backend TAS-443

- **Endpoints:** `PATCH /api/v1/users/me`, `PATCH /api/v1/admin/users/{userId}`,
  `POST /api/v1/auth/invitations/accept`, `POST /api/v1/auth/signup`,
  `POST /api/v1/auth/oauth/signup`.
- **Intended/source truth:** contract and common-lib `DisplayNames.normalize` at backend
  `d886b031` require 1–128 code points after server-space trimming and at least one code point
  outside server-space and Unicode FORMAT (`Cf`). Raw controls, U+2028/U+2029 and unpaired
  surrogates remain invalid. Accepted FORMAT characters are preserved, not stripped.
- **Frontend omission removed by [TAS-458](https://jira.ozero.dev/browse/TAS-458):** the shared
  validator and mock normalizer previously accepted FORMAT-only names. They now use the same
  predicate and canonical server refusal sentence; existing forms show their existing missing-name
  hint. No new request or field synthesis. Tests cover unchanged state and reusable invitation/
  OAuth tokens after invalid names. This is source parity, not a live mutation measurement.
- **Compensation: none.** No name write was performed against the stand for this task.
- **Separate pre-existing gap:** admin invitation creation (`POST /auth/invitations`, not
  acceptance) has an older separate mock validator. It is outside the shared five-form helper;
  recorded in BACKLOG.md for separate frontend alignment. This entry does not claim parity there.

### TAS-506 — owner deletion, operation reads and the D244 administrative exception

- **Source.** Gateway snapshot from backend develop `a5afe23b`, checked against that commit on 2026-12-21.
  The blueprint blob is unchanged since `38459ba2`. The snapshot also carries intervening changes to
  OAuth, invitations, exports, sessions and deletion markers. This story covers company deletion only.
  No deletion command was sent to the stand.
- **Owner path.** `createTenantDeletionChallenge` and `deleteTenant` belong to a company web session.
  The first takes a channel. There is no separate company-deletion channel discovery endpoint.
  `auth-service/.../TenantConfirmationRpc.java` checks current delivery readiness and channel binding.
  Account deletion prerequisites cannot establish either for a company. The returned challenge must have
  purpose `DELETE_TENANT`. The second request binds the exact company name, confirmation, code and
  challenge ID to the company version. Each POST has its own UUID idempotency key.
- **D244 gap.** The story mentions a `GLOBAL_ADMIN` exception. At this revision
  [TenantDeletions.java](https://github.com/VladislavYurin/taska-backend/blob/a5afe23b/tenant-service/src/main/java/ru/taska/tenant/TenantDeletions.java#L37-L109)
  requires a non-administrative `WEB_TENANT` session, the current owner and active admin membership.
  The service rejects a platform block, payment dispute or pending first payment. Its ordinary owner
  path permits a voluntary pause and financial read-only when the server allows `tenant.delete`.
  No separate administrative deletion path is exposed. An exception requires server support and a
  defined entry point. The UI cannot grant it or claim acceptance of that part.
- **After acceptance.** The operation endpoint's OpenAPI note names provisioning and project deletion.
  [TenantProvisioning.get](https://github.com/VladislavYurin/taska-backend/blob/a5afe23b/tenant-service/src/main/java/ru/taska/tenant/TenantProvisioning.java#L113-L166)
  also looks up a deletion by tenant, operation and original actor with a global web session. The response
  type is `DELETE_TENANT`. A 202 is acceptance. Poll the returned ID after the company closes. Without an
  ID the API offers no lookup by idempotency key. A lost response, 403 or 404 cannot prove completion.
- **Recovery without an operation ID.** A fresh owner read of the same ACTIVE company permits
  an explicit restart with a new challenge. No command is replayed on reload. At `a5afe23b`,
  [TenantDeletions.java](https://github.com/VladislavYurin/taska-backend/blob/a5afe23b/tenant-service/src/main/java/ru/taska/tenant/TenantDeletions.java#L222-L232)
  conditions acceptance on the owner, expected version and ACTIVE lifecycle in one update.
  A competing request cannot start a second deletion. A failed read gives no such recovery path.
- **Acceptance limits for TAS-506.** Check a second, already open tab during `DELETING` on an
  isolated backend fixture before rollout. The normal project path and the member directory must close.
  A mock run cannot establish when pre-existing credentials stop working for personal tokens or payment
  operations. The source has distinct checks for `pat.create` (`GLOBAL_SELF` in
  `grpc-common-lib/src/main/resources/capability/actions.json`) and `HostedCheckouts` in billing.
  Also check an owner after another member's changes. At this revision `TenantCapabilities` looks up
  the owner's membership version and supplies the company's membership version to the evaluator.
  If they differ, a capability refusal remains a refusal. Neither case was exercised on the stand.
- **Compensation: none.** Do not recreate the operation on reload or use a different company's session.

### TAS-592: the gateway at develop `38459ba2` — sign-out through the gateway, the TAS-565/566/567/573 answers, and the paid operations deliberately not built

- **Pinned:** `docs/contract/openapi.yml` and the blueprint at `38459ba2` (develop, 2026-12-14, PR #441), from `13e240d2`.
  The gateway grew from 153 to 205 operations; none removed, 59 existing ones changed (TENANT_REQUIRED notes on the
  issue and project writes, the admin MFA answers, invitation refusal reasons, the project-deletion shape). The reading
  is the orchestrator's operation-level diff plus the backend code at that commit; **nothing below was measured on the
  stand by this story**. The stand has run native companies at `38459ba2` since 2026-12-14 13:28 UTC and Pages is built
  with `VITE_TASKA_TENANTS=true` since 13:31 UTC, so what is built here goes live with its Pages deploy.
- **Built (MVP FREE, DESIGN §4.59):** `revokeWebSession` on sign-out (R1–R3); `TENANT_REQUIRED` (R4) and classic
  `SESSION_REQUIRED` (R5) as sentences; the TAS-566 answers on the admin code step (R6); the TAS-567 / TAS-599 invitation
  answers (R7); FREE company creation's refusals (R8); the TAS-565 project-deletion answers (R9); the photo upload's
  availability and limits (R10); `export.create` (R11); Taska Admin's `X-Admin-Scope` and block/unblock through
  `changeGlobalAccount` in its web-session build (R12); the six company routes TAS-573 published, the export routes and
  the activity read checked against the gateway's definitions.
- **On the gateway, outside the TAS-592 pass:** `createTenantDeletionChallenge`, `deleteTenant`
  (owner flow covered separately in TAS-506 above); `listAdministrativeTenants` and the administrative company session `AccessSessionDto.administrative`
  (TAS-521); `getGlobalAccount` / `changeGlobalAccount` beyond block and unblock, `adminDeleteAccount` (TAS-530);
  `listAdminIntegrationGrants`, `createAdminIntegrationGrant`, `replaceAdminIntegrationGrant`,
  `revokeAdminIntegrationGrant` (TAS-511); `createAdminAvatarUploadUrl`, `confirmAdminAvatarUpload` (no story yet);
  the deleted-author wording of `CommentResponseDto` / `IssueWorklogResponseDto` (TAS-529, with TAS-496).
- **Paid, deliberately not built** (out of MVP FREE; the existing billing screens TAS-513…516 stay on the mock against
  the blueprint, their shapes not re-checked against the gateway in this pass) — twenty-nine operations:
  owner billing — `createInvoice`, `listInvoices`, `getInvoice`, `downloadInvoiceDocument`, `createCheckout`,
  `getCheckout`, `changeSubscriptionPlan`, `cancelSubscriptionRenewal`, `resumeSubscriptionRenewal`, `setAutopayConsent`,
  `listSubscriptionPeriods`, `requestFullSubscriptionRefund`, `listRefunds`, `getRefund`, `listDisputes`,
  `getBillingProfile`, `putBillingProfile` (TAS-574, TAS-575, TAS-576, TAS-356, TAS-518);
  platform finance — `decideRefund`, `submitRefund`, `confirmRefund`, `recordDisputeOutcome`, `recordWireReceipt`,
  `confirmWireReceipt`, `listWireReceipts`, `appendWireEvidenceRefinement`, `recordUnmatchedWireReceipt`,
  `listUnmatchedWireReceipts`, `assignUnmatchedWireReceipt`, `returnUnallocatedReceipt` (frontend TAS-517).
- **Sign-out (R1–R3):** `DELETE /auth/web-sessions/current` needs the account session's WEB_GLOBAL bearer — a company
  session's bearer is refused `SESSION_REQUIRED` (`TenantManagementClient.java` `global()`, `:239-245`, used by
  `revokeWebSession` `:367-382`); the cascade to company sessions and refresh tokens is in the code (`WebSessionStore.revokeWeb`, `:799`), not measured.
  Replaces the local-only sign-out of «TAS-510» B5 and the blueprint's missing route (ask A4). Compensation: none.
- **`TENANT_REQUIRED` on classic writes (TAS-584, TAS-585):** at `38459ba2` every issue and project write without a
  verified company context is refused 400 with `details.code` `TENANT_REQUIRED` before any effect
  (`issue-service` `IssueWriteContext.java:22-36`, `project-service` `ProjectOutboxScope.java:15-24`; neither file
  exists at `13e240d2`). **A classic stand running this commit refuses every issue and project write** — the stand did, between 08:37 and
  13:17 UTC on 2026-12-14 (read in code, not measured).
  Both builds say §4.59 R4 and roll the optimistic edit back. Compensation: none. **The classic mock keeps accepting
  writes** (deliberately: it is the classic build's click-through, and the companies mock has the verified context the
  refusal needs) — a documented mock simplification, not a claim about the server.
- **Classic sign-in on a native server:** `POST /auth/login` and `POST /auth/refresh` → 403 `SESSION_REQUIRED` in
  trusted mode (yml). The login form says §4.59 R5; a refused refresh lands on the expired-session screen as before
  (the reason is not carried there: the classic refresh path is TAS-590/591's).
- **Taska Admin, web-session build (R12):** `X-Admin-Scope: PLATFORM` on exactly the six platform calls (catalog,
  table, row, audit entries, outbox summary, outbox retry for auth/issue/project) — on any other route the header itself
  is refused 403 `ADMIN_SCOPE_DENIED` before routing (`GatewayContextFactory.java:393-424`, `isAdminRead`); measured by
  the TAS-537 rehearsal on a local native stack (rid `e72c3131-2249-400e-b6a7-3cea7b8e2b6e` 403 without,
  `335331e0-a2f1-4915-98ee-af3a6ebcaa9b` 200 with). The gateway's default CORS allow-list carries the header
  (`application.yml:78`); the stand accepts them too: an unauthenticated preflight from the Pages origin
  answered 200 for `x-admin-scope`, `if-match`, `idempotency-key` and `DELETE` (2026-12-15). Block/Unblock go through `getGlobalAccount` +
  `changeGlobalAccount` (the classic `/admin/users/{id}/block|unblock` are "only for the previous mode" in the yml).
  Classic Taska Admin unchanged.
- **Contract says more than the code** (Compensation: none; the UI reads the code's answer where the route leaves no
  doubt, and says so in DESIGN):
  - `avatarUpload` on `/users/me` is sent only when the profile carries it (`UserServiceImpl.java:47`); the UI falls back
    to the contract's 2 000 000-byte limit when it is absent.
  - `POST /tenants` checks `CONFIRMATION_REQUIRED` before the FREE ledger (`FreeIdentityRpc.java:73-98`): an unconfirmed
    account that already used its free company hears «confirm your email» first.
- **Contract says less than the code — invitations** (read by frontend-builder in round 2; Compensation: none, each
  goes to the default sentence or is read as the code sends it):
  - `PASSWORD_REQUIRED` is sent on the new account's password (`auth-service` `PasswordValidator.java:41,62`) but is not
    among the yml's `PASSWORD_*` reasons; the UI says the password rule sentence (§4.57 R9) for it as for the others.
  - The preview's `acceptanceBlockedReasons` can carry `PENDING_FIRST_PAYMENT` (`TenantInvitationAcceptanceService.java:71-72`,
    evaluated under `INVITE_ACCEPT`), which `InvitationPreview`'s enum does not list — the default «can't join right now».
  - `revokeTenantInvitation`'s 409 `TENANT_INACTIVE` happens only for an administrative session
    (`TenantInvitations.java:348,361`); the yml says any caller.
- **Export refusals without a reason** (`TAS-609`; Compensation: none — the UI says what the element says, §4.59 R11):
  a paused or blocked company answers `SCOPE_DENIED` in `export.create` with empty `restrictions`
  (`TenantCapabilities.java:384-405`), so the page says «You can’t start an export in {company}.» and not why; the start's
  403 `CAPABILITY_DISABLED` carries no `disabledFlags` (`TenantExports.java:225`), unlike the element, where the yml
  promises `EXPORT` and the code sends it.
- **Taska Admin on a web session sees only auth-service.** Without a company the platform reads cover `auth` alone
  (`AdminReadScope.java:23-29`), the outbox summary lists only its events, and a retry for `project` or `issue` is 403
  `ADMIN_SCOPE_DENIED` (`AdminAuditAccess.retry`, `OutboxRetryServiceImpl.java:85-92`). The other services need the
  administrative company session (TAS-521). The header goes on all three retry routes as the yml says; the mock refuses
  the two the server refuses, but its Data and Events still list every service, more than the live server shows.
- **Unblock restores the pre-block status** in both modes (`AdminUserManagementServiceImpl.statusAfterUnblock`,
  `blockedFromStatus`; an unactivated account goes back to INVITED). Taska Admin's note said «makes it active» — a false
  claim about the server, fixed in this story with both mocks (§4.59 R12).
- **Mock:** `taska.mockServer.v21`.
- **Removal:** the built part with TAS-537's two-company probe on the native stand (sign-out: the account bearer
  401 after the 204, a sibling tab's company session 401); the excluded lists when their stories start; the classic
  `TENANT_REQUIRED` line with the flag-off build.

### TAS-510: the administrator's emailed code — what the contract (develop `13e240d2`) leaves the UI unable to say

> **At develop `38459ba2` (TAS-592):** TAS-566 (PR #376) answered B1–B7: `details.reason` and `attemptsRemaining` on the 401, `resendsRemaining` in every challenge, `retryAfterSeconds` / `RESEND_LIMIT` on `MFA_RETRY_LATER`, 409 `MFA_ALREADY_VERIFIED` for a replayed success, `ACCOUNT_LOCKED` as the lock's code, the exchange's MFA refusals in the yml, and `DELETE /auth/web-sessions/current` (B5). The UI reads them (DESIGN §4.59 R1–R3, R6); the «what the server does not say» bullets below are history except the TAS-481 one. TAS-481 merged (PR #373, `263795ac`): administrators connect and recover a verified address — whether the stand's administrators have one is for TAS-537's probe.

- **Endpoints:** `POST /api/v1/auth/web-sessions` (`startWebSession`), `POST /api/v1/auth/mfa/challenges/{challengeId}/verify`
  (`verifyAdminMfa`), `POST /api/v1/auth/mfa/challenges/{challengeId}/resend` (`resendAdminMfa`),
  `POST /api/v1/auth/web-sessions/refresh`; `POST /api/v1/auth/oauth/exchange` (`MFA_REQUIRED`). Backend TAS-328, PR #362
  (`b2f5317b`), deployed with `13e240d2`. Read in code by api-contract-guard on 2026-12-10
  (`docs/ai/reviews/TAS-510/api-contract-guard-prebuild.md`); the stand is classic, so nothing here was measured in trusted
  mode — a probe of verify with a random id answered 503 «Tenant RPC trust unavailable» (rid
  `a4185dce-b88c-4311-ab76-b8aa2cb19119`).
- **Built where:** the companies build's sign-in (`VITE_TASKA_TENANTS` off: nothing changes) and Taska Admin when its build has
  the companies flag on (DESIGN §5.8 R8); the code step is DESIGN §4.58. Mock-backed until TAS-561 and TAS-481.
- **What the server does not say, and what the UI says instead — Compensation: none for each:**
  - *One 401 for every failed code.* Wrong, expired, used, out of attempts, stale and unknown challenge are all 401
    `INVALID_MFA_CHALLENGE`, with no attempts left. The UI says one sentence naming every cause («…may have expired, run out
    of attempts or already been used — start over.»; a stale challenge reads as expired) and always offers Start over;
    it never reads the local clock against `expiresAt` to call a 401 "expired". Removal: TAS-566 B1.
  - *No resends count.* `MfaChallenge` has no `resendsRemaining`; the client does not count, so the "no more codes" state
    never shows. Removal: TAS-566 B2.
  - *`MFA_RETRY_LATER` with no wait and no reason.* 429 carries only `code`; "wait 60 s", "three resends used" and, on start,
    "attempts used up until expiry" are one answer. On start the UI says "Wait a few minutes" with no number; on resend it
    falls back to the house 60 s (§4.31). Removal: TAS-566 B3.
  - *Verify replayed after a lost success is 401.* No receipt is written, so the issued session is unreachable; the UI says it
    couldn't confirm the sign-in and asks to start over. Removal: TAS-566 B4.
  - *No route ends a web session.* Sign-out in Taska Admin's web mode and in the companies build is local only (extends A4);
    the session lives until it expires. Removal: TAS-566 B5.
  - *The lock in Problem mode is `SCOPE_DENIED`.* The UI reads `details.lockedUntil` on a 403 whatever the code — reading a
    field the server sends, not a guess. Removal of the rule: TAS-566 B6.
  - *Every GLOBAL_ADMIN is unverified on a native stand.* Nothing at `13e240d2` sets `users.email_verified_at`, so start answers
    403 `MFA_DESTINATION_UNVERIFIED` to every administrator; the UI shows the static "can't get a sign-in code" state (D245)
    with the request id, no form, contact or bypass. Removal: [TAS-481](https://jira.ozero.dev/browse/TAS-481) (comment 16308;
    TAS-561 comment 16309).
  - *Provider sign-in's `MFA_REQUIRED`.* Unreachable here: the companies build withholds `exchangeOAuthCode` (A8). When A8
    lands, `/auth/callback` sends it to the same step (BACKLOG «Left by TAS-510»).
- **Mock:** the companies mock models `AdminMfaStore`: 600 s that a resend never extends, 5 attempts, 3 resends 60 s apart,
  the same start key returning the same challenge. Codes go to the stand-in inbox `taska.mockMailbox.v1` as `ADMIN_LOGIN_CODE`;
  challenges live additively in `taska.mockAccounts.v1`, and `taska.mockServer` gets no bump of its own (v18 since TAS-564, v20 since TAS-531 joined it with v19).
  A GLOBAL_ADMIN session opened
  without the code is refused as the gateway refuses it: 403 `MFA_REQUIRED`, legacy envelope on the `authorize()` routes and
  `PUT /account/password`, Problem elsewhere, and renewal 401 `TOKEN_REVOKED`. The hooks in `taska.mockTenantHooks` are
  `mfaDestinationUnverified` (the unconfirmed-address block) and `adminSessionsUncoded` (the drop). Cosmetic only: the mock
  masks the address as `m•••@example.com` where the server sends `m**k@…`; the UI prints whatever it is sent.
- **Classic:** on today's classic stand a GLOBAL_ADMIN's Taska Admin session has one factor. That is the backend's classic
  contract (classic issues no challenge), recorded here, not a UI compensation; it ends with TAS-561 + TAS-537.
- **Removal of the entry:** TAS-566 answered and the stand native (TAS-561, TAS-481, TAS-537), then a stand probe of the
  console's reads and one `/admin/users` write under a web session.

### TAS-564: company invitations and the native sign-in are on the gateway (develop `13e240d2`), companies build only — what the UI shows as the server says it

> **At develop `38459ba2` (TAS-592):** TAS-567 (PR #377, `6a7adad`) answered C-1…C-14, C-6 being TAS-566's B6: English messages and every invitation operation's reasons in `x-error-reasons` (C-1); `acceptanceBlockedReasons` on the preview and `reasons` on the accept 403, `TENANT_DELETING` among them (C-2); `PASSWORD_*` reasons on the new account's password (C-3); a `state` filter on the list (C-4); the invitation email in English with the company's name (C-5 — the other notification emails are still Russian, not the UI's); a create replay returns the live row (C-7); 409 `INVALID_STATE` `MEMBERSHIP_SUSPENDED` without spending the invitation (C-8); one error-code list, 44 codes in both (C-9); an unresolved author is left out instead of named in Russian (C-10; the client already maps a missing author to `null`); `resendAvailableAt` (C-11); `details.projectIds` (C-12); `email` `FORMAT` and `INVITATION_PROJECT_DUPLICATE` (C-13); required fields in declaration order (C-14). The UI reads them (DESIGN §4.59 R7); the guesses below — `INVITATION_INPUT` as the email, the 50-page walk, a nameless 400 as the password — are history.

- **Pinned:** `docs/contract/openapi.yml` and the blueprint at `13e240d2` (2026-12-10, TAS-564). The reading is
  api-contract-guard's pre-build pass of 2026-12-10 in the backend code at that commit (invitations TAS-335/336/339,
  PRs #367–#369; native sign-in and admin MFA TAS-328, PR #362; TAS-563 answers, PR #372); nothing below was measured on
  a trusted stand — the stand is classic (`X-Request-Id: not-a-uuid` → 401).
- **Stand, no token, 2026-12-10:** the four `/tenants/not-a-uuid/invitations…` routes and
  `/auth/mfa/challenges/not-a-uuid/{verify,resend}` → 400 `INVALID_ARGUMENT`; `POST /tenant-invitations/preview`,
  `…/accept` and `POST /auth/web-sessions` with `{}` → 400 `VALIDATION_FAILED` on `Idempotency-Key` (all nine deployed);
  `/api/v1/no-such-route-at-all` → 404 «No static resource».
- **Endpoints** (all in `openapi.yml` now): `GET|POST /api/v1/tenants/{tenantId}/invitations`,
  `POST …/invitations/{invitationId}/resend`, `DELETE …/invitations/{invitationId}` (`If-Match` required: 428 / 412),
  `POST /api/v1/tenant-invitations/preview`, `POST /api/v1/tenant-invitations/accept`, `POST /api/v1/auth/web-sessions`;
  `verifyAdminMfa` and `resendAdminMfa` belong to TAS-510.
- **Classic or flag:** the invitation routes and `startWebSession` are reached only with `VITE_TASKA_TENANTS`
  (`RestTaskaApi` builds the web transport only with `tenancy` — and, since TAS-510, for Taska Admin's own session profile
  in its flag-on build); the classic build signs in with `POST /auth/login` as
  before. The one change in the classic build is reading `latestWorkDate` on the existing work-log list.
- **Sign-in:** `startWebSession` sends exactly `{email, password}` with `Idempotency-Key` and parses the flat
  `LoginResult` (session, or `MfaChallengeDto`) correctly — no change in this pass. Since TAS-510 a GLOBAL_ADMIN's
  challenge leads to the code step (DESIGN §4.58) instead of the `ADMIN_MFA_REQUIRED` dead end, and the lock on
  `/auth/web-sessions` (403 `SCOPE_DENIED` with `lockedUntil`, TAS-566 B6) and the four MFA codes are read — see «TAS-510».
- **What the UI says where the server leaves it to the client** (Compensation: none — each is the server's answer
  shown as is, or our own sentence for a code it sends):
  - **Invitation refusals** are told by `reasons` (`MEMBER_ALREADY_EXISTS`, `INVITATION_ALREADY_PENDING`,
    `TENANT_INACTIVE`, `INVITATION_ACCEPTED`, `INVITATION_REVOKED`, `INVITATION_INPUT`,
    `INVITATION_PROJECT_UNAVAILABLE`, `TENANT_RESTRICTED`), service values the yml does not publish, with Russian
    `message`s. The UI has a sentence per known reason (DESIGN §4.57 R2–R4) and prints server words only in default
    branches. Ask: TAS-567 C-1.
  - **Restrictions** on accept arrive as 403 `READ_ONLY` with no reasons, and the preview's `acceptanceOpen` is a bare
    boolean: the UI says «can’t take new members right now» without a cause (§4.57 R6). Ask: C-2.
  - **The join password policy** (12–128 characters, an uppercase letter, a digit, a symbol, ≤ 72 UTF-8 bytes; auth-service
    `application.yml:119-124`) is enforced after the gateway, and its refusal is a 400 with no field. The UI restates it
    in the hint and words a fieldless 400 on the new-account path as the password rule (§4.57 R9) — a restated server
    policy, like password recovery's. Ask: C-3.
  - **Open invitations** need the whole history: the list has no state filter, so the admin's Members reads every page
    (up to 50 × 100) and keeps PENDING and EXPIRED. Ask: C-4 (TAS-210 direction).
  - **The resend wait** is not on the wire (the server's `last_resend_at` is not published): the UI waits for the 429 and
    then holds Resend for its `Retry-After` (§4.57 R3). Ask: C-11.
  - **`INVITATION_PROJECT_UNAVAILABLE`** names no project, so no row is marked (§4.57 R2). Ask: C-12.
  - **`INVITATION_INPUT` is placed under Email by inference.** Through the gateway it means an invalid address or a
    duplicate project (`TenantInvitations.java:328, 341`); the gateway's strict body refuses everything else first, with a
    field (`TenantManagementController.java:162-191`). The dialog cannot send a duplicate, so the client marks Email. Ask:
    C-13 (a field on the address case).
  - **Restrictions on the invitation routes differ by operation**, and the yml does not say so: create and resend refuse
    any restriction with 403 `READ_ONLY` [`TENANT_RESTRICTED`] (`:166, :321`); revoke refuses none, and no lifecycle
    either (`:135, :199`) — a paused company's admin can still free a seat. The UI follows the server: Revoke is offered
    under a restriction. Ask: C-2 (documentation).
  - **Accept by a SUSPENDED member** answers 200 with the suspended membership and consumes the invitation: the UI shows
    the non-ACTIVE panel, never «You joined» (§4.57 R11). Ask: C-8.
  - **A create replay** answers PENDING, version 1, no `lastSentAt` whatever the row is now; the UI re-reads the list
    anyway. Ask: C-7.
  - **The invitation email** is Russian and names the company by UUID — nothing in the UI. Ask: C-5.
  - **A deleted author** in company storage arrives named «Удалённый пользователь» for any author missing from the
    profile read; the UI prints it as a name. Ask: C-10.
  - **`ErrorCodeDto`** has 40 codes, `CapabilityDenialCode` and the blueprint 36 (the four MFA codes). Ask: C-9.
- **Work log, both builds:** `latestWorkDate` = the server's today (its default JVM zone) + `maxFutureDays`
  (`WorklogDatePolicy.java:13-15`). The UI's cap is the earlier of local today and `latestWorkDate` (§4.57 R14) — the
  product's no-future-day rule, which the server's grace does not change; not a compensation. The server's zone is not
  in the contract and was not probed.
- **Mock:** `taska.mockServer.v18` (v20 since TAS-531 joined it with v19), parity with the reading above (B8, and api-contract-guard's P1–P4 fixed in round 2):
  list order `issuedAt` DESC; create's gateway body violations before the service's fieldless [`INVITATION_INPUT`];
  resend's lifecycle and restriction gates and revoke's absence of them, revoke's `If-Match` checked at the gateway
  before tenant-service, [`INVITATION_NOT_FOUND`] on resend and revoke's 404; accept's order (a bearer that is not valid 401 before the
  key; with no credential and no new identity, 401 first — the gateway, before tenant-service; then the company's closure before the identity, a DELETED
  company 404 before the invitation's state, a DELETING one closed; on a new identity the password policy before
  account-exists); ACCEPTED plus a new identity answered 200 only when this invitation was accepted through its own
  registration (`acceptance_registration_id`; on the server that registration can also resume an existing account); the 60 s resend cooldown from the later of the last send and
  `issuedAt`; ASCII `***` masks; ready-only deletion channels; Disconnect from any session. Deliberate simplifications:
  - no password verification on a replayed new-identity accept (the mock keeps no passwords);
  - auth-service's `resumePendingAccount` (an INVITED, invitation-created, unactivated account resumed with its own
    password) is not modelled — the UI never sends the new-identity form for an address that needs an account;
  - create authorizes before it reads the body, where the server validates first (a non-admin has no Invite); and revoke
    authorizes before `If-Match` (a non-admin's revoke with no `If-Match` is 403 here, 428 there);
  - `lastSentAt` is set right after the 201 or resend 200; on the server «right after» can mean «never» (a failed
    delivery);
  - expiry happens at the clock instant, version bumped; the server's worker bumps it when it runs. So a version read
    while PENDING and sent after expiry is 204 on the server until the worker runs and 412 here; a version from a list
    read in between is 412 on the server once the worker has run and 204 here (R4's EXPIRED 204 is unit-tested only);
  - not modelled, unreachable from the typed client: `If-Match: "0"` on revoke (the service's 400 [`INVITATION_INPUT`];
    the mock answers 412), registration fields beside a valid bearer on accept (the gateway's 400 `VALIDATION_FAILED` on
    `body`, FORMAT: with a bearer only `token` is allowed, and the object-size check refuses before any field is named;
    the mock takes the new-identity path), and the token's shape (the server's `InvitationTokenAddress.parse` 400 before the 401;
    the mock checks only 32–512 characters);
  - a PROVISIONING company answers 409 with no reasons on all four admin invitation routes; the server's admin check
    reads no lifecycle (list 200 empty, create 409 [`TENANT_INACTIVE`], resend and revoke 404) — unreachable, such a
    company renders its setup screen.
- **Closed by this pass:** «TAS-502» the client order by `expiresAt` (A22, its `issuedAt` half) and the INVALID_STATE words
  read from loaded lists (A29, for invitations); «TAS-503» TAS-336's asks A128–A132, A134, A135 and A133 in part (those
  numbers are TAS-336's series, not this file's B2B-ASKS rows of the same numbers); «TAS-509» NEW-1; «TAS-559» NEW-2;
  the S10 note of «TAS-556» / «TAS-562» (NEW-4); NEW-3 (messages on the issue subresource routes are English); NEW-5 in
  part (→ C-9).
- **Still open:** TAS-336's A127 — the join link is `notification.native-delivery.invitation-join-url` with a raw path of
  exactly `/join` (`NativeDeliveryWorker.java:388-399`), its value on the stand unknown, so a UI under a base path cannot
  be the target; A136 (terms). BA2 (the six controller-only company routes, «TAS-556») is unchanged at `13e240d2`.
- **Removal:** each bullet with its [TAS-567](https://jira.ozero.dev/browse/TAS-567) item; the restated password policy
  with C-3; the full-history walk with C-4.

### TAS-531: permanent project deletion is on the gateway (develop `13e240d2`), companies build only — completion needs an operator setting, the yml says less than the code

> **At develop `38459ba2` (TAS-592):** TAS-565 answered A190–A194: the recovery finds companies with pending deletions itself (`ProjectDeletionDirectory`), so a deletion progresses without the operator list (A190 — the stand can complete one); `PROJECT_DELETING` and `ISSUE_TYPE_OPERATION_PENDING` are in `ErrorCodeDto`, a lost operation is 404 `RESOURCE_NOT_FOUND` (A191); `GET /projects` carries in-flight `deletions[]` with `operationId` and `state` `RUNNING` / `MANUAL_REVIEW` (A192); `includeArchived` lists archived projects (A193 — no screen of the companies build lists them, so the UI does not send it); `If-Match` required and the three states in the yml (A194 — the order of refusals for a new key on a project being deleted is still not stated). The UI reads them (DESIGN §4.59 R9); the completion bullet below is history.

- **Endpoints:** `POST /api/v1/tenants/{tenantId}/projects/{projectId}/deletion` (`deleteProjectIrreversibly`) and
  `GET /api/v1/tenants/{tenantId}/operations/{operationId}` (`getTenantOperation`) in `openapi.yml` at `55021b13`,
  unchanged at `13e240d2`. Backend TAS-459 (PR #345, `63ba491`). `version` on the project (A113) is read from the
  `GET /projects` row and the context's `project`. The reading is api-contract-guard's pre-build pass of 2026-12-10 in
  the backend code at `13e240d2` (`docs/ai/reviews/TAS-531-*`, git-ignored); nothing below ran on a trusted stand.
- **Stand, 2026-12-10 12:02 UTC, no token — deployed, classic envelope:** `POST …/tenants/not-a-uuid/projects/not-a-uuid/deletion`
  → 400 `INVALID_ARGUMENT` `4c0b7a6f-ecb1-431c-989e-6de62cf9b8a7` (the body's `requestId` is null, the header carries
  it); valid UUIDs, headers and body → 401 `21ade4a7-8b52-4e35-b2b5-b5773013c576`; the operation read → 400
  `317dc13b-89c6-4f2d-9094-c03da715c1da` / 401 `abaec9c6-3c8c-48aa-89c1-ed9283b7347f`; a made-up path → 404 «No static
  resource» `cf56b6c1-8301-45d4-97ae-00e11a25744d`. With a token on the classic stand the route would answer 503
  `UNAVAILABLE` (no verified tenant context, `ProjectDeletionClient.java:35`) — moot after TAS-561.
- **Found in develop's code, recorded, not compensated** (asks in [TAS-565](https://jira.ozero.dev/browse/TAS-565)):
  - A deletion only progresses for companies listed in the operator setting `taska.projects.deletion-tenants`, empty
    by default (`ProjectDeletionRecovery.java:37,65-67`); for every other company it stays `RUNNING` forever, the
    project hidden and its slot held (**A190**, blocks turning the flag on for the stand). The UI polls for a bounded
    window, then offers «Check again», and promises no timing.
  - Only `RUNNING` (with a `failureCode` while a dependency is retried), `SUCCEEDED` and `MANUAL_REVIEW` are sent —
    never `PENDING` or `FAILED`, though the contract lists both; the UI keeps a branch for each (A194).
  - 409 `PROJECT_DELETING` (another key while one runs), 409 `ISSUE_TYPE_OPERATION_PENDING` and 404
    `OPERATION_NOT_FOUND` (the operation read) are outside `ErrorCodeDto`; the client adds none of them to its list,
    branches on the status and shows the server's words (**A191**).
  - `If-Match` is `required: false` in the yml but its absence is 428 (A194); the client always sends the project's
    `version` and offers no deletion when the read carried none.
  - From the 202 the project is left out of `GET /projects` and every read of it answers 404, while the PROJECT and
    STORAGE usage stay held until `SUCCEEDED` (A194). The UI lets the server's list drop the row (it re-reads list and
    stats after the 202, never removes the row itself) and re-reads the company's quotas at `SUCCEEDED`; it never
    decrements a quota locally.
  - No read rediscovers an in-flight deletion after a reload or for another admin (**A192**): the UI keeps the
    operation in the deleting tab's memory only; Plan can show a used project slot with no project to explain it.
  - Archived projects are deletable but not listable on the gateway (**A193**): the only door to them is the archived
    board, reached by its address.
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. One POST per confirmed intent (the same `Idempotency-Key`,
  `If-Match` and body only after an answer whose outcome is unknown); the operation polled by the initiator only.
- **Mock answers where the contract is silent** (`MockTenantServer.ts`, `taska.mockServer.v20` — TAS-564's v18 and TAS-531's v19 joined): it follows develop —
  hidden from the 202, the three states, 409 `PROJECT_DELETING`, 404 `OPERATION_NOT_FOUND`, the recovery profile
  (only `PROJECT_ADMIN` refused under `PAYMENT_EXPIRED` / `OVER_QUOTA`, everyone under the platform, dispute,
  first-payment and owner-pause restrictions); hooks for a stalled, a retrying and a manual-review deletion.

### TAS-559: email change and account deletion are on the gateway (develop `270ac16d`), companies build only — what the contract leaves the UI to say

- **Pinned:** `docs/contract/openapi.yml` and the blueprint at `270ac16d` (2026-12-08, TAS-559). The reading is
  api-contract-guard's pre-build pass of 2026-12-08 in the backend code at that commit (TAS-479, PR #365; TAS-461,
  PR #366); nothing below was measured on a trusted stand — the stand is classic.
- **Stand, no token, 2026-12-08:** `GET /account/deletion-prerequisites`, `POST /account/email-changes`,
  `POST /account/email-changes/not-a-uuid/resend`, `POST /account/deletion-challenges`, `POST /account/deletion` → 401
  (mapped and deployed); `/account/no-such-route` → 404 «No static resource». Every legacy error body now carries
  `"violations": []`.
- **Endpoints** (all six in `openapi.yml`): `POST /api/v1/account/email-changes` (201 `EmailChangeChallenge`),
  `POST …/email-changes/confirm` (204), `POST …/email-changes/{challengeId}/resend` (201, no body, no Content-Type,
  `Idempotency-Key`) — TAS-479; `GET /api/v1/account/deletion-prerequisites`, `POST /api/v1/account/deletion-challenges`
  (`{channel}` EMAIL or TELEGRAM), `POST /api/v1/account/deletion` (202 Operation) — TAS-461.
- **Classic or flag:** all six need the trusted RPC context — the email change resolves the account through
  `TenantManagementClient.ownAccount` (503 without a verified context), the deletion reads through `ManagedDomainReads`
  (503 with `taska.rpc.context.enabled` off), and both accept only a WEB_GLOBAL or WEB_TENANT actor (a PAT is 403).
  **UI:** behind `VITE_TASKA_TENANTS`, as before; the classic build sends none of them, and the new resend refuses
  without a request in both implementations.
- **At develop `55021b13` (TAS-562, 2026-12-09):** TAS-560 is Done (backend PR #371). It answered B1, B3, B4, B6, B7 and B8, which
  leave this list; B2, B5 and B9 are answered in part and rewritten below. The reading is api-contract-guard's
  pre-build pass of 2026-12-09 in the backend code at that commit; the UI's answers are DESIGN §4.56. Nothing below
  was measured: the stand is classic.
- **What the UI says where the contract leaves it to the client:**
  - **Resend (B1, answered):** an early resend is 429 `RATE_LIMITED` with the remaining wait rounded up in
    `Retry-After` and `details.retryAfterSeconds`; after three resends it is 429 with `details.reason RESEND_LIMIT` and
    no `Retry-After` (`EmailChangeStore.java:615-627`); every 201 carries `resendsRemaining` (0–3). The UI draws
    waiting, waiting after an early 429, ready, exhausted and empty (§4.56 S1); a 201 with `resendsRemaining: 0` is
    exhausted at once, its wait not counted; a 429 with `RESEND_LIMIT` never falls back to 60 s — only an early 429
    that names no wait does (`accountText.ts` `DEFAULT_WAIT_S`). The count itself is not shown.
  - **B2 — violation reasons, the UI's own words:** a violation now carries `REQUIRED`, `FORMAT`, `MISMATCH` or
    `REAUTH_REQUIRED` with the gateway's English message (`GatewayErrorHandler.java:131-140`). The account forms keep
    their own sentences keyed on field and code (§4.56 S2); an unknown pair takes the form's general sentence and the
    id. `REAUTH_REQUIRED` on `currentPassword` means the sign-in changed while the request ran
    (`EmailChangeStore.java:441, 443`) and has its own sentence. The company forms still print the gateway's English
    words (BACKLOG).
  - **Re-authentication (B3, answered):** a passwordless account past its window gets 403
    `REAUTHENTICATION_REQUIRED` (`EmailChangeStore.java:415-428, 450`); the UI says §4.55 R5's sentence and the id,
    whatever `passwordSet` says, and marks no field (§4.56 S3).
  - **B5 — readiness is per channel, and the read lists channels the command refuses:** `policyReady` is true when any
    channel is ready; with none, the read also says `allowed: false`, `reason: POLICY_NOT_CONFIGURED`
    (`AccountDeletionStore.java:252-264`). `channels` lists every bound channel (`:212-241`), and a channel that is not
    ready answers 503 `POLICY_NOT_CONFIGURED` with `details.outcome NOT_APPLIED` (`:371-372, 745-757`). The UI says which
    channel could not send, re-reads and moves the selection to the next channel (§4.56 S6). Every deletion 503 carries
    `details.outcome`: `NOT_APPLIED` is a definite refusal, `UNKNOWN` is «may or may not», and without it the code
    decides. Ask: list only ready channels (TAS-563, NEW-2). **Answered at develop `13e240d2` (TAS-564):** `channels`
    lists only ready channels and none ready means `policyReady: false` (`AccountDeletionStore.java:249-262`); the
    «no channel» state from a 200 is gone, the 503 stays for the race (DESIGN §4.57 R13).
  - **409 `ACCOUNT_DELETING` (B6, answered):** on Delete it means the deletion was accepted — the UI goes to
    `/account-deleted` with no operation; on Send code it is a note and a re-read (§4.56 S5). Company writes involving
    an account being deleted answer the same code (`AccountAdmission.java:28-30`); their own sentence waits until the
    screen is next touched (BACKLOG).
  - **B4, B7, B8 (answered):** Telegram has no `maskedDestination` (§4.56 S8); a PROVISIONING company gets no
    resolutions (§4.56 S7); the blueprint's deletion routes and the error-code lists are fixed, except that
    `ErrorCodeDto` and `CapabilityDenialCode` still differ (TAS-563, NEW-5).
  - **The delete retry re-sends the original bearer:** the replay receipt is keyed on the bearer's digest and checked
    before the session, so a retry after an unknown answer sends exactly the token of that send, pinned in memory with
    its challenge and code, with no rotation; a 401 on it is «couldn't confirm». The server's proof binds bearer,
    challenge and code. While an unknown outcome is open on a challenge, any 404 on it — pinned or not, any code — is
    «couldn't confirm», never the dead-code block; and a code that is not eight digits is refused by the client with no
    request, because the server's form 400 comes before the challenge and would close the unknown outcome (DESIGN §4.55,
    api-contract-guard H1, release-reviewer H1a/H1b).
  - **B9 — answered in part:** after an accepted deletion, the same bearer with another code, or another live session
    of the account, gets 409 `ACCOUNT_DELETING` (`AccountDeletionStore.java:610-628`) — the UI reads it as «deleted»
    (above). A bearer the server cannot verify (a revoked one included), or a press after 24 h, still gets 404, by
    design; so the 404 rule above stays, for those cases only. Not re-asked.
- **Mock answers** (`MockTenantServer.ts`; the record stays `taska.mockServer.v17`, the state shape is unchanged):
  - Start and resend answer `retryAfterSeconds` rounded up and `resendsRemaining = 3 − revision`. A resend within the
    wait → 429 `RATE_LIMITED` with the remaining wait rounded up as `Retry-After` and in `details.retryAfterSeconds`; a
    fourth → 429 `details.reason RESEND_LIMIT` with no wait. A new code is distinct from every earlier one and kills the
    old; `expiresAt` and the attempt count do not change. The start's per-IP and per-account rate buckets are not
    modelled.
  - A taken address — the caller's own included — is 409 `EMAIL_IN_USE` on start and on confirm. `newEmail` is trimmed,
    lowercased and checked against the server's pattern, at most 320 characters.
  - A 400 carries one violation with the gateway's code and English message: `MISMATCH` for a wrong password or code,
    `FORMAT`, `REQUIRED`; the first failing field wins in the order newEmail, currentPassword, code. Command-phase
    refusals are stored under their key and replayed without spending an attempt; the address format and the first
    password check are not stored.
  - The mock has no provider sign-in: under the `passwordUnset` hook an account with no password stands for a SOCIAL
    session, whose 300 s window runs on the lifecycle clock (`clockOffsetMs` ages it); past it the email change is 403
    `REAUTHENTICATION_REQUIRED`. A company session reads its parent's sign-in.
  - `OPERATOR_REQUIRED` is modelled for GLOBAL_ADMIN before the password check, but the mock's GLOBAL_ADMIN sign-in always
    ends in MFA, so the screen reaches it only through `refuseNext`.
  - Deletion: `accountDeletionChannels` adds TELEGRAM with no mask, its code in the stand-in inbox with
    `channel: "TELEGRAM"`; EMAIL is masked `a***@domain`. Owned rows exclude OWNER_CANCELLED and DELETED; resolutions by
    lifecycle (PROVISIONING → none; DELETING → WAIT_FOR_DELETION; AWAITING_PAYMENT or AUTO_CLOSED → CANCEL_CREATION only
    for a paid company with no first payment, else none; else TRANSFER and DELETE); samples in id order.
    `accountDeletionPolicyReady: false` → `policyReady: false`, `allowed: false`, `reason: POLICY_NOT_CONFIGURED`, and
    503 `POLICY_NOT_CONFIGURED` with `outcome: NOT_APPLIED` on both commands; a hook makes one channel not ready; every
    deletion 503 carries `outcome`. `accountDeletionAllowed: false` → `reason: ACCOUNT_DELETING`, zero counts, 409
    `ACCOUNT_DELETING` on both commands; `accountDeletionReason` overrides the reason. A second challenge within 60 s →
    429, `Retry-After: 60`. Blockers are 409 before the challenge and code; a wrong code is a `MISMATCH` violation on
    `code`. The replay is keyed on (bearer digest, challengeId, code) and checked before the session; the same bearer
    with another code, or another live session of the account, after an accepted deletion → 409 `ACCOUNT_DELETING`; an
    unknown or revoked bearer → 404. The 202 is `{id, type: DELETE_ACCOUNT, state: RUNNING, createdAt, updatedAt}`.
- **Turning the flag on** needs TAS-537 (the trusted stand). Probe (api-contract-guard, 2026-12-09):
  - Email change: a resend at 20 s → 429 `Retry-After: 40` (and in details); three resends → 201 with
    `resendsRemaining` 3, 2, 1, 0; a fourth → 429 `RESEND_LIMIT`, no `Retry-After`, `reasons` empty; a passwordless
    account within 5 minutes of a provider sign-in → 201, after → 403 `REAUTHENTICATION_REQUIRED`; a wrong password →
    `MISMATCH`; a whitespace password → `REQUIRED`; a taken address → 409 `EMAIL_IN_USE`.
  - Deletion: a PROVISIONING owner → `resolutions: []`; Telegram has no mask; SMTP unset → `policyReady: false`,
    `reason: POLICY_NOT_CONFIGURED`; Send code on a channel that is not ready → 503 `POLICY_NOT_CONFIGURED`,
    `outcome: NOT_APPLIED`; a lost delete replayed with the same bearer and code → the same 202; the same bearer with
    another code → 409 `ACCOUNT_DELETING`; Send code during a deletion → 409 `ACCOUNT_DELETING`.
- **Removal:** each bullet above with its TAS-563 item, or never where the answer is by design; the entry goes with the
  flag.

### TAS-556: the gateway at develop `51aeb232` — six company routes outside `openapi.yml`, write conditions on comments and work log, tenant refusals in the old envelope

> **At develop `38459ba2` (TAS-592):** TAS-573 published the six routes in `openapi.yml` (BA2 closed); client and mock checked against the published definitions in TAS-592 — see «TAS-592».

> **At develop `13e240d2` (TAS-564):** the six routes (cancel creation, member role, member state, member removal, leave, quotas) are still in `TenantManagementController` only (`:139`, `:211`, `:235`, `:258`, `:268`, `:281`) and absent from `openapi.yml`; BA2 stays open.

- **Pinned:** `docs/contract/openapi.yml` and the blueprint at `51aeb232` (2026-12-08, TAS-556). The full reading is
  api-contract-guard's pre-build pass of 2026-12-08 (B1–B3, BA1–BA7), read in the backend code at that commit; nothing
  below was measured on a trusted stand — the stand is classic.
- **Stand, no token, 2026-12-08:** `GET /users/me` with `X-Request-Id: not-a-uuid` → 401 (classic profile);
  `GET /billing/plans` → 503 `UNAVAILABLE` «Tenant RPC trust unavailable»; `POST /auth/tenant-oauth-consents` and
  `POST /auth/tenant-sessions` → 401; `POST /auth/web-sessions/refresh` and `POST /auth/password-recovery` with `{}` →
  400 `VALIDATION_FAILED` on `Idempotency-Key` (before authentication); a non-UUID company id on `GET …/members`,
  `GET …/quotas`, `POST …/leave`, `POST …/cancel-creation` → 400 «Invalid request parameters» (mapped and deployed).
- **Six routes in `TenantManagementController` and not in `openapi.yml`:** `POST /tenants/{tenantId}/cancel-creation`
  (`{confirmed}`, `Idempotency-Key` + `If-Match`, 200 Tenant), `PATCH …/members/{userId}/role` (`{role}`, key +
  If-Match, 200 Membership), `PATCH …/members/{userId}/state` (`{state}`, key + If-Match, 200 Membership),
  `DELETE …/members/{userId}` (key + If-Match, 202 Operation), `POST …/leave` (`{confirmed}`, key, 202 Operation),
  `GET …/quotas` (200 QuotaSnapshot). Their DTOs (`ChangeMemberRoleRequestDto`, `ChangeMemberStateRequestDto`,
  `QuotaSnapshotDto`, `TenantAggregateQuota*`) sit in the yml with no path using them, and the yml header claims fifteen
  ready operations. The client's transport (`b2bTransport`) already matches the controller. **UI:** unchanged, on the
  mock behind the flag. **Removal:** the six paths published (comment 16117 on TAS-536, BA2).
- **Comments and work log (TAS-362):** every add, edit and delete carries `Idempotency-Key` — required in trusted mode
  (`IssueSubresourceScope.java:25-27`, 400 `IDEMPOTENCY_KEY_REQUIRED`), ignored by classic; one key per intent, the 401
  re-send keeps it. Comment edit and delete carry `If-Match: "<version>"` when the read version is ≥ 1. **At develop
  `55021b13` (TAS-558, TAS-562):** the work log does too — each row has `version` when it is above 0
  (`IssueWorklogMapper.java:39-41`), and the client sends the header only for an integer ≥ 1, so rows with no version
  send none. Classic's `Worklog` has a version too (`Worklog.java:93-118`): once the stand runs develop past `55021b13`
  its rows carry `version` and the classic build sends `If-Match`, which classic never compares
  (`WorklogServiceImpl`) and CORS allows (`application.yml:78`). Classic probe after that deploy: a work-log edit with a
  stale `If-Match` → 200. A mismatch is 409 `ABORTED` with `details.code VERSION_CONFLICT`, a reused key with another body
  409 `ALREADY_EXISTS` with `details.code IDEMPOTENCY_KEY_REUSED`, a duplicate link 409 with `ISSUE_LINK_EXISTS` (BA1,
  BA3 closed). The work-log page carries `maxFutureDays` and the refusal `INVALID_WORK_DATE` is named (BA5 closed); the
  client keeps its stricter no-future-dates rule and shows the server's refusal in the date field (DESIGN §4.54,
  §4.56 S10). Not-found and author refusals carry `details.code` (`RESOURCE_NOT_FOUND`, `RESOURCE_AUTHOR_REQUIRED`)
  with a Russian `message` (`TenantIssueSubresourceStore.java:218-223, 457-462`); the UI never prints that message and
  says its own sentences (§4.56 S9). Asks: English messages (TAS-563, NEW-3); the server's last allowed work date
  (NEW-4). **Both answered at develop `13e240d2` (TAS-564):** the messages are English (S9's sentences stay, §4.57
  R15), and the page carries `latestWorkDate`; the cap is the earlier of local today and it (§4.57 R14).
- **Tenant refusals on the old data routes:** **at develop `55021b13` (TAS-558)** issue create at the lifetime limit →
  422 Problem `QUOTA_EXCEEDED` (with `quotaKind` in details); over the limit → 403 Problem `READ_ONLY`,
  `reasons: [OVER_QUOTA]` (trusted mode only). Every other content write under a restriction is unchanged: 403
  `PERMISSION_DENIED`, `details.code READ_ONLY`; `upload-url` answers 422 Problem. **UI:** `refusalCode` reads `code`,
  then `details.code`, then `details.reason`, and every refused write says §4.35's reason phrase; the companies mock's
  issue create answers the Problem shapes (TAS-562). BA4 is closed for issue create.
- **Approve with a company (TAS-543):** the body is exactly `{tenantId, authorizationRequestId}` (`additionalProperties:
  false`; the old five-field body was a 400); 403 `ACCOUNT_MISMATCH` is in `ErrorCodeDto` at develop `55021b13`
  (BA7 closed; `CapabilityDenialCode` still lacks it, TAS-563 NEW-5) — the client reads it from `code` and lists it in
  `B2B_ERROR_CODES` (TAS-562).
- **Asks (2026-12-08):** BA2 — comment 16117 on TAS-536, open; BA1, BA3–BA7 — TAS-558 (filed by TAS-556), Done at
  develop `55021b13` (PR #370). What is left is in TAS-563 (NEW-1…NEW-5, filed by TAS-562).
- **Turning the flag on** needs TAS-537. Probe (api-contract-guard, 2026-12-09): the work-log list carries
  `maxFutureDays` and a `version` per row; a stale `If-Match` on a work-log edit or delete → 409 `VERSION_CONFLICT`; a
  date past the limit → `INVALID_WORK_DATE`; a comment deleted twice → 404 `RESOURCE_NOT_FOUND` (note the message's
  language); someone else's comment → 403 `RESOURCE_AUTHOR_REQUIRED`; a duplicate link → 409 `ISSUE_LINK_EXISTS`;
  issue create at the limit → 422 Problem `QUOTA_EXCEEDED`, over it → 403 Problem `READ_ONLY` `[OVER_QUOTA]`.

### TAS-537: seven company routes are in the gateway contract (develop `a0499412`) and unreachable on the stand

> **At develop `38459ba2` (TAS-592):** eighty-five of the blueprint's ninety operations are in the gateway's yml (`docs/contract/b2b/README.md`); the stand runs native companies since 2026-12-14 13:28 UTC, the two-company probe is still open.

> **At develop `51aeb232` (TAS-556, 2026-12-08):** the yml publishes twenty-three blueprint operations (README of `docs/contract/b2b/`); six more live only in the controller («TAS-556» above). The stand is still classic: `GET /billing/plans` → 503 «Tenant RPC trust unavailable».

- **Endpoints** (develop's `api-gateway/src/main/resources/static/openapi.yml` at `a0499412`, vendored at that commit
  since TAS-540): `GET /api/v1/tenants` (listTenants, TAS-338),
  `GET` / `PATCH /api/v1/tenants/{tenantId}` (getTenant, renameTenant, TAS-338, TAS-333), `PUT` / `DELETE …/pause`
  (pauseTenant, resumeTenant, TAS-480), `PUT /api/v1/admin/tenants/{tenantId}/platform-block` (setPlatformBlock,
  TAS-480), `GET …/capabilities` (getTenantCapabilities, TAS-497). Every other route of the blueprint is still absent:
  the static-resource 404, except createTenant — `POST /api/v1/tenants` answers 405 `METHOD_NOT_ALLOWED`, the path being
  mapped for GET (no token, 2026-11-20, rid `161cad67-9e98-499e-97b0-14732bc37e33`).
  Read in the Java: gateway `TenantController`, `TenantRestrictionController`, `TenantCapabilitiesController`,
  `TenantRegistryClient`, `GatewayContextFactory`, `GatewayErrorHandler`, `RestErrorMapper`; auth-service
  `GatewayCredentialResolver`; tenant-service `TenantRenameService`, `TenantRestrictionService`. The full reading is
  api-contract-guard's pre-build pass of 2026-11-20 (`docs/ai/reviews/TAS-537/`, local).
- **Observed (2026-11-20, the owner's signed-in tab, today's sign-in token, GET only):** `GET /tenants` 503
  `{"code":"UNAVAILABLE","message":"UNAVAILABLE"}` (rid `5df84191-6d47-45a0-81ea-36ec15971019`); `GET /tenants/{uuid}`
  503 (`5b6341c5-8374-4c36-9514-bb2242f8eaed`); `GET …/capabilities` 503 (`7b7f713d-5acd-4ef5-98a5-c359f70ecdae`);
  `GET /tenants` without a token 401 (`49f1e005-12e5-4af0-a510-da20986f491c`); `GET …/members` 404 "No static
  resource" (`ce1146e6-bede-441e-b164-08f33346237d`); control `GET /users/me` 200
  (`f27261c4-991c-4165-8807-bb72224e3c87`). Writes were not probed.
- **Why 503:** `taska.rpc.context.enabled` is off on the stand and tenant-service is not in `docker-compose.yml`, so the
  gateway has no verified context and `TenantRegistryClient` answers UNAVAILABLE. The body is the legacy envelope
  (`code` = the gRPC status name, `message` = the code when there is no description), built by `GatewayErrorHandler`'s
  legacy branch.
- **Who may call them (read in the Java):** only with trusted mode on, and only with a B2B Ed25519 session JWT (`kind`
  `WEB_GLOBAL` or `WEB_TENANT`) or a tenant-bound PAT. The list needs `WEB_GLOBAL` with `tenants:select` and no tenant
  binding; getTenant, renameTenant, pauseTenant, resumeTenant and getTenantCapabilities need a `WEB_TENANT` bound to
  the path's company (`read` for the two reads, `write` for the commands), and all but capabilities also accept a
  `GLOBAL_ADMIN`'s `WEB_GLOBAL` that the resolver binds to the target after `ADMIN_EMAIL_MFA`
  (`GatewayCredentialResolver.java:212-241`); setPlatformBlock needs `WEB_GLOBAL` + `GLOBAL_ADMIN` + `ADMIN_EMAIL_MFA`. No REST route
  issues those tokens yet (TAS-536). Trusted mode refuses today's HMAC sign-in tokens and unbound PATs on **every**
  route, so the backend cutover and the frontend switch-on are one step, not two.
- **What the companies build sends:** conforms on path, parameters, headers (a lowercase UUID `Idempotency-Key`, a
  quoted `If-Match`) and bodies. With the flag on today it never reaches them: sign-in (`POST /auth/web-sessions`) is a
  404.
- **What the Java does that the blueprint did not say — Compensation: none for each:**
  - Refusals in trusted mode: `code` = `details.code`, else `details.reason`, else the status's problem code
    (`RestErrorMapper.problemCode`); the HTTP status is recomputed (`problemStatus`); `reasons` holds at most one value
    (`details.reason`); a validation refusal carries `details.field` / `details.reason` and no `violations`;
    `application/problem+json` with `status` and `title`. `refusalCode` reads `code` and needs no change.
  - **Credential refusals lose their code** (`GatewayCredentialResolver`, `GrpcMembershipAuthority`):
    `MEMBERSHIP_INACTIVE`, `TENANT_MISMATCH` and `MFA_REQUIRED` arrive as 403 `SCOPE_DENIED` with the real code only in
    `message`. The client's closing codes never fire on these routes, so a suspended member's tab would not close and the
    switch-on probe «a suspended membership closes its tab» fails. The client does not parse `message`. Ask A127 on
    TAS-536.
  - **Trusted mode rewrites `code` on every legacy route too** (`GatewayErrorHandler.java:74-92`): `PROJECT_ARCHIVED`
    becomes the code itself, last-admin becomes 409 `LAST_ADMIN`, a bare `FAILED_PRECONDITION` 409 `INVALID_STATE`,
    `NOT_FOUND` `RESOURCE_NOT_FOUND`, `PERMISSION_DENIED` `SCOPE_DENIED` — against the yml's own text. `isProjectArchived`,
    `isLastAdmin`, `isCommandPending`, `isDisplayNameInvalid`, `isTransitionConflict` and `isAccountLocked` would stop
    matching at the cutover, in every build. Filed as [TAS-541](https://jira.ozero.dev/browse/TAS-541) (blocks TAS-537).
  - renameTenant has no restriction gate (`TenantRenameService.java:150-182`): a paused or blocked company is renamed
    with 200. The mock keeps the blueprint's rule (access-matrix `tenant.update`, lifecycle policy NORMAL: 403
    `READ_ONLY` with the restrictions). Ask A128 on TAS-333.
  - pauseTenant / resumeTenant (`TenantRestrictionService.java:66-200`): a replay with the same key answers the saved
    response before any business gate; `PLATFORM_BLOCK` or `PAYMENT_DISPUTE` → 403 `CAPABILITY_DISABLED` with that one
    reason (block first); pause with the flag off → 403 `CAPABILITY_DISABLED` without reasons; a missing flag definition
    → 503 `POLICY_NOT_CONFIGURED`; not confirmed → 422 `CONFIRMATION_REQUIRED`; already paused / not paused → 200 at the
    same version; a stale `If-Match` → 412 even for a no-op. The client and the mock follow this since TAS-537, except
    that the mock models neither the 422 nor the 503. With the owner-pause flag off, a new-key pause of a company already
    paused is 403, not 200 — the gates run before the no-op (`TenantRestrictionService.java:130,182-199`).
  - **The idempotency receipt of rename, pause and resume is scoped by the credential**, session id included
    (`TenantRenameService.java:67-77`, `TenantRestrictionService.java:95-105`, contracts §1); the mock keys it by actor.
    So a pause whose answer was lost, retried with the same key after the tab's company session was re-selected (a
    refused renewal), is a new request on develop and answers 412 although the company is paused; the mock replays the
    200. The re-read shows the company paused; recorded, not compensated.
  - Mutation answers (rename, pause, resume) carry no `membership`; `TenantDto` drops the proto's `creationOperationId`,
    `creationKind` and `planVersionId` (`TenantRegistryClient.toRestTenant`). Carrying them would remove TAS-501's
    sessionStorage record of the operation id (A11). Ask A129 on TAS-536. **At develop `51aeb232` (TAS-556):** the
    gateway maps `creationOperationId` (`TenantRegistryClient.java:392-393`) and `CompanySetupScreen` reads it — A129
    answered for that field; `creationKind` and `planVersionId` were not re-checked.
  - `Tenant.name` is up to 128 code points on the wire; requests are 1–120 (`TenantName`, no leading or trailing
    whitespace, no ISO control character). The client's rule already matches.
- **Turning the flag on** additionally needs trusted mode on and tenant-service deployed together with TAS-536's session
  routes and the isolation stories (ask A130 on TAS-536), A127 answered and TAS-541 merged.
- **Removal:** with the flag.

### TAS-500: companies and per-tab workspaces ship ahead of the gateway, on the B2B blueprint

- **Endpoints** (`docs/contract/b2b/b2b-openapi.yaml`, at develop `a0499412` since TAS-537; written at `758f8fc6`):
  `POST /api/v1/auth/web-sessions` (startWebSession), `POST /api/v1/auth/web-sessions/refresh`
  (refreshWebSession, both families), `GET /api/v1/tenants` (listTenants), `POST /api/v1/auth/tenant-sessions`
  (createTenantSession), `DELETE /api/v1/auth/tenant-sessions/{sessionId}` (revokeTenantSession). Since develop
  `a0499412` listTenants is in the gateway contract (TAS-338) and answers 503 on the stand — see «TAS-537»; the four
  session routes are still absent (TAS-536 for three of them, TAS-328 for startWebSession). Backend: TAS-315, TAS-316
  and TAS-340 are Done over gRPC only.
- **Observed (2026-11-04, no token, api-contract-guard):** `GET /api/v1/tenants` 404 "No static resource
  api/v1/tenants…" (rid `2d5fd14c-9308-426a-a9c6-1295131050f4`); `GET /api/v1/auth/web-sessions/refresh` the
  same (rid `75884062-3998-40a0-bbc9-c33a1aedd6a7`); control `GET /api/v1/projects` 401 (rid
  `14e4b0ad-f4d0-4841-bc4a-d7b88134f5f4`). POST/DELETE inferred as in the TAS-412 entry.
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. Off (the stand): unchanged, none of these routes is
  called. On: `RestTaskaApi` calls exactly the blueprint routes; on the stand sign-in fails closed with the 404.
- **Where credentials live:** `taska.webSession` (localStorage, shared; rotated under a Web Lock with a recorded
  `Idempotency-Key`) and `taska.tab` (sessionStorage; refreshed only by the tab holding the session's ownership
  lock; a duplicated tab mints its own session and never touches the copied one).
- **What the UI assumes where the blueprint is silent — each removable:**
  - Tenant commands and the list go out with WEB_GLOBAL; every other route in a workspace with the tab's
    WEB_TENANT (PR #288 scopes). Removal: ask A2 on TAS-315.
  - A failed tenant refresh with a live global session is re-selected once; 403 `MEMBERSHIP_INACTIVE` / 404
    `TENANT_NOT_FOUND` close the workspace, 401 signs out (PR #288 answers every refresh refusal 401 "Invalid
    session"). Removal: ask A3 on TAS-315.
  - The list is the reader's active memberships, and entering one may still be refused (a closed company, a
    pause or block the server enforces at entry); no role or membership state shown; lifecycle and restrictions
    are a state line and an order — and, since TAS-501, a never-opened lifecycle picks the §4.37 card instead of
    the app shell; opening always asks the server. Removal: ask A2 on TAS-315. **A1 is answered** (TAS-338, develop
    `a0499412`): each listed company carries the caller's `membership` (`role`, `state`, `isOwner`, `version`), the list
    is every ACTIVE membership in any lifecycle but `DELETED`, ordered `(createdAt, id)`. The build does not read
    `membership` yet — drawing a role is a design decision, and rename, pause and resume answer without it, so a cached
    company would lose it on the next write (BACKLOG «Left by TAS-537»).
  - A revoke of the tab's company session (switch, leave, close) is fire-and-forget, and its own 401 never signs the
    account out: backend PR #288 answers 401 for an unknown session id where contracts §6 says 404, so a 401 there is
    not evidence the account session died (the client renews the account once and retries). Removal: the PR #288
    point on TAS-315.
  - `TENANT_REQUIRED` and `TENANT_MISMATCH` on a company session close the company (the epoch moves, the session is
    revoked best effort, never an automatic switch) — both mean the tab sent the wrong credential, and nothing it
    holds can be trusted after that. Removal: none needed; it is the client's own rule.
  - A content read refused 403 `CAPABILITY_DISABLED` with `reasons` closes the company with those reasons (DESIGN.md
    §4.35 «Initech is paused»); a write so refused only rejects that action. **Except** a refusal whose `reasons`
    carry `PENDING_FIRST_PAYMENT`, or code `PAYMENT_PENDING` (TAS-501): that company has never opened, and the tab
    shows its §4.37 card without closing the company or revoking its session — payment, status and cancel go
    with that session. Removal: ask A14. **And, since TAS-504,** a read refused with `OWNER_PAUSE` or
    `PLATFORM_BLOCK` (and not `PENDING_FIRST_PAYMENT`) keeps the session and marks the tab "content closed" — see
    «TAS-504». REST counts every GET as a read, the mock its company content routes. For the other reasons the rule
    stays broad because contracts §5 does not say which reasons a read can carry. A2c is answered differently (develop
    `a0499412`): reads under a restriction are allowed by default (`READ_WHILE_RESTRICTED`), and with that flag off a
    content read under a pause or block is 403 `READ_ONLY` with the reason, not `CAPABILITY_DISABLED` — such a read is
    then rejected alone, without the «content closed» mark; BACKLOG «Left by TAS-537».
    The mock reaches it through the hook `contentReadUnderRestriction: false` in `taska.mockTenantHooks`.
  - Sign-out revokes the tab's tenant session and drops the global record locally; the global family and sibling
    tabs' families stay live until expiry. Removal: ask A4 on TAS-315.
  - Provider sign-in hidden under the flag. Removal: ask A8 on TAS-315.
  - ~~Access-token create hidden under the flag; list and revoke kept.~~ Removed by TAS-509: a token is issued for
    the tab's company through createTenantPersonalToken — see «TAS-509».
  - Refusals read from Problem (`code`, `requestId`, `reasons`) and from the legacy envelope's `details.reason`.
    Removal: ask A6 on TAS-316.
  - GLOBAL_ADMIN: either sign-in answer (200 `MfaChallenge`, 403 `MFA_REQUIRED`) ends in a "not in this version"
    note. Since TAS-526 the product has no admin console in either build: the console is Taska Admin, a classic
    session whatever the flag (see «TAS-526»), and the product's `/admin` only forwards there. Platform mode is not built. Removal: TAS-510 + ask A5 on TAS-345,
    then the frontend in [TAS-521](https://jira.ozero.dev/browse/TAS-521).
  - "TENANT_ADMIN sees all projects" is whatever the project reads answer; the UI takes the role from
    `currentUserRole` and synthesises nothing. Removal: ask A7 on TAS-340.
- **Turning the flag on** needs TAS-315, TAS-338, TAS-316 and TAS-340 deployed — and, since TAS-537, everything
  «TAS-537» lists (TAS-536's REST, trusted mode on the stand, A127, TAS-541) — and, since TAS-510,
  [TAS-481](https://jira.ozero.dev/browse/TAS-481): the flag also switches Taska Admin to a web session with an emailed
  code, and until something sets a confirmed address every GLOBAL_ADMIN gets 403 `MFA_DESTINATION_UNVERIFIED` in both
  apps, so no one can open Taska Admin (see «TAS-510»). There is no enabling PR any more: since
  TAS-537 (`3dfd83c`) the switch is the repository variable `VITE_TASKA_TENANTS=true` plus a new run of
  `deploy-pages.yml` on main, in the stand's switch window (TAS-561). The stand probe follows at once and is recorded
  on TAS-537 and in `JIRA-WORKFLOW.md`; a failed probe unsets the variable and runs the workflow again, alongside the
  stand's own rollback. The probe: two companies, a project in each, two tabs; each lists only its own, a foreign project id answers
  404, a suspended membership closes its tab. Before TAS-316 and TAS-340 the flag is **unsafe**, not merely early:
  a gateway that issues tenant sessions but does not scope data routes would show the same projects in every
  company's tab, and the UI cannot tell.
- **Mock:** the flag-on mock enforces sessions through a shared localStorage server (`taska.mockServer.v12` since
  TAS-513; `v11` in TAS-544, `v10` in TAS-509, `v9` in TAS-503, `v8` in TAS-529, `v7` in TAS-508 (all in the 2026-12-01 merge train); `v6` in TAS-524, `v5` in TAS-512, `v4` in TAS-504, `v3` in TAS-502, `v2` in TAS-501, `v1` before it); this
  narrows "The mock has a session flag but no session enforcement" for the flag-on build only.
- **Mock answers where the blueprint is silent** (`src/api/mock/MockTenantServer.ts`, `mockCompanies.ts`) — the
  mock's choices, not the blueprint's behaviour; each falls away with the ask named:
  - Entry to a closed company (`AUTO_CLOSED`, `OWNER_CANCELLED`, `DELETING`) answers 409 `INVALID_STATE`; `DELETED`
    answers 404. Ask A2 on TAS-315.
  - The company list is every ACTIVE membership in any lifecycle but `DELETED`; SUSPENDED and REMOVED are not listed —
    develop's rule since TAS-338 (A1 answered; the mock left `DELETED` out from TAS-537). The mock's rows carry no
    `membership`.
  - Any restriction makes every company write 403 `READ_ONLY` with all restrictions as `reasons` — stricter than
    contracts §5, where a financial READ_ONLY still allows some admin actions; the reader's own notifications,
    notification settings and Telegram are not stopped (TAS-325). Content reads under a restriction are allowed:
    `MOCK_PROJECT_CONTENT_READ_UNDER_RESTRICTION = true`, the "separate global flag" of contracts §5 (A2c answered:
    develop's `READ_WHILE_RESTRICTED`, default true; flag off answers 403 `READ_ONLY` with the reason). With
    the flag off (`contentReadUnderRestriction: false`), since TAS-504 only `OWNER_PAUSE` and `PLATFORM_BLOCK` close
    content (access-matrix CONTENT_READ's conditionalDeny), with every current restriction as `reasons`; a financial
    restriction alone stays readable.
    **Except `PENDING_FIRST_PAYMENT`** (since TAS-501): the blueprint denies a pending company's content reads
    unconditionally (`access-matrix.json` CONTENT_READ), and the mock refuses them 403 `CAPABILITY_DISABLED`
    with the reason whatever the flag.
  - The people directory (`searchUsers`) is the company's active members — the TENANT_DIRECTORY target (TAS-321).
  - Data routes keep today's error envelope: a foreign project id answers the store's `NOT_FOUND`, a project the
    reader is not on `PERMISSION_DENIED` — the statuses the blueprint names, the legacy codes. Ask A6 on TAS-316.
  - A TENANT_ADMIN sees every project because the fixtures seed explicit ADMIN project rows, not because the mock
    derives it from the company role. Ask A7 on TAS-340.
- **Found on PR #288 at `8d480b3b` (api-contract-guard, 2026-11-04):** `WebSessionStore.openTenant` answers 403
  `MEMBERSHIP_INACTIVE` for a company that does not exist or that the reader was never in, where the blueprint hides
  it as 404 `TENANT_NOT_FOUND`; once wired, a foreign company link would read «You no longer have access to This
  company» instead of §4.18. No compensation in the code. Ask A2b on TAS-315.
- **Removal:** delete with the flag, after the probe.

### TAS-501: self-service company creation ships ahead of the gateway, on the B2B blueprint

- **Endpoints** (`docs/contract/b2b/b2b-openapi.yaml`, at develop `a0499412` since TAS-537; written at `758f8fc6`):
  `GET /api/v1/billing/plans` (listBillingPlans), `POST /api/v1/tenants` (createTenant),
  `GET /api/v1/tenants/{tenantId}` (getTenant), `GET /api/v1/tenants/{tenantId}/operations/{operationId}`
  (getTenantOperation), `POST /api/v1/tenants/{tenantId}/cancel-creation` (cancelTenantCreation). Since develop
  `a0499412` getTenant is in the gateway contract and answers 503 on the stand (see «TAS-537»); the other four are
  still absent — REST in TAS-536. Backend: TAS-310, TAS-337, TAS-472, TAS-313 and TAS-478 are Done over gRPC only.
- **Observed (2026-11-04, no token, api-contract-guard):** all five 404 "No static resource" — rids
  `1790ae06-205c-4455-b4c9-43b3182be561`, `510547c1-62de-42a5-ba53-2627bb405b82`,
  `e0b1df21-e04d-498a-a2a9-f50133e4c197`, `261df0dc-ec4a-44d9-9c51-1ffc396f444d`,
  `b67d4807-a0dc-499b-a6c3-7bd5efedc8f2`; control `GET /api/v1/projects` 401
  (`e5474c61-b818-4e56-b436-45d73ec32f7a`).
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. No eligibility, deadline or closure is computed
  client-side. The free plan is the one whose `PlanVersion.kind` is `FREE` (DESIGN.md §4.36: the default choice, the
  row marked used after a 409 and the rows without the paid-plan note — never the right to it; the order is by price).
  A16 is answered — `kind FREE | PAID` is required in the blueprint since TAS-313 — and since TAS-537 the client reads
  it; a plan without `kind` is not free. Before TAS-537 the free plan was the zero-priced one. One state is read from a
  refusal rather than from the company: until `getTenant` answers, a content
  read refused with `PENDING_FIRST_PAYMENT` shows the card as «Awaiting first payment» — develop attaches that reason
  to closed creations too, so the line can be wrong for a moment until `getTenant` answers. A14 has **two answers** in
  merged code (TAS-537's read of `a0499412`): the blueprint (contracts «Unpaid creation errors», TAS-478) and the tenant
  member RPC give a working-content read of an `AWAITING_PAYMENT` company 409 `PAYMENT_PENDING` with reason
  `PENDING_FIRST_PAYMENT` and of a `PROVISIONING` one 409 `INVALID_STATE`, while the shared capability evaluator behind
  project reads gives 403 `READ_ONLY` / `INVALID_STATE` for the same states (`CapabilityEvaluator.java:311-320,365`). The
  client keys on the reason or the code `PAYMENT_PENDING`, never on the status, so either answer with the reason shows
  the card; the mock's 403 `CAPABILITY_DISABLED` changes when paid creation comes back (outside the MVP). Still open.
- **What the UI assumes where the blueprint is silent — each removable:**
  - For a new company, offer FREE until a 409 `FREE_ELIGIBILITY_USED` or a confirmed immediate
    switch to FREE in another company. Remember this in memory until sign-out (TAS-530). The story's
    «получить eligibility FREE от backend» cannot be met against this contract. Removal: ask A10 (TAS-472/313).
  - createTenant goes with the account session (WEB_GLOBAL), from inside a company too; getTenant,
    getTenantOperation and cancelTenantCreation with the company session minted right after. Removal: asks A9,
    A15 (TAS-315).
  - The Idempotency-Key and the exact sent payload live in sessionStorage `taska.tenantCreation` until a
    definitive answer; `tenantId` and `operationId` are kept there for polling because `Tenant` does not carry
    them. Removal: ask A11.
  - The operation state of a createTenant answer is not trusted (develop reports PENDING on every replay); it is
    read from getTenantOperation. Removal: ask A12.
  - The record outlives a FAILED or MANUAL_REVIEW operation and goes only once the company leaves PROVISIONING
    or awaiting payment, so a reload reads the failed operation again instead of polling a company that will not
    open (release-reviewer, TAS-501 wave 1). Removal: ask A11 (the company carries its operation id) and A12.
  - A content read refused with `reasons` ∋ `PENDING_FIRST_PAYMENT`, or code `PAYMENT_PENDING`, shows the
    never-opened card (DESIGN.md §4.37) instead of closing the company — the exception to the TAS-500 close rule
    above. Removal: ask A14.
  - Name and plan refusals share one sentence (400 `VALIDATION_FAILED` without violations); the client limit is
    120 code points, trimmed, no control characters. A13 is answered: `TenantName` is 1–120 code points with no
    leading or trailing whitespace and no ISO control character on create and rename, while a stored name may be up to
    128 on the wire (develop `a0499412`, gateway and blueprint alike).
  - The never-opened card shows no plan or price; payment and invoices are TAS-513/514.
- **Mock answers where the blueprint is silent** (`src/api/mock/MockTenantServer.ts`, `mockCompanies.ts`):
  - A `PENDING_FIRST_PAYMENT` company refuses content reads 403 `CAPABILITY_DISABLED` with the reason whatever
    `contentReadUnderRestriction` says (see the TAS-500 correction above).
  - `PROVISIONING` content routes answer 409 `INVALID_STATE` with no reasons.
  - Provisioning, the deadline closure and payment confirmation are time- or hook-driven
    (`taska.mockTenantHooks`); the plan codes are the mock's own; createTenant receipts are durable per (actor,
    key), not the 60 s refresh receipt.
  - A company session calling createTenant answers 403 `SCOPE_DENIED`; the company's own routes (getTenant,
    getTenantOperation, cancel) answer 403 `TENANT_MISMATCH` when the path names another company or the caller holds
    only the account session; a malformed
    `If-Match` answers 428 `VALIDATION_FAILED` (the blueprint names no code); an operation read by anyone but its
    actor answers 404; Nina is ACTIVE in every company store so a company she creates works.
- **Turning the flag on** additionally needs TAS-310/337/472/313/478 on the gateway, asks A9 and A15 answered,
  and **TAS-513 deployed, or paid plans withheld** — otherwise paid companies are created that cannot be paid and
  auto-close after the deadline. The MVP (owner, 2026-11-20, TAS-267) has no payments, so the stand's catalogue must
  publish FREE plans only; the client does not filter the catalogue (TAS-537).
- **Removal:** delete with the flag, after a stand probe: FREE create → ACTIVE; paid → AWAITING_PAYMENT with a
  deadline and refused content; cancel; a replay with the same key returns the same company id.

### TAS-502: company members and invitations ship ahead of the gateway, on the B2B blueprint

> **At develop `13e240d2` (TAS-564):** the four invitation routes are in the gateway contract and the client follows them — server order, `issuedAt` / `lastSentAt`, refusals by `reasons`, the resend cooldown; what the server still leaves open is «TAS-564». Bullets below about the invitation routes describe the blueprint pass and are history where they disagree.

> **At develop `51aeb232` (TAS-556):** `listTenantMembers` is in the yml; role, state, removal, leave and the quota snapshot are in `TenantManagementController` only, verified against the client's transport («TAS-556», BA2).

- **Endpoints** (`docs/contract/b2b/b2b-openapi.yaml`, at develop `a0499412` since TAS-537; written at `758f8fc6`; none of these is in the gateway contract at `a0499412`):
  `GET /api/v1/tenants/{tenantId}/members` (listTenantMembers), `PATCH …/members/{userId}/role`
  (setTenantMemberRole), `PATCH …/members/{userId}/state` (setTenantMemberState), `DELETE …/members/{userId}`
  (removeTenantMember), `POST …/leave` (leaveTenant), `GET` / `POST …/invitations` (listTenantInvitations,
  createTenantInvitation), `POST …/invitations/{invitationId}/resend` (resendTenantInvitation),
  `DELETE …/invitations/{invitationId}` (revokeTenantInvitation), `GET …/quotas` (getTenantQuotas). Backend: TAS-311
  (rows merged as #284, gRPC only), TAS-321 (profile fields and the HTTP adapter, not started), TAS-312 (PR #287 open at
  `2602e085`: role change and leave over gRPC), TAS-322, TAS-323, TAS-335, TAS-339 (not started).
  `getTenantCapabilities` (TAS-497) is not called.
- **Observed (2026-11-04, no token, api-contract-guard):** all eleven routes, `capabilities` included, answer 404 "No
  static resource" — members `a33040ff-094e-4476-8c88-2eacedad4352`, invitations
  `3a46f785-16ab-4dc2-8e3c-dd69fc71b6be`, quotas `9978e74d-c964-44c4-bcd4-b4a1b9a1299f`, capabilities
  `0f77d742-871e-4453-8771-7bd4a730b0e8`, role `59e5a65a-de5a-4d5f-9687-23e14ab85f71`, state
  `1b132b5f-7351-4a25-8583-5c939d7a77db`, remove `8bda7952-cabd-45ad-8982-4026ea76e31a`, leave
  `34307127-9132-4cf2-8b48-766571ad953a`, invite `3b217573-66af-44ad-ad45-0b50b3d47dfd`, resend
  `96aad8e9-3c3a-4701-b9af-828d803c22e7`, revoke `abfb9049-eef2-416c-a54d-bf478099e95d`; control `GET /api/v1/projects`
  401 (`c9d89ac9-075b-42e6-b67b-c878e3a93822`).
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. api-contract-guard proposed one (re-select the company once
  before closing it on `MEMBERSHIP_INACTIVE` / `TENANT_NOT_FOUND`, to survive develop's deviations below); the
  orchestrator declined it on the owner's rule (TAS-253) — the fix belongs to the backend as asks A17 and A18. The client
  keeps TAS-500's rule: those codes on a company-session request close the company (§4.35).
- **What the UI assumes where the blueprint is silent — each removable:**
  - Controls are gated by the reader's own `Membership` row (`role`, `isOwner`); no capabilities are read; invitations
    are listed for TENANT_ADMIN only. Removal: ask A21 (TAS-497); ask A1 (TAS-338) for one read fewer.
  - No count of admins and no seat arithmetic beyond one read of `getTenantQuotas`; `LAST_ADMIN` and
    `QUOTA_EXCEEDED` are the server's, and «Invite a member» is never disabled by the seat snapshot.
  - `avatarPath` is not loaded (initials drawn); a missing `displayName` or `email` draws the unnamed-person fallback;
    no profile join. Removal: ask A19 (TAS-321).
  - The invitation list shows PENDING and EXPIRED and hides the rest. Removal: ask A22.
  - Invite refusals other than `QUOTA_EXCEEDED` and `VALIDATION_FAILED` print the server's words. Removal: ask A23.
  - `leaveTenant` is sent without `If-Match`, as the blueprint has it; PR #287 requires an expected version. Removal:
    ask A20.
  - No write is optimistic (the story's acceptance criterion; an exception to DESIGN.md §6); a 412 re-reads and never
    retries by itself. After a change to the reader's own row the tab re-enters the company (the client's own cache
    rule, not a compensation): `reenterCompany` creates the new company session first and revokes the old one after,
    and closes the company only on a refusal that closes it.
  - A leave whose answer was lost (transport, 408, 5xx — not 429) is retried with the same key; a retry refused 401,
    403 `MEMBERSHIP_INACTIVE` or 404 `TENANT_NOT_FOUND` is read as having left, and while such a lost leave of company T
    is open, a 403 `MEMBERSHIP_INACTIVE` or 404 `TENANT_NOT_FOUND` for T on any request (also after renewal and
    re-selection) is read the same way: the session layer releases the company and emits its own "left" signal
    (`TaskaApi.onWorkspaceLeft`, a no-op in today's build), `CompanyGate` refreshes the list and lands on `/companies`
    with «You left …» — never §4.35. A lost leave is remembered only for the company session it was sent with (renewal
    and re-selection of that session included), and is forgotten on a 202, a definite refusal of its retry, a "left"
    release, a 2xx with that session to a request sent after the loss (a retry lost again restarts the count), and any
    change of account; a 429 retry keeps it;
    a 401 on the retry counts as left only when renewal was refused and re-selection answered «no longer a member» (an
    unreachable refresh keeps the record). The 2xx rule assumes every company-session request checks revocation and
    membership online and that a leave is applied before its 202 — contracts §2 also allows a bounded read cache, and
    `/users/me` or `/meta` may not check membership; the enabling PR confirms this or narrows the rule to
    membership-checked routes. The blueprint is silent on replaying a leave.
    Removal: ask A27.
  - `readAllPages` fails (no message of its own) at its 50-page cap or on a cursor the server repeats, rather than
    showing a partial directory as everyone.
  - `INVALID_STATE` on a member row, an invitation and Leave shows the action's own sentence, never the server's words
    (the mock's say «tenant», which §4.33 forbids). The invite modal picks «already a member» or «already has a pending
    invitation» by matching the sent address against the members and invitations lists already loaded; otherwise «This
    invitation was not created.». Removal: ask A29 (a reason on `INVALID_STATE`), with A23 and A5.
  - The reader's company role outside Members (the project Members dialog's hint line, and the Leave zone when the
    reader's own row is missing) comes from the cached members list, else the company list's `ownerId`; no read of its
    own. Removal: ask A26.
  - Pending invitations are ordered by `expiresAt`, standing in for the issue time while the company's TTL is constant.
    Removal: ask A22 (`issuedAt` on the wire).
- **Found on develop / open PRs (not deployed), recorded, not compensated:** a role change on a non-ACTIVE target
  answers 403 `MEMBERSHIP_INACTIVE` (PR #287 `TenantMembershipMutationService.java:167-168`) — the blueprint means the
  caller (contracts §6), so on the real backend an admin changing a suspended member would see their own company close
  (ask A17); a stale membership generation of the reader after any change to their own row answers 404
  `TENANT_NOT_FOUND` on the list and 403 `MEMBERSHIP_INACTIVE` on writes (develop `TenantMembershipService.java:127,
  :154-156`; PR #287 `:114-117`; PR #288 refresh) — the same false close (ask A18); empty profile fields (develop,
  TAS-321); leave's expected version (PR #287 `:65-66`); members ordered `(joined_at, user_id)`; PR #287 replays a
  leave's stored receipt before the actor check (`TenantMembershipMutationService.java:128-130`), reachable while the
  leaver's access token lives — the mock revokes the leaver's session at once, so its own replay is unreachable.
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`, `taska.mockServer.v3`): the blueprint's
  meaning where develop deviates (a non-ACTIVE target → 409 `INVALID_STATE`; no stale-generation refusal of the reader —
  the role is re-checked online, contracts §2); PR #287's order of checks otherwise; per-policy restrictions (NORMAL /
  RECOVERY / LEAVE / DIRECTORY) for these routes, unlike the TAS-500 blanket for project routes; a duplicate pending
  email → 409 `INVALID_STATE`; a foreign project → 400 with a violation; resend of an expired invitation → 422
  `INVITATION_EXPIRED`; removal's operation timing by hook; seats SEAT-only; invitation expiry on the lifecycle clock;
  suspend and remove clear project rows and assignees, and reactivation restores none; inviting a current member's
  email → 409 `INVALID_STATE` (the modal says its own sentence, never the server's words); leave applied at once (its
  operation `SUCCEEDED`; the `loseAnswer: ["leaveTenant"]` hook commits it and loses the answer); the invitations list
  and the quotas are never refused by a restriction; the SEAT quota row carries `version`; suspend, remove and
  leave revoke the person's sessions and pending invitations, a demotion only their pending invitations (contracts §99
  names suspend and remove as the generation-revoking changes).
- **At develop `a0499412` (TAS-537's read, gRPC only — REST in TAS-536):** A17 is answered (a role change or suspension of
  a non-ACTIVE target, a reactivation of a non-SUSPENDED one and a removal of a REMOVED one answer 409 `INVALID_STATE`,
  the mock's rule), A18 is answered (a stale membership generation is refused 401 at the edge — `TOKEN_REVOKED`, which
  in trusted mode arrives as `AUTHENTICATION_REQUIRED` with the code in `message`, A127 — so the tab renews and
  re-enters rather than closing), A20 is answered (leave takes no `If-Match`); A19 waits on
  TAS-321, and A27 is open and now collides with A18 — the same edge check refuses a lost leave's replay. Each ask's row
  is in `docs/ai/B2B-ASKS.md`.
- **Turning the flag on** additionally needs TAS-321, TAS-322, TAS-323, TAS-335 and TAS-339 on the gateway and **asks
  A17–A20 answered** (without A17 and A18 an admin's own company closes on ordinary member changes), with A27 decided
  together with A18 (a stale generation refused at the edge would also refuse a lost leave's replay), and BACKLOG's
  «first Leave after being removed loops» fixed. The enabling PR
  carries the stand probe: invite → reserved + 1; resend → unchanged; revoke → − 1; suspend keeps used; remove frees
  it; the owner and the last admin are refused; a self-demotion keeps the tab open.
- **Removal:** delete with the flag, after the probe.

### TAS-527: account password change, email change and password recovery ship ahead of the gateway, on the B2B blueprint

> **At develop `270ac16d` (TAS-559, 2026-12-08):** the email change is in `openapi.yml` (TAS-479) with a resend route, and its mock and screen follow «TAS-559». Superseded below for the email change: «no resend (A104)» (there is one); the address in use as 409 `INVALID_STATE` (now `EMAIL_IN_USE`, A100); the `MISMATCH` code and its sentence (one `INVALID_VALUE` violation, the UI's own words, §4.55 R3); «accepted without `currentPassword` unless a password is set» (only within 5 minutes of a provider sign-in, §4.55 R5); «refusals never stored» (command-phase refusals are, 24 h); «not delivered: own sentences (A98, A100)» (delivered, §4.55 R2–R3); a missing `retryAfterSeconds` → 60 s (now «ready now»). Recovery and the password change keep their routes; their 400s now print the shared field sentences of §4.55 R3, not the server's words (the gateway sends «Invalid value»).

> **At develop `55021b13` (TAS-562):** violations carry codes again — `MISMATCH` for a wrong password or code, `REQUIRED`, `FORMAT`, `REAUTH_REQUIRED` — with English messages; the UI's sentences are keyed on field and code (§4.56 S2). A passwordless account past its window is 403 `REAUTHENTICATION_REQUIRED`, not a 400 (§4.56 S3). A missing `retryAfterSeconds` on a 201 is still «ready now»; an exhausted resend is 429 `RESEND_LIMIT` (§4.56 S1). See «TAS-559».

> **At develop `51aeb232` (TAS-556):** recovery request and completion are in the yml (TAS-327). The new password is 8–128 characters, by default with an uppercase letter, a digit and a symbol, ≤ 72 UTF-8 bytes (A102 answered: the hint said 12). `passwordSet` (native only, `null` otherwise) is read: `false` draws «no password yet», and the recovery link sets the first one (`PasswordRecoveryStore.java:403-406` upserts).

- **Endpoints** (`docs/contract/b2b/b2b-openapi.yaml` at develop `758f8fc6`, unchanged at `43d6c89d`; none in `openapi.yml`):
  `POST /api/v1/auth/password-recovery` (requestPasswordRecovery) and `POST /api/v1/auth/password-recovery/complete`
  (completePasswordRecovery), TAS-327; `PUT /api/v1/account/password` (changeAccountPassword), TAS-477; `POST
  /api/v1/account/email-changes` (requestAccountEmailChange) and `POST /api/v1/account/email-changes/confirm`
  (confirmAccountEmailChange), TAS-479. Backend: no controller, proto or service for any of the five (waves 8–11).
- **Observed (2026-11-11T09:33:57Z, no token, no body):** all five 404 «No static resource» — recovery
  `be13d386-5ad3-496c-97a1-25290007566b`, complete `8fdca228-c3a1-4eed-b4bc-b19f5d4d57b8`, PUT password
  `673a337b-8393-4e49-89d6-e849048e7783`, email-changes `9488d62f-4b43-4cf8-bfff-bbdcbe0abac0`, confirm
  `f7b5f1cb-f7af-4cac-9614-a4417a4c3cdd`; control `GET /projects` 401 `66607594-434f-4174-b094-8a480f5ae2b9`.
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. Off: no link, no forms, no request.
- **Not delivered, because the contract has no code:** the story's «own sentences» for a wrong current password and for an
  address in use (A98, A100); the server's `violations` or the generic refusal with its id are shown instead. The story's
  «confirm the email by a link» is not built: the contract confirms by an 8-digit code typed in Settings (A105, owner's
  call; the contract wins).
- **What the UI assumes where the blueprint is silent — each removable:**
  - Account commands go with the global web session (WEB_GLOBAL) through the account path, with a `proof` option: a 401 on
    the retry after a successful rotation rejects with the retry's own error (and id) instead of expiring the account (A98,
    A103). A 201 without a challenge counts as answered: «Your email was not changed.», the next press with a new key.
  - Field refusals are the server's `violations` in the ErrorNote; a field is marked only on an exact contract field name.
  - One dead-link sentence for 401 (any code), 422 `CONFIRMATION_EXPIRED` or a `token` violation on complete; one dead-code
    sentence for 422 `CONFIRMATION_EXPIRED` and 404 on confirm; any other 422 takes the generic row (A101).
  - The recovery link is `/reset-password?token=…` at the app's base, captured before the invitation capture, stripped from
    the address, held in memory only (A99). A routed `?token=` on `/reset-password` or `/reset-password/` in a running
    hash app, and a fresh hash load of `#/reset-password(/)?token=`, are held the same way. A lost-answer reset retried with the
    same key may meet a spent token on a real server (A108).
  - Recovery success signs this browser out locally (contracts §8) and the lead says access tokens and connected apps are
    disconnected too (contracts.md:146).
  - No pre-validation beyond «required»; the hint says only «At least 12 characters.» (A102; the deployed validator differs).
  - A missing `retryAfterSeconds` → a 60 s client countdown (§4.31); 0 → none.
  - No passwordless path (provider sign-in is hidden in this build; A107 with A8). «Start over» re-requests with a new key
    (A104).
  - Cross-tab: a data-free `taska.accountRevision` storage signal; every tab re-reads `GET /users/me` (and, where My profile
    is on screen, the notification preferences that print the address) — client coordination, no synthesis.
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`; own keys `taska.mockAccounts.v1`,
  `taska.mockMailbox.v1`; `taska.mockServer` stays v5):
  - Validation messages per field (`email`, `newEmail`, `newPassword` 12–128, `currentPassword` 1–128, `token` 32–512, `code`
    8 digits, `challengeId` UUID), code `INVALID`; a missing `Idempotency-Key` 400 with no violations.
  - Wrong current password: 400 violation on `currentPassword`, code `MISMATCH`, «The current password is not correct.» — only
    once TAS-527 has set a password (before that any current password is accepted, like sign-in); an email change without
    `currentPassword` is accepted unless a password has been set.
  - Address in use: 409 `INVALID_STATE` «This email is already in use»; the account's own address «This is already the
    account's email»; checked again at confirm.
  - Dead token: 401 `AUTHENTICATION_REQUIRED` «Invalid or expired token». Wrong code: 400 violation on `code`, `MISMATCH`.
    The fifth wrong code and an expired code: 422 `CONFIRMATION_EXPIRED`, after which even the right code is refused. Unknown,
    another account's, used or superseded challenge: 404 `RESOURCE_NOT_FOUND` «Challenge not found». A new start supersedes
    open challenges; a successful recovery or password change spends every open link of the account.
  - A password change keeps the presenting family (WEB_GLOBAL and its children) and revokes every other session; a recovery
    revokes every session; an email change revokes none.
  - The 202 is always `{accepted: true, retryAfterSeconds: 60}`; no server rate limit (429 only via `refuseNext`).
    `delivery: "EMAIL"`, `maskedDestination` masks the new address as MFA does; the code goes to the new address. Mail only to
    an existing ACTIVE account; the mailbox keeps the last 50 entries; the link is `{origin}{BASE_URL}reset-password?token=<43
    base64url>`; a link lives 15 minutes and a code 10, on the lifecycle clock (`clockOffsetMs` expires them).
  - Receipts keyed `{op}:{actor|public}:{key}` with a body digest; another body → 409 `IDEMPOTENCY_CONFLICT`; refusals never
    stored; pruned after 24 h. The accounts record holds only one-way digests of passwords, tokens, codes and bodies.
    `refuseNext`, `delayMs`, `loseAnswer` work on all five.
- **Turning the flag on** needs TAS-477, TAS-327 and TAS-479 deployed, A98 and A99 answered, and a Pages landing at
  `reset-password/`. Probe: recovery for an unknown and a known address answer identically; a link works once; a wrong current
  password is not 401; an email change shows in a second tab.
- **Removal:** delete with the flag, after the probe. Asks A98–A107 on TAS-327 (14534), TAS-477 (14535), TAS-479 (14536).

### TAS-508: account deletion ships ahead of the gateway, on the B2B blueprint

> **At develop `270ac16d` (TAS-559, 2026-12-08):** the three routes are in `openapi.yml` (TAS-461), and the mock and screen follow «TAS-559». Superseded below: «Email only (A152)» (the read returns `channels`, the body is `{channel}`); «names are a join of two reads» (the read names its rows, one read per screen); «any lifecycle but DELETED blocks (A156)» (OWNER_CANCELLED does not either, and each row carries `resolutions`); «`policyReady: false` → 503 `POLICY_NOT_CONFIGURED`» (no route emits it); «a same-key replay is 401 `TOKEN_REVOKED` (A154)» (the receipt is keyed on the bearer and checked first); «A160 503» (a deadline is 504); the 202 `deleteAccount`/`PENDING` (now `DELETE_ACCOUNT`/`RUNNING`, never `FAILED`); the `MISMATCH` code (one `INVALID_VALUE` violation). A158 stays (TAS-482).

> **At develop `55021b13` (TAS-562):** corrections to the note above — a wrong code is a `MISMATCH` violation again; `policyReady` is real (any channel ready) and a channel that is not ready answers 503 `POLICY_NOT_CONFIGURED` with `details.outcome NOT_APPLIED`; the commands answer 409 `ACCOUNT_DELETING` during a deletion; Telegram has no mask; PROVISIONING has no resolutions. See «TAS-559» and DESIGN §4.56 S5–S8.

- **Endpoints** (`docs/contract/b2b/b2b-openapi.yaml` at develop `758f8fc6`; the three routes and their schemas are
  byte-identical at `a0499412` and at `d2d9a55d`, whose only change nearby is an optional `Problem.details` map this build does
  not read; TAS-537 owns the re-pin; none in `openapi.yml`): `GET /api/v1/account/deletion-prerequisites`
  (getAccountDeletionPrerequisites), `POST /api/v1/account/deletion-challenges` (createAccountDeletionChallenge),
  `POST /api/v1/account/deletion` (deleteAccount) — TAS-461 and TAS-494, both To Do. Backend: proto messages only
  (`docs/b2b/contracts/b2b.proto` 446, 1279–1291, 1614–1616) and the `ACCOUNT_DELETE` capability in `CapabilityEvaluator`; no
  controller or service.
- **Observed (2026-11-20, no token):** all three 404 «No static resource» — prerequisites
  `433c3ef0-7207-48fb-b68f-604f9fa84e6b`, challenges `5ff4f84e-370b-4230-9ae4-0ebec5579b63`, deletion
  `aa920ad7-2b6a-4645-881b-8b0a95b93916`; control `GET /users/me` 401 `05e778be-9694-4400-b7ac-c12cce599ee7`. api-contract-guard's
  own probe the same evening: `40c56b4b-f939-4f99-b984-2d5b7e0f2f30`, `5da6819e-21d6-4fa1-a9c7-b0539f6d64da`,
  `68f1df22-b716-477e-aa52-1db4576ce372`; control `d0fc3fa8-031f-4266-922c-ad0c86072dbe`.
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. Off: no zone in Settings › Account, no link on `/companies`,
  `/delete-account` and `/account-deleted` fall to `*`, no request; both implementations refuse the three methods without one.
- **Not delivered, because the blueprint has no way to it:** the code by Telegram (A152 — no read says which channels exist,
  and the only Telegram link the product has is a company's notification setting; the body is always `{channel: "EMAIL"}`);
  the story's «agreed path to financial documents» (A158 — contracts §10 names only the internal operator CLI of TAS-482;
  the UI states the facts and names no contact); the operation's later states (no route reads an account operation, and the
  session is gone); «Deleted user» in history is TAS-529 (PR #140), not this branch.
- **What the UI assumes where the blueprint is silent — each removable:**
  - The read is narrowed whole: `allowed` and `policyReady` booleans, both id lists arrays, both counts decimal strings;
    anything else is a failed read. The client never computes `allowed`: it continues only on `allowed === true`,
    `policyReady === true` and both counts `"0"`; zero counts beside a non-empty sample are a refusal. `hasMore` is one flag
    for both lists and is not used to say which was cut.
  - Company names are a join of two published reads (TAS-512 precedent): the account's companies list (`useCompanies`), read
    in parallel with the prerequisites; never a read per id; «and N more» = the count − the rows shown (A157). No owned
    company is called FREE: the rule is stated once, statically (A156).
  - Blocker refusals on either command: 409 `OWNER_MEMBERSHIP_PROTECTED` (access-control.md:113, `CapabilityEvaluator`
    558–561) and 409 `LAST_ADMIN` → «something changed since Taska checked» and a fresh read (A151); 409 `INVALID_STATE` →
    neutral words and a fresh read, never «not deleted» (it may mean a deletion under way, A155); 409 `IDEMPOTENCY_CONFLICT` →
    the generic refusal, a new key next press.
  - Codes (A150): violations by exact field name; 422 `CONFIRMATION_EXPIRED` and 404 → dead code, start over; any other 422
    (`CONFIRMATION_REQUIRED` may be the wrong-code answer, access-control.md:115) → the generic refusal with the step live.
    A 201 whose `purpose` is not `DELETE_ACCOUNT` is malformed: «couldn't be read», never «no code was sent», a new key next.
  - The 202 (A153): any state but `FAILED`, an unknown one, and a body that does not narrow → this tab signs out locally and
    shows `/account-deleted` from a module-level holder (not router state, which survives a reload); the words are «being
    deleted / started», never «deleted»; `FAILED` → not deleted, no sign-out, a fresh read. `Operation.type` is never read.
  - Unknown outcomes (A154, A160): on Delete account an answer with no HTTP status, a 408, or any 5xx but 503
    `POLICY_NOT_CONFIGURED` is unknown — the gateway maps a gRPC deadline to 503 `DEPENDENCY_UNAVAILABLE`
    (`RestErrorMapper.java:25-26`), so it may come after the command was accepted (README §7). It is drawn «may or may not
    have been deleted» with the server's words and id when there was an answer, never «not deleted»; the code step stays and
    the next press sends the same key and body. After an unknown answer only 400, 404, 409, 422 and 503
    `POLICY_NOT_CONFIGURED` are definite; 403, 408, 429 and 5xx keep it unknown. Send code follows the same unknown rule
    («may or may not have been sent», same key). From send until the page shows, a deleteAccount answer is never discarded
    because the account epoch moved — a 202 that arrives is honoured. The «couldn't confirm» variant comes only after an
    epoch move, an account replaced, any 401 or refused renewal after an unknown answer, or an expiry while an unknown
    deletion of the same account is open. A first-press 401 (nothing unknown before it, epoch unchanged) was refused at
    authentication and takes the account commands' path: a refused renewal signs every tab out, a 401 after a good renewal
    is «not deleted» with its id. The unknown deletion stays open until a definite answer, an outcome, a deliberate log out
    or the tab's account changing to another; an expiry that arrives while the deletion is in flight is held back and, when
    the send ends with no outcome (202 `FAILED`, a definite refusal, nothing sent), handed back to the ordinary expiry path.
  - `policyReady: false` → «Taska can't delete accounts yet» before any blocker, and 503 `POLICY_NOT_CONFIGURED` on either
    command the same way (contracts §10).
  - Retention words follow ES_V1 literally: active copies within 30 days; backups deleted within 35 days **of being made**
    (A159: a backup taken late still holds the profile); invoices and payment records and anything under a legal hold are
    kept separately and are not deleted with the account; they are released only after Taska verifies who is asking.
  - The account-scope door `/delete-account` (from `/companies`) runs the same three calls with the account session, so a
    reader with no company, or only suspended or closed ones, can reach deletion (WEB_ACCOUNT has no company gate; D249).
  - Sibling tabs reach `/login` through the existing session channel and its «Your session expired» note; no signal says why.
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`; the server record goes to `taska.mockServer.v7` for
  the new seed (v6 on its own branch; main had reached v6 with TAS-524 by the 2026-12-01 merge train); the TAS-527 accounts store `taska.mockAccounts.v1` gains `deleted` and a challenge `purpose`, tolerant of old
  records):
  - Who blocks: the owner of a company in any lifecycle but DELETED (A156); the only ACTIVE TENANT_ADMIN of a non-DELETED
    company. Ids in (createdAt, id) order, a sample of at most 1000, `hasMore` when either list exceeds it.
  - Both commands re-check: owner → 409 `OWNER_MEMBERSHIP_PROTECTED` first, then 409 `LAST_ADMIN`; a blocker 409 leaves the
    challenge open.
  - Policy: provisioned unless the hook `accountDeletionPolicyReady: false` (then `policyReady: false` and 503
    `POLICY_NOT_CONFIGURED` on both commands); `accountDeletionAllowed: false` gives `allowed: false` with zero counts — the
    only way to reach that state.
  - Channel: EMAIL to the account's own address (mailbox kind `ACCOUNT_DELETION_CODE`); TELEGRAM → 409 `INVALID_STATE`
    always; any other value → 400 violation on `channel`.
  - Codes: wrong → 400 violation `code` `MISMATCH`; the fifth wrong code or one past 10 minutes → 422 `CONFIRMATION_EXPIRED`;
    unknown, used, superseded or another purpose's challenge → 404 `RESOURCE_NOT_FOUND`; `confirmed !== true` → 400 violation
    on `confirmed`. A challenge stores its purpose; one without a purpose reads as `CHANGE_EMAIL`; a new challenge
    supersedes only its own purpose — a TAS-527 email code never deletes, a deletion code never changes the email.
  - Order on deleteAccount: session (with `refuseNext`), key and receipt, body, policy, challenge, code, blockers. On the
    challenge: body, policy, blockers, then the channel.
  - 202 `{id, type: "deleteAccount", state: "PENDING", createdAt = updatedAt}`; no later state anywhere. At the 202 the
    account is tombstoned and every session revoked, so a same-key replay is 401 `TOKEN_REVOKED` (the session is checked
    before the receipt).
  - The tombstone: ACTIVE and SUSPENDED memberships end as a removal does (seat freed, company sessions, invitations sent,
    project rows, assignments); pending invitations sent by or to the account revoked; TAS-527's password, links and
    challenges closed; the store user turns `BLOCKED` (out of the directory) and its address becomes
    `deleted-{id}@tombstone.invalid`, so the old address signs in as an unknown one and sign-up may reuse it; companies,
    projects, issues and comments stay; the old name in history is the mock's, not the server's (TAS-529).
  - Fixtures: Dana Novak (`dana@example.com`, companies build only), a MEMBER of Pied Piper (paid Team plan, owner and only
    admin Mark, one project PIP with one issue assigned to Dana) — the one seeded account that can delete with a company;
    Nina (no companies) deletes from `/delete-account`; Anna stays blocked. `refuseNext`, `delayMs`, `loseAnswer` on all three.
- **Turning the flag on** needs TAS-461 and TAS-494 deployed, A151, A153, A154 and A160 answered, and TAS-529 (PR #140)
  merged for «shown as from a deleted user». Probe: the read for an owner, a
  last admin and a plain member; a wrong, an expired and an email-change code refused; a same-key replay after a lost answer;
  sessions dead in every tab and company after the 202; the address reusable for sign-up.
- **Removal:** delete with the flag, after the probe. Asks A150–A153 and A155–A159 on TAS-461 (comment 15119), A154 on TAS-494
  (comment 15120), A160 on TAS-461 (comment 15605, from api-contract-guard's build review).

### TAS-526: Taska Admin signs in on the classic session only

> **At develop `38459ba2` (TAS-592):** in the web-session build the platform reads carry `X-Admin-Scope: PLATFORM` and Block/Unblock go through `changeGlobalAccount` (DESIGN §4.59 R12, «TAS-592»); sign-out ends the web session on the server (R3).

- **Endpoints:** `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `GET /api/v1/users/me`, and every
  `/api/v1/readonly/*` and `/api/v1/admin/*` route the console calls (all in `openapi.yml` at the vendored `55021b13`;
  none changed at develop `4f9fec13`, which adds only `/tenants/{tenantId}/invitations`).
- **Contract:** the B2B blueprint (`docs/contract/b2b/contracts.md` §2–3) has the old `/auth/login` delegate to
  `/auth/web-sessions` or refuse, and gives a GLOBAL_ADMIN a session only after an emailed code (`ADMIN_EMAIL_MFA`).
- **Observed** (api-contract-guard, develop `4f9fec13`, stand probed 2026-12-09 without a token — rid
  `9f80f2c2-8360-4d54-845a-130592f414d2`): the stand is classic, and classic `/auth/login` gives a GLOBAL_ADMIN tokens that
  `/readonly` and `/admin` accept. `POST /auth/web-sessions` and the MFA routes exist only in backend PR #362 (TAS-328).
  Read in code, not probed: with `taska.rpc.context.enabled=true` a classic token gets 401 on every protected route; with
  #362 and `TASKA_B2B_SESSIONS_ENABLED=true`, a GLOBAL_ADMIN's classic login, refresh and validation get 403
  `PERMISSION_DENIED`, `details.code` `MFA_REQUIRED`. Probed by the owner on 2026-12-09 with a real GLOBAL_ADMIN signed
  in to Taska Admin on the stand: 200 from `GET /users/me`, `GET /readonly/catalog`, a `GET /readonly/{service}/{table}`
  read, `GET /readonly/auth/users`, `GET /readonly/outbox/problematic-summary` and `GET /readonly/audit-entries` (request
  ids not kept). No `/admin/*` write was probed.
- **The UI instead:** `src/admin/adminApi.ts` is a classic `RestTaskaApi` (`tenancy: false`) on `taska.admin.accessToken` /
  `taska.admin.refreshToken`, whatever `VITE_TASKA_TENANTS` says. It works exactly as long as the stand accepts a classic
  GLOBAL_ADMIN session, and synthesises nothing. After TAS-561 with #362 deployed, the sign-in form prints the 403 and its
  request id and stores nothing; without #362, sign-in answers 200 and the first read ends in «Your session expired».
  **Compensation: none.** Not a regression: since TAS-526's second PR the product has no console in either build (the
  companies build never had one, see «TAS-500»). Its old `/admin[/…]` addresses only replace the page with the same route
  in Taska Admin, query kept, outside the product's session guard and with no request (`src/screens/OpenTaskaAdminScreen.tsx`).
  The product's one remaining way in is the Members dialog's «Taska Admin › Users» link, shown only when `GET /users/me`
  states `GLOBAL_ADMIN`.
- **Removal:** TAS-328 (PR #362) is merged and deployed (`b2f5317b`, stand at `13e240d2`), and
  [TAS-510](https://jira.ozero.dev/browse/TAS-510) built the frontend half: with the companies flag on, Taska Admin signs in on
  `POST /auth/web-sessions`, the emailed code and `/auth/web-sessions/refresh` (DESIGN §5.8 R8, entry «TAS-510»). The classic
  path stays for the flag-off build. This entry closes when the stand is native with the flag on (TAS-561, TAS-481, TAS-537)
  and the console's reads are probed there under a web session.

### TAS-528: the project's issue counter ships ahead of the gateway; permanent project deletion waits for TAS-459

- **Endpoints** (`docs/contract/b2b/b2b-openapi.yaml` at develop `758f8fc6`, unchanged for these at `43d6c89d`; none in
  `openapi.yml`): `GET /api/v1/tenants/{tenantId}/projects/{projectId}/task-quota` (getProjectTaskQuota, TENANT_PROJECT_ACL,
  `QuotaUsage` of kind TASK_LIFETIME), new; createIssue refusals as TAS-512's. Not called: permanent deletion — the blueprint
  has no operation (TAS-459 `operations: []`) and `DELETE /projects/{projectId}` is archive; split to **TAS-531** (blocked by
  TAS-459; asks A112, A113 on TAS-459, comments 14531, 14533) — built there on 2026-12-10, entry «TAS-531».
- **Backend at `43d6c89d`:** issue-service implements the read and the counter (TAS-460, `issue-service/TASK-QUOTAS.md`) in
  the `tenant-storage` profile only; no gateway route. No deletion RPC; a DB trigger closes physical deletion until TAS-459.
- **Observed (2026-11-11, no token):** task-quota 404 «No static resource» `4d7cce1c-d1d2-4001-b9f0-2eeaa8be9cc1`; guessed
  `POST …/projects/{id}/deletion` 404 `7ce11be5-1035-46cc-aab7-b1af93c0ecc5`; control `GET /projects/not-a-uuid` 401
  `61d63ed3-4a67-4557-ba73-75ae48153a52`.
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. One read for one project, only when New issue or Edit project opens.
- **What the UI assumes where the blueprint is silent — each removable:**
  - The counter never gates creation; the refusal is the create's own (contracts §8).
  - `used` is shown as sent, never incremented; after the reader's own successful create the cached counter is removed (the
    next open reads again); after a QUOTA_EXCEEDED, READ_ONLY or CAPABILITY_DISABLED refusal it is re-read once in place; never polled. Removal:
    A115 / A45 (the counter on the project's reads and in the create answer).
  - A failed re-read keeps the shown value only for an indefinite failure (no status, 408, 429, 5xx); a definite 4xx or an
    answer naming another project drops it. 429 is not retried automatically.
  - `version` and `reserved` are not read (A116).
- **Found on develop, recorded, not compensated:** the create refusals reach the gateway as 409 `INVALID_STATE` (trusted mode; legacy mode 400
  `FAILED_PRECONDITION`) with the code only in `message` (A110) — the UI shows the server's words and does not parse them; a paid company past its period gets 503
  on the read and on create (A111; read from code, not run); `GetTenantQuotas` sends a TASK_LIFETIME row (the highest counter) that the blueprint's
  `QuotaSnapshot` forbids, and Plan skips it silently (`companyPlanText.ts`, A114); the read locks the company's quota row and
  may write (A116); `projects.version` isn't on the wire (A113). Asks A110, A111, A114, A115, A116 on TAS-460 (comment 14532).
- **Create idempotency (both builds, a client fix, not a divergence):** the New issue form keeps one `Idempotency-Key` per
  draft (reused only after an indefinite answer for the same body; new after any definite answer, any edit, success). The
  gateway contract already requires the key (`openapi.yml` createIssue).
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`, no persisted change — rides main's key, `taska.mockServer.v7` at the 2026-12-01 merge train):
  `used` is the shared lifetime counter createIssue meets; a project never created in answers `"0"`; archived projects answer;
  `version` = count + 1; a non-UUID project id 400 `VALIDATION_FAILED`; read access = a project member in any role, or the
  company's admin or owner for any project, else a concealed 404 `RESOURCE_NOT_FOUND` (also for another company's project);
  refused only by the lifecycle and content-read gates (409 PAYMENT_PENDING, 409 INVALID_STATE, 403 CAPABILITY_DISABLED), never
  for OVER_QUOTA, PAYMENT_EXPIRED or a dispute; Problem titles «Project not found», «The company awaits its first payment»,
  «The key was used for another request»; createIssue checks archived before the counter, replays a key in memory (same body →
  same issue, counter unmoved; other body → 409 `IDEMPOTENCY_CONFLICT`; refusals store no receipt) and honours `refuseNext` /
  `loseAnswer`, and checks the company's restrictions before the key receipt (develop replays a succeeded key first — a
  same-key retry after a lost answer under a new READ_ONLY answers 403 on the mock, 201 on develop); hooks `refuseNext`, `delayMs`, `loseAnswer` take getProjectTaskQuota; a test-only `count: [op]` hook tallies
  calls per operation in the hooks key.
- **Turning the flag on** additionally needs TAS-460's gateway route, TAS-343, A110 and A111.
- **Removal:** delete with the flag, after the probe (47/50 shown; a create moves it; 50/50 refused with 422; a paid company
  past its period reads 200).

### TAS-529: a deleted author ships ahead of the gateway, on a proposed tombstone marker

- **Endpoints:** `GET /api/v1/issues/{issueId}` (assignee, reporter, watchers, attachments' uploader, history actor and
  participants), comments, worklogs, attachments, watchers, the board and its column page, the project context, members and
  `GET /project-stats`; blueprint `GET /tenants/{tenantId}/members`. Company Activity (proposed on TAS-523) is TAS-524's.
  Backend: TAS-496 (owner), TAS-461, TAS-477, TAS-487, TAS-494 — none started at develop `43d6c89d`.
- **Observed (2026-11-11 10:23Z, no token):** `GET /account/deletion-prerequisites` 404 «No static resource»
  `77792e61-4160-44a1-9c79-36564ca6df68`; `GET /admin/accounts/not-a-uuid` 404 `050aa888-26a4-40c9-ab13-828399683e49`; `GET
  /tenants/not-a-uuid/members` 404 `4ac1cfcd-7a40-430a-a8f6-a0b51075b95e`; control `GET /projects` 401
  `e4502ec0-bf8f-4902-a548-7bcba3d904b6`. The deployed `/v3/api-docs` has no `DELETED`; develop has no `DELETED` in proto
  `UserStatus` and no `deleted_at` on `auth.users`.
- **The contract is silent:** no person DTO carries a deletion marker; the backend's documents fix only the display
  («Удалённый пользователь», contracts §10). A tombstone left out of `GetUserDetailsByIds` would arrive as today's «not named»
  spellings (`""`, `null`, absent, `author: null`) — the auth-service-down case (see the «unnamed person» entry, #2, below;
  this rule keeps it «Unknown»).
- **What the UI does:** reads a proposed `deleted === true` on `UserSummaryDto`, `NullableUserSummaryDto`, `BoardUserDto`,
  `IssueWatcherResponseDto`, `ProjectMemberDetailsDto` and `Membership`; such a person is «Deleted user» with a neutral avatar
  (DESIGN §4.4) — no name, email, avatar or colour from the wire or any cache, `personFor` skips the member list; a blank or
  absent name stays «Unknown» and is never read as deleted; no string comparison, no polling, no per-id read, no directory
  filter; deleted rows offer no controls (a presentation choice: the contract defines no refusal; develop's project-member and
  watcher routes would accept such writes). **The board remembers a mark:** an id a board read marks stays «Deleted user» for the screen's life, across project switches, and wins over any older cached read that still names the person — this rests on deletion being final and an id never being reused (`target-data-model.md:36`, contracts §10 / README:19), so A120 must state that the mark never returns to `false`; the mock's hook unmarks on removal only as a test convenience, seen after a remount. **Not behind a flag:** the REST mappers read the mark in both builds, and no
  gateway sends it yet — the day A120 ships, today's build shows «Deleted user» too; only the mock marks anyone, and only in
  the companies build. Three changes ship in today's build already: the panel's current assignee outside the member list is
  one active, disabled chip after «None» (with the mark «Deleted user»; unmarked, the name the server's summary gives, or
  «Unknown» when it names nobody); the reporter's unnamed avatar is labelled «Unknown»; assignee
  chips are `aria-pressed` with a decorative avatar (no duplicated name).
- **Compensation: none.** The mock's marks and fixtures are behind `VITE_TASKA_TENANTS`; the reading of the mark is not
  (see above).
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts` / `MockTaskaApi.ts`; `taska.mockServer.v8` since the
  2026-12-01 merge train, because the seed persists the tombstone's REMOVED Initech membership a v7 record lacks; an account
  deleted through TAS-508's «Delete account» is drawn as deleted too; the company activity log keeps a name as it was
  written — whether the backend's audit keeps it is ask A125): the static tombstone `MOCK_DELETED_ACCOUNT_ID` (never in `users`, never named, its Initech membership
  REMOVED) is the reporter, a comment and a work log author, an attachment's uploader, a history actor and an ASSIGNED
  participant on Initech's HLP-3, beside an «Unknown»; the wire is `{id, deleted: true, displayName: "Deleted user",
  avatarUrl: null}`, never an email (field name and string invented, A120, A121). The hook `deletedAccounts: [{userId,
  cleanup}]` marks a seeded account at read time: `cleanup: true` (default) runs the existing removal once (after the
  cleanup), `cleanup: false` runs nothing (the window: still assignee, watcher, project member and ACTIVE company member). The
  directory never finds a deleted account. In the window, inviting a marked account's former email answers 409 «This email
  belongs to a member of the tenant» (invented; the contract is silent, A122/A124). Under A122's preferred option the server would omit a deleted account's company
  membership, so the window's company row may not exist on REST.
- **Removed by:** A120 (field, TAS-496), A121 (English string), A122 (Membership), A123 (directory statement); A124 (cleanup of
  assignments and watchers, refusals), A125 (audit snapshots), A126 (Activity proposal) on TAS-496 (comment 14540). If the
  backend names the field differently, each mapper changes in one place.

### TAS-620 · Owner request for a full subscription refund

The gateway contract at backend develop `a5afe23b` supersedes the invoice and request limitations recorded
under TAS-514 and TAS-516 below: `listRefunds` filters by `invoiceId`, and a refund names its invoice. The UI uses `requestFullSubscriptionRefund` with the paid invoice's `invoiceId`,
`reasonCode` (BILLING_ERROR, SERVICE_FAILURE or MANDATORY), `reason` and `confirmed: true`. The server
determines the refundable balance. Financial READ_ONLY still permits the owner to make this request.

Retry an uncertain command with the original UUID Idempotency-Key and identical body. A 201 can replay
an earlier receipt or identify a request already active for the invoice under a different key. Refresh
`listRefunds` for current state. Only match the company's own SUBSCRIPTION_FULL entries for this invoice.
Keep overpayment returns in the general history. No administrative action or actual payment is part of this flow.

`RefundRequestDto.reason` states only a length of 1 to 1000, while billing-service (`SubscriptionRefunds.text()`)
refuses any control character with `VALIDATION_FAILED`. The form turns line breaks and tabs into spaces and names any
other such character at the field; the mock refuses them like the server. Read in code, not measured on a stand.
Removed by stating the rule in the contract (BACKLOG «Left by the review of #187»).

**Mock storage boundary.** The owner form never persists the free-text reason. The synthetic server
retains a digest for idempotency and keeps the original text only in memory. A fresh mock instance
returns an empty string for that field when it cannot recover the original. The UI displays the public
reason code. This local limitation does not change the gateway payload or the live refund record.

### TAS-516: disputes and the refund history ship ahead of the gateway, read-only, on the B2B blueprint

- **Endpoints** (blueprint at develop `43d6c89d`, none in `openapi.yml`): `GET …/billing/disputes` (listDisputes, new,
  owner only, all pages); `GET …/billing/refunds` now also read for `submittedAt`. Not called:
  `requestFullSubscriptionRefund`, `getRefund`, `listSubscriptionPeriods`, every admin dispute and refund route.
  Backend: TAS-358 and TAS-490 are docs only; develop has no refund or dispute table, proto or RPC; nothing writes
  `PAYMENT_DISPUTE` (it is only preserved, `EntitlementStore.java:221-245`); revocation exists
  (`SubscriptionStore.java:513-570`).
- **Observed (2026-11-11 ~06:32Z, no token, `not-a-uuid`):** 404 «No static resource» — GET refunds
  `623c3ab3-e190-47eb-9a00-1cbdd210733a`, GET refunds/{id} `2bcad1a8-1057-4702-9df3-eb434f1d2442`, POST refunds
  `13a0af7a-1170-4c2e-92f0-292d3a4aad8d`, GET disputes `e473b4a3-1c92-4d43-8546-35ee6d1b98ea`, GET periods
  `15ee5115-b8ed-4dfb-ba7d-78f4d6ca6f8c`; control `GET /projects` 401 `fea0edcd-8dc7-4f21-ad47-9af0166365d5`.
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`.
- **Not delivered, because the owner has no honest input:** the owner's refund request (the story's How 1, acceptance
  «creates» and «no duplicate»). `requestFullSubscriptionRefund` needs a `paymentId` no owner-readable schema carries,
  and «by payment» is ill-defined for an invoice paid by several facts (refunding one would refund part of the fee,
  D228). No form, control or sentence is drawn. Removal: A83 + A89 + A90 (TAS-358).
- **What the UI assumes where the blueprint is silent — each removable:**
  - Disputes are PSP-only (every outcome rule names a PSP confirmation; `Dispute` has no method) — A91.
  - Outcome wording without an invoice or an amount: «Disputed payment» (A91).
  - «A paid plan for {Company} now needs a new full payment» from `PAYMENT_EXPIRED` after a LOST_PARTIAL_COVERAGE_REVOKED —
    the wire cannot tell a revoked period from an ended one (A92); payment is never said to be the only way back (Free,
    D209–D211).
  - No requester and no reason text in the history (A94); bank crediting said once, with no number (A95).
  - A refund's `decidedAt` and `submittedAt` persist into later states, each read from its own field only (A87, A96).
  - Disputes drawn newest first; the blueprint's §7 says ascending (A87). +1 read on Billing (A75).
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`, `taska.mockServer.v15` since the 2026-12-01 merge train — v9 on its own branch; every mock session is
  signed out once; no displayed mock string reaches the REST bundle, checked by hand on both REST builds; the only hits
  are keys of the `MOCK_*_IDS` id maps):
  - **Fixtures:** one new seeded company, Soylent Corp (Tom owner, Priya TENANT_ADMIN, Team v2, PSP, project FOOD «Food
    supply»), created 49 days before the seed; invoices 00951 (previous period, ended) and 00952 (current, ends in ~12
    days) without moving `invoiceSeq`; a WON dispute on 00951's payment, an OPEN one on 00952's (sets
    `PAYMENT_DISPUTE`), autopay DISABLED; one SUBSCRIPTION_FULL PSP refund REJECTED BILLING_ERROR with `decidedAt`.
    Umbrella, Stark, Cyberdyne and Northwind are not changed by the seed.
  - **Payment facts and periods**, never on the wire: one fact per settled invoice for its whole allocation, however
    many receipts made it up (seeded only for Cyberdyne 00902 and Soylent 00951/00952; other seeded PAID invoices have
    none, so the new hooks ignore them); each grants a 30-day period ending at the `paidThrough` its settlement set; a
    NEXT_PERIOD change grants its period at the boundary.
  - **Hooks:** `disputeOpen` (optional starting state; PSP only — a WIRE payment is ignored), `disputeReview`,
    `disputeOutcome`, `subscriptionRefund`, `refundEvidence`, `refundState` (L07's chain only: REQUESTED → APPROVED |
    REJECTED; APPROVED → SUBMITTING; SUBMITTING → CONFIRMED | UNKNOWN | FAILED; UNKNOWN → CONFIRMED | FAILED; acts on
    SUBSCRIPTION_FULL refunds; unallocated returns still move through `refundProgress`).
  - **Taska requests SUBSCRIPTION_FULL on the owner's behalf** (the only way one exists on the mock): BILLING_ERROR,
    SERVICE_FAILURE or MANDATORY only; refused under an open dispute on that payment or with an active or confirmed
    refund of it; allowed again after REJECTED or FAILED. WIRE: `feeBearer` TASKA, SLA only after `refundEvidence`; PSP:
    no fee bearer, no SLA.
  - **Disputes:** `confirmedMoneyFactId` a random uuid on LOST_*. `disputeOpen` turns autopay off even when the payment
    is not the current coverage; `PAYMENT_DISPUTE` is set only while an open dispute's payment backs the current granted
    period, re-evaluated on every read (so it lifts when that period ends with the dispute still open); the legacy
    `paymentDispute` hook stays restriction-only.
  - **Revocation** (a lost dispute, or a confirmed full refund): `paidThrough` becomes the latest end among started
    granted periods — kept in the past as on develop (`SubscriptionStore.java:623-627`), dropped with none —, and a past
    or absent end sets `PAYMENT_EXPIRED`; autopay DISABLED and `renewalCancelled` true (A93); versions move; the invoice
    stays PAID; no refund is made. Simplification: an already-paid future period (early renewal) is ignored by the
    fallback and never starts later on the mock.
  - `listDisputes`: owner only (403 `OWNER_REQUIRED` for TENANT_ADMIN and MEMBER), never refused by a restriction, 409
    while PROVISIONING, `limit` 1–100 (default 50), cursor bound to reader and company, order `(openedAt, id)`
    ascending; `refuseNext`, `delayMs` and `loseAnswer` accept it.
  - **TAS-514 leftovers fixed here:** on-time money that reaches the total pays an invoice even when confirmed after
    expiry; under `holdExpiry` matched money is sent back before a late full payment settles (A97).
- **Turning the flag on** additionally needs TAS-358 and TAS-490 behind gateway routes, A83 and A89–A91 answered, and
  the gateway contract re-vendored.
- **Removal:** with the flag, after a stand probe — a NEEDS_REVIEW dispute keeps the company read-only; a
  LOST_PARTIAL_COVERAGE_REVOKED leaves no coverage and says a new payment is needed; a WON keeps the remainder with
  autopay off; a non-owner's `listDisputes` is 403.

### TAS-619 · Buyer details for future invoices (TAS-514, A77)

The gateway at `a5afe23b` implements TAS-356. GET and PUT on `/api/v1/tenants/{tenantId}/billing/profile` work
on the current buyer. An issued invoice and its PDF keep the details at the time of issue. The product keeps
the existing owner-only Billing entry point. The gateway independently authorizes access to the tenant.
The mock profile also permits an MFA-verified administrative session scoped to that company. The ordinary
company administrator role alone does not grant access. Newly issued mock invoices copy the buyer at issue time.

TAS-635 aligns the mock's buyer selection with `BillingProfiles.bind` at `a5afe23b`. A new paid company and a
paid plan change still issue invoices inside the mock command (A53 and A62 below). The public commands have no
buyer field. A paid creation test can supply an explicit buyer to the internal first-invoice command through
`initialInvoiceBuyer`. A paid change that issues an invoice requires a saved buyer. Without a permitted source,
the mock returns `BILLING_PROFILE_REQUIRED` before applying the command. A stale profile version or a different
buyer alongside a saved one gives `VERSION_CONFLICT`. Only a profile at version zero can use a buyer supplied
instead of a saved one. Existing fixture invoices keep their historical snapshots. These mock outcomes do not
establish how the deployed gateway handles creation or a plan change.

The profile may have no buyer even at a positive version after a transfer. PUT uses the quoted GET version and
a UUID idempotency key. A repeat with the original content and key can return the original result. A new
decision uses a fresh version and key. `policyUnavailable` concerns market options. A saved address is not proof
that a particular payment method will be offered for the next invoice.

At `a5afe23b`, billing-service's `BillingProfiles` can refuse either operation with
`OWNERSHIP_TRANSFER_PENDING` during a transfer. The gateway's pinned `ErrorCodeDto` does not list that
name. The UI recognises the service code on both operations. Removed by adding the code to `ErrorCodeDto` and to the
409 of both operations (contract only, see BACKLOG «Left by the review of #186»). A78 concerns changing an invoice's payment method. These are
contract and code checks. A shared environment has not been verified for this change.

### TAS-514: original wire invoice, document and refund checks (2026-11-11)

The following notes describe the November baseline. TAS-619 above supersedes its A77 limitation.

- **Endpoints** (blueprint at develop `43d6c89d`, none in `openapi.yml`): `GET …/billing/invoices/{invoiceId}` now read
  whole (buyer, seller, lines, FX, `wireInstructions`); `GET …/billing/invoices/{invoiceId}/document` (PDF, authenticated
  proxy); `GET …/billing/refunds`. Gateway route `GET …/tenants/{tenantId}/capabilities` (deployed on the stand; missing
  from the vendored `openapi.yml` at `758f8fc6`), read for `WIRE_RECONCILIATION_TARGET_SECONDS` only. Not called:
  `createInvoice`, `getRefund`, `requestFullSubscriptionRefund`, `listSubscriptionPeriods`, every admin wire and refund
  route. Backend: TAS-356 (billing profile) has no operation; TAS-357, 358, 482, 484, 486 docs only; develop's owner
  `createInvoice` resolves PLAN_CHANGE only (INITIAL and RENEWAL 503).
- **Observed (2026-11-11 ~04:22Z, no token, `not-a-uuid`):** 404 «No static resource» — document
  `03ef36a4-9fc6-4cdc-87fa-8ed2fd67dae0`, refunds `312f13a8-ed42-48e8-8634-3ab2619d36e2`, admin wire-receipts
  `03578dc3-62c1-4973-960d-4aca54446c25`, `…/billing/profile` `9354d6e1-7b7c-4139-a9db-c044cefba398`, invoices
  `abd91f5c-b8aa-4e5e-874d-204d19629d71`; capabilities 400 `INVALID_ARGUMENT` (path validation reached — deployed;
  `requestId` null); control `GET /projects` 401 `d2d4bc03-3cf1-405c-a53f-3c5f69df4c74`.
- **Compensation: one, small.** Behind `VITE_TASKA_TENANTS`. The never-opened card reads every refund page and keeps
  only LATE_FIRST_PAYMENT ones on the client, because `listRefunds` has no filter (+1 read, decision 7). Removal: a
  `?invoiceId=` (A81) or `?reasonCode=` filter.
- **At the time of TAS-514** the buyer profile was missing (A77, now covered by TAS-619). «Pay by bank transfer instead» on a PSP
  invoice is not offered either: another method for the same obligation silently returns the existing invoice on
  develop, and checkout is PSP only. Removal: A78.
- **What the UI assumes where the blueprint is silent — each removable:**
  - A WIRE invoice exists only when the server issued it as WIRE; bank details are kept only all five, WIRE + EUR, and
    shown only while OPEN or PARTIALLY_PAID with `remaining` > 0 — by server state, even past `dueAt`, because on develop
    nothing expires an invoice (A85).
  - «Received» is `matchedUnallocated` (an admin-matched partial), never «arrived»: the owner reads no receipt (A80).
  - The reconciliation target is one static sentence from capabilities, with no start time, countdown or 24 h fallback
    (A80 freezes it per receipt).
  - A document's availability is learnt from the refusal; the file name is «{number}.pdf» unless a readable
    `Content-Disposition` gives one (A79).
  - Refunds are a separate list in Billing; no refund is tied to an invoice (A81). `sendDueAt` is drawn only for
    REQUESTED / APPROVED WIRE refunds as «Taska aims to send it by {date}», never as arrival. UNKNOWN reads «Taska is
    checking whether it went through».
  - A bank-paid month's start date is not shown (A82); the tax rate is not drawn, only label and amount (A84); the
    replacement of an invoice is found by scanning the list (A86); a closed creation's refund is invisible, its session
    being refused (A2 extended); late PLAN_CHANGE money has no sentence (A88).
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`, `taska.mockServer.v14` since the 2026-12-01 merge train — v8 on its own branch; every mock session is
  signed out once; no displayed mock string reaches the REST bundle — checked by hand, by string search of REST builds,
  at 21cb447, e3b91de and 3cd2159 (the only hits are the keys of the existing `MOCK_*_IDS` id maps); nothing in `npm run
  check` guards it):
  - **Fixtures:** one new seeded company, Cyberdyne Systems (Tom owner, Priya TENANT_ADMIN, project SKY, Team v2,
    autopay DISABLED, paid through +4 days), whose stored invoice method is WIRE (`invoiceMethod`, never on the wire).
    Umbrella and Stark are not reseeded. Its invoices TSK-2026-00901…00904 are their own series (TAS-515's e2e expects
    the next issued number to be 01009): 00901 a late INITIAL, EXPIRED; 00902 its replacement, PAID, three lines; 00903 a
    VOID PSP PLAN_CHANGE in USD with a VAT line and an FX quote («Mock FX desk», rate `1.0832`); 00904 an OPEN WIRE
    RENEWAL. Seeded history: two receipts and one CONFIRMED LATE_FIRST_PAYMENT refund.
  - **Snapshots** are stored at issuance and served as stored (a rename or a transfer no longer rewrites old invoices).
    Buyer — the company name at issuance with a placeholder Madrid address and `billing@example.com` (Cyberdyne's own
    `accounts@cyberdyne.example`, tax ID `XX-CYB-0001`); seller «Taska Mock S.L. (test only)», registration `MOCK-0000`,
    tax ID `XX-MOCK-0000`; one line «{plan} plan» unless the fixture says otherwise.
  - **Bank details** invalid by construction: IBAN `XX00MOCK0000000000000000` (country `XX`, check digits 00, fails
    mod-97), BIC «MOCKESM0XXX», bank «Mock Bank», reference `TASKA-{number}` (≠ the number); a `wireDetailsVariant:
    "long"` hook gives a 200-character beneficiary and a 140-character reference.
  - **Issuing:** `changeSubscriptionPlan` issues with the request's `paymentMethod`; `issueMethod` takes a `"*"` key so a
    new creation's INITIAL can be WIRE. A WIRE INITIAL is due at the earlier of issue + 7 days and the deadline, a
    replacement at the earlier of now + 7 days and the deadline.
  - **Matching** happens at confirm time, not at record time. Invisible outcomes (the receipt stays unconfirmed): a late
    plan change, a late renewal of a blocked or inactive company, DAY precision on the due day, another company's
    invoice, a non-WIRE, VOID or DRAFT invoice, a currency mismatch, a company DELETED or DELETING at any time, an
    unknown invoice. Money matched to an invoice that then expires is marked return-required on the receipt at expiry
    and never combines with money that arrived after the due date (D246, L06.4–5; fix round 1 — it used to vanish when a
    late full payment settled the expired invoice; A97). **A simplification at TAS-514, fixed in TAS-516 (`f58b228`):** money that
    arrived by the due date and reaches the total pays the invoice even when confirmed after expiry (B09,
    `ai-business-spec.md:202`, `:247`), unless its return has started; under `holdExpiry`, matched money is sent back
    before a late full payment settles. A late partial renewal returns INCOMPLETE_BANK_PAYMENT; money for a PAID invoice, or for the first invoice
    of a company that has since opened, is DUPLICATE_PAYMENT; D216 applies only when the money arrived no later than the
    earlier of due and deadline. PARTIALLY_PAID invoices also expire at `dueAt`; `holdExpiry` stops that (develop's real
    behaviour, A85).
  - **Refunds:** one per receipt, REQUESTED, WIRE, fee borne by TASKA, the reason following the outcome; no INCOMPLETE
    return while the invoice is still open. `decidedAt` set on APPROVED / REJECTED, `submittedAt` on SUBMITTING only after
    evidence; CONFIRMED and REJECTED are terminal; CONFIRMED lowers `matchedUnallocated` and recomputes `remaining`. SLA:
    5 business dates Mon–Fri in UTC, no holidays, calendar `MOCK-ES-BANKING` / `mock-2026-1`, digest all zeros.
    `listRefunds` orders by `requestedAt` desc, then id desc.
  - **Capabilities.** The mock defaults to 86400 seconds for `WIRE_RECONCILIATION_TARGET_SECONDS`
    and 2592000 for `UNPAID_CREATION_WINDOW_SECONDS`. The `reconciliationTargetSeconds` hook overrides
    the target and `null` omits it. The response includes the export decision and expires after 30 seconds.
    `policyVersion` is a fixture. For TAS-530, `flagVersion` is an opaque digest of the mock flag registry.
    Changes to flag values or versions invalidate it. It cannot be compared to the gateway's digest.
  - **Document:** `application/pdf`, no `Content-Disposition`, a one-page PDF marked «MOCK — not a tax document»; DRAFT
    404; a `documentOff` hook gives 503 POLICY_NOT_CONFIGURED, `documentType` swaps the content type.
- **Turning the flag on** additionally needs TAS-357, 358 and 482 behind a gateway REST route, asks A78, A79 and A80
  answered, and the vendored gateway contract re-vendored (capabilities). A97 (money
  matched to an invoice that expires: RETURN_REQUIRED at expiry, never combined with money that arrived after the due
  date; money that arrived by the due date and reaches the total pays the invoice even if confirmed after expiry, unless
  its return has started — that case is open; D247 needs a fresh full payment; the late remainder returned as
  INCOMPLETE_BANK_PAYMENT) is a doc ask on TAS-357. A79 also covers
  `Cache-Control: private, no-store` on the document (the client now sends `cache: "no-store"` too) and `X-Request-Id`
  / `Content-Disposition` exposed to CORS.
- **Removal:** with the flag, after a stand probe — a partial transfer → expiry → a return; 25 against 20 → 20 covered and
  a return of 5; a late first payment → a replacement invoice and a return; a late renewal → a month from confirmation; a
  non-owner's download 403.

### TAS-515: plan change, renewal and automatic payments ship ahead of the gateway, on the B2B blueprint

- **Endpoints** (blueprint at develop `43d6c89d`, none in `openapi.yml`): `POST …/billing/plan-changes`
  (changeSubscriptionPlan, `Idempotency-Key`, `If-Match` = `Subscription.version`, body `{planVersionId, currency,
  paymentMethod: PSP, confirmed: true}`); `PUT` / `DELETE …/billing/renewal-cancellation` (cancel / resume); `PUT
  …/billing/autopay` with `consent: false` only. Reused: `getSubscription`, `getEntitlement`, `getTenantQuotas`,
  `listBillingPlans`, TAS-513's invoice and checkout routes. Not called: `listSubscriptionPeriods`, `createInvoice`,
  `getTenantCapabilities`. Backend: TAS-354 merged as gRPC only (`29e8950d`); TAS-355 not started; no gateway route.
- **Observed (2026-11-11 ~00:45Z, no token, `tenants/not-a-uuid/…`):** 404 «No static resource» — subscription
  `86890838-6f2b-4b08-bcf3-a80c0044b6a4`, periods `04cc7a23-4306-4fbf-bcac-948d00f9fcf0`, POST plan-changes
  `63ede7e0-265d-4da7-a61f-c5cbda4dfb79`, PUT renewal-cancellation `aab34deb-573c-4de2-99a3-03fbe52fbb4b`, DELETE
  renewal-cancellation `48991c4a-f660-4aa8-b6b4-13e202f8540e`, PUT autopay `9b9f4d57-0c19-45d3-b151-089752458586`;
  `GET …/capabilities` 400 `INVALID_ARGUMENT` with `requestId: null` (deployed); control `GET /projects` 401
  (`26459a85-1d4d-4d49-91d7-d6bcac85f425`).
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`.
- **What the UI assumes where the blueprint is silent — each removable:**
  - `If-Match` for all four commands is `Subscription.version`, never `AutopayMandate.version`; a retry sends the same
    key, `If-Match` and body; 412 re-reads and needs a new press. Removal: A71 (`x-version-source` on change, cancel,
    resume).
  - No quote: before confirming, the UI branches only on a FREE target and on the company having no `paidThrough` (or
    PAYMENT_EXPIRED); paid → paid is a neutral sentence; the effect and date are drawn only from the answer. Removal:
    A61.
  - The PLAN_CHANGE invoice is followed only when `PlanChange.invoiceId` is present (develop never sets it); otherwise
    «There's no invoice for this change yet», no Pay. Removal: A62 (with A53, TAS-356).
  - An AFTER_PAYMENT change is shown only in the session that made it; after a reload nothing. The in-session row is
    cleared by a heuristic: a subscription re-read after the acceptance with another version **and** a
    `scheduledPlanVersionId` (a NEXT_PERIOD selection superseded it — an AFTER_PAYMENT selection nulls the schedule,
    SPC 315-340), or an entitlement with another version **and** another plan (a FREE move elsewhere), or a subscription with another
    version **and** another `paidThrough` (a re-buy of the current plan settled). On develop two more writers move
    `paidThrough` while an AFTER_PAYMENT change is pending — coverage revoked on a full refund or final chargeback
    (`SubscriptionStore.java:539`) and a paid future period starting (`:596-603`) — so the row can go early, as after a
    reload. A withdrawal or another AFTER_PAYMENT change made in another tab stays invisible. Removal: A63.
  - Whether a scheduled change is already paid is not on the wire. Withdrawing it (choosing the current plan) is
    worded «…dropped — unless it's already paid for; then it still starts on that date.» and the result is read from
    the re-read subscription. On develop a paid NEXT_PERIOD change cannot be withdrawn: `applied()` keeps the schedule
    and choosing the current plan is an IMMEDIATE no-op (SPC 221); a later AFTER_PAYMENT selection nulls the schedule
    but leaves the granted future period, and on its settlement `window()` supersedes every GRANTED period — the paid
    future period is forfeited without a refund. Removal: A76 (409 or a defined refund path, and a «paid» marker; A63's
    `state`).
  - Cancelling renewal does not cancel a scheduled change; a paid one still starts at the boundary (develop reads the
    renewal flags only in `RenewalCalendar.java:44-73`). With a schedule the copy speaks of «its last paid period», not a
    date. Removal: A66 extended (decide whether cancelling drops an unpaid schedule).
  - The PLAN_CHANGE invoice page reads `getEntitlement` once more (owner, `purpose = PLAN_CHANGE`, usually cached) for
    «… is now on {plan}» and «Until {plan} starts…». Removal: A75 extended to the invoice page, or A43's plan snapshot.
  - `scheduledPlanVersionId` / `scheduledEffectiveAt` are read as the owner's own NEXT_PERIOD change. Removal: A64.
  - Withdrawal of a scheduled change and re-buying under PAYMENT_EXPIRED both go through choosing the current plan
    (`Subscription.planVersionId`), offered only when it equals `Entitlement.planVersionId`. Removal: A74.
  - Free is always offered and its eligibility learnt from the refusal (remembered until sign-out).
  - «Turn on» automatic payments does not exist: nothing supplies `paymentMethodId` or `termsVersion`. Removal: A67.
  - Autopay copy names no invoice kind or timing. Removal: A69.
  - Each command is followed by a subscription re-read; the answer's `subscription` is never cached.
- **Found on develop, recorded, not compensated:** a new selection leaves older-selection invoices (RENEWAL included)
  OPEN and payable while settlement denies them — money without coverage (A65, high); an open RENEWAL stays payable and
  renews after a cancel (A66); SUSPENDED survives Paid→FREE (A69); `renewal_cancelled` survives Paid→FREE (A73); a
  withdrawal 404s when the current version is no longer the latest published (A74; Umbrella on retired Team v1 shows it
  on the mock too); TAS-354 codes outside `ErrorCode` (A70); the AUTOPAY profile refuses a withdrawal under pause,
  block or dispute (A68); periods are listed newest first (contracts §7 says ascending); capabilities answers 400 with
  `requestId: null`.
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`, `taska.mockServer.v13` since the 2026-12-01 merge train — v7 on its own branch; every mock session is
  signed out once): Starter €10 and Business €40 published plans; the PLAN_CHANGE invoice issued at command time and
  returned in `invoiceId` (NEXT_PERIOD: due at `effectiveAt`); older-selection invoices VOIDed by a new selection; a
  plan change ends when its invoice expires; 30-day periods; a minimal renewal calendar (the window opens seven days before
  `paidThrough`, with renewal on and no change active. The mock timestamps a RENEWAL when it issues the invoice
  and keeps `paidThrough` as the due date); an `autopaySuspended` hook; the FREE ledger from
  the fixtures; develop's codes mapped (`INITIAL_PAYMENT_REQUIRED`, `PAID_SUBSCRIPTION_REQUIRED`,
  `PLAN_TERMS_CHANGE_REQUIRES_NOTICE`, `PLAN_SELECTION_CHANGED`, `FREE_ADMISSION_REJECTED`, `FREE_TRANSITION_PENDING`
  → 409 `INVALID_STATE`; `EXPECTED_VERSION_REQUIRED` → 428; FREE admission unavailable → 503 `DEPENDENCY_UNAVAILABLE`);
  the mandate version answered deliberately unequal to the subscription version (it starts at 41; the mandate id is
  derived from the tenant id). The Umbrella Team v1 → v2 «announcement» seed is gone, so Umbrella's seeded renewal
  01008 now renews Team v1 at €15 (due at its `paidThrough`, not after it). A withdrawal over a **paid** scheduled
  change is an IMMEDIATE no-op that keeps the schedule, as on develop — but the mock bumps `Subscription.version` there
  and develop does not. Any new selection drops a paid NEXT_PERIOD change at once on the mock; on develop its granted
  future period still starts at the boundary unless a later AFTER_PAYMENT selection settles first (`window()` then
  forfeits it), and a later NEXT_PERIOD is scheduled after the paid period (`boundary()` takes the max GRANTED end). Also invented: the AFTER_PAYMENT invoice is due 7 days after the command; cancel
  needs a current paid period and resume accepts an ended one (else 409 `INVALID_STATE`), and both move the version
  even when nothing changes (A72); a withdrawal is IMMEDIATE, drops the schedule and VOIDs the older PLAN_CHANGE invoice
  but not a RENEWAL; VOIDing an invoice expires its open checkouts; Paid → FREE also lifts PAYMENT_EXPIRED.
  Only the same FREE id without a pending change is a no-op. A different FREE plan uses the selected
  version and the same tenant binding (TAS-530). A refused FREE
  change is stored in the receipt (receipts keyed `{tenant}:{actor}:{key}`, hash over operation, `If-Match` and body);
  `setAutopayConsent` is refused `READ_ONLY` under OWNER_PAUSE, PLATFORM_BLOCK, PAYMENT_DISPUTE and
  PENDING_FIRST_PAYMENT, 403 `CAPABILITY_DISABLED` behind `autopayConsentEnabled: false`, 400 `VALIDATION_FAILED` for
  `consent: true`; `applyPlan` to a paid plan drops any schedule and to FREE goes the Paid → FREE path without spending
  an allowance; `autopaySuspended: {[tenantId]: true}` suspends a CONSENTED mandate and removing it never restores it.
  The FREE ledger stays as in the fixtures: Tom keeps his allowance (Umbrella → Free applies at once); the refusal is
  Priya on the long-named company. Fixed in the mock: PLAN_CHANGE settled like a renewal (F1), a scheduled plan applied
  without payment (F2), a dispute leaving autopay on (F7).
- **Turning the flag on** additionally needs TAS-354 and TAS-355 behind a gateway REST route, and asks A62, A63, A65,
  A70 and A76 answered; «Turn on» needs A67.
- **Removal:** with the flag, after a stand probe — Free → immediate with no Paid until; cheaper → invoice → PAID → a
  new month; dearer → scheduled → paid → switch at the date; cancel → read-only at the end; 412 from a second tab;
  a same-key replay returns the same answer.

### TAS-513: hosted checkout ships ahead of the gateway, on the B2B blueprint

- **Endpoints** (`docs/contract/b2b/b2b-openapi.yaml`, re-pinned from `758f8fc6` to develop `43d6c89d` in this story;
  none in `openapi.yml`): `GET /api/v1/tenants/{tenantId}/billing/invoices` (listInvoices), `GET …/billing/invoices/{invoiceId}`
  (getInvoice), `POST …/billing/invoices/{invoiceId}/checkout` (createCheckout, `Idempotency-Key`, body
  `{returnTarget, confirmed: true}`), `GET …/billing/checkout/{checkoutId}` (getCheckout) — all owner only. Not called:
  createInvoice (stays off `TaskaApi` until TAS-514), autopay, refunds, disputes, documents (TAS-514…516). Backend:
  TAS-348, TAS-349, TAS-337, TAS-352; open backend PR #323 (Stripe adapter, head `2371a4b6`) has no gateway route and no
  Checkout proto. Removal of the whole section: TAS-348/349 merged and deployed with a gateway REST route, then the
  flag-on PR with a stand probe.
- **Re-pin consequence, fixed here, not compensated:** `PlanVersion.kind` (FREE | PAID) is now required. `isFreePlan`
  is `kind === "FREE"`; a missing or unknown kind is not free and its price is drawn. Before it the client decided
  "free" from the price (TAS-501 A16). `MOCK_PLANS` emit `kind`.
- **Compensations, each removable:**
  1. **Static return addresses.** PR #323 ignores `returnTarget` and sends Stripe one static `success_url` /
     `cancel_url` from env (`…/billing/return`, `…/billing/cancel`), without ids; on GitHub Pages (hash routing) the
     path form is a 404. The app owns `/billing/return` and `/billing/cancel` outside `/c/{companyId}` and routes by
     its own attempt record in `localStorage` (`taska.checkout.{userId}.{tenantId}.{invoiceId}`). The stand's backend
     env must hold `https://taska.ozero.dev/#/billing/return` and `…/#/billing/cancel`. **Unverified:** whether Stripe
     keeps a `#` in `success_url` — sandbox probe before the flag-on PR. Removal: ask A54 (a per-checkout return URL
     from an allowlisted fragment-form template) on TAS-349.
  2. **No public cancel state, and on PR #323 an abandoned checkout never ends.** PR #323's
     `StripePaymentProvider.state()` / `paymentStatus()` (`:199-211`) read only `payment_status`, so a cancelled or
     expired session is still `unpaid` = PENDING; `checkout.session.expired` is rejected as `INVALID_WEBHOOK`
     (`:177-183`); the port's `State` has no EXPIRED (`PaymentProvider.java:32-37`); no `expires_at` is sent (Stripe's
     24 h default). The attempt never leaves `payment_attempts_invoice_active_uniq` (`0010-payment-attempts.sql:68`), so
     with the flag on, after any abandoned checkout **Pay never comes back**: every new key is refused and «already in
     progress» waits for an expiry that never comes. A card decline does not end it either: Stripe keeps the session
     open, DECLINED comes only from `async_payment_failed`. The client's only signals of leaving are the landing on
     `/billing/cancel` and a Back from the provider page (a `back_forward` load or a bfcache restore of the invoice page
     or the card), both stored as `leftAt` and used for wording only («You left the payment page.», «Return to payment»
     into the same checkout); a success return clears it; SUCCEEDED, UNKNOWN, FAILED, EXPIRED and PAID override it.
     The mock's EXPIRED at its 30 min TTL and FAILED on «Payment fails» are the mock's own choices, not PR #323's.
     Removal: ask A56 (sharpened, below) on TAS-349 — **required for flag-on**.
  3. **Another key on an invoice with an active checkout** is refused without a pointer to the open one: 409
     `INVALID_STATE` on the mock; on develop `PaymentAttemptStore` (`:153-181`) raises `IDEMPOTENCY_CONFLICT` for it,
     and for an invoice that is not payable (the `INSERT…SELECT` selects no row, `:151`). The client treats both codes
     alike: close the record, re-read the invoice, follow it («already in progress» while it is still payable). Compensation: the attempt record is shared across tabs
     and created under the Web Lock `taska.checkout:{tenantId}:{invoiceId}`; the loser of a race reads «already in
     progress». Browsers without Web Locks can still race two first sends; the server's unique index holds. Removal:
     ask A57. The Billing list draws `confirming` and hides Pay from this browser-only record (unless it carries
     `leftAt`), so a FAILED, expired or abandoned checkout reads `confirming` on the list until the invoice page is
     opened or the record closes (the invoice read PAID/EXPIRED/VOID, the company opened). Removal: A57 + A58 merged
     (`Invoice.activeCheckout`).
  4. **SUCCEEDED is not PAID.** A poll reads `getCheckout` and `getInvoice` (two queries, not strictly one tick).
     Removal: ask A58 (`Checkout.invoiceState`).
  5. **`redirectUrl` on `getCheckout` and the replay rule are unspecified.** «Return to payment» takes the URL from a
     fresh `getCheckout`; the mock returns it to the owner while CREATED/PENDING and unexpired, and a replayed key
     returns the checkout as it is now, with `redirectUrl` while it is open. On develop the URL is never kept
     (`PaymentAttemptStore.mark` stores state and `provider_payment_id`; `PaymentProvider.Payment` has no URL), so the
     client draws «Return to payment» only when the last checkout read carried a redirect. Removal: ask A59 —
     **required for flag-on**.
  6. **Who issues the INITIAL invoice is unspecified.** The mock issues it when a paid company is created, due at
     `creationDeadline`; the §4.37 card pays it with `returnTarget: CREATION`. No buyer form. Removal: ask A53 on
     TAS-337 (provisioning issues it, or the blueprint says the owner calls `createInvoice` — then TAS-514 builds the
     form).
  7. **`createCheckout` problem codes are unlisted.** The client keeps the attempt (same key on retry) after a lost
     answer, 5xx, 408, 429 and `DEPENDENCY_UNAVAILABLE`, and closes it after `OWNER_REQUIRED`, `INVALID_STATE`,
     `IDEMPOTENCY_CONFLICT`, `POLICY_NOT_CONFIGURED`, `CAPABILITY_DISABLED` and `READ_ONLY` (only if the record still
     holds the refused key). Removal: ask A60.
  8. **Idempotency scope** is assumed per (actor, company, operation, key); the mock scopes receipts by (actor,
     company, key) with `returnTarget` in the body hash, while develop's operation store scopes by `(tenant_id, kind,
     request_key)` with `actorId` null (contracts.md §91 says the actor is in it). Removal: ask A55.
- **What the UI assumes where the blueprint is silent:** Pay only on an OPEN PSP invoice with `remaining = total` (PR
  #323 charges `invoice.total`, and develop's `PaymentAttemptStore.accept` — the TAS-349 core — accepts only
  `state='OPEN' AND payable_until > now`); PARTIALLY_PAID and WIRE invoices show
  their state and no Pay (TAS-514). The client dropped `buyer`, `seller`, `lines`, FX and wire details from `Invoice` here;
  TAS-514 reads them (see «TAS-514»). An answer about another company, invoice or checkout is a failed read (`ForeignCompanyAnswerError`).
  Only `https:` redirect addresses are followed (the mock's own origin too). Billing is owner only in the UI although
  `listInvoices` is `OWNER_OR_ADMIN_READ`.
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`, `mockCompanies.ts`, `taska.mockServer.v12` since the
  2026-12-01 merge train — v6 on its own branch; every mock session is signed out once): Umbrella's seeded RENEWAL is OPEN at €20, issued a day before the seed and
  due 7 days after its paid-through (earlier than a real 7-day lead would issue it); a checkout lives 30 min;
  settlement is two steps, SUCCEEDED then PAID after 2.5 s; the late 3-D Secure success comes after 20 s; «Bank
  doesn't answer» stays UNKNOWN until the `resolveCheckout` hook; checkout off is the `checkoutOff` hook (503
  `POLICY_NOT_CONFIGURED`, 503 `DEPENDENCY_UNAVAILABLE`, 403 `CAPABILITY_DISABLED` with and without `reasons`); an
  invoice that is not payable answers 409 `INVALID_STATE`; `PLATFORM_BLOCK` makes createCheckout 403 `READ_ONLY`,
  reads are never refused by a restriction; an OPEN invoice expires at `dueAt` together with its open checkouts; a paid
  renewal extends the period from the current end if still ahead, else from settlement, lifts `PAYMENT_EXPIRED` and
  keeps `planVersionId`; the `firstPaymentConfirmed` hook also marks the INITIAL invoice PAID; the wire `Invoice`
  carries placeholder buyer, seller and lines the client never reads; every billing route answers 409
  `INVALID_STATE` while the company is PROVISIONING; `checkoutOff` refuses before the receipt, so a same-key replay is
  refused while it is set; a checkout moves CREATED → PENDING when its stand-in page opens (a Stripe session starts
  `unpaid`, i.e. PENDING); EXPIRED at the 30 min TTL (real: 24 h, and never, see 2) and FAILED on «Payment fails»
  (real: the session stays open). The PSP page `/mock-checkout/{token}` is keyed by
  an opaque per-checkout token only the mock server maps back, mounted only in mock builds (absent from the REST
  bundle), and its outcomes call a server-internal provider observation, not `TaskaApi`.
- **Residual risk:** a payment returned on another device has no record to route by (its state is visible from
  Billing); re-run api-contract-guard when the REST adapter meets the real gateway.
- **Turning the flag on** additionally needs TAS-348, TAS-349 and a gateway route deployed, the backend env return
  addresses above, the Stripe fragment probe, and asks A53, A54, A56 and A59 answered — A56 and A59 not as wording
  but as behaviour: an abandoned checkout must end, and an open one must hand its URL back.
- **Backend asks as sharpened at build review (api-contract-guard, 2026-11-11):** A56 — the adapter reads `status`,
  `expired` becomes a port EXPIRED → attempt CANCELLED → public EXPIRED, accept `checkout.session.expired`, send
  `expires_at = now + 30 min` (optionally an owner cancel through Stripe's `/expire`); A59 — `Payment.hostedUrl` from
  the session's `url` while open, through `coordinator.get` and the replay to the owner, never stored, and a same-key
  replay after 60 s answers without the URL, never 409; A60 — `IDEMPOTENCY_CONFLICT` only for the same key with another
  body, another active key gets A57's answer or 409 `PAYMENT_PENDING` naming the checkout, a non-payable invoice 409
  `INVALID_STATE`; A57 + A58 merged — `Invoice.activeCheckout {id, state, expiresAt}` and/or `Checkout.invoiceState`;
  A53 — provisioning issues the INITIAL invoice and names it (`initialInvoiceId`); new — `Invoice.replacedByInvoiceId`
  (the page reads the whole list only to find a replacement of an EXPIRED or VOID invoice); new — the invoice period on
  the wire (`period_starts_at` / `period_ends_at` exist in `0003-invoices.sql:21`, TAS-514); A55 — the actor in the
  idempotency scope.

### TAS-512: the company plan, usage and the explanation of restrictions ship ahead of the gateway, on the B2B blueprint

> **At develop `51aeb232` (TAS-556):** subscription, entitlement, catalogue and project task quota are in the yml. `SubscriptionDto.announcedTerms` (the catalogue's notice of new terms, TAS-483) and `currentTerms` exist — the «New terms» row and the plan-name fallback read them (owner only: the subscription read is the owner's). `PLAN_TERMS_NOTICE` and `BILLING_NOTICE` are notification types now. Tenant refusals on old data routes arrive in the legacy envelope («TAS-556», BA4) — A6 answered by that shape.

- **Endpoints** (`docs/contract/b2b/b2b-openapi.yaml`, at develop `a0499412` since TAS-537; written at `758f8fc6`; none of its B2B routes is in the gateway contract at `a0499412`):
  `GET /api/v1/tenants/{tenantId}/billing/entitlement` (getEntitlement, every member, new), `GET …/quotas`
  (getTenantQuotas, now SEAT, PROJECT and STORAGE_BYTES), `GET …/billing/subscription` (getSubscription, owner only,
  now with `scheduledPlanVersionId` / `scheduledEffectiveAt`), `GET /api/v1/billing/plans` (listBillingPlans, the
  public catalogue); the gateway's createIssue, createProject and attachment upload-url / delete refusals. Not called:
  getTenantCapabilities (TAS-497), getProjectTaskQuota (one call per project), periods, invoices, checkout, autopay,
  refunds, disputes, documents (TAS-513…516). Backend: TAS-313 (catalogue, In Progress), TAS-314, TAS-319, TAS-359,
  TAS-460, TAS-483 (no PR); open PR #286 (TAS-320) creates billing-service with only a payment-provider port; develop
  has no billing-service module, no quota tables, and `project_counters` holds only `next_issue_number`.
- **Observed (2026-11-05, no token, api-contract-guard):** all answer 404 "No static resource" — subscription
  `3d45180a-d1d5-4d76-ab9b-943c019bc802`, entitlement `1254e679-9026-49c1-b116-7fc0e691f510`, quotas
  `9b07d425-33d3-4838-9f4a-5c1debd1c728`, capabilities `2e171805-0093-42bf-9cf0-7826068dff17`, task-quota
  `fb8f784e-636d-4050-86d1-31a953218867`, periods `468e698b-aea3-463a-ad18-8880ebea8ced`, plans
  `fdc3f69f-6142-43c6-a124-f4494f57734e`, getTenant `4aca38f8-21e5-480d-9532-e022b43d29de`; controls `GET /projects`
  401 (`4e744137-b7fd-4c29-9131-edc43f7f504b`), `GET /project-stats` 401 (`0194a4c8-30e5-4723-a894-caa5579cda68`).
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. The plan's name and price come from joining the public catalogue
  by `planVersionId` — a join of two published reads, not a correction of a backend answer. Removal: ask A43 (a plan
  snapshot inside the billing answers).
- **What the UI assumes where the blueprint is silent — each removable:**
  - ~~`scheduledPlanVersionId` / `scheduledEffectiveAt` are read as announced terms~~ — **corrected by TAS-515**
    (api-contract-guard, develop `43d6c89d`): on develop the two fields are written only by the owner's own NEXT_PERIOD
    choice (`SubscriptionPlanChanges.java:331`, `PlanCoveragePolicy.applied`); no catalogue-notice writer exists
    (TAS-483). The row is now «Scheduled change», owner only. Removal: ask A64 (supersedes A47).
  - Current limits come from the quota snapshot (SEAT, PROJECT, STORAGE_BYTES) and `Entitlement.limits`
    (TASK_LIFETIME), never from the catalogue; the catalogue's limits only for announced terms. Removal: asks A44, A48.
  - Restrictions come from `Tenant.restrictions` only; which quota an `OVER_QUOTA` is about is not known. Removal: ask
    A46.
  - Every member reads the entitlement; the client keeps no `validUntil`. Removal: ask A52.
  - Which quota a `QUOTA_EXCEEDED` refers to is taken from the refused action (issue, project, upload), never parsed
    from the server's words. Removal: ask A50.
  - No tasks-per-project usage is shown (it would need one call per project). Removal: ask A45.
  - Plan reads stay `getTenantQuotas` `{read:true}` as TAS-502 has it; a financial `CAPABILITY_DISABLED` on it would close
    the company. Removal: ask A51 (plan reads are control plane), in the flag-on PR at the latest.
  - The client's own rules: an answer whose `tenantId` (or `Tenant.id`) differs from the requested company is a failed
    read; plan reads are re-read on a `Tenant` version / restriction change, on a READ_ONLY / CAPABILITY_DISABLED /
    QUOTA_EXCEEDED refusal and once at the `paidThrough` / `scheduledEffectiveAt` boundary (again after 60 s), never
    polled. Removal of the boundary re-read: ask A49.
- **Found on develop, recorded, not compensated:** no billing-service module; no quota tables in tenant-service; no
  lifetime task counter (TAS-460); the model's restriction kinds (`target-data-model.md:266`) differ from the wire's
  and lack `PENDING_FIRST_PAYMENT`; no plan-notice notification type.
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`, `taska.mockServer.v5`): Northwind and Globex
  (FREE) hold 3 projects against a limit of 1 without `OVER_QUOTA` (the platform bypass, contracts §8 «может»); PROJECT
  used counts every project of the company, archived included; STORAGE used is confirmed bytes, reserved unconfirmed
  upload grants; a lifetime task counter per project in shared storage, never decreased; createIssue checks the
  restriction, then that the project exists, then the counter (422 `QUOTA_EXCEEDED`, reasons []) — the mock store has
  no VIEWER check on createIssue; createProject 422 when used + 1 > limit; upload-url 422 when used + reserved + size >
  limit; createProject and upload-url meet the quota before the store's own validation (duplicate key, over-size,
  missing issue) — the real order is unmeasured (asks A50, A6); the invite refusal quotes the seat limit from the
  cached quota snapshot, never from its words (ask A50); the mock catalogue lists RETIRED versions (see the addendum
  below); Umbrella on Team v1 (25 seats) with an announced move to
  Team v2 at its paid-through; hooks `applyPlan`, `taskLifetime`, `paymentDispute`; `OVER_QUOTA` lifts once every
  breached kind is back within its limit.
- **Turning the flag on** additionally needs TAS-313, TAS-314, TAS-319, TAS-322, TAS-324, TAS-347, TAS-460 and TAS-483
  on the gateway and asks A46, A47 and A51 answered.
- **Addendum (2026-11-05, build review, develop `cb9a028c`; scope frozen at `758f8fc6`, nothing taken into this pass):**
  TAS-313 (catalogue) and TAS-314 (subscriptions) are merged, so «TAS-313 In Progress» and «no billing-service module»
  above are true only at the pin. develop's `ListBillingPlans` lists only the latest published version of each code
  (`billing-service/README.md:9`): against it a company on an older version (Umbrella on Team v1) reads «This plan isn't
  in Taska's plan list.» and its owner sees no price — an honest failure, not compensated; ask A43 (a plan snapshot in
  `Subscription` / `Entitlement`) is now required for the flag-on PR, not optional. The mock catalogue still lists
  RETIRED rows, so the e2e «Team · version 1, €15» cannot happen against develop. develop adds `PlanVersion.kind`
  FREE | PAID, which answers A16; the frontend follow-ups are in BACKLOG «Left by TAS-512 review», and TAS-537 took the
  `kind` one (the blueprint re-pinned to `a0499412`; `getTenantCapabilities` is in the gateway contract since then,
  still not called — see «TAS-537»). The subscription view
  switches at a paid boundary without a write (`billing-service/SUBSCRIPTIONS.md`), which the boundary re-read already
  expects; A49's ETag must be boundary-aware.
- **Removal:** delete with the flag, after the probe.

### TAS-504: company name, owner transfer and pause ship ahead of the gateway, on the B2B blueprint

- **Endpoints** (`docs/contract/b2b/b2b-openapi.yaml`, at develop `a0499412` since TAS-537; written at `758f8fc6`; renameTenant, pauseTenant and resumeTenant are in the gateway contract at `a0499412`, see «TAS-537»):
  `PATCH /api/v1/tenants/{tenantId}` (renameTenant), `PUT` / `DELETE …/pause` (pauseTenant, resumeTenant),
  `POST …/ownership-transfer` (transferTenantOwnership), `GET …/billing/subscription` (getSubscription, owner only);
  reused: `GET /api/v1/tenants/{tenantId}` (getTenant), `listTenants`, `listTenantMembers` (the recipient picker),
  `reenterCompany` after a transfer. Not called: `getTenantCapabilities` (TAS-497), `getEntitlement` (its `validUntil`
  is not paid-through), `setPlatformBlock` (GLOBAL_ADMIN; the mock's `platformBlock` hook stands in). Backend: TAS-333,
  TAS-473, TAS-480, TAS-314. Since develop `a0499412` (blueprint re-pinned there by TAS-537) renameTenant, pauseTenant,
  resumeTenant, setPlatformBlock, getTenant and getTenantCapabilities are in the gateway contract and answer 503 on the
  stand — what their Java does is in «TAS-537»; transferTenantOwnership (TAS-473) and getSubscription are still absent.
- **Observed (2026-11-05, no token, api-contract-guard):** all answer 404 "No static resource" — rename
  `2bdcb0e7-fa80-46db-99c6-6a09f1b5dd44`, pause `9a7d6889-fdbb-4461-9fe8-2fc569fa4370`, resume
  `48fed019-80ae-4c1a-981e-aa232ea9a8d2`, transfer `aa5b87b9-38b1-47a5-a6af-f23b50b50c80`, getTenant
  `9043ad03-589d-4f0d-a2c2-b4837289aa45`, capabilities `ced186bc-3395-4700-b3f4-4c4a6be75f25`, subscription
  `ea1d51f6-6015-454c-9e98-d0538f909f89`, entitlement `faf41d6a-b553-4d34-a419-b95e6aa144ec`, platform block
  `b3fea109-cf54-4b42-93de-b5358a9ae2ed`; control `GET /api/v1/projects` 401 (`f9bfd3be-0f5b-4a3f-b588-84625cdd26c0`).
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`.
- **What the UI assumes where the blueprint is silent — each removable:**
  - `If-Match` on the four commands is `Tenant.version` from the last `getTenant`. A31 is answered (develop
    `a0499412`): `Tenant.version` advances on name, owner, restrictions or lifecycle, and the restriction commands take
    it.
  - No capabilities are read: controls are gated by `Tenant.ownerId` = the reader only; pause and transfer are always
    offered to the owner, a static sentence states the transfer rule (a paid company with a current paid period), and
    the server's refusal decides. The story's «show transfer only for paid + flag» is unmet. A30 is answered by the
    registry (`getTenantCapabilities`, TAS-497, a closed `CapabilityAction` enum) — not reading it stays the UI's
    choice until a screen needs it; A32 (a distinct FREE / no-coverage refusal) is open.
  - A transfer whose answer was lost twice is resolved by re-reading `getTenant`: `ownerId` = the chosen recipient →
    success; a 403 `OWNER_REQUIRED` is never itself read as success. Removal: ask A33 (replay the stored 200).
  - A content read refused `CAPABILITY_DISABLED` with `OWNER_PAUSE` or `PLATFORM_BLOCK` (and not
    `PENDING_FIRST_PAYMENT`) keeps the company session and marks the tab "content closed": §4.35 replaces content
    routes only, never Settings or the Company zone (§5.10, TAS-522), so the owner can reach Resume in Company › General. This narrows TAS-500's closure rule to the blueprint's
    meaning; it is not a compensation. REST decides whether a successful read lifts the mark by path: every GET is
    content except `/users/me*`, `/meta`, `/notifications*` and `/auth/*` (mirroring the mock's account and tenant-self
    routes); marking itself keys on the server's reasons. Change requested: ask A35 (the control plane — session,
    getTenant, subscription, the four commands — survives a content-closing restriction) and A42 (access-matrix
    DIRECTORY and INBOX inherit CONTENT_READ, so with the read flag off the members list — the transfer picker,
    Members, Leave — and the inbox are closed too; the mock follows the blueprint).
  - `getSubscription` is requested only for the owner; an absent or failed `paidThrough` is drawn as nothing, never
    «free», never computed; it is read as an instant, the exclusive end of coverage. A37 is answered (blueprint and
    TAS-314: `paidThrough` is the exclusive end of the current paid coverage, absent for FREE and before the first
    payment, and its presence alone grants nothing); the reading stays as it is.
  - A pause or resume answer that was lost is repeated with the same key and no re-read. A34 is answered (TAS-480,
    `TenantRestrictionService`): a replay with the same key answers the saved response, and pause-paused /
    resume-unpaused answer 200 at the current version.
  - After one's own transfer, or a 403 `OWNER_REQUIRED` whose re-read names another owner, the tab drops the
    subscription cache and re-enters the company (the client's own cache rule, as TAS-502's own-row change).
  - A non-owner sees the owner's name only from the cached members list, else a «See Members» link. Removal: ask A39.
- **Found on develop, recorded, not compensated:** at `cb9a028c` (2026-11-05) — a separate `restriction_version` off
  the wire, create's name rule of 128 code points, and `Tenant.restrictions` carrying only `PENDING_FIRST_PAYMENT`. **None
  holds at `a0499412`** (TAS-537's read): one version is the precondition (A31) — `restriction_version` is still kept
  and bumped together with `version`, but is no longer a separate one — `TenantName` 1–120 on create and rename
  (`TenantRegistryService.validateName`), and the TAS-480 restrictions on the wire. The signed-context `action` being the
  operationId is now the blueprint's own rule (contracts §5: the transport assertion names the RPC, the business action
  comes from `CapabilityAction`). New at `a0499412` — rename without a restriction gate, pause and resume under a block —
  is in «TAS-537».
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`, `taska.mockServer.v4`): order of checks — since TAS-537 develop's for rename, pause and resume, as the block comment above
  `renameTenant` in the mock spells it (session and tenant, then key / If-Match / body, then membership, owner and
  lifecycle, then the receipt, then restrictions and the pause flag, then the version); transfer keeps TAS-502's order
  after the shared owner check; a transfer on FREE or without coverage and to a non-ACTIVE
  recipient → 409 `INVALID_STATE`; pause-paused and resume-unpaused → 200 no-op; resume under a platform block refused
  (403 `CAPABILITY_DISABLED` with `PLATFORM_BLOCK` since TAS-537, as develop answers); a transfer replay after success → 403 `OWNER_REQUIRED` (contracts.md:89); the
  `platformBlock`, `ownerPauseEnabled`, `ownershipTransferEnabled` hooks; paid periods expire by the lifecycle clock
  (`PAYMENT_EXPIRED`, never lifted by resume, D131); a paid period of 30 days starts on the first or late payment
  confirmation hook (the blueprint has a calendar month with an anchor day), with the anchor day from its end; Hooli's
  autopay is seeded `SUSPENDED`; since TAS-537 rename, pause and resume check the receipt before the business gates and
  pause and resume answer a block or dispute 403 `CAPABILITY_DISABLED` with that one reason, as develop does (rename and
  transfer keep READ_ONLY with every restriction, the blueprint's rule); resume never checks the owner-pause flag; a
  transfer revokes no session; the subscription is never on the `Tenant` wire; the reader's notifications stay readable
  under a flag-off pause or block (the mock's tenant-self routes, older than TAS-504), contrary to the blueprint's INBOX
  (ask A42).
- **Turning the flag on** additionally needs TAS-333, TAS-473, TAS-480 and TAS-314 on the gateway and **asks A32, A35
  and A36 answered** (A31 and A34 are, at `a0499412`), plus A128 decided either way; a platform that runs with the read flag off (default on, D82) also needs A42, or its
  owners cannot pick a transfer recipient and its members cannot reach Leave under a pause.
- **Removal:** delete with the flag, after the probe.

### TAS-524: the company's activity ships ahead of the gateway, on a contract proposed by the frontend, awaiting TAS-523 — not in the blueprint

- **Endpoint** — contract proposed by the frontend, awaiting [TAS-523](https://jira.ozero.dev/browse/TAS-523) — not in
  the blueprint (`docs/contract/b2b/b2b-openapi.yaml` at develop `758f8fc6` has no such route; none in `openapi.yml`):
  `GET /api/v1/tenants/{tenantId}/activity?limit&cursor&actorUserId&kind…` (listTenantActivity) → `{items, nextCursor?}`,
  newest first, with the company session, for the company's admins and owner. The shape is the one posted on TAS-523 as
  a labelled proposal on 2026-11-05. Backend: TAS-523 (To Do, no PR). develop `7ae29a1a` — and `8ebcf0c1`, rechecked at the build review on 2026-11-05 — has no route, and no open PR names TAS-523; it has no RPC,
  access-matrix action or table for it, and the target data model has no company-scoped journal: the platform audit
  stays hidden from tenant roles (`target-data-model.md:26`, `:2327`; `access-control.md:55`), the tenant outbox is kept
  for replay only, and `tenant_operations` is mutable.
- **Observed (2026-11-05, no token, api-contract-guard):** 404 "No static resource"
  (`f91a5cee-298a-4421-aa26-a54da11b6fa5`); control `GET /api/v1/projects` 401 (`470c9632-178c-46d1-9489-e5e83409af95`).
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. Off: no `/company` routes (DESIGN.md §5.10), and
  `listTenantActivity` is refused without a request (`TenancyUnavailableError`) in both implementations. On:
  `RestTaskaApi` calls exactly the proposed route; on the stand the section shows the 404 as its error. No journal is
  derived on the client — not from members, invitations, `Tenant` versions, operations or notifications; no record is
  added after one's own write; records are never sorted, merged, grouped, counted or hidden; pages are appended in
  server order.
- **What the UI assumes where the proposal is open — each removable:**
  - The rail's «Activity» is drawn only for a reader the tab already knows to be the owner or an ACTIVE company admin:
    their own row of the cached members list (ACTIVE, and TENANT_ADMIN or `isOwner`), else `Tenant.ownerId` from the
    cached `getTenant`, else from the reader's cached companies list — watched with `enabled: false`, so no read is made
    for it — and always, as current, while `/company/activity` is open. The address is never gated: a member who opens
    it gets the server's 403 `SCOPE_DENIED`, drawn with its request id. Removal: ask A26 (TAS-338).
  - Kind labels and the kind filter's options are this build's; an unknown kind reads «Other action», keeps its code,
    and is not offered as a filter. Removal: ask A28.
  - Names come from the record only: a missing name or email draws the unnamed-person fallback, never a members-list
    lookup. An author with `platformAdmin: true` and neither a name nor an email is written «A Taska administrator» («a
    Taska administrator» inside a sentence) with no mark; one with a name or an email carries the meta mark «Taska
    administrator»; the mark only on `platformAdmin: true`.
  - An `outcome` that is present and not `SUCCEEDED` (the proposal sends no other) is drawn «Not done: …»; a missing
    `outcome` is drawn as done (art-director N1); an unknown target `type` draws the target without its type.
  - A 400 on a continuation page keeps the rows shown and offers «Start again from the newest»; on the first page with
    filters it offers clearing them.
- **The client's own rules (not compensations):** a control-plane read — its refusal marks nothing and its success
  lifts no pause mark (TAS-504); `/company/activity` is not a content route and stays open under a pause or a block; a
  record naming another company fails the whole page (`ForeignCompanyAnswerError`, TAS-512); every re-read is the first
  page only. One retry, for an answer that never came (no status, 408, 5xx) — never for a 429, whose wait is said, a
  refusal, or another company's answer. The first page is re-read on return to the tab or on reconnect only when it
  failed (`refetchFailedOnFocus`) and only while no «Show more» page is appended, never when it loaded, so the pages
  «Show more» added are dropped only by an entry,
  «Try again», «Start again» or a change of filter.
- **Mock answers** (`MockTenantServer.ts`, `taska.mockServer.v6` when it landed; v7 since TAS-508) — the mock's choices; each falls away with TAS-523:
  the invitations list's check order (TAS-502 `ADMIN_READ`; no restriction refuses it; PROVISIONING 409); a keyset
  cursor on (`createdAt`, the mock's sequence) bound to the reader, the company and the filters, without the 15-minute
  expiry; ties broken by that sequence, not by `id`; names snapshotted at write; Mark (GLOBAL_ADMIN, not a member)
  without name or email; a record only when a mock write takes effect — never on a replay, a no-op or a refusal; a
  removal's when its operation succeeds; a platform block or unblock when the `platformBlock` hook changes it; none for
  acceptance (no mock route), cancellation, plan, dispute or expiry; seeded records per company; no `DENIED`; the newest
  500 kept; `refuseNext`, `delayMs` and `loseAnswer` take `listTenantActivity`; a malformed `tenantId` in the path is a 400
  without a violation (the members routes' shared check; unreachable through the session layer).
- **Turning the flag on** additionally needs TAS-523 deployed with this shape, or the frontend moved to the agreed one,
  and its dependencies TAS-321, TAS-323, TAS-333, TAS-335, TAS-336, TAS-339, TAS-473 and TAS-480.
- **Removal:** delete when the route is in the vendored contract and the stand probe passes: an admin reads only their
  company; a member gets 403; another company's session is refused; each action appears once after it is done; a filter
  without a match is an empty page.

### TAS-505: the company's work export ships ahead of the gateway, on the B2B blueprint

> **At develop `38459ba2` (TAS-592):** the export routes are on the gateway and `export.create` is in the company's capabilities (A181 answered). The element carries `EXPORT` in `disabledFlags`; the start's own `CAPABILITY_DISABLED` carries none (`TenantExports.java:225`) — «TAS-592». The UI follows `export.create` and says «Exports are turned off for this company.» either way (DESIGN §4.59 R11).

- **Endpoints** (`docs/contract/b2b/b2b-openapi.yaml` at develop `758f8fc6`, identical for these at `a0499412` — the
  TAS-537 re-pin changes nothing here; none in `openapi.yml`): `POST /api/v1/tenants/{tenantId}/exports`
  (createTenantExport, `Idempotency-Key`, body `{includeAttachments, format: "JSON_ZIP"}`, 202 `Export`),
  `GET …/exports/{exportId}` (getTenantExport), `GET …/exports/{exportId}/content` (downloadTenantExport,
  `application/zip`). No list operation exists. Not called: `getTenantCapabilities` (gateway `openapi.yml`), which never
  carries `export.*` (below). Backend: TAS-372 (To Do, no code — only the blueprint and `docs/b2b/contracts/b2b.proto`
  CreateTenantExport / GetTenantExport / DownloadTenantExport → `stream DownloadChunk`); platform flag `EXPORT`, default
  true (D101/D102), owner issue-service (`tenant-service/PLATFORM-FLAGS.md:18`). DESIGN.md §4.46.
- **Observed (2026-11-20, no token):** all three answer 404 "No static resource" — orchestrator 20:07Z: create
  `b3de6067-43cb-4751-82bf-c353dc052948`, get `13ffc176-1200-4e07-b928-cffa0c136d1c`, content
  `ea39b1c0-2c53-4175-bc5c-e106c49b9d6c`; api-contract-guard 20:19Z with UUID paths: create
  `a33de1b7-19b0-490b-b4fa-ae1a78e99d41`, get `61c95d66-3b50-4309-b2de-2f270690e217`, content
  `323d5165-523c-4ebc-93f0-616a968bb212`; `GET …/capabilities` with a UUID 401 (`d7910ee2-99d6-4999-9609-3db9051fcc7f`,
  deployed; 503 with a token on the classic profile, TAS-537); control `GET /api/v1/projects` 401
  (`711aa0b0-8dcd-4e6c-990f-e8409b74f285`). Re-probed at build review, 2026-11-30 12:18Z, no token, UUID paths —
  unchanged: create 404 `NOT_FOUND` "No static resource" (`fbf27dd8-3962-4667-aa95-66037b3b3014`), get 404
  (`330105d9-1842-44a9-a8fb-05782edb0bcd`), content 404 (`94a2c058-0810-40a8-8aba-e49a98b367ae`); capabilities 401
  (`d8fb654f-8adf-4ac7-80f6-53edd109e606`); control `/projects` 401 (`baf9c197-0c09-49ff-9934-cd4b84b01508`).
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. Off (the stand): no Export section, none of these is called. On:
  `RestTaskaApi` calls exactly the blueprint routes through the session layer; on the stand the first action fails
  with the 404.
- **What the UI assumes where the blueprint is silent — each removable:**
  - «Start export» is offered to every member and nothing is read before the click; the create refusal decides. D90's
    «unavailable when the flag is off» is unmet: `getTenantCapabilities` never carries `export.create`. Removal: ask A181.
  - No role gate although createTenantExport says `x-policy: TENANT_ADMIN_OR_ADMIN_WRITE`: the access matrix, the
    capability registry in code, D168/D169 and TAS-372 let every member export their permitted subset; 403
    `SCOPE_DENIED` reads «You can't start an export in {Company}». Removal: ask A180.
  - The export this browser started is remembered in `localStorage` `taska.tenantExport.v1:{tenantId}`
    `{v, userId, exportId, includeAttachments}` — written after a 202 whose `tenantId` is the path's or absent
    (`ofCompany`'s rule; a present other one is rejected) and whose `id` is a UUID, also when the section has unmounted
    meanwhile; read only for the same account (another account's record, or one this build cannot read — a non-UUID
    `exportId` included — is removed unread); replaced by the next 202; forgotten on a 404 that names no closing code
    (`RESOURCE_NOT_FOUND` or any other) of the read or of the download's follow-up read, and — every key at once — on
    sign-out, session expiry, a sign-in as another account or another account in a sibling tab, where the tab's
    downloads in flight and their untold outcomes go too (`onTenantExportRecordsForgotten`). The section shows nothing
    else and never says there are no exports; one started elsewhere, one whose 202 was lost before a reload, or one
    whose 202 arrived after the tab had left the company (the session layer drops an older context's answer) is
    invisible. While it is QUEUED or RUNNING, Start is not offered (one remembered export). Removal: ask A182.
  - A refusal is read by its reasons, then its code: `OWNER_PAUSE` / `PLATFORM_BLOCK` (with `CAPABILITY_DISABLED` or
    `READ_ONLY`) — content closed; `PENDING_FIRST_PAYMENT` / `PAYMENT_PENDING` — not open yet; `CAPABILITY_DISABLED`
    without them, on create — new exports switched off (D101). Reads go `{read: true}`, so §4.35's shell rules apply;
    their success lifts no mark.
  - Expiry is never computed: at `expiresAt` the section re-reads once (again after 60 s if still READY); a refused
    download re-reads `getTenantExport` once to tell expired, unavailable and failed apart. Removal: ask A183.
  - A non-closing 403 on a read is «This export is no longer available to you.» with the record kept and polling
    stopped; a 404 of the read forgets it. On a download, a non-closing 403 or a 404 is decided by the follow-up read
    above; still READY, the download's own code words it (`SCOPE_DENIED`: «Your access in {Company} has changed since
    this export was made…»). Removal: ask A184.
  - FAILED says only that it failed; no scope is drawn — one sentence for every role (the projects and issues you can
    open; billing documents are never included); «Attachments» is drawn from the browser's own record of the request.
    Removal: asks A185, A186.
  - Create's 409 `INVALID_STATE` and any 422 get the section's own sentence, never the server's words. Removal: ask A187.
  - The archive is read whole into memory and saved as «{Company} export {UTC date of createdAt}.zip» («Taska export …»
    without a company name; anything but letters, digits, space, «.», «-» and «_» becomes «-»; at most 80 characters) —
    the gateway's CORS does not expose `Content-Disposition`, and `blob.type` is not read; `downloadPath` is not read —
    the path is built from the ids. A 401 renews the company session and asks again from the first byte. Removal:
    asks A188, A189.
  - One `Idempotency-Key` per press, re-sent with the same body only after no answer (no status, 408, 5xx — also an
    answer that held no export or named another company); kept in the section's memory only, so a lost answer then a
    reload, or leaving the section and coming back, may leave a second job. Removal: ask A182.
  - The client's own rules: an answer whose `tenantId` differs from the requested company, or whose `id` differs from
    the requested export, is a failed read (TAS-512); one without `tenantId` is the requested company's (`ofCompany`);
    one without `id`, with an `id` that is not a UUID, or without `state` holds no export — a failed read, and on a
    create «couldn't confirm» with the same key on the next press; a state outside the five is drawn as it came and
    stops the poll; polling at 1, 2, 4, 8 s then every 10 s while QUEUED or RUNNING, one read at a time, paused while
    hidden, stopped after 5 minutes with «Check again» or after three failures in a row; a 429 waits `Retry-After`
    (capped at the longest timer) — mid-poll it then goes on, on arrival «could not be loaded» stands with «Try again»
    held until the wait ends and one read by itself after it; `sizeBytes` kept as a decimal string and drawn with
    `formatBytes`.
- **Found on develop (`a0499412`), recorded, not compensated:** no Java implements export; `getTenantCapabilities`
  answers only TENANT / TENANT_FINANCE actions (`CapabilityEvaluator.java:101-108`, `TenantCapabilities.java:299`) and
  the gateway answers 503 to any other (`TenantCapabilitiesClient.java`, `validate`), while `export.*` are
  TENANT_PROJECT_SUBSET (`grpc-common-lib/…/capability/actions.json:833-858`); the shared evaluator refuses a
  content-closed export `READ_ONLY` with the reason and a flag-off one `CAPABILITY_DISABLED`, the lower-numbered code
  first and one reason only (`CapabilityEvaluator.java:365, 517-520`; `TenantDecisionFacts.java:309-330`;
  `GatewayErrorHandler.java:74-88`); CORS exposes `X-Request-Id, ETag, Retry-After` only
  (`api-gateway/src/main/resources/application.yml:79`). Still so for `export.*` at `d2d9a55d`: TAS-542 added only
  `pat.create` to the company answer (`TenantCapabilities.companyActions()`, the gateway's `known` set) and
  `disabledFlags` to the capability.
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`, on TAS-524's `taska.mockServer.v6` since the 2026-12-01 merge train, v7 since TAS-508 —
  Export bumps nothing: the export store is additive and absent reads as empty; a record missing a required store reseeds):
  - Order for all three: session (401), WEB_GLOBAL 400 `TENANT_REQUIRED`, `refuseNext`, a non-UUID id 400, another
    company 403 `TENANT_MISMATCH`, missing or DELETED 404 `TENANT_NOT_FOUND`, PROVISIONING or closed 409 `INVALID_STATE`
    (outside get/download's listed answers), caller ACTIVE 403 `MEMBERSHIP_INACTIVE`; then create — content gate,
    receipt, flag, body; get and download — the caller's own export (else 404 `RESOURCE_NOT_FOUND`), content gate,
    access (403 `SCOPE_DENIED`), and for download READY before `expiresAt` (else 404 `RESOURCE_NOT_FOUND`).
  - Content gate: `PENDING_FIRST_PAYMENT` always, `OWNER_PAUSE` / `PLATFORM_BLOCK` with `contentReadUnderRestriction:
    false` — 403 `CAPABILITY_DISABLED` with only those reasons (the mock's content code since TAS-500; develop sends
    `READ_ONLY`, A2c).
  - Every ACTIVE member may create (D169); a TENANT_ADMIN's export is recorded company-wide, anyone else's as their
    projects, never on the wire; a company-wide export of someone demoted since, or one named in `exportAccessLost`,
    answers 403 `SCOPE_DENIED`.
  - `exportEnabled` (default true): false refuses a new create 403 `CAPABILITY_DISABLED`, reasons [], after the receipt
    — a replay of an accepted create still answers its export (D101); reads and downloads ignore it.
  - QUEUED for `exportStepMs` (default 1200), RUNNING as long again, then READY or `exportOutcome: "FAILED"`;
    `expiresAt` = first READY + `exportTtlMs` (default 24 h), fixed, on the lifecycle clock; from `expiresAt` the state
    reads EXPIRED; `sizeBytes` and `downloadPath` only on READY.
  - Receipts per (actor, company, key): the same body replays the export as it now is; another body 409
    `IDEMPOTENCY_CONFLICT`; a non-canonical key 400. No 422 and no concurrency limit unless `refuseNext` says so.
  - The content is a small valid zip of one stored `manifest.json` (format, ids, `createdAt`, `includeAttachments`) as
    `application/zip` — it lists no projects: the scope (`COMPANY` / `PERMITTED_PROJECTS`) is recorded and only decides
    `SCOPE_DENIED`, so «a member's archive holds only their projects» is the enabling probe's to show; `sizeBytes` is
    that zip's length, fixed at READY. `delayMs`, `refuseNext` and `loseAnswer` take `createTenantExport` (committed,
    then answered like a dropped connection — the same key replays it), `getTenantExport` (read, then the answer
    dropped) and `downloadTenantExport` — its `delayMs` is spent sending the archive after the checks, half the bytes
    reported half-way, and a lost one is a body cut off with no status.
- **Asks** (A180–A189 — first posted as A150–A159, renumbered 2026-11-30 because TAS-508 had taken A150–A160 minutes
  earlier; posted on TAS-372, A181 also on
  TAS-497): A180 createTenantExport's x-policy against the matrix and D168/D169 (doc-only); A181 `export.create` knowable
  before the click (preferred inside A182's answer; or an `export.create` item in the company's capabilities answer
  with `disabledFlags: [EXPORT]` when the flag is off — the shape TAS-542 gave `pat.create` on develop after this pass's
  freeze, `b06d16ed`; unverified for a TENANT_PROJECT_SUBSET action without a project target; refinement posted on
  TAS-372 and TAS-497 2026-11-30); A182 list the caller's own
  exports (`GET …/exports` → page with optional `create` capability); A183 the code for an expired or not-ready download,
  state computed at read time, the code for a non-ACTIVE company on get/download; A184 the code for lost access (403
  `SCOPE_DENIED` own vs 404 another actor's; metadata still readable?); A185 a failure reason on FAILED
  (`failureCode`, the `Operation.failureCode` precedent); A186 scope on the wire (`includeAttachments` echoed, scope,
  project count); A187 what create's 409 and 422 mean (does a running export block a new one; replay after the flag goes
  off); A188 download delivery — (a) `Content-Disposition` in the CORS exposed headers, (b) a single-use download ticket
  of at most 60 s so the browser streams to disk instead of holding the archive in memory; A189 `downloadPath` defined
  (present exactly when READY and before expiry, relative to the API origin) or dropped.
- **Turning the flag on** additionally needs TAS-372's three routes on the gateway and asks A180, A183 and A184
  answered. The switch (TAS-537, «TAS-500» → Turning the flag on) is followed by the stand probe: an admin's export → READY → the zip holds every project; a member's
  holds only theirs; removing the member from a project refuses their ready archive; flag off → create 403
  `CAPABILITY_DISABLED` while the ready one still downloads; after `expiresAt` the download is refused (code recorded);
  the same key twice → the same export id; another member's export id → 404.

### TAS-503: accepting a company invitation ships ahead of the gateway, on the B2B blueprint

> **At develop `13e240d2` (TAS-564):** preview and accept are in the gateway contract; `acceptanceOpen`, `projectName` on granted rows, the two skip reasons, the 200 for the same account or an existing member and the new meaning of 409 are followed (DESIGN §4.57 R6–R11); TAS-336's A128–A132, A134, A135 are answered, A133 in part; A127 and A136 stay open. See «TAS-564».

- **Endpoints** (`docs/contract/b2b/b2b-openapi.yaml` at develop `758f8fc6`; both unchanged at develop `a0499412`, schemas
  included; none in `openapi.yml`): `POST /api/v1/tenant-invitations/preview` (previewTenantInvitation, x-policy
  INVITATION_BEARER_LIMITED, sent with no credential), `POST /api/v1/tenant-invitations/accept` (acceptTenantInvitation,
  VERIFIED_INVITEE; the account web session for an existing identity, no credential for a new one). Reused:
  `listTenants` (refreshed after a 200), `createTenantSession` (Open company), web-session start and revoke (sign in,
  switch account). Backend: TAS-335 (create and its email), TAS-336 (preview and accept), TAS-339 (resend, revoke,
  expiry) — none started, no PR; develop has no code for either route.
- **Observed (2026-11-20, no token, body `{}`, api-contract-guard):** preview 404 "No static resource"
  (`f4b349d4-6323-447c-8919-729bf497176f`), accept 404 (`6c371d6b-466d-4c84-abbc-79088ab09eec`); control
  `GET /api/v1/projects` 401 (`79c01bfa-6c68-4d76-b47f-f831133057ad`).
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. DESIGN.md §4.44.
- **What the UI assumes where the blueprint is silent — each removable:**
  - The email carries `<origin>/join?token=<t>`: a second accept-URL setting beside notification-service's
    `notification.invitation.accept-url`, validated the same way. Removal: ask A127.
  - `requiresAccount: true` means an identity already exists for the invited address (sign in with it), `false` the
    new-identity form; any non-boolean makes the preview unusable. Read from the schema's own description («Existing
    identity requires…»); about 75% sure. Removal: ask A128.
  - Dead links: malformed 400 `VALIDATION_FAILED`; unknown, replaced by a resend, or revoked 404 `RESOURCE_NOT_FOUND`;
    accepted 409 `INVALID_STATE`; expired 422 `INVITATION_EXPIRED` — the same on both routes. A 404 with any other code
    is not a dead link. Today the stand answers both routes with the static-resource 404 (`code: NOT_FOUND`, «No static
    resource …»; 2026-11-20, no token: `26f55cca-fdcc-4afc-8eea-4f43c99d6c46`, `75e4ec38-03e3-438a-ae3a-4ab3e91b1a27`).
    The preview shows that as «could not be opened» and the accept as «You didn't join {Company}», each with the server's
    words and the id. On accept, a 409 `INVALID_STATE` is read as «already accepted» whatever caused it, and the token is
    forgotten. By the blueprint's lifecycle no other cause can meet a PENDING invitation: invitations exist only at an
    ACTIVE company (D208), and ACTIVE leaves only for DELETING (state-machines.md:16), which revokes them (:130).
    Removal: ask A129.
  - A valid session for another address is 422 `INVITATION_EMAIL_MISMATCH`; 401 only for a missing or invalid credential
    (contracts §5, the policy paragraph, says «401/403»; §6 says 422). Removal: ask A130 — **a precondition for the flag**: a 401 to a
    valid session would refresh, retry, get 401 again and sign every tab out.
  - A reload, or leaving `/join` (signing out and back in included), after a lost answer shows «already accepted» (409),
    not the earlier result, unless the same key is resent in
    the same tab. Removal: ask A131 (replay to `accepted_by`).
  - Granted projects are counts by role with no names, skipped ones a count per reason; no read to name them. Removal:
    ask A132.
  - A pause or block is learnt only at Join, from the code (`READ_ONLY` / `CAPABILITY_DISABLED`); `reasons` pick the
    sentence when present, a general sentence otherwise. Removal: ask A133.
  - `PROJECT_UNAVAILABLE` is an archived project; `SENDER_PERMISSION_LOST` is reachable only by a mock hook, since B03
    revokes the whole invitation when the sender loses admin. Removal: ask A134.
  - Accept is 200 only. Any other 2xx is «not confirmed» and retried with the same key, and so is an existing identity's
    401 that the session layer could not renew because the refresh got no answer (as for `createTenant`). The preview
    takes a fresh key per send; no 202 is expected. Removal: ask A135.
  - The terms checkbox agrees to a document that does not exist yet; no link. Removal: ask A136 (a release blocker the
    day the flag goes on at the stand).
  - The client's own rules (not compensations): the token lives in memory only and a reload loses it; a new-identity
    accept never carries and never signs out a foreign session — the reader signs out by pressing «Sign in» after success,
    or «Log out and switch account» after its 401 (an account has the address);
    `invitedEmailMasked` is printed as sent and never compared; expiry is never computed from `expiresAt`.
- **Mock answers where the blueprint is silent** (`MockTenantServer.ts`, `taska.mockServer.v9` since the 2026-12-01 merge train — v6 on its own branch): the codes above; the
  order of checks — accept: key format, body shape, bearer, token lookup, receipt, `refuseNext`, invitation state,
  identity, company (DELETED/DELETING 404, not ACTIVE 409, INVITE_ACCEPT restrictions 403 `READ_ONLY` with the blocking
  reasons in §3's order), effect; at the effect, a person already ACTIVE or SUSPENDED in the company → 409
  `INVALID_STATE` with the reservation kept. That is unreachable in the mock (create refuses a member's address, and
  there is one PENDING invitation per address), and it is not the blueprint's rule, which takes no second seat and frees
  the extra reservation (state-machines.md:34; ask A129). The not-ACTIVE 409 is unreachable too (above). Preview: key, body, lookup, `refuseNext`, state, company deleted 404, 200 with the
  address masked like `maskedDestination`; tokens kept in state (never on the wire) and rotated by resend; receipts
  stored durably as a digest of the canonical body (the password and token never stored in clear), same key and body →
  the stored 200 even after acceptance, without the access re-check contracts §7 makes (a member removed since still
  gets the old answer), same key and another body → 409 `IDEMPOTENCY_CONFLICT`, a new key after
  acceptance → 409 `INVALID_STATE` with no membership, seat or grant change; preview never refused by a restriction;
  financial READ_ONLY (PAYMENT_EXPIRED, OVER_QUOTA) accepted on the old reservation; both web-session kinds accepted for
  an existing identity; a new-identity accept for an address that has an account → 401; a REMOVED member's row reused
  without its old project rows; grants re-checked at accept time (missing project → PROJECT_REMOVED, archived →
  PROJECT_UNAVAILABLE); new accounts kept durably (never their password) so sign-in finds them after a reload and in
  other tabs; hooks `loseAnswer`, `refuseNext` and `delayMs` for both operations; `acceptSkips` (`{[projectId]: reason}`)
  for the accept only; `restrict` and `paymentDispute` reach the accept too (`PAYMENT_EXPIRED` or `OVER_QUOTA` there
  accepts; anything else refuses 403 `READ_ONLY`; `restrict` is the only way to `PENDING_FIRST_PAYMENT`, D208).
- **Turning the flag on** additionally needs TAS-335, TAS-336 and TAS-339 on the gateway, the stand's company accept URL
  (A127), and **asks A128, A129 and A130 answered**. The switch (TAS-537, «TAS-500» → Turning the flag on) is
  followed by the stand probe: invite → reserved + 1;
  preview with no credential → 200; existing-identity accept → used + 1, reserved − 1; reload and accept with a new key
  → no change; wrong account → 422 and no sign-out; revoke, and resend → the old link dead, `expiresAt` unchanged;
  paused company → refused; OVER_QUOTA → accepted.
- **Asks:** A127–A136 on TAS-336 (comment 15107; the A129 addition on a current member's 409, comment 15125).

### TAS-509: access tokens and app connections bound to one company ship ahead of the gateway, on the B2B blueprint

> **At develop `13e240d2` (TAS-564): NEW-1 answered.** The narrow revoke of a company connection is accepted from any web session of its owner (`RpcMessageClaims.java:170-195` skips the tenant match for `RevokeConnectedAppRequest`; `openapi.yml` revokeConnectedApp). Disconnect is offered on every own row, on `/account` and in any company's Settings; the «where to disconnect» line is gone (DESIGN §4.57 R12). The S11 note below is history.

> **At develop `51aeb232` (TAS-556): K3, K5, K6 closed.** Connected-app rows are one per (app, company) with `tenantId`; `DELETE /users/me/connected-apps/{appId}?tenantId=` revokes in that company, without it in every company — the client sends the row's `tenantId`. Left: no way to revoke only a company-less row (BA6).

> **At develop `55021b13` (TAS-562): BA6 closed.** `DELETE /users/me/connected-apps/{appId}/without-tenant` ends only the app's company-less row (`revokeConnectedAppWithoutTenant`; a company-less row always uses it). New: the narrow revoke of a company row (`?tenantId=`) is accepted only from that company's session (`openapi.yml:612`, `RpcMessageClaims.java:187-189`) — from `/account` or another company it is 403 (no `details.code`) — while the same sessions may still end the app in every company, consent included, by omitting `tenantId` (`ConnectedAppsGrpcService.java:80-111`; api-contract-guard post-build note 2). The UI does not offer that app-wide ending on a company row (BACKLOG «Left by TAS-562»). The UI offers Disconnect only where the server will do it: company-less rows anywhere, company rows only in that company's Settings, none on `/account`, with a line saying where to go (DESIGN §4.56 S11). Ask: the narrow revoke accepted from any web session of the owner, or a distinguishable 403 code (TAS-563, NEW-1, corrected 2026-12-09). Probe on TAS-537: without-tenant → 204 and only the company-less row leaves; `?tenantId=B` from A's session → 403, from the account session → 403, from B's session → 204; on classic, no token, after a deploy past `55021b13`, without-tenant → 401 not 404.

- **Endpoints, at the pass's pin develop `a0499412`** (`docs/contract/b2b/b2b-openapi.yaml` — the operation and its
  schemas are identical at develop `758f8fc6` and `a0499412`; TAS-537 re-pins the copy to `a0499412`; not in that
  pin's `openapi.yml` — the repository's snapshot has since moved to `d2d9a55d` in TAS-548, where the route is
  declared, see «TAS-542» below): `POST
  /api/v1/account/tenant-tokens` (createTenantPersonalToken, with the tab's company session and an `Idempotency-Key`).
  Reused from `openapi.yml` (as at `a0499412`): `GET` / `DELETE /users/me/access-tokens[/{tokenId}]` and `GET` / `DELETE
  /users/me/connected-apps[/{appId}]` — with either web session (on §4.45 `/account`, the account session or a still-held
  company's, see below); `GET /tenants` (names, the account client's cache). **Not called:** `POST
  /api/v1/auth/tenant-oauth-consents` (approveTenantOAuthGrant — no handoff from the consent page exists, TAS-543; the
  company step is TAS-544) and `GET /tenants/{tenantId}/capabilities` (its answer never carries `pat.create`, ask K7).
  Backend: TAS-463 and TAS-498 are gRPC only and off by default; their REST routes are "separate work (TAS-316/317)"
  (develop `docs/b2b/tenant-personal-tokens-implementation.md`, `tenant-oauth-grants-implementation.md`); no open PR.
  Asks K1–K7, K9, K10 in [TAS-542](https://jira.ozero.dev/browse/TAS-542), K2 and K8 in
  [TAS-543](https://jira.ozero.dev/browse/TAS-543).
- **Observed (2026-11-20, no token):** `POST /api/v1/account/tenant-tokens` 404 "No static resource" (rids
  `31cc0752-a642-4b66-be30-ebca24c70369`, `c8d1cb57-d507-41d5-8c46-c26718a6ac91`); `POST
  /api/v1/auth/tenant-oauth-consents` the same (`141b791c-d320-4dd9-8560-da3e6eb38083`,
  `cdaf73e2-544e-4943-b32a-04a4eca14e9d`); controls 401: access tokens `d5718dfa-8246-44f3-a597-39e20c47f7e4`,
  connected apps `4674cc4f-52e7-48aa-94c9-aa614ed1b8bf` / `45c4476d-268e-4f68-a351-68851e87b9a8`, capabilities
  `e4edddbf-6638-4b5c-8272-33d68d0b3259`.
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. Off (the stand): none of the new routes is called and no screen
  changes. One shared change reaches the stand's build: `RestTaskaApi.listConnectedApps` now reads the answer field by
  field (api-contract-guard N1) — a row without a usable `appId` is dropped (nothing could disconnect it), missing dates
  read as `null`, `available` is true only when the answer says exactly `true`, and every row gains `tenantId: null`
  unless the answer carries one. A conforming answer reads as before.
- **What the UI assumes where the contract is silent — each removable:**
  - REST reads an undeclared optional `tenantId` on `PersonalAccessTokenDto` and `ConnectedAppDto` — the frontend's
    proposal; absent → the row names no company («Company: Not stated»), never the tab's company and never every
    company. On today's gateway every row is such a row; the client cannot tell an old unbound token from a company
    token whose company the server left out. Removal: K3, K5 (TAS-542).
  - Create token is offered to every member for the tab's company; no capability is read and the server refuses on
    submit (`FREE_PERSONAL_API_TOKENS` defaults to false, so FREE companies refuse). The story's "new operations follow
    capabilities" is unmet. Removal: K7 (TAS-542).
  - Disconnect is app-wide on both implementations, as the gateway contract says; a row naming a company disconnects
    the app in every company, and the confirmation names each connection. `?tenantId=` is never sent: the gateway
    neither binds it nor rejects it, so it would silently widen to every company. Removal: K6 (TAS-542).
  - The `Idempotency-Key` lives in the dialog's memory only; 409 `INVALID_STATE` on a retry with the same key reads as
    "created, value no longer shown" (the secret replay window is 60 s, contracts §7); `QUOTA_EXCEEDED` is the
    account-wide cap with the number taken from the list's `policy.maxActiveTokens` (`Problem` carries no details);
    lifetimes are the policy capped at 90, or 7 / 30 / 90 without one (`expiresInDays` is required here).
  - The created row is placed from `PersonalToken`, which has no `tokenPrefix` or `lastUsedAt` (`""` and "never used"
    until the next read). Removal: K4 (TAS-542).
  - Company names come from the account's company list; an id missing from a fully read list is "a company you can't
    open" (the list omits SUSPENDED and REMOVED memberships and DELETED companies), and no name is printed without a
    full read.
  - Settings is per company (`/c/:companyId/settings`), so list and revoke also live at `/account` (§4.45): a reader
    whose last company closed can still revoke. Its requests follow the session layer's ordinary rule — the account
    session in a tab without a company, the held company's session in a tab that still holds one (both routes accept
    either); a request voided by that company closing mid-flight is sent once more with whatever session the tab has
    by then — the account session if the company closed, or a new session of the same company if the session layer
    re-selected it after a refused renewal (reads and both `DELETE`s — the `DELETE`s answer 204 for any id) — and a
    second void reaches the rollback.
  - **That recovery depends on A127** (api-contract-guard build N1): at `d2d9a55d` the edge refuses a suspended
    member's held company session with a message-only 403 `PERMISSION_DENIED` (`GrpcMembershipAuthority.java:81-85`),
    in the legacy envelope on `/users/me/*`; nothing closes the company, nothing is resent, and every revoke on
    `/account` rolls back «was not revoked» until A127 gives it a code. Even then, trusted mode writes B2B codes into
    `details.code` on legacy routes (`GatewayErrorHandler` 85-88) while `refusalCode` reads only `details.reason`.
    The mock answers a coded `MEMBERSHIP_INACTIVE`, so it passes. Removal before the flag goes on: send `/account`'s
    reads and `DELETE`s with the account session always (a credential option on `WebSessionClient.call`), or at least
    have `refusalCode` read `details.code` — BACKLOG «Left by TAS-509 review».
  - REST lowercases a `tenantId` it reads (any-case UUID accepted, anything else is `null`), in both implementations; a
    create answer without `metadata.tenantId` counts as naming another company — the value is not shown (the blueprint
    and `d2d9a55d`'s `TenantPersonalTokenDto` both mark it required; the deployed gateway always maps it).
- **Found on develop `a0499412`, recorded, not compensated:** auth-service has no `CapabilityEvaluator.Source` bean, so
  turning `taska.b2b.tenant-tokens` on fails at startup (`TenantPersonalTokenConfiguration.java:43`); `pat.create` is
  `GLOBAL_SELF` / `ACCOUNT`, so pause, block, payment and lifecycle never refuse it; capabilities cover only TENANT and
  TENANT_FINANCE actions; the blueprint's `x-policy WEB_ACCOUNT` on both operations while the RPCs require a company
  session; approval needs `read` and accepts a client id up to 2048 characters against the blueprint's 300; the gateway
  drops `ConnectedApp.tenant_id` and still describes one row per app; legacy `POST /users/me/access-tokens` under a B2B
  session still issues unbound tokens (so `createAccessToken` stays withheld in this build — contracts §2); `consent.js`
  reads neither `tenant_required` nor `tenant_grant`; approval checks no MCP availability (`FREE_MCP` false); tokens and
  grants of a removed member are not revoked until TAS-323; credential refusals may arrive as `SCOPE_DENIED` (A127).
- **Mock answers where the blueprint is silent** (`src/api/mock/MockTenantServer.ts`, `MockAccessTokens.ts`,
  `mockCompanies.ts`; shared server state `taska.mockServer.v10` since the 2026-12-01 merge train — v6 on its own branch) — the mock's choices, not the blueprint's behaviour:
  - createTenantPersonalToken checks in the service's order — the `refuseNext` hook (right after the bearer resolves
    to a session) → body shape and the `Idempotency-Key` (a canonical UUID, else 400 `VALIDATION_FAILED`) → credential
    (the account session 403 `SESSION_REQUIRED`, another company's 403 `TENANT_MISMATCH`) → a missing or DELETED company
    404 `TENANT_NOT_FOUND` → ACTIVE membership 403 `MEMBERSHIP_INACTIVE` → platform flags 403 `CAPABILITY_DISABLED`
    with empty `reasons` → name, scopes, lifetime 400 → replay → cap 422 `QUOTA_EXCEEDED`. The deployed gateway
    validates the body schema before the credential (measured 2026-11-30: an empty body without a token → 400,
    `b161fba9-9f49-414e-a1eb-b0e455f1a06a`).
  - The replay digest is the tenant, the name as sent, the sorted scopes and the lifetime; after 60 s the receipt keeps
    the key and drops the secret, so a late retry — or one for a token since revoked or expired — answers 409
    `INVALID_STATE`; receipts older than a day are purged (unreachable from the UI).
  - Scopes `["write"]` alone answer 400, where `d2d9a55d` canonicalises them to `read,write`; unreachable from the UI,
    which always sends `read` with `write`.
  - Flags are platform-wide (`PLATFORM-FLAGS.md`): the hook `platformFlags` with `PERSONAL_API_TOKENS` (default true)
    and `FREE_PERSONAL_API_TOKENS` (default false); FREE is read from the company's plan.
  - `VALIDATION_FAILED` carries no violations; there is no rate budget, only the `refuseNext` hook (429
    `RATE_LIMITED` with `retryAfterSeconds`); the replay receipt lives in page memory for 60 s; the cap counts legacy
    and company tokens, unexpired only.
  - Token metadata and connections live in the shared server state, so a second tab sees them; never a secret or a
    hash. Creating or revoking a company token sends no notification.
  - `DELETE` of a connected app canonicalises the `appId`, removes every row of that app and answers 400
    `INVALID_ARGUMENT` for a non-UUID, as the flag-off mock does.
  - Seeds: Anna's two unbound tokens, «Northwind deploy bot» (Northwind) and «Globex weekly export» (Globex) — both
    FREE, so Create refuses there by default; connections: Claude in Northwind and in Initech, ChatGPT with no company.
- **TAS-542 merged and deployed after this pass started — not taken in it** (backend PR #341, `4c23a32c`; develop
  `d2d9a55d`; the pass's scope stays at develop `a0499412`, the owner's rule). What it ships, read in develop's
  `openapi.yml` and the blueprint at `d2d9a55d`:
  - `POST /api/v1/account/tenant-tokens` is now in **`openapi.yml`** (WEB_TENANT of the same company, `Idempotency-Key`
    a required canonical UUID; same body; answer `TenantPersonalTokenCreatedDto` = `{metadata, secret}`). Probe
    2026-11-30, no token: empty body → 400 `VALIDATION_FAILED` (`6f4b0c33-6a9f-461f-97a2-5f20199bce80`), a valid body →
    401 (`794050da-9ba1-4fe2-b6c2-11cc4c5a8f15`) — deployed. The shape this build sends and reads is the same; the
    answer's metadata now also carries `tokenPrefix` and a nullable `lastUsedAt` (K4), which this build sets to `""` and
    `null` instead of reading.
  - `tenantId` (nullable) is declared on `PersonalAccessTokenDto` and `ConnectedAppDto` (K3, K5) — the exact field this
    build already reads as optional; the connected-apps order is now `connectedAt` desc, `appId` desc, `tenantId` nulls
    first, though its text still says «Одна строка на приложение» (only the order changed). The gateway now refuses
    `SESSION_REQUIRED` / `TENANT_MISMATCH` itself before the RPC, with the same codes (api-contract-guard, field by field).
  - `DELETE /users/me/connected-apps/{appId}` takes an optional `tenantId` query (K6): without it, every company.
  - `pat.create` is in the company's capabilities with `disabledFlags` (K7); `Problem.details` carries
    `maxLifetimeDays`, `limit`, `disabledFlags` (K10); both operations' `x-policy` is WEB_TENANT; OAuth approval runs
    `admitOAuth` and refuses `CAPABILITY_DISABLED` with `disabledFlags` (K9, `TenantOAuthGrantGrpcService`).
  - **Moving to it changes:** Disconnect becomes per company (the request carries the row's `tenantId`; the app-wide
    confirm sentences and the removal of every row of the app give way to one row and «…from {Company}»); Create token
    can follow `pat.create` (a capabilities read per company, the refusal named by `disabledFlags`); the quota sentence
    takes `details.limit`; the created row reads `tokenPrefix` / `lastUsedAt` from the answer; `docs/contract/openapi.yml`
    is re-pinned past `a0499412`. Everything else in this entry stands. A new story, not this pass.
- **Turning the flag on** additionally needs K1, K3, K5, K6 (K7 for the capabilities criterion), TAS-536, TAS-316/317,
  the auth-service facts adapter, TAS-323 and A127. **K1, K3–K7, K9 and K10 are done in TAS-542 (above)**, the facts
  adapter with them (`TenantPersonalTokenFacts`, `TenantIntegrationFactsConfiguration`); what is left from this list is
  TAS-536, TAS-316/317, TAS-323 and A127 — plus `/account`'s credential (the A127 bullet above).
- **Removal:** delete with the flag, after the probe.

### TAS-544: choosing one company for an app's OAuth connection ships ahead of the gateway and of the consent page's hand-off

> **At develop `51aeb232` (TAS-556):** the route is in the yml and the body is exactly `{tenantId, authorizationRequestId}` (the five-field body was a 400 — fixed); answer `{grantId, tenantId, redirectPath}`; 403 `ACCOUNT_MISMATCH` (does not consume the request, BA7 — closed at `55021b13`: the code is in `ErrorCodeDto`) and 409 `INVALID_STATE`. oauth-server's consent page knows `tenant_choice=cancelled` (TAS-543). Not measured: the stand is classic.

- **Endpoint, at the pass's pin develop `d2d9a55d`** (read in develop's `docs/b2b/contracts/b2b-openapi.yaml`; the
  repository's vendored copy is pinned at `758f8fc6` and TAS-537 owns re-pinning it): `POST
  /api/v1/auth/tenant-oauth-consents` (approveTenantOAuthGrant, `x-policy` WEB_TENANT, `Idempotency-Key`, body
  `OAuthConsentRequest` `{clientId, tenantId, scopes, authorizationRequestId, approved}`, 201 `OAuthConsentResult`
  `{grantId, tenantId, redirectPath}`). Delta from `758f8fc6` (all from TAS-542, `b06d16ed`): `clientId` `maxLength`
  300 → 2048; `x-policy` WEB_ACCOUNT → WEB_TENANT; `scopes` now says read is mandatory and write never without read.
  Sent with the chosen company's session after `enterCompany` — the account session is refused `SESSION_REQUIRED`,
  another company's `TENANT_MISMATCH` (`TenantOAuthGrantGrpcService.tenantSession`). Not in `openapi.yml` at
  `d2d9a55d`; the gateway lists the path in `RestErrorContract.COMPANY_PATHS` and routes nothing to it.
  Backend: TAS-498 (gRPC, merged), TAS-542 (`admitOAuth`, merged); the route and the consent page are
  [TAS-543](https://jira.ozero.dev/browse/TAS-543) (To Do, no branch or PR).
- **Observed (2026-11-30, no token):** `POST` → 404 «No static resource» (rids `61effe4f-df5c-4881-b302-8c5d7fe9cf75`,
  `9a014948-9932-407a-810b-c4aa12e64341`; `GET` the same, `2a183dfc-f2de-47dd-8105-b0dc11251eb5`) — not deployed, as on
  2026-11-20 (`cdaf73e2-544e-4943-b32a-04a4eca14e9d`). oauth-server's `consent.js` (static, develop) reads only `state`
  from its address: it never hands the reader to the app and never posts `tenant_grant`, so in company mode
  (`OAUTH_TENANT_GRANTS_ENABLED`) every Allow is refused `access_denied` by `TenantGrantConsentProvider`.
- **Compensation: none.** Behind `VITE_TASKA_TENANTS`. Off (the stand): no `/connect` route, no capture in
  `main.tsx`, no `dist/connect/index.html`, and `approveTenantOAuthGrant` throws `TenancyUnavailableError` without a
  request in both implementations; no screen changes. On: the step is built against the blueprint and the mock; it
  cannot run end to end anywhere until TAS-543 is deployed.
- **What the UI assumes where nothing is stated — the frontend's proposal in TAS-543, kept in one module
  (`src/lib/connectRequest.ts`), each removable:**
  - **Entry.** The consent page in company mode, without `tenant_grant`, sends the reader with `location.replace` to the
    app's `{base}connect?state=…&client_id=…&scope=…` (an absolute URL from oauth-server's configuration —
    `https://taska.ozero.dev/connect` on the stand; a path and a query, never a fragment; values `encodeURIComponent`;
    `scope` the pending request's scopes, space-separated). The app captures it before the router (precedent
    `/auth/callback`, TAS-426), validates it, and clears the query. Pages serves the path from a copy of `index.html`
    in `dist/connect/` (companies build only).
  - **Exit.** After the approval, `location.assign(new URL(redirectPath, origin))` — the consent page then posts
    `tenant_grant` with `decision=allow` (not built: TAS-543). **Cancel** sends nothing to the gateway and goes to
    `{origin}/consent?state=…&tenant_choice=cancelled` — a parameter oauth-server does not know.
  - **The oauth-server origin** comes from a new build variable, `VITE_TASKA_OAUTH_ORIGIN` (an `https:` origin with
    nothing after it; `http:` only for localhost). The blueprint says nothing about where the app gets it. Unset or
    invalid: the step neither enters a company nor approves, and Settings → Connected apps keeps TAS-509's one line. The
    variable is set only for a build whose stand's consent page already hands off. If TAS-543 adds the origin to the
    answer, it is compared with the variable and a mismatch refused.
  - **Inbound validation before any row is drawn** (an approval uses up the request for the account: a second one, even
    for another company, is 409 `INVALID_STATE`, `TenantOAuthGrantStore.replay`): `state` `^[A-Za-z0-9_.~=-]{1,256}$`;
    `client_id` 1–2048 characters, no surrounding space, passed through byte for byte; `scope` non-empty unique
    space-separated tokens from read, write, offline_access, **read required** (oauth-server refuses an authorization
    request without read; the store refuses an approval without it). Body scopes: read → `["read"]`, read write →
    `["read","write"]`, offline_access dropped (the consent provider exempts it).
  - **The request and its keys live in the tab's `sessionStorage`** (one key, `taska.connectRequest`), not in memory
    as the story's REST section said: memory cannot keep the step on a reload, and a reload after a committed approval
    would become a 409 the reader cannot recover from while an unclaimed grant waits on the server. One key per pair
    of request and company; a 401 renewal resends the same bytes. Dropped on Cancel, on 409 `INVALID_STATE`, ten
    minutes after capture, on sign-out and when a new capture replaces it; kept through the hand-off, so Back from the
    consent page replays the same key and gets the same grant. Never in the DOM, router state, the remembered address
    (`/login` remembers only `/connect`), localStorage or the console.
  - **The answer is checked** (both implementations, one place): `grantId` a lowercase canonical UUID; `tenantId` the
    chosen company; `redirectPath` 1–2000 characters starting `/consent?`, no backslash, `#`, control character or `//`;
    resolved against the origin it keeps the origin and the path `/consent`, and its query is exactly `state` and
    `tenant_grant`, once each, whose decoded values equal the captured state and `grantId` (Java's `URLEncoder` writes
    `~` as `%7E`). A 201 that fails is not followed; the choice stays locked, because an approval now exists.
  - **Refusals are read per call.** Entering: `MEMBERSHIP_INACTIVE` marks the row for the visit; 404
    `TENANT_NOT_FOUND` and the mock's 409 `INVALID_STATE` are a company that can't be opened; a failed entry approves
    nothing. Approving: 409 `INVALID_STATE` is a used-up or expired request; `CAPABILITY_DISABLED` carries
    `details.disabledFlags` (MCP, FREE_MCP), never `reasons`; 503 may follow a commit (DEADLINE_EXCEEDED → 503
    `DEPENDENCY_UNAVAILABLE`), so it locks the choice like any 5xx and the retry reuses the key and body. The tab's
    company is closed by `MEMBERSHIP_INACTIVE`, `TENANT_MISMATCH`, `TENANT_REQUIRED`, `TENANT_NOT_FOUND` from either call
    — on the row, never by leaving `/connect`. The code is read from the Problem body: the path is in `COMPANY_PATHS`,
    which answers Problem in trusted mode — the mode the approval RPC itself needs.
- **Found on develop `d2d9a55d`, recorded, not compensated:**
  - The approval does not check the pending authorization: the account of oauth-server's session, the client and the
    scopes are judged only when the consent page claims the grant, after the request is used up — a mismatch shows as
    `access_denied` / `invalid_scope` there, which the step cannot foresee. Ask (TAS-543 addition): auth-service checks
    the pending request (by a state digest from oauth-server, or a short-lived hand-off ticket oauth-server signs), the
    body shrinks to `{tenantId, authorizationRequestId}`, and a mismatched account is a new 403 `ACCOUNT_MISMATCH`.
  - `admitOAuth` checks only the plan and the MCP flags: a paused, blocked or not-yet-paid company still gets a grant
    that every MCP operation then refuses. Ask (new, low): `CAPABILITY_DISABLED` with `reasons` OWNER_PAUSE,
    PLATFORM_BLOCK, PENDING_FIRST_PAYMENT.
  - FREE_MCP **is** checked at approval since TAS-542 (K9): «TAS-509»'s «approval checks no MCP availability» is out of
    date.
- **Mock answers where the blueprint is silent** (`src/api/mock/MockTenantServer.ts`; shared server state
  `taska.mockServer.v11` since the 2026-12-01 merge train — v7 on its own branch) — the mock's choices:
  - Order: 401 without a live session → the `refuseNext` hook → body and key (a canonical lowercase UUID, `approved`
    true, scopes with read) else 400 `VALIDATION_FAILED` — where the body is invalid the mock refuses earlier than the
    service, which validates the client, the state and the read rule only inside the store, after membership → the
    account session `SESSION_REQUIRED`, another company's `TENANT_MISMATCH` → a missing or DELETED company 404
    `TENANT_NOT_FOUND`, which closes the tab's company (TAS-509's precedent; the service has no such step — a deleted
    company's session already fails the session check; unreachable from the UI) → flags (`MCP` false, or a FREE plan with `FREE_MCP` false — the default) 403
    `CAPABILITY_DISABLED` with `details.disabledFlags` → membership not ACTIVE `MEMBERSHIP_INACTIVE` → replay by (user,
    key): another body 409 `IDEMPOTENCY_CONFLICT`, past the window 409 `INVALID_STATE`, else the same grant → an existing
    (user, state) approval 409 `INVALID_STATE` → a new grant with a ten-minute claim window.
  - Any well-formed state counts as pending and the client and account as matching — only oauth-server could judge
    them. The state is stored only as a SHA-256 digest. No connected-app row is created: only the consent page's claim
    makes one.
  - Hooks: `refuseNext`, `delayMs`, `loseAnswer` for `approveTenantOAuthGrant`; `platformFlags.MCP` / `FREE_MCP`;
    `consentClaimWindowMs`.
- **Turning the flag on** additionally needs TAS-543 deployed (the gateway route in `openapi.yml`, the consent page's
  hand-off, `tenant_grant`, `tenant_choice=cancelled`, `tenant_name`), `TASKA_B2B_TENANT_OAUTH_ENABLED` and
  `OAUTH_TENANT_GRANTS_ENABLED` on together, legacy unbound connections revoked (they stop working when the oauth-server
  flag goes on), and `VITE_TASKA_OAUTH_ORIGIN` set for that build.
- **Removal:** the entry and exit bullets go when TAS-543 lands with whatever its ADR decides (the capture module and the
  cancel address are rewired if it differs); the inbound scope mapping and the mock's «any state is pending» go with the
  pending-request check; the rest is deleted with the flag, after the probe.

### TAS-507: one account name and photo across companies — today's routes, and what waits for TAS-366 and TAS-477

> **At develop `38459ba2` (TAS-592):** the photo upload's availability and limits are on `/users/me` (`avatarUpload`), the size cap is 2 000 000 bytes, refusals `AVATAR_SIZE_INVALID` and `CAPABILITY_DISABLED` (`AVATAR_UPLOAD`); the photo routes are session-only (`x-pat-scope: session`). Read by the UI in both builds (DESIGN §4.59 R10).

> **At develop `51aeb232` (TAS-556):** `PATCH /users/me` is session-scoped (PAT and OAuth → 403 `SESSION_REQUIRED`); the account name is 1–128 code points everywhere, the join form's maximum moved to 128. Avatar answers are presigned URLs only (TAS-550); confirm with `AVATAR_UPLOAD` off → 403 `CAPABILITY_DISABLED`, said by DESIGN §4.54.

Read at develop `d2d9a55d` (2026-11-30). The blueprint has no profile or avatar operation; the
four write routes are today's, already global to the account, and deployed (no-token probes:
`PATCH /users/me` 401 `6c577c0c-6a40-4d12-bbdf-f3d3d7e3ed88`, upload-url 401
`1de0c60c-b1ff-4a5e-b656-9b30861d87da`, confirm 401 `8ff9e4c2-a377-4120-b2b7-400ab1699a92`,
`DELETE /users/me/avatar` 401 `cedcea68-2ae9-4207-96d1-bb1d94be4a50`). Asks: A168, A166, A167 on
[TAS-477](https://jira.ozero.dev/browse/TAS-477) (comment 15608; A168 was first filed as A160, which
TAS-508 holds on TAS-461); A161–A165 on
[TAS-366](https://jira.ozero.dev/browse/TAS-366) (comment 15609).

- **Confirm can fail after it has written — the one compensation.**
  `POST /users/me/avatar/confirm`: `ProfileServiceImpl.confirmAvatarUpload` replaces the avatar
  row and deletes the old object, then presigns the new link; a storage error at that last step
  answers 404/403/500/503 although the photo was replaced. The UI therefore re-reads
  `GET /users/me` once after **any** confirm failure and words the notice from what the server
  holds, comparing `avatar.id` with the id taken when the file was chosen (DESIGN.md §5.9
  «Confirm отказал»). Cost: +1 read, only after a failed confirm, never retried. **On the
  mock:** `presign-fails` in the file name makes the confirm write the row and delete the old
  object, then refuse `UNAVAILABLE` «Storage service unavailable» (`S3ExceptionHandler`'s words
  for a store it could not reach); with `object-lost` as well, the next read answers
  `avatarUnavailable: true`. `profile-read-fails` writes and refuses the same way, then refuses
  the next `GET /users/me` once; with `confirm-fails` instead, the confirm refuses before
  writing. The confirm's triggered refusals and the refused read carry a request id, as every
  gateway refusal does (`X-Request-Id` and the body's `requestId`); the read's sentence is the
  mock's own and no screen prints it. **Removed by** A165 (TAS-366: confirm answers 200 once it
  has written; its cheapest form, a 200 without a link when the presign fails, reaches the
  existing no-link branch of `useOwnPhoto.ts` with no client change): delete
  `afterFailedConfirm` and its two "may or may not" sentences, DESIGN.md §5.9 «Confirm
  отказал», the `presign-fails` and `profile-read-fails` switches, and this bullet. A confirm
  that answers 200 without a link still costs that branch's one re-read.
- **The avatar bound is the contract's 2,097,152, not D142's 2,000,000.** The contract's
  `CreateAvatarUploadUrlRequestDto.sizeBytes` says `maximum: 2097152` and auth-service enforces
  that at both legs; D142 and `docs/b2b/async-and-files.md` say 2,000,000 decimal bytes as a
  typed property no route carries. The client keeps `AVATAR_MAX_SIZE_BYTES` from the contract —
  its own 2,000,000 would refuse files the server stores. No compensation. **Changes with**
  A162/A163 (TAS-366): the bound comes from the profile read and the literal goes.
- **No effective avatar-upload capability (D90, D123, D124).** The platform flag `AVATAR_UPLOAD`
  exists, but no route returns it and the profile service never checks it;
  `account.avatar_write` is account-level and outside `/tenants/…/capabilities`. The UI offers
  upload and replace unconditionally, as before. No compensation. **Changes with** A163/A164.
- **The allowed avatar refusals are unnamed.** Today's contract lists 400/401/404 with no
  reasons; the UI prints the server's sentence and request id (`useOwnPhoto.ts`). **Changes
  with** A164 (TAS-366): reasons per route, read by code.
- **D221 is not enforced on the classic profile.** All four write routes say `x-pat-scope:
  write`, so on the stand a write-scoped PAT or OAuth client can rename the account and replace
  or delete its photo (read in code, not measured with a PAT); native refuses at the RPC layer
  with a bare 403. The UI sends only web sessions, so nothing on the client depends on it.
  **Closed by** A168 (TAS-477) and A161 (TAS-366): `x-pat-scope: session`.
- **Two rules for a name's length.** The account name is 1–128 code points (`DisplayNames`,
  `PATCH /users/me`); the blueprint's `Membership.displayName`, `AcceptInvitationRequest` and
  PR #339's `TenantMemberDto` say `maxLength: 120`. The client keeps any non-empty name on a
  member row (`src/api/tenantMembers.ts`), so nothing goes blank. **Closed by** A166 (TAS-477,
  with TAS-321).

### Closed by TAS-388 (backend PR #219, merged `ce189843` and deployed 2026-10-23): `login` left `GET /users/me`, `actorLogin` left the audit log

- **Endpoints:** `GET /api/v1/users/me` (`ValidateAccessTokenResponseDto`);
  `GET /api/v1/readonly/audit-entries` (`AuditEntryDto`); the raw `auth.users` and
  `admin_audit_log` through `GET /api/v1/readonly/catalog` and
  `GET /api/v1/readonly/{service}/{table}`.
- **What changed:** `/users/me` has no `login`; `AuditEntryDto` has no `actorLogin` and
  carries `actorDisplayName` and `actorEmail`, both nullable; `actorUserId` unchanged.
  `auth.users.login` is dropped (`auth-service` `0007-remove-user-login`).
  `admin_audit_log.actor_login` is **renamed** to `actor_display_name` (type `text`, the
  `NOT NULL` of `0001-admin-audit-log` kept), so historical rows show the old login there,
  and `actor_email varchar(320)` is appended after `created_at`, `NULL` for historical rows
  (`admin-service` `0003-audit-actor-identity`).
- **What the Java says that the yml does not** (read at `ce189843`): admin-service refuses
  an admin write whose actor name or email is blank (`requireNonBlank` on both, 400
  `INVALID_ARGUMENT`), and `users.display_name` is `NOT NULL` with an invite's blank name
  defaulting to the address's local part, so every row written after the deploy carries
  both. The gateway sets each audit field only when the gRPC entry has it and writes `null`
  otherwise; the adapter treats absent and `null` alike. The email-only, id-only and empty
  actor states DESIGN.md §5.8 draws are legal under the contract and unreachable today; they
  are covered by unit fixtures, not by the mock's seed.
- **Compensation:** none. Nothing reads `login` or `actorLogin`, and there is no fallback
  to either; the audit actor is never resolved client-side from `actorUserId`.
- **Measured on the stand** after deploy run `39964284871` (green 13:57Z), from the owner's
  signed-in tab: `GET /users/me` 200 without `login` (`7447bdf2-eefa-41d8-837e-c9e7630fa5a5`);
  `auth.users` columns without `login` (`680a50a0-2e1a-473f-9432-60d7e0e465a6`);
  `GET /readonly/audit-entries` 200, 23 historical rows, each `actorDisplayName: "admin"`,
  `actorEmail: null`, no `actorLogin` key (`902d999c-6b68-440f-bdab-cfd6de9c9a66`).
- **Between the deploy and TAS-389's merge** the stand ran `main` against the new gateway: a
  bare "@" under the name in the profile menu and on My profile, a `login` column of "—" in
  Users, and "—" in every audit actor cell. Nothing failed.

### Closed by TAS-149 (backend PR #155, merged `ed064ade` and deployed 2026-10-23): `PATCH /projects/{id}` and the project's description and colour

- **Endpoint:** `PATCH /api/v1/projects/{projectId}`, and `description` and `color` on
  `CreateProjectRequestDto` and `ProjectResponseDto`.
- **Was:** none of it in the contract; the dialog ran on the mock, and against the gateway
  Save met a 405 ("not on this gateway yet") from 2026-09-12 to 2026-10-23.
- **Now, in the contract and on the stand:** an absent field keeps, `null` clears to SQL
  null, a string sets; a blank or whitespace description becomes `null` on create and on
  update (`normalizeDescription`), so no `""` exists on the server — the "legacy blank" this
  entry once described was only ever the mock's. ADMIN-only; the answer carries
  `currentUserRole`. The gateway parses the body by hand: unknown or immutable keys, a
  non-string value, a missing body and `name: null` or blank answer 400; `{}` is a 200
  no-op. Checks run validation → not found → non-member 403 → non-ADMIN 403 → archived
  400 `PROJECT_ARCHIVED` (see the #159 entry below). The proto numbering and the
  membership `SELECT`s raised on TAS-145 were settled before the merge.
- **Probed after the deploy** (run `39969103400` green 14:39:54Z, develop `d20ba0bc`): without
  a token, `PATCH` and `DELETE /api/v1/projects/{uuid}` answer 401 (were 405;
  `806c14f9-5166-44d7-90b3-edffbe3e672c` for the DELETE). `/projects/not-a-uuid` now answers
  404 with an empty body for every method — the edge's path match wants a well-formed UUID —
  so a "deployed?" probe must use one.
- **Compensation:** none left. The 405 notes are gone with TAS-149.

### Backend PR #159 (TAS-146), merged `fcbbaac8` and deployed 2026-10-23: archiving a project — what the yml does not say

- **Endpoint:** `DELETE /api/v1/projects/{projectId}`, and every read and write scoped to a
  project.
- **Superseded before shipping.** TAS-149 was first written (PR #95, 2026-10-20) against
  #159's head `97464fe`, where an archived project stayed in `GET /projects` and every issue
  read of it answered 400. The PR merged at `919c1d6d` the other way round, and the entry
  that described the old head is replaced by this one.
- **Read in the Java at develop `d20ba0bc`:**
  - `GET /projects` and `GET /project-stats` leave archived projects out for every caller
    (`archived_at IS NULL`); unscoped issue search derives its projects from the same list.
    No route lists archived projects. None restored one at `d20ba0bc`; since `a0499412`
    `POST /projects/{id}/restore` does, in the native tenant profile only (TAS-540, entry
    «Project restore and the archive preconditions exist only in the native tenant profile»).
  - Reads stay open: the project, `/context` (labels included), issues, board, by-key,
    comments, watchers, work log (`ArchivedProjectIssuesIntegrationTest`).
  - `DELETE` has no body and answers 200 `ProjectResponseDto` with `archivedAt` and
    `currentUserRole: "ADMIN"`; a repeat answers the stored row (same `archivedAt`, no new
    event); 404 for a missing project; 403 "Project ADMIN role is required" for a non-member
    and for a member below ADMIN.
  - Every write answers 400 `{"code":"FAILED_PRECONDITION","message":"Project is
    archived","details":{"reason":"PROJECT_ARCHIVED"}}` — issue-service (membership →
    archive → role), workflow-service (same order), member writes (membership → archive →
    role and last-admin), the type registry and `PATCH` (ADMIN → archive). An outsider is
    never told: 403 or 404 as before. `FAILED_PRECONDITION` alone does not identify it (the
    last-admin refusal shares it); the client keys on `details.reason` only.
  - During a partial rollout an issue or workflow service in front of an older
    project-service answers 503 "Project service does not support archive-aware writes".
  - Members at the moment of archiving, minus the archiver, get `PROJECT_ARCHIVED` (title
    "Project archived", body "Project {name} was archived", `projectId` set, no `issueId`);
    `/meta` lists it.
- **TAS-417 (2026-10-26):** backend TAS-394 gives the last-admin refusal `details.reason = LAST_ADMIN`; the members dialog keys on it, and any other `FAILED_PRECONDITION` gets the action's generic refusal.
- **Compensation:** none. The board reads `archivedAt` from `/context` and offers no write
  on an archived project — the contract states the server enforces it, so this is the
  project's property, not a workaround (DESIGN.md §5.7).
- **Seen live on 2026-10-24** (TAS-397's smoke, on the owner's word, throwaway project `MVPRUN`
  `e6cdadb9-…` with `smash_buster` re-added as MEMBER first — request `bee81654-902d-4f9d-8012-b53e2df1c852` → 201):
  * archived from the Edit project dialog by `admin` (the archive request's own id was not
    captured); right after it the board showed the archive line and no New (screenshot);
  * a repeated `DELETE` answered 200 with `archivedAt` `2026-10-24T19:20:10.985852Z` and
    `currentUserRole: "ADMIN"` (`80480034-d358-47aa-aa82-735fa0f549b3`); with the first DELETE's
    answer not captured, idempotency stays read from the Java, not compared;
  * `GET /projects/{id}` 200 with the same `archivedAt` (`683e23c8-ae32-452c-ae21-ebb1f39f2c17`); the issue
    read 200 (`016ec34d-0bcc-4017-889d-4ea1d07182ed`);
  * creating an issue and adding a comment answered **400** `{"code":"FAILED_PRECONDITION",
    "message":"Project is archived","details":{"reason":"PROJECT_ARCHIVED"}}`
    (`58513f7e-6397-4c84-af15-55b65c075180`, `56c4c74e-8385-484d-b84d-9e8b6c505a2c`);
  * `GET /projects` (`9362faab-…`) and `GET /project-stats` (`dea7c1f3-…`) answered 200 without it;
  * the member's bell showed «Project archived» / «Project MVP run 2026-10-24 was archived» as a
    row without «Nothing to open» — so it carries `projectId` and routes to the board (§4.12); the
    click itself was not reported. That the archiver gets none is read in the Java; A's bell was
    not checked. The neighbouring rows titled «You were added to a project», «Your project role
    changed» and «You were removed from a project» read «Nothing to open»: for the first two that
    means no `projectId` (asked as [TAS-415](https://jira.ozero.dev/browse/TAS-415)); removal reads
    that way by design (§4.12 excludes it).
  * **TAS-417 (2026-10-26):** backend TAS-415 (#227) puts `projectId` on «added to a project» and «role changed», so those rows open the board now; rows written before the deploy keep none.

### Closed by TAS-202 (2026-10-24): `RestTaskaApi.getBoard` mapped the board shape from before backend #205

- **Was:** after backend #205 (TAS-213, merged `d20ba0bc`) the client's `getBoard` / `toBoardIssue`
  still sent `issueType` as required, read labels as ids and had no `unplacedIssues`; no screen
  called it.
- **Now:** the board reads `GET /projects/{id}/board?includeDone=true` in the #205 shape in rest
  and mock, and draws `columns` and `unplacedIssues` as sent (DESIGN.md §4.9). What the
  merged Java says that the yml does not is in the four board entries below.

### Closed by TAS-438 (2026-10-27): Creating from a column's «+» cannot choose the status: «+» only on the `TODO` column

- **Endpoint:** `POST /api/v1/projects/{projectId}/issues` (develop `be5085e5`).
- **Observed:** `CreateIssueRequestDto` has no status; issue-service always creates in `TODO` (`IssueServiceImpl`, `INIT_STATUS`). «+» on In Review used to create the issue in To Do (owner, 2026-10-26).
- **What the UI does:** «+» only on the column whose `statusKey` is `TODO`; no such column — no «+», «New» stays. The form from «+» is titled «New issue in {Status}» and disables types whose workflow lacks the status (DESIGN.md §4.9, §5.5). No create-then-transition.
- **Switch-off:** when the vendored contract gains `statusKey` on create — «+» on every column and the form sends it (DESIGN.md pairs gated on TAS-428).
- **Jira:** [TAS-428](https://jira.ozero.dev/browse/TAS-428).
- **Closed by TAS-438 (2026-10-27):** «+» stands on every column of the board and sends that column's `statusKey`; «New» sends none, so the issue starts in `TODO`. The form disables a type whose workflow lacks the status, and a refusal (`STATUS_NOT_IN_WORKFLOW`, a malformed key) shows in the form's ErrorNote with the server's words. The mock refuses the same way. Read from backend code at `cbd3f0af`, not probed on the stage.

### Closed by TAS-438 (2026-10-27): The board is capped at 200 per column and no route continues a column

- **Endpoint:** `GET /api/v1/projects/{projectId}/board?pageSizePerColumn=…` (backend TAS-392).
- **Observed:** a column (and «Outside their workflow») holds at most `pageSizePerColumn` issues (max 200) with `totalCount`/`hasMore`. The yml's advice to continue through issue search does not work: search is newest first, matches `statusKey` across types, has no `labelId`, needs `query` ≥ 3 and returns cards without labels, assignee profile or version.
- **What the UI does:** sends 200, filters on the server, shows true counts and the foot «{n} of {total} shown. Filter to find the rest.» with no «Show more»; the link picker offers the unfiltered board's first 200 per status with a note.
- **Switch-off:** a keyset continuation route — then «Show more» per DESIGN.md §4.9.
- **Jira:** [TAS-430](https://jira.ozero.dev/browse/TAS-430).
- **Closed by TAS-438 (2026-10-27):** «Show more» reads `GET …/board/columns/{statusKey}/issues` with the last drawn card as the exclusive cursor (`afterCreatedAt`, `afterId`), the board's filters, `includeDone=true` and `pageSize=200`; one press is one read, and a re-read of the same filters keeps the column expanded. «Outside their workflow» has no continuation (the route takes only a type's own statuses) and keeps «Filter to find the rest.». The link picker still lists the board's first 200 per status with its note: it reads the board, not a column. Read from backend code at `cbd3f0af`, not probed on the stage.

### Closed by TAS-438 (2026-10-27): The work log total is a client sum, shown only when the list is complete

- **Endpoint:** `GET /api/v1/projects/{projectId}/issues/{issueId}/worklogs` (paged since backend TAS-421); the issue reads carry no time spent.
- **What the UI does:** «Xh Ym logged» is summed on the client and drawn only when the last loaded page says `hasMore: false`; otherwise no total.
- **Switch-off:** `timeSpentMinutes` on the issue DTOs — then the header reads it.
- **Jira:** [TAS-431](https://jira.ozero.dev/browse/TAS-431).
- **Closed by TAS-438 (2026-10-27):** «Xh Ym logged» is the issue's `timeSpentMinutes`, drawn however many pages are loaded; 0 or absent draws no total. The client sum and its «complete list» condition are gone. Read from backend code at `cbd3f0af`, not probed on the stage.

### Closed by TAS-438 (2026-10-27): A stale issue-type reorder is refused like a bad request

- **Endpoint:** `PUT /api/v1/projects/{projectId}/issue-types/order` (backend TAS-418).
- **Observed:** a code set that no longer matches the registry is 400 `INVALID_ARGUMENT` «codes must contain every current issue type exactly once», no `details` — the same code as a malformed body.
- **What the UI does:** the client builds the set from its own registry, so it treats any refusal of this route as stale: the dialog's generic sentence, the request id, a context re-read.
- **Switch-off:** a 409 `ABORTED` or `details.reason = ISSUE_TYPES_CHANGED` — then a dedicated sentence.
- **Jira:** [TAS-429](https://jira.ozero.dev/browse/TAS-429).
- **Closed by TAS-438 (2026-10-27):** 409 `ABORTED` with `details.reason = ISSUE_TYPES_CHANGED` (code and reason together) shows «Issue types changed elsewhere, so the new order was not saved. The list now shows the current types.» with the request id and re-reads the context; any other refusal keeps the general sentence and the server's words. Read from backend code at `cbd3f0af`, not probed on the stage.

### Closed by TAS-417 (2026-10-26): The yml and the server name different rules for the board's `unplacedIssues`

- **Closed:** backend TAS-392 states the own-type rule in the contract (`BoardResponseDto.unplacedIssues`: a status missing from the workflow of the issue's own type, including a type without a workflow).

- **Endpoint:** `GET /api/v1/projects/{projectId}/board`.
- **Contract** (`docs/contract/openapi.yml`, `BoardResponseDto.unplacedIssues`): «Задачи, чей
  statusKey не входит ни в один workflow, использованный для построения колонок» — a status in
  none of the workflows.
- **Server, read at develop `562d84de`** (`BoardServiceImpl.java:219`): an issue lands there when
  its status is not in **its own type's** workflow — so a TASK in a status only BUG's workflow
  has is unplaced, though that status is a column on the same board. Not probed.
- **UI:** draws the group as sent and names it by the server's rule, «Outside their workflow»
  (DESIGN.md §4.9); the mock follows the server. **Compensation:** none.
- **Removal:** asked on TAS-213 on 2026-10-24 to correct the yml description to the own-type
  rule (the code is the intended behaviour; the group's name depends on it).

### Closed by TAS-417 (2026-10-26): The board's card order inside a column depends on the issue type, and the contract does not state it

- **Closed:** backend TAS-392 orders a column `createdAt` asc, then `id` asc, regardless of type, and the contract states it; the client comparator and the mock follow, and `TYPE_RANK` is gone.

- **Endpoint:** `GET /api/v1/projects/{projectId}/board`.
- **Read at develop `562d84de`, not probed:** inside a column the issues come grouped by type —
  TASK, then BUG, then STORY — each `createdAt` ascending, with no `id` tiebreak
  (`flatMapSequential` in `BoardServiceImpl` over issue-service's `status_key, created_at` sort,
  `IssueRepositoryImpl.java:303`).
- **Compensation:** one, narrow. The board draws the server's order, but the optimistic move
  places a dropped card with `compareBoardIssues` (`src/api/boardOrder.ts`, `TYPE_RANK` copies the
  gateway's TASK, BUG, STORY constant; any other type ranks last), so the one re-read after the
  move does not reorder it (DESIGN.md §5.3). It affects only where a card sits until that
  re-read; if the server's order changes, a dropped card jumps once.
- **Removal:** asked on TAS-213 on 2026-10-24 — `createdAt ASC, id ASC` across types, stated in
  the yml. Then the comparator drops its type rank.

### Closed by TAS-417 (2026-10-26): A failed enrichment on the board arrives as "no labels" and "no name"

- **Closed:** backend TAS-392 answers a failed enrichment with 503 (read in `BoardServiceImpl.java:234,256` at `be5085e5`), not with empty labels and names. Read, not probed.

- **Endpoint:** `GET /api/v1/projects/{projectId}/board`.
- **Read, not probed:** when label-service or the profile read fails, `BoardServiceImpl`
  (lines 173 and 198, `onErrorResume`) sends every card with `labels: []` and the assignee's
  `displayName: null` — indistinguishable from "no labels" and "unnamed".
- **Compensation:** none. The card draws what is sent; a null name is a filled circle labelled
  "Unknown assignee", never the dashed "Unassigned" (DESIGN.md §4.4, TAS-202).
- **Removal:** asked on TAS-213 on 2026-10-24 — fail the read with a 5xx and a request id, or
  make both fields nullable with "null = not loaded" in the yml.

### Closed by TAS-417 (2026-10-26): The board read is unbounded, and the board filters it locally because it is complete

- **Closed:** the board now sends `pageSizePerColumn=200` and its filters to the server, and reads true counts; what is left is the cap without a continuation — the live entry «The board is capped at 200 per column and no route continues a column» above.

- **Endpoint:** `GET /api/v1/projects/{projectId}/board?includeDone=true`.
- **Read, not probed:** the gateway never passes issue-service's page size per column, so the
  answer is every issue of the project, closed ones included, each with its full description.
  `includeDone=true` is required: without it the DONE-category columns come back empty.
- **Client:** all four filters (type, assignee, label, text) run locally over that read and send
  nothing (DESIGN.md §5.4). That is correct only while the read is complete.
- **Removal:** asked on TAS-213 on 2026-10-24 — a `pageSizePerColumn` parameter and per-column
  `totalCount` / `hasMore`; then the filters move to server parameters.

### Closed by TAS-438 (2026-10-27): History events name their actor by id only

- **TAS-417 (2026-10-26):** the actor half is closed — backend TAS-398 puts `actor` (a user summary, former members included, `null` when unavailable) on each history event, and Activity names it through the summary, then the members map, then «Unknown». Still live: people inside an `ASSIGNED` payload are ids only and are matched against members (ask in [TAS-431](https://jira.ozero.dev/browse/TAS-431)).
- **TAS-438 (2026-10-27):** the assignee half is closed too — backend TAS-431 puts `participants` (user summaries) on each history event, and «assigned X» names the person from that summary, then the members map, then «someone». Nothing in this entry is live any more.

- **Endpoint:** `GET /api/v1/issues/{issueId}`.
- **Contract:** each history item carries `actorUserId` and nothing else about the person; the
  people named in an `ASSIGNED` payload are ids too.
- **Client:** the issue panel's Activity (`BoardScreen.tsx`) names the actor, and the people in an
  `ASSIGNED` payload, by joining the ids against the `/context` members the screen
  already holds. A former member is not in that list and reads "Someone".
- **Compensation:** none worth the word — a join against data already on screen, no extra read.
- **Removal:** [TAS-398](https://jira.ozero.dev/browse/TAS-398), the backend ask filed on
  2026-10-24: an `actor` `UserSummary` on each history item. Then the actor join goes; the assignee ids inside an `ASSIGNED` payload (`assigneeId`, `previousAssigneeId`) stay joined against members unless TAS-398 takes its optional second half.

### `GET /project-stats`: what the yml does not say

- **TAS-417 (2026-10-26):** backend TAS-394 orders `GET /projects` and `GET /project-stats` by `createdAt`, then `id`, and the yml says so — the «unordered» half below is settled; the mock follows.

- **Read at develop `562d84de`, not probed** (`ProjectStatsService`): the answer covers
  `listMyProjects` (archived projects excluded) and, like `GET /projects`, is unordered (no ORDER
  BY in `findAllByMemberUserId`; the two endpoints run separate queries); cards match by
  `projectId`, so nothing on screen depends on it. There is no `projectIds`
  parameter. A project whose membership vanished between the two internal calls is left out,
  not zeroed. `issueCount` counts every issue of any type and status (`deleted_at IS NULL`);
  `memberCount` is the full count; `members` is the first five by `addedAt`, then `userId`. One
  failing service fails the whole read.
- **Client:** cards take numbers by `projectId`; a project missing from a settled answer reads
  Unknown, never 0 (DESIGN.md §4.8). The face stack is the first four of the five.
- **Compensation:** none. Each read presigns up to 5×N avatar links (BACKLOG, "Member reads
  re-sign every face").

### The avatar routes deployed hours after they merged

- **Endpoints:** all four — `POST /api/v1/users/me/avatar/upload-url`,
  `POST /api/v1/users/me/avatar/confirm`, `DELETE /api/v1/users/me/avatar`,
  `GET /api/v1/users/{userId}/avatar`.
- **Contract:** in the snapshot since backend PR #150 merged into `develop` at
  `368ae77355bd` on 2026-09-14.
- **Observed, not deployed — 2026-09-14 11:14 UTC, without a token:**
  `GET /users/not-a-uuid/avatar` and `GET /users/me/avatar/upload-url` both
  answered **404** `No static resource …` (request ids
  `ead1b87c-8097-4f1a-ae15-383b73643adf`, `47817ea1-001f-4fc8-b64c-b9447eeb51f0`),
  while `GET /users/me` answered **401** in the same run
  (`940ada12-06e9-45e3-b400-1f204e021a58`) — so the 404s were routing, not
  permissions. The owner confirmed the deploy had not happened and asked that the
  stand not be probed while the backend was being fixed.
- **Why it had not deployed, read from the backend's Actions rather than the
  stand:** nothing deployed `develop` on merge when PR #150 landed at 06:31 UTC.
  The auto-deploy to stage (`.github/workflows/deploy-stage.yml`) arrived later
  with PR #156 at `4215398`. Its first run,
  [34844739202](https://github.com/VladislavYurin/taska-backend/actions/runs/34844739202),
  failed at "Set GIT_COMMIT in Dokploy": `DOKPLOY_URL`, `DOKPLOY_API_KEY` and
  `DOKPLOY_COMPOSE_ID` were empty in the job (`curl: (3) URL rejected: No host
  part in the URL`), so the deploy step was skipped. The second run, for
  `f16e772` at 13:31 UTC, failed too.
- **Observed, deployed — 2026-09-14 13:53 UTC, once, after the owner said the
  avatars should now be on the backend:** `GET /users/not-a-uuid/avatar` answered
  **400** `INVALID_ARGUMENT` (`627a2dcc-2eb9-4de3-9514-62aa3685499d`), the path
  converter refusing the id, and `GET /users/me/avatar/upload-url` answered
  **405** `METHOD_NOT_ALLOWED` (`aee41dd7-62d0-495a-ad2e-83f13590da5b`), the path
  mapped for `POST`. `GET /users/me` answered **401**
  (`f0873b76-c90d-4e0e-905c-98c9375bb690`). Both stage-deploy runs still show
  failure, so this deploy did not come from that workflow, and which `develop`
  commit is running is not known from outside. It shipped with
  [TAS-221](https://jira.ozero.dev/browse/TAS-221) open.
- **Compensation, now only on the writes:** TAS-263 (`aac71ed`) deleted the
  read half. The client no longer calls `GET /users/{userId}/avatar`
  (`getUserAvatarUrl` is gone from `TaskaApi`), so the page-session memo of an
  undeployed read (`clientsWithoutAvatarRoutes`) and the menu's "photos are not
  on this gateway yet" band went with it. `isUndeployedRoute` now runs only on
  the three writes — upload URL, confirm and delete — through
  `UserProfileMenu`'s `writeFailureText`, which says "Profile photos are not on
  this gateway yet, so nothing was saved." (or "removed"). Against a deployed
  gateway it never fires.

  The bullet as it stood before TAS-263: every avatar failure still went
  through `isUndeployedRoute` first. Once the current user's avatar read met
  that signature, it was not asked again for the rest of the page session, so
  an undeployed stand cost one 404 per page load rather than one per
  navigation, and the menu offered no photo controls, only the sentence that
  photos were not on this gateway yet. Accepted cost: a tab opened before the
  deploy kept that sentence until it was reloaded.
- **Removed by:** nothing left to remove in code — the signature check is the
  general mechanism every route family uses. The remaining measurement is one
  real upload from `taska.ozero.dev`: the cross-origin PUT to the avatars bucket
  has never been exercised, and its CORS and public URL are configured nowhere
  in the backend repository (see `docs/ai/BACKLOG.md`).

### Closed by TAS-246: the avatar schema declared 5 MB and the service enforced 2 MB

- **Closed 2026-10-07.** Backend [TAS-222](https://jira.ozero.dev/browse/TAS-222)
  (`be6ea7f`, deployed 2026-09-30) put the enforced number in the schema:
  `sizeBytes` is `minimum: 1, maximum: 2097152`, "макс. 2 MB", in the snapshot
  at develop `60d62ee`. The schema and auth-service now agree. The gateway's
  generated `@Max(2097152)` refuses anything over 2 MB with **400**
  `INVALID_ARGUMENT` "Invalid request parameters" before the avatar call
  reaches auth-service. The token check has still called auth-service by then.
  The schema puts no enum on `contentType`, so the size is judged first: a
  3 MB GIF draws the same 400 as a 3 MB PNG. `OUT_OF_RANGE` is now reachable
  only at the confirm, when the re-measured object is over the ceiling.
  [TAS-246](https://jira.ozero.dev/browse/TAS-246) deleted
  `AVATAR_DECLARED_MAX_SIZE_BYTES` and the leg-1 `OUT_OF_RANGE` branch. The rest
  client and the mock now refuse an over-2 MB file first, as `INVALID_ARGUMENT`
  "Invalid request parameters" with no request sent, and only then judge the
  type and the empty file. The confirm's `OUT_OF_RANGE` stays. Read off the
  schema and the gateway's `useValidation=true` generator, not probed.
- **The record below is kept as it stood.**

- **Endpoint:** `POST /api/v1/users/me/avatar/upload-url`, in the snapshot since
  `develop` `368ae77355bd`. Backend PR #150 merged on 2026-09-14 with this
  unchanged.
- **Contract:** `CreateAvatarUploadUrlRequestDto.sizeBytes` is
  `minimum: 1, maximum: 5242880`, and its description says "макс. 5 MB".
- **Runtime:** the size is not checked by the gateway's bean validation alone.
  `S3StorageClient.validateFileParams` reads `storage.max-file-size-bytes` from
  auth-service's own configuration, where it is `2097152` — 2 MB, the same
  number the attachments bucket uses, from a separate configuration block that
  only happens to agree. Read at `368ae77`, the refusals split into two bands:
  - **2 MB < size ≤ 5 MB** passes bean validation and meets `OUT_OF_RANGE` in
    auth-service, which `RestErrorMapper` has no row for, so the gateway answers
    **500** — the same missing row the attachments entry below describes. The
    confirm's re-measure of an over-size object deletes it and answers the same
    500. **Since backend PR #147** (squash `0bfced0`, in develop `1cfe4d7`)
    `RestErrorMapper` has that row (`RestErrorMapper.java:12`), so both answer
    **400** `OUT_OF_RANGE`. That was read in the Java, not probed. TAS-224 moved
    the rest client's synthesised refusal from 500 to match.
  - **size > 5 MB** fails the generated `@Max(5242880)` and the gateway answers
    **400** `INVALID_ARGUMENT` "Invalid request parameters" before the avatar
    call reaches auth-service. The token check has already called auth-service
    by then, so "before auth-service" alone would be wrong. The rest client
    refuses this band with the same status, code and message. The mock has no
    HTTP status to give, so it matches the code and the message.
- **What follows:** a 3 MB image satisfies the schema, passes the gateway, and
  is refused a layer deeper, as a server error until PR #147 and as a 400
  `OUT_OF_RANGE` since. A client that trusts the schema
  offers a person a file the product will not take and discovers it after the
  request.
- **Compensation:** `src/api/avatars.ts` enforces the number that is enforced,
  refusing before a request is sent. The declared one is named beside it and
  never used as a limit, so the disagreement is visible in the file rather than
  resolved silently in its favour. The rest client's refusal for an over-size
  file is synthesised in the shape the gateway would answer.
- **Removal:** [TAS-222](https://jira.ozero.dev/browse/TAS-222), filed
  2026-09-14 — put 2097152 in the schema and add the `OUT_OF_RANGE` row, or
  raise the configuration to 5 MB. **The `OUT_OF_RANGE` row shipped with PR #147.**
  The 5 MB against 2 MB disagreement, and 201 against 200, remain. Either way one constant moves here. It was
  first raised on TAS-129 on 2026-09-12 while PR #150 was open; the comment went
  unanswered and TAS-129 closed as Done, which is why the removal needed a
  ticket of its own.
- **What is still owed here.** Nothing in code. The size refusal has not been
  observed on the stand, and no real upload from `taska.ozero.dev` has been
  made yet (see the deploy entry above).

### The avatar type allowlist and link lifetime are pinned from auth-service's YAML, not from the contract

- **Trimmed 2026-10-07 (TAS-246).** This entry used to cover the size ceiling
  too. Since TAS-222 that number is in the contract (`maximum: 2097152`, see
  the closed entry above), so `AVATAR_MAX_SIZE_BYTES` now follows the schema
  rather than YAML. The content types and the TTL are still pinned from YAML.
- **Contract:** `contentType` is an open string with no enum, and nothing states
  the link's lifetime.
- **Runtime, read at `368ae77`:** `auth-service/src/main/resources/application.yml`
  carries a three-entry allowlist — `image/jpeg`, `image/png`, `image/webp`,
  matched by exact string — as literals, beside the 2097152 ceiling the schema
  now repeats. The bucket (`MINIO_BUCKET_AVATARS`, default `taska-avatars`) and
  the presigned TTL (`MINIO_PRESIGNED_URL_TTL`, default 15 minutes) are
  environment defaults the stand can override.
- **Compensation:** the allowlist and the TTL are constants in
  `src/api/avatars.ts`, beside the ceiling, and the menu states the ceiling and
  the types before a file is chosen. The allowlist is closed where the backend
  can grow it without touching the contract.
- **Removed by:** the contract or a dictionary read stating the limits. None is
  filed; the natural home is the dictionaries read under
  [TAS-217](https://jira.ozero.dev/browse/TAS-217), which does not list upload
  limits today. Same position as the attachment limits entry below.

### The avatar link's lifetime is not on the wire, and the client keeps a link for ten minutes on that assumption

- **Endpoints:** `GET /api/v1/users/me` (`avatar.downloadUrl`, backend PR #193
  head `3bd33ca`, merged as `b88150f` and deployed 2026-10-19), and every
  member row's `avatar.downloadUrl`.
- **Observed** (code, not probed): every read signs the link anew, and nothing
  in `AvatarDto` states when it expires. The lifetime is
  `STORAGE_PRESIGNED_URL_TTL` in auth-service, 15 minutes by default and
  overridable per stand.
- **Client:** `src/lib/ownAvatarLink.ts` keeps the reader's own held link while
  the avatar id is unchanged and the link was adopted less than 10 minutes ago,
  so a focus refetch of `["me"]` does not download the face again. It invents
  no data and re-reads nothing — `api-contract-guard` ruled it cache handling,
  not a compensation (2026-10-17) — but it rests on the 15-minute default. A
  stand configured below 10 minutes would draw an expired link until the next
  refetch, and the `Avatar` fallback would show initials. Member rows are
  re-signed on every list read and are not held (`BACKLOG.md`, "Member reads
  re-sign every face").
- **Removal:** the backend stating the lifetime on both `AvatarResponse`
  protos and both `AvatarDto`s (`downloadUrlExpiresAt`, or `downloadUrlExpiresIn`
  after the upload URL's `expiresIn`) or signing stable links; ready-to-file ask
  in `BACKLOG.md`, "Left by TAS-263" — its Jira key replaces this pointer once
  filed. Until then the 10 minutes stays a constant with this entry
  as its reason.

### Closed by TAS-263: the current user's avatar cost a second read, because `GET /users/me` carried none

**Closed on 2026-10-17 by [TAS-263](https://jira.ozero.dev/browse/TAS-263)
(`aac71ed`).** The second read is gone: the profile menu no longer calls
`GET /users/{userId}/avatar`, `getUserAvatarUrl` is deleted from `TaskaApi`,
and the settled board makes four requests (see "Backend PR #169" above). The
reader's own avatar comes from `GET /users/me` as backend PR #193
([TAS-223](https://jira.ozero.dev/browse/TAS-223), head `3bd33ca`) defines
it: a nullable `avatar` and a required `avatarUnavailable`, `true` when the
gateway's `GetUserProfile` read failed (`UserServiceImpl.java:43-48` at
`3bd33ca`) and `false` when it read the profile, with a photo or without.
`rest` copies the flag only when it is a boolean and leaves it off otherwise.
Every read re-signs the link, so `src/lib/ownAvatarLink.ts` keeps the held
link for an unchanged avatar id for up to ten minutes rather than
re-downloading the face on every focus refetch.

**#193 merged at that head as `b88150f` on 2026-10-19, deployed the same day,
and probed.** A token read of `GET /users/me` answered 200 with `avatar` (an
`AvatarDto` carrying `downloadUrl`, `id` and `objectKey` among its fields) and
`avatarUnavailable: false` (request `0f9c038b-d0d5-458f-98b0-adb3af15d13f`).
That closed the live sub-fact this entry carried until then: before the
deploy `/users/me` carried neither key, so a TAS-263 build would have drawn
the reader's own face as initials, which is why TAS-263 was held until #193
and #195 were deployed and probed. The extract `pr-193-TAS-223.yml` is deleted;
the shape is in the snapshot. The `avatarUnavailable: true` arm is read in
code, not probed (see "Avatar confirm trusts any `objectKey`" below).

The entry as it stood:

- **Endpoints:** `GET /api/v1/users/me`, `GET /api/v1/users/{userId}/avatar`.
- **Contract:** `ValidateAccessTokenResponseDto` is
  `{id, login, email, displayName, status, globalRole}` — no avatar. TAS-129's
  own acceptance criterion said avatar metadata would come back on the profile
  response; nothing merged does that.
- **Compensation:** the profile menu reads `GET /users/{userId}/avatar` for the
  current user when a mount finds nothing cached, finds a cached answer more than
  10 minutes old, or finds the last read failed for a reason other than the
  undeployed route — never on focus. Every read re-signs the link and so
  re-downloads the image. A member row was meant to need no such read, because
  PR #152 declares the avatar inline. At develop `1cfe4d7` it is declared and
  never filled ([TAS-225](https://jira.ozero.dev/browse/TAS-225)), so today the
  profile menu is the only place a face comes from.
- **Removed by:** [TAS-223](https://jira.ozero.dev/browse/TAS-223) (epic
  TAS-210), which puts a nullable `avatar` on `GET /users/me`. It needs no proto
  or service change: `ProfileService.GetUserProfile` already exists and the
  gateway never calls it.

### Closed by TAS-221 (merged and deployed, not probed): avatar confirm trusted any `objectKey`

- **Endpoints:** `POST /api/v1/users/me/avatar/confirm`, `DELETE /api/v1/users/me/avatar`.
- **Contract:** says nothing about whose key may be confirmed.
- **Runtime, read at `368ae77` and not measured:**
  `ProfileServiceImpl.confirmAvatarUpload` checks only that the object exists and
  fits the ceiling. The key is a bare UUID bound to nobody, `user_avatars` has no
  unique constraint on `object_key`, and the key is readable by any
  authenticated user — in the path of the presigned link from
  `GET /users/{userId}/avatar`. PR #152's member rows were to carry it as
  `avatar.objectKey`, and carried no avatar at `1cfe4d7`; since TAS-225
  (backend PR #181, merged 2026-10-12) they carry the avatar, and auth-service
  selects `object_key` for it (`UserRepository.findUsersWithAvatars` at
  `4277199`), and the gateway passes it on: `ProjectMapper.java:148` copies
  `objectKey` into the member row's `avatar` (read at `4277199` by
  `api-contract-guard` on 2026-10-17, not probed). Dropping `objectKey` from
  `AvatarDto` alone would not close this: the presigned link's path carries the
  key too. TAS-221 (the confirm checks the key was minted for the caller) is the
  fix. So one user can confirm another's key and then delete it
  with `DELETE /users/me/avatar`. Separately, confirming the **same key twice**
  deletes the object the saved row points at and then fails, and every later
  avatar read for that user answers 404, because the download presign issues a
  HEAD first. **From PR #152's deploy until TAS-225 this reached further:** the
  member read HEADed every avatar owner with no per-row fallback, so
  `GET …/members` answered 404 in every project that user belongs to. Since
  TAS-225 the member and context reads drop that one face instead
  (`ProfileServiceImpl.java:174-184` at `4277199`).
- **What the user sees of it since backend PR #193 deployed** (head
  `3bd33ca`, merged as `b88150f` and deployed 2026-10-19; this arm read in
  code, not probed — the one probe read answered `avatarUnavailable: false`,
  and reaching `true` needs a broken avatar object on a real account):
  `GET /users/me` reads the reader's own avatar through `getUserProfile`
  (`ProfileServiceImpl.java:54-61`), which has no per-row fallback, so the
  failed presign fails it and the gateway answers 200 with
  `avatar: null, avatarUnavailable: true` (`UserServiceImpl.java:43-48` at
  `3bd33ca`). **For that user this is permanent, not transient**: every
  read answers the same until an upload replaces the row or
  `DELETE /users/me/avatar` removes it. The profile menu says "Your photo could
  not be loaded." and offers "Upload a photo"; it does not offer "Remove photo",
  which it shows only when there is a link, so in the UI an upload is the only
  way out. Before #193 deployed the state was invisible in the menu, which
  drew initials and said nothing.
- **Compensation:** the menu never re-sends a key, and no comment in `src/api`
  licenses a retry of confirm. The mock reproduces the same-key behaviour so the
  defect is visible there rather than papered over.
- **Removed by:** [TAS-221](https://jira.ozero.dev/browse/TAS-221), filed
  2026-09-14 with priority High and to be fixed before PR #150 deploys.
  **Merged** as backend PR #198 (head `f7ca7d5`, merge `b3677a0`) and deployed
  2026-10-19 — the deploy succeeding means migration `0005`'s unique index on
  `object_key` applied. `upload-url` now mints `avatars/{userId}/{uuid}`;
  confirm refuses a key that is neither minted for the caller nor their saved
  legacy key with 404 «An object with this key was not found in the storage.»
  before touching anything, and a repeat of the saved key returns that row
  unchanged (read at `398285c`, **not probed**: a write route on a real
  avatar). The mock follows since TAS-265 and its "mirrors a server defect"
  branch is gone; the menu still never re-sends a key, because nothing needs it
  to. Rows already broken before the deploy stay broken until replaced — that
  is the "permanent for that user" paragraph above, which still holds for them.
  The contract still says neither rule (review remark on TAS-221, not filed).

### Closed by TAS-222: `upload-url` declared 200 and answered 201

- **Closed 2026-10-07**, by the backend alone.
  [TAS-222](https://jira.ozero.dev/browse/TAS-222) (`be6ea7f`, deployed
  2026-09-30) changed the controller to `ResponseEntity::ok`, so the route
  answers the `200` it declares. Read in the Java, not probed. No client change
  was needed or made, because the rest client reads any 2xx as success.
- **The record as it stood:** the endpoint was
  `POST /api/v1/users/me/avatar/upload-url`. The contract said `200`, and the
  controller, read at `368ae77`, answered
  `ResponseEntity.status(HttpStatus.CREATED)`, so 201. There was no
  compensation, because none was needed. The removal was a clause in TAS-222.

### Closed by TAS-225 and TAS-254: member rows never carried an avatar, and one unreadable avatar failed the whole member read

**Closed on 2026-10-17, under this entry's own "Removed by" line, which
TAS-225 met on 2026-10-12.** Two backend merges that day, both read at develop
`4277199`:

- [TAS-225](https://jira.ozero.dev/browse/TAS-225) (PR #181, `3379696`,
  merged as `aef3b68`) is the column and the per-row fallback this entry asked
  for. `UserRepository.findUsersWithAvatars` selects `a.id AS avatar_id`
  again, so a member row carries its avatar. auth-service's
  `enrichWithAvatarUrl` now logs a failed presign and answers that row
  `withoutAvatar` instead of failing the batch
  (`ProfileServiceImpl.java:174-184`). project-service enriches members
  through that lookup, one `getUserDetailsByIds` call per 100 members
  (`ProjectMemberServiceImpl.java:148-149`, `:174`). So a missing object, a
  storage refusal or a storage outage costs that one face, not the list.
- [TAS-254](https://jira.ozero.dev/browse/TAS-254) (PR #182, `b6f6e17`,
  merged as `3979d7e`) fixed what #181 broke on its own: with the avatar
  arriving, auth-service's `ProfileMapper` failed on an avatar with no
  `createdAt`, and project-service's `ProjectMapper.toProjectMemberResponse`
  on a member with no avatar, so `…/members` and `/context` answered 500 (on
  every project, for `/context`, per the TAS-251 row of `JIRA-WORKFLOW.md`).
  Both mappers are null-safe since: `ProfileMapper.toProto(AvatarDto)` sets
  each field only when it is non-null (`ProfileMapper.java:81-113`), and
  `toProjectMemberResponse` carries `NullValueCheckStrategy.ALWAYS` on
  `displayName`, `email`, `avatar` and `addedAt` (`ProjectMapper.java:97-103`).

**Measured:** on the evening of 2026-10-12, `…/members` and `/context`
answered 200 on all 12 projects with avatars (`JIRA-WORKFLOW.md`, TAS-251
row). So the first half of the title, every face as initials, is closed by a
measurement. **Still read, not probed:** the fallback itself. Nobody has read
the member list of a project with a member whose avatar object is missing or
refused, so "that one face, not the list" is a reading of the code. The
mock already behaves that way (the parity bullet below), so mock and server
now agree on it. Code comments that still repeat the old claim are swept after
a probe (`BACKLOG.md`, "Left by TAS-263"). `GET /users/me` has no such
fallback; see "Avatar confirm trusts any `objectKey`".

The entry as it stood:

- **Endpoint:** `GET /api/v1/projects/{projectId}/members`. Backend PR #152
  merged into `develop` `1cfe4d79f074` on 2026-09-16 **without the fix** and is
  deployed. This entry was titled "(pending)" while the PR was open.
- **Contract:** `ProjectMemberDetailsDto.avatar` with a `downloadUrl`, in the
  snapshot since TAS-224.
- **Runtime, read at `7fa04ba` and again at `1cfe4d7`, not measured:**
  `UserRepository.findUsersWithAvatars` selects no avatar id, and
  `ProfileMapper.toProto` attaches the avatar only when that id is present, so
  every member row carries `avatar: null`. `enrichWithAvatarUrl` also has no
  per-row fallback, so one missing object or a MinIO outage fails the whole
  member read. `1ad6ffa` selected `a.id AS "avatar.id"`, and `7fa04ba` switched
  to `avatar_` aliases and dropped that line. `ProfileServiceImplIT` asserts
  `downloadUrl` and never the id, so the suite stays green. The failure keeps
  the storage's status: a missing key answers **404** `NOT_FOUND`, a storage
  refusal **403** `PERMISSION_DENIED`, MinIO down **503**
  (`S3ExceptionHandler.java:24-39`). Those are the same 404 and 403 this route
  answers for "Project not found" and "User has no access to project".
- **What follows, and it is the stand now:** since TAS-224 put this route in the
  client's read path (through `hybrid`, which delegated to `rest`; `rest` alone
  since TAS-209), every face on the board is initials, even for people who uploaded a
  photo. The reader's own face appears through TAS-220's cache write and goes at
  the next members refetch. One broken avatar blanks the member list, and
  `retryUnlessMissing` retries neither 404 nor 403, so it stays blank. Mostly the
  board says nothing about it: no assignee chips, and "Unknown" as the reporter.
  Only the issue panel's watcher section says the members could not be read,
  and only to an ADMIN with an issue open. Every project card that includes that
  person shows its members as unknown.
- **Measured 2026-10-11 (TAS-253), admin's session, GET only**, after TAS-244
  made storage work on the stand: `GET /users/{userId}/avatar` for admin answers
  200 with a `url` on `minio.taska.ozero.dev` that loads as an image, while
  `GET /projects/{projectId}/members` returns `avatar: null` for admin in all 12
  projects. The first half is no longer a code reading; the team saw initials on
  the board for a person with a photo. The second half (one bad object fails the
  read) was not measured.
- **Compensation:** none, by the owner's decision on 2026-10-11 (TAS-253): a
  per-member `GET /users/{userId}/avatar` read was proposed and declined — the
  backend fixes it in TAS-225. Until then the client draws initials when a row
  carries no avatar.
- **The mock follows the fix, not the server.** It draws faces on member rows,
  and for a row whose object is gone it draws no face rather than failing the
  read. That was defensible for an open PR. Now that the PR has merged without
  the fix, it is a recorded parity gap: mock-backed tests do not predict the
  stand, where rest shows initials for everyone and, for a missing object, no
  member list at all.
- **Removed by:** [TAS-225](https://jira.ozero.dev/browse/TAS-225) (epic
  TAS-210), filed 2026-09-16 from TAS-224. It is one column plus a per-row
  `onErrorResume` in auth-service, with no proto or gateway change. First raised
  on [TAS-137](https://jira.ozero.dev/browse/TAS-137) on 2026-09-14; PR #152
  merged without it.

### The mock hands back a `data:` URL where the gateway signs an `https` one

- **Endpoints:** the avatar confirm and download reads.
- **Divergence:** `MockTaskaApi` answers with a `data:` URL built from the bytes
  it was handed; the gateway answers with a presigned `https` link that expires
  in fifteen minutes.
- **Why it is deliberate:** without it, mock mode could demonstrate *uploading*
  an avatar and never demonstrate *having* one, which makes the whole feature
  unclickable on the one environment the team actually uses until the avatar
  routes deploy — which, as the entry above records, the merge of PR #150 did
  not do.
- **What it costs, stated so nobody discovers it:** expiry cannot happen in
  mock, and a `data:` URL never fails to load. The fallback that puts initials
  back is still covered end to end: `e2e/avatar.spec.ts` ("comes back to initials
  when a link no longer loads") swaps a face's link for one the network refuses
  with 403, which is what an expired presigned GET looks like from the browser.
  What no end-to-end run can show is the expiry itself.
- **Removal:** none, and none wanted. It is the mock's own behaviour, and
  [TAS-209](https://jira.ozero.dev/browse/TAS-209) removes `hybrid`, not `mock`.
  It is not a compensation for a gateway defect and should not be filed as one.

### Closed by TAS-149 (backend PR #155, merged 2026-10-23): the create-project form's description and colour were discarded

- **Endpoint:** `POST /api/v1/projects`.
- **Was:** the form sent `description` and `color` (since TAS-148) and the gateway's
  `CreateProjectRequestDto` declared neither, so both were silently dropped.
- **Now:** #155 put both on the create request; a blank description becomes `null`. Nothing
  in the frontend changed when it merged.

### Neither a project nor a user carries a colour, and the UI draws one anyway

- **Endpoint:** `GET /api/v1/projects`, `GET /api/v1/projects/{projectId}`,
  `GET /api/v1/users/me`.
- **Missing:** a colour on the project and on the current user.
  `ProjectResponseDto` is `{id, projectKey, name, createdBy, createdAt,
  updatedAt, archivedAt}` and `ValidateAccessTokenResponseDto` is `{id, login,
  email, displayName, status, globalRole}`. In `docs/contract/openapi.yml`,
  `color` exists on a label and nowhere else.
- **What it looked like before TAS-171.** `Project.color` and `User.color` were
  read as optional fields (`src/domain/types.ts`) and the mock seeds both, so
  mock mode was colourful and the gateway was not: every project key badge and
  every avatar fell back to `var(--accent)`, which is the same colour for
  everyone. Ten projects in a list were one colour — that half is observed on
  the stand. The avatar half is narrower than it looks: against the gateway a
  *stack* of members is not reachable at all, because there is no member read
  (see `No membership or member-read endpoints` above), so what this fixes
  today is the current user's own circle — the profile menu, the assignee chip,
  a reporter who is the reader. The stack symptom is real in `rest` mode only
  once TAS-137 lands. DESIGN.md §2.2 had promised "детерминированно по userId"
  the whole time; nothing computed it.
- **Compensation:** the colour is computed on the client — deterministically
  from `projectKey` for the key badge and from `userId` for the avatar
  (`src/lib/format.ts`, DESIGN.md §2.2). A colour the server *does* send still
  wins, so the mock's seeded values are unchanged and a future stored colour
  needs no client change to take effect.
- **How it is switched off:** it is not. There is no flag and no mode in which
  the computation is skipped — it is the fallback arm of an expression, and it
  stops being reached for a given project the moment a stored colour arrives.
- **2026-10-23: the project half is no longer a compensation.** Backend #155 merged with a
  nullable `color`; a `null` colour is now the contract's own instruction to compute it, so
  the key badge's computed colour is the designed default, not a stand-in. The avatar half
  stands as written below.
- **Removal:** partial, and only for the project half.
  [TAS-145](https://jira.ozero.dev/browse/TAS-145) and
  [TAS-148](https://jira.ozero.dev/browse/TAS-148) were **widened on
  2026-08-21** (owner's call) to carry a project colour: TAS-145 adds the
  nullable `color` column, DTO field and `PATCH` body, TAS-148 the swatch an
  ADMIN picks from. Neither backfills and neither defaults server-side, so the
  computed value stays the default for every project whose colour nobody chose
  — this compensation narrows rather than disappears, and that is deliberate.
  The avatar half has no removing story and is not meant to have one: the
  coloured circle is the fallback *under* an uploaded avatar
  ([TAS-129](https://jira.ozero.dev/browse/TAS-129), listed in
  `JIRA-WORKFLOW.md` so the citation is checkable), not a gap waiting for a
  contract field.

### Closed by TAS-154: "not yours" is a 403, and the gateway tells it apart from "not there"

- **Endpoint:** `GET /api/v1/projects/{projectId}`
- **Contract:** declares only `200` and a `default` error whose `code` is a
  free-form string — no enum, no 403/404 semantics. So nothing states what a
  non-member or a deleted project actually gets back, and that half is still
  true: the shapes below are observed, not promised.
- **Compensation:** `isMissingOrForbidden` (`src/api/errors.ts`) treats
  `NOT_FOUND` / `PERMISSION_DENIED` / 404 / 403 as one answer and
  `BoardScreen` renders the Not found screen (`DESIGN.md` §4.18).
- **The "no access" half is now exercised against the running gateway.** It used
  to be reachable only in the mock, because `hybrid` (deleted in TAS-209)
  hardcoded a healthy membership (see the `VITE_TASKA_ASSUME_PROJECT_ADMIN` entry above) and
  project-service had no membership concept. TAS-154 gave it one, and a
  non-admin token walked the path on 2026-08-18: 403 for someone else's project,
  and the Not-found screen drawn from a real refusal for the first time.
- **A 401 answered for "not yours" would sign the reader out** rather than show
  the Not-found screen. That risk was answered by the MVP stand run on 2026-10-24 (403, never 401; the
  TAS-224/209 entry) and does not belong to this closed entry; it moved to `No membership or member-read endpoints`, which already
  owns the two uncontracted endpoints it turns on.
- **What is still owed here:** only the contract naming the codes —
  [TAS-141](https://jira.ozero.dev/browse/TAS-141). The reachability half is
  spent: TAS-154 made the no-access case reachable and it has been walked.
- **Answered 2026-08-18**, see the table in the TAS-154 entry above: a
  non-member gets `403 PERMISSION_DENIED`, a nonexistent id gets `404
  NOT_FOUND`. The contract enumerates neither — it declares `200` and `default`
  and nothing else, exactly as the Contract bullet above says. The gateway
  distinguishes them anyway, which is why this is an observation and not a
  promise, and why TAS-141 still has a reason to exist.
- **The gateway therefore discloses which projects exist** to anyone with a
  session: 403 and 404 are different answers, so a signed-in user can confirm an
  id they already hold without being able to read anything behind it. Not
  enumeration — a v4 uuid space cannot be walked. Worth naming; not obviously
  wrong for a tracker whose ids travel in shared links anyway. The larger
  disclosure on this stand is the workflow read below.
- **The console does not pass that distinction on.** `isMissingOrForbidden`
  collapses 403 and 404 into one screen on purpose (DESIGN.md §4.18), so the UI
  answers "This page doesn't exist, or you don't have access to it." for both —
  quoted from `NotFoundScreen.tsx`, not paraphrased. That was a design decision
  taken before the shapes were observed, and the observation does not disturb
  it.

### Closed by the MVP stand run (2026-10-24): the workflow read was not membership-checked, unlike every endpoint beside it

A signed-in non-member's `GET /projects/{id}/workflow?issueType=TASK` answered **403** on the stand
(`a04e0c60-…`, TAS-209's two-account run), the condition this entry set for closing. The entry is
kept below as it stood.


- **Status, 2026-10-19: no client surface left, and the fix is deployed;
  half of it is probed.** The board has read workflows from
  `GET /projects/{projectId}/context` since TAS-251, and TAS-263 (`aac71ed`)
  deleted `getWorkflow` from `TaskaApi` and all three implementations, so
  nothing in this client calls the route. Backend PR #190 (TAS-207, head
  `fb34dab`) makes `WorkflowController.getWorkflowForProject` call
  `getProject` first (`WorkflowController.java:52-55` at `fb34dab`), so the
  route answers exactly as the project read does: 403 `PERMISSION_DENIED`
  "You don't have access to this project" for a non-member and 404 "Project
  not found" for a missing project. **#190 merged as `f34e504` and deployed
  2026-10-19.** The missing-project half is probed:
  `GET /projects/00000000-0000-0000-0000-000000000000/workflow?issueType=TASK`
  answered 404 `NOT_FOUND` "Project not found" (request
  `a4f42dc3-9166-4a09-a3b0-31d5f105bfa7`). The non-member half — the one this
  entry is about — is read in code, not probed: the only token at hand
  belongs to a member of all 12 projects. The bullets below describe develop
  before #190 deployed.
- **Endpoint:** `GET /api/v1/projects/{projectId}/workflow?issueType=…`
- **Contract:** declares `400`, `401`, **`403`**, `404` and `default` for this
  path — unlike the project read beside it, which enumerates nothing. So this is
  not merely a backend-authorization opinion: the contract already anticipated a
  403 here, and the runtime does not produce one.
- **Observed 2026-08-18** as `defaultUser`, against a project they are not a
  member of: `GET /projects/{id}` is **403**, `…/issues` is **403**, and
  `…/workflow` is **200** for `TASK`, `BUG` and `STORY` alike. Visible in the
  board's own traffic, not just by curl — the board fires all three while the
  project read beside them is refused.
- **Re-measured 2026-09-10, as `defaultUser` again, and it still reproduces.**
  Against the same foreign project: `GET /projects/{id}` → `403
  PERMISSION_DENIED "You don't have access to this project"`, and `…/issues`,
  `…/board`, `…/labels`, `…/issues/{id}`, `…/issues/{id}/comments`,
  `…/issues/{id}/labels`, `…/issues/{id}/watchers` and `…/links` → `403
  PERMISSION_DENIED "Access denied"`. Every neighbour refuses. `…/workflow`
  answers `200` with all three statuses. Twenty-three days on, this is the only
  project-scoped read on the gateway that does not enforce membership, which
  makes it an oversight rather than a policy. **"Only" is checked, not assumed:**
  the list above is every `GET` the contract defines beneath
  `/projects/{projectId}` and `/issues/{issueId}`, run against the same foreign
  project in the same session. The two that answer neither `200` nor `403` —
  `…/members` and `…/members/{userId}` — do so because `GET` is unmapped there at
  all, which is TAS-137's gap and not a membership question. **Since 2026-09-16
  `GET …/members` is mapped** (TAS-137 deployed) and refuses a non-member with
  **403** (project-service `ProjectMemberServiceImpl.java:142-147` at `1cfe4d7`),
  which leaves the workflow read still the only exception. `…/members/{userId}`
  is still unmapped for `GET`.
- **What it discloses:** that the project exists, and its workflow
  configuration — status keys, transition names, sort order. On this stand every
  project shares one "Default workflow", so today it discloses nothing a member
  could not already guess. That is a property of the seed, not of the endpoint.
- **Compensation:** none, and since TAS-263 there is no call to compensate in.
  The bullet as it stood before TAS-251, when the board still called this
  route: none needed, but not for the reason it first looks like. The gate at
  `BoardScreen.tsx:315` read the project query **alone**, so no workflow
  answer could keep the board up. Nothing was refused "first": the five
  project-scoped reads fired concurrently, and until the refusal landed the
  shell could draw its columns from the workflow that just answered 200 — a
  second of plausible chrome for a project the viewer must not see, which
  `BoardScreen.tsx:64-73` documented as its own window. Those line numbers are
  of that time.
- **Removal:** backend PR #190 (above), merged and deployed 2026-10-19. This
  entry closes when a non-member's `GET …/workflow` answers 403 on the stand;
  nothing in the frontend changes. The bullet as it stood: a backend fix —
  the membership check TAS-154 added to the project read belongs on its
  siblings too. Not filed, and deliberately: AGENTS.md lets
  this harness file a contract-**design** problem directly, and this is a runtime
  defect against a contract that is already correct, so it is the owner's call.
  Surfaced to the owner in the working session that found it, on 2026-08-18,
  rather than left here to be found later — filed 2026-09-09 as [TAS-207](https://jira.ozero.dev/browse/TAS-207), together
  with the empty-projects clause that TAS-141 closed without fixing. It was left
  unfiled by design until then, which is why TAS-207 is its first key rather than
  a re-filing.

### `sortableColumns` and `filterableColumns` are always empty

- **Endpoint:** `GET /api/v1/readonly/{service}/{table}`
- **Contract:** `TableCapabilitiesDto` — renamed from `MetaInfoDto` by
  `b22a2e020574`, same shape, still delivered under `meta` — carries `columns`,
  `sortableColumns` and `filterableColumns`, and the console is meant to read
  the latter two rather than assume every column can be ordered or filtered.
- **Observed** (found by `api-contract-guard`, 2026-08-05, by reading the
  backend at `25d0cf7000e5`): `admin-service`'s `ListTableRowsMapper` builds
  `MetaInfo` with both lists left as literal `//TODO:` lines. It is the only
  code path that builds `MetaInfo`, so no deployed build can populate them.
  **Still true at `b22a2e020574`** — TAS-103 rewrote most of this file and left
  both TODOs exactly where they were.
- **Compensation:** the Data section falls back to `meta.columns` when a list
  comes back empty. Without it, the filter form would never render and no column
  would ever be sortable against a real gateway — while both work fully against
  the mock, which advertises every column. When the gateway starts stating the
  lists, they win and the fallback stops applying on its own.
- **The fallback got riskier with TAS-103.** It used to be safe on the grounds
  that the gateway "accepts a filter on any column it has"; it now validates the
  column against the table's real columns *and* the operator against that
  column's type, answering 400 for either. Falling back to `meta.columns` — the
  table's actual columns — still cannot name a column that does not exist, so
  the fallback stands, but it is now one assumption closer to producing a 400
  than it was when it was written.
- **User-visible effect while open:** none, by design — that is the point of the
  fallback. Without it the console would silently lose two of its three
  controls in production only.
- **Removal:** the backend TODOs. Worth its own backend story;
  [TAS-103](https://jira.ozero.dev/browse/TAS-103) is the umbrella.

### Closed by TAS-103: the read-only rows endpoint answers 200

- **Resolved 2026-08-18** on backend `7fb303b53ba6`. Everything below is the
  history of a fault that no longer reproduces: reads answer **200** with rows,
  and the failure travelled through two further shapes on the way out — first
  the parameter-independent 500 recorded here, then the filter-map 400 and the
  missing primary key recorded in the two entries above. Kept because the
  sequence is the record of how the endpoint was actually debugged, and because
  TAS-156 was filed against the first shape and needs closing against the last.

- **Endpoints:** `GET /api/v1/readonly/catalog` — named
  `GET /api/v1/readonly/metadata` when this entry was written, and renamed by
  backend `b22a2e020574` — and `GET /api/v1/readonly/{service}/{table}`.
- **Contract:** both arrived with backend `25d0cf7000e5`. `GLOBAL_ADMIN` only,
  and the first endpoints here to enumerate `401`, `403` and `404` separately
  instead of collapsing everything into `default`.
- **Observed 2026-08-06, signed in as a real `GLOBAL_ADMIN`** — the first time
  either endpoint has answered this frontend:
  - `GET /readonly/metadata` (as it was then called) → **200**, and a much
    richer catalog than the mock
    seeds: `workflow` (statuses, transitions, validator_rules,
    workflow_bindings, workflows), `project` (outbox_events, project_members,
    project_settings, projects), `notification` (email_delivery_attempts,
    notification_preferences, notifications, processed_events), `issue`
    (idempotency_keys, issue_attachments, issue_comments, issue_history,
    issue_links, issues, outbox_events, project_counters), `admin`
    (admin_audit_log), `auth` (credentials, invite_tokens, outbox_events,
    refresh_tokens, user_avatars, users). It parses and renders correctly.
  - `GET /readonly/{service}/{table}?page=1&pageSize=20` → **500**
    `"Internal error"` for **every table tried**, across services. First
    captured on `workflow.statuses`, request id
    `c85c0694-7909-4a8a-b9be-a8c603cea2da`. No sort, no filter, no unusual
    parameter — the simplest read the console can issue.
  - **So the console can list the catalog and never read a row.** Against the
    deployed gateway the feature TAS-155 delivers is, today, non-functional
    beyond its table picker. It works fully in `mock`.
  - Probed directly with an admin token (2026-08-06): the 500 is
    parameter-independent — no query at all, `page=1`, `pageSize=1`,
    `pageSize=100` and `sort=id&order=asc` all give the identical body. Validation
    upstream of it works (`page=0` → `400 INVALID_ARGUMENT`) and so does the
    service lookup (`nosuchsvc/users` → `404 NOT_FOUND: Service not found`). But
    a **valid** table and a **nonexistent** one fail identically
    (`auth/no_such_table` → the same 500), which places the fault after the
    service is resolved and before any table-specific work — the admin-service
    call or the per-service datasource, not query building or column mapping.
  > An earlier version of this entry claimed the endpoints were probably not
  > deployed and had the UI say so. That was wrong twice over: they are
  > deployed, and the failure that actually arrives is a 5xx, which the copy
  > was calling "could not be reached".
- **Compensation:** none that alters behaviour. `MockTaskaStore` seeds a catalog
  and rows so the console is clickable without a gateway — this repository's
  normal mock-first mode, not a workaround — and `rest` calls the real endpoints
  and surfaces whatever they answer, request id included.
- **Verified then, and since overtaken by TAS-103:** `style: form, explode: true`
  genuinely means top-level query keys, so flattening them is the contract's
  reading rather than a guess — that half still holds. The rest of what this
  bullet used to say does not: the spelling it verified was the bare key with
  `column.contains` / `.from` / `.to` beside it, a bare key meant `equals`, and
  an unrecognised operator was silently skipped. Backend `b22a2e020574` requires
  an explicit operator on every key, spells equality `.equals`, and answers 400
  for both a bare key and an unknown operator. See the three entries at the end
  of this file.
  > Note what this cost: a spelling recorded here as **verified against the live
  > gateway** was wrong five days later, and nothing in the repository would have
  > said so until a request failed. "Verified" is a statement about a moment, not
  > a property, and entries in this file need re-reading against the contract
  > whenever the pinned backend commit moves.
- **Settled by that observation:** `X-Request-Id` **is** exposed cross-origin on
  a 5xx, not only on the 401 — the console displays it, which is how the id
  above was captured. And the catalog's shape matches what the code expects.
- **Both of the questions this bullet used to hold open were answered on
  2026-08-18**, by the same session that closed the 500. They needed a table
  that returns rows, and rows now come back:
  - **Timestamps are ISO strings with an offset, not epoch numbers.**
    `auth.credentials` returned `"updated_at": "2026-08-14T16:14:33Z"` and
    `"created_at": "2026-07-13T15:27:11Z"`. Jackson emits ISO. So `formatCell`
    prints a date rather than a bare integer, and the `from`/`to` datetime
    control's ISO value is the same spelling the column holds. Sub-second
    precision is absent from the wire, which matters to nothing the console
    draws.
  - **`meta.service` and `meta.table` echo the catalog's own spelling exactly.**
    `GET /readonly/auth/users` answered `"meta": {"service": "auth", "table":
    "users", …}`, matching the catalog's `name` fields character for character.
    That is the join `maskingIsKnown` fails closed on, and it holds — see the
    fail-closed entry below, which stays open only because one observation is
    not a guarantee from two schemas that constrain each other in no way.
- **Compensation for the 500:** none, and none is appropriate — the frontend
  does not work around a server fault. The console scopes the error to the
  result area, so the table picker stays usable and another table can be tried,
  and the copy now says plainly that this is the gateway's fault and not the
  reader's network, with the request id to quote.
- **Removal:** a backend fix. The request id above identifies the failure in the
  gateway log.

### Closed by TAS-104: the catalog flags the columns that really hold secrets

- **Endpoint:** `GET /api/v1/readonly/catalog` (`/readonly/metadata` when
  observed)
- **Observed 2026-08-06** against the deployed gateway, with an admin token:
  **zero** of the 28 tables' columns come back `sensitive: true`. Not one, in
  any service.
- **Why that is not merely cosmetic:** `admin-service`'s masking is driven by
  the same config that sets this flag, and that config (read from backend source
  at `25d0cf7000e5`) names `users.password_hash`, `users.token_hash`,
  `users.secret_hash`, `users.refresh_token`, `users.access_token`. The real
  schema has none of those: `users` holds no secret column at all, and the
  secrets live one table over —
  - `auth.credentials.secret_hash`
  - `auth.invite_tokens.token_hash`
  - `auth.refresh_tokens.token_hash`

  So the allow-list points at columns that do not exist, and the columns that do
  hold hashes are named nowhere.
- **User-visible effect:** none *today*, only because every table read 500s
  (entry above). The moment that 500 is fixed, the console will render those
  hashes in clear, because it masks exactly what the catalog flags and the
  catalog flags nothing.
- **Compensation:** none is possible from the frontend. The UI cannot know a
  column is a secret if the server does not say so, and guessing from column
  names is exactly the kind of hidden rule this file exists to prevent. The
  console's masking is correct and inert.
- **Fixed, verified 2026-08-18** on backend `7fb303b53ba6`. The config no
  longer names columns that do not exist; it names the ones this entry listed,
  and the catalog flags them:

  | Column | Treatment |
  | --- | --- |
  | `auth.credentials.secret_hash` | `HIDE` |
  | `auth.refresh_tokens.token_hash` | `HIDE` |
  | `auth.invite_tokens.token_hash` | `HIDE` |
  | `auth.credentials.algo`, `auth.credentials.meta` | `MASK_FULL` (the default) |
  | `issue.idempotency_keys.request_hash` | `MASK_FULL` |
  | `notification.notification_preferences.email` | `MASK_PARTIAL` |
  | `notification.email_delivery_attempts.to_email` | `MASK_PARTIAL` |

  Read live, not from source: `credentials` rows come back with `meta` and
  `algo` as `"***"` and **no `secret_hash` key at all**, while `id`, `provider`
  and `subject` still carry their real values — including explicit `null`s, so a
  missing key is genuinely a removed column rather than a dropped null.
- **The order-of-operations worry is spent.** TAS-104 landed before the tables
  opened, which is the sequence this entry asked for. The hashes never rendered
  in clear.
- **TAS-417 (2026-10-26):** backend TAS-395 shows emails in full in every Data table; nothing is partially masked any more.
- **Note `auth.users.email` is *not* flagged** while `notification…email` is.
  That is the config's decision and the console follows it either way, but it
  means the same address is printed whole on one table and starred on another.

### Closed by TAS-103: `primaryKey` is populated, and rows are addressable

- **Endpoint:** `GET /api/v1/readonly/catalog` (`/readonly/metadata` when
  observed)
- **Contract:** `TableMetadataDto.primaryKey` is a plain `string`.
- **Observed:** null on all 28 tables.
- **Compensation:** the console falls back to an `id` column and then to the row
  index for React keys, so it renders correctly either way.
- **No longer harmless.** The old note here said this "would stop being harmless
  for anything that needs to address a row". TAS-103 added exactly that —
  `GET /readonly/{service}/{table}/{id}` — and TAS-161 built the row card on it.
  A row is made clickable only when the catalog names a primary key, so against
  the deployed gateway **no row in any table is clickable** and the card is
  unreachable outside `mock`. That is the correct behaviour rather than a
  workaround: a link built on a guessed key would address the wrong row, or a
  column that is not unique, and the card would confidently show a stranger's
  data.
- **Fixed, verified 2026-08-18** on backend `7fb303b53ba6`: every table in the
  catalog names one — `id` on most, `project_id` on `project_settings` and
  `project_members`, `user_id` on `notification_preferences`. The row card is no
  longer mock-only. Note that the three non-`id` keys are exactly the tables
  `isAddressableKey` still refuses, and correctly: they are `uuid`, but a
  `project_members` row is keyed by `(project_id, user_id)` in truth, so a card
  addressed by `project_id` alone would show one member and claim to be the
  row.

### The contract says a column is sensitive but never says what that does to the value

- **Endpoints:** `GET /api/v1/readonly/catalog` and
  `GET /api/v1/readonly/{service}/{table}`
- **The gap, as of backend `7fb303b53ba6`:** the word `mask` does not appear
  anywhere in `openapi.yml`. The catalog's `sensitive: true` is the only thing
  stated, and it is a boolean — it does not say *which* of the three treatments
  a column got. Nor does the rows schema mention that `"***"` is a reserved
  value, or that a property the catalog names may be **absent from the row
  object entirely**, which is what `HIDE` does. A reader with only the contract
  would conclude that every declared column is present on every row.
- **Compensation:** `isWithheld` in `src/admin/columns.ts` recovers the
  treatment from the value that arrived, because that is the only place the
  distinction survives: a missing key is `HIDE`, `"***"` is `MASK_FULL`, and
  anything else on a flagged column is a partial mask and is printed. The rule
  is documented at length there rather than inferred at three call sites, and
  `columns.test.ts` pins each branch.
- **The literal is written down in four places, not one**, which is what makes
  this entry's removal wider than it looks: `columns.ts` reads `"***"`,
  `src/api/mock/MockTaskaApi.ts` reproduces both it and admin-service's
  partial-mask algorithm so the mock stays a faithful reference, and
  `columns.test.ts` and `e2e/admin-console.spec.ts` assert against it. Whoever
  removes this compensation edits all four or leaves the mock teaching a shape
  that stopped mattering.
- **A second unstated default, found by `api-contract-guard` on 2026-08-18:**
  `ColumnMetadataDto` has no `required` block, so `sensitive` is optional by
  contract while `AdminColumn.sensitive` asserts a boolean. The deployed catalog
  sends it on every column, but `RestTaskaApi.getAdminCatalog` no longer relies
  on that: a missing flag is read as `true`. Fail closed, because the failure in
  the other direction is a column with no lock, the masking literal printed as
  data, and a secret column that can be sorted on.
- **Why this is worth writing down rather than absorbing:** the compensation
  depends on `"***"` being exactly three asterisks and on `MASK_PARTIAL` always
  producing at least one — both true in `SensitiveColumnMaskService` today, and
  both invisible to anyone reading the contract. If the backend changes the
  masking literal, nothing type-checks and no test fails; the console simply
  starts printing `***` as though it were data.
- **Removal:** [TAS-165](https://jira.ozero.dev/browse/TAS-165) — the contract
  stating the masking treatment per column, either as an enum beside `sensitive`
  in `ColumnMetadataDto` or as prose naming the literal and the missing-key
  case. An enum lets the console stop guessing from values altogether, and
  deletes the guess from all four places it is written. The same ticket carries
  the `PaginationInfoDto.currentPage` basis sentence, since both are contract
  wording rather than behaviour.

### Masking depends on a join the contract does not guarantee

- **Endpoints:** the two above, together.
- **The problem:** which columns are secret comes from the *catalog*, while the
  rows come from the *table* endpoint. Joining them needs `meta.service` and
  `meta.table` to spell the service and table exactly as the catalog does, and
  the two response schemas are independent free-form strings that constrain each
  other in no way.
- **Compensation:** `AdminScreen` fails closed. If a rows response names a table
  the catalog does not describe, the console refuses to render the table at all
  and says why, rather than defaulting to "nothing here is sensitive" — which on
  screen is indistinguishable from a genuinely harmless table. Pinned by a test
  that fails when the guard is removed.
- **Removal:** the *rows* schema stating that `meta.service` and `meta.table`
  are the catalog's own identifiers. Not an observation — one was made on
  2026-08-18 and is recorded above (`auth.users` echoed `"service": "auth"`,
  `"table": "users"`, matching the catalog character for character), and it did
  not close this entry: two schemas that constrain each other in no way can
  agree on every table anyone has looked at and still disagree on the next one.
  Only the contract saying so turns the join from observed into guaranteed.

### The allow-list is the real control, and the client half is defence in depth

- **Good news, established from backend source** (2026-08-05): sensitive values
  are withheld *server-side*. `admin-service`'s `SensitiveColumnMaskService`
  replaces the value with `"***"` before it leaves the service, driven by the
  same `application.yml` config that sets `sensitive` in the catalog — so the
  flag and the masking cannot disagree, and the console's own masking is defence
  in depth rather than the only protection. The earlier open question here is
  answered favourably and closed.
- **The part that remains true anyway:** masking is a config allow-list. A
  secret column not on it is neither flagged nor masked, and the UI cannot do
  better than the flag it is given. A `jsonb` column with a secret nested inside
  it is likewise beyond what a column-level flag can express, and the console
  prints such a cell whole. (The list itself is no longer wrong — see the
  TAS-104 entries above — but it is still a list.)
- **Updated 2026-08-18: "cosmetic" is no longer the right word for the client
  half.** TAS-104 shipped three treatments, not one, and the console now has a
  decision to make rather than a blanket rule to apply. `HIDE` and `MASK_FULL`
  are the same fact to a reader — nothing came back — and both draw the lock.
  `MASK_PARTIAL` is a value, and drawing a lock over `n****a@mail.ru` threw away
  the entire reason the backend was asked for a partial mask, so it is printed
  and the lock moves to the column header. `isWithheld` in
  `src/admin/columns.ts` is where the three are told apart.
- **The defence in depth is now explicit, and it is the reason that function is
  not a one-liner.** A sensitive value is printed only if it carries evidence of
  having been masked — a `*`. A sensitive column that arrives in clear is
  withheld anyway, on the grounds that the catalog said it holds secrets and a
  hash that reaches the screen cannot be recalled. This costs nothing against a
  correct server: `maskPartial` stars every result it produces, returning
  `"***"` for `null` and for any value of two characters or fewer.
- **And:** whatever the server does send is in the response body, the
  react-query cache and devtools regardless of what is drawn. The console
  drawing "hidden" is not a security boundary.
- **Removal:** [TAS-104](https://jira.ozero.dev/browse/TAS-104) is the backend
  half of masking.

### Closed by TAS-103: the operator/type rules are stated and enforced

- **Endpoint:** `GET /api/v1/readonly/{service}/{table}`
- **Was:** the gateway emitted `"col" >= $n::timestamptz`, so a range filter on
  a text column, or a non-ISO value, was a Postgres cast failure — a 5xx, never
  a 400 the UI could explain. The console compensated by offering `from`/`to`
  only for a date- or time-like catalog `type`.
- **Now** (backend `b22a2e020574`, read from source): `ReadOnlyQueryValidator`
  checks the pairing before building any SQL and answers `INVALID_ARGUMENT`,
  and the contract's own prose names the four operators. The rules are wider
  than the old compensation assumed in one direction and narrower in another:
  - `contains` is **TEXT only** — it was previously offered on every column,
    and on a `uuid` or a timestamp it is now a 400 rather than a wrong-looking
    empty result;
  - `from`/`to` cover **temporal *and* numeric**, not temporal alone;
  - `equals` is valid everywhere, but its *value* is parsed by type: numeric
    columns want a number and boolean columns want exactly `true`/`false`,
    both 400 otherwise.
- **What replaced the compensation:** `classifyColumnType` in
  `src/lib/adminColumnTypes.ts` mirrors the backend's `DbColumnType` map
  exactly, and the filter popover uses it twice — to offer only the operators
  the server will accept, **and** to pick a value control the server's parser
  will accept: a number field for numeric, a `true`/`false` choice for boolean,
  a date picker for temporal, free text only where the server really does take
  an arbitrary string. Both halves are compensation and both come out together.
  This is no longer a workaround for a missing 400 — it is the client half of a
  rule both sides now state.
- **The part that is still a divergence:** the mapping is an *exact* match on
  `information_schema.columns.data_type`, and nothing in the contract publishes
  that list. It was copied from backend source, so a type added on the backend
  (a domain type, an array type, `citext` arriving in a new schema) silently
  falls to `OTHER` here and loses operators the server would have accepted. The
  failure direction is the safe one — fewer operators offered, never a request
  the server refuses — but it is drift the contract cannot warn us about.
- **Removal:** the catalog stating the operators a column accepts, rather than a
  raw Postgres type the client has to classify for itself: `filterOperators` per
  column on `ColumnMetadataDto`, from a new `repeated string filter_operators` on
  proto `ColumnMetadata` (per column rather than `TableCapabilitiesDto`, because
  the catalog is already the one read; `api-contract-guard`, 2026-10-17).
  Ready-to-file ask in `BACKLOG.md`, "Left by TAS-263"; its Jira key replaces
  this pointer once filed.

### Dates in a range filter must carry an offset, and the contract's example does not

- **Endpoint:** `GET /api/v1/readonly/{service}/{table}`
- **Contract:** shows `?created_at.from=2026-01-01T00:00:00Z` and describes the
  result as `created_at >= '2026-01-01'` — a date, which reads as though a bare
  date were acceptable input.
- **Observed** (backend source): `ReadOnlyQueryBuilder.parseTemporalValue` calls
  `OffsetDateTime.parse`, which accepts **only** a full ISO-8601 timestamp with
  an offset. `2026-01-01` is a 400, and so is `2026-01-01T00:00` — the exact
  string a browser's `datetime-local` input produces.
- **Compensation:** for a temporal column the filter value is entered with a
  date/time picker and serialised with its offset before it is sent (§5.8), so
  the format is the form's job rather than something the admin has to know. A
  free-text field here would have meant guessing the one spelling that works.
- **Removal:** the contract's example spelling out that the offset is required,
  or the gateway accepting a bare date.

### `equals` on a temporal column is offered, untested on both sides, and probably useless

- **Endpoint:** `GET /api/v1/readonly/{service}/{table}`
- **Contract:** `equals` is described as plain equality with no type restriction,
  and the gateway's own validator only constrains `contains` and `from`/`to`. So
  a timestamp column formally accepts `equals`, and the console offers it.
- **Why it is doubtful:** `ReadOnlyQueryBuilder.parseEqualsValue` converts only
  NUMERIC and BOOLEAN; a temporal value stays a Java `String` and is bound
  against a `timestamptz` column, and whether that works depends on the
  parameter type r2dbc-postgresql infers — which this repository cannot settle.
  Neither side tests it: the backend's `shouldAllowEqualsOnAnyColumnType`
  asserts only the SQL text, and its integration test for `equals` uses a text
  column.
- **And on a timestamp column, even where it works it cannot match.** The picker
  this frontend uses has minute resolution and serialises to `…:00Z`, while a
  real `created_at` carries seconds and fractions. Exact equality against a
  timestamp is close to never the question a person means. A `date` column is
  the exception — it is TEMPORAL too, it has day resolution, and there
  `…T00:00:00Z` could genuinely match.
- **Not compensated, deliberately.** Dropping `equals` for temporal columns
  would be this file's usual "fewer operators is the safe direction" move, but
  here it would contradict the contract rather than follow the backend, and the
  cost of being wrong is a control that returns nothing rather than a 400. It
  stays offered and stays recorded.
- **Removal:** an observed answer from the live gateway once TAS-156 lifts —
  either it errors, in which case the operator comes out, or it works, in which
  case only the resolution mismatch remains.

### Closed: the contract fixed its own filter examples

- **Endpoint:** `GET /api/v1/readonly/{service}/{table}`
- **Contract:** states «Формат ключа: column.operator» and then gives
  `?status=active&assignee_id=123 → комбинация фильтров` as an example — bare
  keys, with no operator. The two are not compatible.
- **Observed** (backend source): `FilterParser` splits on the last dot and
  throws `INVALID_ARGUMENT` — "Filter key must contain operator" — for any key
  without one. The example is the broken half.
- **Why it matters beyond tidiness:** an example is what a reader copies, and
  this one describes the *old* behaviour, where a bare key meant equality. Any
  client written from the examples rather than the rule gets a 400 on its first
  filter.
- **Compensation:** `RestTaskaApi` always emits `column.operator`; the spelling
  is pinned by tests so it cannot drift back.
- **Fixed in the contract, verified 2026-08-18** on backend `7fb303b53ba6`. The
  combination example now reads
  `?status.equals=active&email.contains=@test.com`, the duplicate-key example
  was corrected the same way, and a new line states that `page`, `pageSize`,
  `sort` and `order` are not filters. This is the whole of the contract diff
  between `b22a2e020574` and `7fb303b53ba6` — the endpoint set did not change.
- **Nothing to do on this side:** the contract moved to where `RestTaskaApi`
  already was.

### Unknown filter operators are now rejected, not ignored

- **Endpoint:** `GET /api/v1/readonly/{service}/{table}`
- **Previously recorded here as settled:** "the gateway *silently skips* an
  unrecognised operator, so a misspelling would return unfiltered rows rather
  than an error — which is why the spelling is pinned in `RestTaskaApi.test.ts`".
  That is no longer true, and the entry it sat in is corrected below.
- **Now:** `FilterOperator.fromValue` throws `INVALID_ARGUMENT` for anything
  outside `equals` / `contains` / `from` / `to`, and `.eq` — the spelling this
  frontend used until TAS-161 — is one of the things outside it. A blank value
  is also a 400.
- **Effect:** the failure mode improved. A misspelling used to show unfiltered
  rows under a chip that read as applied; it now says so. The pinning tests stay
  anyway, because they are now guarding against a 400 rather than against a
  silent lie.

### Closed by TAS-103: the declared parameters are no longer read as filters

- **Endpoint:** `GET /api/v1/readonly/{service}/{table}`
- **Observed 2026-08-11** against `api.taska.ozero.dev` with a real
  `GLOBAL_ADMIN` token, on backend `b22a2e020574`:

  | Request | Answer |
  | --- | --- |
  | `?page=0&pageSize=3` | **400** `Filter key must contain operator (e.g. 'column.equals'), got: page` |
  | `?sort=id&order=asc` | **400** `… got: sort` |
  | no query string at all | **404** `No primary key found for table: statuses` |
  | `?status_key.equals=todo` | 404 — past the filter parser, dies on the same missing key |

- **What that meant:** the `filter` catch-all was capturing **every** query
  parameter, including the four the contract declares as parameters in their own
  right. There was no request the endpoint answered with rows — paging, sorting
  and the plain default read were each a 400, and the one shape that got past
  the parser then hit the missing primary key.
- **The 500 TAS-156 was filed for was already gone by then.** That bug reported
  a parameter-independent `Internal error` on every table; the failure had
  moved, not persisted.
- **Effect on this frontend while it lasted:** `RestTaskaApi.listAdminRows`
  always sends `page` and `pageSize`, so every read against the deployed gateway
  was a 400. TAS-161's 4xx branch rendered it correctly — "The gateway would not
  accept this request", the server's own sentence naming `page`, and the request
  id. That branch has not been exercised by this fault since, and is now only
  reachable through a genuinely bad filter.
- **Compensation:** none was possible, and none was appropriate. The frontend
  cannot stop sending the parameters the contract requires it to send.
- **The contract was never wrong here.** `style: form, explode: true` on a
  free-form object beside four named parameters is a normal OpenAPI
  construction; the binding mis-implemented it. The contract has since gained
  prose saying the four are not filters, which is documentation of the fix
  rather than a change of meaning.
- **Fixed, verified 2026-08-18** on backend `7fb303b53ba6`.
  `AdminReadOnlyController.extractColumnFilters` now takes the query parameters
  off the exchange and removes the four declared ones before the filter map is
  built, and the contract's prose says so in as many words. Every shape in the
  table above answers **200** with rows.
- **The page-basis check this entry demanded, done first, as instructed.**
  `GET /readonly/issue/issues` with `pageSize=3`, over pages 0, 1 and 2:

  | Request | `pagination.currentPage` | First row |
  | --- | --- | --- |
  | `?pageSize=3` (no page) | `0` | `kappa-test-1` |
  | `?page=0&pageSize=3` | `0` | `kappa-test-1` |
  | `?page=1&pageSize=3` | `1` | `API-5` |
  | `?page=2&pageSize=3` | `2` | `PCAI-11` |

  The wire is 0-based in the request *and* in the echo, the default page is 0,
  and the three pages hold different rows. So `RestTaskaApi.listAdminRows`'s
  `page - 1` on the way out and `toPagination`'s `+ 1` on the way back are both
  right, and the footer counts from 1 over the rows it claims. The one
  assumption in this feature that had never met a real answer now has one.

### Closed by TAS-103: the default read works, because the key is there

- **Endpoints:** `GET /api/v1/readonly/catalog` and
  `GET /api/v1/readonly/{service}/{table}`
- **Observed 2026-08-11** with an admin token: `primaryKey` is `null` on **all
  28** tables across all 6 services — unchanged from 2026-08-06, and unchanged
  by TAS-103.
- **Why it is worse than the earlier entry said:** `ReadOnlyQueryBuilder`
  `buildSelectSql` falls back to `ORDER BY "<primaryKey>"` whenever no `sort` is
  given, because Postgres does not guarantee row order without it and pagination
  would otherwise duplicate and drop rows. With no primary key resolvable, that
  fallback cannot be built and the request 404s with
  `No primary key found for table: <table>`. So the missing key does not merely
  disable the row card — it makes the **unsorted** read impossible, which is the
  read the console issues first.
- **Root cause was one query.** `MetadataSchemaRepository.findPrimaryKeys`
  selected from `information_schema.table_constraints` joined to
  `key_column_usage` filtered by `tc.table_schema = :schema`, and returned
  nothing for any of the six schemas while `findColumns` against the same
  schemas returned every column — so the schema value was right and the
  constraint lookup was what came back empty.
- **Fixed, verified 2026-08-18** on backend `7fb303b53ba6`: the catalog names a
  primary key on every table, and the unsorted default read
  (`GET /readonly/issue/issues?pageSize=3`, no `sort`) answers **200** with
  rows. Both halves this entry described are gone. See the sibling `primaryKey`
  entry above for the per-table detail.

### Closed by TAS-104: sensitive columns arrive flagged and already masked

- **Endpoint:** `GET /api/v1/readonly/catalog`
- **Was:** zero of 28 tables flagged a single column, on 2026-08-06 and again
  on 2026-08-11, while rows were still unreachable — so "the moment rows start
  arriving, hashes render in clear" was the standing risk.
- **Observed 2026-08-18:** rows arrive *and* the flags are there, in the same
  deployment. The risk closed without ever being realised. Details and the
  column-by-column treatment are in the entry above.

### The catalog's real column types are all covered by the client's classifier, and `uuid` gets a class of its own with backend PR #184

- **Endpoint:** `GET /api/v1/readonly/catalog`
- **Observed 2026-08-11:** the 28 tables use exactly eight distinct
  `data_type` values — `bigint`, `boolean`, `character varying`, `integer`,
  `jsonb`, `text`, `timestamp with time zone`, `uuid`.
- **Checked against `src/lib/adminColumnTypes.ts`:** six map to a class
  (`bigint`/`integer` → NUMERIC, `boolean` → BOOLEAN, `character varying`/`text`
  → TEXT, `timestamp with time zone` → TEMPORAL) and two fall to `OTHER`
  (`jsonb`, `uuid`), which is what the gateway does with them too. So the
  copied-map divergence recorded above, while still real in principle, had **no
  live instance** on that date: every type the real catalog contains was
  classified the same way on both sides. From TAS-263 until backend PR #184
  deployed there was one, on purpose and in the other direction: the client
  put `uuid` in `UUID`, which develop's gateway did not have yet (next
  bullet). Since 2026-10-19 both sides class `uuid` as `UUID`, and the
  stand's refusal says so in its own words ("type: UUID", next bullet).
- **Keep watching it anyway.** This is a snapshot of one deployment, and the
  drift risk was never about the types that exist now.
- **Closed, probed on 2026-10-19: an `equals` filter on a `uuid` column
  answers rows or a 400, not a 5xx.** Backend PR #184
  ([TAS-232](https://jira.ozero.dev/browse/TAS-232)) merged at its head
  `bac0080` as `a7beea5` and deployed the same day. Probed on
  `GET /readonly/auth/users` with a token: `id.equals` with the reader's own id
  in upper case answered 200 with one row, the reader (request
  `aa900e4a-a05e-4ab3-b758-fda74f99625e`); `id.equals=1-1-1-1-1` answered 400
  `INVALID_ARGUMENT` "Invalid UUID value for column 'id': expected UUID in
  8-4-4-4-12 format" (`9d5d2fea-a176-42d9-b528-865612de2b82`); and
  `id.contains=abc` answered 400 `INVALID_ARGUMENT` "Operator 'contains' is
  not supported for column 'id' (type: UUID)"
  (`3bff2518-2679-44ee-a105-f69be4b34a63`). Both sentences are the mock's,
  word for word, so nothing changed in the frontend. The `INTERNAL` mapping of
  a failed `SELECT` or `COUNT` is read in code, not probed.

  The bullet as it stood: **`uuid` falling to `OTHER` was not harmless on
  the server** (read in admin-service source and in backend PR #184's
  integration test, not probed). `OTHER` keeps `equals`, and develop binds
  its value as a string, so an `equals` filter on a `uuid` column puts
  `uuid = varchar` in front of Postgres, which refuses it, and the read fails
  with a 5xx rather than a 400 the console could explain. **Backend PR #184
  ([TAS-232](https://jira.ozero.dev/browse/TAS-232), head `bac0080`, open)**
  gives `uuid` its own `DbColumnType.UUID`, equality only as before, and
  parses the value with `UUID.fromString`, accepting only the canonical
  8-4-4-4-12 spelling, case-insensitively. Anything else is 400
  `INVALID_ARGUMENT` "Invalid UUID value for column '<column>': expected UUID
  in 8-4-4-4-12 format". It also maps any `DataAccessException` on the
  read-only `SELECT` and `COUNT` to `INTERNAL` (500) "Administrative SELECT
  query failed for service: <service>" (or `COUNT`). Read at `bac0080`.
  **TAS-263 already follows it**: `src/lib/adminColumnTypes.ts` classifies
  `uuid` as `UUID`, the filter popover offers it `equals` alone with a free
  text field, and the mock refuses a non-canonical value with #184's sentence
  and compares the canonical form case-insensitively. Until #184 deploys, the
  client's `UUID` class has no counterpart on the stand, where the same filter
  still fails with a 5xx. Removal of this bullet: when #184 merges and an
  `equals` filter on a `uuid` column answers rows (or the 400 for a malformed
  value) on the stand.
- **Removal:** the copied map is the divergence left here, and its removal
  is the catalog stating each column's filter operators — the ready-to-file
  ask in `BACKLOG.md`, "Left by TAS-263", the same removal as the operator/type
  entry above. Until then a type added on the backend falls to `OTHER` here.

### The page basis flipped, and the contract states it for the request only

- **Endpoint:** `GET /api/v1/readonly/{service}/{table}`
- **Contract:** the `page` **parameter** is now `minimum: 0, default: 0`; it was
  `minimum: 1, default: 1`, and `page=0` was a live 400 as recently as
  2026-08-06 (recorded in the 500 entry above). `PaginationInfoDto.currentPage`,
  however, is a bare `integer` with no minimum and no prose — the contract never
  says which basis the *response* uses.
- **Read from backend source** (`b22a2e020574`): `AdminReadonlyServiceImpl`
  normalises the 0-based `page` and passes that same value into the response
  DTO, and `ListTableRowsMapper` sets `currentPage` from it and derives
  `hasPrev = page > 0`, `hasNext = page < totalPages - 1`. So `currentPage` is
  0-based too.
- **Compensation:** `RestTaskaApi` converts at the wire and nowhere else — it
  sends `page - 1` and returns `currentPage + 1`. The domain, the URL, the pager
  and the mock stay 1-based, so `/admin/data/x/y?page=2` keeps meaning the
  second page for links already shared.
- **Confirmed by the backend, 2026-08-11: the page counter is 0-based, full
  stop.** Stated directly by the team that owns the service, which is a better
  source than either of the two this entry had before it. The `- 1` out and
  `+ 1` back in `RestTaskaApi` are correct as written, and no code changes.
- **How it stood before that,** because the reasoning is worth keeping: the
  request side was established three ways in backend source — `offset = page *
  pageSize`, `default-page: 0` in `application.yml`, and `hasPrev = page > 0`,
  which is only coherent on a 0-based counter. The response echo was the
  unobserved half, and it could not be observed: `?page=0&pageSize=3` no longer
  500s but 400s, because the gateway reads `page` as a filter key (entry above),
  so no request has ever returned a `pagination` object at all.
- **What is left is a sanity check, not an open assumption.** When the endpoint
  starts answering, read `currentPage` on a request for page 2 once. If it ever
  disagrees with the statement above, `RestTaskaApi.toPagination` is the single
  line to change — but the expectation now is that it will not.
- **The contract should still say it.** `PaginationInfoDto.currentPage` is a
  bare `integer` with no minimum and no prose, and a fact that has to be
  established by asking the team is a fact the next client will get wrong. One
  sentence in the schema removes a whole class of off-by-one.
- **Removal:** the contract stating the basis of `currentPage`, which costs one
  sentence and removes a class of off-by-one nobody can test for today.

### A row can only be addressed by a `uuid`, so most tables have no row card

- **Endpoint:** `GET /api/v1/readonly/{service}/{table}/{id}`
- **Contract:** `id` is `type: string, format: uuid`, and the gateway's
  controller takes it as a `java.util.UUID` — a non-uuid key is refused before
  admin-service is called.
- **But admin-service does not need one:** `ReadOnlyQueryBuilder`
  `buildSafeGetByIdQuery` compares `"pk"::text = $1`, which works for a numeric
  id, a short code, anything. The restriction is the gateway's alone.
- **Effect:** a table whose primary key is not a uuid — a lookup keyed by a
  code, a sequence-numbered log — has no reachable row card at all.
- **Compensation:** `isAddressableKey` makes a row clickable only when the
  catalog names a primary key *and* types it `uuid`. A link that is certain to
  be refused is worse than no link, and the reader is not told the row is
  openable when it is not. The same guard also refuses a key the catalog marks
  sensitive: the address contains the key, so linking it would print in the URL
  bar, the accessible name and browser history the exact value the table
  withholds.
- **Removal:** the gateway taking `id` as a string and letting admin-service's
  `::text` comparison do what it already does.

### The single-row response carries no `meta`, and its `data` is optional

- **Endpoint:** `GET /api/v1/readonly/{service}/{table}/{id}`
- **Contract:** `ReadOnlySingleRowResponseDto` has exactly one property, `data`,
  and it is not required. There is no `meta`, so — unlike the rows endpoint —
  the response does not state which service and table it came from.
- **Effect on masking:** the fail-closed join described two entries below cannot
  be done the same way here. The card has only the URL's service and table to
  join the catalog on, so it trusts the address rather than the server's own
  statement. This is weaker, and it is the best available: there is nothing else
  in the response to key on.
- **Effect of an absent `data`:** a 200 with no `data` renders as a card of
  dashes rather than as a missing row — the server has a 404 for the missing
  case and uses it, so an empty 200 means "nothing to say about this row", which
  is what a row of dashes reads as.
- **Removal:** `ReadOnlySingleRowResponseDto` carrying the same `meta` the rows
  response does, and marking `data` required.

### Issue links answer with a different field than they are asked with, and nothing states what it can hold

- **Endpoints:** `GET`/`POST` `/api/v1/issues/{issueId}/links`,
  `DELETE …/links/{linkId}`.
- **Contract:** the request carries `linkType`, typed as `IssueLinkTypeDto` —
  a closed enum, `BLOCKS | RELATES_TO | DUPLICATES`. The response carries
  `viewLinkType`, typed as a bare `string` with **no** enum. Different name,
  different type, no statement anywhere that they are the same value set.
  `IssueLinkResponseDto` also declares no `required` block, so formally every
  field of it is optional.
- **Reading taken (TAS-157):** the asymmetry is deliberate, not a typo. "View"
  is read as *the relation as seen from the issue that was asked about*, which
  makes the response able to carry values the request enum has no name for —
  the inverse of a `BLOCKS` seen from the blocked issue. Renaming it to
  `linkType` on the way in, or narrowing it to the request enum, would throw
  away exactly the values that justify the field.
- **Compensation:** `IssueLinkType` (request) is a closed union;
  `IssueLink.viewLinkType` (response) is an open `string`.
  `RestTaskaApi.toIssueLink` passes any string through untouched — including
  values this build has never heard of — and turns an absent or non-string one
  into `""`. Presentation narrows instead of the mapper
  (`issueLinkTypeLabel`, `src/lib/format.ts`): a known value gets a written
  label, an unknown one prints verbatim — or under its `GET /meta` name when
  that is English (TAS-173; until then it was humanised, `SUPERSEDES` →
  "Supersedes") — and an unstated one reads "Linked". Since TAS-173 the request
  set offered in the panel comes from `/meta.linkTypes`, falling back to the
  three contract values. Same shape as the `globalRole`
  narrowing above, one level later.
  **The scope of that claim, precisely:** no value of `viewLinkType` can drop a
  row, be coerced into another relation, or crash the panel. It says nothing
  about the *other* optional fields. A link that arrives naming neither of its
  ends leaves `sourceIssueId` and `targetIssueId` as `""`, `otherEndOf` returns
  `""`, and there is no issue to navigate to — such a row renders inert: the
  relation and the words "Unknown issue", with no click target and no route. It
  is still listed, and still removable if it carried an `id`, because a link the
  server reports does exist even when it will not say what it joins.
- **Second consequence in the UI:** because the response is the link as *this*
  issue sees it, `targetIssueId` is not reliably "the other issue" — on the
  receiving end of a `BLOCKS` the issue on screen *is* the target. The panel
  therefore picks the other end by comparing both ids against the issue it is
  showing, and never assumes either field.
- **What the mock asserts, and on what authority:** `MockTaskaStore` stores a
  link once and inverts the view for the far end (`BLOCKS` ↔ `IS_BLOCKED_BY`,
  `DUPLICATES` ↔ `IS_DUPLICATED_BY`, `RELATES_TO` unchanged), so the
  open-string path is reachable without a gateway. That inversion is this
  repository's *reading* of the field name, not something the contract or the
  gateway has confirmed. It also refuses a self-link (`INVALID_ARGUMENT`), a
  duplicate pair in either direction (`ALREADY_EXISTS`) and an unknown issue
  (`NOT_FOUND`) — plausible, but likewise unconfirmed: the contract enumerates
  no error codes for these routes.
- **Unverified:** no request in this repository has ever reached these
  endpoints. Whether the gateway inverts anything, what strings it uses if it
  does, whether it rejects a self-link, and whether `POST` is idempotent are
  all unknown.
- **What it costs if the reading is wrong.** If the gateway turns out to echo
  the *stored* type from both ends, the mock's inversion map is **not** the only
  thing that changes — the UI is wrong on screen, not merely differently
  seeded. `IssueLinksSection` prints `issueLinkTypeLabel(link.viewLinkType)`
  directly (`src/screens/BoardScreen.tsx`), so the blocked issue would read
  "Blocks TAS-101" — the relation stated backwards, with nothing failing. The
  fix would be to derive the label from the *pair* (the value, plus whether the
  viewer is this link's `sourceIssueId`), which means:
  - `issueLinkTypeLabel` gains a second argument and an inverse table, in
    `src/lib/format.ts` — the file's only such signature today;
  - the row in `IssueLinksSection` passes `link.sourceIssueId === issueId`;
  - `MockTaskaStore.linkView` stops inverting, and the `answers each end with
    the relation as that end sees it` case in `src/api/mock/MockTaskaApi.test.ts`
    inverts its expectation;
  - the "Is blocked by" assertions in `e2e/issue-links.spec.ts` and the
    `IS_BLOCKED_BY` cases in `src/lib/format.test.ts` and
    `src/api/rest/RestTaskaApi.test.ts` change with it.

  Three source files and four test files. Not large — but not "nothing in the UI
  has to change", which is what an earlier version of this entry claimed and
  which would have priced the wrong reading at zero.
- ~~**Order is unspecified, exactly as it is for comments.**~~ **Closed by
  contract** in TAS-265: backend PR #200 (merged and deployed with develop
  `398285c`, 2026-10-19) states «Порядок элементов — createdAt asc, id asc» on
  the links route, which is the mock's oldest-first; `RestTaskaApi` passes the
  order through, as before.
- **The role gating here is a UI courtesy only.** A `VIEWER` is shown no add
  form and no remove control, but the contract states no permissions for these
  three routes at all — no roles, no error codes. Nothing has confirmed the
  gateway refuses a `VIEWER`'s `POST`, and the frontend must not be read as
  evidence that it does.
- **Project scoping is the mock's invention.** `MockTaskaStore` resolves both
  ends within one project, so it cannot produce a cross-project link and no
  test exercises one. The contract scopes these routes to an issue and never
  mentions a project, so a link across projects may well be legal. The UI is
  built for it — a row navigates to `link.projectId || projectId` rather than
  assuming the board it is on — but that path has never run.
- **Removal:** [TAS-157](https://jira.ozero.dev/browse/TAS-157) carries the
  verification against the deployed gateway. This entry closes when a live
  response has been observed and the contract names the value set of
  `viewLinkType` (or states that it is the request enum after all).

### `viewLinkType` arrives with the protobuf prefix

**Measured 2026-10-07 20:03 UTC:** the details read on API-2 answered `viewLinkType: "ISSUE_LINK_VIEW_TYPE_RELATES_TO"`.

- **Endpoints:** every link the gateway answers with: `GET` and `POST
  /api/v1/issues/{issueId}/links`, and since backend TAS-214 the links embedded
  in `GET /api/v1/issues/{issueId}`.
- **Contract:** `viewLinkType` is a bare `string` with no enum (see the entry
  above).
- **Runtime** (read at develop `60d62ee`, not observed with a token): the
  gateway writes `protoDto.getViewLinkType().name()` (`IssueMapper.java:242`),
  which is the protobuf constant, not the bare value. Its own
  `IssueMapperTest.java:542` asserts `"ISSUE_LINK_VIEW_TYPE_BLOCKS"`. The proto
  enum `IssueLinkViewType` (`issue-service.proto:55-62`) has `UNSPECIFIED = 0`,
  `RELATES_TO`, `BLOCKS`, `IS_BLOCKED_BY`, `DUPLICATES` and `IS_DUPLICATED_BY`,
  each prefixed. That settles the value set the entry above calls unverified:
  the server does invert the view, under the names the mock already uses.
- **What it did to the UI:** `RestTaskaApi.toIssueLink` passed the string
  through unchanged, and `issueLinkTypeLabel` humanises an unknown value
  verbatim. So against the gateway a link read "Issue link view type blocks"
  instead of "Blocks". This is live on `main` too, wherever the links section
  reaches the gateway.
- **Compensation ([TAS-246](https://jira.ozero.dev/browse/TAS-246)):**
  `toIssueLink` strips a leading `ISSUE_LINK_VIEW_TYPE_` and otherwise keeps the
  value as an open string, so `ISSUE_LINK_VIEW_TYPE_IS_BLOCKED_BY` reads "Is
  blocked by". The mock is unchanged; it never sent the prefix.
- **Two values survive a plain strip** (TAS-246 critique, 2026-10-07).
  `ISSUE_LINK_VIEW_TYPE_UNSPECIFIED` becomes `UNSPECIFIED`. A number the gateway
  does not know makes protobuf's `.name()` answer `UNRECOGNIZED`, which has no
  prefix. Through `issueLinkTypeLabel` they would read "Unspecified" and
  "Unrecognized". Mapping both to `""` in `toIssueLink` makes them read
  "Linked", which is what an unstated relation reads today.
- **Removal:** the gateway mapping the enum with a switch, as
  `toRestIssueEventType` already does for history events, and omitting the
  field for `UNSPECIFIED` and an unrecognised number; then the contract
  declaring the enum (TAS-206 / TAS-217). Not filed; a candidate ask in
  `BACKLOG.md`, "Left by TAS-246". Backend PR #200 (TAS-206, `7cdcf28`,
  merged and deployed with develop `398285c` on 2026-10-19) declares
  `IssueLinkViewTypeDto` **with** the `ISSUE_LINK_VIEW_TYPE_` prefix plus
  `UNRECOGNIZED`, so the strip is now the contract's own reading rather than a
  compensation; the vendored snapshot catches up in TAS-265. The prefix itself
  is a review remark on TAS-206 (R1), not filed.

---

### Closed by observation: the label routes answer exactly as the contract says — and writing one used to break the issue read, fixed and measured 2026-09-08

- **Endpoints:** the seven `labels` routes added by
  [TAS-120](https://jira.ozero.dev/browse/TAS-120) — project labels
  (`GET`/`POST /projects/{projectId}/labels`,
  `PATCH`/`DELETE /projects/{projectId}/labels/{labelId}`) and issue labels
  (`GET`/`POST /projects/{projectId}/issues/{issueId}/labels`,
  `DELETE …/labels/{labelId}`) — plus the `labelId` query parameter on
  `GET /projects/{projectId}/issues` and `IssueResponseDto.labels`.
- **Contract** (`docs/contract/openapi.yml`, backend `4d1570431d60`): the two
  project-label writes take `{name, color}` (`CreateProjectLabelRequestDto` /
  `UpdateProjectLabelRequestDto`, colour `^#[0-9A-Fa-f]{6}$`, name 1–50), and
  the issue write takes `{labelId}` (`AddIssueLabelRequestDto`).
- **Observed 2026-08-21** in the gateway's *runtime* spec — `GET /v3/api-docs`,
  which is what `swagger-ui` renders and therefore what a reader sees first:
  all three request bodies are `{"type": "string"}` rather than the DTOs the
  contract names. Every response schema matches the contract.
  - Settled by reading the gateway rather than by guessing between the two:
    `LabelsController` takes `Mono<CreateProjectLabelRequestDto>`,
    `Mono<UpdateProjectLabelRequestDto>` and `Mono<AddIssueLabelRequestDto>`,
    so the JSON on the wire is the DTO. The `string` is springdoc failing to
    introspect a reactive request body, not a second contract. `RestTaskaApi`
    sends the DTOs.
  - Worth keeping rather than dismissing as a generator artifact: the next
    person to read the Swagger page will reach the same doubt, and the thing
    that resolves it — the controller signature — is not on that page.
- **Compensation:** none. `RestTaskaApi` follows the contract as written.
- **Observed 2026-08-21** against the deployed gateway, signed in as `admin`
  (`GLOBAL_ADMIN`), on project `kappa-test`
  (`c7f82d29-4207-4278-b5fc-cb16b844264b`). All seven routes answer, and they
  answer exactly as the contract states — this is the paragraph that used to
  say none of them had ever been called.
  - `GET …/labels` → `200 {"items":[],"totalCount":0}` on a project with none.
  - `POST …/labels` with `{"name","color"}` → `201` with the full
    `ProjectLabelResponseDto`: `id`, `projectId`, `name`, `color`, `createdBy`,
    `createdAt`, and `deletedAt: null`. **The DTO is the body, not the bare
    string the runtime spec prints** — the reading taken from
    `LabelsController` above is confirmed on the wire.
  - `PATCH …/labels/{id}` with both fields → `200`, name and colour both
    changed. `DELETE …/labels/{id}` → `204`, and the project list is empty
    afterwards.
  - `POST …/issues/{id}/labels` with `{"labelId"}` → `201` with the join row
    (`issueId`, `labelId`, `createdBy`, `createdAt`) — nothing the caller did
    not already have, which is why `TaskaApi` returns `void`.
  - `GET …/issues/{id}/labels` → `200` with the three-field
    `IssueLabelResponseDto`. `DELETE …/labels/{labelId}` → `204`.
  - ~~`GET /projects/{id}/issues` carries no labels, as the contract says: the
    short DTO holds `id`, `issueKey`, `issueType`, `priority`, `summary`,
    `assigneeId` and nothing else.~~ **Both halves stopped being true.** The
    list DTO is `IssueResponseDto` and carries labels — measured 2026-09-08,
    see the TAS-195 closure below. Left struck rather than deleted because this
    was the most quotable sentence in the repository for "does the list carry
    labels", and a reader who half-remembers it should meet the correction.
- **Still unverified after that pass:** whether `labelId` actually filters
  (the probe project had one issue, so a filter proves nothing there), what
  order either list route returns, and whether `totalCount` can disagree with
  `items.length`. The two mock rules taken from
  [TAS-119](https://jira.ozero.dev/browse/TAS-119) — case-insensitive name
  uniqueness and a soft delete that reaches every issue — were not exercised
  either. And `IssueResponseDto.labels` could not be checked at all, for the
  reason immediately below.
- **Writing a label makes the issue permanently unreadable
  ([TAS-172](https://jira.ozero.dev/browse/TAS-172)) — fixed, measured
  2026-09-08, see the bullet below.** This was the finding that mattered, and
  it was not in the label routes — they are clean. `GET /api/v1/issues/{issueId}`
  **used to answer** `500` for any issue a label had ever touched:
  `{"code":"INTERNAL_SERVER_ERROR","message":"Unknown event type:
  ISSUE_EVENT_TYPE_LABEL_ADDED"}`. TAS-119 taught issue-service to write
  `LABEL_ADDED` and `LABEL_REMOVED` history events; the gateway's history
  mapper did not know them and threw.
  - It did not heal, which is why the fix had to come from the gateway.
    Detaching the label changed the message to `LABEL_REMOVED` and kept the
    `500`; deleting the label from the project entirely left the issue `500`
    still, because the history event was already written and nothing on the
    client could retract it. That is also why the measurement below is
    conclusive: the broken row is still in the database, and it reads.
  - **FIXED. Measured 2026-09-08 on the issue this entry names.**
    `GET /api/v1/issues/09bf59ad-82e6-4650-992a-5d7c0dfadea9` — `kappa-test-1`,
    the live reproduction deliberately left broken by the verification pass —
    answers **`200`**. Its history is four events carrying the types `CREATED`,
    `LABEL_ADDED` and `LABEL_REMOVED` — one of them repeats — and the issue
    carries one label. So the two events are
    **mapped**, not merely tolerated: the gateway did not fix the `500` by
    dropping what it could not name, which was the reading this entry would
    otherwise have had to rule out.

    Read the probe design, because a weaker one would not have closed this. An
    earlier pass the same day read three issues that *already carried* labels
    and got `200`. That is suggestive and not sufficient — it does not perform
    the write sequence this entry blames, and both reviewers said so
    independently. What closes it is the named id: an issue already in the
    broken state, read back, answering `200`.
  - ~~**It takes the whole board with it, not just the panel.**~~ No longer
    true, and it would not be even if the `500` returned: `listIssues` hydrated
    every row through `getIssue` because the list DTO omitted fields the card
    needs, so one labelled issue failed the project's entire issue read —
    measured then as list `200`, row hydration `500`, whole call rejected.
    TAS-195 removed the hydration, so a detail-route fault now costs the issue
    panel, not a board (the notification bell's one lookup went in TAS-243).
  - ~~**Compensation: none, and the UI ships the writes anyway**~~ — the
    owner's call, made knowing the above, so the backend team could work the
    bug against a real reproduction. **The hazard that came with it is
    retired**: attaching a label on the deployed stand no longer breaks that
    issue, and `kappa-test-1` is readable again.
  - **What is still owed here.** The Jira story is the backend's to close and
    was left untouched; this entry records the measurement, not the decision.
    And the general shape survives its instance: an unknown event type is still
    fatal by construction unless the gateway was changed to tolerate one, which
    this probe cannot distinguish from "the two known types were added". The
    next event type issue-service invents is the test.
  - Same class as [TAS-139](https://jira.ozero.dev/browse/TAS-139), which was
    this bug on comment events and was closed. It will recur on the next event
    type issue-service adds unless an unknown type stops being fatal, which is
    what TAS-172 asks for.
  - **Role gating is the UI's alone.** TAS-119 says VIEWER reads, MEMBER and
    ADMIN attach and detach on an issue, and only project ADMIN owns the
    project's labels — and the UI splits its controls that way. The *store*
    enforces none of it: no label write in `MockTaskaStore` consults a role, so
    nothing in the mock-backed suite proves the split is even the right one.
    The seven routes each declare a `403` in the contract, which is what the
    UI is deferring to; whether the gateway draws the line in the same place is
    unobserved. Do not read a green e2e run as evidence about permissions.
  - The same caveat covers the `labelId` filter: the board makes it the
    server's job (`["issues", projectId, labelFilter]`) because a client-side
    filter over a 100-issue page would answer a narrower question, so a gateway
    that ignores the parameter would quietly show an unfiltered board.
  - `IssueResponseDto.labels` is defaulted to `[]` by `RestTaskaApi`, so a
    gateway that does not send the field yet draws unlabelled cards instead of
    failing.
  - **Both label list responses carry `totalCount` while neither route
    declares a `page` or `pageSize`** — unlike `GET /projects/{projectId}/issues`
    and the comments route, which declare both. A count with nothing to page by
    is either redundant or the trace of a default page size the contract does
    not state. `RestTaskaApi` discards it, so a truncated list would arrive
    looking complete. The first live call against a project with many labels
    should check whether `items.length === totalCount`.
  - **Neither list route states an order**, and the three implementations do
    not agree by construction: the mock returns project labels in insertion
    order and an issue's labels in *project* order rather than attach order,
    `RestTaskaApi` passes through whatever arrives, and the gateway's order is
    unknown and need not be stable between calls. Both optimistic writes
    append, so a chip can move once the server answers. Nothing sorts, on
    purpose — inventing an order here would hide the fact that the contract has
    none. **Closed by contract in TAS-265:** backend PR #200 (develop
    `398285c`, 2026-10-19) states «name asc, id asc (сравнение строк по
    collation БД)» on both list routes and «id asc» for a board issue's label
    ids. The mock now sorts both lists by name with a pinned `"en"` comparison
    and then id — an approximation, since the collation is unnamed (review
    remark R4 on TAS-206, not filed) — and the board's label ids by id.
    `RestTaskaApi` still passes the order through; an optimistic append can
    still move once the server answers.
- **Removed by:** [TAS-172](https://jira.ozero.dev/browse/TAS-172) closing,
  plus one more live pass covering what the list above still marks unverified
  — the `labelId` filter on a project with several labelled issues, list
  ordering, `totalCount`, and `IssueResponseDto.labels` — the last of which, when
  this was written, could not be seen
  until the issue read stops answering `500`.

### Closed by measurement (TAS-195 pass): `IssueResponseDto.labels` comes back populated on the detail read

**This closure covers the detail read as it was on 2026-09-08, and no other
route** (narrowed 2026-10-07, TAS-246). Since backend TAS-214 (develop
`60d62ee`), `GET /issues/{issueId}` answers `IssueDetailsResponseDto`, a
different schema, whose `labels` has its own failure mode: see "GET
/issues/{issueId}: a failed part arrives as [] and an unnamed person as a blank
or absent displayName" below. Of the routes that still answer
`IssueResponseDto`, the list was measured carrying labels (TAS-195).
`PATCH /issues/{issueId}` answers it with `labels: []` on both 200 and 409, and
so does `GET /issues/by-key/{issueKey}`; both were read at `60d62ee` (see
"`PATCH /issues/{issueId}` answers `labels: []` on 200 and on 409" below). A
reader who takes this heading to mean "every `IssueResponseDto` carries its
labels" would be wrong about both.

**Measured 2026-09-08** with a `GLOBAL_ADMIN` token, on three projects: for each
one, a list row carrying labels was read back through
`GET /api/v1/issues/{issueId}`, and the detail `labels` matched the list — API-2
1 and 1, PCAI-5 1 and 1, CRM-2 1 and 1, the last of those also carrying four
comments. The field the detail DTO declares is filled.

Backend [TAS-178](https://jira.ozero.dev/browse/TAS-178) carries the same
measurement as a comment; its status is the backend owner's to move, so the
story may still read open while this entry does not. The frontend never
compensated for this — see the compensation line below — so nothing comes out
with the closure. The list route carries labels too, which is a separate fact
and the one [TAS-195](https://jira.ozero.dev/browse/TAS-195) stands on.

The entry as it stood:


- **Endpoint:** `GET /api/v1/issues/{issueId}` — the detail read, and the only
  route the board has for a card's labels. Note the shape: `RestTaskaApi.getIssue`
  calls `/issues/{issueId}`, **not** `/projects/{projectId}/issues/{issueId}`. If
  the two carry different DTOs, that is the first place to look.
- **Contract** (`docs/contract/openapi.yml`): `IssueResponseDto.labels` is an
  array of `IssueLabelResponseDto`, described as «Метки задачи (краткая
  информация)».
- **Observed 2026-08-23** by the owner on the deployed stand, project
  `kappa-test`, issue `kappa-test-2`, with the label `test2` attached. The board
  was filtered to `test2` and the card was returned — so the **gateway knows the
  association**, because that filter is the server's job
  (`["issues", projectId, labelFilter]`). The card then drew no label chip.
- **Why that pins it to the response rather than the UI.** `IssueCardContent`
  renders `{issue.labels.length ? … : null}` (`src/screens/BoardScreen.tsx`, `IssueCardContent`),
  so an empty array draws nothing at all — which is what a reader sees. The board
  gets its cards from `listIssues`, which since TAS-195 maps the list row
  directly and reads `labels: (issue.labels ?? []).map(toLabel)` off it
  (`src/api/rest/RestTaskaApi.ts`, `toIssue`). There is no fallback and no filter in
  between: a populated `labels` on the wire reaches the chip. The same card draws
  labels correctly against the mock, which is the control.
- **This is the first observation of the field.** The label entry above says it
  "could not be checked at all" and "cannot be seen until the issue read stops
  answering `500`" — that was [TAS-172](https://jira.ozero.dev/browse/TAS-172),
  which has since been fixed. The read now answers, and the field is empty.
- **Probed directly on 2026-08-23**, from the owner's browser session against
  the deployed gateway, and the inference above is confirmed. Project
  `kappa-test` (`c7f82d29-4207-4278-b5fc-cb16b844264b`), issue `kappa-test-2`
  (`20a52516-659b-48b5-a9c6-0f4817533541`):
  - `GET /api/v1/issues/20a52516-…` answers `200` with an
    `IssueWithHistoryResponseDto` whose `issue.labels` is `[]`.
  - The `history` of that *same response* carries two `LABEL_ADDED` events,
    `payload.labelName` `test` and `test2`.
  - `GET /api/v1/projects/c7f82d29-…/issues/20a52516-…/labels` answers `200`
    with both — `test` `#8B5CF6`, `test2` `#E3A008`, `totalCount: 2`.

  So the association is held by the same service and served by the neighbouring
  route, while the field the detail DTO declares stays empty. The earlier
  session could not make this request at all: its egress policy rejected
  `CONNECT api.taska.ozero.dev:443` with `403`, before TLS and before any
  `Authorization` header was read.
- **Filed as [TAS-178](https://jira.ozero.dev/browse/TAS-178)**, and it is the
  unmet acceptance criterion of [TAS-119](https://jira.ozero.dev/browse/TAS-119)
  («Issue labels возвращаются в `GetIssue`», «Labels возвращаются в
  `ListIssues`») rather than new backend work. TAS-120 shipped the REST label
  routes and they answer; it is the detail DTO that is not filled.
- **Not closed by TAS-124/TAS-125 either.** The Board API's card DTO does carry
  `labels`, but that is a different route. The detail read outlives it — the
  issue panel uses it, and so does the board until a frontend story migrates the
  board onto the Board API, which is not filed.
- **Compensation: still none, and now by decision rather than while waiting.**
  `GET /projects/{projectId}/issues/{issueId}/labels` is verified working and
  returns the three-field DTO, so the board could hydrate labels per card from
  it — but that is a second per-issue request on top of the N+1 hydration
  `listIssues` already performs, i.e. two round trips per card on a board read.
  The probe says the field the gateway declares is the one to fill, so the fix
  belongs there and the frontend stays as it is. **The owner settled this on
  2026-08-23, after reading the probe: fix the backend, do not hydrate on the
  frontend.** So this is a decision on the record, not a default — revisit it
  only if that changes.
- **Which layer drops the field is not visible from here.** TAS-119 owns
  `IssueResponse` in issue-service and TAS-120 owns the gateway's REST mapping;
  from outside only the gateway's `200` with `labels: []` is observable, and
  either half could be the one that stops carrying it. Whoever takes TAS-178
  reads it from the backend side first.

### GET /issues/{issueId}: a failed part arrives as [] and an unnamed person as a blank or absent displayName

- **TAS-529:** a person the server marks deleted (proposed `deleted === true`) is drawn «Deleted user» and never takes
  the member-list fallback below; an unmarked blank name still does (see «TAS-529» above).

**Measured 2026-10-07 20:03 UTC** (owner's session, GET only, 25 issues across 12 projects; first request id `4ce3d29e-776e-46d8-9d33-32d8da87ab5d`): every `GET /issues/{id}` answered 200 with `{issue, history}`; `reporter` and `assignee` are `{id, displayName, avatarUrl}` objects; `version` is a number and equals the list read's; `links[].target` is present; a watcher whose user has no profile (the Swagger example id `3fa85f64-…`) arrives with `displayName: null` — explicitly null, not absent and not `""`; no blank `displayName` was seen on reporter or assignee (auth-service was up); comments carry `author` with a non-empty name. A key in place of the UUID answers 400 INVALID_ARGUMENT "body.issueId must be a valid UUID"; a missing UUID answers 404 NOT_FOUND "Issue not found: …". No issue on the stand had attachments, so `uploadedByUser` and the `[]`-for-a-failed-part claim stay code-read.

- **Endpoints:** `GET /api/v1/issues/{issueId}`, which answers
  `IssueDetailsWithHistoryResponseDto` (backend
  [TAS-214](https://jira.ozero.dev/browse/TAS-214), develop `60d62ee`, deployed
  2026-10-07). Since [TAS-246](https://jira.ozero.dev/browse/TAS-246) it is the
  issue panel's one read. Also `GET …/comments` for the comment `author`, and
  `GET /api/v1/issues/by-key/{issueKey}`, the lookup `/browse/{issueKey}` makes
  before it.
- **Everything here is read from code at `60d62ee`, plus the backend's own unit
  tests** (`api-contract-guard` and `release-reviewer`, TAS-246 pass 1). No
  authenticated body of either read has been observed on the stand. Without a
  token, `GET /issues/by-key/TAS-1` answers `401` and a control path the static
  `404`, so the routes are deployed. The shapes below are not measured.

**1. A part that failed to load arrives as `[]`, the same as a part that is
empty.**
- **Contract:** `labels`, `watchers`, `links` and `attachments` are optional
  arrays, not nullable. Nothing says what a part that could not be loaded looks
  like.
- **Runtime:** issue-service loads the four parts side by side. A part whose
  source fails is left unset rather than failing the read
  (`IssueDetailsServiceImpl.fetchWithFallback`; `IssueDetailsMapper.java:100-112`
  sets a part only when it is `available()`). The gateway copies a part only
  when the proto has it (`IssueMapper.java:672-683`, `if hasX()`). The proto
  carries presence for all four: they are `optional` fields 17, 23, 25 and 26 of
  `IssueDetailsResponse`. But the generated REST DTO (openapi-generator 7.23.0)
  initialises every list as `new ArrayList<>()`, so an unset part goes out as
  `[]`. The backend's test asserts exactly that:
  `IssueMapperTest.shouldMapIssueWithoutOptionalFields`
  (`IssueMapperTest.java:1236`) builds a proto with no watchers and no
  attachments and asserts both lists are empty (`:1277-1278`).
- **What the reader sees:** the panel's "could not be loaded" lines are
  unreachable against the gateway; only the mock and the test fixtures reach
  them. A part that failed draws "No labels yet", "No one is watching this issue
  yet", "No links yet" or "No attachments yet". One concrete trigger is a
  single attachment whose object is missing from storage: the read presigns
  every attachment (`S3StorageClient.createPresignedDownloadUrl` does a
  `headObject` first), one failure fails the whole attachments source, and the
  panel says "No attachments yet" for an issue that has some. Otherwise the
  likelihood is low. No routine role check fails these sources:
  `view-attachment-roles` and `list-watchers-roles` include VIEWER, and labels
  and links check no role.
- **Compensation (TAS-246):**
  - The mapper keeps the null path anyway: an absent or `null` part becomes
    `null` and draws "could not be loaded", and `[]` stays `[]`. It is dead code
    against today's gateway and correct the day the gateway sends `null`.
    `src/domain/types.ts` (`IssueDetails`) states this as read rather than
    unobserved.
  - **The watcher count is not computed on the client.** The details DTO states
    no count, so both REST and mock return `totalCount: null` for watchers from
    this read (pass 2) rather than the list's length, and the panel draws no
    count pill at all — not from the read and not from a write's
    `watchersCount` either, because a pill that appears after a press and is
    gone on the next open is worse than none (DESIGN.md §4.21). Counting the list
    would print "0" beside a part that failed, a number the server never stated.
    The pill returns with ask A3.
  - **The watch toggle starts from the server's `isWatching`.** That flag comes
    from the core row (`findIssueCoreDetails`, an `EXISTS`), which does not fail
    with the watchers part. When `isWatching` is `true` and the reader is not in
    the list, the panel treats the watchers part as unavailable rather than
    offering "Watch" to somebody already watching (pass 2).
  - **A failed attachment confirm re-reads through `listAttachments`**, not the
    details read. That route throws when it fails, so a failed part cannot turn
    "may or may not have been attached" into "was not attached" and invite a
    duplicate upload (pass 2).
- **Removed by:** ask A1 of `docs/ai/reviews/TAS-246-contract-r1.md`. The
  gateway marks the four arrays `nullable: true` and sets one to `null` when
  the proto lacks it. A generator-wide `containerDefaultToNull` would turn every
  empty list in every DTO into `null`, so it should not be used. The count is
  ask A3: `watchersCount` on the details DTO. The nested
  `ListIssueWatchersResponse.total_count` is already filled and dropped by the
  gateway, and counting next to `comment_count` in the core query would also
  survive a failed watchers source. The missing-object case is ask A4. All
  three are candidate asks, not filed (`BACKLOG.md`, "Left by TAS-246"); the
  orchestrator means to put them on TAS-214 as a comment.

**2. "Not named" has three spellings.**
- **Contract:** `UserSummaryDto` requires `id` and `displayName`.
  `IssueWatcherResponseDto.displayName` is an optional string.
- **Runtime:** when auth-service has no profile for a person, or is down, the
  read still answers `200`, and says so three different ways:
  - **Summaries** (`assignee`, `reporter`, an attachment's `uploadedByUser`)
    carry `displayName: ""`. `IssueMapperUtils.resolveUser` (`:20-31`) builds
    the summary with an id and no name, proto3 reads the unset string as `""`,
    and the gateway's `UserProfileMapper.toUserSummaryDto` copies it.
  - **Watcher rows** carry no `displayName` at all.
    `IssueWatcherMapper.toWatcherProto` sets it only when a profile was found,
    and the gateway checks `hasDisplayName()`.
  - **A comment's `author`** is left out. Authors exist only on the comments
    list (`CommentServiceImpl.enrichWithAuthors`); the add and edit answers
    carry none.
- **Compensation (TAS-246):** `toUserSummary` and the watcher mapper turn a
  blank or absent name into `null`, which means "not named". `personFor`
  (`src/lib/people.ts`) draws the server's name first, then the project's
  member list, then nobody, and the caller prints nobody as "Unknown". So a
  person auth-service could not name still reads correctly when they are a
  member of the project.
- **Removed by:** ask A2. `UserSummaryResponse.display_name` becomes
  `optional string` in the proto, `resolveUser` sets it only for a profile it
  found, the gateway copies it with `setIfPresent`, and the contract makes
  `displayName` nullable and not required. Then absent or `null` is the one
  spelling. The same commit's `IssueWatcherResponse.display_name` is the
  precedent. Candidate ask, not filed.

**3. `reporter`, `priority` and `updatedAt` are required by the contract and
nullable only inside the gateway mapper.**
- The mapper sets `reporter` only when the proto has one (`IssueMapper.java:670`),
  maps a priority it does not know to `null` (`toIssuePriorityDto`), and maps a
  zero timestamp to `null` (`toOffsetDateTime`). `description` is also set only
  when present, and the contract makes it nullable.
- **None of the three can be null on the expected path.** issue-service always
  sets the reporter (`IssueDetailsMapper.java:60`,
  `resolveUser(core.getReporterId())`), and the schema makes all three
  `NOT NULL` (`0000-init.sql`: `reporter_id uuid NOT NULL`, `priority text NOT
  NULL CHECK (… IN (LOW, MEDIUM, HIGH))`, `updated_at NOT NULL DEFAULT now()`).
  Only the mapper permits `null`, and nothing upstream of it produces one.
- **Compensation:** the REST types read them as optional. That is defensive,
  and there is nothing to remove. `Issue.priority` stays typed non-null; an
  unknown priority is [TAS-173](https://jira.ozero.dev/browse/TAS-173)'s
  ground.

**4. The by-key lookup's answers are not in the contract.**
- **Contract:** `GET /issues/by-key/{issueKey}` lists `200` and `default` only.
- **Runtime:** the key is matched case-insensitively
  (`IssueRepository.findActiveByKeyIgnoreCase`, `UPPER(issue_key) =
  UPPER(:issueKey)`), and a soft-deleted issue is not found
  (`deleted_at IS NULL`). A key nobody has answers `404 NOT_FOUND` "Issue not
  found: {key}". A reader who is not a member of the issue's project gets
  `403 PERMISSION_DENIED` "Access denied" (`IssueAccessGuard.verifyReadAccess`,
  then `ProjectRoleChecker.validateAccess`). An issue whose project is missing
  answers `404` "Project not found". The answer carries `labels: []` whatever
  the issue has (see the `PATCH` entry below).
- **Compensation (TAS-246):** `/browse/{issueKey}` draws §4.18's not-found
  screen for both 404 and 403. `DESIGN.md` §4.18 forbids telling them apart,
  and the difference is kept only in the element's `data-reason`. The key goes
  into the path untouched, not upper-cased, because the server folds case.
  Nothing reads `labels` from this answer.
- **Removed by:** the contract stating the errors and the case rule. It would
  fit [TAS-206](https://jira.ozero.dev/browse/TAS-206), the `openapi.yml`
  hygiene ticket, and is not written onto it. Nothing in the client changes
  when it lands.

### `GET /issues/search` ignores filter values it does not understand — the query-length half closed by contract in TAS-265

- **Endpoint:** `GET /api/v1/issues/search`, new in backend `4241be2ec144`
  (TAS-110), connected by [TAS-179](https://jira.ozero.dev/browse/TAS-179).
- **Probed 2026-08-23** against the deployed gateway with a `GLOBAL_ADMIN`
  token supplied by the owner. Every line below is a measurement, not a
  reading of the contract.
- **What the endpoint does well, recorded so the next agent does not re-derive
  it:** it matches a substring, case-insensitively, over `issue_key` OR
  `summary` OR `description`, and Cyrillic works (`мапперы` finds
  `TEST_TEST-1` by its description alone). Filters AND together. `page` and
  `pageSize` behave, and `totalCount` is the size of the whole matching set
  rather than of the page — which is the first honest issue total this
  frontend has ever been able to print.

**Re-measured 2026-09-10 as `defaultUser`, and all three still reproduce** — the
first time with a control that separates "the filter matched nothing" from "the
filter was ignored". Baseline with no filters: `200`, one item. Then
`?priority=NOT_A_PRIORITY` → `200` with **the same one item**, and
`?issueType=EPIC` → `200` with the same one item, while `?priority=LOW` against
a `MEDIUM` issue correctly answers zero and `?priority=MEDIUM` answers one. So
the unknown value is *dropped*, not applied, and the earlier reading of this was
right. `?statusKey=NOT_A_STATUS` answers `200` with zero, which is the third
behaviour for the same class of mistake. `?query=ka` → `400 "Search query must
be at least 3 characters"`, `?query=` → `400`, no `query` at all → `200`.
`?projectId={foreign}` → `403`, `?projectId={nonexistent}` → `404 "Project not
found"`.

**Three divergences, one of them a defect.**

- **The minimum query length was 2 in the contract and 3 in the runtime** (until
  TAS-265's snapshot: #200 set `minLength: 3` — see "Since backend PR #200
  deployed" below). A
  two-character `query` answers `400 INVALID_ARGUMENT` with
  `"Search query must be at least 3 characters"`, while the contract declares
  `minLength: 2`. They differ by exactly one character, so a client written
  against the contract meets a `400` at the boundary and nowhere else — the
  worst kind of gap to find in production.
  - **There are two validators, not one, and they disagree.** Found by
    `api-contract-guard` on 2026-08-23 by probing *without* a token, which
    separates them: `?query=a` and `?query=` answer `400 "Invalid request
    parameters"` **before authentication**, while `?query=ab` reaches `401`.
    So the gateway edge enforces the contract's own `minLength: 2` and the
    service behind auth enforces 3 — the edge is faithful to the document and
    the service is not, which is why the disagreement is invisible until you
    hold a token. The same probe shows the edge enforcing `page >= 0` and
    `pageSize` in `1..100` pre-auth, and *not* validating `priority`,
    `issueType`, `statusKey` or `projectId` at all, which is independent
    corroboration of the silently-ignored enum below.
  - Consequence for `SEARCH_QUERY_TOO_SHORT_MESSAGE`, which the code calls the
    gateway's wording reproduced verbatim: it is verbatim for a two-character
    query and not for an empty or one-character one, where the edge answers
    `"Invalid request parameters"` instead. Only a developer reading a thrown
    error ever sees the difference — the UI never sends either.
  - **Since backend PR #200 deployed (develop `398285c`, 2026-10-19) the edge
    holds the line at 3.** The gateway generates its controller from
    `openapi.yml`, now `minLength: 3`, so a raw `query` under three characters
    (and an empty one) is refused at binding **before authentication** with
    `400 INVALID_ARGUMENT "Invalid request parameters"`: tokenless probes
    `?query=ab` (`f4857c3e-98fa-4450-a193-9146767cea70`) and `?query=`
    (`69e851a1-9e3f-4762-b8a5-2bac1de81ee0`) answer that, `?query=abc` reaches
    `401` (`ae6f1390-aa64-4828-9fd2-133470cdc8f1`). issue-service's "Search
    query must be at least 3 characters" is unreachable at the default config.
    `SEARCH_QUERY_TOO_SHORT_MESSAGE` stays as the client's own refusal text,
    no longer described as the gateway's; the mock answers "Invalid request
    parameters" like the edge (TAS-265, `release-reviewer`'s blocker).
- **An empty `query` is a `400`; an absent `query` is a `200`.** This one has a
  real trap in it: the obvious implementation sets the parameter on every
  keystroke and therefore sends `query=` the moment the field is cleared,
  turning "show me everything" into a `400`.
  - **Which spec says what, because the two do not agree and the difference is
    the whole point of this bullet.** The handwritten contract vendored at
    `docs/contract/openapi.yml` gave the parameter `type: string` and
    `minLength: 2` and no default at all (`minLength: 3` since TAS-265's
    snapshot; #200 also made `/v3/api-docs` serve the YAML itself). The gateway's *generated* spec at
    `https://api.taska.ozero.dev/v3/api-docs` gives it
    `{"type":"string","default":"","minLength":2}` — so the springdoc
    description of the running service documents as its default precisely the
    value that same service answers `400` for. Corrected here on 2026-08-23
    after `release-reviewer` checked the claim against the vendored file and
    found it absent; the original entry attributed the default to the
    handwritten contract, which never carried it. The runtime behaviour the
    compensation is built on was measured directly either way and did not
    depend on either document.
- **An unrecognised `priority` or `issueType` is silently ignored.**
  `priority=URGENT` and `issueType=EPIC` both answer `200` with the *entire*
  set of 18 issues rather than `400`. A filter whose value the server did not
  understand answers with a wider result than the one asked for, and the
  answer is indistinguishable from an honest "the filter applied and matched
  everything". The neighbouring `statusKey` behaves better — an unknown key
  yields an empty result, not a full one — and `projectId` behaves best of
  all, answering `400` on a non-UUID and `404 Project not found` on a UUID it
  does not know. Three parameters on one endpoint, three different answers to
  the same question.

- **Compensation:** the API layer never sends a `query` below the runtime
  minimum and never sends an empty one — the parameter is omitted rather than
  emptied — and only ever sends enum values the contract names. The minimum
  lives in one exported constant so the mock, the REST mapper and the UI
  cannot drift apart on it; the mock rejects a short query the same way the
  gateway does, so the mock-backed e2e suite cannot pass a case the deployed
  gateway would `400`.
- **User-visible effect:** none of the three reaches a reader, which is the
  point of the compensation. The cost is that the UI cannot offer a
  two-character search — a real limitation for short keys, and the reason the
  minimum is worth settling rather than absorbing.
- **Removal:** [TAS-180](https://jira.ozero.dev/browse/TAS-180). The
  silently-ignored enum is the half that is a defect; the other two are the
  contract and the runtime disagreeing, and either side may be the one that
  moves. When it closes, the constant and the enum guard come out together.
- **Decided 2026-09-11 with the owner; TAS-180 stays `Done`.** The minimum of
  three is deliberate and set through the environment, so the contract moves to
  it — `minLength: 3`, no `default` — under
  [TAS-206](https://jira.ozero.dev/browse/TAS-206). The ignored enum becomes an
  empty result rather than a `400`, under
  [TAS-218](https://jira.ozero.dev/browse/TAS-218). The length constant stays
  for good; the enum guard comes out with TAS-218.
- **Superseded by backend TAS-168 (`caf81ee`, PR #153, merged 2026-09-22),
  which went the other way: an unrecognised `priority` or `issueType` is now a
  `400`, not an ignored filter and not the empty result TAS-218 asked for.**
  First measured 2026-09-23 and recorded only on TAS-218's row in
  `JIRA-WORKFLOW.md` and in the ticket; written into this entry on 2026-09-28,
  when the snapshot caught up with the merge. The contract
  replaced the inline enums with `$ref`s to `IssuePriorityDto` and
  `IssueTypeDto`, the controller now binds those types, and
  `IssueMapper.safeParsePriority` / `safeParseIssueType` — the lenient parsers
  that uppercased and dropped — were deleted. Measured the same day without a
  token (TAS-243): `?query=abc&priority=bogus` → `400 INVALID_ARGUMENT "Invalid
  request parameters"` **before authentication**, and so is `priority=high` —
  lowercase used to be uppercased and accepted, and is now refused.
  `priority=HIGH&issueType=BUG` reaches `401`. So the half of this entry that
  was a defect is gone, and the enum guard changes meaning rather than coming
  out: it no longer protects the reader from a silently widened result, it
  keeps the client from sending a request the edge refuses. It stays. TAS-218's
  empty-result clause is now moot; its `projectId`/`statusKey` clause is not.
  The same refresh typed the admin read's `order` (`SortOrderDto`) and the
  outbox retry's `service` path segment (`OutboxServiceTypeDto`):
  `/readonly/auth/users?order=bogus` answers `400` pre-auth, `order=DESC`
  reaches `401`. The client sends only values the contract names on all three,
  so nothing here changed on the wire.
- **TAS-218 deployed (develop `485fea5`, 2026-10-09), and the enum half is
  closed.** An unknown `priority` or `issueType` passes the edge again —
  measured without a token, it answers `401` where it answered `400` — and the
  search answers an empty list, which is what TAS-218 asked for. Read again for
  TAS-251, the "enum guard" this entry names was never a runtime check: it is
  `SearchIssuesParams` typing `priority` and `issueType` as the domain's unions,
  which is ordinary typing and stays as that, with its doc comment rewritten
  to say so. The mock already answered an unknown value with an empty page —
  its filters are equality, and nothing holds the value — and a test now pins
  it. **The length constant stays for good**, as decided on 2026-09-11: the
  minimum is three by configuration, and only the contract's `minLength` still
  has to catch up (TAS-206). **It has:** backend PR #200 (develop `398285c`,
  2026-10-19) sets `minLength: 3` on the query, in the snapshot since TAS-265.

### Closed by TAS-251: the search DTO carried no `status` and no `projectId`

**TAS-218 put them on the hit** (develop `485fea5`, deployed 2026-10-09):
`IssueShortResponseDto` now has a required `statusKey` and optional
`projectId` and `projectKey`. The top bar's search opens a hit that names its
project straight to `/projects/{projectId}/issues/{id}` — no by-key request —
and keeps `/browse/{issueKey}` only for a hit without one; it prints the status
by name where this build knows the key and verbatim where it does not
(TAS-173). The board still draws server hits as their own group rather than in
a column: that is DESIGN.md §5.2's rule, not the DTO's any more. What follows is
the entry as it stood before.

**Measured 2026-10-07 20:03 UTC (by-key):** `GET /issues/by-key/API-2` answered 200 with the issue's id and `labels: []`; `api-2` answered the same issue; `API-999999`, `ZZQ-999999` and `not-a-key` each answered 404 NOT_FOUND "Issue not found: {key}". The 403 path was not measured (the probe ran as a GLOBAL_ADMIN).

- **Endpoint:** `GET /api/v1/issues/search`.
- **Observed 2026-08-23:** every hit is an `IssueShortResponseDto` —
  `{id, issueKey, issueType, priority, summary, assigneeId}` — the same short
  shape `GET /projects/{projectId}/issues` returns, and for the same reason.
- **Re-measured 2026-09-10** on a real hit rather than on the schema: the object
  really does arrive without `statusKey` and without `projectId`, so the two
  compensations built on that absence — placing a hit in a column, and deriving
  the project from the issue-key prefix — are still both required. Filed as part
  of [TAS-205](https://jira.ozero.dev/browse/TAS-205), closed 2026-09-11 into
  [TAS-218](https://jira.ozero.dev/browse/TAS-218), which puts `projectId`,
  `projectKey` and `statusKey` on the hit.
  It is not a contract violation: the contract declares exactly this. It is
  recorded because of what it costs the UI.
- **Two things follow, and both shape the feature rather than decorate it.**
  A hit cannot be placed in a board column, because the column is a status and
  the hit has none — so the board renders server hits as their own group and
  never merges them into the columns. And a hit found outside the open project
  cannot be linked, because a link needs a `projectId` the response omits.
- **Compensation (since TAS-246):** a hit opens through its key —
  `/browse/{issueKey}`, which asks `GET /issues/by-key/{issueKey}` (backend
  TAS-214, develop `60d62ee`) for the issue and its project when the hit is
  chosen, and then routes by id. One request per opened hit, none per hit
  listed. Until TAS-246 the `projectId` was resolved from the `issueKey` prefix
  against the projects list the client held (split on the last hyphen, case
  folded); that guess, its case-folding collision hazard and the "hit without a
  link" state it produced are gone with it. A key in a project the reader
  cannot see now answers 403 and draws §4.18's not-found screen instead of an
  unlinkable row. **The by-key route is deployed.** Backend develop `60d62ee`
  merged at 13:07 UTC on 2026-10-07 and its stage deploy succeeded.
  `GET /issues/by-key/API-1` without a token answered the static-resource 404
  before it and `401` after it. A `200` with a token has not been observed. What
  the route answers, and what the contract leaves out, is in "GET
  /issues/{issueId}: a failed part arrives as [] and an unnamed person as a
  blank or absent displayName" above.
  - ~~**Ordering was never measured.**~~ **Closed by contract in TAS-265.** The
    mock imposed `createdAt` ascending while the server already sorted
    `created_at DESC` at develop `7d4f739` — so mock and stand showed different
    first pages. Backend PR #200 (develop `398285c`, 2026-10-19) states
    «createdAt desc, id desc (сначала новые задачи)», and the mock now sorts the
    same way with an `id` tiebreak.
- **Why not hydrate.** The owner settled the general question on 2026-08-23
  while deciding TAS-178: fix the backend, do not hydrate on the frontend.
  `listIssues` used to be the standing exception — it paid an N+1 through
  `getIssue` for exactly this reason — and TAS-195 removed it once the gateway
  started sending whole issues, so the rule now has no exception at all.
  Hydrating search would be that same N+1 on every keystroke, which is the
  version of it that was never affordable.
- **Removal:** none filed, and none should be until the board itself is the
  thing being changed — the short DTO is the contract's own design, and the
  compensation above costs nothing. Recorded so the next agent does not
  discover the missing `projectId` from a broken link.

### Closed by TAS-243: `NotificationResponseDto.link` was a gateway API path and empty on most rows; the notification now states its issue

- **Closed 2026-09-28, all-or-nothing as the removal line below asked.**
  Backend TAS-184 (PR #164, merged and deployed 2026-09-28) dropped `link` and
  added nullable `issueId`, `issueKey` and `projectId`. `notificationTarget()`
  is replaced by `notificationRoute()`, which builds
  `/projects/{projectId}/issues/{issueId}` from those two ids and from nothing
  else: no link parsing, no uuid from the body, no issue read, and
  `getIssueById` — which existed only for this — is gone from `TaskaApi`. The
  mock seed stopped mirroring the old wire in the same commit, as the
  mock-seed bullet below requires.
- **A live sub-fact: every notification stored before the deploy lost its
  target, and on the owner's inbox that is every notification.** Migration
  `0006-add-issue-fields-to-notifications.sql` adds the three columns and drops
  `link` with no backfill. Measured 2026-09-28 as `admin` (TAS-243 evidence,
  request `7f44b4ba-0b0b-40da-8af6-2d9be214abce`): 100 of 100 rows carry all
  three as `null`, the newest from 2026-09-18, across nine types; no `link` key
  and no `userId` key on any row; `unreadCount: 0` at top level. Their bodies
  still name issues by raw uuid, which is exactly what the old fallback read.
  **Decided in TAS-243 not to keep that fallback for them**: it would have kept
  the whole compensation — the extra read, its two error states, the
  wrong-issue residual below — load-bearing, on a stand with no external users
  and, on the measured inbox, no unread notification. Those rows now mark read
  and say "Nothing to open". The owner was told and can reverse it. The first
  version of this bullet justified the decision by these being "rows that only
  age"; the next bullet is why that is not the whole of it.
- **A live kind is id-less too: `ISSUE_ATTACHMENT_ADDED` and
  `ISSUE_ATTACHMENT_DELETED` arrive with `issueId` and without `issueKey` or
  `projectId`.** Found by `api-contract-guard` on TAS-243 and verified
  independently, read at backend `5a8d805a3ac3`: issue-service's
  `PayloadSerializer.createAttachmentUploadedPayload` and
  `createAttachmentDeletedPayload` write `issueId` and never call
  `putIssueFields`, which every other issue payload calls. TAS-184's `2bd9cad`
  added `putIssueFields` after TAS-132's `58d2fd7` had added the attachment
  payloads, and missed them. notification-service stores what it is given, and
  its `displayKey` falls back to the raw uuid, so the body reads «К задаче
  <uuid> добавлено вложение …». `notificationRoute` needs both ids, so **every
  new attachment notification opens nothing** until the backend fixes the
  payload — these rows do not age out. The client is left as it is on
  purpose: the only client-side route to a project is an issue read per click,
  which is the compensation this story removed. Filed as
  [TAS-245](https://jira.ozero.dev/browse/TAS-245), the missed part of TAS-184
  (already `Done`), under epic TAS-210. Removal: that fix; nothing on this side
  changes.

  **The fix is backend PR #191 (TAS-245, head `9894a12`)**: both payload
  builders now take the issue and call `putIssueFields`, so an attachment
  notification created after #191 deployed carries `issueId`, `issueKey` and
  `projectId` and opens its issue like any other row. **#191 merged as
  `d46c192` and deployed 2026-10-19; read in code at `9894a12`, not probed**:
  `GET /notifications` answered 200 that day, but no attachment notification
  had been created since the deploy, so the new fields have not been seen on
  the wire. **No backfill**: rows written before the deploy keep `issueId`
  alone and stay inert ("Nothing to open"), like the pre-TAS-184 rows above.
  **TAS-263 already follows it**: the mock's attachment notification carries
  the key and the project, and `e2e/notifications.spec.ts` opens TAS-101 from
  it. Before #191 deployed, the stand sent the id alone on new attachment
  rows, so they stayed inert there and opened in the mock. Removal of this
  bullet: when an attachment notification created after the deploy is read
  with both ids; the older rows stay as they are.
- **Not yet seen on the wire: a non-null `issueId`/`projectId`.** No
  notification had been created on the measured inbox since the deploy. The
  shape is read from the contract, the gateway's `NotificationMapper` and
  notification-service's own mapper. Of the kinds that name an issue, every one
  except the two attachment kinds above carries all three; comment kinds get
  them from `CommentServiceImpl`'s own payload.
- **`ISSUE_DELETED` carries both ids of an issue that no longer exists**, so it
  is the one kind `notificationRoute` refuses by name. An older notification
  about an issue deleted later still routes, and lands on the panel's own
  not-found — the notification cannot know.
- **Project kinds carry no `projectId`.** `MEMBER_ADDED`, `MEMBER_UPDATED`,
  `MEMBER_REMOVED` and `PROJECT_CREATED` name the project only inside the body
  (`event.aggregateId()` concatenated into Russian prose), so they open
  nothing. Not a backend ask yet: nobody has asked for those rows to open a
  board.
- **The record below is kept as it stood.**

- **Endpoint:** `GET /api/v1/notifications`.
- **Probed 2026-08-24** on the deployed gateway with a `GLOBAL_ADMIN` token
  supplied by the owner, after they reported that clicking a notification
  landed on the not-found screen. Connected by
  [TAS-183](https://jira.ozero.dev/browse/TAS-183).
  - `LABEL_ADDED` / `LABEL_REMOVED` → `link: "/issues/{uuid}"`.
  - `ISSUE_ASSIGNED` → `link: ""`.
  - `ISSUE_TRANSITIONED` → `link: ""`.
- **Re-probed 2026-09-10 against a different inbox — `defaultUser`, a plain
  `USER` — and it is worse than the 2026-08-24 sample said.** Twenty
  notifications, five types, and **`link` is empty on every single one**:
  `USER_BLOCKED` ×8, `USER_UNBLOCKED` ×8, `ISSUE_ASSIGNED`, `MEMBER_ADDED`,
  `MEMBER_UPDATED` ×2. So "empty for the two types people read" understates it
  for this population; the earlier sample's `LABEL_ADDED` links are the exception
  rather than the rule. Two side facts from the same read: the page carries **no
  `totalCount`**, and `USER_BLOCKED` / `USER_UNBLOCKED` are **already live** on
  the deployed stand, days after backend PR #151 added them — their bodies read
  "Your account has been blocked. Reason: …" and carry no uuid, so the
  first-uuid-in-body fallback cannot misfire on them.
- **`/issues/{uuid}` is the gateway's own REST path, not a route of this
  application.** Ours is `/projects/{projectId}/issues/{issueId}`, because a
  project board is an issue's context. `navigate()` on the value as sent
  therefore matches nothing and renders the not-found screen — which is what
  the owner saw.
- **The contract is silent rather than violated.** `link` is a nullable string
  with no stated format, so the two sides simply read the field differently.
  That is why this is a gap to be agreed rather than a bug to be fixed on one
  side, and it is filed as [TAS-184](https://jira.ozero.dev/browse/TAS-184).
- **`link` is absent-capable, not merely nullable.** `NotificationResponseDto`'s
  `required` list omits `link`, `readAt` and `userId`. The compensation covers
  absent as well as null, so `link: string | null` must not be "tidied" to
  `link: string` later.
- **Compensation, in two halves.** `notificationTarget()`
  (`src/domain/notifications.ts`) takes an issue id from a `/issues/{uuid}`
  link, and failing that from the first UUID in the notification's `body` —
  every body carries exactly one, because the gateway names issues by raw id.
  The issue is then read to learn its `projectId` and the route is built from
  that. A notification with no resolvable id marks read and does not navigate,
  and stops presenting itself as something that opens.
- **The residual everyone will forget to test.** The failed-read case is the
  obvious one and it behaves: an unresolvable or non-issue UUID ends in an
  honest error rather than a wrong destination. The case that does *not*
  announce itself is a body carrying a UUID that is a **real but different**
  issue — that navigates somewhere plausible and wrong, silently. Nothing in
  the current wire data produces it; nothing prevents it either.
- **The mock seed is part of the compensation.** Until this story the mock
  seeded a real frontend route, which is the entire reason no test ever caught
  this — the mock was reproducing the product we meant rather than the one that
  ships. `MockTaskaApi`'s notification seed now mirrors the gateway, empty links
  and raw UUIDs included. It comes out *together with* `notifications.ts`: a
  revert of one without the other leaves a green suite proving shapes the
  gateway no longer sends.
- **Provenance, and its limits — as they stood on 2026-08-24, and answered
  2026-09-10.** The first sample was eight most recent notifications read as
  `GLOBAL_ADMIN`, an account that sees notifications an ordinary member never
  would, so it was not a sample of a normal inbox; the token expired within the
  session and `api-contract-guard` could not reproduce any of it. Both limits are
  now closed by the re-probe above: a second sample, twenty rows, on a plain
  `USER`'s own inbox, and it reproduced the finding rather than softening it.
  Kept rather than deleted because the heading above it changed on the strength
  of that second sample, and a reader should be able to see which claim rests on
  which population.
- **Removal:** TAS-184, and it has to be all-or-nothing. If the gateway starts
  sending a usable target for *some* types only, the link branch silently takes
  over while the body fallback keeps running for the rest, and the compensation
  looks removed while half of it is still load-bearing.

### The mock refuses an issue/project pair that the gateway answers

- **Endpoint:** `GET /api/v1/issues/{issueId}`.
- Found by `api-contract-guard` on 2026-08-24 while reviewing TAS-183;
  pre-existing and never recorded. `MockTaskaStore.findIssue` matches on
  `projectId && issueId`, so a mismatched pair throws `NOT_FOUND`; the REST
  route is issue-scoped and never sends the project, so the same pair answers
  `200`. The one input on which the two implementations disagree.
- ~~**This is why `getIssueById` exists as its own method** rather than being
  folded into `getIssue`: a caller that has only an issue id — a notification —
  must not go through the signature whose extra argument the two
  implementations treat differently.~~ **`getIssueById` was removed in
  TAS-243**: a notification now carries its own `projectId`, so no caller holds
  an issue id without its project. The disagreement itself is unchanged and
  lives on in `getIssue` — `TaskaApi.getIssue`'s comment states it — and it
  stays unreachable only while every caller passes a pair it read together.
- **The mock's predicate is not an access check.** It is an
  *issue-belongs-to-named-project* consistency check with no membership in it.
- **The gateway's read is an access check, read at develop `60d62ee`**
  (TAS-214; `api-contract-guard`, TAS-246 pass 1; not probed with a non-member
  token). `GET /issues/{issueId}` goes through `IssueAccessGuard`. A missing or
  soft-deleted issue answers `404 NOT_FOUND`, a reader who is not a member of
  its project `403 PERMISSION_DENIED`, and an issue whose project is missing
  `404` "Project not found". The contract still declares only `200` and
  `default`. So the mock's `getIssue` is looser than the gateway for a
  non-member. Its `getIssueByKey` is deliberately stricter and refuses one, as
  the gateway does (`MockTaskaStore.getIssueByKey`).
- **Until TAS-214 this was inferred, not measured.** The siblings
  `GET /projects/{id}` and `…/issues` answered `403` to a non-member (observed
  2026-08-18, above), nobody had probed this route with a non-member token, and
  TAS-183 was the first feature that could reach a cross-project issue read
  from a click. So the mock applied the membership predicate the gateway was
  *assumed* to apply, on its `getIssueById`. That method went in TAS-243. A
  notification click now opens the board route directly. The gateway
  membership-checks that route's project read (`403`, measured 2026-08-18) and
  the mock's `getProject` does not, so a mock notification naming another
  project's issue would open that board. The seed names only issues in the
  signed-in user's own projects.
- **Removal:** none filed. It is a mock-fidelity note, not a backend ask.

---

### Closed by TAS-200: Retry accepted a stuck event five minutes after the summary called it stuck; the summary now says which rows Retry takes

**Closed on 2026-10-19, under this entry's own removal line: #195 merged,
deployed and read on the stand.** Backend PR #195
([TAS-200](https://jira.ozero.dev/browse/TAS-200)) merged at its head
`45c22ee` as `447a7ed` and deployed the same day. The snapshot is refreshed to
develop `7d4f7395565c` and the extract `pr-195-TAS-200.yml` is deleted:
`ProblematicOutboxEventDto.retryable` is a required boolean
(`docs/contract/openapi.yml:4348`), and the retry route's description states
the rule (`:2506-2509`). A token read of
`GET /readonly/outbox/problematic-summary` answered 200 with `counts`,
`events` and `notAllShown`, and every event carried `retryable`, `true` on the
`FAILED` rows (request `c28ef6d3-83df-48fb-a4af-821cdc731ea9`). The
ship-order risk below is gone, because `rest` reads a field the stand now
sends. The two thresholds are unchanged, so a row can still be listed as stuck
and come back `retryable: false`; that is now the server's own statement, not
a gap the client infers across. A row inside that gap was not read on the
stand, so its `false` is read in code, not probed. Nothing in `src` comes out:
TAS-263 had already deleted the client's re-derivation,
`canRetryOutboxEvent` (`src/admin/events.ts`) reads the server's flag,
and the mock still seeds a `PROCESSING` row inside the gap so the missing
button stays reachable.

The entry as it stood:

- **Status, 2026-10-17: the fix is in an open PR, and TAS-263 already
  follows it.** Backend PR #195
  ([TAS-200](https://jira.ozero.dev/browse/TAS-200), head `45c22ee`, open,
  review required; extract `docs/contract/pending/pr-195-TAS-200.yml`) does
  both halves of the removal below. `ProblematicOutboxEventDto` gains a
  required boolean `retryable`, computed by admin-service with the retry
  command's own rule, and the retry route's description states that rule:
  `FAILED`, or `PROCESSING` with a non-null `processingStartedAt` strictly
  earlier than now minus `ADMIN_OUTBOX_RETRY_STUCK_THRESHOLD` (10 minutes by
  default); never `NEW` or `PUBLISHED`. `retryable` is a snapshot, and the
  command re-checks and may still refuse `FAILED_PRECONDITION` (400). Read in
  the extract at `45c22ee`, not probed. TAS-263 (`aac71ed`) changed the UI to
  match (see "The UI instead" below). **Ship-order risk:** `rest` reads
  `retryable: event.retryable === true`, so against a gateway without #195 the
  field is absent and every row reads not retryable — if TAS-263 deploys
  before #195, the Problems view shows no Retry button at all until #195
  does. Removal of this entry: when #195 merges and is deployed, and a summary
  read shows `retryable` on its rows.
- **Endpoint:** `POST /api/v1/admin/outbox/{service}/{eventId}/retry` (backend
  PR #143, TAS-106, merged 2026-09-03), against
  `GET /api/v1/readonly/outbox/problematic-summary` beside it.
- **Observed:** read on `develop` 2026-09-08 from `OutboxRetryServiceImpl` and
  `OutboxRetryRepositoryImpl`. The eligibility *rule* is a source reading and
  not a wire measurement — say so before quoting it. The route's **deployment**
  is measured: `POST /api/v1/admin/outbox/issue/not-a-uuid/retry` answers `400
  INVALID_ARGUMENT` where a control path on the same prefix answers the
  static-resource `404` (`release-reviewer`, unauthenticated, 2026-09-08). And
  the path enum is **not** enforced on the wire — `…/outbox/notification/<uuid>/retry`
  answers `401` rather than `400`, so binding accepts any string and only
  `getDatabaseClient` refuses it. The client's closed list is therefore a strict
  narrowing over what the wire would carry, which is the safe direction. The retry `UPDATE` carries
  `WHERE id = … AND (status = 'FAILED' OR (status = 'PROCESSING' AND processing_started_at < :stuckBefore))`,
  where `stuckBefore` comes from `admin.outbox-retry.stuck-threshold`, default
  **10m**. The summary flags a `PROCESSING` row as stuck after
  `admin.outbox.processing-timeouts`, default **5m**, configured per producing
  service. Both are server configuration the client never sees.
- **So the gateway will list a row as stuck and refuse to retry it**, for about
  five minutes, and nothing on the wire lets a client predict which rows are in
  that window. The refusal is `FAILED_PRECONDITION` → HTTP **400** with
  `"FAILED_PRECONDITION"` in `code`, the same shape as the last-active-admin
  refusal on the user writes.
- **Not the only eligibility rule, and the other one is the bigger trap.**
  `NEW` and `PUBLISHED` are refused outright — and "Overdue NEW" is one of the
  three categories the Problems view exists to show. A retry button drawn from
  "this row is problematic" would therefore fail on a whole category of the
  list. The brief for TAS-194 assumed exactly that and `frontend-builder`
  refused it, reading the service instead.
- **The UI instead, since TAS-263:** offers Retry only on a row whose
  `retryable` is `true` and whose `serviceKey` is inside the path enum
  (`canRetryOutboxEvent`, `src/admin/events.ts`). The status is not
  consulted. The note on a `PROCESSING` row is gone, because the list no
  longer offers a row the server would refuse when it was read. A refusal now
  means the event changed since the read; the dialog says so, prints the
  server's sentence verbatim and stays open. **Still no client-side clock.**
  The mock computes `retryable` with the server's rule and still seeds one
  `PROCESSING` row inside the gap — listed as stuck, `retryable: false` — so
  the missing button is reachable by clicking.

  The bullet as it stood before TAS-263: offers Retry on `FAILED` and
  `PROCESSING` only, never on `NEW` or on a status it does not recognise, and
  never on a `serviceKey` outside the path enum. On a `PROCESSING` row it says
  before the press that the server's own threshold is longer than the list's,
  and after a refusal it prints the server's sentence verbatim and keeps the
  dialog open. **No client-side clock**: hard-coding ten minutes would be a
  guess about one deployment's configuration, and the mock seeds a row inside
  the gap so the refusal is reachable by clicking rather than only by
  argument.
- **`attempts` is not reset**, which is the most assumable-and-wrong thing about
  this endpoint: the column is absent from the `UPDATE`, so the response
  reports the count the row already had. The dialog says so in the sentence
  before the button.
- **A 5xx can follow a retry that succeeded.** `auditService.logAudit` runs
  after the `UPDATE` commits, so the write and the report of it are not one
  transaction. The `server` and `unreachable` arms say the event may have been
  retried; the `conflict` arm says the opposite, and is exact — eligibility is
  checked before the update and again in the update's own `WHERE`.
- **Removal:** [TAS-200](https://jira.ozero.dev/browse/TAS-200) — a backend
  story. Align the two thresholds, or better, expose eligibility on the summary
  row **and state the rule in the contract**, so the client stops inferring it.
  The second half is the durable ask and the reason the first is not enough: the
  eligibility rule lives only in Java, and the threshold is an environment
  variable, so **the backend can change which events are retryable without
  changing the contract** and this client would silently start drawing wrong
  buttons. A flag moves the rule from Java to a field; describing it makes a
  change to it a contract change, which is the only kind of change this
  repository can notice.

  The client's re-derivation of that rule *is* a compensation, which is why this
  entry has a removal at all. An earlier revision of this line said "none filed"
  while the story was already open — the drift this file exists to prevent,
  committed inside the entry that documents it.

  **Backend PR #195 does both halves** — the flag and the stated rule (status
  bullet at the top) — and leaves the two thresholds as they are, so a row can
  still be listed as stuck and come back `retryable: false`. TAS-263 deleted
  the client's re-derivation. The entry closes when #195 is merged, deployed
  and read on the stand, not on the merge alone.

### Closed by TAS-194: the problems summary was TAS-105-only, then the endpoint answered, then the compensation came out

**Closed on the second of the two conditions, twelve days after the first.** The
endpoint deployed on 2026-08-27 and nothing happened here, because the
compensation rendered as a quiet note and matched its signature by exact
equality, so against a live `200` it could not fire — and a compensation that
never fires is one nobody comes to retire. It was found on 2026-09-08 while a
different story was refreshing the snapshot, and removed by TAS-194, which had
to open this view anyway for the retry write. `OUTBOX_SUMMARY_UNSERVED_MESSAGE`,
`isSummaryNotDeployed`, the note branch and the `TAS-105` link are gone from the
tree.

The entry is kept for the sequence rather than the fact. **Deploy and removal
are two events, and only the first announces itself.**

**Measured 2026-09-08** with a GLOBAL_ADMIN token:
`GET /api/v1/readonly/outbox/problematic-summary` answers **200** with
`{counts, events, notAllShown}` — two real `FAILED` events on `project`,
`attempts: 5`, `lastErrorMessage: "Failed to construct kafka producer"`. Backend
[PR #141](https://github.com/VladislavYurin/taska-backend/pull/141) (TAS-105)
merged **2026-08-27**, and the refreshed snapshot carries the path.
`isSummaryNotDeployed` (`src/screens/admin/events.ts`) matches its signature by
exact equality, so against a 200 it is inert rather than wrong — which is why
this was invisible until someone re-read the file.

Everything below was written before that and describes the gateway as it was.
It is kept because the compensation it explains is still in the tree.

- **Endpoint:** `GET /api/v1/readonly/outbox/problematic-summary` — the
  stuck/failed outbox summary the Events section's Problems view is built on
  (TAS-167).
- **Observed (superseded, see above):** the vendored snapshot (develop @
  `4241be2`) had no such path, and the deployed gateway did not serve it: the
  backend change was
  [backend PR #141](https://github.com/VladislavYurin/taska-backend/pull/141)
  (TAS-105), then In Review. **Measured 2026-08-25** with a GLOBAL_ADMIN
  token: the live gateway routes the path into the generic table read — the
  `outbox` segment is taken for a service key — and answers
  `400 INVALID_ARGUMENT` with `"Unknown service: outbox"`. That exact
  signature, not a 404, is what "not deployed yet" looks like on the wire.
  The shape the client is built to is the branch's `openapi.yml` — the path
  above, `ProblematicOutboxEventsSummary` response of `events` + `counts` +
  `notAllShown`, optional `serviceKey` query — plus three semantics read from
  the branch's service code, because the contract does not state them:
  `reason` is a human-readable English sentence, **not an enum** (the
  category is derivable from `status`, which for a problematic row is exactly
  `FAILED` / `PROCESSING` / `NEW`); `counts` always cover every outbox
  service even when `serviceKey` narrows `events`; an unknown `serviceKey` is
  INVALID_ARGUMENT.
- **The UI instead:** `MockTaskaApi` implements the summary fully, derived
  from the same mock `outbox_events` rows the Outbox journal reads, so the
  two views of the section agree with each other. `HybridTaskaApi` passed the
  call to REST like every other admin read — deliberately no mock fallback:
  hybrid held no mock store, and a synthesized summary beside a journal of
  real rows would have put two contradicting answers on one screen (the class
  was deleted in TAS-209; `rest` is what answers now). Until the
  backend deploys, the Problems view renders exactly the measured signature
  above — INVALID_ARGUMENT with "Unknown service: outbox" — as "the gateway
  does not serve this yet (TAS-105)": a note, not an error alert. Any other
  error, a genuine NOT_FOUND included, keeps the ordinary error taxonomy
  (`events.test.ts` asserts it is not swallowed). This paragraph ended, when it
  was written, with ~~"the signature disappears on deploy, so the note heals
  itself"~~. **It did not.** The signature disappeared on 2026-08-27 and the note
  is still in the tree, inert; the sentence is kept here struck rather than
  deleted because it is the mechanism this entry now exists to warn about — a
  compensation that promises to retire itself is a compensation nobody schedules
  the removal of.
- **Switch-off:** nothing to switch — the compensation is the honest note
  plus the mock, and `RestTaskaApi` already speaks the final shape.
- **Removal:** [TAS-194](https://jira.ozero.dev/browse/TAS-194), which opens the
  Events section for the retry write and takes the note out with it —
  `OUTBOX_SUMMARY_UNSERVED_MESSAGE`, `isSummaryNotDeployed`, **the branch and
  the rendered `<p>` in `src/screens/admin/AdminEventsProblems.tsx`** — the view
  that actually draws the note, and the one an earlier version of this list
  forgot — plus the comments in `src/screens/admin/sections.ts`,
  `src/api/HybridTaskaApi.ts` (deleted in TAS-209, comment and all) and the
  mock, and the `TAS-105` link pinned by
  `src/screens/admin/AdminScreen.test.tsx`. The present-tense comments left
  standing in `AdminEventsProblems.tsx`, `src/api/mock/MockTaskaApi.ts`,
  `src/api/rest/RestTaskaApi.test.ts` and `AdminScreen.test.tsx` ride with them
  deliberately, so that story removes one coherent thing rather than the
  leftovers of two. The user-facing string is correct as written either way: it
  renders only when an old gateway is on the other end, so it is true whenever
  it is visible. The
  `jsonb` serialisation entry above comes out in the same pass, as it always
  said it would; its own text still calls PR #141 In Review and is corrected
  here only on that point.

  The old wording said "TAS-105 merging and deploying closes it". It merged on
  2026-08-27 and nothing closed, because nothing was looking: the compensation is
  a note rather than an error, and a note that never fires is a note nobody
  reports. That is the argument for re-reading this file on every snapshot
  refresh rather than only when a story touches an entry.

### Closed by TAS-196: the three admin user writes — block, unblock, reset-lockout — are deployed

**Two things under this closed heading are still live, and the file's own rule
would hide them.** "Anything not starting with Closed is open" is a rule about
entries, and this entry closes only its *transport* claim — that the routes were
not served. Everything it records about how they refuse is unaffected by the
deployment and is compensated for today:

- the status/code table below, and with it `isConflict`'s code arms in
  `src/api/errors.ts`. The contract declares `409` for block and unblock while
  the gateway answers **400 `FAILED_PRECONDITION`** for the last-active-admin
  refusal, so reading the status alone drops the refusal this feature is most
  careful about into "the gateway would not accept this request";
- the `reset-lockout` refusal that arrives as `400` where the backend's own test
  asserts `409`, which has its own open entry further down.

The entry itself, in the past tense:

- **Endpoints:** `POST /api/v1/admin/users/{userId}/block`,
  `POST /api/v1/admin/users/{userId}/unblock` and
  `POST /api/v1/admin/users/{userId}/reset-lockout` — the writes the Users
  section of the admin console is built on (TAS-186 for the first two, TAS-188
  for the third). The heading and this list name all three so the entry is
  greppable by any of them; an earlier revision named two, which is how a
  reader looking for `reset-lockout` found only the entry about *its refusal*
  and concluded the route was deployed.
- **Observed, and then closed.** The vendored snapshot had no such paths and
  the deployed gateway did not serve them. The backend change was
  [PR #134](https://github.com/VladislavYurin/taska-backend/pull/134)
  (TAS-107, two routes) when this entry was written; it is now
  [PR #146](https://github.com/VladislavYurin/taska-backend/pull/146)
  (TAS-107 + TAS-108, **three** routes, head `01a5af4`), which supersedes it.
  Both were open when this was written, which is why the older one is named
  rather than deleted — a reader who finds #134 first should learn here that it
  is not the one this client was built against. **Measured
  2026-08-25** with a GLOBAL_ADMIN token:
  `POST /api/v1/admin/users/not-a-uuid/block` answered **404** with
  `{"code":"NOT_FOUND","message":"No static resource
  api/v1/admin/users/not-a-uuid/block for request '…'"}`. That message prefix
  is Spring's static-resource fallback — what an unmapped path falls through to
  — and it is what distinguished "this route is not deployed" from a deployed
  route's own `404 "User not found"`.

  **PR #146 merged 2026-09-07 and deployed, and the same probe now answers
  differently. Measured 2026-09-08**, GLOBAL_ADMIN token, invalid uuid so that
  nothing could be mutated: `POST /api/v1/admin/users/not-a-uuid/block` and
  `POST …/not-a-uuid/reset-lockout` both answer **400**
  `{"code":"INVALID_ARGUMENT","message":"Invalid request parameters"}`. A route
  that validates its path parameter is a route that is mapped, so all three are
  deployed — the count this entry insisted on. The snapshot was refreshed to
  develop `96408229c1e4` in the same pass, and it carries the three paths.

  The shape the client is built to is the branch's `openapi.yml` — **re-read at
  backend PR #146's head `01a5af4` for TAS-188, where two things had moved since
  the draft this paragraph was first written against.** Body
  `{ reason: string }` with `minLength 1, maxLength 550`; `200` with
  `UserStatusResponseDto { userId: uuid, previousStatus, currentStatus,
  changedAt: date-time }` — `changedAt`, not `updatedAt` — where both statuses
  are the domain's `UserStatus`, which now has a fourth value
  (`INVITED | ACTIVE | BLOCKED | LOCKED`); `400` invalid uuid or missing
  reason, `401`, `403` not GLOBAL_ADMIN, `404` user not found, `409` business
  conflict. Plus five semantics read out of
  `auth-service/.../AdminUserManagementServiceImpl.java` on that branch,
  because the contract does not state them: block is legal from `ACTIVE` and
  `INVITED` only (`"Cannot block user with current status: <STATUS>"`);
  unblock only from `BLOCKED` and always to `ACTIVE`
  (`"Cannot unblock user with current status: <STATUS>"`); blocking a
  `GLOBAL_ADMIN` who is `ACTIVE` and the only such account is refused with
  `"Cannot block the last active global admin"`; an unknown user is
  `"User not found"`; a blank reason is rejected. **An `INVITED` account that
  is blocked and then unblocked becomes `ACTIVE`** — the invite state is not
  restored, which is the backend's semantics and not a bug to work around.
- **These refusals do not share a status, and the contract's "409" covers only
  one of them.** Read out of `RestErrorMapper.mapGrpcCodeToHttpStatus`,
  `GatewayErrorHandler` and `DomainStatus`, re-verified at `01a5af4` on the
  TAS-188 pass and unchanged there (found by `release-reviewer` on the TAS-186
  pass, when there were two of them; reset-lockout adds a third, in the entry
  further down that gives it its own table):

  | Refusal | `DomainStatus` | HTTP | body `code` |
  | --- | --- | --- | --- |
  | `Cannot block/unblock user with current status: X` | `ABORTED` | **409** | `"ABORTED"` |
  | `Cannot block the last active global admin` | `FAILED_PRECONDITION` | **400** | `"FAILED_PRECONDITION"` |

  `GatewayErrorHandler` writes the gRPC code's own name into the body, so those
  strings arrive verbatim — the gateway's code is **not** unknown, and an
  earlier revision of this entry saying so was wrong. The consequence is
  load-bearing: the last-active-admin refusal, the one this feature is most
  careful about, is a **400**, and only its `code` tells it apart from a
  genuinely bad request. `isConflict` (`src/api/errors.ts`) therefore reads
  `status === 409 || code === "FAILED_PRECONDITION" || code === "ABORTED"`, and
  the code arms are not a mock accommodation — trimming them to the status
  would drop that refusal into "the gateway would not accept this request".
  `MockTaskaApi` emits the same two codes for the same two refusals, so one
  predicate serves both implementations; `users.test.ts` pins the 400 case.
- **`X-Request-Id` is confirmed on these responses, and so is the CORS half
  that makes it readable.** Measured without a token against the deployed
  gateway: a 404 from `/api/v1/admin/users/…/block` carries `x-request-id` and
  `access-control-expose-headers: X-Request-Id`, and the `OPTIONS` preflight
  answers 200 with the same expose header. Both halves matter. Without the
  expose header `response.headers.get("X-Request-Id")` returns `null` in a
  browser however faithfully the server set it, and the dialog's request-id
  line — the one thing in a failure that identifies it in the gateway log —
  would silently never render.
- **The UI instead:** `MockTaskaApi` implements all three writes fully, with
  every refusal above reproduced word for word, and seeds one `INVITED`, one
  `BLOCKED` and one `LOCKED` account so all four states and all three actions
  are reachable by clicking. `HybridTaskaApi` delegated straight to REST with
  **no** compensation of any kind (it was deleted in TAS-209, and `rest` does
  the same) — these are writes, and a synthesised success would have reported
  a change to a table this client cannot alter, which is worse than the failure
  it would hide. While the routes were undeployed the
  confirmation dialog stayed open and said so, naming the story the operation
  belonged to — TAS-108 for reset-lockout, TAS-107 for the other two — read from
  the 404 **and** the `No static resource` substring together. **TAS-196 removed
  that sentence, and the `undeployed` arm of `userWriteFailure` with it**, so a
  404 from these three writes now means what it says: there is no such user. The
  predicate survives in `src/api/errors.ts` and `UNDEPLOYED_ROUTE_MESSAGE` in
  `src/api/TaskaApi.ts` beside it, because the attachment routes still need them
  — backend PR #147 is open (it merged 2026-09-14 and deployed; TAS-224 removed
  the attachment caller, and `UserProfileMenu` and `EditProjectModal` are the
  callers left) — which is why TAS-190 moved the predicate out of
  `src/screens/admin/users.ts` in the first place. Every other failure keeps the
  section's ordinary taxonomy.
- **The response timestamp is `changedAt`, and this entry has now been wrong
  about it twice.** The first revision said the backend leaves the field unset,
  so it arrives as the 1970 epoch — taken from PR #134's *Известные проблемы*,
  which was stale. The second said the field is `updatedAt` and is filled from
  backend commit `62c4c675`. At backend PR #146's head `01a5af4` the field is
  **`changedAt`**: `UserStatusResponseDto.required` lists it, and the gateway's
  `AdminUserManagementMapper.toRestUserStatusResponse` calls
  `restDto.setChangedAt(...)`. The client shipped in TAS-186 read `updatedAt`
  and would have produced `undefined` in a field typed `string` on the day this
  deployed — no error, no failing test, because the REST fixture pinned the old
  name and so agreed with the bug. Renamed through the domain type, both
  implementations and every fixture by TAS-188.

  Recorded rather than quietly corrected, twice over, because a divergence file
  whose "Observed" lines have gone stale is the same failure as a component that
  absorbed one — and because the lesson is now measurable: **both wrong
  revisions were read out of a PR body or a superseded branch head.** The right
  one was read out of the mapper at the head the frontend is actually built
  against.

  The behaviour does not change — the field is still drawn nowhere — but the
  *argument* does, because it was also wrong. It said the response times "this
  write" while the `auth.users` row has an `updated_at` of its own: two clocks,
  and the row's is the one worth reading. There are not two clocks.
  `auth-service`'s `AdminUserManagementServiceImpl` builds every one of the
  three responses as `.changedAt(savedUser.getUpdatedAt())` on an entity whose
  column carries `@LastModifiedDate`, so the response timestamp **is** the
  row's `updated_at`, handed back early. The reason to leave it undrawn is
  simpler and survives: the section has one source of values — the refetched
  list — and a timestamp from the write response would be a second one, true
  for the two seconds before the refetch lands. Note what this argument
  deliberately does **not** rest on: whether either column is on screen. The
  Users section draws five
  named columns and `updated_at` is not among them; the Data section's view of
  the same table does draw it. The reasoning has to hold for both, and an
  earlier revision of this paragraph that appealed to "the column the table
  shows" was false of the section it was written about — the same overstatement,
  one layer down, as the epoch claim it replaced.
- **Switch-off:** done by TAS-196. The compensation was the honest sentence
  plus the mock; the sentence is gone, the mock stays, and `RestTaskaApi` spoke
  the final shape before the deployment rather than after it.
- **The uppercase status comparison is safe, and the contract is a trap about
  it.** `actionFor` and `StatusPill` (`src/admin/users.ts`) compare the
  raw table value against `ACTIVE` / `INVITED` / `BLOCKED` exactly, with no case
  folding. The vendored contract's own filter example writes the value
  lowercase — `?status.equals=active`, `docs/contract/openapi.yml:1733` — which
  reads as licence to expect either case. It is not: `develop`'s
  `auth-service/.../0000-init.sql` declares
  `status varchar(32) NOT NULL DEFAULT 'INVITED'` with
  `CHECK (status IN ('INVITED','ACTIVE','BLOCKED'))`, and `global_role_chk`
  constrains the role column the same way. The column cannot hold a lowercase
  value, so the exact comparison is right and the example is simply wrong about
  its own data. Recorded because the next reader will meet the example before
  the DDL, and "make it case-insensitive" would be the wrong repair for two
  reasons, the second stronger than the first. A lowercase `active` is a
  spelling this build cannot tell apart from a state it has never seen, and
  §5.8 already says what to do with one of those: print it verbatim and offer
  no action. And `toUpperCase()` in `actionFor` would be a compensation for
  gateway behaviour **nobody has observed** — added in this file, of all
  files, whose entire job is to stop compensations from being invented for
  problems that were never measured.
- **What is still owed here.** The probe that closed this entry proves the
  routes are *mapped* — a 400 on an invalid uuid is a route validating its own
  path parameter. It does not confirm the refusal table above, because every row
  of that table needs a real account in a real state and a write that actually
  lands. `Cannot block the last active global admin` answering **400** with
  `code: "FAILED_PRECONDITION"`, and the status refusals answering **409** with
  `code: "ABORTED"`, are still read out of the backend's source rather than off
  the wire. `isConflict` depends on both arms, so the measurement is worth
  taking the next time this section is opened — on the stand, against an account
  seeded for it, never against a live admin.

  The old removal instruction said the `UNDEPLOYED_ROUTE_MESSAGE` constant and
  `isUndeployedRoute` came out in the same pass. **They did not, and the
  instruction was already stale when it was followed.** TAS-190 gave both a
  second caller — the attachment routes, whose backend PR #147 was still open
  then —
  so deleting them would have taken a live compensation with it. This is the
  ordinary failure mode of a removal note: it names the code to delete at the
  moment the divergence is found, and code acquires callers afterwards. Read the
  callers, not the note.

  Kept for its history: the count in the old note was load-bearing. That PR
  carried two Jira stories, TAS-107 and TAS-108, and a reader following a
  two-route version of the instruction would have removed the compensation on
  TAS-107's deployment while `reset-lockout` still needed it — the modal then
  answering a merely-undeployed route with the `refused` sentence, which tells
  the reader an account is gone. It merged and deployed as three, so the trap
  never sprang.

### Closed by TAS-196: `UserStatus` grew a fourth value, and it arrived with the writes

`UserStatusDto` at backend PR #146's head `01a5af4` had four values —
`INVITED`, `ACTIVE`, `BLOCKED`, `LOCKED` — against the three the domain modelled.
`LOCKED` is a credential lockout: `AuthServiceImpl.handleFailedAttempt` sets it
after `maxFailedAttempts` failed sign-ins and `resetFailedAttempts` restores
`ACTIVE` on the next successful one. Nobody decides it, and it clears itself.

**It did not exist on `develop` when this was written.** Measured at
`ref=develop` on 2026-09-05: `auth-service`'s `UserStatus` entity declared
exactly `ACTIVE`, `BLOCKED`, `INVITED`; `common.proto`'s `enum UserStatus` had
no `USER_STATUS_LOCKED`; and `develop`'s `handleFailedAttempt(Credential)` took
no `User` and wrote no status. The two-argument version that sets `LOCKED` came
with PR #146, so the whole lifecycle shipped with the same change as the three
writes — which is exactly what happened on 2026-09-07. The refreshed snapshot
(develop `96408229c1e4`) declares `UserStatusDto` with all four values, and the
deployed gateway's own generated spec agrees: `UserStatusResponseDto` there
carries `previousStatus` and `currentStatus` over
`INVITED | ACTIVE | BLOCKED | LOCKED` (read 2026-09-08).

This is recorded because the first version of the TAS-188 brief asserted the
opposite — that `LOCKED` was already arriving in `auth.users` rows the Users
section prints — and the code was written with comments arguing from it. The
claim came from reading the PR head and assuming it described today. An
adversarial pass over the spec caught it by reading `develop`. The rule this
buys: **a fact about what is deployed is read at `develop`, never at a PR head**,
and the two are different sources even when they are the same file.

Compensating UI behaviour: none was needed before the merge — no row could
carry the value — and none is needed after it. The union, the label, the pill
and the third action all name `LOCKED`, shipped ahead of the deployment by
TAS-188 and unchanged by this closure; TAS-196 changed no code here. The
`develop`-versus-head distinction for this value is retired.

**What is still owed here.** A `LOCKED` row has still never been seen on the
wire. The value is reachable only by failing sign-in `maxFailedAttempts` times
against a real account, so nothing in this repository has rendered a real one —
the four-state coverage is the mock's seed. The entry below, about
`GET /users/me` answering `UNSPECIFIED` for a locked account, is the live half
of the same subject and PR #146 did **not** close it. TAS-197 did, on
2026-10-07; that entry is closed in place too.

### Closed by backend PR #149: the admin writes answered with the protobuf constant, and nothing here was reading for it

- **Endpoints:** `POST /api/v1/admin/users/{userId}/block`, `…/unblock`,
  `…/reset-lockout` — the `previousStatus` and `currentStatus` of
  `UserStatusResponseDto` and `UserCredentialStateResponseDto`.
- **What was wrong.** From PR #146 deploying the three writes (2026-09-07) until
  PR #149 merged (2026-09-09), `AdminUserManagementMapper` filled both fields
  with `grpcResponse.getPreviousStatus().name()` — the protobuf constant,
  `USER_STATUS_ACTIVE` and its three siblings — while `openapi.yml` declared the
  bare `UserStatusDto`. PR #149 maps the four values explicitly and raises
  `INVALID_ARGUMENT` on anything else, so an unknown proto value can no longer
  reach the audit trail either.
- **Compensating UI behaviour: none, then and now.** This is recorded for the
  opposite reason to most entries here — the frontend read the field exactly as
  the contract declares it and would have been wrong about the deployed gateway
  for two days without knowing. `UserStatus` is the bare four-value union,
  `RestTaskaApi.toUserStatusChange` copies both fields with no narrowing, no
  fixture anywhere uses a prefixed value, and the string `USER_STATUS_` occurs in
  this repository only in two prose comments describing the proto enum.
- **What the prefixed form would have done, had it been seen.** Not a crash: the
  write response's `currentStatus` is read in exactly two places, the row's
  status override after a `200` and the live-region announcement. `isKnownUserStatus`
  rejects `USER_STATUS_BLOCKED`, so the pill would have printed the raw string in
  the unstyled `.admin-pill` and the announcement would have read "… is now
  user_status_blocked". Silent and cosmetic — which is why nobody found it by
  using the product.
- **Both halves are code readings, not probes.** Neither form was ever observed
  on the wire from here: the deployed writes have only ever been probed with an
  invalid uuid, deliberately, so that nothing mutated. The window this entry
  describes is closed, so the measurement that would have settled it is no longer
  available. Closed by backend PR #149; no frontend change.

### Closed by TAS-197: `GET /users/me` answered `UNSPECIFIED` for a locked account, not `LOCKED`

**Closed 2026-10-07, by the backend.** [TAS-197](https://jira.ozero.dev/browse/TAS-197)
(`04546f1`, merged through `c7ff2a3`) added `LOCKED` to `GatewayUserStatus`,
and `AuthMapper.toGatewayUserStatus` maps `USER_STATUS_LOCKED` to it. Its own
stage deploy failed in Dokploy on 2026-10-07 at 08:28 UTC. It reached the stand
with the `60d62ee` deploy the same afternoon, and `/v3/api-docs` listed `LOCKED`
on 2026-10-07. Nobody has read `/users/me` with a locked account's token, so
the value has not been seen on the wire. A locked account using a token minted
before the lock now reads `LOCKED`. That token still works:
[TAS-198](https://jira.ozero.dev/browse/TAS-198) closed that with PR #174
(`3a0a1cb`, deployed 2026-10-13): a blocked or invited account's token calls
now get **401** `UNAUTHENTICATED` "User not found or inactive", not 403. Read
in the code, not probed. That PR also moved the login lock refusal to 401; see
the lock-deadline entry below.
[TAS-246](https://jira.ozero.dev/browse/TAS-246) changed only comments here. The
profile menu's pill still has no `LOCKED` arm (`BACKLOG.md`).

The entry as it stood:

A second-order effect of the entry above, and one the frontend cannot fix. The
gateway's own `GatewayUserStatus` enum — the one behind `GET /users/me` — has
only `UNSPECIFIED/INVITED/ACTIVE/BLOCKED`, and **the merge did not change that.**
Re-read 2026-09-08 off the deployed gateway's generated spec: `GatewayUserContext.status`
still enumerates `UNSPECIFIED, INVITED, ACTIVE, BLOCKED` with no `LOCKED`, while the same
service's `UserStatusDto` on the admin writes has four values. So the gateway
now disagrees with itself about the status vocabulary, and
`AuthMapper.toGatewayUserStatus` sends a locked account through
`default -> UNSPECIFIED`. That account can still reach the profile menu:
`AuthServiceImpl.validateUserStatus` rejects `BLOCKED` and `INVITED` and lets
`LOCKED` through, so a token minted before the lock keeps working.

Compensating UI behaviour: `UserProfileMenu` guards its label lookup so an
unmodelled status prints as itself rather than as an empty badge. Note that
widening the union does **not** cover this case — the value that arrives is
`UNSPECIFIED`, which is not a `UserStatus` at all. Removed by: the gateway
teaching `GatewayUserStatus` about `LOCKED`, filed 2026-09-08 as
[TAS-197](https://jira.ozero.dev/browse/TAS-197).

**What is still owed here.** The verbatim fallback in `UserProfileMenu` stays,
for different reasons than before. `UNSPECIFIED` is still a member of
`GatewayUserStatus`, and the contract types `status` as a bare `string`
([TAS-173](https://jira.ozero.dev/browse/TAS-173)). And the mapping changed
shape. The old `default -> UNSPECIFIED` is gone: `toGatewayUserStatus` (and
`toGlobalRole` beside it) now throws `DomainException` on a value it does not
know. `DomainException` is a plain `RuntimeException`, and `GatewayErrorHandler`
has branches only for `StatusRuntimeException` and `ResponseStatusException`,
so it lands in the catch-all: **500** `INTERNAL` "Internal server error" on
every authenticated request, for as long as auth-service sends that value. Read
at `60d62ee`, not probed. The server half of TAS-173 is a candidate ask
(`BACKLOG.md`, "Left by TAS-246"): map an unknown value to `UNSPECIFIED` and
log a warning.

### `reset-lockout` refuses with 400, and the backend's own test says 409

`POST /admin/users/{userId}/reset-lockout` is legal only from `LOCKED`. Anything
else raises `DomainStatus.FAILED_PRECONDITION("User is not in LOCKED status")`
in `auth-service`'s `AdminUserManagementServiceImpl`, and
`RestErrorMapper.mapGrpcCodeToHttpStatus` maps `FAILED_PRECONDITION` to **400**
with `"FAILED_PRECONDITION"` in the body's `code` — re-verified unchanged at
`01a5af4`, along with `ABORTED -> 409`.

`AdminUserManagementControllerTest` in the same PR has a case named «должен
вернуть 409 если пользователь не в статусе LOCKED» which stubs the gRPC client
with a `ResponseStatusException(CONFLICT)` and then asserts 409. It measures its
own stub. The client is built to 400, and `isConflict` reads the `code` rather
than the status, so it classifies the refusal correctly either way — which is
the same property that already carries the last-active-admin refusal.

Compensating UI behaviour: none; the modal says "conflict" from the code.
Removed by: the backend fixing either the mapping or the test. Raised on the PR
and on TAS-108.

### The lock deadline on `POST /auth/login` exists only inside an English sentence — `details` read first since TAS-265, the sentence kept until probed

- **Endpoint:** `POST /api/v1/auth/login`, the refusal for an account locked by
  its own failed sign-ins.
- **Observed** at backend head `63f7ea5`, 2026-09-22, by `api-contract-guard`:

  ```
  HTTP/1.1 403 Forbidden
  x-request-id: <uuid>
  {"code":"PERMISSION_DENIED","message":"Account is locked until 2026-09-22T11:55:50.398486Z. Try again later."}
  ```

  The sentence is built by string concatenation in `AuthServiceImpl.java:235-238`.
  The deadline is in it and in nothing else.
- **Not what the stand sent from 2026-10-13, and #187 should have restored
  it on 2026-10-19; not probed.** Backend PR #174
  ([TAS-198](https://jira.ozero.dev/browse/TAS-198), `3a0a1cb`, deployed
  2026-10-13 14:30) raises the in-window refusal as `UNAUTHENTICATED`
  (develop `AuthServiceImpl.java:116-119`), which the gateway sends as **401**
  with the same sentence. `isAccountLocked` therefore never matches on the
  stand: the login screen prints the raw sentence with a UTC instant — the
  TAS-237 symptom again — and the attempt that triggers the lock still says
  "Invalid credentials". Read at develop `4277199` by `api-contract-guard` on
  2026-10-16, not probed: a wrong-password probe would change a real account's
  lock state. **No compensation**: the client keeps reading
  `PERMISSION_DENIED`. Backend PR #187
  ([TAS-238](https://jira.ozero.dev/browse/TAS-238), head `0d86cee`) restores
  it through `accountLockedError` (`:345-348` at `0d86cee`) on both the
  in-window refusal and the attempt that locks. **#187 merged as `42bf5e5`
  and deployed 2026-10-19; read in code, not probed**, for the same reason:
  a wrong-password probe would change a real account's lock state. Remove
  this bullet after a probe.
- **The contract is not wrong here, it is silent — and so is the whole error
  envelope.** `RestErrorResponse` (`docs/contract/openapi.yml:3230`) is
  `{code, message}` with `details` nowhere in it, in the vendored snapshot and
  in the deployed gateway's own `/v3/api-docs` alike. That is not an oversight
  in one DTO: there is no structured path for a gRPC error to travel down at
  all. `GrpcExceptionMapper.java:40` raises every domain refusal as
  `Status.withDescription(String)`, and `git grep` for
  `withDetails|ErrorInfo|com.google.rpc|Metadata.Key` across every
  `*/src/main/*` in the backend monorepo returns nothing — no service in the
  system has ever attached a typed detail to an error. `GatewayErrorHandler.java:36-61`
  then copies the code and the description into the REST body. So there is no
  field to read the deadline out of, and no field to add one to without the
  backend growing the mechanism first.
- **Compensating UI behaviour:** the login screen parses the sentence
  (`src/lib/accountLock.ts`) and renders the deadline over two lines, with the
  full local date-time and its zone in `title` on both branches. The visible
  text is `HH:mm` when the deadline falls on the reader's local today and
  `MMM d, HH:mm` when it does not — a fifteen-minute lock can cross local
  midnight, and `title` is unreachable on touch, so `00:05` with nothing saying
  *tomorrow* would be the same misreading in a prettier font. The clock is the
  reader's zone; the calendar and the words are `en-US`, pinned, because
  `Intl`'s zone default is what this story needed and its *locale* default
  additionally hands over the calendar — `fa-IR` printed the Solar Hijri
  `1 Mehr` inside an English sentence in an `<html lang="en">` document
  (`art-director`, 2026-09-22).
  Two rules keep the compensation from becoming a second contract:
  - **the branch is never chosen by the prose.** `isAccountLocked`
    (`src/api/errors.ts`) reads `code === "PERMISSION_DENIED"` with a 403 or,
    for the mock, no status at all. It is sound on this route and on no other:
    `login` is PUBLIC, so the gateway's admin-role 403 is unreachable, and
    every other refusal `AuthServiceImpl.login` raises is `FAILED_PRECONDITION`
    (blank input) or `UNAUTHENTICATED` (unknown email, no credential row,
    `BLOCKED`, `INVITED`, wrong password). The *branch* therefore survives any
    rewording: it is chosen on the code, and only the number is read out of the
    prose.

    What that sentence used to claim — that a rewording "costs the pretty time
    and never the right refusal" — was measured and is wrong in both halves
    (`release-reviewer`, 2026-09-22). Fed `Аккаунт заблокирован до <ISO>`, the
    screen rendered its own English and the deadline: the server's words are
    dropped entirely, not shown, because **any** future instant in the message
    is taken as the deadline. Today that is harmless, since the only instant
    there is the deadline. It stops being harmless the day the backend reworders
    to carry a *different* future instant — a retry window, a policy expiry —
    and the screen prints a confident wrong time with nothing to trace it by.
    The past-instant guard already covers the likelier "locked since …" shape;
    nothing covers this one, and no client change can, which is the entry's
    whole point.
  - **the parse is keyed on the instant's own shape**, not on the words around
    it, and the fractional part is optional and of free length because
    `Instant.toString()` emits 0, 3, 6 or 9 digits. When it yields nothing —
    or yields a moment already past, which is worse than ugly — the screen
    prints the server's sentence verbatim. Unreadable and accurate beats
    readable and invented, and it keeps a parser that has quietly stopped
    matching distinguishable from one that works.
- **The mock carries the same shape** (`MockTaskaApi.login`, the seeded
  `LOCKED` account): `PERMISSION_DENIED` with the same sentence and a deadline
  fifteen minutes out, matching `AUTH_SECURITY_LOCK_DURATION` in
  `auth-service/src/main/resources/application.yml`. Before TAS-237 it answered
  `UNAUTHENTICATED "Invalid credentials"` for every non-`ACTIVE` account, which
  is a wrong claim about the server rather than a documented gap — and it would
  have left this branch unreachable in the only environment the e2e suite has.
- **Since TAS-265 (2026-10-19): `details` first, the sentence as fallback.**
  Backend PR #199 (TAS-239, head `c99ff19`, merge `e82ed6b`) merged and deployed
  with develop `398285c`: `RestErrorResponse` gains `details`
  (`{string: string}`, nullable), carried from `DomainException` through the
  gRPC trailer `taska-error-details`, and `AuthServiceImpl.accountLockedError`
  fills `{"lockedUntil": Instant.toString()}` with the same sentence, code and
  403. Probed the same day: the envelope carries `details: null` on a 404 and a
  400 (`fe5a4cc1-92cf-45a1-bc48-6fdcc4289d78`,
  `44bbae42-95ce-4761-ad12-7755ad8ac9a3`). **The lock refusal itself is not
  probed** — it needs a throwaway account, because the probe locks the account
  it uses. So the client reads `details.lockedUntil` first (`lockedUntilOf`,
  `src/lib/accountLock.ts`: an own string key, an exact ISO instant, still
  ahead) and falls back to the sentence parse above only when `details` gives
  nothing; a past instant from `details` is not rescued by the sentence.
  `isAccountLocked` still decides the branch by code. The mock's lock refusal
  carries the same `details`.
- **Removal of the fallback:** one probe of the lock refusal with a throwaway
  account showing `details.lockedUntil`; then `LOCK_INSTANT_PATTERN` and the
  prose path in `accountLock.ts` go. Review remarks on TAS-239, not filed:
  `details.reason: "ACCOUNT_LOCKED"`, and a declared `'403'` on `/auth/login`.
- **Removed by:** [TAS-239](https://jira.ozero.dev/browse/TAS-239), filed
  2026-09-22 from `api-contract-guard`'s reading of this wire — the backend
  putting the deadline in a machine-readable field. Not filed under epic
  TAS-210: that epic is about collapsing per-screen reads, and this is the
  error envelope, which every service shares. The ask carries three priced
  shapes, and the one that decides the cost is that **no `.proto` changes** —
  gRPC trailers are not declared in proto, while `google.rpc.ErrorInfo` would
  drag in `StatusProto` and its descriptors.

  The guard established the fact that makes this an envelope story rather than
  a login story: a search across every production source in the backend
  monorepo for `withDetails`, `ErrorInfo`, `com.google.rpc` and `Metadata.Key`
  returns **nothing**. Every error in the system is a
  `Status.withDescription(String)`, so `FAILED_PRECONDITION` and `ABORTED` lose
  their structure exactly the same way. [TAS-238](https://jira.ozero.dev/browse/TAS-238)
  is the cheaper sibling and does not remove this entry: it fixes *which*
  attempt announces the lock, not how the deadline is carried. Nothing on the client
  removes it, and the deployment of a fix will not remove it either — the
  parser keeps working and keeps being read as the truth about the wire, which
  is the failure mode `UNDEPLOYED_ROUTE_MESSAGE`'s note records three times
  over.

### `mock` refused an over-long reason and `rest` sent it — closed by TAS-188

Not a gateway divergence but an implementation one, and it belongs here because
`AGENTS.md` makes mock/rest interchangeability a constraint rather than a
preference. `MockTaskaApi`'s reason guard refused anything past 550 characters;
`RestTaskaApi`'s refused only a blank one, deliberately and with a comment
saying a client-side length check "would be a second, weaker copy of a rule the
server states". So a 600-character reason threw locally in mock mode and went to
the wire in rest mode.

The argument was wrong in its own terms: the 550 is enforced in exactly **one**
place on the server — the gateway's generated DTO, from `maxLength` — because
`auth-service` and `admin-service` validate only non-blank
(`GrpcRequestValidators.requireNonBlank`). A single server-side check is not a
rule the client is duplicating; it is one the client is relying on. Closed by
giving the REST guard the same cap as the mock's, which costs nothing in
practice because the field carries `maxLength={550}`.

### Closed by TAS-246: `PUT /issues/{issueId}` is a full replace, and the client no longer calls it

**Measured live 2026-10-07 20:19–20:21 UTC** on API-5 (owner's session, owner's go-ahead to write; the issue was put back as found: Medium, unassigned, no watchers — version 21 → 26, history rows remain). From the panel of the deployed `2d48901`:
- priority High: one `PATCH` with `If-Match: "21"` and body `{"priority":"HIGH"}`, no read before it; the token had expired, the client refreshed and resent the same `If-Match`; 200, version 22 (`924d0a0c-d40b-46d2-94e4-4c87920f6367`);
- a direct `PATCH` at `"22"` to LOW (the "other writer", 200, v23), then Medium from the stale panel: `If-Match: "22"` → **409** with the current issue in the body (v23, LOW) (`d53b41e2-0b27-40b8-ae09-50596471575d`); the panel showed LOW, the conflict sentence and the request id; Medium again went out at `"23"` → 200, v24;
- assign admin `{"assigneeId": …}` at `"24"` → 200, v25, and the server subscribed admin (auto-watch, as code-read); "None" from the keyboard `{"assigneeId": null}` at `"25"` → 200, v26, focus stayed on None.
The quoted `If-Match` form, null-clear and the 409 body are therefore measured, not only read. No proxy answered 412.

**Closed 2026-10-07.** Backend [TAS-215](https://jira.ozero.dev/browse/TAS-215)
(PR #166, `f6525ce`, deployed 2026-10-02) added `PATCH /api/v1/issues/{issueId}`.
It is a real partial update: an absent key leaves the stored value, an explicit
`null` clears it, and `summary` and `priority` cannot be cleared. It takes the
expected version in `If-Match`. [TAS-246](https://jira.ozero.dev/browse/TAS-246)
moved every issue write onto it:

- `updateIssue(projectId, issueId, input, expectedVersion)` sends one `PATCH`
  carrying only the keys the caller set, with `If-Match: "<version>"`. The
  gateway's `parseIfMatchVersion` strips one pair of quotes, so `3` and `"3"`
  both work; the client sends the quoted form. The re-read before the write is
  gone, and so is the second refusal pass over resolved values. A write is one
  round trip.
- The server checks in this order (`IssuePatchServiceImpl`): 404, then 403
  (`update-issue-roles`), then the version. On a mismatch it answers 409 with
  the current issue and writes nothing. Then it checks the merged start/due
  pair, then the assignee roles, then takes a `FOR UPDATE` lock and checks the
  version again. A no-op answers 200 without bumping the version.
- A 409 whose body is an issue becomes `IssueVersionConflictError`, carrying the
  server's current issue. The panel shows that issue, says which change was not
  saved, keeps the reader's summary or description text in the box, and never
  retries on its own. A 409 without an issue body stays a plain `ApiError`.
- `PUT /issues/{issueId}` and `PUT …/assignee` are `deprecated: true` in the
  contract and stay on the server until the backend removes them.
- **CORS.** On 2026-10-07 the preflight from `https://taska.ozero.dev` for
  `PATCH` with `authorization, content-type, if-match` answered `200` and
  allowed `if-match`. The commented line in `.env.docker.example` that lacked
  `if-match` was fixed by backend PR #196 (`f453171`, merged 2026-10-19): it
  now lists `If-Match,If-None-Match` and exposes `ETag`, as the `application.yml`
  default does (develop `7d4f739`).
- **Known from code only.** No `PATCH` has been sent to the stand with a token.
  The 200 and 409 shapes, the quoted `If-Match` and the null-clear are read at
  develop `60d62ee`. The gateway cannot answer 412 itself, because spring-webflux
  7.0.5's `checkNotModified` runs only for GET and HEAD. A reverse proxy is the
  only remaining source of a 412, and that is unverified.
- Both answers carry `labels: []`, which the client never merges (the next
  entry).

The record below is kept as it stood, with its **Removed by** paragraph
corrected for `PATCH`.

The contract marks only `[summary, description, priority]` required on
`UpdateIssueRequestDto` and says nothing about what an absent planning field
means. Every normal reader takes that as "leave unchanged". It is not.

Observed in the Java, on `develop` (TAS-115, already merged — this half is not
waiting on backend PR #148): the proto fields are `optional`, the gateway sets
them through `setIfPresent`, `GrpcIssueService.updateIssue` resolves an unset
optional with `.orElse(null)`, and `IssueServiceImpl.updateIssue` then writes
`updatingIssue.setStoryPoints(storyPoints)` and its four siblings
**unconditionally**. So an omitted field is erased.

Cite the right artifact, because this paragraph has now been wrong twice about
the citation and the second time is the more instructive.

The `develop` evidence is `IssueServiceImpl.updateIssue` itself — five
unconditional setters, read at `develop`, and that is what carries the claim.

The backend test that names the behaviour in words, «Частичное обновление —
непереданные planning fields затираются», is a **unit** test and not
`PlanningFieldsIT`; the first draft called it an integration test. The
correction then overshot: it said the file exists only at backend PR #148's head
and 404s on `develop`. It does not. It is on `develop` as
`issue-service/src/test/java/ru/taska/service/IssuePlaningFieldsTest.java` —
**one `n`** — and PR #148 renames it to the two-`n` spelling. Checking the
two-`n` name against `develop` returns a 404 that means "renamed", and it was
read as "absent".

Worth the space because the mechanism is the one this whole file exists to
resist: a negative result from a lookup was treated as a fact about the world
rather than as a fact about the lookup. Two independent readers made it in
sequence, the second while correcting the first.

`BoardScreen` sends three partial bodies today — `{summary}` on blur,
`{priority}` from the picker, `{description}` on blur. Each one would wipe story
points and both dates the day backend PR #148 makes the fields reachable —
which it did on 2026-09-11, with this preservation already merged.

**The UI instead:** `UpdateIssueInput` gives `undefined` and `null` different
meanings — absent means "leave it", explicit `null` means "clear it" — and both
`RestTaskaApi` and `MockTaskaApi` re-read the issue and re-send the resolved
current value for anything the caller left alone. Components keep the partial
bodies they already write; the preservation lives in the API layer, where it can
be tested, and the full-replace semantics never reach a screen.

Against a gateway whose reads carry no planning fields every resolved value is
`null`, so the request body is byte-identical to the one sent before this change
— pinned by a REST test rather than assumed, which is what made it safe to ship
ahead of the merge. **That is a property of the pre-#148 gateway, not a live
invariant:** the deployed gateway declares the five as of 2026-09-11, so from
the first planning write onwards a summary-only edit carries the stored values
too. The REST test still pins the three-key body for a read that carries none,
and that is what it proves — do not read it as "the body never grows".

**Removed by TAS-246, through `PATCH` rather than through `PUT`.** On `PUT` the
backend never came to distinguish "not sent" from "sent null". That was asked
on TAS-116, and the merged code answered no (`api-contract-guard`, read at
`develop @ 21a0d9d177a1`, 2026-09-11): `IssueMapper`'s request-side
`setIfPresent` is `if (value != null)` over plain `Double`/`Integer`/`LocalDate`
DTO fields with no `JsonNullable`, so an absent key and a JSON `null` arrive as
the same Java `null`, both leave the proto optional unset, and both are written
as `null` by the unconditional setters. That is still true of `PUT`. `PATCH`
answers yes: its body is read key by key into `NullableString`,
`NullableDouble` and `NullableInt32` wrappers, so absent means "leave it" and
`null` means "clear it", as the contract text says. A client that always sent
the resolved value stayed correct on `PUT` either way, which is why the question
did not gate the work. The re-read made every update a two-round-trip
read-modify-write with no optimistic concurrency available: `IssueResponseDto`
carried `version`, but `PUT` accepted no `If-Match` and no expected version, so
a concurrent edit between the read and the write was silently clobbered, across
eight fields after TAS-189. `PATCH` takes the version in `If-Match` and answers
`409` with the current issue on a mismatch, so a stale write is refused rather
than applied.

Filed 2026-09-11 as [TAS-215](https://jira.ozero.dev/browse/TAS-215):
`PATCH /issues/{issueId}` taking an expected `version`, answering `409` on a
mismatch and the whole issue on success. Read against `develop` the same day:
the `version` column (`NOT NULL DEFAULT 1`, `CHECK >= 1`), the `+1` in
`IssueServiceImpl.updateIssue` and the `findActiveByIdForUpdate` row lock all
exist, the entity carries no `@Version`, and nothing compares the counter —
`IssueCommentRepository.updateWithVersionCheckAndAuthor` (`WHERE version =
:version … RETURNING *`) is the precedent in the same service. Partial update
needs `optional` on `summary`, `description` and `priority` in
`UpdateIssueRequestBody`, which proto3 does not give them today; the planning
fields already have it.

**What is still owed here.** One stale-version `PATCH` and one null-clear
`PATCH` on a throwaway issue, with a token, to turn the code reads above into
observations. That needs the owner's go-ahead to use their session. On the
backend, removing the deprecated `PUT /issues/{issueId}` and `PUT …/assignee`
from the gateway, the proto and the service once TAS-246 is deployed; that is
not filed (`BACKLOG.md`, "Left by TAS-246").

### `PATCH /issues/{issueId}` answers `labels: []` on 200 and on 409

**Measured 2026-10-07:** both the 200 and the 409 bodies on API-5 carried `labels: []` — and `assigneeId: ""` (an empty string, not `null` and not absent) for the unassigned issue. Corrected by `api-contract-guard` the same night: the contract does **not** type it as a uuid — `IssueResponseDto.assigneeId` (and `IssueShortResponseDto`'s) is a plain *required* `string` with no `format` and no `nullable` (`docs/contract/openapi.yml:2627-2630`, `:2861`), so `""` conforms; the contract has no way to say "nobody". It is also wider than `PATCH`: every route through the gateway's `toRestIssueResponse` / `toIssueShortResponseDto` sends it (list, by-key, create, `PUT`, transition, `PATCH` 200/409, search); issue-service writes `""` on purpose and the proto field is a plain `string`, where an empty value is unambiguous. The client's `toIssue` maps it with `|| null` (`RestTaskaApi.ts:2007`, `:2094`), so the UI is unaffected. Candidate ask, layer **contract plus gateway mapper**, no proto change: take `assigneeId` out of `required`, add `nullable: true` and `format: uuid` on both DTOs, and copy the `isBlank()` guard the mapper already has at `IssueMapper.java:210` into `toRestIssueResponse` (:100) and `toIssueShortResponseDto` (:160) (`BACKLOG.md`, "Left by TAS-246").

- **Endpoint:** `PATCH /api/v1/issues/{issueId}` (TAS-215), and
  `GET /api/v1/issues/by-key/{issueKey}` (TAS-214), which answers the same DTO
  the same way.
- **Contract:** both answers are `IssueResponseDto`, whose `labels` is the
  issue's labels. The 409 is described as "the current state of the issue".
- **Runtime** (read at develop `60d62ee`, not observed with a token):
  issue-service's `toPatchIssueResponseProto` builds the issue with
  `toIssueProto(issue)`, the overload that adds no labels, so `labels` is `[]`
  on 200 and on 409 whatever the issue carries. By-key goes through the same
  overload.
- **Compensation (TAS-246):** a write answers `IssueWriteAnswer =
  Omit<Issue, "labels">`; the REST and mock implementations drop the field. The
  panel merges a write answer field by field (`mergeWriteAnswer`), never
  `labels`, so a successful write or a conflict cannot blank the label chips.
  The labels come from the details read alone. Nothing reads `labels` from
  by-key either.
- **Removal:** issue-service answering with the overload that does carry
  labels, `toIssueProto(Issue, List<ProjectLabels>)` (`IssueMapper.java:195`).
  That is a change inside issue-service alone, not a cross-service one.
  Answering `PATCH` with the details shape would be better still. By-key wants
  the same fix, or the details shape too, so that `/browse/{issueKey}` costs one
  read. Not filed; candidate asks in `BACKLOG.md`, "Left by TAS-246". When it
  lands, `IssueWriteAnswer` can widen back to `Issue`.

### Closed by TAS-215: `BigDecimal.equals` was scale-sensitive, so re-sending a story-point value looked like a change

**Closed by the backend.** [TAS-215](https://jira.ozero.dev/browse/TAS-215)
(`f6525ce`, deployed 2026-10-02) added `StoryPointsNormalizer.normalize`, which
sets an incoming value to the column's scale of 2 with `HALF_UP`, the rounding
the database applies on write. It runs on create, `PUT` and `PATCH`, so `3.0`
from a request now compares equal to the stored `3.00`. Read at develop
`60d62ee`, not probed. The client side has gone further too: since
[TAS-246](https://jira.ozero.dev/browse/TAS-246) a write sends only the key that
changed, so an unchanged story-point value is not re-sent at all. History rows
written while this was live may still carry `3.00 → 3.0` entries; nobody has
looked.

The entry as it stood:

A consequence of the preservation above, and one the client cannot fix.

`PayloadSerializer.createIssueUpdatedPayload` on `develop` decides both the
`payload.isEmpty()` early return and every per-field old/new delta with
`Objects.equals(storyPoints, issue.getStoryPoints())` on two `BigDecimal`s.
`BigDecimal.equals` compares scale as well as value. The stored value comes back
from a `numeric(5,2)` column at scale 2 (`3.00`); the incoming one is built by
`BigDecimal.valueOf(double)` in `GrpcRequestValidators`, whose scale follows
`Double.toString` (`3.0`). The two are never `equals` unless the double happens
to print exactly two decimals.

So from the day backend PR #148 merges, a summary-only edit on an issue that has
story points will defeat the no-op early return and write
`oldStoryPoints: 3.00 / newStoryPoints: 3.0` into the issue history and the
`ISSUE_UPDATED` outbox event — a change entry for a value nobody changed.

**The UI instead:** nothing, and nothing is possible — JSON numbers cannot carry
`BigDecimal` scale, so no client can send a value that compares equal. Today the
impact is zero because every resolved planning value is `null` on the wire, and
the activity feed renders `UPDATED` as one sentence rather than per field, so no
wrong sentence is shown. It becomes visible when the UI half lands and the feed
starts naming fields. **Removed by:** the backend comparing with `compareTo` or
normalising with `stripTrailingZeros`. Raised on TAS-116.

### Closed by TAS-246 on the `PATCH` path: the date cross-check compared against stored values, and refused the ordinary case

**Closed 2026-10-07 for every write the client makes.** `PATCH /issues/{issueId}`
(TAS-215, read at develop `60d62ee`, not probed) checks the **merged** pair: it
applies the patch over the stored issue first, then refuses only when the
resulting start is after the resulting due
(`IssuePatchServiceImpl.validateStartNotAfterDue`). That check runs after the
version check, so a stale version answers 409 before any date is judged. Moving
a whole window later in one request — `{startDate: 2026-07-01, dueDate:
2026-07-20}` over a stored `(06-15, 06-26)` — is accepted. `{startDate:
2026-07-01}` alone over a stored due of `06-26` is refused with "Start date:
2026-07-01 must not be after Due date: 2026-06-26". On this path each date sits
under its own label, so the swap below is a `PUT` defect only.
[TAS-246](https://jira.ozero.dev/browse/TAS-246) deleted the client's
stored-date refusals (`START_DATE_AFTER_STORED_DUE_MESSAGE`,
`DUE_DATE_BEFORE_STORED_START_MESSAGE`) along with the re-read they needed. The
client still refuses whatever it can judge from the input alone, and the mock
checks the merged pair after its version check, in the server's own sentence
(`datesOutOfOrderServerMessage`).

Everything below is still true of `PUT`, which the client no longer calls. The
panel still saves one field per blur, so moving a whole window later still
takes two writes, due date first.

The entry as it stood:

Not in the contract at all. `IssueServiceImpl.updateIssue` compares the
*incoming* `startDate` against the **stored** `dueDate`, and the incoming
`dueDate` against the **stored** `startDate`.

The consequence is not exotic. Moving a whole window later in one request —
`{startDate: 2026-07-01, dueDate: 2026-07-20}` over a stored `(06-15, 06-26)` —
is refused, because the incoming start is past the stored due. That is dragging
a task later, the ordinary edit. Two requests in the right order succeed: due
first when moving later, start first when moving earlier.

The refusal's message also has its two labels swapped — the value printed as
"Due date" is the start date the caller sent — so it must never be shown
verbatim. Both raised on TAS-116.

**The UI instead:** the client validates only the fields the caller actually
supplied and lets the server refuse a resolved pair, rather than refusing on the
user's behalf about values they never typed. The mock reproduces both stored
comparisons before any mutation, so the refusal is reachable without a gateway.
Note `0007-issue-planing-fields.sql` adds `issues_dates_chk (start_date <=
due_date)`, so a *stored* pair can never be inconsistent — which is why
re-sending resolved values can never trip the check by itself.

### Closed by TAS-189 (backend PR #148 merged 2026-09-11): the planning-field declarations left backend PR #148, and the gateway build went red with them

- **Schemas:** `storyPoints`, `startDate`, `dueDate`, `originalEstimateMinutes`
  and `remainingEstimateMinutes` on the issue request and response DTOs — the
  whole of TAS-116's contract half. None of them are on `develop`.
- **Observed 2026-09-09, twice in half an hour**, because the PR moved while this
  session was reading it. At head `79187f94d135` the PR's `openapi.yml` still
  carried the five fields, and this repository re-pinned the extract to it. At
  head `4539137553b4`, force-pushed at 11:49Z, the PR changes **exactly one
  file** — `api-gateway/.../mapper/IssueMapper.java` — and its copy of the spec
  is byte-identical to `develop @ 5941499203ae`.
- **That is not a cosmetic loss.** The gateway's `ru.taska.domain.dto` classes are
  generated from that spec by `openapi-generator-maven-plugin` (`api-gateway/pom.xml`,
  `inputSpec … static/openapi.yml`, `modelPackage ru.taska.domain.dto`), so a mapper
  calling `restDto.setStoryPoints(…)` on a schema that does not declare the field cannot
  compile. `Build & Test — api-gateway` is failing on that head while the other nine
  module jobs pass — **but not for that reason, and the correction matters.** The job
  has exactly two compile errors, both `cannot find symbol` in the PR's own
  `IssueMapper.java`: `CreateIssueRequest` (the proto class) and
  `CreateIssueRequestDto` (which *is* generated from develop's spec). Those are
  missing imports, and javac stops before attributing the method bodies where the
  planning-field setters live. So restoring the declarations alone will not turn
  this head green, and the compile error the missing schema would cause has not
  been observed. Found by `api-contract-guard` reading the CI log after this entry
  had asserted the prediction and the failure were the same thing.
- **What follows for the deployed gateway is a reading, not a probe:** develop's spec
  does not declare the fields, the DTOs are generated from it, so a gateway built from
  develop cannot serialise them. No request was made to check, because a field that is
  absent from a response cannot be told apart from a field the server chose not to send.
- **The UI instead:** TAS-189's API layer (merged here as PR #45) was written against the
  earlier head and stays exactly as it is — it is right about the wire the day the
  declarations come back and wrong about nothing today, since nothing in the UI reads
  these fields yet. `docs/contract/pending/pr-148-TAS-116.yml` kept the extract with its
  header rewritten to say which head it describes (deleted on the close below). Nothing
  further was written against it until the declarations returned.
- **Removed by:** backend PR #148 restoring the declarations and merging. Raised on
  TAS-116.
- **Closed 2026-09-11.** PR #148 merged at 13:09Z from head `87bc8ed64134`, and
  that head changes `openapi.yml` again: the five declarations are back, and
  `develop @ 21a0d9d177a1` differs from the previous snapshot (`5941499203ae`)
  by exactly the blocks the extract at `79187f94d135` carried, plus `required`
  arrays on three of them (`IssueResponseDto`, `IssueShortResponseDto`,
  `UpdateIssueResponseDto`) — diffed, not assumed. Every
  module job on the merged head is green, api-gateway included. The deployed
  gateway was measured the same day rather than inferred from the merge:
  `GET /v3/api-docs` on `api.taska.ozero.dev` declares all five on
  `IssueResponseDto` and `UpdateIssueResponseDto`, and `storyPoints` on
  `IssueShortResponseDto` (`number`/`double`) and `BoardIssueDto`
  (`integer`/`int32`). The snapshot is refreshed to `21a0d9d177a1` and the
  extract is deleted. What is *not* measured: no write carrying a planning
  field has been made against the deployed gateway yet, so every "code read"
  caveat in the three entries above stays as written.

### Closed by contract (backend #205, 2026-10-23): `storyPoints` was `double` on the issue DTOs and `int32` on `BoardIssueDto`

#205 declares `BoardIssueDto.storyPoints` as `double`, the same as the issue DTOs; the entry below is kept as it stood.


Backend PR #148 declares `storyPoints` as `number` / `format: double` on the
issue DTOs, and merged on 2026-09-11. `BoardIssueDto` declares the same field as
`integer` / `format: int32`, and merged on 2026-09-09. **Updated 2026-09-11:**
both readings are now in one contract, `develop @ 21a0d9d177a1`, and the
deployed gateway's `/v3/api-docs` carries both — `double` on the three issue
DTOs, `int32` on the board DTO. The disagreement is no longer between branches;
it is inside the contract, and this entry stays open until the board DTO
widens. **As of 2026-09-09** the text below still read: this is no
longer two open PRs disagreeing with each other, which is a worse place to be
rather than a better one — the narrower of the two readings is now the one in
force, and the wider one is still on a branch.

The database settles it: `0007-issue-planing-fields.sql` adds
`story_points numeric(5, 2)`. Half points are a real value and the board DTO's
`int32` would truncate them. The client models it as a float everywhere and the
board DTO is treated as the narrower of the two, not as the definition.

`numeric(5, 2)` also fixes two bounds the contract states nowhere. The **scale**
does not error — Postgres rounds `1.235` to `1.23` silently — so the client
refuses more than two decimals rather than storing a value the reader did not
type. The **precision** does error: `1000` and above is `22003 numeric field
overflow`. **What status that surfaces as has not been measured**, and this
entry has now guessed at it twice — first `500`, then `503` — so it stops
guessing and states the code read instead, marked as a read.

The chain reads as `500`. `GrpcExceptionHandler` does test `R2dbcException`
before its catch-all, and `RestErrorMapper` does map `UNAVAILABLE` to
`SERVICE_UNAVAILABLE`, which is where the `503` came from — but no
`R2dbcException` reaches that handler from a repository call. `issue-service`
saves through Spring Data R2DBC, whose statements run through **spring-r2dbc**'s
`DefaultDatabaseClient` — the class is in `spring-r2dbc`, not in
`spring-data-r2dbc`, which is where looking for it fails — and every exit there
carries
`.onErrorMap(R2dbcException.class, ex -> ConnectionFactoryUtils.convertR2dbcException(...))`,
which is declared to return a `DataAccessException` and holds the
`R2dbcException` only as a cause. So the first branch does not match, the
catch-all does, and `RestErrorMapper`'s default gives `500`. That branch is
effectively dead for anything a repository raises. Read at `spring-r2dbc`
7.0.5 and `spring-data-r2dbc` 4.0.3, which is what `spring-boot-starter-parent`
4.0.3 resolves — the read goes stale if the backend's Boot version moves.

The one route that could still produce `503` is a rollback that itself fails,
since `TransactionException` surfaces from the commit machinery rather than from
a statement, and `22003` raises at statement execution. Nothing on the expected
path reaches it.

Either way the entry's argument is untouched: a value the client can see and
refuse should not be sent to provoke a server fault, whichever fault it is. Both
guards are the client's own rules and move if the column does.

**Removed by:** the two PRs agreeing and the contract stating the bounds; the
status itself by one probe, once the fields are reachable.

### A fractional estimate is refused by the client; on `PATCH` the code says the gateway refuses it too

**Rewritten 2026-10-07 (TAS-246), for `PATCH`, which is now the only update the
client sends.** The gateway reads each estimate in a `PATCH` body as a
`BigDecimal` and converts it with `intValueExact()` (`IssueMapper.toNullableMinutes`,
read at develop `60d62ee`, not probed). A fraction, or a value `int32` cannot
hold, is refused with **400** `BAD_REQUEST` "`<field>` must be an integer number
of minutes". A negative value is refused with **400** `BAD_REQUEST` "`<field>`
must not be negative". `null` clears the field. So on the path the client uses,
nothing is truncated: the server refuses, in a sentence the client does not
show. The client refusals below stay, because they cost no request and give the
reader the client's own wording. What `PUT` and create do with a fraction is
still unknown, as the paragraphs below say; create still sends estimates that
way.

The two estimates are `format: int32` in the contract (on `develop` since
backend PR #148 merged, 2026-09-11), `int32` in the proto and `integer` in the
column, so a fractional value is not storable. What the gateway does with one is
**not known**: until 2026-09-11 no deployed gateway accepted these fields, and no
fractional estimate has been sent to the one that now does. It can be measured
now, with one probe against a throwaway issue; it has not been.

The gateway is on Jackson 3 — `IssueMapper` imports
`tools.jackson.databind.ObjectMapper`, `api-gateway/pom.xml` declares
`tools.jackson.core:jackson-databind`, and the parent is
`spring-boot-starter-parent` 4.0.3 — and `application.yml` carries no
`spring.jackson` block at all, so the behaviour is Boot 4's default for Jackson 3
and nothing in the backend names it. A remembered Jackson 2 default is not
evidence about it. An earlier version of the client comment asserted truncation
as though it had been observed; it had not.

**The UI instead:** refused client-side, with the client's own wording, because
both possible outcomes make that correct — a truncated `30.5` silently stores a
number the reader did not type, and a refusal is a 400 with a binding message no
reader should see. Also bounded above at `2_147_483_647`: without it the client
would send a value `int32` cannot hold, which the mock stores happily and the
REST path meets as a binding failure — a refusal the mock could not reproduce,
which is the interchangeability rule broken in the one bound nobody had checked.

**Removed by:** the contract stating the bounds, or one measurement once the
fields are reachable. For `PATCH` the code read above stands in for the
measurement until a token is used; for create the question is still open.

### `minimum: 0` is enforced as `>= 0` under a message that says "positive" — no longer for `PATCH` estimates

**For the estimates, `PUT` and create only, since TAS-246.** `PATCH`'s estimates
are checked in the gateway with their own wording, "`<field>` must not be
negative" (see the entry above), which is correct. The client no longer sends
`PUT`. `PATCH`'s story points pass the gateway unchecked; issue-service then
refuses a negative one through `NullableFieldParsers.parseNullableNonNegativeBigDecimal`
with INVALID_ARGUMENT "body.storyPoints must be positive or zero" (read at
`60d62ee`, not probed) — the same "positive" wording for a check that accepts
`0`, so for story points this entry still holds on every route.

`GrpcRequestValidators.requireOptionalPositiveZeroOrInvalidArgument` tests
`value < 0` and refuses with `<field> must be positive`. So `0` is accepted —
correctly, a zero-point issue and a zero-minute estimate are both real — and the
message about it is wrong. The client uses its own wording and never shows the
server's for this case; `0` is seeded in the mock precisely so that a mapper
folding it to `null` fails a test rather than a review.

### Closed by TAS-202 (2026-10-24): the board route answered, and the board screen did not use it

The board now reads `GET /projects/{projectId}/board?includeDone=true` beside `/context`, and `listIssues` and the board's server-search layer are gone from the screen. #205 answered the two reasons this entry kept alive: the card's fields are on `BoardIssueDto`, and a status outside the workflow lands in `unplacedIssues` instead of a 500. What the merged Java says that the yml does not is in the four board entries near the top of this section. The entry is kept below as it stood.


`GET /api/v1/projects/{projectId}/board` (TAS-125) merged into `develop` on
2026-09-09 and is deployed. `TaskaApi.getBoard` exists in all three
implementations as of TAS-191; **`BoardScreen` does not call it**, and no other
screen does. Since TAS-251 the board composes its own from one
`GET /projects/{projectId}/context` read (project, role, members, labels and
the workflows) and one `listIssues` page. Before TAS-251 it composed from
`getWorkflow` × 3 and `listIssues`, and TAS-263 deleted `getWorkflow`. This
entry is why that is deliberate, and what would end it.

The previous version of this entry gave four reasons not to build against the
route. Two are dead and are kept below in one paragraph each, because a reason
that dies quietly is a reason someone re-litigates. Two are alive.

**Dead: it could not answer.** The route's `rpc ListIssuesForBoard` was declared
and unimplemented, so a deployed gateway answered `501`. Backend PR #142
(TAS-124) merged 2026-09-07 and implements it end to end —
`IssueServiceImpl.listIssueBoard`, `GrpcIssueServiceAdapter.listIssuesForBoard`,
`IssueRepositoryImpl.findForBoard` and its board indexes. **Measured 2026-09-09**
against `api.taska.ozero.dev` with a signed-in token, project `API`
(`c9594240-…`): `200` with three columns in workflow order — `TODO`/10,
`IN_PROGRESS`/20, `DONE`/30 — carrying 1, 2 and 1 issues. Request id
`98aa1322-9a0a-457d-98fc-ccface9ed01b`. The same probe settled four semantics
the contract leaves open:

| Probe | Answer |
| --- | --- |
| `includeDone` absent or `false` | the `DONE` column is returned **empty** — the flag filters issues, never columns |
| `includeDone=true` | the `DONE` column carries its issues |
| `assigneeId` / `labelId` | filtered server-side; an id nobody holds gives `200` with every column empty |
| `issueType=EPIC`, `issueType=SUBTASK` | `400 INVALID_ARGUMENT` — correct, the contract's `IssueTypeDto` is `TASK`/`BUG`/`STORY` and nothing else — **superseded (TAS-417 (2026-10-26)):** a malformed or unregistered `issueType` now answers 200 with an empty board. |

**Dead: the review was open on an access-control gap.** PR #118 merged, and the
gap it was held for is closed one level below the gateway rather than in it. The
gateway still checks nothing itself — `BoardServiceImpl` reads the workflow,
then the issues filtered by its DONE-category keys (sequential since #202, one
more round trip) — but `IssueServiceImpl.listIssueBoard` opens with
`projectRoleChecker.checkProjectRole(requestId, nodeId, projectId, actorUserId,
listIssueRoles)`, the same call `listIssues` makes, and `workflow-service`
carries its own `ProjectRoleChecker`. **What a non-member sees is read, not
probed** — `release-reviewer` traced the chain that the first version of this
paragraph called an expectation. `ProjectRoleChecker.validateAccess` raises
`DomainStatus.PERMISSION_DENIED, "Access denied"` for a non-member and
`NOT_FOUND, "Project not found"` for a project that does not exist;
`RestErrorMapper` maps those to `403` and `404`. **Probed 2026-09-10** with the
second account the earlier paragraph said this needed: `GET
/projects/{foreign}/board?issueType=TASK` answers `403 PERMISSION_DENIED
"Access denied"`. The reading was right, the route refuses a non-member, and
`isMissingOrForbidden` covers the shape. What is owed here is nothing.

**Alive: it draws less than the board draws.** `BoardIssueDto` carries `id`,
`issueKey`, `summary`, `storyPoints`, an assignee `{id, displayName}` and
`labels`. The card draws `issueType`, `priority`, `description` and `createdAt`
as well, and drag-and-drop needs `status` and `issueType` as values rather than
as a column position. The runtime is narrower again than that list reads:

- `labels` carries label **ids**, not names — every value in the probe was a
  uuid matching a row of `GET /projects/{projectId}/labels`. A chip needs the
  name and the colour, so the label read stays either way. `TaskaApi` names the
  field `labelIds` for what it holds.
- `assignee.displayName` came back `null` for **every** assigned issue, beside
  an `id` that resolves to a named user elsewhere — and, like `storyPoints`, the
  source says it always will: `IssueBoardResponse` carries `assignee_id` and no
  name field of any kind, and `IssueMapper.toRestBoardIssue` builds `BoardUserDto`
  with `setId` alone. An avatar or a name is resolved against members the screen
  already holds, not read off this response.
- `storyPoints` came back `null` on every issue, and the reason is structural
  rather than incidental. `IssueBoardResponse` in `issue-service.proto` has **no
  `story_points` field**, and `IssueMapper.toRestBoardIssue` never sets one: the
  contract declares the field on `BoardIssueDto` and nothing on any branch that
  exists today can fill it. Found by `api-contract-guard` reading the proto after
  the probe had been written up here as the weaker fact — null *because these
  issues are unestimated* — which it is not. The mock therefore sends `null` too,
  so a screen cannot draw an estimate badge that would be blank in production.

**Alive: its failure mode is worse than the one it would replace.**
`BoardServiceImpl` throws `500 "Inconsistent state: issues found with statuses
not present in workflow"` when any issue carries a `statusKey` the workflow does
not list — one bad row blanks the whole board. Composing on the client, an
unknown status lands in the board's "Other statuses" group (TAS-173,
DESIGN.md §4.9) and is counted where it is drawn. That is strictly better, and
the merged code is unchanged on this point (still so at develop `398285c`).
The bucket a one-read board would need to say the same — e.g.
`unplacedIssues` on `BoardResponseDto` — belongs to
[TAS-213](https://jira.ozero.dev/browse/TAS-213), which already lists "no 500
on a status outside the workflow".

There was one exception, and the mock reproduced it: a stray issue whose
status key is the literal `DONE` never reached that check while `includeDone`
was off, because `issue-service` excluded it in SQL (`boardFilterConditions`)
before the gateway built columns. **Gone with backend PR #202** (TAS-241, merge
`a864b50`, deployed 2026-10-19, not probed): the board reads the workflow first
and excludes the keys of every DONE-*category* status (`NOT IN (doneStatusKeys)`),
so a literal `DONE` filed under another category is now an ordinary status, and a
stray one gets the 500 with the flag off too. A workflow with no DONE-category
status excludes nothing. The mock follows since TAS-297 (`BOARD_DONE_CATEGORY`).

**And the arithmetic does not favour the route even when the fields arrive.**
`issueType` is a **required** query parameter, so the board's own `ALL` filter
needs one call per concrete type: three. The response carries no transitions,
and `findTransition` on the drop path and `resolveTransitions` in the issue
panel both need them, so the context read stays; it also brings the members
and labels the card resolves names and chips from. That is four requests
against today's two — the context and one `listIssues` page — for a card that
draws less. (Before TAS-251 this sentence read six against four: three
`getWorkflow` reads stayed beside three board calls, against three workflows
and one `listIssues` page.) The one thing today's shape does worse is the
`pageSize: 100` ceiling on that single page; the gateway passes no
`pageSizePerColumn` to `issue-service`, so the board route returns every issue
in every column, and that is the one measured argument in its favour.

**What this repository has instead:** `getBoard` on the `TaskaApi` interface,
with `rest` mapping the route, `hybrid` (deleted in TAS-209) delegating to live, and `mock` building
the same board from its own workflow and issues — including the `500` on an
inconsistent status, so the two implementations fail the same way. Nothing calls
it. That is TAS-191's stated shape: be ready on the day the card DTO catches up,
without shipping a visible regression to get there a week early.

**And the ask is cheaper than the missing fields make it look.**
`IssueBoardResponse` — what `issue-service` already sends the gateway — carries
`issue_type`, `status_key`, `priority`, `reporter_id`, `label_ids`,
`watchers_count` and `comments_count`. `IssueMapper.toRestBoardIssue` maps five
of those to nothing. So `issueType`, `priority` and the `status` that
drag-and-drop needs as a value are a gateway mapper plus three schema lines, not
a change through `issue-service`; only `description` and `createdAt` are absent
from the proto as well. `storyPoints` is the odd one out in the other direction:
declared in REST and absent from the proto.

**Removed by:** `BoardIssueDto` gaining what the card draws — `issueType`,
`priority`, `description`, `createdAt` — and `labels` arriving as something a
chip can be drawn from. Not by the route working, which it now does. Raised on
TAS-125; the frontend half is TAS-191, and the mapper asks above are filed as
[TAS-201](https://jira.ozero.dev/browse/TAS-201), closed 2026-09-11 into
[TAS-213](https://jira.ozero.dev/browse/TAS-213). That ticket also records,
from a read of `develop`, what is a mapper change (`issue_type`, `status_key`,
`priority`, `watchers_count`, `comments_count` are already on
`IssueBoardResponse` and dropped by `toRestBoardIssue`) against what needs
proto fields (`description`, `created_at`, `updated_at`, `version`, `due_date`,
`story_points`), that `issue_type` on the request is not `optional`, and that
`displayName` waits on TAS-137's `GetUserDetailsByIds` — auth-service has no
read of users by id at all on `develop`.

### Closed by TAS-224: the five attachment routes are merged and deployed

- **Closed 2026-09-16** in [TAS-224](https://jira.ozero.dev/browse/TAS-224),
  under this entry's own `Removal:` line. Backend PR #147 merged on 2026-09-14 as
  squash `0bfced0` of head `deeedbf3fff8`. Its routes and schemas in the snapshot
  refreshed to develop `1cfe4d79f074` equal that head's, compared as parsed YAML.
  Re-probed once as asked, at 12:34 UTC without a token:
  `GET …/issues/{uuid}/attachments` answers **401**, with `GET /users/me`
  answering 401 as the control, so the route is mapped. The pending extract is
  deleted, and so is the attachments section's undeployed-route branch.
  `isUndeployedRoute` stays. The admin writes it was waiting on deployed on
  2026-09-08, but it still has two callers: `UserProfileMenu` for the avatar
  routes and `EditProjectModal` for `PATCH /projects/{id}`, which is still on the
  open PR #155.
- **The record below is kept as it stood before the merge.**

- **Endpoints:** `GET`/`POST` on
  `/api/v1/projects/{projectId}/issues/{issueId}/attachments`, `POST
  .../attachments/upload-url`, `POST .../attachments/confirm`, `GET
  .../attachments/{attachmentId}/download-url` and `DELETE
  .../attachments/{attachmentId}` — the whole of TAS-190.
- **Observed, measured 2026-09-06 rather than read:** the vendored snapshot has
  no such paths and the deployed gateway does not serve them. An unauthenticated
  `GET .../issues/{uuid}/attachments` answers **404** with
  `{"code":"NOT_FOUND","message":"No static resource api/v1/…"}`, while
  `GET .../issues/{uuid}/comments` beside it answers **401**. The 401 is the
  control: it proves the 404 is the route being unmapped rather than the request
  being unauthenticated. The backend change is
  [PR #147](https://github.com/VladislavYurin/taska-backend/pull/147), head
  `f53dca38`, open.
- **The UI instead:** the attachments section reads that pairing — the status
  **and** the `No static resource` substring, never the status alone — through
  `UNDEPLOYED_ROUTE_MESSAGE` in `src/api/TaskaApi.ts` and `isUndeployedRoute` in
  `src/api/errors.ts`, and answers with its own sentence naming TAS-131 instead
  of a failure. The upload control is suppressed in that state, because offering
  a picker for a route that cannot accept a file is worse than offering nothing.
  Any other failure keeps the ordinary taxonomy: a deployed route's own 404 must
  not be swallowed by this.
- **Removal:** PR #147 merging **and deploying** — not merging alone. When it
  does: refresh `docs/contract/openapi.yml` from `develop`, delete
  `docs/contract/pending/pr-147-TAS-131.yml`, delete the section's
  undeployed-route branch, and re-probe once, because the measurement above is
  what this entry rests on. `isUndeployedRoute` itself stays until the admin
  writes deploy too — two features share it now.

### `DELETE …/attachments/{id}` answers 204 for an attachment that is not there, and skips the role check

The contract documents a 404. The implementation does not.
`AttachmentServiceImpl.deleteAttachment` starts at
`issueAttachmentRepository.findByIdAndDeletedAtIsNull(attachmentId)` with **no
`switchIfEmpty`** — unlike the private `findActiveAttachment` two methods down,
which has one and does raise `NOT_FOUND`. An empty result therefore skips both
`flatMap`s, **including the `projectRoleChecker` call**, and
`GrpcAttachmentService.deleteAttachment` closes with
`.thenReturn(Empty.getDefaultInstance())`. So any authenticated caller gets 204
for a missing or already-deleted attachment, and the role gate on that path
never runs.

**The UI instead:** the mock reproduces the 204 rather than the documented 404,
and this entry is the other half of that decision — reproduce **and** flag,
rather than choosing between them. The behavioural argument decided it: with a
stale list, the server answers 204 and the row correctly stays gone, while a
mock answering 404 rolls the optimistic removal back and makes a file that *is*
deleted reappear under an error message. The mock would have been the worse of
the two behaviours, not merely the different one.

Note what is **not** made lenient: `getDownloadUrl` goes through
`findActiveAttachment`, which does carry `switchIfEmpty(NOT_FOUND)`, so the
download route genuinely 404s on a deleted attachment and the mock refuses there
too. The leniency is one method wide.

**Removed by:** the backend adding the `switchIfEmpty` or the contract dropping
the 404 — one or the other, and the role-check gap wants fixing regardless of
which. Raised on TAS-131. **TAS-131 is `Done`:** PR #147 merged without the fix,
and at develop `1cfe4d7` the code is as described
(`AttachmentServiceImpl.java:100-120`). Nothing owns this now; it is a
`BACKLOG.md` line until it is filed.

### One third of the attachment flow never touches the gateway, and nothing configures CORS for it

`POST .../attachments/upload-url` answers with a presigned URL; the browser then
PUTs the raw bytes **cross-origin, straight to the object store**; `POST
.../attachments/confirm` persists the row. The middle leg is not a gateway
request, so none of this client's auth, tracing, error mapping or mocking
applies to it, and no frontend code can make it reachable if the store will not
take it.

Two things about that leg are unmeasured and neither is ours to fix:

- **Nothing in the backend repository configures CORS on the bucket.**
  `minio-init` in `docker-compose.yml` runs `mc alias set` and `mc mb` and
  nothing else — no `mc anonymous`, no CORS rules, no
  `MINIO_API_CORS_ALLOW_ORIGIN` in `.env.docker.example`, nothing under
  `infra/`. A cross-origin PUT carrying a `Content-Type` always preflights, so
  if the bucket states no allowed origin the upload cannot work from
  `taska.ozero.dev` no matter what this client does.
- **The host the browser is told to PUT to is a loopback address in every
  checked-in configuration.** `storage.public-url` defaults to
  `http://127.0.0.1:9000` and `.env.docker.example` repeats it;
  `StorageAutoConfiguration.s3Presigner` uses it as `endpointOverride`. The
  deployment's real `.env` is not in the repository, so whether production
  overrides it with a reachable host is unknown.

**The UI instead:** the panel distinguishes a blocked or unreachable PUT from an
HTTP failure the store returned. A preflight refusal surfaces as a `TypeError`
from `fetch` with **no status at all**, which is the signature to read; the
store's own status, when there is one, is carried in a shape of its own and
deliberately kept out of `ApiError.status`, because `src/api/errors.ts` reads
that field and would classify a store 403 as a gateway permission failure. The
mock plays the whole choreography without a network, so the feature is
exercisable before any of this is settled.

**Removed by:** a measurement, once the routes deploy — one upload attempt from
the deployed origin says more than any amount of reading. Raised on TAS-131.
**The routes have deployed** (`GET …/attachments` answered 401 without a token
on 2026-09-16), so the measurement is possible now, and it has not been taken.
At develop `1cfe4d7` nothing in the backend repository configures the bucket's
CORS yet (`docker-compose.yml:193-198`). The public URL *is* configured, but as
loopback (issue-service `application.yml:116`, `.env.docker.example:41`).

**The store underneath changed on 2026-09-27 and the two facts above did
not.** Backend hot-fix `ce99f04` (PR #167) replaced MinIO with RustFS
(`rustfs/rustfs:1.0.0-rc.6`) and renamed the variables from `MINIO_*` to
`STORAGE_*`. Read at develop `5a8d805a3ac3` for TAS-243: `rustfs-init` runs
`rc alias set` and two `rc mb` and nothing else, so there is still no CORS rule
anywhere in the repository, and `STORAGE_PUBLIC_URL` in `.env.docker.example`
is still `http://127.0.0.1:9000`. Nothing in this client names either store, so
the swap needs no code change here — but if the deployment had configured
bucket CORS by hand on MinIO, that setting does not move to a new store by
itself, so the upload leg is now unmeasured on a store nobody has ever measured
it on. The measurement this
entry asks for is still the removal.

### Closed by backend PR #147's head move: the over-size attachment 500 was a reading of an older head

- **Superseded at develop `d2d9a55d` (TAS-548, 2026-11-30, read in the code, not
  measured):** TAS-365 `e7b85fe0` removed `maximum` from `sizeBytes`, so the
  gateway's `@Max(2097152)` is gone. On classic an over-size file at leg 1 now
  reaches issue-service and gets storage-lib `validateFileParams`' **400**
  `OUT_OF_RANGE` with the service's sentence — `RestErrorMapper` keeps the
  `OUT_OF_RANGE` row, so it is not a 500 again. The client throws that code for
  its size refusal since TAS-548; type and empty file stay `INVALID_ARGUMENT`.
- **Closed 2026-09-16**, recorded in TAS-224. PR #147 shipped both conditions in
  this entry's `Removed by` line: `RestErrorMapper.java:12` maps `OUT_OF_RANGE` to
  400, and `CreateAttachmentUploadUrlRequestDto.sizeBytes` carries
  `maximum: 2097152`. Read at develop `1cfe4d7`, not probed:
  - an over-size file at `upload-url` fails the generated `@Max(2097152)` and
    answers **400** `INVALID_ARGUMENT` "Invalid request parameters" before
    issue-service, like its two siblings;
  - the confirm's re-measure answers **400** `OUT_OF_RANGE`.

  TAS-224 moved the status and code of the client's two synthesised refusals to
  those answers. The message stays the service's own sentence, and
  `RestTaskaApi` says so.
- **The 500 never reached a gateway, and this record kept it four days too
  long.** It was a reading of PR #147's older head `f53dca38`. The head
  `deeedbf`, committed 2026-09-09, already carried both the `RestErrorMapper`
  row and `maximum: 2097152`. The re-pin on 2026-09-12 (`3e40127`) updated the
  extract, which gained the `maximum`, but not the client's reading of it: the
  client still said the DTO had no `maximum`, and nobody read the Java. So the
  client went on faking a 500 until
  `api-contract-guard` read the merged Java on TAS-224. No gateway served these
  routes before the merge, so nobody ever met the 500.
- **The record below is kept as it stood before the merge.**

The three pre-flight refusals do not share a status, and the one a reader is
most likely to meet is the odd one.

- **disallowed type** — `validateFileParams` raises
  `DomainStatus.INVALID_ARGUMENT`, mapped to **400** with
  `code: "INVALID_ARGUMENT"`.
- **empty file** — never reaches `validateFileParams` at all. The generated DTO
  carries `@Min(1)` from the contract's `minimum: 1` and the gateway answers
  **400** `"Invalid request parameters"` in bean validation; behind it
  `GrpcRequestValidators.requirePositiveOrInvalidArgument` would answer the same
  code. `validateFileParams`'s own `sizeBytes <= 0` arm is dead code for this
  route.
- **over-size** — no `maximum` in the DTO and the value is positive, so both
  earlier guards pass and `validateFileParams` raises
  `DomainStatus.OUT_OF_RANGE`. `GrpcExceptionMapper` has an explicit
  `case OUT_OF_RANGE -> Status.OUT_OF_RANGE`, so the body's `code` is
  `"OUT_OF_RANGE"` — and `RestErrorMapper.mapGrpcCodeToHttpStatus` has **no
  `OUT_OF_RANGE` case**, so it falls to `default -> INTERNAL_SERVER_ERROR`.
  The reader gets **500** for a file that is one byte too large.

`common-lib`'s `DomainStatus` javadoc carries a mapping table that sends
`OUT_OF_RANGE` to 400, and an earlier version of the client comment cited it and
concluded the status was right. That table is documentation of intent in a
library the gateway does not consult; what the gateway executes is
`RestErrorMapper`, and it does not implement that row. A test pinned the false
conclusion. Both are corrected — the citation as much as the number, because
this file is built on the API layer's comments and a false entry in that record
does not age into a style preference.

**The UI instead:** the picker refuses an over-size file before a byte is sent,
so nobody meets the 500 through the product; and both implementations synthesise
the same code and status locally, so a caller cannot tell which one refused. The
same `OUT_OF_RANGE` arrives from leg three's re-measurement
(`validateAndGetUploadedObjectMetadata`), which is the path a file that grew
between the ticket and the upload would take.

**Removed by:** the backend adding the row to `RestErrorMapper`, or a `maximum`
to `sizeBytes` so the refusal happens in bean validation as a 400 like its two
siblings. Raised on TAS-131.

### The attachment limits are pinned from the backend's YAML, not from the contract

> **At develop `51aeb232` (TAS-556):** the upload link's lifetime is on the wire — `expiresInSeconds` (required; classic 900, native ≤ 300) — and the expired-link sentence reads it.

The contract stated neither until PR #147 merged, stated the ceiling from
develop `1cfe4d7` — `maximum: 2097152` on `CreateAttachmentUploadUrlRequestDto.sizeBytes`
— and **states neither again since develop `d2d9a55d`**: TAS-365 `e7b85fe0`
removed the `maximum`, and the field now says only «допустимый размер
проверяется по актуальной версии тарифа», which is the native profile, where
the limit is the plan's `max_attachment_bytes`. The classic profile the stand
runs is not described at all. `issue-service/src/main/resources/application.yml`
states both, unchanged at `d2d9a55d` (line 131 for the ceiling): a **2 MB** ceiling exactly (`2097152`), as a YAML literal with **no env
override** unlike every neighbouring storage property, and a **thirteen-entry
MIME allowlist** matched by exact string with no wildcards and no case folding.

The allowlist refuses more than a reader expects: no `.docx` or `.xlsx`, no GIF,
no SVG, no video or audio, nothing extensionless (browsers report
`application/octet-stream`), and a `.zip` that some Windows browsers report as
`application/x-zip-compressed` rather than the allowed `application/zip`.

The presigned URL also carries a **15-minute TTL whose clock starts at the first
leg**, and the `Content-Type` is part of the signed request, so the value sent on
the PUT must be byte-identical to the one sent to `upload-url` — no
normalisation, no added charset, no recomputing it from the extension.

**The UI instead:** all four are client constants with their provenance in the
comment. The picker states the ceiling and the accepted types *before* a file is
chosen rather than refusing one after; the ticket is requested when the file is
chosen rather than when the panel opens; and a 403 on the PUT is read as an
expired window rather than as a permission failure.

**Removed by:** the contract stating the classic limits (asked in TAS-549,
2026-11-30, from TAS-548), or a read that serves them per profile — the service's
values on classic, the plan's `max_attachment_bytes` on native. Until then each
constant is a snapshot of a YAML line and says so — the 2 MB becomes a lie the
moment that line changes, and nothing here would notice. **Half removed by PR
#147, re-opened by TAS-365 at `d2d9a55d`:** the ceiling was contract from
`1cfe4d7` to `a0499412` and is YAML only again; the allowlist and the TTL never
left the YAML. On native the ceiling is the plan's `max_attachment_bytes` and
the PUT link is signed for at most 300 s (`AttachmentUploadStore.java:91`,
`S3UploadObjects.presign`), not 15 minutes; the allowlist is the same YAML list
(`IssueApiConfiguration.java:79` → `AttachmentUploadStore.java:76`) and the
`Content-Type` must still match byte for byte. The window is asked as
`expiresInSeconds` on `upload-url` in TAS-549.

### `projectId` in the attachment paths is not an access check, and the mock is stricter

**Wording updated at develop `d2d9a55d` (TAS-548), behaviour on the stand
unchanged.** The gateway now forwards `projectId` on every attachment RPC and
`issueId` on download and delete, and `IssueAttachmentController`'s comment
says «Native RPC проверяет tenant и все идентификаторы REST-иерархии». Only the
native issue-service reads them. The legacy path the stand runs
(`AttachmentServiceImpl`, no diff in the window) still looks up by `issueId` or
`attachmentId` alone, so everything below still holds on classic. Removed by:
the stand switching to native (TAS-537).

Until `a0499412` the controller said so in its own comment — *«projectId в пути
используется только для REST-иерархии/читаемости URL и не участвует в
авторизации»* — and forwarded only `issueId` and `attachmentId`. The real gate is
a project-role check inside issue-service: upload and confirm are ADMIN+MEMBER,
list and download add VIEWER, and deleting **someone else's** attachment is
ADMIN only.

`MockTaskaStore` does scope by project, so a mismatched `(projectId, issueId)`
pair diverges: the mock answers NOT_FOUND, the gateway answers 200. Exactly the
shape already recorded for `getIssue`, and pinned by a test rather than left to
be rediscovered.

**`DELETE` is the exception, and in the more dangerous direction.** Because the
mock's delete resolves leniently (see the entry above), a mismatched pair there
is a silent 204 no-op rather than a NOT_FOUND — while the gateway, which ignores
the path segment entirely, performs a real delete. So on that one route the mock
does *less* than the server rather than more.

**Two more places the mock is looser than the gateway, both on reads.**
`ProjectRoleChecker.validateAccess` refuses a non-member with
`PERMISSION_DENIED "Access denied"` **before** it maps a role or consults
`allowedRoles` at all — so `listAttachments` and `getAttachmentDownloadUrl`
answer **403** to a non-member no matter that `view-attachment-roles` contains
`VIEWER`. The mock membership-checks neither, following the convention its
other project-scoped reads keep: `getIssue` checks that the issue belongs to the
named project and nothing about the caller (`TaskaApi.getIssue`'s own comment).
And no seeded member
holds `VIEWER` at all — the seed assigns `ADMIN` to the first member and
`MEMBER` to the rest — so the upload gate is exercised against a *non-member
standing in for* a VIEWER rather than against the role it names.

**Attachment list order was the mock's invention** (closed by contract in
TAS-265 — see the end of this paragraph).
`IssueAttachmentRepository.findAllByIssueIdAndDeletedAtIsNull` is a derived query
with no `ORDER BY` and the contract promises nothing, so the gateway's order is
physical-row order and can change under a `VACUUM`. The mock sorts by
`createdAt` ascending. Same shape as the search ordering recorded
above. **Read again at develop `1cfe4d7`, the order is looser than that.**
`listAttachments` presigns each row with `flatMap`
(`AttachmentServiceImpl.java:79-83`), so rows come back in the order their HEAD
requests complete, and two identical reads can differ. **Closed by contract
2026-10-19:** backend PR #200 (develop `398285c`) states «createdAt asc, id asc»
for attachments and presigns with `flatMapSequential`, so the read keeps the
repository's order; the mock's ascending `createdAt` is now the contract's. Not recorded until now,
either: one missing object fails the HEAD, and the **whole list** answers 404.
That is the same shape as the member read's avatar failure (TAS-225).

**The UI instead:** nothing — no screen constructs a mismatched pair, and a
non-member never reaches the board at all, because the project read refuses
first and lands them on the not-found screen. **Removed by:** nothing for the
path segment; the read gaps by the mock membership-checking these two routes,
which would cost the read-only seed the section currently demonstrates.

### `listAttachments` mints a presigned download URL per row and the gateway throws it away

`AttachmentServiceImpl.listAttachments` builds a presigned URL for every
attachment it returns. `IssueAttachmentMapper.toIssueAttachmentDto` reads eight
of the ten proto fields and discards `url` and `object_key`. So the list read
costs one `headObject` plus one presign per row for a value no client ever sees,
and the separate `download-url` call is required anyway.

**Since backend TAS-214 (develop `60d62ee`) the same presigning runs on every
`GET /issues/{issueId}`**, because the details read embeds the attachments, and
the gateway still drops `url` (`AttachmentResponse` field 10). Since TAS-246
that read is the issue panel's only read, so every panel open and every refetch
after a write pays one `headObject` and one presign per attachment. The cost
the list route used to pay only when the attachments section mounted is now
paid on every open. One object missing from storage also fails the whole
attachments part, which the reader then sees as "No attachments yet" (see "GET
/issues/{issueId}: a failed part arrives as [] and an unnamed person as a blank
or absent displayName"). Read at `60d62ee`, not measured. The candidate ask is
A4 of `docs/ai/reviews/TAS-246-contract-r1.md`: map `url` to a `downloadUrl` so
the client can skip `download-url`, or stop presigning on list paths, and in
either case stop one missing object failing the part (`BACKLOG.md`, "Left by
TAS-246").

**The UI instead:** call `download-url` when the reader asks for the file, which
is what the contract describes. **Removed by:** the backend either surfacing the
URL it already computes or not computing it. Raised on TAS-131; a backend
efficiency defect, not a client compensation. TAS-131 is `Done` with this
unchanged at `1cfe4d7` (`IssueAttachmentMapper.java:36-49`), so it is owned by
nothing but `BACKLOG.md` for now.

### `sortableColumns` and `filterableColumns` are empty for `auth.users`, which decides a section's controls

- **Endpoint:** `GET /api/v1/readonly/auth/users`.
- **Observed 2026-08-25**, GLOBAL_ADMIN token, deployed gateway: **200**, with
  `meta.columns = [id, login, global_role, email, display_name, status,
  created_at, updated_at]`, **none of them flagged sensitive**,
  `primaryKey: id (uuid)`, rows under `data` and the usual `pagination` — and
  `meta.filterableColumns` and `meta.sortableColumns` **both empty**.
- **The UI instead:** the Users section (TAS-186) offers no filter chip and no
  sortable header at all. This is not a simplification: the Data section
  already reads both lists and hides what they omit, and offering either
  control here would put a request on the wire the gateway refuses. Page is the
  section's only view state and it stays in the URL.
- **Not a divergence from the contract**, which says nothing about which
  columns a table will serve — it is a measurement that decided a design, and
  it is recorded so the next reader does not add a sort header and wonder why
  it 400s.
- **Removal:** if a future catalog marks columns on this table, the section can
  grow the controls the Data section already has. Nothing has to be removed
  first.


### Closed by TAS-382 (backend PR #208, merged and deployed 2026-10-22 as `594f637`): the workflow routes were not deployed, and the mock's default workflow ran ahead of the stand

- **Endpoints:** `GET`/`POST /api/v1/projects/{projectId}/workflows`,
  `POST …/workflows/{workflowId}/statuses`, `POST …/workflows/{workflowId}/transitions`
  — in `docs/contract/openapi.yml` since develop `594f63791565`.
- **Was, 2026-10-21, no token:** the list and the status add answered the
  static-resource 404 (`77aa41cc-819e-4537-a0e4-1b31af169eb9`,
  `b590752a-5707-4922-a224-f89a040a1635`). The stand's default workflow had three
  transitions; the mock carried #208's six from TAS-382, and before that an invented
  IN_PROGRESS→TODO "Move to To Do" (25) with no entry here.
- **Closed, 2026-10-22 08:04Z after deploy-stage went green:** without a token, a
  valid UUID on the list answers **401** (`92bb4e7a-660a-4797-94a7-988c2534083c`)
  and on the status add **401** (`0c1c2a53-a71b-49cf-b2d8-0edc700fbdd2`); a bad
  UUID answers 400 (`90861a39-be70-448c-809a-671de71e4cb2`) — routes mapped. With a
  token (GET only), project API: the list answers **200** with one entry, "Default
  workflow", `shared: true`, TASK/BUG/STORY, statuses 10/20/30 and transitions
  Start Progress 10, Complete 20, Reopen 30, Stop Progress 40, Close 50, Back to To
  Do 60 (`1c2edc96-0ddf-4732-92b0-76b806d3caf0`); the context answers 200 with those
  six transitions on all three types (`185be0ce-f7ab-4da7-b6b7-19600a84d971`) — so
  migration 0001 ran (its HALT precondition did not fire) and the mock now matches
  the stand.
- **What stays:** the "not on this gateway yet" state remains the ordinary handling
  of an undeployed route. The other two #208 entries below stay open — neither was
  fixed in #208.

### Closed by TAS-416 — adding a status or a transition answered the workflow without its hidden transitions

- **Endpoints:** `POST …/workflows/{workflowId}/statuses` and `…/transitions`
  (#208 at `9a04e99`, merged unchanged as `594f637`), and the create
  `POST …/workflows`.
- **What it was (read in code, never measured):** the 201 was built from
  `findVisibleByWorkflowId` (`WorkflowEditService.java:184`), so a hidden
  transition just added was missing from its own answer, and the create 201 was
  the bare `WorkflowResponseDto` in request order. The UI read no write answer
  into the screen and re-read the list after every write. Compensation: none.
- **What closed it:** backend PR #225 (TAS-384, develop `6ba4ed6`, deployed
  2026-10-26). `GrpcWorkflowServiceAdapter` passes the create and both adds
  through `WorkflowMutationResponse.enrich`, which re-reads
  `findByWorkflowIdOrderBySortOrderAsc` (hidden transitions included) and answers
  `ProjectWorkflowDto` with the issue types and `shared: false` — the shape the
  six new edit and delete routes answer too. Read in code at `6ba4ed6` by
  `release-reviewer` on TAS-416; not measured with a token. Since TAS-416 the
  dialog puts the answer of an edit, Add status and Add transition straight into
  the list cache; create and workflow delete still re-read the list, because
  their answer does not describe the types that moved.
- **What is still owed here:** nothing.

### Closed by TAS-532 (2026-11-17): A workflow with no status or no visible transition makes the project context 404

- **Closed:** backend [TAS-383](https://jira.ozero.dev/browse/TAS-383), PR #272
  (merged 2026-11-09, on the stand with develop `e35e143e` since 2026-11-12).
  `WorkflowCreationValidator` now requires statuses, a `TODO` status and a visible
  transition; empty workflow lists are read without NOT_FOUND; a type whose
  workflow cannot be read is left out of `workflows` and the context still answers
  200 (`openapi.yml` at `e35e143e`, `getProjectContext`). Read in the PR and the
  contract, not measured. The UI already takes a type with no entry in `workflows`
  without failing — `workflowFor` answers `undefined` and the type list comes from the
  registry. Since backend TAS-533 (`d6eb264`, in `a0499412`) only a NOT_FOUND workflow is
  left out and a failed read fails the context, so a missing entry means «no workflow»
  («The project context drops a type whose workflow read failed», closed by TAS-540). The copy-only create stays as the default.

- **Endpoints:** `POST /api/v1/projects/{projectId}/workflows`, and through it
  `GET /api/v1/projects/{projectId}/context` (#208 at `9a04e99`, merged unchanged as
  `594f637`).
- **Read in code, not measured:** the create validator checks no minimum
  (`WorkflowCreationValidator.java:35`) — a workflow with no status or no visible
  transition is accepted. `GetWorkflowForProject` then answers NOT_FOUND
  (`WorkflowServiceImpl.java:45-51`), which fails the whole context, and the
  board shows "not found" to every member. A workflow without a `TODO` status is
  accepted too, but that does **not** 404 anything: issue-service creates new
  issues in `TODO` (`IssueServiceImpl.java:69`), so new issues of those types land
  in Other statuses on the board — what #208's own yml says.
- **The UI instead:** Create workflow sends only a verbatim copy of the shared
  workflow the chosen types run on now — statuses and transitions, hidden ones
  included — and offers no way to edit that copy before it is sent. Statuses and
  transitions are added afterwards through the add routes, which re-validate the
  whole workflow. `api-contract-guard` ruled the copy a UI default, not a
  compensation: it reads the list already on screen, adds no request, and the
  form says it is a copy. **Compensation: none.** Any other client can still
  send the empty body. Since TAS-416 (backend #225) the copy can be edited and
  pruned after creation too; every edit and delete re-validates the whole
  workflow and refuses to leave it without `TODO` or a visible transition, but
  the create route itself still checks no minimum at `6ba4ed6`.
- **Removal:** [TAS-383](https://jira.ozero.dev/browse/TAS-383) (filed 2026-10-22,
  High): the validator requiring a status and a visible transition, the context
  tolerating empty lists, and one type's failed workflow no longer failing the
  whole context. (Requiring the `TODO` key as well was asked on
  TAS-381 for the Other-statuses effect; it is not part of this entry.) Blocking remark on TAS-381
  (comment, 2026-10-21). The copy-only create stays as the default either way.

### Closed by TAS-417 (2026-10-26): Workflow deletes: the "issues would be left" refusal is told only by `details`, whose way to the gateway is unmeasured

- **Closed:** backend TAS-427 gives the refusal `details.reason = WORKFLOW_ISSUES_UNMAPPED` with `issueCount`, `statusKeys` and `targetStatusKeys`, and carries it to the gateway (`WorkflowMigrationErrorIntegrationTest`); the dialog keys on the reason and takes the targets from the server. Code and test, not measured — a stand probe (a status delete with one issue in it) is still advisable.

- **Endpoints:** `DELETE /api/v1/projects/{projectId}/workflows/{workflowId}/statuses/{statusId}`
  and `DELETE /api/v1/projects/{projectId}/workflows/{workflowId}` (backend #225, develop
  `6ba4ed6`); the contract's silence covers all six TAS-384 routes.
- **Read in code, not measured (no token):** issue-service refuses a migration that would leave
  issues behind with `FAILED_PRECONDITION` "Workflow statuses have N issues; supply a target
  status mapping" and `details {issueCount, statusKeys}` as strings
  (`WorkflowIssueMigrationService.java:67`), in gRPC trailers. workflow-service does not catch the
  migrate call's error (`WorkflowMutationService.java:113`, `:144`) and `GrpcExceptionHandler`
  passes it on; whether the keys reach `RestErrorResponse.details` is not measured. By `code` alone
  the refusal cannot be told from the other `FAILED_PRECONDITION`s of the same routes ("Default
  workflow is missing", "Default workflow is not usable", "Workflow is shared with another
  project…"). The contract states only `200` and `default` for the six routes: not the ADMIN
  requirement, not 409 `ABORTED` against `ALREADY_EXISTS`, not the `details` keys. The 5000-issue
  limit is `RESOURCE_EXHAUSTED`, which the gateway answers as 429.
- **The UI instead:** the move step (status) and the mapping step (workflow) appear only for a
  `FAILED_PRECONDITION` (not `PROJECT_ARCHIVED`) carrying `details.issueCount` or
  `details.statusKeys`; the message is never read. Without `details` the refusal is an ordinary
  one in the server's words with its request id, so issues cannot be moved from the UI — honest,
  not guessed (`api-contract-guard`, TAS-416). The mapping targets are the statuses both workflows
  have, from the list already on screen; when the list has no shared default (every type has its
  own workflow), the workflow's other statuses are offered with a line saying the server accepts
  only ones both workflows have. The server validates them either way. `ABORTED` and `ALREADY_EXISTS`
  are told apart by `code`. The mock always sends the `details`, so mock mode always shows the
  steps. **Compensation: none.**
- **Removal:** [TAS-427](https://jira.ozero.dev/browse/TAS-427) — `details.reason`
  `WORKFLOW_ISSUES_UNMAPPED` with `targetStatusKeys`, decoded by workflow-service into its own
  refusal so the keys take one hop to the gateway, an integration test, and the six routes'
  refusals in the contract. Or a stand probe that shows the keys arriving today (a status delete
  with one issue in it), which would make this entry a documentation gap only.

### Closed by TAS-417 (2026-10-26): The gateway does not enforce the workflow edit DTOs' bounds the contract states

- **Closed:** the gateway enforces the edit DTOs' bounds before the role (backend TAS-427, `WorkflowMutationControllerTest.dtoBoundariesAreRejectedAtGatewayWithInvalidArgument`); the mock refuses the same bodies with «Invalid request parameters» before the role.

- **Endpoints:** the four TAS-384 bodies — `PatchWorkflowRequestDto`,
  `PatchWorkflowStatusRequestDto`, `PatchWorkflowTransitionRequestDto`,
  `DeleteProjectWorkflowRequestDto` (backend #225, `6ba4ed6`).
- **Read in code, not measured:** the contract gives `name` 1..100, `sortOrder` ≥ 0 and
  `version` ≥ 1, but `api-gateway/pom.xml` maps the four DTOs to hand-written classes with no
  constraints (null rejection, exact integers and unknown-field rejection only). A body `version`
  below 1 is refused by workflow-service ("version must be positive") before the role check; a
  blank or long name or a negative `sortOrder` by the validator ("Workflow update failed: …") only
  after role, 404 and version. Same 400, different message and order than a gateway check.
- **The UI instead:** never sends such values (names are trimmed and required, positions come
  from free numbers, `version` is omitted when unknown). The mock plays the server's order since
  TAS-416's review (`api-contract-guard` B2). **Compensation: none.**
- **Removal:** [TAS-427](https://jira.ozero.dev/browse/TAS-427) (constraints on the DTOs, or the
  bounds dropped from the contract).

---

## Closed

Entries are closed **in place**, by re-heading them `### Closed by TAS-…` and
rewriting the body in the past tense with the observation that closed them. That
keeps the history next to the compensation it explains, which is the whole point
of the file — a closed entry is how the next agent learns the endpoint's shape
without re-deriving it.

So this section stays empty by design. To find what is still live, read the
headings: anything not starting with "Closed" is open.

A closed entry ends with **What is still owed here** rather than **Removal** —
"removal" names work that has to happen, and under a closed heading that reads
as an instruction to redo what is already done. If nothing is owed, the entry
ends on its last observation and carries neither label.
