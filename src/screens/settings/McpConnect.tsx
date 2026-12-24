import { brand } from "../../lib/brand";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useCopied } from "../../hooks/useCopied";
import {
  CHATGPT_MCP_HELP_URL,
  CLAUDE_CONNECTOR_HELP_URL,
  CURSOR_MCP_HELP_URL,
  MCP_CLIENTS,
  OAUTH_APPS,
  TOKEN_PLACEHOLDER,
  cursorOAuthSnippet,
  mcpServerUrl,
  mcpSnippet,
  mcpSnippetPlace,
  type McpClient,
  type OAuthApp,
} from "../../lib/mcpConnect";
import { oauthOrigin } from "../../lib/connectRequest";

/**
 * "Connect an AI agent" (TAS-412): the Claude Code and Cursor snippets for
 * Taska's MCP server. Drawn twice — on the page, where the token is the
 * literal `YOUR_TOKEN`, and in the creating dialog right after a token was
 * issued, where it is that token's value. Nowhere else does a secret reach a
 * snippet, and it leaves with the dialog.
 *
 * The address comes from the build (`VITE_TASKA_MCP_URL`); without one there is
 * nothing to connect to, and the block says so in one line instead of offering
 * a snippet that points nowhere.
 *
 * `onSecretCopied` hears a snippet copy that reached the clipboard while the
 * snippet carried a real value — never the page's `YOUR_TOKEN` — so the
 * dialog knows the value is saved somewhere and stops holding `Esc` (§5.9).
 *
 * `company` is the companies build's (TAS-509, §5.9 «Access tokens — сборка
 * B2B»): every token works in one company, so the lead says which — on the
 * page «in that token’s company», in the dialog the token's own by name.
 */
