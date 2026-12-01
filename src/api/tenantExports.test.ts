import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../test/memoryStorage";
import { apiErrorFacts } from "./errors";
import {
  ForeignExportAnswerError,
  TENANT_EXPORT_KEY_PREFIX,
  eitherSignal,
  forgetAllTenantExportRecords,
  forgetTenantExportRecord,
  isExportId,
  isKnownExportState,
  ofExport,
  onTenantExportRecordsForgotten,
  readTenantExportRecord,
  tenantExportKey,
  toExport,
  untilAborted,
  writeTenantExportRecord,
} from "./tenantExports";

/*
 * The export's wire and the browser's memory of it (TAS-505, DESIGN.md §4.46,
 * api-contract-guard rulings 3, 7 and 8).
 */

const ID = "6f1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c";
const NW = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b01";

describe("toExport (ruling 8)", () => {
  it("keeps the blueprint's fields — and never `downloadPath`", () => {
    const answer = toExport({
      id: ID,
      tenantId: NW,
      state: "READY",
      createdAt: "2026-11-20T21:04:00Z",
      expiresAt: "2026-11-21T21:04:02Z",
      sizeBytes: "1234567",
      downloadPath: `/api/v1/tenants/${NW}/exports/${ID}/content`,
    });
    expect(answer).toEqual({
      id: ID,
      tenantId: NW,
      state: "READY",
      createdAt: "2026-11-20T21:04:00Z",
      expiresAt: "2026-11-21T21:04:02Z",
      sizeBytes: "1234567",
    });
    expect(answer).not.toHaveProperty("downloadPath");
  });

  it("keeps a state outside the dictionary as its string, and knows the five", () => {
    expect(toExport({ id: ID, state: "ARCHIVING", createdAt: "2026-11-20T21:04:00Z" })?.state).toBe("ARCHIVING");
    for (const state of ["QUEUED", "RUNNING", "READY", "FAILED", "EXPIRED"]) expect(isKnownExportState(state), state).toBe(true);
    expect(isKnownExportState("ARCHIVING")).toBe(false);
  });

  it("drops a sizeBytes that is not the shared decimal — never a Number", () => {
    for (const sizeBytes of [1234, "01", "-1", "1.5", "12345678901234567890", "", " 12"]) {
      expect(toExport({ id: ID, state: "READY", sizeBytes })?.sizeBytes, String(sizeBytes)).toBeNull();
    }
    expect(toExport({ id: ID, state: "READY", sizeBytes: "0" })?.sizeBytes).toBe("0");
    expect(toExport({ id: ID, state: "READY", sizeBytes: "9999999999999999999" })?.sizeBytes).toBe("9999999999999999999");
  });

  it("reads instants by the shared rule: unreadable or absent is null", () => {
    expect(toExport({ id: ID, state: "QUEUED", createdAt: "yesterday", expiresAt: 5 })).toMatchObject({ createdAt: null, expiresAt: null });
    expect(toExport({ id: ID, state: "QUEUED" })).toMatchObject({ tenantId: null, createdAt: null, expiresAt: null, sizeBytes: null });
  });

  it("is no export without an id or a state — or with an id that is not a UUID", () => {
    expect(toExport({ state: "READY" })).toBeNull();
    expect(toExport({ id: "", state: "READY" })).toBeNull();
    expect(toExport({ id: "export-1", state: "READY" })).toBeNull();
    expect(toExport({ id: ID.toUpperCase(), state: "READY" })?.id).toBe(ID.toUpperCase());
    expect(toExport({ id: ID })).toBeNull();
    expect(toExport(null)).toBeNull();
    expect(toExport("READY")).toBeNull();
  });
});

describe("the foreign answer (ruling 7)", () => {
  it("an answer about another export is a failed read with no facts of a server", () => {
    const answer = toExport({ id: ID, state: "READY" });
    if (answer === null) throw new Error("an export");
    expect(ofExport(answer, ID)).toBe(answer);
    const error = (() => {
      try {
        ofExport(answer, "7a1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c");
      } catch (caught) {
        return caught;
      }
      return null;
    })();
    expect(error).toBeInstanceOf(ForeignExportAnswerError);
    expect(apiErrorFacts(error)).toEqual({ message: null, requestId: null, status: null, code: null, details: null });
  });

  it("an export id is a UUID, in any case", () => {
    expect(isExportId(ID)).toBe(true);
    expect(isExportId(ID.toUpperCase())).toBe(true);
    expect(isExportId("export-1")).toBe(false);
  });
});

