import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { taskaApi } from "../../api/client";
import type { Export } from "../../api/tenantExports";
import { newIdempotencyKey } from "../../api/tenantCreation";
import { ApiNotice } from "../../components/ApiNotice";
import { ErrorNote } from "../../components/ErrorNote";
import { capabilityOf } from "../../api/billing";
import { useCompanyName } from "../../hooks/useCompanies";
import { companyDurationsOptions } from "./companyBilling";
import { useCompanyAddress } from "../../lib/companyAddress";
import { ME_QUERY_KEY } from "../../lib/ownAvatarLink";
import { formatBytes } from "../../lib/plans";
import { MAX_TIMER_MS } from "./companyPlan";
import { POLL_LIMIT_MS, formatDeadline, pollDelay } from "../companySetupText";
import {
  ATTACHMENTS_DESCRIPTION,
  ATTACHMENTS_LABEL,
  AVAILABLE_NOTE,
  CANCELLED_STATUS,
  DOWNLOADED_STATUS,
  EXPIRED_STATUS,
  EXPORT_LOADING_TEXT,
  EXPORT_NOTE,
  GONE_STATUS,
  GONE_WORDS,
  REFRESH_FAILED_TEXT,
  REPLACE_TEXT,
  attachmentsWord,
  downloadingText,
  downloadRefusal,
  exportFileName,
  exportLeadText,
  isUnderWay,
  outcomeStatus,
  readRefusal,
  startRefusal,
  statusWords,
  undecidedDownloadNote,
  type RefusalNote,
  type StatusWords,
  exportStartWithheld,
} from "./companyExportText";
import {
  cancelExportDownload,
  forgetExportIfCurrent,
  onExportDownloadSettled,
  rememberedExport,
  startCompanyExport,
  startExportDownload,
  useCreatingExport,
  useExportDownload,
  type SettledDownload,
} from "./companyExportTab";

/**
 * Company › Export (TAS-505, DESIGN.md §4.46, §5.10) — the B2B build only: a
 * copy of the company's work to download, started by any member of any role
 * (no role gate: D168/D169 and the access matrix; ask A150), on the B2B
 * blueprint's three routes on the mock (docs/ai/API-DIVERGENCE.md «TAS-505»).
 *
 * - **Only what this browser started** (art-director B1, api-contract-guard
 *   B3): the blueprint lists no exports, so the section shows the one export
 *   whose id this browser remembers and never says there are none.
 * - **The start follows `export.create`** (TAS-592, §4.59 R11): refused — no
 *   checkbox and no button, and the reason the element itself gives. Allowed,
 *   or not read, the create's refusal decides — read by its `reasons`, then
 *   its code (B5).
 * - **Only the server's numbers**: no progress but the bytes the client
 *   really receives (art-director B3); the expiry is never computed — the
 *   section reads again at `expiresAt` (ask A153).
 * - **The download belongs to the tab** (B4, `companyExportTab`): leaving the
 *   section neither aborts nor hides it.
 */
export function CompanyExportSection() {
  const address = useCompanyAddress();
  if (address?.companyId == null) return null;
  return <CompanyExport companyId={address.companyId} key={address.companyId} />;
}

const heading = () => document.querySelector<HTMLElement>(".settings-area .area-section-title");

/** Focus on a programmatic target, its ring only when `ring` (§7) — an engine without the option decides for itself. */
function focusTarget(node: HTMLElement | null, ring: boolean) {
  if (!node) return;
  try {
    node.focus({ focusVisible: ring } as FocusOptions);
  } catch {
    node.focus();
  }
}

/** What the export block shows. */
type Phase =
  /** `["me"]` has not answered: whose record to read is not known yet. */
  | { kind: "waiting" }
  /** Nothing remembered: no block, no read. */
  | { kind: "none" }
  /** The first read is out. */
  | { kind: "loading" }
  | { kind: "shown"; export: Export }
  /** A 404 forgot the record; the line lives until the reader leaves (art-director B1). */
  | { kind: "gone" }
  /** The first read was refused — its notice in place of the status line. */
  | { kind: "refused"; reading: "closed" | "denied" | "failed"; error: unknown; note: RefusalNote; at: number; waitSeconds: number | null };

/** The place under the status line (§4.46): a poll's or a check's refusal, and «Check again». */
type Slot =
  | null
  | { kind: "check" }
  | { kind: "stale"; note: RefusalNote; at: number }
  | { kind: "closed"; error: unknown; note: RefusalNote; at: number }
  | { kind: "denied"; error: unknown; note: RefusalNote; at: number };

interface Remembered {
  exportId: string;
  includeAttachments: boolean;
}

type ReadResult = { ok: true; export: Export } | { ok: false; error: unknown };

/** How a first read ended: drawn, gone, one of the three notices, or nothing to say (the shell's). */
type FirstReadOutcome = "answered" | "gone" | "closed" | "denied" | "failed" | "shell";

/** A refusal drawn by an `ErrorNote`, remounted by `at` when the same refusal comes again. */
type Note = RefusalNote & { at: number };

/** The poll's three failures in a row (§4.46 «Опрос»). */
const POLL_FAILURES = 3;
/** The boundary's second read (§4.46 «READY на открытой странице»). */
const BOUNDARY_AGAIN_MS = 60_000;

