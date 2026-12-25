import type { DeleteTenantBody, DeleteTenantOptions, TenantDeletionChallenge } from "./tenantDeletion";
import type {
  FinanceCollection,
  FinanceCommand,
  FinanceInvoice,
  FinancePage,
  FinanceQuery,
  FinanceResult,
  FinanceRows,
} from "./adminFinance";
import type { AdminCursorPage, AdminGrant, AdminGrantCreated, AdminGrantPage, AdminGrantRequest } from "./adminGrants";
import type { ApprovedOAuthGrant } from "../lib/connectRequest";
import type { ManagementQuery, ManagementPage, ManagementCommand, ManagementResult } from "./adminManagement";
import type { AccessTokenScopes } from "./accessTokens";
import type {
  AutopayConsentResult,
  ChangePlanInput,
  Checkout,
  CompanyDurations,
  InvoiceDetail,
  InvoiceDocument,
  InvoicePage,
  PlanChange,
  DisputePage,
  RefundPage,
  FullRefundInput,
  ListRefundParams,
  Refund,
  ReturnTarget,
} from "./billing";
import type { BillingBuyer, BillingProfile } from "./billingProfile";
import type { DeliveryAcknowledgement, EmailChangeChallenge } from "./accountCredentials";
import type { AdminMfaChallenge } from "./adminMfa";
import type {
  AccountDeletionChallenge,
  AccountDeletionOperation,
  DeleteAccountOptions,
  DeletionChannelName,
  DeletionPrerequisites,
} from "./accountDeletion";
import type { CreateExportInput, DownloadExportOptions, Export } from "./tenantExports";
import type {
  CreateTenantInput,
  CreateTenantResult,
  ListBillingPlansParams,
  ListTenantsParams,
  PlanVersionPage,
  Subscription,
  Entitlement,
  Tenant,
  TenantOperation,
  TenantPage,
} from "./tenants";
import type {
  CreateInvitationInput,
  Invitation,
  InvitationPage,
  KnownMembershipRole,
  ListCompanyPageParams,
  ListInvitationPageParams,
  Membership,
  MembershipPage,
  ProjectTaskQuota,
  QuotaSnapshot,
} from "./tenantMembers";
import type { ProjectList } from "./projectList";
import type { CompanyActivityPage, ListTenantActivityParams } from "./tenantActivity";
import type { AcceptTenantInvitationInput, TenantInvitationAcceptance, TenantInvitationPreview } from "./tenantInvitations";
import type {
  AccessTokenList,
  ConnectedApps,
  AdminCatalog,
  AdminRow,
  AdminRowQuery,
  AdminRows,
  AdminRowsQuery,
  AuditEntries,
  AuditEntriesQuery,
  AuthMethods,
  AttachmentDownloadUrl,
  AttachmentUploadTicket,
  AvatarUploadTicket,
  Board,
  BoardColumnPage,
  CreatedProjectIssueType,
  DateOnly,
  DirectoryPage,
  Issue,
  IssueAttachment,
  IssueComment,
  EnumDictionaries,
  IssueLink,
  IssueLinkTypeCode,
  IssuePriorityCode,
  IssueSearchHit,
  IssueStatusKey,
  IssueTypeCode,
  IssueWatchers,
  IssueWorklog,
  IssueWorklogPage,
  IssueDetailsWithHistory,
  IssuedAccessToken,
  InvitationPreview,
  InvitationResult,
  Label,
  Notification,
  NotificationPage,
  NotificationPreferences,
  NotificationPreferencesPatch,
  OAuthExchangeResult,
  OAuthProvider,
  OutboxRetryResult,
  Page,
  ProblematicOutboxSummary,
  Project,
  ProjectContext,
  ProjectIssueType,
  IssueTypeColor,
  IssueTypeIcon,
  IssueTypeShape,
  ProjectLabel,
  ProjectMember,
  ProjectMembership,
  ProjectMemberWriteResult,
  ProjectRole,
  ProjectStats,
  ProjectWorkflowEntry,
  ProjectWorkflowList,
  TelegramLink,
  UnwatchIssueResult,
  User,
  UserAvatar,
  UserDisplayNameChange,
  UserStatusChange,
  WatchIssueResult,
} from "../domain/types";

