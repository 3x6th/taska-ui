import { brand } from "./brand";
import type {
  ActionVia,
  DictionaryEntry,
  GlobalRole,
  IssueComment,
  IssueLinkType,
  IssuePriority,
  IssueStatus,
  IssueTypeColor,
  ProjectIssueType,
  UserStatus,
} from "../domain/types";
import { enumLabel, enumLabelInSentence, isEnglishName, type KnownLabels } from "./enumLabel";

/*
 * The build's own words and colours for the codes it knows — DESIGN.md §2.2
 * and §6. Not exported since TAS-173: indexing one of these with a value off
 * the wire is what threw on a code they did not list and blanked the board, so
 * every reader goes through a helper below, which answers for any string.
 */
const statusLabels: Record<IssueStatus, string> = {
  TODO: "To Do",
  IN_PROGRESS: "In Progress",
  DONE: "Done",
};

const statusColors: Record<IssueStatus, string> = {
  TODO: "#9aa0aa",
  IN_PROGRESS: "var(--accent)",
  DONE: "#3fa863",
};

/**
 * The build's own words for the three keys every registry is seeded with —
 * **only** for §6's fallback: a name with Cyrillic in it, or a search hit
 * whose type carries no name. Not a table of types: a project's types, their
 * names and their look are its registry's (TAS-417).
 */
const seededTypeLabels: KnownLabels = { TASK: "Task", BUG: "Bug", STORY: "Story" };

/**
 * DESIGN.md §2.2 «Цвета типов задач» (TAS-417): the contract's colour key →
 * the value this build paints it with. Every value is already a §2/§9 colour
 * (`--type-task`, `--type-bug`, `--type-story`, `--prio-medium`, the label
 * purple, the teal accent alternative, `--prio-low`), theme-independent, and
 * opaque. It is the fill of the type's shape or the stroke of its icon (§4.6,
 * TAS-434), straight on the surface: no text sits on it, so no ink is chosen
 * from it.
 */
const issueTypeColorValues: Record<IssueTypeColor, string> = {
  blue: "#4f7cf0",
  red: "#e5544b",
  green: "#3fa863",
  amber: "#e3a008",
  purple: "#8b5cf6",
  teal: "#0d9488",
  slate: "#9aa0aa",
};

/** The paint of a registry colour key (§2.2). Only a key of the closed set reaches here; `null` is drawn neutral by the caller. */
export const issueTypeColorValue = (color: IssueTypeColor) => issueTypeColorValues[color];

const priorityMeta: Record<IssuePriority, { label: string; color: string; level: number }> = {
  LOW: { label: "Low", color: "#9aa0aa", level: 1 },
  MEDIUM: { label: "Medium", color: "#e3a008", level: 2 },
  HIGH: { label: "High", color: "#e5544b", level: 3 },
};

/**
 * One table for the account status, where there used to be two that agreed by
 * coincidence (the profile menu's and the admin Users section's).
 */
const userStatusLabels: Record<UserStatus, string> = {
  ACTIVE: "Active",
  BLOCKED: "Blocked",
  INVITED: "Invited",
  // Not an administrative state (TAS-188): auth-service puts an account here
  // after `maxFailedAttempts` failed sign-ins and takes it out again on the next
  // successful one, so this word names something no administrator decided.
  LOCKED: "Locked",
};

const labelsOf = <T extends string>(table: Record<T, { label: string }>): KnownLabels =>
  Object.fromEntries(Object.entries<{ label: string }>(table).map(([code, meta]) => [code, meta.label]));
const priorityLabels = labelsOf(priorityMeta);

/**
 * The three priorities a request may ask for, in the order a picker shows them
 * — the contract's `IssuePriorityDto`, and what the pickers offer when `GET
 * /meta` has not answered with a list of its own (`selectableCodes`).
 */
export const issuePriorities: readonly IssuePriority[] = ["LOW", "MEDIUM", "HIGH"];

