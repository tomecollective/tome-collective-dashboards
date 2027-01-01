// Offline test for the injury adjustment: `node dashboards/lines/injuries.test.mjs`. No network, no Cloudflare.
// The first half checks the rule by hand; the second drives the Worker with a stubbed BALLDONTLIE, from box scores to the projection.
import assert from "node:assert/strict";
import { playChance, teamAdjustment, addBoxScores, injuryProblem, newTeam, INJURY } from "./injuries.js";
const worker = (await import("./worker.js")).default;
const test = async (name, fn) => { await fn(); console.log("ok  ", name); };
const team = (gp, ...p) => ({ gp, dates: ["d1", "d2", "d3"], players: Object.fromEntries(p.map(([name, ppg, g, last = "d3"], i) => [i, { name, gp: g, pts: ppg * g, last }])) });
const out = (...ids) => Object.fromEntries(ids.map((i) => [i, { status: "Out" }]));

await test("a 25-point scorer who has played every game costs 2.5, and half that comes off the total", () => {
  const a = teamAdjustment(team(30, ["Star", 25, 30]), out(0));
  assert.equal(a.side, -2.5); assert.equal(a.total, -1.3); assert.deepEqual([a.players[0].name, a.players[0].points, a.players[0].share_played], ["Star", -2.5, 1]);
});
await test("no double counting: a star who has missed most of the season is mostly in the rating already", () => {
  assert.equal(teamAdjustment(team(34, ["Edwards", 33.3, 4]), out(0)).side, -0.4);
});
await test("a star back from a long absence adds the part the rating missed, on the side only", () => {
  const a = teamAdjustment(team(30, ["Back", 24, 15]), {}); assert.equal(a.side, 1.2); assert.equal(a.total, 0);
});
await test("questionable is half, doubtful a quarter, probable three quarters", () => {
  assert.deepEqual(["Out", "Out For Season", "Doubtful", "Questionable", "Day-To-Day", "Probable", undefined].map(playChance), [0, 0, 0.25, 0.5, 0.5, 0.75, 1]);
  assert.equal(teamAdjustment(team(30, ["Star", 20, 30]), { 0: { status: "Questionable" } }).side, -1);
});
await test("a status we have not seen is left out and named, never guessed", () => {
  const a = teamAdjustment(team(30, ["Star", 20, 30]), { 0: { status: "Personal" } }); assert.equal(a.side, 0); assert.equal(a.unclear[0].name, "Star");
});
await test("bench players and tiny samples move nothing", () => assert.equal(teamAdjustment(team(30, ["Bench", 9.9, 30], ["Two games", 22, 2]), out(0, 1)).side, 0));
await test("an unlisted player who missed the last three games gets no credit for coming back", () => {
  const a = teamAdjustment(team(30, ["Away", 20, 15, "d0"]), {}); assert.equal(a.side, 0); assert.match(a.unclear[0].why, /missed the last few games/);
});
await test("a traded player counts as missing for his old team", () => {
  const a = teamAdjustment(team(30, ["Gone", 20, 30]), {}, (id) => (id === "0" ? "NYK" : null)); assert.equal(a.side, -2); assert.equal(a.players[0].status, "Traded");
});
await test("a trade counts before the player's first game for the new team, and an old roster copy doesn't undo it", () => {
  const totals = { now: { 1: "WAS", 2: "LAC", 3: "DEN" }, teams: { WAS: { players: { 1: {} } }, LAC: { players: { 2: {} } }, DEN: { players: { 2: {}, 3: {} } } } };
  const left = newTeam(totals, { 1: "GSW", 2: "DEN", 3: "DEN" });
  assert.equal(left("1", "WAS"), "GSW"); assert.equal(left("2", "DEN"), "LAC"); assert.equal(left("2", "LAC"), null); assert.equal(left("3", "DEN"), null);
  assert.equal(newTeam(totals, undefined)("1", "WAS"), null);
});
await test("one team never moves more than five points", () => {
  const a = teamAdjustment(team(30, ["A", 28, 30], ["B", 24, 30], ["C", 20, 30]), out(0, 1, 2)); assert.equal(a.side, -INJURY.cap); assert.equal(a.uncapped, -7.2); assert.equal(a.capped, true); assert.equal(a.total, -2.5);
});
await test("box scores: a row with no minutes is a team game, not a game played", () => {
  const t = addBoxScores({ through: null, teams: {} }, "2026-12-01", [{ min: "34", pts: 30, team: { a: "MIN" }, player: { id: 7, first_name: "Ant", last_name: "E" } }, { min: "00", pts: 0, team: { a: "MIN" }, player: { id: 8 } }], (x) => x.a);
  assert.equal(t.teams.MIN.gp, 1); assert.deepEqual(Object.keys(t.teams.MIN.players), ["7"]);
});
await test("stale or missing data is a named problem", () => {
  const now = Date.parse("2026-12-31T20:00Z"), feed = { at: "2026-12-31T19:50Z" }, totals = { through: "2026-12-30" }, date = "2026-12-31";
  assert.equal(injuryProblem({ totals, feed, date, now }), null);
  assert.equal(injuryProblem({ totals: { through: "2027-02-18", checked: "2027-02-24" }, feed: { at: "2027-02-25T10:00Z" }, date: "2027-02-25", now: Date.parse("2027-02-25T12:00Z") }), null); // All-Star break
  assert.match(injuryProblem({ totals: { through: "2026-12-20" }, feed, date, now }), /box scores stop/);
  assert.match(injuryProblem({ totals, feed: { at: "2026-12-31T02:00Z" }, date, now }), /injury list is from/);
  assert.match(injuryProblem({ totals, feed: null, date, now }), /no injury list/);
  assert.match(injuryProblem({ totals, feed, date: "2026-12-30", now }), /past date/);
});

