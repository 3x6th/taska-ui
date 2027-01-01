import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { TaskaApi } from "../../api/TaskaApi";
import { forgetAllTenantExportRecords, tenantExportKey } from "../../api/tenantExports";
import { companiesHarness } from "../../test/companiesHarness";
import { COMPANY_DURATIONS_KEY } from "./companyBilling";
import { CompanyExportSection } from "./CompanyExportSection";
import { resetExportTab } from "./companyExportTab";

/*
 * Company › Export (DESIGN.md §4.46, TAS-505) against a fake API: the state
 * table, the start and its refusals by reasons then code, one key per press,
 * the poll and «Check again», the expiry boundary, the download that belongs
 * to the tab, and every focus move §4.46 names.
 */

const NW = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";
const E1 = "6f1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c";
const E2 = "7a1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c";

type Wire = { id: string; tenantId: string; state: string; createdAt: string | null; expiresAt: string | null; sizeBytes: string | null };

const { fakeApi, state } = vi.hoisted(() => {
  const state = {
    me: "anna",
    /** Holds `["me"]`'s answer while set. */
    meHold: null as Promise<void> | null,
    /** What each read answers, in turn; the last stays. A function throws or answers. */
    reads: [] as Array<() => Wire>,
    readCount: 0,
    creates: [] as Array<{ includeAttachments: boolean; key: string }>,
    /** `getTenantCapabilities`' `export.create`; `undefined` — the read fails, as it does for a gateway without it. */
    exportCreate: undefined as undefined | { allowed: boolean; denialCodes: string[]; restrictions: string[] },
    /** The list row's restrictions. */
    restrictions: [] as string[],
    create: (() => null) as (input: { includeAttachments: boolean; key: string }) => Wire | null,
    downloads: 0,
    download: null as null | ((options: { signal?: AbortSignal; onProgress?: (received: number) => void }) => Promise<Blob>),
  };
  const api = {
    getCurrentUser: async () => {
      if (state.meHold) await state.meHold;
      return { id: state.me, email: `${state.me}@example.com`, displayName: state.me, status: "ACTIVE" };
    },
    listTenants: async () => ({
      items: [{ id: NW, name: "Northwind", ownerId: "anna", lifecycle: "ACTIVE", restrictions: [...state.restrictions], createdAt: null, creationDeadline: null, version: "3" }],
      nextCursor: null,
    }),
    getTenantCapabilities: async () => {
      if (state.exportCreate === undefined) throw new Error("no capabilities scripted");
      return { capabilities: [{ action: "export.create", disabledFlags: [], ...state.exportCreate }] };
    },
    currentWorkspace: () => null,
    onWorkspaceChange: () => () => {},
    getTenantExport: async () => {
      const index = Math.min(state.readCount, state.reads.length - 1);
      state.readCount += 1;
      const answer = state.reads[index];
      if (!answer) throw new Error("no read scripted");
      return answer();
    },
    createTenantExport: async (_tenantId: string, input: { includeAttachments: boolean }, key: string) => {
      const sent = { includeAttachments: input.includeAttachments, key };
      state.creates.push(sent);
      const answer = state.create(sent);
      if (answer === null) throw new Error("no create scripted");
      return answer;
    },
    downloadTenantExport: async (_tenantId: string, _exportId: string, options: { signal?: AbortSignal; onProgress?: (received: number) => void } = {}) => {
      state.downloads += 1;
      if (!state.download) throw new Error("no download scripted");
      return state.download(options);
    },
  };
  return { fakeApi: api as unknown as TaskaApi, state };
});

vi.mock("../../api/client", () => ({ taskaApi: fakeApi }));

const refusal = (status: number, code: string, reasons: string[] = [], extra: Record<string, unknown> = {}) =>
  Object.assign(new Error("the server's words"), { status, code, requestId: `rid-${code}`, details: null, reasons, ...extra });

const wire = (patch: Partial<Wire> = {}): Wire => ({
  id: E1,
  tenantId: NW,
  state: "QUEUED",
  createdAt: "2026-11-20T21:04:00Z",
  expiresAt: null,
  sizeBytes: null,
  ...patch,
});
const READY = (patch: Partial<Wire> = {}) =>
  wire({ state: "READY", expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(), sizeBytes: "1250000", ...patch });

const remember = (exportId = E1, includeAttachments = false, userId = "anna") =>
  window.localStorage.setItem(tenantExportKey(NW), JSON.stringify({ v: 1, userId, exportId, includeAttachments }));
const stored = () => JSON.parse(window.localStorage.getItem(tenantExportKey(NW)) ?? "null") as Record<string, unknown> | null;

function renderExport(options: { strict?: boolean } = {}) {
  const harness = companiesHarness({ companyId: NW, path: "/company/export" });
  const page = (
    <div className="settings-area">
      <h1 className="area-section-title" tabIndex={-1}>
        Export
      </h1>
      <CompanyExportSection />
    </div>
  );
  const Wrapper = harness.wrapper;
  const view = options.strict
    ? render(
        <StrictMode>
          <Wrapper>{page}</Wrapper>
        </StrictMode>,
      )
    : render(page, { wrapper: Wrapper });
  return { ...harness, ...view };
}

/** A promise held open until the test answers it. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

const statusLine = () => document.querySelector<HTMLElement>(".company-export-status");
const said = () => document.querySelector(".company-export > [role='status']")?.textContent ?? "";
const facts = () => [...document.querySelectorAll(".company-export-facts dt")].map((node) => node.textContent);
const startButton = () => screen.getByRole("button", { name: /^Start (a new )?export$/ });
/** A note's sentence where it stands — the hidden status says the same words. */
const inStart = () => within(document.querySelector(".company-export-start") as HTMLElement);
const inActions = () => within(document.querySelector(".company-export-block") as HTMLElement);

beforeEach(() => {
  state.me = "anna";
  state.meHold = null;
  state.reads = [];
  state.readCount = 0;
  state.creates = [];
  state.exportCreate = undefined;
  state.restrictions = [];
  state.create = () => null;
  state.downloads = 0;
  state.download = null;
  window.localStorage.clear();
  resetExportTab();
});

afterEach(() => {
  vi.useRealTimers();
  resetExportTab();
  window.localStorage.clear();
});

