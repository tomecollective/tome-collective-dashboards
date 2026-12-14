// Local verification for the table exports (no Cloudflare account needed):
//   node dashboards/fastbreak-refresh/worker/_exports_test.mjs
// Checks worker/exports.js against the page's own Historic math (pulled out of
// dashboards/fastbreak/index.html at test time, so the two can't drift apart
// unnoticed), checks the optimizer against brute force, and exercises the
// export routes and their key gate with a mock KV.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import worker from "./index.js";
import * as X from "./exports.js";
import { normalizeName } from "../../shared/names.js";

// -- Fixture: an optimizer dataset shaped like fastbreak:historic:optimizer ----
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const teams = ["BOS", "LAL", "CHI", "DET", "NYK", "SAS", "PHX", "MIA"];
const players = [];
for (let i = 0; i < 48; i++) {
  const avg = Math.round((20 + rnd() * 40) * 10) / 10;
  const games = Math.floor(rnd() * 14);
  const g = Array.from({ length: games }, () => Math.round((avg + (rnd() - 0.5) * 30) * 10) / 10);
  players.push({ n: `Player ${i}`, t: teams[i % teams.length], rp: 30 + Math.floor(rnd() * 90), avg, g, s: g.map(() => [0, 0, 0, 0, 0, 0, 0]) });
}
const slateA = players.filter((p, i) => i % 8 < 4).map((p) => p.n);
const slateB = players.filter((p, i) => i % 8 >= 4).map((p) => p.n);
const DATA = {
  players,
  slates: [
    { label: "Day 2", date: "2026-11-17", teams: teams.slice(0, 4), players: slateA },
    { label: "Day 3", date: "2026-11-18", teams: teams.slice(4), players: slateB },
  ],
  statCodes: ["PTS", "REB", "AST", "STL", "BLK", "3PM", "TOV"],
  scoring: "2026-27",
  updated: "2026-11-18T05:00:00Z",
  budget: 350,
  lineup: 5,
};

// -- The page's own functions -------------------------------------------------------
const html = readFileSync(fileURLToPath(new URL("../../fastbreak/index.html", import.meta.url)), "utf8");
const between = (a, b) => {
  const i = html.indexOf(a), j = html.indexOf(b, i);
  assert.ok(i >= 0 && j > i, `page snippet not found: ${a}`);
  return html.slice(i, j);
};
const pageSrc = [
  between("const hxPct = ", "function hxSaveDisc"),
  between("function hxPrepare(D) {", "let hxDataPromise"),
  between("function hxBest(pool, ban, rpOf = hxRP) {", "function hxDiscButtons"),
  between("const hxPPR = ", "const hxPPRCell"),
].join("\n");
// Historic is free to play: the page starts every player at 0% (no discount, full RP),
// and its no-discount lineup ignores any discounts the reader set.
assert.match(html, /const HX_DEFAULT_PCT = 0;/, "page starts everyone at no discount");
const page = new Function("hx", "HX_PCTS", "HX_DEFAULT_PCT", `${pageSrc}; return { hxPrepare, hxBest, hxOptimize, hxRP, hxPPR, hxSum, hxVal };`);

function pageRun(dataset, slateIdx, defaultPct = 0, disc = {}) {
  const D = JSON.parse(JSON.stringify(dataset));
  const hx = { data: null, players: [], byName: {}, slateIdx, rating: "blend", disc, excluded: new Set(), result: null };
  const P = page(hx, [0, 5, 10, 15, 20], defaultPct);
  hx.data = P.hxPrepare(D);
  hx.players = hx.data.players;
  hx.byName = Object.fromEntries(hx.players.map((p) => [p.n, p]));
  // hxSlatePlayers() as on the page
  globalThis.hxSlatePlayers = () => hx.data.slates[hx.slateIdx].players.map((n) => hx.byName[n]).filter(Boolean);
  P.hxOptimize();
  return { hx, P };
}

