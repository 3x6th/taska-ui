import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { createQueryClient } from "../lib/queryClient";
import { createAdminApi } from "./adminApi";
import { AdminApp } from "./AdminApp";
import { productBase } from "../lib/basePaths";
import "../styles.css";

/*
 * Taska Admin's entry (TAS-526), built by `vite.admin.config.ts` into
 * `dist/admin/` and served at `/admin/` beside the product.
 *
 * The product's query policy (`createQueryClient`, TAS-202), its own client on
 * its own session keys (`createAdminApi`), and always the hash router: a static
 * host serves one `index.html` per directory, and every console address after
 * `#` reaches this one. Neither `VITE_ROUTER_MODE` nor the companies flag is
 * read on this side; the admin build's `define`s pin both anyway, as a guard
 * for a shared module that may come to. Nothing here imports the product's
 * screens or its `api/client` (eslint.config.js, and `importBoundary.test.ts`).
 *
 * «Taska» in the bar and «Go to Taska» lead to the product's base, the same
 * `VITE_BASE_PATH` the product is built with (src/lib/basePaths.ts).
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
        <AdminApp api={api} productUrl={productBase(import.meta.env.VITE_BASE_PATH)} />
      </HashRouter>
    </QueryClientProvider>
  </StrictMode>,
);