export interface LoginInput {
  email: string;
  password: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AcceptInvitationInput {
  token: string;
  newPassword: string;
  /**
   * The name the account is activated with (TAS-425). Optional on the wire —
   * left out, the invited name stays — and always sent by the invite form,
   * trimmed (DESIGN.md §4.27). The gateway normalises it before anything else
   * in the body is looked at, so a name it refuses does not spend the link.
   */
  displayName?: string;
}

/**
 * `POST /auth/signup` — `SignupRequestDto` (backend TAS-423). Both required;
 * the server trims and lower-cases the address and normalises the name by the
 * shared display-name rule (src/lib/displayName.ts).
 */
export interface SignupInput {
  email: string;
  displayName: string;
}

/** `POST /auth/oauth/signup` — `OAuthSignupRequestDto` (backend TAS-424): the name step's one write. */
export interface OAuthSignupInput {
  signupToken: string;
  displayName: string;
}

/**
 * `GET /users` — the people directory (backend #204, TAS-204). `page` is
 * zero-based, 0–1000; `pageSize` 1–50, the server's default 20.
 */
export interface SearchUsersParams {
  /**
   * Callers trim it and never pass fewer than `DIRECTORY_QUERY_MIN_CODE_POINTS`
   * code points. Rest also refuses one on the client, after trimming, without
   * a request; the mock answers as the server would — the gateway's binding on
   * the raw value, then auth-service on the trimmed one.
   */
  query: string;
  page?: number;
  pageSize?: number;
}

/**
 * `POST /auth/invitations` — `InvitationRequestDto`. The server trims and
 * lower-cases `email`; `displayName` is used only when the call creates the
 * account, and a blank one becomes the part of the email before `@`. `resend`
 * asks for a new link even while the current one still works, which revokes
 * the current one.
 */
export interface InviteUserInput {
  email: string;
  displayName?: string;
  resend?: boolean;
}

/**
 * The shortest people-directory query, in **code points** after trimming —
 * auth-service's own rule (`UserDirectoryService.search`: `strip()`, then
 * `codePointCount`), and the contract's `minLength: 3`. The two are not one
 * check: the gateway binds the raw query and refuses one under three UTF-16
 * characters before sign-in, "Invalid request parameters"; auth-service then
 * refuses a trimmed one under three code points in its own sentence
 * (`DIRECTORY_QUERY_REFUSAL_MESSAGE`). So "  ab " passes the first and fails
 * the second. The rest leg trims and counts code points before the request,
 * which spends neither.
 */
export const DIRECTORY_QUERY_MIN_CODE_POINTS = 3;

/** `maxLength: 100` on the query — the field's own cap, so the gateway's is never met. */
export const DIRECTORY_QUERY_MAX_LENGTH = 100;

/**
 * auth-service's refusal of a directory query out of range (backend #204,
 * `UserDirectoryService.search`), and what the rest leg throws for a query it
 * will not send. Reproduced rather than reworded because, unlike issue search's
 * `SEARCH_QUERY_TOO_SHORT_MESSAGE`, the server really does answer it — for a
 * query whose raw length passes the gateway and whose trimmed one does not.
 */
export const DIRECTORY_QUERY_REFUSAL_MESSAGE = "Query must contain 3-100 characters, page 0-1000 and pageSize 1-50";

/** A query's length the way auth-service measures it: trimmed, in code points. */
export function directoryQueryLength(query: string): number {
  return [...query.trim()].length;
}

/** `maxLength` of `InvitationRequestDto.email` and `.displayName` — the form's caps. */
export const INVITE_EMAIL_MAX_LENGTH = 320;
export const INVITE_DISPLAY_NAME_MAX_LENGTH = 128;

/**
 * `CreateProjectRequestDto`. `description` and `color` came with backend PR
 * #155 (TAS-145), merged and deployed, and both are optional. A blank or
 * whitespace-only description is stored as `null` (PR #155 as merged).
 *
 * A project that is to stay on its computed colour is created without one,
 * which is why the create form offers "Automatic" and omits the field for it
 * rather than sending the computed value. It is not the only way back to a
 * computed colour — `PATCH` clears one with an explicit `null` (see
 * `UpdateProjectInput`) — but sending the computed value would still be wrong:
 * it would store a colour the reader never chose, and the badge would stop
 * following the key.
 */
export interface CreateProjectInput {
  projectKey: string;
  name: string;
  /** 0–2000 characters. Omitted rather than sent blank when nothing was typed. */
  description?: string;
  /** `^#[0-9A-Fa-f]{6}$`. Omitted for a project that should compute its own. */
  color?: string;
}

/**
 * `UpdateProjectRequestDto` — every field optional, PATCH semantics: a field
 * that is not here is not changed.
 *
 * `projectKey` is deliberately absent and cannot be added: the route's own
 * description says "project_key через этот эндпоинт изменить нельзя", and the
 * key is the prefix of every `issueKey` in the project, so changing it would
 * rewrite every issue's identity.
 *
 * Three spellings per string field — read out of backend PR #155 as merged,
 * where the gateway parses the body by hand in `ProjectController` to tell an
 * explicit `null` from an absent key:
 *
 * - **absent** (`undefined` here, the key not on the wire) — keep;
 * - **`null`** — clear: `description` and `color` go back to `null`, and a
 *   project without a colour is coloured from its key again (TAS-171);
 * - **a string** — set. A blank or whitespace-only `description` is stored as
 *   `null`, the same clear; the UI sends `null` itself. `color: ""` is a
 *   **400**: the schema's `^#[0-9A-Fa-f]{6}$` rejects it.
 *
 * `name` takes no `null`: `name: null` is a 400 "Invalid request parameters",
 * and so is a blank name — and so is an unknown or immutable key, or a value
 * that is not a string. `{}` is a 200 that changes nothing.
 */
export interface UpdateProjectInput {
  /** 1–255 characters. A blank name is a 400, not a clear — and so is `null`, which is why the type has none. */
  name?: string;
  /** `null` clears. A blank string is stored as `null` too. */
  description?: string | null;
  /** `null` clears, back to the colour computed from the key. `""` is a 400. */
  color?: string | null;
}

export interface ListIssuesParams {
  status?: IssueStatusKey;
  assigneeId?: string;
  /** `labelId` on the wire: the issues carrying this label, filtered by the server. */
  labelId?: string;
  page?: number;
  pageSize?: number;
}

/**
 * Everything `GET /projects/{projectId}/board` takes since backend #205
 * (TAS-213): six filters, every one optional and all ANDed by the server.
 *
 * Without `issueType` the board is about every type of the project's registry
 * together (see `Board`); with it, about that one type — its own workflow's
 * columns, and a key the registry does not hold answers an empty board with no
 * columns. `assigneeId`, `labelId` and `priority` narrow the issues and never
 * the columns. `query` is a literal, case-insensitive substring over the key,
 * the summary and the description, `minLength: 1` in the contract: it is sent
 * as given, and the gateway refuses an empty one — the board screen trims it
 * and leaves a blank one out (DESIGN.md §5.4). Every filter is applied before
 * the cap, so the counts are of matching issues.
 *
 * `pageSizePerColumn` (backend TAS-392): 1–200, 50 when not sent — the board
 * screen always sends 200. Each column and the unplaced bucket carry at most
 * that many issues, with `totalCount` and `hasMore`.
 *
 * `includeDone` filters **issues, not columns**: omitted or `false`, the
 * issues whose status the workflow of their own type files under the `DONE`
 * category are left out while the columns stay. The board screen always sends
 * `true` (TAS-202): `false` would empty every done column of a board that is
 * meant to be complete. `false` and `undefined` are the same request, which is
 * why the implementations send the parameter only when it is `true`.
 *
 * The board screen sends its four filters to the server (TAS-392, DESIGN.md
 * §5.4): a filter over a capped column on the client would lie about the
 * counts.
 *
 * `doneSince` (backend TAS-525, develop `e35e143e`), an instant: an issue whose
 * status **its own type's** workflow files under `DONE` is kept only when its
 * `updatedAt` is at or after it (issue-service's `boardFilter`, keyed on each
 * type's own done keys, like `includeDone`); other statuses and the unplaced
 * bucket are not cut, and `totalCount`/`hasMore` count after the cut. Not sent,
 * nothing is cut. The board screen sends it under its Done window «2 weeks» —
 * the read's moment less 14×24 h, once per read — and not under «All»
 * (DESIGN.md §4.13). Not an instant is the binding's 400 `INVALID_ARGUMENT`;
 * an instant outside years 1–9999 is the service's 400 `BAD_REQUEST`
 * (`BOARD_READ_REFUSAL_MESSAGE`).
 */
export interface BoardParams {
  issueType?: IssueTypeCode;
  assigneeId?: string;
  labelId?: string;
  includeDone?: boolean;
  priority?: IssuePriorityCode;
  query?: string;
  pageSizePerColumn?: number;
  doneSince?: string;
}

/**
 * The board service's refusal of what the binding let through on
 * `GET /projects/{projectId}/board` (`BoardServiceImpl.getBoard` at backend
 * `e35e143e`): 400 `BAD_REQUEST`, named for the page size — which the binding
 * has already held to 1–200 — and said as well for a `doneSince` outside years
 * 1–9999, the one value that reaches it. In the service's words, before the
 * access check. The mock answers it in the same words.
 */
export const BOARD_READ_REFUSAL_MESSAGE = "pageSizePerColumn must be between 1 and 200";

/**
 * Everything `GET /projects/{projectId}/board/columns/{statusKey}/issues` takes
 * (backend TAS-430, cursor by category since TAS-525, develop `e35e143e`): the
 * board read's seven filters — `doneSince` among them — meant to be sent
 * exactly as the board was read so the page continues the same column, an
 * exclusive cursor and a page size.
 *
 * - **The cursor is the column's order** (DESIGN.md §4.9, §5.3): for a column
 *   the board answer files under category `DONE`, `afterUpdatedAt` and
 *   `afterId` — the last drawn card's `updatedAt` and `id`, the column running
 *   `updatedAt` desc, `id` desc; for every other column `afterCreatedAt` and
 *   `afterId`, the column running `createdAt` asc, `id` asc. The category is
 *   the merged column's, by key — for a key two types share, the first
 *   registry type's — while `doneSince` still cuts by each issue's own
 *   workflow. No cursor is the column's first page.
 * - `afterId` goes with **exactly one** of the two instants. Both, or either
 *   without `afterId`, or `afterId` alone is refused by the gateway's
 *   controller (`BoardController.listBoardColumnIssues`, a
 *   `ResponseStatusException` the `GatewayErrorHandler` names by its HTTP
 *   status) — 400 `BAD_REQUEST` (`BOARD_CURSOR_PAIR_MESSAGE`). A cursor of the
 *   other category's kind — `afterCreatedAt` on a done column, `afterUpdatedAt`
 *   on any other — is the service's 400 `BAD_REQUEST`
 *   (`BOARD_CURSOR_CATEGORY_MESSAGE`), after the access check, and only for a
 *   status that is a column of the board read. The cursor is exclusive, so the
 *   card it names is not repeated; an issue created — or, in a done column,
 *   changed — before it since the board was read appears only when the board
 *   is read again.
 * - `pageSize` 1–200, 50 when not sent; «Show more» sends 200, a re-read the
 *   depth it reads again. Outside the range, an instant that is not one or an
 *   id that is not a UUID, or an empty `query` is the gateway's bean
 *   validation (400 `INVALID_ARGUMENT` "Invalid request parameters").
 * - What the binding lets through and the service refuses — a blank status
 *   key, any of the three instants outside years 1–9999 — is 400
 *   `BAD_REQUEST` in the service's words (`BOARD_CURSOR_REFUSAL_MESSAGE`),
 *   before the access check.
 * - `includeDone` as on the board: the board screen always sends `true`, and
 *   `false` and `undefined` are the same request.
 */
export interface BoardColumnPageParams extends Omit<BoardParams, "pageSizePerColumn"> {
  afterCreatedAt?: string;
  afterUpdatedAt?: string;
  afterId?: string;
  pageSize?: number;
}

/**
 * The gateway controller's refusal of a cursor that is not `afterId` with
 * exactly one of `afterCreatedAt`/`afterUpdatedAt` on the column page
 * (`BoardController.listBoardColumnIssues` at backend `e35e143e`): 400, code
 * `BAD_REQUEST` — a `ResponseStatusException`, which `GatewayErrorHandler`
 * names by its HTTP status. Checked after sign-in, before anything else of the
 * request. The mock answers it in the same words.
 */
export const BOARD_CURSOR_PAIR_MESSAGE = "Supply afterId with exactly one of afterCreatedAt/afterUpdatedAt";

/**
 * The column page service's own refusal (`BoardServiceImpl.listBoardColumnIssues`,
 * backend `e35e143e`) of what the gateway's binding let through — a blank
 * status key, a cursor instant or `doneSince` outside years 1–9999 — in its
 * words: 400, `BAD_REQUEST`, as above, before the access check. The mock
 * answers it in the same words.
 */
export const BOARD_CURSOR_REFUSAL_MESSAGE = "Invalid board cursor, date or pageSize (1..200)";

/**
 * The column page service's refusal of a cursor of the other category's kind
 * (`BoardServiceImpl.listBoardColumnIssues`, backend TAS-525 at `e35e143e`):
 * `afterCreatedAt` on a column whose merged status is of category `DONE`, or
 * `afterUpdatedAt` on any other — 400 `BAD_REQUEST`, after the access check and
 * only for a status the board's merged columns hold (an unknown one is an empty
 * page). The board's «Show more» sent `afterCreatedAt` to a done column until
 * TAS-532 and met exactly this. The mock answers it in the same words.
 */
export const BOARD_CURSOR_CATEGORY_MESSAGE = "Use afterUpdatedAt/afterId for DONE and afterCreatedAt/afterId otherwise";

/**
 * The shortest `query` `GET /issues/search` will answer — **three**, the
 * contract's `minLength: 3` since backend PR #200. The gateway generates its
 * controller from that contract, so it refuses a raw `query` under three
 * characters, the empty one included, while binding the request — before
 * sign-in, as 400 `INVALID_ARGUMENT` "Invalid request parameters",
 * `details: null`. Probed without a token 2026-10-19: `?query=ab` 400
 * (`f4857c3e-98fa-4450-a193-9146767cea70`), `?query=` 400
 * (`69e851a1-9e3f-4762-b8a5-2bac1de81ee0`), `?query=abc` 401
 * (`ae6f1390-aa64-4828-9fd2-133470cdc8f1`). It is exported so the mock, the
 * REST mapper and every field in the UI read the same number: a UI that
 * searched from two characters would meet a `400` at the boundary and nowhere
 * else, which is the worst place to find a gap.
 *
 * Omitting the parameter is a `200` with everything. So an absent query means
 * "no text filter" and an *empty* one is a rejected query, never a silent
 * "show me everything".
 */
export const SEARCH_QUERY_MIN_LENGTH = 3;

/**
 * The client's own refusal of a query below that minimum — what `RestTaskaApi`
 * throws instead of spending the request. The words are issue-service's
 * (`IssueServiceImpl.searchIssues`), but issue-service never gets to say them
 * at its default configuration: the gateway's binding refuses the same query
 * first, in its own sentence (see `SEARCH_QUERY_MIN_LENGTH`). So this is not
 * an answer the server gives, and nothing should read it as one.
 */
export const SEARCH_QUERY_TOO_SHORT_MESSAGE = `Search query must be at least ${SEARCH_QUERY_MIN_LENGTH} characters`;

/**
 * The contract's own spelling for a project colour — `^#[0-9A-Fa-f]{6}$`, on
 * `CreateProjectRequestDto.color` and `UpdateProjectRequestDto.color` in
 * backend PR #155 (TAS-145).
 *
 * Byte-equal to what `isLabelColor` in src/lib/format.ts tests, and
 * deliberately **not** the same function. That one guards a value on its way
 * into a `style` attribute and says in its own comment that it makes no claim
 * about the contract; this one is a claim about the contract and nothing else.
 * Merging them would mean a future tightening of either job silently changing
 * the other — and the two do not even share a subject, since `isLabelColor`
 * also filters avatar colours the gateway has never heard of.
 *
 * What it is for, concretely: `""` fails it, so an empty colour is a 400 on
 * `PATCH` rather than a clear. Clearing is an explicit `null`, which the
 * pattern never sees — see `UpdateProjectInput`.
 */
export const PROJECT_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

/**
 * The longest `reason` the admin user writes accept — `maxLength: 550` in the
 * contract branch that adds them, which becomes `@Size(max = 550)` on the
 * gateway's generated request DTO and is checked nowhere else on the server
 * (see `ADMIN_WRITE_REASON_TOO_LONG_MESSAGE` below).
 *
 * Named for the family rather than for one member of it: the same rule governs
 * `block`, `unblock` and `reset-lockout`, all three of which declare the same
 * 1–550 `reason` and refuse a request without one.
 *
 * Exported so that the field's own `maxLength`, the remaining-characters hint
 * and **both** implementations' refusals all read one number: a form that let
 * 600 through would meet a `400` at the boundary and nowhere else.
 */
export const ADMIN_WRITE_REASON_MAX_LENGTH = 550;

/**
 * What every implementation says when the reason is longer than that, worded
 * once here: two copies of a sentence are two chances to drift, and the whole
 * point of this pair of guards is that a caller cannot tell mock from rest.
 *
 * Not the server's own wording, because the server has none to reproduce. The
 * 550 is stated in exactly one place on the backend — `maxLength` in the
 * contract, which becomes `@Size(max = 550)` on the gateway's generated request
 * DTO. Neither `auth-service` nor `admin-service` re-checks it: both validate
 * `body.reason` with `GrpcRequestValidators.requireNonBlank` and nothing else
 * (measured at backend PR #146's head, 2026-09-05). So this is not a weaker
 * second copy of a rule the services state — below the gateway there is no such
 * rule to copy.
 */
export const ADMIN_WRITE_REASON_TOO_LONG_MESSAGE = `A reason is at most ${ADMIN_WRITE_REASON_MAX_LENGTH} characters`;

/**
 * What every implementation says when the reason is blank — for all three admin
 * user writes **and** for the outbox retry below.
 *
 * The one thing the two families genuinely share. `minLength: 1` is declared
 * identically on all four request DTOs, and unlike the upper bound it is the
 * same number in both, so one sentence is one rule rather than two rules that
 * happen to agree today. The upper bound is where they part
 * (`OUTBOX_RETRY_REASON_MAX_LENGTH` below), and it has a message of its own
 * precisely because that message states a number.
 *
 * The server answers `400` for a blank one, and **not** through `@NotBlank`:
 * the generated request DTO carries `@Size(min = 1)` from the contract's
 * `minLength`, which a single space satisfies. It is stopped one layer deeper,
 * by `GrpcRequestValidators.requireNonBlankOrInvalidArgument`, and arrives as
 * `400 INVALID_ARGUMENT` saying `body.reason must not be blank`. The guard on
 * this side is unchanged by that — a whitespace-only reason is refused before
 * the request either way — but the mechanism is worth stating correctly, since
 * `@Size(min = 1)` alone would have let `" "` through.
 *
 * Mock and rest refuse it identically and before the request, so the caller
 * cannot tell which side stopped it and nothing has to special-case the guard.
 */
export const ADMIN_WRITE_REASON_REQUIRED_MESSAGE = "A reason is required";

/**
 * The longest `reason` the outbox retry accepts — `maxLength: 1000` on
 * `RetryOutboxEventRequestDto` in the contract, which becomes
 * `@Size(max = 1000)` on the gateway's generated request DTO.
 *
 * **Deliberately not `ADMIN_WRITE_REASON_MAX_LENGTH`, and the difference is the
 * contract's, not an oversight.** That constant is named for a *family* — block,
 * unblock and reset-lockout, whose three DTOs each declare the same 1–550 — and
 * `retryOutboxEvent` is not a member of it. It declares 1–1000, in a schema of
 * its own. Two numbers, stated twice by the backend, so two constants: sharing
 * one would have made this field 450 characters shorter than the server allows,
 * and would have taught the next reader that the gateway has a single reason
 * limit. It has two, and a reader who meets both should learn that.
 *
 * Exported for the same reason its neighbour is: the field's own `maxLength`,
 * the remaining-characters hint and **both** implementations' refusals read one
 * number, so the form cannot produce a request the boundary is the first thing
 * to refuse.
 */
export const OUTBOX_RETRY_REASON_MAX_LENGTH = 1000;

/**
 * What every implementation says when a retry reason is longer than that.
 *
 * Its own sentence rather than `ADMIN_WRITE_REASON_TOO_LONG_MESSAGE` for the
 * one reason that decides it: that sentence carries the *number*, and the number
 * is exactly what the two families do not share. "A reason is at most 550
 * characters", printed against a field the server accepts 1000 in, is a string
 * whose whole job is to be exact being wrong.
 *
 * Not the server's own wording, because the server has none to reproduce. The
 * 1000 is stated once on the backend, as `maxLength` in the contract; below the
 * gateway nothing re-checks it — `OutboxRetryServiceImpl` takes `reason` only to
 * `.trim()` it into the audit row (read on backend `develop`, 2026-09-08). So
 * this is not a weaker second copy of a rule the services state.
 */
export const OUTBOX_RETRY_REASON_TOO_LONG_MESSAGE = `A reason is at most ${OUTBOX_RETRY_REASON_MAX_LENGTH} characters`;

/**
 * Which services `POST /admin/outbox/{service}/{eventId}/retry` will take in its
 * path. A **closed** enum — `auth | project | issue` — and closed here because
 * the contract closes it.
 *
 * The two specs disagree and the narrow one wins. The handwritten
 * `docs/contract/openapi.yml` types this parameter as a `string` with an `enum`
 * of those three; the deployed gateway's springdoc-generated spec types it as a
 * bare string, which is springdoc describing a Java `String` parameter rather
 * than the gateway promising to accept anything. Below it, admin-service resolves
 * the name against a fixed map of outbox write datasources and answers
 * `INVALID_ARGUMENT "Unsupported outbox service: …"` for anything else
 * (`OutboxRetryRepositoryImpl.getDatabaseClient`, backend `develop`), so the
 * enum is the truth and the bare string is the description.
 *
 * Listed rather than read from `GET /readonly/catalog` — which is where
 * `outboxServices` (src/admin/events.ts) gets the journal's selector
 * from — because these are two different questions. The catalog answers "which
 * services have an `outbox_events` table to read", and a fourth one appearing
 * there should grow a journal tab by itself. This answers "which services this
 * route will write to", and a fourth one there is a contract change with a
 * frontend edit behind it. Deriving one from the other would put a Retry button
 * on a row the gateway is certain to refuse the first day they differ.
 */
export const RETRYABLE_OUTBOX_SERVICES = ["auth", "project", "issue"] as const;

export type RetryableOutboxService = (typeof RETRYABLE_OUTBOX_SERVICES)[number];

/**
 * Whether this service key is one the retry route will accept.
 *
 * `serviceKey` arrives from the summary as a bare `string` — it is a column of a
 * database table on the far side of the endpoint — so this is the only thing
 * standing between an unfamiliar value and a request the path parameter cannot
 * carry. On today's data the case does not arise: the summary's own `counts`
 * name exactly these three. The guard is for the day a fourth outbox appears
 * before this list does, and the honest answer then is no button rather than a
 * button that 400s.
 */
export function isRetryableOutboxService(service: string): service is RetryableOutboxService {
  return (RETRYABLE_OUTBOX_SERVICES as readonly string[]).includes(service);
}

/**
 * Every parameter `GET /issues/search` takes, all AND-combined by the server.
 *
 * The enums are the domain's own unions, which is ordinary typing and no longer
 * a compensation. Since backend TAS-218 (develop `485fea5`, deployed
 * 2026-10-09) an unrecognised `priority` or `issueType` passes the edge — a
 * probe without a token answers `401` where it answered `400` — and the search
 * answers an empty page; the mock answers the same, because nothing matches a
 * value no issue holds. Before TAS-168 the same value was silently ignored and
 * widened the result (TAS-180), which is what these types once stood against.
 */
export interface SearchIssuesParams {
  /**
   * Absent means "no text filter". Present means it is searched, so anything
   * shorter than `SEARCH_QUERY_MIN_LENGTH` is refused: the rest leg refuses it
   * before it reaches the wire, and the mock as the gateway would.
   */
  query?: string;
  /** Absent searches every project the caller can see. Unknown id → `NOT_FOUND`. */
  projectId?: string;
  statusKey?: IssueStatusKey;
  assigneeId?: string;
  reporterId?: string;
  priority?: IssuePriorityCode;
  issueType?: IssueTypeCode;
  /** Zero-based, like every other paged read here. */
  page?: number;
  /** 1..100 by contract; the gateway's own default is 20. */
  pageSize?: number;
}

/**
 * `issueType` and `priority` are open (TAS-173): the form offers the types the
 * project context sent and the priorities `GET /meta` listed, so a value the
 * backend added after this build is one a reader can pick. The server stays
 * authoritative over both.
 */
export interface CreateIssueInput {
  issueType: IssueTypeCode;
  /**
   * The status the issue starts in — `CreateIssueRequestDto.statusKey`
   * (backend TAS-428, develop `cbd3f0af`). Left out, the server creates it in
   * `TODO`, as before; the board's column «+» sends its column's key and «New»
   * sends none (DESIGN.md §4.9, §5.5). The server refuses a key outside
   * `^[A-Z][A-Z0-9_]{1,63}$` (400 `INVALID_ARGUMENT`, the gateway's "Invalid
   * request parameters") and a key the workflow of `issueType` does not hold
   * (400 `FAILED_PRECONDITION`, `details.reason` `STATUS_NOT_IN_WORKFLOW`).
   * Nothing here checks it first: the form offers only types whose workflow
   * has the column's status, and the server stays the authority.
   *
   * The `Idempotency-Key` binds it with every other field of the create
   * (`createIssue`'s third argument, the caller's since TAS-528): the same key
   * goes again only with the same body.
   */
  statusKey?: IssueStatusKey;
  summary: string;
  description: string;
  priority: IssuePriorityCode;
  /**
   * The five planning fields, all optional — `CreateIssueRequestDto` in
   * docs/contract/openapi.yml (backend develop `21a0d9d177a1`, where TAS-116
   * landed as merged PR #148).
   *
   * `undefined` and `null` mean the same thing here, unlike on the update
   * below: a create has no prior value to leave alone, so both spellings of
   * nothing produce a body with the key omitted. `null` is accepted so a caller
   * holding a form value that is already `number | null` does not have to strip
   * it on the way in.
   *
   * Refused before the request, identically by every implementation, by
   * `planningFieldRefusal` in src/api/planningFields.ts — which is also where
   * the reasons are written down.
   */
  storyPoints?: number | null;
  startDate?: DateOnly | null;
  dueDate?: DateOnly | null;
  originalEstimateMinutes?: number | null;
  remainingEstimateMinutes?: number | null;
}

/**
 * A partial edit of one issue — `PatchIssueRequestDto`, a JSON merge patch
 * (`PATCH /issues/{issueId}`, backend TAS-215, develop `60d62ee`).
 * **`undefined` and `null` are different answers here, and the difference is
 * the whole reason this type has a comment.**
 *
 * - a key left `undefined`, or absent altogether, means **leave it as it is** —
 *   the key is not sent;
 * - a key set to `null` means **clear it** — the key is sent as `null`.
 *
 * `summary` and `priority` cannot be cleared (the gateway refuses a `null` for
 * either), so they have no `null` case. The other seven can.
 *
 * Only these ten keys ever reach the wire: `issuePatchBody` in
 * src/api/issuePatch.ts copies them by name, so a caller spreading a wider
 * object cannot widen the request.
 *
 * The edit used to be `PUT /issues/{issueId}`, a full replace that erased any
 * field the request left out, compensated by a read before every write
 * (docs/ai/API-DIVERGENCE.md, "Closed by TAS-246: `PUT /issues/{issueId}` is a
 * full replace, and the client no longer calls it"). `assignIssue` went with
 * it: assigning and unassigning are this input's `assigneeId`, so there is one
 * write path and one place that handles the version.
 */
export interface UpdateIssueInput {
  /**
   * A key of the project's registry (backend #226). Cannot be cleared: `null`
   * and a malformed key are refused before the request (`issueTypePatchRefusal`
   * in src/api/issuePatch.ts), a key the registry lacks by the server after the
   * version, and a target whose workflow lacks the issue's status by the server
   * after that.
   */
  issueType?: IssueTypeCode;
  summary?: string;
  /** `null` clears it. Read back as `""`, which is how the UI spells an empty description. */
  description?: string | null;
  priority?: IssuePriorityCode;
  /** `null` unassigns. */
  assigneeId?: string | null;
  /** `undefined` keeps the stored value; `null` clears it; a number sets it. `0` is a value. */
  storyPoints?: number | null;
  /** `undefined` keeps the stored value; `null` clears it. Never a `Date` — see `DateOnly`. */
  startDate?: DateOnly | null;
  dueDate?: DateOnly | null;
  originalEstimateMinutes?: number | null;
  remainingEstimateMinutes?: number | null;
}

/**
 * What an issue write answers with: the issue **without** `labels`.
 *
 * `PATCH /issues/{issueId}` answers `IssueResponseDto` on both 200 and 409, and
 * on both its `labels` is `[]` whatever the issue carries — issue-service builds
 * the answer with the label-less `toIssueProto(issue)` (read at backend
 * `60d62ee`). A type that kept the field would invite a caller to merge an
 * empty list over the labels it already holds; leaving it out makes that a type
 * error. Recorded in docs/ai/API-DIVERGENCE.md as "`PATCH /issues/{issueId}`
 * answers `labels: []` on 200 and on 409".
 */
export type IssueWriteAnswer = Omit<Issue, "labels">;

export interface CreateIssueLinkInput {
  targetIssueId: string;
  /**
   * The request half of the contract's asymmetry. Closed in the contract, and
   * open here since TAS-173 because the picker offers what `GET /meta` lists:
   * a relation the backend adds is offered the day it is served.
   */
  linkType: IssueLinkTypeCode;
}

/**
 * `CreateProjectIssueTypeRequestDto` (backend #212, TAS-432): `code`, `name`
 * and `color` are required. `shape` defaults to `square` on the server and an
 * explicit `null` is refused, so it is either a shape or left out; `icon` left
 * out is a type without one — the contract takes `null` for that too, and
 * this interface spells it only by leaving it out. The dialog always sends a
 * shape and an icon only when one was chosen (DESIGN.md §4.30). `sortOrder`
 * defaults to 100, which is why the dialog always sends it (a new type lands
 * last).
 */
export interface CreateProjectIssueTypeInput {
  code: IssueTypeCode;
  name: string;
  color: IssueTypeColor;
  shape?: IssueTypeShape;
  icon?: IssueTypeIcon;
  sortOrder?: number;
  /**
   * The workflow the new type runs on (backend TAS-437): one of the project's
   * own — a donor with no type included — or the shared default. Left out, the
   * server binds it to the main workflow, the one the registry's first type
   * runs on; `null` is refused, so it is never sent.
   */
  workflowId?: string;
}

/**
 * `DeleteProjectIssueTypeRequestDto` (backend TAS-433): an optional command for
 * the delete. Without `moveIssuesTo` the delete is the old one — refused
 * `ISSUE_TYPE_IN_USE` while live issues have the type — and the dialog's first
 * press sends no body at all. With it, every live issue of the type moves to
 * that type first; `statusMappings` sends the issues of a status the target's
 * workflow lacks to one it has, and `expectedGeneration` is the deleted
 * entry's `generation`, left out when the registry carried none.
 */
export interface DeleteProjectIssueTypeInput {
  moveIssuesTo?: IssueTypeCode;
  statusMappings?: Record<string, string>;
  expectedGeneration?: string;
}

/**
 * The repeat of a command the server answered 503 «still being applied»
 * (`WORKFLOW_BINDING_CHANGE_PENDING`, `ISSUE_TYPE_CREATION_PENDING`,
 * `ISSUE_TYPE_DELETION_PENDING`; backend TAS-433, TAS-436): the same body,
 * sent with the `X-Request-Id` that answer carried, so the server finishes the
 * one command rather than starting a second. Only the four writes that can be
 * pending take it, and only a repeat states it — a new command is sent
 * without, and the gateway gives it an id of its own.
 */
export interface CommandRetry {
  requestId?: string;
}

/**
 * `PatchProjectIssueTypeRequestDto`: at least one key, never `code`, and
 * `null` only for `icon`, where it removes the icon (backend TAS-432) — a key
 * left out is unchanged. The body is whitelisted by `projectIssueTypePatchBody`
 * (src/api/issueTypes.ts). No version: the last write wins per field. The
 * dialog never sends `sortOrder` here: a move is one `reorderProjectIssueTypes`
 * (backend TAS-418), not a number picked between neighbours.
 */
export interface UpdateProjectIssueTypeInput {
  name?: string;
  color?: IssueTypeColor;
  shape?: IssueTypeShape;
  icon?: IssueTypeIcon | null;
  sortOrder?: number;
}

/**
 * Both label writes take the same pair, because `UpdateProjectLabelRequestDto`
 * requires `name` *and* `color` just as the create does — a PATCH that means to
 * change only the colour still has to send the name it is keeping. The two
 * types are kept apart anyway: they are two request bodies in the contract, and
 * an alias would hide it the day one of them grows a field.
 */
export interface CreateProjectLabelInput {
  /** 1-50 characters, unique within the project (the server decides, not this). */
  name: string;
  /** `#RRGGBB`. The contract rejects any other spelling with a 400. */
  color: string;
}

export interface UpdateProjectLabelInput {
  name: string;
  color: string;
}

/**
 * Leg 1's request — `CreateAttachmentUploadUrlRequestDto`. All three fields are
 * required by the contract, and the server validates two of them
 * (`S3StorageClient.validateFileParams`) before it will sign anything.
 *
 * `fileName` is the odd one out: the contract requires it and **legacy
 * issue-service — what the stand runs — drops it**. Until backend `d2d9a55d`
 * the gateway dropped it first: `GrpcIssueAttachmentServiceClient` built
 * `CreateAttachmentUploadUrlRequestBody` from `contentType`, `sizeBytes`,
 * `actorUserId` and `issueId` and nothing else (read at `f53dca38`). Since
 * TAS-365 (`e7b85fe0`, in `develop` `d2d9a55d`) the gateway forwards
 * `fileName` on leg 1, along with `projectId` and an idempotency key. But the
 * legacy `GrpcAttachmentService` neither validates the name nor passes it on —
 * it calls `AttachmentServiceImpl.createUploadUrl` with `issueId`,
 * `actorUserId`, `contentType` and `sizeBytes` alone (line 75 at `d2d9a55d`) —
 * so on the stand the name still dies before the service is offered it. The
 * conclusion there is the one it always was — the object key is a fresh UUID
 * and the name is only stored at leg 3, from that leg's own copy — so this
 * field is sent because the contract asks for it, not because it decides
 * anything on the stand. Read in the code at `d2d9a55d`, not measured.
 */
export interface CreateAttachmentUploadUrlInput {
  fileName: string;
  /**
   * The browser's own `File.type`, passed through untouched. This exact string
   * is what gets signed into the presigned URL, so whatever is sent here must
   * be sent again, byte for byte, on the PUT.
   */
  contentType: string;
  sizeBytes: number;
}

/**
 * Leg 3's request — `ConfirmAttachmentUploadRequestDto`. Note what is *not*
 * here: no size. The server re-measures the object it finds in the bucket
 * rather than believing the client, which is also how an over-size upload is
 * still refused after a PUT the presigned URL did not size-limit.
 */
export interface ConfirmAttachmentUploadInput {
  objectKey: string;
  fileName: string;
  /** The same value sent at leg 1. Stored as the attachment's `contentType`. */
  contentType: string;
}

/**
 * Leg 1's request for an avatar — `CreateAvatarUploadUrlRequestDto` (backend PR
 * #150). Identical in shape to the attachment one above, and separate from it
 * for the reason `src/api/avatars.ts` gives at length: the two are validated by
 * two services reading two configurations that agree today by coincidence.
 *
 * `sizeBytes` is declared `minimum: 1, maximum: 2097152` since backend TAS-222
 * (`be6ea7f`), which is the limit auth-service enforces too. Every
 * implementation refuses a larger one before sending anything, with the
 * gateway's own bean-validation answer (src/api/avatars.ts).
 */
export interface CreateAvatarUploadUrlInput {
  fileName: string;
  /**
   * The browser's own `File.type`, passed through untouched. This exact string
   * is what gets signed into the presigned URL, so whatever is sent here must
   * be sent again, byte for byte, on the PUT.
   */
  contentType: string;
  sizeBytes: number;
}

/**
 * The confirm's request — `ConfirmAvatarUploadRequestDto`. No size, exactly as
 * the attachment confirm has none: the server re-measures the object it finds
 * in the bucket rather than believing the client.
 */
export interface ConfirmAvatarUploadInput {
  objectKey: string;
  fileName: string;
  /** The same value sent at leg 1. Stored as the avatar's `contentType`. */
  contentType: string;
}

/**
 * `AddIssueWorklogRequestDto` (backend PR #178). `spentMinutes` is a whole
 * number of minutes, at least 1, with no upper bound; `workDate` is at most the
 * server's today plus one day (`issue.max-future-days`), with no lower bound.
 * A blank `comment` is stored as `null`; the gateway refuses one over
 * `WORKLOG_COMMENT_MAX_LENGTH`.
 */
export interface AddIssueWorklogInput {
  spentMinutes: number;
  workDate: DateOnly;
  comment?: string | null;
}

/**
 * `UpdateIssueWorklogRequestDto` (backend PR #178): a partial update. An absent
 * field is left as it is; `comment: ""` clears the comment (stored `null`); a
 * body with no field at all is refused `400` ("No data provided for update").
 * The version goes beside it, as `If-Match` (`updateIssueWorklog`'s
 * `expectedVersion`, develop `55021b13`); without one — the classic profile
 * ignores it — the last write wins.
 *
 * The server declares no `maxLength` on this `comment` and stores `text`, so
 * it would keep a longer one; the panel holds an edit to the same
 * `WORKLOG_COMMENT_MAX_LENGTH` as an add.
 */
export interface UpdateIssueWorklogInput {
  spentMinutes?: number;
  workDate?: DateOnly;
  comment?: string;
}

/** `maxLength` of `AddIssueWorklogRequestDto.comment`, which the panel applies to an edit too. */
export const WORKLOG_COMMENT_MAX_LENGTH = 2000;

/**
 * `CreateWorkflowStatusRequestDto` (backend PR #208). The server trims
 * `statusKey` and `name`; the key's format (`^[A-Z][A-Z0-9_]{1,63}$`) and the
 * 100-character name are workflow-service configuration, refused in its own
 * words. `category` stays open: its values come from the list's own statuses,
 * since the server publishes no dictionary of them (docs/ai/BACKLOG.md).
 */
export interface WorkflowStatusInput {
  statusKey: string;
  name: string;
  category: IssueStatusKey;
  sortOrder: number;
}

/**
 * `CreateWorkflowTransitionRequestDto` (backend PR #208). The two keys are
 * matched as sent — the server does not trim them — and `hidden` is always
 * stated, never left to the contract's default.
 */
export interface WorkflowTransitionInput {
  fromStatusKey: string;
  toStatusKey: string;
  name: string;
  sortOrder: number;
  hidden: boolean;
}

/**
 * `CreateWorkflowRequestDto` (backend PR #208). The server checks no minimum —
 * a workflow with no status or no visible transition is accepted and then makes
 * the project context answer 404, and one with no `TODO` puts new issues of its
 * types outside their workflow on the board (docs/ai/API-DIVERGENCE.md) — so the one caller sends
 * a verbatim copy of the shared default.
 */
export interface CreateProjectWorkflowInput {
  name: string;
  /**
   * Since backend TAS-436 a type bound to another workflow of the project's
   * own moves here too — no 409 — and a workflow left with no type stays as a
   * donor. Empty is refused `WORKFLOW_ISSUE_TYPES_EMPTY`.
   */
  issueTypes: IssueTypeCode[];
  statuses: WorkflowStatusInput[];
  transitions: WorkflowTransitionInput[];
  /**
   * Where the moving types' issues in a status the new workflow lacks go:
   * source key → a key of the new workflow. Sent only as the answer to a
   * `WORKFLOW_ISSUES_UNMAPPED` refusal.
   */
  statusMappings?: Record<string, string>;
}

/**
 * The edit and delete routes of backend PR #225 (TAS-384) all take the
 * workflow's `version`, and the server compares it: a version that is not the
 * one it holds is refused 409 `ABORTED` ("Workflow version changed"). It is
 * optional on the wire; the dialog always sends the version of the workflow it
 * is showing. Every body is `additionalProperties: false` and refuses an
 * explicit `null`, so a field left `undefined` here is left out of the body —
 * never sent as `null`.
 */
interface WorkflowVersion {
  version?: number;
}

/**
 * `PatchWorkflowRequestDto` (backend TAS-427, TAS-436): a name, the full set of
 * the workflow's types, or both — at least one. A field left out is unchanged.
 * `name` is 1–100 characters, not blank. `issueTypes` is the whole set, not a
 * difference: a type added moves here from the shared default or another own
 * workflow, a type left out goes back to the shared default; it requires
 * `version`, and empty is refused `WORKFLOW_ISSUE_TYPES_EMPTY`.
 * `statusMappings` only beside `issueTypes`, as the answer to a
 * `WORKFLOW_ISSUES_UNMAPPED` refusal.
 */
export interface UpdateProjectWorkflowInput extends WorkflowVersion {
  name?: string;
  issueTypes?: IssueTypeCode[];
  statusMappings?: Record<string, string>;
}

/**
 * `DeleteProjectWorkflowRequestDto`. `statusMappings` sends the issues of a
 * status the shared default does not have to one it does: source key of this
 * workflow → target key present in **both** workflows.
 */
export interface DeleteProjectWorkflowInput extends WorkflowVersion {
  statusMappings?: Record<string, string>;
}

/** `PatchWorkflowStatusRequestDto`: at least one of the three. The key never changes. */
export interface UpdateWorkflowStatusInput extends WorkflowVersion {
  name?: string;
  category?: IssueStatusKey;
  sortOrder?: number;
}

/** `DELETE …/statuses/{statusId}`'s two query parameters, both optional. */
export interface DeleteWorkflowStatusParams extends WorkflowVersion {
  /** Another status of this workflow that the deleted status's issues move to first. */
  targetStatusKey?: string;
}

/** `PatchWorkflowTransitionRequestDto`: at least one of the three. From and To never change. */
export interface UpdateWorkflowTransitionInput extends WorkflowVersion {
  name?: string;
  sortOrder?: number;
  hidden?: boolean;
}

/** `DELETE …/transitions/{transitionId}`'s one query parameter. */
export type DeleteWorkflowTransitionParams = WorkflowVersion;

export interface ListCommentsParams {
  page?: number;
  pageSize?: number;
}

/** `GET …/worklogs`' two parameters (backend TAS-421): `page` ≥ 0, `pageSize` 1–100. */
export interface ListWorklogsParams {
  page?: number;
  pageSize?: number;
}

/**
 * `POST /users/me/access-tokens` (TAS-412, for backend TAS-402): a name, the
 * grants and a lifetime from `ACCESS_TOKEN_EXPIRY_DAYS`. The frontend's
 * proposal, not the contract — see `RestTaskaApi`.
 */
export interface CreateAccessTokenInput {
  /** Trimmed, 1 to `ACCESS_TOKEN_NAME_MAX_LENGTH` characters. */
  name: string;
  scopes: AccessTokenScopes;
  /**
   * 1 to `policy.maxLifetimeDays`; left out when the list stated no policy, and
   * the server applies its default (30).
   */
  expiresInDays?: number;
}

/**
 * `PersonalTokenRequest` without its `tenantId`, which is the call's own first
 * argument (TAS-509, the B2B blueprint at develop `a0499412`). Every field is
 * required there — a lifetime too, 1 to 90 days (`tenantTokenLifetimes`).
 */
export interface CreateTenantAccessTokenInput {
  /** Trimmed, 1 to `ACCESS_TOKEN_NAME_MAX_LENGTH` characters. */
  name: string;
  scopes: AccessTokenScopes;
  expiresInDays: number;
}

/**
 * What a caller hands `approveTenantOAuthGrant` (TAS-544, TAS-556): the
 * captured request's `state` as `authorizationRequestId`, and nothing else.
 * `tenantId` is the call's own argument. The client and the scopes are not
 * sent: at develop `51aeb232` the gateway's `TenantOAuthConsentRequestDto` is
 * `{tenantId, authorizationRequestId}` with `additionalProperties: false`,
 * and the server reads both from the authorization request it holds — the
 * screen still shows them, from the captured request, for the reader only.
 */
export interface TenantOAuthConsentInput {
  authorizationRequestId: string;
}

export interface ListNotificationsParams {
  unreadOnly?: boolean;
  pageSize?: number;
  offset?: number;
}

/**
 * What this build offers around companies (TAS-500) — read by the screens to
 * hide what is not there; the server stays authoritative either way.
 *
 * In today's build `companies` is `false` and every other field `true`. In the
 * companies build (`VITE_TASKA_TENANTS`) `companies` is `true`, and three
 * things are not offered until the blueprint describes them
 * (api-contract-guard §2): the provider sign-in (ask A8), issuing an access
 * token **unbound to a company** (`createAccessToken`) — list and revoke stay,
 * and since TAS-509 a token for the tab's company is `createTenantAccessToken`
 * —, and the administration console with inviting by email (a GLOBAL_ADMIN
 * session needs the emailed code, TAS-510).
 * Calling one anyway is refused without a request (`TenancyUnavailableError`).
 */
export interface TenancyCapabilities {
  companies: boolean;
  providerSignIn: boolean;
  accessTokenCreate: boolean;
  adminConsole: boolean;
}

/** Today's build: no companies, everything else as it always was. */
export const LEGACY_TENANCY: TenancyCapabilities = Object.freeze({
  companies: false,
  providerSignIn: true,
  accessTokenCreate: true,
  adminConsole: true,
});

/** The companies build. */
export const B2B_TENANCY: TenancyCapabilities = Object.freeze({
  companies: true,
  providerSignIn: false,
  accessTokenCreate: false,
  adminConsole: false,
});

/**
 * Taska Admin on a web session (TAS-510, DESIGN.md §5.8 R8): the account's
 * session of the companies build — `POST /auth/web-sessions`, an emailed code
 * for a GLOBAL_ADMIN — with no companies and the console offered. No provider
 * sign-in and no classic token routes: nothing of today's session pair exists
 * in this mode (`ACCOUNT_SESSION_WITHHELD_OPERATIONS`).
 */
export const ACCOUNT_SESSION_TENANCY: TenancyCapabilities = Object.freeze({
  companies: false,
  providerSignIn: false,
  accessTokenCreate: false,
  adminConsole: true,
});

/**
 * The methods the account-only web session refuses without a request
 * (`ACCOUNT_SESSION_TENANCY`): today's session pair's own routes, which a web
 * session has no use for. The companies' operations are refused as today's
 * build refuses them. One list for both implementations.
 */
export const ACCOUNT_SESSION_WITHHELD_OPERATIONS = [
  "login",
  "refresh",
  "exchangeOAuthCode",
  "completeOAuthSignup",
  "createAccessToken",
] as const satisfies readonly (keyof TaskaApi)[];

/**
 * The methods the companies build refuses without a request (see
 * `TenancyCapabilities`). One list for both implementations, so the parity
 * test can hold them to it.
 */
export const TENANCY_WITHHELD_OPERATIONS = [
  "listAdminIntegrationGrants",
  "createAdminIntegrationGrant",
  "replaceAdminIntegrationGrant",
  "revokeAdminIntegrationGrant",
  "login",
  "refresh",
  "exchangeOAuthCode",
  "completeOAuthSignup",
  "createAccessToken",
  "inviteUser",
  "getAdminCatalog",
  "listAdminRows",
  "getAdminRow",
  "getProblematicOutboxSummary",
  "listAuditEntries",
  "retryOutboxEvent",
  "blockUser",
  "unblockUser",
  "resetCredentialLockout",
  "updateUserDisplayName",
] as const satisfies readonly (keyof TaskaApi)[];

/**
 * How a sign-in ended (`TaskaApi.signIn`, `verifyAdminMfa`). On a web session
 * a GLOBAL_ADMIN's password answers `ADMIN_MFA_REQUIRED` with the challenge
 * (TAS-510, 200 `MfaChallenge`): a code went to the account's confirmed
 * address, **no session is stored**, and `verifyAdminMfa` with that code is
 * the way on. The challenge is held in the code step's memory only.
 */
export type SignInResult =
  | { status: "SIGNED_IN"; userId: string | null }
  | { status: "ADMIN_MFA_REQUIRED"; challenge: AdminMfaChallenge };

/**
 * What a sign-out could confirm (TAS-592, DESIGN.md §4.59 R1–R2). The local
 * session is gone whatever this says. `unconfirmed` is set when a web session
 * sent `DELETE /auth/web-sessions/current` and got no 204 and no 401 — no
 * status, an 8-second bound, a 408, a 5xx, a 403, a 404 — with the gateway's
 * request id when it answered; `null` otherwise, and always in today's build,
 * which ends nothing on the server.
 */
export interface SignOutResult {
  unconfirmed: { requestId: string | null } | null;
}

/** A sign-out with nothing left to say. */
export const SIGNED_OUT: SignOutResult = Object.freeze({ unconfirmed: null });

/**
 * The company this tab is working in (TAS-500): one active company session per
 * tab, its credentials in `sessionStorage` and owned by this tab alone
 * (api-contract-guard §3). `tenantSessionId` is what a screen keys its query
 * cache by — a re-selected session after a role change is a new id, so nothing
 * cached under the old one survives it (§4).
 */
export interface Workspace {
  /** Confirmed by the selected session response, never inferred from role or membership. */
  administrative?: boolean;
  mfaVerified?: boolean;
  tenantId: string;
  /** From the reader's list of companies, when the tab has read it; otherwise `null`. */
  tenantName: string | null;
  tenantSessionId: string;
}

/**
 * Why the tab's company closed mid-work (`TaskaApi.onWorkspaceClosed`): the
 * refusal's `code` — `MEMBERSHIP_INACTIVE`, `TENANT_NOT_FOUND`,
 * `TENANT_REQUIRED`, `TENANT_MISMATCH`, or whatever a re-selection of the same
 * company answered — or `TRANSPORT_FAILURE` when the company session could not
 * be renewed for want of an answer. `reasons` is the refusal's `Problem.reasons`
 * (DESIGN.md §4.35 reads the code, then the reasons). An account session that
 * dies is not this — that is `onSessionExpired`.
 */
export interface WorkspaceClosedEvent {
  reason: string;
  tenantId: string;
  tenantName: string | null;
  requestId: string | null;
  reasons: readonly string[];
  /** The refusal's own words, kept to the screen (api-contract-guard N1); `null` when there was no answer. */
  message: string | null;
}

/** The `reason` of a company closed because its session could not be renewed for want of an answer. */
export const TRANSPORT_FAILURE_REASON = "TRANSPORT_FAILURE";

/**
 * The tab's company turned out to have been left (TAS-502, api-contract-guard
 * B-1): a leave whose answer never came, and then a refusal of another request
 * saying the reader is no longer a member. Its session is already released.
 * Not a closure — the shell goes to the picker with «You left {Company}.», as
 * after an answered leave (DESIGN.md §4.38: §4.35 is never drawn for one's
 * own leaving).
 */
export interface WorkspaceLeftEvent {
  tenantId: string;
  tenantName: string | null;
}

/**
 * A content read of the tab's company refused because the company has never
 * opened (TAS-501, api-contract-guard B4): `reasons` carry
 * `PENDING_FIRST_PAYMENT`, or the code is `PAYMENT_PENDING`. **The company is
 * not closed and its session is not revoked** — payment, status and cancel go
 * with that session — and the read itself still rejects with its own error.
 * The shell answers it with the never-opened card (DESIGN.md §4.37).
 */
export interface WorkspacePendingEvent {
  tenantId: string;
  code: string | null;
  reasons: readonly string[];
  requestId: string | null;
}

/**
 * The tab's company has its project content closed by a pause or a block
 * (TAS-504, api-contract-guard B2, DESIGN.md §4.35): a read refused 403
 * `CAPABILITY_DISABLED` whose `reasons` name `OWNER_PAUSE` or `PLATFORM_BLOCK`
 * (and not `PENDING_FIRST_PAYMENT`, which is `WorkspacePendingEvent`'s). **The
 * company is not closed and its session is not revoked** — its settings, its
 * own reads and the owner's Resume go with that session — and the read itself
 * still rejects with its own error. The shell draws §4.35's paused or blocked
 * statement on the content routes only, never on Settings or the Company zone
 * (§5.10), so the owner can reach Resume in Company › General.
 *
 * `restricted: false` lifts the mark: a `Tenant` answer for the company
 * without either reason (the reader's own resume, a re-read), or a content
 * read that succeeded.
 */
export interface WorkspaceRestrictedEvent {
  tenantId: string;
  restricted: boolean;
  /** The refusal's `Problem.reasons`, as sent; empty when the mark is lifted. */
  reasons: readonly string[];
  requestId: string | null;
}

export interface TaskaApi {
  readAdminManagement(query: ManagementQuery): Promise<ManagementPage>;
  executeAdminManagement(command: ManagementCommand): Promise<ManagementResult>;
  /** Full WEB_GLOBAL console only; no tenant session or platform-scope header. */
  listAdminFinance<K extends FinanceCollection>(query: FinanceQuery & { collection: K }): Promise<FinancePage<FinanceRows[K]>>;
  getAdminFinanceInvoice(tenantId: string, invoiceId: string): Promise<FinanceInvoice>;
  executeAdminFinance(command: FinanceCommand): Promise<FinanceResult>;

