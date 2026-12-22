import { brand } from "../../lib/brand";
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMutation } from "../../hooks/useMutation";
import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  ACCESS_TOKEN_NAME_MAX_LENGTH,
  accessTokenLifetimes,
  defaultAccessTokenLifetime,
  tenantTokenLifetimes,
  type AccessTokenScopes,
} from "../../api/accessTokens";
import { taskaApi } from "../../api/client";
import { apiErrorFacts, isUndeployedRoute } from "../../api/errors";
import { UNDEPLOYED_ROUTE_MESSAGE, type CreateTenantAccessTokenInput } from "../../api/TaskaApi";
import { newIdempotencyKey } from "../../api/tenantCreation";
import { ApiNotice } from "../../components/ApiNotice";
import { useCompanyAddress } from "../../lib/companyAddress";
import { ErrorNote } from "../../components/ErrorNote";
import { Modal } from "../../components/Modal";
import type { AccessToken, AccessTokenList, IssuedAccessToken } from "../../domain/types";
import { useCompanies, useCompanyName } from "../../hooks/useCompanies";
import { useCopied } from "../../hooks/useCopied";
import { focusNonControl } from "../../lib/inputModality";
import { ME_QUERY_KEY } from "../../lib/ownAvatarLink";
import { resendOnceIfVoided } from "./accountRequests";
import { accessTokensKey, accessTokensOptions } from "./accessTokensQuery";
import {
  accessTokenAccessLabel,
  accessTokenDatesText,
  accessTokenExpiryText,
  createRefusalText,
  expiryDayFromNow,
  expiryLabel,
  revokeRefusalWords,
} from "./accessTokenText";
import {
  TOKEN_LIMITS_NOTE,
  companyFactNote,
  companyLineText,
  companyTokensLead,
  rowCompany,
  tenantTokenRefusal,
  type TenantTokenRefusal,
} from "./integrationText";
import { McpConnect } from "./McpConnect";

type Access = "read" | "read-write";

/** A token's name, or what stands for one the answer left blank — so no sentence prints empty quotes. */
const tokenLabel = (token: Pick<AccessToken, "name">) => (token.name.trim() ? token.name : "Unnamed token");

const ACCESS_OPTIONS: readonly { value: Access; label: string; description: string; scopes: AccessTokenScopes }[] = [
  { value: "read", label: "Read", description: "See projects, issues, comments and work logs.", scopes: ["read"] },
  {
    value: "read-write",
    label: "Read and write",
    description: "Also create and change issues, comment, move issues through the workflow and log time.",
    scopes: ["read", "write"],
  },
];

/**
 * Settings → Access tokens (TAS-412, epic TAS-399): the reader's personal
 * access tokens, for an AI agent or a script to work in Taska as them — the
 * list, creating one (its value shown once), revoking one, and the snippets
 * that connect Claude Code or Cursor to Taska's MCP server.
 *
 * No role gate: these are the reader's own tokens, and a `VIEWER` owns theirs
 * as an `ADMIN` does. The server stays the authority on what a token may do.
 *
 * **The secret.** Creating a token is the one answer in the product that must
 * not outlive the moment it is shown. So the create call is not a
 * `useMutation` — whose result would stay in the mutation cache after the
 * dialog closed — but a plain call whose answer lives only in the dialog's own
 * state; the answer's token, never its value, is put at the top of the list
 * (the server's order is newest first), with no re-read. Closing the
 * dialog, by Done, ✕, `Esc` or the scrim, unmounts that state with it: no
 * cache, no browser storage, no address, no log, no node left in the page.
 * `Esc` is the one way out that waits: until the value or a snippet carrying it
 * has been copied, the field holds it as text-work (§4.11), and Done, ✕ and the
 * scrim are how to leave without copying.
 * Closed by ✕ or the scrim while the create is still out (Cancel and `Esc`
 * wait for it, §4.1 and §4.11), the answer finds no dialog: the value is
 * dropped unseen, the section's status says the token exists and how to be rid
 * of it, and its row says the same for as long as it is listed — the id is
 * kept in memory here, never stored.
 *
 * Against backend TAS-401/402 (`openapi.yml` at develop `be5085e5`). A
 * gateway without the routes answers the static-resource 404, which this
 * section still states in one line with nothing to create — kept until the
 * stand's three token probes are recorded (docs/ai/API-DIVERGENCE.md,
 * "TAS-412").
 *
 * **The companies build** (TAS-509, DESIGN.md §5.9 «Access tokens — сборка
 * B2B»; art-director's pre-build ruling 1 and its addendum, api-contract-guard
 * rulings 1–3): a token is issued for the tab's company only, with its company
 * session (`createTenantAccessToken`), and Create token is always offered —
 * no capability is read (ask K7), the server's refusal decides. The list and
 * revoke stay every token of the reader, each row saying its company. The
 * secret keeps every rule above.
 */
