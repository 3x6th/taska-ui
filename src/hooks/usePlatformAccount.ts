import { useSyncExternalStore } from "react";
import { taskaApi } from "../api/client";
import type { User } from "../domain/types";
import { useCompanyAddress } from "../lib/companyAddress";

const subscribeNothing = () => () => {};
const subscribe = (listener: () => void) => taskaApi.onWorkspaceChange(listener);
const snapshot = () => {
  const actor = taskaApi.currentAccountId?.() ?? "";
  const session = taskaApi.currentAccountSessionId?.() ?? "";
  return `${actor}:${session}:${taskaApi.accountMfaVerified?.() === true}`;
};

/** Current product account proof; the separate console's credentials never participate. */
export function usePlatformAccount(user: User | undefined) {
  const companies = useCompanyAddress() !== null;
  const proof = useSyncExternalStore(companies ? subscribe : subscribeNothing, snapshot, snapshot);
  const actor = taskaApi.currentAccountId?.() ?? null;
  const session = taskaApi.currentAccountSessionId?.() ?? null;
  const allowed = companies && actor !== null && session !== null && user?.id === actor &&
    user.globalRole === "GLOBAL_ADMIN" && taskaApi.accountMfaVerified?.() === true;
  return { allowed, actor, session, proof };
}
