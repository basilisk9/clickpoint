/**
 * Local-only probe: stream the real card request for up to 10 minutes and
 * report when visible content starts, how long the model reasons, and whether
 * it ever finishes. Usage:
 *
 *   npx vite-node scripts/probe-card-stream.ts <env-file>
 *
 * The env file supplies DATABASE_URL + LOGFARE_*; pass the saved
 * 100milionseek env backup to test that provider.
 */

import fs from "node:fs";
import pg from "pg";

function loadEnv(path: string) {
  const text = fs.readFileSync(path, "utf8");
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith("#")) continue;
    const at = line.indexOf("=");
    if (at === -1) continue;
    process.env[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
}

const envPath = process.argv[2] ?? ".env.local";
loadEnv(envPath);

const { CARD_SYSTEM, cardUser } = await import("../src/lib/prompts");

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
const { rows } = await client.query(
  "select id, data from pathways where status = 'ready' order by created_at desc limit 1",
);
await client.end();

if (!rows.length) {
  console.error("No ready pathway found.");
  process.exit(1);
}

const pathway = rows[0].data;
const lesson = pathway.outline.lessons[0];
const body = {
  model: process.env.LOGFARE_MODEL,
  messages: [
    { role: "system", content: CARD_SYSTEM },
    { role: "user", content: cardUser(pathway.rawNotes, lesson.topic, lesson.title) },
  ],
  max_tokens: 40000,
  temperature: 0.45,
  stream: true,
};

console.log(`env:     ${envPath}`);
console.log(`pathway: ${rows[0].id}`);
console.log(`lesson:  ${lesson.title}`);
console.log(`base:    ${process.env.LOGFARE_BASE_URL}`);
console.log(`model:   ${process.env.LOGFARE_MODEL}`);

const started = Date.now();
const elapsed = () => ((Date.now() - started) / 1000).toFixed(1);

const response = await fetch(`${process.env.LOGFARE_BASE_URL}/chat/completions`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${process.env.LOGFARE_API_KEY}`,
  },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(600_000),
});

console.log(`HTTP:    ${response.status} at ${elapsed()}s`);
if (!response.ok) {
  console.log((await response.text()).slice(0, 1500));
  process.exit(1);
}

const reader = response.body?.getReader();
if (!reader) {
  console.error("No response body.");
  process.exit(1);
}

const decoder = new TextDecoder();
let buffer = "";
let firstReasoning: number | null = null;
let firstContent: number | null = null;
let reasoningChars = 0;
let content = "";
let finishReason: string | null = null;
let usage: unknown = null;
let lastReport = 0;
let done = false;

try {
  while (!done) {
    const { done: streamDone, value } = await reader.read();
    if (streamDone) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      const data = line.slice(6).trim();
      if (data === "[DONE]") {
        done = true;
        break;
      }
      let chunk: {
        choices?: Array<{
          delta?: { content?: string; reasoning_content?: string };
          finish_reason?: string | null;
        }>;
        usage?: unknown;
      };
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      const choice = chunk.choices?.[0];
      const delta = choice?.delta;
      if (delta?.reasoning_content) {
        if (firstReasoning === null) firstReasoning = Date.now() - started;
        reasoningChars += delta.reasoning_content.length;
      }
      if (delta?.content) {
        if (firstContent === null) firstContent = Date.now() - started;
        content += delta.content;
      }
      if (choice?.finish_reason) finishReason = choice.finish_reason;
      if (chunk.usage) usage = chunk.usage;
    }
    if (Date.now() - lastReport >= 30_000) {
      lastReport = Date.now();
      console.log(
        `[${elapsed()}s] reasoning ${reasoningChars} chars, content ${content.length} chars`,
      );
    }
  }
} catch (error) {
  console.log(`stream ended early: ${error instanceof Error ? error.message : String(error)}`);
}

const fmt = (ms: number | null) => (ms === null ? "never" : `${(ms / 1000).toFixed(1)}s`);
console.log(`first reasoning: ${fmt(firstReasoning)}`);
console.log(`first content:   ${fmt(firstContent)}`);
console.log(`reasoning:       ${reasoningChars} chars`);
console.log(`content:         ${content.length} chars`);
console.log(`finish:          ${finishReason ?? "(none)"}`);
console.log(`usage:           ${usage ? JSON.stringify(usage) : "(none)"}`);
console.log(`total:           ${elapsed()}s`);

if (content) {
  const out = `${process.env.TEMP ?? "."}/card-100m-content.html`;
  fs.writeFileSync(out, content, "utf8");
  console.log(`saved:           ${out}`);
  console.log(`head:            ${JSON.stringify(content.slice(0, 160))}`);
}
