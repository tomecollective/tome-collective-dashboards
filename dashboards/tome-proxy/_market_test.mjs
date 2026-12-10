// node dashboards/tome-proxy/_market_test.mjs
//
// Exercises the cross-game market index against a synthetic price store. The
// point is not the numbers -- it is that three games built from the same rules
// come out directly comparable, and that a game without enough history says so
// instead of drawing a line from nothing.
import assert from "node:assert/strict";
import { buildMarket } from "./worker.js";

const DAYS = 45;
const date = (i) => new Date(Date.now() - (DAYS - 1 - i) * 86400000).toISOString().slice(0, 10);

function kv() {
  const store = new Map();
  return { store,
    async get(k) { return store.has(k) ? store.get(k) : null; },
    async put(k, v) { store.set(k, String(v)); } };
}

// game -> a price path per card. drift is the per-day multiplier.
function seed(SNAPSHOTS, game, cards, days = DAYS) {
  for (let i = 0; i < days; i++) {
    const prices = {};
    for (const c of cards) prices[c.id] = Math.round(c.base * Math.pow(c.drift, i) * 100) / 100;
    SNAPSHOTS.store.set(`snap:${game}:${date(i)}`, JSON.stringify(prices));
  }
}
const mk = (n, base, drift) =>
  Array.from({ length: n }, (_, i) => ({ id: `c${i}`, base: base - i * 2, drift }));

const SNAPSHOTS = kv();
seed(SNAPSHOTS, "pokemon", mk(60, 500, 0.998));            // drifting down ~0.2%/day
seed(SNAPSHOTS, "disney-lorcana", mk(60, 300, 1.0015));    // drifting up
seed(SNAPSHOTS, "one-piece-card-game", mk(60, 400, 1.0), 4); // only 4 days: insufficient

const sink = { pokemon: { meta: Object.fromEntries(mk(60, 500, 1).map((c, i) =>
  [c.id, { name: "Card " + i, set_name: "Set " + (i % 12) }])) } };

const res = await buildMarket({ SNAPSHOTS }, sink);
const out = JSON.parse(SNAPSHOTS.store.get("market:latest"));

assert.equal(res.games, 3, "all three games reported");
const pk = out.games["pokemon"], lo = out.games["disney-lorcana"], op = out.games["one-piece-card-game"];

// -- comparability ---------------------------------------------------------
assert.equal(pk.index[0].level, 100, "pokemon rebased to 100");
assert.equal(lo.index[0].level, 100, "lorcana rebased to the same 100");
assert.ok(pk.index.length > 20 && lo.index.length > 20, "both have a usable series");

// -- direction -------------------------------------------------------------
const pkEnd = pk.index[pk.index.length - 1].level;
const loEnd = lo.index[lo.index.length - 1].level;
assert.ok(pkEnd < 100, `pokemon drifting down reads below base (${pkEnd})`);
assert.ok(loEnd > 100, `lorcana drifting up reads above base (${loEnd})`);

// -- a game without history must SAY so, not draw a line -------------------
assert.equal(op.insufficient, true, "one piece is reported insufficient");
assert.equal(op.days, 4);
assert.ok(!op.index, "no series is published for it");

// -- the shared rebase date is the LATEST start, not each game's own -------
assert.ok(out.base_date, "a shared rebase date is published");
assert.ok(out.base_date >= pk.base_date && out.base_date >= lo.base_date,
  "the shared base is the latest start across games");

// -- breadth travels with the index ---------------------------------------
assert.ok(Array.isArray(pk.breadth) && pk.breadth.length > 10, "breadth series present");
assert.equal(typeof pk.latest.rising_pct, "number");
assert.equal(pk.latest.rising_pct, 0, "every pokemon card falling reads as 0% rising");
assert.equal(lo.latest.rising_pct, 100, "every lorcana card rising reads as 100%");

// -- per-set cap still applies inside a single game ------------------------
assert.ok(pk.tracked >= 50, `pokemon tracked ${pk.tracked}`);

console.log("cross-game market index: OK");
console.log(`  as_of ${out.as_of}  shared base ${out.base_date}  basis "${out.basis}"`);
console.log(`  pokemon  ${pk.index.length}d  100 -> ${pkEnd}   rising ${pk.latest.rising_pct}%`);
console.log(`  lorcana  ${lo.index.length}d  100 -> ${loEnd}   rising ${lo.latest.rising_pct}%`);
console.log(`  one piece: insufficient (${op.days} days) -- correctly not drawn`);
