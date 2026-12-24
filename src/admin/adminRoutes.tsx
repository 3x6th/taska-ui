import { AdminManagementSection } from "./AdminManagementSection";
import type { ManagementResource } from "../api/adminManagement";
import { AdminFinanceSection } from "./AdminFinanceSection";
import { AdminGrantsSection } from "./AdminGrantsSection";
import { Navigate, Route } from "react-router-dom";
import { AdminAuditSection } from "./AdminAuditSection";
import { AdminDataSection } from "./AdminDataSection";
import { AdminEventsProblems } from "./AdminEventsProblems";
import { AdminEventsSection } from "./AdminEventsSection";
import { AdminOutboxSection } from "./AdminOutboxSection";
import { AdminSectionPlaceholder } from "./AdminSectionPlaceholder";
import { AdminUsersSection } from "./AdminUsersSection";
import { adminSections } from "./sections";

/**
 * The console's section routes, from Taska Admin's own root (TAS-526).
 *
 * Called, not rendered: `<Routes>` reads `<Route>` elements out of its children,
 * and a component of its own in between would be a route it cannot see into.
 * The caller puts them under its shell's layout route, whose `<Outlet />` the
 * section renders in.
 */
export function adminSectionRoutes(management = false) {
  return (
    <>
      <Route index element={<Navigate to="/data" replace />} />
      {/* The service and the table are optional so that `…/data` is a real
          address: it resolves to the catalog's first table and redirects into
          it, in the bar rather than silently. */}
      <Route path="/data/:service?/:table?" element={<AdminDataSection />} />
      {/* One row of that table, by its primary key (§5.8). The same section:
          the card replaces the table in the body while the rail and the catalog
          column stay, so this is a deeper address rather than another screen. */}
      <Route path="/data/:service/:table/:id" element={<AdminDataSection />} />
      {/* The Events section has two views under one section head (§5.8), so the
          head is a layout route and each view is a child of it: the Problems /
          Outbox switch is then rendered once and `aria-current` comes from the
          router rather than from a component asserting it. Problems is the
          index — the section opens on the summary, and there is no redirect
          because the summary *is* the root. */}
      <Route path="/events" element={<AdminEventsSection />}>
        <Route index element={<AdminEventsProblems />} />
        {/* The service is optional so that `…/events/outbox` is a real address:
            it resolves into the first service with an outbox and redirects
            there, in the bar rather than silently. */}
        <Route path="/events/outbox/:service?" element={<AdminOutboxSection />} />
        {/* One event of that journal, by its id — the same section with the
            card in place of the table. */}
        <Route path="/events/outbox/:service/:id" element={<AdminOutboxSection />} />
      </Route>
      {/* No child routes: an account is a row of a table the Data section
          already addresses, so there is nothing here a deeper address would
          open — and the writes are dialogs over the list rather than pages of
          their own. */}
      <Route path="/users" element={<AdminUsersSection />} />
      {import.meta.env.TASKA_ADMIN_WEB_SESSION === true ? <Route path="/finance" element={<AdminFinanceSection />} /> : null}
      {import.meta.env.TASKA_ADMIN_WEB_SESSION === true ? <Route path="/integration-grants" element={<AdminGrantsSection />} /> : null}
      {/* The audit log (TAS-251). No child routes: an entry has no id, so it
          opens in place under its row rather than at an address. */}
      {management ? (["accounts", "companies", "flags", "plans"] as ManagementResource[]).map(resource =>
        <Route key={resource} path={`/${resource}`} element={<AdminManagementSection resource={resource} />} />) : null}
      <Route path="/audit" element={<AdminAuditSection />} />
      {/* Every section is drawn, including the ones with no endpoints yet
          (§4.19) — the shape of the area is itself information. */}
      {adminSections
        .filter((section) => section.stories.length > 0)
        .map((section) => (
          <Route key={section.id} path={section.path} element={<AdminSectionPlaceholder section={section} />} />
        ))}
    </>
  );
}