  login(input: LoginInput): Promise<AuthTokens>;
  /**
   * `POST /auth/invitations/accept` — sets the invited account's password and
   * makes it `ACTIVE`. **204 with no tokens**: the contract says the client then
   * signs in with `POST /auth/login` like anybody else (backend #204), so this
   * opens no session in any implementation, and nothing reads `/users/me` after
   * it — there is nobody signed in to read.
   *
   * What the server checks, in order. The gateway first, for a name that was
   * sent: it normalises it (`AuthMapper`, TAS-425) and refuses a bad one with
   * 400 `DISPLAY_NAME_INVALID`, whatever else the body holds. Then
   * auth-service's gRPC transport: a
   * blank token, 400 "body.token must not be blank", then a blank password,
   * 400 "body.newPassword must not be blank" (`AuthGrpcService`,
   * `GrpcRequestValidators`). Then `AuthServiceImpl.setPasswordByToken`
   * (develop `e8a8d316b326`): the password
   * policy, 400 in the validator's own sentences (minimum 8 code points and at
   * most 128, at most 72 UTF-8 bytes, an upper-case letter, a digit and a
   * symbol — the defaults, each configurable on the stand); a token over 256
   * characters, 400 "Invite token is too long"; then one **401
   * `UNAUTHENTICATED` "Invalid or expired token"** for a token nobody holds,
   * one already used or revoked by a newer invitation, one past its deadline,
   * and an account that is no longer `INVITED`. A weak password does not spend
   * the link; a success does.
   */
  acceptInvitation(input: AcceptInvitationInput): Promise<void>;
  /**
   * `POST /auth/invitations/preview` (TAS-425) — who a live link was made for,
   * without spending it: the address, the name the account carries now, the
   * kind of link and its deadline. Public, and sent **without** the session's
   * token in every implementation, like `login` and `acceptInvitation`: a link
   * opened under somebody else's session must not touch it, and its 401 must
   * never read as that session dying (DESIGN.md §4.27, §5.1).
   *
   * One 401 `UNAUTHENTICATED` "Invalid or expired token" for every way the
   * link can be dead — a blank token, one over 256 characters, one nobody
   * holds, one used or revoked by a newer invitation, one past its deadline,
   * and an account that is no longer `INVITED` (auth-service at develop
   * `78019ece`). The gateway may refuse a body without a token at the edge
   * with a 400 first.
   */
  previewInvitation(token: string): Promise<InvitationPreview>;

  /**
   * `GET /auth/methods` (backend TAS-423/424, develop `9fcf0253`): whether
   * email signup is open and which providers are configured. Public and sent
   * without the session, like `login`. The answer is `no-store`; the server
   * lists providers in upper case, only the configured ones, always in the
   * order GOOGLE, GITHUB, APPLE. Anything else in the list is dropped (TAS-173),
   * and `signupEnabled` is `true` only when the server says exactly that.
   *
   * The stand answered `{signupEnabled: false, providers: []}` on 2026-10-27.
   */
  getAuthMethods(): Promise<AuthMethods>;
  /**
   * `POST /auth/signup` (backend TAS-423) — asks for a sign-up link. **202 for
   * every address** — free, invited, active, locked or blocked — so nothing
   * about the answer says whether an account exists or whether an email went
   * out. The link that arrives is an ordinary invitation link, spent through
   * `previewInvitation` and `acceptInvitation`; its preview's `kind` is the
   * account's origin, not the link's — `SIGNUP` for an account this request
   * made, `INVITATION` still for one an admin had invited.
   *
   * The server's order: the gateway's binding (400 "Invalid request
   * parameters"), then 403 `PERMISSION_DENIED` with `details.reason`
   * `SIGNUP_DISABLED` ("Signup is disabled"), then the address (400 "A valid
   * email address is required (maximum 320 characters)"), the name (400
   * `DISPLAY_NAME_INVALID`), the caller's IP budget (10 an hour, 429), the
   * address's cooldown (60 s, 429) — both 429s `RESOURCE_EXHAUSTED` with
   * `details.retryAfterSeconds` as a string. Public, sent without the session.
   * Never retried by the caller: a second send is a second email.
   */
  requestSignup(input: SignupInput): Promise<void>;
  /**
   * The address a provider button navigates to — `GET /auth/oauth/{provider}/start`
   * with `returnTo` (backend TAS-424). **Not a request**: the browser follows
   * it as a page navigation, the gateway answers with a 302 to the provider
   * and a ten-minute state cookie, and nothing comes back to this code.
   *
   * On `TaskaApi` for the reason TAS-190 put the object store's PUT here: the
   * seam that swaps mock for rest has to sit at this level, or the end-to-end
   * suite has no structural guarantee that a click never reaches the real
   * gateway. AGENTS.md lets a leg that is not a gateway request live here only
   * if its failures cannot pass for a gateway's — and this one has none: it is
   * synchronous, total and pure. It never throws, for any provider and any
   * `returnTo` (unit-tested in both implementations), and it attaches no token.
   *
   * What it cannot report: a failure at `/start` itself — the shared 240-an-hour
   * attempt budget (429) or a provider that is not configured or an
   * auth-service that is down (503). That never comes back here either: since
   * backend TAS-444 (develop `d886b031`, `OAuthController.errorResponse`, and
   * the yml's 302) the gateway sends the browser to the UI origin's
   * `/auth/callback?error={reason}&requestId=…` — `RATE_LIMITED` with
   * `retryAfter` — which the callback screen reads as it reads a provider's
   * refusal.
   *
   * `returnTo` is the router path to come back to, as `RequireSession`
   * remembers it (pathname and search), never an absolute URL and never a
   * `#/…` route. The server stores it with the state and echoes it unchanged from the
   * exchange; anything it does not like becomes `/projects`.
   */
  oauthStartUrl(provider: OAuthProvider, returnTo: string): string;
  /**
   * `POST /auth/oauth/exchange` — the one-time code the gateway's callback put
   * on `/auth/callback`, for a session (`SIGNED_IN`) or the name step
   * (`SIGNUP_REQUIRED`). `SIGNED_IN` replaces the session exactly as `login`
   * does before it resolves. Public, sent without the session.
   *
   * **The code is claimed atomically and lives 60 seconds**, so the caller
   * sends it exactly once and never retries it (DESIGN.md §4.31). Refusals, by
   * (code, `details.reason`): 401 `UNAUTHENTICATED` `STATE_INVALID` (unknown,
   * used, expired or blank); 403 `PERMISSION_DENIED` `ACCOUNT_BLOCKED`,
   * `ACCOUNT_LOCKED` (no `lockedUntil`) or `SIGNUP_DISABLED`; 429
   * `RESOURCE_EXHAUSTED` with `details.retryAfterSeconds`, which does not spend
   * the code; 503 `UNAVAILABLE` `PROVIDER_UNAVAILABLE`; and a reasonless 5xx
   * when auth-service is down, which is not `PROVIDER_UNAVAILABLE`. An answer
   * that does not hold what its status promises throws.
   */
  exchangeOAuthCode(code: string): Promise<OAuthExchangeResult>;
  /**
   * `POST /auth/oauth/signup` — the name step's write: an `ACTIVE` `USER` with
   * no password and no project, signed in. Replaces the session as `login`
   * does. Public, sent without the session; never retried.
   *
   * 400 `DISPLAY_NAME_INVALID` and 429 come before the token is claimed, so the
   * form stays usable; 401 `STATE_INVALID` is a token used or older than 15
   * minutes; 403 and 503 with a reason are as the exchange's, and spend it. An
   * address that has an account by then is signed into it, so `SIGNUP_DISABLED`
   * comes only for one that still has none (`OAuthAccountService.signIn`).
   */
  completeOAuthSignup(input: OAuthSignupInput): Promise<AuthTokens>;
  refresh(refreshToken: string): Promise<AuthTokens>;
  /**
   * Signs this browser out. Today's build drops its pair locally. A web
   * session (the companies build, Taska Admin's web-session mode) ends the
   * account session on the server first — `DELETE /auth/web-sessions/current`
   * with the account's bearer, which ends every company session under it —
   * and drops its records locally whatever the answer (TAS-592, §4.59 R1).
   * An expected account prevents a late account-bound outcome from ending a replacement session.
   */
  logout(expectedAccountId?: string): Promise<SignOutResult>;
  /**
   * The signed-in account as the server describes it. `globalRole` may be
   * absent — an older gateway, or the contract's UNSPECIFIED — and callers must
   * treat that as "not stated" rather than as a role. It is descriptive only:
   * the server, not this field, decides what the account may do.
   *
   * Carries the reader's own avatar since backend PR #193 (TAS-223):
   * `avatarUrl` and `avatarId` from the response's nullable `avatar`, `null`
   * when there is none *or* when the gateway's profile read failed. The answer
   * is 200 either way, and the server tells the two apart in a field of its
   * own, mapped to `avatarUnavailable`: `true` for a failed read, `false` for
   * a read with or without a photo, absent on a gateway older than that PR.
   * A failed read is still a 200: its request id is in the `X-Request-Id`
   * response header, which the REST implementation reads only on a failed
   * request, so no id reaches the caller and the UI has none to show.
   * This replaced `GET /users/{userId}/avatar`, which was the one avatar read
   * that cost a request of its own; nothing calls that route any more.
   */
  getCurrentUser(): Promise<User>;
  /**
   * `PATCH /users/me` `{displayName}` (`updateMyProfile`, TAS-425) — the only
   * field of the reader's own account they can change. Answers 200 in the
   * shape of `GET /users/me`, with the name as the server normalised it
   * (trimmed), so it is mapped exactly as `getCurrentUser` maps its answer and
   * replaces the cached account whole.
   *
   * The server's rule is `DisplayNames.normalize` (src/lib/displayName.ts):
   * any control character or line break, or a trimmed name outside 1–128 code
   * points, is a 400 `INVALID_ARGUMENT` with `details.reason`
   * `DISPLAY_NAME_INVALID`. Nothing here refuses one before the request — the
   * screens check, and the server decides.
   */
  updateMyDisplayName(displayName: string): Promise<User>;

  /** TAS-387: authenticated current-user routes; never accept a target user id. */
  getNotificationPreferences(): Promise<NotificationPreferences>;
  updateNotificationPreferences(input: NotificationPreferencesPatch): Promise<NotificationPreferences>;
  createTelegramLink(): Promise<TelegramLink>;
  confirmTelegramLink(linkId: string): Promise<NotificationPreferences>;
  disconnectTelegram(): Promise<NotificationPreferences>;

  /**
   * The reader's own personal access tokens (TAS-412; backend TAS-401/402, in
   * the contract since develop `be5085e5`). Managing tokens is a signed-in
   * session's business only: a request made with a token gets 403
   * `PERMISSION_DENIED`, `details.reason` `SESSION_REQUIRED`. A gateway
   * without the routes answers each with the static-resource 404
   * (`isUndeployedRoute`) — kept until the stand's three probes are recorded.
   *
   * `listAccessTokens` never carries a secret; it answers the tokens in the
   * server's order and the policy. `createAccessToken` answers with the
   * token's value once; the caller shows it and lets it go — no cache, no
   * storage, no log. Its refusals, in the gateway's order: five attempts an
   * hour (429, refused attempts counted), the body, the name, the scopes, the
   * lifetime against the policy, then the cap on active tokens (400
   * `FAILED_PRECONDITION`, `ACTIVE_TOKEN_LIMIT`). `revokeAccessToken` is 204
   * for any id — unknown, another account's, already revoked.
   *
   * `revokeConnectedApp(appId, tenantId)`: `DELETE
   * /users/me/connected-apps/{appId}`, with `?tenantId=` when `tenantId` is
   * not `null` — since develop `51aeb232` the gateway binds it and revokes only
   * that (app, company) connection; `null` revokes the app in every company.
   * 204 whether anything matched; a company id that is not a UUID is 400.
   * Since develop `13e240d2` (TAS-564 B9) any active web session of the
   * owner — an account session or any company's — revokes the connection of
   * any of their companies; membership in that company is not required (the
   * contract's «из любой действующей веб-сессии»).
   *
   * `revokeConnectedAppWithoutTenant(appId)` (TAS-562, develop `55021b13`):
   * `DELETE /users/me/connected-apps/{appId}/without-tenant` — only the app's
   * connections that name no company, from either web session; 204 whether
   * anything matched.
   */
  listConnectedApps(): Promise<ConnectedApps>;
  revokeConnectedApp(appId: string, tenantId: string | null): Promise<void>;
  revokeConnectedAppWithoutTenant(appId: string): Promise<void>;
  listAccessTokens(): Promise<AccessTokenList>;
  createAccessToken(input: CreateAccessTokenInput): Promise<IssuedAccessToken>;
  revokeAccessToken(tokenId: string): Promise<void>;
  /**
   * A token for one company (TAS-509): `POST /account/tenant-tokens` on the B2B
   * blueprint (develop `a0499412`), not on the gateway yet
   * (docs/ai/API-DIVERGENCE.md «TAS-509»). Sent with the tab's company session
   * of `tenantId` only — a tab not holding that company is refused without a
   * request (`WorkspaceClosedError`); today's build refuses it without a
   * request (`TenancyUnavailableError`). The body is `{tenantId, name, scopes,
   * expiresInDays}` in that order; `idempotencyKey` is the caller's, one per
   * submitted body and the same on every retry of it — the session layer's
   * automatic 401 renewal included — so a retry within the server's 60 s
   * replay answers the same token and the same secret.
   *
   * The answer is narrowed once (`toIssuedTenantToken`): its `metadata` naming
   * any company but `tenantId` rejects with `ForeignCompanyAnswerError` and
   * nothing of it, the secret included. Like `createAccessToken`'s, the secret
   * is the caller's to show once and let go. `MEMBERSHIP_INACTIVE`,
   * `TENANT_MISMATCH`, `TENANT_REQUIRED` and 404 `TENANT_NOT_FOUND` close the
   * tab's company (DESIGN.md §4.35); every other refusal — `SESSION_REQUIRED`,
   * `SCOPE_DENIED`, `MFA_REQUIRED`, `CAPABILITY_DISABLED`, `VALIDATION_FAILED`,
   * `IDEMPOTENCY_CONFLICT`, `INVALID_STATE`, `QUOTA_EXCEEDED`, 429, 503 —
   * rejects this call only. The list and revoke stay the account's
   * `listAccessTokens` / `revokeAccessToken`.
   */
  createTenantAccessToken(
    tenantId: string,
    input: CreateTenantAccessTokenInput,
    idempotencyKey: string,
  ): Promise<IssuedAccessToken>;

  /**
   * An app's OAuth connection approved for one company (TAS-544, DESIGN.md
   * §4.51): `POST /auth/tenant-oauth-consents` (approveTenantOAuthGrant), in
   * the gateway contract at develop `51aeb232` (TAS-543, TAS-556), WEB_TENANT;
   * the stand runs the classic profile, so it is not exercised there. Sent with the tab's
   * company session of `tenantId` only, after `enterCompany(tenantId)`: a tab
   * not holding that company is refused without a request
   * (`WorkspaceClosedError`). Today's build, and a build without a valid
   * `VITE_TASKA_OAUTH_ORIGIN` — whose answer could not be checked or followed
   * — refuse it without a request (`TenancyUnavailableError`).
   *
   * The body is `{tenantId, authorizationRequestId}` in that order and
   * nothing else (TAS-556, B1); `idempotencyKey` is the caller's, one per
   * request and company and the same on every retry — the session layer's
   * automatic 401 renewal included, which sends the same bytes. The 201 is
   * checked once, in the session layer, for both implementations
   * (`checkApprovalAnswer`): one that fails rejects `MismatchedApprovalError`
   * (with the response's request id when the transport has one) and nothing of
   * it. `MEMBERSHIP_INACTIVE`, `TENANT_MISMATCH`, `TENANT_REQUIRED` and 404
   * `TENANT_NOT_FOUND` close the tab's company (the call then rejects
   * `WorkspaceClosedError` and `onWorkspaceClosed` says which); every other
   * refusal — `SESSION_REQUIRED`, `SCOPE_DENIED`, `CAPABILITY_DISABLED` with
   * `details.disabledFlags`, `VALIDATION_FAILED`, `IDEMPOTENCY_CONFLICT`, 409
   * `INVALID_STATE`, 403 `ACCOUNT_MISMATCH` (the request belongs to another
   * account; the server does not spend it — TAS-556), 429, 503 — rejects this
   * call only.
   */
  approveTenantOAuthGrant(
    tenantId: string,
    input: TenantOAuthConsentInput,
    idempotencyKey: string,
  ): Promise<ApprovedOAuthGrant>;

  /**
   * Synchronous by design: the route guard reads it during render, so it cannot
   * wait on a promise. It answers "does this client hold credentials", not "is
   * the server still willing to accept them" — the server stays authoritative.
   */
  hasSession(): boolean;
  /**
   * Fires when the server rejected the session and it could not be refreshed.
   * Returns an unsubscribe.
   */
  onSessionExpired(listener: () => void): () => void;

  /*
   * Companies (TAS-500). In today's build these answer as "no companies" —
   * `getTenancy()` says so, `currentWorkspace()` is `null`, the two listeners
   * never fire, `lastCompanyHint()` is `null`, and `listTenants`, `enterCompany`
   * and `leaveCompany` are refused without a request — while `signIn` signs in
   * exactly as `login` does. In the companies build they run on the B2B
   * blueprint's routes (docs/contract/b2b/); which of them the gateway has, and
   * what the stand answers, is at the top of src/api/tenants.ts.
   */

  /** What this build offers around companies. Synchronous: a screen reads it while rendering. */
  getTenancy(): TenancyCapabilities;
  /**
   * Signs the account in. Today's build: `login`, then `SIGNED_IN` with no
   * `userId`. The companies build: `POST /auth/web-sessions` with an
   * `Idempotency-Key`; an account session is stored as `taska.webSession`
   * (shared by the tabs), the legacy `taska.accessToken` / `taska.refreshToken`
   * are deleted, and a GLOBAL_ADMIN's challenge ends in `ADMIN_MFA_REQUIRED`
   * with nothing stored. Every other refusal rejects as `login`'s does — 403
   * `MFA_REQUIRED` too, a role changed between the password and the answer,
   * which is «sign in again» and never the code step (TAS-510). Taska Admin's
   * web session (`ACCOUNT_SESSION_TENANCY`) signs in the same way under its
   * own record.
   */
  signIn(input: LoginInput): Promise<SignInResult>;
  /**
   * TAS-510: `POST /auth/mfa/challenges/{challengeId}/verify` with `{code}` —
   * public, an `Idempotency-Key` chosen by the session layer: a new one for
   * every distinct code, the same one only to send the same code again after
   * an answer that never came, a 408 or a 5xx (B-1). 200 opens the account
   * session exactly as `signIn`'s `SIGNED_IN` does. A 401 after such an
   * unknown outcome rejects as `AdminMfaUnconfirmedError`; every other
   * refusal as it came. A 401 here never renews a session or fires
   * `onSessionExpired`. The code is never kept, logged or put in an error.
   * Today's build refuses it without a request.
   */
  verifyAdminMfa(challengeId: string, code: string): Promise<SignInResult>;
  /**
   * TAS-510: `POST /auth/mfa/challenges/{challengeId}/resend` — public, no
   * body; a new key per press, the same one only after an answer that never
   * came, a 408 or a 5xx. 200 is the same challenge with a new code mailed
   * and its wait. Today's build refuses it without a request.
   */
  resendAdminMfa(challengeId: string): Promise<AdminMfaChallenge>;
  /**
   * `GET /tenants` with the account session — one page, as sent, in the
   * server's order (`createdAt`, then `id`). A caller wanting the whole list
   * follows `nextCursor` (`readAllTenants` in src/api/tenants.ts).
   */
  listTenants(params?: ListTenantsParams): Promise<TenantPage>;
  /**
   * `GET /admin/tenants`, the platform's directory, with the account's
   * WEB_GLOBAL session: the product's Platform companies (TAS-521) and Taska
   * Admin's grants form (TAS-511). Never a membership source. An answer that
   * cannot be verified rejects rather than reading as a shorter list.
   */
  listAdministrativeTenants(params?: ListTenantsParams): Promise<TenantPage>;
  /**
   * Makes `tenantId` this tab's company and answers the workspace — the one
   * call a shell makes when the address names a company. Nothing is sent when
   * the tab already holds that company's session; otherwise the context epoch
   * moves (every answer of the previous company is discarded), the previous
   * company session is revoked best-effort, and `POST /auth/tenant-sessions`
   * creates this tab's own. Its refusal — `403 MEMBERSHIP_INACTIVE`, `404
   * TENANT_NOT_FOUND`, a lifecycle's answer — rejects the call and leaves the
   * tab with no company. **The server decides entry**, never the list's
   * `lifecycle` (api-contract-guard B4).
   *
   * A duplicated tab (it inherited a copy of another tab's `sessionStorage`)
   * never uses, renews or revokes the copied credentials: it waits briefly for
   * the session's ownership lock, and failing that mints its own before this
   * answers (§3).
   */
  enterCompany(tenantId: string): Promise<Workspace>;
  /** "Choose a company": the epoch moves, the tab's company session is revoked best-effort, the tab has none. */
  leaveCompany(): Promise<void>;
  /** The tab's company once this tab owns its session; `null` before, between and after. Synchronous, for a guard. */
  currentWorkspace(): Workspace | null;
  /**
   * The tab's company once it is known: after a reload's or a duplicated
   * tab's restoration and any switch already asked for. `null` for a tab with
   * none — and always in today's build. For an address without a company,
   * which opens in the tab's (DESIGN.md §5.1).
   */
  settleWorkspace(): Promise<Workspace | null>;
  /** Fires whenever `currentWorkspace()` may answer something else — for `useSyncExternalStore`. */
  onWorkspaceChange(listener: () => void): () => void;
  /** Fires when the tab's company closed mid-work (see `WorkspaceClosedEvent`). Returns an unsubscribe. */
  onWorkspaceClosed(listener: (event: WorkspaceClosedEvent) => void): () => void;
  /** Fires when a content read met a company that has never opened (see `WorkspacePendingEvent`). Never in today's build. */
  onWorkspacePending(listener: (event: WorkspacePendingEvent) => void): () => void;
  /** Fires when the tab's company turns out to have been left (see `WorkspaceLeftEvent`, TAS-502). Never in today's build. */
  onWorkspaceLeft(listener: (event: WorkspaceLeftEvent) => void): () => void;
  /**
   * Fires when a read found the tab's company's content closed by a pause or a
   * block, and when that mark is lifted (see `WorkspaceRestrictedEvent`,
   * TAS-504). Never in today's build.
   */
  onWorkspaceRestricted(listener: (event: WorkspaceRestrictedEvent) => void): () => void;
  /**
   * `taska.lastCompany` for the signed-in account — the company to suggest to a
   * tab that has none (DESIGN.md §5.1). A hint; it opens nothing.
   */
  lastCompanyHint(): string | null;
  /**
   * The id of the account this tab holds a session for, or `null` — a read of
   * what the tab holds, never a request (TAS-508: a lost deletion belongs to
   * the account that sent it, api-contract-guard build note 2). Changes are
   * told by `onWorkspaceChange`. `null` in today's build.
   */
  currentAccountId(): string | null;
  /** Storage owner read without waiting for the browser storage event; for account-bound outcomes. */
  observedAccountId(): string | null;
  accountMfaVerified(): boolean;
  /** The locally held family, when the stored account still matches it. */
  currentAccountSessionId(): string | null;
  /** Account cache generation; local completion of sign-in retains its continuation. */
  accountContextVersion(): number;

