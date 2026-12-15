import type { ReactNode } from "react";
import { LabelChip, TypeLookChip } from "../components/IssueChips";
import type { IssuePriority, IssueTypeColor, IssueTypeIcon, IssueTypeShape } from "../domain/types";
import { issueTypeColorValue, priorityLabel } from "../lib/format";
import { ChapterLane } from "./Chapter";
import { LABELS, TYPES, type DemoTypeLook, type LabelKey, type TypeKey } from "./demo";
import { heroFace, type HeroChoice } from "./hero";

const PRIORITIES: readonly IssuePriority[] = ["LOW", "MEDIUM", "HIGH"];

const COLORS: Record<IssueTypeColor, string> = {
  blue: "Blue",
  red: "Red",
  green: "Green",
  amber: "Amber",
  purple: "Purple",
  teal: "Teal",
  slate: "Slate",
};

const SHAPES: Record<IssueTypeShape, string> = { square: "Square", circle: "Circle", diamond: "Diamond" };

const ICONS: Record<IssueTypeIcon, string> = {
  "check-square": "Checkbox",
  bug: "Bug",
  "book-open": "Book",
  headset: "Headset",
  megaphone: "Megaphone",
  "file-text": "Document",
  flag: "Flag",
  layers: "Layers",
};

const PLAN: readonly [string, string][] = [
  ["Story points", "3"],
  ["Original estimate", "4h"],
  ["Remaining estimate", "4h"],
  ["Start date", "Dec 9"],
  ["Due date", "Dec 12"],
];

const keysOf = <Key extends string>(record: Record<Key, unknown>) => Object.keys(record) as Key[];

/** One option of a group: a real radio or checkbox, out of sight, and the product's own control drawn after it. */
function Option({
  kind = "radio",
  group,
  label,
  checked,
  disabled,
  onChange,
  className,
  children,
}: {
  kind?: "radio" | "checkbox";
  group: string;
  /** The name where the drawing has no words of its own. */
  label?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  className: string;
  children: ReactNode;
}) {
  return (
    <label className="wl-option" title={label}>
      <input
        aria-label={label}
        checked={checked}
        className="visually-hidden"
        disabled={disabled}
        name={`welcome-${group}`}
        onChange={onChange}
        type={kind}
      />
      <span className={`${className}${checked ? " is-active" : ""}`}>{children}</span>
    </label>
  );
}

/**
 * To Do: what an issue is before anybody has started it. The form is the
 * product's own pieces (§4.2, §4.30), and what is chosen in it is what HRB-42
 * looks like from here to the bottom of the page.
 */
