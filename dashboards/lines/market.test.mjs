// Offline test for the market read and the ingest: `node dashboards/lines/market.test.mjs`. No network, no Cloudflare.
// Stubs sportsbookreview, ESPN, BALLDONTLIE and Beehiiv, and drives the Worker through its own fetch and scheduled handlers.
import assert from "node:assert/strict";
const worker = (await import("./worker.js")).default;

const HOUR = 36e5, realNow = Date.now;
let clock; const at = (iso) => { clock = new Date(iso).getTime(); };
Date.now = () => clock;
const RealDate = Date;
globalThis.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(clock); } static now() { return clock; } };

// The five Christmas games as ESPN showed them live at 07:20 UTC Dec 24, 2026: [away, home, start, open, now, total open, total now]
const XMAS = [
  ["San Antonio Spurs", "New York Knicks", "2026-12-25T17:00Z", "-1.5", "+4.5", 229.5, 214.5],
  ["Miami Heat", "Boston Celtics", "2026-12-25T19:30Z", "-5.5", "-6.5", 229.5, 227.5],
  ["Philadelphia 76ers", "Los Angeles Lakers", "2026-12-25T22:00Z", "-1.5", "-3.5", 234.5, 223.5],
  ["Oklahoma City Thunder", "Minnesota Timberwolves", "2026-12-26T01:00Z", "+3.5", "-4.5", 231.5, 226.5],
  ["Denver Nuggets", "Golden State Warriors", "2026-12-26T03:30Z", "+2.5", "+2.5", 233.5, 235.5],
];
const ABBR = { "San Antonio Spurs": "SAS", "New York Knicks": "NYK", "Miami Heat": "MIA", "Boston Celtics": "BOS", "Philadelphia 76ers": "PHI", "Los Angeles Lakers": "LAL", "Oklahoma City Thunder": "OKC", "Minnesota Timberwolves": "MIN", "Denver Nuggets": "DEN", "Golden State Warriors": "GSW" };
const espnEvent = ([a, h, start, open, close, tOpen, tNow], { odds = true, state = "pre", score = [0, 0], book = "DraftKings" } = {}) => ({ id: start, date: start, competitions: [{ date: start,
  status: { type: { state, completed: state === "post" } },
  competitors: [{ homeAway: "home", score: String(score[1]), team: { displayName: h } }, { homeAway: "away", score: String(score[0]), team: { displayName: a } }],
  ...(odds ? { odds: [{ provider: { name: book }, spread: parseFloat(close), overUnder: tNow,
    pointSpread: { home: { open: { line: open }, close: { line: close } } }, total: { over: { open: { line: `o${tOpen}` }, close: { line: `o${tNow}` } } } }] } : {}) }] });
const sbrRow = ([a, h, start], line, total, { book = "draftkings", score = null } = {}) => ({
  spreads: { gameView: { gameId: a + h, startDate: start, homeTeam: { fullName: h }, awayTeam: { fullName: a }, homeTeamScore: score?.[1] ?? null, awayTeamScore: score?.[0] ?? null, status: score ? "1" : "0", consensus: {} }, oddsViews: [{ sportsbook: book, openingLine: { homeSpread: line }, currentLine: { homeSpread: line } }] },
  totals: { gameView: { gameId: a + h }, oddsViews: [{ sportsbook: book, openingLine: { total }, currentLine: { total } }] } });
const page = (rows) => `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { oddsTables: [{ oddsTableModel: { gameRows: rows } }] } } })}</script>`;