/**
 * A project's issue-type registry as a label source: the entries the context
 * sent, or `null`/`undefined` when there is none to read — a global-search hit,
 * which carries its own name instead (DESIGN.md §6, §4.20).
 */
export type IssueTypeRegistry = readonly ProjectIssueType[] | null | undefined;

/** The registry entry for a key, by value — never by indexing (a key is a string the server chose). */
export const issueTypeEntry = (code: string | null | undefined, registry: IssueTypeRegistry) =>
  typeof code === "string" ? registry?.find((entry) => entry.code === code) : undefined;

/**
 * **The one Cyrillic check for type names** (DESIGN.md §6 «Подпись типа», the
 * owner's ruling of 2026-10-19): whether a registry or a hit's name may be
 * printed in this English UI. Amending the rule is a change to this line and
 * no other.
 */
const printableTypeName = (name: string | null | undefined): string | null =>
  typeof name === "string" && isEnglishName(name) ? name.trim() : null;

/**
 * What a type reads as when its name may not be printed: the build's word for
 * the three seeded keys, the key itself for any other (§6). Also the
 * `{fallback}` the Issue types form names under a Cyrillic name (§4.30).
 */
export const issueTypeFallbackLabel = (code: string) =>
  (Object.hasOwn(seededTypeLabels, code) ? seededTypeLabels[code] : undefined) ?? code;

/** The label and whether it is the build's own word, which is what running text lowercases. */
function typeLabelOf(
  code: string | null | undefined,
  registry: IssueTypeRegistry,
  hitName: string | null | undefined,
): { text: string; own: boolean } {
  if (typeof code !== "string" || code.trim() === "") return { text: "No type", own: true };
  let name: string | null | undefined = hitName;
  if (registry) {
    const entry = issueTypeEntry(code, registry);
    // A key the registry does not hold is drawn as itself — a type the project
    // no longer has is not one to name from anywhere else.
    if (!entry) return { text: code, own: false };
    name = entry.name;
  }
  const printable = printableTypeName(name);
  if (printable !== null) return { text: printable, own: false };
  return { text: issueTypeFallbackLabel(code), own: Object.hasOwn(seededTypeLabels, code) };
}

/**
 * A type's label (DESIGN.md §6 «Подпись типа», TAS-417, TAS-418):
 *
 * - the registry was read and holds the key → its `name`; with Cyrillic in it,
 *   the build's word for TASK/BUG/STORY, else the key;
 * - the registry was read and does not hold the key → the key as it is;
 * - no registry (`null`/`undefined`: a global-search hit) → the hit's
 *   `issueTypeName` by the same Cyrillic rule; without one, the build's word
 *   for TASK/BUG/STORY, else the key. `/meta` is not read for types.
 *
 * No type at all reads "No type", as no status reads "No status".
 */
export const issueTypeLabel = (
  code: string | null | undefined,
  registry: IssueTypeRegistry,
  hitName?: string | null,
) => typeLabelOf(code, registry, hitName).text;

/**
 * `issueTypeLabel` for running text: only the build's own words are lowercased
 * ("no workflow for bug issues" when the build named it); a registry name or a
 * key is printed as received ("no workflow for Epic issues", "… for EPIC
 * issues"), because lowercasing it would print a word nobody chose.
 */
export const issueTypeInSentence = (
  code: string | null | undefined,
  registry: IssueTypeRegistry,
  hitName?: string | null,
) => {
  const label = typeLabelOf(code, registry, hitName);
  return label.own ? label.text.toLowerCase() : label.text;
};

/** "High", a served English name, or the code as received; "No priority" for none (DESIGN.md §6). */
export const priorityLabel = (code: string | null | undefined, served?: readonly DictionaryEntry[] | null) =>
  enumLabel(code, priorityLabels, served, "No priority");

/** `priorityLabel` for running text: "high priority", "URGENT priority"; "no priority" for none. */
export const priorityInSentence = (code: string | null | undefined, served?: readonly DictionaryEntry[] | null) =>
  enumLabelInSentence(code, priorityLabels, served, "no priority");