/**
 * A `Retry-After` as a timer's delay — no longer than a timer can wait: past
 * `MAX_TIMER_MS` the engine fires it at once, and a wait would become a loop.
 */
const waitMs = (seconds: number) => Math.min(MAX_TIMER_MS, Math.max(0, seconds * 1000));

/** Whether the start block is drawn (§4.46 «Состояния»): also under a running export while a 403 stands under its line. */
function startDrawn(phase: Phase, slot: Slot): boolean {
  switch (phase.kind) {
    case "none":
    case "gone":
      return true;
    case "refused":
      return phase.reading === "denied";
    case "shown":
      return !isUnderWay(phase.export.state) || slot?.kind === "denied";
    default:
      return false;
  }
}

function CompanyExport({ companyId }: { companyId: string }) {
  const company = useCompanyName(companyId);
  // TAS-592 (§4.59 R11): Start export follows the company's `export.create`, read as Billing reads its
  // durations; until it answers, or when it cannot be read, the button stays and the server decides.
  const capabilities = useQuery(companyDurationsOptions(companyId));
  const withheldNow = exportStartWithheld(capabilityOf(capabilities.data, "export.create"), company);
  /** The reason as drawn: one layout effect behind `withheldNow`, so the controls it takes away are still there to say whether focus is on one. */
  const [startWithheld, setStartWithheld] = useState(withheldNow);
  const me = useQuery({ queryKey: ME_QUERY_KEY, queryFn: () => taskaApi.getCurrentUser() });
  const meId = me.data?.id ?? null;
  const meSettled = me.isSuccess || me.isError;
  const descriptionId = useId();
  const titleId = useId();

  const [phase, setPhaseState] = useState<Phase>({ kind: "waiting" });
  const [record, setRecord] = useState<Remembered | null>(null);
  const [slot, setSlot] = useState<Slot>(null);
  const [poll, setPoll] = useState<{ exportId: string; run: number } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [checking, setChecking] = useState(false);
  const [choice, setChoice] = useState<boolean | null>(null);
  const [startNote, setStartNote] = useState<Note | null>(null);
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  /** The download's refusal, for the export it was of — drawn only while that export is shown. */
  const [downloadNote, setDownloadNote] = useState<(Note & { exportId: string }) | null>(null);
  const [said, setSaid] = useState<{ text: string; seq: number } | null>(null);
  /** Bumped to move focus after the commit that draws its target. */
  const [focusStatus, setFocusStatus] = useState(0);
  const [focusHeading, setFocusHeading] = useState(0);
  const [focusDownload, setFocusDownload] = useState(0);

  const creating = useCreatingExport(companyId);
  const shown = phase.kind === "shown" ? phase.export : null;
  const download = useExportDownload(companyId, shown?.state === "READY" ? shown.id : null);
  const inFlight = download !== null;

  const mounted = useRef(false);
  /** The export the section follows; an answer about any other is dropped. */
  const following = useRef<string | null>(null);
  /** The export as last drawn — what a background read is compared with. */
  const lastShown = useRef<Export | null>(null);
  /**
   * The export being read: one read of it at a time across the poll, «Check
   * again», the boundary and a return to the tab. Per export, so a read of the
   * one followed before never holds off the one followed now (B1: a start
   * that lands during the arrival's read of the previous export).
   */
  const reading = useRef<string | null>(null);
  /** The press whose answer never came: its key and body, re-sent until the checkbox is touched (ruling 6). */
  const unanswered = useRef<{ key: string; includeAttachments: boolean } | null>(null);
  /** This section's own start is out — another's (before a remount) is picked up from the record when it ends. */
  const ownStart = useRef(false);
  /** Focus was on Cancel: when it goes, focus goes to Download (§4.46). */
  const cancelFocused = useRef(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const downloadRef = useRef<HTMLButtonElement>(null);
  const checkRef = useRef<HTMLButtonElement>(null);
  /** READY's row — Download, and Cancel in flight. */
  const actionsRef = useRef<HTMLDivElement>(null);
  /** The start block — the checkbox, Start, the id of its refusal. */
  const startRef = useRef<HTMLDivElement>(null);
  /** A refused first read's notice (its id) and «Try again». */
  const refusalRef = useRef<HTMLDivElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const startFailureRef = useRef<HTMLDivElement>(null);
  const downloadFailureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /**
   * The company's name for the sentences of a read nobody pressed for: through a
   * ref, so the list answering mid-poll does not restart the poll or re-arm the
   * boundary.
   */
  const companyName = useRef(company);
  useEffect(() => {
    companyName.current = company;
  });

  const say = useCallback((text: string) => setSaid((current) => ({ text, seq: (current?.seq ?? 0) + 1 })), []);
  const setPhase = useCallback((next: Phase) => {
    // A change that takes away the control focus is on would drop focus to
    // <body>: it goes to the status line instead, or to the heading when the
    // next phase has none (§4.46 «Фокус, когда контрол уходит в фоне») —
    // READY's row on a background EXPIRED, FAILED or 404 (N3, Cancel's claim
    // on Download with it), the start block when a start picked up after a
    // remount lands (B2), the read's refusal when the read after its wait
    // answers (N6). Of the refusal only «Try again» outlives a refusal anew:
    // its notice is drawn again by `at`. Every answer drawn clears the slot
    // (`follow`), so the start is the table's without one.
    const active = document.activeElement;
    const loses = (block: HTMLElement | null, kept: boolean) => !kept && active !== null && block?.contains(active) === true;
    if (
      loses(actionsRef.current, next.kind === "shown" && next.export.state === "READY") ||
      loses(startRef.current, startDrawn(next, null)) ||
      loses(refusalRef.current, next.kind === "refused" && next.reading === "failed" && active === retryRef.current)
    ) {
      cancelFocused.current = false;
      setFocusStatus((value) => value + 1);
    }
    lastShown.current = next.kind === "shown" ? next.export : null;
    setPhaseState(next);
  }, []);

  // The start withheld on an open page (§4.59 R11): a re-read of the
  // capabilities takes the controls away before anything is painted. Focus on
  // one goes to the status line, or to the heading when there is none; focus
  // elsewhere stays. An earlier refusal's note goes with them, and one that
  // came while the start was withheld goes when it is not — the reason stands
  // once.
  useLayoutEffect(() => {
    if (withheldNow === startWithheld) return;
    if (withheldNow !== null && startRef.current?.contains(document.activeElement)) setFocusStatus((value) => value + 1);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only here is the document still the one before the change, so focus can be read.
    setStartNote(null);
    setStartWithheld(withheldNow);
  }, [startWithheld, withheldNow]);

  // §7 «Программный фокус после указателя»: focus moved to a non-control —
  // the status line, the heading — draws its ring only after the keyboard.
  const pointerLast = useRef(false);
  useEffect(() => {
    const pointer = () => {
      pointerLast.current = true;
    };
    const key = () => {
      pointerLast.current = false;
    };
    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("keydown", key, true);
    };
  }, []);
  useEffect(() => {
    // A refused read draws its notice in place of the line: then the heading.
    if (focusStatus > 0) focusTarget(statusRef.current ?? heading(), !pointerLast.current);
  }, [focusStatus]);
  useEffect(() => {
    if (focusHeading > 0) focusTarget(heading(), !pointerLast.current);
  }, [focusHeading]);
  useEffect(() => {
    if (focusDownload > 0) downloadRef.current?.focus();
  }, [focusDownload]);

  // Arrival (§4.46 «Память»): once `["me"]` has answered, this account's
  // record or nothing — decided in render, so the first paint after it is
  // already the skeleton or the start; every arrival reads again.
  if (phase.kind === "waiting" && meSettled) {
    const found = meId === null ? null : rememberedExport(companyId, meId);
    if (found === null) {
      setPhaseState({ kind: "none" });
    } else {
      setRecord({ exportId: found.exportId, includeAttachments: found.includeAttachments });
      setPhaseState({ kind: "loading" });
    }
  }

  /** One `getTenantExport` of the export the section follows — or `null` when another read of it is out or it is followed no more. */
  const read = useCallback(
    async (exportId: string): Promise<ReadResult | null> => {
      if (reading.current === exportId) return null;
      reading.current = exportId;
      let result: ReadResult;
      try {
        result = { ok: true, export: await taskaApi.getTenantExport(companyId, exportId) };
      } catch (error) {
        result = { ok: false, error };
      } finally {
        if (reading.current === exportId) reading.current = null;
      }
      return mounted.current && following.current === exportId ? result : null;
    },
    [companyId],
  );

  /** A 404 (ruling 3): the record forgotten, «No longer available.», nothing followed. */
  const goneNow = useCallback(
    (exportId: string) => {
      forgetExportIfCurrent(companyId, exportId);
      following.current = null;
      setRecord(null);
      setSlot(null);
      setPoll(null);
      setPhase({ kind: "gone" });
    },
    [companyId, setPhase],
  );

  /** An answer drawn; a background one that ended something says so (§4.46 «Клавиатура и фокус»). */
  const showAnswer = useCallback(
    (next: Export, announce: boolean) => {
      const previous = lastShown.current;
      setPhase({ kind: "shown", export: next });
      if (announce && previous !== null && previous.state !== next.state) {
        const text = outcomeStatus(next);
        if (text !== null) say(text);
      }
    },
    [say, setPhase],
  );

  /** A first read's refusal (on arrival, «Try again», a return to the tab): the block's notice, or the gone line. */
  const refuseFirst = useCallback(
    (exportId: string, error: unknown): FirstReadOutcome => {
      const refusal = readRefusal(error, companyName.current);
      const at = Date.now();
      switch (refusal.kind) {
        case "shell":
          return "shell";
        case "gone":
          goneNow(exportId);
          return "gone";
        case "closed":
        case "denied":
          setPhase({ kind: "refused", reading: refusal.kind, error, note: refusal.note, at, waitSeconds: null });
          return refusal.kind;
        case "wait":
          // «Could not be loaded» until the wait is over, then one more read (§4.46).
          setPhase({ kind: "refused", reading: "failed", error, note: refusal.note, at, waitSeconds: refusal.seconds });
          return "failed";
        default:
          setPhase({ kind: "refused", reading: "failed", error, note: refusal.note, at, waitSeconds: null });
          return "failed";
      }
    },
    [goneNow, setPhase],
  );

  /** What a successful read sets going: the poll while it is under way, nothing in the slot. */
  const follow = useCallback((next: Export) => {
    setSlot(null);
    setPoll(isUnderWay(next.state) ? { exportId: next.id, run: Date.now() } : null);
  }, []);

  /** The arrival's one read, and every read standing in for it — «Try again», a return to the tab, the end of a 429's wait. */
  const firstRead = useCallback(
    async (exportId: string): Promise<FirstReadOutcome | "busy"> => {
      const result = await read(exportId);
      if (result === null) return "busy";
      if (result.ok) {
        showAnswer(result.export, false);
        follow(result.export);
        return "answered";
      }
      return refuseFirst(exportId, result.error);
    },
    [follow, read, refuseFirst, showAnswer],
  );

  // The arrival's read, once the record is known — one per arrival (StrictMode's rehearsal included).
  const arrivalId = phase.kind === "loading" ? (record?.exportId ?? null) : null;
  const arrivalRead = useRef<string | null>(null);
  useEffect(() => {
    if (arrivalId === null || arrivalRead.current === arrivalId) return;
    arrivalRead.current = arrivalId;
    following.current = arrivalId;
    void firstRead(arrivalId);
  }, [arrivalId, firstRead]);

  // A start that was out when this section mounted (it began before a
  // remount): when it ends, its 202 is in the record — read it as an arrival.
  // Until that read settles the start is still in flight (guard N2): Start
  // stays `aria-disabled` and a press sends nothing — not a second create
  // under a new key while the first one's export is being read.
  const wasCreating = useRef(creating);
  const [pickingUp, setPickingUp] = useState(false);
  const pickUp = useRef(false);
  useEffect(() => {
    const was = wasCreating.current;
    wasCreating.current = creating;
    if (!was || creating || ownStart.current || meId === null) return;
    const found = rememberedExport(companyId, meId);
    if (found === null || found.exportId === following.current) return;
    following.current = found.exportId;
    setRecord({ exportId: found.exportId, includeAttachments: found.includeAttachments });
    pickUp.current = true;
    setPickingUp(true);
    void firstRead(found.exportId).then(() => {
      pickUp.current = false;
      if (mounted.current) setPickingUp(false);
    });
  }, [companyId, creating, firstRead, meId]);

  /* ------------------------------------------------------------- the poll */

  // QUEUED and RUNNING only (§4.46 «Опрос», ruling 7): one request at a time,
  // §4.37's cadence, nothing while the tab is hidden and a read at once on its
  // return, stopped after 5 minutes with «Check again».
  useEffect(() => {
    if (poll === null) return;
    const { exportId } = poll;
    let live = true;
    let timer: number | undefined;
    let reads = 0;
    let failures = 0;
    const started = Date.now();
    const stop = (next: Slot) => {
      live = false;
      setSlot(next);
      setPoll(null);
    };
    const schedule = (ms = pollDelay(reads)) => {
      timer = window.setTimeout(() => void tick(), ms);
      reads += 1;
    };
    const tick = async () => {
      timer = undefined;
      if (!live || document.hidden) return;
      if (Date.now() - started >= POLL_LIMIT_MS) {
        stop({ kind: "check" });
        return;
      }
      const result = await read(exportId);
      if (!live) return;
      if (result === null) {
        if (mounted.current && following.current === exportId) schedule();
        return;
      }
      if (result.ok) {
        failures = 0;
        showAnswer(result.export, true);
        if (isUnderWay(result.export.state)) schedule();
        else {
          live = false;
          setPoll(null);
        }
        return;
      }
      const refusal = readRefusal(result.error, companyName.current);
      switch (refusal.kind) {
        case "shell":
          live = false;
          setPoll(null);
          return;
        case "gone":
          live = false;
          goneNow(exportId);
          // Nobody pressed for it, and focus is not on the line: say it (§4.46).
          say(GONE_STATUS);
          return;
        case "closed":
        case "denied":
          stop({ kind: refusal.kind, error: result.error, note: refusal.note, at: Date.now() });
          return;
        case "wait":
          schedule(refusal.seconds === null ? pollDelay(reads) : waitMs(refusal.seconds));
          return;
        case "failed":
          failures += 1;
          if (failures >= POLL_FAILURES) stop({ kind: "stale", note: { ...refusal.note, text: REFRESH_FAILED_TEXT }, at: Date.now() });
          else schedule();
          return;
        default:
          stop({ kind: "stale", note: { ...refusal.note, text: REFRESH_FAILED_TEXT }, at: Date.now() });
      }
    };
    const onVisible = () => {
      if (document.hidden || !live) return;
      window.clearTimeout(timer);
      void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    schedule();
    return () => {
      live = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [goneNow, poll, read, say, showAnswer]);

  /** A read nobody pressed for — the boundary's, a return to the tab after a content refusal. */
  const backgroundRead = useCallback(
    async (exportId: string) => {
      const result = await read(exportId);
      if (result === null) return;
      if (result.ok) {
        showAnswer(result.export, true);
        follow(result.export);
        return;
      }
      const refusal = readRefusal(result.error, companyName.current);
      if (refusal.kind === "gone") {
        goneNow(exportId);
        // Nobody pressed for it: said, as the poll's 404 is (§4.46).
        say(GONE_STATUS);
      } else if (refusal.kind === "closed" || refusal.kind === "denied") {
        setSlot({ kind: refusal.kind, error: result.error, note: refusal.note, at: Date.now() });
      }
      // Anything else changes nothing on screen, as one failed poll does not.
    },
    [follow, goneNow, read, say, showAnswer],
  );

  // READY on an open page (§4.46): one read once the local clock passes
  // `expiresAt` + 1 s — checked again on a return to the tab — and, still
  // READY, one more 60 s later. The client never decides it has expired.
  const readyId = shown?.state === "READY" && shown.expiresAt !== null ? shown.id : null;
  const readyUntil = readyId !== null ? shown?.expiresAt ?? null : null;
  useEffect(() => {
    if (readyId === null || readyUntil === null) return;
    const due = Date.parse(readyUntil) + 1000;
    if (!Number.isFinite(due)) return;
    let stage = 0;
    let timer: number | undefined;
    const fire = () => {
      timer = undefined;
      stage += 1;
      void backgroundRead(readyId).then(() => {
        if (stage === 1 && mounted.current && lastShown.current?.id === readyId && lastShown.current.state === "READY") {
          timer = window.setTimeout(fire, BOUNDARY_AGAIN_MS);
        }
      });
    };
    const arm = () => {
      const inMs = due - Date.now();
      if (inMs <= 0) fire();
      else if (inMs <= MAX_TIMER_MS) timer = window.setTimeout(fire, inMs);
    };
    const onVisible = () => {
      if (document.hidden || stage !== 0 || Date.now() < due) return;
      window.clearTimeout(timer);
      fire();
    };
    document.addEventListener("visibilitychange", onVisible);
    arm();
    return () => {
      stage = 2;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [backgroundRead, readyId, readyUntil]);

  // A content refusal keeps the record: one read on each return to the tab (§4.46).
  const closedAt = phase.kind === "refused" && phase.reading === "closed" ? phase.at : slot?.kind === "closed" ? slot.at : null;
  const closedId = closedAt === null ? null : (record?.exportId ?? null);
  useEffect(() => {
    if (closedAt === null || closedId === null) return;
    const onVisible = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", onVisible);
      if (lastShown.current !== null) {
        void backgroundRead(closedId);
        return;
      }
      // A return to the tab is a read nobody pressed for: its 404 is said (§4.46).
      void firstRead(closedId).then((outcome) => {
        if (outcome === "gone") say(GONE_STATUS);
      });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [backgroundRead, closedAt, closedId, firstRead, say]);

  // A first read refused 429: «could not be loaded» until its wait is over, then
  // one more read. «Try again» is held for the wait (guard N3): a press in it
  // would only be refused the same way.
  const waitedAt = phase.kind === "refused" && phase.waitSeconds !== null ? phase.at : null;
  const waitSeconds = phase.kind === "refused" ? phase.waitSeconds : null;
  /** The refusal (by its `at`) whose wait is over. */
  const [waitedOut, setWaitedOut] = useState<number | null>(null);
  const retryWaiting = waitedAt !== null && waitedOut !== waitedAt;
  useEffect(() => {
    if (waitedAt === null || waitSeconds === null) return;
    const exportId = following.current;
    const timer = window.setTimeout(() => {
      setWaitedOut(waitedAt);
      if (exportId !== null) void firstRead(exportId);
    }, waitMs(waitSeconds));
    return () => window.clearTimeout(timer);
  }, [firstRead, waitSeconds, waitedAt]);

  // A refused start's wait (§4.46): Start is `aria-disabled` until it is over.
  useEffect(() => {
    if (waitUntil === null) return;
    const timer = window.setTimeout(() => setWaitUntil(null), Math.min(MAX_TIMER_MS, Math.max(0, waitUntil - Date.now())));
    return () => window.clearTimeout(timer);
  }, [waitUntil]);

  /* --------------------------------------------------------- the presses */

  /** «Try again» of a first read that failed: whole — focus on the heading; failed again — the notice anew, focus kept. */
  const retry = async () => {
    const exportId = following.current;
    if (retrying || retryWaiting || exportId === null) return;
    setRetrying(true);
    const outcome = await firstRead(exportId);
    if (!mounted.current) return;
    setRetrying(false);
    // Whole: focus on the heading (§4.39, §4.40); the notice that came back has
    // no «Try again» of its own — the heading too; gone — the line that says so;
    // failed again — the notice anew, focus kept on the button.
    if (outcome === "answered" || outcome === "closed" || outcome === "denied") setFocusHeading((value) => value + 1);
    else if (outcome === "gone") setFocusStatus((value) => value + 1);
  };

  /** «Check again» (§4.46): one read per press. */
  const checkAgain = async () => {
    const exportId = following.current;
    if (checking || exportId === null) return;
    setChecking(true);
    const result = await read(exportId);
    if (!mounted.current) return;
    setChecking(false);
    if (result === null) return;
    if (result.ok) {
      showAnswer(result.export, false);
      follow(result.export);
      setFocusStatus((value) => value + 1);
      return;
    }
    const refusal = readRefusal(result.error, company);
    switch (refusal.kind) {
      case "shell":
        return;
      case "gone":
        goneNow(exportId);
        setFocusStatus((value) => value + 1);
        return;
      case "closed":
      case "denied":
        setSlot({ kind: refusal.kind, error: result.error, note: refusal.note, at: Date.now() });
        setFocusStatus((value) => value + 1);
        return;
      default:
        // The refusal anew above the button, focus kept on it.
        setSlot({ kind: "stale", note: { ...refusal.note, text: REFRESH_FAILED_TEXT }, at: Date.now() });
        checkRef.current?.focus();
    }
  };

  const readyShown = shown?.state === "READY";
  const shownRecord = shown !== null && record?.exportId === shown.id ? record : null;
  const presetChoice = shown !== null && shownRecord !== null && ["READY", "FAILED", "EXPIRED"].includes(shown.state) ? shownRecord.includeAttachments : false;
  const includeAttachments = choice ?? presetChoice;
  const waiting = waitUntil !== null;

  /** Start (§4.46 «Старт»): one key per press, the same one only after no answer and an untouched checkbox. */
  const start = async () => {
    // In flight a press asks nothing more — also a second one in the same task, before the re-render.
    if (creating || waiting || ownStart.current || pickUp.current) return;
    // The previous refusal goes in the frame of the press.
    setStartNote(null);
    const prior = unanswered.current;
    unanswered.current = null;
    const key = prior !== null && prior.includeAttachments === includeAttachments ? prior.key : newIdempotencyKey();
    ownStart.current = true;
    let answer: Export;
    try {
      answer = await startCompanyExport({ companyId, userId: meId, includeAttachments, idempotencyKey: key });
    } catch (error) {
      ownStart.current = false;
      if (!mounted.current) return;
      const refusal = startRefusal(error, company, readyShown);
      if (refusal === null) return;
      if (refusal.keepKey) unanswered.current = { key, includeAttachments };
      if (refusal.waitSeconds !== null) setWaitUntil(Date.now() + refusal.waitSeconds * 1000);
      setStartNote({ ...refusal, at: Date.now() });
      say(refusal.text);
      return;
    }
    ownStart.current = false;
    if (!mounted.current) return;
    following.current = answer.id;
    setRecord({ exportId: answer.id, includeAttachments });
    setChoice(null);
    setDownloadNote(null);
    showAnswer(answer, false);
    follow(answer);
    // No announcement: focus on the status line reads it.
    setFocusStatus((value) => value + 1);
  };

  const onChoice = (checked: boolean) => {
    // In flight — a start picked up after a remount too, until its export is
    // read (B2) — the change is not taken (§4.46): the controlled box stays as it was.
    if (creating || pickUp.current) return;
    unanswered.current = null;
    setChoice(checked);
  };

  const pressDownload = () => {
    if (shown === null || shown.state !== "READY" || inFlight) return;
    setDownloadNote(null);
    startExportDownload(companyId, shown.id, exportFileName(company, shown.createdAt), meId);
  };

  const cancel = () => {
    if (shown === null) return;
    cancelExportDownload(companyId, shown.id);
  };

  // The download's outcome, once (§4.46 «Скачивание», «Отказ скачивания») —
  // also one that came while the section was not mounted.
  const settledDownload = (settledOne: SettledDownload) => {
    const { exportId, outcome } = settledOne;
    // Only this account's download (N2): another account's in the same tab is
    // never told here. Its save or Cancel is said even after a new start took
    // its export's place, and a refusal whose follow-up read forgot the
    // record while nobody was here is still shown on return (N4).
    if (settledOne.userId !== meId) return;
    const backToDownload = () => {
      if (cancelFocused.current) {
        cancelFocused.current = false;
        setFocusDownload((value) => value + 1);
      }
    };
    if (outcome.kind === "saved" || outcome.kind === "cancelled") {
      say(outcome.kind === "saved" ? DOWNLOADED_STATUS : CANCELLED_STATUS);
      // Cancel's focus goes to Download, which never moved (§4.46).
      if (outcome.kind === "cancelled") cancelFocused.current = true;
      backToDownload();
      return;
    }
    // A refusal of an export no longer followed — a new one took its place — is not this page's to say.
    // With none followed (its follow-up read forgot the record), it is told for the export it was of.
    if (following.current !== null && following.current !== exportId) return;
    const reading = downloadRefusal(outcome.error, company);
    if (reading.kind === "shell") return;
    const keep = (text: RefusalNote) => {
      setDownloadNote({ ...text, at: Date.now(), exportId });
      say(text.text);
      backToDownload();
    };
    if (reading.kind === "note") {
      keep(reading.note);
      return;
    }
    const followUp = outcome.followUp;
    if (followUp?.kind === "gone") {
      goneNow(exportId);
      cancelFocused.current = false;
      setFocusStatus((value) => value + 1);
      say(GONE_STATUS);
      return;
    }
    if (followUp?.kind === "export" && followUp.export.state !== "READY") {
      showAnswer(followUp.export, false);
      follow(followUp.export);
      cancelFocused.current = false;
      setFocusStatus((value) => value + 1);
      say(followUp.export.state === "EXPIRED" ? EXPIRED_STATUS : (outcomeStatus(followUp.export) ?? statusWords(followUp.export).fact));
      return;
    }
    if (followUp?.kind === "export") showAnswer(followUp.export, false);
    keep(undecidedDownloadNote(outcome.error, company));
  };
  const onSettled = useRef(settledDownload);
  useEffect(() => {
    onSettled.current = settledDownload;
  });
  // Heard once `["me"]` has answered: before it, whose record this is is not
  // known, and an outcome waits in the tab for the arrival to choose.
  useEffect(() => {
    if (meId === null) return;
    return onExportDownloadSettled(companyId, (settledOne) => onSettled.current(settledOne));
  }, [companyId, meId]);

  /* -------------------------------------------------------------- drawing */

  // A refusal that appears is brought into view (§4.40's recipe: at 320 it
  // lands below the fold), with no smooth scroll; focus stays on Start or
  // Download, where it was.
  const startNoteAt = startNote?.at ?? null;
  useEffect(() => {
    if (startNoteAt !== null) startFailureRef.current?.scrollIntoView({ block: "nearest" });
  }, [startNoteAt]);
  const downloadNoteShown = downloadNote !== null && readyShown && !inFlight && shown?.id === downloadNote.exportId;
  const downloadNoteAt = downloadNoteShown ? downloadNote.at : null;
  useEffect(() => {
    if (downloadNoteAt !== null) downloadFailureRef.current?.scrollIntoView({ block: "nearest" });
  }, [downloadNoteAt]);

  const blockShown = phase.kind === "loading" || phase.kind === "shown" || phase.kind === "gone" || phase.kind === "refused";
  const startShown = startDrawn(phase, slot);
  const primaryStart = !readyShown;
  const startLabel = phase.kind === "none" ? "Start export" : "Start a new export";
  const words: StatusWords | null = phase.kind === "gone" ? GONE_WORDS : shown !== null ? statusWords(shown) : null;

  return (
    <div className="settings-plane">
      <div className="settings-column company-export">
        <p className="settings-lead company-export-lead">{exportLeadText(company)}</p>

        {blockShown ? (
          <div className="company-export-block">
            {phase.kind === "loading" ? (
              <ExportLoading />
            ) : phase.kind === "refused" ? (
              <div className="company-export-refusal" ref={refusalRef}>
                {/* Found on arrival, not announced (§5.6); without the server's words, which may say «tenant». */}
                <RefusalNotice error={phase.error} key={phase.at} note={phase.note} />
                {phase.reading === "failed" ? (
                  <button
                    aria-disabled={retrying || retryWaiting || undefined}
                    className={`secondary-button compact-button company-export-retry${retryWaiting && !retrying ? " is-waiting" : ""}`}
                    onClick={() => void retry()}
                    ref={retryRef}
                    type="button"
                  >
                    Try again
                  </button>
                ) : null}
              </div>
            ) : (
              <>
                {words !== null ? (
                  // One node in every state — the focus target; not live: focus reads it.
                  <p className="company-general-state company-export-status" ref={statusRef} tabIndex={-1}>
                    <span className="company-general-state-fact">{words.fact}</span>
                    {words.before}
                    {words.deadline !== null && shown?.expiresAt ? <time dateTime={shown.expiresAt}>{words.deadline}</time> : null}
                    {words.after}
                  </p>
                ) : null}
                {slot !== null ? (
                  <div className="company-export-slot">
                    {slot.kind === "stale" ? (
                      <ErrorNote key={slot.at} requestId={slot.note.requestId}>
                        {slot.note.text}
                      </ErrorNote>
                    ) : null}
                    {slot.kind === "closed" || slot.kind === "denied" ? (
                      <RefusalNotice error={slot.error} key={slot.at} note={slot.note} />
                    ) : null}
                    {slot.kind === "check" || slot.kind === "stale" ? (
                      <button
                        aria-disabled={checking || undefined}
                        className="company-export-ghost company-export-check"
                        onClick={() => void checkAgain()}
                        ref={checkRef}
                        type="button"
                      >
                        Check again
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {shown !== null ? <ExportFacts item={shown} record={shownRecord} /> : null}
                {readyShown && shown !== null ? (
                  <>
                    <div className="company-export-actions" ref={actionsRef}>
                      {/* In flight (§4.1): `aria-disabled`, the label as it was, focus kept on it. */}
                      <button
                        aria-disabled={inFlight || undefined}
                        className="primary-button compact-button company-export-download"
                        onClick={pressDownload}
                        ref={downloadRef}
                        type="button"
                      >
                        <Download aria-hidden="true" size={13} />
                        Download archive
                      </button>
                      {inFlight ? (
                        <button
                          aria-label="Cancel the download"
                          className="company-export-ghost company-export-cancel"
                          onBlur={() => {
                            cancelFocused.current = false;
                          }}
                          onClick={() => {
                            cancelFocused.current = true;
                            cancel();
                          }}
                          onFocus={() => {
                            cancelFocused.current = true;
                          }}
                          type="button"
                        >
                          Cancel
                        </button>
                      ) : null}
                    </div>
                    {inFlight && download !== null ? (
                      <p className="company-export-progress">{downloadingText(download.received, shown.sizeBytes)}</p>
                    ) : downloadNoteShown ? (
                      <div className="company-export-download-failure" ref={downloadFailureRef}>
                        <ErrorNote key={downloadNote.at} requestId={downloadNote.requestId} serverWords={downloadNote.words}>
                          {downloadNote.text}
                        </ErrorNote>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {startShown ? (
          <div className={blockShown ? "company-export-start is-ruled" : "company-export-start"} ref={startRef}>
            {readyShown && startWithheld === null ? <p className="company-export-replace">{REPLACE_TEXT}</p> : null}
            {startWithheld !== null ? (
              // No button, and why (§4.59 R11): nothing to press, `--fg` — a fact about the company.
              <p className="company-export-withheld">{startWithheld}</p>
            ) : (
              <>
                <label className="token-access-option company-export-option">
                  <input
                    aria-describedby={descriptionId}
                    aria-disabled={creating || pickingUp || undefined}
                    aria-labelledby={titleId}
                    checked={includeAttachments}
                    onChange={(event) => onChoice(event.target.checked)}
                    type="checkbox"
                  />
                  <span>
                    <span className="token-access-title" id={titleId}>
                      {ATTACHMENTS_LABEL}
                    </span>
                    <span className="token-access-description" id={descriptionId}>
                      {ATTACHMENTS_DESCRIPTION}
                    </span>
                  </span>
                </label>
                <div className="company-export-start-row">
                  <button
                    aria-disabled={creating || pickingUp || waiting || undefined}
                    className={`${primaryStart ? "primary-button" : "secondary-button"} compact-button company-export-start-button${waiting && !creating && !pickingUp ? " is-waiting" : ""}`}
                    onClick={() => void start()}
                    type="button"
                  >
                    {startLabel}
                  </button>
                </div>
              </>
            )}
            {startNote !== null && startWithheld === null ? (
              <div className="company-export-start-failure" ref={startFailureRef}>
                <ErrorNote key={startNote.at} requestId={startNote.requestId} serverWords={startNote.words}>
                  {startNote.text}
                </ErrorNote>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Not until `["me"]` has answered (§4.46): the lead alone, never a page that looks empty. */}
        {phase.kind !== "waiting" ? <p className="company-export-note">{EXPORT_NOTE}</p> : null}

        {/* One persistent region, a node per sentence (§5.6): mounted with the
            section, so a screen reader is already listening when it speaks. */}
        <div className="visually-hidden" role="status">
          {phase.kind === "loading" || phase.kind === "waiting" ? (
            <span>{EXPORT_LOADING_TEXT}</span>
          ) : said !== null ? (
            <span key={said.seq}>{said.text}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** A refusal that stands in a notice (§5.6): the sentence and its request id, never the server's words. */
function RefusalNotice({ error, note }: { error: unknown; note: RefusalNote }) {
  return (
    <ApiNotice error={error} live="off" words={false}>
      {note.text}
    </ApiNotice>
  );
}

/** The facts (§4.46): only the rows that are known. */
function ExportFacts({ item, record }: { item: Export; record: Remembered | null }) {
  const ready = item.state === "READY";
  const rows: ReactNode[] = [];
  if (item.createdAt !== null) {
    rows.push(
      <div key="started">
        <dt>Started</dt>
        <dd>
          <time dateTime={item.createdAt}>{formatDeadline(item.createdAt)}</time>
        </dd>
      </div>,
    );
  }
  if (record !== null) {
    rows.push(
      <div key="attachments">
        <dt>Attachments</dt>
        <dd>{attachmentsWord(record.includeAttachments)}</dd>
      </div>,
    );
  }
  if (ready && item.sizeBytes !== null) {
    rows.push(
      <div key="size">
        <dt>Size</dt>
        <dd className="company-export-size">{formatBytes(item.sizeBytes)}</dd>
      </div>,
    );
  }
  if (ready && item.expiresAt !== null) {
    rows.push(
      <div key="until">
        <dt>Available until</dt>
        <dd>
          <span className="company-export-value">
            <time dateTime={item.expiresAt}>{formatDeadline(item.expiresAt)}</time>
          </span>
          <span className="company-export-fact-note">{AVAILABLE_NOTE}</span>
        </dd>
      </div>,
    );
  }
  return rows.length > 0 ? <dl className="settings-details company-export-facts">{rows}</dl> : null;
}

/** The first read in flight (§4.46): the status line as a bar, then two rows of the facts — no spinner. */
function ExportLoading() {
  return (
    <div aria-busy="true" aria-hidden="true" className="company-export-loading">
      <span className="value-skeleton company-export-skeleton-status" />
      <div className="settings-details company-export-facts">
        {[0, 1].map((row) => (
          <div key={row}>
            <span className="value-skeleton company-export-skeleton-label" />
            <span className="value-skeleton company-export-skeleton-value" />
          </div>
        ))}
      </div>
    </div>
  );
}
