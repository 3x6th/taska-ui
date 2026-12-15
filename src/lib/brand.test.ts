import { afterEach, describe, expect, it, vi } from "vitest";
import { brand } from "./brand";

describe("what the product is called", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is Ladzu at ladzu.app, unset or empty", () => {
    expect(brand({})).toEqual({ name: "Ladzu", host: "ladzu.app" });
    expect(brand({ VITE_PRODUCT_NAME: "", VITE_PRODUCT_HOST: "" })).toEqual({ name: "Ladzu", host: "ladzu.app" });
  });

  it("is what the environment says, each on its own, handed over or read", () => {
    expect(brand({ VITE_PRODUCT_NAME: "Quill" })).toEqual({ name: "Quill", host: "ladzu.app" });
    vi.stubEnv("VITE_PRODUCT_NAME", "");
    vi.stubEnv("VITE_PRODUCT_HOST", "quill.example");
    expect(brand()).toEqual({ name: "Ladzu", host: "quill.example" });
  });
});