export const isKnownPriority = (code: string | null | undefined): code is IssuePriority =>
  typeof code === "string" && Object.hasOwn(priorityMeta, code);

/**
 * How the three bars are drawn (§4.7). A priority this build cannot rank fills
 * none of them — level 0 — and is never placed among the known ones: its name
 * is printed beside the bars instead (`PriorityBars`), because three empty bars
 * alone would read as lower than Low.
 */
export const priorityVisual = (code: string | null | undefined) =>
  isKnownPriority(code)
    ? { color: priorityMeta[code].color, level: priorityMeta[code].level, known: true }
    : { color: "var(--border-strong)", level: 0, known: false };

/** A workflow status as a label source: the key and what the project calls it. */
type NamedStatus = { statusKey: string; name: string };

/**
 * What a status is called. A status is project configuration rather than a
 * dictionary, so the workflow's own `name` comes first when it has no Cyrillic
 * in it (art-director, TAS-173): it is what the project chose to call the
 * column. Then the build's English label for a key it knows, then the key
 * verbatim. A missing status reads "No status".
 */
export const statusLabel = (key: string | null | undefined, statuses?: readonly NamedStatus[] | null) => {
  if (typeof key !== "string" || key.trim() === "") return "No status";
  const named = statuses?.find((status) => status.statusKey === key);
  // A workflow name is project configuration, not a `/meta` name, so it can be
  // in any language an admin writes; the UI is English (DESIGN.md §6).
  if (named && typeof named.name === "string" && isEnglishName(named.name)) return named.name.trim();
  return enumLabel(key, statusLabels, null, "No status");
};

const isKnownStatusKey = (key: string | null | undefined): key is IssueStatus =>
  typeof key === "string" && Object.hasOwn(statusLabels, key);

/**
 * The colour a status is drawn in, or `null` for "this build cannot say".
 * By the key when the build knows it, else by the workflow's `category` when
 * that is one of the three, else nothing — the caller draws its neutral form
 * (a hollow dot on a column, `--fg-2` on the panel's pill).
 */
export const statusColor = (key: string | null | undefined, category?: string | null): string | null => {
  if (isKnownStatusKey(key)) return statusColors[key];
  if (isKnownStatusKey(category)) return statusColors[category];
  return null;
};

/** "Active", a served English name, or the value as received. */
export const userStatusLabel = (code: string | null | undefined, served?: readonly DictionaryEntry[] | null) =>
  enumLabel(code, userStatusLabels, served);

/**
 * The account-wide role (`USER` / `GLOBAL_ADMIN`), not the project one: shown,
 * never acted on (§4.16). One table since TAS-380, when Settings → My profile
 * became the second place that prints it, beside the profile menu.
 */
const globalRoleLabels: Record<GlobalRole, string> = {
  USER: "User",
  GLOBAL_ADMIN: "Global admin",
};

export const globalRoleLabel = (role: GlobalRole) => globalRoleLabels[role];

/** `userStatusLabel` for running text: "is now blocked", "is now SUSPENDED". */
export const userStatusInSentence = (code: string | null | undefined, served?: readonly DictionaryEntry[] | null) =>
  enumLabelInSentence(code, userStatusLabels, served);

/**
 * The three relations a *request* may ask for, in the order the picker shows
 * them — the contract's `IssueLinkTypeDto`, and the picker's set whenever
 * `GET /meta` has not answered with one (`selectableCodes`).
 */
export const issueLinkTypes: readonly IssueLinkType[] = ["BLOCKS", "RELATES_TO", "DUPLICATES"];

/**
 * Written labels for the values we know. The response field (`viewLinkType`) is
 * an open string by contract, so this is a lookup with a fallback rather than a
 * `Record<IssueLinkType, string>`: the inverses are values the request enum
 * cannot express but the response can carry.
 */
