import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pageBrand } from "../scripts/pageBrand";
import { TaskaLogo } from "./components/TaskaLogo";
import { brand } from "./lib/brand";
import { exportFileName } from "./screens/company/companyExportText";
import { cursorOAuthSnippet } from "./lib/mcpConnect";

function head(file: string, product: ReturnType<typeof brand>): Document {
  const plugin = pageBrand(product);
  const transform = plugin.transformIndexHtml as (html: string) => string;
  return new DOMParser().parseFromString(transform(readFileSync(resolve(file), "utf8")), "text/html");
}
const meta = (html: Document, field: string) => html.querySelector(`meta[property="${field}"],meta[name="${field}"]`)?.getAttribute("content");

afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

describe("the product and console say the configured name", () => {
  it.each([undefined, "", "Quill", `Quill & "Co" <b>$&`])("uses %s as text, never markup", (name) => {
    vi.stubEnv("VITE_PRODUCT_NAME", name ?? "");
    const product = brand();
    render(<TaskaLogo />);
    expect(screen.getByText(product.name)).toBeInTheDocument();
    expect(document.querySelector(".logo-text b")).toBeNull();
    const html = head("index.html", product);
    expect(html.title).toBe(product.name);
    expect(meta(html, "description")).toBe(`${product.name} is a lightweight issue tracker for focused project boards, issue workflows, and fast team updates.`);
    for (const field of ["og:site_name", "og:title", "twitter:title"]) expect(meta(html, field)).toBe(product.name);
    expect(meta(html, "og:image:alt")).toBe(`${product.name} issue tracker preview`);
    expect(html.querySelector("head b")).toBeNull();
    const admin = head("admin/index.html", product);
    expect(admin.title).toBe(`${product.name} Admin`);
    expect(meta(admin, "robots")).toBe("noindex");
    expect(admin.querySelector('meta[property^="og:"],meta[name^="twitter:"]')).toBeNull();
    expect(admin.querySelector("head b")).toBeNull();
  });

  it("keeps a custom brand inside a safe, bounded filename", () => {
    vi.stubEnv("VITE_PRODUCT_NAME", "../../Quill: <unsafe>\\\n" + "Q".repeat(100));
    const name = exportFileName(null, "2026-12-21T00:00:00Z");
    expect(name).not.toMatch(/[\\/:<>\n]/);
    expect([...name].length).toBeLessThanOrEqual(80);
    expect(name).toMatch(/ export 2026-12-21\.zip$/);
    expect(name).not.toContain("Ladzu");
  });

  it("preserves technical identifiers even when the displayed name is different", () => {
    vi.stubEnv("VITE_PRODUCT_NAME", "Quill");
    expect(cursorOAuthSnippet("https://mcp.example.test/mcp")).toContain('"taska"');
    const html = head("index.html", brand());
    expect(html.querySelector("script")?.textContent).toContain('read("taska.theme")');
    expect(meta(html, "og:url")).toBe("%TASKA_PUBLIC_URL%");
    expect(readFileSync(resolve("public/favicon.svg"), "utf8")).not.toMatch(/taska|ladzu/i);
  });
});
