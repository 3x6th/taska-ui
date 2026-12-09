import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { createQueryClient } from "../lib/queryClient";
import { createAdminApi } from "./adminApi";
import { AdminApp } from "./AdminApp";
import "../styles.css";

/*
 * Taska Admin's entry (TAS-526), built by `vite.admin.config.ts` into
 * `dist/admin/` and served at `/admin/` beside the product.
 *
 * The product's query policy (`createQueryClient`, TAS-202), its own client on
 * its own session keys (`createAdminApi`), and always the hash router: a static
 * host serves one `index.html` per directory, and every console address after
 * `#` reaches this one whatever the build's `VITE_ROUTER_MODE` says — the admin
 * build pins it, and the companies flag off, in its config. Nothing here
 * imports the product's screens or its `api/client` (eslint.config.js, and
 * `importBoundary.test.ts`).
 *
 * `useTransitions={false}` for the product's reason (TAS-396): a section's
 * data-driven `<Navigate replace>` must not overtake a rail click React has
 * not committed yet.
 */
const queryClient = createQueryClient();
const api = createAdminApi();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <HashRouter useTransitions={false}>
        <AdminApp api={api} />
      </HashRouter>
    </QueryClientProvider>
  </StrictMode>,
);