export function SettingsTokensSection() {
  // In the companies build Settings live under `/c/{companyId}` only, so a
  // company is always the tab's here; today's build has none.
  const companyId = useCompanyAddress()?.companyId ?? null;
  const companyName = useCompanyName(companyId);
  const meQuery = useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: () => taskaApi.getCurrentUser(),
  });
  const user = meQuery.data;
  const [creating, setCreating] = useState(false);
  /** The last sentence for the section's one persistent status region (§5.6): a revoke's, or a create nobody saw. */
  const [said, setSaid] = useState<{ text: string; seq: number } | null>(null);
  const say = (text: string) => setSaid((current) => ({ text, seq: (current?.seq ?? 0) + 1 }));
  /**
   * The tokens whose create answered after the dialog was closed, by id: their
   * value was never shown, and their rows say so. Memory only — gone on a
   * reload — and each id leaves once its token has left the list.
   */
  const [unseen, setUnseen] = useState<ReadonlySet<string>>(() => new Set());
  const forgetUnseen = useCallback(
    (ids: readonly string[]) =>
      setUnseen((current) => {
        if (!ids.some((id) => current.has(id))) return current;
        const next = new Set(current);
        for (const id of ids) next.delete(id);
        return next;
      }),
    [],
  );

  return (
    <>
      <div className="settings-plane">
        <div className="settings-column">
          {companyId !== null ? (
            <p className="settings-lead">{companyTokensLead(companyName)}</p>
          ) : (
            <p className="settings-lead">
              Tokens let an AI agent or a script work in {brand().name} as you. A token never has more access than you do and
              cannot open the admin console.
            </p>
          )}
          {user ? (
            // Keyed by account: one account's tokens are never drawn under another's.
            <AccessTokens
              key={user.id}
              mode={companyId !== null ? "company" : "legacy"}
              onCreate={() => setCreating(true)}
              onUnseenGone={forgetUnseen}
              say={say}
              unseen={unseen}
              userId={user.id}
            />
          ) : meQuery.isError ? (
            <ReadFailure error={meQuery.error} onRetry={() => void meQuery.refetch()} retrying={meQuery.isFetching} />
          ) : (
            <TokensLoading />
          )}
          {/* Mounted for as long as the section is, so a screen reader is
              already watching it when a revoke or a create answers; keyed by
              its sentence's number, so the same sentence twice is said twice
              (§5.6). */}
          <div className="visually-hidden" role="status">
            {said ? <span key={said.seq}>{said.text}</span> : null}
          </div>
          <hr className="settings-divider" />
          <McpConnect company={companyId !== null ? { name: companyName } : undefined} headingLevel={2} token={null} />
        </div>
      </div>
      {/* Beside the plane, not inside it, as the admin sections mount theirs:
          inside the plane's scroller a wheel over the scrim scrolled the page
          behind the dialog. */}
      {creating && user ? (
        <CreateTokenModal
          company={companyId !== null ? { id: companyId, name: companyName } : null}
          onClose={() => setCreating(false)}
          onCreatedUnseen={(token) => {
            setUnseen((current) => new Set(current).add(token.id));
            say(
              `The token “${tokenLabel(token)}” was created, but the dialog closed before its value was shown. Revoke it and create another.`,
            );
          }}
          userId={user.id}
        />
      ) : null}
    </>
  );
}

export function TokensLoading() {
  return (
    <div aria-busy="true" className="token-list-loading">
      <span className="visually-hidden" role="status">
        Loading access tokens
      </span>
      {[0, 1].map((row) => (
        <div aria-hidden="true" className="token-skeleton-row" key={row}>
          <span className="value-skeleton token-skeleton-name" />
          <span className="value-skeleton token-skeleton-meta" />
        </div>
      ))}
    </div>
  );
}

/** A first read that failed: a state found on arrival, so not announced (§5.6). */
function ReadFailure({ error, retrying, onRetry }: { error: unknown; retrying: boolean; onRetry: () => void }) {
  return (
    <div className="token-read-failure">
      <ApiNotice error={error} live="off">
        Your access tokens could not be loaded.
      </ApiNotice>
      <button
        aria-disabled={retrying || undefined}
        className="secondary-button"
        onClick={() => {
          if (!retrying) onRetry();
        }}
        type="button"
      >
        Try again
      </button>
    </div>
  );
}