describe("nothing remembered (§4.46)", () => {
  it("asks nothing: the lead, the checkbox, a primary «Start export» and the note — no block, no claim of none", async () => {
    renderExport();
    expect(await screen.findByRole("button", { name: "Start export" })).toHaveClass("primary-button");
    expect(screen.getByText(/^A copy of Northwind’s work to download:/)).toBeInTheDocument();
    expect(screen.getByText("Only the last export you started in this browser is shown here.")).toBeInTheDocument();
    const box = screen.getByRole("checkbox", { name: "Include attachments" });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(/Files attached to issues are added too/);
    expect(document.querySelector(".company-export-block")).toBeNull();
    expect(document.querySelector(".company-export-start")).not.toHaveClass("is-ruled");
    expect(document.body).not.toHaveTextContent(/no exports/i);
    expect(state.readCount).toBe(0);
  });

  it("until the reader is known (`me`): the lead alone and «Loading export» — no note, no start (art-director N1)", async () => {
    const me = deferred<void>();
    state.meHold = me.promise;
    renderExport();
    expect(screen.getByText(/^A copy of /)).toBeInTheDocument();
    expect(said()).toBe("Loading export");
    expect(screen.queryByText("Only the last export you started in this browser is shown here.")).toBeNull();
    expect(screen.queryByRole("button", { name: /Start/ })).toBeNull();
    await act(async () => me.resolve());
    expect(await screen.findByRole("button", { name: "Start export" })).toBeInTheDocument();
    expect(screen.getByText("Only the last export you started in this browser is shown here.")).toBeInTheDocument();
  });

  it("another account's record is removed unread", async () => {
    remember(E1, false, "tom");
    renderExport();
    expect(await screen.findByRole("button", { name: "Start export" })).toBeInTheDocument();
    expect(stored()).toBeNull();
    expect(state.readCount).toBe(0);
  });
});

describe("the state table on arrival (§4.46 «Состояния»)", () => {
  it("the first read in flight is the skeleton and «Loading export», without the start", async () => {
    remember();
    let answer!: (value: Wire) => void;
    state.reads = [() => new Promise<Wire>((resolve) => (answer = resolve)) as unknown as Wire];
    renderExport();
    await waitFor(() => expect(document.querySelector(".company-export-loading")).not.toBeNull());
    expect(said()).toBe("Loading export");
    expect(screen.queryByRole("button", { name: /Start/ })).toBeNull();
    await act(async () => answer(wire()));
    expect(statusLine()).toHaveTextContent("Queued.");
  });

  it("QUEUED and RUNNING: the line, Started and Attachments — no start, no accent", async () => {
    remember(E1, true);
    state.reads = [() => wire({ state: "RUNNING" })];
    renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Being prepared."));
    expect(statusLine()).toHaveTextContent(
      "Being prepared. For a large company this can take a while. You can leave this page; the export carries on and shows here when it’s ready.",
    );
    expect(statusLine()).toHaveAttribute("tabindex", "-1");
    expect(statusLine()).not.toHaveAttribute("role");
    expect(facts()).toEqual(["Started", "Attachments"]);
    expect(screen.getByText("Included")).toBeInTheDocument();
    expect(screen.getByRole("time")).toHaveAttribute("dateTime", "2026-11-20T21:04:00Z");
    expect(screen.queryByRole("button", { name: /Start/ })).toBeNull();
    expect(document.querySelector(".primary-button")).toBeNull();
    expect(said()).toBe("");
  });

  it("READY: Size and Available until, a primary Download, the replacement sentence and a secondary «Start a new export» with the previous choice", async () => {
    remember(E1, true);
    state.reads = [() => READY()];
    renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    expect(facts()).toEqual(["Started", "Attachments", "Size", "Available until"]);
    expect(screen.getByText("1.3 MB")).toBeInTheDocument();
    expect(screen.getByText("Downloading doesn’t extend it.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download archive" })).toHaveClass("primary-button");
    expect(screen.getByText("A new export takes this one’s place on this page.")).toBeInTheDocument();
    expect(startButton()).toHaveTextContent("Start a new export");
    expect(startButton()).toHaveClass("secondary-button");
    expect(screen.getByRole("checkbox", { name: "Include attachments" })).toBeChecked();
    expect(document.querySelector(".company-export-start")).toHaveClass("is-ruled");
    expect(document.querySelectorAll(".primary-button")).toHaveLength(1);
  });

  it("FAILED, EXPIRED and a state outside the dictionary: their line, a primary «Start a new export», no poll", async () => {
    vi.setSystemTime(new Date("2026-11-22T12:00:00Z"));
    for (const [answer, text] of [
      [wire({ state: "FAILED" }), "Failed. Ladzu couldn’t prepare this export."],
      [wire({ state: "EXPIRED", expiresAt: "2026-11-21T21:04:02Z" }), /^Expired\. It could be downloaded until Nov 2[12], \d\d:\d\d\.$/],
      [wire({ state: "EXPIRED" }), /^Expired\.$/],
      [wire({ state: "ARCHIVING" }), /^ARCHIVING$/],
    ] as const) {
      remember();
      state.reads = [() => answer];
      state.readCount = 0;
      const view = renderExport();
      await waitFor(() => expect(statusLine()).toHaveTextContent(text));
      expect(startButton()).toHaveTextContent("Start a new export");
      expect(startButton()).toHaveClass("primary-button");
      expect(facts()).toEqual(["Started", "Attachments"]);
      view.unmount();
      resetExportTab();
    }
  });

  it("404: the record forgotten, «No longer available.», and a primary «Start a new export»", async () => {
    remember();
    state.reads = [
      () => {
        throw refusal(404, "RESOURCE_NOT_FOUND");
      },
    ];
    renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("No longer available. Ladzu no longer has the last export you started here."));
    expect(stored()).toBeNull();
    expect(facts()).toEqual([]);
    expect(startButton()).toHaveClass("primary-button");
  });

  it("a content refusal: §4.35's turn with the id, the record kept, no start — and one re-read on a return to the tab", async () => {
    remember();
    state.reads = [
      () => {
        throw refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"]);
      },
      () => READY(),
    ];
    const listening = vi.spyOn(document, "addEventListener");
    onTestFinished(() => listening.mockRestore());
    renderExport();
    expect(await screen.findByText("Northwind is paused, so this export can’t be shown right now.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy request id rid-CAPABILITY_DISABLED/ })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("the server's words");
    expect(stored()).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Start/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    // The return-to-tab listener is attached in a passive effect after the notice is drawn: under load the notice can be
    // found before it runs, and a return dispatched then is missed. Return only once the section is listening.
    await waitFor(() => expect(listening).toHaveBeenCalledWith("visibilitychange", expect.any(Function)));
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    expect(state.readCount).toBe(2);
  });

  it("another 403: «no longer available to you», the record kept, Start offered", async () => {
    remember();
    state.reads = [
      () => {
        throw refusal(403, "SCOPE_DENIED");
      },
    ];
    renderExport();
    expect(await screen.findByText("This export is no longer available to you.")).toBeInTheDocument();
    expect(stored()).not.toBeNull();
    expect(startButton()).toHaveTextContent("Start a new export");
  });

  it("a failed read: the notice and «Try again»; failed again — the notice anew, focus kept; whole — focus on the heading", async () => {
    remember();
    state.reads = [
      () => {
        throw refusal(503, "DEPENDENCY_UNAVAILABLE");
      },
      () => {
        throw refusal(503, "DEPENDENCY_UNAVAILABLE");
      },
      () => wire(),
    ];
    renderExport();
    expect(await screen.findByText("This export’s state could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Start/ })).toBeNull();
    const retry = screen.getByRole("button", { name: "Try again" });
    const first = document.querySelector(".api-notice");
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(document.querySelector(".api-notice")).not.toBe(first));
    expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(statusLine()).toHaveTextContent("Queued."));
    // Focus moves in the effect after the whole answer is drawn: waited for, as under a loaded run it lands a frame later.
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
  });

  it("a first read refused 429 with a Retry-After past a timer's reach: «could not be loaded», and no loop of reads", async () => {
    vi.useFakeTimers();
    remember();
    state.reads = [
      () => {
        throw refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 3_000_000_000 });
      },
    ];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("This export’s state could not be loaded.")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(state.readCount).toBe(1);
  });

  it("a first read refused 429: «Try again» is held for the wait — a press sends nothing; the read after the wait still comes, and «Try again» returns silently (guard N3)", async () => {
    vi.useFakeTimers();
    remember();
    state.reads = [
      () => {
        throw refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 30 });
      },
      () => {
        throw refusal(503, "DEPENDENCY_UNAVAILABLE");
      },
      () => wire(),
    ];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("This export’s state could not be loaded.")).toBeInTheDocument();
    const again = screen.getByRole("button", { name: "Try again" });
    expect(again).toHaveAttribute("aria-disabled", "true");
    expect(again).toHaveClass("is-waiting");
    again.focus();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    fireEvent.click(again);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(state.readCount).toBe(1);
    expect(again).toHaveFocus();
    // The wait over: the one read of its own, refused again — «Try again» is pressable, nothing said.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(29_000);
    });
    expect(state.readCount).toBe(2);
    const after = screen.getByRole("button", { name: "Try again" });
    expect(after).not.toHaveAttribute("aria-disabled");
    expect(after).not.toHaveClass("is-waiting");
    // A refusal anew keeps «Try again» — and focus on it.
    expect(after).toHaveFocus();
    expect(said()).toBe("");
    fireEvent.click(after);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(state.readCount).toBe(3);
    expect(statusLine()).toHaveTextContent("Queued.");
  });

  it("StrictMode reads once on arrival", async () => {
    remember();
    state.reads = [() => READY()];
    renderExport({ strict: true });
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    expect(state.readCount).toBe(1);
  });
});

