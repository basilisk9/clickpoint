#!/usr/bin/env node
/**
 * Print the Token Harbor free-allowance status for the key in .env.local.
 *
 *   npm run allowance
 *
 * The free allowance is value-based over a rolling 7-day window: used_pct is
 * the only percentage Token Harbor exposes, and it resets at reset_at.
 */

const key = (process.env.LOGFARE_API_KEY ?? "").trim();

if (!key) {
  console.error("LOGFARE_API_KEY is missing. Add it to .env.local.");
  process.exit(1);
}
if (!key.startsWith("thk_")) {
  console.error("LOGFARE_API_KEY is not a Token Harbor key (expected thk_...).");
  process.exit(1);
}

const response = await fetch("https://tokenharbor.ai/api/cli/free-tier", {
  headers: { Authorization: `Bearer ${key}` },
});

const body = await response.json().catch(() => null);
if (!response.ok || !body) {
  console.error(`Token Harbor returned HTTP ${response.status}:`, body ?? "(no body)");
  process.exit(1);
}

const reset = new Date(body.reset_at);
const hoursLeft = Math.max(0, (reset.getTime() - Date.now()) / 3_600_000);

console.log(`used:      ${body.used_pct}% of the 7-day free allowance`);
console.log(`requests:  ${body.req_used} this window`);
console.log(`exhausted: ${body.exhausted ? "yes — :free routes are paused" : "no"}`);
console.log(`resets:    ${reset.toISOString()} (in ${hoursLeft.toFixed(1)}h)`);
console.log(`models:    ${(body.models ?? []).join(", ")}`);
