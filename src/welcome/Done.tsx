import { Search } from "lucide-react";
import { useId, useState } from "react";
import { SEARCH_QUERY_MIN_LENGTH } from "../api/TaskaApi";
import { PriorityBarsView, TypeLookChip } from "../components/IssueChips";
import { brand } from "../lib/brand";
import { priorityLabel } from "../lib/format";
import { searchIssues } from "./board";
import { ChapterLane } from "./Chapter";
import { HERO_KEY, INITIAL_COLUMNS, PEOPLE, TYPES, statusName, type Columns, type DemoIssue } from "./demo";
import { heroFace, type HeroChoice } from "./hero";

const BRAND = brand();

/** The board as this chapter leaves it: HRB-42 is done. */
const FINAL_COLUMNS: Columns = {
  ...INITIAL_COLUMNS,
  TODO: INITIAL_COLUMNS.TODO.filter((key) => key !== HERO_KEY),
  DONE: [HERO_KEY, ...INITIAL_COLUMNS.DONE],
};

/**
 * Mark's inbox, the newest first, in the words the backend writes. He is told
 * of all three because he is both: assigned to HRB-42, and one of its watchers
 * (`InProgress`), who alone hear of a comment. None of them is his own doing,
 * which nobody is told of: Sofia commented on Dec 9, Anna assigned it to him on
 * Dec 10 and approved it on Dec 12, two minutes before this list is read. The
 * file on HRB-42 is his own for the same reason: anybody else's would be a
 * fourth row here.
 */
const INBOX: readonly { title: string; body: string; when: string; unread?: boolean }[] = [
  { title: "Status changed", body: `The status of ${HERO_KEY} changed`, when: "2m ago", unread: true },
  { title: "Issue assigned to you", body: `${HERO_KEY} was assigned to you`, when: "2d ago" },
  { title: "New comment", body: `New comment on ${HERO_KEY}`, when: "3d ago" },
];

type Channel = "taska" | "email" | "telegram";

/** Settings → Notifications (§5.9) in the product's words, for an account with Telegram connected; `heard` is the caption's. */
const CHANNELS: readonly { key: Channel; name: string; about: string; heard: string }[] = [
  {
    key: "taska",
    name: `In ${BRAND.name}`,
    about: `Notifications in your ${BRAND.name} inbox for this company.`,
    heard: `in ${BRAND.name}`,
  },
  { key: "email", name: "Email", about: "mark@example.com", heard: "by email" },
  { key: "telegram", name: "Telegram", about: PEOPLE.mark.displayName, heard: "in Telegram" },
];

/** "in Ladzu", "in Ladzu and by email", "in Ladzu, by email and in Telegram". */
const listed = (words: readonly string[]) =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

/**
 * Done: who hears about it and where, how it is found again and what happens
 * to a project that is over.
 */
export function Done({ choice, startUrl }: { choice: HeroChoice; startUrl: string }) {
  return (
    <section aria-labelledby="done-title" className="wl-chapter" id="done">
      <div className="wl-grid">
        <ChapterLane chapter={3} face={heroFace(choice, 3)} />
        <div className="wl-told">
          <div className="wl-head">
            <h2 id="done-title">The people on it are told.</h2>
            <p className="wl-lead">
              The assignee and the watchers hear when <span className="wl-keep">HRB-42</span> moves, except whoever moved it.
              In {BRAND.name}, by email or in Telegram: each person chooses.
            </p>
          </div>

          <figure className="wl-message is-inbox">
            <div className="wl-bell">
              <div className="wl-bell-head">
                <strong>Notifications</strong>
              </div>
              {INBOX.map((row) => (
                <div className="notification-item is-inert" key={row.title}>
                  <span className={`read-dot${row.unread ? " is-unread" : ""}`} />
                  <span>
                    {row.unread ? <span className="visually-hidden">Unread: </span> : null}
                    <strong>{row.title}</strong>
                    <em>{row.body}</em>
                    <small>{row.when}</small>
                  </span>
                </div>
              ))}
            </div>
            <figcaption>
              Mark’s inbox. He is assigned to <span className="wl-keep">{HERO_KEY}</span> and watches it.
            </figcaption>
          </figure>

          <ChannelsDemo />

          <SearchDemo choice={choice} />

          <div className="wl-link">
            <p className="wl-mono wl-address">
              {BRAND.host}/#/c/…/
              <wbr />
              <span className="wl-keep">browse/{HERO_KEY}</span>
            </p>
            <p className="wl-note">
              Every issue has a short link. It opens for the people in the project and gives nothing away to anyone else.
            </p>
          </div>

          <ul className="wl-after">
            <li>The Done column shows what changed in the last two weeks, or everything.</li>
            <li>Archive a finished project: it becomes read-only and leaves the list.</li>
            <li>Take your projects and issues with you as JSON in a ZIP, with their files if you want them.</li>
          </ul>

          {/* A phone's bar is gone by now (§5.11), and the next action is the whole list away. */}
          <a className="primary-button wl-action wl-phone-action" href={startUrl}>
            Get started
          </a>
        </div>
      </div>
    </section>
  );
}