describe("Start (§4.46 «Старт», ruling 6)", () => {
  it("sends one key per press and the box's choice; a 202 is remembered, the start goes, focus on the status line, nothing said", async () => {
    let answer!: (value: Wire) => void;
    state.create = () => new Promise<Wire>((resolve) => (answer = resolve)) as unknown as Wire;
    renderExport();
    const box = await screen.findByRole("checkbox", { name: "Include attachments" });
    fireEvent.click(box);
    expect(box).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Start export" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Start export" })).toHaveAttribute("aria-disabled", "true"));
    expect(box).toHaveAttribute("aria-disabled", "true");
    // In flight the box takes no change.
    fireEvent.click(box);
    expect(box).toBeChecked();
    // A second press asks nothing more.
    fireEvent.click(screen.getByRole("button", { name: "Start export" }));
    expect(state.creates).toHaveLength(1);
    expect(state.creates[0].includeAttachments).toBe(true);
    expect(state.creates[0].key).toMatch(/^[0-9a-f-]{36}$/);
    await act(async () => answer(wire()));
    await waitFor(() => expect(statusLine()).toHaveTextContent("Queued."));
    expect(statusLine()).toHaveFocus();
    expect(stored()).toEqual({ v: 1, userId: "anna", exportId: E1, includeAttachments: true });
    expect(screen.queryByRole("button", { name: /Start/ })).toBeNull();
    expect(screen.getByText("Included")).toBeInTheDocument();
    expect(said()).toBe("");
  });

  it("a refusal stands under the row, the hidden status says it, focus stays — and the next press clears it", async () => {
    remember();
    state.reads = [() => READY()];
    state.create = () => {
      throw refusal(403, "CAPABILITY_DISABLED");
    };
    renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    const start = startButton();
    start.focus();
    fireEvent.click(start);
    const text = "Exports are turned off for this company. The ready one can still be downloaded until it expires.";
    expect(await inStart().findByText(text)).toBeInTheDocument();
    expect(document.querySelector(".company-export-start-failure .error-note")).not.toBeNull();
    expect(said()).toBe(text);
    expect(startButton()).toHaveFocus();
    expect(startButton()).not.toHaveAttribute("aria-disabled");
    // The ready one still downloads (D101): Download is there and pressable.
    expect(screen.getByRole("button", { name: "Download archive" })).not.toHaveAttribute("aria-disabled");
    let hold!: () => void;
    state.create = () => {
      return new Promise<Wire>((resolve) => (hold = () => resolve(wire({ id: E2 })))) as unknown as Wire;
    };
    fireEvent.click(startButton());
    expect(inStart().queryByText(text)).toBeNull();
    await act(async () => hold());
  });

  it("no answer: the same key and body on the next press while the box is untouched; touched — a new key", async () => {
    state.create = () => {
      throw new TypeError("Failed to fetch");
    };
    renderExport();
    fireEvent.click(await screen.findByRole("button", { name: "Start export" }));
    expect(await inStart().findByText("Ladzu couldn’t confirm the export was started. Try again — it won’t start a second one.")).toBeInTheDocument();
    expect(screen.getByText("Failed to fetch")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start export" }));
    await waitFor(() => expect(state.creates).toHaveLength(2));
    expect(state.creates[1].key).toBe(state.creates[0].key);
    await inStart().findByText(/Ladzu couldn’t confirm/);
    fireEvent.click(screen.getByRole("checkbox", { name: "Include attachments" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Include attachments" }));
    fireEvent.click(screen.getByRole("button", { name: "Start export" }));
    await waitFor(() => expect(state.creates).toHaveLength(3));
    expect(state.creates[2].key).not.toBe(state.creates[0].key);
    // A definite answer spends the key.
    state.create = () => {
      throw refusal(409, "IDEMPOTENCY_CONFLICT");
    };
    await inStart().findByText(/Ladzu couldn’t confirm/);
    fireEvent.click(screen.getByRole("button", { name: "Start export" }));
    expect(await inStart().findByText("The export was not started.")).toBeInTheDocument();
    state.create = () => wire();
    fireEvent.click(screen.getByRole("button", { name: "Start export" }));
    await waitFor(() => expect(state.creates).toHaveLength(5));
    expect(state.creates[4].key).not.toBe(state.creates[3].key);
  });

  it("a 429 holds Start for its wait, focus kept, the checkbox available; it returns silently", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    state.create = () => {
      throw refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 3 });
    };
    renderExport();
    const start = await screen.findByRole("button", { name: "Start export" });
    start.focus();
    fireEvent.click(start);
    const text = "Too many exports were started just now. Try again in 3 seconds.";
    expect(await inStart().findByText(text)).toBeInTheDocument();
    expect(startButton()).toHaveAttribute("aria-disabled", "true");
    expect(startButton()).toHaveClass("is-waiting");
    expect(startButton()).toHaveFocus();
    fireEvent.click(startButton());
    expect(state.creates).toHaveLength(1);
    const box = screen.getByRole("checkbox", { name: "Include attachments" });
    expect(box).not.toHaveAttribute("aria-disabled");
    fireEvent.click(box);
    expect(box).toBeChecked();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    expect(startButton()).not.toHaveAttribute("aria-disabled");
    expect(startButton()).not.toHaveClass("is-waiting");
    expect(startButton()).toHaveFocus();
    expect(said()).toBe(text);
  });

  it("a start in flight across a remount whose arrival read of the previous export is still out: the new export is read, not a skeleton forever (B1)", async () => {
    remember(E1);
    state.reads = [() => wire({ state: "FAILED" })];
    const first = renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Failed."));
    const create = deferred<Wire>();
    state.create = () => create.promise as unknown as Wire;
    fireEvent.click(startButton());
    await waitFor(() => expect(state.creates).toHaveLength(1));
    first.unmount();
    const oldRead = deferred<Wire>();
    state.reads = [() => oldRead.promise as unknown as Wire, () => wire({ id: E2, state: "QUEUED" })];
    state.readCount = 0;
    renderExport();
    await waitFor(() => expect(state.readCount).toBe(1));
    await act(async () => create.resolve(wire({ id: E2, state: "QUEUED" })));
    await act(async () => oldRead.resolve(wire({ state: "FAILED" })));
    await waitFor(() => expect(statusLine()).toHaveTextContent("Queued."));
    expect(document.querySelector(".company-export-loading")).toBeNull();
    expect(stored()).toMatchObject({ exportId: E2 });
  });

  it("a start picked up after a remount stays in flight while its read is out: a press sends no second create (guard N2)", async () => {
    const first = renderExport();
    await waitFor(() => expect(startButton()).toHaveTextContent("Start export"));
    const create = deferred<Wire>();
    state.create = () => create.promise as unknown as Wire;
    fireEvent.click(startButton());
    await waitFor(() => expect(state.creates).toHaveLength(1));
    first.unmount();
    const pickUp = deferred<Wire>();
    state.reads = [() => pickUp.promise as unknown as Wire];
    renderExport();
    await waitFor(() => expect(startButton()).toHaveAttribute("aria-disabled", "true"));
    state.create = () => wire({ id: E2, state: "QUEUED" });
    await act(async () => create.resolve(wire({ id: E1, state: "QUEUED" })));
    await waitFor(() => expect(state.readCount).toBe(1));
    // The pick-up read of E1 is still out: Start is still in flight, not waiting.
    expect(startButton()).toHaveAttribute("aria-disabled", "true");
    expect(startButton()).not.toHaveClass("is-waiting");
    fireEvent.click(startButton());
    await act(async () => undefined);
    expect(state.creates).toHaveLength(1);
    await act(async () => pickUp.resolve(wire({ id: E1, state: "QUEUED" })));
    await waitFor(() => expect(statusLine()).toHaveTextContent("Queued."));
    expect(state.creates).toHaveLength(1);
    expect(stored()).toMatchObject({ exportId: E1 });
  });

  it("a refusal that appears is brought into view, no smooth scroll, focus kept on Start (N1)", async () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    state.create = () => {
      throw refusal(409, "INVALID_STATE");
    };
    renderExport();
    const start = await screen.findByRole("button", { name: "Start export" });
    start.focus();
    scroll.mockClear();
    fireEvent.click(start);
    expect(await inStart().findByText("An export can’t be started right now.")).toBeInTheDocument();
    await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: "nearest" }));
    expect(scroll.mock.contexts).toContain(document.querySelector(".company-export-start-failure"));
    expect(startButton()).toHaveFocus();
    // The same refusal again is a new note, brought into view again.
    scroll.mockClear();
    fireEvent.click(startButton());
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
    expect(startButton()).toHaveFocus();
    scroll.mockRestore();
  });

  it("a 429 whose Retry-After is past a timer's reach holds Start — it does not let go at once", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    state.create = () => {
      throw refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 3_000_000_000 });
    };
    renderExport();
    fireEvent.click(await screen.findByRole("button", { name: "Start export" }));
    await inStart().findByText(/^Too many exports were started just now\./);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(startButton()).toHaveAttribute("aria-disabled", "true");
  });

  it("a closed company and one not open yet are read from the reasons; the shell's codes say nothing", async () => {
    let next: unknown = refusal(403, "READ_ONLY", ["OWNER_PAUSE"]);
    state.create = () => {
      throw next;
    };
    renderExport();
    fireEvent.click(await screen.findByRole("button", { name: "Start export" }));
    expect(await inStart().findByText("Northwind is paused, so its work can’t be exported right now.")).toBeInTheDocument();
    next = refusal(403, "MEMBERSHIP_INACTIVE");
    fireEvent.click(screen.getByRole("button", { name: "Start export" }));
    await waitFor(() => expect(state.creates).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Start export" })).not.toHaveAttribute("aria-disabled"));
    expect(document.querySelector(".company-export-start-failure")).toBeNull();
  });
});

