// node dashboards/tcg/worker/_health_integration.mjs
//
// Exercises the rebuilt index and the health block through the worker's own
// public entry point, GET /api/chase-index, with a KV payload whose cards carry
// real-shaped history. No network: JustTCG is never called on this path.
//
// What it is actually guarding:
//   - the level is chain-linked, so a card ENTERING the index does not move it
//   - the liquidity screen keeps thin cards out however expensive they are
//   - the health block is populated and its breadth agrees with the cards
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function makeKV() {
  const store = new Map();
  return {
    store,
    async get(k, type) { const v = store.get(k); return v == null ? null : type === "json" ? JSON.parse(v) : v; },
    async put(k, v) { store.set(k, String(v)); },
    async delete(k) { store.delete(k); },
  };
}

const DAYS = 60;
const date = (i) => new Date(Date.UTC(2026, 8, 1) + i * 86400000).toISOString().slice(0, 10);
const LAST = date(DAYS - 1);

// A card that reprices every day (liquid) or never (thin, like the holdings
// that broke the old index).
const hist = (base, drift, liquid) =>
  Array.from({ length: DAYS }, (_, i) => ({
    date: date(i),
    price: liquid ? Math.round((base + drift * i) * 100) / 100 : base,
  }));

const sets = [];
for (let s = 0; s < 20; s++) {
  sets.push({
    set_name: `Set ${s}`,
    era: s % 2 ? "Sword & Shield" : "Scarlet & Violet",
    release_date: "2022-01-01",
    top_5: Array.from({ length: 5 }, (_, c) => ({
      rank: c + 1,
      name: `Card ${s}-${c}`,
      rarity: "Ultra Rare",
      price: 400 - s * 10 - c * 5,
      history: hist(400 - s * 10 - c * 5, -0.2, true),
    })),
  });
}
// Three enormous, thin cards in a set old enough to be eligible. These isolate
// the LIQUIDITY screen: nothing else keeps them out, so if they reach the index
// the screen is broken. Named after the real ones for the obvious reason.
sets.push({
  set_name: "Thin Vault",
  era: "Sword & Shield",
  release_date: "2020-01-01",
  top_5: [
    { rank: 1, name: "Mew - B/RGB", rarity: "Secret", price: 4384.64, history: hist(4384.64, 0, false) },
    { rank: 2, name: "Mew - R/RGB", rarity: "Secret", price: 4034.56, history: hist(4034.56, 0, false) },
    { rank: 3, name: "Mew - G/RGB", rarity: "Secret", price: 3125.18, history: hist(3125.18, 0, false) },
    { rank: 4, name: "Thin ex - 152/128", rarity: "Ultra Rare", price: 56.25, history: hist(56.25, -0.05, true) },
    { rank: 5, name: "Thin ex - 154/128", rarity: "Ultra Rare", price: 46.13, history: hist(46.13, -0.05, true) },
  ],
});
// A set too new to be eligible, with perfectly liquid expensive cards. These
// isolate the ninety-day GATE, which has to be evaluated at the reconstitution
// date rather than today -- otherwise a backfilled series admits cards months
// before the product existed.
sets.push({
  set_name: "30th Celebration",
  era: "Scarlet & Violet",
  release_date: "2026-09-16",
  top_5: [
    { rank: 1, name: "Brand New - 001", rarity: "Secret", price: 900, history: hist(900, -0.3, true) },
    { rank: 2, name: "Brand New - 002", rarity: "Secret", price: 850, history: hist(850, -0.3, true) },
  ],
});

const here = dirname(fileURLToPath(import.meta.url));
const tmp = join(here, "_index.health-copy.mjs");
writeFileSync(tmp, readFileSync(join(here, "index.js"), "utf8")
  .replace('from "../data/chase-50-modern-seed.json";', 'from "../data/chase-50-modern-seed.json" with { type: "json" };'));
let worker;
try {
  worker = (await import(pathToFileURL(tmp).href)).default;
} finally {
  // Best effort. Some checkouts sit on a mount that refuses unlink (which is
  // why _index.test-copy.mjs is lying around next to this file); the copy is
  // overwritten on the next run either way, so a failure here is not a test
  // failure.
  try { unlinkSync(tmp); } catch { /* leftover copy is harmless */ }
}

