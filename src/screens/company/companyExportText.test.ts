import { describe, expect, it } from "vitest";
import { WorkspaceClosedError } from "../../api/errors";
import { ForeignCompanyAnswerError } from "../../api/tenants";
import { ForeignExportAnswerError } from "../../api/tenantExports";
import {
  EXPORT_NOTE,
  GONE_WORDS,
  downloadRefusal,
  downloadingText,
  exportFileName,
  exportLeadText,
  isUnderWay,
  outcomeStatus,
  readRefusal,
  startRefusal,
  statusWords,
  undecidedDownloadNote,
  exportStartWithheld,
} from "./companyExportText";

/*
 * Company › Export's words (TAS-505, DESIGN.md §4.46) and the reading of a
 * refusal — by `reasons` first, then the code (api-contract-guard B5, ruling 5).
 */

/** A refusal shaped as both implementations throw one. */
const refusal = (status: number, code: string, reasons: string[] = [], extra: Record<string, unknown> = {}) =>
  Object.assign(new Error("the server's words"), { status, code, requestId: `rid-${code}`, details: null, reasons, ...extra });
const lost = Object.assign(new TypeError("Failed to fetch"), {});
const NOW = new Date("2026-11-20T12:00:00Z");

describe("the lead and the note", () => {
  it("one lead for every role, the company named — «this company» without a name", () => {
    expect(exportLeadText("Northwind")).toBe(
      "A copy of Northwind’s work to download: the projects you can open and their issues, as JSON files in a ZIP archive. Admins get every project. Invoices, payment details, passwords and access tokens are never in it.",
    );
    expect(exportLeadText(null)).toMatch(/^A copy of this company’s work to download:/);
    expect(EXPORT_NOTE).toBe("Only the last export you started in this browser is shown here.");
  });
});

describe("the status line (§4.46 «Состояния»)", () => {
  const line = (words: ReturnType<typeof statusWords>) => `${words.fact}${words.before}${words.deadline ?? ""}${words.after}`;

  it("words each state; READY and an unknown code are the fact alone", () => {
    expect(line(statusWords({ state: "QUEUED", expiresAt: null }))).toBe(
      "Queued. It starts shortly. You can leave this page; the export carries on and shows here when it’s ready.",
    );
    expect(line(statusWords({ state: "RUNNING", expiresAt: null }))).toBe(
      "Being prepared. For a large company this can take a while. You can leave this page; the export carries on and shows here when it’s ready.",
    );
    expect(line(statusWords({ state: "READY", expiresAt: "2026-11-21T12:00:00Z" }))).toBe("Ready to download.");
    expect(line(statusWords({ state: "FAILED", expiresAt: null }))).toBe("Failed. Taska couldn’t prepare this export.");
    expect(line(statusWords({ state: "ARCHIVING", expiresAt: null }))).toBe("ARCHIVING");
    expect(line(GONE_WORDS)).toBe("No longer available. Taska no longer has the last export you started here.");
  });

  it("EXPIRED names the date it could be downloaded until, as a §4.37 date — or nothing without one", () => {
    const words = statusWords({ state: "EXPIRED", expiresAt: "2026-11-21T12:00:00Z" }, NOW);
    expect(words.fact).toBe("Expired.");
    expect(words.before).toBe(" It could be downloaded until ");
    expect(words.deadline).toMatch(/^Nov 2[01], \d\d:\d\d$/);
    expect(words.after).toBe(".");
    expect(line(statusWords({ state: "EXPIRED", expiresAt: null }))).toBe("Expired.");
  });

  it("only QUEUED and RUNNING are polled", () => {
    expect(["QUEUED", "RUNNING", "READY", "FAILED", "EXPIRED", "ARCHIVING"].filter(isUnderWay)).toEqual(["QUEUED", "RUNNING"]);
  });

  it("announces only outcomes", () => {
    expect(outcomeStatus({ state: "READY", expiresAt: "2026-11-21T12:00:00Z" }, NOW)).toMatch(/^The export is ready to download until Nov 2[01], \d\d:\d\d\.$/);
    expect(outcomeStatus({ state: "READY", expiresAt: null })).toBe("The export is ready to download.");
    expect(outcomeStatus({ state: "FAILED", expiresAt: null })).toBe("The export failed. You can start a new one.");
    expect(outcomeStatus({ state: "EXPIRED", expiresAt: null })).toBe("The export has expired.");
    expect(outcomeStatus({ state: "RUNNING", expiresAt: null })).toBeNull();
  });

  it("the progress line is the bytes received, and the export's size when it came", () => {
    expect(downloadingText(512_000, "1250000")).toBe("Downloading… 512 KB of 1.3 MB");
    expect(downloadingText(0, null)).toBe("Downloading… 0 B");
  });
});