export function ToDo({ choice, onChoose }: { choice: HeroChoice; onChoose: (next: HeroChoice) => void }) {
  const look = choice.looks[choice.type];
  const typeName = TYPES[choice.type].name;
  const paint = (part: Partial<DemoTypeLook>) =>
    onChoose({ ...choice, looks: { ...choice.looks, [choice.type]: { ...look, ...part } } });
  const toggleLabel = (key: LabelKey) =>
    onChoose({
      ...choice,
      // In the labels' own order, so the card does not shuffle as they come and go.
      labels: keysOf(LABELS).filter((label) => (label === key ? !choice.labels.includes(key) : choice.labels.includes(label))),
    });

  return (
    <section aria-labelledby="to-do-title" className="wl-chapter" id="to-do">
      <div className="wl-grid">
        <ChapterLane chapter={0} face={heroFace(choice, 0)} />
        <div className="wl-todo">
          <div className="wl-head">
            <h2 id="to-do-title">Say what needs doing.</h2>
            <p className="wl-lead">
              An issue starts with a type, a priority and a plan. Change its type, priority or labels here and{" "}
              <span className="wl-keep">HRB-42</span> changes with you, all the way down the page.
            </p>
          </div>

          <div className="wl-sheet wl-todo-type">
            <fieldset className="wl-field">
              <legend>Type</legend>
              <div className="wl-segments">
                {keysOf(TYPES).map((key: TypeKey) => (
                  <Option
                    checked={choice.type === key}
                    className="wl-segment"
                    group="type"
                    key={key}
                    onChange={() => onChoose({ ...choice, type: key })}
                  >
                    <TypeLookChip {...choice.looks[key]} />
                    {TYPES[key].name}
                  </Option>
                ))}
              </div>
            </fieldset>
            <fieldset className="wl-field">
              <legend>Colour of {typeName}</legend>
              <div className="wl-swatches">
                {keysOf(COLORS).map((color) => (
                  <Option
                    checked={look.color === color}
                    className="wl-swatch"
                    group="color"
                    key={color}
                    label={COLORS[color]}
                    onChange={() => paint({ color })}
                  >
                    <span style={{ background: issueTypeColorValue(color) }} />
                  </Option>
                ))}
              </div>
            </fieldset>
            <fieldset className="wl-field" disabled={look.icon !== null}>
              <legend>Shape</legend>
              <div className="wl-icons">
                {keysOf(SHAPES).map((shape) => (
                  <Option
                    checked={look.shape === shape}
                    className="issue-type-icon-option"
                    group="shape"
                    key={shape}
                    label={SHAPES[shape]}
                    onChange={() => paint({ shape })}
                  >
                    <TypeLookChip color={null} icon={null} shape={shape} />
                  </Option>
                ))}
              </div>
            </fieldset>
            <fieldset className="wl-field">
              <legend>Icon</legend>
              <div className="wl-icons">
                <Option
                  checked={look.icon === null}
                  className="issue-type-icon-option"
                  group="icon"
                  label="No icon"
                  onChange={() => paint({ icon: null })}
                >
                  <span className="issue-type-no-icon" />
                </Option>
                {keysOf(ICONS).map((icon) => (
                  <Option
                    checked={look.icon === icon}
                    className="issue-type-icon-option"
                    group="icon"
                    key={icon}
                    label={ICONS[icon]}
                    onChange={() => paint({ icon })}
                  >
                    <TypeLookChip color={null} icon={icon} shape={null} />
                  </Option>
                ))}
              </div>
            </fieldset>
          </div>
          <p className="wl-note wl-todo-type-note">
            Types are the project’s own. Name them, pick one of 7 colours, and one of 3 shapes or 8 icons.
          </p>

          <div className="wl-sheet wl-todo-marks">
            <fieldset className="wl-field">
              <legend>Priority</legend>
              <div className="wl-segments">
                {PRIORITIES.map((priority) => (
                  <Option
                    checked={choice.priority === priority}
                    className="wl-segment"
                    group="priority"
                    key={priority}
                    onChange={() => onChoose({ ...choice, priority })}
                  >
                    {priorityLabel(priority)}
                  </Option>
                ))}
              </div>
            </fieldset>
            <fieldset className="wl-field">
              <legend>Labels</legend>
              <div className="wl-labels">
                {keysOf(LABELS).map((key) => (
                  <Option
                    checked={choice.labels.includes(key)}
                    className="wl-label-option"
                    group="labels"
                    key={key}
                    kind="checkbox"
                    onChange={() => toggleLabel(key)}
                  >
                    {choice.labels.includes(key) ? (
                      <LabelChip label={LABELS[key]} />
                    ) : (
                      <span className="label-chip wl-label-off">{LABELS[key].name}</span>
                    )}
                  </Option>
                ))}
              </div>
            </fieldset>
          </div>
          <p className="wl-note wl-todo-marks-note">Labels belong to the project, and the board filters by them.</p>

          <dl className="wl-sheet wl-plan wl-todo-plan">
            {PLAN.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="wl-note wl-todo-plan-note">
            Story points, estimates, a start and a due date. On the issue, each is edited in place.
          </p>
        </div>
      </div>
    </section>
  );
}
