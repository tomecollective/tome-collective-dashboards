// Offline check of the Atlas price crawl and the low-ask readers that use it.
// Run: node dashboards/topshot/worker/_atlas_test.mjs
import assert from "node:assert/strict";
import { runAtlasSlice, compactAtlasEdition, freshAtlas, ATLAS_PRICES_KEY, ATLAS_CRAWL_KEY, ATLAS_OVERLAP } from "./atlas.js";
import { momentLowAsks, commonFandomLowAsks } from "./worker.js";

function memKV() {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); } };
}
// 250 fake listed editions, served 100 a page like SearchEditions.
const ALL = Array.from({ length: 250 }, (_, i) => ({
  id: String(1000 + i), setId: 25, editionTemplateId: i + 1, parallel: i % 5 ? "Standard" : "Holo",
  tier: ["COMMON", "FANDOM", "RARE", "LEGENDARY", "ULTIMATE"][i % 5],
  lowAskCents: String(100 + i * 10), numListed: "3",
  set: { name: "Test Set" }, editionTemplate: { metadata: { FullName: `Player ${i % 40}`, League: i % 7 ? "NBA" : "WNBA" } }
}));
const calls = [];
const fetchImpl = async (url, init) => {
  const body = JSON.parse(init.body);
  calls.push({ url, body, headers: init.headers });
  const page = ALL.slice(body.offset, body.offset + body.limit);
  return { ok: true, status: 200, json: async () => ({ editions: page, pagination: { offset: body.offset, limit: body.limit, hasMore: body.offset + body.limit < ALL.length } }) };
};
const opts = { gapMs: 0, sleep: async () => {}, fetchImpl, now: () => Date.parse("2026-12-17T12:00:00Z") };

// Request shape.
const env = { TOPSHOT_KV: memKV() };
let r = await runAtlasSlice(env, { ...opts, pages: 2 });
assert.equal(calls[0].url, "https://nbatopshot.com/api/atlas/public/atlas.v1.EditionService/SearchEditions");
assert.equal(calls[0].body.product, "nba");
assert.equal(calls[0].body.hasListings, true);
assert.equal(calls[0].headers["user-agent"], "tome-collective-dashboards");
assert.equal(r.done, false);
assert.equal(r.offset, 200 - ATLAS_OVERLAP); // steps back so shifted rows aren't skipped
assert.equal(env.TOPSHOT_KV.m.get(ATLAS_PRICES_KEY), undefined);
// Next slice finishes and publishes.
r = await runAtlasSlice(env, { ...opts, pages: 2 });
assert.equal(r.done, true);
assert.equal(calls[2].body.offset, 190);
const prices = JSON.parse(env.TOPSHOT_KV.m.get(ATLAS_PRICES_KEY));
assert.equal(prices.count, 250); // overlap rows deduped by edition id
assert.equal(prices.asOf, "2026-12-17T12:00:00.000Z");
assert.equal(JSON.parse(env.TOPSHOT_KV.m.get(ATLAS_CRAWL_KEY)).startedAt, null);
// The next run starts a new crawl from the top.
const before = calls.length;
await runAtlasSlice(env, { ...opts, pages: 1 });
assert.equal(calls[before].body.offset, 0);

// An error keeps progress and retries the same page next time.
const env2 = { TOPSHOT_KV: memKV() };
let n = 0;
const flaky = async (url, init) => (++n === 2 ? { ok: false, status: 503 } : fetchImpl(url, init));
r = await runAtlasSlice(env2, { ...opts, fetchImpl: flaky, pages: 3 });
assert.equal(r.done, false);
assert.match(r.error, /503/);
assert.equal(r.offset, 100 - ATLAS_OVERLAP);
// A crawl left unfinished for hours restarts.
r = await runAtlasSlice(env2, { ...opts, now: () => Date.parse("2026-12-17T16:00:00Z"), pages: 1 });
assert.equal(r.offset, 100 - ATLAS_OVERLAP);
assert.equal(r.collected, 100);

// Projection: cents to dollars, 0 = no listing, tier names.
const c = compactAtlasEdition({ id: "9", setId: 4, editionTemplateId: 133, tier: "LEGENDARY", lowAskCents: "1499900", numListed: "2", set: { name: "Holo MMXX" }, editionTemplate: { metadata: { FullName: "LeBron James", League: "NBA" } } });
assert.deepEqual(c, { id: "9", setID: 4, playID: 133, parallel: "Standard", tier: "Legendary", playerName: "LeBron James", league: "NBA", setName: "Holo MMXX", lowAsk: 14999, listings: 2 });
assert.equal(compactAtlasEdition({ id: "1", lowAskCents: "0" }).lowAsk, null);

// Freshness.
assert.ok(freshAtlas({ editions: [], finishedAt: "2026-12-17T12:00:00Z" }, Date.parse("2026-12-17T14:00:00Z")));
assert.equal(freshAtlas({ editions: [], finishedAt: "2026-12-17T12:00:00Z" }, Date.parse("2026-12-17T16:00:00Z")), null);
assert.equal(freshAtlas(null), null);

// Readers: Atlas wins when passed, uses Atlas's own tier, all parallels, NBA only.
const atlas = { editions: [
  { playerName: "Nikola Mirotić", league: "NBA", setName: "Vintage Vibes", tier: "Fandom", lowAsk: 1.4, listings: 5 },
  { playerName: "Nikola Mirotić", league: "NBA", setName: "Holo", tier: "Rare", lowAsk: 9, listings: 1 },
  { playerName: "Walt Frazier", league: "NBA", setName: "Run It Back", tier: "Rare", lowAsk: 120, listings: 2 },
  { playerName: "Caitlin Clark", league: "WNBA", setName: "WNBA", tier: "Common", lowAsk: 3, listings: 9 }
] };
const snapshot = { editions: [{ setID: 25, playID: 1, playerName: "Walt Frazier", league: "NBA", lowAsk: 999, circulation: 275 }] };
const m = momentLowAsks(snapshot, ["Nikola Mirotić", "Walt Frazier", "Caitlin Clark"], atlas);
assert.equal(m["nikola mirotic"]?.lowAsk ?? Object.values(m).find((x) => x.name === "Nikola Mirotić").lowAsk, 1.4);
const fr = Object.values(m).find((x) => x.name === "Walt Frazier");
assert.equal(fr.lowAsk, 120);
assert.equal(fr.tier, "R");
assert.equal(Object.values(m).find((x) => x.name === "Caitlin Clark"), undefined);
const mir = Object.values(m).find((x) => x.name === "Nikola Mirotić");
assert.deepEqual(mir.byTier, { "C/F": 1.4, R: 9 });
const cf = commonFandomLowAsks(snapshot, [], atlas);
assert.deepEqual(Object.values(cf).map((x) => x.name), ["Nikola Mirotić"]);
// Without Atlas, the snapshot path still works as before.
assert.equal(Object.values(momentLowAsks(snapshot, ["Walt Frazier"])).at(0).lowAsk, 999);

console.log("atlas tests passed");
