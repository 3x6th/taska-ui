import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../test/memoryStorage";
import type { Board, BoardIssue } from "../../domain/types";
import type { TaskaApi } from "../TaskaApi";
import { createLocalLockManager } from "../webSession";
import { MOCK_ACCOUNT_IDS, MOCK_PROJECT_IDS } from "./MockTaskaApi";
import { MOCK_TENANT_IDS } from "./MockTenantServer";
import { createCompaniesMockApi } from "./mockCompanies";

/*
 * One profile per account in the companies mock (TAS-507, api-contract-guard
 * F1, DESIGN.md §5.9 «Один профиль на аккаунт»): a rename and a photo written
 * in one company are what every company names and draws — boards, the issue
 * panel, comments, member lists, the project cards, the directory and the
 * company's own member list — with the colour unchanged and no quota moved.
 *
 * One page, as a reader has it: one api, switching company, so the account
 * store and both company stores are the same objects throughout.
 */

const NW = MOCK_TENANT_IDS.northwind;
const GX = MOCK_TENANT_IDS.globex;
const ANNA = MOCK_ACCOUNT_IDS.anna;
const TOM = MOCK_ACCOUNT_IDS.tom;
const TAS = MOCK_PROJECT_IDS.taska;
const OPS = MOCK_PROJECT_IDS.ops;

function page(): TaskaApi {
  return createCompaniesMockApi({
    local: new MemoryStorage(),
    session: new MemoryStorage(),
    locks: createLocalLockManager(),
    events: null,
    latencyMs: 0,
    ownershipWaitMs: 25,
  });
}

const cardsOf = (board: Board): BoardIssue[] => [...board.columns.flatMap((column) => column.issues), ...board.unplacedIssues];

/** Anna's assignee summaries on a project's board: name and face, one per card. */
const annaOnBoard = async (api: TaskaApi, projectId: string) =>
  cardsOf(await api.getBoard(projectId))
    .filter((card) => card.assignee?.id === ANNA)
    .map((card) => ({ displayName: card.assignee?.displayName, avatarUrl: card.assignee?.avatarUrl }));

const memberRow = async (api: TaskaApi, projectId: string, userId: string) =>
  (await api.listMembers(projectId)).find((row) => row.userId === userId)?.user;

const quotas = async (api: TaskaApi, tenantId: string) => {
  const snapshot = await api.getTenantQuotas(tenantId);
  return { version: snapshot.version, quotas: snapshot.quotas };
};

async function uploadPhoto(api: TaskaApi, name = "face.png") {
  const file = new File([new Uint8Array(64)], name, { type: "image/png" });
  const ticket = await api.createAvatarUploadUrl({ fileName: file.name, contentType: file.type, sizeBytes: file.size });
  await api.putAvatarBytes(ticket.uploadUrl, file, file.type);
  return api.confirmAvatarUpload({ objectKey: ticket.objectKey, fileName: file.name, contentType: file.type });
}

