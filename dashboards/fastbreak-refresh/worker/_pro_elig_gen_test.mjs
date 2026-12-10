// Local check: a cached Pro-night eligibility answer is refetched as soon as
// tome-topshot's eligibility generation changes (a new mint in tonight's sets),
// instead of waiting out the 6-hour cache.
//   node dashboards/fastbreak-refresh/worker/_pro_elig_gen_test.mjs
import assert from "node:assert/strict";
import { __testables__ as T } from "./index.js";

const store = new Map();
const kv = { async get(k) { return store.has(k) ? store.get(k) : null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } };

let gen = "g1";
let players = [{ name: "Cooper Flagg", team: "DAL", sets: ["Origins"] }];
const calls = { eligible: 0, gen: 0 };
const TOPSHOT = {
  async fetch(url) {
    if (String(url).includes("/eligible/gen")) { calls.gen++; return Response.json({ gen }); }
    calls.eligible++;
    return Response.json({ resolvable: true, complete: true, players, setCounts: { Origins: players.length }, gen });
  },
};
const env = { FASTBREAK_KV: kv, TOPSHOT, TOME_INTERNAL_TOKEN: "t" };
const schedule = { NBA: { "2026-12-10": { proSets: ["Origins"] } } };
const key = `${T.PRO_ELIG_PREFIX}NBA:2026-12-10`;
const realNow = Date.now;
let now = realNow();
Date.now = () => now;

let r = await T.loadProEligibility(env, "NBA", "2026-12-10", schedule);
assert.equal(r.status, "verified");
assert.equal(r.gen, "g1");
assert.deepEqual([calls.eligible, calls.gen], [1, 0]);

// Within 10 min: served from cache, no calls at all.
now += 5 * 60 * 1000;
await T.loadProEligibility(env, "NBA", "2026-12-10", schedule);
assert.deepEqual([calls.eligible, calls.gen], [1, 0]);

// After 10 min, same generation: one cheap gen check, no refetch.
now += 6 * 60 * 1000;
await T.loadProEligibility(env, "NBA", "2026-12-10", schedule);
assert.deepEqual([calls.eligible, calls.gen], [1, 1]);
// ...and the check is throttled again for 10 min.
now += 60 * 1000;
await T.loadProEligibility(env, "NBA", "2026-12-10", schedule);
assert.deepEqual([calls.eligible, calls.gen], [1, 1]);

// The index gains Acuff's Moment and bumps its generation.
players = [...players, { name: "Darius Acuff Jr.", team: "SAC", sets: ["Origins"] }];
gen = "g2";
now += 10 * 60 * 1000;
r = await T.loadProEligibility(env, "NBA", "2026-12-10", schedule);
assert.deepEqual([calls.eligible, calls.gen], [2, 2]);
assert.ok(r.names.includes("darius acuff jr"), "Acuff now eligible");

// A record saved by the old code (no gen field) refetches once after deploy.
const old = JSON.parse(store.get(key)); delete old.gen; delete old.genCheckedAt; old.fetchedAt = now - 11 * 60 * 1000;
store.set(key, JSON.stringify(old));
await T.loadProEligibility(env, "NBA", "2026-12-10", schedule);
assert.equal(calls.eligible, 3);

// Older tome-topshot without the gen route: cached answer kept.
const env2 = { ...env, TOPSHOT: { async fetch(url) { if (String(url).includes("/gen")) return new Response("nf", { status: 404 }); calls.eligible++; return Response.json({ resolvable: true, complete: true, players, setCounts: { Origins: 2 } }); } } };
now += 11 * 60 * 1000;
await T.loadProEligibility(env2, "NBA", "2026-12-10", schedule);
assert.equal(calls.eligible, 3);

Date.now = realNow;
console.log("pro eligibility gen check: all checks passed");