const issueLinkTypeLabels: Record<string, string> = {
  BLOCKS: "Blocks",
  IS_BLOCKED_BY: "Is blocked by",
  RELATES_TO: "Relates to",
  DUPLICATES: "Duplicates",
  IS_DUPLICATED_BY: "Is duplicated by",
};

/**
 * A relation the UI can print, whatever the server said. A known value gets its
 * written label, matched without regard to case as it always was; anything else
 * follows the one rule of `enumLabel` — the `/meta` name for exactly that code
 * when it is English, the code verbatim otherwise (TAS-173: `SUPERSEDES` stays
 * `SUPERSEDES`, where it used to be humanised to "Supersedes" — a word the
 * server never sent). An unstated relation reads "Linked", which claims only
 * what the response proves.
 *
 * Which dictionary is passed depends on which side of the asymmetry is being
 * named. A link *row* names a `viewLinkType` and passes `linkViewTypes`
 * (backend #201), whose stripped codes include the inverses — never
 * `linkTypes`, where an inverse (`IS_SUPERSEDED_BY`) is not listed and the
 * outward relation's name would be the nearest thing to borrow. The *picker*
 * names request codes and passes `linkTypes`.
 */
export const issueLinkTypeLabel = (viewLinkType: string, served?: readonly DictionaryEntry[] | null) => {
  const value = viewLinkType.trim();
  if (!value) return "Linked";
  if (Object.hasOwn(issueLinkTypeLabels, value.toUpperCase())) return issueLinkTypeLabels[value.toUpperCase()];
  return enumLabel(value, {}, served, "Linked");
};

export const initials = (name = "") =>
  name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

export const formatDay = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(new Date(iso));

/**
 * `formatDay` for an instant that may be old: `Oct 20`, with the year when it
 * is not the current one (`Oct 20, 2025`) — the rule `formatWorkDate` in
 * src/lib/worklog.ts keeps for date-only strings. Read in the reader's own
 * time zone, as `formatDay` reads.
 */
export const formatDayWithYearIfOther = (iso: string, now: Date = new Date()) => {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  }).format(date);
};

export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));

/**
 * Whether a comment carries an edit, as opposed to merely carrying an
 * `updatedAt`. The `edited` badge beside a comment's timestamp is drawn from
 * this and from nothing else.
 *
 * It has to be a comparison, because `updatedAt` is set on **insert**:
 * issue-service's `IssueComment` audits `createdAt` with `@CreatedDate` and
 * `updatedAt` with `@LastModifiedDate`, and Spring Data writes both in the one
 * save, so a comment nobody has touched arrives with the two equal to the
 * instant (`develop` `1cfe4d7`, the stand's own commit — TAS-233). Reading
 * "`updatedAt` is set" as "was edited" therefore marked every comment `edited`
 * the second it was posted, which is the defect this exists to end.
 *
 * Compared as instants, never as text: `2026-09-18T14:42:35Z` and
 * `2026-09-18T17:42:35+03:00` are the same moment spelled two ways, and nothing
 * in the contract fixes which spelling the gateway sends.
 *
 * `version` is deliberately not consulted, though the server's update bumps it
 * in the same statement. One field decides the badge and the tests hold the
 * other as an independent witness: two rulebooks for one field is how they come
 * to disagree (the same reason the planning inputs state no bounds of their
 * own).
 *
 * Since backend PR #200 the contract says exactly this: `updatedAt` is
 * `nullable: false`, equal to `createdAt` until the comment is edited and
 * strictly greater after. It is still not `required`, so an answer without it
 * reaches here as `null`, which reads as "no edit stated" rather than as a
 * failure. A date neither side can parse answers `false` for a related reason:
 * the badge states a fact about the comment, so an edit that cannot be dated
 * is not one it may claim.
 */
export const commentWasEdited = ({ createdAt, updatedAt }: Pick<IssueComment, "createdAt" | "updatedAt">) => {
  if (!updatedAt) return false;
  // `NaN` on either side makes this `false`, which is the "cannot prove it" answer.
  return Date.parse(updatedAt) > Date.parse(createdAt);
};

