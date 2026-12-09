import { describe, expect, it } from "vitest";
import { adminBase, productBase } from "./basePaths";

describe("Taska Admin's base and the product's", () => {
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
});
