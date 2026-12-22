import { brand } from "../lib/brand";
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { legacyAdminRoute, taskaAdminHref, taskaAdminNavigation } from "../lib/taskaAdmin";

/**
 * The console's old address in the product (TAS-526, DESIGN.md §5.8): the
 * console is Taska Admin now, an app of its own, and `/admin` — any section,
 * row or filter under it — replaces the page with the same place there, query
 * and all. `/admin/data/auth/users?filter=x` opens `{admin}#/data/auth/users?filter=x`;
 * `/admin` opens its `#/`, which it sends on into Data itself. A replace, not a
 * push: Back does not return to an address whose only answer is to leave.
 *
 * Outside every session guard, and nothing is asked first: Taska Admin has its
 * own sign-in and its own session, and the product's would decide nothing
 * there. While the page is replaced the eye gets the empty plane and a screen
 * reader the status — drawing nothing is right for the one and silence wrong
 * for the other (§4.18's pending plane).
 */
export function OpenTaskaAdminScreen() {
  const { pathname, search } = useLocation();
  // Mounted only under `/admin/*`, so there is always a route; `/` would be
  // Taska Admin's root, which is where an unexpected path is best sent anyway.
  const target = taskaAdminHref(`${legacyAdminRoute(pathname) ?? "/"}${search}`);

  useEffect(() => {
    taskaAdminNavigation.replace(target);
  }, [target]);

  return (
    <main aria-busy="true" className="page-shell">
      <p className="visually-hidden" role="status">
        Opening {brand().name} Admin
      </p>
    </main>
  );
}