  /*
   * Creating a company (TAS-501), on the B2B blueprint's routes — of them only
   * `getTenant` is in the gateway contract (src/api/tenants.ts); of the other
   * four `createTenant` is 405 `METHOD_NOT_ALLOWED` (the path is mapped for GET)
   * and the rest the static-resource 404. Today's build refuses all five without a
   * request (`TenancyUnavailableError`).
   */

  /**
   * `GET /billing/plans` — public metadata, sent with no credential. One page,
   * every state; the screen keeps `PUBLISHED` (`readAllPlans` follows the
   * cursor). Nothing in it says whether FREE is still the reader's (ask A10).
   */
  listBillingPlans(params?: ListBillingPlansParams): Promise<PlanVersionPage>;
  /**
   * `POST /tenants` with the **account session**, from inside a company too
   * (api-contract-guard B1) — `Idempotency-Key` is the caller's, and a retry
   * sends the same key with the same body (`src/api/tenantCreation.ts`). 202
   * `{tenant, operation}` on the first send and on a replay. Refusals: 400
   * `VALIDATION_FAILED` (name or plan, without violations), 409
   * `FREE_ELIGIBILITY_USED`, 409 `IDEMPOTENCY_CONFLICT` (the key with another
   * body), 404 `TENANT_NOT_FOUND` (a replay of a deleted company), 422, 429
   * (`refusalRetryAfter`), 503.
   */
  createTenant(input: CreateTenantInput, idempotencyKey: string): Promise<CreateTenantResult>;
  /** `GET /tenants/{tenantId}` with the tab's company session of that company. */
  getTenant(tenantId: string): Promise<Tenant>;
  /** `GET /tenants/{tenantId}/operations/{operationId}` with the tab's company session. */
  getTenantOperation(tenantId: string, operationId: string): Promise<TenantOperation>;
  /** Validate the frozen owner session before refreshing destructive confirmation reads. No HTTP. */
  assertTenantDeletionContext(): void;
  /** TAS-506: company owner, WEB_TENANT, distinct challenge and deletion keys. */
  createTenantDeletionChallenge(tenantId: string, channel: DeletionChannelName, idempotencyKey: string): Promise<TenantDeletionChallenge>;
  deleteTenant(tenantId: string, body: DeleteTenantBody, version: string, idempotencyKey: string, options?: DeleteTenantOptions): Promise<TenantOperation>;
  /** Actor's operation with WEB_GLOBAL, independent of the currently open company. */
  getTenantDeletionOperation(tenantId: string, operationId: string): Promise<TenantOperation>;

  /**
   * `POST /tenants/{tenantId}/cancel-creation` with the company session,
   * `Idempotency-Key` and `If-Match: "{version}"`; 200 `Tenant`
   * (`OWNER_CANCELLED`). Owner only (403 `OWNER_REQUIRED`); 409
   * `INVALID_STATE` once it is no longer awaiting payment, 409
   * `PAYMENT_PENDING`, 412 for a stale version.
   */
  cancelTenantCreation(tenantId: string, version: string, idempotencyKey: string): Promise<Tenant>;

  /*
   * A company's members, invitations and seats (TAS-502), on the B2B
   * blueprint's routes — none of them on the stand (docs/ai/API-DIVERGENCE.md
   * «TAS-502»). Each goes with the tab's company session and only for the
   * company the tab holds; a call for another is refused without a request
   * (`WorkspaceClosedError`). `version` is the row's from the last list read,
   * sent verbatim as `If-Match: "{version}"`; `idempotencyKey` is the caller's,
   * one per confirmed intent and the same on every retry of it. **No write
   * here is optimistic** (DESIGN.md §4.38): a screen re-reads the list after
   * each. Today's build refuses all eleven without a request
   * (`TenancyUnavailableError`).
   */

  /** `GET /tenants/{tenantId}/members` — one page, as sent (`readAllPages` follows the cursor). */
  listTenantMembers(tenantId: string, params?: ListCompanyPageParams): Promise<MembershipPage>;
  /**
   * `PATCH /tenants/{tenantId}/members/{userId}/role` — 200 `Membership`.
   * Refusals: 403 `SCOPE_DENIED` / `READ_ONLY`, 404 `RESOURCE_NOT_FOUND`, 409
   * `OWNER_MEMBERSHIP_PROTECTED` / `LAST_ADMIN` / `INVALID_STATE`, 412 / 428
   * `VERSION_CONFLICT`.
   */
  setTenantMemberRole(
    tenantId: string,
    userId: string,
    role: KnownMembershipRole,
    version: string,
    idempotencyKey: string,
  ): Promise<Membership>;
  /** `PATCH /tenants/{tenantId}/members/{userId}/state` — suspend or reactivate; 200 `Membership`, the refusals of the role's. */
  setTenantMemberState(
    tenantId: string,
    userId: string,
    state: "ACTIVE" | "SUSPENDED",
    version: string,
    idempotencyKey: string,
  ): Promise<Membership>;
  /** `DELETE /tenants/{tenantId}/members/{userId}` — 202 `Operation`, read with `getTenantOperation` until it ends. */
  removeTenantMember(tenantId: string, userId: string, version: string, idempotencyKey: string): Promise<TenantOperation>;
  /**
   * `POST /tenants/{tenantId}/leave` `{confirmed: true}`, no `If-Match`. On a
   * 202 whose operation is not `FAILED` the tab's company session is released
   * before this answers. `null`: a retry of a leave whose answer never came was
   * refused 401/403/404 — the reader has already left (B6). While it is out, no
   * refusal closes the company (§4.35 is never drawn for one's own leaving).
   */
  leaveTenant(tenantId: string, idempotencyKey: string): Promise<TenantOperation | null>;
  /**
   * `GET /tenants/{tenantId}/invitations` — a company admin's read only (`TENANT_ADMIN_OR_ADMIN_READ`);
   * `state` filters by the effective state before paging (develop `38459ba2`).
   */
  listTenantInvitations(tenantId: string, params?: ListInvitationPageParams): Promise<InvitationPage>;
  /** `POST /tenants/{tenantId}/invitations` — 201 `Invitation`; 422 `QUOTA_EXCEEDED` when no seat is free. */
  createTenantInvitation(tenantId: string, input: CreateInvitationInput, idempotencyKey: string): Promise<Invitation>;
  /** `POST /tenants/{tenantId}/invitations/{invitationId}/resend` — 200 `Invitation`; `expiresAt` unchanged, no seat taken. */
  resendTenantInvitation(tenantId: string, invitationId: string, idempotencyKey: string): Promise<Invitation>;
  /** `DELETE /tenants/{tenantId}/invitations/{invitationId}` with `If-Match` — 204; its seat is released. */
  revokeTenantInvitation(tenantId: string, invitationId: string, version: string, idempotencyKey: string): Promise<void>;
  /** `GET /tenants/{tenantId}/quotas` — the seats come from here and from nowhere else (api-contract-guard B4). */
  getTenantQuotas(tenantId: string): Promise<QuotaSnapshot>;
  /**
   * A new company session for the tab's company — after a change to the
   * reader's own membership, so that nothing cached under the old role
   * survives (the orchestrator's ruling 3 on TAS-502). The shell remounts on
   * the same route; nothing is said. Not a gateway route of its own: it is
   * `POST /auth/tenant-sessions` and a best-effort revoke of the old session.
   */
  reenterCompany(tenantId: string): Promise<void>;

  /*
   * The company itself — its name, its owner and its pause (TAS-504), on the
   * B2B blueprint's routes. Rename, pause and resume are in the gateway
   * contract at develop `a0499412` (src/api/tenants.ts); the transfer and the
   * subscription are the static-resource 404 (docs/ai/API-DIVERGENCE.md
   * «TAS-504»). Each goes with the tab's company session and only for the
   * company the tab holds; a call for another is refused without a request
   * (`WorkspaceClosedError`). The four commands carry `If-Match: "{version}"`
   * — `Tenant.version` from the last `getTenant` (ask A31) — and the caller's
   * `Idempotency-Key`, one per confirmed intent and the same on every retry of
   * it; each answers 200 `Tenant`. **None is optimistic** (DESIGN.md §4.39).
   * The owner only: 403 `OWNER_REQUIRED` for anybody else. Today's build
   * refuses all five without a request (`TenancyUnavailableError`).
   */

  /**
   * `PATCH /tenants/{tenantId}` `{name}` — the name sent trimmed, 1–120 code
   * points, no control character (`tenantNameProblem`). Develop's refusals at
   * `a0499412`: 400 `VALIDATION_FAILED` (`details.field` `name`, `reasons`
   * `INVALID_NAME`; no `violations`), 403 `OWNER_REQUIRED`, 404
   * `TENANT_NOT_FOUND`, 409 `INVALID_STATE` / `PAYMENT_PENDING` /
   * `IDEMPOTENCY_CONFLICT`, 412 / 428 `VERSION_CONFLICT`, 429. No restriction
   * refuses it there: a paused or blocked company is renamed. The blueprint,
   * and the mock, say 403 `READ_ONLY` with every restriction; the mock's 400
   * also names the field as a violation. The same key and request replay the
   * saved 200.
   */
  renameTenant(tenantId: string, name: string, version: string, idempotencyKey: string): Promise<Tenant>;
  /**
   * `PUT /tenants/{tenantId}/pause` `{confirmed: true}`. Develop's refusals at
   * `a0499412`: 403 `OWNER_REQUIRED`; 403 `CAPABILITY_DISABLED` with `reasons`
   * `PLATFORM_BLOCK` or `PAYMENT_DISPUTE` (that one, the block first; the
   * blueprint says `READ_ONLY`), or with none (owner pauses switched off,
   * D93/D94); 404 `TENANT_NOT_FOUND`; 409 `INVALID_STATE` / `PAYMENT_PENDING` /
   * `IDEMPOTENCY_CONFLICT`; 412 / 428 `VERSION_CONFLICT`; 422
   * `CONFIRMATION_REQUIRED`; 429; 503 `POLICY_NOT_CONFIGURED`. The same key and
   * request replay the saved 200 before any restriction or flag. Already
   * paused: 200 at the same version.
   */
  pauseTenant(tenantId: string, version: string, idempotencyKey: string): Promise<Tenant>;
  /**
   * `DELETE /tenants/{tenantId}/pause`, no body, no question — the owner's
   * pause only; a block stays. Refused as a pause is, without the flag and the
   * 422: under a block or a dispute 403 `CAPABILITY_DISABLED` with that reason.
   * Not paused: 200 at the same version.
   */
  resumeTenant(tenantId: string, version: string, idempotencyKey: string): Promise<Tenant>;
  /**
   * `POST /tenants/{tenantId}/ownership-transfer` `{newOwnerUserId, confirmed:
   * true}`, no OTP (D248). Refusals: 403 `OWNER_REQUIRED` — also what a retry
   * after a lost success may answer (ask A33) —, `READ_ONLY` (`reasons`),
   * `CAPABILITY_DISABLED`; 404 `RESOURCE_NOT_FOUND` (the recipient); 409
   * `INVALID_STATE` (a FREE company, no paid coverage, a recipient not
   * `ACTIVE` — ask A32); 412 / 428; 422; 429.
   */
  transferTenantOwnership(tenantId: string, newOwnerUserId: string, version: string, idempotencyKey: string): Promise<Tenant>;
  /**
   * `GET /tenants/{tenantId}/billing/subscription` — the owner's read only
   * (403 `OWNER_REQUIRED` for anybody else); never asked for a reader who is
   * not the owner (api-contract-guard B5).
   */
  getSubscription(tenantId: string): Promise<Subscription>;
  /**
   * `GET /tenants/{tenantId}/billing/entitlement` (TAS-512) — every member's
   * read of the plan the company is on and its limits, with the tab's company
   * session of that company only (another company: `WorkspaceClosedError`, no
   * request). Narrowed to `tenantId`, `version`, `planVersionId` and `limits`:
   * `validUntil`, `coveragePeriodId` and `features` are never kept
   * (api-contract-guard B1). An answer naming another company rejects
   * (`ForeignCompanyAnswerError`, B3). Its refusal closes nothing but what
   * every request's closing codes close. Today's build refuses it without a
   * request (`TenancyUnavailableError`).
   */
  getEntitlement(tenantId: string): Promise<Entitlement>;
  /**
   * `GET /tenants/{tenantId}/projects/{projectId}/task-quota` (TAS-528, the
   * blueprint's `getProjectTaskQuota`, TAS-460 — not on the stand) — the
   * project's lifetime issue counter, `project.read` for any role, with the
   * tab's company session of that company only (another company:
   * `WorkspaceClosedError`, no request). A read (`read: true`, not content):
   * its `CAPABILITY_DISABLED` is an answer about the company. Narrowed to
   * `ProjectTaskQuota`; an answer of another kind or naming another project
   * rejects (`TaskQuotaAnswerError`). **It authorises nothing** — the create
   * checks and counts in its own transaction (contracts.md:101), and nothing
   * here is ever incremented. Refusals: 400, 401, 403 (`SCOPE_DENIED`, the
   * closing codes, `CAPABILITY_DISABLED` with reasons), 404
   * `RESOURCE_NOT_FOUND` (a project the reader cannot read, concealed), 409
   * `PAYMENT_PENDING` / `INVALID_STATE`, 429, 503. Today's build refuses it
   * without a request (`TenancyUnavailableError`).
   */
  getProjectTaskQuota(tenantId: string, projectId: string): Promise<ProjectTaskQuota>;
  /**
   * `POST /tenants/{tenantId}/projects/{projectId}/deletion` (TAS-531,
   * `ProjectDeletionController.java:39`) — the permanent deletion, with the
   * tab's company session of that company only (another company:
   * `WorkspaceClosedError`, no request). `Idempotency-Key` is the caller's,
   * one per confirmed intent; `If-Match: "{version}"` the project's version as
   * last read; the body exactly `{confirmed: true, confirmedProjectKey}`, the
   * key as typed (trimmed by the caller). 202 `Operation` `PROJECT_DELETE`,
   * read with `getTenantOperation` until it ends; an answer whose `tenantId`
   * or `resourceId` names another company or project rejects
   * (`ForeignCompanyAnswerError`). From the 202 the server hides the project
   * from every read; its place in the company's usage is held until
   * `SUCCEEDED`. Refusals: 400 `VALIDATION_FAILED`, 401, 403 (`SCOPE_DENIED`,
   * `READ_ONLY` with reasons, the closing codes), 404 (concealed), 409
   * `IDEMPOTENCY_CONFLICT` and codes outside the contract's dictionary
   * (`PROJECT_DELETING`, A191 — branched on the status), 412 and 428
   * `VERSION_CONFLICT`, 422 `CONFIRMATION_REQUIRED`, 429, 503. Today's build
   * refuses it without a request (`TenancyUnavailableError`).
   */
  deleteProjectIrreversibly(
    tenantId: string,
    projectId: string,
    confirmation: { version: string; confirmedProjectKey: string },
    idempotencyKey: string,
  ): Promise<TenantOperation>;
  /**
   * `GET /tenants/{tenantId}/activity?limit&actorUserId&kind…&cursor`
   * (TAS-524) — the company's log, newest first, for its admins and owner;
   * **a route the frontend proposed on TAS-523, not in the blueprint**
   * (docs/ai/API-DIVERGENCE.md «TAS-524»). One page, as sent: `kind` repeated,
   * sorted and de-duplicated; a page is never sorted, merged or de-duplicated
   * here. With the tab's company session of that company only (another
   * company: `WorkspaceClosedError`, no request). Control plane — no `read`
   * option: its refusal marks nothing and its success lifts no pause mark.
   * Any record naming another company fails the page
   * (`ForeignCompanyAnswerError`). Refusals: 400 `VALIDATION_FAILED`
   * (violations name `limit`, `actorUserId`, `kind` or `cursor`), 403
   * `SCOPE_DENIED` (not an admin), 409 `INVALID_STATE`, 429, 503 — and the
   * closing codes every request has. Today's build refuses it without a
   * request (`TenancyUnavailableError`).
   */
  listTenantActivity(tenantId: string, params?: ListTenantActivityParams): Promise<CompanyActivityPage>;

  /*
   * The company's work export (TAS-505, DESIGN.md §4.46), on the B2B
   * blueprint's routes — none of them on the stand (docs/ai/API-DIVERGENCE.md
   * «TAS-505»). Each goes with the tab's company session and only for the
   * company the tab holds (another company: `WorkspaceClosedError`, no
   * request). Today's build refuses all three without a request
   * (`TenancyUnavailableError`).
   */

  /**
   * `POST /tenants/{tenantId}/exports` `{includeAttachments, format:
   * "JSON_ZIP"}` with the caller's `Idempotency-Key` — one per press, and the
   * same key with the same body only on a retry after no answer
   * (api-contract-guard ruling 6). 202 `Export`, on the first send and on a
   * replay. Not a read: its refusal is its own and marks nothing. An answer
   * naming another company rejects (`ForeignCompanyAnswerError`); one without
   * an export rejects with a plain error.
   */
  createTenantExport(tenantId: string, input: CreateExportInput, idempotencyKey: string): Promise<Export>;
  /**
   * `GET /tenants/{tenantId}/exports/{exportId}` — a read (`{read: true}`), so
   * a content refusal is an answer about the company (§4.35); its success
   * lifts no mark. An answer naming another company
   * (`ForeignCompanyAnswerError`) or another export
   * (`ForeignExportAnswerError`) rejects.
   */
  getTenantExport(tenantId: string, exportId: string): Promise<Export>;
  /**
   * `GET /tenants/{tenantId}/exports/{exportId}/content` — the archive, read
   * whole into memory (ask A158b), as a read through the session layer: a 401
   * renews and retries, a moved context aborts it. `signal` is the reader's
   * Cancel (an `AbortError`); `onProgress` hears the bytes as they arrive. A
   * refusal is the same Problem as every other route's; a body that stops
   * half-way is a failure with no status, as no answer is. Never cached.
   */
  downloadTenantExport(tenantId: string, exportId: string, options?: DownloadExportOptions): Promise<Blob>;

  /*
   * The account's own credentials (TAS-527), on the B2B blueprint's routes —
   * none of them on the stand (docs/ai/API-DIVERGENCE.md «TAS-527»). Each
   * carries the caller's `Idempotency-Key`: one per press, and the same key
   * with the same body on a retry of a press whose answer never came (the
   * orchestrator's decision 7). **None is optimistic.** Today's build refuses
   * all six without a request (`TenancyUnavailableError`), and
   * `onAccountChanged` never fires there.
   *
   * Refusals are read through `src/api/errors.ts`. Since develop `270ac16d`
   * (TAS-479, TAS-559) the email change has codes of its own — 409
   * `EMAIL_IN_USE` for a taken address, 403 `OPERATOR_REQUIRED` for a Taska
   * administrator — and a wrong password or code is a 400 violation on
   * `currentPassword` / `code` whose message is always the literal «Invalid
   * value»: a screen keys on the violation's `field`, never on its words.
   */

  /**
   * `POST /auth/password-recovery` `{email}` — public, sent with no credential.
   * **202 for every address**, known or not (no account enumeration): the
   * answer is narrowed to its wait and nothing else, so the screen that shows
   * it cannot branch on anything else either. 400 `VALIDATION_FAILED` with a
   * violation on `email`; 429 with `Retry-After`; 503.
   */
  requestPasswordRecovery(email: string, idempotencyKey: string): Promise<DeliveryAcknowledgement>;
  /**
   * `POST /auth/password-recovery/complete` `{token, newPassword}` — public,
   * the emailed token in the body. 204, and the server ends every session and
   * grant of the account (contracts.md, the recovery token's row); signing
   * this browser out is the caller's, once the 204 is in hand. The blueprint
   * leaves a dead token's answer unstated (A101).
   */
  completePasswordRecovery(token: string, newPassword: string, idempotencyKey: string): Promise<void>;
  /**
   * `PUT /account/password` `{currentPassword, newPassword}` with the
   * **account session** (WEB_GLOBAL), from inside a company too. 204; then every
   * tab of the account is told (`onAccountChanged`). A 401 that a renewal does
   * not cure is answered as it came, never as the account dying (F3).
   */
  changeAccountPassword(currentPassword: string, newPassword: string, idempotencyKey: string): Promise<void>;
  /**
   * `POST /account/email-changes` `{newEmail, currentPassword?}` with the
   * account session — 201 `EmailChangeChallenge`: an 8-digit code goes to
   * `maskedDestination`, to be typed in, and `retryAfterSeconds` says when a
   * new one may be asked for. `currentPassword` is `null` for an account with
   * no password: the server then takes a provider sign-in of the last five
   * minutes instead. An answer whose `purpose` is not `CHANGE_EMAIL` rejects as
   * malformed.
   */
  requestAccountEmailChange(newEmail: string, currentPassword: string | null, idempotencyKey: string): Promise<EmailChangeChallenge>;
  /**
   * `POST /account/email-changes/{challengeId}/resend` with the account
   * session, no body (TAS-559) — 201 `EmailChangeChallenge` of the same
   * challenge with a new code: the old code is dead, `expiresAt` and the
   * attempts unchanged. The server allows three, each 60 s after the last, and
   * answers both an early and an exhausted press 429 `RATE_LIMITED` with
   * `Retry-After: 60`. A 201 for another challenge rejects as malformed.
   */
  resendAccountEmailChange(challengeId: string, idempotencyKey: string): Promise<EmailChangeChallenge>;
  /**
   * `POST /account/email-changes/confirm` `{challengeId, code}` with the
   * account session — 204, then every tab of the account is told and re-reads
   * `GET /users/me`. 422 `CONFIRMATION_EXPIRED` for a code past its time.
   */
  confirmAccountEmailChange(challengeId: string, code: string, idempotencyKey: string): Promise<void>;
  /**
   * Fires when the account's password or email changed — in this tab after
   * the command's 204, or in another tab of the same account. A data-free
   * signal: what changed is read again from the server. Returns an unsubscribe.
   */
  onAccountChanged(listener: () => void): () => void;

  /*
   * Deleting the account (TAS-508; the gateway's at develop `270ac16d`,
   * TAS-461 — docs/ai/API-DIVERGENCE.md «TAS-508», «TAS-559»). All three
   * go with **the account session**, WEB_GLOBAL, from inside a company too,
   * and from `/delete-account` outside every company. Today's build refuses
   * all three without a request (`TenancyUnavailableError`). **Nothing is
   * optimistic.**
   */

  /**
   * `GET /account/deletion-prerequisites` — the server's preflight over every
   * membership: whether the account may be deleted and why not (`reason`), the
   * companies it owns — named, with the ways out of each — and those where it
   * is the last active admin (counts authoritative, the rest a sample), the
   * channels a code can go to, and whether the deletion policy is provisioned.
   * A 200 that does not narrow rejects as malformed (`MalformedAnswerError`):
   * never a way on.
   */
  getAccountDeletionPrerequisites(): Promise<DeletionPrerequisites>;
  /**
   * `POST /account/deletion-challenges` `{channel}` — 201
   * `AccountDeletionChallengeDto` with purpose `DELETE_ACCOUNT`: an 8-digit
   * code goes to the channel chosen among the read's `channels`. One key per
   * channel: the same key for the other channel is 409 `IDEMPOTENCY_CONFLICT`;
   * a TELEGRAM unlinked meanwhile is 409 `INVALID_STATE`. An answer for
   * another purpose, or without an id, rejects as malformed. No resend: a new
   * challenge with a new key is the way to a new code (60 s apart, else 429).
   */
  createAccountDeletionChallenge(channel: DeletionChannelName, idempotencyKey: string): Promise<AccountDeletionChallenge>;
  /**
   * `POST /account/deletion` `{challengeId, code, confirmed: true}` — 202
   * `Operation`. Answers the operation, or `null` for a 202 whose body does not
   * narrow, which is accepted all the same (api-contract-guard B3b). From the
   * send on, an answer is never discarded because the account's epoch moved
   * (B4): a 202 that arrives is answered; a moved epoch rejects
   * `DeletionUnconfirmedError` — the outcome is unknown. A 401 the session
   * cannot repair is that too **only after an unknown answer**
   * (`options.afterUnknown`, build note 1); on any other press it was refused
   * at authentication, and is the account commands' own: a refused renewal
   * signs every tab out (`WorkspaceClosedError`), a 401 after a renewal is
   * answered as it came. Signing this browser out after an outcome is the
   * caller's.
   *
   * The retry after an unknown answer goes **with the bearer the unknown
   * press went with** (TAS-559 guard 3.5): the server replays a deletion by
   * that bearer's digest, the challenge and the code, before it looks at the
   * session — and answers another bearer on a challenge that already has an
   * operation 404. The session layer keeps that bearer in memory for the same
   * challenge and code, sends it unrenewed, and reads a 401 on it as
   * `DeletionUnconfirmedError`.
   */
  deleteAccount(
    challengeId: string,
    code: string,
    idempotencyKey: string,
    options?: DeleteAccountOptions,
  ): Promise<AccountDeletionOperation | null>;

