import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page, Request, Response } from "@playwright/test";

/*
 * The companies switch-over rehearsal's plumbing (TAS-537): the environment
 * contract, redaction, the results table, the mailbox and the gateway calls.
 * The scenario itself is `companies.rehearsal.ts`; README.md says how to run it.
 *
 * Nothing here knows a host, an account or a secret: every value comes from
 * `TASKA_REHEARSAL_*`, and every secret the run meets — passwords, bearers,
 * links' tokens, codes — is registered with `Secrets` so no output carries it.
 */

/* ------------------------------------------------------------- environment */

export interface Account {
  role: "OWNER_A" | "OWNER_B" | "MEMBER" | "INVITEE" | "ADMIN";
  email: string;
  password: string;
}

export type MailboxConfig =
  | { mode: "harness"; url: string; key: string }
  | { mode: "file"; dir: string };

export interface RehearsalEnv {
  /** The product's origin, no trailing slash; the build routes by the hash at base `/`. */
  appUrl: string;
  /** Taska Admin's address, or `null` (S13 is then skipped). */
  adminUrl: string | null;
  /** The gateway base the UI build calls, `/api/v1` included, no trailing slash. */
  apiUrl: string;
  ownerA: Account;
  ownerB: Account;
  member: Account;
  invitee: Account;
  admin: Account | null;
  tag: string;
  mailbox: MailboxConfig;
  allowlistRequest: string | null;
  allowlistGate: string | null;
  out: string;
  /**
   * The gateway is on a loopback host: a local backend candidate, not the
   * stand. Only what a local stack does not run (admin-service) is then
   * recorded as LOCAL-LIMIT instead of FAIL.
   */
  local: boolean;
}

const trimSlash = (value: string) => value.replace(/\/+$/, "");

/** Reads `TASKA_REHEARSAL_*`; refuses to run, naming every missing variable, rather than fall back to any real host. */
export function readEnv(source: NodeJS.ProcessEnv = process.env): RehearsalEnv {
  const missing: string[] = [];
  const get = (name: string, required = true): string => {
    const value = source[`TASKA_REHEARSAL_${name}`]?.trim() ?? "";
    if (value === "" && required) missing.push(`TASKA_REHEARSAL_${name}`);
    return value;
  };
  const account = (role: Account["role"], required = true): Account => ({
    role,
    email: get(`${role}_EMAIL`, required),
    password: get(`${role}_PASSWORD`, required),
  });
  const appUrl = trimSlash(get("APP_URL"));
  const apiUrl = trimSlash(get("API_URL"));
  const adminUrl = get("ADMIN_URL", false);
  const ownerA = account("OWNER_A");
  const ownerB = account("OWNER_B");
  const member = account("MEMBER");
  const invitee = account("INVITEE");
  const admin = account("ADMIN", false);
  const mode = get("MAILBOX");
  let mailbox: MailboxConfig | null = null;
  if (mode === "harness") mailbox = { mode, url: trimSlash(get("MAILBOX_URL")), key: get("MAILBOX_KEY") };
  else if (mode === "file") mailbox = { mode, dir: get("MAILBOX_DIR") };
  else if (mode !== "") missing.push("TASKA_REHEARSAL_MAILBOX (harness|file)");
  if (missing.length > 0 || mailbox === null) {
    throw new Error(`The rehearsal needs these variables (see e2e-stand/README.md): ${missing.join(", ")}`);
  }
  const tag = (get("RUN_TAG", false) || new Date().toISOString().replace(/\D/g, "").slice(2, 12)).replace(/[^A-Za-z0-9-]/g, "");
  // Not under test-results/: every default `npm run test:e2e` or `npm run check` wipes that.
  const out = get("OUT", false) || path.join("rehearsal-results", tag);
  return {
    appUrl,
    adminUrl: adminUrl === "" ? null : adminUrl,
    apiUrl,
    ownerA,
    ownerB,
    member,
    invitee,
    admin: admin.email !== "" && admin.password !== "" ? admin : null,
    tag,
    mailbox,
    allowlistRequest: get("ALLOWLIST_REQUEST", false) || null,
    allowlistGate: get("ALLOWLIST_GATE", false) || null,
    out: path.resolve(out),
    local: /^(127\.\d+\.\d+\.\d+|localhost|\[::1\])$/.test(new URL(apiUrl).hostname),
  };
}

