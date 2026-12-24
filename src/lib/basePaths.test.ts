import { describe, expect, it } from "vitest";
import { adminBase, adminOrigin, productBase, productRouteUrl, taskaAdminUrl, welcomeBase, welcomePublicUrl } from "./basePaths";

describe("Ladzu Admin's base and the product's", () => {
  it("puts the console under the product's base, where dist/admin/ lands", () => {
    expect(adminBase({})).toBe("/admin/");
    expect(adminBase({ VITE_BASE_PATH: "" })).toBe("/admin/");
    expect(adminBase({ VITE_BASE_PATH: "/" })).toBe("/admin/");
    expect(adminBase({ VITE_BASE_PATH: "/taska-ui/" })).toBe("/taska-ui/admin/");
    expect(adminBase({ VITE_BASE_PATH: "/taska-ui" })).toBe("/taska-ui/admin/");
  });

  it("takes VITE_ADMIN_BASE_PATH over the derivation when it is set", () => {
    expect(adminBase({ VITE_BASE_PATH: "/taska-ui/", VITE_ADMIN_BASE_PATH: "/console/" })).toBe("/console/");
    expect(adminBase({ VITE_ADMIN_BASE_PATH: "/console" })).toBe("/console/");
    // Empty is unset, as the product treats its own variables.
    expect(adminBase({ VITE_BASE_PATH: "/taska-ui/", VITE_ADMIN_BASE_PATH: "" })).toBe("/taska-ui/admin/");
  });

  it("leads the console's links to the product's base", () => {
    expect(productBase(undefined)).toBe("/");
    expect(productBase("")).toBe("/");
    expect(productBase("/")).toBe("/");
    expect(productBase("/taska-ui")).toBe("/taska-ui/");
    expect(productBase("/taska-ui/")).toBe("/taska-ui/");
  });

  it("addresses one of the console's routes after its hash, on the page's own origin by default (Pages)", () => {
    expect(taskaAdminUrl("/", {})).toBe("/admin/#/");
    expect(taskaAdminUrl("/data/auth/users?filter=x", { VITE_BASE_PATH: "/" })).toBe("/admin/#/data/auth/users?filter=x");
    expect(taskaAdminUrl("users", { VITE_BASE_PATH: "/taska-ui" })).toBe("/taska-ui/admin/#/users");
    expect(taskaAdminUrl("/audit", { VITE_ADMIN_BASE_PATH: "/console/" })).toBe("/console/#/audit");
  });

  it("puts the console on VITE_TASKA_ADMIN_ORIGIN when it is set, still under its own base", () => {
    expect(taskaAdminUrl("/users", { VITE_TASKA_ADMIN_ORIGIN: "http://localhost:5613" })).toBe("http://localhost:5613/admin/#/users");
    expect(taskaAdminUrl("/", { VITE_TASKA_ADMIN_ORIGIN: "https://admin.example.com/", VITE_BASE_PATH: "/taska-ui/" })).toBe(
      "https://admin.example.com/taska-ui/admin/#/",
    );
  });

  it("reads VITE_TASKA_ADMIN_ORIGIN only as an origin, and anything else as unset", () => {
    expect(adminOrigin(undefined)).toBeNull();
    expect(adminOrigin("")).toBeNull();
    expect(adminOrigin("http://localhost:5613")).toBe("http://localhost:5613");
    expect(adminOrigin("http://localhost:5613/")).toBe("http://localhost:5613");
    expect(adminOrigin("https://admin.example.com")).toBe("https://admin.example.com");
    // A path, a query or a hash would be a base in disguise; the base is adminBase's.
    expect(adminOrigin("http://localhost:5613/admin/")).toBeNull();
    expect(adminOrigin("http://localhost:5613?x=1")).toBeNull();
    expect(adminOrigin("localhost:5613")).toBeNull();
    expect(adminOrigin("ftp://example.com")).toBeNull();
    expect(adminOrigin("not a url")).toBeNull();
    expect(taskaAdminUrl("/users", { VITE_TASKA_ADMIN_ORIGIN: "http://localhost:5613/admin/" })).toBe("/admin/#/users");
  });
});

describe("the landing's base and its links (TAS-611)", () => {
  it("puts the landing under the product's base, where dist/welcome/ lands", () => {
    expect(welcomeBase({})).toBe("/welcome/");
    expect(welcomeBase({ VITE_BASE_PATH: "" })).toBe("/welcome/");
    expect(welcomeBase({ VITE_BASE_PATH: "/" })).toBe("/welcome/");
    expect(welcomeBase({ VITE_BASE_PATH: "/taska-ui" })).toBe("/taska-ui/welcome/");
  });

  it("takes VITE_WELCOME_BASE_PATH over the derivation when it is set", () => {
    expect(welcomeBase({ VITE_BASE_PATH: "/taska-ui/", VITE_WELCOME_BASE_PATH: "/about" })).toBe("/about/");
    expect(welcomeBase({ VITE_WELCOME_BASE_PATH: "/" })).toBe("/");
    expect(welcomeBase({ VITE_WELCOME_BASE_PATH: "" })).toBe("/welcome/");
  });

  it("names its own public address on the product's site", () => {
    expect(welcomePublicUrl("https://taska.ozero.dev/", {})).toBe("https://taska.ozero.dev/welcome/");
    expect(welcomePublicUrl("https://taska.ozero.dev", { VITE_BASE_PATH: "/" })).toBe("https://taska.ozero.dev/welcome/");
    // Pages' own address already ends in the repository's name, whatever the base is.
    expect(welcomePublicUrl("https://owner.github.io/taska-ui/", { VITE_BASE_PATH: "/taska-ui/" })).toBe(
      "https://owner.github.io/taska-ui/welcome/",
    );
    expect(welcomePublicUrl("https://owner.github.io/taska-ui/", { VITE_BASE_PATH: "/" })).toBe(
      "https://owner.github.io/taska-ui/welcome/",
    );
    expect(welcomePublicUrl("https://taska.ozero.dev/", { VITE_WELCOME_BASE_PATH: "/about/" })).toBe("https://taska.ozero.dev/about/");
    // No site address, as in a local build: the path alone.
    expect(welcomePublicUrl("/", {})).toBe("/welcome/");
  });

  it("links the product's routes as the build routes them", () => {
    expect(productRouteUrl("/login", { VITE_ROUTER_MODE: "hash" })).toBe("/#/login");
    expect(productRouteUrl("/login", { VITE_ROUTER_MODE: "hash", VITE_BASE_PATH: "/taska-ui/" })).toBe("/taska-ui/#/login");
    expect(productRouteUrl("/login", {})).toBe("/login");
    expect(productRouteUrl("login", { VITE_ROUTER_MODE: "browser", VITE_BASE_PATH: "/taska-ui" })).toBe("/taska-ui/login");
  });
});