describe("the start follows export.create (TAS-592, §4.59 R11)", () => {
  it("refused with no reason in the element: the plain sentence — the pause the company's row carries is not put in its place", async () => {
    state.restrictions = ["OWNER_PAUSE"];
    state.exportCreate = { allowed: false, denialCodes: ["SCOPE_DENIED"], restrictions: [] };
    renderExport();
    expect(await screen.findByText("You can’t start an export in Northwind.")).toHaveClass("company-export-withheld");
    expect(screen.queryByText(/is paused/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  const off = { allowed: false, denialCodes: ["CAPABILITY_DISABLED"], restrictions: [] };
  const OFF = "Exports are turned off for this company.";
  /** The page re-reads the capabilities — a return to the window does it — and finds the start withheld. */
  const withholdNow = async (view: ReturnType<typeof renderExport>) => {
    state.exportCreate = off;
    await act(async () => {
      await view.client.invalidateQueries({ queryKey: COMPANY_DURATIONS_KEY });
    });
    await waitFor(() => expect(document.querySelector(".company-export-withheld")).toHaveTextContent(OFF));
    expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();
  };
  const allow = () => {
    state.exportCreate = { allowed: true, denialCodes: [], restrictions: [] };
  };

  it("withheld while focus is on Start: focus goes to the heading with no status line, to the status line with one", async () => {
    allow();
    const view = renderExport();
    (await screen.findByRole("button", { name: "Start export" })).focus();
    await withholdNow(view);
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    view.unmount();

    allow();
    remember();
    state.reads = [() => wire({ state: "FAILED" })];
    const again = renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Failed."));
    screen.getByRole("checkbox").focus();
    await withholdNow(again);
    expect(statusLine()).toHaveFocus();
  });

  it("withheld while focus is elsewhere: it stays there — on Download, with the ready archive whole and nothing said about replacing it", async () => {
    allow();
    remember();
    state.reads = [() => READY()];
    const view = renderExport();
    const download = await screen.findByRole("button", { name: "Download archive" });
    expect(screen.getByText("A new export takes this one’s place on this page.")).toBeInTheDocument();
    download.focus();
    await withholdNow(view);
    expect(download).toHaveFocus();
    expect(statusLine()).toHaveTextContent("Ready to download.");
    expect(screen.queryByText("A new export takes this one’s place on this page.")).toBeNull();
    // Possible again: the start and its line are back.
    allow();
    await act(async () => {
      await view.client.invalidateQueries({ queryKey: COMPANY_DURATIONS_KEY });
    });
    expect(await screen.findByRole("button", { name: "Start a new export" })).toBeInTheDocument();
    expect(screen.getByText("A new export takes this one’s place on this page.")).toBeInTheDocument();
    expect(download).toHaveFocus();
  });

  it("a refused start's note goes when the start is withheld: the sentence stands once, and the note does not come back", async () => {
    allow();
    state.create = () => {
      throw refusal(403, "CAPABILITY_DISABLED");
    };
    const view = renderExport();
    fireEvent.click(await screen.findByRole("button", { name: "Start export" }));
    expect(await inStart().findByText(OFF)).toBeInTheDocument();
    expect(document.querySelector(".company-export-start-failure")).not.toBeNull();
    await withholdNow(view);
    expect(inStart().getAllByText(OFF)).toHaveLength(1);
    expect(document.querySelector(".company-export-start-failure")).toBeNull();
    allow();
    await act(async () => {
      await view.client.invalidateQueries({ queryKey: COMPANY_DURATIONS_KEY });
    });
    expect(await screen.findByRole("button", { name: "Start export" })).toBeInTheDocument();
    expect(document.querySelector(".company-export-start-failure")).toBeNull();
  });

  it("a start refused after the block was withheld adds no second sentence", async () => {
    allow();
    const answer = deferred<Wire>();
    state.create = () => answer.promise.then(() => Promise.reject(refusal(403, "CAPABILITY_DISABLED"))) as unknown as Wire;
    const view = renderExport();
    const start = await screen.findByRole("button", { name: "Start export" });
    start.focus();
    fireEvent.click(start);
    await waitFor(() => expect(state.creates).toHaveLength(1));
    await withholdNow(view);
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    await act(async () => answer.resolve(wire()));
    await waitFor(() => expect(said()).toBe(OFF));
    expect(inStart().getAllByText(OFF)).toHaveLength(1);
    expect(document.querySelector(".company-export-start-failure")).toBeNull();
  });
});

describe("the poll and «Check again» (§4.46 «Опрос»)", () => {
  it("QUEUED → RUNNING in silence, then READY said; one failure changes nothing; three stop it with the notice and «Check again»", async () => {
    vi.useFakeTimers();
    remember();
    const failing = () => {
      throw refusal(503, "DEPENDENCY_UNAVAILABLE");
    };
    state.reads = [() => wire(), () => wire({ state: "RUNNING" }), failing, () => READY()];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(statusLine()).toHaveTextContent("Queued.");
    const line = statusLine();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(statusLine()).toHaveTextContent("Being prepared.");
    expect(statusLine()).toBe(line);
    expect(said()).toBe("");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(statusLine()).toHaveTextContent("Being prepared.");
    expect(document.querySelector(".company-export-slot")).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(statusLine()).toHaveTextContent("Ready to download.");
    expect(said()).toMatch(/^The export is ready to download until /);
    expect(screen.getByRole("button", { name: "Download archive" })).toBeInTheDocument();
    const reads = state.readCount;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(state.readCount).toBe(reads);
  });

  it("three failures in a row stop it; «Check again» finds it still going — the poll goes on, focus on the line", async () => {
    vi.useFakeTimers();
    remember();
    const failing = () => {
      throw refusal(503, "DEPENDENCY_UNAVAILABLE");
    };
    state.reads = [() => wire({ state: "RUNNING" }), failing, failing, failing, () => wire({ state: "RUNNING" }), () => READY()];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000);
    });
    expect(screen.getByText("This export’s state could not be refreshed. The last known state is shown.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy request id rid-DEPENDENCY_UNAVAILABLE/ })).toBeInTheDocument();
    expect(statusLine()).toHaveTextContent("Being prepared.");
    const reads = state.readCount;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(state.readCount).toBe(reads);
    const check = screen.getByRole("button", { name: "Check again" });
    check.focus();
    fireEvent.click(check);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect(statusLine()).toHaveFocus();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(statusLine()).toHaveTextContent("Ready to download.");
  });

  it("after five minutes it stops with «Check again»; a failed check keeps focus on it with the notice", async () => {
    vi.useFakeTimers();
    remember();
    state.reads = [() => wire({ state: "RUNNING" })];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000 + 10_000);
    });
    const check = screen.getByRole("button", { name: "Check again" });
    expect(document.querySelector(".company-export-slot .error-note")).toBeNull();
    state.reads = [
      () => {
        throw refusal(503, "DEPENDENCY_UNAVAILABLE");
      },
    ];
    state.readCount = 0;
    check.focus();
    fireEvent.click(check);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("This export’s state could not be refreshed. The last known state is shown.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check again" })).toHaveFocus();
  });

  it("a 429 mid-poll whose Retry-After is past a timer's reach waits — it does not become a loop of reads", async () => {
    vi.useFakeTimers();
    remember();
    state.reads = [
      () => wire({ state: "RUNNING" }),
      () => {
        throw refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 3_000_000_000 });
      },
      () => wire({ state: "RUNNING" }),
    ];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(state.readCount).toBe(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(state.readCount).toBe(2);
    expect(statusLine()).toHaveTextContent("Being prepared.");
  });

  it("a 403 mid-poll stops it and puts that refusal under the line; a 404 is «No longer available.»", async () => {
    vi.useFakeTimers();
    remember();
    state.reads = [
      () => wire(),
      () => {
        throw refusal(403, "SCOPE_DENIED");
      },
    ];
    const view = renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(within(document.querySelector(".company-export-slot") as HTMLElement).getByText("This export is no longer available to you.")).toBeInTheDocument();
    expect(statusLine()).toHaveTextContent("Queued.");
    expect(startButton()).toBeInTheDocument();
    view.unmount();
    resetExportTab();

    remember();
    state.readCount = 0;
    state.reads = [
      () => wire(),
      () => {
        throw refusal(404, "RESOURCE_NOT_FOUND");
      },
    ];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(statusLine()).toHaveTextContent("No longer available.");
    expect(stored()).toBeNull();
  });
});