/* --------------------------------------------------------------- redaction */

/** Every secret the run has met, so nothing written or printed carries one. */
export class Secrets {
  private readonly values = new Set<string>();

  add(value: string | null | undefined): void {
    if (value && value.length >= 4) this.values.add(value);
  }

  redact(text: string): string {
    let result = text;
    for (const value of [...this.values].sort((a, b) => b.length - a.length)) result = result.split(value).join("<redacted>");
    return result
      .replace(/([?&#]token=)[^&\s"'<>]+/gi, "$1<redacted>")
      .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/g, "$1<redacted>")
      .replace(/("(?:password|newPassword|currentPassword|refreshToken|accessToken|token)"\s*:\s*")[^"]*/g, "$1<redacted>");
  }
}

/* ----------------------------------------------------------------- results */

export type Verdict = "PASS" | "FAIL" | "SKIP";

export interface StepRecord {
  id: string;
  title: string;
  result: Verdict;
  evidence: string[];
  screenshots: string[];
  seconds: number;
}

/** Thrown to end a step as SKIP: its prerequisite is missing, or it does not apply in this mode. */
export class Skip extends Error {}

export interface StepContext {
  /** A line of evidence. */
  note(text: string): void;
  /** A check: recorded either way; a false one fails the step, which still goes on. */
  check(ok: boolean, text: string): boolean;
  /**
   * A check that only a local stack may excuse: on a loopback gateway a false
   * one is recorded as LOCAL-LIMIT and does not fail the step; on the stand it
   * is a FAIL like any other.
   */
  checkOrLocalLimit(ok: boolean, text: string): boolean;
  /** A screenshot of the page, named after the step. */
  shot(page: Page, name: string): Promise<void>;
  /** The value, or SKIP naming what it needed. */
  need<T>(value: T | null | undefined, what: string): T;
}

/** The step order of the table, whatever order the steps run in. */
const ORDER = ["S0", "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", "S11", "S12", "S13", "S14", "S99a", "S99b"];

export class Results {
  readonly steps: StepRecord[] = [];
  private readonly startedAt = new Date().toISOString();

  constructor(
    private readonly env: RehearsalEnv,
    private readonly secrets: Secrets,
  ) {
    mkdirSync(env.out, { recursive: true });
  }

  /** Runs one step; it never throws, and its row is written as soon as it ends. */
  async step(id: string, title: string, body: (step: StepContext) => Promise<void>): Promise<Verdict> {
    const record: StepRecord = { id, title, result: "PASS", evidence: [], screenshots: [], seconds: 0 };
    const started = Date.now();
    let failed = false;
    const context: StepContext = {
      note: (text) => {
        record.evidence.push(this.secrets.redact(text));
      },
      check: (ok, text) => {
        record.evidence.push(this.secrets.redact(`${ok ? "ok" : "FAIL"}: ${text}`));
        if (!ok) failed = true;
        return ok;
      },
      checkOrLocalLimit: (ok, text) => {
        const excused = !ok && this.env.local;
        record.evidence.push(this.secrets.redact(`${ok ? "ok" : excused ? "LOCAL-LIMIT" : "FAIL"}: ${text}`));
        if (!ok && !excused) failed = true;
        return ok;
      },
      shot: async (page, name) => {
        const file = `${id}-${name.replace(/[^A-Za-z0-9-]+/g, "-").toLowerCase()}.png`;
        try {
          await page.screenshot({ path: path.join(this.env.out, file), fullPage: true });
          record.screenshots.push(file);
        } catch (error) {
          record.evidence.push(this.secrets.redact(`screenshot ${file} not taken: ${message(error)}`));
        }
      },
      need: (value, what) => {
        if (value === null || value === undefined) throw new Skip(`needs ${what}`);
        return value;
      },
    };
    console.log(`[${id}] ${title}`);
    try {
      await body(context);
      record.result = failed ? "FAIL" : "PASS";
    } catch (error) {
      if (error instanceof Skip && !failed) {
        record.result = "SKIP";
        record.evidence.push(this.secrets.redact(error.message));
      } else {
        record.result = "FAIL";
        record.evidence.push(this.secrets.redact(`stopped: ${message(error)}`));
      }
    }
    record.seconds = Math.round((Date.now() - started) / 1000);
    this.steps.push(record);
    console.log(`[${id}] ${record.result} (${record.seconds} s)`);
    for (const line of record.evidence) console.log(`      ${line}`);
    this.write();
    return record.result;
  }

  failed(): string[] {
    return this.steps.filter((step) => step.result === "FAIL").map((step) => step.id);
  }

  /** `results.json` and `results.md` in the output directory — rewritten after every step. */
  write(): void {
    const ordered = [...this.steps].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
    const summary = {
      tag: this.env.tag,
      startedAt: this.startedAt,
      writtenAt: new Date().toISOString(),
      appUrl: this.env.appUrl,
      adminUrl: this.env.adminUrl,
      apiUrl: this.env.apiUrl,
      mailbox: this.env.mailbox.mode,
      counts: {
        PASS: ordered.filter((step) => step.result === "PASS").length,
        FAIL: ordered.filter((step) => step.result === "FAIL").length,
        SKIP: ordered.filter((step) => step.result === "SKIP").length,
      },
      steps: ordered,
    };
    writeFileSync(path.join(this.env.out, "results.json"), this.secrets.redact(JSON.stringify(summary, null, 2)) + "\n");
    const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\n/g, " ");
    const lines = [
      `# Companies switch-over rehearsal — ${this.env.tag}`,
      "",
      `App ${this.env.appUrl} · Admin ${this.env.adminUrl ?? "—"} · API ${this.env.apiUrl} · mailbox ${this.env.mailbox.mode}`,
      `Started ${this.startedAt} · written ${summary.writtenAt} · PASS ${summary.counts.PASS} · FAIL ${summary.counts.FAIL} · SKIP ${summary.counts.SKIP}`,
      "",
      "| Step | Title | Result | Evidence | Screenshots |",
      "| --- | --- | --- | --- | --- |",
      ...ordered.map(
        (step) =>
          `| ${step.id} | ${cell(step.title)} | ${step.result} | ${step.evidence.map(cell).join("<br>")} | ${step.screenshots.join("<br>")} |`,
      ),
      "",
    ];
    writeFileSync(path.join(this.env.out, "results.md"), this.secrets.redact(lines.join("\n")));
  }
}

export const message = (error: unknown): string => {
  const text = error instanceof Error ? error.message : String(error);
  // Playwright's call log follows the first lines; the first lines say what failed.
  return text.split("\n").filter((line) => line.trim() !== "").slice(0, 4).join(" / ").slice(0, 600);
};

/* ----------------------------------------------------------------- mailbox */

export interface Mail {
  messageId: string;
  to: string;
  subject: string;
  body: string;
}

export interface MailQuery {
  /** A file-mode label, and what the operator is told to write. */
  label: string;
  /** What the mail carries, for the operator's prompt: «the 8-digit code», «the invitation link». */
  what: string;
  to: Account;
  subject: string;
  /** Strings the body must contain (the company's name). */
  contains?: string[];
  /** Message ids present before the action that sends it. */
  after: Set<string>;
  timeoutMs?: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const recipientOf = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(recipientOf).join(", ");
  return "";
};

/**
 * The run's mail: the owned harness mailbox (`GET {url}/messages`, the last
 * hundred, accumulated here by id so nothing read is lost), or — in the window
 * — files a person writes from the real mailbox.
 */
export class Mailbox {
  /** Every message read in harness mode, by id. */
  readonly seen = new Map<string, Mail>();

