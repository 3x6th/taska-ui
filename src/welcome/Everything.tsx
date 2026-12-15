import type { ReactNode } from "react";
import { CategoryDot } from "../components/IssueChips";
import { brand } from "../lib/brand";

const BRAND = brand();

/** MCP tool names, in the mono they are typed in. */
const Tools = ({ names }: { names: readonly string[] }) => (
  <>
    {names.map((name, index) => (
      <span key={name}>
        <code>{name}</code>
        {index < names.length - 1 ? ", " : ""}
      </span>
    ))}
  </>
);

/** Every capability the product has, once (PRODUCT.md). Names in the product's own words. */
const GROUPS: readonly { name: string; entries: readonly [string, ReactNode][] }[] = [
  {
    name: "Board",
    entries: [
      ["Columns", "One for each status of the workflow, with its count."],
      ["Drag and drop", "With a mouse or by touch. The status buttons in the issue do the same."],
      ["New issues", "Start one in the column it belongs to."],
      ["Filters", "By type, assignee, label or text."],
      ["Done", "The last two weeks, or everything."],
    ],
  },
  {
    name: "Issue",
    entries: [
      ["Types", "Task, Bug and Story, then the project’s own."],
      ["Priority", "Low, Medium or High."],
      ["Planning", "Story points, original and remaining estimate, start and due date, time spent."],
      ["Edit in place", "The title, the description, the type, the priority, the assignee and the plan."],
      ["Two layouts", "Open an issue in a side panel or a centered window."],
      ["Links", "Blocks, Relates to, Duplicates, and the other end of each."],
      ["Comments", "Edit or delete your own."],
      ["Attachments", "JPEG, PNG, WebP, PDF, text, CSV, Markdown, HTML, JSON, XML, YAML and ZIP."],
      ["Work log", "1h 30m, 90m or 1.5h: write it the way you say it."],
      ["Watchers", "Follow an issue without being assigned to it."],
      ["Activity", "Who did what, when, and whether an app did it."],
      ["Address", "A short link by key, and a full link that opens on the board."],
      ["Search", "By key, title or description, across every project you can see in the company."],
    ],
  },
  {
    name: "Project",
    entries: [
      ["Identity", "A name, a key, a description and a colour."],
      ["Roles", "Admin, Member and Viewer."],
      ["Issue types", "7 colours, 3 shapes, 8 icons."],
      ["Workflows", "Your statuses and transitions, bound to the types you choose."],
      ["Labels", "Named and coloured by the project."],
      ["Archive", "Read-only, and out of the list."],
    ],
  },
  {
    name: "Company",
    entries: [
      ["Several companies", "One account, and a switcher between them."],
      ["General", "Rename the company or pause it."],
      ["Members", "Owner, Admin and Member. Suspend, reactivate, remove or leave."],
      ["Invitations", "By email, with the projects a person starts with."],
      ["Activity log", "With filters, for the owner and admins."],
      ["Export", "Projects and issues as JSON in a ZIP, with files if you want them."],
    ],
  },
  {
    name: "You",
    entries: [
      ["Profile", "Your name and your photo."],
      ["Notifications", `In ${BRAND.name}, by email and in Telegram, each switched on its own.`],
      ["Theme", "Light and dark."],
      ["Account", "Recover a password, change your email, delete the account."],
      ["Phone", `The same ${BRAND.name} in a phone’s browser.`],
    ],
  },
  {
    name: "AI and API",
    entries: [
      ["MCP server", "An AI app signs in as you, for one company you choose."],
      ["Access", "Read, or read and write."],
      ["Connected apps", "Every app you connected, each with a way to disconnect it."],
      ["Access tokens", "7, 30 or 90 days, read or read and write, revoked at any time."],
      [
        "Tools that read",
        <Tools
          key="read"
          names={[
            "whoami",
            "list_projects",
            "get_project",
            "get_board",
            "get_issue",
            "search_issues",
            "search_users",
            "list_comments",
            "list_worklogs",
            "list_notifications",
          ]}
        />,
      ],
      [
        "Tools that write",
        <Tools
          key="write"
          names={[
            "create_issue",
            "update_issue",
            "transition_issue",
            "assign_issue",
            "add_comment",
            "log_work",
            "add_label",
            "remove_label",
            "link_issues",
            "watch_issue",
            "unwatch_issue",
            "mark_notifications_read",
          ]}
        />,
      ],
    ],
  },
];

/** The whole product in type alone (DESIGN.md §5.11): a group in the first lane, its entries across the other three. */
export function Everything() {
  return (
    <section aria-labelledby="everything-title" className="wl-all" id="everything">
      <div className="wl-grid">
        <h2 id="everything-title">All of it, in one list.</h2>
        {GROUPS.map((group) => (
          <div className="wl-all-group" key={group.name}>
            <h3>{group.name}</h3>
            <dl>
              {group.entries.map(([name, fact]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{fact}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}

/** To Do again, with nothing in it yet. */
export function Close({ startUrl }: { startUrl: string }) {
  return (
    <section aria-labelledby="close-title" className="wl-close">
      <div className="wl-grid">
        <div aria-hidden="true" className="wl-close-lane">
          <div className="column-head">
            <CategoryDot category="TODO" />
            <strong>To Do</strong>
            <span className="count-pill">0</span>
          </div>
          <div className="wl-close-slot">New issue</div>
        </div>
        <div className="wl-close-text">
          <h2 id="close-title">What needs doing?</h2>
          <p className="wl-lead">Open {BRAND.name} and write the first one down.</p>
          <a className="primary-button wl-action" href={startUrl}>
            Get started
          </a>
        </div>
      </div>
    </section>
  );
}
