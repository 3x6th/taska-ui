import { Search } from "lucide-react";
import { useState } from "react";
import { SEARCH_QUERY_MIN_LENGTH } from "../api/TaskaApi";
import { PriorityBarsView, TypeLookChip } from "../components/IssueChips";
import { TaskaLogo } from "../components/TaskaLogo";
import { priorityLabel } from "../lib/format";
import { searchIssues } from "./board";
import { ChapterLane } from "./Chapter";
import { HERO_KEY, INITIAL_COLUMNS, TYPES, statusName, type Columns, type DemoIssue } from "./demo";
import { heroFace, type HeroChoice } from "./hero";

/** The board as this chapter leaves it: HRB-42 is done. */
const FINAL_COLUMNS: Columns = {
  ...INITIAL_COLUMNS,
  TODO: INITIAL_COLUMNS.TODO.filter((key) => key !== HERO_KEY),
  DONE: [HERO_KEY, ...INITIAL_COLUMNS.DONE],
};

/** The notification's own words, the same in all three channels: what the backend writes when an issue changes status. */
const TITLE = "Status changed";
const BODY = `The status of ${HERO_KEY} changed`;

/**
 * Done: who hears about it, how it is found again and what happens to a
 * project that is over.
 */
export function Done({ choice }: { choice: HeroChoice }) {
  return (
    <section aria-labelledby="done-title" className="wl-chapter" id="done">
      <div className="wl-grid">
        <ChapterLane chapter={3} face={heroFace(choice, 3)} />
        <div className="wl-told">
          <div className="wl-head">
            <h2 id="done-title">Nobody has to ask.</h2>
            <p className="wl-lead">
              When <span className="wl-keep">HRB-42</span> moves, the people on it hear about it where they choose: in Taska, by email or in Telegram.
            </p>
          </div>

          <figure className="wl-message is-bell">
            <div className="wl-bell">
              <div className="wl-bell-head">
                <strong>Notifications</strong>
              </div>
              <div className="notification-item is-inert">
                <span className="read-dot is-unread" />
                <span>
                  <strong>{TITLE}</strong>
                  <em>{BODY}</em>
                  <small>2m ago</small>
                </span>
              </div>
              <div className="notification-item is-inert">
                <span className="read-dot" />
                <span>
                  <strong>New comment</strong>
                  <em>New comment on {HERO_KEY}</em>
                  <small>3d ago</small>
                </span>
              </div>
            </div>
            <figcaption>In Taska</figcaption>
          </figure>

          <figure className="wl-message is-mail">
            <div className="wl-mail">
              <div className="wl-mail-subject">{TITLE}</div>
              <div className="wl-mail-card">
                <TaskaLogo compact />
                <p className="wl-mono wl-mail-key">{HERO_KEY}</p>
                <p className="wl-mail-title">{TITLE}</p>
                <p className="wl-mail-body">{BODY}</p>
                <span className="wl-mail-button">Open {HERO_KEY}</span>
              </div>
            </div>
            <figcaption>By email</figcaption>
          </figure>

          <figure className="wl-message is-telegram">
            <div className="wl-telegram">
              <div className="wl-telegram-bubble">
                <p>{TITLE}</p>
                <p>{BODY}</p>
                <small>11:40</small>
              </div>
              <div className="wl-telegram-button">Open in Taska</div>
            </div>
            <figcaption>In Telegram</figcaption>
          </figure>

          <SearchDemo choice={choice} />

          <div className="wl-link">
            <p className="wl-mono wl-address">taska.ozero.dev/#/browse/{HERO_KEY}</p>
            <p className="wl-note">
              A short link for every issue. It opens for the people in the project and gives nothing away to anyone else.
            </p>
          </div>

          <ul className="wl-after">
            <li>The Done column shows what changed in the last two weeks, or everything.</li>
            <li>A finished project becomes read-only and leaves the list.</li>
            <li>Take your projects and issues with you as JSON in a ZIP, with their files if you want them.</li>
          </ul>
        </div>
      </div>
    </section>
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
        Find an issue by its key, or by any word in its title or description, in every project you can see.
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