  constructor(
    private readonly env: RehearsalEnv,
    private readonly secrets: Secrets,
  ) {}

  get harness(): boolean {
    return this.env.mailbox.mode === "harness";
  }

  async poll(): Promise<Mail[]> {
    const config = this.env.mailbox;
    if (config.mode !== "harness") return [];
    const response = await fetch(`${config.url}/messages`, {
      headers: { "X-Owned-Mailbox-Key": config.key },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`mailbox answered ${response.status}`);
    const list = (await response.json()) as unknown;
    if (!Array.isArray(list)) throw new Error("mailbox answered something other than a list");
    const mails: Mail[] = [];
    for (const item of list as Array<Record<string, unknown>>) {
      const mail: Mail = {
        messageId: String(item.messageId ?? ""),
        to: recipientOf(item.to),
        subject: String(item.subject ?? ""),
        body: String(item.body ?? ""),
      };
      if (mail.messageId === "") continue;
      this.seen.set(mail.messageId, mail);
      mails.push(mail);
    }
    return mails;
  }

  /** The ids present now — what «after» means for the next `waitFor`. */
  async mark(): Promise<Set<string>> {
    if (!this.harness) return new Set();
    return new Set((await this.poll()).map((mail) => mail.messageId));
  }

  /** The body of the first new matching mail (harness), or the file a person wrote (file). Bounded. */
  async waitFor(query: MailQuery): Promise<string> {
    const config = this.env.mailbox;
    if (config.mode === "file") return this.waitForFile(config.dir, query);
    const deadline = Date.now() + (query.timeoutMs ?? 120_000);
    const to = query.to.email.toLowerCase();
    while (Date.now() < deadline) {
      for (const mail of await this.poll()) {
        if (query.after.has(mail.messageId)) continue;
        if (!mail.to.toLowerCase().includes(to)) continue;
        if (mail.subject !== query.subject) continue;
        if (!(query.contains ?? []).every((text) => mail.body.includes(text))) continue;
        return mail.body;
      }
      await sleep(2000);
    }
    throw new Error(`no «${query.subject}» mail for ${query.to.role} within ${Math.round((query.timeoutMs ?? 120_000) / 1000)} s`);
  }

  private async waitForFile(dir: string, query: MailQuery): Promise<string> {
    const file = path.join(dir, `${this.env.tag}-${query.label}.txt`);
    const timeout = query.timeoutMs ?? 600_000;
    console.log(
      `\n>>> MAIL NEEDED: ${query.what} from the «${query.subject}» mail to ${query.to.role}` +
        `${query.contains?.length ? ` (it names ${query.contains.join(", ")})` : ""}.\n` +
        `>>> Paste it into ${file} — waiting up to ${Math.round(timeout / 60_000)} min.\n`,
    );
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (existsSync(file)) {
        const text = readFileSync(file, "utf8").trim();
        if (text !== "") {
          this.secrets.add(text);
          return text;
        }
      }
      await sleep(2000);
    }
    throw new Error(`no file ${path.basename(file)} within ${Math.round(timeout / 60_000)} min`);
  }
}

export interface MailLink {
  /** The link as the mail gives it, its origin replaced by the app's: path and query kept. */
  url: string;
  /** Its `token`, for redaction and for checking the address let go of it. */
  token: string;
  /** The origin the mail itself gave — not a secret; the caller checks it against the app's. */
  origin: string;
}

/**
 * The first link with a `token` in `text`, opened on the app's origin. The
 * path and the query stay exactly as mailed — `/join?token=…`,
 * `/reset-password?token=…` — so the run exercises the entry points the
 * static host serves, never a hash route built by hand. The mailed origin is
 * returned, not dropped: on the stand it must be the app's own (a wrong
 * `TASKA_NATIVE_JOIN_URL` or recovery `reset-url` host fails the step), and
 * only a loopback backend — which accepts only HTTPS link bases and so mails
 * `https://rehearsal.taska.test/…` — may differ, as LOCAL-LIMIT.
 */
export function mailLink(text: string, appUrl: string, secrets: Secrets): MailLink {
  const found = /https?:\/\/[^\s"'<>]+[?&]token=[^\s"'<>]+/.exec(text);
  if (!found) throw new Error("no link with a token in the mail");
  const mailed = new URL(found[0]);
  const token = mailed.searchParams.get("token") ?? "";
  if (token === "") throw new Error("the mail's link has an empty token");
  secrets.add(token);
  secrets.add(found[0]);
  const url = `${new URL(appUrl).origin}${mailed.pathname}${mailed.search}`;
  secrets.add(url);
  return { url, token, origin: mailed.origin };
}

/** The 8-digit code in `text`. */
export function mailCode(text: string): string {
  const match = /(?:^|\D)(\d{8})(?:\D|$)/.exec(text);
  if (!match) throw new Error("no 8-digit code in the mail");
  return match[1];
}

/* ----------------------------------------------------------------- gateway */

export interface Answer {
  /** 0 when nothing came back within `CALL_TIMEOUT_MS`. */
  status: number;
  requestId: string;
  text: string;
  json: unknown;
  failure?: string;
}

/** How long a direct gateway call waits for its answer. */
export const CALL_TIMEOUT_MS = 30_000;

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const codeIn = (json: unknown): string | null => {
  const body = record(json);
  const code = body.code ?? record(body.details).code;
  return typeof code === "string" ? code : null;
};

/** `code` of an error body, or of its `details`. */
export const codeOf = (answer: Answer): string | null => codeIn(answer.json);

/** `details.code` of an error body, whatever its top-level `code` says. */
export const detailsCodeOf = (answer: Answer): string | null => {
  const detail = record(record(answer.json).details).code;
  return typeof detail === "string" ? detail : null;
};

/**
 * Seconds until a JWT bearer's `exp` (negative once it has passed), at `at`;
 * `null` when the bearer is not a JWT whose payload carries a numeric `exp`.
 * Only the payload's `exp` is read; nothing of the token is printed.
 */
export function secondsLeft(bearer: string, at = Date.now()): number | null {
  const payload = bearer.split(".")[1];
  if (payload === undefined || payload === "") return null;
  try {
    const exp = record(JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))).exp;
    return typeof exp === "number" ? Math.floor(exp - at / 1000) : null;
  } catch {
    return null;
  }
}

