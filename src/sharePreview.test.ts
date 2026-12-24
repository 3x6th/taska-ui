// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { describe, expect, it, vi } from "vitest";
import { shareImage } from "../scripts/publicFiles";
import { escapeSvg, font, sharePreviewPng, sharePreviewSvg } from "../scripts/sharePreview";
import { brand } from "./lib/brand";

/** The name alone, as the card draws it. */
function titleOf(svg: string, fontFiles = font.fontFiles): Resvg {
  const group = svg.match(/<g\s[^>]*>[\s\S]*?<\/g>/)![0];
  return new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">${group}</svg>`, {
    font: { ...font, fontFiles },
  });
}

const screenshot = resolve("welcome/og-image.png");

function emitted(product: ReturnType<typeof brand>, defaultImage?: string): Buffer {
  const emitFile = vi.fn();
  const plugin = shareImage(product, { defaultImage });
  // Only emitFile is used by this hook; the rest of Rollup's context is outside this unit boundary.
  (plugin.generateBundle as unknown as (this: { emitFile: typeof emitFile }) => void).call({ emitFile });
  expect(emitFile).toHaveBeenCalledOnce();
  const file = emitFile.mock.calls[0][0];
  expect(file.fileName).toBe("og-image.png");
  return file.source as Buffer;
}

describe("the build's branded share preview", () => {
  it.each([
    brand({}),
    { name: `Quill & "Co" <b>$&`, host: `quill.example/<>&"` },
    { name: "Ладзу", host: "пример.рф" },
    { name: "An exceptionally long company and product name with " + "W".repeat(60), host: "long.example" },
  ])("renders $name to a 1200×630 PNG offline", (product) => {
    const svg = sharePreviewSvg(product);
    expect(svg).toContain(`<title>${escapeSvg(product.name)} — issue tracker</title>`);
    expect(svg).not.toContain("Taska");
    expect(svg).not.toContain("<b>");
    const png = sharePreviewPng(product);
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
    expect(png.length).toBeGreaterThan(5000);
  });

  it("keeps the landing's authored image only for the exact default name AND host", () => {
    const original = readFileSync(screenshot);
    expect(emitted(brand({}), screenshot).equals(original)).toBe(true);
    expect(emitted({ name: "Quill", host: "ladzu.app" }, screenshot).equals(original)).toBe(false);
    expect(emitted({ name: "Ladzu", host: "quill.example" }, screenshot).equals(original)).toBe(false);
    expect(emitted(brand({})).equals(original)).toBe(false);
  });

  it("draws Cyrillic glyphs as well as Latin, without installed fonts", () => {
    const empty = sharePreviewPng({ name: "", host: "example.test" });
    for (const name of ["Ladzu", "Ладзу"]) {
      expect(sharePreviewPng({ name, host: "example.test" }).equals(empty)).toBe(false);
    }
  });

  it.each([brand({}), { name: "Quill", host: "quill.example" }])(
    "serves the matching /welcome/ preview from the general dev server: $name", (product) => {
      const use = vi.fn();
      const plugin = shareImage(product, { devWelcome: { path: "/welcome/og-image.png", defaultImage: screenshot } });
      (plugin.configureServer as unknown as (server: { middlewares: { use: typeof use } }) => void)({ middlewares: { use } });
      const [middleware] = use.mock.calls[0];
      const response = { setHeader: vi.fn(), end: vi.fn() };
      const next = vi.fn();
      middleware({ url: "/welcome/og-image.png?preview=1" }, response, next);
      expect(next).not.toHaveBeenCalled();
      expect(response.setHeader).toHaveBeenCalledWith("Content-Type", "image/png");
      const expected = product.name === "Ladzu" ? readFileSync(screenshot) : sharePreviewPng(product);
      expect((response.end.mock.calls[0][0] as Buffer).equals(expected)).toBe(true);
      middleware({ url: "/another-file.png" }, response, next);
      expect(next).toHaveBeenCalledOnce();
    },
  );

  it.each(["Ladzu", "Ладзу", "Ladzu Ладзу Λάδζου"])("draws the name in the bold faces, whatever the script: %s", (name) => {
    const svg = sharePreviewSvg({ name, host: "example.test" });
    const drawn = titleOf(svg).render().asPng();
    const boldOnly = font.fontFiles.filter((file) => file.endsWith("-Bold.ttf"));
    expect(boldOnly).toHaveLength(2);
    expect(drawn.equals(titleOf(svg, boldOnly).render().asPng())).toBe(true);
  });

  it("has a bold that differs from the regular", () => {
    const svg = sharePreviewSvg({ name: "Ladzu", host: "example.test" });
    const regular = svg.replaceAll('font-weight="700"', 'font-weight="400"');
    expect(regular).not.toBe(svg);
    expect(titleOf(svg).render().asPng().equals(titleOf(regular).render().asPng())).toBe(false);
  });

  it("sets a name of three lines at 64px at most", () => {
    const sizes = (name: string) =>
      [...sharePreviewSvg({ name, host: "example.test" }).match(/<g\s[\s\S]*?<\/g>/)![0].matchAll(/font-size="(\d+)"/g)].map((match) => Number(match[1]));
    expect(sizes("Ladzu")).toEqual([80]);
    const three = sizes("Northern Harbour Ferries and Island Freight Operations Company Tracker");
    expect(three).toHaveLength(3);
    expect(Math.max(...three)).toBeLessThanOrEqual(64);
  });

  it.each(["Ladzu", "A longer product name that uses several lines", "W".repeat(90)])(
    "fits and vertically centres the rendered name: %s", (name) => {
      const svg = sharePreviewSvg({ name, host: "example.test" });
      const box = titleOf(svg).getBBox()!;
      expect(box.width).toBeGreaterThan(0);
      expect(box.x).toBeGreaterThanOrEqual(99);
      expect(box.x + box.width).toBeLessThanOrEqual(1101);
      expect(box.y).toBeGreaterThanOrEqual(170);
      expect(box.y + box.height).toBeLessThanOrEqual(425);
      expect(Math.abs(box.y + box.height / 2 - 298)).toBeLessThan(18);
    },
  );
});