describe("a start's refusal (§4.46 «Старт»)", () => {
  it("reads the reasons before the code: a closed company, whatever the code", () => {
    expect(startRefusal(refusal(403, "READ_ONLY", ["OWNER_PAUSE"]), "Initech", false)?.text).toBe(
      "Initech is paused, so its work can’t be exported right now.",
    );
    expect(startRefusal(refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"]), "Initech", false)?.text).toBe(
      "Initech is paused, so its work can’t be exported right now.",
    );
    expect(startRefusal(refusal(403, "CAPABILITY_DISABLED", ["PLATFORM_BLOCK", "OWNER_PAUSE"]), "Hooli", false)?.text).toBe(
      "Taska has blocked Hooli, so its work can’t be exported right now.",
    );
    expect(startRefusal(refusal(403, "CAPABILITY_DISABLED", ["PENDING_FIRST_PAYMENT"]), "Stark", false)?.text).toBe(
      "Stark hasn’t opened yet, so its work can’t be exported.",
    );
    expect(startRefusal(refusal(409, "PAYMENT_PENDING"), null, false)?.text).toBe("This company hasn’t opened yet, so its work can’t be exported.");
  });

  it("exports switched off without a flag named: the same sentence (§4.59 R11), and the ready one's when one is shown — nothing kept, nothing waited for", () => {
    const off = refusal(403, "CAPABILITY_DISABLED");
    expect(startRefusal(off, "Northwind", false)).toEqual({
      text: "Exports are turned off for this company.",
      words: null,
      requestId: "rid-CAPABILITY_DISABLED",
      keepKey: false,
      waitSeconds: null,
    });
    expect(startRefusal(off, "Northwind", true)?.text).toBe(
      "Exports are turned off for this company. The ready one can still be downloaded until it expires.",
    );
  });

  it("Start export follows export.create (§4.59 R11): allowed or not carried — the button; otherwise why", () => {
    const element = (allowed: boolean, denialCodes: string[] = [], restrictions: string[] = []) => ({
      action: "export.create",
      allowed,
      denialCodes,
      restrictions,
      disabledFlags: denialCodes.includes("CAPABILITY_DISABLED") ? ["EXPORT"] : [],
    });
    expect(exportStartWithheld(null, "Northwind")).toBeNull();
    expect(exportStartWithheld(element(true), "Northwind")).toBeNull();
    expect(exportStartWithheld(element(false, ["CAPABILITY_DISABLED"]), "Northwind")).toBe("Exports are turned off for this company.");
    expect(exportStartWithheld(element(false, ["SCOPE_DENIED"], ["OWNER_PAUSE"]), "Northwind")).toBe(
      "Northwind is paused, so its work can’t be exported right now.",
    );
    // tenant-service names no restriction on this element: the company's own stand in.
    expect(exportStartWithheld(element(false, ["SCOPE_DENIED"]), "Hooli", ["PLATFORM_BLOCK"])).toBe(
      "Taska has blocked Hooli, so its work can’t be exported right now.",
    );
    expect(exportStartWithheld(element(false, ["SCOPE_DENIED"]), "Northwind")).toBe("You can’t start an export in Northwind.");
  });

  it("EXPORT among disabledFlags: «Exports are turned off for this company.» (TAS-592, §4.59 R11)", () => {
    const off = Object.assign(refusal(403, "CAPABILITY_DISABLED"), { details: { code: "CAPABILITY_DISABLED", disabledFlags: "AVATAR_UPLOAD, EXPORT" } });
    expect(startRefusal(off, "Northwind", false)?.text).toBe("Exports are turned off for this company.");
    expect(startRefusal(off, "Northwind", true)?.text).toBe(
      "Exports are turned off for this company. The ready one can still be downloaded until it expires.",
    );
  });

  it("SCOPE_DENIED never says «only admins»; INVALID_STATE has its own sentence", () => {
    expect(startRefusal(refusal(403, "SCOPE_DENIED"), "Northwind", false)?.text).toBe("You can’t start an export in Northwind.");
    expect(startRefusal(refusal(409, "INVALID_STATE"), "Northwind", false)?.text).toBe("An export can’t be started right now.");
  });

  it("a 429 waits, its key spent; without Retry-After it says «later»", () => {
    expect(startRefusal(refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 30 }), null, false)).toMatchObject({
      text: "Too many exports were started just now. Try again in 30 seconds.",
      keepKey: false,
      waitSeconds: 30,
    });
    expect(startRefusal(refusal(429, "RATE_LIMITED"), null, false)).toMatchObject({
      text: "Too many exports were started just now. Try again later.",
      waitSeconds: null,
    });
  });

  it("no answer keeps the key for the next press, with the server's words", () => {
    for (const error of [lost, refusal(503, "DEPENDENCY_UNAVAILABLE"), refusal(408, "UNKNOWN"), new ForeignCompanyAnswerError()]) {
      expect(startRefusal(error, null, false)).toMatchObject({
        text: "Taska couldn’t confirm the export was started. Try again — it won’t start a second one.",
        keepKey: true,
      });
    }
    expect(startRefusal(lost, null, false)?.words).toBe("Failed to fetch");
  });

  it("the rest is «not started» — the server's words only for a code outside the dictionary, never a 422", () => {
    expect(startRefusal(refusal(409, "IDEMPOTENCY_CONFLICT"), null, false)).toMatchObject({ text: "The export was not started.", words: null, keepKey: false });
    expect(startRefusal(refusal(400, "VALIDATION_FAILED"), null, false)?.words).toBeNull();
    expect(startRefusal(refusal(403, "READ_ONLY", ["PAYMENT_EXPIRED"]), null, false)).toMatchObject({ text: "The export was not started.", words: null });
    expect(startRefusal(refusal(400, "SOMETHING_NEW"), null, false)?.words).toBe("the server's words");
    expect(startRefusal(refusal(422, "SOMETHING_NEW"), null, false)?.words).toBeNull();
  });

  it("the shell's refusals say nothing here", () => {
    expect(startRefusal(new WorkspaceClosedError(), null, false)).toBeNull();
    expect(startRefusal(refusal(403, "MEMBERSHIP_INACTIVE"), null, false)).toBeNull();
    expect(startRefusal(refusal(404, "TENANT_NOT_FOUND"), null, false)).toBeNull();
  });
});

