import { QueryClient, QueryClientProvider, focusManager, onlineManager, useQuery } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskaApi } from "../../api/TaskaApi";
import { UserProfileMenu } from "../../components/UserProfileMenu";
import type { Board, BoardIssue, ProjectMember, ProjectStats, User } from "../../domain/types";
import { PHOTO_MAYBE_SAVED } from "../../hooks/useOwnPhoto";
import { keepSignedAvatarLink, ME_QUERY_KEY } from "../../lib/ownAvatarLink";
import { createQueryClient } from "../../lib/queryClient";
import { SettingsProfileSection } from "./SettingsProfileSection";

const anna: User = {
  id: "3f1f5a2e-0000-4000-8000-000000000001",
  email: "anna@example.com",
  displayName: "Anna Ivanova",
  status: "ACTIVE",
};

/**
 * Settings → My profile (TAS-380). The photo controls moved here from the
 * profile menu, and so did their cases (TAS-220): what is pinned is that the
 * face comes from the profile; that a write rewrites the profile and the
 * member rows already in the cache instead of reading every list again; that
 * a refusal happens *before* any request is spent; that a profile carrying no
 * avatar draws initials — quietly for "none", with one unannounced line for a
 * profile read the gateway could not make (`avatarUnavailable`); and, new with
 * the page, the in-flight recipe and the page's own loading and failure.
 *
 * The fake stands in for the four avatar calls and `getCurrentUser` — plus
 * `listMembers`, which a write must *never* cause to be called, and which is
 * here so that a case can prove it. Hoisted because `vi.mock` is.
 */
const { fakeApi, state, reset, release } = vi.hoisted(() => {
  const state: {
    avatarUrl: string | null;
    /**
     * Backend PR #193's flag on the profile: `true` when the gateway's profile
     * read failed, so `avatarUrl: null` means unknown. A write that succeeds
     * puts it back to `false`, as replacing or removing the row does.
     */
    avatarUnavailable: boolean;
    /** A gateway older than TAS-223: the profile with no avatar fields at all. */
    legacyProfile: boolean;
    /** Profile reads, one `"me"` each. */
    reads: string[];
    deletes: number;
    /** Object keys `createAvatarUploadUrl` minted, in order. */
    minted: string[];
    /** Object keys `confirmAvatarUpload` was sent, in order. */
    confirmed: string[];
    /** Member-list reads: what an avatar write that fanned out would spend. */
    memberReads: number;
    ticketFailure?: Error;
    /** TAS-592: `avatarUpload` on every profile answer; absent — the field is not sent. */
    avatarUpload?: unknown;
    /** Fails the next confirm only, so the retry after it can be watched. */
    confirmFailure?: Error;
    /**
     * TAS-507: the next confirm writes — the new photo, under a new id — and
     * then fails with this, as develop's does when the presign after the
     * write meets a storage error.
     */
    confirmFailureAfterWrite?: Error;
    /** The id `GET /users/me` gives the photo the row holds; a confirm that writes after failing moves it. */
    avatarId: string;
    /** Fails the next profile read only — the re-read after a refused confirm (TAS-507). */
    profileFailureOnce?: Error;
    /**
     * The confirm succeeds and the object is gone right after — storage losing
     * it — so every later profile read is a failed one.
     */
    lostAfterConfirm: boolean;
    deleteFailure?: Error;
    confirmedUrl: string;
    /** `false` answers the confirm without its `downloadUrl`. */
    confirmCarriesLink: boolean;
    /** Holds the delete open so the optimistic frame can actually be observed. */
    holdDelete: boolean;
    /** Holds the confirm open so the in-flight frame of an upload can be observed. */
    holdConfirm: boolean;
    /** What `GET /meta` lists as account statuses (TAS-173); `null` for none. */
    userStatuses: { code: string; name: string }[] | null;
    /** `GET /users/me` itself refused. */
    profileFailure?: Error;
    /** Holds the profile read open, so the page's loading state can be watched. */
    holdProfile: boolean;
    /** The account's name as the server holds it (TAS-425). */
    displayName: string;
    /** Names `updateMyDisplayName` was sent, in order. */
    renames: string[];
    nameFailure?: Error;
    /** The rename lands on the server, and this is thrown in place of its answer: a reply lost on the way back. */
    nameAnswerLost?: Error;
    /** Holds the rename open, so its in-flight frame can be looked at. */
    holdName: boolean;
  } = {
    avatarUrl: null,
    avatarUnavailable: false,
    legacyProfile: false,
    reads: [],
    deletes: 0,
    minted: [],
    confirmed: [],
    memberReads: 0,
    avatarId: "avatar-1",
    confirmedUrl: "https://store.example/new-face.png?sig=2",
    confirmCarriesLink: true,
    lostAfterConfirm: false,
    holdDelete: false,
    holdConfirm: false,
    userStatuses: null,
    holdProfile: false,
    displayName: "Anna Ivanova",
    renames: [],
    holdName: false,
  };

  let releaseHeld: (() => void) | null = null;
  const hold = () => new Promise<void>((resolve) => (releaseHeld = resolve));
  /** Lets a held call finish — and only then does it succeed or fail. */
  const release = () => {
    releaseHeld?.();
    releaseHeld = null;
  };

  /** `GET /users/me` as the server answers it now; the avatar link is signed afresh on every answer. */
  let signature = 0;
  const profile = () => {
    if (state.legacyProfile) return { ...anna, displayName: state.displayName };
    if (state.avatarUnavailable)
      return { ...anna, displayName: state.displayName, avatarUrl: null, avatarId: null, avatarUnavailable: true };
    signature += 1;
    return {
      ...anna,
      displayName: state.displayName,
      avatarUrl: state.avatarUrl ? `${state.avatarUrl}&read=${signature}` : null,
      avatarId: state.avatarUrl ? state.avatarId : null,
      avatarUnavailable: false,
      ...(state.avatarUpload === undefined ? {} : { avatarUpload: state.avatarUpload }),
    };
  };

  const fakeApi = {
    updateMyDisplayName: async (displayName: string) => {
      state.renames.push(displayName);
      if (state.holdName) await hold();
      if (state.nameFailure) throw state.nameFailure;
      state.displayName = displayName;
      if (state.nameAnswerLost) throw state.nameAnswerLost;
      return profile();
    },
    getNotificationPreferences: async () => ({
      emailEnabled: true,
      telegramEnabled: false,
      email: "anna@example.com",
      telegramAvailable: false,
      // No binding with the integration off: what the backend answers.
      telegramStatus: "NOT_CONNECTED",
      telegramUsername: null,
      telegramName: null,
      telegramLinkId: null,
      telegramLinkExpiresAt: null,
      telegramError: null,
    }),
    getMeta: async () => ({
      issueTypes: null,
      priorities: null,
      linkTypes: null,
      notificationTypes: null,
      userStatuses: state.userStatuses,
    }),
    getCurrentUser: async () => {
      state.reads.push("me");
      if (state.holdProfile) await hold();
      if (state.profileFailure) throw state.profileFailure;
      const once = state.profileFailureOnce;
      if (once) {
        state.profileFailureOnce = undefined;
        throw once;
      }
      if (state.legacyProfile) return { ...anna, displayName: state.displayName };
      // The avatar's id stays the same while the picture does, as on the
      // server: only the link is signed afresh on every read. A failed profile
      // read carries no avatar at all, whatever the row holds.
      if (state.avatarUnavailable)
        return { ...anna, displayName: state.displayName, avatarUrl: null, avatarId: null, avatarUnavailable: true };
      return {
        ...anna,
        displayName: state.displayName,
        avatarUrl: state.avatarUrl,
        avatarId: state.avatarUrl ? state.avatarId : null,
        avatarUnavailable: false,
        ...(state.avatarUpload === undefined ? {} : { avatarUpload: state.avatarUpload }),
      };
    },
    createAvatarUploadUrl: async () => {
      if (state.ticketFailure) throw state.ticketFailure;
      const objectKey = `obj-${state.minted.length + 1}`;
      state.minted.push(objectKey);
      return { uploadUrl: `https://store.example/upload/${objectKey}?sig=1`, objectKey, expiresIn: 900 };
    },
    putAvatarBytes: async () => undefined,
    confirmAvatarUpload: async ({ objectKey }: { objectKey: string }) => {
      state.confirmed.push(objectKey);
      if (state.holdConfirm) await hold();
      const failure = state.confirmFailure;
      if (failure) {
        state.confirmFailure = undefined;
        throw failure;
      }
      const afterWrite = state.confirmFailureAfterWrite;
      if (afterWrite) {
        state.confirmFailureAfterWrite = undefined;
        state.avatarUrl = state.confirmedUrl;
        state.avatarId = "avatar-2";
        state.avatarUnavailable = state.lostAfterConfirm;
        throw afterWrite;
      }
      state.avatarUrl = state.confirmedUrl;
      state.avatarUnavailable = state.lostAfterConfirm;
      return {
        id: "avatar-1",
        userId: anna.id,
        objectKey,
        fileName: "face.png",
        contentType: "image/png",
        sizeBytes: 32,
        createdAt: "2026-09-14T11:14:00Z",
        downloadUrl: state.confirmCarriesLink ? state.confirmedUrl : null,
      };
    },
    deleteMyAvatar: async () => {
      state.deletes += 1;
      if (state.holdDelete) await hold();
      if (state.deleteFailure) throw state.deleteFailure;
      state.avatarUrl = null;
      state.avatarUnavailable = false;
    },
    listMembers: async () => {
      state.memberReads += 1;
      return [];
    },
    listNotifications: async () => ({ items: [], pageSize: 20, offset: 0, unreadCount: 0 }),
  } as unknown as TaskaApi;

  const reset = () => {
    state.avatarUrl = null;
    state.avatarUnavailable = false;
    state.avatarUpload = undefined;
    state.legacyProfile = false;
    state.reads = [];
    state.deletes = 0;
    state.minted = [];
    state.confirmed = [];
    state.memberReads = 0;
    state.ticketFailure = undefined;
    state.confirmFailure = undefined;
    state.confirmFailureAfterWrite = undefined;
    state.avatarId = "avatar-1";
    state.profileFailureOnce = undefined;
    state.deleteFailure = undefined;
    state.confirmedUrl = "https://store.example/new-face.png?sig=2";
    state.confirmCarriesLink = true;
    state.lostAfterConfirm = false;
    state.holdDelete = false;
    state.holdConfirm = false;
    state.userStatuses = null;
    state.profileFailure = undefined;
    state.holdProfile = false;
    state.displayName = "Anna Ivanova";
    state.renames = [];
    state.nameFailure = undefined;
    state.nameAnswerLost = undefined;
    state.holdName = false;
    releaseHeld = null;
  };

  return { fakeApi, state, reset, release };
});

