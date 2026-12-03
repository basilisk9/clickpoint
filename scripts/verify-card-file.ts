/**
 * Local-only helper: run the app's real verifyCard() against a saved card
 * HTML fragment.
 *
 *   npx vite-node scripts/verify-card-file.ts "$env:TEMP/card-100m.html"
 */

import fs from "node:fs";
import { verifyCard } from "../src/lib/verifyCard";
import type { HtmlCard } from "../src/lib/types";

const path = process.argv[2];
if (!path) {
  console.error("usage: npx vite-node scripts/verify-card-file.ts <html-file>");
  process.exit(1);
}

const html = fs.readFileSync(path, "utf8");
console.log(`card: ${path} (${html.length} chars)`);

const started = Date.now();
const verdict = await verifyCard({ html } as HtmlCard);
console.log(`verdict: ${JSON.stringify(verdict)}`);
console.log(`elapsed: ${((Date.now() - started) / 1000).toFixed(1)}s`);
process.exit(verdict.ok ? 0 : 1);