  /*
   * Accepting a company invitation (TAS-503), on the B2B blueprint's two public
   * routes — neither on the stand (docs/ai/API-DIVERGENCE.md «TAS-503»). Today's
   * build refuses both without a request (`TenancyUnavailableError`).
   */

  /**
   * `POST /tenant-invitations/preview` `{token}` — **always with no
   * credential**, signed in or not and from inside a company too:
   * `requiresAccount` describes the invited address, not the session
   * (api-contract-guard Q4). A fresh `Idempotency-Key` per send; nothing is
   * spent. Only a 200 is an answer — another 2xx rejects
   * `UnconfirmedInvitationAnswerError`, a 200 without a boolean
   * `requiresAccount` `UnusableInvitationAnswerError`. Its 401 is a refusal of
   * the link and never a session's death: no refresh, no `onSessionExpired`.
   * Refusals the UI reads (the blueprint names only the expiry, ask A129): 400
   * `VALIDATION_FAILED` (the token's shape), 401 / 404 `RESOURCE_NOT_FOUND`
   * (unknown, replaced by a resend, revoked), 409 `INVALID_STATE` (accepted),
   * 422 `INVITATION_EXPIRED`, 429, 503.
   */
  previewTenantInvitation(token: string): Promise<TenantInvitationPreview>;
  /**
   * `POST /tenant-invitations/accept` with the caller's `Idempotency-Key`, the
   * same on every retry of one press, and the body exactly
   * (`acceptTenantInvitationBody`). `existing`: the **account session**
   * (WEB_GLOBAL), never the tab's company session, guarded by the account
   * epoch as `createTenant` is — a sign-out or another account meanwhile
   * answers `WorkspaceClosedError` — and a 401 rotates the account family once
   * and sends the same key and body again. `new`: no credential, so a foreign
   * session is neither sent nor touched, and a 401 is that request's refusal
   * (an account exists for the address), never a session's death. 200 only
   * (another 2xx: `UnconfirmedInvitationAnswerError`). The answer carries no
   * session: a new identity signs in afterwards like anybody else.
   */
  acceptTenantInvitation(input: AcceptTenantInvitationInput, idempotencyKey: string): Promise<TenantInvitationAcceptance>;

  /** Current buyer for future invoices only (TAS-356); version 0 before creation. */
  getBillingProfile(tenantId: string): Promise<BillingProfile>;
  /** Replace the profile with its GET version and one stable UUID per command. */
  putBillingProfile(tenantId: string, buyer: BillingBuyer, version: string, idempotencyKey: string): Promise<BillingProfile>;

  /*
   * A company's invoices and their hosted checkout (TAS-513), on the B2B
   * blueprint's routes — none of them on the stand (docs/ai/API-DIVERGENCE.md
   * «TAS-513»). The owner's only: 403 `OWNER_REQUIRED` for anybody else, and a
   * screen never asks for a reader who is not `getTenant().ownerId`
   * (api-contract-guard §7). Each goes with the tab's company session of that
   * company only (another company: `WorkspaceClosedError`, no request); an
   * answer naming another company — or another invoice or checkout than the
   * one asked for — rejects (`ForeignCompanyAnswerError`). Control plane: a
   * refusal marks nothing. **Nothing here is payment evidence but
   * `Invoice.state = PAID`** — a checkout's `SUCCEEDED` is an observation, and
   * a return address says nothing at all. No `createInvoice`: every invoice is
   * the server's to issue (A53, A62, the renewal calendar), and since TAS-514
   * nothing switches an issued invoice's method either (A78). Today's build
   * refuses all of them without a request (`TenancyUnavailableError`).
   */



  /**
   * `GET /tenants/{tenantId}/billing/invoices` — one page, as sent
   * (`readAllInvoices` follows the cursor). Each row the list's shape: no
   * buyer, seller, lines or FX quote; a WIRE invoice in EUR carries its bank
   * details (`wireInstructions`, all five or none — TAS-514 §2).
   */
  listInvoices(tenantId: string, params?: ListCompanyPageParams): Promise<InvoicePage>;
  /**
   * `GET /tenants/{tenantId}/billing/invoices/{invoiceId}` — the whole
   * invoice (TAS-514 §1, §2): the list's fields and its snapshots as issued
   * (buyer, seller, lines, FX quote), never merged with the company's data
   * now. Never the coverage period: it is not on the wire (A82).
   */
  getInvoice(tenantId: string, invoiceId: string): Promise<InvoiceDetail>;
  /**
   * `GET /tenants/{tenantId}/billing/invoices/{invoiceId}/document` (TAS-514
   * §3) — the invoice's PDF by an authenticated fetch with the tab's company
   * session (`Accept: application/pdf, application/problem+json,
   * application/json`); «No presigned bearer URL». A 2xx that is not
   * `application/pdf` is `UnreadableAnswerError`; a refusal is the gateway's
   * `ApiError` with its request id — 403 `OWNER_REQUIRED`, 404 (no such invoice
   * here, or no document yet), 503 `POLICY_NOT_CONFIGURED` (no approved
   * format) / `DEPENDENCY_UNAVAILABLE`, 429 (A79). The bytes go to `saveBlob`
   * and nowhere else.
   */
  getInvoiceDocument(tenantId: string, invoiceId: string): Promise<InvoiceDocument>;
  /** Full subscription request, owner only even in financial READ_ONLY; same key and body on retries. */
  requestFullSubscriptionRefund(tenantId: string, input: FullRefundInput, idempotencyKey: string): Promise<Refund>;
  /**
   * `GET /tenants/{tenantId}/billing/refunds` (TAS-514) — one page, as sent
   * (`readAllRefunds` follows the cursor); the owner's (403 `OWNER_REQUIRED`
   * for anybody else). The optional original-invoice filter is sent to the server (TAS-620).
   */
  listRefunds(tenantId: string, params?: ListRefundParams): Promise<RefundPage>;
  /**
   * `GET /tenants/{tenantId}/billing/disputes` (TAS-516) — one page, as sent
   * (`readAllDisputes` follows the cursor); the owner's (403 `OWNER_REQUIRED`
   * for anybody else), never refused by a restriction. **No dispute names an
   * invoice or an amount** (A91): a screen never ties one to an invoice, or to
   * `Tenant.restrictions`.
   */
  listDisputes(tenantId: string, params?: ListCompanyPageParams): Promise<DisputePage>;
  /**
   * `GET /tenants/{tenantId}/capabilities` (TAS-514 Q3) — read for its
   * durations only: `WIRE_RECONCILIATION_TARGET_SECONDS`, or `null`. Every
   * member may read it; the screens ask only for an owner's open wire
   * invoice. Deployed on the gateway, missing from the vendored contract (F7).
   */
  getTenantCapabilities(tenantId: string): Promise<CompanyDurations>;
  /**
   * `POST /tenants/{tenantId}/billing/invoices/{invoiceId}/checkout` — body
   * exactly `{returnTarget, confirmed: true}`, the caller's `Idempotency-Key`,
   * one per payment attempt and the same on every retry of it
   * (`src/api/checkoutAttempt.ts`). 201 `Checkout`, whose page address lives
   * only inside the opaque `CheckoutRedirect`. Refusals: 403 `OWNER_REQUIRED`
   * / `READ_ONLY` / `CAPABILITY_DISABLED`, 409 `INVALID_STATE` (not payable,
   * or another attempt is active — A57) / `IDEMPOTENCY_CONFLICT`, 422
   * `CONFIRMATION_REQUIRED`, 429, 503 `POLICY_NOT_CONFIGURED` /
   * `DEPENDENCY_UNAVAILABLE` (A60).
   */
  createCheckout(tenantId: string, invoiceId: string, returnTarget: ReturnTarget, idempotencyKey: string): Promise<Checkout>;
  /** `GET /tenants/{tenantId}/billing/checkout/{checkoutId}` — the checkout as the server has it now. */
  getCheckout(tenantId: string, checkoutId: string): Promise<Checkout>;

  /*
   * A company's plan change, renewal and automatic payments (TAS-515), on the
   * B2B blueprint's routes — none on the stand, and on develop as gRPC only
   * (TAS-354; `setAutopayConsent` is TAS-355, not started) —
   * docs/ai/API-DIVERGENCE.md «TAS-515». The owner's only (403
   * `OWNER_REQUIRED`), with the tab's company session of that company
   * (another company: `WorkspaceClosedError`, no request); control plane, so
   * a refusal marks nothing. Each carries `If-Match: "{version}"` —
   * **`Subscription.version` from the last `getSubscription`, never
   * `AutopayMandate.version`** — and the caller's `Idempotency-Key`, one per
   * confirmed intent: a retry after an answer that never came sends the same
   * key, the same `If-Match` and the same body (api-contract-guard §2).
   * **None is optimistic** and no answer is cached: the screen reads the
   * subscription again. A 2xx naming another company is
   * `ForeignCompanyAnswerError`; one that is not an object is
   * `UnreadableAnswerError` — both leave the intent open. Today's build
   * refuses all four without a request (`TenancyUnavailableError`).
   */

  /**
   * `POST /tenants/{tenantId}/billing/plan-changes` `{planVersionId, currency,
   * paymentMethod, confirmed: true}`, in that order. 200 `PlanChange`: the
   * server's `effect` (IMMEDIATE, AFTER_PAYMENT, NEXT_PERIOD) and
   * `effectiveAt` are facts once recorded — there is no quote (A61).
   * Refusals: 400 `VALIDATION_FAILED`; 403 `OWNER_REQUIRED`; 404
   * `RESOURCE_NOT_FOUND` (not the latest published version); 409
   * `FREE_ELIGIBILITY_USED` / `INVALID_STATE` / `IDEMPOTENCY_CONFLICT`; 412,
   * 428; 422 `CONFIRMATION_REQUIRED`; 429; 503 `DEPENDENCY_UNAVAILABLE` /
   * `POLICY_NOT_CONFIGURED`.
   */
  changeSubscriptionPlan(tenantId: string, input: ChangePlanInput, version: string, idempotencyKey: string): Promise<PlanChange>;
  /** `PUT /tenants/{tenantId}/billing/renewal-cancellation` `{confirmed: true}` — 200 `Subscription`; 409 without a paid subscription. */
  cancelSubscriptionRenewal(tenantId: string, version: string, idempotencyKey: string): Promise<Subscription>;
  /** `DELETE /tenants/{tenantId}/billing/renewal-cancellation`, no body — 200 `Subscription`. */
  resumeSubscriptionRenewal(tenantId: string, version: string, idempotencyKey: string): Promise<Subscription>;
  /**
   * `PUT /tenants/{tenantId}/billing/autopay` `{consent: false, confirmed:
   * true}` — **withdrawal only**: `consent` is the literal `false`, so no
   * caller can send `true`; there is no source for a payment method or a
   * terms version (ask A67). `version` is `Subscription.version`
   * (`x-version-source`). 200 `AutopayMandate`, kept as its state only.
   */
  setAutopayConsent(tenantId: string, consent: false, subscriptionVersion: string, idempotencyKey: string): Promise<AutopayConsentResult>;

  /**
   * `GET /meta` — the enum dictionaries (backend TAS-217), read once per
   * session through `useMeta`. A dictionary the answer did not carry as a list
   * is `null`; a row without a usable `code` is dropped; nothing is checked
   * against this build's unions — the point of the route is the values this
   * build does not know yet. `actionChannels` (backend TAS-443) is the one
   * read as `[]` when missing: the contract added it as optional.
   */
  getMeta(): Promise<EnumDictionaries>;

  listProjects(): Promise<Project[]>;
  /**
   * `GET /projects` whole (TAS-592, DESIGN.md §4.59 R9): the projects
   * `listProjects` answers, and `deletions` — the company's unfinished
   * permanent deletions, which the server shows to their initiator and to the
   * company's admins (`RUNNING`, or `MANUAL_REVIEW`). One request; required by
   * the contract in both builds, so an answer without a `deletions` list
   * rejects (`MalformedProjectListError`). The classic mock answers none.
   */
  listProjectsWithDeletions(): Promise<ProjectList>;
  createProject(input: CreateProjectInput): Promise<Project>;
  /**
   * `GET /projects/{projectId}` — the project alone, membership-checked (a
   * non-member is a 403, a missing project a 404).
   *
   * Since TAS-251 the board's frame comes from `getProjectContext`, and no
   * screen calls this. It no longer second-guesses a context 404/403 either:
   * that was a compensation for the context's avatar failure and came out
   * under AGENTS.md's "No compensations for the backend". Kept for
   * reversibility (docs/ai/BACKLOG.md).
   */
  getProject(projectId: string): Promise<Project>;
  /**
   * `PATCH /api/v1/projects/{projectId}` — name, description and colour, and
   * nothing else. Answers with the whole project as the server now holds it.
   *
   * Backend PR #155 (TAS-145), merged and deployed: without a token the route
   * answers 401 on 2026-10-23, where it answered 405 before.
   *
   * What the Java does that the yml does not say, read out of
   * `ProjectController` and `ProjectServiceImpl` as merged, each of which
   * decides something in the UI:
   *
   * - **The body is checked first.** The gateway parses it by hand: an unknown
   *   or immutable key, a value that is not a string, a missing body, a `null`
   *   or blank `name` — all 400, before the project is looked up.
   * - **Then ADMIN only, refused with 403.** A missing project is `NOT_FOUND`,
   *   a 404; a non-member and a member below ADMIN both take
   *   `PERMISSION_DENIED`. So a 403 from this route is "not your project to
   *   edit" and must never be read as a dead session, and the control is not
   *   offered below ADMIN — while the server stays the authority either way.
   * - **Then the archive.** An archived project answers 400 `FAILED_PRECONDITION`
   *   with `details.reason: "PROJECT_ARCHIVED"` (`isProjectArchived`), after
   *   the role. The UI never offers this on an archived project.
   * - **An all-absent body is a 200, not a 400**, and equal values save
   *   nothing. A caller that sends no changes gets a successful no-op, so the
   *   UI does not need to defend against one; it declines to spend the request
   *   instead.
   * - **A concurrent edit is `ABORTED` → 409**, "Project was concurrently
   *   modified by another request, please retry". `isConflict` in
   *   `src/api/errors.ts` already matches both arms of that.
   * - **An explicit `null` clears `description` and `color`**, an absent key
   *   keeps them, and a blank description is stored as `null`. See
   *   `UpdateProjectInput`.
   * - **The answer carries `currentUserRole: "ADMIN"`** and `archivedAt: null`.
   *   A caller still keeps the role it already holds rather than taking one
   *   from a write answer.
   */
  updateProject(projectId: string, input: UpdateProjectInput): Promise<Project>;
  /**
   * `DELETE /api/v1/projects/{projectId}` — archives the project: a soft
   * delete that sets `archivedAt`, with no body on the request. Answers 200
   * with the project as stored, `archivedAt` set and `currentUserRole:
   * "ADMIN"`.
   *
   * Backend PR #159 (TAS-146), merged and deployed: without a token the route
   * answers 401 on 2026-10-23, where it answered 405 before.
   *
   * What the merged Java does, which every implementation reproduces:
   *
   * - **Idempotent.** A second call answers 200 with the original
   *   `archivedAt` and writes nothing — no second event, no second
   *   notification.
   * - **ADMIN only.** A missing project is 404 "Project not found"; a
   *   non-member and a member below ADMIN are both 403 `PERMISSION_DENIED`
   *   "Project ADMIN role is required". This route never answers
   *   `PROJECT_ARCHIVED`.
   * - **Afterwards the project leaves `GET /projects`** (and `/project-stats`)
   *   for every caller, and nothing lists it. `POST /projects/{id}/restore`
   *   (backend TAS-341, develop `a0499412`) restores one only in the native
   *   tenant profile; on the stand's classic profile it is not implemented
   *   (read in the Java, not measured), so this client offers no restore (API-DIVERGENCE «Project restore and the
   *   archive preconditions exist only in the native tenant profile»). It stays
   *   **readable** — `GET /projects/{id}`, the context, issues, the board,
   *   by-key, comments, watchers, work log, attachments — and **every write
   *   refuses** with 400 `FAILED_PRECONDITION`, "Project is archived",
   *   `details.reason: "PROJECT_ARCHIVED"` (`isProjectArchived`), checked after
   *   membership, so an outsider is told 403/404 as before.
   * - **Its members are told**: `PROJECT_ARCHIVED`, title "Project archived",
   *   body "Project {name} was archived", with `projectId` and no issue — every
   *   member at that moment but the one who archived it.
   */
  archiveProject(projectId: string): Promise<Project>;
  /**
   * `GET /projects/{projectId}/context` — the project, the reader's role in it,
   * its members, its labels and the workflow of every issue type it allows, in
   * one read (backend PR #169, TAS-212, in `docs/contract/openapi.yml`). The
   * board's only frame read since TAS-251; see `ProjectContext` for the shape.
   *
   * **Merged at develop `fa90b51` and deployed on stage 2026-10-12** (probed
   * without a token; the shape is not yet measured with one).
   *
   * What the Java does that the yml does not say, and every implementation
   * reproduces:
   *
   * - **All or nothing.** Any part failing fails the whole response with its
   *   own status; a type is omitted from `workflows` only on NOT_FOUND since
   *   backend TAS-533 (develop `d6eb264`, `ProjectServiceImpl.loadProjectWorkflows`).
   *   The yml's description still says otherwise; the Java wins.
   * - **A non-member is refused with 403, a `GLOBAL_ADMIN` included; a
   *   missing project is 404.**
   *   At head `a1bfe19` the code intends 200 with empty members and labels (its
   *   TODO says so), but the labels leg's denial arrives from issue-service as
   *   a gRPC `StatusRuntimeException`, which
   *   `ProjectServiceImpl.isPermissionDenied` (it matches only
   *   `DomainException`) does not catch, so the whole context fails
   *   `PERMISSION_DENIED` and answers 403. Removal: when the labels call
   *   carries the global role, or `isPermissionDenied` also matches a gRPC
   *   denial, the context answers 200 with empty parts and the mock must
   *   follow.
   * - **A 404 or 403 is not only about the project.** The members are enriched
   *   exactly as `listMembers` enriches them (`ProjectMemberServiceImpl` at
   *   #169): every avatar is HEADed and presigned per person with no per-row
   *   fallback, so one missing avatar object answers 404 and a storage refusal
   *   403 — the statuses of a missing project and of no access. There is no
   *   compensation: the board takes a 404/403 as the server states it and
   *   shows §4.18's screen, so a project with one unreadable avatar shows as
   *   not found. The backend ask — an unreadable avatar as `avatar: null`
   *   rather than a failed read — is a comment on TAS-212
   *   (docs/ai/API-DIVERGENCE.md).
   * - **The registry, in its order** (backend #212, #226): `issueTypes` is
   *   the project's issue types by `sortOrder`, then `code`, read through
   *   `toProjectIssueTypes` (src/api/issueTypes.ts) and never re-sorted; the
   *   first is the default. `workflows` holds one entry per registry type whose
   *   workflow read succeeded (see the first point), in no fixed order; an entry with no type at all (`null`) is dropped.
   * - Statuses and transitions are ordered by `sortOrder` and carry no
   *   timestamps; labels carry only `id`, `name` and `color`, unordered;
   *   members come by `userId`, and a name auth-service could not supply
   *   arrives as `""`.
   */
  getProjectContext(projectId: string): Promise<ProjectContext>;
  /**
   * The reader's own standing in one project: the role they hold, whether they
   * are a member at all, and whether the project exists.
   *
   * **There is no membership route, and none is coming**: backend TAS-137 put
   * the role on the project read instead. `GET /projects/{projectId}/membership`
   * answers the static-resource 404 (probed without a token on 2026-09-12 and
   * again on 2026-09-16, after TAS-137 deployed, each time against a control
   * that answered 401), so the `rest` leg derives all three from
   * `GET /projects/{projectId}`: that read is membership-checked — someone
   * else's project is a 403, not a 200 (TAS-154) — so a 200 settles `isMember`
   * and `projectExists`, and the role is the response's `currentUserRole`.
   *
   * Every 200 from that read states a role name: it refuses a non-member with
   * 403, and a member's role is never null (see `Project.currentUserRole`).
   * When the field is `null`, absent — as it was on every response before
   * TAS-137 deployed — or a value this build does not know, the answer is
   * `role: null`, and nothing is put in its place. Until TAS-226 that was
   * floored to `VIEWER`, which claimed a permission the server never stated and
   * left the board read-only without a word about why. The board now treats
   * `null` as it treats a failed read: nothing writable, and a banner saying so.
   * It resolves rather than rejects, because the read did not fail — a
   * rejection would bring the retry and the error classification of
   * `src/api/errors.ts` to a request that answered. Role gating hides UI; the
   * server stays authoritative either way.
   *
   * A failed project read rejects this call, in every implementation that
   * reads one. On the deployed stand that has been so since TAS-224 — until
   * then the `hybrid` mode (removed in TAS-209) answered without asking — so
   * the board's "your role could not be loaded" state (TAS-163) is reachable
   * there.
   */
  getMembership(projectId: string): Promise<ProjectMembership>;
  /**
   * Everyone on the project, each row carrying the display name and email the
   * server holds for them — `GET /projects/{projectId}/members`, unwrapped from
   * `members`.
   *
   * Backend TAS-137 (PR #152), merged into `develop` `1cfe4d79f074` and in
   * `docs/contract/openapi.yml`. Deployed: probed without a token on 2026-09-16
   * the route answers 401, where it answered 405 on 2026-09-12. The `rest` leg
   * was written against the PR before it merged, and it is the read the stand
   * makes.
   *
   * **An unreadable avatar object costs that member's avatar, not the read.**
   * auth-service presigns each avatar owner's object and, since TAS-225, falls
   * back per row (`enrichWithAvatarUrl` ends in `onErrorResume(…
   * withoutAvatar(user))`, read at backend develop `398285cde074`), so the row
   * arrives with `avatar: null` and the rest of the answer stands. Before that
   * commit one missing object failed the whole read with a 404. A read that
   * fails for its own reasons is still said almost nowhere: the board does not
   * retry a 404 or a 403, only the watcher section of an open issue says the
   * members could not be read, and only to an ADMIN. Everywhere else it is
   * silent — the assignee filter and the assignee chips offer nobody, and the
   * reporter reads "Unknown".
   *
   * `addedAt` and `addedBy` are not on the wire: `ProjectMemberDetailsDto` is
   * `userId`, `role`, `displayName`, `email` and an avatar, and nothing else. A
   * row's `role` may be `null`; see `ProjectMember` for why that is a real
   * answer rather than a defensive one.
   */
  listMembers(projectId: string): Promise<ProjectMember[]>;

  /**
   * The three member writes (TAS-158): add somebody by user id, change a
   * member's role, remove a member. In `docs/contract/openapi.yml` as
   * `addProjectMember`, `changeProjectMemberRole` and `removeProjectMember`.
   *
   * Deployed: probed without a token on 2026-09-16 at 21:37 UTC, `POST …/members`,
   * `PATCH …/members/{userId}` and `DELETE …/members/{userId}` each answer 401
   * and a `PUT` answers 405, where `GET /users/me` answered 401 and an unmapped
   * path the static-resource 404 as the controls. So on that stand a 404 from any
   * of the three is the resource's own answer rather than a missing route.
   *
   * **ADMIN of that project, and nobody else** — a `GLOBAL_ADMIN` included, who
   * gets no exemption. Hiding the controls below ADMIN is presentation; the
   * server decides, and a 403 arriving here is shown rather than swallowed.
   *
   * What the yml does not say, read out of `ProjectMemberValidatorImpl`,
   * `GrpcProjectService` and the gateway's `GatewayValidationExceptionHandler`
   * and `RestErrorMapper` at backend `develop` `1cfe4d79f074` — read, not
   * measured on the stand:
   *
   * - **The order of the refusals is the server's, and it is not the same for
   *   add as for the other two.** Shape comes first on all three. A missing or
   *   unrecognised `role` is `400 INVALID_ARGUMENT` "Invalid request parameters"
   *   from the gateway's own request validation
   *   (`GatewayValidationExceptionHandler`): the generated `RoleEnum.fromValue`
   *   refuses an unknown value while the body is decoded, and `@NotNull`
   *   refuses a missing one, so `ProjectMapper.toGrpcProjectRole`'s own 400 is
   *   not reached from these routes. It comes after the token check and before
   *   project-service is asked; an id `UUID.fromString` rejects is
   *   `400 INVALID_ARGUMENT` from
   *   project-service's transport ("body.addedMemberId must be a valid UUID",
   *   `changedMemberId` and `deletedMemberId` on the other two), before any row
   *   is read. Then one locked read of the project's member rows
   *   (`getRequiredMembersInProject`, every ADMIN plus the actor and the target,
   *   `FOR UPDATE`) decides the rest. No rows at all — a
   *   project that does not exist — is `404 NOT_FOUND`. For **add**: an actor
   *   who is not ADMIN is `403 PERMISSION_DENIED`, then a target already on
   *   the project is `409 ALREADY_EXISTS`. For **change** and **remove**
   *   (backend PR #185, TAS-229): an actor who is not ADMIN is
   *   `403 PERMISSION_DENIED` — checked *before* the target, so a non-admin
   *   touching a non-member gets 403, not 404 — then a target who is not a
   *   member is `404 NOT_FOUND`, then the last-admin rule below.
   * - **The last ADMIN cannot be demoted or removed**: when the target is an
   *   ADMIN and the project has one ADMIN or fewer, both writes are
   *   `FAILED_PRECONDITION` — **400**, not 409 — saying "Can't modify last
   *   admin: …". That includes a `PATCH` to `ADMIN` itself. `isConflict`
   *   (src/api/errors.ts) reads it through the `code`, which is the only half
   *   that carries it.
   * - **An ADMIN may change or remove their own row** whenever another ADMIN
   *   exists, and loses the access with it. The caller refetches the reader's
   *   role afterwards rather than assuming the old one survived.
   * - **Add does not check that the user exists** (TAS-227). Any well-formed id
   *   is a 201, and `GET …/members` then returns that row with no name and no
   *   email — auth-service drops an id it has no user for from its lookup, and
   *   does not filter by status, so an INVITED or BLOCKED user comes back named.
   *   A member row without a name therefore means no account came back for its
   *   id. `MockTaskaApi` accepts an unknown id the same way; a mock that refused
   *   one would be a false statement about this route.
   *
   * An id that is not in the canonical 8-4-4-4-12 form is refused before the
   * request by every implementation (`isUserId`, src/api/members.ts), which is
   * stricter than the server's own parse and says why there.
   *
   * Both answers are `ProjectMemberWriteResult` — `projectId`, `userId` and
   * `role`, and nothing about the person. The member list is what names them.
   */
  addProjectMember(projectId: string, userId: string, role: ProjectRole): Promise<ProjectMemberWriteResult>;
  /**
   * `PATCH /projects/{projectId}/members/{userId}` with `{ role }`, 200. The
   * refusals and their order are listed on `addProjectMember` above.
   */
  changeProjectMemberRole(projectId: string, userId: string, role: ProjectRole): Promise<ProjectMemberWriteResult>;
  /**
   * `DELETE /projects/{projectId}/members/{userId}`, 204 with no body. The
   * refusals and their order are listed on `addProjectMember` above.
   *
   * Nothing else goes with the row. project-service deletes the membership and
   * writes a `MemberRemoved` outbox event, and the only consumer of that event
   * at `1cfe4d79f074` is notification-service, which tells the person — so an
   * issue assigned to them stays assigned to them, and the board then draws
   * that assignee as somebody the member list cannot name.
   */
  removeProjectMember(projectId: string, userId: string): Promise<void>;

