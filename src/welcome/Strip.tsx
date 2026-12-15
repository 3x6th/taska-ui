import { Avatar } from "../components/Avatar";
import { PEOPLE, STATUSES, statusName, type PersonKey } from "./demo";

/** The three transitions HRB-42 makes on the page, each with the line it leaves in the issue's activity. */
const JOURNEY: readonly { name: string; who: PersonKey; when: string; via?: string }[] = [
  { name: "Start Progress", who: "mark", when: "Dec 10, 10:05" },
  { name: "Send to review", who: "mark", when: "Dec 11, 16:20", via: "via MCP" },
  { name: "Approve", who: "anna", when: "Dec 12, 11:40" },
];

/**
 * Between two chapters (DESIGN.md §5.11): the transition itself. An arrow from
 * lane to lane, the transition's name on it — a link to the next chapter, so
 * it works with no script — and what the move writes into the activity.
 */
export function Strip({ from }: { from: 0 | 1 | 2 }) {
  const step = JOURNEY[from];
  const next = STATUSES[from + 1];
  const person = PEOPLE[step.who];
  return (
    <div className="wl-strip" data-strip={from}>
      <div className="wl-grid wl-strip-grid" data-from={from}>
        <div aria-hidden="true" className="wl-strip-lane is-from" data-run />
        <div aria-hidden="true" className="wl-strip-lane is-to" />
        <div className="wl-strip-stage" data-stage>
          <div className="wl-strip-arrow">
            <svg aria-hidden="true" className="wl-strip-head" height="9" viewBox="0 0 10 9" width="10">
              <path d="M5 0 L10 9 L0 9 Z" />
            </svg>
            <a className="secondary-button wl-strip-button" href={`#${next.anchor}`}>
              {step.name}
              <span className="visually-hidden">, on to {next.name}</span>
            </a>
          </div>
        </div>
        <div className="wl-strip-note">
          <Avatar decorative size="sm" user={person} />
          <div>
            <p>
              <strong>{person.displayName}</strong> moved {statusName(STATUSES[from].key)} to {next.name}
            </p>
            <div className="activity-meta">
              {step.when}
              {step.via ? ` · ${step.via}` : ""}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