/**
 * The build's own words for the channels it knows, as the server names them
 * in `/meta` (`MetaServiceImpl.actionChannelName`, backend TAS-443, develop
 * `d886b031`): `API_TOKEN` is "API" on purpose — a personal token's name is
 * private — and `MCP` is "MCP". `UI` has none: it never draws a mark.
 */
const channelWords: KnownLabels = {
  MCP: "MCP",
  API_TOKEN: "API",
};

/**
 * The channel mark in a comment's head and on an Activity event's meta line
 * (TAS-412, TAS-411): "via {name}", named by DESIGN.md §6's rule (TAS-173) — a
 * code this build knows by its own word, "via MCP", "via API"; one it does not
 * by the name `/meta` gives it (`EnumDictionaries.actionChannels`, printed only
 * when `isEnglishName` lets it). The token's name is not part of it — the
 * contract declares a token's name and id private, and no answer carries them
 * (DESIGN.md §4.15, §4.26).
 *
 * `null` — draw nothing — for no mark at all and for `UI`, which is a change
 * made in the UI and looks exactly as it did before the mark existed, and for
 * a channel neither this build nor `/meta` has a word for: a mark it cannot
 * read says nothing true. The build's words are looked up as own keys only, so
 * a code such as `constructor` is not read off the object's prototype.
 */
export const actionViaText = (
  via: ActionVia | null | undefined,
  channels?: readonly DictionaryEntry[] | null,
): string | null => {
  if (!via || typeof via !== "object" || typeof via.channel !== "string") return null;
  const code = via.channel;
  if (code.trim() === "" || code === "UI") return null;
  const served = channels?.find((entry) => entry.code === code);
  const name = Object.hasOwn(channelWords, code)
    ? channelWords[code]
    : served && isEnglishName(served.name)
      ? served.name.trim()
      : undefined;
  return name ? `via ${name}` : null;
};

/**
 * A file size a person can read, for the attachment rows and for the limit the
 * picker states before a file is chosen.
 *
 * Binary units, because that is what the server's ceiling is expressed in:
 * 2097152 bytes is exactly "2 MB" here, and a decimal-megabyte formatter would
 * print "2.1 MB" for the largest file the server accepts — a limit stated in
 * one place and contradicted in another.
 *
 * One decimal at most, and a trailing `.0` is dropped: "1.5 KB", "2 MB",
 * "870 B". Bytes are never fractional, so the smallest unit prints whole.
 */
export const formatFileSize = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} ${units[unit]}`;
};

export const relativeTime = (iso: string) => {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.max(1, Math.round(diffMs / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "Yesterday" : `${days}d ago`;
};

/**
 * The contract's own spelling for a label colour (`^#[0-9A-Fa-f]{6}$`). Kept
 * here rather than only in the API layer because this is where a colour is
 * turned into CSS, and a value the gateway sent is not a value this build
 * chose — the check is what stops an unexpected one reaching a style attribute.
 *
 * Despite the name, all three colours go through it: label, project and user.
 * The pattern came from the label schema, but what it does here is filter an
 * input on its way into `color-mix`, and that job is the same whatever the
 * value describes — it is not a claim that the value conforms to the contract.
 * Project and user colour are not in the contract at all and no gateway sends
 * them today. So tightening this to suit labels would silently restyle avatars
 * and key badges; that would need three checks, not a narrower one.
 */
export const isLabelColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value);

/**
 * Colours offered when a label is created. A fixed list rather than a free
 * colour input so the set can be measured once and recorded: none of these
 * eight clears 4.5:1 in both themes at §4.5's 16% tint — DESIGN.md §9 carries
 * the measured table, §7 the recorded gap (TAS-142). Adding a ninth value is
 * not made safe by this list existing.
 */
