# The B2B target contract

`b2b-openapi.yaml` and `contracts.md` are vendored from the backend's
`docs/b2b/contracts/` — the analysis package TAS-268 finished on 2026-11-03. They
describe companies (tenants), memberships, invitations, per-tab tenant sessions,
billing and the GLOBAL_ADMIN surface **as the backend intends to build them**.
Pinned at develop `38459ba2` (2026-12-14, re-pinned by TAS-592). At that
commit eighty-five of its 90 operations are on the gateway and in its
`openapi.yml`; the five that are not are `changeAccountPassword`,
`createPlanVersion`, `publishPlanVersion`, `listPlatformFlags` and
`updatePlatformFlag`. How they arrived:

- by `13e240d2` (TAS-564), thirty-eight: `listTenants`, `getTenant`,
  `renameTenant` (TAS-338, TAS-333), `pauseTenant`, `resumeTenant`,
  `setPlatformBlock` (TAS-480), `getTenantCapabilities` (TAS-497),
  `createTenantPersonalToken` (TAS-542); the fifteen of TAS-536, TAS-543,
  TAS-327 and TAS-459 — `createTenant`, `getTenantOperation`,
  `createTenantSession`, `refreshWebSession`, `revokeTenantSession`,
  `listTenantMembers`, `transferTenantOwnership`, `listBillingPlans`,
  `getSubscription`, `getEntitlement`, `getProjectTaskQuota`,
  `requestPasswordRecovery`, `completePasswordRecovery`,
  `deleteProjectIrreversibly`, `approveTenantOAuthGrant`; the six account
  routes of TAS-479 and TAS-461 — `requestAccountEmailChange`,
  `confirmAccountEmailChange`, `resendAccountEmailChange`,
  `getAccountDeletionPrerequisites`, `createAccountDeletionChallenge`,
  `deleteAccount`; the invitation family of TAS-335, TAS-336 and TAS-339 —
  `createTenantInvitation`, `listTenantInvitations`, `resendTenantInvitation`,
  `revokeTenantInvitation`, `previewTenantInvitation`,
  `acceptTenantInvitation`; and the native sign-in `startWebSession` with
  `verifyAdminMfa` and `resendAdminMfa` (TAS-328);
- between `13e240d2` and `38459ba2` (TAS-592), forty-seven more. MVP FREE,
  built by the frontend: `revokeWebSession` (TAS-566), the six company routes
  TAS-573 published from `TenantManagementController` — `cancelTenantCreation`,
  `leaveTenant`, `removeTenantMember`, `setTenantMemberRole`,
  `setTenantMemberState`, `getTenantQuotas` — and the export routes
  `createTenantExport`, `getTenantExport`, `downloadTenantExport` (TAS-372).
  On the gateway, not built in TAS-592, each with its own frontend story:
  `createTenantDeletionChallenge` and `deleteTenant` (TAS-506),
  `listAdministrativeTenants` (TAS-521), `getGlobalAccount`,
  `changeGlobalAccount`, `adminDeleteAccount` (TAS-530),
  `listAdminIntegrationGrants`, `createAdminIntegrationGrant`,
  `replaceAdminIntegrationGrant`, `revokeAdminIntegrationGrant` (TAS-511).
  Billing, deliberately not built (paid, out of MVP FREE): the remaining
  twenty-seven, listed with the gateway-only billing profile pair in
  `docs/ai/API-DIVERGENCE.md` «TAS-592».

The gateway also has operations with no blueprint counterpart, among them
`revokeConnectedAppWithoutTenant` (TAS-558), `listTenantActivity`, the
administrator's avatar upload (`createAdminAvatarUploadUrl`,
`confirmAdminAvatarUpload`) and the billing profile
(`getBillingProfile`, `putBillingProfile`).

They are here for the same reason `docs/contract/pending/` exists: the frontend
is asked to be ready before the backend, and a read-only reviewer can only audit
"this matches the target" against a version that is in the repository, pinned by
commit.

## What they are not

- **Not the gateway contract.** `docs/contract/openapi.yml` outranks them. When a
  route here arrives in the gateway contract, the gateway's version is the truth;
  a disagreement is this copy being out of date, not the gateway being wrong.
- **Not served on the stand yet.** The stand runs classic until TAS-561 moves
  it to native companies; until then the company routes need B2B session
  credentials the stand does not issue, and the trusted RPC context is off
  (`docs/ai/API-DIVERGENCE.md` «TAS-537»). The companies build is behind
  `VITE_TASKA_TENANTS` and runs on the mock; the flag and Taska Admin's web
  session switch on in one step with the stand, then the two-company probe of
  TAS-537 measures what this file only states. Each gap is an entry in
  `docs/ai/API-DIVERGENCE.md` naming the backend story that removes it.
- **Not frozen.** The backend edits these files as implementation PRs land
  (TAS-310 and TAS-311 both did, the day the package merged). `npm run
  contract:pins` reports when develop's copy has moved past the pin.

## How they are refreshed

Copy both files from the backend at the new develop commit, keep the header,
update its `Backend commit:` line, and re-read the stories written against the
old pin. `contracts.md` is the backend's `contracts/README.md` unchanged; its
relative links point into the backend repository.