/**
 * Where the list is drawn: today's Settings (`legacy`), Settings under a
 * company in the companies build (`company`, TAS-509 — every row says its
 * company), and `/account` outside every company (`account`, §4.45 — the
 * same rows and revoke under the section's own `h2`, nothing to create).
 */
export type TokensPlacement = "legacy" | "company" | "account";

/** The list and its revoke, for one account; creating is the dialog's, opened from here. */
export function AccessTokens({
  userId,
  mode,
  unseen,
  onCreate,
  onUnseenGone,
  say,
}: {
  userId: string;
  mode: TokensPlacement;
  /** Tokens whose value was never shown: their rows say so. */
  unseen: ReadonlySet<string>;
  /** Opens the creating dialog; absent where nothing is created (`/account`). */
  onCreate?: () => void;
  /** Those of `unseen` that have left the list. */
  onUnseenGone: (ids: readonly string[]) => void;
  say: (text: string) => void;
}) {
  const queryClient = useQueryClient();
  const read = accessTokensOptions(userId, { account: mode === "account" });
  const query = useQuery(read);
  // The companies build's rows name their company from the account's list, and
  // wait for it (TAS-509, the §4.38 join) — the cached `["tenants"]`.
  const companies = useCompanies();
  const named = mode !== "legacy";
  const waiting = query.isPending || (named && companies.isPending);
  const tenants = companies.data ?? null;
  const undeployed = query.isError && isUndeployedRoute(query.error, UNDEPLOYED_ROUTE_MESSAGE);
  // The server's order (`createdAt`, then `id`, newest first), as it came.
  const tokens = query.data?.tokens ?? [];
  const confirmPrefix = useId();
  const revokeKey = ["access-tokens", "revoke", userId] as const;
  const revoking = useIsMutating({ mutationKey: revokeKey }) > 0;
  // Every placement but `/account` offers Create token — in the companies
  // build for the tab's company, always (TAS-509: no capability is read).
  const canCreate = mode !== "account" && onCreate !== undefined;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const headingId = useId();

  /**
   * An unseen token's id goes once its token has left the list: revoked, or
   * gone from a re-read. Not on the optimistic removal of a revoke still out —
   * a refusal brings the row back, and the token still exists unseen — and not
   * before its row was ever drawn: the create answers before the list is read
   * again.
   */
  const listed = useRef(new Set<string>());
  useEffect(() => {
    const present = new Set(tokens.map((token) => token.id));
    for (const id of present) listed.current.add(id);
    if (revoking) return;
    const gone = [...unseen].filter((id) => listed.current.has(id) && !present.has(id));
    if (gone.length) onUnseenGone(gone);
  });

  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  /** A revoke the server refused, by token: the note under the row that came back. */
  const [refusals, setRefusals] = useState<Readonly<Record<string, unknown>>>({});

  /**
   * Where focus goes after the next render: back to a row's Revoke once its
   * question closes, to the Revoke of the row that took a revoked one's place
   * (else the one before it, else Create token) — the order §4.11 gives a
   * project card that leaves `/projects`.
   */
  const createButton = useRef<HTMLButtonElement>(null);
  const revokeButtons = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    // On `/account` nothing is created: with the last row gone, focus goes to
    // the section's `h2` (§4.45), the ring only after the keyboard (§7).
    if (target === "create" && mode === "account") {
      focusNonControl(headingRef.current);
      return;
    }
    // Without Create token, focus goes to the section's heading (`tabIndex=-1`,
    // §7 exception 4) rather than to <body>.
    const fallback =
      createButton.current ?? document.querySelector<HTMLElement>(".settings-area .area-section-title");
    (target === "create" ? fallback : revokeButtons.current.get(target))?.focus();
  });

  const revoke = useMutation({
    mutationKey: revokeKey,
    // On `/account` a revoke voided by the tab's company closing is sent once
    // more, with the account session, rather than dropped (release-reviewer
    // B1); in a company the company's tree really is gone with it.
    mutationFn: (token: AccessToken) =>
      mode === "account"
        ? resendOnceIfVoided(() => taskaApi.revokeAccessToken(token.id))
        : taskaApi.revokeAccessToken(token.id),
    // Optimistic: the row leaves at once (§1, §5.6), and nothing is read
    // again — a revoke is 204 for any id (backend TAS-401), so its success says
    // everything a re-read would.
    onMutate: async (token) => {
      await queryClient.cancelQueries({ queryKey: read.queryKey });
      const index = queryClient.getQueryData<AccessTokenList>(read.queryKey)?.tokens.findIndex((item) => item.id === token.id);
      queryClient.setQueryData<AccessTokenList>(read.queryKey, (current) =>
        current ? { ...current, tokens: current.tokens.filter((item) => item.id !== token.id) } : current,
      );
      return { index: index ?? -1 };
    },
    // And comes back on a refusal, where it was, with a note under it. Only
    // this row: another revoke still out keeps its own row gone.
    onError: (error, token, context) => {
      queryClient.setQueryData<AccessTokenList>(read.queryKey, (current) => {
        if (!current || current.tokens.some((item) => item.id === token.id)) return current;
        const tokens = [...current.tokens];
        const at = context && context.index >= 0 ? Math.min(context.index, tokens.length) : tokens.length;
        tokens.splice(at, 0, token);
        return { ...current, tokens };
      });
      setRefusals((current) => ({ ...current, [token.id]: error }));
      say(`The token “${tokenLabel(token)}” was not revoked.`);
      // On `/account` a refusal may follow a send voided twice by a company
      // closing, which says nothing of the server: the list is its word
      // (release-reviewer B1). Settings keep TAS-412's no re-read.
      if (mode === "account") void queryClient.invalidateQueries({ queryKey: read.queryKey });
    },
    onSuccess: (_answer, token) => say(`The token “${tokenLabel(token)}” was revoked.`),
  });

  const forget = (tokenId: string) =>
    setRefusals((current) => {
      if (!(tokenId in current)) return current;
      const next = { ...current };
      delete next[tokenId];
      return next;
    });
  const openConfirm = (token: AccessToken) => {
    forget(token.id);
    setConfirmingId((current) => (current === token.id ? null : token.id));
  };
  const cancelConfirm = (tokenId: string) => {
    setConfirmingId(null);
    pendingFocus.current = tokenId;
  };
  const acceptConfirm = (token: AccessToken) => {
    const index = tokens.findIndex((item) => item.id === token.id);
    const next = tokens[index + 1] ?? tokens[index - 1];
    pendingFocus.current = next ? next.id : "create";
    setConfirmingId(null);
    forget(token.id);
    revoke.mutate(token);
  };

  const heading =
    mode === "account" ? (
      <h2 className="account-section-title" id={headingId} ref={headingRef} tabIndex={-1}>
        Access tokens
        {!waiting && tokens.length > 0 ? (
          <>
            {" "}
            <span className="account-section-count">{tokens.length}</span>
          </>
        ) : null}
      </h2>
    ) : null;

  if (undeployed) {
    // Not an error and not an empty list: the gateway has no token routes yet
    // (TAS-402), so there is nothing to show and nothing to create.
    return (
      <>
        {heading}
        <p className="tokens-unavailable">Access tokens are not on this gateway yet, so they cannot be shown here.</p>
      </>
    );
  }
  if (waiting) {
    return (
      <>
        {heading}
        <TokensLoading />
      </>
    );
  }

  return (
    <>
      {heading}
      {canCreate ? (
        <div className="tokens-actions">
          <button className="primary-button" onClick={onCreate} ref={createButton} type="button">
            Create token
          </button>
        </div>
      ) : null}

      {query.isError && !query.data ? (
        <ReadFailure error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : null}
      {query.isError && query.data ? (
        <div className="token-read-failure">
          <ApiNotice error={query.error} live="off">
            Your access tokens could not be refreshed. The last loaded tokens are shown.
          </ApiNotice>
        </div>
      ) : null}

      {query.data && tokens.length === 0 ? (
        <p className="tokens-empty">{mode === "account" ? "No access tokens." : "No tokens yet."}</p>
      ) : null}
      {tokens.length ? (
        <ul
          aria-label={mode === "account" ? undefined : "Your access tokens"}
          aria-labelledby={mode === "account" ? headingId : undefined}
          className="token-list"
        >
          {tokens.map((token) => (
            <TokenRow
              company={named ? companyLineText(rowCompany(token.tenantId, tenants)) : null}
              confirmId={`${confirmPrefix}-${token.id}`}
              confirming={confirmingId === token.id}
              key={token.id}
              onAccept={() => acceptConfirm(token)}
              onCancel={() => cancelConfirm(token.id)}
              onOpen={() => openConfirm(token)}
              refusal={refusals[token.id]}
              registerRevoke={(node) => {
                if (node) revokeButtons.current.set(token.id, node);
                else revokeButtons.current.delete(token.id);
              }}
              token={token}
              unseen={unseen.has(token.id)}
            />
          ))}
        </ul>
      ) : null}
    </>
  );
}

