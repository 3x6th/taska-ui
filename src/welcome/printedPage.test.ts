import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The landing as its own build prints it — the head filled by
 * vite.welcome.config.ts, the page rendered by prerender.tsx — under the
 * environment a test sets, which is read by the config and by the page each in
 * its own way.
 */
async function printed(env: Record<string, string>): Promise<Document> {
  const pinned = { VITE_PRODUCT_NAME: "", VITE_PRODUCT_HOST: "", VITE_SITE_URL: "https://site.example/", VITE_BASE_PATH: "/" };
  for (const [name, value] of Object.entries({ ...pinned, ...env })) vi.stubEnv(name, value);
  const server = await createServer({
    configFile: resolve(process.cwd(), "vite.welcome.config.ts"),
    logLevel: "warn",
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  try {
    const source = readFileSync(resolve(process.cwd(), "welcome/index.html"), "utf8");
    const html = await server.transformIndexHtml("/index.html", source);
    const { render } = (await server.ssrLoadModule("/src/welcome/prerender.tsx")) as { render: () => string };
    return new DOMParser().parseFromString(html.replace('<div id="root"></div>', () => `<div id="root">${render()}</div>`), "text/html");
  } finally {
    await server.close();
  }
}

const meta = (html: Document, name: string) =>
  html.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute("content");

/**
 * Everything the page says to somebody: its title, its meta, its text and the
 * attributes read aloud or shown. What it is made of — the scripts with the
 * theme's storage key in them, class names, comments — is not looked at.
 */
function said(html: Document): string {
  const spoken = ["alt", "aria-label", "aria-description", "aria-roledescription", "aria-valuetext", "placeholder", "title"];
  const body = html.body.cloneNode(true) as HTMLElement;
  for (const code of body.querySelectorAll("script, style")) code.remove();
  return [
    html.title,
    ...[...html.querySelectorAll("meta[content]")].map((tag) => tag.getAttribute("content")),
    body.textContent,
    ...[...body.querySelectorAll("*")].flatMap((element) => spoken.map((name) => element.getAttribute(name))),
  ]
    .filter(Boolean)
    .join("\n");
}

afterEach(() => vi.unstubAllEnvs());

describe("the name on the printed page", () => {
  it("is Ladzu everywhere, and nowhere the one the product's code has", async () => {
    const html = await printed({});
    expect(html.title).toBe("Ladzu: track work with less noise");
    expect(meta(html, "description")).toMatch(/^Ladzu is an issue tracker for software teams/);
    expect(meta(html, "og:image:alt")).toBe("Ladzu: the headline “Track work with less noise” over a board of issues");
    expect(html.querySelector(".wl-address")!.textContent).toBe("ladzu.app/#/c/…/browse/HRB-42");
    expect(said(html)).not.toMatch(/taska/i);
    expect(said(html)).not.toContain("%");
  });

  it("is the environment's in the page, its labels, the title and the meta, escaped", async () => {
    const name = `Quill & "Co" <b>$&`;
    const html = await printed({ VITE_PRODUCT_NAME: name, VITE_PRODUCT_HOST: "quill.example" });
    expect(html.title).toBe(`${name}: track work with less noise`);
    expect(meta(html, "description")!.startsWith(`${name} is an issue tracker`)).toBe(true);
    expect(meta(html, "og:site_name")).toBe(name);
    for (const title of ["og:title", "twitter:title"]) expect(meta(html, title)).toBe(html.title);
    expect(meta(html, "og:image:alt")).toBe(`${name}: issue tracker preview`);

    expect([...html.querySelectorAll(".logo-text")].map((logo) => logo.textContent)).toEqual([name, name]);
    expect(html.querySelector('a[href="#top"]')!.getAttribute("aria-label")).toBe(`${name}, top of the page`);
    expect(html.querySelector(".is-channels figcaption")!.textContent).toBe(`Mark’s settings. He hears in ${name} and by email.`);
    expect(html.querySelector(".wl-address")!.textContent).toBe("quill.example/#/c/…/browse/HRB-42");
    expect(said(html)).not.toMatch(/taska|ladzu/i);
  });

  it("does not move the page: its address and its share image stay on the site's", async () => {
    const html = await printed({ VITE_PRODUCT_HOST: "quill.example" });
    expect(html.querySelector('link[rel="canonical"]')!.getAttribute("href")).toBe("https://site.example/welcome/");
    expect(meta(html, "og:url")).toBe("https://site.example/welcome/");
    for (const image of ["og:image", "twitter:image"]) {
      expect(meta(html, image)).toBe("https://site.example/welcome/og-image.png");
    }
    // Another host alone already ships the generated card instead of the screenshot (sharePreview.test.ts).
    expect(meta(html, "og:image:alt")).toBe("Ladzu: issue tracker preview");
  });
});
