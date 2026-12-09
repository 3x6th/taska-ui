import type { Notification, NotificationType } from "./types";

/** Typed against the list, so the comparisons this file makes cannot drift from the names the gateway sends. */
const ISSUE_DELETED: NotificationType = "ISSUE_DELETED";
const MEMBER_REMOVED: NotificationType = "MEMBER_REMOVED";
const BILLING_NOTICE: NotificationType = "BILLING_NOTICE";
const PLAN_TERMS_NOTICE: NotificationType = "PLAN_TERMS_NOTICE";

/** The Company zone's Billing and Plan (`BILLING_SECTION.path`, Plan's `path` in `companySections`; a test pins the two). */
export const NOTICE_ROUTES = { billing: "/company/billing", plan: "/company/plan" } as const;

/**
 * Where a notification row goes when it is pressed: the app route of the issue
 * it is about, the board of the project it is about, or `null` for nothing to
 * open (DESIGN.md §4.12).
 *
 * The gateway states the issue outright (TAS-243): `NotificationResponseDto`
 * carries `issueId`, `issueKey` and `projectId`, and the two ids are all this
 * app's issue route needs. So the route is built from the notification alone —
 * no read, and nothing from the screen the bell happens to be open on, which is
 * what lets `/projects` and `/settings` open a notification exactly as a board
 * does.
 *
 * **Both ids open the issue.** Any kind, attachments included since backend PR
 * #191 (TAS-245) — except `ISSUE_DELETED`, which carries both ids of an issue
 * that no longer exists, so its route would open a panel onto a not-found.
 *
 * **`projectId` alone opens the project's board** (TAS-149). That is how
 * `PROJECT_ARCHIVED` (backend PR #159) arrives, and an archived project's board
 * still opens, read-only. `MEMBER_REMOVED` is the exception: the reader is no
 * longer on that project, so the board would end on §4.18's not-found.
 *
 * **No `projectId` opens nothing**, whatever else the row carries. Two kinds
 * of row arrive that way: a notification about no project (`USER_*`), or one
 * written before the gateway stored these columns, which were added without a
 * backfill. An attachment notification written before backend PR #191 carries
 * `issueId` but not `projectId` — issue-service's `PayloadSerializer` did not
 * call `putIssueFields` for those two until then — and opens nothing either.
 *
 * The rule is the ids, never the kind, with exactly the two exceptions above
 * by name. The body is never mined for an id: an old row may well have a uuid
 * in its prose, and a uuid in prose is not a statement of which issue, or even
 * which kind of thing, it names. Every other kind — the ones not in
 * `NotificationType` included — is taken at its ids.
 */
export function notificationRoute(
  notification: Pick<Notification, "notificationType" | "issueId" | "projectId">,
): string | null {
  const { issueId, projectId, notificationType } = notification;
  if (!projectId) return null;
  if (issueId) return notificationType === ISSUE_DELETED ? null : `/projects/${projectId}/issues/${issueId}`;
  return notificationType === MEMBER_REMOVED ? null : `/projects/${projectId}/board`;
}

/**
 * Where a row goes in the companies build (DESIGN.md §4.12 «Компания
 * уведомления», TAS-556): the route `notificationRoute` gives, inside the
 * company the row names — `tenantId`, which may not be the tab's; `null` (or
 * absent) is the tab's company, as before. Two kinds carry no id and go by
 * kind, and only when the row names its company: `BILLING_NOTICE` to that
 * company's Billing (§4.52), `PLAN_TERMS_NOTICE` to its Plan (§4.40).
 * `USER_PASSWORD_CHANGED` is about the account, and like every row without
 * a `projectId` it opens nothing. Today's build never calls this: there,
 * `tenantId` is not read.
 */
export function companyNotificationTarget(
  notification: Pick<Notification, "notificationType" | "issueId" | "projectId" | "tenantId">,
): { tenantId: string | null; route: string } | null {
  const { notificationType } = notification;
  const tenantId = notification.tenantId ?? null;
  const route =
    tenantId !== null && notificationType === BILLING_NOTICE
      ? NOTICE_ROUTES.billing
      : tenantId !== null && notificationType === PLAN_TERMS_NOTICE
        ? NOTICE_ROUTES.plan
        : notificationRoute(notification);
  return route === null ? null : { tenantId, route };
}
