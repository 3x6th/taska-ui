import type { TaskaApi } from "../api/TaskaApi";
import type { FinanceIntent } from "./AdminFinanceSection";
// Evidence stays only in this tab's memory. Leaving Finance must not mint a new
// command while the original outcome is unknown. Reload intentionally loses it.
const intents = new WeakMap<TaskaApi, Map<string, FinanceIntent>>();
export const financeIntent = (api: TaskaApi, actor: string | null, family: string | null = null): FinanceIntent | null => actor ? intents.get(api)?.get(`${actor}:${family ?? ""}`) ?? null : null;
export function rememberFinanceIntent(api: TaskaApi, actor: string | null, intent: FinanceIntent | null, resolvingKey?: string, family: string | null = null) {
  if (!actor)
    return;
  const byActor = intents.get(api) ?? new Map<string, FinanceIntent>();
  const scope = `${actor}:${family ?? ""}`;
  const old = byActor.get(scope);
  if (resolvingKey && old && old.command.key !== resolvingKey)
    return;
  if (intent)
    byActor.set(scope, intent);
  else
    byActor.delete(scope);
  intents.set(api, byActor);
}