describe("a read's refusal (§4.46 table, ruling 5)", () => {
  it("404 RESOURCE_NOT_FOUND — or a 404 without a closing code — is gone", () => {
    expect(readRefusal(refusal(404, "RESOURCE_NOT_FOUND"), null).kind).toBe("gone");
    expect(readRefusal(refusal(404, "NOT_FOUND"), null).kind).toBe("gone");
    expect(readRefusal(refusal(404, "TENANT_NOT_FOUND"), null).kind).toBe("shell");
  });

  it("closed content and a company never opened: the turn, so this export can't be shown", () => {
    expect(readRefusal(refusal(403, "CAPABILITY_DISABLED", ["OWNER_PAUSE"]), "Initech")).toMatchObject({
      kind: "closed",
      note: { text: "Initech is paused, so this export can’t be shown right now.", requestId: "rid-CAPABILITY_DISABLED" },
    });
    expect(readRefusal(refusal(403, "CAPABILITY_DISABLED", ["PENDING_FIRST_PAYMENT"]), "Stark")).toMatchObject({
      kind: "closed",
      note: { text: "Stark hasn’t opened yet, so this export can’t be shown right now." },
    });
  });

  it("any other 403 is no longer the reader's", () => {
    expect(readRefusal(refusal(403, "SCOPE_DENIED"), null)).toMatchObject({ kind: "denied", note: { text: "This export is no longer available to you." } });
    expect(readRefusal(refusal(403, "READ_ONLY", ["PAYMENT_EXPIRED"]), null).kind).toBe("denied");
  });

  it("a 429 waits; no answer, 5xx and a foreign answer failed; another 4xx stops", () => {
    expect(readRefusal(refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 7 }), null)).toMatchObject({ kind: "wait", seconds: 7 });
    for (const error of [lost, refusal(500, "UNKNOWN"), new ForeignExportAnswerError(), new ForeignCompanyAnswerError(), new Error("The answer held no export.")]) {
      expect(readRefusal(error, null)).toMatchObject({ kind: "failed", note: { text: "This export’s state could not be loaded." } });
    }
    expect(readRefusal(refusal(400, "VALIDATION_FAILED"), null).kind).toBe("stopped");
    expect(readRefusal(new WorkspaceClosedError(), null).kind).toBe("shell");
  });
});

