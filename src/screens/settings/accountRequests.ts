import { isWorkspaceClosed } from "../../api/errors";

/*
 * `/account`'s writes (TAS-509, DESIGN.md §4.45; release-reviewer B1). The
 * session layer sends an account route with the tab's company session while
 * the tab still holds a company (`WebSessionClient.call`) — and a tab that came
 * to `/account` from inside a company still holds it. If that company closes
 * between the read and the `DELETE` (a membership lost meanwhile), the answer
 * is `WorkspaceClosedError`, which `useMutation` treats as «the company's tree
 * is gone» and never rolls back. On `/account` it is not gone: the list lives
 * on the account's client, and the token would stay live behind a row that
 * left.
 */

/**
 * A `DELETE` of `/account` voided because the tab's company closed while it
 * was out, and voided again when sent once more. The client's own error: its
 * message is empty, so no client words are shown as the server's, and it
 * carries no status, code or request id. Unlike `WorkspaceClosedError` it
 * reaches the mutation's rollback — the row comes back with its refusal.
 */
export class AccountRequestVoidedError extends Error {
  constructor() {
    super("");
    this.name = "AccountRequestVoidedError";
  }
}

/**
 * `send`, and once more if its answer was voided by the tab's company closing
 * (`WorkspaceClosedError`) — by then the tab holds no company, so the second
 * goes with the account session. Safe because both `/account` `DELETE`s are
 * 204 for any id. A second void is `AccountRequestVoidedError`; any other
 * failure of either send is that failure.
 */
export async function resendOnceIfVoided<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (!isWorkspaceClosed(error)) throw error;
  }
  try {
    return await send();
  } catch (error) {
    if (isWorkspaceClosed(error)) throw new AccountRequestVoidedError();
    throw error;
  }
}