describe("a 404 nobody pressed for is said (§4.46 «Больше нет», art-director N2)", () => {
  const gone = () => {
    throw refusal(404, "RESOURCE_NOT_FOUND");
  };
  const GONE = "Ladzu no longer has this export.";

  it("in the poll and at the expiry boundary: «No longer available.», and the hidden status says so", async () => {
    vi.useFakeTimers();
    remember();
    state.reads = [() => wire(), gone];
    const view = renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(statusLine()).toHaveTextContent("No longer available.");
    expect(said()).toBe(GONE);
    view.unmount();
    resetExportTab();

    remember();
    state.readCount = 0;
    const at = new Date(Date.now() + 5000).toISOString();
    state.reads = [() => READY({ expiresAt: at }), gone];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(said()).toBe("");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(statusLine()).toHaveTextContent("No longer available.");
    expect(said()).toBe(GONE);
  });

  it("on a return to the tab after a content refusal — under the line, or in place of it", async () => {
    vi.useFakeTimers();
    remember();
    const paused = () => {
      throw refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"]);
    };
    state.reads = [() => wire(), paused, gone];
    const view = renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByText("Northwind is paused, so this export can’t be shown right now.")).toBeInTheDocument();
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(statusLine()).toHaveTextContent("No longer available.");
    expect(said()).toBe(GONE);
    view.unmount();
    resetExportTab();

    remember();
    state.readCount = 0;
    state.reads = [paused, gone];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("Northwind is paused, so this export can’t be shown right now.")).toBeInTheDocument();
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(statusLine()).toHaveTextContent("No longer available.");
    expect(said()).toBe(GONE);
  });

  it("not on arrival, nor from «Try again» or «Check again»: the state or the focus reads it", async () => {
    vi.useFakeTimers();
    remember();
    state.reads = [gone];
    let view = renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(statusLine()).toHaveTextContent("No longer available.");
    expect(said()).toBe("");
    view.unmount();
    resetExportTab();

    remember();
    state.readCount = 0;
    state.reads = [
      () => {
        throw refusal(503, "DEPENDENCY_UNAVAILABLE");
      },
      gone,
    ];
    view = renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(statusLine()).toHaveTextContent("No longer available.");
    expect(said()).toBe("");
    view.unmount();
    resetExportTab();

    remember();
    state.readCount = 0;
    state.reads = [() => wire({ state: "RUNNING" })];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000 + 10_000);
    });
    state.reads = [gone];
    state.readCount = 0;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(statusLine()).toHaveTextContent("No longer available.");
    expect(said()).toBe("");
  });
});