// 0) A new reader (no discounts set) gets the no-discount lineup and no second lineup.
{
  const { hx } = pageRun(DATA, 1);
  assert.equal(hx.result.plain.best.length, 5);
  assert.equal(hx.result.mine, null);
}

// 0b) With discounts set, the no-discount lineup ignores them (full RP, everyone in the
// pool, owned or not) and the discounted lineup uses them (.5 rounds down).
{
  const base = pageRun(DATA, 1);
  const disc = Object.fromEntries(slateB.slice(0, 6).map((n, i) => [n, [5, 10, 15, 20, 5, 10][i]]));
  const { hx, P } = pageRun(DATA, 1, 0, disc);
  const names = (l) => l.map((p) => p.n).sort();
  assert.deepEqual(names(hx.result.plain.best), names(base.hx.result.plain.best), "no-discount lineup ignores discounts");
  assert.ok(hx.result.mine && hx.result.mine.best.length === 5);
  assert.ok(P.hxSum(hx.result.mine.best, P.hxRP) <= 350);
  assert.ok(P.hxSum(hx.result.mine.best, P.hxVal) >= P.hxSum(hx.result.plain.best, P.hxVal) - 1e-9, "discounts never make the best lineup worse");
  for (const [rp, pct, want] of [[81, 5, 77], [82, 5, 78], [90, 10, 81], [50, 5, 47]]) {
    const q = { n: "x", rp }; hx.disc.x = pct; assert.equal(P.hxRP(q), want, `rp ${rp} at ${pct}%`);
  }
}

// 1) Blend / range numbers match the page exactly.
{
  const { hx } = pageRun(DATA, 1);
  const mine = X.prepareHistoric(DATA);
  for (const p of mine.players) {
    const q = hx.byName[p.n];
    for (const k of ["blend", "mean", "l10", "floor", "ceil", "lo", "hi"]) assert.equal(p[k], q[k], `${p.n} ${k}`);
  }
  assert.equal(mine.shift, hx.data.shift);
}

// 2) No-discount lineup and alternates match the page's optimizer.
for (const idx of [0, 1]) {
  const { hx, P } = pageRun(DATA, idx);
  const out = X.historicExport(DATA, { slateIndex: idx });
  const names = (l) => l.map((p) => p.n).sort();
  assert.deepEqual(out.lineup.players.map((p) => p.name).sort(), names(hx.result.plain.best), `slate ${idx} best`);
  assert.equal(out.alternates.length, hx.result.plain.alts.length);
  out.alternates.forEach((a, i) => assert.deepEqual(a.players.map((p) => p.name).sort(), names(hx.result.plain.alts[i])));
  assert.equal(out.lineup.rpUsed, P.hxSum(hx.result.plain.best, P.hxRP));
  // Slate table Pts/RP and RP match the page at no discount.
  for (const r of out.slateTable.rows) {
    const q = hx.byName[r[0]];
    assert.equal(r[3], P.hxRP(q));
    assert.equal(r[7], P.hxPPR(q) == null ? "" : P.hxPPR(q).toFixed(3));
  }
}

// 3) Brute force: the lineup is the best 5 under 350 RP at full RP.
{
  const D = X.prepareHistoric(DATA);
  const pool = DATA.slates[1].players.map((n) => D.players.find((p) => p.n === n));
  let best = -Infinity;
  const n = pool.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
    const L = [pool[a], pool[b], pool[c], pool[d], pool[e]];
    if (L.reduce((s, p) => s + X.rpOf(p), 0) <= 350) best = Math.max(best, L.reduce((s, p) => s + p.blend, 0));
  }
  const got = X.bestLineup(pool, 350, 5).reduce((s, p) => s + p.blend, 0);
  assert.ok(Math.abs(got - best) < 1e-9, `brute force ${best} vs ${got}`);
}

// 3b) No discount: Your RP is the base RP.
assert.equal(X.HISTORIC_BASE_DISCOUNT, 0);
for (const base of [81, 82, 70, 50, 90, 99]) assert.equal(X.rpOf({ rp: base }), base, `rp ${base}`);