describe("the record (ruling 3, §4.46 «Память»)", () => {
  it("is one key per company, `taska.tenantExport.v1:{tenantId}`, `{v, userId, exportId, includeAttachments}`", () => {
    const storage = new MemoryStorage();
    writeTenantExportRecord(storage, NW, { userId: "anna", exportId: ID, includeAttachments: true });
    expect(tenantExportKey(NW)).toBe(`taska.tenantExport.v1:${NW}`);
    expect(JSON.parse(storage.getItem(`taska.tenantExport.v1:${NW}`) ?? "null")).toEqual({
      v: 1,
      userId: "anna",
      exportId: ID,
      includeAttachments: true,
    });
    expect(readTenantExportRecord(storage, NW, "anna")).toEqual({ v: 1, userId: "anna", exportId: ID, includeAttachments: true });
  });

  it("is read only by the account that wrote it: another's is removed unread", () => {
    const storage = new MemoryStorage();
    writeTenantExportRecord(storage, NW, { userId: "anna", exportId: ID, includeAttachments: false });
    expect(readTenantExportRecord(storage, NW, "tom")).toBeNull();
    expect(storage.getItem(tenantExportKey(NW))).toBeNull();
  });

  it("a record this build cannot read is no record, and goes", () => {
    const storage = new MemoryStorage();
    for (const raw of ["{", JSON.stringify({ v: 2, userId: "anna", exportId: ID, includeAttachments: false }), JSON.stringify({ v: 1, userId: "anna", exportId: ID })]) {
      storage.setItem(tenantExportKey(NW), raw);
      expect(readTenantExportRecord(storage, NW, "anna"), raw).toBeNull();
      expect(storage.getItem(tenantExportKey(NW))).toBeNull();
    }
  });

  it("a record whose exportId is not a UUID is no record, and goes — read, it would 400 for ever", () => {
    const storage = new MemoryStorage();
    for (const exportId of ["not-a-uuid", `${ID}x`, "../content"]) {
      storage.setItem(tenantExportKey(NW), JSON.stringify({ v: 1, userId: "anna", exportId, includeAttachments: false }));
      expect(readTenantExportRecord(storage, NW, "anna"), exportId).toBeNull();
      expect(storage.getItem(tenantExportKey(NW))).toBeNull();
    }
    // Any case is still a UUID.
    storage.setItem(tenantExportKey(NW), JSON.stringify({ v: 1, userId: "anna", exportId: ID.toUpperCase(), includeAttachments: false }));
    expect(readTenantExportRecord(storage, NW, "anna")?.exportId).toBe(ID.toUpperCase());
  });

  it("forgetting all tells the account's boundary — also when the storage refuses; an unsubscribed listener hears nothing", () => {
    const storage = new MemoryStorage();
    let heard = 0;
    const stop = onTenantExportRecordsForgotten(() => {
      heard += 1;
    });
    writeTenantExportRecord(storage, NW, { userId: "anna", exportId: ID, includeAttachments: false });
    forgetAllTenantExportRecords(storage);
    expect(heard).toBe(1);
    expect(storage.getItem(tenantExportKey(NW))).toBeNull();
    // Forgetting one company is not the boundary.
    forgetTenantExportRecord(storage, NW);
    expect(heard).toBe(1);
    const refusing = {
      get length(): number {
        throw new Error("denied");
      },
    } as Storage;
    forgetAllTenantExportRecords(refusing);
    expect(heard).toBe(2);
    stop();
    forgetAllTenantExportRecords(storage);
    expect(heard).toBe(2);
  });

  it("the next write replaces it; forgetting one company leaves the others; forgetting all leaves other keys", () => {
    const storage = new MemoryStorage();
    const GX = "0b6f3c1e-4a2d-4e8b-9c7f-1d2e3f4a5b02";
    writeTenantExportRecord(storage, NW, { userId: "anna", exportId: ID, includeAttachments: false });
    writeTenantExportRecord(storage, NW, { userId: "anna", exportId: "7a1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c", includeAttachments: true });
    writeTenantExportRecord(storage, GX, { userId: "anna", exportId: ID, includeAttachments: false });
    storage.setItem("taska.lastCompany", "{}");
    expect(readTenantExportRecord(storage, NW, "anna")?.exportId).toBe("7a1b8c2a-3d4e-4f5a-8b6c-7d8e9f0a1b2c");
    forgetTenantExportRecord(storage, NW);
    expect(storage.keys()).toEqual(["taska.lastCompany", `${TENANT_EXPORT_KEY_PREFIX}${GX}`]);
    writeTenantExportRecord(storage, NW, { userId: "anna", exportId: ID, includeAttachments: false });
    forgetAllTenantExportRecords(storage);
    expect(storage.keys()).toEqual(["taska.lastCompany"]);
  });

  it("a storage that refuses is never a throw", () => {
    const refusing = {
      get length(): number {
        throw new Error("denied");
      },
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
      key: () => null,
      clear: () => undefined,
    } as Storage;
    expect(() => writeTenantExportRecord(refusing, NW, { userId: "anna", exportId: ID, includeAttachments: false })).not.toThrow();
    expect(readTenantExportRecord(refusing, NW, "anna")).toBeNull();
    expect(() => forgetTenantExportRecord(refusing, NW)).not.toThrow();
    expect(() => forgetAllTenantExportRecords(refusing)).not.toThrow();
  });
});

describe("the download's abort", () => {
  it("either signal aborts the joined one", () => {
    const epoch = new AbortController();
    const cancel = new AbortController();
    const joined = eitherSignal(epoch.signal, cancel.signal);
    expect(joined.aborted).toBe(false);
    cancel.abort();
    expect(joined.aborted).toBe(true);
    const other = new AbortController();
    const second = eitherSignal(other.signal, new AbortController().signal);
    other.abort();
    expect(second.aborted).toBe(true);
    expect(eitherSignal(epoch.signal, undefined)).toBe(epoch.signal);
  });

  it("an abort rejects at once with fetch's AbortError, whatever the promise does after", async () => {
    const controller = new AbortController();
    const never = new Promise<Blob>(() => {});
    const raced = untilAborted(never, controller.signal);
    controller.abort();
    await expect(raced).rejects.toMatchObject({ name: "AbortError" });
    expect(apiErrorFacts(await raced.catch((error: unknown) => error)).status).toBeNull();
    await expect(untilAborted(Promise.resolve("done"), new AbortController().signal)).resolves.toBe("done");
  });
});