vi.mock("../../api/client", () => ({ taskaApi: fakeApi }));

const freshClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** A client with the `["me"]` rule `main.tsx` sets, so the link-keeping is the app's. */
const appClient = () => {
  const client = freshClient();
  client.setQueryDefaults(ME_QUERY_KEY, { structuralSharing: keepSignedAvatarLink });
  return client;
};

/** The menu's trigger fed by the `["me"]` query, as the top bar feeds it: the same face, drawn twice. */
function MenuOnProfile() {
  const me = useQuery({ queryKey: ["me"], queryFn: () => fakeApi.getCurrentUser() });
  return <UserProfileMenu loading={me.isPending} onLogout={() => {}} user={me.data} />;
}

const renderOnProfile = ({ client = appClient(), children }: { client?: QueryClient; children?: ReactNode } = {}) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/settings/profile"]}>
        <MenuOnProfile />
        <SettingsProfileSection />
        {children}
      </MemoryRouter>
    </QueryClientProvider>,
  );

/** Waits for the profile and its controls; answers the menu's trigger, whose circle shows the same face. */
const openOnProfile = async () => {
  const trigger = await screen.findByRole("button", { name: "Open profile for Anna Ivanova" });
  await waitFor(() => expect(trigger).toBeEnabled());
  await screen.findByRole("button", { name: /^(Upload a photo|Replace photo)$/ });
  return trigger;
};

/** The file input the "Upload a photo" button drives. */
const pick = (file: File) => {
  const input = document.querySelector<HTMLInputElement>(".avatar-input");
  if (!input) throw new Error("no avatar input on the page");
  fireEvent.change(input, { target: { files: [file] } });
};

const imageFile = (name = "face.png", bytes = 32, type = "image/png") =>
  new File([new Uint8Array(bytes)], name, { type });

/**
 * One macrotask, inside `act`. A refetch that an invalidation starts is queued
 * behind the write that caused it, so "nothing was read again" is only worth
 * asserting once the queue behind that write has actually run.
 */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

const REQUEST_ID = "7f0e6d5c-1b2a-4c3d-9e8f-0a1b2c3d4e5f";

/** The static-resource 404 a gateway without these routes answers with — how the four avatar routes answered here before they deployed on 2026-09-14. */
const undeployed = (path: string) =>
  Object.assign(new Error(`No static resource api/v1/users/${path} for request '…'.`), {
    code: "NOT_FOUND",
    status: 404,
  });

/**
 * The caches that draw member faces, as their screens hold them: the members
 * dialog's `["members", projectId]` is the list itself; the project cards'
 * `["project-stats"]` holds a five-person preview under every project's entry
 * (TAS-202); and the board's `["board", projectId]` holds the assignee the
 * server joined into each card — named, or, when its profile read failed, not.
 */
const PROJECT = "project-tas";
const OTHER_PROJECT = "project-web";
const TOM_FACE = "https://store.example/tom.png?sig=1";

const memberRows = (annaFace: string | null): ProjectMember[] => [
  {
    userId: anna.id,
    role: "ADMIN",
    user: { displayName: anna.displayName, email: anna.email, avatarUrl: annaFace },
  },
  {
    userId: "user-tom",
    role: "MEMBER",
    user: { displayName: "Tom Berg", email: "tom@example.com", avatarUrl: TOM_FACE },
  },
];

const statsOf = (annaFace: string | null): ProjectStats[] => [
  { projectId: PROJECT, issueCount: 9, memberCount: 2, members: memberRows(annaFace) },
  // A project the reader is not previewed on: nothing in it is theirs to rewrite.
  { projectId: OTHER_PROJECT, issueCount: 2, memberCount: 1, members: memberRows(annaFace).slice(1) },
];

const boardCard = (id: string, assignee: BoardIssue["assignee"]): BoardIssue => ({
  id,
  issueKey: id.toUpperCase(),
  summary: id,
  issueType: "TASK",
  priority: "MEDIUM",
  statusKey: "TODO",
  description: null,
  createdAt: "2026-09-01T09:00:00Z",
  updatedAt: "2026-09-01T09:00:00Z",
  version: 1,
  assignee,
  labels: [],
});

const boardOf = (annaFace: string | null): Board => ({
  projectId: PROJECT,
  columns: [
    {
      statusKey: "TODO",
      name: "To Do",
      category: "TODO",
      sortOrder: 10,
      issues: [
        boardCard("tas-1", { id: anna.id, displayName: anna.displayName, avatarUrl: annaFace, deleted: false }),
        boardCard("tas-2", { id: "user-tom", displayName: "Tom Berg", avatarUrl: TOM_FACE, deleted: false }),
      ],
      totalCount: 2,
      hasMore: false,
    },
  ],
  // The server could not name the assignee here: no face is drawn, and none is written.
  unplacedIssues: [boardCard("tas-3", { id: anna.id, displayName: null, avatarUrl: null, deleted: false })],
  unplacedTotalCount: 1,
  unplacedHasMore: false,
});

const seededClient = (annaFace: string | null) => {
  const client = appClient();
  client.setQueryData(["members", PROJECT], memberRows(annaFace));
  client.setQueryData(["project-stats"], statsOf(annaFace));
  client.setQueryData(["board", PROJECT], boardOf(annaFace));
  return client;
};

/** One person's face as each holder currently draws it. */
const faceIn = (client: QueryClient, userId: string) => ({
  members: client.getQueryData<ProjectMember[]>(["members", PROJECT])?.find((row) => row.userId === userId)?.user
    ?.avatarUrl,
  summary: client
    .getQueryData<ProjectStats[]>(["project-stats"])
    ?.find((entry) => entry.projectId === PROJECT)
    ?.members.find((row) => row.userId === userId)?.user?.avatarUrl,
  board: client
    .getQueryData<Board>(["board", PROJECT])
    ?.columns.flatMap((column) => column.issues)
    .find((card) => card.assignee?.id === userId)?.assignee?.avatarUrl,
});

/**
 * Both holders, mounted the way their screens mount them, and never stale — so
 * the only thing that can make either read again is an invalidation, which is
 * exactly what an avatar write must not cause. A query with no observer is
 * never refetched by one, so without this a "no refetch" assertion would pass
 * against code that invalidated everything.
 */
function MemberFaceHolders() {
  useQuery({ queryKey: ["members", PROJECT], queryFn: () => fakeApi.listMembers(PROJECT), staleTime: Infinity });
  useQuery({
    queryKey: ["project-stats"],
    queryFn: async () => [{ projectId: PROJECT, issueCount: 9, memberCount: 2, members: await fakeApi.listMembers(PROJECT) }],
    staleTime: Infinity,
  });
  useQuery({
    queryKey: ["board", PROJECT],
    // Counted as a member read if it ever ran, so a re-read of the board shows
    // up where every other re-read does.
    queryFn: async () => {
      await fakeApi.listMembers(PROJECT);
      return boardOf(null);
    },
    staleTime: Infinity,
  });
  return null;
}

beforeEach(() => {
  reset();
});

afterEach(() => {
  vi.restoreAllMocks();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
});

