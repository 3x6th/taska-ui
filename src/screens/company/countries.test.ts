import { describe, expect, it } from "vitest";
import { COUNTRY_CODES, COUNTRY_OPTIONS } from "./countries";

describe("the Country list", () => {
  it("is the 249 assigned ISO 3166-1 codes, each once, with no alias or reserved code", () => {
    expect(COUNTRY_CODES).toHaveLength(249);
    expect(new Set(COUNTRY_CODES).size).toBe(249);
    expect(COUNTRY_CODES.every((code) => /^[A-Z]{2}$/.test(code))).toBe(true);
    for (const code of ["UK", "SP", "EU", "XK", "ZZ"]) expect(COUNTRY_CODES).not.toContain(code);
  });
  it("names every code and sorts by name", () => {
    expect(COUNTRY_OPTIONS.filter(({ code, name }) => code === name)).toEqual([]);
    expect(COUNTRY_OPTIONS.find(({ code }) => code === "GB")?.name).toBe("United Kingdom");
    const names = COUNTRY_OPTIONS.map(({ name }) => name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
  });
});
