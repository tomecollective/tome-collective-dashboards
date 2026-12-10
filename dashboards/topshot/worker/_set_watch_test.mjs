// Local check for the Pro-set re-read (no Cloudflare account, no Flow access):
//   node dashboards/topshot/worker/_set_watch_test.mjs
// Mocks KV and Flow's REST script endpoint. Scenario: a rookie's first Moment
// is minted into an OLD set (Origins) after that set was swept. Before this
// change the 10-minute set sweep only looked at new/empty sets near the top,
// so the eligibility answer for an Origins night never included him.
import assert from "node:assert/strict";
import worker from "./worker.js";

function makeKV(init = {}) {
  const store = new Map(Object.entries(init));
  return {
    store,
    async get(k) { return store.has(k) ? store.get(k) : null; },
    async put(k, v) { store.set(k, v); },
    async delete(k) { store.delete(k); },
    async list() { return { keys: [], list_complete: true }; },
  };
}

// Fake chain: set 12 = "Origins" (old), set 300 = newest set.
const chain = {
  sets: { 12: { name: "Origins", plays: { 501: 99, 502: 99 } }, 300: { name: "Holo Icon", plays: { 900: 25 } } },
  plays: {
    501: { FullName: "Cooper Flagg", TeamAtMoment: "Dallas Mavericks", NbaSeason: "2025-26", TotalYearsExperience: "0" },
    502: { FullName: "Dylan Harper", TeamAtMoment: "San Antonio Spurs", NbaSeason: "2025-26", TotalYearsExperience: "0" },
    503: { FullName: "Darius Acuff Jr.", TeamAtMoment: "Sacramento Kings", NbaSeason: "2026-27", TotalYearsExperience: "0" },
    900: { FullName: "Someone Else", TeamAtMoment: "Boston Celtics", NbaSeason: "2026-27", TotalYearsExperience: "4" },
  },
};
let flowCalls = 0;
const enc = (v) => JSON.stringify(Buffer.from(JSON.stringify(v)).toString("base64"));
globalThis.fetch = async (url, init) => {
  assert.ok(String(url).includes("/scripts"), "only Flow scripts expected: " + url);
  flowCalls++;
  const body = JSON.parse(init.body);
  const script = Buffer.from(body.script, "base64").toString();
  const arg = JSON.parse(Buffer.from(body.arguments[0], "base64").toString());
  const id = Number(arg.value);
  let out;
  if (script.includes("getSetName")) {
    out = { value: chain.sets[id] ? { value: chain.sets[id].name } : null };
  } else if (script.includes("getSetData")) {
    const s = chain.sets[id];
    out = { value: s ? { value: { fields: [{ name: "numberMintedPerPlay", value: { value: Object.entries(s.plays).map(([k, v]) => ({ key: { value: k }, value: { value: String(v) } })) } }] } } : null };
  } else if (script.includes("getPlayMetaDataByField")) {
    out = { value: Object.entries(chain.plays[id] || {}).map(([k, v]) => ({ key: { value: k }, value: { value: v } })) };
  } else throw new Error("unexpected script");
  return new Response(enc(out));
};

const inventory = {
  12: { name: "Origins", tier: "Rare", circulationByPlay: { 501: 99, 502: 99 } },
  300: { name: "Holo Icon", tier: "Legendary", circulationByPlay: { 900: 25 } },
};
const kv = makeKV({ "sets:inventory": JSON.stringify(inventory), "elig:gen": "g0" });
const env = { TOPSHOT_KV: kv, TOME_INTERNAL_TOKEN: "t", TOME_ADMIN_TOKEN: "a" };
const internal = { headers: { "X-Tome-Internal": "t" } };
const eligible = async () => (await worker.fetch(new Request("https://x/api/topshot/eligible?sets=Origins&league=NBA", internal), env)).json();
const names = (b) => b.players.map((p) => p.name);

// 1. Pro night asks about Origins: answer has the two original plays, and the
//    set is now on the watch list.
let b = await eligible();
assert.deepEqual(names(b), ["Cooper Flagg", "Dylan Harper"]);
assert.equal(b.gen, "g0");
assert.deepEqual(Object.keys(JSON.parse(kv.store.get("sets:watch"))), ["12"]);

// 2. Acuff's Origins Moment is minted after the sweep.
chain.sets[12].plays[503] = 99;

// 3. The 10-minute set-sweep cron re-reads the watched set and bumps the generation.
const waits = [];
await worker.scheduled({ cron: "2-52/10 * * * *" }, env, { waitUntil: (p) => waits.push(p) });
await Promise.all(waits);
const inv = JSON.parse(kv.store.get("sets:inventory"));
assert.ok(inv[12].circulationByPlay["503"], "Origins set gained play 503");
assert.notEqual(kv.store.get("elig:gen"), "g0", "generation bumped");

// 4. The cached answer is dropped (new generation) and Acuff is eligible.
b = await eligible();
assert.deepEqual(names(b), ["Cooper Flagg", "Darius Acuff Jr.", "Dylan Harper"]);
const gen = (await (await worker.fetch(new Request("https://x/api/topshot/eligible/gen", internal), env)).json()).gen;
assert.equal(gen, b.gen);

// 5. A sweep that finds nothing new does not bump the generation.
waits.length = 0;
await worker.scheduled({ cron: "2-52/10 * * * *" }, env, { waitUntil: (p) => waits.push(p) });
await Promise.all(waits);
assert.equal(kv.store.get("elig:gen"), gen, "no bump without new plays");

// 6. Admin re-sweep by name works without knowing the setID.
chain.sets[12].plays[504] = 50;
chain.plays[504] = { FullName: "New Rookie", TeamAtMoment: "Utah Jazz", NbaSeason: "2026-27", TotalYearsExperience: "0" };
const r = await (await worker.fetch(new Request("https://x/admin/sweep-sets-by-name?sets=origins", { method: "POST", headers: { "X-Admin-Token": "a" } }), env)).json();
assert.deepEqual(r.matchedSetIDs, [12]);
assert.deepEqual(r.newPlays, { 12: ["504"] });
assert.equal((await (await worker.fetch(new Request("https://x/admin/sweep-sets-by-name?sets=Origins", { method: "POST" }), env)).status), 401);

// 7. Gen route is internal only.
assert.equal((await worker.fetch(new Request("https://x/api/topshot/eligible/gen"), env)).status, 401);

console.log("set watch test passed", { flowCalls });
