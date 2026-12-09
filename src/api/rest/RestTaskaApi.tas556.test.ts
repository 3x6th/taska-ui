import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RestTaskaApi } from "./RestTaskaApi";

/*
 * TAS-556: what today's build sends and reads differently at develop
 * `51aeb232` (docs/ai/API-DIVERGENCE.md «TAS-556», DESIGN.md §4.54) — the
 * comment and work-log writes' keys and versions, the upload ticket's lifetime,
 * a notification's company, the account's password flag, the notification
 * channels, and a connected app's company on Disconnect.
 */

const PROJECT = "2e74e49f-0f29-4e03-b4ec-adc4dbf2382e";
const ISSUE = "be54f4ca-3b2f-4d81-9f0a-1c7c0a5e11d2";
const COMMENT = "6a1f2b3c-4d5e-4f60-8a71-92b3c4d5e6f7";
const WORKLOG = "7b2c3d4e-5f60-4a71-8b82-a3c4d5e6f708";
const NORTHWIND = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";

type Init = { method?: string; body?: string; headers?: Record<string, string> };

const answer = (status: number, body: unknown) =>
  ({
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => null },
    json: async () => body,
  }) as unknown as Response;

/** Only the two headers this story is about; the auth and content headers are pinned elsewhere. */
function writeHeaders(init: Init | undefined): Record<string, string> {
  const headers = init?.headers ?? {};
  return Object.fromEntries(Object.entries(headers).filter(([name]) => name === "Idempotency-Key" || name === "If-Match"));
}