// 4) Default slate follows the page's day picker.
assert.equal(X.defaultSlateIndex(DATA.slates, "2026-11-18"), 1);
assert.equal(X.defaultSlateIndex(DATA.slates, "2026-11-10"), 0);
assert.equal(X.defaultSlateIndex(DATA.slates, "2026-12-01"), 1);
assert.equal(X.historicExport(DATA, { date: "2026-11-17" }).slateIndex, 0);
assert.throws(() => X.historicExport(DATA, { date: "2026-11-30" }));

// 5) Classic/Pro table: page columns, Ovr Rank order, OUT last, Pro filter.
{
  const dash = {
    mode: "Pro", proEligibility: "verified",
    objectives: [{ stat: "PTS", label: "Points" }, { stat: "PITP" }],
    players: [
      { name: "C", team: "BOS", opp: "LAL", ovrRank: 2, objectives: { PTS: { proj: 20, ytd: 18.2, l10: 19 }, PITP: { projSource: "tbd", ytd: 8, l10: 9 } } },
      { name: "A, Jr.", team: "LAL", opp: "BOS", ovrRank: 1, objectives: { PTS: { proj: 25, ytd: 24, l10: 26 } } },
      { name: "Out Guy", team: "LAL", availability: "out", ovrRank: null, objectives: {} },
      { name: "No Set", team: "BOS", ovrRank: 3, proEligible: false, objectives: {} },
    ],
  };
  const t = X.dayTable(dash);
  assert.deepEqual(t.headers, ["Player", "Team", "Opp", "Ovr Rank", "Points Proj", "Points YTD", "Points L10", "PITP Proj", "PITP YTD", "PITP L10"]);
  assert.deepEqual(t.rows.map((r) => r[0]), ["A, Jr.", "C", "Out Guy"]);
  assert.equal(t.rows[1][7], "TBD");
  assert.equal(t.rows[2][3], "OUT");
  assert.equal(X.toCSV(t.headers, t.rows).split("\n")[1].slice(0, 10), '"A, Jr.",L');
  assert.equal(X.dayTable({ ...dash, mode: "Classic" }).rows.length, 4);
}

// -- Routes with a mock KV ---------------------------------------------------------
function makeKV() {
  const store = new Map();
  return { store, async get(k) { return store.has(k) ? store.get(k) : null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } };
}
const KV = makeKV();
await KV.put("fastbreak:historic:optimizer", JSON.stringify(DATA));
const env = { FASTBREAK_KV: KV, TOME_SUBSCRIBER_KEYS: "sub-key", TOME_EXPORT_KEYS: "export-key", FASTBREAK_ADMIN_TOKEN: "admin" };
const call = (path) => worker.fetch(new Request("https://w.example" + path), env);

assert.equal((await call("/api/fastbreak/export/today.md")).status, 401);
assert.equal((await call("/api/fastbreak/export/today.md?key=wrong")).status, 401);
// The export key opens the exports only, not the rest of the data.
assert.equal((await call("/api/fastbreak/historic/optimizer?key=export-key")).status, 401);
assert.equal((await call("/api/fastbreak/historic/optimizer?key=sub-key")).status, 200);

