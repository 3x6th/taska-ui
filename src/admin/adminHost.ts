import { createContext, useContext } from "react";
import type { TaskaApi } from "../api/TaskaApi";

/**
 * What the admin console's sections take from the app that hosts them
 * (TAS-526): the client they ask, and where their addresses start.
 *
 * Two hosts during the transition. Taska Admin (`src/admin/main.tsx`) builds
 * its own `TaskaApi` on its own session keys and routes from `""` — its
 * addresses are `#/data`, `#/users`. The product's legacy shell
 * (`src/screens/LegacyAdminScreen.tsx`) hands over the product's `taskaApi` and
 * `/admin`, and renders the same sections at the addresses they always had;
 * it goes in TAS-526's second PR.
 *
 * A context rather than a module global, so neither host can change the other's
 * client, and a test hands a section its fake by rendering it inside one.
 */
export interface AdminHost {
  api: TaskaApi;
  /** Prepended to every section address: `""` in Taska Admin, `"/admin"` in the product. */
  root: string;
}

export const AdminHostContext = createContext<AdminHost | null>(null);

export function useAdminHost(): AdminHost {
  const host = useContext(AdminHostContext);
  if (host === null) throw new Error("An admin section rendered outside an AdminHostContext provider.");
  return host;
}

/** The client of the app hosting the section. */
export function useAdminApi(): TaskaApi {
  return useAdminHost().api;
}

/** Where the hosting app's section addresses start: `""` or `"/admin"`. */
export function useAdminRoot(): string {
  return useAdminHost().root;
}
