import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import type { Brand } from "../src/lib/brand";

/**
 * An offline build asset, not a browser screenshot. The bundled OFL fonts
 * come from google/fonts/ofl/{hankengrotesk,notosans,ibmplexmono}; their licenses
 * live beside them. Noto Sans covers the UI font's Cyrillic fallback without
 * depending on fonts installed on a developer's Mac or a Linux CI runner.
 */
const font = {
  loadSystemFonts: false,
  fontFiles: ["HankenGrotesk.ttf", "NotoSans.ttf", "IBMPlexMono-Regular.ttf"].map((file) =>
    fileURLToPath(new URL(`./assets/${file}`, import.meta.url)),
  ),
  defaultFontFamily: "Hanken Grotesk",
};
const UI_FONT = "Hanken Grotesk, Noto Sans";
const MONO_FONT = "IBM Plex Mono, Noto Sans";

const XML: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
export const escapeSvg = (value: string): string => value.replace(/[&<>"']/g, (character) => XML[character]);
const measuredWidths = new Map<string, number>();

/** Measure the same glyphs/font files that will be rendered, with no system fallback. */
function width(text: string, size: number, family = UI_FONT): number {
  const key = `${family}\n${size}\n${text}`;
  const cached = measuredWidths.get(key);
  if (cached !== undefined) return cached;
  const renderer = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="20000" height="200"><text x="0" y="150" font-family="${family}" font-size="${size}" font-weight="700">${escapeSvg(text)}</text></svg>`,
    { font },
  );
  const result = renderer.getBBox()?.width ?? 0;
  if (measuredWidths.size > 1000) measuredWidths.clear();
  measuredWidths.set(key, result);
  return result;
}

function fittingPrefix(characters: string[], size: number, maxWidth: number, family = UI_FONT, suffix = ""): number {
  let low = 0;
  let high = characters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (width(characters.slice(0, middle).join("") + suffix, size, family) <= maxWidth) low = middle;
    else high = middle - 1;
  }
  return low;
}

function wrap(text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  // Long unbroken names wrap too; Intl.Segmenter keeps combining marks together.
  let remaining = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map((part) => part.segment);
  while (remaining.length) {
    let length = Math.max(1, fittingPrefix(remaining, size, maxWidth));
    if (length < remaining.length) {
      const gap = remaining.slice(0, length).lastIndexOf(" ");
      if (gap > 0) length = gap;
    }
    lines.push(remaining.slice(0, length).join(""));
    remaining = remaining.slice(length);
    while (remaining[0] === " ") remaining = remaining.slice(1);
  }
  return lines;
}

function fitLine(text: string, size: number, maxWidth: number, family = UI_FONT): string {
  const characters = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map((part) => part.segment);
  if (width(text, size, family) <= maxWidth) return text;
  return characters.slice(0, fittingPrefix(characters, size, maxWidth, family, "…")).join("") + "…";
}

/** DESIGN §2's light surfaces, mark, UI/mono fonts; a name gets up to three lines. */
export function sharePreviewSvg({ name, host }: Brand): string {
  const maxWidth = 1000;
  const displayName = name.replace(/\s+/gu, " ").trim();
  let size = 80;
  let lines = wrap(displayName, size, maxWidth);
  while (lines.length > 3 && size > 36) {
    size -= 4;
    lines = wrap(displayName, size, maxWidth);
  }
  if (lines.length > 3) lines = [lines[0], lines[1], fitLine(lines.slice(2).join(" "), size, maxWidth)];
  const lineHeight = size * 1.12;
  const blockHeight = size + Math.max(0, lines.length - 1) * lineHeight;
  const firstBaseline = 176 + (244 - blockHeight) / 2 + size * 0.8;
  const title = lines.map((line, index) =>
    `<text x="100" y="${firstBaseline + index * lineHeight}" font-size="${size}">${escapeSvg(line)}</text>`,
  ).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img">
  <title>${escapeSvg(name)} — issue tracker</title>
  <rect width="1200" height="630" fill="#f6f6f8"/>
  <rect x="40" y="40" width="1120" height="550" rx="24" fill="#ffffff" stroke="#e9e9ee"/>
  <rect x="100" y="90" width="56" height="56" rx="14" fill="#4f46e5"/>
  <rect x="118" y="108" width="20" height="20" rx="5" fill="#ffffff"/>
  <text x="178" y="126" font-family="${UI_FONT}" font-size="23" fill="#56565f">Issue tracker</text>
  <g font-family="${UI_FONT}" font-weight="700" fill="#17171b">${title}</g>
  <text x="100" y="480" font-family="${UI_FONT}" font-size="27" fill="#56565f">Issues, boards, workflows.</text>
  <text x="100" y="541" font-family="${MONO_FONT}" font-size="23" fill="#56565f">${escapeSvg(fitLine(host, 23, maxWidth, MONO_FONT))}</text>
</svg>`;
}

export function sharePreviewPng(product: Brand): Buffer {
  return new Resvg(sharePreviewSvg(product), { font }).render().asPng();
}
