import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { TRAVEL_QUERY, crossed, eased } from "./travel";

describe("the crossing of a strip", () => {
  const strip = { height: 488, stage: 232 };

  it("has not begun while the strip is below the card's place, and is over once its run has gone by", () => {
    expect(crossed({ ...strip, top: 400 }, 101)).toBe(0);
    expect(crossed({ ...strip, top: 101 }, 101)).toBe(0);
    expect(crossed({ ...strip, top: 101 - 128 }, 101)).toBe(0.5);
    expect(crossed({ ...strip, top: 101 - 256 }, 101)).toBe(1);
    expect(crossed({ ...strip, top: -2000 }, 101)).toBe(1);
  });

  it("is one step where a strip has no run — one column, or a card taller than the strip", () => {
    expect(crossed({ top: 300, height: 0, stage: 176 }, 101)).toBe(0);
    expect(crossed({ top: 90, height: 0, stage: 176 }, 101)).toBe(1);
  });

  it("keeps its ends and its middle when it is eased", () => {
    expect([0, 0.5, 1].map(eased)).toEqual([0, 0.5, 1]);
    expect(eased(0.1)).toBeLessThan(0.1);
  });

  // The strips are as tall as a crossing exactly when a crossing is drawn;
  // otherwise the page jumps as the script starts.
  it("is asked for in the stylesheet in the same words", () => {
    const css = readFileSync(resolve(process.cwd(), "src/welcome/welcome.css"), "utf8");
    expect(css).toContain(`@media ${TRAVEL_QUERY} {`);
  });
});
