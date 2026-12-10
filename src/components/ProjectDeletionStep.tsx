import { useId, type KeyboardEvent } from "react";
import type { TenantOperation } from "../api/tenants";
import type { Project } from "../domain/types";
import {
  useCachedIssueCount,
  useProjectDeletionStep,
  type ProjectDeletionStepRefs,
  type ProjectDeletionStepState,
} from "../hooks/useProjectDeletionStep";
import { keyBadgeStyle } from "../lib/format";
import {
  CONFIRM_LABEL,
  DELETE_PROJECT,
  deletionConsequence,
  keyCapitalization,
  mismatchHint,
  noTrashSentence,
} from "../screens/projectDeletionText";
import { ErrorNote } from "./ErrorNote";
import { Modal } from "./Modal";

/*
 * The permanent deletion's confirmation step (TAS-531, DESIGN.md §4.53 R3,
 * R4, R9): the same modal's content changed — Edit project's, or the archived
 * board's own «Delete project» dialog — never a strip and never a second
 * modal. Only the companies build has it (`allowed` is false without a
 * company), and only for the project's ADMIN with a version to send.
 */

/** The step itself (R3): whose, what goes, the key, the refusal, the row. */
export function ProjectDeletionStep({
  step,
  refs: { fieldRef, answerRef, noteRef },
  project,
  issues,
  onCancel,
  autoFocusField = false,
}: {
  step: ProjectDeletionStepState;
  refs: ProjectDeletionStepRefs;
  project: Project;
  issues: number | null;
  /** Cancel, or Close once there is nothing to answer: back to Edit project, or the dialog closed. */
  onCancel: () => void;
  /** The archived board's dialog opens on the step: its field takes focus, as a form dialog's first field does. */
  autoFocusField?: boolean;
}) {
  const fieldId = useId();
  const hintId = useId();
  const consequenceId = useId();
  const key = project.projectKey;
  const answering = step.allowed && !step.gone;
  const busy = step.posting || step.rereading;
  const describedBy = [step.hinted ? hintId : null].filter(Boolean).join(" ") || undefined;

  const onFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    step.press();
  };

  return (
    <div
      className="form-stack project-delete-step"
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
          event.preventDefault();
          step.press();
        }
      }}
    >
      <div className="project-delete-whose">
        <span className="key-badge" style={keyBadgeStyle(key, project.color)}>
          {key}
        </span>
        <span className="project-delete-name" title={project.name}>
          {project.name}
        </span>
      </div>

      <div className="project-delete-consequences">
        <p id={consequenceId}>{deletionConsequence(key, issues)}</p>
        <p>{noTrashSentence(key)}</p>
      </div>

      <div className="project-delete-field">
        <label htmlFor={fieldId}>
          {CONFIRM_LABEL.before}
          <span className="project-delete-key">{key}</span>
          {CONFIRM_LABEL.after}
        </label>
        {/* A short value (§5.5): `Esc` is not held by it. Pasting is allowed. */}
        <input
          aria-describedby={describedBy}
          aria-invalid={(step.typed !== "" && (step.hinted || step.invalid)) || undefined}
          autoCapitalize={keyCapitalization(key)}
          autoComplete="off"
          autoCorrect="off"
          autoFocus={autoFocusField}
          className="project-delete-input"
          id={fieldId}
          maxLength={64}
          onChange={(event) => step.setTyped(event.target.value)}
          onKeyDown={onFieldKeyDown}
          readOnly={step.posting}
          ref={fieldRef}
          spellCheck={false}
          type="text"
          value={step.typed}
        />
        {step.hinted ? (
          <p className="project-delete-hint" id={hintId}>
            {mismatchHint(key)}
          </p>
        ) : null}
      </div>

      {step.refusal ? (
        // Its own box, focused when the refusal took the answer away (404, R8); a stop for nothing else.
        <div className="project-delete-refusal" ref={noteRef} tabIndex={step.gone ? -1 : undefined}>
          <ErrorNote key={step.refusal.seq} live="alert" requestId={step.refusal.requestId} serverWords={step.refusal.words}>
            {step.refusal.text}
          </ErrorNote>
        </div>
      ) : null}

      <div className="modal-actions">
        <button
          aria-disabled={step.posting || undefined}
          className="secondary-button project-delete-cancel"
          onClick={() => {
            if (!step.posting) onCancel();
          }}
          type="button"
        >
          {answering ? "Cancel" : "Close"}
        </button>
        {answering ? (
          // §4.22's answer on a secondary 34, as Transfer ownership's (§4.39): never primary, never `--danger` text.
          <button
            aria-describedby={consequenceId}
            aria-disabled={busy || !step.matched || undefined}
            className={`secondary-button member-confirm-accept project-delete-confirm${!step.matched && !busy ? " is-unavailable" : ""}`}
            data-busy={busy || undefined}
            onClick={step.press}
            ref={answerRef}
            type="button"
          >
            {DELETE_PROJECT}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The archived board's door (R2b): «Delete project», opened straight on the
 * step. Cancel, `Esc`, ✕ and the scrim close it — not while the POST is out
 * (R4) — and focus goes back to the button that opened it (`Modal`).
 */
export function DeleteProjectModal({
  project,
  companyId,
  company,
  onClose,
  onAccepted,
}: {
  project: Project;
  companyId: string;
  company: string | null;
  onClose: () => void;
  onAccepted: (operation: TenantOperation) => void;
}) {
  const [step, refs] = useProjectDeletionStep({
    project,
    companyId,
    company,
    onAccepted: (operation) => {
      onAccepted(operation);
      onClose();
    },
  });
  const issues = useCachedIssueCount(project.id);
  return (
    <Modal
      busy={step.posting || step.rereading}
      onClose={() => {
        if (!step.posting) onClose();
      }}
      title={DELETE_PROJECT}
    >
      <ProjectDeletionStep autoFocusField issues={issues} onCancel={onClose} project={project} refs={refs} step={step} />
    </Modal>
  );
}