{
  const r = await call("/api/fastbreak/export/historic-slate.csv?key=export-key&date=2026-11-18");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("Content-Type"), /text\/csv/);
  const lines = (await r.text()).split("\n");
  assert.equal(lines[0], "Player,Team,Base RP,Your RP,Discount %,AVG,Blend,Pts/RP,Obs. avg,Last 10,Floor,Ceiling,Low,High,Skipped,Moment Low Ask ($),Low Ask Tier");
  assert.equal(lines.length, 1 + slateB.length);
}
{
  // Listing prices come from the Top Shot index as plain data, cached in KV.
  const first = { n: typeof slateB[0] === "string" ? slateB[0] : slateB[0].n };
  let calls = 0;
  const penv = { ...env, TOME_INTERNAL_TOKEN: "tok", TOPSHOT: { async fetch(u, init) {
    calls++;
    assert.equal(init.headers["X-Tome-Internal"], "tok");
    assert.match(String(u), /\/api\/topshot\/moment-lowask\?names=/);
    return Response.json({ asOf: "2026-12-14T18:00:00Z", players: { [normalizeName(first.n)]: { name: first.n, lowAsk: 3.5, tier: "R", byTier: { "C/F": 4.1, R: 3.5 } } } });
  } } };
  const pcall = (path) => worker.fetch(new Request("https://w.example" + path), penv);
  const lines = (await (await pcall("/api/fastbreak/export/historic-slate.csv?key=export-key&date=2026-11-18")).text()).split("\n");
  const row = lines.find((l) => l.startsWith(first.n + ","));
  assert.ok(row && row.endsWith(",3.50,R"), row);
  const pj = await (await pcall("/api/fastbreak/historic/prices?key=sub-key")).json();
  assert.equal(pj.asOf, "2026-12-14T18:00:00Z");
  assert.deepEqual(pj.byName[first.n], { ask: 3.5, tier: "R", byTier: { "C/F": 4.1, R: 3.5 } });
  assert.equal(calls, 1); // second read served from the 15-minute KV cache
  assert.equal((await pcall("/api/fastbreak/historic/prices?key=wrong")).status, 401);
  const lj = await (await pcall("/api/fastbreak/export/historic-lineup.json?key=sub-key&date=2026-11-18")).json();
  assert.equal(lj.pricesAsOf, "2026-12-14T18:00:00Z");
  assert.ok("lowAsk" in lj.lineup.players[0] && "lowAskTier" in lj.lineup.players[0]);
  await KV.delete("fastbreak:historic:lowasks");
}
{
  const r = await call("/api/fastbreak/export/historic-lineup.json?key=sub-key&date=2026-11-18");
  const b = await r.json();
  assert.equal(b.lineup.players.length, 5);
  assert.ok(b.lineup.rpUsed <= 350);
  const csv = await (await call("/api/fastbreak/export/historic-lineup.csv?key=export-key&date=2026-11-18")).text();
  assert.match(csv.split("\n")[1], /^Top,/);
}
{
  const r = await call("/api/fastbreak/export/historic-players.json?key=export-key");
  const b = await r.json();
  assert.equal(b.rows.length, players.length);
}
{
  // No Classic/Pro snapshot cached for this date: the export says so instead of building.
  const r = await call("/api/fastbreak/export/today.md?key=export-key&league=NBA&date=2026-11-18");
  assert.equal(r.status, 200);
  const md = await r.text();
  assert.match(md, /# Fast Break data, NBA 2026-11-18/);
  assert.match(md, /Not built yet/);
  assert.match(md, /### Top projected lineup/);
  assert.doesNotMatch(md, /\b(bet|odds|wager|buy|sell)\b/i);
  const j = await (await call("/api/fastbreak/export/today.json?key=export-key&league=NBA&date=2026-11-18")).json();
  assert.equal(j.classic.queued, true);
  assert.equal(j.historic.slate.label, "Day 3");
}
assert.equal((await call("/api/fastbreak/export/nope.csv?key=export-key")).status, 404);
assert.equal((await call("/api/fastbreak/export/today.csv?key=export-key")).status, 400);
assert.equal((await call("/api/fastbreak/export/classic.csv?key=export-key&date=11-18")).status, 400);
{
  // WNBA bundle has no Historic section.
  const j = await (await call("/api/fastbreak/export/today.json?key=export-key&league=WNBA&date=2026-11-18")).json();
  assert.equal(j.historic, null);
}

// -- Targets and yesterday's results ------------------------------------------------
import * as A from "./historic-auto.js";
{
  // Targets: set for Nov 18 Classic, not set for Pro (dashboard default, flagged).
  await KV.put("fastbreak:objectives", JSON.stringify({ NBA: { "2026-11-18": { objectives: { Classic: [{ stat: "REB", label: "REB", dailyTeamTarget: 48 }, { stat: "BLK", label: "BLK", dailyTeamTarget: 5 }] } } } }));
  const j = await (await call("/api/fastbreak/export/today.json?key=export-key&league=NBA&date=2026-11-18")).json();
  assert.equal(j.classic.targetSet, true);
  assert.deepEqual(j.classic.objectives.map((o) => [o.stat, o.dailyTeamTarget, o.perPlayerTarget]), [["REB", 48, 9.6], ["BLK", 5, 1]]);
  assert.equal(j.pro.targetSet, false);
  const md = await (await call("/api/fastbreak/export/today.md?key=export-key&league=NBA&date=2026-11-18")).text();
  assert.match(md, /Target: 48 REB \+ 5 BLK \(team of 5; 9\.6 REB \+ 1 BLK per player\)/);
  assert.match(md, /NOT SET for this date yet/);
}
{
  // No results record for Day 2 (loaded by hand): falls back to each player's latest game, and says so.
  const y = X.historicResults(DATA, 1, null, {});
  assert.equal(y.label, "Day 2");
  assert.equal(y.source, "most recent game");
  const withGames = slateA.filter((n) => players.find((p) => p.n === n).g.length);
  assert.equal(y.table.rows.length, withGames.length);
  assert.equal(X.historicResults(DATA, 0, null, {}), null);
}
{
  // The box-score loader writes a results record keyed by the contest's ET date.
  const before = JSON.parse(JSON.stringify(DATA));
  const contest = { id: "run-fb-historic-x-d2", name: "Day 2", locksAt: Date.parse("2026-11-18T03:00:00Z") / 1000 }; // 10 PM ET Nov 17
  assert.equal(A.contestDateET(contest), "2026-11-17");
  const lines = slateA.slice(0, 6).map((n, i) => ({ n, t: players.find((p) => p.n === n).t, fbp: 40 - i, s: [20 - i, 8, 3, 1, 1, 2, 0] }));
  const rec = A.buildResultsRecord(before, contest, { lines });
  assert.equal(rec.date, "2026-11-17");
  assert.equal(rec.slateLabel, "Day 2");
  const top = X.historicExport(DATA, { slateIndex: 0 }).lineup.players.map((p) => p.name).sort();
  assert.deepEqual([...rec.dataTopLineup.players].sort(), top);
  await KV.put("fastbreak:historic:results:2026-11-17", JSON.stringify(rec));
  const pick = `${lines[0].n},${lines[1].n.toUpperCase()},Nobody Here`;
  const j = await (await call(`/api/fastbreak/export/historic-results.json?key=export-key&date=2026-11-18&lineup=${encodeURIComponent(pick)}`)).json();
  assert.equal(j.source, "box scores");
  assert.equal(j.table.rows[0][0], lines[0].n);
  assert.equal(j.table.rows[0][2], "40.0");
  assert.equal(j.yourLineup.total, 79);
  assert.deepEqual(j.yourLineup.missing, ["Nobody Here"]);
  assert.ok(j.dataTopLineup.players.length === 5);
  const csv = await (await call("/api/fastbreak/export/historic-results.csv?key=export-key&date=2026-11-18")).text();
  assert.equal(csv.split("\n")[0], "Player,Team,FBP,PTS,REB,AST,STL,BLK,3PM");
  const md = await (await call("/api/fastbreak/export/today.md?key=export-key&league=NBA&date=2026-11-18")).text();
  assert.match(md, /## Yesterday's Historic results \(Day 2, 2026-11-17\)/);
  assert.match(md, /Data's top lineup going in \(no discount\): [\d.]+ FBP \(projected [\d.]+\)/);
  assert.match(md, /add &lineup=/);
  assert.doesNotMatch(md, /\b(bet|odds|wager|buy|sell)\b/i);
}

console.log("exports: all checks passed");