  /**
   * `GET /users` — the people directory (backend #204, TAS-204, merged and
   * deployed at develop `e8a8d316b326`). What the members dialog looks people
   * up by, in place of the user id it used to take.
   *
   * **Not for anybody signed in once signup is open** (backend TAS-423,
   * `DirectoryMembershipAccess`, develop `9fcf0253`): with signup enabled, a
   * caller who is not a `GLOBAL_ADMIN` and belongs to no project is refused
   * 403 `PERMISSION_DENIED` "Project membership is required" with
   * `details.reason` `PROJECT_MEMBERSHIP_REQUIRED` — in the yml since backend
   * TAS-444 (develop `d886b031`) — or 503 `UNAVAILABLE` "Project membership
   * service is unavailable" when the check cannot be made, which the yml lists
   * as well (develop `e35e143e`).
   * Nothing in the UI reaches it today: the one caller is the members dialog's
   * add form, which only a project admin sees, and a project admin is a member.
   *
   * Case-insensitive substring over display name **or** email, `%`, `_` and
   * `!` matched literally; `ACTIVE`, `INVITED` and `LOCKED` accounts, never a
   * `BLOCKED` one; ordered by `lower(displayName)`, then `lower(email)`, then
   * `id`. `hasMore` comes from reading one row past the page.
   *
   * The query is refused before the request when it is shorter than
   * `DIRECTORY_QUERY_MIN_CODE_POINTS` once trimmed — see that constant for the
   * two different refusals the server has for it. Out of range, the gateway
   * answers 400 "Invalid request parameters" before authentication.
   */
  searchUsers(params: SearchUsersParams): Promise<DirectoryPage>;

  /**
   * `POST /auth/invitations` — creates an `INVITED` account and queues an email
   * carrying a link to set a password (backend #204). `GLOBAL_ADMIN` only: the
   * gateway refuses anybody else with 403 "User doesn't have permission", and
   * hiding the button is presentation. It adds nobody to any project.
   *
   * What the server does, in order (`AdminInviteUserServiceImpl`, develop
   * `e8a8d316b326`): the email trimmed and lower-cased, and refused 400 "A
   * valid email address is required (maximum 320 characters)"; the name
   * refused 400 "Display name must contain at most 128 characters and no
   * control characters"; then, by the account that email already has —
   *
   * - none: the account is created, **201**, `created: true`, queued;
   * - `INVITED` with a link that still works and no `resend`: **200**,
   *   `deliveryQueued: false`, nothing sent, the current deadline;
   * - `INVITED` otherwise (`resend`, or the link expired): a new link revokes
   *   the old one, **200**, queued — unless the last one was made less than a
   *   minute ago, **429** "Invitation was sent recently; try again later" with
   *   `details.retryAfterSeconds` as a *string*. The `Retry-After` header is
   *   set too, from the same value, and CORS exposes it (`X-Request-Id, ETag,
   *   Retry-After`, probed from https://taska.ozero.dev on 2026-10-27); this
   *   build reads the details, because `ApiError` carries no response headers
   *   but the request id;
   * - `ACTIVE`, `LOCKED` or `BLOCKED`: **409** `ALREADY_EXISTS` "An account
   *   with this email already exists", and nothing changes.
   *
   * `created` is the HTTP status, which the rest leg reads; nothing in the body
   * says it. Nothing here is optimistic — the outcome is the server's to name.
   */
  inviteUser(input: InviteUserInput): Promise<InvitationResult>;

  listIssues(projectId: string, params?: ListIssuesParams): Promise<Page<Issue>>;
  /**
   * `GET /projects/{projectId}/board` — the board screen's one issue read since
   * TAS-202 (backend #205, TAS-213): the columns, the issues placed in them and
   * the issues outside their own type's workflow (`Board`).
   *
   * **Cut at a page since backend TAS-392.** Each column, and the unplaced
   * bucket, carries at most `pageSizePerColumn` issues (50 when not sent, at
   * most 200), with `totalCount` and `hasMore`. The filters are applied first,
   * so the counts are of matching issues — which is why the board screen sends
   * its filters rather than narrowing a cut column itself. A column continues
   * in its own order through `getBoardColumnPage` (backend TAS-430); the
   * unplaced bucket has no continuation. Bean validation comes before
   * anything: a page size outside 1–200, a `doneSince` that is not an
   * instant, or an empty `query`, is 400 `INVALID_ARGUMENT`; a `doneSince`
   * outside years 1–9999 is the service's 400 (`BOARD_READ_REFUSAL_MESSAGE`).
   *
   * Order inside a column, as the contract states it since backend TAS-525:
   * a column of category `DONE` — the merged column's category, the first
   * registry type's for a shared key — `updatedAt` descending, then `id`
   * descending; every other column and `unplacedIssues` `createdAt` ascending,
   * then `id`, whatever the type. `boardIssueOrder` (src/api/boardOrder.ts) is
   * that order; the mock sorts with it and the board's optimistic move places
   * a card with it. `doneSince` cuts done statuses by `updatedAt` (see
   * `BoardParams`).
   *
   * Enrichment no longer fails silently (backend TAS-392, `BoardServiceImpl`):
   * a failed label lookup answers 503 "Board labels unavailable" and a failed
   * profile lookup 503 "Board profiles unavailable", on the board read and on
   * the column page alike. A failed lookup is never a 200; an assignee the
   * profile answer lacks still arrives with `displayName: null`, and a label id
   * the project does not have is left out (`BoardServiceImpl.enrichIssue`;
   * `BoardUserDto.displayName` is nullable in the yml).
   *
   * Access: a missing project is 404 "Project not found", then a reader who is
   * not a member is 403 "Access denied"; an archived project is read like any
   * other.
   */
  getBoard(projectId: string, params?: BoardParams): Promise<Board>;
  /**
   * `GET /projects/{projectId}/board/columns/{statusKey}/issues` (backend
   * TAS-430, TAS-525, develop `e35e143e`) — the board's «Show more» (DESIGN.md
   * §4.9): the column's issues after the cursor, in the board's own order for
   * that column (a `DONE` column `updatedAt` then `id`, both descending; any
   * other `createdAt` then `id`, ascending), each a `BoardIssue` drawn as the
   * board draws it. See `BoardColumnPageParams` for the parameters — the
   * cursor's kind follows the column's category.
   *
   * Only issues whose **own type's** workflow holds `statusKey` are in it —
   * never the issues «Outside their workflow» shows, which have no
   * continuation. `totalCount` is the whole column under the filters,
   * whatever the cursor; `hasMore` whether issues lie past this page.
   *
   * Access as on the board: a missing project is 404, a reader who is not a
   * member 403. After that nothing is refused for being unknown: a status no
   * column of the project has, and an `issueType` the registry does not hold
   * (or a malformed one), answer an empty page with `totalCount` 0.
   */
  getBoardColumnPage(projectId: string, statusKey: string, params?: BoardColumnPageParams): Promise<BoardColumnPage>;
  /**
   * `GET /project-stats` (backend TAS-211): one entry per project the reader
   * lists — the projects of `GET /projects`, archived ones left out — with its
   * issue count, member count and first five members (`ProjectStats`).
   *
   * What the contract does not say, read from the merged Java: the order
   * follows `GET /projects`; a project whose membership vanished between the
   * two internal calls is dropped rather than zeroed, so a listed project can
   * be missing; and the read is all or nothing — any failure is the whole
   * answer's, with the gateway's `{code, message, requestId}`. An empty list is
   * `{items: []}`.
   */
  getProjectStats(): Promise<ProjectStats[]>;
  /**
   * `GET /issues/search` — substring, case-insensitive, over `issueKey` OR
   * `summary` OR `description`, with every other parameter ANDed onto it.
   *
   * Answers with `IssueSearchHit`, which is not an `Issue` and must not be
   * widened into one: see the type. `totalCount` is the size of the whole
   * matching set rather than of the page, which makes it the first honest issue
   * total this frontend has been able to print.
   *
   * A `query` shorter than `SEARCH_QUERY_MIN_LENGTH` — the empty string
   * included — rejects with `INVALID_ARGUMENT` in every implementation. The
   * rest leg refuses it without a request, in the client's own words
   * (`SEARCH_QUERY_TOO_SHORT_MESSAGE`); the mock answers what the gateway
   * answers when such a query does reach it, "Invalid request parameters". That
   * is not politeness: the gateway refuses exactly these, so a mock that quietly
   * accepted them would hide the failure from the e2e suite.
   *
   * Newest first: `createdAt` descending, then `id` descending, as the route
   * declares since backend PR #200. The mock sorts the same way.
   */
  searchIssues(params: SearchIssuesParams): Promise<Page<IssueSearchHit>>;
  /**
   * The issue panel's one read — `GET /issues/{issueId}` answering
   * `IssueDetailsWithHistoryResponseDto` (backend TAS-214, develop `60d62ee`):
   * the issue with its people named, its labels, watchers, links and
   * attachments, a comment count, and the history. Comments are not in it and
   * stay `listComments`. See `IssueDetails` for what a missing part means.
   *
   * **`issueId` is a UUID and only ever a UUID.** The route does not resolve a
   * key; `getIssueByKey` does, and a caller holding only a key asks there first.
   *
   * The route is issue-scoped on the wire, so `projectId` never reaches the
   * gateway — but it is not decoration. The mock resolves an issue *within* a
   * project (`MockTaskaStore.findIssue` matches `projectId && id && deletedAt
   * === null`), so on a mismatched pair the two disagree outright: the mock
   * answers NOT_FOUND, the gateway answers 200 with the issue. Callers pass a
   * pair they read together — a board and its card, a notification's own
   * `projectId` and `issueId`, a by-key answer — never a project guessed from
   * the screen around them.
   *
   * The gateway's read is access-checked (`IssueAccessGuard`, issue-service):
   * a missing issue is `404 NOT_FOUND`, a reader who is not a member of its
   * project `403 PERMISSION_DENIED`.
   */
  getIssue(projectId: string, issueId: string): Promise<IssueDetailsWithHistory>;
  /**
   * `GET /issues/by-key/{issueKey}` — which issue a key names, and so which
   * project it lives in (backend TAS-214, develop `60d62ee`). Answers
   * `IssueResponseDto`; the caller then opens the issue by id with `getIssue`.
   *
   * Read at that commit, and none of it stated in the contract, which lists
   * only a `default` error: the key is matched **case-insensitively**
   * (`IssueRepository.findActiveByKeyIgnoreCase`, `UPPER(issue_key) =
   * UPPER(:issueKey)`), soft-deleted issues are not found, a key nobody has is
   * `404 NOT_FOUND` "Issue not found: {key}", and a reader who is not a member
   * of the issue's project is `403 PERMISSION_DENIED` "Access denied"
   * (`IssueAccessGuard.verifyReadAccess` → `ProjectRoleChecker`).
   *
   * `labels` on this answer are not to be relied on — the route is a lookup,
   * and nothing here reads them.
   */
  getIssueByKey(issueKey: string): Promise<Issue>;
  /**
   * `POST /projects/{projectId}/issues` with `Idempotency-Key: {idempotencyKey}`
   * — the caller's, one per draft (TAS-528, api-contract-guard H1): the same
   * key goes again only on a retry of the same body after an answer that never
   * came (no status, 408, 429, 5xx), and a new one after any other answer, any
   * change to a sent field, and a success. The gateway binds the key to every
   * field of the create; a replay of the same body answers the issue it made
   * (and counts nothing in the companies build), another body with the same
   * key is refused (legacy `FAILED_PRECONDITION`, the blueprint's 409
   * `IDEMPOTENCY_CONFLICT`).
   */
  createIssue(projectId: string, input: CreateIssueInput, idempotencyKey: string): Promise<Issue>;
  /**
   * `PATCH /issues/{issueId}` with `If-Match: "<expectedVersion>"` — a merge
   * patch under optimistic locking (backend TAS-215, develop `60d62ee`). One
   * request: nothing is read first, because nothing has to be re-sent.
   *
   * `expectedVersion` is the `version` of the issue the caller is editing, as it
   * last read it. Sent in the quoted ETag form; the gateway also accepts a bare
   * number (`IssueMapper.parseIfMatchVersion`).
   *
   * What the server checks, in order (issue-service `IssuePatchServiceImpl`,
   * read at `60d62ee`; none of it stated in the contract beyond the 409):
   * 1. the issue exists — `404 NOT_FOUND`;
   * 2. the caller holds `update-issue-roles` — `403 PERMISSION_DENIED`;
   * 3. the version — **`409` with the current issue as the body**, thrown here
   *    as `IssueVersionConflictError` (src/api/errors.ts). Nothing is written,
   *    and no later check runs, so a stale write is a conflict even when it
   *    would also have been refused;
   * 4. the merged start/due pair — the request's dates laid over the stored
   *    ones — `400 INVALID_ARGUMENT` "Start date: X must not be after Due date:
   *    Y" (`datesOutOfOrderServerMessage` in src/api/issuePatch.ts);
   * 5. only when the assignee actually changes: `assign-issue-roles` for the
   *    caller, and for the new assignee unless it is `null` or the caller;
   * 6. under `FOR UPDATE`, the version again — the same 409.
   *
   * A write that changes nothing answers 200 with **no** version bump and no
   * history. A change of assignee to somebody also subscribes them as a watcher
   * (`IssueAutoWatchService.watchAssigneeOnAssign`), with no history row of its
   * own.
   *
   * Refused before any request, identically by every implementation: a version
   * the gateway cannot use, a blank summary, and the input-only planning-field
   * refusals (src/api/issuePatch.ts, src/api/planningFields.ts).
   *
   * Never retried here. A conflict is the caller's to resolve: it holds the
   * reader's edit, and only it can decide whether to send it again.
   */
  updateIssue(
    projectId: string,
    issueId: string,
    input: UpdateIssueInput,
    expectedVersion: number,
  ): Promise<IssueWriteAnswer>;
  /**
   * `PUT /issues/{issueId}/transition/{transitionId}`, with `If-Match:
   * "<expectedVersion>"` when the caller holds a version (backend TAS-422). With
   * it the compare and the move are one atomic step: a version that is not the
   * server's is 409 `ABORTED` "Issue version does not match expected version",
   * `details.currentVersion` and `details.currentStatus` (strings), and nothing
   * changes. Checked after the issue and the archive, before whether the
   * transition is valid. A version the gateway cannot use is refused before any
   * request, as `updateIssue`'s is. Never retried here, least of all with
   * `details.currentVersion`: whether the move still makes sense is the
   * reader's to decide.
   */
  transitionIssue(projectId: string, issueId: string, transitionId: string, expectedVersion?: number): Promise<Issue>;
  deleteIssue(projectId: string, issueId: string): Promise<void>;

  /**
   * The three link routes are issue-scoped on the wire
   * (`/issues/{issueId}/links`) and need no `projectId`, but it stays first in
   * the signature like `getIssue`/`updateIssue`: the mock resolves an issue
   * within a project, and a caller that has one issue id but not its project is
   * not a case this app has.
   */
  listIssueLinks(projectId: string, issueId: string): Promise<IssueLink[]>;
  createIssueLink(projectId: string, issueId: string, input: CreateIssueLinkInput): Promise<IssueLink>;
  deleteIssueLink(projectId: string, issueId: string, linkId: string): Promise<void>;

  /**
   * The project's own labels (`GET /projects/{projectId}/labels`). Everyone who
   * can read the project can read these — the writes below are the gated half.
   * Soft-deleted labels are not in the answer, so nothing here filters them.
   */
  listProjectLabels(projectId: string): Promise<ProjectLabel[]>;
  createProjectLabel(projectId: string, input: CreateProjectLabelInput): Promise<ProjectLabel>;
  updateProjectLabel(projectId: string, labelId: string, input: UpdateProjectLabelInput): Promise<ProjectLabel>;
  /** Soft delete by the contract's own summary: the row stays, the label stops being served. */
  deleteProjectLabel(projectId: string, labelId: string): Promise<void>;

  /**
   * The labels on one issue. Nothing in the UI calls it since TAS-246: the
   * panel's detail read carries the same set (`IssueDetails.labels`) and a
   * write is settled by re-reading that. Kept because it is a route of the
   * contract, and the two implementations stay interchangeable on it.
   */
  listIssueLabels(projectId: string, issueId: string): Promise<Label[]>;
  /**
   * Returns nothing on purpose. `AddIssueLabelResponseDto` answers with the join
   * row — issue id, label id, who and when — and the caller picked the label out
   * of a list it already holds, so there is no fact in that response it does not
   * have. Passing it up would invite a component to treat a join record as a
   * label, which is the one thing it is not.
   */
  addIssueLabel(projectId: string, issueId: string, labelId: string): Promise<void>;
  removeIssueLabel(projectId: string, issueId: string, labelId: string): Promise<void>;

  /**
   * The five watcher routes (`TAS-193`), backend PR #144. Two families, and the
   * split is a permission rather than a shape:
   *
   * - `listIssueWatchers` and the `…/watchers/me` pair are about **whoever is
   *   reading**. The contract states no role for any of the three, and the
   *   server has one for the pair anyway: issue-service's `watch-issue-roles`
   *   is `ADMIN,MEMBER`, checked against the reader's own role when they watch
   *   or unwatch themselves (`IssueWatcherServiceImpl.checkMutationRole`, read
   *   at `develop` `1cfe4d7`). So a `VIEWER` can neither subscribe nor
   *   unsubscribe themselves, and the panel's toggle is live only for the two
   *   roles that rule lets through (TAS-226). Until TAS-226 this comment said
   *   the opposite, reading the contract's silence as permission.
   * - `addIssueWatcher` and `removeIssueWatcher` name a subscriber, and the
   *   rule depends on whose subscription it is
   *   (`IssueWatcherServiceImpl.checkMutationRole`; backend PR #194, TAS-228,
   *   head `a33ed5d`, states it in the contract). For **somebody else's**
   *   `userId` the actor needs `manage-watchers-roles` — ADMIN. For **their
   *   own** it is
   *   `watch-issue-roles` — ADMIN or MEMBER, as for the `me` pair — so a
   *   MEMBER may use either route on themselves and a VIEWER may use neither.
   *   Only the actor's role is checked, never the subscriber's, so an ADMIN
   *   may subscribe a VIEWER. `MockTaskaStore.requireWatcherRoleFor` applies
   *   the same rule. The panel renders both controls only for an ADMIN — a
   *   MEMBER manages their own subscription through the `me` toggle — and
   *   hiding them is presentation; the server decides.
   *
   * The `me` pair takes the user from the JWT and sends no body, which is why
   * neither signature has a `userId`. Passing one would be a lie about the
   * request.
   *
   * Measured against the deployed gateway on 2026-09-08 with a `GLOBAL_ADMIN`
   * token: `GET …/watchers` answers `200` with `{"totalCount":1,"watchers":[…]}`.
   * **The array key is `watchers`, not `items`** — every other list DTO in this
   * contract says `items`, so the mapper is the one place that knows, and it is
   * measured rather than inferred. The other four were probed on 2026-09-09
   * for *existence* only — an invalid uuid and no credentials draws `400
   * INVALID_ARGUMENT` from three of them and `415 UNSUPPORTED_MEDIA_TYPE` from
   * `POST …/watchers`, against the static-resource `404` an unmapped path gets
   * — so their answers are still read out of the contract and the mapping below
   * follows it for those.
   */
  listIssueWatchers(projectId: string, issueId: string): Promise<IssueWatchers>;
  /**
   * `PUT …/watchers/me`. Idempotent by the shape of its answer: there is no
   * "was it new" flag to read, so a second call on an issue already watched is
   * indistinguishable from the first. That asymmetry with `unwatchIssue` below
   * is the contract's, not a field dropped here.
   */
  watchIssue(projectId: string, issueId: string): Promise<WatchIssueResult>;
  /**
   * `DELETE …/watchers/me`, and the one call in this family whose answer says
   * more than its status code. See `UnwatchIssueResult.removed`: a `200` with
   * `removed: false` is the server reporting that there was nothing to delete,
   * and the caller is expected not to announce a change.
   */
  unwatchIssue(projectId: string, issueId: string): Promise<UnwatchIssueResult>;
  /** `POST …/watchers`, project `ADMIN` only. Subscribes somebody else. */
  addIssueWatcher(projectId: string, issueId: string, userId: string): Promise<WatchIssueResult>;
  /**
   * `DELETE …/watchers/{userId}`, project `ADMIN` only. Answers with the same
   * DTO as `unwatchIssue`, `removed` included and meaning the same thing.
   */
  removeIssueWatcher(projectId: string, issueId: string, userId: string): Promise<UnwatchIssueResult>;

  /**
   * The five attachment routes, plus the one leg of the upload that is not a
   * route at all.
   *
   * All five gateway routes are `EndpointSecurity.PROTECTED` — authenticated,
   * and with **no role check at the gateway**. The gate is a project-role check
   * inside issue-service, from `issue.allowed-roles` in its `application.yml`:
   * `upload-attachment-roles: ADMIN,MEMBER` covers leg 1 and leg 3,
   * `view-attachment-roles: ADMIN,MEMBER,VIEWER` covers the list and the
   * download link, and delete is split in two —
   * `delete-own-attachment-roles: ADMIN,MEMBER` when the caller uploaded it and
   * `delete-attachment-roles: ADMIN` when somebody else did. Hiding a control
   * on those rules is presentation; the server decides.
   *
   * `projectId` is in every signature because it is in every path. Since
   * `develop` `d2d9a55d` the gateway forwards it on every attachment RPC, and
   * `issueId` on the download link and the delete as well; the controller
   * comment that used to say `projectId` was only for the REST hierarchy is
   * gone, and `IssueAttachmentController` now says the native RPC checks the
   * tenant and every identifier of the REST hierarchy. **Legacy issue-service
   * — what the stand runs — still does not:** `AttachmentServiceImpl` looks
   * the issue up by `issueId` and the attachment by `attachmentId` alone, so on
   * the stand `projectId` is still no access check. The mock resolves an issue
   * *within* a project and so does enforce it, which on the stand is still a
   * known divergence of the same shape as `getIssue`'s. Read in the code at
   * `d2d9a55d`, not measured.
   */
  listAttachments(projectId: string, issueId: string): Promise<IssueAttachment[]>;

  /**
   * **Leg 1 of three.** Asks the gateway to sign an upload, and starts the
   * fifteen-minute clock on `ATTACHMENT_PRESIGNED_TTL_MS` — which is why this
   * belongs to the moment a file is chosen rather than to the moment the panel
   * opens.
   *
   * Refused before the request, identically by every implementation, by
   * `attachmentRefusal` in src/api/attachments.ts: a type outside the
   * thirteen-entry allowlist, an empty file, or one over 2 MB. Not politeness —
   * the server refuses all three, so a mock that accepted them would hide the
   * failure from the e2e suite.
   *
   * On the classic profile — the stand — the type answers `400`
   * `INVALID_ARGUMENT` from issue-service and the empty file `400`
   * `INVALID_ARGUMENT` from the gateway's own bean validation (`minimum: 1`),
   * before issue-service is asked. The ceiling is refused as `400`
   * `OUT_OF_RANGE` at both leg 1 and leg 3, by issue-service each time: the
   * contract stopped stating `maximum: 2097152` in TAS-365 (`e7b85fe0`), so
   * the gateway no longer refuses it first as `INVALID_ARGUMENT`, which it did
   * from backend PR #147 to `d2d9a55d`. On the native profile the limit is the
   * plan's `max_attachment_bytes`, not `ATTACHMENT_MAX_SIZE_BYTES`. Read in the
   * code at `develop` `d2d9a55d`, not measured.
   *
   * This comment said the ceiling was a **500** until TAS-224, and no gateway
   * ever answered one: that was a reading of backend PR #147's older head
   * `f53dca38`, where the DTO had no `maximum` and `RestErrorMapper` no
   * `OUT_OF_RANGE` row. The PR's head moved to `deeedbf` (committed 2026-09-09)
   * with both, which removed the 500 before any gateway served these routes.
   * The re-pin to that head on 2026-09-12 updated the YAML half — the extract
   * gained the `maximum` — but missed the Java half, and TAS-224 caught it.
   * `refuseAttachment` in src/api/rest/RestTaskaApi.ts traces the chain and
   * reproduces it.
   */
  createAttachmentUploadUrl(
    projectId: string,
    issueId: string,
    input: CreateAttachmentUploadUrlInput,
  ): Promise<AttachmentUploadTicket>;

