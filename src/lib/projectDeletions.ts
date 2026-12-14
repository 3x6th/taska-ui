import { createContext, useContext, useSyncExternalStore } from "react";
import { apiErrorFacts, isWorkspaceClosed, refusalCode } from "../api/errors";
import type { TenantOperation } from "../api/tenants";
import { POLL_LIMIT_MS, pollDelay } from "../screens/companySetupText";
import { answerLeftOpen } from "./intentKey";

/*
 * The tab's own record of the projects it is deleting (TAS-531, DESIGN.md
 * §4.53 R7): in memory, one per company the tab is in, above the dialog and
 * the routes — so it outlives the dialog and every move inside the company,
 * and goes with a reload, a sign-out, another company or another account. It
 * is never written to `localStorage` or to the router's state: no read of the
 * server rediscovers a deletion yet (A192), and a record that outlived the tab
 * would claim one nobody can check.
 *
 * Only the tab that started a deletion follows it: one read of its operation
 * at a time, at §4.37's cadence (`pollDelay`: 1, 2, 4, 8 s, then every 10 s),
 * paused while the tab is hidden and read once on return, stopped after
 * `POLL_LIMIT_MS` with «Check again» — which reads once and, while the
 * operation still runs, follows it for another window.
 *
 * The record also holds each project's open intent (R4): the frozen request —
 * version, typed key, `Idempotency-Key` — of a press whose answer never came,
 * which the next press re-sends as it was, even after the dialog was closed
 * and opened again.
 */

/**
 * - `running` — the operation is under way (`RUNNING`, `PENDING`, a state this
 *   build does not know), and followed;
 * - `stopped` — still under way when the window ended: «Check again»;
 * - `manual-review` — `MANUAL_REVIEW`, an end: not followed, nothing to press;
 * - `unreadable` — its read was refused (400, 403, 404): nothing concluded,
 *   «Check again»;
 * - `failed` — `FAILED`: said until `/projects` has shown it and is left.
 */
export type DeletionPhase = "running" | "stopped" | "manual-review" | "unreadable" | "failed";

export interface ProjectDeletion {
  projectId: string;
  projectKey: string;
  operation: TenantOperation;
  phase: DeletionPhase;
  /** «Check again» is out (§4.1 in flight). */
  checking: boolean;
  /** The refused read's request id, for `unreadable`. */
  requestId: string | null;
  /** `unreadable` by a 404 `RESOURCE_NOT_FOUND` (TAS-592, §4.59 R9): the operation is no longer there. */
  notFound?: boolean;
}

/** An outcome the page says, if it is the one on screen (R6). */
export type DeletionOutcome =
  | { kind: "succeeded"; deletion: ProjectDeletion }
  | { kind: "failed"; deletion: ProjectDeletion }
  | { kind: "manual-review"; deletion: ProjectDeletion };

/** A press's request, frozen (R4): what is sent again, as it was, after an answer that never came. */
export interface DeletionIntent {
  version: string;
  keyText: string;
  key: string;
  /** Its answer left it open: the next press re-sends it. */
  open: boolean;
}

export interface ProjectDeletionEffects {
  /** `GET /tenants/{companyId}/operations/{operationId}`. */
  read: (operationId: string) => Promise<TenantOperation>;
  /** The 202: the list and the stats read again, the project's own reads forgotten (R6). */
  accepted?: (deletion: ProjectDeletion) => void;
  /** `SUCCEEDED`: the company's usage, its state, the list and the stats read again (R6). */
  succeeded?: (deletion: ProjectDeletion) => void;
  /** `FAILED`: the list read again — whether the project came back is the server's to say (R6). */
  failed?: (deletion: ProjectDeletion) => void;
}

const TERMINAL: ReadonlySet<string> = new Set(["SUCCEEDED", "FAILED", "MANUAL_REVIEW"]);

