/**
 * Local-only probe: send the real Clickpoint card prompt to the
 * opencode2api proxy and report whether the response is usable JSON.
 *
 *   $env:PROXY_KEY = "local_..."
 *   $env:MODEL = "big-pickle"
 *   npx vite-node scripts/test-opencode-card.ts
 *
 * This is a test helper, not part of the app. It reads DATABASE_URL from
 * .env.local (or the process environment) and uses the newest pathway.
 */

import fs from "node:fs";
import pg from "pg";
import { CARD_SYSTEM, cardUser } from "../src/lib/prompts";

function readEnvLocal(): Record<string, string> {
  try {
    const text = fs.readFileSync(".env.local", "utf8");
    const out: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
      if (!line || line.trimStart().startsWith("#")) continue;
      const at = line.indexOf("=");
      if (at === -1) continue;
      out[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
    return out;
  } catch {
    return {};
  }
}

const env = readEnvLocal();
const databaseUrl = process.env.DATABASE_URL || env.DATABASE_URL;
const proxyKey = process.env.PROXY_KEY;
const model = process.env.MODEL || "big-pickle";

if (!databaseUrl) {
  console.error("DATABASE_URL is missing.");
  process.exit(1);
}
if (!proxyKey) {
  console.error("PROXY_KEY is missing.");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: databaseUrl,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
const { rows } = await client.query(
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
  { role: "system", content: CARD_SYSTEM },
  { role: "user", content: cardUser(pathway.rawNotes, lesson.topic, lesson.title) },
];

console.log(`pathway: ${rows[0].id}`);
console.log(`lesson:  ${lesson.title}`);
console.log(`model:   ${model}`);
console.log(`prompt:  ${messages.reduce((n, m) => n + m.content.length, 0)} chars`);

const started = Date.now();
const response = await fetch("http://127.0.0.1:8080/v1/chat/completions", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${proxyKey}`,
  },
  body: JSON.stringify({
    model,
    messages,
    max_tokens: 40000,
    temperature: 0.45,
    stream: false,
  }),
});

const elapsed = ((Date.now() - started) / 1000).toFixed(1);
const text = await response.text();
console.log(`HTTP ${response.status} in ${elapsed}s`);

if (!response.ok) {
  console.log(text.slice(0, 3000));
  process.exit(1);
}

const body = JSON.parse(text) as {
  model?: string;
  usage?: unknown;
  choices?: Array<{
    finish_reason?: string;
    message?: { content?: string };
  }>;
};
const content = body.choices?.[0]?.message?.content ?? "";
console.log(`served:  ${body.model}`);
console.log(`finish:  ${body.choices?.[0]?.finish_reason}`);
console.log(`usage:   ${JSON.stringify(body.usage)}`);
console.log(`content: ${content.length} chars`);
console.log(`head:    ${JSON.stringify(content.slice(0, 200))}`);
console.log(`tail:    ${JSON.stringify(content.slice(-200))}`);

// Try the same extraction the app uses: fenced block or first JSON object.
const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
const raw = (fenced?.[1] ?? content).trim();
const start = raw.search(/[{[]/);
if (start === -1) {
  console.log("parse:   no JSON found");
  process.exit(2);
}
const open = raw[start];
const close = open === "{" ? "}" : "]";
let depth = 0;
let inString = false;
let escape = false;
let end = -1;
for (let i = start; i < raw.length; i += 1) {
  const ch = raw[i];
  if (inString) {
    if (escape) escape = false;
    else if (ch === "\\") escape = true;
    else if (ch === '"') inString = false;
    continue;
  }
  if (ch === '"') {
    inString = true;
    continue;
  }
  if (ch === open) depth += 1;
  if (ch === close) depth -= 1;
  if (depth === 0) {
    end = i;
    break;
  }
}
if (end === -1) {
  console.log("parse:   incomplete JSON");
  process.exit(2);
}

try {
  const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  const html = typeof parsed.html === "string" ? parsed.html : "";
  console.log("parse:   OK");
  console.log(`title:   ${JSON.stringify(parsed.title)}`);
  console.log(`accent:  ${JSON.stringify(parsed.accent)}`);
  console.log(`html:    ${html.length} chars`);
  console.log(`reveal:  ${JSON.stringify(parsed.reveal).slice(0, 300)}`);
} catch (error) {
  console.log(`parse:   FAILED — ${(error as Error).message}`);
  process.exit(2);
}