describe("Settings → My profile", () => {
  describe("the profile photo", () => {
    const FACE = "https://store.example/face.png?sig=1";

    it("offers an upload and no removal when the profile says there is no avatar", async () => {
      renderOnProfile();
      await openOnProfile();

      expect(screen.getByRole("button", { name: "Upload a photo" })).toBeVisible();
      // Only a link may say there is a photo to remove (§5.6).
      expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
      // The initials are what the circle draws instead.
      expect(screen.getAllByLabelText("Anna Ivanova")[0].textContent).toBe("AI");
    });

    it("draws initials and no note when the profile says there is no photo", async () => {
      // `avatar: null, avatarUnavailable: false`: the profile was read and the
      // answer is "none" (backend PR #193). Nothing to explain.
      renderOnProfile();
      await openOnProfile();

      expect(screen.getAllByLabelText("Anna Ivanova")[0].textContent).toBe("AI");
      expect(document.querySelector(".settings-photo .admin-write-failure")).toBeNull();
      expect(screen.queryByText(/could not be loaded/)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Upload a photo" })).toBeEnabled();
    });

    it("says the photo could not be loaded when the server reports a failed profile read, and offers only an upload", async () => {
      // `avatar: null, avatarUnavailable: true`: the gateway's profile read
      // failed, so the null is "unknown", not "none". One quiet line, which
      // describes the menu as it opened rather than answering an action — so
      // not a live region — with no request id (a 200, whose id is only in a
      // header the client reads on failures alone), no
      // retry, and no "Remove photo": the server has not said there is a photo.
      state.avatarUnavailable = true;
      renderOnProfile();
      await openOnProfile();

      const note = await screen.findByText("Your photo could not be loaded.");
      expect(note).toBeVisible();
      expect(note).toHaveClass("settings-photo-unavailable");
      expect(note).not.toHaveClass("admin-write-failure");
      expect(note.closest("[aria-live]")).toBeNull();
      expect(note.closest('[role="status"], [role="alert"]')).toBeNull();
      expect(document.querySelector(".settings-photo .admin-write-failure")).toBeNull();
      expect(document.querySelector(".settings-photo-detail")).toBeNull();
      expect(screen.queryByRole("button", { name: /Copy request id/ })).not.toBeInTheDocument();
      // The live region is still there, mounted and empty, for a write's answer
      // — in its own box, which carries none of the note's classes while it is
      // empty, so the stylesheet can take it out of the band's flow.
      const live = document.querySelector(".settings-photo-sentence");
      expect(live).toHaveTextContent("");
      expect(live).toHaveAttribute("aria-live", "polite");
      expect(live?.parentElement).toHaveClass("settings-photo-live");
      expect(live?.parentElement).not.toHaveClass("admin-write-failure");

      expect(screen.getAllByLabelText("Anna Ivanova")[0].textContent).toBe("AI");
      expect(screen.getByRole("button", { name: "Upload a photo" })).toBeEnabled();
      expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /retry|try again/i })).not.toBeInTheDocument();
      // The flag rode on the one profile read; nothing reads again to check it.
      await settle();
      expect(state.reads).toEqual(["me"]);
    });

    it("draws no note for a gateway that predates the flag", async () => {
      // No `avatar` and no `avatarUnavailable` at all: the server said nothing
      // about a photo, so this menu says nothing either.
      state.legacyProfile = true;
      renderOnProfile();
      await openOnProfile();

      expect(screen.getByRole("button", { name: "Upload a photo" })).toBeEnabled();
      expect(screen.queryByText(/could not be loaded/)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
    });

    it("does not write a flag the gateway never sent, on an upload or on a removal", async () => {
      // A profile from a gateway older than backend PR #193 carries no
      // `avatarUnavailable` at all, and absent is not coerced (TaskaApi): the
      // writes clear a flag that is there, and leave a missing one missing.
      state.legacyProfile = true;
      const client = appClient();
      renderOnProfile({ client });
      const trigger = await openOnProfile();
      expect(client.getQueryData<User>(["me"])).not.toHaveProperty("avatarUnavailable");

      pick(imageFile());

      await waitFor(() => expect(trigger.querySelector("img")).toHaveAttribute("src", state.confirmedUrl));
      expect(client.getQueryData<User>(["me"])).toMatchObject({ avatarUrl: state.confirmedUrl, avatarId: "avatar-1" });
      expect(client.getQueryData<User>(["me"])).not.toHaveProperty("avatarUnavailable");

      await waitFor(() => expect(screen.getByRole("button", { name: "Remove photo" })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));

      await waitFor(() => expect(state.deletes).toBe(1));
      await waitFor(() => expect(screen.getByRole("button", { name: "Upload a photo" })).toBeEnabled());
      expect(client.getQueryData<User>(["me"])).toMatchObject({ avatarUrl: null, avatarId: null });
      expect(client.getQueryData<User>(["me"])).not.toHaveProperty("avatarUnavailable");
      // Neither write read the profile again to find out.
      await settle();
      expect(state.reads).toEqual(["me"]);
    });

    it("lets the note yield to a write's answer", async () => {
      // Two boxes about the photo, one stale and one fresh, would be two
      // answers to one question; the newer one wins (§4.16).
      state.avatarUnavailable = true;
      state.ticketFailure = Object.assign(new Error("Storage service unavailable"), {
        code: "UNAVAILABLE",
        status: 503,
      });
      renderOnProfile();
      await openOnProfile();
      expect(await screen.findByText("Your photo could not be loaded.")).toBeVisible();

      pick(imageFile());

      await waitFor(() => expect(screen.getByText("Your photo was not saved. Storage service unavailable")).toBeVisible());
      expect(screen.queryByText("Your photo could not be loaded.")).not.toBeInTheDocument();
      // The refusal fills the same mounted region, whose box now carries the
      // note's classes and so is laid out in flow.
      const sentence = screen.getByText("Your photo was not saved. Storage service unavailable");
      expect(sentence).toHaveAttribute("aria-live", "polite");
      expect(sentence.parentElement).toHaveClass("settings-photo-live", "admin-write-failure");
    });

    it("hides the note while an upload is in flight, and an upload that lands clears it", async () => {
      state.avatarUnavailable = true;
      state.holdConfirm = true;
      const client = appClient();
      renderOnProfile({ client });
      const trigger = await openOnProfile();
      expect(await screen.findByText("Your photo could not be loaded.")).toBeVisible();

      pick(imageFile());

      await waitFor(() => expect(screen.getByText("Uploading…")).toBeVisible());
      expect(screen.queryByText("Your photo could not be loaded.")).not.toBeInTheDocument();

      release();

      // The upload replaced the row, so the read that was failing is over: the
      // picture is drawn, "Remove photo" is offered, and the note stays gone.
      await waitFor(() => expect(trigger.querySelector("img")).toHaveAttribute("src", state.confirmedUrl));
      expect(client.getQueryData<User>(["me"])).toMatchObject({ avatarUrl: state.confirmedUrl, avatarUnavailable: false });
      await waitFor(() => expect(screen.getByRole("button", { name: "Remove photo" })).toBeEnabled());
      expect(screen.queryByText("Your photo could not be loaded.")).not.toBeInTheDocument();
      await settle();
      expect(state.reads).toEqual(["me"]);
    });

    it("does not write an unknown face onto the member rows when the re-read reports a failed profile read", async () => {
      // The confirm answered without a link, so the profile is read again — and
      // that read failed (`avatarUnavailable: true`). Its `null` is "unknown":
      // writing it onto the member rows would state "no photo" there.
      state.avatarUrl = FACE;
      state.confirmCarriesLink = false;
      state.lostAfterConfirm = true;
      const client = seededClient(FACE);
      renderOnProfile({ client, children: <MemberFaceHolders /> });
      await openOnProfile();

      pick(imageFile());

      await waitFor(() => expect(state.reads).toEqual(["me", "me"]));
      expect(await screen.findByText("Your photo could not be loaded.")).toBeVisible();
      await settle();
      expect(faceIn(client, anna.id)).toEqual({ members: FACE, summary: FACE, board: FACE });
      expect(state.memberReads).toBe(0);
    });

    it("states the enforced ceiling and the accepted types before a file is chosen", async () => {
      renderOnProfile();
      await openOnProfile();

      // 2000000 bytes — the fallback when /users/me states no `avatarUpload`
      // (TAS-592, develop `38459ba2`), in the product's binary units: 1.9 MB.
      expect(screen.getByText("Up to 1.9 MB. JPEG, PNG or WebP.")).toBeVisible();
      expect(document.querySelector(".avatar-input")).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
    });

    it("runs the three legs and replaces the initials with what came back, without reading the profile again", async () => {
      const client = appClient();
      renderOnProfile({ client });
      const trigger = await openOnProfile();

      pick(imageFile());

      await waitFor(() => expect(trigger.querySelector("img")).not.toBeNull());
      expect(trigger.querySelector("img")).toHaveAttribute("src", state.confirmedUrl);
      // Written onto the profile, with the id that tells a re-signed link from
      // a new picture, and the flag a read of the replaced row would carry.
      expect(client.getQueryData<User>(["me"])).toMatchObject({
        avatarUrl: state.confirmedUrl,
        avatarId: "avatar-1",
        avatarUnavailable: false,
      });
      await waitFor(() => expect(screen.getByRole("button", { name: "Replace photo" })).toBeEnabled());
      // The confirm answered with the link, so nothing re-reads to find it.
      await settle();
      expect(state.reads).toEqual(["me"]);
    });

    it("keeps the button's own label while an upload is in flight, and says so on the hint line", async () => {
      state.holdConfirm = true;
      renderOnProfile();
      await openOnProfile();
      const button = screen.getByRole("button", { name: "Upload a photo" });

      pick(imageFile());

      // One word for all three legs, on the line under the controls. The label
      // the reader pressed stays as it was, so neither button changes width and
      // "Remove photo" beside it never moves.
      await waitFor(() => expect(screen.getByText("Uploading…")).toBeVisible());
      expect(screen.getByText("Uploading…")).toHaveClass("settings-photo-hint");
      expect(button).toHaveTextContent("Upload a photo");
      // §4.1's in-flight recipe (ruling 4): `aria-disabled`, not `disabled`,
      // so the button keeps focus and a second press is refused by the handler.
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).toBeEnabled();
      expect(screen.queryByText("Up to 1.9 MB. JPEG, PNG or WebP.")).not.toBeInTheDocument();

      release();

      await waitFor(() => expect(screen.getByRole("button", { name: "Replace photo" })).toBeEnabled());
      expect(screen.getByText("Up to 1.9 MB. JPEG, PNG or WebP.")).toBeVisible();
      expect(screen.queryByText("Uploading…")).not.toBeInTheDocument();
    });

    it("writes the new face into every cached member row, without reading a member list again", async () => {
      const client = seededClient(null);
      const otherEntry = client.getQueryData<ProjectStats[]>(["project-stats"])?.[1];
      renderOnProfile({ client, children: <MemberFaceHolders /> });
      const trigger = await openOnProfile();

      pick(imageFile());

      await waitFor(() => expect(trigger.querySelector("img")).not.toBeNull());
      await waitFor(() => expect(faceIn(client, anna.id)).toEqual({ members: state.confirmedUrl, summary: state.confirmedUrl, board: state.confirmedUrl }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Replace photo" })).toBeEnabled());
      await settle();

      // The link the confirm answered with, written where the board and the
      // project card read faces from — and not one member list read to get it.
      // Invalidating the summaries instead re-runs `listIssues` and `listMembers`
      // for every card on `/projects`, to change one face.
      expect(state.memberReads).toBe(0);
      expect(state.reads).toEqual(["me"]);
      // Only the reader's rows moved: a neighbour keeps their face, an entry
      // keeps its counts, an entry the reader is not in is left exactly as it
      // was, and a card whose assignee the server did not name gets no face.
      expect(faceIn(client, "user-tom")).toEqual({ members: TOM_FACE, summary: TOM_FACE, board: TOM_FACE });
      expect(client.getQueryData<ProjectStats[]>(["project-stats"])?.[0]).toMatchObject({ issueCount: 9, memberCount: 2 });
      expect(client.getQueryData<ProjectStats[]>(["project-stats"])?.[1]).toBe(otherEntry);
      expect(client.getQueryData<Board>(["board", PROJECT])?.unplacedIssues[0].assignee?.avatarUrl).toBeNull();
    });

    it("re-reads the profile only when the confirm answered without a link", async () => {
      state.confirmCarriesLink = false;
      const client = seededClient(null);
      renderOnProfile({ client, children: <MemberFaceHolders /> });
      const trigger = await openOnProfile();

      pick(imageFile());

      // The one case that costs a read, and it is the profile again, which
      // states the avatar: the answer did not say where the picture is.
      await waitFor(() => expect(state.reads).toEqual(["me", "me"]));
      await waitFor(() => expect(trigger.querySelector("img")).toHaveAttribute("src", state.confirmedUrl));
      await waitFor(() => expect(faceIn(client, anna.id)).toEqual({ members: state.confirmedUrl, summary: state.confirmedUrl, board: state.confirmedUrl }));
      await settle();
      expect(state.memberReads).toBe(0);
    });

    it("takes the face off the profile and every cached member row at once on Remove, without reading anything again", async () => {
      state.avatarUrl = FACE;
      const client = seededClient(FACE);
      renderOnProfile({ client, children: <MemberFaceHolders /> });
      const trigger = await openOnProfile();
      await waitFor(() => expect(screen.getByRole("button", { name: "Remove photo" })).toBeVisible());

      // Held open, because the frame being asserted is the one *between* the
      // press and the answer: without this the answer lands in the same batch
      // as the optimistic patch and a passing test would prove nothing.
      state.holdDelete = true;
      fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));

      await waitFor(() => expect(faceIn(client, anna.id)).toEqual({ members: null, summary: null, board: null }));
      expect(trigger.querySelector("img")).toBeNull();
      expect(client.getQueryData<User>(["me"])).toMatchObject({ avatarUrl: null, avatarId: null, avatarUnavailable: false });

      release();

      await waitFor(() => expect(state.deletes).toBe(1));
      await waitFor(() => expect(screen.getByRole("button", { name: "Upload a photo" })).toBeEnabled());
      await settle();
      expect(faceIn(client, anna.id)).toEqual({ members: null, summary: null, board: null });
      expect(faceIn(client, "user-tom")).toEqual({ members: TOM_FACE, summary: TOM_FACE, board: TOM_FACE });
      expect(state.memberReads).toBe(0);
      expect(state.reads).toEqual(["me"]);
    });

    it("puts the face back on the menu and on every cached member row when the server refuses the removal", async () => {
      state.avatarUrl = FACE;
      const client = seededClient(FACE);
      renderOnProfile({ client, children: <MemberFaceHolders /> });
      const trigger = await openOnProfile();
      await waitFor(() => expect(screen.getByRole("button", { name: "Remove photo" })).toBeVisible());

      state.holdDelete = true;
      state.deleteFailure = Object.assign(new Error("Something went wrong"), {
        code: "INTERNAL_SERVER_ERROR",
        status: 500,
      });
      fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));

      // Optimistic: the picture goes, here and on the member rows, before the
      // answer does.
      await waitFor(() => expect(trigger.querySelector("img")).toBeNull());
      await waitFor(() => expect(faceIn(client, anna.id)).toEqual({ members: null, summary: null, board: null }));

      release();

      // And comes back everywhere it went, with the reason — a rollback nobody is
      // told about is what §5.6 calls out.
      await waitFor(() => expect(trigger.querySelector("img")).toHaveAttribute("src", FACE));
      await waitFor(() => expect(faceIn(client, anna.id)).toEqual({ members: FACE, summary: FACE, board: FACE }));
      expect(screen.getByText(/Your photo was not removed\. Something went wrong/)).toBeVisible();
      await settle();
      expect(state.deletes).toBe(1);
      expect(state.memberReads).toBe(0);
      expect(state.reads).toEqual(["me"]);
    });

    it("never confirms one object key twice: choosing the photo again after a failed confirm starts a new ticket", async () => {
      // A repeat is harmless on the server since backend PR #198, and still not
      // this menu's to send: the retry is the person choosing the file again,
      // which mints a new key — there is no retry-confirm control.
      state.confirmFailure = Object.assign(new Error("The avatar could not be recorded. Please try again."), {
        code: "UNAVAILABLE",
        status: 503,
      });
      renderOnProfile();
      const trigger = await openOnProfile();

      pick(imageFile());
      await waitFor(() =>
        expect(screen.getByText("Your photo was not saved. The avatar could not be recorded. Please try again.")).toBeVisible(),
      );

      pick(imageFile());
      await waitFor(() => expect(trigger.querySelector("img")).not.toBeNull());

      expect(state.minted).toEqual(["obj-1", "obj-2"]);
      expect(state.confirmed).toEqual(["obj-1", "obj-2"]);
    });

    /**
     * TAS-507, DESIGN.md §5.9 «Confirm отказал»: develop's confirm writes the
     * row and deletes the old object before it presigns, so a refusal is read
     * against the profile — once, never retried — and said as what the server
     * holds now. Decided by the avatar's id, never its link.
     */
    describe("after a refused confirm", () => {
      const OTHER_REQUEST_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
      const MAYBE = "Your photo may or may not have been saved. Choose the photo again to make sure.";
      const MAYBE_UNSHOWN =
        "Your photo may or may not have been saved, and it cannot be shown right now. Choose the photo again to make sure.";
      const storageFailure = () =>
        Object.assign(new Error("Storage service unavailable"), { code: "UNAVAILABLE", status: 503, requestId: REQUEST_ID });
      const sentence = () => document.querySelector(".settings-photo-sentence");
      const detail = () => document.querySelector(".settings-photo-detail");

      it("says nothing when the photo was saved after all, and draws it everywhere a confirm would have", async () => {
        state.confirmFailureAfterWrite = storageFailure();
        const client = seededClient(null);
        renderOnProfile({ client, children: <MemberFaceHolders /> });
        const trigger = await openOnProfile();

        pick(imageFile());

        await waitFor(() => expect(trigger.querySelector("img")).toHaveAttribute("src", state.confirmedUrl));
        await waitFor(() => expect(screen.getByRole("button", { name: "Replace photo" })).toBeEnabled());
        expect(screen.getByRole("button", { name: "Remove photo" })).toBeVisible();
        expect(client.getQueryData<User>(["me"])).toMatchObject({ avatarUrl: state.confirmedUrl, avatarId: "avatar-2" });
        expect(faceIn(client, anna.id)).toEqual({ members: state.confirmedUrl, summary: state.confirmedUrl, board: state.confirmedUrl });
        // Silent, like any upload that lands: no sentence, no id, the hint back.
        expect(sentence()).toHaveTextContent("");
        expect(sentence()?.parentElement).not.toHaveClass("admin-write-failure");
        expect(detail()).toBeNull();
        expect(screen.getByText("Up to 1.9 MB. JPEG, PNG or WebP.")).toBeVisible();
        await settle();
        expect(state.reads).toEqual(["me", "me"]);
        expect(state.memberReads).toBe(0);
      });

      it("takes another id for a saved photo when there was one before, never a re-signed link", async () => {
        state.avatarUrl = FACE;
        state.confirmFailureAfterWrite = storageFailure();
        const client = seededClient(FACE);
        renderOnProfile({ client, children: <MemberFaceHolders /> });
        const trigger = await openOnProfile();
        await waitFor(() => expect(trigger.querySelector("img")).toHaveAttribute("src", FACE));

        pick(imageFile());

        await waitFor(() => expect(trigger.querySelector("img")).toHaveAttribute("src", state.confirmedUrl));
        await waitFor(() => expect(faceIn(client, anna.id)).toEqual({ members: state.confirmedUrl, summary: state.confirmedUrl, board: state.confirmedUrl }));
        expect(sentence()).toHaveTextContent("");
        expect(detail()).toBeNull();
      });

      it("says the photo was not saved, with the server's words and the confirm's id, when the answer holds the same photo", async () => {
        state.avatarUrl = FACE;
        state.confirmFailure = storageFailure();
        const client = seededClient(FACE);
        renderOnProfile({ client, children: <MemberFaceHolders /> });
        const trigger = await openOnProfile();

        pick(imageFile());

        const said = await screen.findByText("Your photo was not saved. Storage service unavailable");
        expect(said).toHaveAttribute("aria-live", "polite");
        expect(said.parentElement).toHaveClass("settings-photo-live", "admin-write-failure");
        expect(within(detail() as HTMLElement).getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
        expect(detail()!.closest("[aria-live]")).toBeNull();
        // The face and the controls are the answer's — the photo that was there.
        expect(trigger.querySelector("img")).toHaveAttribute("src", FACE);
        expect(screen.getByRole("button", { name: "Replace photo" })).toBeEnabled();
        expect(screen.getByRole("button", { name: "Remove photo" })).toBeVisible();
        expect(faceIn(client, anna.id)).toEqual({ members: FACE, summary: FACE, board: FACE });
        await settle();
        expect(state.reads).toEqual(["me", "me"]);
        expect(state.memberReads).toBe(0);
      });

      it("says photo uploads are off on 403 CAPABILITY_DISABLED, keeps the photo, and reads nothing again (§4.54, TAS-556)", async () => {
        state.avatarUrl = FACE;
        state.confirmFailure = Object.assign(new Error("Avatar uploads are disabled"), {
          code: "CAPABILITY_DISABLED",
          status: 403,
          requestId: REQUEST_ID,
          details: null,
          reasons: [],
        });
        const client = seededClient(FACE);
        renderOnProfile({ client });
        const trigger = await openOnProfile();

        pick(imageFile());

        expect(await screen.findByText("Photo uploads are turned off for now, so your photo was not changed.")).toBeVisible();
        expect(screen.queryByText(/Avatar uploads are disabled/)).toBeNull();
        expect(trigger.querySelector("img")).toHaveAttribute("src", FACE);
        await settle();
        // A definite refusal: the profile is not read again to find out.
        expect(state.reads).toEqual(["me"]);
      });

      it("keeps «Uploading…» and both buttons in flight through the re-read, with no interim «not saved»", async () => {
        state.avatarUrl = FACE;
        state.confirmFailure = storageFailure();
        renderOnProfile();
        await openOnProfile();
        const replace = screen.getByRole("button", { name: "Replace photo" });
        const remove = screen.getByRole("button", { name: "Remove photo" });
        replace.focus();
        state.holdProfile = true;

        pick(imageFile());

        await waitFor(() => expect(state.reads).toEqual(["me", "me"]));
        // The confirm has answered and the re-read is out: still the upload.
        expect(screen.getByText("Uploading…")).toBeVisible();
        expect(replace).toHaveAttribute("aria-disabled", "true");
        expect(remove).toHaveAttribute("aria-disabled", "true");
        expect(replace).toHaveTextContent("Replace photo");
        expect(sentence()).toHaveTextContent("");
        expect(detail()).toBeNull();
        expect(replace).toHaveFocus();

        release();

        // The hint and the sentence change together.
        await screen.findByText("Your photo was not saved. Storage service unavailable");
        expect(screen.queryByText("Uploading…")).not.toBeInTheDocument();
        expect(replace).not.toHaveAttribute("aria-disabled");
        expect(replace).toHaveFocus();
      });

      it("says it may or may not have been saved and cannot be shown, with no server words, when the answer cannot read the photo", async () => {
        state.avatarUrl = FACE;
        state.confirmFailureAfterWrite = storageFailure();
        state.lostAfterConfirm = true;
        const client = seededClient(FACE);
        renderOnProfile({ client, children: <MemberFaceHolders /> });
        const trigger = await openOnProfile();

        pick(imageFile());

        const said = await screen.findByText(MAYBE_UNSHOWN);
        expect(said).toHaveAttribute("aria-live", "polite");
        expect(said.parentElement).toHaveClass("admin-write-failure");
        expect(screen.queryByText(/Storage service unavailable/)).not.toBeInTheDocument();
        expect(within(detail() as HTMLElement).getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
        expect(detail()!.closest("[aria-live]")).toBeNull();
        // Initials and only Upload, and the quiet line gives way to the sentence.
        expect(trigger.querySelector("img")).toBeNull();
        expect(screen.getByRole("button", { name: "Upload a photo" })).toBeEnabled();
        expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
        expect(screen.queryByText("Your photo could not be loaded.")).not.toBeInTheDocument();
        // The people rows keep what they had: only a saved photo rewrites them.
        expect(faceIn(client, anna.id)).toEqual({ members: FACE, summary: FACE, board: FACE });

        // A later read of the profile does not restate or clear the sentence.
        await act(() => client.invalidateQueries({ queryKey: ["me"] }));
        await waitFor(() => expect(state.reads).toEqual(["me", "me", "me"]));
        expect(screen.getByText(MAYBE_UNSHOWN)).toBeVisible();
        expect(screen.queryByText("Your photo could not be loaded.")).not.toBeInTheDocument();
      });

      it("draws initials and only Upload for an answer that carries the flag without the avatar field, as for any that cannot read the photo", async () => {
        state.avatarUrl = FACE;
        state.confirmFailureAfterWrite = storageFailure();
        const client = appClient();
        renderOnProfile({ client });
        const trigger = await openOnProfile();
        await waitFor(() => expect(trigger.querySelector("img")).toHaveAttribute("src", FACE));
        vi.spyOn(fakeApi, "getCurrentUser").mockResolvedValueOnce({ ...anna, avatarUnavailable: true });

        pick(imageFile());

        await screen.findByText(MAYBE_UNSHOWN);
        expect(trigger.querySelector("img")).toBeNull();
        expect(screen.getByRole("button", { name: "Upload a photo" })).toBeEnabled();
        expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
        expect(client.getQueryData<User>(["me"])?.avatarUnavailable).toBe(true);
      });

      it("says it may or may not have been saved when the re-read fails, keeps the cached face and the profile, and does not retry", async () => {
        state.avatarUrl = FACE;
        state.confirmFailureAfterWrite = storageFailure();
        // The app's own client, whose default retries a failed read once.
        const client = createQueryClient();
        renderOnProfile({ client });
        const trigger = await openOnProfile();
        await waitFor(() => expect(trigger.querySelector("img")).toHaveAttribute("src", FACE));
        state.profileFailureOnce = Object.assign(new Error("io exception"), {
          code: "UNAVAILABLE",
          status: 503,
          requestId: OTHER_REQUEST_ID,
        });

        pick(imageFile());

        const said = await screen.findByText(MAYBE);
        expect(said.parentElement).toHaveClass("admin-write-failure");
        // The confirm's id — not the failed read's — and no words of either.
        expect(within(detail() as HTMLElement).getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
        expect(screen.queryByRole("button", { name: `Copy request id ${OTHER_REQUEST_ID}` })).not.toBeInTheDocument();
        expect(screen.queryByText(/io exception|Storage service unavailable/)).not.toBeInTheDocument();
        // What the cache held: the last photo the server confirmed, and the page itself.
        expect(trigger.querySelector("img")).toHaveAttribute("src", FACE);
        expect(screen.getByRole("button", { name: "Remove photo" })).toBeVisible();
        expect(screen.queryByText("Your profile could not be loaded.")).not.toBeInTheDocument();
        expect(document.querySelector(".is-skeleton")).toBeNull();
        expect(client.getQueryState(["me"])?.status).toBe("success");
        // One read, never two: past the client's retry delay nothing has asked again.
        await act(() => new Promise<void>((resolve) => setTimeout(resolve, 1_200)));
        expect(state.reads).toEqual(["me", "me"]);
      });

      it("keeps the cached face when the answer carries no avatar field", async () => {
        state.avatarUrl = FACE;
        state.confirmFailureAfterWrite = storageFailure();
        const client = appClient();
        renderOnProfile({ client });
        const trigger = await openOnProfile();
        await waitFor(() => expect(trigger.querySelector("img")).toHaveAttribute("src", FACE));
        // From now on the gateway answers without `avatar` and the flag.
        state.legacyProfile = true;

        pick(imageFile());

        await screen.findByText(MAYBE);
        expect(trigger.querySelector("img")).toHaveAttribute("src", FACE);
        expect(client.getQueryData<User>(["me"])).toMatchObject({ avatarUrl: FACE, avatarId: "avatar-1" });
      });

      it("draws the answer's photo and still says it may or may not have been saved, when the photo did not read before the file was chosen", async () => {
        // The snapshot has nothing to compare with, so the sentence cannot say
        // more than "may or may not" — but the answer reads, and its face is
        // what lets the reader see whether it is the photo they chose.
        state.avatarUnavailable = true;
        state.confirmFailureAfterWrite = storageFailure();
        const client = seededClient(null);
        renderOnProfile({ client, children: <MemberFaceHolders /> });
        const trigger = await openOnProfile();
        expect(await screen.findByText("Your photo could not be loaded.")).toBeVisible();
        expect(document.querySelector(".settings-profile-head img")).toBeNull();

        pick(imageFile());

        await waitFor(() => expect(sentence()?.textContent).toBe(PHOTO_MAYBE_SAVED));
        expect(sentence()).toHaveAttribute("aria-live", "polite");
        expect(sentence()?.parentElement).toHaveClass("admin-write-failure");
        // The confirm's id, outside the announcement, and no server words.
        expect(within(detail() as HTMLElement).getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
        expect(detail()!.closest("[aria-live]")).toBeNull();
        expect(screen.queryByText(/Storage service unavailable/)).not.toBeInTheDocument();
        // The answer's face, in the header and on the menu, and both buttons.
        expect(document.querySelector(".settings-profile-head img")).toHaveAttribute("src", state.confirmedUrl);
        expect(trigger.querySelector("img")).toHaveAttribute("src", state.confirmedUrl);
        expect(screen.getByRole("button", { name: "Replace photo" })).toBeEnabled();
        expect(screen.getByRole("button", { name: "Remove photo" })).toBeVisible();
        expect(screen.queryByText("Your photo could not be loaded.")).not.toBeInTheDocument();
        expect(client.getQueryData<User>(["me"])).toMatchObject({
          avatarUrl: state.confirmedUrl,
          avatarId: "avatar-2",
          avatarUnavailable: false,
        });
        // The people rows keep what they had: only a saved photo rewrites them.
        expect(faceIn(client, anna.id)).toEqual({ members: null, summary: null, board: null });
        await settle();
        expect(state.reads).toEqual(["me", "me"]);
        expect(state.memberReads).toBe(0);
      });

      it("keeps a rename that landed while the re-read was out, and takes only the photo from the re-read", async () => {
        state.avatarUrl = FACE;
        state.confirmFailureAfterWrite = storageFailure();
        const client = appClient();
        renderOnProfile({ client });
        const trigger = await openOnProfile();
        await waitFor(() => expect(trigger.querySelector("img")).toHaveAttribute("src", FACE));
        // The re-read leaves before the rename commits, so it answers with the
        // profile as it stood then — the photo the confirm wrote, the name from
        // before — and lands after the rename's own answer.
        let land = () => {};
        vi.spyOn(fakeApi, "getCurrentUser").mockImplementationOnce(async () => {
          state.reads.push("me");
          const answer: User = { ...anna, avatarUrl: state.confirmedUrl, avatarId: state.avatarId, avatarUnavailable: false };
          await new Promise<void>((resolve) => (land = resolve));
          return answer;
        });

        pick(imageFile());
        await waitFor(() => expect(state.reads).toEqual(["me", "me"]));

        fireEvent.click(screen.getByRole("button", { name: "Edit name" }));
        const field = await screen.findByLabelText("Name");
        fireEvent.change(field, { target: { value: "Anna Smith" } });
        fireEvent.keyDown(field, { key: "Enter" });
        await waitFor(() => expect(client.getQueryData<User>(["me"])?.displayName).toBe("Anna Smith"));
        expect(screen.getByText("Uploading…")).toBeVisible();

        act(() => land());

        await waitFor(() => expect(screen.queryByText("Uploading…")).not.toBeInTheDocument());
        expect(document.querySelector(".settings-profile-name")).toHaveTextContent("Anna Smith");
        const menu = screen.getByRole("button", { name: "Open profile for Anna Smith" });
        expect(client.getQueryData<User>(["me"])).toMatchObject({ displayName: "Anna Smith", avatarId: "avatar-2" });
        expect(document.querySelector(".settings-profile-head img")?.getAttribute("src")).toContain(state.confirmedUrl);
        expect(menu.querySelector("img")?.getAttribute("src")).toContain(state.confirmedUrl);
        // Saved after all: nothing to say.
        expect(sentence()).toHaveTextContent("");
      });

      it("writes nothing back when the account signed out while the re-read was out", async () => {
        state.avatarUrl = FACE;
        state.confirmFailureAfterWrite = storageFailure();
        const client = seededClient(FACE);
        const { unmount } = renderOnProfile({ client, children: <MemberFaceHolders /> });
        await openOnProfile();
        state.holdProfile = true;

        pick(imageFile());
        await waitFor(() => expect(state.reads).toEqual(["me", "me"]));
        // Sign-out, as `App` does it: every cached answer goes, and the page with them.
        client.clear();
        unmount();

        release();
        await settle();

        // A saved photo, read by a session that is over: neither the profile
        // nor any member row comes back into the cache.
        expect(client.getQueryData(["me"])).toBeUndefined();
        expect(client.getQueryCache().getAll()).toHaveLength(0);
        expect(state.memberReads).toBe(0);
      });

      it("writes nothing onto another account that is in the cache by the time the re-read lands", async () => {
        const other: User = {
          id: "3f1f5a2e-0000-4000-8000-000000000002",
          email: "sofia@example.com",
          displayName: "Sofia Romero",
          status: "ACTIVE",
          avatarUrl: null,
          avatarId: null,
          avatarUnavailable: false,
        };
        state.avatarUrl = FACE;
        state.confirmFailureAfterWrite = storageFailure();
        const client = seededClient(FACE);
        renderOnProfile({ client, children: <MemberFaceHolders /> });
        await openOnProfile();
        state.holdProfile = true;

        pick(imageFile());
        await waitFor(() => expect(state.reads).toEqual(["me", "me"]));
        act(() => {
          client.setQueryData(["me"], other);
        });

        release();
        await waitFor(() => expect(screen.queryByText("Uploading…")).not.toBeInTheDocument());
        await settle();

        // The answer is the first account's saved photo; the cache is the
        // other account's now, and keeps exactly what it holds.
        expect(client.getQueryData(["me"])).toEqual(other);
        expect(faceIn(client, anna.id)).toEqual({ members: FACE, summary: FACE, board: FACE });
        expect(state.memberReads).toBe(0);
      });
    });

    it("refuses a type outside the allowlist without spending a request", async () => {
      renderOnProfile();
      await openOnProfile();

      // A GIF passes the picker on some systems — `accept` filters by the
      // operating system's idea of a type and `File.type` is the browser's.
      pick(imageFile("wave.gif", 32, "image/gif"));

      await waitFor(() =>
        expect(
          screen.getByText("wave.gif is not a type this product accepts. Choose a JPEG, PNG or WebP image."),
        ).toBeVisible(),
      );
      // The person is owed the file's name, not `"Content type not allowed: …"`
      // — that sentence is the API layer's, for parity between mock and rest.
      expect(screen.queryByText(/Content type not allowed/)).not.toBeInTheDocument();
      expect(state.minted).toEqual([]);
    });

    it("takes the ceiling and the types from avatarUpload, not from constants (TAS-592, §4.59 R10)", async () => {
      state.avatarUpload = { allowed: true, disabledFlags: [], maxSizeBytes: 1048576, contentTypes: ["image/png", "image/webp"], unavailable: false };
      renderOnProfile();
      await openOnProfile();
      expect(screen.getByText("Up to 1 MB. PNG or WebP.")).toBeVisible();
      expect(document.querySelector(".avatar-input")).toHaveAttribute("accept", "image/png,image/webp");
      pick(imageFile("big.png", 1048577));
      await waitFor(() => expect(screen.getByText(/^big\.png is just over 1 MB/)).toBeVisible());
      expect(state.minted).toEqual([]);
    });

    it.each([
      [{ allowed: false, disabledFlags: ["AVATAR_UPLOAD"], unavailable: false }, "Photo uploads are turned off."],
      [{ allowed: false, disabledFlags: [], unavailable: true }, "Photo uploads aren’t available right now."],
    ])("allowed false: Upload unavailable, its reason under it, and a press opens nothing (%o)", async (upload, reason) => {
      state.avatarUpload = { maxSizeBytes: 2_000_000, contentTypes: ["image/jpeg"], ...upload };
      renderOnProfile();
      await openOnProfile();
      const button = screen.getByRole("button", { name: "Upload a photo" });
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).toHaveClass("is-unavailable");
      expect(button).toHaveAccessibleDescription(reason);
      expect(screen.getByText(reason)).toHaveClass("settings-photo-hint");
      const click = vi.spyOn(document.querySelector(".avatar-input") as HTMLInputElement, "click");
      fireEvent.click(button);
      expect(click).not.toHaveBeenCalled();
    });

    it.each([
      [
        Object.assign(new Error("Недопустимый размер аватара"), { code: "INVALID_ARGUMENT", status: 400, requestId: "rid-size", details: { reason: "AVATAR_SIZE_INVALID", maxSizeBytes: "1048576" } }),
        "The photo must be 1 MB or smaller.",
      ],
      [
        Object.assign(new Error("Forbidden"), { code: "PERMISSION_DENIED", status: 403, requestId: "rid-off", details: { code: "CAPABILITY_DISABLED", disabledFlags: "AVATAR_UPLOAD" } }),
        "Photo uploads are turned off for now, so your photo was not changed.",
      ],
    ])("a refused leg 1 in R10's words, with the id and never the server's (%#)", async (failure, sentence) => {
      state.ticketFailure = failure;
      renderOnProfile();
      await openOnProfile();
      pick(imageFile());
      await waitFor(() => expect(screen.getByText(sentence)).toBeVisible());
      expect(screen.getByText(failure.requestId)).toBeInTheDocument();
      expect(screen.queryByText(failure.message, { exact: false })).not.toBeInTheDocument();
    });

    it("refuses a photo over the ceiling with its size, not with the server's sentence", async () => {
      renderOnProfile();
      await openOnProfile();

      pick(imageFile("huge.png", 3 * 1024 * 1024));

      await waitFor(() =>
        expect(screen.getByText("huge.png is 3 MB. The largest photo this product accepts is 1.9 MB.")).toBeVisible(),
      );
      expect(state.minted).toEqual([]);
    });

    it("carries a refused write's request id on its own line, outside the announcement", async () => {
      state.ticketFailure = Object.assign(new Error("Storage service unavailable"), {
        code: "UNAVAILABLE",
        status: 503,
        requestId: REQUEST_ID,
      });
      renderOnProfile();
      await openOnProfile();

      pick(imageFile());

      const sentence = await screen.findByText("Your photo was not saved. Storage service unavailable");
      const detail = sentence.parentElement!.querySelector(".settings-photo-detail");
      expect(detail).not.toBeNull();
      // Copyable, which is the only reason it is on screen (§5.6): it goes to a
      // gateway log or a ticket, never back into this UI.
      expect(within(detail as HTMLElement).getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
      // The sentence is the live region and no ancestor of the id is one, so a
      // screen reader hears the refusal and is never made to spell out a uuid.
      expect(sentence).toHaveAttribute("aria-live", "polite");
      expect(detail!.closest("[aria-live]")).toBeNull();
      // The gateway's words are in the sentence already; the line adds the id and
      // nothing else.
      expect(detail).not.toHaveTextContent("Storage service unavailable");
    });

    it("says so when a write meets a gateway without the avatar routes", async () => {
      // Spring's static-resource 404, which is how the avatar routes answered
      // before they deployed on 2026-09-14 — read on the write, the only avatar
      // call this menu still makes.
      state.ticketFailure = undeployed("me/avatar/upload-url");
      renderOnProfile();
      await openOnProfile();

      pick(imageFile());

      await waitFor(() =>
        expect(screen.getByText("Profile photos are not on this gateway yet, so nothing was saved.")).toBeVisible(),
      );
      expect(screen.queryByText(/No static resource/)).not.toBeInTheDocument();
    });

    it("holds both buttons aria-disabled while an upload is out, keeps focus on the one pressed, and refuses a second press", async () => {
      state.avatarUrl = FACE;
      state.holdConfirm = true;
      renderOnProfile();
      await openOnProfile();
      const replace = screen.getByRole("button", { name: "Replace photo" });
      const remove = screen.getByRole("button", { name: "Remove photo" });
      replace.focus();

      pick(imageFile());
      await waitFor(() => expect(replace).toHaveAttribute("aria-disabled", "true"));
      expect(remove).toHaveAttribute("aria-disabled", "true");
      expect(replace).toHaveFocus();
      // Both labels unchanged, and nothing the reader presses now starts anything.
      expect(remove).toHaveTextContent("Remove photo");
      fireEvent.click(remove);
      expect(state.deletes).toBe(0);
      expect(state.minted).toEqual(["obj-1"]);

      release();
      await waitFor(() => expect(replace).not.toHaveAttribute("aria-disabled"));
      expect(replace).toHaveFocus();
    });

    it("moves focus to Upload when Remove takes its own button away", async () => {
      state.avatarUrl = FACE;
      renderOnProfile();
      await openOnProfile();
      const remove = screen.getByRole("button", { name: "Remove photo" });
      remove.focus();

      fireEvent.click(remove);

      await waitFor(() => expect(screen.queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument());
      expect(screen.getByRole("button", { name: "Upload a photo" })).toHaveFocus();
    });

    it("draws the profile's shape while it loads, with no controls and no spinner", async () => {
      state.holdProfile = true;
      renderOnProfile();

      const status = await screen.findByRole("status", { name: "" });
      expect(status).toHaveTextContent("Loading your profile");
      const pending = document.querySelector(".settings-profile.is-skeleton");
      expect(pending).toHaveAttribute("aria-busy", "true");
      expect(pending?.querySelector(".avatar-xl.avatar-loading")).not.toBeNull();
      // The name and the email under it, then one bar per value of the list —
      // Status and Role, since the email stands in the header (TAS-389).
      expect(pending?.querySelectorAll(".value-skeleton")).toHaveLength(4);
      expect(pending?.querySelector(".settings-skeleton-email")).not.toBeNull();
      expect([...(pending?.querySelectorAll(".settings-details dt") ?? [])].map((term) => term.textContent)).toEqual([
        "Status",
        "Role",
      ]);
      expect(screen.queryByRole("button", { name: /photo/ })).not.toBeInTheDocument();

      release();
      expect(await screen.findByRole("button", { name: "Upload a photo" })).toBeVisible();
      expect(document.querySelector(".is-skeleton")).toBeNull();
    });

    it("says the profile could not be loaded, with the server's words and the id, and offers no controls", async () => {
      state.profileFailure = Object.assign(new Error("Auth service unavailable"), {
        code: "UNAVAILABLE",
        status: 503,
        requestId: REQUEST_ID,
      });
      renderOnProfile();

      const sentence = await screen.findByText("Your profile could not be loaded.");
      // A state found on arrival, not an answer to anything done: not announced.
      expect(sentence.closest("[aria-live], [role='alert'], [role='status']")).toBeNull();
      expect(screen.getByText("Auth service unavailable")).toBeVisible();
      expect(screen.getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
      expect(screen.queryByRole("button", { name: /photo/ })).not.toBeInTheDocument();
    });

    it("lists the status and the role read-only, without repeating the name or the email", async () => {
      renderOnProfile();
      await openOnProfile();

      const details = document.querySelector<HTMLElement>(".settings-details")!;
      const pairs = [...details.querySelectorAll("div")].map((row) => [
        row.querySelector("dt")?.textContent,
        row.querySelector("dd")?.textContent,
      ]);
      expect(pairs).toEqual([["Status", "Active"]]);
      expect(details.querySelector("input, textarea, select")).toBeNull();
      expect(within(details).queryByText("Anna Ivanova")).toBeNull();
      expect(within(details).queryByText("anna@example.com")).toBeNull();

      // The header carries both: the name, and the email under it in place of
      // the handle the account no longer has (§5.9, TAS-389).
      const head = document.querySelector<HTMLElement>(".settings-profile-head")!;
      expect(within(head).getByText("Anna Ivanova")).toBeVisible();
      expect(within(head).getByText("anna@example.com")).toHaveClass("settings-profile-email");
      expect(head).not.toHaveTextContent("@anna");
    });
  });
  /**
   * The name (TAS-425, DESIGN.md §5.9 «Имя»): a pencil after it, a form in its
   * place, `PATCH /users/me`, and the answer written over the cached account
   * the way a read is — the top bar's menu follows in the same frame.
   */
  describe("the name", () => {
    const openEditor = async () => {
      await openOnProfile();
      const pencil = screen.getByRole("button", { name: "Edit name" });
      fireEvent.click(pencil);
      const field = await screen.findByLabelText("Name");
      return { pencil, field: field as HTMLInputElement };
    };

    it("puts a pencil right after the name, and opens a form in its place with the name and the caret at its end", async () => {
      renderOnProfile();
      await openOnProfile();
      const pencil = screen.getByRole("button", { name: "Edit name" });
      expect(pencil).toHaveAttribute("title", "Edit");
      expect(pencil.previousElementSibling).toHaveTextContent("Anna Ivanova");
      expect(pencil.previousElementSibling).toHaveAttribute("title", "Anna Ivanova");

      fireEvent.click(pencil);
      const field = (await screen.findByLabelText("Name")) as HTMLInputElement;
      expect(field).toHaveValue("Anna Ivanova");
      await waitFor(() => expect(field).toHaveFocus());
      expect(field.selectionStart).toBe("Anna Ivanova".length);
      expect(field).not.toHaveAttribute("maxlength");
      expect(field).not.toHaveAttribute("placeholder");
      expect(screen.getByRole("button", { name: "Save" })).toBeVisible();
      expect(screen.getByRole("button", { name: "Cancel" })).toBeVisible();
      // The email stays, under the form.
      expect(document.querySelector(".settings-name-form + p + .settings-profile-email")).toHaveTextContent(
        "anna@example.com",
      );
    });

    it("cancels on Esc and on Cancel, sending nothing, and gives focus back to the pencil", async () => {
      renderOnProfile();
      const { field } = await openEditor();
      fireEvent.change(field, { target: { value: "Someone else" } });
      fireEvent.keyDown(field, { key: "Escape" });
      await waitFor(() => expect(screen.getByRole("button", { name: "Edit name" })).toHaveFocus());
      expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Edit name" }));
      fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Edit name" })).toHaveFocus());
      expect(state.renames).toEqual([]);
    });

    it("saves on Enter, trimmed; the header, the menu and the status follow, and focus is on the pencil", async () => {
      state.avatarUrl = "https://store.example/face.png?sig=1";
      renderOnProfile();
      const trigger = await openOnProfile();
      const drawn = trigger.querySelector("img")?.getAttribute("src");
      expect(drawn).toBeTruthy();
      const { field } = await openEditor();

      fireEvent.change(field, { target: { value: "  Anna Smith  " } });
      fireEvent.keyDown(field, { key: "Enter" });

      await waitFor(() => expect(screen.getByRole("button", { name: "Edit name" })).toHaveFocus());
      expect(state.renames).toEqual(["Anna Smith"]);
      expect(document.querySelector(".settings-profile-name")).toHaveTextContent("Anna Smith");
      expect(screen.getByRole("button", { name: "Open profile for Anna Smith" })).toBeVisible();
      expect(screen.getByText("Your name is now Anna Smith.")).toHaveAttribute("role", "status");
      // The answer carried the same avatar under a fresh signature; the link
      // already drawn is kept, so the photo is not fetched again.
      expect(screen.getByRole("button", { name: "Open profile for Anna Smith" }).querySelector("img")).toHaveAttribute(
        "src",
        drawn!,
      );
    });

    it("closes without a request when the trimmed name is the one it already has", async () => {
      renderOnProfile();
      const { field } = await openEditor();
      fireEvent.change(field, { target: { value: " Anna Ivanova " } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() => expect(screen.queryByLabelText("Name")).not.toBeInTheDocument());
      expect(state.renames).toEqual([]);
    });

    it("says the one reason against a name under the field and holds Save, Enter included", async () => {
      renderOnProfile();
      const { field } = await openEditor();
      const save = screen.getByRole("button", { name: "Save" });

      fireEvent.change(field, { target: { value: "   " } });
      expect(field).toHaveAccessibleDescription("Enter a name.");
      expect(field).toHaveAttribute("aria-invalid", "true");
      expect(save).toHaveAttribute("aria-disabled", "true");
      expect(save).toHaveClass("is-unavailable");
      fireEvent.click(save);
      fireEvent.keyDown(field, { key: "Enter" });

      fireEvent.change(field, { target: { value: "Anna\tSmith" } });
      expect(field).toHaveAccessibleDescription("Remove the tab or line break from the name.");
      fireEvent.change(field, { target: { value: "x".repeat(129) } });
      expect(field).toHaveAccessibleDescription("Use at most 128 characters. This name has 129.");
      expect(state.renames).toEqual([]);

      fireEvent.change(field, { target: { value: "Anna Smith" } });
      expect(field).not.toHaveAttribute("aria-invalid");
      expect(save).not.toHaveAttribute("aria-disabled");
      expect(save).not.toHaveClass("is-unavailable");
    });

    it("ignores Enter and Esc while an IME is composing", async () => {
      renderOnProfile();
      const { field } = await openEditor();
      fireEvent.change(field, { target: { value: "Anna Smith" } });
      fireEvent.keyDown(field, { key: "Enter", isComposing: true });
      fireEvent.keyDown(field, { key: "Escape", isComposing: true });
      expect(field).toBeInTheDocument();
      expect(state.renames).toEqual([]);
    });

    it("holds the field read-only and both buttons in flight while the write is out; Enter and Esc do nothing", async () => {
      state.holdName = true;
      renderOnProfile();
      const { field } = await openEditor();
      fireEvent.change(field, { target: { value: "Anna Smith" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() => expect(field).toHaveAttribute("readonly"));
      const save = screen.getByRole("button", { name: "Save" });
      const cancel = screen.getByRole("button", { name: "Cancel" });
      expect(save).toHaveAttribute("aria-disabled", "true");
      expect(save).not.toHaveClass("is-unavailable");
      expect(cancel).toHaveAttribute("aria-disabled", "true");
      fireEvent.keyDown(field, { key: "Enter" });
      fireEvent.keyDown(field, { key: "Escape" });
      fireEvent.click(cancel);
      expect(field).toBeInTheDocument();
      expect(state.renames).toEqual(["Anna Smith"]);

      await act(async () => release());
      await waitFor(() => expect(screen.queryByLabelText("Name")).not.toBeInTheDocument());
    });

    it("prints the server's name refusal as it came, marks the field with it, and keeps the form and the text", async () => {
      state.nameFailure = Object.assign(
        new Error("Display name must contain 1 to 128 characters and no control characters or line breaks"),
        { code: "INVALID_ARGUMENT", status: 400, requestId: REQUEST_ID, details: { reason: "DISPLAY_NAME_INVALID" } },
      );
      renderOnProfile();
      const { field } = await openEditor();
      const reads = state.reads.length;
      fireEvent.change(field, { target: { value: "Anna Smith" } });
      fireEvent.keyDown(field, { key: "Enter" });

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(/^Display name must contain 1 to 128 characters/);
      expect(screen.getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
      expect(field).toHaveAttribute("aria-invalid", "true");
      expect(field).toHaveAccessibleDescription(/^Display name must contain/);
      expect(field).toHaveValue("Anna Smith");
      expect(field).toHaveFocus();
      // The server answered: nothing to read again.
      await act(async () => {});
      expect(state.reads).toHaveLength(reads);
    });

    it("says the name was not changed for anything else, with the server's words, and does not point at the field", async () => {
      state.nameFailure = Object.assign(new Error("Auth service unavailable"), {
        code: "UNAVAILABLE",
        status: 503,
        requestId: REQUEST_ID,
      });
      renderOnProfile();
      const { field } = await openEditor();
      const reads = state.reads.length;
      fireEvent.change(field, { target: { value: "Anna Smith" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      expect(await screen.findByRole("alert")).toHaveTextContent("Your name was not changed.");
      expect(screen.getByText("Auth service unavailable")).toBeVisible();
      expect(screen.getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
      expect(field).not.toHaveAttribute("aria-invalid");
      expect(document.querySelector(".settings-profile-name")).toBeNull();
      await act(async () => {});
      expect(state.reads).toHaveLength(reads);
    });

    it("says the name may or may not have changed when nothing answered, reads the account again, and a second Save of a name it now has sends nothing", async () => {
      // The write landed; its answer did not come back.
      state.nameAnswerLost = new TypeError("Failed to fetch");
      renderOnProfile();
      const { field } = await openEditor();
      const reads = state.reads.length;
      fireEvent.change(field, { target: { value: "Anna Smith" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The server could not be reached, so your name may or may not have changed. Save again to make sure.",
      );
      // The browser's words are not the server's, and there is no id to give.
      expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Copy request id/ })).not.toBeInTheDocument();
      expect(field).not.toHaveAttribute("aria-invalid");
      expect(field).toHaveValue("Anna Smith");
      // `/users/me` read again, once; the top bar follows what it says.
      await waitFor(() => expect(state.reads).toHaveLength(reads + 1));
      await waitFor(() => expect(screen.getByRole("button", { name: "Open profile for Anna Smith" })).toBeVisible());
      expect(screen.getByLabelText("Name")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(screen.queryByLabelText("Name")).not.toBeInTheDocument());
      expect(state.renames).toEqual(["Anna Smith"]);
      expect(document.querySelector(".settings-profile-name")).toHaveTextContent("Anna Smith");
    });

    it("sends a name that never landed again on the second Save, and gives the id when the failure carried one", async () => {
      state.nameFailure = Object.assign(new TypeError("Failed to fetch"), { requestId: REQUEST_ID });
      renderOnProfile();
      const { field } = await openEditor();
      const reads = state.reads.length;
      fireEvent.change(field, { target: { value: "Anna Smith" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(/^The server could not be reached/);
      expect(screen.getByRole("button", { name: `Copy request id ${REQUEST_ID}` })).toBeVisible();
      await waitFor(() => expect(state.reads).toHaveLength(reads + 1));

      state.nameFailure = undefined;
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(screen.queryByLabelText("Name")).not.toBeInTheDocument());
      expect(state.renames).toEqual(["Anna Smith", "Anna Smith"]);
      expect(document.querySelector(".settings-profile-name")).toHaveTextContent("Anna Smith");
    });

    it("offers no pencil while the profile is loading or could not be read", async () => {
      state.holdProfile = true;
      renderOnProfile();
      await screen.findByText("Loading your profile");
      expect(screen.queryByRole("button", { name: "Edit name" })).not.toBeInTheDocument();
      await act(async () => release());
    });
  });
});
