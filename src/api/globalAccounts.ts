import type { UserStatus, UserStatusChange } from "../domain/types";

/**
 * Block and Unblock in Taska Admin's web-session build (TAS-592, DESIGN.md
 * §4.59 R12): `GET /admin/accounts/{userId}` for the account's `version`, then
 * `POST /admin/accounts/{userId}/actions` with `{action, reason, confirmed:
 * true}`, a fresh `Idempotency-Key` and `If-Match` with that version in quotes.
 * The classic build keeps `/admin/users/{userId}/block` and `/unblock`, which
 * the contract marks "only for the previous mode". Shared by the REST client
 * and the mock's session wrapper so both read the two answers the same way.
 */
export type GlobalAccountAction = "BLOCK" | "UNBLOCK";

/** `AdminAccountDto.state` — the domain's statuses and `DELETED`, which no status change lands on. */
export type GlobalAccountState = UserStatus | "DELETED";

/** `AdminAccountDto`: the account's role, state and version, without a profile. */
export interface GlobalAccount {
  userId: string;
  role: "USER" | "GLOBAL_ADMIN";
  state: GlobalAccountState;
  /** `^[1-9][0-9]{0,18}$`, sent back in `If-Match` in quotes. */
  version: string;
}

/** The request body of `changeGlobalAccount`, as the contract's `AdminAccountRequestDto` spells it. */
export interface GlobalAccountRequest {
  action: GlobalAccountAction;
  reason: string;
  confirmed: true;
}

const STATES: readonly string[] = ["ACTIVE", "BLOCKED", "DELETED", "INVITED", "LOCKED"];
const VERSION = /^[1-9][0-9]{0,18}$/;

/** `AdminAccountDto`, narrowed; `null` for an answer missing any of its four fields. */
export function toGlobalAccount(wire: unknown): GlobalAccount | null {
  if (typeof wire !== "object" || wire === null) return null;
  const { userId, role, state, version } = wire as Record<string, unknown>;
  if (typeof userId !== "string" || userId === "") return null;
  if (role !== "USER" && role !== "GLOBAL_ADMIN") return null;
  if (typeof state !== "string" || !STATES.includes(state)) return null;
  if (typeof version !== "string" || !VERSION.test(version)) return null;
  return { userId, role, state: state as GlobalAccountState, version };
}

/** `If-Match` for a version: the contract's "версия из getGlobalAccount в кавычках". */
export const globalAccountIfMatch = (version: string) => `"${version}"`;

/**
 * The console's `UserStatusChange` from the read before and the answer after.
 * `AdminAccountDto` carries no time, so `changedAt` is `null` here — nothing
 * draws it (see `UserStatusChange`). `null` when either end is `DELETED` or the
 * two answers are about different accounts: not a status change this build can
 * report.
 */
export function globalAccountStatusChange(before: GlobalAccount, after: GlobalAccount): UserStatusChange | null {
  if (before.userId !== after.userId || before.state === "DELETED" || after.state === "DELETED") return null;
  return { userId: after.userId, previousStatus: before.state, currentStatus: after.state, changedAt: null };
}

/** A `changeGlobalAccount` answer this build could not read: whether the account changed is unknown. */
export class UnreadableGlobalAccountError extends Error {
  constructor() {
    super("");
    this.name = "UnreadableGlobalAccountError";
  }
}