// ---- the Worker
const RealDate = Date, at = "2026-12-31T20:00:00Z"; let clock = RealDate.parse(at);
globalThis.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(clock); } static now() { return clock; } };
const T = { MIN: { id: 1, abbreviation: "MIN", full_name: "Minnesota Timberwolves" }, DEN: { id: 2, abbreviation: "DEN", full_name: "Denver Nuggets" } };
const game = (id, date, h, v, hs, vs, status = "Final") => ({ id, date, status, period: status === "Final" ? 4 : 0, home_team: T[h], visitor_team: T[v], home_team_score: hs, visitor_team_score: vs });
const DAYS = Array.from({ length: 24 }, (_, i) => new RealDate(RealDate.UTC(2026, 11, 7 + i)).toISOString().slice(0, 10)); // Dec 7 to 30
const finals = DAYS.map((d, i) => game(i + 1, d, i % 2 ? "MIN" : "DEN", i % 2 ? "DEN" : "MIN", 112, 108));
const tonight = game(99, "2026-12-31", "MIN", "DEN", 0, 0, "7:00 pm ET");
const row = (d, t, id, last, pts) => ({ min: "33", pts, team: T[t], player: { id, first_name: "", last_name: last }, game: { date: d } });
const box = (d) => [row(d, "MIN", 10, "Kuminga", 20), row(d, "DEN", 20, "Jokic", 30)];
let net;
globalThis.fetch = async (url) => {
  const u = new URL(url), reply = (data, status = 200) => new Response(JSON.stringify({ data, meta: {} }), { status });
  if (u.hostname !== "api.balldontlie.io") return new Response("offline", { status: 500 });
  if (u.pathname.endsWith("/player_injuries")) return net.injuries === 500 ? reply([], 500) : reply(net.injuries);
  if (u.pathname.endsWith("/players/active")) return net.roster ? reply(Array.from({ length: 400 }, (_, i) => ({ id: 1000 + i, team: T.DEN })).concat(net.roster)) : reply([], 500);
  if (u.pathname.endsWith("/stats")) { net.statCalls++; const d = u.searchParams.get("dates[]"); return reply(d === net.noBox ? [] : box(d)); }
  if (u.pathname.endsWith("/games")) return reply(u.searchParams.get("start_date") ? finals.filter((g) => g.date <= u.searchParams.get("end_date")) : [tonight]);
  throw new Error(`unexpected ${url}`);
};
const kv = () => { const m = new Map(); return { m, get: async (k, t) => (m.has(k) ? (t === "json" ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => void m.set(k, v), delete: async (k) => void m.delete(k), list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) }; };
const env = (mode) => ({ LINES_KV: kv(), BALLDONTLIE_API_KEY: "x", NBA_INJURIES: mode, NBA_MARGIN_CAP: "20", NBA_HALF_LIFE: "0", NBA_PRIOR_GAMES: "20", NBA_HCA: "2", NBA_SIDE_EDGE: "2.5", NBA_TOTAL_EDGE: "4" });
const reset = (o = {}) => { clock = RealDate.parse(at); net = { statCalls: 0, injuries: [{ player: { id: 10 }, status: "Out", description: "shoulder" }], ...o }; };
const tick = (e) => worker.scheduled({ cron: "20 * * * *" }, e);
const lines = encodeURIComponent(JSON.stringify([{ game_id: 99, spread_home: 8, total: 220 }])); // far from our number: Strong
const proj = async (e, q = "") => (await (await worker.fetch(new Request(`https://t/api/lines/projection?league=nba&date=2026-12-31&market=0&lines=${lines}${q}`), e)).json()).games[0];
const fill = async (e) => { for (let i = 0; i < 5; i++) await tick(e); };

await test("box scores fill in six days a run, then only new days are read", async () => {
  reset(); const e = env("shadow"); await tick(e); assert.equal(net.statCalls, 6); await fill(e); assert.equal(net.statCalls, 24);
  const t = await e.LINES_KV.get("boxes:nba:2026", "json"); assert.equal(t.checked, "2026-12-30"); assert.equal(t.teams.MIN.gp, 24); assert.equal(t.teams.MIN.players[10].gp, 24);
  await tick(e); assert.equal(net.statCalls, 24);
});
await test("a day whose box scores are not out yet is retried, never counted as empty", async () => {
  reset({ noBox: "2026-12-30" }); const e = env("shadow"); await fill(e); assert.equal((await e.LINES_KV.get("boxes:nba:2026", "json")).through, "2026-12-29");
  net.noBox = null; await tick(e); assert.equal((await e.LINES_KV.get("boxes:nba:2026", "json")).through, "2026-12-30");
});
let base;
await test("off: nothing is read and nothing is added", async () => { reset(); const e = env("off"); await fill(e); base = await proj(e); assert.equal(net.statCalls, 0); assert.equal(base.injuries, undefined); });
await test("shadow: the published number and tier stay, and the adjusted ones sit beside them", async () => {
  reset(); const e = env("shadow"); await fill(e); const g = await proj(e);
  assert.equal(g.projected_spread_home, base.projected_spread_home); assert.equal(g.projected_total, base.projected_total); assert.deepEqual(g.lean, base.lean);
  assert.equal(g.injuries.applied, false); assert.equal(g.injuries.home.side, -2);
  assert.equal(g.injuries.with_injuries.projected_spread_home, +(base.projected_spread_home + 2).toFixed(1)); assert.equal(g.injuries.with_injuries.projected_total, base.projected_total - 1);
  assert.equal(g.injuries.text, "DEN: no regular missing. MIN: Kuminga out -2.");
});
await test("on: the number moves by the players printed beside it", async () => {
  reset(); const e = env("on"); await fill(e); const g = await proj(e);
  assert.equal(g.projected_spread_home, +(base.projected_spread_home + 2).toFixed(1)); assert.equal(g.inputs.injuries_home, -2); assert.equal(g.injuries.applied, true); assert.equal(g.lean.side_tier, "STRONG");
});
await test("traded today, not played yet: off his old team at once", async () => {
  reset({ injuries: [{ player: { id: 10 }, status: "Day-To-Day" }], roster: [{ id: 10, team: { id: 9, abbreviation: "GSW" } }] }); const e = env("shadow"); await fill(e);
  const h = (await proj(e)).injuries.home; assert.equal(h.players[0].status, "Traded"); assert.equal(h.side, -2);
});
await test("the test copy in D1 keeps each game's last numbers from before tip-off", async () => {
  reset(); const e = env("shadow"), rows = new Map();
  e.ROUTINE_DB = { prepare: (sql) => ({ bind: (...a) => ({ first: async () => (rows.has(a[0]) ? { body: rows.get(a[0]) } : null), run: async () => { if (a[0] === "lines.injury_test") rows.set(a[2], a[4]); } }) }), batch: async () => [] };
  await fill(e); const saved = () => JSON.parse(rows.get("2026-12-31")).games["DEN@MIN"]; const before = saved();
  assert.equal(before.with_injuries[0], +(before.ours[0] + 2).toFixed(1)); assert.deepEqual(before.out, [["MIN", "Kuminga", "Out", -2]].map((x) => [x[0], before.out[0][1], x[2], x[3]]));
  tonight.period = 1; tonight.status = "Q1"; net.injuries = [{ player: { id: 20 }, status: "Out" }]; clock += 36e5;
  try { await tick(e); assert.deepEqual(saved(), before); } finally { tonight.period = 0; tonight.status = "7:00 pm ET"; }
});
await test("a manual adjust= replaces the automatic one for that team", async () => {
  reset(); const e = env("on"); await fill(e); const g = await proj(e, "&adjust=MIN:-3");
  assert.equal(g.projected_spread_home, +(base.projected_spread_home + 3).toFixed(1)); assert.equal(g.injuries.home.manual, -3);
});
await test("on, but the injury list is down: number unadjusted, Strong held back, the reason given", async () => {
  reset({ injuries: 500 }); const e = env("on"); await fill(e); const g = await proj(e);
  assert.equal(g.projected_spread_home, base.projected_spread_home); assert.equal(base.lean.side_tier, "STRONG"); assert.equal(g.lean.side_tier, "LEAN"); assert.match(g.lean.tier_note, /Strong held back/); assert.equal(g.injuries.problem, "no injury list"); assert.equal(g.injuries.applied, false);
});
await test("a failed read keeps the last good list until it is 12 hours old", async () => {
  reset(); const e = env("on"); await fill(e); await proj(e); net.injuries = 500; clock += 6 * 36e5; assert.equal((await proj(e)).injuries.applied, true);
  clock += 7 * 36e5; assert.match((await proj(e)).injuries.problem, /injury list is from/);
});
await test("the NFL number is untouched by the NBA switch", async () => { reset(); const e = env("on"); const r = await (await worker.fetch(new Request("https://t/api/lines/projection?league=nfl&date=2026-12-31"), e)).json(); assert.ok(!JSON.stringify(r).includes('"injuries"')); });
console.log("all passed");