function TokenRow({
  token,
  company,
  unseen,
  confirming,
  confirmId,
  refusal,
  registerRevoke,
  onOpen,
  onCancel,
  onAccept,
}: {
  token: AccessToken;
  /** The companies build's line under the name (TAS-509), or `null` in today's build. */
  company: string | null;
  unseen: boolean;
  confirming: boolean;
  confirmId: string;
  refusal: unknown;
  registerRevoke: (node: HTMLButtonElement | null) => void;
  onOpen: () => void;
  onCancel: () => void;
  onAccept: () => void;
}) {
  const name = tokenLabel(token);
  const facts = refusal ? apiErrorFacts(refusal) : null;

  return (
    <li
      className="token-row"
      // Esc closes the open question from anywhere in the row — its two
      // answers and the Revoke that asked (§4.22).
      onKeyDown={(event: KeyboardEvent) => {
        if (confirming && event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <div className="token-row-text">
        <p className="token-name">{name}</p>
        {company !== null ? <p className="token-meta">{company}</p> : null}
        <p className="token-meta">
          {token.tokenPrefix ? (
            <>
              <span className="visually-hidden">Starts with </span>
              <span className="token-prefix">{token.tokenPrefix}…</span>
              <span aria-hidden="true"> · </span>
            </>
          ) : null}
          {accessTokenAccessLabel(token.scopes)}
        </p>
        <p className="token-dates">{accessTokenDatesText(token)}</p>
      </div>
      <button
        aria-controls={confirming ? confirmId : undefined}
        aria-expanded={confirming}
        aria-label={`Revoke ${name}`}
        className="token-revoke"
        onClick={onOpen}
        ref={registerRevoke}
        type="button"
      >
        Revoke
      </button>
      {/* Its create answered after the dialog was closed (§5.9): a fact about
          this token, under the row's own content, for as long as it is listed. */}
      {unseen ? <p className="token-unseen">Its value was never shown. Revoke this token and create another.</p> : null}
      {confirming ? (
        // §4.22's inline confirmation, the one recipe for a destructive action
        // in a row: the sentence, Cancel first and focused, and the answer
        // edged in `--danger`.
        <div className="member-confirm token-confirm" id={confirmId}>
          <p className="member-confirm-sentence" id={`${confirmId}-sentence`}>
            The token “{name}” will stop working at once for every agent and script that uses it.
          </p>
          <div className="member-confirm-actions">
            <button autoFocus className="secondary-button compact-button" onClick={onCancel} type="button">
              Cancel
            </button>
            <button
              aria-describedby={`${confirmId}-sentence`}
              className="secondary-button compact-button member-confirm-accept"
              onClick={onAccept}
              type="button"
            >
              Revoke token
            </button>
          </div>
        </div>
      ) : null}
      {facts ? (
        <ErrorNote requestId={facts.requestId} serverWords={revokeRefusalWords(refusal)}>
          The token “{name}” was not revoked.
        </ErrorNote>
      ) : null}
    </li>
  );
}

/** An attempt of the companies build's dialog: the body sent, its key, and whether its answer left it open. */
interface CompanyAttempt {
  body: CreateTenantAccessTokenInput;
  signature: string;
  key: string;
  open: boolean;
}

/**
 * The creating dialog (§4.11), and after a success the same dialog showing the
 * token's value once. Its title changes and takes focus; the value, the copy
 * control and the snippets carrying it live only in this component's state,
 * which goes when the dialog closes — there is no way back to it. A create
 * that answers after the dialog closed is handed to `onCreatedUnseen` without
 * its value, which goes nowhere.
 *
 * `company` is the companies build's (TAS-509): the tab's company, **fixed
 * when the dialog opens** — the create sends that id and never reads it again
 * — stated as a fact above Name; the lifetime required (`tenantTokenLifetimes`);
 * and one `Idempotency-Key` per body sent, in this component's memory only
 * (never storage). An answer that never came — no status, 408, 5xx, 503, 429 —
 * leaves the attempt open: Name, Access and Expires stay locked (§4.1's
 * in-flight recipe, without the progress cursor) and Create token sends the
 * same body with the same key, so the server's 60 s replay answers the same
 * token and value; a definitive answer closes it, and the next press is a new
 * key. Cancel, ✕ and the scrim still close, and the attempt goes with them.
 */
function CreateTokenModal({
  userId,
  company,
  onClose,
  onCreatedUnseen,
}: {
  userId: string;
  company: { id: string; name: string | null } | null;
  onClose: () => void;
  onCreatedUnseen: (token: AccessToken) => void;
}) {
  const queryClient = useQueryClient();
  const formId = useId();
  /** The tab's company as it was when the dialog opened (first ruling 1). */
  const [fixed] = useState(company);
  /** The list's policy, from the cache — no read of its own. */
  const [policy] = useState(() => queryClient.getQueryData<AccessTokenList>(accessTokensKey(userId))?.policy ?? null);
  /**
   * The lifetimes the list's policy allows (backend TAS-402), read from the
   * list already in the cache — no read of its own. Without a policy there is
   * no choice to offer, and the create sends no lifetime: the server's default
   * applies. In the companies build the lifetime is required: the policy's
   * capped at 90, else 7, 30 and 90 days.
   */
  const [lifetimes] = useState(() => (fixed ? tenantTokenLifetimes(policy) : accessTokenLifetimes(policy)));
  const [name, setName] = useState("");
  const [access, setAccess] = useState<Access>("read");
  const [days, setDays] = useState<number | null>(() => defaultAccessTokenLifetime(lifetimes));
  const [attempted, setAttempted] = useState(false);
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<unknown>(null);
  /** The companies build's refusal, said by `tenantTokenRefusal`, with the request id it came with. */
  const [companyRefusal, setCompanyRefusal] = useState<{ said: TenantTokenRefusal; requestId: string | null } | null>(null);
  /** Each send's number: the refusal's note is remounted per attempt, so the same sentence is said again. */
  const [attemptNumber, setAttemptNumber] = useState(0);
  /** The attempt whose answer never came is open: the fields stay locked until a definitive answer. */
  const [attemptOpen, setAttemptOpen] = useState(false);
  const attempt = useRef<CompanyAttempt | null>(null);
  const [issued, setIssued] = useState<IssuedAccessToken | null>(null);
  const sendingRef = useRef(false);
  /** Whether the dialog is still on screen when the create answers: ✕ and the scrim close it mid-flight (§4.11). */
  const open = useRef(true);
  const nameRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // The companies build locks what was sent while it is out and while its answer is unknown.
  const locked = fixed !== null && (sending || attemptOpen);

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  // The form became the token's one showing: the new title takes the focus
  // the submit button had, and is what a screen reader says first.
  useEffect(() => {
    if (issued) titleRef.current?.focus();
  }, [issued]);

  const trimmed = name.trim();
  const nameProblem = attempted && !trimmed;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sendingRef.current) return;
    if (!trimmed) {
      setAttempted(true);
      nameRef.current?.focus();
      return;
    }
    if (fixed) {
      await submitForCompany(fixed.id);
      return;
    }
    sendingRef.current = true;
    setSending(true);
    setRefusal(null);
    try {
      const scopes = ACCESS_OPTIONS.find((option) => option.value === access)!.scopes;
      // Deliberately not a `useMutation`: see `SettingsTokensSection`.
      const answer = await taskaApi.createAccessToken({
        name: trimmed,
        scopes,
        ...(days === null ? {} : { expiresInDays: days }),
      });
      placeCreated(answer.token);
      // Closed while it was out: nobody saw the value and nobody will, so it
      // goes no further than this line, and the section says the token exists.
      if (open.current) setIssued(answer);
      else onCreatedUnseen(answer.token);
    } catch (error) {
      setRefusal(error);
      // A refusal whose answer was lost may follow a token the server did
      // make, and the list is the server's word on it.
      void queryClient.invalidateQueries({ queryKey: accessTokensKey(userId) });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  /** The companies build's send (TAS-509): the open attempt's body and key again, or a new body with a new key. */
  const submitForCompany = async (tenantId: string) => {
    const previous = attempt.current;
    const body: CreateTenantAccessTokenInput =
      previous !== null && previous.open
        ? previous.body
        : {
            name: trimmed,
            scopes: ACCESS_OPTIONS.find((option) => option.value === access)!.scopes,
            expiresInDays: days ?? lifetimes[0],
          };
    const signature = JSON.stringify(body);
    const retry = previous !== null && previous.open && previous.signature === signature;
    const key = retry ? previous.key : newIdempotencyKey();
    attempt.current = { body, signature, key, open: false };
    sendingRef.current = true;
    setSending(true);
    setCompanyRefusal(null);
    setAttemptNumber((value) => value + 1);
    try {
      // Deliberately not a `useMutation`: see `SettingsTokensSection`.
      const answer = await taskaApi.createTenantAccessToken(tenantId, body, key);
      attempt.current = null;
      setAttemptOpen(false);
      placeCreated(answer.token);
      if (open.current) setIssued(answer);
      else onCreatedUnseen(answer.token);
    } catch (error) {
      const said = tenantTokenRefusal(error, { retry, maxActiveTokens: policy?.maxActiveTokens ?? null });
      const stillOpen = said?.open === true;
      attempt.current = stillOpen && attempt.current ? { ...attempt.current, open: true } : null;
      setAttemptOpen(stillOpen);
      setCompanyRefusal(said ? { said, requestId: apiErrorFacts(error).requestId } : null);
      // The list is the server's word on what an unknown or a foreign answer made.
      void queryClient.invalidateQueries({ queryKey: accessTokensKey(userId) });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  /**
   * The 201's token at the top of the list — newest first is the server's
   * order — with no re-read; never its value. A token the answer gave no
   * usable id, or a list never read, is left to a re-read instead.
   */
  const placeCreated = (token: AccessToken) => {
    const key = accessTokensKey(userId);
    const current = queryClient.getQueryData<AccessTokenList>(key);
    if (!token.id || !current) {
      void queryClient.invalidateQueries({ queryKey: key });
      return;
    }
    if (current.tokens.some((item) => item.id === token.id)) return;
    queryClient.setQueryData<AccessTokenList>(key, { ...current, tokens: [token, ...current.tokens] });
  };

  if (issued) {
    return (
      <Modal onClose={onClose} title="Token created" titleRef={titleRef}>
        <div className="form-stack">
          <TokenSecret company={fixed} issued={issued} />
          <div className="modal-actions">
            <button className="primary-button" onClick={onClose} type="button">
              Done
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal busy={sending} describedBy={fixed ? `${formId}-company` : undefined} onClose={onClose} title="New access token">
      <form className="form-stack" noValidate onSubmit={submit}>
        {fixed ? (
          // A fact, not a field (first ruling 1): nothing here looks editable,
          // and it is no Tab stop. The dialog's description.
          <div className="token-company" id={`${formId}-company`}>
            <p className="token-company-label">Company</p>
            <p className="token-company-name" title={fixed.name ?? undefined}>
              {fixed.name ?? "This company"}
            </p>
            <p className="token-company-note">{companyFactNote(fixed.name)}</p>
          </div>
        ) : null}

        <div className="field">
          <label htmlFor={`${formId}-name`}>Name</label>
          {/* A short value, not text-work (§4.11): Esc still closes. */}
          <input
            aria-describedby={`${formId}-name-note`}
            aria-invalid={nameProblem || undefined}
            autoComplete="off"
            autoFocus
            id={`${formId}-name`}
            maxLength={ACCESS_TOKEN_NAME_MAX_LENGTH}
            onChange={(event) => {
              if (locked) return;
              setName(event.target.value);
            }}
            placeholder="Claude Code on my laptop"
            readOnly={locked || undefined}
            ref={nameRef}
            spellCheck={false}
            value={name}
          />
          <p className={nameProblem ? "token-name-problem" : "field-note"} id={`${formId}-name-note`}>
            {nameProblem
              ? "Name the token before creating it."
              : "Where the token will be used, so you can tell it apart later."}
          </p>
        </div>

        <fieldset aria-describedby={fixed ? `${formId}-limits` : undefined} className="token-access">
          <legend>Access</legend>
          <div className="token-access-options">
            {ACCESS_OPTIONS.map((option) => (
              <label className="token-access-option" key={option.value}>
                <input
                  aria-describedby={`${formId}-${option.value}-description`}
                  aria-disabled={locked || undefined}
                  aria-labelledby={`${formId}-${option.value}-title`}
                  checked={access === option.value}
                  name={`${formId}-access`}
                  onChange={() => {
                    if (!locked) setAccess(option.value);
                  }}
                  type="radio"
                  value={option.value}
                />
                <span className="token-access-text">
                  <span className="token-access-title" id={`${formId}-${option.value}-title`}>
                    {option.label}
                  </span>
                  <span className="token-access-description" id={`${formId}-${option.value}-description`}>
                    {option.description}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {/* What no token may do, whatever it is given (story bullet 3). */}
          {fixed ? (
            <p className="token-access-note" id={`${formId}-limits`}>
              {TOKEN_LIMITS_NOTE}
            </p>
          ) : null}
        </fieldset>

        {/* The lifetimes the policy allows (backend TAS-402): 7, 30 and 90 days
            up to its maximum, and the maximum itself when it is none of them.
            No policy, no choice — the server's default applies. */}
        {days !== null ? (
          <div className="token-expiry">
            <p className="token-expiry-label" id={`${formId}-expires`}>
              Expires
            </p>
            <div
              aria-describedby={`${formId}-expires-on`}
              aria-labelledby={`${formId}-expires`}
              className="segmented fit"
              role="group"
            >
              {lifetimes.map((option) => (
                <button
                  aria-disabled={locked || undefined}
                  aria-pressed={days === option}
                  className={days === option ? "is-active" : ""}
                  key={option}
                  onClick={() => {
                    if (!locked && days !== option) setDays(option);
                  }}
                  type="button"
                >
                  {expiryLabel(option)}
                </button>
              ))}
            </div>
            <p className="field-note" id={`${formId}-expires-on`}>
              Expires on {expiryDayFromNow(days)}.
            </p>
          </div>
        ) : null}

        {/* The request id under the sentence (§5.6, TAS-397). */}
        {refusal ? (
          <ErrorNote live="alert" requestId={apiErrorFacts(refusal).requestId}>
            {createRefusalText(refusal)}
          </ErrorNote>
        ) : null}
        {companyRefusal ? (
          <ErrorNote
            key={attemptNumber}
            live="alert"
            requestId={companyRefusal.requestId}
            serverWords={companyRefusal.said.serverWords}
          >
            {companyRefusal.said.text}
          </ErrorNote>
        ) : null}

        <div className="modal-actions">
          {/* §4.1's in-flight recipe, as Esc waits too (§4.11): a Cancel during
              the create would look like it cancelled a create still going. */}
          <button
            aria-disabled={sending || undefined}
            className="secondary-button token-create-cancel"
            onClick={() => {
              if (!sendingRef.current) onClose();
            }}
            type="button"
          >
            Cancel
          </button>
          {/* §4.1's two `aria-disabled`: in flight (no dimming, the progress
              cursor, `data-busy`) and steadily unavailable until a name is
              typed (dimmed). A press with no name still says what is missing. */}
          <button
            aria-disabled={sending || !trimmed || undefined}
            className="primary-button token-create-submit"
            data-busy={sending || undefined}
            type="submit"
          >
            Create token
          </button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * The value, once: the warning, the value in a read-only mono field with Copy,
 * and the snippets with the value in place of `YOUR_TOKEN`. A refused clipboard
 * selects the field, so the reader's own copy is one key away.
 *
 * Until "Copy token" or a snippet's Copy has reached the clipboard, the field
 * marks itself `data-unsaved-text`, and `Modal` does not close on `Esc` (§4.11):
 * the one showing of a value nobody can get back is text-work too. A refused
 * write keeps the hold. Done, ✕ and the scrim close whatever was copied.
 *
 * In the companies build (`company`, TAS-509) the meta line starts with the
 * token's company, in the list's own words, and the agent's lead names it.
 */
function TokenSecret({ issued, company }: { issued: IssuedAccessToken; company: { id: string; name: string | null } | null }) {
  const fieldId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  /** Whether the value has reached the clipboard once, by either copy. */
  const [taken, setTaken] = useState(false);
  const markTaken = useCallback(() => setTaken(true), []);
  const [copyState, copy] = useCopied(markTaken);
  const { token, secret } = issued;
  const name = tokenLabel(token);

  useEffect(() => {
    if (copyState !== "failed") return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [copyState]);

  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const status =
    copyState === "copied"
      ? "Token copied."
      : copyState === "failed"
        ? coarse
          ? "Couldn’t copy the token automatically. Touch and hold it to copy it."
          : "Couldn’t copy the token automatically. It’s selected — press Ctrl+C or ⌘C to copy it."
        : "";

  if (!secret) {
    // A created token whose value the answer did not carry: nothing to show,
    // and the token exists, so the way out is to revoke it.
    return (
      <p className="token-secret-warning">
        {brand().name} created “{name}” but did not send its value. Revoke it and create another.
      </p>
    );
  }

  const companyLine =
    company === null
      ? null
      : companyLineText(company.name !== null ? { kind: "named", name: company.name } : { kind: "unloaded" });

  return (
    <div className="token-secret">
      <p className="token-secret-warning">Copy this token now. {brand().name} shows it only once.</p>
      <div className="token-secret-field">
        <label htmlFor={fieldId}>{name}</label>
        <div className="token-secret-row">
          <input
            autoComplete="off"
            className="token-secret-input"
            data-unsaved-text={taken ? undefined : "true"}
            id={fieldId}
            readOnly
            ref={inputRef}
            spellCheck={false}
            type="text"
            value={secret}
          />
          <button className="secondary-button compact-button" onClick={() => copy(secret)} type="button">
            {copyState === "copied" ? <Check aria-hidden="true" size={13} /> : <Copy aria-hidden="true" size={13} />}
            Copy token
          </button>
        </div>
        <p className="token-secret-meta">
          {[companyLine, accessTokenAccessLabel(token.scopes), accessTokenExpiryText(token)].filter(Boolean).join(" · ")}
        </p>
        <p className="token-copy-status" data-outcome={copyState === "failed" ? "failed" : undefined} role="status">
          {status}
        </p>
      </div>
      <McpConnect
        company={company === null ? undefined : { name: company.name }}
        headingLevel={3}
        onSecretCopied={markTaken}
        token={secret}
      />
    </div>
  );
}