  /**
   * **Leg 2 of three, and the first method on this interface that does not
   * talk to the gateway** (`putAvatarBytes` and `getAttachmentBytes` followed
   * it). The browser PUTs the bytes straight to the object store
   * at the presigned URL, cross-origin, with no bearer token and no request id.
   *
   * It is on the interface — rather than being done inline wherever an upload
   * happens — for one reason: the mock has to be able to stand in for it. This
   * is the leg that cannot be exercised against a real store from a browser
   * today (nothing in the backend repository configures CORS on the bucket), so
   * if it were not swappable, the choreography could not be clicked through or
   * end-to-end tested at all.
   *
   * `contentType` is passed separately from the blob on purpose. It must be
   * **byte-identical** to the value given to `createAttachmentUploadUrl`,
   * because `S3StorageClient.createPresignedUploadUrl` calls `.contentType(…)`
   * on the presign request, which puts `Content-Type` into the signed headers.
   * Reading it back off a `File` would work; recomputing it, normalising its
   * case or appending a charset would produce a signature mismatch that the
   * store answers with a 403 nobody can explain.
   *
   * Failures arrive as `ObjectStoreError` (src/api/objectStore.ts), never as an
   * `ApiError`. See that class for why the store's status must not travel in a
   * field named `status`.
   *
   * `uploadUrl` is checked before it is used, by every implementation, through
   * `requireUsableUploadUrl`: an empty or relative string would resolve against
   * this app's own document and turn a malformed gateway response into a
   * same-origin PUT of the file's bytes, with cookies.
   */
  putAttachmentBytes(uploadUrl: string, body: Blob, contentType: string): Promise<void>;

  /**
   * **Leg 3 of three.** Tells the gateway the object is there; the server heads
   * it in the bucket, re-measures it, writes the row, the history event and the
   * outbox event, and answers **201** with the persisted attachment.
   *
   * **Never retry this call.** There is no unique constraint on `object_key`
   * (`0001-issue-attachments.sql` declares one primary key and one foreign key
   * and nothing else) and `AttachmentTransactionExecutor.saveAttachment` calls
   * `repository.save` unconditionally, so a second confirm for the same object
   * inserts a **second row**, plus a second `ATTACHMENT_UPLOADED` history entry
   * and a second outbox event. A failure in transit is indistinguishable from a
   * failure on the server, and only one of those is safe to repeat — so after
   * any failure here the correct move is to re-read the list and look, never to
   * send it again.
   *
   * A successful leg 2 followed by a failed leg 3 leaves the object in the
   * bucket with no row pointing at it. Nothing sweeps those, and the delete
   * route is a soft delete that does not touch the store either, so no client
   * can clean it up. Say the file was not attached; do not pretend to have
   * tidied up.
   */
  confirmAttachmentUpload(
    projectId: string,
    issueId: string,
    input: ConfirmAttachmentUploadInput,
  ): Promise<IssueAttachment>;

  /**
   * A presigned GET, freshly signed per call and good for the same fifteen
   * minutes. Asked for on demand rather than per row on load, because a link
   * minted when the panel opened would be dead by the time anybody clicked it.
   */
  getAttachmentDownloadUrl(
    projectId: string,
    issueId: string,
    attachmentId: string,
  ): Promise<AttachmentDownloadUrl>;

  /**
   * **The third method on this interface that does not talk to the gateway**
   * (TAS-253): a plain GET of the bytes behind a link `getAttachmentDownloadUrl`
   * just handed back, so the panel can save the file under its own name. The
   * presigned object carries no `Content-Disposition` (measured 2026-10-11), so
   * the link alone can only *open* a file, never download it.
   *
   * On the interface for the reason the two PUTs are: the seam that swaps mock
   * for rest has to sit at the level of the thing it stands in for, or the
   * end-to-end suite — whose links point at `127.0.0.1:9000` — would have no
   * structural guarantee that it never fetches one.
   *
   * Failures arrive as `ObjectStoreError` (src/api/objectStore.ts), never as an
   * `ApiError`; `objectStore.test.ts` proves the gateway predicates do not match
   * them. No header is sent, so the request stays a CORS "simple" GET with no
   * preflight, and no credentials. `downloadUrl` is checked first through
   * `requireUsableDownloadUrl`, so an empty or relative link cannot turn into a
   * same-origin read of this app's own document.
   */
  getAttachmentBytes(downloadUrl: string): Promise<Blob>;

  /**
   * Soft delete: `deleted_at` is stamped and the row stops being listed. **The
   * object itself is left in the bucket** — `AttachmentTransactionExecutor`
   * writes the row, the history event and the outbox event, and calls nothing
   * on the storage client. The UI must not describe this as removing the file.
   */
  deleteAttachment(projectId: string, issueId: string, attachmentId: string): Promise<void>;

  /**
   * The four avatar routes, plus the one leg of the upload that is not a route
   * at all — backend PR #150 (TAS-129), **merged** into `develop` on 2026-09-14
   * at `368ae77355bd` and in `docs/contract/openapi.yml` since, and **deployed**
   * later the same day.
   *
   * All four answered Spring's static-resource **404** when probed on
   * 2026-09-12 without a token, with `GET /users/me` answering 401 in the same
   * run as the control, and the routes still answered it on 2026-09-14 at 11:14
   * UTC, after the merge. Probed again at 13:53 UTC the same day, `GET
   * /users/{id}/avatar` answered 400 `INVALID_ARGUMENT` and `POST
   * /users/me/avatar/upload-url` answered 405 — the routes had deployed, and
   * neither answer is the signature `isUndeployedRoute` in src/api/errors.ts
   * matches (its one arm is the 404; the 405 arm went in TAS-149). A caller
   * must still read that predicate before printing a raw failure, because the
   * mechanism stays: `UserProfileMenu` reads it on each write. Since TAS-223 this interface carries three
   * of the four: the reader's own avatar arrives on `GET /users/me`, and
   * `GET /users/{userId}/avatar` has no caller and no method here.
   *
   * **No role gates any of these.** Three of the four are scoped to `me`, and
   * the read is authenticated and nothing more. There is therefore no
   * `ADMIN`/`MEMBER`/`VIEWER` question here at all — a `VIEWER` of every project
   * in the product still owns their own face — and nothing in the UI hides
   * these controls from anybody.
   *
   * Where the choreography differs from attachments, and it is worth stating
   * because the two look interchangeable: this one is **replace**, not append —
   * a user has one avatar, and a confirm takes the place of the one before —
   * and `DELETE` is declared idempotent, 204 whether or not there was anything
   * to delete. Since backend PR #198 the confirm is idempotent too, for the
   * key the saved row holds — see `confirmAvatarUpload` below — where an
   * attachment confirm sent twice is still two rows.
   *
   * The key leg 1 mints is `avatars/{userId}/{uuid}` since that PR: the
   * caller's own folder, which is what the confirm checks a key against.
   */
  createAvatarUploadUrl(input: CreateAvatarUploadUrlInput): Promise<AvatarUploadTicket>;

  /**
   * **The second method on this interface that does not talk to the gateway**,
   * and it is here for exactly the reason the attachment one is: the seam that
   * swaps mock for rest has to sit at the same level as the thing it stands in
   * for, or the end-to-end suite has no structural guarantee that it makes no
   * real network call.
   *
   * `contentType` is passed separately from the blob and must be
   * **byte-identical** to the value given to `createAvatarUploadUrl`: the
   * presign covers the `Content-Type` header, so recomputing it, normalising
   * its case or appending a charset is a signature mismatch the store answers
   * with a 403 nobody can explain.
   *
   * Failures arrive as `ObjectStoreError` (src/api/objectStore.ts) — the same
   * type the attachment leg throws, not a second one meaning the same thing.
   * The guarantee AGENTS.md attaches to a non-gateway method on this interface
   * is a property of that class and is tested once, in
   * src/api/rest/RestTaskaApi.test.ts: the gateway-error predicates provably
   * do not match it.
   *
   * It is a separate *method* from `putAttachmentBytes` even though the REST
   * implementation of the two is one shared private helper, because the mock is
   * not shared: an avatar ticket and an attachment ticket are minted by
   * different routes against different buckets, and a mock that honoured either
   * link on either leg would let a caller cross them without noticing.
   */
  putAvatarBytes(uploadUrl: string, body: Blob, contentType: string): Promise<void>;

  /**
   * Leg 3: auth-service checks that the key is the caller's, heads the object
   * in the bucket, re-measures it against its own 2 MB ceiling — deleting an
   * object over it and answering 400 `OUT_OF_RANGE`, a 500 until backend PR
   * #147 gave `RestErrorMapper` the row — replaces the user's row, deletes the
   * *previous* row's object, and answers with the avatar, `downloadUrl` and
   * `createdAt` included. So a freshly uploaded face needs no follow-up read:
   * the link to draw is in the answer.
   *
   * What backend PR #198 (TAS-221) made of it, read at develop `398285cde074`
   * (`ProfileServiceImpl.confirmAvatarUpload`) and deployed 2026-10-19:
   *
   * - **only the caller's key is accepted** — one leg 1 minted for them, or
   *   the key their saved row already holds (a row from before the PR keeps a
   *   key without the folder). Any other key, and one of theirs with no object
   *   behind it, is 404 `NOT_FOUND` "An object with this key was not found in
   *   the storage." — one answer for both, before anything changes;
   * - **the key the saved row holds changes nothing**: that row comes back as
   *   it is, with a freshly signed link, and nothing is deleted.
   *
   * Before the PR neither held: a confirm could point the caller's row at
   * somebody else's object, and a second confirm of the saved key deleted the
   * very object it confirmed. Repeating a confirm is safe now; this client
   * still does not — a retry is a new ticket, the person choosing the file
   * again and leg 1 minting a new key, and there is no retry-confirm control.
   */
  confirmAvatarUpload(input: ConfirmAvatarUploadInput): Promise<UserAvatar>;

  /**
   * `DELETE /users/me/avatar` — **idempotent by the contract's own words**
   * ("Идемпотентная операция. Если аватар отсутствует, завершается успешно"),
   * 204 either way. So a client can neither learn nor report whether there was
   * anything to remove, and must not phrase the outcome as though it had.
   */
  deleteMyAvatar(): Promise<void>;


  /**
   * The four worklog routes, `/projects/{projectId}/issues/{issueId}/worklogs`
   * (backend PR #178, TAS-118 — merged at 405b5fe, deployed 2026-10-12; a
   * gateway that does not serve them yet answers the gateway's static-resource 404, which
   * `isUndeployedRoute` tells apart from a real 404).
   *
   * Roles, from issue-service's `issue.allowed-roles` at the PR head: the list
   * `ADMIN, MEMBER, VIEWER`; an add `ADMIN, MEMBER`; an update or delete of
   * your own entry `ADMIN, MEMBER`, of somebody else's `ADMIN` only. A worklog
   * of another issue is `404`, as is a missing issue or worklog.
   *
   * **Every successful write moves the issue**: its `version` goes up and its
   * `remainingEstimateMinutes` moves by the minutes added, changed or removed
   * (never below 0). A caller holding the issue's version for a later
   * `If-Match` has to re-read the issue after one of these.
   *
   * The list is paged since backend TAS-421: `page` from 0, `pageSize` 1–100
   * (20 when not sent), newest first by `workDate`, `createdAt`, then `id`, all
   * descending (`sortWorklogs` in src/lib/worklog.ts is that order), with
   * `totalCount` and `hasMore`. Each list row names its author (`author`, a
   * nullable summary); the add and edit answers leave the key out.
   *
   * **The three writes take an `idempotencyKey`** (TAS-556, develop
   * `51aeb232`): one per intent (`intentKey`), the same on a retry after an
   * answer that never came and on the 401 re-send — the trusted profile
   * refuses a write without one (400 `IDEMPOTENCY_KEY_REQUIRED`), replays the
   * first answer for the same key and body and refuses another body 409
   * `ALREADY_EXISTS`; the classic profile ignores it. In the trusted profile a
   * date past the server's limit is 400 `INVALID_ARGUMENT` with `details.code`
   * `INVALID_WORK_DATE`; the classic one words it in the message only.
   *
   * **The update and the delete take an `expectedVersion`** (TAS-562, develop
   * `55021b13`): the entry's `version` as the list carried it, sent as
   * `If-Match: "N"` only when it is a whole number ≥ 1 — `null`, or anything
   * else, sends none. The trusted profile refuses a stale one 409 `ABORTED`
   * with `details.code` `VERSION_CONFLICT`; the classic profile ignores it.
   * The trusted profile's other refusals of these two name themselves in
   * `details.code` too — 404 `RESOURCE_NOT_FOUND`, 403
   * `RESOURCE_AUTHOR_REQUIRED` — with a message in Russian that is never
   * printed (DESIGN.md §4.56 S9). The list states `maxFutureDays`.
   */
  listIssueWorklogs(projectId: string, issueId: string, params?: ListWorklogsParams): Promise<IssueWorklogPage>;
  /** `POST …/worklogs`, answered `201` with the entry. */
  addIssueWorklog(projectId: string, issueId: string, input: AddIssueWorklogInput, idempotencyKey: string): Promise<IssueWorklog>;
  /** `PUT …/worklogs/{worklogId}`, a partial update — see `UpdateIssueWorklogInput`. */
  updateIssueWorklog(
    projectId: string,
    issueId: string,
    worklogId: string,
    input: UpdateIssueWorklogInput,
    expectedVersion: number | null,
    idempotencyKey: string,
  ): Promise<IssueWorklog>;
  /** `DELETE …/worklogs/{worklogId}`, answered `204`. */
  deleteIssueWorklog(projectId: string, issueId: string, worklogId: string, expectedVersion: number | null, idempotencyKey: string): Promise<void>;

  /**
   * The four workflow routes of backend PR #208 (TAS-381), merged into develop
   * as `594f637` on 2026-10-22 and in `docs/contract/openapi.yml` since. A
   * gateway that has not deployed them answers the static-resource 404 that
   * `isUndeployedRoute` reads. Read from the Java at the PR's head `9a04e99`,
   * which the merge took unchanged (api-contract-guard, TAS-382):
   *
   * - The list is any member's: a missing project is 404 "Project not found", a
   *   non-member — a `GLOBAL_ADMIN` included — 403. It walks the project's
   *   issue-type registry in its order (backend #226), resolves each type to
   *   the project's own workflow or the shared default, and answers each
   *   workflow once, at the position of the first type on it. Statuses and transitions by `sortOrder`, hidden
   *   transitions included. Since backend TAS-440 (develop `d886b031`,
   *   `ProjectWorkflowListService`) the shared default is **always** listed —
   *   after the types' workflows when no type runs on it, with
   *   `issueTypes: []` — and the project's own workflows that no type runs on
   *   any more (donors, kept with their graph, backend TAS-436) follow with
   *   `issueTypes: []`, in id order. `mainWorkflowId` names the workflow the
   *   registry's first type runs on — the one a new type without a
   *   `workflowId` is bound to — and is `null` for an empty registry. While a
   *   type operation of the project is pending the read is 409 `ABORTED`,
   *   `details.reason` `ISSUE_TYPE_OPERATION_PENDING`
   *   (`WorkflowWriteFence.requireReadable`).
   * - The three writes are ADMIN-only, refused by workflow-service: 404
   *   "Project not found", 403 "Access denied" for a non-member, 403 "Not
   *   allowed role" for anybody else.
   * - The three adds compare no `version` (1 on create, +1 per add); the six
   *   edit and delete routes of backend PR #225 (TAS-384) do — see
   *   `UpdateProjectWorkflowInput`.
   *
   * **Every write answers `ProjectWorkflowDto`** since backend PR #225 (develop
   * `6ba4ed6`), the three adds included: the workflow with every status and
   * every transition, hidden ones included, both by `sortOrder`, its project's
   * issue types and `shared` — read as the list reads it, so a `shared` nobody
   * stated is `true`. A caller may put an edit's answer in place of that
   * workflow's entry; a create and a workflow delete also move types on or off
   * the shared default, which their answer does not describe, so the list is
   * read again after those.
   */
  listProjectWorkflows(projectId: string): Promise<ProjectWorkflowList>;
  /**
   * The issue-type registry's writes (backend #212, TAS-385; DESIGN.md §4.30).
   * There is no read here on purpose: the registry rides the project context
   * (`ProjectContext.issueTypes`) under the same membership rule, and a second
   * read of the same facts would be a request per dialog for nothing.
   *
   * Refused in the server's order (`ProjectIssueTypeService`), with the
   * sentences of src/api/issueTypes.ts:
   *
   * - create: the body (400 `INVALID_ARGUMENT` "Invalid request parameters" —
   *   a colour, a shape or an icon outside its set and an explicit `null`
   *   shape among it, backend TAS-432); a missing project (404); the role — anybody but the project's ADMIN, a
   *   non-member included, 403 "Project ADMIN role is required"; an archived
   *   project (400 `FAILED_PRECONDITION`, `reason: PROJECT_ARCHIVED`); a code
   *   the project holds (409 `ALREADY_EXISTS`). The 201 is the saved entry,
   *   its name stripped, `shape` the server's `square` when none was sent and
   *   `icon` `null` when none was.
   * - update: an undeclared key or a `null` anywhere but `icon` (400 "Invalid
   *   request parameters"); `{}` (400 "At least one field is required", before
   *   the role) — `{ icon: null }` is not empty, it removes the icon; project,
   *   role, archive as above; a code the project does not hold (404); then a
   *   value the service refuses (400 "Invalid issue type name, color, icon,
   *   shape or sortOrder"). The 200 is the saved entry.
   * - delete: project, role, archive; a code the project does not hold (404);
   *   the last type (400 `FAILED_PRECONDITION`, `details.reason`
   *   `LAST_ISSUE_TYPE`); a type live issues still carry — deleted ones do not
   *   count since backend TAS-418 — (400 `FAILED_PRECONDITION`,
   *   `details.reason` `ISSUE_TYPE_IN_USE`, `details.issueCount` as a string).
   *   Read the two apart by `details.reason`, never by prose.
   * - delete with `moveIssuesTo` (backend TAS-433, `IssueTypeDeletionTransactions`
   *   and issue-service's `IssueTypeMoveService` at `78019ece`): a target that
   *   is the type itself, malformed or not in the registry is 400
   *   `INVALID_ARGUMENT` `ISSUE_TYPE_TARGET_INVALID`; an `expectedGeneration`
   *   that is not the entry's is 409 `ABORTED` `ISSUE_TYPE_CHANGED`, and none
   *   for a code created again since an earlier delete is 409 `ABORTED`
   *   `ISSUE_TYPE_GENERATION_REQUIRED`; more than 5000 issues is 400
   *   `FAILED_PRECONDITION` `WORKFLOW_MIGRATION_LIMIT` with `limit`; issues in a
   *   status the target's workflow lacks and no mapping for it are 400
   *   `FAILED_PRECONDITION` `ISSUE_STATUSES_UNMAPPED` with `statusKeys` and
   *   `targetStatusKeys` (comma-joined, no count); a mapping onto a status the
   *   target's workflow lacks is 400 `INVALID_ARGUMENT`
   *   `ISSUE_TYPE_STATUS_MAPPING_INVALID`. Each moved issue gets one `UPDATED`.
   *   A move the server has not finished is 503 `UNAVAILABLE`
   *   `ISSUE_TYPE_DELETION_PENDING` — repeat the same command
   *   (`CommandRetry`); while it is pending, another type write of the project
   *   is 409 `ABORTED` `ISSUE_TYPE_OPERATION_PENDING` — the one «another type
   *   operation» reason since backend TAS-440 (develop `d886b031`), also on
   *   `GET /workflows` and the project context. A registry that changed under
   *   the move is 409 `ABORTED` `ISSUE_TYPES_CHANGED` in the yml; the Java at
   *   `d886b031` answers it — and the move's own `ISSUE_TYPE_CHANGED` from
   *   `IssueTypeMoveService.validateRegistry` — as 503 `UNAVAILABLE`
   *   `ISSUE_TYPE_DELETION_PENDING` that never settles, because
   *   `IssueTypeDeletionCoordinator.REJECTED` has no `ABORTED`: the type gate
   *   stays and the reads and writes above answer
   *   `ISSUE_TYPE_OPERATION_PENDING` (backend TAS-465).
   * - create since backend TAS-437: the type and its binding in one recoverable
   *   operation, refused in `IssueTypeCreationTransactions.begin`'s order at
   *   `d886b031` after the body: the role and the archive; a replay — the same
   *   `X-Request-Id` with another body — 409 `ALREADY_EXISTS`
   *   `REQUEST_ID_REUSED`; another type operation of the project 409 `ABORTED`
   *   `ISSUE_TYPE_OPERATION_PENDING`; a code the project holds 409
   *   `ALREADY_EXISTS` with no reason — so «code taken» is the code with no
   *   `REQUEST_ID_REUSED`; and, on an **empty registry, no `workflowId`** 400
   *   `FAILED_PRECONDITION` `ISSUE_TYPE_WORKFLOW_REQUIRED` (backend TAS-440:
   *   without one a create takes the first type's workflow, and an empty
   *   registry has none). Then the binding: a `workflowId` that is neither an
   *   own workflow of this project nor the shared default is 400
   *   `INVALID_ARGUMENT` `WORKFLOW_NOT_IN_PROJECT`, a registry that changed
   *   meanwhile 409 `ABORTED` `ISSUE_TYPES_CHANGED` (`ABORTED` is among
   *   `IssueTypeCreationCoordinator.REJECTED`); an unfinished create is 503
   *   `UNAVAILABLE` `ISSUE_TYPE_CREATION_PENDING` (`IssueTypeCreationCoordinator`)
   *   — repeat it with the same `X-Request-Id` (`CommandRetry`). The 201 is
   *   `CreatedProjectIssueTypeDto`: the entry and the `workflowId` it runs on.
   * - reorder (`PUT …/issue-types/order`, backend TAS-418): an empty or
   *   malformed `codes` (400 "Invalid request parameters"); a code named twice
   *   (400 `INVALID_ARGUMENT`, before the role); project, role, archive; a set
   *   that is not exactly the registry's — a type added or deleted elsewhere
   *   since it was read — (409 `ABORTED`, `details.reason`
   *   `ISSUE_TYPES_CHANGED`, nothing written, since backend TAS-429; it was
   *   400 `INVALID_ARGUMENT` with no reason before). The 200 is the whole registry,
   *   renumbered 10, 20, 30… in one transaction, in its new order — read by
   *   `toProjectIssueTypes`, never re-sorted. One request per move: `codes` is
   *   the full permutation the reader sees once the move is made.
   */
  createProjectIssueType(
    projectId: string,
    input: CreateProjectIssueTypeInput,
    retry?: CommandRetry,
  ): Promise<CreatedProjectIssueType>;
  updateProjectIssueType(projectId: string, code: IssueTypeCode, input: UpdateProjectIssueTypeInput): Promise<ProjectIssueType>;
  /** Without `input` — the dialog's first press — no body is sent at all. */
  deleteProjectIssueType(
    projectId: string,
    code: IssueTypeCode,
    input?: DeleteProjectIssueTypeInput,
    retry?: CommandRetry,
  ): Promise<void>;
  reorderProjectIssueTypes(projectId: string, codes: readonly IssueTypeCode[]): Promise<ProjectIssueType[]>;
  /**
   * `POST /projects/{projectId}/workflows`. Refused in the server's order: the
   * role; the whole body ("Workflow creation failed: …", 400 — on create a
   * duplicate key or pair is 400 too). The 201 is the new workflow with its
   * types and `shared: false`, `version` 1.
   *
   * Since backend TAS-436 (develop `78019ece`, `WorkflowBindingTransactions`)
   * the requested types move here from wherever they run — the shared default
   * or another own workflow, which stays as a donor if it is left with none —
   * and the 409 for a bound type is gone. The refusals of a binding change, the
   * same for `updateProjectWorkflow` with `issueTypes`, each read by
   * `details.reason`:
   *
   * - 400 `INVALID_ARGUMENT`: `WORKFLOW_ISSUE_TYPES_EMPTY` (no type),
   *   `WORKFLOW_ISSUE_TYPE_NOT_IN_PROJECT` (a type the registry lacks),
   *   `WORKFLOW_BINDING_PLAN_TOO_LARGE` (too many moves for one change),
   *   `WORKFLOW_STATUS_MAPPING_INVALID` (a mapping onto a status the
   *   destination lacks);
   * - 400 `FAILED_PRECONDITION`: `WORKFLOW_MIGRATION_LIMIT` (`limit`) and
   *   `WORKFLOW_ISSUES_UNMAPPED` — the moving types' issues in a status their
   *   new workflow lacks, with `issueCount`, `statusKeys` and
   *   `targetStatusKeys` (the statuses every destination has, comma-joined);
   *   the answer is the same command with `statusMappings`;
   * - 409 `ABORTED`: `ISSUE_TYPE_OPERATION_PENDING` (a type operation of the
   *   project is not finished) and `ISSUE_TYPES_CHANGED` (a moving type was
   *   deleted or made again meanwhile);
   * - 503 `UNAVAILABLE` `WORKFLOW_BINDING_CHANGE_PENDING`: accepted and not
   *   finished — repeat the same command with its `X-Request-Id`
   *   (`CommandRetry`); the same id with another command is 409
   *   `ALREADY_EXISTS` `REQUEST_ID_REUSED` (`WorkflowBindingTransactions`,
   *   develop `d886b031`), the same replay reason a type's create has.
   */
  createProjectWorkflow(
    projectId: string,
    input: CreateProjectWorkflowInput,
    retry?: CommandRetry,
  ): Promise<ProjectWorkflowEntry>;
  /**
   * `POST …/workflows/{workflowId}/statuses`. After the role: an unknown
   * workflow is 404, the shared default 400 `FAILED_PRECONDITION` (not a
   * conflict), another project's workflow 404; then the whole workflow is
   * re-validated ("Workflow update failed: …") — 409 `ALREADY_EXISTS` only when
   * every violation is a duplicate key or pair, 400 otherwise.
   */
  addWorkflowStatus(projectId: string, workflowId: string, input: WorkflowStatusInput): Promise<ProjectWorkflowEntry>;
  /** `POST …/workflows/{workflowId}/transitions`. The same refusals as `addWorkflowStatus`. */
  addWorkflowTransition(projectId: string, workflowId: string, input: WorkflowTransitionInput): Promise<ProjectWorkflowEntry>;
  /**
   * The six routes of backend PR #225 (TAS-384, develop `6ba4ed6`), read from
   * workflow-service's `WorkflowMutationService`. The gateway checks a body's
   * shape — an unknown field, an explicit `null`, a number that is not a whole
   * int, a category outside the enum — and, since backend TAS-427, its bounds:
   * a name of 1–100 characters (the rename's not blank, and required),
   * `sortOrder ≥ 0`, `version ≥ 1`; the deletes' query parameters too
   * (`version ≥ 1`, the key's pattern). Each is 400 `INVALID_ARGUMENT` "Invalid
   * request parameters" before the role is looked at. Then each route is
   * refused as an add is (role, archive, unknown workflow 404, the shared
   * default 400 `FAILED_PRECONDITION`, another project's workflow 404), then:
   *
   * - a `version` that is not the server's → 409 `ABORTED` "Workflow version
   *   changed" (a concurrent write is `ABORTED` too). `ALREADY_EXISTS` is a 409
   *   as well: tell them apart by `code`, never by message or status;
   * - a status or transition this workflow does not have → 404;
   * - the workflow as it would stand must keep a `TODO` status and a visible
   *   transition → else 400 `INVALID_ARGUMENT` "Workflow requires a TODO status
   *   and at least one visible transition"; then the create rules with the
   *   edit's prefix, 400 "Workflow update failed: …" — a blank or over-100
   *   name, a negative `sortOrder`, a `sortOrder` another status (or
   *   transition) holds ("Status sort order is not unique: N");
   * - a delete that would move more than 5000 issues → issue-service's 400
   *   `FAILED_PRECONDITION` "Synchronous workflow migration is limited to 5000
   *   issues; reduce the migration scope", `details` `{reason:
   *   "WORKFLOW_MIGRATION_LIMIT", limit: "5000"}` (backend TAS-427; a 429
   *   before it), checked first;
   * - a delete that leaves issues of the workflow's types in a status it no
   *   longer has → 400 `FAILED_PRECONDITION` "Workflow statuses have N issues;
   *   supply a target status mapping", `details` `{reason:
   *   "WORKFLOW_ISSUES_UNMAPPED", issueCount, statusKeys, targetStatusKeys}` as
   *   strings (backend TAS-427: code and a gateway test, not measured on the
   *   stand). A status delete counts only the deleted status's issues and
   *   names the statuses the workflow keeps as targets; a workflow delete
   *   counts every issue in a status the shared default lacks and names the
   *   default's statuses this workflow also has. The dialog branches on
   *   `details.reason` only. Each moved issue gets a `TRANSITIONED` history
   *   entry.
   *
   * Every edit raises `version` by one.
   *
   * A PATCH with `issueTypes` (backend TAS-436) is a binding change, refused
   * as `createProjectWorkflow` lists, and raises the version of every own
   * workflow a type left too. Its answer is the workflow with the types it now
   * has; the types that went back to the shared default are not in it, so the
   * list is read again after one.
   */
  updateProjectWorkflow(
    projectId: string,
    workflowId: string,
    input: UpdateProjectWorkflowInput,
    retry?: CommandRetry,
  ): Promise<ProjectWorkflowEntry>;
  /**
   * `DELETE …/workflows/{workflowId}`, with a JSON body (a body of any other
   * type is 415). The workflow's types go back to the shared default; issues in
   * a status the shared default lacks need `statusMappings` — a source that is a
   * status of this workflow, a target present in both, else 400 "Map to
   * statuses present in both workflows; add a target status to the current
   * workflow first if needed". Answers the **shared default** — `shared: true`,
   * and `issueTypes` only the deleted workflow's.
   */
  deleteProjectWorkflow(
    projectId: string,
    workflowId: string,
    input: DeleteProjectWorkflowInput,
  ): Promise<ProjectWorkflowEntry>;
  /** `PATCH …/statuses/{statusId}`: at least one of name, category, sortOrder (else 400). */
  updateWorkflowStatus(
    projectId: string,
    workflowId: string,
    statusId: string,
    input: UpdateWorkflowStatusInput,
  ): Promise<ProjectWorkflowEntry>;
  /**
   * `DELETE …/statuses/{statusId}?version=&targetStatusKey=`: the status and
   * every transition from or to it. `TODO` cannot go (400 `FAILED_PRECONDITION`
   * "The initial TODO status cannot be deleted"); a target that is not another
   * status of this workflow is 400 "Target status is not in this workflow".
   */
  deleteWorkflowStatus(
    projectId: string,
    workflowId: string,
    statusId: string,
    params: DeleteWorkflowStatusParams,
  ): Promise<ProjectWorkflowEntry>;
  /** `PATCH …/transitions/{transitionId}`: at least one of name, sortOrder, hidden (else 400). */
  updateWorkflowTransition(
    projectId: string,
    workflowId: string,
    transitionId: string,
    input: UpdateWorkflowTransitionInput,
  ): Promise<ProjectWorkflowEntry>;
  /** `DELETE …/transitions/{transitionId}?version=`. */
  deleteWorkflowTransition(
    projectId: string,
    workflowId: string,
    transitionId: string,
    params: DeleteWorkflowTransitionParams,
  ): Promise<ProjectWorkflowEntry>;

