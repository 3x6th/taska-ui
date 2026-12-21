import type { TaskaApi } from "../api/TaskaApi";
import type { FinanceIntent } from "./AdminFinanceSection";
// Evidence stays only in this tab's memory. Leaving Finance must not mint a new
// command while the original outcome is unknown. Reload intentionally loses it.
const intents = new WeakMap<TaskaApi, Map<string, FinanceIntent>>();
export const financeIntent = (api: TaskaApi, actor: string | null): FinanceIntent | null => actor ? intents.get(api)?.get(actor) ?? null : null;
export function rememberFinanceIntent(api: TaskaApi, actor: string | null, intent: FinanceIntent | null, resolvingKey?: string) {
  if (!actor)
    return;
  const byActor = intents.get(api) ?? new Map<string, FinanceIntent>();
  const old = byActor.get(actor);
  if (resolvingKey && old && old.command.key !== resolvingKey)
    return;
  if (intent)
    byActor.set(actor, intent);
  else
    byActor.delete(actor);
  intents.set(api, byActor);
}