describe("a download's refusal (§4.46 «Отказ скачивания»)", () => {
  it("closed content says so at once, with no follow-up read", () => {
    expect(downloadRefusal(refusal(403, "CAPABILITY_DISABLED", ["PLATFORM_BLOCK"]), "Hooli")).toEqual({
      kind: "note",
      note: { text: "Taska has blocked Hooli, so this export can’t be downloaded right now.", words: null, requestId: "rid-CAPABILITY_DISABLED" },
    });
  });

  it("a 429, a cut body and the rest have their sentences", () => {
    expect(downloadRefusal(refusal(429, "RATE_LIMITED", [], { retryAfterSeconds: 120 }), null)).toMatchObject({
      note: { text: "Too many downloads just now. Try again in 2 minutes." },
    });
    expect(downloadRefusal(new TypeError("network error"), null)).toMatchObject({
      note: { text: "The archive didn’t finish downloading. Try again.", words: "network error", requestId: null },
    });
    expect(downloadRefusal(refusal(400, "VALIDATION_FAILED"), null)).toMatchObject({ note: { text: "The archive was not downloaded." } });
  });

  it("another 403 or a 404 is decided by one more read", () => {
    for (const error of [refusal(403, "SCOPE_DENIED"), refusal(403, "CAPABILITY_DISABLED"), refusal(404, "RESOURCE_NOT_FOUND")]) {
      expect(downloadRefusal(error, null).kind).toBe("decide");
    }
    expect(downloadRefusal(new WorkspaceClosedError(), null).kind).toBe("shell");
  });

  it("still READY after it: by the download's code, with its request id", () => {
    expect(undecidedDownloadNote(refusal(403, "SCOPE_DENIED"), "Northwind")).toEqual({
      text: "Your access in Northwind has changed since this export was made, so it can’t be downloaded. A new export holds what you can open now.",
      words: null,
      requestId: "rid-SCOPE_DENIED",
    });
    expect(undecidedDownloadNote(refusal(403, "CAPABILITY_DISABLED"), null).text).toBe("This export can’t be downloaded right now.");
    expect(undecidedDownloadNote(refusal(404, "RESOURCE_NOT_FOUND"), null).text).toBe("The archive was not downloaded.");
  });
});

describe("the saved file's name (ruling 4)", () => {
  it("«{Company} export {UTC date of createdAt}.zip»", () => {
    expect(exportFileName("Northwind", "2026-11-20T23:30:00-03:00")).toBe("Northwind export 2026-11-21.zip");
    expect(exportFileName(null, "2026-11-20T21:04:00Z")).toBe("Taska export 2026-11-20.zip");
    expect(exportFileName("Northwind", null)).toBe("Northwind export.zip");
  });

  it("anything but letters, digits, a space, «.», «-» and «_» is «-»; at most 80 characters", () => {
    expect(exportFileName("Acme/Co: R&D «Ünïcode» 3", "2026-11-20T21:04:00Z")).toBe("Acme-Co- R-D -Ünïcode- 3 export 2026-11-20.zip");
    expect(exportFileName("a\u0000b\nc", "2026-11-20T21:04:00Z")).toBe("a-b-c export 2026-11-20.zip");
    const long = exportFileName("Consolidated Intercontinental Widget Manufacturing and Logistics Holdings of Northern Europe", "2026-11-20T21:04:00Z");
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long).toMatch(/^Consolidated Intercontinental .* export 2026-11-20\.zip$/);
  });
});