  listComments(projectId: string, issueId: string, params?: ListCommentsParams): Promise<Page<IssueComment>>;
  /**
   * The three comment writes (TAS-556, develop `51aeb232`) take an
   * `idempotencyKey`: one per intent (`intentKey`) — a new text is a new
   * intent — the same on a retry after an answer that never came and on the
   * 401 re-send. The trusted profile refuses a write without one (400
   * `IDEMPOTENCY_KEY_REQUIRED`), replays the first answer for the same key and
   * body, and refuses another body 409 `ALREADY_EXISTS`; the classic profile
   * ignores it.
   *
   * `expectedVersion` on an update or a delete is the comment's `version` as
   * the reader saw it, sent as `If-Match: "N"` only when it is an integer ≥ 1
   * (`null` or anything else sends none). The trusted profile refuses a
   * mismatch 409 `ABORTED` "VERSION_CONFLICT"; the classic one ignores it.
   */
  addComment(projectId: string, issueId: string, body: string, idempotencyKey: string): Promise<IssueComment>;
  updateComment(
    projectId: string,
    issueId: string,
    commentId: string,
    body: string,
    expectedVersion: number | null,
    idempotencyKey: string,
  ): Promise<IssueComment>;
  deleteComment(
    projectId: string,
    issueId: string,
    commentId: string,
    expectedVersion: number | null,
    idempotencyKey: string,
  ): Promise<void>;

  /** `unreadCount` is the reader's total, whatever `params` narrowed the page to. */
  listNotifications(params?: ListNotificationsParams): Promise<NotificationPage>;
  markNotificationRead(notificationId: string): Promise<Notification>;
  /**
   * One request (`POST /notifications/read-all`). `updatedCount` is how many
   * this call changed, so a repeat answers 0 — the route is idempotent.
   */
  markAllNotificationsRead(): Promise<{ updatedCount: number }>;

  /**
   * The catalog of services and tables the read-only admin API will serve
   * (`GET /readonly/catalog`). `GLOBAL_ADMIN` only — every other caller gets a
   * 403 from the server, which is the actual permission control; the UI hiding
   * the section is not.
   */
  getAdminCatalog(): Promise<AdminCatalog>;

  /**
   * One page of one table (`GET /readonly/{service}/{table}`). The service and
   * table names are not validated here: the catalog above is the only source of
   * legitimate values, and the gateway validates them again regardless.
   */
  listAdminRows(query: AdminRowsQuery): Promise<AdminRows>;

  /**
   * One row by its primary key (`GET /readonly/{service}/{table}/{id}`), for
   * the row card in §5.8. A row that is not there is a missing row, not a
   * missing address: the caller distinguishes it from a refusal and says so
   * inside the card.
   */
  getAdminRow(query: AdminRowQuery): Promise<AdminRow>;

  /**
   * The problematic outbox events, all services at once
   * (`GET /readonly/outbox/problematic-summary`) — the Events section's
   * Problems view (DESIGN.md §5.8).
   *
   * **No `serviceKey` parameter on purpose**, though the wire contract accepts
   * an optional one. The UI never narrows this call: the whole point of the
   * view is "what is stuck, everywhere", and digging into one service is the
   * Outbox journal's job, on the generic table reads above. A parameter with no
   * caller is surface that has to be kept working for nobody.
   *
   * It is in the vendored contract (docs/contract/openapi.yml) and in the
   * deployed gateway's own generated spec, and it answers: probed 2026-09-08
   * with a `GLOBAL_ADMIN` token, `200` with `{counts, events, notAllShown}`,
   * carrying two real `FAILED` events on `project` with `attempts: 5` and
   * `lastErrorMessage: "Failed to construct kafka producer"`.
   *
   * Until TAS-194 this route carried one more thing: a pinned copy of the
   * sentence an *older* gateway answered when it did not know the path, and a
   * predicate reading that exact pair as "not deployed yet". Backend PR #141
   * (TAS-105) merged 2026-08-27 and the signature stopped existing; the note
   * stayed in the tree, inert, until it was deleted by hand. It is worth one
   * line here because the mechanism outlives the case: a compensation that
   * promises to retire itself when the server changes is a compensation nobody
   * schedules the removal of.
   */
  getProblematicOutboxSummary(): Promise<ProblematicOutboxSummary>;

  /**
   * `GET /readonly/audit-entries` — the admin audit log, `GLOBAL_ADMIN` only
   * (backend PR #197, TAS-160), in docs/contract/openapi.yml since develop
   * `398285cde074`. **Merged and deployed 2026-10-19**: probed that day with a
   * token, `200` with `{entries, pagination}`, newest first, an `id` on every
   * entry. The Audit section's one read (DESIGN.md §5.8). `page` is 1-based on
   * both sides of this interface; the rest leg converts it.
   *
   * A gateway without the route answers the static-resource 404, which
   * `isUndeployedRoute` in src/api/errors.ts reads and the section states as
   * "not served yet" rather than as a failure.
   *
   * What the server does with the request, read at the merged head
   * (`AdminReadOnlyController`, `GrpcAdminReadonlyService`,
   * `AdminReadonlyServiceImpl`), and what each implementation does:
   *
   * - **Paged and sorted**: `createdAt` descending, then `id` descending. The
   *   rest leg maps what arrives and slices nothing; the mock pages and sorts
   *   the same way. A `pageSize` outside 1–100 never reaches admin-service's
   *   own fallback and clamp: the gateway validates the parameter as the
   *   contract declares it and answers 400 `INVALID_ARGUMENT` "Invalid request
   *   parameters", `details: null`, before authentication — probed tokenless
   *   2026-10-19, `pageSize=101` (`c2defbe6-470c-4df0-8bc6-54ef5f5ab1b7`) and
   *   `pageSize=0` (`725e0ec8-0480-47bd-9114-69b8aea13806`) both 400, while
   *   `pageSize=100` reached authentication and answered 401
   *   (`ed1bc134-db9e-41f8-b55a-32d9e64b8d01`). The mock refuses the same way;
   *   the section always asks for 20. The wire's `page` has `minimum: 0`,
   *   which the rest leg cannot break: it sends `max(0, page - 1)`. Its other
   *   bound is `int32`: `page=2147483647` reaches sign-in (401,
   *   `36256d82-dcb4-40e3-b861-38be1f590e3e`), `page=2147483648` is the same
   *   binding 400 (`7f84f3a1-aa67-4c52-b970-a2947433bfe9`).
   * - **Dates are `yyyy-MM-dd` only**, whole UTC days, both ends inclusive. Any
   *   other spelling — and an `actorUserId` that is not a UUID — is refused
   *   by the gateway's own parameter binding before authentication: 400
   *   `INVALID_ARGUMENT` "Invalid request parameters", `details: null`. The
   *   section validates both before sending, so neither is spent.
   * - A `from` after `to` is admin-service's 400 `INVALID_ARGUMENT`,
   *   "body.createdAtFrom cannot be later than body.createdAtTo" — after the
   *   role check, so a non-admin is told 403 first.
   * - Not `GLOBAL_ADMIN`: 403 `PERMISSION_DENIED` "User doesn't have
   *   permission".
   * - Every filter is an exact match; an empty one is not sent.
   * - The DTO declares nothing `required`; see `AuditEntry` for the defensive
   *   mapping. `oldValue` and `newValue` are JSON text, masked; a document
   *   that is not a JSON object is logged as nothing (masking reads objects
   *   only), so a `null` there is not proof the operation had no value.
   */
  listAuditEntries(query: AuditEntriesQuery): Promise<AuditEntries>;
  /** TAS-511: own administrative grants, full-MFA account web session, no AdminReadScope. */
  listAdminIntegrationGrants(page?: AdminCursorPage): Promise<AdminGrantPage>;
  createAdminIntegrationGrant(body: AdminGrantRequest, key: string): Promise<AdminGrantCreated>;
  replaceAdminIntegrationGrant(id: string, body: AdminGrantRequest, version: string, key: string): Promise<AdminGrant>;
  revokeAdminIntegrationGrant(id: string, version: string, key: string): Promise<void>;


  /**
   * `POST /admin/outbox/{service}/{eventId}/retry` — `retryOutboxEvent`, the
   * Events section's one write and the only write in this product that acts on
   * a queue rather than on a record (DESIGN.md §5.8).
   *
   * `EndpointSecurity.GLOBAL_ADMIN_REQUIRED`, like everything else under
   * `/admin`. The `reason` is required, 1–1000 characters, and is written into
   * the admin audit log — that is the whole of what the body carries and the
   * whole reason a dialog asks for it.
   *
   * **What the server does, read off `OutboxRetryServiceImpl` and
   * `OutboxRetryRepositoryImpl` on backend `develop` at 2026-09-08**, because
   * the contract states none of it and every sentence the UI says about this
   * button depends on it:
   *
   * - the update is `status = 'NEW'`, `last_error_message = NULL`,
   *   `processing_started_at = NULL`. **`attempts` is not in the UPDATE**, so the
   *   count survives the retry — the response reports the same number the row
   *   already had. Nothing here resets a counter, and the dialog says so.
   * - it is legal from **`FAILED`**, and from **`PROCESSING` that has been stuck
   *   past the server's own retry threshold** (`admin.outbox-retry.stuck-threshold`,
   *   default **10m**). Anything else — `NEW`, `PUBLISHED`, a `PROCESSING` row
   *   younger than the threshold — is `DomainStatus.FAILED_PRECONDITION` with
   *   `"Outbox event with status X is not eligible for retry"`, which
   *   `RestErrorMapper.mapGrpcCodeToHttpStatus` turns into **400** carrying
   *   `"FAILED_PRECONDITION"` in the body's `code`. Same shape as the Users
   *   section's last-admin refusal, and read the same way — by `isConflict`
   *   (src/api/errors.ts), through the `code` arm and through nothing else.
   * - **that threshold is not the one this section's list uses.** The summary
   *   calls a `PROCESSING` row stuck after the producing service's own
   *   processing timeout (`admin.outbox.processing-timeouts`, default **5m**);
   *   retry wants **10m**. So the Problems view can legitimately list a row as
   *   "Stuck processing" that this route refuses, for five minutes, and the
   *   client cannot predict which — both numbers are server configuration it
   *   never sees. Recorded in docs/ai/API-DIVERGENCE.md; compensated by wording
   *   rather than by a client-side clock.
   * - a row nobody has is `404 NOT_FOUND`, `"Outbox event not found: {id}"`.
   * - a race between the eligibility read and the UPDATE is
   *   `FAILED_PRECONDITION` again, `"Outbox event is no longer eligible for
   *   retry"` — the same sentence class, which is why nothing branches on the
   *   wording and the server's own text is printed as it arrived.
   *
   * **The client cannot see whether a failed call landed**, and this is the
   * fact the caller must not paper over. The audit row is written *after* the
   * UPDATE has committed, so a fault in `AuditService` — or any 5xx, or a
   * connection dropped on the way back — is a failure reported over a retry that
   * already happened. Nothing here may be worded as "nothing changed"; the
   * attachments confirm path (`src/screens/BoardScreen.tsx`) is the same shape
   * and the same rule.
   *
   * `service` is typed to the contract's closed enum rather than to `string`
   * (`RETRYABLE_OUTBOX_SERVICES` above), so a service key the route cannot carry
   * is a type error here rather than a `400` at the boundary.
   */
  retryOutboxEvent(
    service: RetryableOutboxService,
    eventId: string,
    reason: string,
  ): Promise<OutboxRetryResult>;

  /**
   * `POST /admin/users/{userId}/block` — one of the Users section's three
   * writes (DESIGN.md §5.8). `GLOBAL_ADMIN` only; the server is the permission
   * control, and this section hiding a button is not.
   *
   * The `reason` is required by the server (1–550 characters) and must never
   * reach the wire blank: a whitespace-only reason is a `400` at the boundary,
   * which is the worst place for the reader to find out. Every implementation
   * refuses it locally for that reason, exactly as `searchIssues` refuses a
   * query below the runtime minimum.
   *
   * What the server refuses, and what the caller must therefore not assume:
   *
   * - a status the transition does not allow — block is legal from `ACTIVE`
   *   and from `INVITED` and from nothing else. `DomainStatus.ABORTED` on the
   *   backend, which `RestErrorMapper.mapGrpcCodeToHttpStatus` turns into
   *   **409** with `"ABORTED"` in the body's `code`;
   * - blocking the **last active `GLOBAL_ADMIN`**, which is a count only the
   *   server can take. That is why nothing here is optimistic: the client
   *   cannot predict the answer, so it waits for one (DESIGN.md §5.8). This one
   *   is `DomainStatus.FAILED_PRECONDITION`, and the same mapper turns *that*
   *   into **400** with `"FAILED_PRECONDITION"` in `code`.
   *
   * So the two refusals do **not** share a status, and the more important of
   * them is not a 409 at all. `isConflict` (src/api/errors.ts) is what reads
   * both, from either implementation, and it has to keep reading the `code` —
   * that is the only half carrying the last-admin refusal on the wire.
   *
   * On the deployed gateway since backend PR #146 (merged 2026-09-07). Measured
   * 2026-09-08 with a GLOBAL_ADMIN token against
   * `POST /api/v1/admin/users/not-a-uuid/block`, which answers
   * `400 INVALID_ARGUMENT` — the path is mapped and rejects the uuid — where the
   * same call answered Spring's static-resource 404 on 2026-08-25. That 404 is
   * what the Users section used to read as "not deployed yet"; the compensation
   * came out with TAS-196.
   */
  blockUser(userId: string, reason: string): Promise<UserStatusChange>;

  /**
   * `POST /admin/users/{userId}/unblock`, with the same body, the same role
   * gate and the same refusals as `blockUser`, except for the transition it
   * allows: **only** from `BLOCKED`.
   *
   * Since develop `38459ba2` (TAS-592, DESIGN.md §4.59 R12) it returns the
   * status the account was blocked from (`blocked_from_status`,
   * `statusAfterUnblock`): an `INVITED` account that was blocked comes back
   * `INVITED`, and the confirmation says so.
   */
  unblockUser(userId: string, reason: string): Promise<UserStatusChange>;

  /**
   * `POST /admin/users/{userId}/reset-lockout` — `resetCredentialLockout`, the
   * third of the Users section's writes and the only one that undoes something
   * no administrator did. `EndpointSecurity.GLOBAL_ADMIN_REQUIRED`, the same
   * 1–550 `reason` as its two neighbours, and the same
   * `UserStatusResponseDto` back.
   *
   * `LOCKED` is where an account lands after `maxFailedAttempts` failed
   * sign-ins. The state and this endpoint arrived together in backend PR #146:
   * before it, `handleFailedAttempt(Credential)` wrote no status at all and
   * nothing could be locked. That is what makes this the write that answers a
   * forgotten password rather than a decision about a person. On
   * success `AdminUserManagementServiceImpl.resetCredentialLockout` clears the
   * credential's `failedAttempts`, `lockedUntil` and `lastFailedAt` and sets
   * the account `ACTIVE`, which is why the transition it reports is always
   * `LOCKED` → `ACTIVE` and the confirmation can state it before asking.
   *
   * What it does **not** touch is worth stating, because it is the question an
   * administrator asks: the password hash, the hashing algorithm and the
   * refresh tokens are all left alone. It also writes an audit row and **no**
   * outbox event, so unlike block and unblock it notifies nobody.
   *
   * What the server refuses:
   *
   * - any status other than `LOCKED`, which is a refusal and not a no-op:
   *   `DomainStatus.FAILED_PRECONDITION` with the message
   *   `"User is not in LOCKED status"`. `RestErrorMapper.mapGrpcCodeToHttpStatus`
   *   turns that into **400** carrying `"FAILED_PRECONDITION"` in the body's
   *   `code` — the same shape as `blockUser`'s last-admin refusal and *not* the
   *   409 its transition refusal wears. So `isConflict` (src/api/errors.ts)
   *   reading the `code` is again the only half that works; the status alone
   *   would file this under "the gateway would not accept this request".
   * - `404 NOT_FOUND` in two different sentences: `"User not found"` for an
   *   account nobody has, and `"Credential not found"` for a `LOCKED` account
   *   with no `PASSWORD` credential row. One status, one code, two messages —
   *   so nothing may branch on the wording, and the server's own sentence is
   *   printed as it arrived.
   *
   * The failed-attempt count and the lock expiry are deliberately **not** in
   * this signature. `UserCredentialStateResponseDto` carries them between
   * auth-service and admin-service and is dropped before REST, so no client can
   * show them; modelling them here would be inventing a field the wire has
   * never had.
   *
   * Deployed with the other two — same backend PR #146, measured the same way
   * on 2026-09-08: `POST /api/v1/admin/users/not-a-uuid/reset-lockout` answers
   * `400 INVALID_ARGUMENT`.
   *
   * Two things about it stay compensated (docs/ai/API-DIVERGENCE.md), and
   * neither is closed by the routes deploying. The not-locked refusal arrives as
   * **400** — the contract lists `400/401/403/404` here and no `409`, while the
   * backend's own gateway test for it asserts 409, so the client believes the
   * mapper and reads the `code` (`isConflict`, src/api/errors.ts). And
   * `GET /users/me` used to report a locked account as `UNSPECIFIED`: since
   * backend TAS-197 (`04546f1`, deployed) the gateway's `GatewayUserStatus` has
   * a `LOCKED` member, so a locked account whose token was issued before the
   * lock reads `LOCKED` — and that token still works while TAS-198 (backend PR
   * #174) is open. `ValidateAccessTokenResponseDto.status` is `UserStatusDto`
   * since backend PR #200, and `UNSPECIFIED` is a member of it as it is of the
   * gateway's enum — read as no status (TAS-173).
   */
  resetCredentialLockout(userId: string, reason: string): Promise<UserStatusChange>;

  /**
   * `PATCH /admin/users/{userId}` `{displayName}` (`updateUserDisplayName`,
   * TAS-425) — renames any account, in any status, the caller's own included.
   * Answers `{userId, displayName}` with the name as the server normalised it.
   * No reason is asked for: admin-service writes the old and the new name to
   * the audit log itself (`USER_DISPLAY_NAME_UPDATED`).
   *
   * What it refuses, in the stand's order — the gateway, then auth-service
   * (develop `78019ece`). The gateway: a path id that is not a UUID, 400; then
   * a caller who is not a `GLOBAL_ADMIN`, 403 `PERMISSION_DENIED` "User
   * doesn't have permission" (`GatewayContextFactory.buildAdminContext`,
   * before the body is read). Then auth-service
   * (`UserDisplayNameService.updateByAdmin`): the name — 400
   * `INVALID_ARGUMENT`, `details.reason` `DISPLAY_NAME_INVALID`, the rule
   * `updateMyDisplayName` states; then a caller who is not `ACTIVE` or
   * `LOCKED`, 403 `PERMISSION_DENIED` "Global admin role is required"; then
   * an account nobody has, 404 `NOT_FOUND` "User not found". As with the
   * status writes, hiding the control is not the permission.
   */
  updateUserDisplayName(userId: string, displayName: string): Promise<UserDisplayNameChange>;
}

/**
 * What the *deployed* gateway says when asked for a route it does not have —
 * measured 2026-09-06 against
 * `GET /api/v1/projects/{uuid}/issues/{uuid}/attachments`:
 * `404 {"code":"NOT_FOUND","message":"No static resource
 * api/v1/projects/…/attachments for request '…'"}`, where the deployed
 * neighbour `…/comments` answers `401` to the same unauthenticated request.
 *
 * That prefix is Spring's static-resource fallback, which is what an unmapped
 * path falls through to, and it is what tells "this route has not deployed yet"
 * apart from a deployed route's own `404 "Issue not found"`. Matched as a
 * **substring** paired with the 404 — never by equality — because the tail
 * carries the request path, so an equality check would never fire.
 *
 * `UserProfileMenu` passes it for the avatar routes — deployed on 2026-09-14,
 * so this 404 no longer comes back for them. `EditProjectModal` used to, for
 * `PATCH` and `DELETE /projects/{id}` (backend PRs #155 and #159), which
 * answered with the 405 that `isUndeployedRoute` had a second arm for; both
 * deployed — 401 without a token on 2026-10-23 — and TAS-149 took the dialog's
 * two branches out, and that arm with them. Two older callers are gone too. The admin user writes were the original
 * one — PR #146
 * deployed all three, so `POST /api/v1/admin/users/not-a-uuid/block` answers
 * `400 INVALID_ARGUMENT` as of 2026-09-08 where it answered this 404 on
 * 2026-08-25, and TAS-196 took that compensation out. The attachments panel was
 * the other — its routes merged with backend PR #147 on 2026-09-14 and are
 * deployed, the list route answered `401` without a token on 2026-09-16, and
 * TAS-224 took that branch out.
 *
 * Pinned here rather than inline in a component: a gateway string the UI
 * branches on is a measurement, and it belongs where the measurement can be
 * read.
 *
 * The *signature* removes itself; the *code* does not, and this build has now
 * shipped the worked example three times — the attachments branch above is the
 * third, taken out by hand in TAS-224. The day PR #146 deployed the three admin
 * user routes they began answering for themselves and this string stopped
 * matching them — silently, with nothing reported to anyone; deleting the
 * branch, the dialog copy and the divergence entry was a separate act, done by
 * hand in TAS-196. The problems summary's own "not deployed yet" note went the
 * same way, and less kindly: its route deployed on 2026-08-27 and the note sat
 * inert for twelve days before TAS-194 deleted it, because nothing was looking.
 * That is why a compensation needs a story to retire
 * it and never a deployment: nobody schedules the removal of a check that has
 * promised to disappear on its own.
 */
export const UNDEPLOYED_ROUTE_MESSAGE = "No static resource";