export const labelColorChoices = [
  "#0052cc",
  "#0ea5e9",
  "#3fa863",
  "#e3a008",
  "#e5544b",
  "#ec4899",
  "#8b5cf6",
  "#6366f1",
];

/**
 * DESIGN.md §4.5's badge recipe — tinted background, the colour itself as the
 * text — applied to a colour the *server* chose rather than one this build
 * picked. Exactly those two values and no third: the recipe names a fill and a
 * text colour, and every other badge in this app (`key-badge`, `count-pill`,
 * `type-chip`) is drawn without a ring, so a bordered label chip would be the
 * only one shouting in its family.
 *
 * A value the contract's own pattern rejects never reaches CSS: it falls back
 * to the accent, so a malformed colour leaves a readable chip instead of an
 * invisible or unstyled one.
 */
export const labelChipStyle = (color: string) => {
  const value = isLabelColor(color) ? color : "var(--accent)";
  return {
    color: value,
    background: `color-mix(in oklab, ${value} 16%, transparent)`,
  };
};

/**
 * DESIGN.md §2.2's avatar palette. A list of hexes rather than tokens for the
 * same reason `labelColorChoices` is one: the values are not theme-dependent,
 * and a component may not hold a hex (AGENTS.md), so the one place they are
 * allowed to live is here.
 *
 * The §2.2 hues themselves, restored (TAS-175). TAS-171 had darkened all five
 * in oklab because §4.4 printed *white* initials on every fill, and white across
 * the bright set measures 2.15–4.47:1 — but that is a fault in the fixed glyph,
 * not in the fills. `readableTextOn` below chooses the glyph from the fill, and
 * the bright set then reads 4.47 (`#6366f1`, white glyph), 6.45 (`#0ea5e9`),
 * 7.05 (`#10b981`), 8.32 (`#f59e0b`) and 5.07 (`#ec4899`) — better than the
 * darkened set's 5.07–5.38:1 on four of the five, and on the fifth white is
 * still what gets picked.
 *
 * The collisions TAS-171 removed as a side effect come back with them: three of
 * these are byte-equal to `labelColorChoices` values, and amber and emerald sit
 * close to `--prio-medium` and `--type-story`. That is known and is the owner's
 * call — which hues the product wears is a product decision, and it is a
 * separate question from whether the initials on them can be read.
 */
export const avatarColorChoices = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899"];

/**
 * The two glyph colours an avatar may wear. Literals, next to the palette and
 * for the same reason it is one — but the dark one is a literal for a second
 * reason that matters more: `--fg` *is* `#17171b`, and in the dark theme that
 * same token is `#ededf1`. An avatar's fill is opaque and theme-independent, so
 * a glyph tracking `--fg` would turn near-white on `#f59e0b` the moment the
 * theme flipped — precisely the failure this pair exists to end. `styles.css`
 * has no theme-independent dark token to borrow (`--accent-fg` is white in both
 * themes), and inventing one would be an edit to DESIGN.md §2, so the value
 * lives here, where the contrast that justifies it is also computed.
 */
const glyphOnDarkFill = "#ffffff";
const glyphOnLightFill = "#17171b";

/**
 * WCAG 2.x relative luminance of an `#rrggbb` colour. Not oklab lightness,
 * which is what every `color-mix` in this app reasons in: the only consumer of
 * this number is a contrast ratio, and that ratio is *defined* on this
 * quantity, so computing it any other way would be answering a question nobody
 * asked.
 */