let net; // { sbr: rows | 403 | "empty", espn: events | 500, posts: [] }
globalThis.fetch = async (url) => {
  url = String(url);
  const reply = (body, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  if (url.includes("sportsbookreview.com")) {
    if (net.sbr === 403) return reply("no", 403);
    if (net.sbr === "empty") return reply("<html>No odds available</html>");
    return reply(page(net.sbr.map((r) => r[url.includes("/totals/") ? "totals" : "spreads"])));
  }
  if (url.includes("site.api.espn.com")) return net.espn === 500 ? reply("no", 500) : reply({ events: net.espn });
  if (url.includes("api.beehiiv.com")) return reply({ data: net.posts || [] });
  if (url.includes("balldontlie.io")) return reply({ data: url.includes("dates") ? XMAS.map(([a, h, start], i) => ({ id: 100 + i, date: start.slice(0, 10), datetime: start, status: start,
    home_team: { abbreviation: ABBR[h], full_name: h }, visitor_team: { abbreviation: ABBR[a], full_name: a } })) : [], meta: {} });
  throw new Error(`unexpected ${url}`);
};
const kv = () => { const m = new Map(); return { m, get: async (k, t) => (m.has(k) ? (t === "json" ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => void m.set(k, v), delete: async (k) => void m.delete(k),
  list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) }; };
const fresh = () => ({ LINES_KV: kv(), BALLDONTLIE_API_KEY: "x", BEEHIIV_API_KEY: "x", BEEHIIV_PUBLICATION_ID: "x" });
const get = async (env, path) => (await worker.fetch(new Request(`https://t${path}`), env)).json();
const market = (env, date = "2026-12-25", league = "nba") => get(env, `/api/lines/market?league=${league}&date=${date}`);
const line = (r, n) => { const g = r.games.find((x) => x.home_nick === n); return g && [g.spread_home.close, g.total.close, g.spread_home.book]; };
const test = async (name, fn) => { await fn(); console.log("ok  ", name); };
const ingest = (env) => worker.scheduled({ cron: "20 * * * *" }, env);
const ALL = XMAS.map((g) => espnEvent(g));

await test("empty sportsbookreview page: all five Christmas games get DraftKings lines from ESPN", async () => {
  at("2026-12-24T07:20Z"); net = { sbr: "empty", espn: ALL }; const env = fresh();
  const r = await market(env);
  assert.deepEqual(["knicks", "celtics", "lakers", "timberwolves", "warriors"].map((n) => line(r, n)),
    [[4.5, 214.5, "draftkings"], [-6.5, 227.5, "draftkings"], [-3.5, 223.5, "draftkings"], [-4.5, 226.5, "draftkings"], [2.5, 235.5, "draftkings"]]);
  const p = await get(env, "/api/lines/projection?league=nba&date=2026-12-25");
  assert.equal(p.games.length, 5);
  assert.ok(p.games.every((g) => g.market.source === "espn:draftkings" && g.lean.side && g.lean.total));
});
await test("sportsbookreview 403: ESPN fills the day (Dec 19 and 23)", async () => {
  at("2026-12-24T07:20Z"); net = { sbr: 403, espn: ALL };
  assert.equal((await market(fresh())).games.length, 5);
});
await test("sportsbookreview stays first, and ESPN adds only the game it left out (Dec 22)", async () => {
  at("2026-12-24T07:20Z"); net = { sbr: XMAS.slice(0, 4).map((g) => sbrRow(g, -9, 200)), espn: ALL };
  const r = await market(fresh());
  assert.equal(r.games.length, 5); assert.deepEqual(line(r, "knicks"), [-9, 200, "draftkings"]); assert.deepEqual(line(r, "warriors"), [2.5, 235.5, "draftkings"]);
});
await test("another book's number is replaced by DraftKings'", async () => {
  at("2026-12-24T07:20Z"); net = { sbr: [sbrRow(XMAS[0], 7, 210, { book: "fanduel" })], espn: ALL };
  assert.deepEqual(line(await market(fresh()), "knicks"), [4.5, 214.5, "draftkings"]);
});
await test("a saved line survives an empty page, a 403, and both sources failing (Dec 15)", async () => {
  const env = fresh();
  at("2026-12-24T07:20Z"); net = { sbr: XMAS.map((g) => sbrRow(g, -9, 200)), espn: 500 }; await market(env);
  at("2026-12-24T08:20Z"); net = { sbr: "empty", espn: 500 };
  let r = await market(env); assert.equal(r.games.length, 5); assert.ok(r.games.every((g) => g.line_kept && g.line_at.startsWith("2026-12-24T07:20")));
  at("2026-12-24T09:20Z"); net = { sbr: 403, espn: 500 };
  r = await market(env); assert.equal(r.games.length, 5); assert.match(r.refresh_error, /403/);
  const p = await get(env, "/api/lines/projection?league=nba&date=2026-12-25");
  assert.ok(p.games.every((g) => g.market.source === "sbr:draftkings:saved"));
  at("2026-12-24T10:20Z"); net = { sbr: 403, espn: ALL };
  r = await market(env); assert.deepEqual(line(r, "knicks"), [4.5, 214.5, "draftkings"]); assert.ok(!r.games[0].line_kept);
});
await test("nothing saved and both sources down is still reported as an error", async () => {
  at("2026-12-24T07:20Z"); net = { sbr: 403, espn: 500 };
  assert.match((await get(fresh(), "/api/lines/projection?league=nba&date=2026-12-25")).market_source, /^unavailable: SBR 403/);
});
await test("after tip-off ESPN's number does not replace the pregame line", async () => {
  const env = fresh();
  at("2026-12-25T16:20Z"); net = { sbr: "empty", espn: ALL }; await market(env);
  at("2026-12-25T18:20Z"); net.espn = [espnEvent([...XMAS[0].slice(0, 3), "-1.5", "+12.5", 229.5, 190.5], { state: "in", score: [60, 40] }), ...ALL.slice(1)];
  assert.deepEqual(line(await market(env), "knicks"), [4.5, 214.5, "draftkings"]);
  at("2026-12-25T20:20Z"); net.espn = [espnEvent([...XMAS[0].slice(0, 3), "-1.5", "+9.5", 229.5, 200.5], { state: "post", score: [110, 100] }), ...ALL.slice(1)];
  const r = await market(env); assert.deepEqual(line(r, "knicks"), [4.5, 214.5, "draftkings"]);
  const g = r.games.find((x) => x.home_nick === "knicks"); assert.ok(g.final && g.away_score === 110);
});
await test("a day is not closed while ESPN lists a game sportsbookreview left out (Dec 22)", async () => {
  at("2026-12-26T03:20Z"); const done = XMAS.slice(0, 2);
  net = { sbr: done.map((g) => sbrRow(g, -9, 200, { score: [100, 90] })), espn: [...done.map((g) => espnEvent(g, { state: "post", score: [100, 90] })), espnEvent(XMAS[4], { odds: false, state: "in", score: [5, 5] })] };
  assert.equal((await market(fresh())).all_final, false);
});
await test("NFL: a 403 on the week page keeps the saved week and takes ESPN's lines", async () => {
  const env = fresh(), gb = ["Green Bay Packers", "Chicago Bears", "2026-12-25T18:00Z", "-2.5", "-3.5", 47.5, 48.5];
  at("2026-12-24T07:20Z"); net = { sbr: 403, espn: [espnEvent(gb)] };
  assert.deepEqual(line(await market(env, "2026-12-25", "nfl"), "bears"), [-3.5, 48.5, "draftkings"]);
});
await test("NFL: a finished week still rates when sportsbookreview refuses the re-read", async () => {
  const env = fresh(), g1 = ["Green Bay Packers", "Chicago Bears", "2026-09-10T18:00Z"], g2 = ["Buffalo Bills", "Denver Broncos", "2026-09-14T00:20Z"];
  at("2026-09-13T12:20Z"); net = { sbr: [sbrRow(g1, -3, 44, { score: [20, 27] }), sbrRow(g2, 3, 50)], espn: 500 };
  assert.equal((await get(env, "/api/lines/ratings?league=nfl&asof=2026-09-14")).games_used, 1);
  at("2026-09-14T06:20Z"); net = { sbr: 403, espn: [espnEvent([...g2, "+3", "+3", 50, 50], { odds: false, state: "post", score: [31, 17] })] };
  assert.equal((await get(env, "/api/lines/ratings?league=nfl&asof=2026-09-14")).games_used, 2);
  assert.deepEqual(line(await market(env, "2026-09-13", "nfl"), "broncos"), [3, 50, "draftkings"]);
});
await test("the D1 copy records how many games still have no DraftKings line", async () => {
  const env = fresh(), runs = []; at("2026-12-24T07:20Z"); net = { sbr: "empty", espn: [...ALL.slice(0, 4), espnEvent(XMAS[4], { odds: false })] };
  env.ROUTINE_DB = { prepare: (sql) => ({ bind: (...v) => ({ run: async () => { if (/mirror_runs/.test(sql)) runs.push(JSON.parse(v[2])); } }) }), batch: async () => {} };
  await ingest(env);
  assert.equal(runs[0].find((r) => r.league === "nba" && r.date === "2026-12-25").no_line, 1);
});

const card = (a, h, lean) => `<p>THE CARD · ${a} @ ${h}</p><p>${lean}</p>`;
const post = (cards, publishedIso) => ({ id: "post_x", title: "NBA · Preview & Predictions", content_tags: ["NBA", "Preview"], platform: "web", status: "confirmed", publish_date: new RealDate(publishedIso).getTime() / 1000, content: { premium: { web: cards }, free: { web: cards } } });
const picks = (env) => [...env.LINES_KV.m.keys()].filter((k) => k.startsWith("pick:nba:"));
await test("ingest: a lean added before tip-off is logged, one added after is not", async () => {
  const env = fresh(), none = "No lean yet", nyk = card("SAS", "NYK", "Lean NYK +4.5 (Lean) · Under 214.5 (Toss-up)");
  net = { sbr: "empty", espn: ALL };
  at("2026-12-25T07:20Z"); net.posts = [post(nyk + card("MIA", "BOS", none) + card("PHI", "LAL", none), "2026-12-25T07:07Z")]; await ingest(env);
  assert.deepEqual(picks(env), ["pick:nba:2026-12-25-SAS-NYK"]);
  at("2026-12-25T17:20Z"); net.posts = [post(nyk + card("MIA", "BOS", "Lean BOS -6.5 (Toss-up) · Over 227.5 (Toss-up)") + card("PHI", "LAL", none), "2026-12-25T07:07Z")]; await ingest(env);
  assert.ok(picks(env).includes("pick:nba:2026-12-25-MIA-BOS"));
  at("2026-12-26T02:20Z"); net.posts = [post(nyk + card("PHI", "LAL", "Lean LAL -3.5 (Lean) · Over 223.5 (Toss-up)"), "2026-12-25T07:07Z")]; await ingest(env);
  assert.ok(!picks(env).includes("pick:nba:2026-12-25-PHI-LAL"));
  assert.deepEqual((await get(env, "/api/lines/ingest/status")).posts[0].late, ["PHI@LAL 2026-12-25"]);
});
await test("ingest: a card first read after tip-off but never seen without a lean is still logged", async () => {
  const env = fresh(); net = { sbr: "empty", espn: ALL, posts: [post(card("SAS", "NYK", "Lean NYK +4.5 (Lean) · Under 214.5 (Toss-up)"), "2026-12-25T07:07Z")] };
  at("2026-12-25T18:20Z"); await ingest(env); assert.equal(picks(env).length, 1);
});
console.log("all passed");
