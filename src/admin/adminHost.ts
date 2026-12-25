import { createContext, useContext } from "react";
import type { TaskaApi } from "../api/TaskaApi";

/**
 * What the admin console's sections take from the app that hosts them
 * (TAS-526): the client they ask. Taska Admin (`src/admin/main.tsx`) builds
 * its own `TaskaApi` on its own session keys and hands it over here.
 *
 * The sections' addresses are Taska Admin's own — `/data`, `/users` under its
 * hash — since the product's `/admin`, the second host that prefixed them,
 * became a forward to this app in TAS-526's second PR.
 *
 * A context rather than a module global, so a test hands a section its fake by
 * rendering it inside one, and nothing outside the app can swap the client.
 */
export interface AdminHost {
  api: TaskaApi;
  onManagementAccessEnded?: (actor: string, receipt: string) => void;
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