const env = { CHASE_INDEX_KV: makeKV() };
await env.CHASE_INDEX_KV.put("latest", JSON.stringify({
  index_name: "Test", last_updated: LAST, note: "", sets,
}));
const ctx = { waitUntil: (p) => p.catch(() => {}) };
const res = await worker.fetch(new Request("https://x/api/chase-index"), env, ctx);
assert.equal(res.status, 200);
const body = await res.json();

// -- the series ------------------------------------------------------------
assert.ok(Array.isArray(body.indexHistory) && body.indexHistory.length > 5, "a series was produced");
const first = body.indexHistory[0];
const last = body.indexHistory[body.indexHistory.length - 1];
assert.equal(first.level, body.indexBasis.baseLevel, "the chain starts at the declared base level");
assert.equal(first.total, first.level, "`total` aliases `level` for the current front end");
assert.ok(typeof last.change === "number", "each point carries its own daily move");
assert.ok(last.date === LAST, `series reaches the last data date (${last.date})`);

// Every day's move is small: nothing here moved more than a fraction of a
// percent, and under the old price sum the thin $4,384 card alone would have
// been able to swing the level by double digits.
const biggest = Math.max(...body.indexHistory.slice(1).map((p) => Math.abs(p.change)));
assert.ok(biggest < 1, `largest daily move stays sane (${biggest.toFixed(3)}%)`);

// -- the screen ------------------------------------------------------------
const holdingNames = (body.topHoldings || []).map((h) => h.name);
for (const mew of ["Mew - B/RGB", "Mew - R/RGB", "Mew - G/RGB"]) {
  assert.ok(!holdingNames.includes(mew), `${mew} is screened out on liquidity, not held`);
}
// The new set's cards are liquid and expensive, so only the age gate can be
// keeping them out. If this ever fails, eligibility has stopped being evaluated
// at the reconstitution date.
for (const fresh of ["Brand New - 001", "Brand New - 002"]) {
  assert.ok(!holdingNames.includes(fresh), `${fresh} is held out by the ninety-day gate`);
}
assert.ok(body.reconstitutions.length >= 1, "at least one reconstitution point is reported");
assert.ok(body.reconstitutions[0].screenedIlliquid >= 3,
  `the liquidity screen reports what it refused (got ${body.reconstitutions[0].screenedIlliquid})`);

// -- the basis -------------------------------------------------------------
assert.equal(body.indexBasis.method, "chain-linked equal-weighted trimmed-mean returns");
assert.equal(body.indexBasis.constituents, 50);
assert.equal(body.indexBasis.maxPerSet, 3);

// -- health ----------------------------------------------------------------
assert.ok(body.health, "a health block is published");
assert.equal(body.health.as_of, LAST);
assert.ok(body.health.measured > 50, `breadth is measured over the whole pool (${body.health.measured})`);
assert.ok(body.health.declining_pct > 50, "the synthetic pool is drifting down, and breadth says so");
assert.ok(Array.isArray(body.health.by_age) && body.health.by_age.length >= 1, "age buckets present");
assert.ok(Array.isArray(body.health.by_price_tier), "price tiers present");
assert.ok(typeof body.health.median_reprices_30d === "number", "activity is reported");
assert.ok(body.ageGradient && typeof body.ageGradient.verdict === "string", "gradient verdict present");
assert.ok(Array.isArray(body.breadthHistory) && body.breadthHistory.length > 5, "a breadth series is published");
const bLast = body.breadthHistory[body.breadthHistory.length - 1];
assert.equal(bLast.date, body.health.as_of, "breadth runs to the same date as the level");
assert.ok(typeof bLast.breadth_rising_pct === "number", "breadth carries a rising share");
assert.ok(body.breadthHistory.length < body.indexHistory.length,
  "breadth starts a window later than the level, which is expected");

console.log("index + health integration: OK");
console.log(`  series   ${body.indexHistory.length} days, ${first.level} -> ${last.level}`);
console.log(`  largest daily move ${biggest.toFixed(3)}%`);
console.log(`  holdings ${body.holdingsCount}, screened illiquid ${body.reconstitutions[0].screenedIlliquid}`);
console.log(`  health   measured ${body.health.measured}, declining ${body.health.declining_pct}%, ` +
            `median ${body.health.median_change_pct}%, gradient "${body.ageGradient.verdict}"`);