function stubFetch(body: unknown, status = 200) {
  const fetchStub = vi.fn(async (_input: string, _init?: Init) => answer(status, body));
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

const comment = {
  id: COMMENT,
  issueId: ISSUE,
  authorUserId: "u-1",
  body: "Hello",
  createdAt: "2026-12-01T09:00:00Z",
  updatedAt: "2026-12-01T09:00:00Z",
  version: 4,
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("taska.accessToken", "valid-access");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("comment writes (§4.54)", () => {
  it("add sends its key and no If-Match", async () => {
    const fetchStub = stubFetch(comment, 201);
    await new RestTaskaApi().addComment(PROJECT, ISSUE, "Hello", "key-add");
    const init = fetchStub.mock.calls[0][1];
    expect(init?.method).toBe("POST");
    expect(init?.headers?.["Idempotency-Key"]).toBe("key-add");
    expect(init?.headers?.["If-Match"]).toBeUndefined();
  });

  it("edit and delete send the key, and If-Match only for a version of 1 or more", async () => {
    const fetchStub = stubFetch(comment);
    const api = new RestTaskaApi();
    await api.updateComment(PROJECT, ISSUE, COMMENT, "Edited", 4, "key-edit");
    await api.updateComment(PROJECT, ISSUE, COMMENT, "Edited", 0, "key-edit-0");
    await api.updateComment(PROJECT, ISSUE, COMMENT, "Edited", null, "key-edit-null");
    stubFetch(undefined, 204);
    const deleteStub = vi.mocked(fetch);
    await api.deleteComment(PROJECT, ISSUE, COMMENT, 7, "key-delete");
    await api.deleteComment(PROJECT, ISSUE, COMMENT, null, "key-delete-null");

    const edits = fetchStub.mock.calls.map(([, init]) => writeHeaders(init));
    expect(edits).toEqual([
      { "Idempotency-Key": "key-edit", "If-Match": '"4"' },
      { "Idempotency-Key": "key-edit-0" },
      { "Idempotency-Key": "key-edit-null" },
    ]);
    expect(fetchStub.mock.calls[0][0]).toBe(`/api/v1/projects/${PROJECT}/issues/${ISSUE}/comments/${COMMENT}`);
    const deletes = deleteStub.mock.calls.map(([, init]) => writeHeaders(init as Init | undefined));
    expect(deletes).toEqual([{ "Idempotency-Key": "key-delete", "If-Match": '"7"' }, { "Idempotency-Key": "key-delete-null" }]);
  });
});

describe("work-log writes (§4.54)", () => {
  const entry = { id: WORKLOG, issueId: ISSUE, projectId: PROJECT, authorUserId: "u-1", spentMinutes: 30, workDate: "2026-12-01", comment: null, createdAt: "2026-12-01T09:00:00Z", updatedAt: "2026-12-01T09:00:00Z" };

  it("send their key, and an edit or a delete If-Match only for a version of 1 or more (develop 55021b13, §4.56 S9)", async () => {
    const fetchStub = stubFetch(entry, 201);
    const api = new RestTaskaApi();
    await api.addIssueWorklog(PROJECT, ISSUE, { spentMinutes: 30, workDate: "2026-12-01" }, "key-add");
    await api.updateIssueWorklog(PROJECT, ISSUE, WORKLOG, { spentMinutes: 45 }, null, "key-update");
    await api.updateIssueWorklog(PROJECT, ISSUE, WORKLOG, { spentMinutes: 45 }, 3, "key-update-3");
    await api.updateIssueWorklog(PROJECT, ISSUE, WORKLOG, { spentMinutes: 45 }, 0, "key-update-0");
    expect(fetchStub.mock.calls.map(([, init]) => writeHeaders(init))).toEqual([
      { "Idempotency-Key": "key-add" },
      { "Idempotency-Key": "key-update" },
      { "Idempotency-Key": "key-update-3", "If-Match": '"3"' },
      { "Idempotency-Key": "key-update-0" },
    ]);
    const deleteStub = stubFetch(undefined, 204);
    await api.deleteIssueWorklog(PROJECT, ISSUE, WORKLOG, null, "key-delete");
    await api.deleteIssueWorklog(PROJECT, ISSUE, WORKLOG, 5, "key-delete-5");
    expect(deleteStub.mock.calls.map(([, init]) => writeHeaders(init as Init | undefined))).toEqual([
      { "Idempotency-Key": "key-delete" },
      { "Idempotency-Key": "key-delete-5", "If-Match": '"5"' },
    ]);
  });
});

describe("the upload ticket's lifetime (§4.54)", () => {
  it("reads expiresInSeconds when it is a whole number above zero, and states null otherwise — never a guess", async () => {
    const input = { fileName: "notes.txt", contentType: "text/plain", sizeBytes: 12 };
    const ticket = { uploadUrl: "https://store.example/obj?sig=1", objectKey: "obj" };
    stubFetch({ ...ticket, expiresInSeconds: 300 });
    await expect(new RestTaskaApi().createAttachmentUploadUrl(PROJECT, ISSUE, input)).resolves.toMatchObject({ expiresInSeconds: 300 });
    for (const expiresInSeconds of [0, -60, 1.5, "900", null]) {
      stubFetch({ ...ticket, expiresInSeconds });
      const read = await new RestTaskaApi().createAttachmentUploadUrl(PROJECT, ISSUE, input);
      expect(read.expiresInSeconds, String(expiresInSeconds)).toBeNull();
    }
  });
});

describe("a notification's company (§4.12)", () => {
  it("reads tenantId as a company id, and null for anything that is not one", async () => {
    const row = {
      id: "5f0c7a52-1b3e-4a8d-9c61-2e7f4b9d0a13",
      notificationType: "PLAN_TERMS_NOTICE",
      title: "Скоро изменятся условия тарифа",
      body: "Откройте настройки оплаты выбранной компании.",
      issueId: null,
      issueKey: null,
      projectId: null,
      createdAt: "2026-12-01T09:00:00Z",
      readAt: null,
      sourceEventId: "a3d1e8f0-6c2b-4f97-8e45-1b0c9d7a2f36",
    };
    stubFetch({ items: [{ ...row, tenantId: NORTHWIND }, { ...row, tenantId: "not-a-company" }, row], unreadCount: 3 });
    const { items } = await new RestTaskaApi().listNotifications();
    expect(items.map((item) => item.tenantId)).toEqual([NORTHWIND, null, null]);
    expect(items[0].notificationType).toBe("PLAN_TERMS_NOTICE");
  });
});

describe("the account's password flag (§4.42 «Пароля нет»)", () => {
  it("carries passwordSet only when the answer said true or false", async () => {
    const me = { id: "u-1", email: "anna@example.com", displayName: "Anna", status: "ACTIVE", globalRole: "USER" };
    for (const [passwordSet, expected] of [
      [false, false],
      [true, true],
    ] as const) {
      stubFetch({ ...me, passwordSet });
      await expect(new RestTaskaApi().getCurrentUser()).resolves.toMatchObject({ passwordSet: expected });
    }
    for (const passwordSet of [null, "false", undefined]) {
      stubFetch({ ...me, passwordSet });
      const user = await new RestTaskaApi().getCurrentUser();
      expect(Object.hasOwn(user, "passwordSet"), String(passwordSet)).toBe(false);
    }
  });
});

describe("notification channels (TAS-325, Notifications «Сборка компаний»)", () => {
  const row = {
    emailEnabled: true,
    telegramEnabled: false,
    email: "anna@example.com",
    telegramAvailable: true,
    telegramStatus: "NOT_CONNECTED",
  };

  it("reads In Taska as on unless the answer says false, and each channel's availability only as a boolean", async () => {
    stubFetch(row);
    await expect(new RestTaskaApi().getNotificationPreferences()).resolves.toMatchObject({
      inAppEnabled: true,
      inAppAvailable: null,
      emailAvailable: null,
      telegramNotificationsAvailable: null,
    });
    stubFetch({ ...row, inAppEnabled: false, inAppAvailable: false, emailAvailable: true, telegramNotificationsAvailable: "no", policyVersion: 3 });
    const read = await new RestTaskaApi().getNotificationPreferences();
    expect(read).toMatchObject({ inAppEnabled: false, inAppAvailable: false, emailAvailable: true, telegramNotificationsAvailable: null });
    expect(Object.hasOwn(read, "policyVersion")).toBe(false);
  });

  it("today's build never sends inAppEnabled: the classic profile rejects the field", async () => {
    const fetchStub = stubFetch(row);
    await new RestTaskaApi().updateNotificationPreferences({ inAppEnabled: false, emailEnabled: false });
    expect(JSON.parse(String(fetchStub.mock.calls[0][1]?.body))).toEqual({ emailEnabled: false });
  });
});

describe("Disconnect of one company's connection (K6 closed at 51aeb232)", () => {
  it("names the company as ?tenantId=, and sends none for a connection without one", async () => {
    const fetchStub = stubFetch(undefined, 204);
    const api = new RestTaskaApi();
    await api.revokeConnectedApp("4c7dd987-4192-4b58-a16c-55bb07c01a28", NORTHWIND);
    await api.revokeConnectedApp("4c7dd987-4192-4b58-a16c-55bb07c01a28", null);
    expect(fetchStub.mock.calls.map(([url]) => url)).toEqual([
      `/api/v1/users/me/connected-apps/4c7dd987-4192-4b58-a16c-55bb07c01a28?tenantId=${NORTHWIND}`,
      "/api/v1/users/me/connected-apps/4c7dd987-4192-4b58-a16c-55bb07c01a28",
    ]);
  });

  it("ends only the company-less connections at …/{appId}/without-tenant: a DELETE, the id encoded, no query, no body (develop 55021b13, TAS-562)", async () => {
    const fetchStub = stubFetch(undefined, 204);
    await new RestTaskaApi().revokeConnectedAppWithoutTenant("app/1?x=y #z");
    expect(fetchStub).toHaveBeenCalledTimes(1);
    const [url, init] = fetchStub.mock.calls[0];
    expect(url).toBe("/api/v1/users/me/connected-apps/app%2F1%3Fx%3Dy%20%23z/without-tenant");
    expect(init?.method).toBe("DELETE");
    expect(init?.body).toBeUndefined();
  });
});
