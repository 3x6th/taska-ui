import { apiErrorFacts } from "../api/errors";

/**
 * The wait a 429 states, from `details.retryAfterSeconds` — a **string** on the
 * wire. The gateway sets `Retry-After` from the same value, and CORS exposes it
 * (`X-Request-Id, ETag, Retry-After`, probed from https://taska.ozero.dev on
 * 2026-10-27), but `ApiError` carries no response header beside the request
 * id, so the details are what this reads. A whole positive number, or `null`.
 *
 * Shared by the invitation, access-token, sign-up and company refusals
 * (TAS-426) and by Taska Admin's sign-in (TAS-526). It lived in the admin
 * Users section's `users.ts` until the console became an app of its own, and
 * the product may not import that app.
 */
export function retryAfterSeconds(error: unknown): number | null {
  const { details } = apiErrorFacts(error);
  const raw = details && Object.hasOwn(details, "retryAfterSeconds") ? details.retryAfterSeconds : null;
  if (raw === null || !/^[1-9][0-9]*$/.test(raw)) return null;
  return Number(raw);
}
