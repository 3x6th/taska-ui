# The B2B target contract

`b2b-openapi.yaml` and `contracts.md` are vendored from the backend's
`docs/b2b/contracts/` — the analysis package TAS-268 finished on 2026-11-03. They
describe companies (tenants), memberships, invitations, per-tab tenant sessions,
billing and the GLOBAL_ADMIN surface **as the backend intends to build them**.
Pinned at develop `13e240d2` (2026-12-10, re-pinned by TAS-564). At that commit
thirty-eight of its 88 operations are on the gateway and in its `openapi.yml`:
`listTenants`, `getTenant`, `renameTenant` (TAS-338, TAS-333), `pauseTenant`,
`resumeTenant`, `setPlatformBlock` (TAS-480), `getTenantCapabilities`
(TAS-497), `createTenantPersonalToken` (TAS-542) and the fifteen the gateway
added between `d2d9a55d` and `51aeb232` (TAS-536, TAS-543, TAS-327, TAS-459) —
`createTenant`, `getTenantOperation`, `createTenantSession`,
`refreshWebSession`, `revokeTenantSession`, `listTenantMembers`,
`transferTenantOwnership`, `listBillingPlans`, `getSubscription`,
`getEntitlement`, `getProjectTaskQuota`, `requestPasswordRecovery`,
`completePasswordRecovery`, `deleteProjectIrreversibly` and
`approveTenantOAuthGrant` (TAS-543); the six account routes added between
`51aeb232` and `270ac16d` — `requestAccountEmailChange`,
`confirmAccountEmailChange`, `resendAccountEmailChange` (TAS-479),
`getAccountDeletionPrerequisites`, `createAccountDeletionChallenge` and
`deleteAccount` (TAS-461); and the nine added between `55021b13` and
`13e240d2` — the invitation family `createTenantInvitation`,
`listTenantInvitations`, `resendTenantInvitation`, `revokeTenantInvitation`,
`previewTenantInvitation`, `acceptTenantInvitation` (TAS-335, TAS-336,
TAS-339) and the native sign-in `startWebSession` with its administrator
second factor `verifyAdminMfa` and `resendAdminMfa` (TAS-328). Six more company
routes are in the gateway's `TenantManagementController` but not in its
`openapi.yml` (`docs/ai/API-DIVERGENCE.md` «TAS-556»). The rest is not on the gateway.
The gateway's `revokeConnectedAppWithoutTenant` (TAS-558, at `55021b13`) has no
blueprint counterpart.

They are here for the same reason `docs/contract/pending/` exists: the frontend
is asked to be ready before the backend, and a read-only reviewer can only audit
"this matches the target" against a version that is in the repository, pinned by
commit.

## What they are not

- **Not the gateway contract.** `docs/contract/openapi.yml` outranks them. When a
  route here arrives in the gateway contract, the gateway's version is the truth;
  a disagreement is this copy being out of date, not the gateway being wrong.
- **Not served, mostly.** On the stand every route here except the seven above
  is a 404 "No static resource" (createTenant a 405: its path is mapped for the
  list's GET), and those seven need the B2B session
  credentials (`WEB_GLOBAL` for the list, a `WEB_TENANT` bound to the company
  for getTenant, the commands and capabilities, a `GLOBAL_ADMIN`'s `WEB_GLOBAL`
  for setPlatformBlock) that no REST route issues yet (TAS-536). Today's sign-in token
  reaches the gateway and gets 503 `UNAVAILABLE`: the trusted RPC context is off
  on the stand (2026-11-20; `docs/ai/API-DIVERGENCE.md` «TAS-537»). Work built against them runs on the mock behind a build flag, and
  each gap is an entry in `docs/ai/API-DIVERGENCE.md` naming the backend story
  that removes it.
- **Not frozen.** The backend edits these files as implementation PRs land
  (TAS-310 and TAS-311 both did, the day the package merged). `npm run
  contract:pins` reports when develop's copy has moved past the pin.

## How they are refreshed

Copy both files from the backend at the new develop commit, keep the header,
update its `Backend commit:` line, and re-read the stories written against the
old pin. `contracts.md` is the backend's `contracts/README.md` unchanged; its
relative links point into the backend repository.