/**
 * Where those messages go: the product's own three rows and switches (§4.29,
 * §5.9), for Mark, working. Nothing is sent anywhere; the caption says what the
 * choice comes to.
 */
function ChannelsDemo() {
  const [on, setOn] = useState<Record<Channel, boolean>>({ taska: true, email: true, telegram: false });
  const id = useId();
  const heard = CHANNELS.filter(({ key }) => on[key]).map((channel) => channel.heard);
  return (
    <figure className="wl-message is-channels">
      <div className="wl-sheet wl-channels">
        <h3 className="settings-notifications-title">Notifications</h3>
        <p className="settings-lead">Choose where to receive updates about your work in this company.</p>
        {CHANNELS.map(({ key, name, about }) => (
          <div className="settings-notification-row" key={key}>
            <div>
              <h4 className="settings-row-title" id={`${id}-${key}`}>
                {name}
              </h4>
              <p className="settings-row-description" id={`${id}-${key}-about`}>
                {about}
              </p>
            </div>
            <button
              aria-checked={on[key]}
              aria-describedby={`${id}-${key}-about`}
              aria-labelledby={`${id}-${key}`}
              className="notification-switch"
              onClick={() => setOn((current) => ({ ...current, [key]: !current[key] }))}
              role="switch"
              type="button"
            >
              <span aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
      <figcaption>
        {heard.length ? `Mark’s settings. He hears ${listed(heard)}.` : "Mark’s settings. He hears nothing until he turns one on."}
      </figcaption>
    </figure>
  );
}

/** The search of the top bar (§4.20) over the example's ten issues: the same field, rows and sentences. */
function SearchDemo({ choice }: { choice: HeroChoice }) {
  const [query, setQuery] = useState("scan");
  // HRB-42 looks here as it does on its card.
  const face = (issue: DemoIssue) =>
    issue.key === HERO_KEY
      ? heroFace(choice, 3)
      : { typeName: TYPES[issue.type].name, look: TYPES[issue.type].look, priority: issue.priority };
  const wanted = query.trim();
  const hits = wanted.length < SEARCH_QUERY_MIN_LENGTH ? [] : searchIssues(FINAL_COLUMNS, wanted);
  return (
    <div className="wl-search">
      <p className="wl-note">
        Find an issue by its key, or by any word in its title or description, in every project you can see in the company.
      </p>
      <label className="search-box">
        <Search aria-hidden="true" size={14} />
        <input
          aria-label="Search the example’s issues"
          autoComplete="off"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search issues"
          type="search"
          value={query}
        />
      </label>
      <div className="wl-hits">
        {hits.length ? (
          <ul className="global-search-list">
            {hits.map(({ issue, status }) => {
              const { look, typeName, priority } = face(issue);
              return (
                <li className="global-search-option" key={issue.key}>
                  <TypeLookChip {...look} title={typeName} />
                  <span className="global-search-key">{issue.key}</span>
                  <span className="global-search-summary">{issue.summary}</span>
                  <span className="global-search-note">{statusName(status)}</span>
                  <PriorityBarsView priority={priority} title={`${priorityLabel(priority)} priority`} />
                </li>
              );
            })}
          </ul>
        ) : null}
        <p className={hits.length ? "global-search-foot" : "global-search-state"} role="status">
          {hits.length
            ? `${hits.length} ${hits.length === 1 ? "match" : "matches"}.`
            : wanted.length < SEARCH_QUERY_MIN_LENGTH
              ? `Type at least ${SEARCH_QUERY_MIN_LENGTH} characters to search.`
              : `No issues match “${wanted}”.`}
        </p>
      </div>
    </div>
  );
}
