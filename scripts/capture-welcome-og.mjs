// `npm run og:welcome`: the landing's share image (TAS-611), welcome/og-image.png —
// its own first screen at 1200×630, always under the default name and host: no
// other build ships this file (scripts/publicFiles.ts).
// `npm run og:welcome -- 5670` serves the page on that port instead of the config's.
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const file = `${root}welcome/og-image.png`;
const port = Number(process.argv[2]);

// Vite lets the process's variables win over the .env files, empty ones too,
// and src/lib/brand.ts reads an empty one as the default.
process.env.VITE_PRODUCT_NAME = "";
process.env.VITE_PRODUCT_HOST = "";

const server = await createServer({
  configFile: `${root}vite.welcome.config.ts`,
  logLevel: "warn",
  server: { hmr: false, ...(port ? { port, strictPort: true } : {}) },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({
    colorScheme: "light",
    reducedMotion: "reduce",
    viewport: { width: 1200, height: 630 },
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole("heading", { level: 1 }).waitFor();
  const faces = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family.replace(/"/g, ""));
  });
  // A capture in the fallback face would look right to this script and wrong to everybody else.
  if (!faces.includes("Hanken Grotesk")) throw new Error("Hanken Grotesk did not load; the capture needs the network.");
  // The last move is pinned to the bottom of a window; in a picture it would slice the cards there.
  await page.addStyleTag({ content: ".wl-board-answer { position: static !important }" });
  await page.screenshot({ path: file });
  console.log(`${file}: ${await page.title()}`);
} finally {
  await browser?.close();
  await server.close();
}
