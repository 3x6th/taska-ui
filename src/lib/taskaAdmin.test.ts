import { afterEach, describe, expect, it, vi } from "vitest";
import { legacyAdminRoute, taskaAdminHref } from "./taskaAdmin";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the console's old address in the product (TAS-526)", () => {
  it("reads the Taska Admin route an old /admin address stood for", () => {
    expect(legacyAdminRoute("/admin")).toBe("/");
    expect(legacyAdminRoute("/admin/")).toBe("/");
    expect(legacyAdminRoute("/admin/users")).toBe("/users");
    expect(legacyAdminRoute("/admin/events/outbox/auth/e1")).toBe("/events/outbox/auth/e1");
    // Only the leading `/admin` is the old area's: a service called `admin` stays in the path.
    expect(legacyAdminRoute("/admin/data/admin/legacy_codes")).toBe("/data/admin/legacy_codes");
  });

  it("answers nothing for a path that is not under /admin", () => {
    for (const path of ["/", "/adminx", "/projects", "/settings/admin", "/c/n/admin"]) expect(legacyAdminRoute(path)).toBeNull();
  });

  it("addresses Taska Admin as the build is configured: beside the product by default, on its own origin when one is set", () => {
    vi.stubEnv("VITE_BASE_PATH", "/");
    vi.stubEnv("VITE_ADMIN_BASE_PATH", "");
    vi.stubEnv("VITE_TASKA_ADMIN_ORIGIN", "");
    expect(taskaAdminHref("/data/auth/users?filter=x")).toBe("/admin/#/data/auth/users?filter=x");

    vi.stubEnv("VITE_BASE_PATH", "/taska-ui/");
    expect(taskaAdminHref("/")).toBe("/taska-ui/admin/#/");

    vi.stubEnv("VITE_BASE_PATH", "/");
    vi.stubEnv("VITE_TASKA_ADMIN_ORIGIN", "http://localhost:5613");
    expect(taskaAdminHref("/users")).toBe("http://localhost:5613/admin/#/users");
  });
});