export class ProjectDeletionStore {
  private entries: readonly ProjectDeletion[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly outcomeListeners = new Set<(outcome: DeletionOutcome) => void>();
  private readonly timers = new Map<string, number>();
  /** Reads made in the current window, by project — `pollDelay`'s argument. */
  private readonly reads = new Map<string, number>();
  /** When the current window began, by project. */
  private readonly windows = new Map<string, number>();
  /** One read at a time per deletion — poll, return to the tab and «Check again» alike. */
  private readonly reading = new Set<string>();
  private readonly intents = new Map<string, DeletionIntent>();
  /** The `FAILED` lines `/projects` has drawn — let go when it is left. */
  private readonly shown = new Set<string>();
  /** The deletion line focus is asked to land on, once it is drawn (R8: after the 202, after «Check again»). */
  private focusTarget: string | null = null;
  private attached = false;
  private readonly effects: ProjectDeletionEffects;
  private readonly now: () => number;

  constructor(effects: ProjectDeletionEffects, now: () => number = () => Date.now()) {
    this.effects = effects;
    this.now = now;
  }

  /* ------------------------------------------------------------- reading */

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The deletions in the order they began. A new array on every change. */
  getSnapshot = (): readonly ProjectDeletion[] => this.entries;

  /** Outcomes as they happen — `/projects` listens while it is mounted (R6: nothing visible elsewhere). */
  onOutcome(listener: (outcome: DeletionOutcome) => void): () => void {
    this.outcomeListeners.add(listener);
    return () => this.outcomeListeners.delete(listener);
  }

  /** Whether focus was asked for this project's line; asking takes the request. */
  takeFocus(projectId: string): boolean {
    if (this.focusTarget !== projectId) return false;
    this.focusTarget = null;
    return true;
  }

  /** Whether focus is asked for this project's line, without taking it. */
  wantsFocus(projectId: string): boolean {
    return this.focusTarget === projectId;
  }

  /* ------------------------------------------------------------- intents */

  intent(projectId: string): DeletionIntent | null {
    return this.intents.get(projectId) ?? null;
  }

  setIntent(projectId: string, intent: DeletionIntent | null): void {
    if (intent === null) this.intents.delete(projectId);
    else this.intents.set(projectId, intent);
  }

  /* ----------------------------------------------------------- lifecycle */

  /** The company's tree is mounted: follow what runs. Called again after a detach (StrictMode's rehearsal). */
  attach(): void {
    if (this.attached) return;
    this.attached = true;
    document.addEventListener("visibilitychange", this.onVisibility);
    for (const entry of this.entries) if (entry.phase === "running") this.schedule(entry.projectId);
  }

  /** The company's tree is gone: nothing more is read, and answers still out are dropped. */
  detach(): void {
    this.attached = false;
    document.removeEventListener("visibilitychange", this.onVisibility);
    for (const timer of this.timers.values()) window.clearTimeout(timer);
    this.timers.clear();
  }

  /**
   * The 202 (R6), from either door: the record stands in this frame, focus is
   * asked for its line, and it is followed. A replay's answer for a deletion
   * already recorded takes the record's place. An answer already at an end —
   * a replay of a finished one — is that end at once.
   */
  begin(projectId: string, projectKey: string, operation: TenantOperation): void {
    this.intents.delete(projectId);
    const existing = this.entries.find((entry) => entry.projectId === projectId);
    const entry: ProjectDeletion = existing
      ? { ...existing, operation, phase: "running", checking: false, requestId: null }
      : { projectId, projectKey, operation, phase: "running", checking: false, requestId: null };
    this.entries = existing ? this.entries.map((item) => (item.projectId === projectId ? entry : item)) : [...this.entries, entry];
    this.focusTarget = projectId;
    this.startWindow(projectId);
    this.emit();
    this.effects.accepted?.(entry);
    this.settle(projectId, operation, false);
  }

  /** «Check again» (R5): one read, in flight; still running — another window, focus on the line. */
  checkAgain(projectId: string): void {
    const entry = this.find(projectId);
    if (!entry || entry.checking || this.reading.has(projectId)) return;
    if (entry.phase !== "stopped" && entry.phase !== "unreadable") return;
    this.update(projectId, { checking: true });
    void this.read(projectId, true);
  }

  /** `/projects` drew this `FAILED` line. */
  markShown(projectId: string): void {
    if (this.find(projectId)?.phase === "failed") this.shown.add(projectId);
  }

  /** `/projects` is left: the `FAILED` lines it showed are let go (R6, R7). */
  releaseShown(): void {
    const kept = this.entries.filter((entry) => !(entry.phase === "failed" && this.shown.has(entry.projectId)));
    this.shown.clear();
    if (kept.length === this.entries.length) return;
    this.entries = kept;
    this.emit();
  }

  /* ------------------------------------------------------------- polling */

  private onVisibility = () => {
    if (document.hidden) return;
    // Back in the tab: one read now for each deletion followed — unless one is out, whose answer schedules the next.
    for (const entry of this.entries) {
      if (entry.phase !== "running" || this.reading.has(entry.projectId)) continue;
      this.clearTimer(entry.projectId);
      void this.tick(entry.projectId);
    }
  };

  private startWindow(projectId: string): void {
    this.windows.set(projectId, this.now());
    this.reads.set(projectId, 0);
  }

  private schedule(projectId: string): void {
    this.clearTimer(projectId);
    if (!this.attached) return;
    const delay = pollDelay(this.reads.get(projectId) ?? 0);
    this.timers.set(
      projectId,
      window.setTimeout(() => {
        this.timers.delete(projectId);
        void this.tick(projectId);
      }, delay),
    );
  }

  private clearTimer(projectId: string): void {
    const timer = this.timers.get(projectId);
    if (timer !== undefined) window.clearTimeout(timer);
    this.timers.delete(projectId);
  }

  private async tick(projectId: string): Promise<void> {
    const entry = this.find(projectId);
    if (!this.attached || !entry || entry.phase !== "running" || this.reading.has(projectId)) return;
    // Hidden: nothing is read until the tab is back (`onVisibility`).
    if (document.hidden) return;
    if (this.now() - (this.windows.get(projectId) ?? 0) >= POLL_LIMIT_MS) {
      this.update(projectId, { phase: "stopped" });
      return;
    }
    this.reads.set(projectId, (this.reads.get(projectId) ?? 0) + 1);
    await this.read(projectId, false);
  }

  private async read(projectId: string, check: boolean): Promise<void> {
    const entry = this.find(projectId);
    if (!entry) return;
    this.reading.add(projectId);
    let operation: TenantOperation;
    try {
      operation = await this.effects.read(entry.operation.id);
    } catch (error) {
      this.reading.delete(projectId);
      if (!this.attached || !this.find(projectId)) return;
      // A `WorkspaceClosedError` while still attached is a session the company did not lose — a renewal
      // refused mid-switch, say: like an answer that said nothing, it neither ends the following nor
      // leaves «Check again» in flight. A company really gone detaches, and that clears the timers.
      if (isWorkspaceClosed(error) || answerLeftOpen(error)) {
        // Nothing said (no status, 408, 429, 5xx): the next tick, quietly; a «Check again» simply ends.
        if (check) this.update(projectId, { checking: false });
        else this.schedule(projectId);
        return;
      }
      // 400, 403, 404 — a code outside the dictionary included, told by its status (R5): nothing concluded.
      // A 404 `RESOURCE_NOT_FOUND` says the operation is gone (§4.59 R9).
      const { requestId, status } = apiErrorFacts(error);
      const notFound = status === 404 && refusalCode(error) === "RESOURCE_NOT_FOUND";
      this.update(projectId, { phase: "unreadable", checking: false, requestId, notFound });
      return;
    }
    this.reading.delete(projectId);
    if (!this.attached || !this.find(projectId)) return;
    this.settle(projectId, operation, check);
  }

  /** An answer about the operation: an end, or still under way (followed on). */
  private settle(projectId: string, operation: TenantOperation, check: boolean): void {
    const entry = this.find(projectId);
    if (!entry) return;
    const state = operation.state;
    if (state === "SUCCEEDED") {
      this.clearTimer(projectId);
      this.entries = this.entries.filter((item) => item.projectId !== projectId);
      if (this.focusTarget === projectId) this.focusTarget = null;
      const done = { ...entry, operation };
      this.emit();
      this.say({ kind: "succeeded", deletion: done });
      this.effects.succeeded?.(done);
      return;
    }
    if (state === "FAILED") {
      this.clearTimer(projectId);
      const failed = this.update(projectId, { operation, phase: "failed", checking: false });
      if (failed) {
        this.say({ kind: "failed", deletion: failed });
        this.effects.failed?.(failed);
      }
      return;
    }
    if (state === "MANUAL_REVIEW") {
      this.clearTimer(projectId);
      // After «Check again» the line stays, without the button that had focus: focus on the line (R5, R8).
      if (check) this.focusTarget = projectId;
      const review = this.update(projectId, { operation, phase: "manual-review", checking: false });
      if (review && entry.phase !== "manual-review") this.say({ kind: "manual-review", deletion: review });
      return;
    }
    // RUNNING, PENDING, a state outside the dictionary — under way; `failureCode` beside RUNNING is a retry, not said.
    if (state !== null && TERMINAL.has(state)) return;
    if (check) {
      // «Check again» found it still running: another window, the button goes, focus on the line (R5).
      this.startWindow(projectId);
      this.focusTarget = projectId;
      this.update(projectId, { operation, phase: "running", checking: false, requestId: null });
    } else if (entry.operation !== operation) {
      this.update(projectId, { operation }, false);
    }
    this.schedule(projectId);
  }

  /* -------------------------------------------------------------- record */

  private find(projectId: string): ProjectDeletion | undefined {
    return this.entries.find((entry) => entry.projectId === projectId);
  }

  private update(projectId: string, change: Partial<ProjectDeletion>, notify = true): ProjectDeletion | null {
    const current = this.find(projectId);
    if (!current) return null;
    const next: ProjectDeletion = { ...current, ...change };
    this.entries = this.entries.map((entry) => (entry === current ? next : entry));
    if (notify) this.emit();
    return next;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private say(outcome: DeletionOutcome): void {
    for (const listener of this.outcomeListeners) listener(outcome);
  }
}

/** The company's record, from `CompanyGate`; `null` outside a company — today's build has none at all. */
export const ProjectDeletionsContext = createContext<ProjectDeletionStore | null>(null);

export function useProjectDeletionStore(): ProjectDeletionStore | null {
  return useContext(ProjectDeletionsContext);
}

const NONE: readonly ProjectDeletion[] = [];
const noStore = () => () => undefined;
const nothing = () => NONE;

/** The deletions this tab is following in its company, re-rendering on every change. Empty without a company. */
export function useProjectDeletions(): readonly ProjectDeletion[] {
  const store = useProjectDeletionStore();
  return useSyncExternalStore(store?.subscribe ?? noStore, store?.getSnapshot ?? nothing, store?.getSnapshot ?? nothing);
}