export function McpConnect({
  token,
  headingLevel,
  onSecretCopied,
  company,
}: {
  token: string | null;
  headingLevel: 2 | 3;
  onSecretCopied?: () => void;
  company?: { name: string | null };
}) {
  const url = mcpServerUrl();
  const [client, setClient] = useState<McpClient>("claude-code");
  const headingId = useId();
  const Heading = headingLevel === 2 ? "h2" : "h3";

  return (
    <section aria-labelledby={headingId} className="mcp-connect">
      <Heading className="mcp-connect-title" id={headingId}>
        Connect an AI agent
      </Heading>
      <p className="settings-lead">
        {company
          ? token
            ? `${brand().name}’s MCP server lets an agent read and change your issues in ${company.name ?? "this company"} with this token.`
            : `${brand().name}’s MCP server lets an agent read and change your issues with one of these tokens, in that token’s company.`
          : token
            ? `${brand().name}’s MCP server lets an agent read and change your issues with this token.`
            : `${brand().name}’s MCP server lets an agent read and change your issues with one of these tokens.`}
      </p>
      {url ? (
        <>
          {/* §4.2 with `aria-pressed`, the product's segmented convention
              (TAS-299); pressing the chosen one does nothing. */}
          <div aria-label="Agent" className="segmented fit mcp-clients" role="group">
            {MCP_CLIENTS.map((option) => (
              <button
                aria-pressed={client === option.id}
                className={client === option.id ? "is-active" : ""}
                key={option.id}
                onClick={() => {
                  if (client !== option.id) setClient(option.id);
                }}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </div>
          {/* Keyed by the client, so a "Copied" said about one snippet is not
              left standing under the other. */}
          <McpSnippet
            client={client}
            key={client}
            onCopied={token ? onSecretCopied : undefined}
            text={mcpSnippet(client, url, token ?? TOKEN_PLACEHOLDER)}
          />
          <p className="mcp-note">Keep tokens out of project files that are shared or committed.</p>
        </>
      ) : (
        <p className="mcp-unavailable">The MCP server is not available yet.</p>
      )}
    </section>
  );
}

/**
 * "Connect an AI app" (TAS-414), under Settings → Connected apps' list: how an
 * app comes to be in that list. Claude, ChatGPT and Cursor add Taska's MCP
 * server and connect through Taska's own sign-in and consent — no token
 * changes hands, which is why Claude Code and scripts, which do take one, are
 * sent on to Access tokens (TAS-412) in the last line.
 *
 * One app's steps at a time, chosen as "Connect an AI agent" chooses its
 * snippet. The steps say the intended path and nothing else (AGENTS.md, no
 * compensations for the backend). Without a server address there is nothing
 * to connect to, and everything under the lead is one line.
 *
 * In the companies build (`companies`; DESIGN.md §5.9 «Connect an AI app —
 * сборка B2B», TAS-544) the authorization server's origin decides: it is the
 * build's statement that its stand's consent page hands the reader to the
 * step choosing a company (`VITE_TASKA_OAUTH_ORIGIN`, §4.51). Without it, the
 * heading stays and its lead, picker and steps are one line (TAS-509) — in
 * company mode the consent page refuses Allow without a chosen company. With
 * it, the B2B lead, and then the steps — each app's last one says the company
 * is chosen there — or, without a server address, the line saying so. The
 * note sending Claude Code and scripts to Access tokens stays in every case.
 */
export function ConnectAiApp({ companies = false }: { companies?: boolean }) {
  const url = mcpServerUrl();
  const [app, setApp] = useState<OAuthApp>("claude");
  const headingId = useId();
  const tokenNote = (
    <p className="mcp-note">
      For Claude Code or a script,{" "}
      <Link className="admin-note-link" to="/settings/tokens">
        create an access token
      </Link>{" "}
      instead.
    </p>
  );

  if (companies && oauthOrigin() === null) {
    return (
      <section aria-labelledby={headingId} className="mcp-connect">
        <h2 className="mcp-connect-title" id={headingId}>
          Connect an AI app
        </h2>
        <p className="tokens-unoffered">This version of {brand().name} can’t connect apps to a company yet.</p>
        {tokenNote}
      </section>
    );
  }

  return (
    <section aria-labelledby={headingId} className="mcp-connect">
      <h2 className="mcp-connect-title" id={headingId}>
        Connect an AI app
      </h2>
      <p className="settings-lead">
        {companies
          ? `Claude, ChatGPT and Cursor can work in ${brand().name} as you through ${brand().name}’s MCP server. You sign in to ${brand().name}, choose one company for the app and what to allow, and the app then appears in this list.`
          : `Claude, ChatGPT and Cursor can work in ${brand().name} as you through ${brand().name}’s MCP server. You sign in to ${brand().name} and choose what to allow, and the app then appears in this list.`}
      </p>
      {url ? (
        <>
          {/* §4.2 with `aria-pressed`, as "Connect an AI agent" picks its
              agent (TAS-299); pressing the chosen one does nothing. */}
          <div aria-label="App" className="segmented fit mcp-clients" role="group">
            {OAUTH_APPS.map((option) => (
              <button
                aria-pressed={app === option.id}
                className={app === option.id ? "is-active" : ""}
                key={option.id}
                onClick={() => {
                  if (app !== option.id) setApp(option.id);
                }}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </div>
          {/* Keyed by the app, so a "Copied" said under one app's steps is not
              left standing under another's. */}
          <AppSteps app={app} companies={companies} key={app} url={url} />
          {tokenNote}
        </>
      ) : (
        <>
          <p className="mcp-unavailable">The MCP server is not available yet.</p>
          {/* TAS-414 had no note here; the companies build keeps it in every case (§5.9). */}
          {companies ? tokenNote : null}
        </>
      )}
    </section>
  );
}

/** Each app's last step: the companies build chooses a company between signing in and allowing (§5.9, TAS-544). */
const LAST_STEP: Record<OAuthApp, { today: string; companies: string }> = {
  claude: {
    today: `Choose Connect, sign in to ${brand().name} and allow access.`,
    companies: `Choose Connect, sign in to ${brand().name}, choose a company and allow access.`,
  },
  chatgpt: {
    today: `Set authentication to OAuth and create the plugin, then sign in to ${brand().name} and allow access.`,
    companies: `Set authentication to OAuth and create the plugin, then sign in to ${brand().name}, choose a company and allow access.`,
  },
  cursor: {
    today: `In Cursor’s MCP settings, connect the server you added, then sign in to ${brand().name} and allow access.`,
    companies: `In Cursor’s MCP settings, connect the server you added, then sign in to ${brand().name}, choose a company and allow access.`,
  },
};

/** One app's numbered steps, from opening its MCP settings to Taska's consent. */
function AppSteps({ app, url, companies }: { app: OAuthApp; url: string; companies: boolean }) {
  const placeId = useId();
  const last = companies ? LAST_STEP[app].companies : LAST_STEP[app].today;

  if (app === "claude") {
    return (
      <ol className="mcp-steps">
        <li>
          <p className="mcp-step-text">In Claude, open Customize → Connectors, choose Add, then Add custom connector.</p>
          <HelpLink href={CLAUDE_CONNECTOR_HELP_URL}>How to add a custom connector</HelpLink>
        </li>
        <li>
          <div className="mcp-snippet-wrap">
            <p className="mcp-step-text" id={placeId}>
              Name it {brand().name} and paste this server address:
            </p>
            <McpCopyBox describedBy={placeId} label="Copy the server address" text={url} what="address" />
          </div>
        </li>
        <li>
          <p className="mcp-step-text">{last}</p>
        </li>
      </ol>
    );
  }

  if (app === "chatgpt") {
    return (
      <ol className="mcp-steps">
        <li>
          <p className="mcp-step-text">In ChatGPT, open Plugins, choose Add, then Add custom MCP server.</p>
          <HelpLink href={CHATGPT_MCP_HELP_URL}>How to add a custom MCP server</HelpLink>
        </li>
        <li>
          <div className="mcp-snippet-wrap">
            <p className="mcp-step-text" id={placeId}>
              Name it {brand().name}, choose Public endpoint and paste this server address:
            </p>
            <McpCopyBox describedBy={placeId} label="Copy the server address" text={url} what="address" />
          </div>
        </li>
        <li>
          <p className="mcp-step-text">{last}</p>
        </li>
      </ol>
    );
  }

  return (
    <ol className="mcp-steps">
      <li>
        <div className="mcp-snippet-wrap">
          <p className="mcp-step-text" id={placeId}>
            Add this to ~/.cursor/mcp.json:
          </p>
          <McpCopyBox
            describedBy={placeId}
            label="Copy the Cursor configuration"
            text={cursorOAuthSnippet(url)}
            what="configuration"
          />
        </div>
        <HelpLink href={CURSOR_MCP_HELP_URL}>Cursor’s MCP guide</HelpLink>
      </li>
      <li>
        <p className="mcp-step-text">{last}</p>
      </li>
    </ol>
  );
}

/**
 * The app maker's own guide, on a line of its own under a step. Away from
 * Taska the way Settings already leaves it ("Open Telegram bot", §5.9): a new
 * tab, `ExternalLink` after the words.
 */
function HelpLink({ href, children }: { href: string; children: string }) {
  return (
    <a className="admin-note-link mcp-help-link" href={href} rel="noopener noreferrer" target="_blank">
      {children}
      <ExternalLink aria-hidden="true" size={13} strokeWidth={1.5} />
    </a>
  );
}

/** One snippet: where it goes, said above it, and the text with its Copy. */
function McpSnippet({ client, text, onCopied }: { client: McpClient; text: string; onCopied?: () => void }) {
  const placeId = useId();

  return (
    <div className="mcp-snippet-wrap">
      <p className="mcp-snippet-place" id={placeId}>
        {mcpSnippetPlace(client)}
      </p>
      <McpCopyBox
        describedBy={placeId}
        label={client === "claude-code" ? "Copy the Claude Code command" : "Copy the Cursor configuration"}
        onCopied={onCopied}
        text={text}
        what={client === "claude-code" ? "command" : "configuration"}
      />
    </div>
  );
}

type CopiedText = "command" | "configuration" | "address";

const COPIED: Record<CopiedText, string> = {
  command: "Command copied.",
  configuration: "Configuration copied.",
  address: "Address copied.",
};

/**
 * The text in a mono block, and Copy with its answer in a persistent polite
 * region. The block wraps rather than scrolls — a scroller would be a Tab stop
 * of its own, and the copy is exact either way. A refused clipboard selects
 * the text, so the reader's own copy is one key away (the honesty rule
 * `useCopied` states).
 *
 * A fragment, drawn inside the caller's `.mcp-snippet-wrap` under the line
 * that says where the text goes; `describedBy` is that line's id.
 */
function McpCopyBox({
  text,
  what,
  label,
  describedBy,
  onCopied,
}: {
  text: string;
  what: CopiedText;
  label: string;
  describedBy: string;
  onCopied?: () => void;
}) {
  const [copyState, copy] = useCopied(onCopied);
  const codeRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (copyState !== "failed" || !codeRef.current) return;
    window.getSelection()?.selectAllChildren(codeRef.current);
  }, [copyState]);

  const coarse = typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)").matches ?? false);
  const status =
    copyState === "copied"
      ? COPIED[what]
      : copyState === "failed"
        ? coarse
          ? `Couldn’t copy the ${what} automatically. Touch and hold the text to copy it.`
          : `Couldn’t copy the ${what} automatically. It’s selected — press Ctrl+C or ⌘C to copy it.`
        : "";

  return (
    <>
      <div className="mcp-snippet">
        <pre aria-describedby={describedBy} className="mcp-snippet-code" ref={codeRef}>
          <code>{text}</code>
        </pre>
        <button aria-label={label} className="secondary-button compact-button" onClick={() => copy(text)} type="button">
          {copyState === "copied" ? <Check aria-hidden="true" size={13} /> : <Copy aria-hidden="true" size={13} />}
          Copy
        </button>
      </div>
      <p className="mcp-copy-status" data-outcome={copyState === "failed" ? "failed" : undefined} role="status">
        {status}
      </p>
    </>
  );
}
