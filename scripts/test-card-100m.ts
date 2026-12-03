/**
 * Local-only probe: generate ONE real Clickpoint card through the app's own
 * ai.ts client (chatJson + CARD_SYSTEM/cardUser) against the provider
 * currently configured in .env.local.
 *
 *   npx vite-node scripts/test-card-100m.ts
 *
 * Reads the newest ready pathway's notes + first lesson from the database,
 * so the prompt is the same shape the pipeline sends. Writes the generated
 * HTML to $TEMP/card-100m.html for inspection.
 */

import fs from "node:fs";
import pg from "pg";

function loadEnvLocal() {
  const text = fs.readFileSync(".env.local", "utf8");
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith("#")) continue;
    const at = line.indexOf("=");
    if (at === -1) continue;
    process.env[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
}

loadEnvLocal();

// Optional overrides for one-off comparisons:
//   npx vite-node scripts/test-card-100m.ts gpt-6-1-terra none
const modelArg = process.argv[2]?.trim();
if (modelArg) process.env.LOGFARE_MODEL = modelArg;
const effortArg = process.argv[3]?.trim();
if (effortArg) process.env.LOGFARE_REASONING_EFFORT = effortArg;
const pathwayArg = process.argv[4]?.trim();

const { chatJson } = await import("../src/lib/ai");
const { CARD_SYSTEM, cardUser } = await import("../src/lib/prompts");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is missing.");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
const { rows } = pathwayArg
  ? await client.query("select id, data from pathways where id = $1", [pathwayArg])
  : await client.query(
      "select id, data from pathways where status = 'ready' order by created_at desc limit 1",
    );
await client.end();

if (!rows.length) {
  console.error("No ready pathway found to use as a prompt source.");
  process.exit(1);
}

const pathway = rows[0].data;
const lesson = pathway.outline.lessons[0];
const messages = [
  { role: "system" as const, content: CARD_SYSTEM },
  { role: "user" as const, content: cardUser(pathway.rawNotes, lesson.topic, lesson.title) },
];

const logs: string[] = [];
const originalWarn = console.warn;
console.warn = (...args: unknown[]) => {
  logs.push(args.map(String).join(" "));
  originalWarn(...args);
};

console.log(`pathway: ${rows[0].id}`);
console.log(`lesson:  ${lesson.title}`);
console.log(`base:    ${process.env.LOGFARE_BASE_URL}`);
console.log(`model:   ${process.env.LOGFARE_MODEL}`);
console.log(`prompt:  ${messages.reduce((n, m) => n + m.content.length, 0)} chars`);

const started = Date.now();
try {
  const raw = await chatJson<Record<string, unknown>>(messages, {
    maxTokens: 40000,
    temperature: 0.45,
    maxAttempts: 1,
  });
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  const html = typeof raw.html === "string" ? raw.html : "";

  console.log(`elapsed: ${elapsed}s`);
  console.log(`title:   ${JSON.stringify(raw.title)}`);
  console.log(`accent:  ${JSON.stringify(raw.accent)}`);
  console.log(`html:    ${html.length} chars`);
  console.log(`reveal:  ${JSON.stringify(raw.reveal).slice(0, 400)}`);

  const tokenLines = logs.filter((line) => line.includes("tokens:"));
  let input = 0;
  let output = 0;
  for (const line of tokenLines) {
    const match = line.match(/tokens:\s*(\d+|\?) in \/ (\d+|\?) out/);
    if (match) {
      input += Number(match[1]) || 0;
      output += Number(match[2]) || 0;
    }
  }
  console.log(`tokens:  ${input} in / ${output} out (${tokenLines.length} call${tokenLines.length === 1 ? "" : "s"})`);
  const served = logs
    .map((line) => line.match(/\[clickpoint\] (\S+) first visible content/))
    .find(Boolean)?.[1];
  if (served) console.log(`served:  ${served}`);

  if (html) {
    const stem = (process.env.LOGFARE_MODEL ?? "model").replace(/[^\w.-]+/g, "_");
    const out = `${process.env.TEMP ?? "."}/card-${stem}.html`;
    fs.writeFileSync(out, html, "utf8");
    fs.writeFileSync(out.replace(/\.html$/, ".json"), JSON.stringify(raw, null, 2), "utf8");
    console.log(`saved:   ${out}`);
  }
} catch (error) {
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.error(`FAILED after ${elapsed}s: ${error instanceof Error ? error.message : String(error)}`);
  const tokenLines = logs.filter((line) => line.includes("tokens:"));
  for (const line of tokenLines) console.error(line);
  process.exit(1);
}