const relativeLuminance = (color: string) => {
  const channel = (offset: number) => {
    const value = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
};

/** WCAG 2.x contrast ratio between two relative luminances, either way round. */
const contrastRatio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

const darkGlyphLuminance = relativeLuminance(glyphOnLightFill);

/**
 * Which of the two glyph colours to print on a solid fill — computed from the
 * fill, never looked up. A table would cover the five values above and nothing
 * else, and the values that are *not* above are the ones with no other defence:
 * `avatarColor` hands back whatever colour the server stated once it matches
 * the contract's hex pattern, and a pattern is a check on shape, not on
 * legibility. TAS-148 makes that path the normal one by letting an admin choose.
 *
 * Both ratios move monotonically with the fill's luminance and in opposite
 * directions, so taking the larger of the two has a floor at the crossing:
 * 4.23:1, verified by evaluating all 16,777,216 sRGB colours (worst is
 * `#e101c0` at 4.2279). Every avatar in this app therefore clears §7's 3:1
 * floor; 6.4% of the cube — including `#6366f1` at 4.47 — lands between 4.23
 * and 4.5, and nothing lands below 4.0.
 *
 * That band is why the dark glyph is `--fg`'s value and not `#000000`. Black
 * would put the floor at 4.58 and remove the band outright, but it is not a
 * DESIGN.md §2 value, and what it buys is 0.35 of a point on `#e101c0` — a
 * colour nothing in this product wears. Recorded rather than left to be
 * rediscovered: TAS-148 hands the fill to an admin, and the next reader to
 * find the band will otherwise reopen this.
 *
 * A fill this cannot parse gets white, which is what `.avatar`'s `--accent`
 * fallback in `styles.css` is drawn to carry. Unreachable from `avatarColor`,
 * which only ever returns a validated hex; it is here so a future caller cannot
 * turn a malformed colour into `NaN` and a silently arbitrary glyph.
 */
export const readableTextOn = (fill: string) => {
  if (!isLabelColor(fill)) return glyphOnDarkFill;
  const luminance = relativeLuminance(fill);
  const onWhite = contrastRatio(luminance, 1);
  const onDark = contrastRatio(luminance, darkGlyphLuminance);
  return onWhite >= onDark ? glyphOnDarkFill : glyphOnLightFill;
};

/**
 * FNV-1a over the string's code units. A named algorithm rather than a sum of
 * characters because the requirement is stability, not distribution: the same
 * id has to land on the same colour across reloads, rebuilds, and the mock/rest
 * split, so nothing here may depend on insertion order, list position, or
 * `Math.random`. `Math.imul` keeps the 32-bit multiply from losing precision
 * once the accumulator passes 2^53.
 */
const hash32 = (value: string) => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

/**
 * The one place a seed is turned into a colour, and therefore the one place the
 * seed has to be defended. Both seeds are wire values on fields the contract
 * never marks required — `ProjectResponseDto`, `ValidateAccessTokenResponseDto`
 * and `ProjectMemberResponseDto` declare no `required` block at all — so a
 * gateway that omits one hands this a `string` that is not there. Nothing in
 * `src/` catches a throw during render, so on React 19 that would unmount the
 * whole tree: a white screen in place of the plain accent circle this feature
 * replaced. Hashed as the empty string instead, the same way the API layer
 * already lands `label.createdBy ?? ""`. Every seedless caller then shares one
 * colour, which is a degradation a reader can see past rather than one that
 * takes the page with it.
 */
const fromPalette = (palette: string[], seed: string | undefined | null) => palette[hash32(seed ?? "") % palette.length];

/**
 * The colour an avatar is filled with. Seeded by **user id**, never by the name
 * or the initials: a display name can be edited, and a colour that moved when
 * someone fixed their surname would be noise rather than identity — while two
 * people who share initials have to differ somehow, which is the entire reason
 * the fill is coloured at all.
 *
 * A colour the server stated still wins, when there is one and the contract's
 * own pattern accepts it. The gateway has no `color` on a user (it is a label
 * field only), so against it this always computes; the mock states one for some
 * of its seeded people and withholds it from the rest, so that both branches
 * are reachable in the only environment anyone can click through.
 */
export const avatarColor = (userId: string, color?: string) =>
  color && isLabelColor(color) ? color : fromPalette(avatarColorChoices, userId);

const keyTint = (color: string) => `color-mix(in oklab, ${color} 16%, transparent)`;

/**
 * The colour a project wears when it has stated none of its own — the value
 * `keyBadgeStyle` tints below, handed out as the solid hex so something other
 * than a badge can draw it.
 *
 * Its one other caller is the colour picker (TAS-148), whose first option is
 * "Automatic" and has to paint that option with the colour the project is
 * actually wearing right now. Computing it a second time there would be two
 * copies of a rule the badge under it already applies, and the day one of them
 * changed the picker would offer a colour the badge does not draw.
 *
 * Always answers with a colour, including for a blank key: `fromPalette` hashes
 * the empty string like any other seed. `keyBadgeStyle` keeps its own guard for
 * that case rather than inheriting one from here, because "no key at all" is a
 * statement about the badge — an unfilled pill — and not about this function.
 */
export const computedProjectColor = (projectKey: string) => fromPalette(labelColorChoices, projectKey?.trim());

/**
 * DESIGN.md §4.5's project-key badge. The tint only — the glyph is `--fg-2`
 * from CSS, which is where this parts company with `labelChipStyle`. A label
 * survives a weak colour because its name is text sitting beside the colour;
 * a key badge *is* the coloured text, and across the eight values of the set
 * below that read from 1.99:1. Moving the colour into the tint and the letters
 * onto `--fg-2` measures 5.13–6.40:1 in both themes. The 16% stays as §4.5
 * states it: raising the tint to compensate is what would undo this, since at
 * 24% the dark theme falls back to 4.34:1.
 *
 * Seeded by **project key**, which is the identifier this app has no way to
 * change: `/api/v1/projects/{projectId}` carries a `get` and nothing else, so
 * the contract offers no rename — an absence rather than a guarantee. The key
 * is also embedded in every `issueKey`, which is where the backend records the
 * same reasoning (TAS-145). So a project renamed some future way keeps its
 * colour, and the badge agrees with the keys on the cards under it.
 *
 * `null` as well as `undefined` on the colour, because both are real answers
 * off the wire: backend PR #155 (TAS-145) marks `color` `nullable: true` on
 * `ProjectResponseDto`, and the api-gateway configures no Jackson inclusion
 * override, so a project with no colour arrives as an explicit `"color": null`
 * rather than with the key missing. Both mean the same thing here — compute it.
 */
export const keyBadgeStyle = (projectKey: string, color?: string | null) => {
  if (color && isLabelColor(color)) return { background: keyTint(color) };
  // Nothing rather than a colour, when there is no key to compute one from. The
  // modals ask with `project?.projectKey ?? ""` (TAS-163's failed `getProject`
  // is exactly that path), and an empty pill wearing a confident hue would be
  // claiming to know which project it belongs to — the same reason `Avatar`
  // leaves a loading circle unpainted. The stated colour above is not subject
  // to this: a colour the server sent is a fact about a project, not a guess.
  const key = projectKey?.trim();
  if (!key) return undefined;
  return { background: keyTint(computedProjectColor(key)) };
};

/**
 * The sentence for `NotificationPreferencesDto.telegramError` (TAS-387). The
 * code is diagnostic data and never printed itself. On the wire it is only
 * `BOT_CHANGED` or `TELEGRAM_DELIVERY_UNAVAILABLE` (backend #215): the other
 * `TELEGRAM_*` codes belong to individual deliveries and never reach this
 * field, and a set `telegramError` stops delivery rather than retrying it — so
 * no sentence here promises a retry. Any other code gets the general one.
 */
export function telegramDeliveryErrorText(code: string): string {
  switch (code) {
    case "BOT_CHANGED":
      return `${brand().name} uses a different bot now. Disconnect the old account before connecting the new bot.`;
    case "TELEGRAM_DELIVERY_UNAVAILABLE":
      return "The bot cannot reach your Telegram account. Check that the bot is not blocked, then disconnect and connect your account again.";
    default:
      return "Telegram delivery is unavailable. You can disconnect Telegram and connect again when it is available.";
  }
}