/** `details.code` when it says more than `code` — `PERMISSION_DENIED` is refined to `ADMIN_SCOPE_DENIED` there. */
export const detailOf = (json: unknown): string | null => {
  const body = record(json);
  const detail = record(body.details).code;
  return typeof detail === "string" && detail !== body.code ? detail : null;
};

const codes = (json: unknown): string => {
  const body = record(json);
  const code = body.code ?? record(body.details).code;
  const detail = detailOf(json);
  return `${typeof code === "string" ? ` ${code}` : ""}${detail && typeof body.code === "string" ? `/${detail}` : ""}`;
};

/** `status code[/details.code] (req …)` — what a row says about an answer. */
export const said = (answer: Answer): string =>
  answer.status === 0
    ? `no answer within ${CALL_TIMEOUT_MS / 1000} s — ${answer.failure ?? "timeout"} (req ${answer.requestId})`
    : `${answer.status}${codes(answer.json)} (req ${answer.requestId})`;

export const field = (value: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((at, key) => record(at)[key], value);

export const items = (answer: Answer): unknown[] => {
  const list = record(answer.json).items;
  return Array.isArray(list) ? list : [];
};

const parseJson = (text: string): unknown => {
  try {
    return text === "" ? null : JSON.parse(text);
  } catch {
    return null;
  }
};

/** Direct calls to the gateway, each with its own `X-Request-Id`. */
export class Gateway {
  readonly base: URL;

  constructor(
    private readonly env: RehearsalEnv,
    private readonly secrets: Secrets,
  ) {
    this.base = new URL(env.apiUrl);
  }

  async call(
    method: string,
    route: string,
    options: { bearer?: string | null; body?: unknown; raw?: string | null; headers?: Record<string, string> } = {},
  ): Promise<Answer> {
    const requestId = crypto.randomUUID();
    const headers: Record<string, string> = { "X-Request-Id": requestId, Accept: "application/json", ...(options.headers ?? {}) };
    if (options.bearer) headers.Authorization = `Bearer ${options.bearer}`;
    let body: string | undefined;
    if (options.raw !== undefined && options.raw !== null) body = options.raw;
    else if (options.body !== undefined) body = JSON.stringify(options.body);
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response: globalThis.Response;
    try {
      response = await fetch(`${this.env.apiUrl}${route}`, { method, headers, body, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
    } catch (error) {
      // No answer: recorded as such, never retried — a mutation sent twice is not the same test.
      return { status: 0, requestId, text: "", json: null, failure: message(error) };
    }
    const text = await response.text();
    return { status: response.status, requestId: response.headers.get("x-request-id") ?? requestId, text, json: parseJson(text) };
  }

  /** The gateway route of a browser request's URL (`/projects`, query left off), or `null` for anything else. */
  routeOf(url: string): string | null {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    const prefix = this.base.pathname.replace(/\/+$/, "");
    if (parsed.origin !== this.base.origin || !parsed.pathname.startsWith(`${prefix}/`)) return null;
    return parsed.pathname.slice(prefix.length);
  }

  /** A request the page sent to the gateway at `route` (exact, or matching), with `method`. */
  isCall(request: Request, method: string, route: string | RegExp): boolean {
    if (request.method() !== method) return false;
    const at = this.routeOf(request.url());
    if (at === null) return false;
    return typeof route === "string" ? at === route : route.test(at);
  }

  /**
   * The bearer a page request carried — kept in memory, registered as a
   * secret. The page sets `Authorization` itself, so it is among the headers
   * known when the request starts; `allHeaders()` is only the fallback, and
   * bounded, because it waits for the raw headers, which a request cancelled
   * by a reload never gets.
   */
  async bearerOf(request: Request): Promise<string | null> {
    let value = request.headers().authorization ?? "";
    if (value === "") {
      const raw = await Promise.race([request.allHeaders(), sleep(5000).then(() => ({}) as Record<string, string>)]);
      value = raw.authorization ?? "";
    }
    const bearer = value.replace(/^Bearer\s+/i, "").trim();
    if (bearer === "") return null;
    this.secrets.add(bearer);
    return bearer;
  }

  /** `status code (req …)` for a page response. */
  async saidOf(response: Response | null): Promise<string> {
    return (await this.answerOf(response)).said;
  }

  /** A page response's status, codes and request id — the body itself is not kept. */
  async answerOf(response: Response | null): Promise<{ status: number; code: string | null; detail: string | null; said: string }> {
    if (response === null) return { status: 0, code: null, detail: null, said: "no response" };
    const json = await response.json().catch(() => null);
    return {
      status: response.status(),
      code: codeIn(json),
      detail: detailOf(json),
      said: `${response.status()}${codes(json)} (req ${response.headers()["x-request-id"] ?? "—"})`,
    };
  }
}

/* --------------------------------------------------------------- allowlist */

/**
 * The delivery allowlist gate (operator step): the companies' ids go to
 * `TASKA_REHEARSAL_ALLOWLIST_REQUEST` and are printed; the run waits until
 * `TASKA_REHEARSAL_ALLOWLIST_GATE` exists and its `tenants` holds them all.
 * With neither variable set, nothing waits.
 */
export async function allowlistGate(env: RehearsalEnv, tenants: string[], timeoutMs = 600_000): Promise<string> {
  if (env.allowlistRequest === null && env.allowlistGate === null) return "no allowlist variables set — not waited";
  console.log(`\n>>> ALLOWLIST: invitation delivery must be allowed for companies ${tenants.join(", ")}.`);
  if (env.allowlistRequest !== null) {
    writeFileSync(env.allowlistRequest, JSON.stringify({ tenants }) + "\n");
    console.log(`>>> Request written to ${env.allowlistRequest}.`);
  }
  if (env.allowlistGate === null) return "request written; no gate file to wait for";
  console.log(`>>> Waiting up to ${Math.round(timeoutMs / 60_000)} min for ${env.allowlistGate} to list them.\n`);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(env.allowlistGate)) {
      try {
        const listed = (JSON.parse(readFileSync(env.allowlistGate, "utf8")) as { tenants?: unknown }).tenants;
        if (Array.isArray(listed) && tenants.every((id) => listed.includes(id))) return `gate lists all ${tenants.length} companies`;
      } catch {
        // Still being written.
      }
    }
    await sleep(3000);
  }
  throw new Error(`the allowlist gate did not list ${tenants.length} companies within ${Math.round(timeoutMs / 60_000)} min`);
}
