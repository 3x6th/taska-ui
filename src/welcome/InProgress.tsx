import { FileText } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar } from "../components/Avatar";
import { brand } from "../lib/brand";
import { ChapterLane } from "./Chapter";
import { PEOPLE, issueByKey } from "./demo";
import { heroFace, type HeroChoice } from "./hero";
import { IssueFace } from "./IssueFace";

const BRAND = brand();
const { anna, mark, sofia } = PEOPLE;
const linked = issueByKey("HRB-41");

/** A piece of the issue's record as the panel draws it, and what it is for beside it. */
function Piece({ area, note, children }: { area: string; note: string; children: ReactNode }) {
  return (
    <>
      <div className={`wl-sheet wl-piece is-${area}`}>{children}</div>
      <p className={`wl-note is-${area}-note`}>{note}</p>
    </>
  );
}

/**
 * In Progress: the card in the middle and everything that is on it around it —
 * the pieces of the issue panel (§4.10, §4.21–§4.26) in the product's markup,
 * with nothing to press in them. Then, across the whole page, the same card
 * in the hands of an AI app.
 */
export function InProgress({ choice }: { choice: HeroChoice }) {
  return (
    <section aria-labelledby="in-progress-title" className="wl-chapter" id="in-progress">
      <div className="wl-grid">
        <ChapterLane chapter={1} face={heroFace(choice, 1)} />
        <div className="wl-record-text">
          <div className="wl-head">
            <h2 id="in-progress-title">Everything about it stays on it.</h2>
            <p className="wl-lead">
              Comments, files, hours, links and history live on the issue, so nobody has to search a chat for the decision.
            </p>
          </div>

          <Piece area="comments" note="Edit or delete your own.">
            <h3>Comments</h3>
            <div className="comment-item">
              <Avatar decorative size="sm" user={sofia} />
              <div className="comment-main">
                <div className="comment-head">
                  <strong>{sofia.displayName}</strong>
                  <time>Dec 9, 14:20</time>
                </div>
                <p className="comment-text">
                  Reproduced at North Pier. It only happens when the gate loses the network for a second.
                </p>
              </div>
            </div>
          </Piece>

          <Piece area="worklog" note="Write 1h 30m, pick the day, add a note. The issue keeps the total.">
            <div className="worklog-heading">
              <h3>Work log</h3>
              <p className="worklog-total">1h 30m logged</p>
            </div>
            <div className="worklog-row">
              <Avatar decorative size="sm" user={mark} />
              <div className="worklog-main">
                <div className="worklog-head">
                  <strong>{mark.displayName}</strong>
                  <span className="worklog-duration">1h 30m</span>
                  <time>Dec 10</time>
                </div>
                <p className="worklog-comment">Traced the retry in the scan handler</p>
              </div>
            </div>
          </Piece>

          <Piece area="activity" note="Who changed what, and when.">
            <h3>Activity</h3>
            <div className="activity-item">
              <span className="activity-line" />
              <Avatar decorative size="sm" user={anna} />
              <div>
                <p>
                  <strong>{anna.displayName}</strong> assigned {mark.displayName}
                </p>
                <time>Dec 10, 09:58</time>
              </div>
            </div>
            <div className="activity-item">
              <span className="activity-line" />
              <Avatar decorative size="sm" user={mark} />
              <div>
                <p>
                  <strong>{mark.displayName}</strong> moved To Do to In Progress
                </p>
                <time>Dec 10, 10:05</time>
              </div>
            </div>
            <div className="activity-item">
              <Avatar decorative size="sm" user={mark} />
              <div>
                <p>
                  <strong>{mark.displayName}</strong> logged 1h 30m
                </p>
                <time>Dec 10, 17:40</time>
              </div>
            </div>
          </Piece>
        </div>

        <div className="wl-record-side">
          <Piece
            area="files"
            note="JPEG, PNG or WebP, PDF, text, CSV, Markdown, JSON or ZIP, opened or downloaded from the issue."
          >
            <h3>Attachments</h3>
            <div className="attachment-open is-inert">
              <FileText aria-hidden="true" className="attachment-icon" size={16} strokeWidth={1.8} />
              <span className="attachment-name">gate-log-dec-08.csv</span>
              <span className="attachment-meta">84 KB · {mark.displayName} · Dec 9, 15:40</span>
            </div>
          </Piece>

          <Piece area="links" note="Blocks, relates to, duplicates, shown on both issues.">
            <h3>Links</h3>
            <div className="issue-link-open is-inert">
              <span className="issue-link-relation">Relates to</span>
              <span className="issue-key">{linked.key}</span>
              <span className="issue-link-summary">{linked.summary}</span>
            </div>
          </Piece>

          <Piece area="watchers" note="Follow an issue without being assigned to it.">
            <h3>Watchers</h3>
            <div className="watcher-list">
              {[anna, mark, sofia].map((person) => (
                <div className="watcher-row" key={person.id}>
                  <Avatar decorative size="sm" user={person} />
                  <span className="watcher-name">{person.displayName}</span>
                </div>
              ))}
            </div>
          </Piece>
        </div>
      </div>

      <AiField choice={choice} />
    </section>
  );
}

/** The tool calls of the example, by the names the MCP server gives them. */
const CALLS: readonly { tool: string; what: ReactNode }[] = [
  { tool: "log_work", what: "1h 30m on HRB-42" },
  { tool: "add_comment", what: "“The scanner now ignores a repeat within five seconds.”" },
  { tool: "transition_issue", what: "HRB-42, In Progress to In Review" },
];

/** The page's one accent band (DESIGN.md §5.11). */
function AiField({ choice }: { choice: HeroChoice }) {
  return (
    <section aria-labelledby="ai-title" className="wl-band">
      <div className="wl-grid">
        <div className="wl-lane is-on-accent" data-lane={1}>
          {/* The chapter's card is above, sticky to the end of its own lane; this band has its own, and a
              screen reader has met HRB-42 in this chapter already. */}
          <div aria-hidden="true" className="issue-card wl-card">
            <IssueFace issue={heroFace(choice, 1)} />
          </div>
        </div>
        <div className="wl-ai-head">
          <h2 id="ai-title">Hand it to your AI app.</h2>
          <p className="wl-lead">
            {BRAND.name} has an MCP server. Connect an AI app and it works on the same issues you do, in one company you
            choose, within your own role.
          </p>
        </div>
        <div className="wl-ai-talk">
          <p className="wl-talk-label">An example conversation</p>
          <p className="wl-talk-you">
            <span className="wl-talk-who">You</span>
            HRB-42 is fixed. Log an hour and a half, say what changed and send it to review.
          </p>
          <ol className="wl-talk-calls">
            {CALLS.map((call) => (
              <li key={call.tool}>
                <code>{call.tool}</code>
                <span>{call.what}</span>
              </li>
            ))}
          </ol>
          <p className="wl-talk-app">
            <span className="wl-talk-who">Your AI app</span>
            Done. HRB-42 is in review.
          </p>
        </div>
        <div className="wl-ai-notes">
          <p className="wl-note">Read only, or read and write. You decide when you connect it.</p>
          <p className="wl-note">
            Settings has the steps for connecting Claude, and lists every app you connected. Disconnect any of them there.
          </p>
          <p className="wl-note">
            Access tokens for your own scripts last 7, 30 or 90 days, and you can revoke one at any time.
          </p>
        </div>
      </div>
    </section>
  );
}