describe("focus when a control goes in the background (§4.46 «Фокус, когда контрол уходит в фоне»)", () => {
  /** A start begun before a remount, picked up by the new section: its create answered, the read of its export still out. */
  async function pickUpOut() {
    const first = renderExport();
    await waitFor(() => expect(startButton()).toHaveTextContent("Start export"));
    const create = deferred<Wire>();
    state.create = () => create.promise as unknown as Wire;
    fireEvent.click(startButton());
    await waitFor(() => expect(state.creates).toHaveLength(1));
    first.unmount();
    const pickUp = deferred<Wire>();
    state.reads = [() => pickUp.promise as unknown as Wire];
    renderExport();
    await waitFor(() => expect(startButton()).toHaveAttribute("aria-disabled", "true"));
    await act(async () => create.resolve(wire({ id: E1, state: "QUEUED" })));
    await waitFor(() => expect(state.readCount).toBe(1));
    return pickUp;
  }

  /** A first read refused 429 for 2 s, then `next` — the read after the wait. */
  async function waitingRead(next: () => Wire) {
    vi.useFakeTimers();
    remember();
    state.reads = [
      () => {
        throw refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 2 });
      },
      next,
    ];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("button", { name: "Try again" })).toHaveAttribute("aria-disabled", "true");
  }
  const waitOut = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(2_100);
    });

  it("a picked-up start lands QUEUED with focus on Start: focus on the status line, not <body>, nothing said (B2)", async () => {
    const pickUp = await pickUpOut();
    fireEvent.keyDown(document, { key: "Tab" });
    startButton().focus();
    await act(async () => pickUp.resolve(wire({ id: E1, state: "QUEUED" })));
    await waitFor(() => expect(statusLine()).toHaveTextContent("Queued."));
    expect(screen.queryByRole("button", { name: /Start/ })).toBeNull();
    expect(statusLine()).toHaveFocus();
    expect(said()).toBe("");
  });

  it("a picked-up start lands QUEUED with focus on the checkbox: focus on the status line (B2)", async () => {
    const pickUp = await pickUpOut();
    fireEvent.keyDown(document, { key: "Tab" });
    screen.getByRole("checkbox", { name: "Include attachments" }).focus();
    await act(async () => pickUp.resolve(wire({ id: E1, state: "QUEUED" })));
    await waitFor(() => expect(statusLine()).toHaveTextContent("Queued."));
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(statusLine()).toHaveFocus();
  });

  it("while a picked-up start's export is read the checkbox is held: aria-disabled, a change not taken; let go when it lands (B2)", async () => {
    const pickUp = await pickUpOut();
    const box = screen.getByRole("checkbox", { name: "Include attachments" });
    expect(box).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    // READY keeps the start block — and focus where it was.
    box.focus();
    await act(async () => pickUp.resolve(READY({ id: E1 })));
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    const after = screen.getByRole("checkbox", { name: "Include attachments" });
    expect(after).toHaveFocus();
    expect(after).not.toHaveAttribute("aria-disabled");
    fireEvent.click(after);
    expect(after).toBeChecked();
  });

  it("a picked-up start lands with focus elsewhere: focus is not moved", async () => {
    const pickUp = await pickUpOut();
    const title = screen.getByRole("heading", { level: 1 });
    title.focus();
    await act(async () => pickUp.resolve(wire({ id: E1, state: "QUEUED" })));
    await waitFor(() => expect(statusLine()).toHaveTextContent("Queued."));
    expect(title).toHaveFocus();
  });

  it("focus on «Try again» through a 429 wait; the read after it answers READY: focus on the status line, nothing said (N6, W1)", async () => {
    await waitingRead(() => READY());
    fireEvent.keyDown(document, { key: "Tab" });
    screen.getByRole("button", { name: "Try again" }).focus();
    await waitOut();
    expect(statusLine()).toHaveTextContent("Ready to download.");
    expect(statusLine()).toHaveFocus();
    expect(said()).toBe("");
  });

  it("focus on «Try again» through a 429 wait; the read after it is a 404: focus on «No longer available.», which focus reads — not said (N6, W2)", async () => {
    await waitingRead(() => {
      throw refusal(404, "RESOURCE_NOT_FOUND");
    });
    fireEvent.keyDown(document, { key: "Tab" });
    screen.getByRole("button", { name: "Try again" }).focus();
    await waitOut();
    expect(statusLine()).toHaveTextContent("No longer available.");
    expect(statusLine()).toHaveFocus();
    expect(said()).toBe("");
  });

  it("the read after the wait is a content refusal — no line, no «Try again»: focus on the heading", async () => {
    await waitingRead(() => {
      throw refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"]);
    });
    screen.getByRole("button", { name: "Try again" }).focus();
    await waitOut();
    expect(screen.getByText("Northwind is paused, so this export can’t be shown right now.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("focus on the refusal's id when the read after the wait is refused anew: the notice is drawn again — focus on the heading", async () => {
    await waitingRead(() => {
      throw refusal(503, "DEPENDENCY_UNAVAILABLE");
    });
    screen.getByRole("button", { name: /^Copy request id/ }).focus();
    await waitOut();
    expect(screen.getByRole("button", { name: "Copy request id rid-DEPENDENCY_UNAVAILABLE" })).not.toHaveFocus();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("focus elsewhere through the wait is not moved", async () => {
    await waitingRead(() => READY());
    const title = screen.getByRole("heading", { level: 1 });
    title.focus();
    await waitOut();
    expect(statusLine()).toHaveTextContent("Ready to download.");
    expect(title).toHaveFocus();
  });
});

describe("READY on an open page (§4.46)", () => {
  it("reads once when the clock passes expiresAt + 1 s, and says it expired", async () => {
    vi.useFakeTimers();
    remember();
    const at = new Date(Date.now() + 5000).toISOString();
    state.reads = [() => READY({ expiresAt: at }), () => wire({ state: "EXPIRED", expiresAt: at })];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(statusLine()).toHaveTextContent("Ready to download.");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(state.readCount).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(state.readCount).toBe(2);
    expect(statusLine()).toHaveTextContent("Expired.");
    expect(said()).toBe("The export has expired.");
  });

  it("the boundary's read turns it EXPIRED while focus is on Download: focus goes to the status line, not <body> (N3)", async () => {
    vi.useFakeTimers();
    remember();
    const at = new Date(Date.now() + 5000).toISOString();
    state.reads = [() => READY({ expiresAt: at }), () => wire({ state: "EXPIRED", expiresAt: at })];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    screen.getByRole("button", { name: "Download archive" }).focus();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(statusLine()).toHaveTextContent("Expired.");
    expect(screen.queryByRole("button", { name: "Download archive" })).toBeNull();
    expect(statusLine()).toHaveFocus();
  });

  it("the boundary's read leaves Download where it is when focus is elsewhere", async () => {
    vi.useFakeTimers();
    remember();
    const at = new Date(Date.now() + 5000).toISOString();
    state.reads = [() => READY({ expiresAt: at }), () => wire({ state: "FAILED" })];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    startButton().focus();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(statusLine()).toHaveTextContent("Failed.");
    expect(startButton()).toHaveFocus();
  });

  it("still READY: one more read 60 s later, then none", async () => {
    vi.useFakeTimers();
    remember();
    const at = new Date(Date.now() - 1000).toISOString();
    state.reads = [() => READY({ expiresAt: at })];
    renderExport();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    // Already past on arrival: read at once.
    expect(state.readCount).toBe(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(state.readCount).toBe(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });
    expect(state.readCount).toBe(3);
  });
});

describe("the download (§4.46 «Скачивание», B4)", () => {
  let saved: Blob[] = [];
  beforeEach(() => {
    saved = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      saved.push(blob as Blob);
      return "blob:mock";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  function held() {
    const control: { progress: (n: number) => void; finish: (blob?: Blob) => void; fail: (error: unknown) => void; signal: AbortSignal | undefined } = {
      progress: () => undefined,
      finish: () => undefined,
      fail: () => undefined,
      signal: undefined,
    };
    state.download = (options) =>
      new Promise<Blob>((resolve, reject) => {
        control.signal = options.signal;
        control.progress = (n) => options.onProgress?.(n);
        control.finish = (blob = new Blob(["PK"])) => resolve(blob);
        control.fail = reject;
        options.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    return control;
  }

  async function ready() {
    remember();
    state.reads = [() => READY()];
    const view = renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    return view;
  }

  it("in flight: Download aria-disabled and focused, Cancel beside it, the bytes received; a second press does nothing; saved — said", async () => {
    const control = held();
    await ready();
    const download = screen.getByRole("button", { name: "Download archive" });
    download.focus();
    fireEvent.click(download);
    expect(download).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Cancel the download" })).toBeInTheDocument();
    expect(screen.getByText("Downloading… 0 B of 1.3 MB")).toBeInTheDocument();
    fireEvent.click(download);
    expect(state.downloads).toBe(1);
    await act(async () => control.progress(512_000));
    await waitFor(() => expect(screen.getByText("Downloading… 512 KB of 1.3 MB")).toBeInTheDocument());
    await act(async () => control.finish());
    await waitFor(() => expect(said()).toBe("The archive was downloaded."));
    expect(screen.queryByRole("button", { name: "Cancel the download" })).toBeNull();
    expect(document.querySelector(".company-export-progress")).toBeNull();
    expect(download).toHaveFocus();
    expect(download).not.toHaveAttribute("aria-disabled");
    expect(saved).toHaveLength(1);
  });

  it("Cancel aborts it: focus on Download, «The download was cancelled.»", async () => {
    const control = held();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    const cancel = screen.getByRole("button", { name: "Cancel the download" });
    cancel.focus();
    fireEvent.click(cancel);
    await waitFor(() => expect(said()).toBe("The download was cancelled."));
    expect(control.signal?.aborted).toBe(true);
    expect(screen.getByRole("button", { name: "Download archive" })).toHaveFocus();
    expect(saved).toHaveLength(0);
  });

  it("belongs to the tab: leaving the section neither aborts nor hides it, and the return shows its outcome once", async () => {
    const control = held();
    const view = await ready();
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    view.unmount();
    expect(control.signal?.aborted).toBe(false);
    state.readCount = 0;
    const again = renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    expect(screen.getByRole("button", { name: "Download archive" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Cancel the download" })).toBeInTheDocument();
    again.unmount();
    await act(async () => control.fail(refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 20 })));
    expect(saved).toHaveLength(0);
    const third = renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    expect(await inActions().findByText("Too many downloads just now. Try again in 20 seconds.")).toBeInTheDocument();
    third.unmount();
    renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    expect(inActions().queryByText(/Too many downloads/)).toBeNull();
  });

  it("refused and the follow-up still READY: by the download's code — SCOPE_DENIED's sentence with its id, focus on Download", async () => {
    const control = held();
    await ready();
    state.reads = [
      () => {
        throw refusal(403, "SCOPE_DENIED");
      },
    ];
    state.readCount = 0;
    const download = screen.getByRole("button", { name: "Download archive" });
    download.focus();
    fireEvent.click(download);
    await act(async () => control.fail(refusal(403, "SCOPE_DENIED")));
    const text =
      "Your access in Northwind has changed since this export was made, so it can’t be downloaded. A new export holds what you can open now.";
    expect(await inActions().findByText(text)).toBeInTheDocument();
    expect(said()).toBe(text);
    expect(state.readCount).toBe(1);
    expect(screen.getByRole("button", { name: /Copy request id rid-SCOPE_DENIED/ })).toBeInTheDocument();
    expect(download).toHaveFocus();
  });

  it("refused and the follow-up EXPIRED: the expired line, no note, focus on it, said", async () => {
    const control = held();
    await ready();
    state.reads = [() => wire({ state: "EXPIRED", expiresAt: "2026-11-21T21:04:02Z" })];
    state.readCount = 0;
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    await act(async () => control.fail(refusal(404, "RESOURCE_NOT_FOUND")));
    await waitFor(() => expect(statusLine()).toHaveTextContent("Expired."));
    expect(statusLine()).toHaveFocus();
    expect(said()).toBe("The export has expired.");
    expect(document.querySelector(".company-export-download-failure")).toBeNull();
  });

  it("refused and the follow-up 404: forgotten, «No longer available.», focus on the line, said", async () => {
    const control = held();
    await ready();
    state.reads = [
      () => {
        throw refusal(404, "RESOURCE_NOT_FOUND");
      },
    ];
    state.readCount = 0;
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    await act(async () => control.fail(refusal(404, "RESOURCE_NOT_FOUND")));
    await waitFor(() => expect(statusLine()).toHaveTextContent("No longer available."));
    expect(statusLine()).toHaveFocus();
    expect(said()).toBe("Ladzu no longer has this export.");
    expect(stored()).toBeNull();
  });

  it("a refusal that appears is brought into view, no smooth scroll, focus kept on Download (N1)", async () => {
    const control = held();
    await ready();
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const download = screen.getByRole("button", { name: "Download archive" });
    download.focus();
    fireEvent.click(download);
    scroll.mockClear();
    await act(async () => control.fail(refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 20 })));
    expect(await inActions().findByText("Too many downloads just now. Try again in 20 seconds.")).toBeInTheDocument();
    await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: "nearest" }));
    expect(scroll.mock.contexts).toContain(document.querySelector(".company-export-download-failure"));
    expect(download).toHaveFocus();
  });

  it("Cancel focused when the boundary finds the export gone: focus on the status line, not <body> (N3)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    held();
    remember();
    const at = new Date(Date.now() + 5000).toISOString();
    state.reads = [
      () => READY({ expiresAt: at }),
      () => {
        throw refusal(404, "RESOURCE_NOT_FOUND");
      },
    ];
    renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    const cancel = screen.getByRole("button", { name: "Cancel the download" });
    cancel.focus();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(statusLine()).toHaveTextContent("No longer available.");
    expect(screen.queryByRole("button", { name: "Cancel the download" })).toBeNull();
    expect(statusLine()).toHaveFocus();
  });

  it("the account's boundary drops the download in flight and every outcome no section heard (N2)", async () => {
    const first = held();
    const view = await ready();
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    view.unmount();
    await act(async () => first.fail(refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 20 })));
    // Sign-out, an expired session or another account: `WebSessionClient` forgets every record.
    act(() => forgetAllTenantExportRecords(window.localStorage));
    // The same account back in the same tab hears nothing of the last session's download.
    remember();
    state.readCount = 0;
    const again = renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    await act(async () => undefined);
    expect(inActions().queryByText(/Too many downloads/)).toBeNull();
    expect(said()).toBe("");

    // One in flight is aborted, and its end says nothing — not even «cancelled».
    const second = held();
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    expect(screen.getByRole("button", { name: "Cancel the download" })).toBeInTheDocument();
    act(() => forgetAllTenantExportRecords(window.localStorage));
    expect(second.signal?.aborted).toBe(true);
    await act(async () => undefined);
    expect(screen.queryByRole("button", { name: "Cancel the download" })).toBeNull();
    expect(screen.getByRole("button", { name: "Download archive" })).not.toHaveAttribute("aria-disabled");
    expect(said()).toBe("");
    again.unmount();
    remember();
    renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Ready to download."));
    await act(async () => undefined);
    expect(said()).toBe("");
    expect(saved).toHaveLength(0);
  });

  it("another account in the same tab is never shown the last one's export through a queued outcome (N2)", async () => {
    const control = held();
    const view = await ready();
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    view.unmount();
    state.reads = [() => wire({ state: "EXPIRED", expiresAt: "2026-11-21T21:04:02Z" })];
    // Refused, and its follow-up read finds it EXPIRED — kept for the next section of this company.
    await act(async () => control.fail(refusal(404, "RESOURCE_NOT_FOUND")));
    state.me = "tom";
    renderExport();
    expect(await screen.findByRole("button", { name: "Start export" })).toBeInTheDocument();
    await act(async () => undefined);
    expect(statusLine()).toBeNull();
    expect(document.querySelector(".company-export-block")).toBeNull();
    expect(said()).toBe("");
  });

  it("refused while away and its follow-up read 404'd: the return shows «No longer available.» and says it once (N4a)", async () => {
    const control = held();
    const view = await ready();
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    view.unmount();
    state.reads = [
      () => {
        throw refusal(404, "RESOURCE_NOT_FOUND");
      },
    ];
    state.readCount = 0;
    await act(async () => control.fail(refusal(404, "RESOURCE_NOT_FOUND")));
    expect(stored()).toBeNull();
    renderExport();
    await waitFor(() => expect(statusLine()).toHaveTextContent("No longer available."));
    expect(said()).toBe("Ladzu no longer has this export.");
    expect(startButton()).toHaveTextContent("Start a new export");
  });

  it("a new start while a download is out: the archive's save is still said (N4b)", async () => {
    const control = held();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    state.create = () => wire({ id: E2, state: "QUEUED" });
    state.reads = [() => wire({ id: E2, state: "QUEUED" })];
    state.readCount = 0;
    fireEvent.click(startButton());
    await waitFor(() => expect(statusLine()).toHaveTextContent("Queued."));
    await act(async () => control.finish());
    expect(saved).toHaveLength(1);
    await waitFor(() => expect(said()).toBe("The archive was downloaded."));
  });

  it("a new start while a download is out: that download's refusal is not this page's to say any more (N4)", async () => {
    const control = held();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    state.create = () => wire({ id: E2, state: "QUEUED" });
    state.reads = [() => wire({ id: E2, state: "QUEUED" })];
    state.readCount = 0;
    fireEvent.click(startButton());
    await waitFor(() => expect(statusLine()).toHaveTextContent("Queued."));
    await act(async () => control.fail(refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 20 })));
    await act(async () => undefined);
    expect(said()).toBe("");
    expect(statusLine()).toHaveTextContent("Queued.");
    expect(document.querySelector(".company-export-download-failure")).toBeNull();
  });

  it("a cut body: «didn't finish downloading», with the words; closed content: §4.35's turn — no follow-up read", async () => {
    const control = held();
    await ready();
    state.readCount = 0;
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    await act(async () => control.fail(new TypeError("network error")));
    expect(await inActions().findByText("The archive didn’t finish downloading. Try again.")).toBeInTheDocument();
    expect(screen.getByText("network error")).toBeInTheDocument();
    const second = held();
    fireEvent.click(screen.getByRole("button", { name: "Download archive" }));
    expect(inActions().queryByText(/didn’t finish/)).toBeNull();
    await act(async () => second.fail(refusal(403, "CAPABILITY_DISABLED", ["PLATFORM_BLOCK"])));
    expect(await inActions().findByText("Ladzu has blocked Northwind, so this export can’t be downloaded right now.")).toBeInTheDocument();
    expect(state.readCount).toBe(0);
  });
});
