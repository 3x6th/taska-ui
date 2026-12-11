import { useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { taskaApi } from "../api/client";
import type { TenantOperation } from "../api/tenants";
import type { Project, ProjectStats } from "../domain/types";
import { answerLeftOpen, keyFor } from "../lib/intentKey";
import { useProjectDeletionStore, type DeletionIntent } from "../lib/projectDeletions";
import { projectContextKey } from "../lib/projectContext";
import { PROJECT_STATS_KEY } from "../lib/projectStatsKey";
import { confirmedKey, deletionRefusal, keyMatches, type DeletionRefusal } from "../screens/projectDeletionText";
import { useMutation } from "./useMutation";

/*
 * The permanent deletion's confirmation step, its state and its one request
 * (TAS-531, DESIGN.md §4.53 R3, R4, R9) — kept by the dialog that shows the
 * step (`ProjectDeletionStep`), Edit project's or the archived board's own.
 */

/** Focus in the field, its value selected and in view (R3, R8, R10). */
function selectField(field: HTMLInputElement | null): void {
  if (!field) return;
  field.focus();
  field.select();
  field.scrollIntoView?.({ block: "nearest" });
}

/** A refusal on screen, `seq` remounting its note on every press (R9). */
export type StepRefusal = DeletionRefusal & { seq: number };

export interface ProjectDeletionStepState {
  /** R1: the companies build, the record there, the project's ADMIN, and a version to send in `If-Match`. */
  allowed: boolean;
  typed: string;
  setTyped: (value: string) => void;
  matched: boolean;
  /** A press that did not match: the hint under the field (R3). */
  hinted: boolean;
  /** The server did not take the typed key (422). */
  invalid: boolean;
  refusal: StepRefusal | null;
  /** The POST is out (R4: both buttons in flight, Esc, ✕ and the scrim do nothing). */
  posting: boolean;
  /** After a 412, the version being read again: the answer in flight until it is (R9). */
  rereading: boolean;
  /** A 404: the answer goes, Cancel becomes Close (R9). */
  gone: boolean;
  press: () => void;
  /** Back to an untouched step: a new entry into it. The open intent stays (R4). */
  reset: () => void;
}

/** Where the step puts focus (R8): the field, the answer, the refusal's note. Apart from the state, which render reads. */
export interface ProjectDeletionStepRefs {
  fieldRef: RefObject<HTMLInputElement | null>;
  answerRef: RefObject<HTMLButtonElement | null>;
  noteRef: RefObject<HTMLDivElement | null>;
}

/**
 * The step's state and its one request, kept by the dialog that shows the
 * step — so a refusal outlives the step when the dialog has to leave it (a 409
 * that took the row from the list, R9) and the typed key is the dialog's.
 * `onAccepted` hears the 202 after the tab's record took it (R6).
 */
export function useProjectDeletionStep({
  project,
  companyId,
  company,
  onAccepted,
}: {
  project: Project;
  companyId: string | null;
  company: string | null;
  onAccepted: (operation: TenantOperation) => void;
}): [ProjectDeletionStepState, ProjectDeletionStepRefs] {
  const queryClient = useQueryClient();
  const store = useProjectDeletionStore();
  const [typed, setTypedValue] = useState("");
  const [hinted, setHinted] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [refusal, setRefusal] = useState<StepRefusal | null>(null);
  const [rereading, setRereading] = useState(false);
  const [gone, setGone] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const answerRef = useRef<HTMLButtonElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);
  /** The synchronous latch (R4): a second click before React hears the first sends nothing. */
  const latch = useRef(false);
  const seq = useRef(0);
  /** Where focus goes once the refusal is drawn. */
  const focusAfter = useRef<"field" | "note" | null>(null);

  const version = typeof project.version === "string" ? project.version : null;
  const allowed = companyId !== null && store !== null && project.currentUserRole === "ADMIN" && version !== null;
  const matched = keyMatches(typed, project.projectKey);

  const deletion = useMutation({
    mutationFn: async (intent: DeletionIntent) => {
      try {
        return await taskaApi.deleteProjectIrreversibly(
          companyId ?? "",
          project.id,
          { version: intent.version, confirmedProjectKey: intent.keyText },
          intent.key,
        );
      } finally {
        latch.current = false;
      }
    },
    onSuccess: (operation) => {
      store?.begin(project.id, project.projectKey, operation);
      onAccepted(operation);
    },
    onError: (error, intent) => {
      // An answer that never came, or said nothing: the same intent goes again, as it was (R4).
      store?.setIntent(project.id, answerLeftOpen(error) ? { ...intent, open: true } : null);
      const words = deletionRefusal(error, project.projectKey, company);
      if (words.after === "closed") return;
      seq.current += 1;
      setRefusal({ ...words, seq: seq.current });
      const reread = (...keys: (readonly unknown[])[]) => Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
      switch (words.after) {
        case "gone":
          setGone(true);
          focusAfter.current = "note";
          void reread(["projects"], PROJECT_STATS_KEY);
          break;
        case "conflict":
        case "busy":
          void reread(["projects"]);
          break;
        case "role":
          void reread(["projects"], projectContextKey(project.id));
          break;
        case "stale":
          setRereading(true);
          void reread(["projects"], projectContextKey(project.id)).finally(() => setRereading(false));
          break;
        case "mismatch":
          setInvalid(true);
          focusAfter.current = "field";
          break;
        default:
          break;
      }
    },
  });
  const posting = deletion.isPending;

  const setTyped = (value: string) => {
    setTypedValue(value);
    setInvalid(false);
  };

  const focusField = () => selectField(fieldRef.current);

  const press = () => {
    if (posting || rereading || latch.current || !allowed || gone || store === null || version === null) return;
    if (!matched) {
      // Steadily unavailable (R3): nothing is sent; the field, its value selected, says what to type.
      setHinted(true);
      focusField();
      return;
    }
    const open = store.intent(project.id);
    const intent: DeletionIntent =
      open !== null && open.open
        ? open
        : { version, keyText: confirmedKey(typed), key: keyFor(null, ""), open: true };
    store.setIntent(project.id, intent);
    latch.current = true;
    deletion.mutate(intent);
  };

  const reset = () => {
    setTypedValue("");
    setHinted(false);
    setInvalid(false);
    setRefusal(null);
    setGone(false);
    focusAfter.current = null;
    deletion.reset();
  };

  // A refusal lands: focus where R8 puts it, and the answer brought into view (R10).
  useLayoutEffect(() => {
    if (refusal === null) return;
    const target = focusAfter.current;
    focusAfter.current = null;
    if (target === "field") selectField(fieldRef.current);
    else if (target === "note") noteRef.current?.focus();
    else answerRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [refusal]);

  return [
    {
      allowed,
      typed,
      setTyped,
      matched,
      hinted: hinted && !matched,
      invalid,
      refusal,
      posting,
      rereading,
      gone,
      press,
      reset,
    },
    { fieldRef, answerRef, noteRef },
  ];
}

/** The project's `issueCount` from the stats already read, never a read of its own (R3). */
export function useCachedIssueCount(projectId: string): number | null {
  const queryClient = useQueryClient();
  const entry = queryClient.getQueryData<ProjectStats[]>(PROJECT_STATS_KEY)?.find((item) => item.projectId === projectId);
  return entry?.issueCount ?? null;
}

