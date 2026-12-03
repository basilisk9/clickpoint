/**
 * Local-only helper: render a saved card fragment with the app's real
 * document assembly and take a full-page screenshot from the app origin,
 * so self-hosted fonts and KaTeX load exactly as they do in the iframe.
 *
 *   npx vite-node scripts/screenshot-card.ts "$env:TEMP/card-100m.html" "$env:TEMP/card-100m.png"
 */

import fs from "node:fs";
import puppeteer from "puppeteer-core";
import { buildCardDocument } from "../src/lib/cardDocument";

const input = process.argv[2];
const output = process.argv[3] ?? `${process.env.TEMP ?? "."}/card.png`;
if (!input) {
  console.error("usage: npx vite-node scripts/screenshot-card.ts <html-file> [png-file]");
  process.exit(1);
}

const html = fs.readFileSync(input, "utf8");
const doc = buildCardDocument(html, { assets: true, heightReporter: false }).replace(
  "</head>",
  `<style>
html, body {
  background:
    linear-gradient(rgba(16,35,31,0.06) 1px, transparent 1px),
    linear-gradient(90deg, rgba(16,35,31,0.06) 1px, transparent 1px),
    #eef3f1;
  background-size: 28px 28px, 28px 28px, auto;
}
</style></head>`,
);

const previewPath = "public/__card-preview.html";
fs.writeFileSync(previewPath, doc, "utf8");

const executablePath =
  process.env.CHROMIUM_PATH ||
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu"],
});

try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(String(error)));

  await page.setViewport({ width: 1100, height: 1600, deviceScaleFactor: 1 });
  await page.goto(`http://localhost:3000/${previewPath.replace(/^public\//, "")}`, {
    waitUntil: "networkidle0",
  });
  await page.evaluate(() => document.fonts?.ready);
  await new Promise<void>((resolve) => setTimeout(resolve, 800));

  const height = await page.evaluate(() =>
    Math.max(
      document.documentElement.scrollHeight,
      document.body.scrollHeight,
    ),
  );
  await page.screenshot({ path: output, fullPage: true });

  console.log(`saved:  ${output}`);
  console.log(`height: ${height}px`);
  console.log(`errors: ${errors.length ? errors.join(" | ") : "none"}`);
} finally {
  await browser.close();
  fs.rmSync(previewPath, { force: true });
}
