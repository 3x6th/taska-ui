import { Check, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { WorkflowDiagram } from "../components/WorkflowDiagram";
import { ChapterLane } from "./Chapter";
import { OPTIONAL_STATUSES, buildWorkflow, type OptionalStatus } from "./demo";
import { heroFace, type HeroChoice } from "./hero";

type Role = "admin" | "member" | "viewer";

const ROLES: readonly { key: Role; name: string }[] = [
  { key: "admin", name: "Admin" },
  { key: "member", name: "Member" },
  { key: "viewer", name: "Viewer" },
];

/** What each project role may do (DESIGN.md §5.7, BoardScreen.tsx: writes are ADMIN's and MEMBER's, the project's setup ADMIN's). */
const PERMISSIONS: readonly { what: string; who: readonly Role[] }[] = [
  { what: "Open the board and every issue on it", who: ["admin", "member", "viewer"] },
  { what: "Create and change issues", who: ["admin", "member"] },
  { what: "Comment and log time", who: ["admin", "member"] },
  { what: "Attach files", who: ["admin", "member"] },
  { what: "Manage members", who: ["admin"] },
  { what: "Manage issue types, workflows and labels", who: ["admin"] },
  { what: "Archive the project", who: ["admin"] },
];

/**
 * In Review: a status the example's project added itself, which is what the
 * chapter is about. The diagram is the product's own (§4.28) over this page's
 * workflow; two more statuses go in and out of it.
 */
export function InReview({ choice }: { choice: HeroChoice }) {
  const [added, setAdded] = useState<readonly OptionalStatus[]>([]);
  const workflow = useMemo(() => buildWorkflow(added), [added]);
  const toggle = (key: OptionalStatus) =>
    setAdded((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));

  return (
    <section aria-labelledby="in-review-title" className="wl-chapter" id="in-review">
      <div className="wl-grid">
        <ChapterLane chapter={2} face={heroFace(choice, 2)} />
        <div className="wl-head">
          <h2 id="in-review-title">The project sets the rules.</h2>
          <p className="wl-lead">
            In Review is not in the default workflow. This project added it between In Progress and Done. Add another
            status and watch the workflow redraw.
          </p>
        </div>

        <div className="wl-sheet wl-workflow">
          <div aria-label="Statuses to add" className="wl-workflow-add wl-needs-script" role="group">
            {(Object.keys(OPTIONAL_STATUSES) as OptionalStatus[]).map((key) => {
              const on = added.includes(key);
              return (
                <button
                  aria-pressed={on}
                  className="secondary-button compact-button"
                  key={key}
                  onClick={() => toggle(key)}
                  type="button"
                >
                  {on ? <Check aria-hidden="true" size={14} /> : <Plus aria-hidden="true" size={14} />}
                  {OPTIONAL_STATUSES[key].name}
                </button>
              );
            })}
          </div>
          <div className="wl-workflow-drawing">
            <WorkflowDiagram name="the Harbour workflow" workflow={workflow.definition} />
          </div>
          <div className="wl-transitions">
            <h3>Transitions</h3>
            <ul>
              {workflow.transitions.map((transition) => (
                <li key={transition.key}>
                  <strong>{transition.name}</strong>
                  <span>
                    {transition.from} to {transition.to}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="wl-rules-notes">
          <p className="wl-note">
            The board at the top lets a card go anywhere. A project can keep to a path like this one instead.
          </p>
          <p className="wl-note">Rename, reorder or delete statuses, and give every transition a name.</p>
          <p className="wl-note">
            Run different issue types on different workflows, so a bug can take one path and a story another.
          </p>
        </div>

        <table className="wl-roles">
          <caption>Who can do what in a project</caption>
          <thead>
            <tr>
              <td />
              {ROLES.map((role) => (
                <th key={role.key} scope="col">
                  {role.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERMISSIONS.map((permission) => (
              <tr key={permission.what}>
                <th scope="row">{permission.what}</th>
                {ROLES.map((role) => (
                  <td key={role.key}>
                    {permission.who.includes(role.key) ? (
                      <>
                        <Check aria-hidden="true" size={16} strokeWidth={2.2} />
                        <span className="visually-hidden">Yes</span>
                      </>
                    ) : (
                      <span className="visually-hidden">No</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        <div className="wl-company">
          <h3>A company holds the projects.</h3>
          <p>
            Invite people by email and choose the projects they start with. Owner, Admin or Member: change a role, suspend,
            reactivate or remove.
          </p>
          <p>
            The owner and admins read the company’s activity log. Work in more than one company and switch between them.
          </p>
        </div>
      </div>
    </section>
  );
}