describe("one profile per account across companies (TAS-507)", () => {
  it("a rename and a photo made in Northwind are what Globex names and draws, and what Northwind does", async () => {
    const api = page();
    await api.signIn({ email: "anna@example.com", password: "x" });

    // Globex first, all of it written under the old name: OPS-3, which Anna
    // reported, assigned to her, and a comment of hers on it.
    await api.enterCompany(GX);
    const opsIssue = cardsOf(await api.getBoard(OPS)).find((card) => card.issueKey === "OPS-3")!;
    await api.updateIssue(OPS, opsIssue.id, { assigneeId: ANNA }, opsIssue.version);
    const comment = await api.addComment(OPS, opsIssue.id, "Before the rename", "k72");
    expect(await annaOnBoard(api, OPS)).toEqual([{ displayName: "Anna Ivanova", avatarUrl: null }]);
    const colourInGlobex = (await memberRow(api, OPS, ANNA))?.color;
    const globexQuotas = await quotas(api, GX);

    await api.enterCompany(NW);
    expect(await annaOnBoard(api, TAS)).not.toHaveLength(0);
    const colourInNorthwind = (await memberRow(api, TAS, ANNA))?.color;
    const tomInNorthwind = (await memberRow(api, TAS, TOM))?.color;
    const northwindQuotas = await quotas(api, NW);

    // The account's own routes, called from inside Northwind.
    await api.updateMyDisplayName("Anna Renamed");
    const photo = await uploadPhoto(api);
    const face = photo.downloadUrl;
    expect(face).toBeTruthy();
    await expect(api.getCurrentUser()).resolves.toMatchObject({ displayName: "Anna Renamed", avatarUrl: face });

    // Northwind: the board, the members dialog, the project cards' preview,
    // the issue panel's people, the directory and the company's member row.
    for (const card of await annaOnBoard(api, TAS)) expect(card).toEqual({ displayName: "Anna Renamed", avatarUrl: face });
    expect(await memberRow(api, TAS, ANNA)).toMatchObject({ displayName: "Anna Renamed", avatarUrl: face });
    const stats = (await api.getProjectStats()).find((entry) => entry.projectId === TAS);
    expect(stats?.members.find((row) => row.userId === ANNA)?.user).toMatchObject({ displayName: "Anna Renamed", avatarUrl: face });
    const tasCard = cardsOf(await api.getBoard(TAS)).find((card) => card.assignee?.id === ANNA)!;
    const { issue } = await api.getIssue(TAS, tasCard.id);
    expect(issue.assignee).toMatchObject({ id: ANNA, displayName: "Anna Renamed", avatarUrl: face });
    const directory = await api.searchUsers({ query: "anna" });
    expect(directory.items.find((row) => row.id === ANNA)).toMatchObject({ displayName: "Anna Renamed", avatarUrl: face });
    const companyRow = (await api.listTenantMembers(NW)).items.find((row) => row.userId === ANNA);
    expect(companyRow?.displayName).toBe("Anna Renamed");

    // A colour is the person's, not the name's and not the company's.
    expect((await memberRow(api, TAS, ANNA))?.color).toBe(colourInNorthwind);
    expect((await memberRow(api, TAS, TOM))?.color).toBe(tomInNorthwind);
    // An avatar is the account's, outside every company's storage.
    expect(await quotas(api, NW)).toEqual(northwindQuotas);

    // Globex, never written to: the same name and face everywhere it names her.
    await api.enterCompany(GX);
    expect(await annaOnBoard(api, OPS)).toEqual([{ displayName: "Anna Renamed", avatarUrl: face }]);
    expect(await memberRow(api, OPS, ANNA)).toMatchObject({ displayName: "Anna Renamed", avatarUrl: face, color: colourInGlobex });
    expect(colourInGlobex).toBe(colourInNorthwind);
    const { issue: opsDetails } = await api.getIssue(OPS, opsIssue.id);
    expect(opsDetails.assignee).toMatchObject({ displayName: "Anna Renamed", avatarUrl: face });
    expect(opsDetails.reporter).toMatchObject({ id: ANNA, displayName: "Anna Renamed", avatarUrl: face });
    const comments = await api.listComments(OPS, opsIssue.id);
    expect(comments.items.find((item) => item.id === comment.id)?.author).toMatchObject({
      id: ANNA,
      displayName: "Anna Renamed",
      avatarUrl: face,
    });
    expect((await api.listTenantMembers(GX)).items.find((row) => row.userId === ANNA)?.displayName).toBe("Anna Renamed");
    expect(await quotas(api, GX)).toEqual(globexQuotas);

    // A removal made in Globex takes the face off Northwind's board too.
    await api.deleteMyAvatar();
    expect(await memberRow(api, OPS, ANNA)).toMatchObject({ displayName: "Anna Renamed", avatarUrl: null });
    await api.enterCompany(NW);
    for (const card of await annaOnBoard(api, TAS)) expect(card).toEqual({ displayName: "Anna Renamed", avatarUrl: null });
    expect(await quotas(api, NW)).toEqual(northwindQuotas);
  });

  it("keeps memberships and roles as each company seeds them", async () => {
    const api = page();
    await api.signIn({ email: "anna@example.com", password: "x" });
    await api.enterCompany(NW);
    expect((await api.listMembers(TAS)).map((row) => [row.userId, row.role])).toEqual([
      [ANNA, "ADMIN"],
      [TOM, "VIEWER"],
    ]);
    await api.enterCompany(GX);
    expect((await api.listMembers(OPS)).map((row) => [row.userId, row.role])).toEqual([
      [MOCK_ACCOUNT_IDS.priya, "ADMIN"],
      [ANNA, "MEMBER"],
    ]);
    // A project Globex does not keep is not readable there, whoever's profile is shared.
    await expect(api.listMembers(TAS)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
